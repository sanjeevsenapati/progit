package git

import (
	"bufio"
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"net/url"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

var (
	gitCmdSem = make(chan struct{}, maxGitConcurrency(16, 4))
	gitRPCSem = make(chan struct{}, maxGitConcurrency(6, 2))
)

func maxGitConcurrency(minSlots, multiplier int) int {
	n := runtime.NumCPU() * multiplier
	if n < minSlots {
		return minSlots
	}
	return n
}

func acquireGitSem(ctx context.Context, sem chan struct{}) (func(), error) {
	select {
	case sem <- struct{}{}:
		return func() { <-sem }, nil
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

type Commit struct {
	SHA       string    `json:"sha"`
	ShortSHA  string    `json:"short_sha"`
	Author    string    `json:"author"`
	Email     string    `json:"email"`
	Message   string    `json:"message"`
	Timestamp time.Time `json:"timestamp"`
}

type TreeEntry struct {
	Mode string `json:"mode"`
	Type string `json:"type"` // "blob" or "tree"
	SHA  string `json:"sha"`
	Name string `json:"name"`
	Path string `json:"path"`
	Size int64  `json:"size,omitempty"`
}

type Blob struct {
	SHA       string `json:"sha"`
	Size      int64  `json:"size"`
	Content   string `json:"content"`
	IsBinary  bool   `json:"is_binary"`
	Truncated bool   `json:"truncated,omitempty"`
}

const (
	// DefaultMaxBlobViewBytes caps inline blob payloads returned to the web UI.
	DefaultMaxBlobViewBytes int64 = 1024 * 1024
	// DefaultBlobPreviewBytes is the preview prefix returned when a blob exceeds DefaultMaxBlobViewBytes.
	DefaultBlobPreviewBytes int64 = 256 * 1024
	// DefaultMaxBlameBytes caps inline git blame execution to prevent long hangs on huge files.
	DefaultMaxBlameBytes int64 = 1024 * 1024
)

type CommitDiff struct {
	Commit *Commit    `json:"commit"`
	Files  []FileDiff `json:"files"`
}

type FileDiff struct {
	OldPath   string `json:"old_path"`
	NewPath   string `json:"new_path"`
	Status    string `json:"status"` // "A", "M", "D", "R"
	Patch     string `json:"patch"`
	Additions int    `json:"additions"`
	Deletions int    `json:"deletions"`
}

type CompareResult struct {
	BaseBranch string     `json:"base_branch"`
	HeadBranch string     `json:"head_branch"`
	Commits    []Commit   `json:"commits"`
	Files      []FileDiff `json:"files"`
	Mergeable  bool       `json:"mergeable"`
}

// RunGit runs a git command with standard 30s timeout in the specified directory.
func RunGit(dir string, args ...string) ([]byte, error) {
	return RunGitWithTimeout(30*time.Second, dir, args...)
}

// RunGitWithTimeout runs a git command with a specified timeout in the specified directory.
func RunGitWithTimeout(timeout time.Duration, dir string, args ...string) ([]byte, error) {
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()

	release, err := acquireGitSem(ctx, gitCmdSem)
	if err != nil {
		return nil, fmt.Errorf("git %s canceled waiting for worker slot: %w", strings.Join(args, " "), err)
	}
	defer release()

	fullArgs := make([]string, 0, len(args)+4)
	fullArgs = append(fullArgs, "-c", "maintenance.autoDetach=false", "-c", "gc.autoDetach=false")
	fullArgs = append(fullArgs, args...)

	cmd := exec.CommandContext(ctx, "git", fullArgs...)
	ConfigureGitCmd(cmd)
	if dir != "" {
		if abs, err := filepath.Abs(dir); err == nil {
			dir = abs
		}
		cmd.Dir = dir
	}
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	out, err := cmd.Output()
	if err != nil {
		errDetails := strings.TrimSpace(stderr.String())
		if errDetails == "" && len(out) > 0 {
			errDetails = strings.TrimSpace(string(out))
		}
		return nil, fmt.Errorf("git %s failed: %w (stderr: %s)", strings.Join(args, " "), err, errDetails)
	}
	return out, nil
}

// SanitizeURL removes sensitive credentials (e.g. passwords, personal access tokens) from a URL.
func SanitizeURL(rawURL string) string {
	parsed, err := url.Parse(rawURL)
	if err != nil || parsed.User == nil {
		return rawURL
	}
	parsed.User = url.User("redacted")
	return parsed.String()
}

// AllowLocalRepoImport controls whether local filesystem paths can be imported into repositories.
// By default false for security; can be enabled in test environments or by site administrators.
var AllowLocalRepoImport = false

func isPrivateIP(ip net.IP) bool {
	if ip == nil {
		return true
	}
	if ip4 := ip.To4(); ip4 != nil {
		return ip4.IsLoopback() ||
			ip4.IsLinkLocalUnicast() ||
			ip4.IsLinkLocalMulticast() ||
			ip4.IsPrivate() ||
			ip4.IsMulticast() ||
			ip4.IsUnspecified() ||
			ip4.Equal(net.IPv4bcast)
	}
	return ip.IsLoopback() ||
		ip.IsLinkLocalUnicast() ||
		ip.IsLinkLocalMulticast() ||
		ip.IsPrivate() ||
		ip.IsMulticast() ||
		ip.IsUnspecified()
}

func isBlockedHost(host string) bool {
	h := strings.ToLower(strings.TrimSpace(host))
	if h == "" || h == "localhost" || strings.HasSuffix(h, ".localhost") || strings.HasSuffix(h, ".local") {
		return true
	}
	if ip := net.ParseIP(h); ip != nil {
		return isPrivateIP(ip)
	}
	return false
}

// ValidateRepoPath ensures a relative file path is safe to use in repository operations:
// - Rejects null bytes and control characters
// - Normalizes Windows backslashes to forward slashes
// - Cleans path and strips leading/trailing slashes
// - Rejects empty paths, '.', or '..'
// - Rejects any path component matching '.git' (case-insensitive) or internal metadata
// - Rejects any path component starting with '-'
func ValidateRepoPath(filePath string) (string, error) {
	if strings.ContainsRune(filePath, 0) {
		return "", fmt.Errorf("file path contains null byte")
	}
	normalized := strings.ReplaceAll(filePath, "\\", "/")
	// Reject explicit path traversal attempts
	for _, segment := range strings.Split(normalized, "/") {
		if segment == ".." || segment == "." {
			return "", fmt.Errorf("path traversal component not allowed")
		}
	}

	cleaned := path.Clean("/" + normalized)
	cleaned = strings.TrimPrefix(cleaned, "/")

	if cleaned == "" || cleaned == "." || cleaned == ".." {
		return "", fmt.Errorf("invalid file path")
	}

	parts := strings.Split(cleaned, "/")
	for _, p := range parts {
		p = strings.TrimSpace(p)
		pLower := strings.ToLower(p)
		if pLower == ".git" || strings.HasPrefix(pLower, ".git/") || strings.HasPrefix(pLower, ".git\\") {
			return "", fmt.Errorf("file path cannot access .git directory")
		}
		if pLower == ".git" || (strings.HasPrefix(pLower, ".git") && (len(pLower) == 4 || pLower[4] == '.' || pLower[4] == '~')) {
			if pLower != ".gitignore" && pLower != ".gitattributes" && pLower != ".gitmodules" {
				return "", fmt.Errorf("file path cannot access git internal metadata")
			}
		}
		if p == ".." || p == "." {
			return "", fmt.Errorf("path traversal component not allowed")
		}
		if strings.HasPrefix(p, "-") {
			return "", fmt.Errorf("file path cannot start with a hyphen")
		}
	}

	return cleaned, nil
}

var validWikiSlug = regexp.MustCompile(`^[a-zA-Z0-9_\-\.\ ]+$`)

// ValidateWikiSlug ensures wiki page slugs contain no path traversal, control characters, or flag injection.
func ValidateWikiSlug(slug string) (string, error) {
	if strings.ContainsRune(slug, 0) {
		return "", fmt.Errorf("wiki slug contains null byte")
	}
	slug = strings.TrimSpace(slug)
	clean := strings.TrimSuffix(slug, ".md")
	clean = strings.TrimSpace(clean)
	if clean == "" || clean == "." || clean == ".." || strings.HasPrefix(clean, "-") {
		return "", fmt.Errorf("invalid wiki page name")
	}
	if strings.Contains(clean, "/") || strings.Contains(clean, "\\") {
		return "", fmt.Errorf("wiki page name cannot contain path separators")
	}
	if strings.EqualFold(clean, ".git") || strings.HasPrefix(strings.ToLower(clean), ".git") {
		return "", fmt.Errorf("invalid wiki page name")
	}
	if !validWikiSlug.MatchString(clean) {
		return "", fmt.Errorf("wiki page name contains invalid characters")
	}
	return clean, nil
}

// ImportRepository clones a remote Git repository into a bare destination repository.
func ImportRepository(cloneURL, destRepoPath, username, password string) error {
	cloneURL = strings.TrimSpace(cloneURL)
	if cloneURL == "" {
		return errors.New("clone URL cannot be empty")
	}
	if strings.HasPrefix(cloneURL, "-") {
		return errors.New("invalid clone URL")
	}

	if abs, err := filepath.Abs(destRepoPath); err == nil {
		destRepoPath = abs
	}
	if err := os.MkdirAll(filepath.Dir(destRepoPath), 0755); err != nil {
		return err
	}

	targetURL := cloneURL
	username = strings.TrimSpace(username)
	password = strings.TrimSpace(password)

	// Disallow ext:: and file:// protocols, enforce http/https unless local import explicitly permitted
	parsed, parseErr := url.Parse(cloneURL)
	if parseErr == nil && (parsed.Scheme == "http" || parsed.Scheme == "https") {
		if !AllowLocalRepoImport && isBlockedHost(parsed.Hostname()) {
			return errors.New("import from private or localhost addresses is prohibited")
		}
		if username != "" || password != "" {
			if username != "" && password != "" {
				parsed.User = url.UserPassword(username, password)
			} else if username != "" {
				parsed.User = url.User(username)
			} else {
				parsed.User = url.UserPassword(password, "")
			}
			targetURL = parsed.String()
		}
	} else {
		// Not http or https
		if !AllowLocalRepoImport {
			return errors.New("only http and https clone URLs are supported")
		}
		if strings.HasPrefix(cloneURL, "ext::") || strings.Contains(cloneURL, "::") {
			return errors.New("unsupported protocol helper in clone URL")
		}
	}

	// Try cloning with --mirror first to preserve all branches, tags, and commits
	// Always disable protocol.ext to prevent external program execution
	_, err := RunGitWithTimeout(3*time.Minute, "", "-c", "protocol.ext.allow=never", "clone", "--mirror", targetURL, destRepoPath)
	if err != nil {
		// Clean up partial destination and retry with --bare
		_ = os.RemoveAll(destRepoPath)
		_, err = RunGitWithTimeout(3*time.Minute, "", "-c", "protocol.ext.allow=never", "clone", "--bare", targetURL, destRepoPath)
	}

	if err != nil {
		_ = os.RemoveAll(destRepoPath)
		// Mask credentials in error output so tokens/passwords never leak
		errStr := err.Error()
		if password != "" {
			errStr = strings.ReplaceAll(errStr, password, "******")
		}
		if username != "" {
			errStr = strings.ReplaceAll(errStr, username, "******")
		}
		return errors.New(errStr)
	}

	// Update server info for HTTP dumb transport compatibility
	_, _ = RunGit(destRepoPath, "update-server-info")
	return nil
}

// IsValidBranchName validates a Git branch name structurally and via git check-ref-format.
func IsValidBranchName(branch string) bool {
	if branch == "" || branch != strings.TrimSpace(branch) || len(branch) > 255 {
		return false
	}
	if branch == "HEAD" || strings.HasPrefix(branch, "-") || strings.HasPrefix(branch, "/") || strings.HasSuffix(branch, "/") {
		return false
	}
	if strings.Contains(branch, "//") || strings.Contains(branch, "..") || strings.Contains(branch, "@{") {
		return false
	}
	if strings.ContainsAny(branch, " ~^:?*[\\]") {
		return false
	}
	for _, r := range branch {
		if r < 32 || r == 127 {
			return false
		}
	}
	_, err := RunGit("", "check-ref-format", "refs/heads/"+branch)
	return err == nil
}

var repoNameRegex = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9_.-]*$`)

// IsValidRepoName validates that a repository name contains only safe characters,
// preventing path traversal, option injection, and reserved names.
func IsValidRepoName(name string) bool {
	if name == "" || name != strings.TrimSpace(name) || len(name) > 100 {
		return false
	}
	if strings.HasPrefix(name, "-") || strings.HasPrefix(name, ".") || strings.HasSuffix(name, ".") {
		return false
	}
	if strings.Contains(name, "..") || strings.Contains(name, "/") || strings.Contains(name, "\\") {
		return false
	}
	lower := strings.ToLower(name)
	if lower == ".git" || strings.HasSuffix(lower, ".git") || strings.HasSuffix(lower, ".wiki") {
		return false
	}
	return repoNameRegex.MatchString(name)
}

// GetDefaultBranch returns the default branch for a bare repository.
func GetDefaultBranch(repoPath string) string {
	out, err := RunGit(repoPath, "symbolic-ref", "--short", "HEAD")
	if err == nil {
		branch := strings.TrimSpace(string(out))
		if branch != "" {
			return branch
		}
	}
	branches, err := GetBranches(repoPath)
	if err == nil && len(branches) > 0 {
		for _, b := range branches {
			if b == "main" || b == "master" {
				return b
			}
		}
		return branches[0]
	}
	return "main"
}

// SetDefaultBranch updates the bare repository's HEAD symbolic ref to the given branch.
// If the repository already has branches, the target branch must exist.
func SetDefaultBranch(repoPath, branch string) error {
	branch = strings.TrimSpace(branch)
	if !IsValidBranchName(branch) {
		return fmt.Errorf("invalid branch name '%s'", branch)
	}
	branches, err := GetBranches(repoPath)
	if err == nil && len(branches) > 0 {
		found := false
		for _, b := range branches {
			if b == branch {
				found = true
				break
			}
		}
		if !found {
			return fmt.Errorf("branch '%s' does not exist in repository", branch)
		}
	}
	_, err = RunGit(repoPath, "symbolic-ref", "HEAD", "refs/heads/"+branch)
	if err != nil {
		return fmt.Errorf("failed to set default branch: %w", err)
	}
	_, _ = RunGit(repoPath, "update-server-info")
	return nil
}

// InitBareRepository initializes a bare Git repository with the given default branch.
func InitBareRepository(repoPath string, defaultBranch string) error {
	if defaultBranch == "" {
		defaultBranch = "main"
	}
	if abs, err := filepath.Abs(repoPath); err == nil {
		repoPath = abs
	}
	if err := os.MkdirAll(repoPath, 0755); err != nil {
		return err
	}
	_, err := RunGit("", "init", "--bare", "--initial-branch="+defaultBranch, repoPath)
	return err
}

// ForkRepository clones a bare source repository to a new bare destination repository.
func ForkRepository(srcRepoPath, destRepoPath string) error {
	if abs, err := filepath.Abs(srcRepoPath); err == nil {
		srcRepoPath = abs
	}
	if abs, err := filepath.Abs(destRepoPath); err == nil {
		destRepoPath = abs
	}
	if err := os.MkdirAll(filepath.Dir(destRepoPath), 0755); err != nil {
		return err
	}
	// If source repository doesn't exist on disk yet, initialize a bare destination repo
	if _, err := os.Stat(srcRepoPath); err != nil {
		return InitBareRepository(destRepoPath, "main")
	}
	_, err := RunGit("", "-c", "core.hooksPath=/dev/null", "clone", "--bare", "--", srcRepoPath, destRepoPath)
	return err
}

// InitRepositoryWithReadme initializes a bare repository with an initial commit containing a README.md.
func InitRepositoryWithReadme(repoPath, repoName, description, defaultBranch, authorName, authorEmail string) error {
	if defaultBranch == "" {
		defaultBranch = "main"
	}
	if abs, err := filepath.Abs(repoPath); err == nil {
		repoPath = abs
	}

	tempDir, err := os.MkdirTemp("", "progit-init-*")
	if err != nil {
		return err
	}
	defer os.RemoveAll(tempDir)

	if _, err := RunGit("", "init", "--initial-branch="+defaultBranch, tempDir); err != nil {
		return err
	}

	readmeContent := fmt.Sprintf("# %s\n\n%s\n", repoName, description)
	if err := os.WriteFile(filepath.Join(tempDir, "README.md"), []byte(readmeContent), 0644); err != nil {
		return err
	}

	if _, err := RunGit(tempDir, "add", "README.md"); err != nil {
		return err
	}

	if authorName == "" {
		authorName = "ProGit"
	}
	if authorEmail == "" {
		authorEmail = "progit@localhost"
	}

	authorStr := fmt.Sprintf("%s <%s>", authorName, authorEmail)
	if _, err := RunGit(tempDir, "-c", "user.name="+authorName, "-c", "user.email="+authorEmail, "commit", "-m", "Initial commit", "--author="+authorStr); err != nil {
		return err
	}

	if err := InitBareRepository(repoPath, defaultBranch); err != nil {
		return err
	}

	if _, err := RunGit(tempDir, "remote", "add", "origin", repoPath); err != nil {
		return err
	}

	if _, err := RunGit(tempDir, "push", "-u", "origin", defaultBranch); err != nil {
		return err
	}

	return nil
}

// BranchDetail holds metadata for a git branch.
type BranchDetail struct {
	Name          string `json:"name"`
	IsDefault     bool   `json:"is_default"`
	CommitSHA     string `json:"commit_sha"`
	CommitMessage string `json:"commit_message"`
	AuthorName    string `json:"author_name"`
	CommitTime    int64  `json:"commit_time"`
}

// GetBranches returns all branch names in the bare repository.
func GetBranches(repoPath string) ([]string, error) {
	out, err := RunGit(repoPath, "for-each-ref", "--format=%(refname:short)", "refs/heads/")
	if err != nil {
		return nil, err
	}
	lines := strings.Split(strings.TrimSpace(string(out)), "\n")
	branches := []string{}
	for _, l := range lines {
		l = strings.TrimSpace(l)
		if l != "" {
			branches = append(branches, l)
		}
	}
	return branches, nil
}

// GetBranchDetails returns rich metadata for all branches.
func GetBranchDetails(repoPath, defaultBranch string) ([]BranchDetail, error) {
	format := "%(refname:short)|%(objectname)|%(subject)|%(authorname)|%(authordate:unix)"
	out, err := RunGit(repoPath, "for-each-ref", fmt.Sprintf("--format=%s", format), "refs/heads/")
	if err != nil {
		return nil, err
	}
	lines := strings.Split(strings.TrimSpace(string(out)), "\n")
	details := []BranchDetail{}
	for _, l := range lines {
		l = strings.TrimSpace(l)
		if l == "" {
			continue
		}
		parts := strings.Split(l, "|")
		if len(parts) < 5 {
			continue
		}
		var ts int64
		_, _ = fmt.Sscanf(parts[4], "%d", &ts)
		name := parts[0]
		isDefault := (name == defaultBranch) || (defaultBranch == "" && (name == "main" || name == "master"))
		details = append(details, BranchDetail{
			Name:          name,
			IsDefault:     isDefault,
			CommitSHA:     parts[1],
			CommitMessage: parts[2],
			AuthorName:    parts[3],
			CommitTime:    ts,
		})
	}
	return details, nil
}

// CreateBranch creates a new branch pointing to baseRef.
func CreateBranch(repoPath, branchName, baseRef string) error {
	if strings.HasPrefix(branchName, "-") || strings.HasPrefix(baseRef, "-") {
		return fmt.Errorf("invalid branch name or base ref")
	}
	_, err := RunGit(repoPath, "branch", "--", branchName, baseRef)
	return err
}

// DeleteBranch deletes a branch.
func DeleteBranch(repoPath, branchName string) error {
	if strings.HasPrefix(branchName, "-") {
		return fmt.Errorf("invalid branch name")
	}
	_, err := RunGit(repoPath, "branch", "-D", "--", branchName)
	return err
}

// GetTags returns all tags in the repository.
func GetTags(repoPath string) ([]string, error) {
	out, err := RunGit(repoPath, "tag", "-l")
	if err != nil {
		return nil, err
	}
	lines := strings.Split(strings.TrimSpace(string(out)), "\n")
	var tags []string
	for _, l := range lines {
		l = strings.TrimSpace(l)
		if l != "" {
			tags = append(tags, l)
		}
	}
	return tags, nil
}

// CreateTag creates a lightweight Git tag pointing at targetRef inside repoPath.
func CreateTag(repoPath, tagName, targetRef string) error {
	tagName = strings.TrimSpace(tagName)
	targetRef = strings.TrimSpace(targetRef)
	if tagName == "" || strings.HasPrefix(tagName, "-") || strings.Contains(tagName, "..") || strings.ContainsAny(tagName, " \t\n\\") {
		return fmt.Errorf("invalid tag name")
	}
	if targetRef == "" {
		targetRef = "HEAD"
	}
	if strings.HasPrefix(targetRef, "-") {
		return fmt.Errorf("invalid target ref")
	}
	_, err := RunGit(repoPath, "tag", "--", tagName, targetRef)
	return err
}

// GetCommits returns a slice of commits for the given ref.
func GetCommits(repoPath, ref string, limit, offset int) ([]Commit, error) {
	if ref == "" {
		ref = "HEAD"
	}
	if strings.HasPrefix(ref, "-") {
		return []Commit{}, fmt.Errorf("invalid ref")
	}
	if limit <= 0 {
		limit = 30
	}

	format := "%H%x1f%an%x1f%ae%x1f%at%x1f%s"
	out, err := RunGit(repoPath, "log", fmt.Sprintf("--skip=%d", offset), fmt.Sprintf("-n%d", limit), fmt.Sprintf("--pretty=format:%s", format), "--end-of-options", ref)
	if err != nil {
		return []Commit{}, nil // empty if no commits yet
	}

	lines := strings.Split(strings.TrimSpace(string(out)), "\n")
	var commits []Commit
	for _, l := range lines {
		if strings.TrimSpace(l) == "" {
			continue
		}
		parts := strings.Split(l, "\x1f")
		if len(parts) < 5 {
			continue
		}
		sha := parts[0]
		shortSHA := sha
		if len(shortSHA) > 7 {
			shortSHA = shortSHA[:7]
		}
		sec, _ := strconv.ParseInt(parts[3], 10, 64)
		commits = append(commits, Commit{
			SHA:       sha,
			ShortSHA:  shortSHA,
			Author:    parts[1],
			Email:     parts[2],
			Timestamp: time.Unix(sec, 0),
			Message:   parts[4],
		})
	}
	return commits, nil
}

// CountCommits returns the total number of commits reachable from ref.
func CountCommits(repoPath, ref string) int {
	if ref == "" {
		ref = "HEAD"
	}
	if strings.HasPrefix(ref, "-") {
		return 0
	}
	out, err := RunGit(repoPath, "rev-list", "--count", "--end-of-options", ref)
	if err != nil {
		return 0
	}
	cnt, _ := strconv.Atoi(strings.TrimSpace(string(out)))
	return cnt
}

// CountCommitsBetween returns the number of commits in headRef that are not reachable from baseRef.
func CountCommitsBetween(repoPath, baseRef, headRef string) (int, error) {
	if baseRef == "" || headRef == "" || strings.HasPrefix(baseRef, "-") || strings.HasPrefix(headRef, "-") {
		return 0, fmt.Errorf("invalid ref")
	}
	revRange := fmt.Sprintf("%s..%s", baseRef, headRef)
	out, err := RunGit(repoPath, "rev-list", "--count", "--end-of-options", revRange)
	if err != nil {
		return 0, err
	}
	cnt, err := strconv.Atoi(strings.TrimSpace(string(out)))
	if err != nil {
		return 0, err
	}
	return cnt, nil
}

type BranchTip struct {
	Name      string
	SHA       string
	ShortSHA  string
	Subject   string
	Timestamp time.Time
}

// GetBranchTips lists all local branches ordered by newest committer timestamp first.
func GetBranchTips(repoPath string) ([]BranchTip, error) {
	format := "%(refname:short)%09%(objectname)%09%(committerdate:unix)%09%(contents:subject)"
	out, err := RunGit(repoPath, "for-each-ref", "--sort=-committerdate", fmt.Sprintf("--format=%s", format), "refs/heads")
	if err != nil {
		return nil, err
	}
	lines := strings.Split(strings.TrimSpace(string(out)), "\n")
	tips := make([]BranchTip, 0, len(lines))
	for _, l := range lines {
		if strings.TrimSpace(l) == "" {
			continue
		}
		parts := strings.SplitN(l, "\t", 4)
		if len(parts) < 4 {
			continue
		}
		sha := parts[1]
		shortSHA := sha
		if len(shortSHA) > 7 {
			shortSHA = shortSHA[:7]
		}
		sec, _ := strconv.ParseInt(parts[2], 10, 64)
		tips = append(tips, BranchTip{
			Name:      parts[0],
			SHA:       sha,
			ShortSHA:  shortSHA,
			Timestamp: time.Unix(sec, 0),
			Subject:   parts[3],
		})
	}
	return tips, nil
}

// GetTree lists files and subdirectories at the given path and ref (including blob sizes).
func GetTree(repoPath, ref, subpath string) ([]TreeEntry, error) {
	return GetTreeEntries(repoPath, ref, subpath, true)
}

// GetTreeEntries lists files and subdirectories at the given path and ref.
// When withSizes is false, git ls-tree omits `-l` to avoid reading object sizes for large directories.
func GetTreeEntries(repoPath, ref, subpath string, withSizes bool) ([]TreeEntry, error) {
	if ref == "" {
		ref = "HEAD"
	}
	if strings.HasPrefix(ref, "-") {
		return []TreeEntry{}, fmt.Errorf("invalid ref")
	}

	subpath = strings.Trim(subpath, "/")
	if subpath != "" {
		cleanSub, err := ValidateRepoPath(subpath)
		if err != nil {
			return []TreeEntry{}, err
		}
		subpath = cleanSub
	}

	target := ref
	if subpath != "" {
		target = fmt.Sprintf("%s:%s", ref, subpath)
	}

	args := []string{"-c", "core.quotePath=false", "ls-tree"}
	if withSizes {
		args = append(args, "-l")
	}
	args = append(args, "--", target)

	out, err := RunGit(repoPath, args...)
	if err != nil {
		return []TreeEntry{}, nil
	}

	lines := strings.Split(strings.TrimSpace(string(out)), "\n")
	entries := make([]TreeEntry, 0, len(lines))
	for _, l := range lines {
		if strings.TrimSpace(l) == "" {
			continue
		}
		// Format: <mode> <type> <object> [<size>]\t<file>
		tabParts := strings.SplitN(l, "\t", 2)
		if len(tabParts) != 2 {
			continue
		}
		metaParts := strings.Fields(tabParts[0])
		if len(metaParts) < 3 {
			continue
		}
		mode := metaParts[0]
		entryType := metaParts[1]
		sha := metaParts[2]
		var size int64
		if len(metaParts) >= 4 && metaParts[3] != "-" {
			size, _ = strconv.ParseInt(metaParts[3], 10, 64)
		}
		name := tabParts[1]
		fullPath := name
		if subpath != "" {
			fullPath = path.Join(subpath, name)
		}

		entries = append(entries, TreeEntry{
			Mode: mode,
			Type: entryType,
			SHA:  sha,
			Name: name,
			Path: fullPath,
			Size: size,
		})
	}
	return entries, nil
}

// GetBlobSize returns the byte size of a git object at the given ref and path.
func GetBlobSize(repoPath, ref, filePath string) (int64, error) {
	if ref == "" {
		ref = "HEAD"
	}
	if strings.HasPrefix(ref, "-") {
		return 0, fmt.Errorf("invalid ref")
	}
	target := fmt.Sprintf("%s:%s", ref, filePath)
	out, err := RunGit(repoPath, "cat-file", "-s", "--", target)
	if err != nil {
		return 0, err
	}
	sz, err := strconv.ParseInt(strings.TrimSpace(string(out)), 10, 64)
	if err != nil {
		return 0, fmt.Errorf("parse blob size: %w", err)
	}
	return sz, nil
}

func isBinaryBytes(data []byte) bool {
	sample := data
	if len(sample) > 8000 {
		sample = sample[:8000]
	}
	return bytes.IndexByte(sample, 0) >= 0
}

// trimIncompleteTrailingUTF8 removes up to 3 trailing bytes if a UTF-8 sequence was cut mid-rune.
func trimIncompleteTrailingUTF8(b []byte) []byte {
	for trim := 0; trim < 4 && len(b) > 0; trim++ {
		if utf8.Valid(b) {
			return b
		}
		// Check if the tail could just be a partial multi-byte UTF-8 rune; stop trimming once valid or after 3 bytes.
		b = b[:len(b)-1]
	}
	return b
}

// readBlobPrefix streams at most limit bytes from `git cat-file -p` without buffering huge blobs.
func readBlobPrefix(repoPath, target string, limit int64) ([]byte, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()

	cmd := exec.CommandContext(ctx, "git", "-c", "maintenance.autoDetach=false", "-c", "gc.autoDetach=false", "cat-file", "-p", "--", target)
	ConfigureGitCmd(cmd)
	if repoPath != "" {
		if abs, err := filepath.Abs(repoPath); err == nil {
			repoPath = abs
		}
		cmd.Dir = repoPath
	}

	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	if err := cmd.Start(); err != nil {
		return nil, err
	}

	buf, readErr := io.ReadAll(io.LimitReader(stdout, limit))
	_ = stdout.Close()
	cancel()
	waitErr := cmd.Wait()
	if readErr != nil {
		return nil, readErr
	}
	if len(buf) == 0 && waitErr != nil {
		return nil, fmt.Errorf("git cat-file failed: %w (stderr: %s)", waitErr, strings.TrimSpace(stderr.String()))
	}
	return buf, nil
}

// GetBlob returns the full content of a file at the given ref and path.
func GetBlob(repoPath, ref, filePath string) (*Blob, error) {
	return GetBlobWithLimit(repoPath, ref, filePath, 0)
}

// GetBlobWithLimit returns the file content up to maxBytes. When the blob exceeds maxBytes (> 0),
// only a bounded prefix preview is read so large files do not exhaust memory or stall responses.
func GetBlobWithLimit(repoPath, ref, filePath string, maxBytes int64) (*Blob, error) {
	if ref == "" {
		ref = "HEAD"
	}
	if strings.HasPrefix(ref, "-") {
		return nil, fmt.Errorf("invalid ref")
	}
	target := fmt.Sprintf("%s:%s", ref, filePath)

	if maxBytes > 0 {
		blobSize, err := GetBlobSize(repoPath, ref, filePath)
		if err != nil {
			return nil, err
		}
		if blobSize > maxBytes {
			previewLimit := DefaultBlobPreviewBytes
			if maxBytes < previewLimit {
				previewLimit = maxBytes
			}
			prefix, err := readBlobPrefix(repoPath, target, previewLimit)
			if err != nil {
				return nil, err
			}
			isBin := isBinaryBytes(prefix)
			content := ""
			if !isBin {
				content = string(trimIncompleteTrailingUTF8(prefix))
			}
			return &Blob{
				Size:      blobSize,
				Content:   content,
				IsBinary:  isBin,
				Truncated: true,
			}, nil
		}
	}

	out, err := RunGit(repoPath, "cat-file", "-p", "--", target)
	if err != nil {
		return nil, err
	}

	isBinary := isBinaryBytes(out)
	content := ""
	if !isBinary {
		content = string(out)
	}

	return &Blob{
		Size:     int64(len(out)),
		Content:  content,
		IsBinary: isBinary,
	}, nil
}

const (
	// DefaultMaxDiffBytes caps total patch text stored across all files in a diff response.
	DefaultMaxDiffBytes = 4 * 1024 * 1024
	// DefaultMaxFilePatchBytes caps patch text retained for a single file in a diff response.
	DefaultMaxFilePatchBytes = 256 * 1024
	// DefaultMaxRawDiffStreamBytes caps total bytes scanned from git diff-tree stdout.
	DefaultMaxRawDiffStreamBytes = 32 * 1024 * 1024
)

// ResolveBlobSHA resolves the Git blob object SHA for ref:filePath in O(1) without reading blob content.
func ResolveBlobSHA(repoPath, ref, filePath string) (string, error) {
	if ref == "" {
		ref = "HEAD"
	}
	if strings.HasPrefix(ref, "-") {
		return "", fmt.Errorf("invalid ref")
	}
	target := fmt.Sprintf("%s:%s", ref, filePath)
	out, err := RunGit(repoPath, "rev-parse", "--verify", "--end-of-options", target)
	if err != nil {
		return "", err
	}
	return strings.TrimSpace(string(out)), nil
}

// StreamRaw streams raw bytes of a file directly to out with O(1) memory footprint.
func StreamRaw(ctx context.Context, repoPath, ref, filePath string, out io.Writer) error {
	if ref == "" {
		ref = "HEAD"
	}
	if strings.HasPrefix(ref, "-") {
		return fmt.Errorf("invalid ref")
	}
	release, err := acquireGitSem(ctx, gitCmdSem)
	if err != nil {
		return err
	}
	defer release()

	target := fmt.Sprintf("%s:%s", ref, filePath)
	cmd := exec.CommandContext(ctx, "git", "-c", "maintenance.autoDetach=false", "-c", "gc.autoDetach=false", "cat-file", "-p", "--", target)
	ConfigureGitCmd(cmd)
	if repoPath != "" {
		if abs, err := filepath.Abs(repoPath); err == nil {
			repoPath = abs
		}
		cmd.Dir = repoPath
	}
	var stderr bytes.Buffer
	cmd.Stdout = out
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		return fmt.Errorf("git cat-file stream failed: %w (stderr: %s)", err, strings.TrimSpace(stderr.String()))
	}
	return nil
}

// GetRaw returns raw bytes of a file.
func GetRaw(repoPath, ref, filePath string) ([]byte, error) {
	if ref == "" {
		ref = "HEAD"
	}
	if strings.HasPrefix(ref, "-") {
		return nil, fmt.Errorf("invalid ref")
	}
	target := fmt.Sprintf("%s:%s", ref, filePath)
	return RunGit(repoPath, "cat-file", "-p", "--", target)
}

// GetCommitDiff returns the commit diff for a specific commit SHA.
func GetCommitDiff(repoPath, sha string) (*CommitDiff, error) {
	if strings.HasPrefix(sha, "-") {
		return nil, fmt.Errorf("invalid commit sha")
	}
	commits, err := GetCommits(repoPath, sha, 1, 0)
	var c *Commit
	if err == nil && len(commits) > 0 {
		c = &commits[0]
	}

	files, err := streamAndParseDiff(repoPath, "-c", "core.quotePath=false", "diff-tree", "-r", "-p", "-M", "--root", "--first-parent", "--end-of-options", sha)
	if err != nil {
		return nil, err
	}
	if files == nil {
		files = []FileDiff{}
	}

	return &CommitDiff{
		Commit: c,
		Files:  files,
	}, nil
}

// GetBranchDiff compares baseBranch and headBranch using the merge-base (three-dot diff),
// matching standard PR comparison semantics (changes introduced on headBranch since diverging from baseBranch).
func GetBranchDiff(repoPath, baseBranch, headBranch string) (*CompareResult, error) {
	if strings.HasPrefix(baseBranch, "-") || strings.HasPrefix(headBranch, "-") {
		return nil, fmt.Errorf("invalid branch name")
	}
	// Find merge base
	mbOut, mbErr := RunGit(repoPath, "merge-base", "--", baseBranch, headBranch)
	mergeBase := strings.TrimSpace(string(mbOut))
	mergeable := mbErr == nil && mergeBase != ""

	if mergeable {
		// Check actual mergeability using git merge-tree --write-tree (Git 2.38+)
		if _, mtErr := RunGit(repoPath, "merge-tree", "--write-tree", "--quiet", "--", baseBranch, headBranch); mtErr != nil {
			errMsg := strings.ToLower(mtErr.Error())
			if !strings.Contains(errMsg, "unknown option") && !strings.Contains(errMsg, "usage:") {
				mergeable = false
			}
		}
	}

	// Get commits in headBranch not in baseBranch
	commitRange := fmt.Sprintf("%s..%s", baseBranch, headBranch)
	commits, _ := GetCommits(repoPath, commitRange, 100, 0)

	// Get unified three-dot diff via plumbing `diff-tree` (works on bare repositories)
	diffLeft := baseBranch
	if mergeBase != "" {
		diffLeft = mergeBase
	}
	files, diffErr := streamAndParseDiff(repoPath, "-c", "core.quotePath=false", "diff-tree", "-p", "-r", "-M", "--end-of-options", diffLeft, headBranch)
	if diffErr != nil {
		return nil, fmt.Errorf("git diff-tree failed: %w", diffErr)
	}

	return &CompareResult{
		BaseBranch: baseBranch,
		HeadBranch: headBranch,
		Commits:    commits,
		Files:      files,
		Mergeable:  mergeable,
	}, nil
}

// streamAndParseDiff streams `git diff-tree` output and parses per-file patches under strict memory caps.
func streamAndParseDiff(repoPath string, args ...string) ([]FileDiff, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()

	release, err := acquireGitSem(ctx, gitCmdSem)
	if err != nil {
		return nil, err
	}
	defer release()

	fullArgs := make([]string, 0, len(args)+4)
	fullArgs = append(fullArgs, "-c", "maintenance.autoDetach=false", "-c", "gc.autoDetach=false")
	fullArgs = append(fullArgs, args...)

	cmd := exec.CommandContext(ctx, "git", fullArgs...)
	ConfigureGitCmd(cmd)
	if repoPath != "" {
		if abs, err := filepath.Abs(repoPath); err == nil {
			repoPath = abs
		}
		cmd.Dir = repoPath
	}

	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	if err := cmd.Start(); err != nil {
		return nil, err
	}

	reader := bufio.NewReaderSize(io.LimitReader(stdout, DefaultMaxRawDiffStreamBytes), 64*1024)
	var files []FileDiff
	var cur *FileDiff
	var patchBuf strings.Builder
	var filePatchTruncated bool
	var totalPatchBytes int

	flushCurrent := func() {
		if cur == nil {
			return
		}
		if filePatchTruncated {
			patchBuf.WriteString("\n... [file diff truncated for performance] ...\n")
		}
		cur.Patch = patchBuf.String()
		files = append(files, *cur)
		patchBuf.Reset()
		filePatchTruncated = false
		cur = nil
	}

	for {
		line, readErr := reader.ReadString('\n')
		if len(line) > 0 {
			trimmed := strings.TrimSuffix(line, "\n")
			if strings.HasPrefix(trimmed, "diff --git ") {
				flushCurrent()
				oldPath, newPath := parseDiffGitHeader(strings.TrimPrefix(trimmed, "diff --git "))
				cur = &FileDiff{
					OldPath: oldPath,
					NewPath: newPath,
					Status:  "M",
				}
				if totalPatchBytes < DefaultMaxDiffBytes {
					patchBuf.WriteString(line)
					totalPatchBytes += len(line)
				} else {
					filePatchTruncated = true
				}
			} else if cur != nil {
				if strings.HasPrefix(trimmed, "+") && !strings.HasPrefix(trimmed, "+++") {
					cur.Additions++
				} else if strings.HasPrefix(trimmed, "-") && !strings.HasPrefix(trimmed, "---") {
					cur.Deletions++
				} else if strings.HasPrefix(trimmed, "new file mode") {
					cur.Status = "A"
				} else if strings.HasPrefix(trimmed, "deleted file mode") {
					cur.Status = "D"
				} else if strings.HasPrefix(trimmed, "rename from ") {
					cur.Status = "R"
					cur.OldPath = strings.TrimPrefix(trimmed, "rename from ")
				} else if strings.HasPrefix(trimmed, "rename to ") {
					cur.Status = "R"
					cur.NewPath = strings.TrimPrefix(trimmed, "rename to ")
				}

				if !filePatchTruncated {
					if patchBuf.Len()+len(line) <= DefaultMaxFilePatchBytes && totalPatchBytes+len(line) <= DefaultMaxDiffBytes {
						patchBuf.WriteString(line)
						totalPatchBytes += len(line)
					} else {
						filePatchTruncated = true
					}
				}
			}
		}
		if readErr != nil {
			break
		}
	}
	flushCurrent()

	_ = stdout.Close()
	if waitErr := cmd.Wait(); waitErr != nil && len(files) == 0 {
		return nil, fmt.Errorf("git diff-tree failed: %w (stderr: %s)", waitErr, strings.TrimSpace(stderr.String()))
	}
	return files, nil
}

func parseDiffGitHeader(header string) (string, string) {
	if strings.HasPrefix(header, "a/") {
		rest := strings.TrimPrefix(header, "a/")
		if idx := strings.LastIndex(rest, " b/"); idx >= 0 {
			if len(rest)%2 == 1 {
				half := (len(rest) - 1) / 2
				if rest[half:half+3] == " b/" && rest[:half] == rest[half+3:] {
					return rest[:half], rest[half+3:]
				}
			}
			return rest[:idx], rest[idx+3:]
		}
	}
	parts := strings.Split(header, " ")
	if len(parts) >= 2 {
		return strings.TrimPrefix(parts[0], "a/"), strings.TrimPrefix(parts[1], "b/")
	}
	return "", ""
}

// MergeBranches performs a real Git merge (merge commit, squash, or rebase) inside a temporary working tree.
func MergeBranches(repoPath, baseBranch, headBranch, mergeStyle, message, authorName, authorEmail string) (string, error) {
	if abs, err := filepath.Abs(repoPath); err == nil {
		repoPath = abs
	}
	if strings.HasPrefix(baseBranch, "-") || strings.HasPrefix(headBranch, "-") {
		return "", fmt.Errorf("invalid branch name")
	}

	tempDir, err := os.MkdirTemp("", "progit-merge-*")
	if err != nil {
		return "", err
	}
	defer os.RemoveAll(tempDir)

	// Clone bare repo to temp working directory
	if _, err := RunGit("", "clone", "--branch", baseBranch, repoPath, tempDir); err != nil {
		return "", fmt.Errorf("clone base branch: %w", err)
	}

	// Ensure headBranch exists locally tracking origin/headBranch
	if _, err := RunGit(tempDir, "checkout", "-B", headBranch, "origin/"+headBranch); err != nil {
		if _, err := RunGit(tempDir, "fetch", "origin", headBranch+":"+headBranch); err != nil {
			return "", fmt.Errorf("fetch head branch: %w", err)
		}
	}
	// Switch back to baseBranch
	if _, err := RunGit(tempDir, "checkout", baseBranch); err != nil {
		return "", fmt.Errorf("checkout base branch: %w", err)
	}

	authorStr := fmt.Sprintf("%s <%s>", authorName, authorEmail)
	gitConfigArgs := []string{
		"-c", "core.hooksPath=",
		"-c", "user.name=" + authorName,
		"-c", "user.email=" + authorEmail,
	}

	switch mergeStyle {
	case "squash":
		if _, err := RunGit(tempDir, "merge", "--squash", headBranch); err != nil {
			return "", fmt.Errorf("squash merge failed: %w", err)
		}
		if message == "" {
			message = fmt.Sprintf("Squash and merge branch '%s' into '%s'", headBranch, baseBranch)
		}
		args := append(gitConfigArgs, "commit", "-m", message, "--author="+authorStr)
		if _, err := RunGit(tempDir, args...); err != nil {
			return "", fmt.Errorf("commit squash: %w", err)
		}
	case "rebase":
		if _, err := RunGit(tempDir, "checkout", headBranch); err != nil {
			return "", fmt.Errorf("checkout head branch: %w", err)
		}
		if _, err := RunGit(tempDir, "rebase", baseBranch); err != nil {
			return "", fmt.Errorf("rebase failed: %w", err)
		}
		if _, err := RunGit(tempDir, "checkout", baseBranch); err != nil {
			return "", fmt.Errorf("checkout base branch: %w", err)
		}
		if _, err := RunGit(tempDir, "merge", "--ff-only", headBranch); err != nil {
			return "", fmt.Errorf("fast-forward after rebase: %w", err)
		}
	default: // "merge" (standard merge commit)
		if message == "" {
			message = fmt.Sprintf("Merge branch '%s' into '%s'", headBranch, baseBranch)
		}
		args := append(gitConfigArgs, "merge", "--no-ff", "-m", message, headBranch)
		if _, err := RunGit(tempDir, args...); err != nil {
			return "", fmt.Errorf("merge commit failed: %w", err)
		}
	}

	// Push back to bare repository
	if _, err := RunGit(tempDir, "push", "origin", baseBranch); err != nil {
		return "", fmt.Errorf("push merged base branch: %w", err)
	}

	// Get latest commit SHA on base branch
	shaOut, err := RunGit(repoPath, "rev-parse", baseBranch)
	if err != nil {
		return "", err
	}
	return strings.TrimSpace(string(shaOut)), nil
}

// RevertCommit creates a new commit on branch (or newBranch) that cleanly reverses sha.
func RevertCommit(repoPath, branch, sha, authorName, authorEmail, message, newBranch string) (string, string, error) {
	if abs, err := filepath.Abs(repoPath); err == nil {
		repoPath = abs
	}
	branch = strings.TrimSpace(branch)
	sha = strings.TrimSpace(sha)
	newBranch = strings.TrimSpace(newBranch)
	if branch == "" || sha == "" || strings.HasPrefix(branch, "-") || strings.HasPrefix(sha, "-") || strings.HasPrefix(newBranch, "-") {
		return "", "", fmt.Errorf("invalid branch or commit reference")
	}

	refName := "refs/heads/" + branch
	curOut, err := RunGit(repoPath, "rev-parse", "--verify", refName)
	if err != nil {
		return "", "", fmt.Errorf("branch '%s' not found", branch)
	}
	currentHead := strings.TrimSpace(string(curOut))

	targetOut, err := RunGit(repoPath, "rev-parse", "--verify", sha+"^{commit}")
	if err != nil {
		return "", "", fmt.Errorf("commit '%s' not found", sha)
	}
	resolvedSHA := strings.TrimSpace(string(targetOut))

	if currentHead != resolvedSHA {
		return "", "", fmt.Errorf("only the latest (HEAD) commit of branch '%s' can be reverted", branch)
	}

	tempDir, err := os.MkdirTemp("", "progit-revert-*")
	if err != nil {
		return "", "", err
	}
	defer os.RemoveAll(tempDir)

	if _, err := RunGit("", "clone", "--branch", branch, repoPath, tempDir); err != nil {
		return "", "", fmt.Errorf("clone branch '%s': %w", branch, err)
	}

	targetBranch := branch
	if newBranch != "" && newBranch != branch {
		if _, err := RunGit(tempDir, "checkout", "-b", newBranch); err != nil {
			return "", "", fmt.Errorf("create branch '%s': %w", newBranch, err)
		}
		targetBranch = newBranch
	}

	// Verify commit exists and check whether it is a merge commit (>1 parent)
	parentsOut, err := RunGit(tempDir, "rev-list", "--parents", "-n", "1", sha)
	if err != nil {
		return "", "", fmt.Errorf("commit '%s' not found: %w", sha, err)
	}
	parentFields := strings.Fields(strings.TrimSpace(string(parentsOut)))
	if len(parentFields) <= 1 {
		return "", "", fmt.Errorf("cannot revert the initial root commit")
	}

	revertArgs := []string{"revert", "--no-commit"}
	if len(parentFields) > 2 {
		revertArgs = append(revertArgs, "-m", "1")
	}
	revertArgs = append(revertArgs, sha)
	if _, err := RunGit(tempDir, revertArgs...); err != nil {
		return "", "", fmt.Errorf("revert conflict or failure (resolve locally via git CLI): %w", err)
	}

	msg := strings.TrimSpace(message)
	if msg == "" {
		subjOut, _ := RunGit(tempDir, "log", "-1", "--format=%s", sha)
		subj := strings.TrimSpace(string(subjOut))
		if subj == "" {
			subj = sha
		}
		msg = fmt.Sprintf("Revert %q\n\nThis reverts commit %s.", subj, parentFields[0])
	}

	if strings.TrimSpace(authorName) == "" {
		authorName = "ProGit"
	}
	if strings.TrimSpace(authorEmail) == "" {
		authorEmail = "noreply@progit.local"
	}
	authorStr := fmt.Sprintf("%s <%s>", authorName, authorEmail)
	commitArgs := []string{
		"-c", "core.hooksPath=",
		"-c", "user.name=" + authorName,
		"-c", "user.email=" + authorEmail,
		"commit", "-m", msg, "--author=" + authorStr,
	}
	if _, err := RunGit(tempDir, commitArgs...); err != nil {
		return "", "", fmt.Errorf("commit revert: %w", err)
	}

	if _, err := RunGit(tempDir, "push", "origin", targetBranch); err != nil {
		return "", "", fmt.Errorf("push revert commit: %w", err)
	}

	newSHAOut, err := RunGit(repoPath, "rev-parse", targetBranch)
	if err != nil {
		return "", targetBranch, err
	}
	return strings.TrimSpace(string(newSHAOut)), targetBranch, nil
}

// DropHeadCommit removes the tip (HEAD) commit from an unprotected branch by moving the branch ref to its parent.
func DropHeadCommit(repoPath, branch, expectedHeadSHA string) (string, error) {
	branch = strings.TrimSpace(branch)
	expectedHeadSHA = strings.TrimSpace(expectedHeadSHA)
	if branch == "" || expectedHeadSHA == "" || strings.HasPrefix(branch, "-") || strings.HasPrefix(expectedHeadSHA, "-") {
		return "", fmt.Errorf("invalid branch or commit reference")
	}

	refName := "refs/heads/" + branch
	curOut, err := RunGit(repoPath, "rev-parse", "--verify", refName)
	if err != nil {
		return "", fmt.Errorf("branch '%s' not found", branch)
	}
	currentHead := strings.TrimSpace(string(curOut))

	expOut, err := RunGit(repoPath, "rev-parse", "--verify", expectedHeadSHA+"^{commit}")
	if err != nil {
		return "", fmt.Errorf("commit '%s' not found", expectedHeadSHA)
	}
	resolvedExpected := strings.TrimSpace(string(expOut))

	if currentHead != resolvedExpected {
		return "", fmt.Errorf("commit %s is not the tip (HEAD) of branch '%s' (current HEAD is %s). Use Revert Commit to undo historical commits safely", resolvedExpected[:7], branch, currentHead[:7])
	}

	parentOut, err := RunGit(repoPath, "rev-parse", "--verify", refName+"^")
	if err != nil {
		return "", fmt.Errorf("cannot remove the initial root commit of branch '%s'", branch)
	}
	parentSHA := strings.TrimSpace(string(parentOut))

	if _, err := RunGit(repoPath, "update-ref", refName, parentSHA, currentHead); err != nil {
		return "", fmt.Errorf("failed to reset branch '%s' to parent commit: %w", branch, err)
	}
	return parentSHA, nil
}

func parseDiffOutput(diffText string) []FileDiff {
	var files []FileDiff
	chunks := strings.Split(diffText, "diff --git ")
	for _, chunk := range chunks {
		if strings.TrimSpace(chunk) == "" {
			continue
		}
		lines := strings.Split(chunk, "\n")
		header := lines[0] // e.g. "a/foo.go b/foo.go" or "a/my file.go b/my file.go"
		oldPath := ""
		newPath := ""
		if strings.HasPrefix(header, "a/") {
			rest := strings.TrimPrefix(header, "a/")
			if idx := strings.LastIndex(rest, " b/"); idx >= 0 {
				// Prefer exact half-split when old == new (handles paths containing " b/")
				if len(rest)%2 == 1 {
					half := (len(rest) - 1) / 2
					if rest[half:half+3] == " b/" && rest[:half] == rest[half+3:] {
						oldPath = rest[:half]
						newPath = rest[half+3:]
					}
				}
				if oldPath == "" && newPath == "" {
					oldPath = rest[:idx]
					newPath = rest[idx+3:]
				}
			}
		}
		if oldPath == "" && newPath == "" {
			parts := strings.Split(header, " ")
			if len(parts) >= 2 {
				oldPath = strings.TrimPrefix(parts[0], "a/")
				newPath = strings.TrimPrefix(parts[1], "b/")
			}
		}

		status := "M"
		patch := "diff --git " + chunk
		adds := 0
		dels := 0
		for _, line := range lines {
			if strings.HasPrefix(line, "+") && !strings.HasPrefix(line, "+++") {
				adds++
			} else if strings.HasPrefix(line, "-") && !strings.HasPrefix(line, "---") {
				dels++
			} else if strings.HasPrefix(line, "new file mode") {
				status = "A"
			} else if strings.HasPrefix(line, "deleted file mode") {
				status = "D"
			} else if strings.HasPrefix(line, "rename from ") {
				status = "R"
				oldPath = strings.TrimPrefix(line, "rename from ")
			} else if strings.HasPrefix(line, "rename to ") {
				status = "R"
				newPath = strings.TrimPrefix(line, "rename to ")
			}
		}

		files = append(files, FileDiff{
			OldPath:   oldPath,
			NewPath:   newPath,
			Status:    status,
			Patch:     patch,
			Additions: adds,
			Deletions: dels,
		})
	}
	return files
}

// Wiki Page Types

type WikiPageMeta struct {
	Slug       string    `json:"slug"`
	Title      string    `json:"title"`
	LastCommit string    `json:"last_commit,omitempty"`
	Author     string    `json:"author,omitempty"`
	UpdatedAt  time.Time `json:"updated_at,omitempty"`
}

type WikiPage struct {
	Slug      string    `json:"slug"`
	Title     string    `json:"title"`
	Content   string    `json:"content"`
	Author    string    `json:"author"`
	Email     string    `json:"email"`
	CommitSHA string    `json:"commit_sha"`
	UpdatedAt time.Time `json:"updated_at"`
}

// GetWikiRepoPath returns the path to the wiki bare repository corresponding to repoPath.
func GetWikiRepoPath(repoPath string) string {
	if abs, err := filepath.Abs(repoPath); err == nil {
		repoPath = abs
	}
	return strings.TrimSuffix(repoPath, ".git") + ".wiki.git"
}

// InitWikiRepository initializes a bare repository for wiki documentation with an initial Home.md.
func InitWikiRepository(wikiRepoPath, repoName, authorName, authorEmail string) error {
	if abs, err := filepath.Abs(wikiRepoPath); err == nil {
		wikiRepoPath = abs
	}
	if _, err := os.Stat(wikiRepoPath); err == nil {
		return nil // already exists
	}

	tempDir, err := os.MkdirTemp("", "progit-wiki-init-*")
	if err != nil {
		return err
	}
	defer os.RemoveAll(tempDir)

	if _, err := RunGit("", "init", "--initial-branch=main", tempDir); err != nil {
		return err
	}

	welcomeContent := fmt.Sprintf("# Welcome to the %s Wiki!\n\nThis is the official project documentation. Feel free to create and edit pages.\n", repoName)
	if err := os.WriteFile(filepath.Join(tempDir, "Home.md"), []byte(welcomeContent), 0644); err != nil {
		return err
	}

	if _, err := RunGit(tempDir, "add", "Home.md"); err != nil {
		return err
	}

	if authorName == "" {
		authorName = "ProGit"
	}
	if authorEmail == "" {
		authorEmail = "wiki@progit.io"
	}
	commitArgs := []string{
		"-c", "user.name=" + authorName,
		"-c", "user.email=" + authorEmail,
		"commit", "-m", "Initial wiki page Home.md",
	}
	if _, err := RunGit(tempDir, commitArgs...); err != nil {
		return err
	}

	if err := os.MkdirAll(filepath.Dir(wikiRepoPath), 0755); err != nil {
		return err
	}

	if _, err := RunGit("", "clone", "--bare", tempDir, wikiRepoPath); err != nil {
		return err
	}

	return nil
}

// ListWikiPages returns all wiki pages found in the wiki repository.
func ListWikiPages(wikiRepoPath string) ([]WikiPageMeta, error) {
	if abs, err := filepath.Abs(wikiRepoPath); err == nil {
		wikiRepoPath = abs
	}
	if _, err := os.Stat(wikiRepoPath); os.IsNotExist(err) {
		return []WikiPageMeta{}, nil
	}

	branch := GetDefaultBranch(wikiRepoPath)
	if branch == "" {
		branch = "main"
	}

	entries, err := GetTree(wikiRepoPath, branch, "")
	if err != nil {
		return []WikiPageMeta{}, nil
	}

	var pages []WikiPageMeta
	for _, e := range entries {
		if strings.HasSuffix(e.Name, ".md") {
			slug := strings.TrimSuffix(e.Name, ".md")
			title := strings.ReplaceAll(slug, "-", " ")
			commits, _ := GetCommits(wikiRepoPath, branch, 1, 0)
			meta := WikiPageMeta{
				Slug:  slug,
				Title: title,
			}
			if len(commits) > 0 {
				meta.LastCommit = commits[0].ShortSHA
				meta.Author = commits[0].Author
				meta.UpdatedAt = commits[0].Timestamp
			}
			pages = append(pages, meta)
		}
	}
	return pages, nil
}

// GetWikiPage loads a specific wiki page by slug.
func GetWikiPage(wikiRepoPath, slug string) (*WikiPage, error) {
	if abs, err := filepath.Abs(wikiRepoPath); err == nil {
		wikiRepoPath = abs
	}
	if slug == "" {
		slug = "Home"
	}
	cleanSlug := strings.TrimSuffix(slug, ".md")
	fileName := cleanSlug + ".md"

	branch := GetDefaultBranch(wikiRepoPath)
	if branch == "" {
		branch = "main"
	}

	blob, err := GetBlob(wikiRepoPath, branch, fileName)
	if (err != nil || blob == nil) && (strings.EqualFold(cleanSlug, "home") || strings.EqualFold(cleanSlug, "readme")) {
		if strings.EqualFold(cleanSlug, "home") {
			blob, err = GetBlob(wikiRepoPath, branch, "README.md")
		} else {
			blob, err = GetBlob(wikiRepoPath, branch, "Home.md")
		}
	}
	if err != nil || blob == nil {
		return nil, fmt.Errorf("wiki page '%s' not found", cleanSlug)
	}

	commits, _ := GetCommits(wikiRepoPath, branch, 1, 0)
	author := "ProGit"
	email := "wiki@progit.io"
	sha := ""
	updatedAt := time.Now()
	if len(commits) > 0 {
		author = commits[0].Author
		email = commits[0].Email
		sha = commits[0].SHA
		updatedAt = commits[0].Timestamp
	}

	title := strings.ReplaceAll(cleanSlug, "-", " ")
	return &WikiPage{
		Slug:      cleanSlug,
		Title:     title,
		Content:   blob.Content,
		Author:    author,
		Email:     email,
		CommitSHA: sha,
		UpdatedAt: updatedAt,
	}, nil
}

// SaveWikiPage creates or updates a wiki page with a real Git commit.
func SaveWikiPage(wikiRepoPath, repoName, slug, title, content, authorName, authorEmail, message string) error {
	if abs, err := filepath.Abs(wikiRepoPath); err == nil {
		wikiRepoPath = abs
	}

	cleanSlug, err := ValidateWikiSlug(slug)
	if err != nil {
		return err
	}
	cleanSlug = strings.ReplaceAll(cleanSlug, " ", "-")
	fileName := cleanSlug + ".md"

	if authorName == "" {
		authorName = "ProGit"
	}
	if authorEmail == "" {
		authorEmail = "wiki@progit.io"
	}
	if message == "" {
		message = fmt.Sprintf("Initial wiki page %s", cleanSlug)
	}

	// If wiki repository does not exist yet, initialize it directly with the first page
	if _, err := os.Stat(wikiRepoPath); os.IsNotExist(err) {
		tempDir, err := os.MkdirTemp("", "progit-wiki-init-*")
		if err != nil {
			return err
		}
		defer os.RemoveAll(tempDir)

		if _, err := RunGit("", "init", "--initial-branch=main", tempDir); err != nil {
			return err
		}

		filePath := filepath.Join(tempDir, fileName)
		if err := os.WriteFile(filePath, []byte(content), 0644); err != nil {
			return err
		}

		if _, err := RunGit(tempDir, "add", "--", fileName); err != nil {
			return err
		}

		commitArgs := []string{
			"-c", "core.hooksPath=",
			"-c", "user.name=" + authorName,
			"-c", "user.email=" + authorEmail,
			"commit", "-m", message,
		}
		if _, err := RunGit(tempDir, commitArgs...); err != nil {
			return err
		}

		if err := os.MkdirAll(filepath.Dir(wikiRepoPath), 0755); err != nil {
			return err
		}

		if _, err := RunGit("", "clone", "--bare", tempDir, wikiRepoPath); err != nil {
			return err
		}

		return nil
	}

	tempDir, err := os.MkdirTemp("", "progit-wiki-work-*")
	if err != nil {
		return err
	}
	defer os.RemoveAll(tempDir)

	if _, err := RunGit("", "clone", wikiRepoPath, tempDir); err != nil {
		return fmt.Errorf("clone wiki repository failed: %w", err)
	}

	filePath := filepath.Join(tempDir, fileName)
	if err := os.WriteFile(filePath, []byte(content), 0644); err != nil {
		return err
	}

	if _, err := RunGit(tempDir, "add", "--", fileName); err != nil {
		return err
	}

	// If no changes were staged, the page already contains the requested content.
	// Return success (idempotent no-op) instead of failing on git commit clean working tree.
	statusOut, statusErr := RunGit(tempDir, "status", "--porcelain")
	if statusErr == nil && len(bytes.TrimSpace(statusOut)) == 0 {
		return nil
	}

	authorStr := fmt.Sprintf("%s <%s>", authorName, authorEmail)
	gitConfigArgs := []string{
		"-c", "core.hooksPath=",
		"-c", "user.name=" + authorName,
		"-c", "user.email=" + authorEmail,
	}

	commitArgs := append(gitConfigArgs, "commit", "-m", message, "--author="+authorStr)
	if _, err := RunGit(tempDir, commitArgs...); err != nil {
		errLower := strings.ToLower(err.Error())
		if strings.Contains(errLower, "nothing to commit") || strings.Contains(errLower, "working tree clean") {
			return nil
		}
		return fmt.Errorf("commit wiki page failed: %w", err)
	}

	// Detect current branch in cloned working tree
	branchBytes, branchErr := RunGit(tempDir, "rev-parse", "--abbrev-ref", "HEAD")
	branch := "main"
	if branchErr == nil && len(bytes.TrimSpace(branchBytes)) > 0 {
		branch = strings.TrimSpace(string(branchBytes))
	}

	if _, err := RunGit(tempDir, "push", "origin", branch); err != nil {
		return fmt.Errorf("push wiki commit failed: %w", err)
	}

	return nil
}

// DeleteWikiPage deletes a wiki page and commits the removal.
func DeleteWikiPage(wikiRepoPath, slug, authorName, authorEmail string) error {
	if abs, err := filepath.Abs(wikiRepoPath); err == nil {
		wikiRepoPath = abs
	}
	if _, err := os.Stat(wikiRepoPath); os.IsNotExist(err) {
		return fmt.Errorf("wiki repository does not exist")
	}

	cleanSlug, err := ValidateWikiSlug(slug)
	if err != nil {
		return err
	}
	cleanSlug = strings.ReplaceAll(cleanSlug, " ", "-")
	fileName := cleanSlug + ".md"

	tempDir, err := os.MkdirTemp("", "progit-wiki-rm-*")
	if err != nil {
		return err
	}
	defer os.RemoveAll(tempDir)

	if _, err := RunGit("", "clone", wikiRepoPath, tempDir); err != nil {
		return fmt.Errorf("clone wiki repository failed: %w", err)
	}

	targetFile := filepath.Join(tempDir, fileName)
	if _, err := os.Stat(targetFile); os.IsNotExist(err) {
		return fmt.Errorf("page '%s' does not exist", cleanSlug)
	}

	if _, err := RunGit(tempDir, "rm", "--", fileName); err != nil {
		return err
	}

	message := fmt.Sprintf("Delete page %s", cleanSlug)
	authorStr := fmt.Sprintf("%s <%s>", authorName, authorEmail)
	gitConfigArgs := []string{
		"-c", "core.hooksPath=",
		"-c", "user.name=" + authorName,
		"-c", "user.email=" + authorEmail,
	}

	commitArgs := append(gitConfigArgs, "commit", "-m", message, "--author="+authorStr)
	if _, err := RunGit(tempDir, commitArgs...); err != nil {
		return fmt.Errorf("commit page deletion failed: %w", err)
	}

	// Detect current branch in cloned working tree
	branchBytes, branchErr := RunGit(tempDir, "rev-parse", "--abbrev-ref", "HEAD")
	branch := "main"
	if branchErr == nil && len(bytes.TrimSpace(branchBytes)) > 0 {
		branch = strings.TrimSpace(string(branchBytes))
	}

	if _, err := RunGit(tempDir, "push", "origin", branch); err != nil {
		return fmt.Errorf("push deletion failed: %w", err)
	}

	return nil
}

// UploadedFile represents a file payload with its target relative path and binary contents.
type UploadedFile struct {
	Path string
	Data []byte
}

// SaveFile creates or updates a file directly in the repository and commits it.
func SaveFile(repoPath, branch, filePath, content, authorName, authorEmail, message, newBranch string) (string, string, error) {
	return SaveFiles(repoPath, branch, map[string]string{filePath: content}, authorName, authorEmail, message, newBranch)
}

// SaveFiles creates or updates one or more files directly in a repository and commits them atomically.
func SaveFiles(repoPath, branch string, files map[string]string, authorName, authorEmail, message, newBranch string) (string, string, error) {
	if len(files) == 0 {
		return "", "", fmt.Errorf("at least one file is required")
	}
	if abs, err := filepath.Abs(repoPath); err == nil {
		repoPath = abs
	}
	if branch == "" {
		branch = "main"
	}
	if strings.HasPrefix(branch, "-") || strings.HasPrefix(newBranch, "-") {
		return "", "", fmt.Errorf("invalid branch name")
	}
	targetBranch := branch
	if newBranch != "" && newBranch != branch {
		targetBranch = newBranch
	}

	cleanPaths := make([]string, 0, len(files))
	validated := make(map[string]string, len(files))
	for fp, content := range files {
		cleanFilePath, err := ValidateRepoPath(fp)
		if err != nil {
			return "", "", err
		}
		cleanPaths = append(cleanPaths, cleanFilePath)
		validated[cleanFilePath] = content
	}
	sort.Strings(cleanPaths)

	tempDir, err := os.MkdirTemp("", "progit-file-edit-*")
	if err != nil {
		return "", "", err
	}
	defer os.RemoveAll(tempDir)

	branches, _ := GetBranches(repoPath)
	hasBranches := len(branches) > 0

	if hasBranches {
		cloneArgs := []string{"clone", "--branch", branch, repoPath, tempDir}
		if _, err := RunGit("", cloneArgs...); err != nil {
			if _, err := RunGit("", "clone", repoPath, tempDir); err != nil {
				return "", "", fmt.Errorf("clone failed: %w", err)
			}
		}
	} else {
		if _, err := RunGit("", "init", "--initial-branch="+branch, tempDir); err != nil {
			return "", "", fmt.Errorf("init temp repo failed: %w", err)
		}
		if _, err := RunGit(tempDir, "remote", "add", "origin", repoPath); err != nil {
			return "", "", fmt.Errorf("remote add failed: %w", err)
		}
	}

	if newBranch != "" && newBranch != branch {
		if _, err := RunGit(tempDir, "checkout", "-b", newBranch); err != nil {
			return "", "", fmt.Errorf("create branch %s failed: %w", newBranch, err)
		}
	}

	cleanTemp := filepath.Clean(tempDir)
	addArgs := []string{"add", "--"}
	for _, cleanFilePath := range cleanPaths {
		relSlash := filepath.FromSlash(cleanFilePath)
		destPath := filepath.Join(tempDir, relSlash)
		cleanDest := filepath.Clean(destPath)
		if !strings.HasPrefix(cleanDest, cleanTemp+string(filepath.Separator)) {
			return "", "", fmt.Errorf("file path escapes repository boundary")
		}
		if err := os.MkdirAll(filepath.Dir(destPath), 0755); err != nil {
			return "", "", fmt.Errorf("create directory failed: %w", err)
		}
		if err := os.WriteFile(destPath, []byte(validated[cleanFilePath]), 0644); err != nil {
			return "", "", fmt.Errorf("write file failed: %w", err)
		}
		addArgs = append(addArgs, relSlash)
	}

	if _, err := RunGit(tempDir, addArgs...); err != nil {
		return "", "", fmt.Errorf("git add failed: %w", err)
	}

	// Check if there are any staged changes. If not, content is identical to HEAD.
	statusOut, statusErr := RunGit(tempDir, "status", "--porcelain")
	if statusErr == nil && len(bytes.TrimSpace(statusOut)) == 0 {
		headSha, _ := RunGit(tempDir, "rev-parse", "HEAD")
		return strings.TrimSpace(string(headSha)), targetBranch, nil
	}

	if message == "" {
		message = fmt.Sprintf("Update %s", cleanPaths[0])
	}
	if authorName == "" {
		authorName = "ProGit"
	}
	if authorEmail == "" {
		authorEmail = "git@progit.io"
	}
	authorStr := fmt.Sprintf("%s <%s>", authorName, authorEmail)
	gitConfigArgs := []string{
		"-c", "core.hooksPath=",
		"-c", "user.name=" + authorName,
		"-c", "user.email=" + authorEmail,
	}

	commitArgs := append(gitConfigArgs, "commit", "-m", message, "--author="+authorStr)
	if _, err := RunGit(tempDir, commitArgs...); err != nil {
		errLower := strings.ToLower(err.Error())
		if strings.Contains(errLower, "nothing to commit") || strings.Contains(errLower, "working tree clean") {
			headSha, _ := RunGit(tempDir, "rev-parse", "HEAD")
			return strings.TrimSpace(string(headSha)), targetBranch, nil
		}
		return "", "", fmt.Errorf("git commit failed: %w", err)
	}

	if _, err := RunGit(tempDir, "push", "origin", targetBranch); err != nil {
		return "", "", fmt.Errorf("git push failed: %w", err)
	}

	shaOut, _ := RunGit(tempDir, "rev-parse", "HEAD")
	sha := strings.TrimSpace(string(shaOut))

	return sha, targetBranch, nil
}

// DeleteFile deletes a file directly from the repository and commits the removal.
func DeleteFile(repoPath, branch, filePath, authorName, authorEmail, message, newBranch string) (string, string, error) {
	if abs, err := filepath.Abs(repoPath); err == nil {
		repoPath = abs
	}
	if branch == "" {
		branch = "main"
	}
	if strings.HasPrefix(branch, "-") || strings.HasPrefix(newBranch, "-") {
		return "", "", fmt.Errorf("invalid branch name")
	}
	targetBranch := branch
	if newBranch != "" && newBranch != branch {
		targetBranch = newBranch
	}

	cleanFilePath, err := ValidateRepoPath(filePath)
	if err != nil {
		return "", "", err
	}

	tempDir, err := os.MkdirTemp("", "progit-file-delete-*")
	if err != nil {
		return "", "", err
	}
	defer os.RemoveAll(tempDir)

	cloneArgs := []string{"clone", "--branch", branch, repoPath, tempDir}
	if _, err := RunGit("", cloneArgs...); err != nil {
		return "", "", fmt.Errorf("clone failed: %w", err)
	}

	if newBranch != "" && newBranch != branch {
		if _, err := RunGit(tempDir, "checkout", "-b", newBranch); err != nil {
			return "", "", fmt.Errorf("create branch %s failed: %w", newBranch, err)
		}
	}

	destPath := filepath.Join(tempDir, filepath.FromSlash(cleanFilePath))
	cleanTemp := filepath.Clean(tempDir)
	cleanDest := filepath.Clean(destPath)
	if !strings.HasPrefix(cleanDest, cleanTemp+string(filepath.Separator)) {
		return "", "", fmt.Errorf("file path escapes repository boundary")
	}
	if _, err := os.Stat(destPath); os.IsNotExist(err) {
		return "", "", fmt.Errorf("file '%s' does not exist", cleanFilePath)
	}

	if _, err := RunGit(tempDir, "rm", "--", filepath.FromSlash(cleanFilePath)); err != nil {
		return "", "", fmt.Errorf("git rm failed: %w", err)
	}

	if message == "" {
		message = fmt.Sprintf("Delete %s", cleanFilePath)
	}
	if authorName == "" {
		authorName = "ProGit"
	}
	if authorEmail == "" {
		authorEmail = "git@progit.io"
	}
	authorStr := fmt.Sprintf("%s <%s>", authorName, authorEmail)
	gitConfigArgs := []string{
		"-c", "core.hooksPath=",
		"-c", "user.name=" + authorName,
		"-c", "user.email=" + authorEmail,
	}

	commitArgs := append(gitConfigArgs, "commit", "-m", message, "--author="+authorStr)
	if _, err := RunGit(tempDir, commitArgs...); err != nil {
		errLower := strings.ToLower(err.Error())
		if strings.Contains(errLower, "nothing to commit") || strings.Contains(errLower, "working tree clean") {
			headSha, _ := RunGit(tempDir, "rev-parse", "HEAD")
			return strings.TrimSpace(string(headSha)), targetBranch, nil
		}
		return "", "", fmt.Errorf("git commit failed: %w", err)
	}

	if _, err := RunGit(tempDir, "push", "origin", targetBranch); err != nil {
		return "", "", fmt.Errorf("git push failed: %w", err)
	}

	shaOut, _ := RunGit(tempDir, "rev-parse", "HEAD")
	sha := strings.TrimSpace(string(shaOut))

	return sha, targetBranch, nil
}

// UploadFiles commits multiple files / directories into the repository in a single atomic commit.
func UploadFiles(repoPath, branch, baseSubPath string, files []UploadedFile, authorName, authorEmail, message, newBranch string) (string, string, error) {
	if len(files) == 0 {
		return "", "", fmt.Errorf("no files to upload")
	}
	if abs, err := filepath.Abs(repoPath); err == nil {
		repoPath = abs
	}
	if branch == "" {
		branch = "main"
	}
	if strings.HasPrefix(branch, "-") || strings.HasPrefix(newBranch, "-") {
		return "", "", fmt.Errorf("invalid branch name")
	}
	targetBranch := branch
	if newBranch != "" && newBranch != branch {
		targetBranch = newBranch
	}

	cleanBasePath := ""
	if baseSubPath != "" {
		cbp, err := ValidateRepoPath(baseSubPath)
		if err != nil {
			return "", "", fmt.Errorf("invalid base path: %w", err)
		}
		cleanBasePath = cbp
	}

	tempDir, err := os.MkdirTemp("", "progit-upload-*")
	if err != nil {
		return "", "", err
	}
	defer os.RemoveAll(tempDir)

	branches, _ := GetBranches(repoPath)
	hasBranches := len(branches) > 0

	if hasBranches {
		cloneArgs := []string{"clone", "--branch", branch, repoPath, tempDir}
		if _, err := RunGit("", cloneArgs...); err != nil {
			if _, err := RunGit("", "clone", repoPath, tempDir); err != nil {
				return "", "", fmt.Errorf("clone failed: %w", err)
			}
		}
	} else {
		if _, err := RunGit("", "init", "--initial-branch="+branch, tempDir); err != nil {
			return "", "", fmt.Errorf("init temp repo failed: %w", err)
		}
		if _, err := RunGit(tempDir, "remote", "add", "origin", repoPath); err != nil {
			return "", "", fmt.Errorf("remote add failed: %w", err)
		}
	}

	if newBranch != "" && newBranch != branch {
		if _, err := RunGit(tempDir, "checkout", "-b", newBranch); err != nil {
			return "", "", fmt.Errorf("create branch %s failed: %w", newBranch, err)
		}
	}

	cleanTemp := filepath.Clean(tempDir)
	for _, f := range files {
		cleanRelPath, err := ValidateRepoPath(f.Path)
		if err != nil {
			return "", "", fmt.Errorf("invalid file path '%s': %w", f.Path, err)
		}
		fullRel := cleanRelPath
		if cleanBasePath != "" {
			fullRel = path.Join(cleanBasePath, cleanRelPath)
		}
		destPath := filepath.Join(tempDir, filepath.FromSlash(fullRel))
		cleanDest := filepath.Clean(destPath)
		if !strings.HasPrefix(cleanDest, cleanTemp+string(filepath.Separator)) {
			return "", "", fmt.Errorf("file path '%s' escapes repository boundary", fullRel)
		}

		if err := os.MkdirAll(filepath.Dir(destPath), 0755); err != nil {
			return "", "", fmt.Errorf("create directory for %s failed: %w", fullRel, err)
		}
		if err := os.WriteFile(destPath, f.Data, 0644); err != nil {
			return "", "", fmt.Errorf("write file %s failed: %w", fullRel, err)
		}
		if _, err := RunGit(tempDir, "add", "--", filepath.FromSlash(fullRel)); err != nil {
			return "", "", fmt.Errorf("git add %s failed: %w", fullRel, err)
		}
	}

	if message == "" {
		message = fmt.Sprintf("Upload %d files", len(files))
	}
	if authorName == "" {
		authorName = "ProGit"
	}
	if authorEmail == "" {
		authorEmail = "git@progit.io"
	}
	authorStr := fmt.Sprintf("%s <%s>", authorName, authorEmail)
	gitConfigArgs := []string{
		"-c", "core.hooksPath=",
		"-c", "user.name=" + authorName,
		"-c", "user.email=" + authorEmail,
	}

	commitArgs := append(gitConfigArgs, "commit", "-m", message, "--author="+authorStr)
	if _, err := RunGit(tempDir, commitArgs...); err != nil {
		errLower := strings.ToLower(err.Error())
		if strings.Contains(errLower, "nothing to commit") || strings.Contains(errLower, "working tree clean") {
			headSha, _ := RunGit(tempDir, "rev-parse", "HEAD")
			return strings.TrimSpace(string(headSha)), targetBranch, nil
		}
		return "", "", fmt.Errorf("git commit failed: %w", err)
	}

	if _, err := RunGit(tempDir, "push", "origin", targetBranch); err != nil {
		return "", "", fmt.Errorf("git push failed: %w", err)
	}

	shaOut, _ := RunGit(tempDir, "rev-parse", "HEAD")
	sha := strings.TrimSpace(string(shaOut))

	return sha, targetBranch, nil
}

// ============================================================================
// Git Blame & In-Repo Code Search (P2 & P3)
// ============================================================================

type BlameLine struct {
	LineNumber int    `json:"line_number"`
	CommitSHA  string `json:"commit_sha"`
	ShortSHA   string `json:"short_sha"`
	Author     string `json:"author"`
	AuthorMail string `json:"author_mail"`
	Timestamp  string `json:"timestamp"`
	Summary    string `json:"summary"`
	Content    string `json:"content"`
}

func GetBlame(repoDir, ref, filePath string) ([]BlameLine, error) {
	if ref == "" {
		ref = "HEAD"
	}
	if strings.HasPrefix(ref, "-") {
		return nil, fmt.Errorf("invalid branch or ref name")
	}
	cleanPath, err := ValidateRepoPath(filePath)
	if err != nil {
		return nil, err
	}

	if size, err := GetBlobSize(repoDir, ref, cleanPath); err == nil && size > DefaultMaxBlameBytes {
		return nil, fmt.Errorf("file is too large (%d bytes) for inline git blame", size)
	}

	out, err := RunGit(repoDir, "blame", "--line-porcelain", ref, "--", cleanPath)
	if err != nil {
		return nil, fmt.Errorf("git blame failed: %v", err)
	}

	lines := strings.Split(string(out), "\n")
	var result []BlameLine
	var currentSha, currentAuthor, currentMail, currentSummary, currentTimestamp string

	lineNum := 1
	for _, l := range lines {
		if l == "" {
			continue
		}
		if strings.HasPrefix(l, "\t") {
			// Tab prefix denotes line content
			content := strings.TrimPrefix(l, "\t")
			shortSha := currentSha
			if len(shortSha) > 7 {
				shortSha = shortSha[:7]
			}
			result = append(result, BlameLine{
				LineNumber: lineNum,
				CommitSHA:  currentSha,
				ShortSHA:   shortSha,
				Author:     currentAuthor,
				AuthorMail: currentMail,
				Timestamp:  currentTimestamp,
				Summary:    currentSummary,
				Content:    content,
			})
			lineNum++
			continue
		}

		parts := strings.SplitN(l, " ", 2)
		header := parts[0]
		val := ""
		if len(parts) > 1 {
			val = parts[1]
		}

		if len(header) == 40 && isHex(header) {
			currentSha = header
		} else if header == "author" {
			currentAuthor = val
		} else if header == "author-mail" {
			currentMail = strings.Trim(val, "<>")
		} else if header == "author-time" {
			if sec, err := strconv.ParseInt(val, 10, 64); err == nil {
				currentTimestamp = time.Unix(sec, 0).Format(time.RFC3339)
			} else {
				currentTimestamp = val
			}
		} else if header == "summary" {
			currentSummary = val
		}
	}

	return result, nil
}

func isHex(s string) bool {
	for _, c := range s {
		if !((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F')) {
			return false
		}
	}
	return true
}

type CodeMatch struct {
	Path       string `json:"path"`
	LineNumber int    `json:"line_number"`
	Content    string `json:"content"`
}

func SearchCode(repoDir, ref, query string) ([]CodeMatch, error) {
	if ref == "" {
		ref = "HEAD"
	}
	if strings.HasPrefix(ref, "-") {
		return nil, fmt.Errorf("invalid branch or ref name")
	}
	if query == "" {
		return nil, nil
	}

	out, err := RunGit(repoDir, "grep", "-n", "-I", "-i", "--max-count=150", "-e", query, "--", ref)
	if err != nil {
		// Exit code 1 from git grep means no matches found
		return []CodeMatch{}, nil
	}

	lines := strings.Split(strings.TrimSpace(string(out)), "\n")
	var matches []CodeMatch
	prefix := ref + ":"

	for _, line := range lines {
		if line == "" {
			continue
		}
		line = strings.TrimPrefix(line, prefix)
		parts := strings.SplitN(line, ":", 3)
		if len(parts) < 3 {
			continue
		}
		path := parts[0]
		lineNo, err := strconv.Atoi(parts[1])
		if err != nil {
			continue
		}
		content := parts[2]
		matches = append(matches, CodeMatch{
			Path:       path,
			LineNumber: lineNo,
			Content:    content,
		})
	}

	return matches, nil
}

// ValidateGitRef validates a branch, tag, or commit ref against control characters,
// path traversal, flag injection, and invalid git ref syntax.
func ValidateGitRef(ref string) error {
	ref = strings.TrimSpace(ref)
	if ref == "" {
		return fmt.Errorf("ref cannot be empty")
	}
	if len(ref) > 256 {
		return fmt.Errorf("ref too long")
	}
	if strings.HasPrefix(ref, "-") {
		return fmt.Errorf("ref cannot start with '-'")
	}
	if strings.HasPrefix(ref, "/") || strings.HasSuffix(ref, "/") || strings.Contains(ref, "//") {
		return fmt.Errorf("invalid ref path")
	}
	if strings.Contains(ref, "..") || strings.Contains(ref, "@{") || strings.HasSuffix(ref, ".lock") {
		return fmt.Errorf("invalid ref sequence")
	}
	for _, r := range ref {
		if r < 0x20 || r == 0x7f {
			return fmt.Errorf("ref contains control character")
		}
		switch r {
		case ' ', '~', '^', ':', '?', '*', '[', '\\':
			return fmt.Errorf("ref contains invalid character")
		}
	}
	return nil
}

// ResolveRef verifies and resolves a git branch, tag, or commit reference to a canonical commit/tree SHA.
func ResolveRef(repoPath, ref string) (string, error) {
	if err := ValidateGitRef(ref); err != nil {
		return "", err
	}
	out, err := RunGit(repoPath, "rev-parse", "--verify", "--end-of-options", ref+"^{commit}")
	if err != nil {
		out, err = RunGit(repoPath, "rev-parse", "--verify", "--end-of-options", ref+"^{tree}")
		if err != nil {
			return "", err
		}
	}
	sha := strings.TrimSpace(string(out))
	if sha == "" {
		return "", fmt.Errorf("empty resolved sha")
	}
	return sha, nil
}

// CreateArchiveZip streams a ZIP archive of resolvedSHA with the given folder prefix to out.
func CreateArchiveZip(repoPath, resolvedSHA, prefix string, out io.Writer) error {
	if err := ValidateGitRef(resolvedSHA); err != nil {
		return err
	}
	prefix = strings.Trim(prefix, "/")
	if abs, err := filepath.Abs(repoPath); err == nil {
		repoPath = abs
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()

	args := []string{"-c", "maintenance.autoDetach=false", "-c", "gc.autoDetach=false", "archive", "--format=zip"}
	if prefix != "" {
		args = append(args, "--prefix="+prefix+"/")
	}
	args = append(args, resolvedSHA)

	cmd := exec.CommandContext(ctx, "git", args...)
	ConfigureGitCmd(cmd)
	cmd.Dir = repoPath
	var stderr bytes.Buffer
	cmd.Stdout = out
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		return fmt.Errorf("git archive failed: %w (stderr: %s)", err, stderr.String())
	}
	return nil
}

func runGitSimple(repoPath string, args ...string) (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, "git", args...)
	ConfigureGitCmd(cmd)
	cmd.Dir = repoPath
	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		return "", fmt.Errorf("git %s failed: %w (%s)", strings.Join(args, " "), err, stderr.String())
	}
	return stdout.String(), nil
}

// PruneOldCommitsKeepLast compacts a branch so only the latest `keep` commits remain,
// reclaiming older binary blobs (used for executive workspaces).
func PruneOldCommitsKeepLast(repoPath, branch string, keep int) error {
	if keep < 1 {
		keep = 3
	}
	if err := ValidateGitRef(branch); err != nil {
		return err
	}
	if abs, err := filepath.Abs(repoPath); err == nil {
		repoPath = abs
	}

	out, err := runGitSimple(repoPath, "rev-list", "--reverse", "refs/heads/"+branch)
	if err != nil {
		return err
	}
	rawLines := strings.Split(strings.TrimSpace(out), "\n")
	shas := make([]string, 0, len(rawLines))
	for _, l := range rawLines {
		l = strings.TrimSpace(l)
		if l != "" {
			shas = append(shas, l)
		}
	}
	if len(shas) <= keep {
		return nil
	}

	tail := shas[len(shas)-keep:]
	var parentSHA string
	for idx, oldSHA := range tail {
		metaOut, err := runGitSimple(repoPath, "log", "-1", "--format=%an%x00%ae%x00%aI%x00%B", oldSHA)
		if err != nil {
			return err
		}
		parts := strings.SplitN(metaOut, "\x00", 4)
		authorName, authorEmail, authorDate, msg := "ProGit", "progit@local", "", "Snapshot"
		if len(parts) == 4 {
			authorName = strings.TrimSpace(parts[0])
			authorEmail = strings.TrimSpace(parts[1])
			authorDate = strings.TrimSpace(parts[2])
			msg = strings.TrimSpace(parts[3])
		}
		if msg == "" {
			msg = "Snapshot"
		}

		treeOut, err := runGitSimple(repoPath, "rev-parse", oldSHA+"^{tree}")
		if err != nil {
			return err
		}
		treeSHA := strings.TrimSpace(treeOut)

		args := []string{"commit-tree", treeSHA, "-m", msg}
		if idx > 0 && parentSHA != "" {
			args = []string{"commit-tree", treeSHA, "-p", parentSHA, "-m", msg}
		}

		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		cmd := exec.CommandContext(ctx, "git", args...)
		ConfigureGitCmd(cmd)
		cmd.Dir = repoPath
		cmd.Env = append(os.Environ(),
			"GIT_AUTHOR_NAME="+authorName,
			"GIT_AUTHOR_EMAIL="+authorEmail,
			"GIT_AUTHOR_DATE="+authorDate,
			"GIT_COMMITTER_NAME="+authorName,
			"GIT_COMMITTER_EMAIL="+authorEmail,
			"GIT_COMMITTER_DATE="+authorDate,
		)
		var stdout, stderr bytes.Buffer
		cmd.Stdout = &stdout
		cmd.Stderr = &stderr
		if err := cmd.Run(); err != nil {
			cancel()
			return fmt.Errorf("commit-tree failed: %w (%s)", err, stderr.String())
		}
		cancel()
		parentSHA = strings.TrimSpace(stdout.String())
	}

	if parentSHA == "" {
		return nil
	}
	if _, err := runGitSimple(repoPath, "update-ref", "refs/heads/"+branch, parentSHA); err != nil {
		return err
	}
	_, _ = runGitSimple(repoPath, "reflog", "expire", "--expire=now", "--all")
	_, _ = runGitSimple(repoPath, "gc", "--prune=now")
	return nil
}

