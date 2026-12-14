package packages

import (
	"bytes"
	"crypto/md5"
	"crypto/sha1"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"progit.io/progit/internal/config"
	"progit.io/progit/internal/database"
)

func setupPackagesTest(t *testing.T) (*config.Config, *httptest.Server, *database.User, *database.User, string, string, func()) {
	t.Helper()
	tmpDir := t.TempDir()
	cfg := config.DefaultConfig()
	cfg.Database.Path = filepath.Join(tmpDir, "progit.db")
	cfg.Repository.Root = filepath.Join(tmpDir, "repos")
	cfg.Security.SecretKey = "packages-test-secret"
	config.App = cfg

	if err := database.Init(cfg); err != nil {
		t.Fatalf("database.Init: %v", err)
	}
	owner, err := database.CreateUser("pkg_owner", "pkg_owner@example.com", "hash", "Owner", false)
	if err != nil {
		t.Fatalf("CreateUser owner: %v", err)
	}
	stranger, err := database.CreateUser("pkg_stranger", "pkg_stranger@example.com", "hash", "Stranger", false)
	if err != nil {
		t.Fatalf("CreateUser stranger: %v", err)
	}
	ownerTok := "pgt_pkg_owner"
	strangerTok := "pgt_pkg_stranger"
	_, _ = database.CreateAccessToken(owner.ID, "tok", ownerTok, "repo,user")
	_, _ = database.CreateAccessToken(stranger.ID, "tok", strangerTok, "repo,user")
	_, _ = database.CreateRepository(owner.ID, "demo-app", "Private app", true)

	ts := httptest.NewServer(Handler(cfg))
	return cfg, ts, owner, stranger, ownerTok, strangerTok, func() {
		ts.Close()
		_ = database.DB.Close()
	}
}

func TestGenericUploadDownloadRBACDedupAndGC(t *testing.T) {
	cfg, ts, _, _, ownerTok, strangerTok, cleanup := setupPackagesTest(t)
	defer cleanup()

	payload := []byte("HELLO_BINARY_PAYLOAD_V1")
	sum256 := sha256.Sum256(payload)
	hex256 := hex.EncodeToString(sum256[:])
	sum1 := sha1.Sum(payload)
	hex1 := hex.EncodeToString(sum1[:])
	sum5 := md5.Sum(payload)
	hex5 := hex.EncodeToString(sum5[:])

	url := ts.URL + "/api/v1/packages/pkg_owner/generic/demo-app/1.0.0/app-linux-amd64.tar.gz"

	// 1. Anonymous write rejected 401; stranger write rejected 403
	reqAnon, _ := http.NewRequest(http.MethodPut, url, bytes.NewReader(payload))
	if resp, err := http.DefaultClient.Do(reqAnon); err != nil || resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("expected 401 anonymous PUT, got err=%v resp=%v", err, resp)
	}
	reqStr, _ := http.NewRequest(http.MethodPut, url, bytes.NewReader(payload))
	reqStr.Header.Set("Authorization", "Bearer "+strangerTok)
	if resp, err := http.DefaultClient.Do(reqStr); err != nil || resp.StatusCode != http.StatusForbidden {
		t.Fatalf("expected 403 stranger PUT, got err=%v resp=%v", err, resp)
	}

	// 2. Owner upload succeeds
	reqPut, _ := http.NewRequest(http.MethodPut, url, bytes.NewReader(payload))
	reqPut.Header.Set("Authorization", "Bearer "+ownerTok)
	respPut, err := http.DefaultClient.Do(reqPut)
	if err != nil {
		t.Fatalf("owner PUT failed: %v", err)
	}
	respPut.Body.Close()
	if respPut.StatusCode != http.StatusCreated {
		t.Fatalf("expected 201 Created, got %d", respPut.StatusCode)
	}

	// 3. Private read denied to stranger, allowed to owner with checksum headers
	reqReadStr, _ := http.NewRequest(http.MethodGet, url, nil)
	reqReadStr.Header.Set("Authorization", "Bearer "+strangerTok)
	if resp, _ := http.DefaultClient.Do(reqReadStr); resp.StatusCode != http.StatusForbidden {
		resp.Body.Close()
		t.Fatalf("expected 403 for private generic package read by stranger, got %d", resp.StatusCode)
	}

	reqReadOwn, _ := http.NewRequest(http.MethodGet, url, nil)
	reqReadOwn.SetBasicAuth("pkg_owner", ownerTok)
	respGet, err := http.DefaultClient.Do(reqReadOwn)
	if err != nil {
		t.Fatalf("owner GET failed: %v", err)
	}
	gotBody, _ := io.ReadAll(respGet.Body)
	respGet.Body.Close()
	if respGet.StatusCode != http.StatusOK || !bytes.Equal(gotBody, payload) {
		t.Fatalf("GET mismatch: status=%d body=%q", respGet.StatusCode, string(gotBody))
	}
	if respGet.Header.Get("X-Checksum-Sha256") != hex256 || respGet.Header.Get("X-Checksum-Sha1") != hex1 || respGet.Header.Get("X-Checksum-Md5") != hex5 {
		t.Fatalf("unexpected checksum headers: sha256=%s sha1=%s md5=%s",
			respGet.Header.Get("X-Checksum-Sha256"), respGet.Header.Get("X-Checksum-Sha1"), respGet.Header.Get("X-Checksum-Md5"))
	}

	// 4. Upload identical bytes to a second package to verify dedup, then delete first package and verify GC keeps blob
	url2 := ts.URL + "/api/v1/packages/pkg_owner/generic/other-tool/2.0.0/tool.bin"
	reqPut2, _ := http.NewRequest(http.MethodPut, url2, bytes.NewReader(payload))
	reqPut2.Header.Set("Authorization", "Bearer "+ownerTok)
	respPut2, _ := http.DefaultClient.Do(reqPut2)
	respPut2.Body.Close()
	if respPut2.StatusCode != http.StatusCreated {
		t.Fatalf("second upload failed: %d", respPut2.StatusCode)
	}

	reqDel1, _ := http.NewRequest(http.MethodDelete, url, nil)
	reqDel1.Header.Set("Authorization", "Bearer "+ownerTok)
	respDel1, _ := http.DefaultClient.Do(reqDel1)
	respDel1.Body.Close()
	if respDel1.StatusCode != http.StatusOK {
		t.Fatalf("delete file1 failed: %d", respDel1.StatusCode)
	}

	rep1, err := RunPackageGarbageCollection(cfg)
	if err != nil || rep1.BlobsDeleted != 0 {
		t.Fatalf("expected GC to keep deduplicated blob while tool.bin still references it, got %+v err=%v", rep1, err)
	}

	// Now delete tool.bin and verify GC deletes the orphaned blob
	reqDel2, _ := http.NewRequest(http.MethodDelete, url2, nil)
	reqDel2.Header.Set("Authorization", "Bearer "+ownerTok)
	respDel2, _ := http.DefaultClient.Do(reqDel2)
	respDel2.Body.Close()

	rep2, err := RunPackageGarbageCollection(cfg)
	if err != nil || rep2.BlobsDeleted != 1 || rep2.BytesFreed != int64(len(payload)) {
		t.Fatalf("expected GC to reclaim 1 blob (%d bytes), got %+v err=%v", len(payload), rep2, err)
	}
}

func TestMavenRepositorySidecarsAndMetadata(t *testing.T) {
	_, ts, _, _, ownerTok, _, cleanup := setupPackagesTest(t)
	defer cleanup()

	base := ts.URL + "/api/v1/packages/pkg_owner/maven/com/acme/orders-service/1.0.0"
	jarBytes := []byte("PK\x03\x04FAKE_SPRING_BOOT_JAR")
	pomBytes := []byte("<project><groupId>com.acme</groupId><artifactId>orders-service</artifactId><version>1.0.0</version><description>Order service artifact</description></project>")

	put := func(u string, body []byte, want int) {
		t.Helper()
		req, _ := http.NewRequest(http.MethodPut, u, bytes.NewReader(body))
		req.SetBasicAuth("pkg_owner", ownerTok)
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatalf("PUT %s: %v", u, err)
		}
		resp.Body.Close()
		if resp.StatusCode != want {
			t.Fatalf("PUT %s: want %d got %d", u, want, resp.StatusCode)
		}
	}

	put(base+"/orders-service-1.0.0.pom", pomBytes, http.StatusCreated)
	put(base+"/orders-service-1.0.0.jar", jarBytes, http.StatusCreated)

	jarSha1 := sha1.Sum(jarBytes)
	put(base+"/orders-service-1.0.0.jar.sha1", []byte(hex.EncodeToString(jarSha1[:])), http.StatusCreated)
	put(base+"/orders-service-1.0.0.jar.sha1", []byte("0000000000000000000000000000000000000000"), http.StatusBadRequest)

	// Fetch maven-metadata.xml and its sha256 sidecar
	reqMeta, _ := http.NewRequest(http.MethodGet, ts.URL+"/api/v1/packages/pkg_owner/maven/com/acme/orders-service/maven-metadata.xml", nil)
	reqMeta.SetBasicAuth("pkg_owner", ownerTok)
	respMeta, err := http.DefaultClient.Do(reqMeta)
	if err != nil {
		t.Fatalf("GET maven-metadata.xml: %v", err)
	}
	metaXML, _ := io.ReadAll(respMeta.Body)
	respMeta.Body.Close()
	if respMeta.StatusCode != http.StatusOK || !strings.Contains(string(metaXML), "<version>1.0.0</version>") || !strings.Contains(string(metaXML), "<groupId>com.acme</groupId>") {
		t.Fatalf("unexpected maven-metadata.xml (%d): %s", respMeta.StatusCode, string(metaXML))
	}

	reqMetaSum, _ := http.NewRequest(http.MethodGet, ts.URL+"/api/v1/packages/pkg_owner/maven/com/acme/orders-service/maven-metadata.xml.sha256", nil)
	reqMetaSum.SetBasicAuth("pkg_owner", ownerTok)
	respMetaSum, _ := http.DefaultClient.Do(reqMetaSum)
	gotMetaSum, _ := io.ReadAll(respMetaSum.Body)
	respMetaSum.Body.Close()
	wantMetaSum := sha256.Sum256(metaXML)
	if string(gotMetaSum) != hex.EncodeToString(wantMetaSum[:]) {
		t.Fatalf("maven-metadata.xml.sha256 mismatch: got %q want %q", string(gotMetaSum), hex.EncodeToString(wantMetaSum[:]))
	}
}

func TestNPMRegistryPublishAndFetch(t *testing.T) {
	_, ts, _, _, ownerTok, _, cleanup := setupPackagesTest(t)
	defer cleanup()

	tgz := []byte("GZIP_TARBALL_CONTENT")
	payload := map[string]any{
		"name":        "@acme/ui-kit",
		"description": "UI kit",
		"dist-tags":   map[string]string{"latest": "2.1.0"},
		"versions": map[string]any{
			"2.1.0": map[string]any{
				"name":        "@acme/ui-kit",
				"version":     "2.1.0",
				"description": "UI kit",
			},
		},
		"_attachments": map[string]any{
			"ui-kit-2.1.0.tgz": map[string]any{
				"content_type": "application/octet-stream",
				"data":         base64.StdEncoding.EncodeToString(tgz),
			},
		},
	}
	raw, _ := json.Marshal(payload)

	reqPut, _ := http.NewRequest(http.MethodPut, ts.URL+"/api/v1/packages/pkg_owner/npm/@acme/ui-kit", bytes.NewReader(raw))
	reqPut.Header.Set("Authorization", "Bearer "+ownerTok)
	respPut, err := http.DefaultClient.Do(reqPut)
	if err != nil || respPut.StatusCode != http.StatusCreated {
		t.Fatalf("npm PUT failed: err=%v resp=%v", err, respPut)
	}
	respPut.Body.Close()

	reqGet, _ := http.NewRequest(http.MethodGet, ts.URL+"/api/v1/packages/pkg_owner/npm/@acme/ui-kit", nil)
	reqGet.Header.Set("Authorization", "Bearer "+ownerTok)
	respGet, _ := http.DefaultClient.Do(reqGet)
	var packument struct {
		DistTags map[string]string `json:"dist-tags"`
		Versions map[string]struct {
			Dist struct {
				Tarball string `json:"tarball"`
			} `json:"dist"`
		} `json:"versions"`
	}
	_ = json.NewDecoder(respGet.Body).Decode(&packument)
	respGet.Body.Close()
	if packument.DistTags["latest"] != "2.1.0" || packument.Versions["2.1.0"].Dist.Tarball == "" {
		t.Fatalf("unexpected npm packument: %+v", packument)
	}

	reqTgz, _ := http.NewRequest(http.MethodGet, packument.Versions["2.1.0"].Dist.Tarball, nil)
	reqTgz.Header.Set("Authorization", "Bearer "+ownerTok)
	respTgz, _ := http.DefaultClient.Do(reqTgz)
	gotTgz, _ := io.ReadAll(respTgz.Body)
	respTgz.Body.Close()
	if respTgz.StatusCode != http.StatusOK || !bytes.Equal(gotTgz, tgz) {
		t.Fatalf("npm tarball mismatch: status=%d body=%q", respTgz.StatusCode, string(gotTgz))
	}
}

func TestPyPIAndGoProxy(t *testing.T) {
	_, ts, _, _, ownerTok, _, cleanup := setupPackagesTest(t)
	defer cleanup()

	// PyPI twine multipart upload
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	_ = mw.WriteField("name", "my_helper")
	_ = mw.WriteField("version", "0.3.1")
	_ = mw.WriteField("summary", "Helper lib")
	fw, _ := mw.CreateFormFile("content", "my_helper-0.3.1-py3-none-any.whl")
	whlBytes := []byte("WHEEL_ZIP_BYTES")
	_, _ = fw.Write(whlBytes)
	_ = mw.Close()

	reqPy, _ := http.NewRequest(http.MethodPost, ts.URL+"/api/v1/packages/pkg_owner/pypi/", &buf)
	reqPy.Header.Set("Content-Type", mw.FormDataContentType())
	reqPy.Header.Set("Authorization", "Bearer "+ownerTok)
	respPy, err := http.DefaultClient.Do(reqPy)
	if err != nil || respPy.StatusCode != http.StatusOK {
		t.Fatalf("PyPI upload failed: err=%v resp=%v", err, respPy)
	}
	respPy.Body.Close()

	reqSimple, _ := http.NewRequest(http.MethodGet, ts.URL+"/api/v1/packages/pkg_owner/pypi/simple/my_helper/", nil)
	reqSimple.Header.Set("Authorization", "Bearer "+ownerTok)
	respSimple, _ := http.DefaultClient.Do(reqSimple)
	htmlBody, _ := io.ReadAll(respSimple.Body)
	respSimple.Body.Close()
	if respSimple.StatusCode != http.StatusOK || !strings.Contains(string(htmlBody), "my_helper-0.3.1-py3-none-any.whl#sha256=") {
		t.Fatalf("unexpected PEP 503 index (%d): %s", respSimple.StatusCode, string(htmlBody))
	}

	reqWhl, _ := http.NewRequest(http.MethodGet, ts.URL+"/api/v1/packages/pkg_owner/pypi/files/my-helper/0.3.1/my_helper-0.3.1-py3-none-any.whl", nil)
	reqWhl.Header.Set("Authorization", "Bearer "+ownerTok)
	respWhl, _ := http.DefaultClient.Do(reqWhl)
	gotWhl, _ := io.ReadAll(respWhl.Body)
	respWhl.Body.Close()
	if !bytes.Equal(gotWhl, whlBytes) {
		t.Fatalf("wheel mismatch: got %q", string(gotWhl))
	}

	// Go Module Proxy upload & fetch
	goModBytes := []byte("module progit.local/pkg_owner/sdk\n\ngo 1.23\n")
	goZipBytes := []byte("PK\x03\x04FAKE_GO_MOD_ZIP")
	for suffix, data := range map[string][]byte{".mod": goModBytes, ".zip": goZipBytes} {
		reqGoPut, _ := http.NewRequest(http.MethodPut, ts.URL+"/api/v1/packages/pkg_owner/go/progit.local/pkg_owner/sdk/@v/v1.4.0"+suffix, bytes.NewReader(data))
		reqGoPut.Header.Set("Authorization", "Bearer "+ownerTok)
		respGoPut, _ := http.DefaultClient.Do(reqGoPut)
		respGoPut.Body.Close()
		if respGoPut.StatusCode != http.StatusCreated {
			t.Fatalf("go proxy PUT %s failed: %d", suffix, respGoPut.StatusCode)
		}
	}

	reqList, _ := http.NewRequest(http.MethodGet, ts.URL+"/api/v1/packages/pkg_owner/go/progit.local/pkg_owner/sdk/@v/list", nil)
	reqList.Header.Set("Authorization", "Bearer "+ownerTok)
	respList, _ := http.DefaultClient.Do(reqList)
	listBody, _ := io.ReadAll(respList.Body)
	respList.Body.Close()
	if !strings.Contains(string(listBody), "v1.4.0") {
		t.Fatalf("unexpected go @v/list: %q", string(listBody))
	}

	reqInfo, _ := http.NewRequest(http.MethodGet, ts.URL+"/api/v1/packages/pkg_owner/go/progit.local/pkg_owner/sdk/@v/v1.4.0.info", nil)
	reqInfo.Header.Set("Authorization", "Bearer "+ownerTok)
	respInfo, _ := http.DefaultClient.Do(reqInfo)
	infoBody, _ := io.ReadAll(respInfo.Body)
	respInfo.Body.Close()
	if !strings.Contains(string(infoBody), `"Version":"v1.4.0"`) {
		t.Fatalf("unexpected go .info: %s", string(infoBody))
	}
}
