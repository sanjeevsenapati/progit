package security

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
)

// Severity ranks finding criticality.
type Severity string

const (
	SeverityMedium   Severity = "medium"
	SeverityHigh     Severity = "high"
	SeverityCritical Severity = "critical"
)

// Finding describes a single potential secret or credential leak discovered in source code.
type Finding struct {
	RuleID      string   `json:"rule_id"`
	Description string   `json:"description"`
	Severity    Severity `json:"severity"`
	File        string   `json:"file"`
	Line        int      `json:"line"`
	MatchMasked string   `json:"match_masked"`
}

// ScanOptions configures secret scanning behavior.
type ScanOptions struct {
	MinSeverity        Severity
	AllowPaths         []string
	IgnorePlaceholders bool
	MaxFileSizeBytes   int64
}

// ScanReport aggregates findings and scanned file statistics.
type ScanReport struct {
	ScannedFiles int       `json:"scanned_files"`
	SkippedFiles int       `json:"skipped_files"`
	Findings     []Finding `json:"findings"`
}

type ruleSpec struct {
	id          string
	description string
	severity    Severity
	re          *regexp.Regexp
	valueGroup  int
	literalHint bool
}

var secretRules = []ruleSpec{
	{
		id:          "private-key",
		description: "Private cryptographic key material",
		severity:    SeverityCritical,
		re:          regexp.MustCompile(`-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY(?: BLOCK)?-----`),
	},
	{
		id:          "aws-access-key",
		description: "AWS Access Key ID",
		severity:    SeverityCritical,
		re:          regexp.MustCompile(`\b(?:AKIA|ASIA)[0-9A-Z]{16}\b`),
	},
	{
		id:          "aws-secret-key",
		description: "AWS Secret Access Key assignment",
		severity:    SeverityCritical,
		re:          regexp.MustCompile(`(?i)aws_secret_access_key\s*[:=]\s*['"]?([A-Za-z0-9/+=]{40})['"]?`),
		valueGroup:  1,
		literalHint: true,
	},
	{
		id:          "github-token",
		description: "GitHub Personal Access or App Token",
		severity:    SeverityCritical,
		re:          regexp.MustCompile(`\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})\b`),
	},
	{
		id:          "gitlab-token",
		description: "GitLab Personal Access Token",
		severity:    SeverityCritical,
		re:          regexp.MustCompile(`\bglpat-[A-Za-z0-9_-]{20,}\b`),
	},
	{
		id:          "stripe-live-key",
		description: "Stripe Live Secret or Restricted API Key",
		severity:    SeverityCritical,
		re:          regexp.MustCompile(`\b(?:sk|rk)_live_[0-9A-Za-z]{20,}\b`),
	},
	{
		id:          "gcp-api-key",
		description: "Google Cloud / Firebase API Key",
		severity:    SeverityHigh,
		re:          regexp.MustCompile(`\bAIza[0-9A-Za-z\-_]{35}\b`),
	},
	{
		id:          "slack-token",
		description: "Slack Bot/User/App OAuth Token",
		severity:    SeverityHigh,
		re:          regexp.MustCompile(`\bxox[baprs]-[0-9A-Za-z-]{10,}\b`),
	},
	{
		id:          "progit-token",
		description: "ProGit Personal Access Token",
		severity:    SeverityHigh,
		re:          regexp.MustCompile(`\bpgt_[0-9A-Fa-f]{20,}\b`),
	},
	{
		id:          "jwt-token",
		description: "Hardcoded JSON Web Token (JWT)",
		severity:    SeverityHigh,
		re:          regexp.MustCompile(`\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b`),
	},
	{
		id:          "database-uri-password",
		description: "Database / broker connection string with embedded password",
		severity:    SeverityHigh,
		re:          regexp.MustCompile(`(?i)\b(?:postgres|postgresql|mysql|mongodb|redis|amqps?)://[^:\s/'"]+:([^@\s/'"]{4,})@`),
		valueGroup:  1,
		literalHint: true,
	},
	{
		id:          "bearer-auth-literal",
		description: "Hardcoded Bearer authorization token literal",
		severity:    SeverityHigh,
		re:          regexp.MustCompile(`(?i)authorization\s*[:=]\s*['"]?bearer\s+([A-Za-z0-9._~+/-]{16,})['"]?`),
		valueGroup:  1,
		literalHint: true,
	},
	{
		id:          "hardcoded-credential",
		description: "Plaintext password, secret key, or API secret literal",
		severity:    SeverityMedium,
		re:          regexp.MustCompile(`(?i)\b(?:password|passwd|db_pass|db_password|admin_password|root_password|secret_key|api_secret|client_secret|signing_key|private_key)\s*(?:[:=])\s*['"]([^'"\r\n]{6,})['"]`),
		valueGroup:  1,
		literalHint: true,
	},
	{
		id:          "unquoted-credential",
		description: "Unquoted plaintext password or secret key assignment",
		severity:    SeverityMedium,
		re:          regexp.MustCompile(`(?i)\b(?:password|passwd|db_pass|db_password|admin_password|root_password|secret_key|api_secret|client_secret|signing_key)\s*(?::|=)\s*([^\s'"` + "`" + `;,)\]}]{6,})`),
		valueGroup:  1,
		literalHint: true,
	},
}

var defaultSkippedDirs = map[string]bool{
	".git":         true,
	"node_modules": true,
	"vendor":       true,
	"dist":         true,
	"target":       true,
	"__pycache__":  true,
}

var placeholderTokens = []string{
	"changeme",
	"change_this",
	"example",
	"placeholder",
	"your_",
	"your-",
	"<your",
	"dummy",
	"sample",
	"redacted",
	"replace_me",
	"insert_",
	"secret_here",
	"password_here",
	"todo",
}

// ParseSeverity parses a severity string, defaulting to medium if empty/unknown.
func ParseSeverity(s string) Severity {
	switch strings.ToLower(strings.TrimSpace(s)) {
	case "critical":
		return SeverityCritical
	case "high":
		return SeverityHigh
	default:
		return SeverityMedium
	}
}

func severityRank(s Severity) int {
	switch s {
	case SeverityCritical:
		return 3
	case SeverityHigh:
		return 2
	default:
		return 1
	}
}

func isPlaceholderValue(val string) bool {
	trimmed := strings.TrimSpace(val)
	if trimmed == "" {
		return true
	}
	if strings.HasPrefix(trimmed, "$") || strings.Contains(trimmed, "${") || strings.Contains(trimmed, "${{") {
		return true
	}
	if (strings.HasPrefix(trimmed, "<") && strings.HasSuffix(trimmed, ">")) || strings.Contains(trimmed, "***") {
		return true
	}
	lower := strings.ToLower(trimmed)
	for _, marker := range placeholderTokens {
		if strings.Contains(lower, marker) {
			return true
		}
	}
	// Reject repeated single-character masking like "xxxxxxxx" or "00000000"
	if len(trimmed) >= 4 {
		allSame := true
		for i := 1; i < len(trimmed); i++ {
			if trimmed[i] != trimmed[0] {
				allSame = false
				break
			}
		}
		if allSame {
			return true
		}
	}
	return false
}

var nonSecretCodeTokens = map[string]bool{
	"string": true, "boolean": true, "number": true, "object": true, "interface{}": true,
	"undefined": true, "nullable": true, "optional": true, "required": true,
	"password": true, "passwd": true, "secret": true, "bcrypt": true, "argon2": true,
	"hashed": true, "encrypted": true, "redacted": true, "hidden": true,
}

func isLikelyCodeIdentifier(val string) bool {
	trimmed := strings.TrimSpace(val)
	if trimmed == "" || strings.HasPrefix(trimmed, "=") {
		return true
	}
	lower := strings.ToLower(trimmed)
	if nonSecretCodeTokens[lower] {
		return true
	}
	// Code references like req.Password, cfg.Secret, getPass(), this.password, Type[]
	if strings.Contains(trimmed, "(") || strings.Contains(trimmed, ")") || strings.Contains(trimmed, "[") || strings.Contains(trimmed, "->") || strings.Contains(trimmed, "::") {
		return true
	}
	// Dotted variable identifiers (e.g., user.PasswordHash, props.password) contain letters/dots only without special secret punctuation
	if strings.Contains(trimmed, ".") && !strings.ContainsAny(trimmed, "!@#$%^&*+=/") {
		return true
	}
	// Plain identifiers without digits or punctuation are usually type/field names, not passwords
	hasDigitOrPunct := false
	for _, r := range trimmed {
		if (r >= '0' && r <= '9') || strings.ContainsRune("!@#$%^&*-_+=/", r) {
			hasDigitOrPunct = true
			break
		}
	}
	return !hasDigitOrPunct && len(trimmed) < 16
}

// MaskValue redacts a sensitive token so reports never expose full credentials.
func MaskValue(raw string) string {
	s := strings.TrimSpace(raw)
	if len(s) <= 6 {
		return "[REDACTED]"
	}
	if len(s) <= 12 {
		return s[:2] + strings.Repeat("*", len(s)-4) + s[len(s)-2:]
	}
	return s[:4] + "****..." + s[len(s)-4:]
}

func isPathAllowed(relPath string, patterns []string) bool {
	if len(patterns) == 0 {
		return false
	}
	norm := filepath.ToSlash(strings.TrimPrefix(relPath, "./"))
	for _, p := range patterns {
		pat := filepath.ToSlash(strings.TrimSpace(p))
		if pat == "" {
			continue
		}
		if strings.HasSuffix(pat, "/**") {
			prefix := strings.TrimSuffix(pat, "**")
			if strings.HasPrefix(norm, prefix) {
				return true
			}
		}
		if strings.HasSuffix(pat, "/") && strings.HasPrefix(norm, pat) {
			return true
		}
		if matched, _ := filepath.Match(pat, norm); matched {
			return true
		}
		if matched, _ := filepath.Match(pat, filepath.Base(norm)); matched {
			return true
		}
	}
	return false
}

// ScanContent checks a single file's text contents for credential and secret leaks.
func ScanContent(relPath string, content []byte, opts ScanOptions) []Finding {
	if len(content) == 0 || bytes.IndexByte(content, 0) >= 0 {
		return nil
	}
	if opts.MaxFileSizeBytes > 0 && int64(len(content)) > opts.MaxFileSizeBytes {
		return nil
	}
	minRank := severityRank(ParseSeverity(string(opts.MinSeverity)))
	var findings []Finding
	lines := strings.Split(string(content), "\n")

	for lineIdx, line := range lines {
		if strings.Contains(line, "progit-scan:ignore") || strings.Contains(line, "gitleaks:allow") {
			continue
		}
		for _, rule := range secretRules {
			if severityRank(rule.severity) < minRank {
				continue
			}
			locs := rule.re.FindAllStringSubmatchIndex(line, -1)
			for _, loc := range locs {
				rawMatch := line[loc[0]:loc[1]]
				secretVal := rawMatch
				if rule.valueGroup > 0 && len(loc) > rule.valueGroup*2+1 && loc[rule.valueGroup*2] >= 0 {
					secretVal = line[loc[rule.valueGroup*2]:loc[rule.valueGroup*2+1]]
				}
				if rule.literalHint && opts.IgnorePlaceholders && isPlaceholderValue(secretVal) {
					continue
				}
				if rule.id == "unquoted-credential" && isLikelyCodeIdentifier(secretVal) {
					continue
				}
				findings = append(findings, Finding{
					RuleID:      rule.id,
					Description: rule.description,
					Severity:    rule.severity,
					File:        filepath.ToSlash(relPath),
					Line:        lineIdx + 1,
					MatchMasked: MaskValue(secretVal),
				})
			}
		}
	}
	return findings
}

// ScanDirectory recursively scans rootDir for leaked secrets, skipping binaries and VCS internals.
func ScanDirectory(rootDir string, opts ScanOptions) (*ScanReport, error) {
	if opts.MaxFileSizeBytes <= 0 {
		opts.MaxFileSizeBytes = 2 * 1024 * 1024 // 2 MiB per file cap
	}
	if opts.MinSeverity == "" {
		opts.MinSeverity = SeverityMedium
	}

	report := &ScanReport{}
	err := filepath.WalkDir(rootDir, func(path string, d fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		name := d.Name()
		if d.IsDir() {
			if path != rootDir && defaultSkippedDirs[name] {
				return filepath.SkipDir
			}
			relDir, _ := filepath.Rel(rootDir, path)
			if relDir != "." && isPathAllowed(relDir+"/", opts.AllowPaths) {
				return filepath.SkipDir
			}
			return nil
		}
		relPath, err := filepath.Rel(rootDir, path)
		if err != nil {
			return nil
		}
		if isPathAllowed(relPath, opts.AllowPaths) {
			report.SkippedFiles++
			return nil
		}
		info, err := d.Info()
		if err != nil || !info.Mode().IsRegular() || info.Size() > opts.MaxFileSizeBytes {
			report.SkippedFiles++
			return nil
		}
		data, err := os.ReadFile(path)
		if err != nil {
			report.SkippedFiles++
			return nil
		}
		if bytes.IndexByte(data, 0) >= 0 {
			report.SkippedFiles++
			return nil
		}
		report.ScannedFiles++
		report.Findings = append(report.Findings, ScanContent(relPath, data, opts)...)
		return nil
	})
	if err != nil {
		return nil, err
	}

	sort.Slice(report.Findings, func(i, j int) bool {
		if report.Findings[i].File != report.Findings[j].File {
			return report.Findings[i].File < report.Findings[j].File
		}
		return report.Findings[i].Line < report.Findings[j].Line
	})
	return report, nil
}

// FormatReport produces a redacted human-readable security scan summary for CI logs and artifact files.
func FormatReport(report *ScanReport, targetPath string) string {
	var b strings.Builder
	fmt.Fprintf(&b, "[progit/secret-scan] Scanned %d file(s) in %s (skipped %d)\n", report.ScannedFiles, targetPath, report.SkippedFiles)
	if len(report.Findings) == 0 {
		b.WriteString("[progit/secret-scan] PASS — 0 secret or plaintext credential leaks detected.\n")
		return b.String()
	}

	fmt.Fprintf(&b, "[progit/secret-scan] ALERT — %d potential secret leak(s) detected:\n\n", len(report.Findings))
	for i, f := range report.Findings {
		fmt.Fprintf(&b, "  %d. [%s] %s (%s)\n     Location: %s:%d\n     Redacted: %s\n",
			i+1, strings.ToUpper(string(f.Severity)), f.RuleID, f.Description, f.File, f.Line, f.MatchMasked)
	}
	b.WriteString("\nRemediation:\n")
	b.WriteString("  1. Rotate / revoke any exposed credentials immediately.\n")
	b.WriteString("  2. Remove hardcoded secrets from the repository and move them to Actions -> Secrets (${{ secrets.NAME }}).\n")
	b.WriteString("  3. If intentionally suppressed (e.g. unit-test fixture), append `progit-scan:ignore` on that line or configure allow_paths.\n")
	return b.String()
}

// MarshalReportJSON serializes the redacted scan report as indented JSON.
func MarshalReportJSON(report *ScanReport) ([]byte, error) {
	return json.MarshalIndent(report, "", "  ")
}
