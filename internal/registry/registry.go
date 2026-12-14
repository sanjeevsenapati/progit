package registry

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"

	"progit.io/progit/internal/auth"
	"progit.io/progit/internal/config"
	"progit.io/progit/internal/database"
)

const (
	maxManifestBytes   = 16 * 1024 * 1024 // 16 MB
	maxBlobUploadBytes = 4 * 1024 * 1024 * 1024
	tokenTTL           = 1 * time.Hour
)

type ociErrorResponse struct {
	Errors []ociErrorItem `json:"errors"`
}

type ociErrorItem struct {
	Code    string `json:"code"`
	Message string `json:"message"`
}

// GCReport captures statistics from container registry garbage collection.
type GCReport struct {
	ExpiredManifests int   `json:"expired_manifests"`
	PrunedTags       int   `json:"pruned_tags"`
	BlobsRemoved     int   `json:"blobs_removed"`
	UploadsRemoved   int   `json:"uploads_removed"`
	BytesReclaimed   int64 `json:"bytes_reclaimed"`
}

func dataBaseDir(cfg *config.Config) string {
	if cfg != nil && cfg.Database.Path != "" {
		return filepath.Dir(cfg.Database.Path)
	}
	if config.App != nil && config.App.Database.Path != "" {
		return filepath.Dir(config.App.Database.Path)
	}
	return "data"
}

func blobsRoot(cfg *config.Config) string {
	return filepath.Join(dataBaseDir(cfg), "registry", "blobs", "sha256")
}

func uploadsRoot(cfg *config.Config) string {
	return filepath.Join(dataBaseDir(cfg), "registry", "uploads")
}

func blobFilePath(cfg *config.Config, digest string) (string, bool) {
	if !isValidSHA256Digest(digest) {
		return "", false
	}
	hexPart := strings.TrimPrefix(digest, "sha256:")
	return filepath.Join(blobsRoot(cfg), hexPart[:2], hexPart), true
}

func isValidSHA256Digest(d string) bool {
	if !strings.HasPrefix(d, "sha256:") {
		return false
	}
	h := strings.TrimPrefix(d, "sha256:")
	if len(h) != 64 {
		return false
	}
	for i := 0; i < len(h); i++ {
		c := h[i]
		if !((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f')) {
			return false
		}
	}
	return true
}

func isValidRepoSegment(s string) bool {
	if s == "" || len(s) > 128 || s == "." || s == ".." || strings.Contains(s, "..") {
		return false
	}
	for i := 0; i < len(s); i++ {
		c := s[i]
		ok := (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') ||
			c == '-' || c == '_' || c == '.' || c == '/'
		if !ok {
			return false
		}
	}
	return true
}

func parseRegistryRepoName(fullName string) (owner, image string, ok bool) {
	fullName = strings.Trim(strings.TrimSpace(fullName), "/")
	if !isValidRepoSegment(fullName) {
		return "", "", false
	}
	parts := strings.SplitN(fullName, "/", 2)
	if len(parts) != 2 || parts[0] == "" || parts[1] == "" {
		return "", "", false
	}
	return parts[0], strings.ToLower(parts[1]), true
}

func registrySigningKey(cfg *config.Config) []byte {
	secret := "progit_registry_default_key"
	if cfg != nil && strings.TrimSpace(cfg.Security.SecretKey) != "" {
		secret = cfg.Security.SecretKey
	} else if config.App != nil && strings.TrimSpace(config.App.Security.SecretKey) != "" {
		secret = config.App.Security.SecretKey
	}
	sum := sha256.Sum256([]byte("progit-registry-jwt:" + secret))
	return sum[:]
}

func mintRegistryToken(cfg *config.Config, userID int64, username string) (string, error) {
	exp := time.Now().Add(tokenTTL).Unix()
	payload := fmt.Sprintf("%d:%s:%d", userID, username, exp)
	mac := hmac.New(sha256.New, registrySigningKey(cfg))
	_, _ = mac.Write([]byte(payload))
	sig := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	raw := base64.RawURLEncoding.EncodeToString([]byte(payload)) + "." + sig
	return raw, nil
}

func verifyRegistryToken(cfg *config.Config, tok string) *database.User {
	parts := strings.SplitN(strings.TrimSpace(tok), ".", 2)
	if len(parts) != 2 {
		return nil
	}
	payloadBytes, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return nil
	}
	mac := hmac.New(sha256.New, registrySigningKey(cfg))
	_, _ = mac.Write(payloadBytes)
	expectedSig := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	if !hmac.Equal([]byte(parts[1]), []byte(expectedSig)) {
		return nil
	}
	fields := strings.SplitN(string(payloadBytes), ":", 3)
	if len(fields) != 3 {
		return nil
	}
	uid, err := strconv.ParseInt(fields[0], 10, 64)
	exp, err2 := strconv.ParseInt(fields[2], 10, 64)
	if err != nil || err2 != nil || time.Now().Unix() > exp {
		return nil
	}
	if uid == 0 {
		// Anonymous guest token (read-only public images)
		return nil
	}
	user, err := database.GetUserByID(uid)
	if err != nil || user == nil || !user.IsActive {
		return nil
	}
	return user
}

func authenticateRegistryRequest(cfg *config.Config, req *http.Request) (*database.User, bool) {
	authHdr := req.Header.Get("Authorization")
	if strings.HasPrefix(authHdr, "Bearer ") {
		raw := strings.TrimSpace(strings.TrimPrefix(authHdr, "Bearer "))
		if u := verifyRegistryToken(cfg, raw); u != nil {
			return u, true
		}
		// Could be a ProGit PAT or ephemeral CI job token sent directly as Bearer
		if u := auth.AuthenticateToken(raw); u != nil {
			return u, true
		}
		// Check if it was an anonymous guest registry token issued by /v2/token
		if strings.Contains(raw, ".") {
			if payloadBytes, err := base64.RawURLEncoding.DecodeString(strings.SplitN(raw, ".", 2)[0]); err == nil && strings.HasPrefix(string(payloadBytes), "0:anonymous:") {
				return nil, true
			}
		}
		return nil, false
	}
	if strings.HasPrefix(authHdr, "Basic ") {
		user, pass, ok := req.BasicAuth()
		if ok {
			if u := auth.AuthenticateBasicCredentials(user, pass); u != nil {
				return u, true
			}
		}
		return nil, false
	}
	u := auth.AuthenticateRequest(req)
	return u, u != nil
}

// CanUserAccessContainerNamespace evaluates read/write/admin access to ownerName/imageName.
func CanUserAccessContainerNamespace(user *database.User, ownerName, imageName string, requireWrite, requireAdmin bool) (ownerID, linkedRepoID int64, defaultVis string, allowed bool) {
	defaultVis = "private"

	existing, err := database.GetContainerRepoByName(ownerName, imageName)
	if err == nil && existing != nil {
		linkedRepoID = existing.RepoID
		ownerID = existing.OwnerID
		defaultVis = existing.Visibility
	}

	// Auto-match backing Git repo if present (either <owner>/<image> or <owner>/<first-segment>)
	baseRepoName := strings.SplitN(imageName, "/", 2)[0]
	linkedRepo, _ := database.GetRepositoryByName(ownerName, imageName)
	if linkedRepo == nil && baseRepoName != imageName {
		linkedRepo, _ = database.GetRepositoryByName(ownerName, baseRepoName)
	}
	if linkedRepo != nil {
		linkedRepoID = linkedRepo.ID
		if existing == nil && !linkedRepo.IsPrivate {
			defaultVis = "public"
		}
	}

	if user != nil && user.IsAdmin {
		return ownerID, linkedRepoID, defaultVis, true
	}

	org, orgErr := database.GetOrgByName(ownerName)
	if orgErr == nil && org != nil {
		ownerID = org.ID
		if requireAdmin {
			return ownerID, linkedRepoID, defaultVis, user != nil && database.IsOrgAdmin(org.ID, user.ID)
		}
		if requireWrite {
			if user == nil {
				return ownerID, linkedRepoID, defaultVis, false
			}
			if linkedRepo != nil && !database.CanUserAccessRepo(user, linkedRepo, true) {
				return ownerID, linkedRepoID, defaultVis, false
			}
			return ownerID, linkedRepoID, defaultVis, database.IsOrgMember(org.ID, user.ID)
		}
		// Read
		if existing != nil && existing.Visibility == "public" {
			return ownerID, linkedRepoID, defaultVis, true
		}
		if existing == nil && linkedRepo != nil && !linkedRepo.IsPrivate {
			return ownerID, linkedRepoID, defaultVis, true
		}
		return ownerID, linkedRepoID, defaultVis, user != nil && (database.IsOrgMember(org.ID, user.ID) || (linkedRepo != nil && database.CanUserAccessRepo(user, linkedRepo, false)))
	}

	ownerUser, userErr := database.GetUserByUsername(ownerName)
	if userErr == nil && ownerUser != nil {
		ownerID = ownerUser.ID
		if requireAdmin {
			return ownerID, linkedRepoID, defaultVis, user != nil && user.ID == ownerUser.ID
		}
		if requireWrite {
			if user == nil {
				return ownerID, linkedRepoID, defaultVis, false
			}
			if user.ID == ownerUser.ID {
				return ownerID, linkedRepoID, defaultVis, true
			}
			return ownerID, linkedRepoID, defaultVis, linkedRepo != nil && database.CanUserAccessRepo(user, linkedRepo, true)
		}
		if existing != nil && existing.Visibility == "public" {
			return ownerID, linkedRepoID, defaultVis, true
		}
		if existing == nil && linkedRepo != nil && !linkedRepo.IsPrivate {
			return ownerID, linkedRepoID, defaultVis, true
		}
		return ownerID, linkedRepoID, defaultVis, user != nil && (user.ID == ownerUser.ID || (linkedRepo != nil && database.CanUserAccessRepo(user, linkedRepo, false)))
	}

	return 0, 0, defaultVis, false
}

func requestScheme(req *http.Request) string {
	if proto := req.Header.Get("X-Forwarded-Proto"); proto != "" {
		return proto
	}
	if req.TLS != nil {
		return "https"
	}
	return "http"
}

func requestHost(req *http.Request) string {
	if host := req.Header.Get("X-Forwarded-Host"); host != "" {
		return host
	}
	return req.Host
}

func writeOCIError(w http.ResponseWriter, status int, code, msg string) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Docker-Distribution-Api-Version", "registry/2.0")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(ociErrorResponse{
		Errors: []ociErrorItem{{Code: code, Message: msg}},
	})
}

func writeOCIUnauthorized(w http.ResponseWriter, req *http.Request, scope string) {
	realm := fmt.Sprintf("%s://%s/v2/token", requestScheme(req), requestHost(req))
	hdr := fmt.Sprintf(`Bearer realm="%s",service="progit-registry"`, realm)
	if scope != "" {
		hdr += fmt.Sprintf(`,scope="%s"`, scope)
	}
	w.Header().Set("WWW-Authenticate", hdr)
	writeOCIError(w, http.StatusUnauthorized, "UNAUTHORIZED", "authentication required")
}

// Handler returns the HTTP handler for Docker Registry HTTP API v2 / OCI Distribution Spec.
func Handler(cfg *config.Config) http.HandlerFunc {
	return func(w http.ResponseWriter, req *http.Request) {
		w.Header().Set("Docker-Distribution-Api-Version", "registry/2.0")
		path := req.URL.Path

		// 1. Token exchange endpoint (/v2/token)
		if path == "/v2/token" || path == "/v2/token/" {
			handleRegistryToken(cfg, w, req)
			return
		}

		// 2. Registry API root ping (/v2 or /v2/)
		if path == "/v2" || path == "/v2/" {
			user, hasAuth := authenticateRegistryRequest(cfg, req)
			if !hasAuth && user == nil {
				writeOCIUnauthorized(w, req, "")
				return
			}
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte("{}"))
			return
		}

		// 3. Catalog (/v2/_catalog)
		if path == "/v2/_catalog" {
			handleCatalog(cfg, w, req)
			return
		}

		rest := strings.TrimPrefix(path, "/v2/")
		user, _ := authenticateRegistryRequest(cfg, req)

		// 4. Tags list: <name>/tags/list
		if strings.HasSuffix(rest, "/tags/list") {
			repoFull := strings.TrimSuffix(rest, "/tags/list")
			handleListTags(cfg, w, req, user, repoFull)
			return
		}

		// 5. Blob uploads: <name>/blobs/uploads or <name>/blobs/uploads/<uuid>
		if idx := strings.Index(rest, "/blobs/uploads"); idx != -1 {
			repoFull := rest[:idx]
			tail := strings.TrimPrefix(rest[idx+len("/blobs/uploads"):], "/")
			if tail == "" {
				handleStartBlobUpload(cfg, w, req, user, repoFull)
			} else {
				handleChunkedBlobUpload(cfg, w, req, user, repoFull, tail)
			}
			return
		}

		// 6. Blobs GET/HEAD: <name>/blobs/<digest>
		if idx := strings.Index(rest, "/blobs/"); idx != -1 {
			repoFull := rest[:idx]
			digest := rest[idx+len("/blobs/"):]
			handleBlobAccess(cfg, w, req, user, repoFull, digest)
			return
		}

		// 7. Manifests GET/HEAD/PUT/DELETE: <name>/manifests/<reference>
		if idx := strings.Index(rest, "/manifests/"); idx != -1 {
			repoFull := rest[:idx]
			ref := rest[idx+len("/manifests/"):]
			handleManifest(cfg, w, req, user, repoFull, ref)
			return
		}

		writeOCIError(w, http.StatusNotFound, "UNSUPPORTED", "registry endpoint not found")
	}
}

func handleRegistryToken(cfg *config.Config, w http.ResponseWriter, req *http.Request) {
	var user *database.User

	if req.Method == http.MethodPost {
		_ = req.ParseForm()
		if tok := req.FormValue("refresh_token"); tok != "" {
			user = auth.AuthenticateToken(tok)
		}
		if user == nil && req.FormValue("username") != "" && req.FormValue("password") != "" {
			user = auth.AuthenticateBasicCredentials(req.FormValue("username"), req.FormValue("password"))
		}
	}

	if user == nil {
		if uname, pass, ok := req.BasicAuth(); ok {
			user = auth.AuthenticateBasicCredentials(uname, pass)
		}
	}
	if user == nil {
		authHdr := req.Header.Get("Authorization")
		if strings.HasPrefix(authHdr, "Bearer ") {
			user = auth.AuthenticateToken(strings.TrimPrefix(authHdr, "Bearer "))
		}
	}

	scope := req.URL.Query().Get("scope")
	if scope == "" {
		scope = req.FormValue("scope")
	}

	// If explicit credentials were supplied and failed, return 401
	_, _, hasBasic := req.BasicAuth()
	if user == nil && (hasBasic || req.FormValue("password") != "") {
		writeOCIError(w, http.StatusUnauthorized, "UNAUTHORIZED", "invalid credentials")
		return
	}

	// Validate scope if push is requested or private image read is requested without credentials
	if strings.HasPrefix(scope, "repository:") {
		parts := strings.SplitN(strings.TrimPrefix(scope, "repository:"), ":", 2)
		repoFull := parts[0]
		actionsList := ""
		if len(parts) > 1 {
			actionsList = parts[1]
		}
		owner, img, ok := parseRegistryRepoName(repoFull)
		if !ok {
			writeOCIError(w, http.StatusBadRequest, "NAME_INVALID", "repository name must be owner/image")
			return
		}
		needsPush := strings.Contains(actionsList, "push") || strings.Contains(actionsList, "*")
		needsDelete := strings.Contains(actionsList, "delete")
		_, _, _, allowed := CanUserAccessContainerNamespace(user, owner, img, needsPush, needsDelete)
		if !allowed {
			if user == nil {
				writeOCIError(w, http.StatusUnauthorized, "UNAUTHORIZED", "authentication required for repository access")
			} else {
				writeOCIError(w, http.StatusForbidden, "DENIED", "insufficient permissions")
			}
			return
		}
	}

	var uid int64
	uname := "anonymous"
	if user != nil {
		uid = user.ID
		uname = user.Username
	}
	signed, err := mintRegistryToken(cfg, uid, uname)
	if err != nil {
		writeOCIError(w, http.StatusInternalServerError, "UNKNOWN", err.Error())
		return
	}

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	_ = json.NewEncoder(w).Encode(map[string]any{
		"token":        signed,
		"access_token": signed,
		"expires_in":   int(tokenTTL.Seconds()),
		"issued_at":    time.Now().UTC().Format(time.RFC3339),
	})
}

func handleCatalog(cfg *config.Config, w http.ResponseWriter, req *http.Request) {
	user, _ := authenticateRegistryRequest(cfg, req)
	repos, err := database.ListContainerRepos("", 0, "")
	if err != nil {
		writeOCIError(w, http.StatusInternalServerError, "UNKNOWN", err.Error())
		return
	}
	names := make([]string, 0, len(repos))
	for _, r := range repos {
		_, _, _, allowed := CanUserAccessContainerNamespace(user, r.OwnerName, r.Name, false, false)
		if allowed {
			names = append(names, r.FullName)
		}
	}
	sort.Strings(names)
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	_ = json.NewEncoder(w).Encode(map[string]any{"repositories": names})
}

func handleListTags(cfg *config.Config, w http.ResponseWriter, req *http.Request, user *database.User, repoFull string) {
	owner, img, ok := parseRegistryRepoName(repoFull)
	if !ok {
		writeOCIError(w, http.StatusBadRequest, "NAME_INVALID", "invalid repository name")
		return
	}
	_, _, _, allowed := CanUserAccessContainerNamespace(user, owner, img, false, false)
	if !allowed {
		writeOCIUnauthorized(w, req, fmt.Sprintf("repository:%s:pull", repoFull))
		return
	}
	crepo, err := database.GetContainerRepoByName(owner, img)
	if err != nil || crepo == nil {
		writeOCIError(w, http.StatusNotFound, "NAME_UNKNOWN", "repository name not known")
		return
	}
	tags, _ := database.ListContainerTags(crepo.ID)
	tagNames := make([]string, 0, len(tags))
	for _, t := range tags {
		tagNames = append(tagNames, t.Tag)
	}
	sort.Strings(tagNames)
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	_ = json.NewEncoder(w).Encode(map[string]any{
		"name": crepo.FullName,
		"tags": tagNames,
	})
}

func handleBlobAccess(cfg *config.Config, w http.ResponseWriter, req *http.Request, user *database.User, repoFull, digest string) {
	owner, img, ok := parseRegistryRepoName(repoFull)
	if !ok {
		writeOCIError(w, http.StatusBadRequest, "NAME_INVALID", "invalid repository name")
		return
	}
	_, _, _, allowed := CanUserAccessContainerNamespace(user, owner, img, false, false)
	if !allowed {
		writeOCIUnauthorized(w, req, fmt.Sprintf("repository:%s:pull", repoFull))
		return
	}
	if req.Method != http.MethodGet && req.Method != http.MethodHead {
		writeOCIError(w, http.StatusMethodNotAllowed, "UNSUPPORTED", "method not allowed")
		return
	}

	bPath, ok := blobFilePath(cfg, digest)
	if !ok {
		writeOCIError(w, http.StatusBadRequest, "DIGEST_INVALID", "invalid blob digest")
		return
	}
	st, err := os.Stat(bPath)
	if err != nil {
		writeOCIError(w, http.StatusNotFound, "BLOB_UNKNOWN", "blob unknown to registry")
		return
	}

	w.Header().Set("Docker-Content-Digest", digest)
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Length", strconv.FormatInt(st.Size(), 10))
	w.Header().Set("Accept-Ranges", "bytes")
	if req.Method == http.MethodHead {
		w.WriteHeader(http.StatusOK)
		return
	}
	http.ServeFile(w, req, bPath)
}

func handleStartBlobUpload(cfg *config.Config, w http.ResponseWriter, req *http.Request, user *database.User, repoFull string) {
	owner, img, ok := parseRegistryRepoName(repoFull)
	if !ok {
		writeOCIError(w, http.StatusBadRequest, "NAME_INVALID", "invalid repository name")
		return
	}
	_, _, _, allowed := CanUserAccessContainerNamespace(user, owner, img, true, false)
	if !allowed {
		writeOCIUnauthorized(w, req, fmt.Sprintf("repository:%s:push,pull", repoFull))
		return
	}
	if req.Method != http.MethodPost {
		writeOCIError(w, http.StatusMethodNotAllowed, "UNSUPPORTED", "POST required")
		return
	}

	// Cross-repo blob mount (?mount=<digest>&from=<source>)
	if mountDigest := req.URL.Query().Get("mount"); mountDigest != "" {
		fromRepo := req.URL.Query().Get("from")
		fromOwner, fromImg, fOk := parseRegistryRepoName(fromRepo)
		if fOk {
			_, _, _, canReadFrom := CanUserAccessContainerNamespace(user, fromOwner, fromImg, false, false)
			if canReadFrom {
				if bPath, valid := blobFilePath(cfg, mountDigest); valid {
					if _, err := os.Stat(bPath); err == nil {
						w.Header().Set("Location", fmt.Sprintf("/v2/%s/%s/blobs/%s", owner, img, mountDigest))
						w.Header().Set("Docker-Content-Digest", mountDigest)
						w.WriteHeader(http.StatusCreated)
						return
					}
				}
			}
		}
	}

	if err := os.MkdirAll(uploadsRoot(cfg), 0750); err != nil {
		writeOCIError(w, http.StatusInternalServerError, "UNKNOWN", err.Error())
		return
	}
	uuid := newUploadUUID()
	upPath := filepath.Join(uploadsRoot(cfg), uuid)
	f, err := os.OpenFile(upPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0640)
	if err != nil {
		writeOCIError(w, http.StatusInternalServerError, "UNKNOWN", err.Error())
		return
	}
	_ = f.Close()

	// Single-request monolithic upload (?digest=sha256:...)
	if digest := req.URL.Query().Get("digest"); digest != "" {
		finalizeBlobUpload(cfg, w, req, owner, img, uuid, digest)
		return
	}

	w.Header().Set("Location", fmt.Sprintf("/v2/%s/%s/blobs/uploads/%s", owner, img, uuid))
	w.Header().Set("Range", "0-0")
	w.Header().Set("Docker-Upload-UUID", uuid)
	w.WriteHeader(http.StatusAccepted)
}

func handleChunkedBlobUpload(cfg *config.Config, w http.ResponseWriter, req *http.Request, user *database.User, repoFull, uuid string) {
	owner, img, ok := parseRegistryRepoName(repoFull)
	if !ok {
		writeOCIError(w, http.StatusBadRequest, "NAME_INVALID", "invalid repository name")
		return
	}
	_, _, _, allowed := CanUserAccessContainerNamespace(user, owner, img, true, false)
	if !allowed {
		writeOCIUnauthorized(w, req, fmt.Sprintf("repository:%s:push,pull", repoFull))
		return
	}
	if !isValidUploadUUID(uuid) {
		writeOCIError(w, http.StatusNotFound, "BLOB_UPLOAD_UNKNOWN", "unknown upload id")
		return
	}
	upPath := filepath.Join(uploadsRoot(cfg), uuid)
	st, err := os.Stat(upPath)
	if err != nil {
		writeOCIError(w, http.StatusNotFound, "BLOB_UPLOAD_UNKNOWN", "blob upload unknown to registry")
		return
	}

	switch req.Method {
	case http.MethodGet:
		end := st.Size() - 1
		if end < 0 {
			end = 0
		}
		w.Header().Set("Location", fmt.Sprintf("/v2/%s/%s/blobs/uploads/%s", owner, img, uuid))
		w.Header().Set("Range", fmt.Sprintf("0-%d", end))
		w.Header().Set("Docker-Upload-UUID", uuid)
		w.WriteHeader(http.StatusNoContent)

	case http.MethodDelete:
		_ = os.Remove(upPath)
		w.WriteHeader(http.StatusNoContent)

	case http.MethodPatch:
		written, err := appendUploadChunk(upPath, st.Size(), req)
		if err != nil {
			writeOCIError(w, http.StatusRequestedRangeNotSatisfiable, "BLOB_UPLOAD_INVALID", err.Error())
			return
		}
		end := written - 1
		if end < 0 {
			end = 0
		}
		w.Header().Set("Location", fmt.Sprintf("/v2/%s/%s/blobs/uploads/%s", owner, img, uuid))
		w.Header().Set("Range", fmt.Sprintf("0-%d", end))
		w.Header().Set("Docker-Upload-UUID", uuid)
		w.WriteHeader(http.StatusAccepted)

	case http.MethodPut:
		digest := req.URL.Query().Get("digest")
		finalizeBlobUpload(cfg, w, req, owner, img, uuid, digest)

	default:
		writeOCIError(w, http.StatusMethodNotAllowed, "UNSUPPORTED", "method not allowed")
	}
}

func appendUploadChunk(upPath string, curSize int64, req *http.Request) (int64, error) {
	if cr := req.Header.Get("Content-Range"); cr != "" {
		// Standard format "<start>-<end>"
		parts := strings.SplitN(cr, "-", 2)
		if len(parts) == 2 {
			start, err := strconv.ParseInt(strings.TrimSpace(parts[0]), 10, 64)
			if err == nil && start != curSize {
				return curSize, fmt.Errorf("invalid range offset %d != %d", start, curSize)
			}
		}
	}

	f, err := os.OpenFile(upPath, os.O_WRONLY|os.O_APPEND, 0640)
	if err != nil {
		return curSize, err
	}
	defer f.Close()

	n, err := io.Copy(f, http.MaxBytesReader(nil, req.Body, maxBlobUploadBytes))
	if err != nil {
		return curSize, err
	}
	return curSize + n, nil
}

func finalizeBlobUpload(cfg *config.Config, w http.ResponseWriter, req *http.Request, owner, img, uuid, digest string) {
	upPath := filepath.Join(uploadsRoot(cfg), uuid)
	defer os.Remove(upPath)

	if !isValidSHA256Digest(digest) {
		writeOCIError(w, http.StatusBadRequest, "DIGEST_INVALID", "valid sha256 digest query param required")
		return
	}

	st, err := os.Stat(upPath)
	if err != nil {
		writeOCIError(w, http.StatusNotFound, "BLOB_UPLOAD_UNKNOWN", "upload not found")
		return
	}

	if req.Body != nil {
		if _, err := appendUploadChunk(upPath, st.Size(), req); err != nil {
			writeOCIError(w, http.StatusBadRequest, "BLOB_UPLOAD_INVALID", err.Error())
			return
		}
	}

	f, err := os.Open(upPath)
	if err != nil {
		writeOCIError(w, http.StatusInternalServerError, "UNKNOWN", err.Error())
		return
	}
	h := sha256.New()
	_, copyErr := io.Copy(h, f)
	_ = f.Close()
	if copyErr != nil {
		writeOCIError(w, http.StatusInternalServerError, "UNKNOWN", copyErr.Error())
		return
	}

	computed := "sha256:" + hex.EncodeToString(h.Sum(nil))
	if computed != digest {
		writeOCIError(w, http.StatusBadRequest, "DIGEST_INVALID", fmt.Sprintf("digest mismatch: got %s want %s", computed, digest))
		return
	}

	destPath, _ := blobFilePath(cfg, digest)
	if err := os.MkdirAll(filepath.Dir(destPath), 0750); err != nil {
		writeOCIError(w, http.StatusInternalServerError, "UNKNOWN", err.Error())
		return
	}
	if _, err := os.Stat(destPath); errors.Is(err, os.ErrNotExist) {
		if err := os.Rename(upPath, destPath); err != nil {
			// Fallback copy across filesystems if /tmp vs /data
			if cErr := copyFileAtomic(upPath, destPath); cErr != nil {
				writeOCIError(w, http.StatusInternalServerError, "UNKNOWN", cErr.Error())
				return
			}
		}
	}

	w.Header().Set("Location", fmt.Sprintf("/v2/%s/%s/blobs/%s", owner, img, digest))
	w.Header().Set("Docker-Content-Digest", digest)
	w.WriteHeader(http.StatusCreated)
}

func copyFileAtomic(src, dst string) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	tmp := dst + ".tmp"
	out, err := os.OpenFile(tmp, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0640)
	if err != nil {
		return err
	}
	_, err = io.Copy(out, in)
	_ = out.Close()
	if err != nil {
		_ = os.Remove(tmp)
		return err
	}
	return os.Rename(tmp, dst)
}

type ociManifestJSON struct {
	SchemaVersion int    `json:"schemaVersion"`
	MediaType     string `json:"mediaType"`
	Config        *struct {
		MediaType string `json:"mediaType"`
		Size      int64  `json:"size"`
		Digest    string `json:"digest"`
	} `json:"config"`
	Layers []struct {
		MediaType string `json:"mediaType"`
		Size      int64  `json:"size"`
		Digest    string `json:"digest"`
	} `json:"layers"`
	Manifests []struct {
		MediaType string `json:"mediaType"`
		Size      int64  `json:"size"`
		Digest    string `json:"digest"`
		Platform  *struct {
			Architecture string `json:"architecture"`
			OS           string `json:"os"`
		} `json:"platform"`
	} `json:"manifests"`
}

func handleManifest(cfg *config.Config, w http.ResponseWriter, req *http.Request, user *database.User, repoFull, ref string) {
	owner, img, ok := parseRegistryRepoName(repoFull)
	if !ok {
		writeOCIError(w, http.StatusBadRequest, "NAME_INVALID", "invalid repository name")
		return
	}
	requireWrite := req.Method == http.MethodPut || req.Method == http.MethodDelete
	ownerID, linkedRepoID, defaultVis, allowed := CanUserAccessContainerNamespace(user, owner, img, requireWrite, req.Method == http.MethodDelete)
	if !allowed {
		scopeAction := "pull"
		if requireWrite {
			scopeAction = "push,pull"
		}
		writeOCIUnauthorized(w, req, fmt.Sprintf("repository:%s:%s", repoFull, scopeAction))
		return
	}

	switch req.Method {
	case http.MethodHead, http.MethodGet:
		crepo, err := database.GetContainerRepoByName(owner, img)
		if err != nil || crepo == nil {
			writeOCIError(w, http.StatusNotFound, "MANIFEST_UNKNOWN", "repository not found")
			return
		}
		m, err := database.GetContainerManifestByRef(crepo.ID, ref)
		if err != nil || m == nil {
			writeOCIError(w, http.StatusNotFound, "MANIFEST_UNKNOWN", "manifest unknown")
			return
		}
		mt := m.MediaType
		if mt == "" {
			mt = "application/vnd.docker.distribution.manifest.v2+json"
		}
		w.Header().Set("Content-Type", mt)
		w.Header().Set("Docker-Content-Digest", m.Digest)
		w.Header().Set("Content-Length", strconv.Itoa(len(m.RawJSON)))
		if req.Method == http.MethodHead {
			w.WriteHeader(http.StatusOK)
			return
		}
		database.IncrementContainerRepoPulls(crepo.ID)
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(m.RawJSON))

	case http.MethodDelete:
		crepo, err := database.GetContainerRepoByName(owner, img)
		if err != nil || crepo == nil {
			writeOCIError(w, http.StatusNotFound, "NAME_UNKNOWN", "repository not found")
			return
		}
		if err := database.DeleteContainerRef(crepo.ID, ref); err != nil {
			writeOCIError(w, http.StatusInternalServerError, "UNKNOWN", err.Error())
			return
		}
		w.WriteHeader(http.StatusAccepted)

	case http.MethodPut:
		rawBytes, err := io.ReadAll(io.LimitReader(req.Body, maxManifestBytes+1))
		if err != nil {
			writeOCIError(w, http.StatusBadRequest, "MANIFEST_INVALID", err.Error())
			return
		}
		if len(rawBytes) > maxManifestBytes {
			writeOCIError(w, http.StatusRequestEntityTooLarge, "MANIFEST_INVALID", "manifest exceeds 16MB limit")
			return
		}

		var parsed ociManifestJSON
		if err := json.Unmarshal(rawBytes, &parsed); err != nil {
			writeOCIError(w, http.StatusBadRequest, "MANIFEST_INVALID", "invalid manifest JSON")
			return
		}

		sum := sha256.Sum256(rawBytes)
		computedDigest := "sha256:" + hex.EncodeToString(sum[:])

		mediaType := parsed.MediaType
		if mediaType == "" {
			mediaType = strings.TrimSpace(strings.SplitN(req.Header.Get("Content-Type"), ";", 2)[0])
		}
		if mediaType == "" {
			mediaType = "application/vnd.oci.image.manifest.v1+json"
		}

		var refs []database.BlobRefEntry
		var totalSize int64
		var configDigest, arch, osName string
		isIndex := len(parsed.Manifests) > 0

		if parsed.Config != nil && parsed.Config.Digest != "" {
			bPath, ok := blobFilePath(cfg, parsed.Config.Digest)
			if !ok {
				writeOCIError(w, http.StatusBadRequest, "MANIFEST_BLOB_UNKNOWN", "invalid config digest")
				return
			}
			if _, err := os.Stat(bPath); err != nil {
				writeOCIError(w, http.StatusBadRequest, "MANIFEST_BLOB_UNKNOWN", "config blob missing: "+parsed.Config.Digest)
				return
			}
			configDigest = parsed.Config.Digest
			refs = append(refs, database.BlobRefEntry{Digest: configDigest, Size: parsed.Config.Size})
			totalSize += parsed.Config.Size

			// Read config blob for architecture + os metadata
			if cfgRaw, rErr := os.ReadFile(bPath); rErr == nil {
				var cfgMeta struct {
					Architecture string `json:"architecture"`
					OS           string `json:"os"`
				}
				if json.Unmarshal(cfgRaw, &cfgMeta) == nil {
					arch = cfgMeta.Architecture
					osName = cfgMeta.OS
				}
			}
		}

		for _, layer := range parsed.Layers {
			bPath, ok := blobFilePath(cfg, layer.Digest)
			if !ok {
				writeOCIError(w, http.StatusBadRequest, "MANIFEST_BLOB_UNKNOWN", "invalid layer digest")
				return
			}
			if _, err := os.Stat(bPath); err != nil {
				writeOCIError(w, http.StatusBadRequest, "MANIFEST_BLOB_UNKNOWN", "layer blob missing: "+layer.Digest)
				return
			}
			refs = append(refs, database.BlobRefEntry{Digest: layer.Digest, Size: layer.Size})
			totalSize += layer.Size
		}

		crepo, err := database.GetOrCreateContainerRepo(owner, ownerID, linkedRepoID, img, defaultVis)
		if err != nil {
			writeOCIError(w, http.StatusInternalServerError, "UNKNOWN", err.Error())
			return
		}

		if isIndex {
			var arches []string
			seenOS := ""
			for _, child := range parsed.Manifests {
				if child.Platform != nil && child.Platform.Architecture != "" && child.Platform.Architecture != "unknown" {
					arches = append(arches, child.Platform.Architecture)
					if seenOS == "" {
						seenOS = child.Platform.OS
					}
				}
				// Aggregate child manifest sizes + blob refs if already uploaded
				if childM, cErr := database.GetContainerManifestByDigest(crepo.ID, child.Digest); cErr == nil && childM != nil {
					totalSize += childM.TotalSizeBytes
				} else {
					totalSize += child.Size
				}
			}
			if len(arches) > 0 {
				arch = strings.Join(arches, ",")
			}
			osName = seenOS
			// Keep refs from child manifests linked cleanly at GC via container_manifests.raw_json check or DB refs
			childRows, _ := database.ListContainerManifests(crepo.ID)
			childRefMap := make(map[string]database.ContainerManifest, len(childRows))
			for _, cm := range childRows {
				childRefMap[cm.Digest] = cm
			}
			for _, child := range parsed.Manifests {
				if cm, ok := childRefMap[child.Digest]; ok {
					var sub ociManifestJSON
					if json.Unmarshal([]byte(cm.RawJSON), &sub) == nil {
						if sub.Config != nil && sub.Config.Digest != "" {
							refs = append(refs, database.BlobRefEntry{Digest: sub.Config.Digest, Size: sub.Config.Size})
						}
						for _, l := range sub.Layers {
							refs = append(refs, database.BlobRefEntry{Digest: l.Digest, Size: l.Size})
						}
					}
				}
			}
		}

		tag := ""
		if strings.HasPrefix(ref, "sha256:") {
			if ref != computedDigest {
				writeOCIError(w, http.StatusBadRequest, "DIGEST_INVALID", "manifest digest mismatch")
				return
			}
		} else {
			tag = ref
		}

		pushedBy := ""
		if user != nil {
			pushedBy = user.Username
		}
		sv := parsed.SchemaVersion
		if sv == 0 {
			sv = 2
		}

		if _, err := database.SaveContainerManifest(
			crepo.ID, computedDigest, mediaType, sv, configDigest, totalSize,
			arch, osName, isIndex, string(rawBytes), pushedBy, "", 0, refs, tag,
		); err != nil {
			writeOCIError(w, http.StatusInternalServerError, "UNKNOWN", err.Error())
			return
		}

		// Apply retention policy automatically when pushing tags (best effort)
		if tag != "" {
			_ = applyRetentionForRepo(crepo)
		}

		w.Header().Set("Location", fmt.Sprintf("/v2/%s/%s/manifests/%s", owner, img, computedDigest))
		w.Header().Set("Docker-Content-Digest", computedDigest)
		w.WriteHeader(http.StatusCreated)

	default:
		writeOCIError(w, http.StatusMethodNotAllowed, "UNSUPPORTED", "method not allowed")
	}
}

func applyRetentionForRepo(crepo *database.ContainerRepository) error {
	pol, err := database.GetContainerRetentionPolicy(crepo.OwnerName)
	if err != nil || pol == nil || pol.KeepLastTags <= 0 {
		return err
	}
	tags, err := database.ListContainerTags(crepo.ID)
	if err != nil || len(tags) <= pol.KeepLastTags {
		return err
	}
	// Protect `latest` and `v*` semver release tags first, prune oldest remaining beyond KeepLastTags
	kept := 0
	for _, t := range tags {
		if t.Tag == "latest" || strings.HasPrefix(t.Tag, "v") {
			kept++
			continue
		}
		if kept < pol.KeepLastTags {
			kept++
			continue
		}
		_ = database.DeleteContainerRef(crepo.ID, t.Tag)
	}
	return nil
}

// RunGarbageCollection enforces retention policies and deletes orphaned container blobs and stale uploads.
func RunGarbageCollection(cfg *config.Config, pruneUntagged bool) (*GCReport, error) {
	report := &GCReport{}
	if database.DB == nil {
		return report, nil
	}

	crepos, err := database.ListContainerRepos("", 0, "")
	if err == nil {
		for _, cr := range crepos {
			pol, _ := database.GetContainerRetentionPolicy(cr.OwnerName)
			beforeTags, _ := database.ListContainerTags(cr.ID)
			_ = applyRetentionForRepo(&cr)
			afterTags, _ := database.ListContainerTags(cr.ID)
			if len(beforeTags) > len(afterTags) {
				report.PrunedTags += len(beforeTags) - len(afterTags)
			}

			expireDays := 7
			if pol != nil {
				expireDays = pol.ExpireUntaggedDays
			}
			// Remove untagged manifests not referenced by any tag or index
			manifests, _ := database.ListContainerManifests(cr.ID)
			taggedManifestIDs := make(map[int64]bool, len(afterTags))
			for _, t := range afterTags {
				taggedManifestIDs[t.ManifestID] = true
			}
			// Protect child manifests referenced by any active manifest index
			indexChildDigests := make(map[string]bool)
			for _, m := range manifests {
				if m.IsIndex && taggedManifestIDs[m.ID] {
					var idx ociManifestJSON
					if json.Unmarshal([]byte(m.RawJSON), &idx) == nil {
						for _, child := range idx.Manifests {
							indexChildDigests[child.Digest] = true
						}
					}
				}
			}
			cutoff := time.Now().Add(-time.Duration(expireDays) * 24 * time.Hour)
			for _, m := range manifests {
				if taggedManifestIDs[m.ID] || indexChildDigests[m.Digest] {
					continue
				}
				if pruneUntagged || expireDays == 0 || m.CreatedAt.Before(cutoff) {
					if err := database.DeleteContainerRef(cr.ID, m.Digest); err == nil {
						report.ExpiredManifests++
					}
				}
			}
		}
	}

	// Clean stale uploads (> 24h)
	upDir := uploadsRoot(cfg)
	if entries, err := os.ReadDir(upDir); err == nil {
		uploadCutoff := time.Now().Add(-24 * time.Hour)
		for _, e := range entries {
			if info, iErr := e.Info(); iErr == nil && !e.IsDir() && info.ModTime().Before(uploadCutoff) {
				_ = os.Remove(filepath.Join(upDir, e.Name()))
				report.UploadsRemoved++
			}
		}
	}

	// Mark-and-sweep unreferenced blobs on disk
	refDigests, err := database.GetReferencedContainerBlobDigests()
	if err != nil {
		return report, err
	}
	bRoot := blobsRoot(cfg)
	if _, err := os.Stat(bRoot); err == nil {
		_ = filepath.Walk(bRoot, func(p string, fi os.FileInfo, werr error) error {
			if werr != nil || fi.IsDir() {
				return werr
			}
			digest := "sha256:" + fi.Name()
			if !refDigests[digest] {
				sz := fi.Size()
				if rmErr := os.Remove(p); rmErr == nil {
					report.BlobsRemoved++
					report.BytesReclaimed += sz
				}
			}
			return nil
		})
	}
	return report, nil
}

func newUploadUUID() string {
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func isValidUploadUUID(u string) bool {
	if len(u) != 32 {
		return false
	}
	for i := 0; i < len(u); i++ {
		c := u[i]
		if !((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f')) {
			return false
		}
	}
	return true
}
