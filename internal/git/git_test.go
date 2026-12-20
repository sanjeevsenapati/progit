package git

import (
	"archive/zip"
	"bytes"
	"context"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestGitOperations(t *testing.T) {
	tempDir, err := os.MkdirTemp("", "progit-git-test-*")
	if err != nil {
		t.Fatalf("failed to create temp dir: %v", err)
	}
	defer os.RemoveAll(tempDir)

	repoPath := filepath.Join(tempDir, "test.git")

	// 1. Initialize repository with Readme
	err = InitRepositoryWithReadme(repoPath, "test-repo", "Testing ProGit Native Git Engine", "main", "Tester", "tester@example.com")
	if err != nil {
		t.Fatalf("InitRepositoryWithReadme failed: %v", err)
	}

	// 2. Get branches
	branches, err := GetBranches(repoPath)
	if err != nil || len(branches) == 0 {
		t.Fatalf("expected at least 1 branch, got %v (err: %v)", branches, err)
	}
	if branches[0] != "main" {
		t.Errorf("expected branch 'main', got '%s'", branches[0])
	}

	// 3. Get commits
	commits, err := GetCommits(repoPath, "main", 10, 0)
	if err != nil || len(commits) != 1 {
		t.Fatalf("expected 1 commit, got %d (err: %v)", len(commits), err)
	}
	if commits[0].Message != "Initial commit" {
		t.Errorf("unexpected commit message: %s", commits[0].Message)
	}

	totalCommits := CountCommits(repoPath, "main")
	if totalCommits != 1 {
		t.Errorf("expected 1 total commit, got %d", totalCommits)
	}

	// 4. Get tree entries
	tree, err := GetTree(repoPath, "main", "")
	if err != nil || len(tree) == 0 {
		t.Fatalf("expected tree entries, got %v (err: %v)", tree, err)
	}
	if tree[0].Name != "README.md" {
		t.Errorf("expected README.md in tree, got %s", tree[0].Name)
	}

	// 5. Get blob content
	blob, err := GetBlob(repoPath, "main", "README.md")
	if err != nil || blob == nil {
		t.Fatalf("GetBlob failed: %v", err)
	}
	if blob.IsBinary || blob.Size == 0 {
		t.Errorf("unexpected blob state: %+v", blob)
	}

	// 5b. Get commit diff
	diff, err := GetCommitDiff(repoPath, commits[0].SHA)
	if err != nil {
		t.Fatalf("GetCommitDiff failed: %v", err)
	}
	if diff == nil || len(diff.Files) == 0 {
		t.Fatalf("expected diff files for commit, got %v", diff)
	}

	// 6. Branch creation
	err = CreateBranch(repoPath, "feature", "main")
	if err != nil {
		t.Fatalf("CreateBranch failed: %v", err)
	}
	branches, _ = GetBranches(repoPath)
	if len(branches) < 2 {
		t.Errorf("expected at least 2 branches, got %d", len(branches))
	}
}

func TestRelativePathInitRepositoryWithReadme(t *testing.T) {
	relDir := filepath.Join(".", "data_test_temp", "relative.git")
	defer os.RemoveAll("./data_test_temp")

	err := InitRepositoryWithReadme(relDir, "relative-repo", "Testing relative path resolution", "main", "RelUser", "rel@example.com")
	if err != nil {
		t.Fatalf("InitRepositoryWithReadme with relative path failed: %v", err)
	}

	branches, err := GetBranches(relDir)
	if err != nil || len(branches) == 0 {
		t.Fatalf("expected at least 1 branch from relative repo, got %v (err: %v)", branches, err)
	}
	if branches[0] != "main" {
		t.Errorf("expected branch 'main', got '%s'", branches[0])
	}

	commits, err := GetCommits(relDir, "main", 10, 0)
	if err != nil || len(commits) != 1 {
		t.Fatalf("expected 1 commit in relative repo, got %d (err: %v)", len(commits), err)
	}
}

func TestMergeBranches(t *testing.T) {
	tempDir, err := os.MkdirTemp("", "progit-test-merge-*")
	if err != nil {
		t.Fatalf("failed to create temp dir: %v", err)
	}
	defer os.RemoveAll(tempDir)

	repoPath := filepath.Join(tempDir, "merge-test.git")
	err = InitRepositoryWithReadme(repoPath, "merge-test", "Testing real Git merge", "main", "Tester", "tester@example.com")
	if err != nil {
		t.Fatalf("InitRepositoryWithReadme failed: %v", err)
	}

	// Create feature branch
	err = CreateBranch(repoPath, "feature", "main")
	if err != nil {
		t.Fatalf("CreateBranch failed: %v", err)
	}

	// Push a commit to feature branch via working clone
	workDir, err := os.MkdirTemp("", "progit-work-*")
	if err != nil {
		t.Fatalf("work dir: %v", err)
	}
	defer os.RemoveAll(workDir)

	if _, err := RunGit("", "clone", "--branch", "feature", repoPath, workDir); err != nil {
		t.Fatalf("clone feature failed: %v", err)
	}
	if err := os.WriteFile(filepath.Join(workDir, "feature.txt"), []byte("new feature"), 0644); err != nil {
		t.Fatalf("write feature.txt: %v", err)
	}
	if _, err := RunGit(workDir, "add", "feature.txt"); err != nil {
		t.Fatalf("git add: %v", err)
	}
	if _, err := RunGit(workDir, "-c", "user.name=Tester", "-c", "user.email=tester@example.com", "commit", "-m", "Add feature file"); err != nil {
		t.Fatalf("git commit: %v", err)
	}
	if _, err := RunGit(workDir, "push", "origin", "feature"); err != nil {
		t.Fatalf("git push feature: %v", err)
	}

	// Now execute MergeBranches
	sha, err := MergeBranches(repoPath, "main", "feature", "merge", "Merge feature into main", "Tester", "tester@example.com")
	if err != nil {
		t.Fatalf("MergeBranches failed: %v", err)
	}
	if len(sha) == 0 {
		t.Fatalf("expected non-empty commit sha")
	}

	// Verify main has the feature.txt file
	blob, err := GetBlob(repoPath, "main", "feature.txt")
	if err != nil || blob == nil {
		t.Fatalf("feature.txt not found on main after merge: %v", err)
	}
	if blob.Content != "new feature" {
		t.Errorf("unexpected blob content on main: %s", blob.Content)
	}
}

func TestOnlineFileOperations(t *testing.T) {
	tempDir, err := os.MkdirTemp("", "progit-online-file-*")
	if err != nil {
		t.Fatalf("failed to create temp dir: %v", err)
	}
	defer os.RemoveAll(tempDir)

	repoPath := filepath.Join(tempDir, "online.git")
	if err := InitRepositoryWithReadme(repoPath, "online-repo", "Testing online operations", "main", "Tester", "tester@example.com"); err != nil {
		t.Fatalf("init repo: %v", err)
	}

	// 1. Save new file
	sha1, branch1, err := SaveFile(repoPath, "main", "src/main.go", "package main\n\nfunc main() {}\n", "Tester", "tester@example.com", "Add main.go", "")
	if err != nil {
		t.Fatalf("SaveFile create failed: %v", err)
	}
	if sha1 == "" || branch1 != "main" {
		t.Errorf("unexpected SaveFile result: sha=%s, branch=%s", sha1, branch1)
	}

	blob, err := GetBlob(repoPath, "main", "src/main.go")
	if err != nil || blob == nil {
		t.Fatalf("GetBlob src/main.go failed: %v", err)
	}
	if !strings.Contains(blob.Content, "package main") {
		t.Errorf("blob content mismatch: %s", blob.Content)
	}

	// 2. Edit existing file
	sha2, _, err := SaveFile(repoPath, "main", "src/main.go", "package main\n\nimport \"fmt\"\n\nfunc main() { fmt.Println() }\n", "Tester", "tester@example.com", "Update main.go", "")
	if err != nil {
		t.Fatalf("SaveFile edit failed: %v", err)
	}
	if sha2 == sha1 {
		t.Errorf("expected different commit sha after edit")
	}

	blob2, _ := GetBlob(repoPath, "main", "src/main.go")
	if !strings.Contains(blob2.Content, "import \"fmt\"") {
		t.Errorf("updated content mismatch: %s", blob2.Content)
	}

	// 3. Upload multiple files & directory
	files := []UploadedFile{
		{Path: "config/app.json", Data: []byte(`{"env":"production"}`)},
		{Path: "assets/logo.svg", Data: []byte(`<svg></svg>`)},
	}
	sha3, _, err := UploadFiles(repoPath, "main", "", files, "Tester", "tester@example.com", "Upload assets & config", "")
	if err != nil {
		t.Fatalf("UploadFiles failed: %v", err)
	}
	if sha3 == "" {
		t.Errorf("expected commit sha from upload")
	}

	blobJSON, err := GetBlob(repoPath, "main", "config/app.json")
	if err != nil || blobJSON == nil || !strings.Contains(blobJSON.Content, "production") {
		t.Fatalf("uploaded config/app.json not found: %v", err)
	}

	// 4. Delete file
	sha4, _, err := DeleteFile(repoPath, "main", "config/app.json", "Tester", "tester@example.com", "Remove config", "")
	if err != nil {
		t.Fatalf("DeleteFile failed: %v", err)
	}
	if sha4 == "" {
		t.Errorf("expected commit sha from delete")
	}

	blobDeleted, _ := GetBlob(repoPath, "main", "config/app.json")
	if blobDeleted != nil {
		t.Errorf("expected file to be deleted, but still found")
	}
}

func TestImportRepositoryAndUtilities(t *testing.T) {
	// 1. SanitizeURL
	rawURL := "https://myuser:secret_token_12345@github.com/foo/bar.git"
	sanitized := SanitizeURL(rawURL)
	if strings.Contains(sanitized, "secret_token_12345") {
		t.Errorf("SanitizeURL leaked password: %s", sanitized)
	}
	if !strings.Contains(sanitized, "redacted") {
		t.Errorf("expected redacted user in %s", sanitized)
	}

	// 2. Import Repository from local bare repo (requires AllowLocalRepoImport)
	AllowLocalRepoImport = true
	defer func() { AllowLocalRepoImport = false }()

	tempDir, err := os.MkdirTemp("", "progit-import-test-*")
	if err != nil {
		t.Fatalf("failed to create temp dir: %v", err)
	}
	defer os.RemoveAll(tempDir)

	srcRepo := filepath.Join(tempDir, "source.git")
	destRepo := filepath.Join(tempDir, "imported.git")

	if err := InitRepositoryWithReadme(srcRepo, "source", "Source repository for import", "main", "Author", "author@example.com"); err != nil {
		t.Fatalf("InitRepositoryWithReadme failed: %v", err)
	}

	if err := ImportRepository(srcRepo, destRepo, "", ""); err != nil {
		t.Fatalf("ImportRepository failed: %v", err)
	}

	branches, err := GetBranches(destRepo)
	if err != nil || len(branches) == 0 {
		t.Fatalf("expected branches in imported repo: %v", err)
	}
	if branches[0] != "main" {
		t.Errorf("expected branch main, got %s", branches[0])
	}

	defBranch := GetDefaultBranch(destRepo)
	if defBranch != "main" {
		t.Errorf("expected default branch main, got %s", defBranch)
	}
}

func TestSecurityVulnerabilitiesRemediated(t *testing.T) {
	// 1. Path Traversal & .git hooks prevention
	blockedPaths := []string{
		".git",
		".git/hooks/pre-commit",
		".git/config",
		"foo/.git/hooks/post-commit",
		"../etc/passwd",
		"../../shadow",
		"-oProxyCommand=calc",
		"--upload-pack=calc",
		"a/b/../../../etc/hosts",
		"foo\x00bar",
		`win\path\.git\hooks`,
	}
	for _, p := range blockedPaths {
		if _, err := ValidateRepoPath(p); err == nil {
			t.Errorf("expected path '%s' to be blocked, but was accepted", p)
		}
	}

	allowedPaths := []string{
		"README.md",
		"src/main.go",
		".gitignore",
		".gitattributes",
		".github/workflows/ci.yml",
		"docs/intro.md",
	}
	for _, p := range allowedPaths {
		if _, err := ValidateRepoPath(p); err != nil {
			t.Errorf("expected path '%s' to be allowed, but got error: %v", p, err)
		}
	}

	// 2. Wiki Slug Validation
	blockedSlugs := []string{
		"../../etc/passwd",
		"-help",
		".git",
		"pages/subpage",
		"win\\path",
		"evil\x00slug",
	}
	for _, s := range blockedSlugs {
		if _, err := ValidateWikiSlug(s); err == nil {
			t.Errorf("expected wiki slug '%s' to be blocked, but was accepted", s)
		}
	}

	// 3. Import SSRF and Protocol Injection prevention
	AllowLocalRepoImport = false
	blockedImportURLs := []string{
		"/etc/passwd",
		"file:///etc/passwd",
		"ext::sh -c whoami",
		"http://127.0.0.1:8080/evil.git",
		"http://localhost:3000/repo.git",
		"http://169.254.169.254/latest/meta-data",
		"http://10.0.0.1/private.git",
		"http://192.168.1.1/secret.git",
		"http://172.16.0.1/corp.git",
	}
	for _, u := range blockedImportURLs {
		if err := ImportRepository(u, "/tmp/should-fail.git", "", ""); err == nil {
			t.Errorf("expected import URL '%s' to be rejected, but succeeded", u)
		}
	}
}

func TestArchiveZipAndRefValidation(t *testing.T) {
	validRefs := []string{"main", "v1.2.3", "feature/my-branch", "0123456789abcdef"}
	for _, r := range validRefs {
		if err := ValidateGitRef(r); err != nil {
			t.Errorf("expected ValidateGitRef(%q) to succeed, got error: %v", r, err)
		}
	}

	invalidRefs := []string{
		"",
		"-upload-pack=evil",
		"../main",
		"main..other",
		"/main",
		"main/",
		"main//sub",
		"main@{0}",
		"main.lock",
		"bad ref",
		"bad~1",
		"bad^",
		"bad:path",
		"bad*glob",
		"bad?char",
		"bad[0]",
		"bad\\slash",
		"bad\nref",
	}
	for _, r := range invalidRefs {
		if err := ValidateGitRef(r); err == nil {
			t.Errorf("expected ValidateGitRef(%q) to fail, but succeeded", r)
		}
	}

	tempDir, err := os.MkdirTemp("", "progit-archive-test-*")
	if err != nil {
		t.Fatalf("failed to create temp dir: %v", err)
	}
	defer os.RemoveAll(tempDir)

	repoPath := filepath.Join(tempDir, "zip-test.git")
	if err := InitRepositoryWithReadme(repoPath, "zip-test", "Archive test repo", "main", "Tester", "tester@example.com"); err != nil {
		t.Fatalf("init repo: %v", err)
	}
	if _, _, err := SaveFile(repoPath, "main", "src/hello.txt", "hello archive zip!\n", "Tester", "tester@example.com", "Add hello.txt", ""); err != nil {
		t.Fatalf("SaveFile failed: %v", err)
	}

	resolvedSHA, err := ResolveRef(repoPath, "main")
	if err != nil || resolvedSHA == "" {
		t.Fatalf("ResolveRef failed: sha=%q err=%v", resolvedSHA, err)
	}

	var buf bytes.Buffer
	if err := CreateArchiveZip(repoPath, resolvedSHA, "zip-test-main", &buf); err != nil {
		t.Fatalf("CreateArchiveZip failed: %v", err)
	}

	zr, err := zip.NewReader(bytes.NewReader(buf.Bytes()), int64(buf.Len()))
	if err != nil {
		t.Fatalf("zip.NewReader failed: %v", err)
	}

	files := make(map[string]string)
	for _, f := range zr.File {
		if strings.Contains(f.Name, "/.git/") || strings.HasSuffix(f.Name, "/.git") {
			t.Errorf("archive should not contain .git metadata: %s", f.Name)
		}
		if f.FileInfo().IsDir() {
			continue
		}
		rc, err := f.Open()
		if err != nil {
			t.Fatalf("open zip entry %s: %v", f.Name, err)
		}
		b, _ := io.ReadAll(rc)
		_ = rc.Close()
		files[f.Name] = string(b)
	}

	if _, ok := files["zip-test-main/README.md"]; !ok {
		t.Errorf("expected zip-test-main/README.md in archive, got keys: %v", files)
	}
	if got := files["zip-test-main/src/hello.txt"]; got != "hello archive zip!\n" {
		t.Errorf("expected hello.txt content %q, got %q", "hello archive zip!\n", got)
	}

	// Non-existent ref and bad SHA should fail cleanly
	if _, err := ResolveRef(repoPath, "non-existent-branch"); err == nil {
		t.Errorf("expected ResolveRef on non-existent branch to fail")
	}
	var badBuf bytes.Buffer
	if err := CreateArchiveZip(repoPath, "deadbeefdeadbeefdeadbeefdeadbeefdeadbeef", "bad", &badBuf); err == nil {
		t.Errorf("expected CreateArchiveZip on unknown SHA to fail")
	}
}

func TestSetDefaultBranchAndValidation(t *testing.T) {
	validNames := []string{"main", "master", "develop", "release/v1.5", "feat_default-branch"}
	for _, b := range validNames {
		if !IsValidBranchName(b) {
			t.Errorf("expected valid branch name %q to pass IsValidBranchName", b)
		}
	}

	invalidNames := []string{"", " ", "-bad", "HEAD", "bad branch", "bad..branch", "bad@{1}", "/leading", "trailing/", "a//b", "bad~1", "bad^2", "bad:ref", "bad*glob"}
	for _, b := range invalidNames {
		if IsValidBranchName(b) {
			t.Errorf("expected invalid branch name %q to fail IsValidBranchName", b)
		}
	}

	tempDir, err := os.MkdirTemp("", "progit-defbranch-*")
	if err != nil {
		t.Fatalf("failed to create temp dir: %v", err)
	}
	defer os.RemoveAll(tempDir)

	// 1. Empty bare repo allows switching HEAD to custom branch before first push
	emptyRepo := filepath.Join(tempDir, "empty.git")
	if err := InitBareRepository(emptyRepo, "main"); err != nil {
		t.Fatalf("InitBareRepository failed: %v", err)
	}
	if got := GetDefaultBranch(emptyRepo); got != "main" {
		t.Fatalf("expected initial HEAD 'main', got %q", got)
	}
	if err := SetDefaultBranch(emptyRepo, "trunk"); err != nil {
		t.Fatalf("SetDefaultBranch on empty repo failed: %v", err)
	}
	if got := GetDefaultBranch(emptyRepo); got != "trunk" {
		t.Errorf("expected HEAD updated to 'trunk', got %q", got)
	}

	// 2. Non-empty repo requires target branch to exist
	populatedRepo := filepath.Join(tempDir, "populated.git")
	if err := InitRepositoryWithReadme(populatedRepo, "pop", "Populated", "main", "Tester", "tester@example.com"); err != nil {
		t.Fatalf("InitRepositoryWithReadme failed: %v", err)
	}
	if err := SetDefaultBranch(populatedRepo, "nonexistent"); err == nil {
		t.Errorf("expected SetDefaultBranch to fail when target branch does not exist")
	}
	if err := CreateBranch(populatedRepo, "develop", "main"); err != nil {
		t.Fatalf("CreateBranch develop failed: %v", err)
	}
	if err := SetDefaultBranch(populatedRepo, "develop"); err != nil {
		t.Fatalf("SetDefaultBranch('develop') failed: %v", err)
	}
	if got := GetDefaultBranch(populatedRepo); got != "develop" {
		t.Errorf("expected GetDefaultBranch 'develop', got %q", got)
	}
}

func TestIsValidRepoName(t *testing.T) {
	valid := []string{
		"repo", "my-repo", "project_1", "app.v2", "CoolProject123",
	}
	for _, name := range valid {
		if !IsValidRepoName(name) {
			t.Errorf("expected %q to be a valid repo name", name)
		}
	}

	invalid := []string{
		"", " ", "-repo", "--upload-pack", ".git", "repo.git", "repo.wiki",
		"../traversal", "foo/bar", "foo\\bar", ".hidden", "trailing.",
		strings.Repeat("a", 101),
	}
	for _, name := range invalid {
		if IsValidRepoName(name) {
			t.Errorf("expected %q to be an invalid repo name", name)
		}
	}
}

func TestGitMaintenanceAndCommitGraph(t *testing.T) {
	tempDir := t.TempDir()
	repoPath := filepath.Join(tempDir, "maint-repo.git")

	if err := InitRepositoryWithReadme(repoPath, "maint-repo", "Testing Maintenance", "main", "Tester", "tester@example.com"); err != nil {
		t.Fatalf("InitRepositoryWithReadme failed: %v", err)
	}

	// 1. Test InspectRepositoryGit
	telemetry, err := InspectRepositoryGit(repoPath)
	if err != nil {
		t.Fatalf("InspectRepositoryGit failed: %v", err)
	}
	if telemetry.HeadRef != "main" {
		t.Errorf("expected HeadRef main, got %q", telemetry.HeadRef)
	}

	// 2. Test RunGitMaintenance with commit-graph
	out, err := RunGitMaintenance(repoPath, "commit-graph")
	if err != nil {
		t.Fatalf("RunGitMaintenance(commit-graph) failed: %v", err)
	}
	_ = out

	// 3. Test AutoGC and WriteCommitGraph
	if err := AutoGC(repoPath); err != nil {
		t.Fatalf("AutoGC failed: %v", err)
	}
	if err := WriteCommitGraph(repoPath); err != nil {
		t.Fatalf("WriteCommitGraph failed: %v", err)
	}

	// 4. Test RunGitMaintenance gc
	if _, err := RunGitMaintenance(repoPath, "gc"); err != nil {
		t.Fatalf("RunGitMaintenance(gc) failed: %v", err)
	}
}

func TestSaveWikiPageIdempotentAndUnchanged(t *testing.T) {
	tempDir, err := os.MkdirTemp("", "progit-wiki-test-*")
	if err != nil {
		t.Fatalf("failed to create temp dir: %v", err)
	}
	defer os.RemoveAll(tempDir)

	wikiRepoPath := filepath.Join(tempDir, "test.wiki.git")

	// 1. Initialize first wiki page (Home)
	err = SaveWikiPage(wikiRepoPath, "test", "Home", "Home", "# Welcome Home", "Admin", "admin@example.com", "Initial Home")
	if err != nil {
		t.Fatalf("failed to create initial wiki page: %v", err)
	}

	page, err := GetWikiPage(wikiRepoPath, "Home")
	if err != nil {
		t.Fatalf("failed to load Home wiki page: %v", err)
	}
	if page.Content != "# Welcome Home" {
		t.Fatalf("unexpected Home content: %s", page.Content)
	}

	// 2. Create second wiki page (T)
	initialTContent := "# New Page\n\nWrite your wiki content here..."
	err = SaveWikiPage(wikiRepoPath, "test", "T", "test", initialTContent, "admin3", "admin3@example.com", "Create new wiki page")
	if err != nil {
		t.Fatalf("failed to create wiki page T: %v", err)
	}

	// 3. Save wiki page T with the EXACT SAME CONTENT (this was failing previously with exit status 1)
	err = SaveWikiPage(wikiRepoPath, "test", "T", "test", initialTContent, "admin3", "admin3@example.com", "Update T")
	if err != nil {
		t.Fatalf("saving unchanged wiki page failed: %v", err)
	}

	// 4. Update wiki page T with modified content
	updatedTContent := "# Updated Page\n\nNew information added."
	err = SaveWikiPage(wikiRepoPath, "test", "T", "test", updatedTContent, "admin3", "admin3@example.com", "Update T content")
	if err != nil {
		t.Fatalf("failed to update wiki page T: %v", err)
	}

	pageT, err := GetWikiPage(wikiRepoPath, "T")
	if err != nil {
		t.Fatalf("failed to load updated T wiki page: %v", err)
	}
	if pageT.Content != updatedTContent {
		t.Fatalf("expected updated content, got: %s", pageT.Content)
	}

	// 5. Delete wiki page T
	err = DeleteWikiPage(wikiRepoPath, "T", "admin3", "admin3@example.com")
	if err != nil {
		t.Fatalf("failed to delete wiki page T: %v", err)
	}

	_, err = GetWikiPage(wikiRepoPath, "T")
	if err == nil {
		t.Fatalf("expected wiki page T to be deleted, but it was found")
	}
}

func TestGetBlobWithLimitNestedLargeFile(t *testing.T) {
	tempDir, err := os.MkdirTemp("", "progit-large-blob-test-*")
	if err != nil {
		t.Fatalf("failed to create temp dir: %v", err)
	}
	defer os.RemoveAll(tempDir)

	repoPath := filepath.Join(tempDir, "large.git")
	if err := InitRepositoryWithReadme(repoPath, "large-repo", "Large file test", "main", "Tester", "tester@example.com"); err != nil {
		t.Fatalf("init repo: %v", err)
	}

	largePayload := bytes.Repeat([]byte("line of nested large file content\n"), 40000) // ~1.36 MB
	nestedPath := "a/b/c/d/huge.log"
	if _, _, err := UploadFiles(repoPath, "main", "", []UploadedFile{
		{Path: nestedPath, Data: largePayload},
	}, "Tester", "tester@example.com", "Add large nested file", ""); err != nil {
		t.Fatalf("UploadFiles failed: %v", err)
	}

	entries, err := GetTree(repoPath, "main", "a/b/c/d")
	if err != nil {
		t.Fatalf("GetTree nested failed: %v", err)
	}
	if len(entries) != 1 || entries[0].Path != nestedPath {
		t.Fatalf("unexpected nested tree entries: %+v", entries)
	}

	blob, err := GetBlobWithLimit(repoPath, "main", nestedPath, DefaultMaxBlobViewBytes)
	if err != nil {
		t.Fatalf("GetBlobWithLimit failed: %v", err)
	}
	if !blob.Truncated {
		t.Fatalf("expected Truncated=true for large blob of size %d", blob.Size)
	}
	if blob.Size != int64(len(largePayload)) {
		t.Errorf("expected full Size=%d, got %d", len(largePayload), blob.Size)
	}
	if int64(len(blob.Content)) > DefaultBlobPreviewBytes {
		t.Errorf("expected bounded preview <= %d bytes, got %d", DefaultBlobPreviewBytes, len(blob.Content))
	}

	if _, err := GetBlame(repoPath, "main", nestedPath); err == nil {
		t.Errorf("expected GetBlame to reject huge file > DefaultMaxBlameBytes")
	}
}

func TestGetBranchDiffThreeDotAndConflicts(t *testing.T) {
	tempDir, err := os.MkdirTemp("", "progit-branch-diff-test-*")
	if err != nil {
		t.Fatalf("failed to create temp dir: %v", err)
	}
	defer os.RemoveAll(tempDir)

	repoPath := filepath.Join(tempDir, "diff.git")
	if err := InitRepositoryWithReadme(repoPath, "diff-repo", "Branch diff test", "main", "Tester", "tester@example.com"); err != nil {
		t.Fatalf("init repo: %v", err)
	}

	// Create feature branch PROD with a file containing spaces in path
	if _, _, err := SaveFile(repoPath, "main", "docs/prod file.txt", "prod v1\n", "Tester", "tester@example.com", "Add prod file", "PROD"); err != nil {
		t.Fatalf("SaveFile PROD: %v", err)
	}

	// Simulate squash/cherry-pick on main (same content added to main in a separate commit, plus an unrelated main commit)
	if _, _, err := SaveFile(repoPath, "main", "docs/prod file.txt", "prod v1\n", "Tester", "tester@example.com", "Cherry-pick prod file", ""); err != nil {
		t.Fatalf("SaveFile main copy: %v", err)
	}
	if _, _, err := SaveFile(repoPath, "main", "main_only.txt", "only on main\n", "Tester", "tester@example.com", "Add main_only.txt", ""); err != nil {
		t.Fatalf("SaveFile main_only: %v", err)
	}

	res, err := GetBranchDiff(repoPath, "main", "PROD")
	if err != nil {
		t.Fatalf("GetBranchDiff failed: %v", err)
	}
	if len(res.Commits) != 1 {
		t.Fatalf("expected 1 commit in main..PROD, got %d", len(res.Commits))
	}
	// Three-dot diff must show PROD's change (docs/prod file.txt) and NOT main_only.txt
	if len(res.Files) != 1 || res.Files[0].NewPath != "docs/prod file.txt" {
		t.Fatalf("expected only [docs/prod file.txt] in three-dot diff, got %+v", res.Files)
	}

	// Now create a conflicting change on branch conflict-br
	if _, _, err := SaveFile(repoPath, "main", "README.md", "conflicting line on branch\n", "Tester", "tester@example.com", "Conflict on branch", "conflict-br"); err != nil {
		t.Fatalf("SaveFile conflict-br: %v", err)
	}
	if _, _, err := SaveFile(repoPath, "main", "README.md", "conflicting line on main\n", "Tester", "tester@example.com", "Conflict on main", ""); err != nil {
		t.Fatalf("SaveFile main conflict: %v", err)
	}
	conflictRes, err := GetBranchDiff(repoPath, "main", "conflict-br")
	if err != nil {
		t.Fatalf("GetBranchDiff conflict failed: %v", err)
	}
	if conflictRes.Mergeable {
		t.Errorf("expected Mergeable=false when both branches modify README.md differently")
	}
}

func TestStreamRawAndBoundedDiff(t *testing.T) {
	tempDir := t.TempDir()
	repoPath := filepath.Join(tempDir, "stream.git")
	if err := InitRepositoryWithReadme(repoPath, "stream-repo", "Initial\n", "main", "Tester", "tester@example.com"); err != nil {
		t.Fatalf("InitRepositoryWithReadme: %v", err)
	}

	payload := "hello streaming blob\nline 2\n"
	sha, _, err := SaveFile(repoPath, "main", "nested/hello.txt", payload, "Tester", "tester@example.com", "Add hello", "")
	if err != nil {
		t.Fatalf("SaveFile: %v", err)
	}

	blobSHA, err := ResolveBlobSHA(repoPath, sha, "nested/hello.txt")
	if err != nil || len(blobSHA) < 40 {
		t.Fatalf("ResolveBlobSHA failed: sha=%q err=%v", blobSHA, err)
	}

	var streamed bytes.Buffer
	if err := StreamRaw(context.Background(), repoPath, "main", "nested/hello.txt", &streamed); err != nil {
		t.Fatalf("StreamRaw failed: %v", err)
	}
	if streamed.String() != payload {
		t.Fatalf("StreamRaw mismatch: got %q, want %q", streamed.String(), payload)
	}

	// Oversized file patch (> DefaultMaxFilePatchBytes) must be truncated cleanly instead of OOMing
	bigContent := strings.Repeat("A", DefaultMaxFilePatchBytes+32*1024) + "\n"
	bigSHA, _, err := SaveFile(repoPath, "main", "big.txt", bigContent, "Tester", "tester@example.com", "Add big file", "")
	if err != nil {
		t.Fatalf("SaveFile big.txt: %v", err)
	}
	diff, err := GetCommitDiff(repoPath, bigSHA)
	if err != nil {
		t.Fatalf("GetCommitDiff big file: %v", err)
	}
	if len(diff.Files) != 1 {
		t.Fatalf("expected 1 FileDiff, got %d", len(diff.Files))
	}
	if diff.Files[0].NewPath != "big.txt" {
		t.Fatalf("expected big.txt, got %q", diff.Files[0].NewPath)
	}
	if !strings.Contains(diff.Files[0].Patch, "truncated for performance") {
		t.Errorf("expected patch truncation marker for oversized patch, got length %d", len(diff.Files[0].Patch))
	}
}

func TestRevertAndDropHeadCommit(t *testing.T) {
	tempDir := t.TempDir()
	repoPath := filepath.Join(tempDir, "test-revert.git")

	if err := InitRepositoryWithReadme(repoPath, "test-revert", "Test repo", "main", "Tester", "tester@example.com"); err != nil {
		t.Fatalf("InitRepositoryWithReadme: %v", err)
	}

	c1, _, err := SaveFile(repoPath, "main", "feature.txt", "v1\n", "Tester", "tester@example.com", "Add feature.txt", "")
	if err != nil {
		t.Fatalf("SaveFile c1: %v", err)
	}
	c2, _, err := SaveFile(repoPath, "main", "second.txt", "v2\n", "Tester", "tester@example.com", "Add second.txt", "")
	if err != nil {
		t.Fatalf("SaveFile c2: %v", err)
	}

	// Non-tip commit must be rejected by both DropHeadCommit and RevertCommit
	if _, err := DropHeadCommit(repoPath, "main", c1); err == nil {
		t.Fatalf("expected DropHeadCommit to reject non-tip commit %s", c1)
	}
	if _, _, err := RevertCommit(repoPath, "main", c1, "Tester", "tester@example.com", "", ""); err == nil {
		t.Fatalf("expected RevertCommit to reject non-tip commit %s", c1)
	}

	// Tip commit c2 can be cleanly dropped back to c1
	parentSHA, err := DropHeadCommit(repoPath, "main", c2)
	if err != nil {
		t.Fatalf("DropHeadCommit c2 failed: %v", err)
	}
	if parentSHA != c1 {
		t.Fatalf("expected HEAD to reset to %s, got %s", c1, parentSHA)
	}

	// Now c1 IS the latest commit on main -> RevertCommit on c1 to new branch must succeed
	revSHA, targetBranch, err := RevertCommit(repoPath, "main", c1, "Tester", "tester@example.com", "", "revert-c1")
	if err != nil {
		t.Fatalf("RevertCommit to new branch failed: %v", err)
	}
	if targetBranch != "revert-c1" || revSHA == "" {
		t.Fatalf("unexpected revert result: branch=%q sha=%q", targetBranch, revSHA)
	}

	// feature.txt should be gone on revert-c1, while still present on main
	if _, err := GetBlobWithLimit(repoPath, "revert-c1", "feature.txt", 1024); err == nil {
		t.Fatalf("expected feature.txt to be removed on revert-c1")
	}
	if blob, err := GetBlobWithLimit(repoPath, "main", "feature.txt", 1024); err != nil || blob.Content != "v1\n" {
		t.Fatalf("expected feature.txt to remain on main, got content=%q err=%v", blob.Content, err)
	}
}

func TestPruneOldCommitsKeepLast(t *testing.T) {
	repoPath := filepath.Join(t.TempDir(), "exec.git")
	if err := InitRepositoryWithReadme(repoPath, "exec", "desc", "main", "Tester", "tester@example.com"); err != nil {
		t.Fatalf("InitRepositoryWithReadme failed: %v", err)
	}
	for i := 1; i <= 5; i++ {
		s := string(rune('0' + i))
		if _, _, err := SaveFile(repoPath, "main", "f"+s+".txt", "v"+s, "Tester", "tester@example.com", "Commit "+s, ""); err != nil {
			t.Fatalf("SaveFile %d failed: %v", i, err)
		}
	}
	if err := PruneOldCommitsKeepLast(repoPath, "main", 3); err != nil {
		t.Fatalf("PruneOldCommitsKeepLast failed: %v", err)
	}
	commits, err := GetCommits(repoPath, "main", 20, 0)
	if err != nil {
		t.Fatalf("GetCommits failed: %v", err)
	}
	if len(commits) != 3 {
		t.Fatalf("expected 3 commits after pruning, got %d", len(commits))
	}
	if blob, err := GetBlobWithLimit(repoPath, "main", "f5.txt", 1024); err != nil || blob.Content != "v5" {
		t.Fatalf("expected f5.txt intact, got %v %v", blob, err)
	}
}




