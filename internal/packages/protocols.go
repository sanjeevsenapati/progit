package packages

import (
	"bytes"
	"crypto/md5"
	"crypto/sha1"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"html"
	"io"
	"net/http"
	"net/url"
	"path"
	"regexp"
	"strconv"
	"strings"
	"time"

	"progit.io/progit/internal/config"
	"progit.io/progit/internal/database"
)

const apiPackagesPrefix = "/api/v1/packages/"

var xmlTagDescriptionRe = regexp.MustCompile(`(?is)<description>\s*([^<]{1,500})\s*</description>`)

// Handler returns the unified HTTP handler for native package protocol routes under /api/v1/packages/{owner}/{format}/...
func Handler(cfg *config.Config) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasPrefix(r.URL.Path, apiPackagesPrefix) {
			http.NotFound(w, r)
			return
		}
		trimmed := strings.TrimPrefix(r.URL.Path, apiPackagesPrefix)
		parts := strings.SplitN(trimmed, "/", 3)
		if len(parts) < 2 {
			writePkgError(w, http.StatusNotFound, "invalid package path")
			return
		}
		owner := parts[0]
		pkgType, ok := NormalizePkgType(parts[1])
		if !ok || !IsValidSegment(owner, false) {
			writePkgError(w, http.StatusNotFound, "unsupported package ecosystem or invalid owner")
			return
		}
		rest := ""
		if len(parts) == 3 {
			rest = parts[2]
		}
		rawRest := ""
		if r.URL.RawPath != "" && strings.HasPrefix(r.URL.RawPath, apiPackagesPrefix) {
			rawTrimmed := strings.TrimPrefix(r.URL.RawPath, apiPackagesPrefix)
			if rawParts := strings.SplitN(rawTrimmed, "/", 3); len(rawParts) == 3 {
				rawRest = rawParts[2]
			}
		}

		user := authenticatePackageRequest(r)

		switch pkgType {
		case TypeGeneric:
			handleGeneric(cfg, w, r, user, owner, rest)
		case TypeMaven:
			handleMaven(cfg, w, r, user, owner, rest)
		case TypeNPM:
			handleNPM(cfg, w, r, user, owner, rest, rawRest)
		case TypePyPI:
			handlePyPI(cfg, w, r, user, owner, rest)
		case TypeGo:
			handleGoProxy(cfg, w, r, user, owner, rest)
		default:
			writePkgError(w, http.StatusNotFound, "unsupported ecosystem")
		}
	}
}

func writePkgJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

func writePkgError(w http.ResponseWriter, code int, msg string) {
	if code == http.StatusUnauthorized {
		w.Header().Set("WWW-Authenticate", `Basic realm="ProGit Packages"`)
	}
	writePkgJSON(w, code, map[string]string{"error": msg})
}

func requireReadAccess(w http.ResponseWriter, user *database.User, ownerName, pkgName string, existing *database.Package) bool {
	_, _, allowed := CanUserAccessPackageNamespace(user, ownerName, pkgName, existing, false, false)
	if allowed {
		return true
	}
	if user == nil {
		writePkgError(w, http.StatusUnauthorized, "authentication required")
	} else {
		writePkgError(w, http.StatusForbidden, "forbidden")
	}
	return false
}

func requireWriteAccess(w http.ResponseWriter, user *database.User, ownerName, pkgName string, existing *database.Package) (linkedRepoID int64, defaultVis string, ok bool) {
	if user == nil {
		writePkgError(w, http.StatusUnauthorized, "authentication required")
		return 0, "", false
	}
	linkedRepoID, defaultVis, allowed := CanUserAccessPackageNamespace(user, ownerName, pkgName, existing, true, false)
	if !allowed {
		writePkgError(w, http.StatusForbidden, "write permission denied for package namespace")
		return 0, "", false
	}
	return linkedRepoID, defaultVis, true
}

func streamPackageBlob(cfg *config.Config, w http.ResponseWriter, r *http.Request, pkg *database.Package, ver *database.PackageVersion, pf *database.PackageFile, inline bool) {
	f, st, err := OpenBlob(cfg, pf.BlobDigest)
	if err != nil {
		writePkgError(w, http.StatusNotFound, "package blob not found")
		return
	}
	defer f.Close()

	ct := pf.ContentType
	if ct == "" {
		ct = detectContentType(pf.Filename)
	}
	w.Header().Set("Content-Type", ct)
	w.Header().Set("ETag", `"`+pf.BlobDigest+`"`)
	w.Header().Set("X-Checksum-Sha256", strings.TrimPrefix(pf.BlobDigest, "sha256:"))
	if pf.SHA1 != "" {
		w.Header().Set("X-Checksum-Sha1", pf.SHA1)
	}
	if pf.MD5 != "" {
		w.Header().Set("X-Checksum-Md5", pf.MD5)
	}
	if !inline {
		w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=%q", path.Base(pf.Filename)))
	}

	if r.Method == http.MethodGet {
		database.IncrementPackageFileDownloads(pkg.ID, ver.ID, pf.ID)
	}
	modTime := st.ModTime()
	if parsed, err := time.Parse("2006-01-02 15:04:05", pf.CreatedAt); err == nil {
		modTime = parsed
	}
	http.ServeContent(w, r, pf.Filename, modTime, f)
}

func storeUploadedPackageFile(
	cfg *config.Config,
	user *database.User,
	owner, pkgType, name, version, filename, metaJSON, desc string,
	r io.Reader,
	linkedRepoID int64,
	defaultVis string,
	commitSHA string,
) (*database.Package, *database.PackageVersion, *database.PackageFile, error) {
	blob, err := StoreBlob(cfg, r, MaxPackageUploadBytes)
	if err != nil {
		return nil, nil, nil, err
	}
	pkg, err := database.GetOrCreatePackage(owner, pkgType, name, defaultVis, linkedRepoID, desc)
	if err != nil {
		return nil, nil, nil, err
	}
	var pubID int64
	if user != nil {
		pubID = user.ID
	}
	ver, pf, err := database.SavePackageFile(
		pkg.ID, version, metaJSON, commitSHA, 0, pubID,
		filename, blob.Digest, blob.SHA1, blob.MD5, detectContentType(filename), blob.SizeBytes,
	)
	if err != nil {
		return nil, nil, nil, err
	}
	return pkg, ver, pf, nil
}

// ==============================================================================
// 1. Generic Binary / Archive Artifactory
//    PUT/GET/HEAD/DELETE /api/v1/packages/{owner}/generic/{name}/{version}/{filename}
// ==============================================================================

func handleGeneric(cfg *config.Config, w http.ResponseWriter, r *http.Request, user *database.User, owner, rest string) {
	parts := strings.Split(strings.Trim(rest, "/"), "/")
	if len(parts) != 3 {
		writePkgError(w, http.StatusBadRequest, "expected /api/v1/packages/{owner}/generic/{name}/{version}/{filename}")
		return
	}
	name, version, filename := parts[0], parts[1], parts[2]
	if !IsValidSegment(name, false) || !IsValidSegment(version, false) || !IsValidSegment(filename, false) {
		writePkgError(w, http.StatusBadRequest, "invalid generic package coordinates")
		return
	}
	existing, _ := database.GetPackageByKey(owner, TypeGeneric, name)

	switch r.Method {
	case http.MethodPut, http.MethodPost:
		linkedRepoID, defaultVis, ok := requireWriteAccess(w, user, owner, name, existing)
		if !ok {
			return
		}
		commitSHA := strings.TrimSpace(r.Header.Get("X-ProGit-Commit"))
		pkg, ver, pf, err := storeUploadedPackageFile(cfg, user, owner, TypeGeneric, name, version, filename, "{}", "", r.Body, linkedRepoID, defaultVis, commitSHA)
		if err != nil {
			writePkgError(w, http.StatusBadRequest, err.Error())
			return
		}
		writePkgJSON(w, http.StatusCreated, map[string]any{
			"package": pkg,
			"version": ver,
			"file":    pf,
		})

	case http.MethodGet, http.MethodHead:
		if existing == nil {
			writePkgError(w, http.StatusNotFound, "package not found")
			return
		}
		if !requireReadAccess(w, user, owner, name, existing) {
			return
		}
		ver, err := database.GetPackageVersion(existing.ID, version)
		if err != nil {
			writePkgError(w, http.StatusNotFound, "package version not found")
			return
		}
		pf, err := database.GetPackageFile(ver.ID, filename)
		if err != nil {
			writePkgError(w, http.StatusNotFound, "package file not found")
			return
		}
		streamPackageBlob(cfg, w, r, existing, ver, pf, false)

	case http.MethodDelete:
		if existing == nil {
			writePkgError(w, http.StatusNotFound, "package not found")
			return
		}
		if _, _, ok := requireWriteAccess(w, user, owner, name, existing); !ok {
			return
		}
		ver, err := database.GetPackageVersion(existing.ID, version)
		if err != nil {
			writePkgError(w, http.StatusNotFound, "package version not found")
			return
		}
		if err := database.DeletePackageFile(ver.ID, filename); err != nil {
			writePkgError(w, http.StatusInternalServerError, err.Error())
			return
		}
		if rem, _ := database.ListPackageFiles(ver.ID); len(rem) == 0 {
			_ = database.DeletePackageVersion(existing.ID, version)
		}
		writePkgJSON(w, http.StatusOK, map[string]any{"deleted": true})

	default:
		writePkgError(w, http.StatusMethodNotAllowed, "method not allowed")
	}
}

// ==============================================================================
// 2. Maven 2 Repository
//    PUT/GET/HEAD/DELETE /api/v1/packages/{owner}/maven/{group...}/{artifact}/{version}/{filename}
//    GET / PUT           /api/v1/packages/{owner}/maven/{group...}/{artifact}/maven-metadata.xml(.sha1|.md5|.sha256)?
// ==============================================================================

func splitChecksumSuffix(name string) (base, alg string) {
	for _, s := range []string{".sha256", ".sha1", ".md5"} {
		if strings.HasSuffix(name, s) {
			return strings.TrimSuffix(name, s), strings.TrimPrefix(s, ".")
		}
	}
	return name, ""
}

func handleMaven(cfg *config.Config, w http.ResponseWriter, r *http.Request, user *database.User, owner, rest string) {
	clean := strings.Trim(rest, "/")
	if clean == "" {
		writePkgError(w, http.StatusBadRequest, "missing maven artifact path")
		return
	}
	segs := strings.Split(clean, "/")
	lastBase, sumAlg := splitChecksumSuffix(segs[len(segs)-1])

	// Handle artifact-level maven-metadata.xml(.sha1|.md5|.sha256)?
	if lastBase == "maven-metadata.xml" && len(segs) >= 3 {
		artifactID := segs[len(segs)-2]
		groupID := strings.Join(segs[:len(segs)-2], ".")
		if !IsValidSegment(artifactID, false) || !IsValidSegment(groupID, false) {
			writePkgError(w, http.StatusBadRequest, "invalid maven groupId/artifactId")
			return
		}
		pkgName := groupID + ":" + artifactID
		existing, _ := database.GetPackageByKey(owner, TypeMaven, pkgName)

		if r.Method == http.MethodPut || r.Method == http.MethodPost {
			if _, _, ok := requireWriteAccess(w, user, owner, pkgName, existing); !ok {
				return
			}
			_, _ = io.Copy(io.Discard, io.LimitReader(r.Body, 2*1024*1024))
			w.WriteHeader(http.StatusCreated)
			return
		}
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			writePkgError(w, http.StatusMethodNotAllowed, "method not allowed")
			return
		}
		if existing == nil {
			writePkgError(w, http.StatusNotFound, "maven package not found")
			return
		}
		if !requireReadAccess(w, user, owner, pkgName, existing) {
			return
		}
		vers, err := database.ListPackageVersions(existing.ID, false)
		if err != nil || len(vers) == 0 {
			writePkgError(w, http.StatusNotFound, "no versions found")
			return
		}
		xmlBody := buildMavenMetadataXML(groupID, artifactID, vers)
		serveMavenChecksumOrBody(w, r, xmlBody, sumAlg, "application/xml; charset=utf-8")
		return
	}

	if len(segs) < 4 {
		writePkgError(w, http.StatusBadRequest, "expected /{group...}/{artifactId}/{version}/{filename}")
		return
	}
	filename := segs[len(segs)-1]
	version := segs[len(segs)-2]
	artifactID := segs[len(segs)-3]
	groupID := strings.Join(segs[:len(segs)-3], ".")
	if !IsValidSegment(groupID, false) || !IsValidSegment(artifactID, false) || !IsValidSegment(version, false) || !IsValidSegment(filename, false) {
		writePkgError(w, http.StatusBadRequest, "invalid maven coordinates")
		return
	}
	pkgName := groupID + ":" + artifactID
	existing, _ := database.GetPackageByKey(owner, TypeMaven, pkgName)

	switch r.Method {
	case http.MethodPut, http.MethodPost:
		linkedRepoID, defaultVis, ok := requireWriteAccess(w, user, owner, pkgName, existing)
		if !ok {
			return
		}
		if sumAlg != "" {
			rawSum, err := io.ReadAll(io.LimitReader(r.Body, 4096))
			if err != nil {
				writePkgError(w, http.StatusBadRequest, err.Error())
				return
			}
			submitted := strings.TrimSpace(strings.Fields(string(rawSum))[0])
			if existing != nil {
				if ver, err := database.GetPackageVersion(existing.ID, version); err == nil {
					if baseFile, err := database.GetPackageFile(ver.ID, lastBase); err == nil {
						expected := checksumForFile(baseFile, sumAlg)
						if expected != "" && submitted != "" && !strings.EqualFold(expected, submitted) {
							writePkgError(w, http.StatusBadRequest, fmt.Sprintf("%s checksum mismatch: got %s expected %s", sumAlg, submitted, expected))
							return
						}
					}
				}
			}
			w.WriteHeader(http.StatusCreated)
			return
		}

		// Read small POM into memory briefly so we can also extract description metadata.
		var bodyReader io.Reader = r.Body
		var desc string
		if strings.HasSuffix(strings.ToLower(filename), ".pom") {
			if rawPom, err := io.ReadAll(io.LimitReader(r.Body, 2*1024*1024)); err == nil {
				if m := xmlTagDescriptionRe.FindSubmatch(rawPom); len(m) == 2 {
					desc = strings.TrimSpace(html.UnescapeString(string(m[1])))
				}
				bodyReader = bytes.NewReader(rawPom)
			}
		}
		metaBytes, _ := json.Marshal(map[string]string{
			"group_id":    groupID,
			"artifact_id": artifactID,
		})
		pkg, ver, pf, err := storeUploadedPackageFile(
			cfg, user, owner, TypeMaven, pkgName, version, filename,
			string(metaBytes), desc, bodyReader, linkedRepoID, defaultVis,
			strings.TrimSpace(r.Header.Get("X-ProGit-Commit")),
		)
		if err != nil {
			writePkgError(w, http.StatusBadRequest, err.Error())
			return
		}
		writePkgJSON(w, http.StatusCreated, map[string]any{
			"package": pkg,
			"version": ver,
			"file":    pf,
		})

	case http.MethodGet, http.MethodHead:
		if existing == nil {
			writePkgError(w, http.StatusNotFound, "maven package not found")
			return
		}
		if !requireReadAccess(w, user, owner, pkgName, existing) {
			return
		}
		ver, err := database.GetPackageVersion(existing.ID, version)
		if err != nil {
			writePkgError(w, http.StatusNotFound, "maven version not found")
			return
		}
		if sumAlg != "" {
			baseFile, err := database.GetPackageFile(ver.ID, lastBase)
			if err != nil {
				writePkgError(w, http.StatusNotFound, "maven artifact not found")
				return
			}
			expected := checksumForFile(baseFile, sumAlg)
			if expected == "" {
				writePkgError(w, http.StatusNotFound, "checksum unavailable")
				return
			}
			w.Header().Set("Content-Type", "text/plain; charset=utf-8")
			w.WriteHeader(http.StatusOK)
			if r.Method == http.MethodGet {
				_, _ = io.WriteString(w, expected)
			}
			return
		}
		pf, err := database.GetPackageFile(ver.ID, filename)
		if err != nil {
			writePkgError(w, http.StatusNotFound, "maven file not found")
			return
		}
		streamPackageBlob(cfg, w, r, existing, ver, pf, false)

	case http.MethodDelete:
		if existing == nil {
			writePkgError(w, http.StatusNotFound, "maven package not found")
			return
		}
		if _, _, ok := requireWriteAccess(w, user, owner, pkgName, existing); !ok {
			return
		}
		ver, err := database.GetPackageVersion(existing.ID, version)
		if err != nil {
			writePkgError(w, http.StatusNotFound, "maven version not found")
			return
		}
		_ = database.DeletePackageFile(ver.ID, filename)
		if rem, _ := database.ListPackageFiles(ver.ID); len(rem) == 0 {
			_ = database.DeletePackageVersion(existing.ID, version)
		}
		writePkgJSON(w, http.StatusOK, map[string]any{"deleted": true})

	default:
		writePkgError(w, http.StatusMethodNotAllowed, "method not allowed")
	}
}

func buildMavenMetadataXML(groupID, artifactID string, vers []database.PackageVersion) []byte {
	latest := vers[0].Version
	var release string
	var b strings.Builder
	b.WriteString(`<?xml version="1.0" encoding="UTF-8"?>` + "\n<metadata>\n")
	b.WriteString("  <groupId>" + html.EscapeString(groupID) + "</groupId>\n")
	b.WriteString("  <artifactId>" + html.EscapeString(artifactID) + "</artifactId>\n")
	b.WriteString("  <versioning>\n")
	b.WriteString("    <latest>" + html.EscapeString(latest) + "</latest>\n")
	for _, v := range vers {
		if !strings.Contains(strings.ToUpper(v.Version), "-SNAPSHOT") {
			release = v.Version
			break
		}
	}
	if release != "" {
		b.WriteString("    <release>" + html.EscapeString(release) + "</release>\n")
	}
	b.WriteString("    <versions>\n")
	// Emit oldest->newest as expected by Maven CLI
	for i := len(vers) - 1; i >= 0; i-- {
		b.WriteString("      <version>" + html.EscapeString(vers[i].Version) + "</version>\n")
	}
	b.WriteString("    </versions>\n")
	b.WriteString("    <lastUpdated>" + time.Now().UTC().Format("20060102150405") + "</lastUpdated>\n")
	b.WriteString("  </versioning>\n</metadata>\n")
	return []byte(b.String())
}

func checksumForFile(pf *database.PackageFile, alg string) string {
	switch alg {
	case "sha256":
		return strings.TrimPrefix(pf.BlobDigest, "sha256:")
	case "sha1":
		return pf.SHA1
	case "md5":
		return pf.MD5
	default:
		return ""
	}
}

func serveMavenChecksumOrBody(w http.ResponseWriter, r *http.Request, body []byte, sumAlg, contentType string) {
	if sumAlg == "" {
		w.Header().Set("Content-Type", contentType)
		w.Header().Set("Content-Length", strconv.Itoa(len(body)))
		w.WriteHeader(http.StatusOK)
		if r.Method == http.MethodGet {
			_, _ = w.Write(body)
		}
		return
	}
	var sum string
	switch sumAlg {
	case "sha256":
		s := sha256.Sum256(body)
		sum = hex.EncodeToString(s[:])
	case "sha1":
		s := sha1.Sum(body)
		sum = hex.EncodeToString(s[:])
	case "md5":
		s := md5.Sum(body)
		sum = hex.EncodeToString(s[:])
	}
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	w.WriteHeader(http.StatusOK)
	if r.Method == http.MethodGet {
		_, _ = io.WriteString(w, sum)
	}
}

// ==============================================================================
// 3. npm Registry
//    PUT /api/v1/packages/{owner}/npm/{pkg}
//    GET /api/v1/packages/{owner}/npm/{pkg}
//    GET /api/v1/packages/{owner}/npm/{pkg}/-/{filename}
// ==============================================================================

type npmPublishPayload struct {
	Name        string            `json:"name"`
	Description string            `json:"description"`
	DistTags    map[string]string `json:"dist-tags"`
	Versions    map[string]struct {
		Name        string `json:"name"`
		Version     string `json:"version"`
		Description string `json:"description"`
		Dist        struct {
			Tarball   string `json:"tarball"`
			Shasum    string `json:"shasum"`
			Integrity string `json:"integrity"`
		} `json:"dist"`
	} `json:"versions"`
	Attachments map[string]struct {
		ContentType string `json:"content_type"`
		Data        string `json:"data"`
	} `json:"_attachments"`
}

func handleNPM(cfg *config.Config, w http.ResponseWriter, r *http.Request, user *database.User, owner, rest, rawRest string) {
	source := rest
	if rawRest != "" {
		source = rawRest
	}
	source = strings.Trim(source, "/")
	if source == "" {
		writePkgError(w, http.StatusBadRequest, "missing npm package name")
		return
	}

	// Tarball download route: <pkg>/-/<filename>
	if idx := strings.Index(source, "/-/"); idx > 0 {
		rawPkg := source[:idx]
		pkgName, _ := url.PathUnescape(rawPkg)
		filename := path.Base(source[idx+3:])
		if !IsValidSegment(pkgName, true) || !IsValidSegment(filename, false) {
			writePkgError(w, http.StatusBadRequest, "invalid npm tarball path")
			return
		}
		existing, err := database.GetPackageByKey(owner, TypeNPM, pkgName)
		if err != nil {
			writePkgError(w, http.StatusNotFound, "npm package not found")
			return
		}
		if !requireReadAccess(w, user, owner, pkgName, existing) {
			return
		}
		vers, err := database.ListPackageVersions(existing.ID, true)
		if err != nil {
			writePkgError(w, http.StatusNotFound, "no versions found")
			return
		}
		for i := range vers {
			for j := range vers[i].Files {
				if vers[i].Files[j].Filename == filename {
					streamPackageBlob(cfg, w, r, existing, &vers[i], &vers[i].Files[j], false)
					return
				}
			}
		}
		writePkgError(w, http.StatusNotFound, "tarball not found")
		return
	}

	pkgName, _ := url.PathUnescape(source)
	if !IsValidSegment(pkgName, true) {
		writePkgError(w, http.StatusBadRequest, "invalid npm package name")
		return
	}
	existing, _ := database.GetPackageByKey(owner, TypeNPM, pkgName)

	switch r.Method {
	case http.MethodPut:
		linkedRepoID, defaultVis, ok := requireWriteAccess(w, user, owner, pkgName, existing)
		if !ok {
			return
		}
		var payload npmPublishPayload
		if err := json.NewDecoder(io.LimitReader(r.Body, MaxPackageUploadBytes)).Decode(&payload); err != nil {
			writePkgError(w, http.StatusBadRequest, "invalid npm packument json: "+err.Error())
			return
		}
		if len(payload.Versions) == 0 || len(payload.Attachments) == 0 {
			writePkgError(w, http.StatusBadRequest, "npm publish payload missing versions or _attachments")
			return
		}
		// Match first uploaded attachment to version (npm sends 1 tarball per publish)
		var attFilename string
		var attBytes []byte
		for fn, att := range payload.Attachments {
			dec, err := base64.StdEncoding.DecodeString(att.Data)
			if err != nil {
				writePkgError(w, http.StatusBadRequest, "invalid attachment base64: "+err.Error())
				return
			}
			attFilename = path.Base(fn)
			attBytes = dec
			break
		}
		if !IsValidSegment(attFilename, false) {
			writePkgError(w, http.StatusBadRequest, "invalid npm tarball filename")
			return
		}
		var verStr, verDesc string
		for k, v := range payload.Versions {
			verStr = v.Version
			if verStr == "" {
				verStr = k
			}
			verDesc = v.Description
			break
		}
		if verDesc == "" {
			verDesc = payload.Description
		}
		if !IsValidSegment(verStr, false) {
			writePkgError(w, http.StatusBadRequest, "invalid npm version")
			return
		}
		metaBytes, _ := json.Marshal(map[string]any{
			"dist-tags": payload.DistTags,
			"name":      pkgName,
		})
		pkg, ver, pf, err := storeUploadedPackageFile(
			cfg, user, owner, TypeNPM, pkgName, verStr, attFilename,
			string(metaBytes), verDesc, bytes.NewReader(attBytes), linkedRepoID, defaultVis,
			strings.TrimSpace(r.Header.Get("X-ProGit-Commit")),
		)
		if err != nil {
			writePkgError(w, http.StatusBadRequest, err.Error())
			return
		}
		writePkgJSON(w, http.StatusCreated, map[string]any{
			"ok":      true,
			"id":      pkg.Name,
			"rev":     ver.Version,
			"file_id": pf.ID,
		})

	case http.MethodGet:
		if existing == nil {
			writePkgError(w, http.StatusNotFound, "npm package not found")
			return
		}
		if !requireReadAccess(w, user, owner, pkgName, existing) {
			return
		}
		vers, err := database.ListPackageVersions(existing.ID, true)
		if err != nil || len(vers) == 0 {
			writePkgError(w, http.StatusNotFound, "no npm versions published")
			return
		}
		scheme := "http"
		if r.TLS != nil || strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https") {
			scheme = "https"
		}
		basePkgURL := fmt.Sprintf("%s://%s%s%s/npm/%s", scheme, r.Host, apiPackagesPrefix, url.PathEscape(owner), url.PathEscape(pkgName))
		versionsMap := make(map[string]any, len(vers))
		for _, v := range vers {
			var filename, sha1Hex, digest string
			if len(v.Files) > 0 {
				filename = v.Files[0].Filename
				sha1Hex = v.Files[0].SHA1
				digest = v.Files[0].BlobDigest
			}
			tarballURL := ""
			if filename != "" {
				tarballURL = basePkgURL + "/-/" + url.PathEscape(filename)
			}
			distObj := map[string]string{
				"tarball": tarballURL,
				"shasum":  sha1Hex,
			}
			if rawHex := strings.TrimPrefix(digest, "sha256:"); rawHex != "" {
				distObj["sha256"] = rawHex
			}
			versionsMap[v.Version] = map[string]any{
				"name":        pkgName,
				"version":     v.Version,
				"description": existing.Description,
				"dist":        distObj,
			}
		}
		writePkgJSON(w, http.StatusOK, map[string]any{
			"name":        pkgName,
			"description": existing.Description,
			"dist-tags":   map[string]string{"latest": vers[0].Version},
			"versions":    versionsMap,
		})

	default:
		writePkgError(w, http.StatusMethodNotAllowed, "method not allowed")
	}
}

// ==============================================================================
// 4. PyPI Repository (Twine Upload + PEP 503 Simple Index + Wheel/Tarball Fetch)
//    POST /api/v1/packages/{owner}/pypi/
//    GET  /api/v1/packages/{owner}/pypi/simple/
//    GET  /api/v1/packages/{owner}/pypi/simple/{name}/
//    GET  /api/v1/packages/{owner}/pypi/files/{name}/{version}/{filename}
// ==============================================================================

func normalizePyPIName(name string) string {
	return strings.ToLower(strings.ReplaceAll(strings.TrimSpace(name), "_", "-"))
}

func handlePyPI(cfg *config.Config, w http.ResponseWriter, r *http.Request, user *database.User, owner, rest string) {
	clean := strings.Trim(rest, "/")

	// Twine upload at /api/v1/packages/{owner}/pypi/
	if r.Method == http.MethodPost && (clean == "" || clean == "legacy") {
		if err := r.ParseMultipartForm(64 << 20); err != nil {
			writePkgError(w, http.StatusBadRequest, "multipart form required: "+err.Error())
			return
		}
		rawName := normalizePyPIName(r.FormValue("name"))
		version := strings.TrimSpace(r.FormValue("version"))
		summary := strings.TrimSpace(r.FormValue("summary"))
		if !IsValidSegment(rawName, false) || !IsValidSegment(version, false) {
			writePkgError(w, http.StatusBadRequest, "missing valid name or version")
			return
		}
		file, hdr, err := r.FormFile("content")
		if err != nil {
			writePkgError(w, http.StatusBadRequest, "missing multipart file field 'content'")
			return
		}
		defer file.Close()
		filename := path.Base(hdr.Filename)
		if !IsValidSegment(filename, false) {
			writePkgError(w, http.StatusBadRequest, "invalid filename")
			return
		}
		existing, _ := database.GetPackageByKey(owner, TypePyPI, rawName)
		linkedRepoID, defaultVis, ok := requireWriteAccess(w, user, owner, rawName, existing)
		if !ok {
			return
		}
		metaBytes, _ := json.Marshal(map[string]string{
			"requires_python": strings.TrimSpace(r.FormValue("requires_python")),
			"filetype":        strings.TrimSpace(r.FormValue("filetype")),
		})
		pkg, ver, pf, err := storeUploadedPackageFile(
			cfg, user, owner, TypePyPI, rawName, version, filename,
			string(metaBytes), summary, file, linkedRepoID, defaultVis,
			strings.TrimSpace(r.Header.Get("X-ProGit-Commit")),
		)
		if err != nil {
			writePkgError(w, http.StatusBadRequest, err.Error())
			return
		}
		writePkgJSON(w, http.StatusOK, map[string]any{"package": pkg, "version": ver, "file": pf})
		return
	}

	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		writePkgError(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}

	segs := strings.Split(clean, "/")
	if clean == "simple" {
		pkgs, err := database.ListPackages(owner, TypePyPI, 0, "", 500)
		if err != nil {
			writePkgError(w, http.StatusInternalServerError, err.Error())
			return
		}
		var b strings.Builder
		b.WriteString("<!DOCTYPE html><html><head><title>Simple Index</title></head><body>\n")
		for _, p := range pkgs {
			pCopy := p
			if _, _, ok := CanUserAccessPackageNamespace(user, owner, p.Name, &pCopy, false, false); !ok {
				continue
			}
			b.WriteString(fmt.Sprintf(`<a href="%s/">%s</a><br/>`+"\n", url.PathEscape(p.Name), html.EscapeString(p.Name)))
		}
		b.WriteString("</body></html>\n")
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.WriteHeader(http.StatusOK)
		if r.Method == http.MethodGet {
			_, _ = io.WriteString(w, b.String())
		}
		return
	}

	if len(segs) == 2 && segs[0] == "simple" {
		name := normalizePyPIName(segs[1])
		existing, err := database.GetPackageByKey(owner, TypePyPI, name)
		if err != nil {
			writePkgError(w, http.StatusNotFound, "pypi package not found")
			return
		}
		if !requireReadAccess(w, user, owner, name, existing) {
			return
		}
		vers, err := database.ListPackageVersions(existing.ID, true)
		if err != nil {
			writePkgError(w, http.StatusInternalServerError, err.Error())
			return
		}
		var b strings.Builder
		b.WriteString(fmt.Sprintf("<!DOCTYPE html><html><head><title>Links for %s</title></head><body><h1>Links for %s</h1>\n", html.EscapeString(name), html.EscapeString(name)))
		for _, v := range vers {
			for _, pf := range v.Files {
				hexDigest := strings.TrimPrefix(pf.BlobDigest, "sha256:")
				href := fmt.Sprintf("../../files/%s/%s/%s#sha256=%s", url.PathEscape(name), url.PathEscape(v.Version), url.PathEscape(pf.Filename), hexDigest)
				b.WriteString(fmt.Sprintf(`<a href="%s">%s</a><br/>`+"\n", href, html.EscapeString(pf.Filename)))
			}
		}
		b.WriteString("</body></html>\n")
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.WriteHeader(http.StatusOK)
		if r.Method == http.MethodGet {
			_, _ = io.WriteString(w, b.String())
		}
		return
	}

	if len(segs) == 4 && segs[0] == "files" {
		name, version, filename := normalizePyPIName(segs[1]), segs[2], segs[3]
		existing, err := database.GetPackageByKey(owner, TypePyPI, name)
		if err != nil {
			writePkgError(w, http.StatusNotFound, "pypi package not found")
			return
		}
		if !requireReadAccess(w, user, owner, name, existing) {
			return
		}
		ver, err := database.GetPackageVersion(existing.ID, version)
		if err != nil {
			writePkgError(w, http.StatusNotFound, "version not found")
			return
		}
		pf, err := database.GetPackageFile(ver.ID, filename)
		if err != nil {
			writePkgError(w, http.StatusNotFound, "file not found")
			return
		}
		streamPackageBlob(cfg, w, r, existing, ver, pf, false)
		return
	}

	writePkgError(w, http.StatusNotFound, "unknown pypi route")
}

// ==============================================================================
// 5. Go Module Proxy (GOPROXY)
//    GET /api/v1/packages/{owner}/go/{module...}/@v/list
//    GET /api/v1/packages/{owner}/go/{module...}/@v/{version}.info
//    GET /api/v1/packages/{owner}/go/{module...}/@v/{version}.mod
//    GET/PUT /api/v1/packages/{owner}/go/{module...}/@v/{version}.zip
//    PUT /api/v1/packages/{owner}/go/{module...}/@v/{version}.mod
// ==============================================================================

func handleGoProxy(cfg *config.Config, w http.ResponseWriter, r *http.Request, user *database.User, owner, rest string) {
	clean := strings.Trim(rest, "/")
	idx := strings.Index(clean, "/@v/")
	if idx <= 0 {
		writePkgError(w, http.StatusBadRequest, "expected GOPROXY path /{module...}/@v/{list|<version>.info|.mod|.zip}")
		return
	}
	modPath := clean[:idx]
	tail := clean[idx+4:]
	if !IsValidSegment(modPath, true) || tail == "" {
		writePkgError(w, http.StatusBadRequest, "invalid go module path")
		return
	}
	existing, _ := database.GetPackageByKey(owner, TypeGo, modPath)

	if tail == "list" && (r.Method == http.MethodGet || r.Method == http.MethodHead) {
		if existing == nil {
			writePkgError(w, http.StatusNotFound, "module not found")
			return
		}
		if !requireReadAccess(w, user, owner, modPath, existing) {
			return
		}
		vers, err := database.ListPackageVersions(existing.ID, false)
		if err != nil {
			writePkgError(w, http.StatusInternalServerError, err.Error())
			return
		}
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		w.WriteHeader(http.StatusOK)
		if r.Method == http.MethodGet {
			for i := len(vers) - 1; i >= 0; i-- {
				_, _ = io.WriteString(w, vers[i].Version+"\n")
			}
		}
		return
	}

	var version, ext string
	for _, suffix := range []string{".info", ".mod", ".zip"} {
		if strings.HasSuffix(tail, suffix) {
			version = strings.TrimSuffix(tail, suffix)
			ext = suffix
			break
		}
	}
	if ext == "" || !IsValidSegment(version, false) {
		writePkgError(w, http.StatusBadRequest, "unsupported go module artifact extension")
		return
	}

	switch r.Method {
	case http.MethodPut, http.MethodPost:
		linkedRepoID, defaultVis, ok := requireWriteAccess(w, user, owner, modPath, existing)
		if !ok {
			return
		}
		filename := version + ext
		pkg, ver, pf, err := storeUploadedPackageFile(
			cfg, user, owner, TypeGo, modPath, version, filename, "{}", "",
			r.Body, linkedRepoID, defaultVis, strings.TrimSpace(r.Header.Get("X-ProGit-Commit")),
		)
		if err != nil {
			writePkgError(w, http.StatusBadRequest, err.Error())
			return
		}
		writePkgJSON(w, http.StatusCreated, map[string]any{"package": pkg, "version": ver, "file": pf})

	case http.MethodGet, http.MethodHead:
		if existing == nil {
			writePkgError(w, http.StatusNotFound, "module not found")
			return
		}
		if !requireReadAccess(w, user, owner, modPath, existing) {
			return
		}
		ver, err := database.GetPackageVersion(existing.ID, version)
		if err != nil {
			writePkgError(w, http.StatusNotFound, "module version not found")
			return
		}
		if ext == ".info" {
			if pf, err := database.GetPackageFile(ver.ID, version+".info"); err == nil {
				streamPackageBlob(cfg, w, r, existing, ver, pf, true)
				return
			}
			ts := time.Now().UTC().Format(time.RFC3339)
			if parsed, err := time.Parse("2006-01-02 15:04:05", ver.CreatedAt); err == nil {
				ts = parsed.UTC().Format(time.RFC3339)
			}
			writePkgJSON(w, http.StatusOK, map[string]string{
				"Version": ver.Version,
				"Time":    ts,
			})
			return
		}
		if ext == ".mod" {
			if pf, err := database.GetPackageFile(ver.ID, version+".mod"); err == nil {
				streamPackageBlob(cfg, w, r, existing, ver, pf, true)
				return
			}
			if pf, err := database.GetPackageFile(ver.ID, "go.mod"); err == nil {
				streamPackageBlob(cfg, w, r, existing, ver, pf, true)
				return
			}
			w.Header().Set("Content-Type", "text/plain; charset=utf-8")
			w.WriteHeader(http.StatusOK)
			if r.Method == http.MethodGet {
				_, _ = io.WriteString(w, "module "+modPath+"\n")
			}
			return
		}
		pf, err := database.GetPackageFile(ver.ID, version+".zip")
		if err != nil {
			writePkgError(w, http.StatusNotFound, "module zip not found")
			return
		}
		streamPackageBlob(cfg, w, r, existing, ver, pf, false)

	default:
		writePkgError(w, http.StatusMethodNotAllowed, "method not allowed")
	}
}
