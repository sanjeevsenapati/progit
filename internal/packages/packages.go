package packages

import (
	"crypto/md5"
	"crypto/sha1"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"progit.io/progit/internal/auth"
	"progit.io/progit/internal/config"
	"progit.io/progit/internal/database"
)

// Supported ecosystem format names.
const (
	TypeGeneric = "generic"
	TypeMaven   = "maven"
	TypeNPM     = "npm"
	TypePyPI    = "pypi"
	TypeGo      = "go"
)

// MaxPackageUploadBytes caps incoming package file uploads at 512 MiB.
const MaxPackageUploadBytes int64 = 512 * 1024 * 1024

// GCReport summarizes a mark-and-sweep package blob garbage collection run.
type GCReport struct {
	BlobsChecked int   `json:"blobs_checked"`
	BlobsDeleted int   `json:"blobs_deleted"`
	BytesFreed   int64 `json:"bytes_freed"`
	DurationMs   int64 `json:"duration_ms"`
}

// PublishInput describes a local file to publish directly into the native artifactory.
type PublishInput struct {
	OwnerName     string
	PkgType       string
	Name          string
	Version       string
	Filename      string
	FilePath      string
	ContentType   string
	LinkedRepoID  int64
	CommitSHA     string
	WorkflowRunID int64
	PublisherID   int64
	Visibility    string
	Description   string
	MetadataJSON  string
}

// StoredBlob holds digests and size produced by streaming content into the blob store.
type StoredBlob struct {
	Digest    string
	SHA1      string
	MD5       string
	SizeBytes int64
}

func dataBaseDir(cfg *config.Config) string {
	if cfg != nil {
		if cfg.Database.Path != "" {
			return filepath.Dir(cfg.Database.Path)
		}
		if cfg.Repository.Root != "" {
			return filepath.Dir(cfg.Repository.Root)
		}
	}
	return "data"
}

func blobsRoot(cfg *config.Config) string {
	return filepath.Join(dataBaseDir(cfg), "packages", "blobs", "sha256")
}

func tmpRoot(cfg *config.Config) string {
	return filepath.Join(dataBaseDir(cfg), "packages", "tmp")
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

func blobFilePath(cfg *config.Config, digest string) (string, bool) {
	if !isValidSHA256Digest(digest) {
		return "", false
	}
	h := strings.TrimPrefix(digest, "sha256:")
	return filepath.Join(blobsRoot(cfg), h[:2], h), true
}

// NormalizePkgType canonicalizes a package ecosystem identifier.
func NormalizePkgType(raw string) (string, bool) {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "generic", "raw", "binary":
		return TypeGeneric, true
	case "maven", "maven2", "mvn":
		return TypeMaven, true
	case "npm":
		return TypeNPM, true
	case "pypi", "python", "pip":
		return TypePyPI, true
	case "go", "gomod", "golang":
		return TypeGo, true
	default:
		return "", false
	}
}

// IsValidSegment checks a package/version/filename segment against path traversal and control bytes.
func IsValidSegment(s string, allowSlash bool) bool {
	if s == "" || len(s) > 256 || s == "." || s == ".." {
		return false
	}
	if strings.Contains(s, "..") || strings.ContainsRune(s, '\\') || strings.ContainsRune(s, 0) {
		return false
	}
	if !allowSlash && strings.ContainsRune(s, '/') {
		return false
	}
	for i := 0; i < len(s); i++ {
		if s[i] < 0x20 {
			return false
		}
	}
	return true
}

// StoreBlob streams r once into the content-addressable package blob store and computes SHA-256, SHA-1, and MD5.
func StoreBlob(cfg *config.Config, r io.Reader, maxBytes int64) (*StoredBlob, error) {
	if maxBytes <= 0 {
		maxBytes = MaxPackageUploadBytes
	}
	if err := os.MkdirAll(tmpRoot(cfg), 0o755); err != nil {
		return nil, err
	}
	tmp, err := os.CreateTemp(tmpRoot(cfg), "blob-*.part")
	if err != nil {
		return nil, err
	}
	tmpName := tmp.Name()
	cleanupTmp := true
	defer func() {
		_ = tmp.Close()
		if cleanupTmp {
			_ = os.Remove(tmpName)
		}
	}()

	h256 := sha256.New()
	h1 := sha1.New()
	hmd5 := md5.New()
	mw := io.MultiWriter(tmp, h256, h1, hmd5)

	limited := io.LimitReader(r, maxBytes+1)
	n, err := io.Copy(mw, limited)
	if err != nil {
		return nil, err
	}
	if n > maxBytes {
		return nil, fmt.Errorf("artifact exceeds maximum allowed size (%d bytes)", maxBytes)
	}
	if err := tmp.Close(); err != nil {
		return nil, err
	}

	sum256 := hex.EncodeToString(h256.Sum(nil))
	digest := "sha256:" + sum256
	finalPath, ok := blobFilePath(cfg, digest)
	if !ok {
		return nil, errors.New("invalid computed digest")
	}
	if err := os.MkdirAll(filepath.Dir(finalPath), 0o755); err != nil {
		return nil, err
	}
	// Content-addressable deduplication: keep existing blob if already present.
	if _, statErr := os.Stat(finalPath); statErr == nil {
		return &StoredBlob{
			Digest:    digest,
			SHA1:      hex.EncodeToString(h1.Sum(nil)),
			MD5:       hex.EncodeToString(hmd5.Sum(nil)),
			SizeBytes: n,
		}, nil
	}
	if err := os.Rename(tmpName, finalPath); err != nil {
		return nil, err
	}
	cleanupTmp = false

	return &StoredBlob{
		Digest:    digest,
		SHA1:      hex.EncodeToString(h1.Sum(nil)),
		MD5:       hex.EncodeToString(hmd5.Sum(nil)),
		SizeBytes: n,
	}, nil
}

// OpenBlob opens an immutable package blob for reading.
func OpenBlob(cfg *config.Config, digest string) (*os.File, os.FileInfo, error) {
	p, ok := blobFilePath(cfg, digest)
	if !ok {
		return nil, nil, os.ErrNotExist
	}
	f, err := os.Open(p)
	if err != nil {
		return nil, nil, err
	}
	st, err := f.Stat()
	if err != nil {
		_ = f.Close()
		return nil, nil, err
	}
	return f, st, nil
}

// CanUserAccessPackageNamespace enforces owner/org/linked-repo RBAC on a package namespace.
func CanUserAccessPackageNamespace(user *database.User, ownerName, pkgName string, existing *database.Package, requireWrite, requireAdmin bool) (linkedRepoID int64, defaultVis string, allowed bool) {
	defaultVis = "private"
	if existing != nil {
		linkedRepoID = existing.LinkedRepoID
		if existing.Visibility != "" {
			defaultVis = existing.Visibility
		}
	}

	// Best-effort match to an existing Git repository under ownerName.
	var linkedRepo *database.Repository
	if linkedRepoID > 0 {
		linkedRepo, _ = database.GetRepositoryByID(linkedRepoID)
	}
	if linkedRepo == nil && pkgName != "" {
		candidate := pkgName
		if idx := strings.LastIndex(candidate, ":"); idx >= 0 && idx+1 < len(candidate) {
			candidate = candidate[idx+1:]
		}
		if idx := strings.LastIndex(candidate, "/"); idx >= 0 && idx+1 < len(candidate) {
			candidate = candidate[idx+1:]
		}
		linkedRepo, _ = database.GetRepositoryByName(ownerName, candidate)
	}
	if linkedRepo != nil {
		linkedRepoID = linkedRepo.ID
		if existing == nil && !linkedRepo.IsPrivate {
			defaultVis = "public"
		}
	}

	if user != nil && user.IsAdmin {
		return linkedRepoID, defaultVis, true
	}

	// Internal packages are readable by any authenticated user.
	if !requireWrite && !requireAdmin && existing != nil && existing.Visibility == "internal" && user != nil {
		return linkedRepoID, defaultVis, true
	}

	if org, err := database.GetOrgByName(ownerName); err == nil && org != nil {
		if requireAdmin {
			return linkedRepoID, defaultVis, user != nil && database.IsOrgAdmin(org.ID, user.ID)
		}
		if requireWrite {
			if user == nil {
				return linkedRepoID, defaultVis, false
			}
			if linkedRepo != nil && !database.CanUserAccessRepo(user, linkedRepo, true) {
				return linkedRepoID, defaultVis, false
			}
			return linkedRepoID, defaultVis, database.IsOrgMember(org.ID, user.ID)
		}
		if existing != nil && existing.Visibility == "public" {
			return linkedRepoID, defaultVis, true
		}
		if existing == nil && linkedRepo != nil && !linkedRepo.IsPrivate {
			return linkedRepoID, defaultVis, true
		}
		return linkedRepoID, defaultVis, user != nil && (database.IsOrgMember(org.ID, user.ID) || (linkedRepo != nil && database.CanUserAccessRepo(user, linkedRepo, false)))
	}

	if ownerUser, err := database.GetUserByUsername(ownerName); err == nil && ownerUser != nil {
		if requireAdmin {
			return linkedRepoID, defaultVis, user != nil && user.ID == ownerUser.ID
		}
		if requireWrite {
			if user == nil {
				return linkedRepoID, defaultVis, false
			}
			if user.ID == ownerUser.ID {
				return linkedRepoID, defaultVis, true
			}
			return linkedRepoID, defaultVis, linkedRepo != nil && database.CanUserAccessRepo(user, linkedRepo, true)
		}
		if existing != nil && existing.Visibility == "public" {
			return linkedRepoID, defaultVis, true
		}
		if existing == nil && linkedRepo != nil && !linkedRepo.IsPrivate {
			return linkedRepoID, defaultVis, true
		}
		return linkedRepoID, defaultVis, user != nil && (user.ID == ownerUser.ID || (linkedRepo != nil && database.CanUserAccessRepo(user, linkedRepo, false)))
	}

	return 0, defaultVis, false
}

// PublishFromFile publishes a local file (e.g., from a CI step) directly into the unified blob store and package index.
func PublishFromFile(cfg *config.Config, in PublishInput) (*database.Package, *database.PackageVersion, *database.PackageFile, error) {
	pkgType, ok := NormalizePkgType(in.PkgType)
	if !ok {
		return nil, nil, nil, fmt.Errorf("unsupported package type %q", in.PkgType)
	}
	if !IsValidSegment(in.OwnerName, false) || !IsValidSegment(in.Name, true) || !IsValidSegment(in.Version, false) {
		return nil, nil, nil, errors.New("invalid owner, package name, or version")
	}
	filename := strings.TrimSpace(in.Filename)
	if filename == "" {
		filename = filepath.Base(in.FilePath)
	}
	if !IsValidSegment(filename, false) {
		return nil, nil, nil, errors.New("invalid artifact filename")
	}

	f, err := os.Open(in.FilePath)
	if err != nil {
		return nil, nil, nil, err
	}
	defer f.Close()

	blob, err := StoreBlob(cfg, f, MaxPackageUploadBytes)
	if err != nil {
		return nil, nil, nil, err
	}

	vis := strings.TrimSpace(in.Visibility)
	if vis == "" {
		existing, _ := database.GetPackageByKey(in.OwnerName, pkgType, in.Name)
		_, defaultVis, _ := CanUserAccessPackageNamespace(nil, in.OwnerName, in.Name, existing, false, false)
		vis = defaultVis
	}
	pkg, err := database.GetOrCreatePackage(in.OwnerName, pkgType, in.Name, vis, in.LinkedRepoID, in.Description)
	if err != nil {
		return nil, nil, nil, err
	}

	ct := strings.TrimSpace(in.ContentType)
	if ct == "" {
		ct = detectContentType(filename)
	}
	metaJSON := strings.TrimSpace(in.MetadataJSON)
	if metaJSON == "" || !json.Valid([]byte(metaJSON)) {
		metaJSON = "{}"
	}
	ver, pf, err := database.SavePackageFile(
		pkg.ID,
		in.Version,
		metaJSON,
		in.CommitSHA,
		in.WorkflowRunID,
		in.PublisherID,
		filename,
		blob.Digest,
		blob.SHA1,
		blob.MD5,
		ct,
		blob.SizeBytes,
	)
	if err != nil {
		return nil, nil, nil, err
	}
	return pkg, ver, pf, nil
}

// RunPackageGarbageCollection deletes unreferenced blobs under packages/blobs/sha256.
func RunPackageGarbageCollection(cfg *config.Config) (*GCReport, error) {
	start := time.Now()
	rep := &GCReport{}
	refs, err := database.GetReferencedPackageBlobDigests()
	if err != nil {
		return nil, err
	}

	root := blobsRoot(cfg)
	entries, err := os.ReadDir(root)
	if err != nil {
		if os.IsNotExist(err) {
			rep.DurationMs = time.Since(start).Milliseconds()
			return rep, nil
		}
		return nil, err
	}

	for _, prefixDir := range entries {
		if !prefixDir.IsDir() {
			continue
		}
		subPath := filepath.Join(root, prefixDir.Name())
		files, err := os.ReadDir(subPath)
		if err != nil {
			continue
		}
		for _, f := range files {
			if f.IsDir() {
				continue
			}
			rep.BlobsChecked++
			digest := "sha256:" + f.Name()
			if _, ok := refs[digest]; ok {
				continue
			}
			full := filepath.Join(subPath, f.Name())
			if info, err := f.Info(); err == nil {
				if remErr := os.Remove(full); remErr == nil {
					rep.BlobsDeleted++
					rep.BytesFreed += info.Size()
				}
			}
		}
	}
	rep.DurationMs = time.Since(start).Milliseconds()
	return rep, nil
}

func authenticatePackageRequest(req *http.Request) *database.User {
	hdr := req.Header.Get("Authorization")
	if strings.HasPrefix(hdr, "Bearer ") {
		raw := strings.TrimSpace(strings.TrimPrefix(hdr, "Bearer "))
		if u := auth.AuthenticateToken(raw); u != nil {
			return u
		}
	}
	if strings.HasPrefix(hdr, "Basic ") {
		if user, pass, ok := req.BasicAuth(); ok {
			if u := auth.AuthenticateBasicCredentials(user, pass); u != nil {
				return u
			}
		}
	}
	return auth.AuthenticateRequest(req)
}

func detectContentType(filename string) string {
	lower := strings.ToLower(filename)
	switch {
	case strings.HasSuffix(lower, ".jar"), strings.HasSuffix(lower, ".war"), strings.HasSuffix(lower, ".ear"):
		return "application/java-archive"
	case strings.HasSuffix(lower, ".pom"), strings.HasSuffix(lower, ".xml"):
		return "application/xml; charset=utf-8"
	case strings.HasSuffix(lower, ".tgz"), strings.HasSuffix(lower, ".tar.gz"), strings.HasSuffix(lower, ".gz"):
		return "application/gzip"
	case strings.HasSuffix(lower, ".zip"), strings.HasSuffix(lower, ".whl"):
		return "application/zip"
	case strings.HasSuffix(lower, ".json"):
		return "application/json; charset=utf-8"
	case strings.HasSuffix(lower, ".mod"), strings.HasSuffix(lower, ".txt"), strings.HasSuffix(lower, ".asc"),
		strings.HasSuffix(lower, ".sha1"), strings.HasSuffix(lower, ".md5"), strings.HasSuffix(lower, ".sha256"):
		return "text/plain; charset=utf-8"
	default:
		return "application/octet-stream"
	}
}
