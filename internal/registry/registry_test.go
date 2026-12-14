package registry

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"progit.io/progit/internal/auth"
	"progit.io/progit/internal/config"
	"progit.io/progit/internal/database"
)

func setupRegistryTest(t *testing.T) (*config.Config, http.Handler, func()) {
	t.Helper()
	tmpDir := t.TempDir()
	cfg := config.DefaultConfig()
	cfg.Database.Path = filepath.Join(tmpDir, "progit.db")
	cfg.Repository.Root = filepath.Join(tmpDir, "repos")
	cfg.Security.SecretKey = "registry-test-secret-key"
	config.App = cfg

	if err := database.Init(cfg); err != nil {
		t.Fatalf("database.Init: %v", err)
	}
	return cfg, Handler(cfg), func() {
		_ = database.DB.Close()
	}
}

func shaDigest(data []byte) string {
	sum := sha256.Sum256(data)
	return "sha256:" + hex.EncodeToString(sum[:])
}

func TestOCIRegistryLifecycleMultiArchAndGC(t *testing.T) {
	cfg, h, cleanup := setupRegistryTest(t)
	defer cleanup()

	owner, err := database.CreateUser("reg_owner", "reg@example.com", "hash", "Registry Owner", false)
	if err != nil {
		t.Fatalf("CreateUser owner: %v", err)
	}
	stranger, _ := database.CreateUser("reg_stranger", "stranger@example.com", "hash", "Stranger", false)

	ownerTok := "pgt_reg_owner_tok"
	strangerTok := "pgt_reg_stranger_tok"
	_, _ = database.CreateAccessToken(owner.ID, "tok", ownerTok, "repo,user")
	_, _ = database.CreateAccessToken(stranger.ID, "tok", strangerTok, "repo,user")

	// Create matching private repo so default image visibility starts private
	_, _ = database.CreateRepository(owner.ID, "billing-api", "Private API", true)

	ts := httptest.NewServer(h)
	defer ts.Close()

	// 1. Unauthenticated /v2/ returns 401 with Bearer realm challenge
	respPing, err := http.Get(ts.URL + "/v2/")
	if err != nil {
		t.Fatalf("GET /v2/: %v", err)
	}
	respPing.Body.Close()
	if respPing.StatusCode != http.StatusUnauthorized {
		t.Fatalf("expected 401 on anonymous /v2/, got %d", respPing.StatusCode)
	}
	if !strings.Contains(respPing.Header.Get("WWW-Authenticate"), `/v2/token`) {
		t.Fatalf("expected WWW-Authenticate token challenge, got %q", respPing.Header.Get("WWW-Authenticate"))
	}

	// 2. Exchange PAT via /v2/token for Bearer token
	tokReq, _ := http.NewRequest("GET", ts.URL+"/v2/token?service=progit-registry&scope=repository:reg_owner/billing-api:push,pull", nil)
	tokReq.SetBasicAuth("reg_owner", ownerTok)
	tokResp, err := http.DefaultClient.Do(tokReq)
	if err != nil {
		t.Fatalf("GET /v2/token: %v", err)
	}
	var tokJSON struct {
		Token string `json:"token"`
	}
	_ = json.NewDecoder(tokResp.Body).Decode(&tokJSON)
	tokResp.Body.Close()
	if tokResp.StatusCode != http.StatusOK || tokJSON.Token == "" {
		t.Fatalf("expected valid registry token, status=%d", tokResp.StatusCode)
	}

	// Stranger push scope denied
	denyReq, _ := http.NewRequest("GET", ts.URL+"/v2/token?service=progit-registry&scope=repository:reg_owner/billing-api:push,pull", nil)
	denyReq.SetBasicAuth("reg_stranger", strangerTok)
	denyResp, _ := http.DefaultClient.Do(denyReq)
	denyResp.Body.Close()
	if denyResp.StatusCode != http.StatusForbidden {
		t.Fatalf("expected 403 for stranger push token request, got %d", denyResp.StatusCode)
	}

	// 3. Chunked blob upload for config JSON (linux/amd64) + layer blob
	cfgAMD64 := []byte(`{"architecture":"amd64","os":"linux","rootfs":{"type":"layers"}}`)
	cfgAMD64Digest := shaDigest(cfgAMD64)
	layerData := []byte("layer-tar-gz-part-1-and-part-2-payload")
	layerDigest := shaDigest(layerData)

	// Upload config monolithically
	startCfgReq, _ := http.NewRequest("POST", ts.URL+"/v2/reg_owner/billing-api/blobs/uploads/?digest="+cfgAMD64Digest, bytes.NewReader(cfgAMD64))
	startCfgReq.Header.Set("Authorization", "Bearer "+tokJSON.Token)
	cfgUpResp, err := http.DefaultClient.Do(startCfgReq)
	if err != nil {
		t.Fatalf("upload config blob: %v", err)
	}
	cfgUpResp.Body.Close()
	if cfgUpResp.StatusCode != http.StatusCreated {
		t.Fatalf("expected 201 for monolithic config upload, got %d", cfgUpResp.StatusCode)
	}

	// Upload layer via chunked POST -> PATCH -> PUT
	initUpReq, _ := http.NewRequest("POST", ts.URL+"/v2/reg_owner/billing-api/blobs/uploads/", nil)
	initUpReq.Header.Set("Authorization", "Bearer "+tokJSON.Token)
	initUpResp, _ := http.DefaultClient.Do(initUpReq)
	initUpResp.Body.Close()
	if initUpResp.StatusCode != http.StatusAccepted {
		t.Fatalf("expected 202 upload start, got %d", initUpResp.StatusCode)
	}
	upLoc := ts.URL + initUpResp.Header.Get("Location")

	patchReq, _ := http.NewRequest("PATCH", upLoc, bytes.NewReader(layerData[:15]))
	patchReq.Header.Set("Authorization", "Bearer "+tokJSON.Token)
	patchReq.Header.Set("Content-Range", "0-14")
	patchResp, _ := http.DefaultClient.Do(patchReq)
	patchResp.Body.Close()
	if patchResp.StatusCode != http.StatusAccepted {
		t.Fatalf("expected 202 upload patch, got %d", patchResp.StatusCode)
	}

	putBlobReq, _ := http.NewRequest("PUT", upLoc+"?digest="+layerDigest, bytes.NewReader(layerData[15:]))
	putBlobReq.Header.Set("Authorization", "Bearer "+tokJSON.Token)
	putBlobResp, _ := http.DefaultClient.Do(putBlobReq)
	putBlobResp.Body.Close()
	if putBlobResp.StatusCode != http.StatusCreated {
		t.Fatalf("expected 201 finalize chunked upload, got %d", putBlobResp.StatusCode)
	}

	// 4. Upload manifest for v1.0.0 and multi-arch OCI index for latest
	manifestBody := fmt.Sprintf(`{
		"schemaVersion": 2,
		"mediaType": "application/vnd.oci.image.manifest.v1+json",
		"config": {"mediaType": "application/vnd.oci.image.config.v1+json", "size": %d, "digest": %q},
		"layers": [{"mediaType": "application/vnd.oci.image.layer.v1.tar+gzip", "size": %d, "digest": %q}]
	}`, len(cfgAMD64), cfgAMD64Digest, len(layerData), layerDigest)
	manifestDigest := shaDigest([]byte(manifestBody))

	putMReq, _ := http.NewRequest("PUT", ts.URL+"/v2/reg_owner/billing-api/manifests/v1.0.0", strings.NewReader(manifestBody))
	putMReq.Header.Set("Authorization", "Bearer "+tokJSON.Token)
	putMReq.Header.Set("Content-Type", "application/vnd.oci.image.manifest.v1+json")
	putMResp, _ := http.DefaultClient.Do(putMReq)
	putMResp.Body.Close()
	if putMResp.StatusCode != http.StatusCreated {
		t.Fatalf("expected 201 manifest PUT, got %d", putMResp.StatusCode)
	}

	indexBody := fmt.Sprintf(`{
		"schemaVersion": 2,
		"mediaType": "application/vnd.oci.image.index.v1+json",
		"manifests": [
			{"mediaType": "application/vnd.oci.image.manifest.v1+json", "size": %d, "digest": %q, "platform": {"architecture": "amd64", "os": "linux"}}
		]
	}`, len(manifestBody), manifestDigest)
	putIdxReq, _ := http.NewRequest("PUT", ts.URL+"/v2/reg_owner/billing-api/manifests/latest", strings.NewReader(indexBody))
	putIdxReq.Header.Set("Authorization", "Bearer "+tokJSON.Token)
	putIdxReq.Header.Set("Content-Type", "application/vnd.oci.image.index.v1+json")
	putIdxResp, _ := http.DefaultClient.Do(putIdxReq)
	putIdxResp.Body.Close()
	if putIdxResp.StatusCode != http.StatusCreated {
		t.Fatalf("expected 201 index manifest PUT, got %d", putIdxResp.StatusCode)
	}

	// 5. Verify tags/list, catalog, and blob download
	tagsReq, _ := http.NewRequest("GET", ts.URL+"/v2/reg_owner/billing-api/tags/list", nil)
	tagsReq.Header.Set("Authorization", "Bearer "+tokJSON.Token)
	tagsResp, _ := http.DefaultClient.Do(tagsReq)
	var tagsList struct {
		Tags []string `json:"tags"`
	}
	_ = json.NewDecoder(tagsResp.Body).Decode(&tagsList)
	tagsResp.Body.Close()
	if len(tagsList.Tags) != 2 {
		t.Fatalf("expected 2 tags [latest v1.0.0], got %+v", tagsList.Tags)
	}

	// Cross-repo blob mount into reg_owner/billing-worker
	mountReq, _ := http.NewRequest("POST", ts.URL+"/v2/reg_owner/billing-worker/blobs/uploads/?mount="+layerDigest+"&from=reg_owner/billing-api", nil)
	mountReq.Header.Set("Authorization", "Bearer "+tokJSON.Token)
	mountResp, _ := http.DefaultClient.Do(mountReq)
	mountResp.Body.Close()
	if mountResp.StatusCode != http.StatusCreated {
		t.Fatalf("expected 201 cross-repo mount, got %d", mountResp.StatusCode)
	}

	// Pull layer back and verify exact bytes
	getBlobReq, _ := http.NewRequest("GET", ts.URL+"/v2/reg_owner/billing-api/blobs/"+layerDigest, nil)
	getBlobReq.Header.Set("Authorization", "Bearer "+tokJSON.Token)
	getBlobResp, _ := http.DefaultClient.Do(getBlobReq)
	gotLayer, _ := io.ReadAll(getBlobResp.Body)
	getBlobResp.Body.Close()
	if !bytes.Equal(gotLayer, layerData) {
		t.Fatalf("downloaded layer mismatch")
	}

	// 6. Delete tags -> GC removes untagged manifests and reclaims blob files on disk
	crepo, _ := database.GetContainerRepoByName("reg_owner", "billing-api")
	_ = database.DeleteContainerRef(crepo.ID, "latest")
	_ = database.DeleteContainerRef(crepo.ID, "v1.0.0")

	gcRep, err := RunGarbageCollection(cfg, true)
	if err != nil {
		t.Fatalf("RunGarbageCollection: %v", err)
	}
	if gcRep.BlobsRemoved != 2 || gcRep.ExpiredManifests < 2 {
		t.Fatalf("expected GC to remove 2 blobs and >=2 untagged manifests, got %+v", gcRep)
	}
	bPath, _ := blobFilePath(cfg, layerDigest)
	if _, err := os.Stat(bPath); !os.IsNotExist(err) {
		t.Fatalf("expected layer blob file to be removed by GC at %s", bPath)
	}
}

func TestOrgRegistryRBACAndEphemeralJobToken(t *testing.T) {
	_, h, cleanup := setupRegistryTest(t)
	defer cleanup()

	orgAdmin, _ := database.CreateUser("org_admin", "oa@example.com", "hash", "Org Admin", false)
	orgMember, _ := database.CreateUser("org_member", "om@example.com", "hash", "Org Member", false)
	outsider, _ := database.CreateUser("outsider", "out@example.com", "hash", "Outsider", false)

	org, err := database.CreateOrganization("acme-cloud", "Acme Cloud", "Org", "", "", orgAdmin.ID)
	if err != nil {
		t.Fatalf("CreateOrganization: %v", err)
	}
	if err := database.AddOrgMember(org.ID, orgMember.ID, "member"); err != nil {
		t.Fatalf("AddOrgMember: %v", err)
	}

	// Verify org member can push via ephemeral job token, outsider cannot
	jobTok := auth.IssueEphemeralJobToken(orgMember.ID, 5*time.Minute)
	if jobTok == "" {
		t.Fatalf("expected non-empty ephemeral job token")
	}

	ts := httptest.NewServer(h)
	defer ts.Close()

	// 1. Exchange ephemeral job token via Basic Auth (like `podman login` in CI)
	tokReq, _ := http.NewRequest("GET", ts.URL+"/v2/token?service=progit-registry&scope=repository:acme-cloud/worker:push,pull", nil)
	tokReq.SetBasicAuth("org_member", jobTok)
	tokResp, err := http.DefaultClient.Do(tokReq)
	if err != nil {
		t.Fatalf("token exchange with job token: %v", err)
	}
	var tokJSON struct {
		Token string `json:"token"`
	}
	_ = json.NewDecoder(tokResp.Body).Decode(&tokJSON)
	tokResp.Body.Close()
	if tokResp.StatusCode != http.StatusOK || tokJSON.Token == "" {
		t.Fatalf("expected 200 registry token for org_member job token, got %d", tokResp.StatusCode)
	}

	// 2. Outsider PAT denied push
	outsiderTok := "pgt_outsider_tok"
	_, _ = database.CreateAccessToken(outsider.ID, "tok", outsiderTok, "repo,user")
	denyReq, _ := http.NewRequest("GET", ts.URL+"/v2/token?service=progit-registry&scope=repository:acme-cloud/worker:push,pull", nil)
	denyReq.SetBasicAuth("outsider", outsiderTok)
	denyResp, _ := http.DefaultClient.Do(denyReq)
	denyResp.Body.Close()
	if denyResp.StatusCode != http.StatusForbidden {
		t.Fatalf("expected 403 for outsider push to org, got %d", denyResp.StatusCode)
	}

	// 3. Revoke ephemeral job token -> subsequent /v2/ direct bearer ping fails
	auth.RevokeEphemeralJobToken(jobTok)
	pingReq, _ := http.NewRequest("GET", ts.URL+"/v2/", nil)
	pingReq.Header.Set("Authorization", "Bearer "+jobTok)
	pingResp, _ := http.DefaultClient.Do(pingReq)
	pingResp.Body.Close()
	if pingResp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("expected 401 after revoking ephemeral job token, got %d", pingResp.StatusCode)
	}
}

func TestRegistryInvalidDigestAndRetentionPruning(t *testing.T) {
	_, h, cleanup := setupRegistryTest(t)
	defer cleanup()

	owner, _ := database.CreateUser("ret_owner", "ret@example.com", "hash", "Retention Owner", false)
	ownerTok := "pgt_ret_owner_tok"
	_, _ = database.CreateAccessToken(owner.ID, "tok", ownerTok, "repo,user")

	ts := httptest.NewServer(h)
	defer ts.Close()

	// 1. Digest mismatch rejection
	wrongDigest := "sha256:" + strings.Repeat("0", 64)
	badReq, _ := http.NewRequest("POST", ts.URL+"/v2/ret_owner/svc/blobs/uploads/?digest="+wrongDigest, strings.NewReader("actual-bytes"))
	badReq.Header.Set("Authorization", "Bearer "+ownerTok)
	badResp, err := http.DefaultClient.Do(badReq)
	if err != nil {
		t.Fatalf("bad upload request: %v", err)
	}
	badResp.Body.Close()
	if badResp.StatusCode != http.StatusBadRequest {
		t.Fatalf("expected 400 DIGEST_INVALID on mismatched digest, got %d", badResp.StatusCode)
	}

	// 2. Push config + 5 tags (`latest`, `v1.0.0`, `dev-1`, `dev-2`, `dev-3`) with keep_last_tags=3
	_, _ = database.SetContainerRetentionPolicy("ret_owner", 3, 7)

	cfgBytes := []byte(`{"architecture":"arm64","os":"linux"}`)
	cfgDig := shaDigest(cfgBytes)
	upCfg, _ := http.NewRequest("POST", ts.URL+"/v2/ret_owner/svc/blobs/uploads/?digest="+cfgDig, bytes.NewReader(cfgBytes))
	upCfg.Header.Set("Authorization", "Bearer "+ownerTok)
	rUp, _ := http.DefaultClient.Do(upCfg)
	rUp.Body.Close()
	if rUp.StatusCode != http.StatusCreated {
		t.Fatalf("config upload: %d", rUp.StatusCode)
	}

	pushTag := func(tag, salt string) {
		mJSON := fmt.Sprintf(`{"schemaVersion":2,"mediaType":"application/vnd.oci.image.manifest.v1+json","config":{"size":%d,"digest":%q},"layers":[],"annotations":{"salt":%q}}`,
			len(cfgBytes), cfgDig, salt)
		req, _ := http.NewRequest("PUT", ts.URL+"/v2/ret_owner/svc/manifests/"+tag, strings.NewReader(mJSON))
		req.Header.Set("Authorization", "Bearer "+ownerTok)
		req.Header.Set("Content-Type", "application/vnd.oci.image.manifest.v1+json")
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatalf("push tag %s: %v", tag, err)
		}
		resp.Body.Close()
		if resp.StatusCode != http.StatusCreated {
			t.Fatalf("push tag %s status: %d", tag, resp.StatusCode)
		}
	}

	pushTag("dev-1", "1")
	pushTag("dev-2", "2")
	pushTag("dev-3", "3")
	pushTag("v1.0.0", "4")
	pushTag("latest", "5")

	crepo, _ := database.GetContainerRepoByName("ret_owner", "svc")
	tags, _ := database.ListContainerTags(crepo.ID)
	tagSet := map[string]bool{}
	for _, tg := range tags {
		tagSet[tg.Tag] = true
	}
	if !tagSet["latest"] || !tagSet["v1.0.0"] {
		t.Fatalf("expected protected tags latest and v1.0.0 to be preserved, got %+v", tags)
	}
	if len(tags) > 4 {
		t.Fatalf("expected retention policy (keep_last_tags=3 + protected release tags) to prune older dev tags, got %d tags", len(tags))
	}
}
