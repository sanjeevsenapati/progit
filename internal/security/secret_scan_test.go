package security

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestScanContentDetectsLeaksAndIgnoresPlaceholders(t *testing.T) {
	awsKey := "AKIA" + "IOSFODNN7EXAMP99"
	ghPat := "ghp_" + strings.Repeat("aB3dE6fG8h", 4)
	stripeKey := "sk_live_" + "51H9xYzAbCdEfGhIjKlMnOpQrStUvWxYz"
	privHeader := "-----BEGIN RSA " + "PRIVATE KEY-----"
	hardcodedPass := `admin_password = "` + "SuperSecretProd99!" + `"`
	dbURI := "postgres://appuser:" + "ProdDbPass#42" + "@db.internal:5432/orders"

	sample := strings.Join([]string{
		"package main",
		"const key = \"" + awsKey + "\"",
		"const pat = \"" + ghPat + "\"",
		"const stripe = \"" + stripeKey + "\"",
		"const pem = \"" + privHeader + "\"",
		hardcodedPass,
		"dsn := \"" + dbURI + "\"",
		`password = "${{ secrets.DB_PASS }}"`,
		`api_secret = "your_api_secret_here"`,
		`suppressed = "` + awsKey + `" // progit-scan:ignore`,
	}, "\n")

	findings := ScanContent("cmd/app/config.go", []byte(sample), ScanOptions{
		MinSeverity:        SeverityMedium,
		IgnorePlaceholders: true,
	})

	if len(findings) != 6 {
		t.Fatalf("expected 6 findings, got %d: %+v", len(findings), findings)
	}

	rawSecrets := []string{awsKey, ghPat, stripeKey, "SuperSecretProd99!", "ProdDbPass#42"}
	for _, f := range findings {
		for _, raw := range rawSecrets {
			if strings.Contains(f.MatchMasked, raw) {
				t.Fatalf("finding %s leaked raw secret in masked field: %s", f.RuleID, f.MatchMasked)
			}
		}
	}
}

func TestScanDirectoryAllowPathsAndCleanPass(t *testing.T) {
	dir := t.TempDir()
	_ = os.MkdirAll(filepath.Join(dir, "testdata"), 0o755)
	_ = os.MkdirAll(filepath.Join(dir, "src"), 0o755)
	_ = os.WriteFile(filepath.Join(dir, "testdata", "creds.txt"), []byte("password = \"TestLeak999!\""), 0o644)
	_ = os.WriteFile(filepath.Join(dir, "src", "main.go"), []byte("package main\nfunc main() {}\n"), 0o644)

	// Without allow_paths -> detects leak in testdata/creds.txt
	rep, err := ScanDirectory(dir, ScanOptions{IgnorePlaceholders: true})
	if err != nil {
		t.Fatalf("ScanDirectory failed: %v", err)
	}
	if len(rep.Findings) != 1 || rep.Findings[0].File != "testdata/creds.txt" {
		t.Fatalf("expected 1 finding in testdata/creds.txt, got %+v", rep.Findings)
	}

	// With allow_paths -> passes cleanly
	repClean, err := ScanDirectory(dir, ScanOptions{
		AllowPaths:         []string{"testdata/**"},
		IgnorePlaceholders: true,
	})
	if err != nil {
		t.Fatalf("ScanDirectory with allow_paths failed: %v", err)
	}
	if len(repClean.Findings) != 0 {
		t.Fatalf("expected 0 findings with allow_paths, got %+v", repClean.Findings)
	}
}

func TestScanReadmeQuotedAndUnquotedPasswords(t *testing.T) {
	readme := strings.Join([]string{
		"# Setup",
		`DB_PASSWORD=MyRealProdPass99!`,
		`admin_password: VaultSecret#2026`,
		`password = "QuotedSecret77!"`,
		`password = req.Password`,
		`password: string`,
	}, "\n")

	findings := ScanContent("README.md", []byte(readme), ScanOptions{IgnorePlaceholders: true})
	if len(findings) != 3 {
		t.Fatalf("expected 3 findings in README.md, got %d: %+v", len(findings), findings)
	}
}
