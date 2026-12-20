package config

import (
	"bufio"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

type Config struct {
	Server       ServerConfig
	Database     DatabaseConfig
	Repository   RepositoryConfig
	Organization OrganizationConfig
	Security     SecurityConfig
	SSH          SSHConfig
	Log          LogConfig
	OIDC         OIDCConfig
	Features     FeaturesConfig
}

// FeaturesConfig holds optional platform feature toggles.
type FeaturesConfig struct {
	EnableMessaging      bool
	EnableToolbox        bool
	EnableToolboxDNS     bool
	DisabledToolboxTools []string
	EnableVault          bool
	EnableRegistry       bool
	EnableArtifactory bool
	EnablePages       bool
	EnableForms       bool
	EnableStudio      bool
	EnableSprints     bool
	EnableLandingPage bool
}

// OIDCConfig holds OpenID Connect and OAuth2 Single Sign-On parameters.
type OIDCConfig struct {
	Enabled        bool
	Provider       string // "google", "github", "microsoft", "keycloak", "generic"
	DisplayName    string // Button label e.g. "Google Workspace", "Company SSO"
	IssuerURL      string // e.g. "https://accounts.google.com" or "https://auth.example.com/realms/master"
	ClientID       string
	ClientSecret   string
	Scopes         string // Defaults to "openid email profile"
	AuthURL        string
	TokenURL       string
	UserInfoURL    string
	AllowedDomains string // Comma-separated whitelist (e.g. "company.com,omc.co.in")
	AutoProvision  bool
}

type ServerConfig struct {
	AppName           string
	Domain            string
	HTTPPort          int
	HTTPSPort         int
	RootURL           string
	Protocol          string // "http" or "https"
	OfflineMode       bool
	CertFile          string
	KeyFile           string
	GenerateLocalCert bool
	EnableACME        bool
	ACMEDomain        string
	ACMEEmail         string
	ACMEDirectory     string
	RedirectOtherPort bool
	HSTSMaxAge        int
}

type DatabaseConfig struct {
	Type         string
	Path         string
	WALMode      bool
	BusyTimeout  int
	MaxOpenConns int
	MaxIdleConns int
}

type RepositoryConfig struct {
	Root             string
	DefaultBranch    string
	MaxCreationLimit int // Global default repo creation limit per user (-1 for unlimited)
}

type OrganizationConfig struct {
	MaxCreationLimit int // Global default org creation limit per user (-1 for unlimited)
}

type SecurityConfig struct {
	InstallLock  bool
	SecretKey    string
	CookieSecure bool
}

type SSHConfig struct {
	Enabled    bool
	Port       int
	ListenHost string
	KeyPath    string
}

type LogConfig struct {
	Mode  string
	Level string
}

var App *Config

// DefaultConfig returns safe production-ready defaults
func DefaultConfig() *Config {
	certFile := "custom/https/cert.pem"
	keyFile := "custom/https/key.pem"
	if _, err := os.Stat("/data/config"); err == nil {
		certFile = "/data/config/https/cert.pem"
		keyFile = "/data/config/https/key.pem"
	}

	return &Config{
		Server: ServerConfig{
			AppName:           "ProGit",
			Domain:            "progit.local",
			HTTPPort:          3000,
			HTTPSPort:         3443,
			RootURL:           "https://progit.local:3443/",
			Protocol:          "https",
			OfflineMode:       false,
			CertFile:          certFile,
			KeyFile:           keyFile,
			GenerateLocalCert: true,
			EnableACME:        false,
			ACMEDomain:        "",
			ACMEEmail:         "",
			ACMEDirectory:     "custom/https/acme",
			RedirectOtherPort: true,
			HSTSMaxAge:        31536000,
		},
		Database: DatabaseConfig{
			Type:         "sqlite",
			Path:         "./data/progit.db",
			WALMode:      true,
			BusyTimeout:  5000,
			MaxOpenConns: 25,
			MaxIdleConns: 5,
		},
		Repository: RepositoryConfig{
			Root:             "./data/repositories",
			DefaultBranch:    "main",
			MaxCreationLimit: -1,
		},
		Organization: OrganizationConfig{
			MaxCreationLimit: -1,
		},
		Security: SecurityConfig{
			InstallLock:  false,
			SecretKey:    "progit_default_insecure_key_change_me",
			CookieSecure: false,
		},
		SSH: SSHConfig{
			Enabled:    true,
			Port:       2222,
			ListenHost: "0.0.0.0",
			KeyPath:    "./data/ssh/progit_ed25519",
		},
		Log: LogConfig{
			Mode:  "console",
			Level: "info",
		},
		OIDC: OIDCConfig{
			Enabled:       false,
			Provider:      "google",
			DisplayName:   "Sign in with Google",
			Scopes:        "openid email profile",
			AutoProvision: true,
		},
		Features: FeaturesConfig{
			EnableMessaging:   true,
			EnableToolbox:     true,
			EnableToolboxDNS:  true,
			EnableVault:       true,
			EnableRegistry:    true,
			EnableArtifactory: true,
			EnablePages:       true,
			EnableForms:       true,
			EnableStudio:      true,
			EnableSprints:     true,
			EnableLandingPage: true,
		},
	}
}

// Load loads configuration from an INI file (if found) and applies environment overrides.
func Load(configPath string) (*Config, error) {
	cfg := DefaultConfig()

	if configPath != "" {
		if _, err := os.Stat(configPath); err == nil {
			if err := parseINIFile(configPath, cfg); err != nil {
				return nil, err
			}
		}
	} else {
		// Look in standard locations
		stdPaths := []string{
			"conf/app.ini",
			"data/config/app.ini",
			"/data/config/app.ini",
		}
		for _, p := range stdPaths {
			if _, err := os.Stat(p); err == nil {
				_ = parseINIFile(p, cfg)
				break
			}
		}
	}

	// Environment variable overrides
	if val := os.Getenv("PROGIT_APP_NAME"); val != "" {
		cfg.Server.AppName = val
	}
	if val := os.Getenv("PROGIT_DOMAIN"); val != "" {
		cfg.Server.Domain = val
	}
	if val := os.Getenv("PROGIT_HTTP_PORT"); val != "" {
		if port, err := strconv.Atoi(val); err == nil {
			cfg.Server.HTTPPort = port
		}
	}
	if val := os.Getenv("PORT"); val != "" {
		if port, err := strconv.Atoi(val); err == nil {
			cfg.Server.HTTPPort = port
		}
	}
	if val := os.Getenv("PROGIT_PROTOCOL"); val != "" {
		cfg.Server.Protocol = strings.ToLower(val)
	}
	if val := os.Getenv("PROGIT_HTTPS_PORT"); val != "" {
		if port, err := strconv.Atoi(val); err == nil {
			cfg.Server.HTTPSPort = port
		}
	}
	if val := os.Getenv("PROGIT_CERT_FILE"); val != "" {
		cfg.Server.CertFile = val
	}
	if val := os.Getenv("PROGIT_KEY_FILE"); val != "" {
		cfg.Server.KeyFile = val
	}
	if val := os.Getenv("PROGIT_GENERATE_LOCAL_CERT"); val != "" {
		cfg.Server.GenerateLocalCert = strings.ToLower(val) == "true" || val == "1"
	}
	if val := os.Getenv("PROGIT_ENABLE_ACME"); val != "" {
		cfg.Server.EnableACME = strings.ToLower(val) == "true" || val == "1"
	}
	if val := os.Getenv("PROGIT_ACME_DOMAIN"); val != "" {
		cfg.Server.ACMEDomain = val
	}
	if val := os.Getenv("PROGIT_ACME_EMAIL"); val != "" {
		cfg.Server.ACMEEmail = val
	}
	if val := os.Getenv("PROGIT_ACME_DIR"); val != "" {
		cfg.Server.ACMEDirectory = val
	}
	if val := os.Getenv("PROGIT_REDIRECT_OTHER_PORT"); val != "" {
		cfg.Server.RedirectOtherPort = strings.ToLower(val) == "true" || val == "1"
	} else if val := os.Getenv("PROGIT_HTTPS_REDIRECT"); val != "" {
		cfg.Server.RedirectOtherPort = strings.ToLower(val) == "true" || val == "1"
	}
	if val := os.Getenv("PROGIT_HSTS_MAX_AGE"); val != "" {
		if age, err := strconv.Atoi(val); err == nil {
			cfg.Server.HSTSMaxAge = age
		}
	}
	if val := os.Getenv("PROGIT_ROOT_URL"); val != "" {
		cfg.Server.RootURL = val
	} else if cfg.Server.Protocol == "https" && (cfg.Server.RootURL == "" || strings.HasPrefix(cfg.Server.RootURL, "http://localhost")) {
		if cfg.Server.HTTPSPort == 443 {
			cfg.Server.RootURL = fmt.Sprintf("https://%s/", cfg.Server.Domain)
		} else {
			cfg.Server.RootURL = fmt.Sprintf("https://%s:%d/", cfg.Server.Domain, cfg.Server.HTTPSPort)
		}
	} else if cfg.Server.Protocol == "http" && strings.HasPrefix(cfg.Server.RootURL, "https://") {
		if cfg.Server.HTTPPort == 80 {
			cfg.Server.RootURL = fmt.Sprintf("http://%s/", cfg.Server.Domain)
		} else {
			cfg.Server.RootURL = fmt.Sprintf("http://%s:%d/", cfg.Server.Domain, cfg.Server.HTTPPort)
		}
	}
	if val := os.Getenv("PROGIT_DB_PATH"); val != "" {
		cfg.Database.Path = val
	}
	if val := os.Getenv("PROGIT_REPO_ROOT"); val != "" {
		cfg.Repository.Root = val
	}
	if val := os.Getenv("PROGIT_SECRET_KEY"); val != "" {
		cfg.Security.SecretKey = val
	}
	if val := os.Getenv("PROGIT_SSH_PORT"); val != "" {
		if port, err := strconv.Atoi(val); err == nil {
			cfg.SSH.Port = port
		}
	}
	if val := os.Getenv("PROGIT_SSH_ENABLED"); val != "" {
		cfg.SSH.Enabled = strings.ToLower(val) == "true" || val == "1"
	}
	if val := os.Getenv("PROGIT_COOKIE_SECURE"); val != "" {
		cfg.Security.CookieSecure = strings.ToLower(val) == "true" || val == "1"
	} else if cfg.Server.Protocol == "https" {
		cfg.Security.CookieSecure = true
	}

	// OpenID Connect (OIDC) & OAuth2 environment overrides
	if val := os.Getenv("PROGIT_OIDC_PROVIDER"); val != "" {
		cfg.OIDC.Provider = strings.ToLower(val)
	}
	if val := os.Getenv("PROGIT_OIDC_DISPLAY_NAME"); val != "" {
		cfg.OIDC.DisplayName = val
	}
	if val := os.Getenv("PROGIT_OIDC_CLIENT_ID"); val != "" {
		cfg.OIDC.ClientID = val
	}
	if val := os.Getenv("PROGIT_OIDC_CLIENT_SECRET"); val != "" {
		cfg.OIDC.ClientSecret = val
	}
	if val := os.Getenv("PROGIT_OIDC_ISSUER_URL"); val != "" {
		cfg.OIDC.IssuerURL = val
	}
	if val := os.Getenv("PROGIT_OIDC_AUTH_URL"); val != "" {
		cfg.OIDC.AuthURL = val
	}
	if val := os.Getenv("PROGIT_OIDC_TOKEN_URL"); val != "" {
		cfg.OIDC.TokenURL = val
	}
	if val := os.Getenv("PROGIT_OIDC_USERINFO_URL"); val != "" {
		cfg.OIDC.UserInfoURL = val
	}
	if val := os.Getenv("PROGIT_OIDC_SCOPES"); val != "" {
		cfg.OIDC.Scopes = val
	}
	if val := os.Getenv("PROGIT_OIDC_ALLOWED_DOMAINS"); val != "" {
		cfg.OIDC.AllowedDomains = val
	}
	if val := os.Getenv("PROGIT_OIDC_AUTO_PROVISION"); val != "" {
		cfg.OIDC.AutoProvision = strings.ToLower(val) == "true" || val == "1"
	}
	// Explicit PROGIT_OIDC_ENABLED flag takes precedence
	if val := os.Getenv("PROGIT_OIDC_ENABLED"); val != "" {
		cfg.OIDC.Enabled = strings.ToLower(val) == "true" || val == "1"
	} else if cfg.OIDC.ClientID != "" {
		cfg.OIDC.Enabled = true
	}

	if val := os.Getenv("PROGIT_ENABLE_MESSAGING"); val != "" {
		cfg.Features.EnableMessaging = strings.ToLower(val) == "true" || val == "1"
	} else if val := os.Getenv("PROGIT_FEATURES_ENABLE_MESSAGING"); val != "" {
		cfg.Features.EnableMessaging = strings.ToLower(val) == "true" || val == "1"
	}
	if val := os.Getenv("PROGIT_ENABLE_TOOLBOX"); val != "" {
		cfg.Features.EnableToolbox = strings.ToLower(val) == "true" || val == "1"
	} else if val := os.Getenv("PROGIT_FEATURES_ENABLE_TOOLBOX"); val != "" {
		cfg.Features.EnableToolbox = strings.ToLower(val) == "true" || val == "1"
	}
	if val := os.Getenv("PROGIT_ENABLE_TOOLBOX_DNS"); val != "" {
		cfg.Features.EnableToolboxDNS = strings.ToLower(val) == "true" || val == "1"
	} else if val := os.Getenv("PROGIT_FEATURES_ENABLE_TOOLBOX_DNS"); val != "" {
		cfg.Features.EnableToolboxDNS = strings.ToLower(val) == "true" || val == "1"
	}
	if val := os.Getenv("PROGIT_DISABLED_TOOLBOX_TOOLS"); val != "" {
		cfg.Features.DisabledToolboxTools = parseCSVList(val)
	} else if val := os.Getenv("PROGIT_FEATURES_DISABLED_TOOLBOX_TOOLS"); val != "" {
		cfg.Features.DisabledToolboxTools = parseCSVList(val)
	}
	if val := os.Getenv("PROGIT_ENABLE_VAULT"); val != "" {
		cfg.Features.EnableVault = strings.ToLower(val) == "true" || val == "1"
	} else if val := os.Getenv("PROGIT_FEATURES_ENABLE_VAULT"); val != "" {
		cfg.Features.EnableVault = strings.ToLower(val) == "true" || val == "1"
	}
	if val := os.Getenv("PROGIT_ENABLE_REGISTRY"); val != "" {
		cfg.Features.EnableRegistry = strings.ToLower(val) == "true" || val == "1"
	} else if val := os.Getenv("PROGIT_FEATURES_ENABLE_REGISTRY"); val != "" {
		cfg.Features.EnableRegistry = strings.ToLower(val) == "true" || val == "1"
	}
	if val := os.Getenv("PROGIT_ENABLE_ARTIFACTORY"); val != "" {
		cfg.Features.EnableArtifactory = strings.ToLower(val) == "true" || val == "1"
	} else if val := os.Getenv("PROGIT_FEATURES_ENABLE_ARTIFACTORY"); val != "" {
		cfg.Features.EnableArtifactory = strings.ToLower(val) == "true" || val == "1"
	}
	if val := os.Getenv("PROGIT_ENABLE_PAGES"); val != "" {
		cfg.Features.EnablePages = strings.ToLower(val) == "true" || val == "1"
	} else if val := os.Getenv("PROGIT_FEATURES_ENABLE_PAGES"); val != "" {
		cfg.Features.EnablePages = strings.ToLower(val) == "true" || val == "1"
	}
	if val := os.Getenv("PROGIT_ENABLE_FORMS"); val != "" {
		cfg.Features.EnableForms = strings.ToLower(val) == "true" || val == "1"
	} else if val := os.Getenv("PROGIT_FEATURES_ENABLE_FORMS"); val != "" {
		cfg.Features.EnableForms = strings.ToLower(val) == "true" || val == "1"
	}
	if val := os.Getenv("PROGIT_ENABLE_STUDIO"); val != "" {
		cfg.Features.EnableStudio = strings.ToLower(val) == "true" || val == "1"
	} else if val := os.Getenv("PROGIT_FEATURES_ENABLE_STUDIO"); val != "" {
		cfg.Features.EnableStudio = strings.ToLower(val) == "true" || val == "1"
	}
	if val := os.Getenv("PROGIT_ENABLE_SPRINTS"); val != "" {
		cfg.Features.EnableSprints = strings.ToLower(val) == "true" || val == "1"
	} else if val := os.Getenv("PROGIT_FEATURES_ENABLE_SPRINTS"); val != "" {
		cfg.Features.EnableSprints = strings.ToLower(val) == "true" || val == "1"
	}
	if val := os.Getenv("PROGIT_ENABLE_LANDING_PAGE"); val != "" {
		cfg.Features.EnableLandingPage = strings.ToLower(val) == "true" || val == "1"
	} else if val := os.Getenv("PROGIT_FEATURES_ENABLE_LANDING_PAGE"); val != "" {
		cfg.Features.EnableLandingPage = strings.ToLower(val) == "true" || val == "1"
	}

	if val := os.Getenv("PROGIT_DEFAULT_BRANCH"); val != "" {
		cfg.Repository.DefaultBranch = strings.TrimSpace(val)
	} else if val := os.Getenv("PROGIT_REPOSITORY_DEFAULT_BRANCH"); val != "" {
		cfg.Repository.DefaultBranch = strings.TrimSpace(val)
	}
	if strings.TrimSpace(cfg.Repository.DefaultBranch) == "" {
		cfg.Repository.DefaultBranch = "main"
	}

	if val := os.Getenv("PROGIT_REPO_MAX_CREATION_LIMIT"); val != "" {
		if l, err := strconv.Atoi(val); err == nil {
			cfg.Repository.MaxCreationLimit = l
		}
	} else if val := os.Getenv("PROGIT_REPOSITORY_MAX_CREATION_LIMIT"); val != "" {
		if l, err := strconv.Atoi(val); err == nil {
			cfg.Repository.MaxCreationLimit = l
		}
	}
	if val := os.Getenv("PROGIT_ORG_MAX_CREATION_LIMIT"); val != "" {
		if l, err := strconv.Atoi(val); err == nil {
			cfg.Organization.MaxCreationLimit = l
		}
	} else if val := os.Getenv("PROGIT_ORGANIZATION_MAX_CREATION_LIMIT"); val != "" {
		if l, err := strconv.Atoi(val); err == nil {
			cfg.Organization.MaxCreationLimit = l
		}
	}

	// Ensure storage paths are absolute
	if absRoot, err := filepath.Abs(cfg.Repository.Root); err == nil {
		cfg.Repository.Root = absRoot
	}
	if absDB, err := filepath.Abs(cfg.Database.Path); err == nil {
		cfg.Database.Path = absDB
	}
	if absSSH, err := filepath.Abs(cfg.SSH.KeyPath); err == nil {
		cfg.SSH.KeyPath = absSSH
	}

	// Ensure required directories exist
	_ = os.MkdirAll(filepath.Dir(cfg.Database.Path), 0755)
	_ = os.MkdirAll(cfg.Repository.Root, 0755)
	_ = os.MkdirAll(filepath.Dir(cfg.SSH.KeyPath), 0700)

	App = cfg
	return cfg, nil
}

func parseINIFile(path string, cfg *Config) error {
	file, err := os.Open(path)
	if err != nil {
		return err
	}
	defer file.Close()

	var currentSection string
	scanner := bufio.NewScanner(file)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" || strings.HasPrefix(line, "#") || strings.HasPrefix(line, ";") {
			continue
		}
		if strings.HasPrefix(line, "[") && strings.HasSuffix(line, "]") {
			currentSection = strings.ToLower(line[1 : len(line)-1])
			continue
		}

		parts := strings.SplitN(line, "=", 2)
		if len(parts) != 2 {
			continue
		}
		key := strings.ToUpper(strings.TrimSpace(parts[0]))
		val := strings.TrimSpace(parts[1])

		switch currentSection {
		case "server":
			switch key {
			case "APP_NAME":
				cfg.Server.AppName = val
			case "DOMAIN":
				cfg.Server.Domain = val
			case "HTTP_PORT":
				if p, err := strconv.Atoi(val); err == nil {
					cfg.Server.HTTPPort = p
				}
			case "HTTPS_PORT":
				if p, err := strconv.Atoi(val); err == nil {
					cfg.Server.HTTPSPort = p
				}
			case "ROOT_URL":
				cfg.Server.RootURL = val
			case "PROTOCOL":
				cfg.Server.Protocol = strings.ToLower(val)
			case "OFFLINE_MODE":
				cfg.Server.OfflineMode = val == "true" || val == "1"
			case "CERT_FILE":
				cfg.Server.CertFile = val
			case "KEY_FILE":
				cfg.Server.KeyFile = val
			case "GENERATE_LOCAL_CERT":
				cfg.Server.GenerateLocalCert = val == "true" || val == "1"
			case "ENABLE_ACME":
				cfg.Server.EnableACME = val == "true" || val == "1"
			case "ACME_DOMAIN":
				cfg.Server.ACMEDomain = val
			case "ACME_EMAIL":
				cfg.Server.ACMEEmail = val
			case "ACME_DIR", "ACME_DIRECTORY":
				cfg.Server.ACMEDirectory = val
			case "REDIRECT_OTHER_PORT", "ENABLE_HTTPS_REDIRECT":
				cfg.Server.RedirectOtherPort = val == "true" || val == "1"
			case "HSTS_MAX_AGE":
				if age, err := strconv.Atoi(val); err == nil {
					cfg.Server.HSTSMaxAge = age
				}
			}
		case "database":
			switch key {
			case "TYPE":
				cfg.Database.Type = val
			case "PATH":
				cfg.Database.Path = val
			case "WAL_MODE":
				cfg.Database.WALMode = val == "true" || val == "1"
			case "BUSY_TIMEOUT":
				if t, err := strconv.Atoi(val); err == nil {
					cfg.Database.BusyTimeout = t
				}
			}
		case "repository":
			switch key {
			case "ROOT":
				cfg.Repository.Root = val
			case "DEFAULT_BRANCH":
				if val != "" {
					cfg.Repository.DefaultBranch = val
				}
			case "MAX_CREATION_LIMIT", "REPO_CREATION_LIMIT":
				if l, err := strconv.Atoi(val); err == nil {
					cfg.Repository.MaxCreationLimit = l
				}
			}
		case "organization", "org":
			switch key {
			case "MAX_CREATION_LIMIT", "ORG_CREATION_LIMIT":
				if l, err := strconv.Atoi(val); err == nil {
					cfg.Organization.MaxCreationLimit = l
				}
			}
		case "admin":
			switch key {
			case "DEFAULT_BRANCH":
				if val != "" {
					cfg.Repository.DefaultBranch = val
				}
			case "DEFAULT_REPO_MAX_CREATION_LIMIT", "REPO_MAX_CREATION_LIMIT":
				if l, err := strconv.Atoi(val); err == nil {
					cfg.Repository.MaxCreationLimit = l
				}
			case "DEFAULT_ORG_MAX_CREATION_LIMIT", "ORG_MAX_CREATION_LIMIT":
				if l, err := strconv.Atoi(val); err == nil {
					cfg.Organization.MaxCreationLimit = l
				}
			}
		case "security":
			switch key {
			case "INSTALL_LOCK":
				cfg.Security.InstallLock = val == "true" || val == "1"
			case "SECRET_KEY":
				cfg.Security.SecretKey = val
			case "COOKIE_SECURE":
				cfg.Security.CookieSecure = val == "true" || val == "1"
			}
		case "ssh":
			switch key {
			case "ENABLED":
				cfg.SSH.Enabled = val == "true" || val == "1"
			case "PORT":
				if p, err := strconv.Atoi(val); err == nil {
					cfg.SSH.Port = p
				}
			case "LISTEN_HOST":
				cfg.SSH.ListenHost = val
			case "KEY_PATH":
				cfg.SSH.KeyPath = val
			}
		case "log":
			switch key {
			case "MODE":
				cfg.Log.Mode = val
			case "LEVEL":
				cfg.Log.Level = val
			}
		case "oidc", "oauth2":
			switch key {
			case "ENABLED":
				cfg.OIDC.Enabled = val == "true" || val == "1"
			case "PROVIDER":
				cfg.OIDC.Provider = strings.ToLower(val)
			case "DISPLAY_NAME":
				cfg.OIDC.DisplayName = val
			case "CLIENT_ID":
				cfg.OIDC.ClientID = val
			case "CLIENT_SECRET":
				cfg.OIDC.ClientSecret = val
			case "ISSUER_URL":
				cfg.OIDC.IssuerURL = val
			case "AUTH_URL":
				cfg.OIDC.AuthURL = val
			case "TOKEN_URL":
				cfg.OIDC.TokenURL = val
			case "USERINFO_URL":
				cfg.OIDC.UserInfoURL = val
			case "SCOPES":
				cfg.OIDC.Scopes = val
			case "ALLOWED_DOMAINS":
				cfg.OIDC.AllowedDomains = val
			case "AUTO_PROVISION":
				cfg.OIDC.AutoProvision = val == "true" || val == "1"
			}
		case "features":
			switch key {
			case "ENABLE_MESSAGING", "MESSAGING_ENABLED":
				cfg.Features.EnableMessaging = val == "true" || val == "1"
			case "ENABLE_TOOLBOX", "TOOLBOX_ENABLED":
				cfg.Features.EnableToolbox = val == "true" || val == "1"
			case "ENABLE_TOOLBOX_DNS", "TOOLBOX_DNS_ENABLED":
				cfg.Features.EnableToolboxDNS = val == "true" || val == "1"
			case "DISABLED_TOOLBOX_TOOLS":
				cfg.Features.DisabledToolboxTools = parseCSVList(val)
			case "ENABLE_VAULT", "VAULT_ENABLED":
				cfg.Features.EnableVault = val == "true" || val == "1"
			case "ENABLE_REGISTRY", "REGISTRY_ENABLED":
				cfg.Features.EnableRegistry = val == "true" || val == "1"
			case "ENABLE_ARTIFACTORY", "ARTIFACTORY_ENABLED":
				cfg.Features.EnableArtifactory = val == "true" || val == "1"
			case "ENABLE_PAGES", "PAGES_ENABLED":
				cfg.Features.EnablePages = val == "true" || val == "1"
			case "ENABLE_FORMS", "FORMS_ENABLED":
				cfg.Features.EnableForms = val == "true" || val == "1"
			case "ENABLE_STUDIO", "STUDIO_ENABLED":
				cfg.Features.EnableStudio = val == "true" || val == "1"
			case "ENABLE_SPRINTS", "SPRINTS_ENABLED":
				cfg.Features.EnableSprints = val == "true" || val == "1"
			case "ENABLE_LANDING_PAGE", "LANDING_PAGE_ENABLED":
				cfg.Features.EnableLandingPage = val == "true" || val == "1"
			}
		}
	}
	return scanner.Err()
}

// Save writes the current configuration to an INI file.
func Save(configPath string, cfg *Config) error {
	if configPath == "" {
		configPath = "conf/app.ini"
	}
	if err := os.MkdirAll(filepath.Dir(configPath), 0755); err != nil {
		return err
	}
	var sb strings.Builder
	sb.WriteString("[server]\n")
	sb.WriteString(fmt.Sprintf("APP_NAME = %s\n", cfg.Server.AppName))
	sb.WriteString(fmt.Sprintf("DOMAIN = %s\n", cfg.Server.Domain))
	sb.WriteString(fmt.Sprintf("HTTP_PORT = %d\n", cfg.Server.HTTPPort))
	sb.WriteString(fmt.Sprintf("HTTPS_PORT = %d\n", cfg.Server.HTTPSPort))
	sb.WriteString(fmt.Sprintf("ROOT_URL = %s\n", cfg.Server.RootURL))
	sb.WriteString(fmt.Sprintf("PROTOCOL = %s\n", cfg.Server.Protocol))
	sb.WriteString(fmt.Sprintf("OFFLINE_MODE = %v\n", cfg.Server.OfflineMode))
	sb.WriteString(fmt.Sprintf("CERT_FILE = %s\n", cfg.Server.CertFile))
	sb.WriteString(fmt.Sprintf("KEY_FILE = %s\n", cfg.Server.KeyFile))
	sb.WriteString(fmt.Sprintf("GENERATE_LOCAL_CERT = %v\n", cfg.Server.GenerateLocalCert))
	sb.WriteString(fmt.Sprintf("ENABLE_ACME = %v\n", cfg.Server.EnableACME))
	sb.WriteString(fmt.Sprintf("ACME_DOMAIN = %s\n", cfg.Server.ACMEDomain))
	sb.WriteString(fmt.Sprintf("ACME_EMAIL = %s\n", cfg.Server.ACMEEmail))
	sb.WriteString(fmt.Sprintf("ACME_DIR = %s\n", cfg.Server.ACMEDirectory))
	sb.WriteString(fmt.Sprintf("REDIRECT_OTHER_PORT = %v\n", cfg.Server.RedirectOtherPort))
	sb.WriteString(fmt.Sprintf("HSTS_MAX_AGE = %d\n\n", cfg.Server.HSTSMaxAge))

	sb.WriteString("[database]\n")
	sb.WriteString(fmt.Sprintf("TYPE = %s\n", cfg.Database.Type))
	sb.WriteString(fmt.Sprintf("PATH = %s\n", cfg.Database.Path))
	sb.WriteString(fmt.Sprintf("WAL_MODE = %v\n", cfg.Database.WALMode))
	sb.WriteString(fmt.Sprintf("BUSY_TIMEOUT = %d\n\n", cfg.Database.BusyTimeout))

	sb.WriteString("[repository]\n")
	sb.WriteString(fmt.Sprintf("ROOT = %s\n", cfg.Repository.Root))
	defaultBranch := strings.TrimSpace(cfg.Repository.DefaultBranch)
	if defaultBranch == "" {
		defaultBranch = "main"
	}
	sb.WriteString(fmt.Sprintf("DEFAULT_BRANCH = %s\n", defaultBranch))
	sb.WriteString(fmt.Sprintf("MAX_CREATION_LIMIT = %d\n\n", cfg.Repository.MaxCreationLimit))

	sb.WriteString("[organization]\n")
	sb.WriteString(fmt.Sprintf("MAX_CREATION_LIMIT = %d\n\n", cfg.Organization.MaxCreationLimit))

	sb.WriteString("[security]\n")
	sb.WriteString(fmt.Sprintf("INSTALL_LOCK = %v\n", cfg.Security.InstallLock))
	sb.WriteString(fmt.Sprintf("SECRET_KEY = %s\n", cfg.Security.SecretKey))
	sb.WriteString(fmt.Sprintf("COOKIE_SECURE = %v\n\n", cfg.Security.CookieSecure))

	sb.WriteString("[ssh]\n")
	sb.WriteString(fmt.Sprintf("ENABLED = %v\n", cfg.SSH.Enabled))
	sb.WriteString(fmt.Sprintf("PORT = %d\n", cfg.SSH.Port))
	sb.WriteString(fmt.Sprintf("LISTEN_HOST = %s\n", cfg.SSH.ListenHost))
	sb.WriteString(fmt.Sprintf("KEY_PATH = %s\n\n", cfg.SSH.KeyPath))

	sb.WriteString("[log]\n")
	sb.WriteString(fmt.Sprintf("MODE = %s\n", cfg.Log.Mode))
	sb.WriteString(fmt.Sprintf("LEVEL = %s\n\n", cfg.Log.Level))

	if cfg.OIDC.Enabled || cfg.OIDC.ClientID != "" || cfg.OIDC.IssuerURL != "" || cfg.OIDC.AuthURL != "" {
		sb.WriteString("[oidc]\n")
		sb.WriteString(fmt.Sprintf("ENABLED = %v\n", cfg.OIDC.Enabled))
		sb.WriteString(fmt.Sprintf("PROVIDER = %s\n", cfg.OIDC.Provider))
		sb.WriteString(fmt.Sprintf("DISPLAY_NAME = %s\n", cfg.OIDC.DisplayName))
		sb.WriteString(fmt.Sprintf("CLIENT_ID = %s\n", cfg.OIDC.ClientID))
		sb.WriteString(fmt.Sprintf("CLIENT_SECRET = %s\n", cfg.OIDC.ClientSecret))
		sb.WriteString(fmt.Sprintf("ISSUER_URL = %s\n", cfg.OIDC.IssuerURL))
		sb.WriteString(fmt.Sprintf("AUTH_URL = %s\n", cfg.OIDC.AuthURL))
		sb.WriteString(fmt.Sprintf("TOKEN_URL = %s\n", cfg.OIDC.TokenURL))
		sb.WriteString(fmt.Sprintf("USERINFO_URL = %s\n", cfg.OIDC.UserInfoURL))
		sb.WriteString(fmt.Sprintf("SCOPES = %s\n", cfg.OIDC.Scopes))
		sb.WriteString(fmt.Sprintf("ALLOWED_DOMAINS = %s\n", cfg.OIDC.AllowedDomains))
		sb.WriteString(fmt.Sprintf("AUTO_PROVISION = %v\n\n", cfg.OIDC.AutoProvision))
	}

	sb.WriteString("[features]\n")
	sb.WriteString(fmt.Sprintf("ENABLE_MESSAGING = %v\n", cfg.Features.EnableMessaging))
	sb.WriteString(fmt.Sprintf("ENABLE_TOOLBOX = %v\n", cfg.Features.EnableToolbox))
	sb.WriteString(fmt.Sprintf("ENABLE_TOOLBOX_DNS = %v\n", cfg.Features.EnableToolboxDNS))
	sb.WriteString(fmt.Sprintf("DISABLED_TOOLBOX_TOOLS = %s\n", strings.Join(cfg.Features.DisabledToolboxTools, ",")))
	sb.WriteString(fmt.Sprintf("ENABLE_VAULT = %v\n", cfg.Features.EnableVault))
	sb.WriteString(fmt.Sprintf("ENABLE_REGISTRY = %v\n", cfg.Features.EnableRegistry))
	sb.WriteString(fmt.Sprintf("ENABLE_ARTIFACTORY = %v\n", cfg.Features.EnableArtifactory))
	sb.WriteString(fmt.Sprintf("ENABLE_PAGES = %v\n", cfg.Features.EnablePages))
	sb.WriteString(fmt.Sprintf("ENABLE_FORMS = %v\n", cfg.Features.EnableForms))
	sb.WriteString(fmt.Sprintf("ENABLE_STUDIO = %v\n", cfg.Features.EnableStudio))
	sb.WriteString(fmt.Sprintf("ENABLE_SPRINTS = %v\n", cfg.Features.EnableSprints))
	sb.WriteString(fmt.Sprintf("ENABLE_LANDING_PAGE = %v\n\n", cfg.Features.EnableLandingPage))

	return os.WriteFile(configPath, []byte(sb.String()), 0644)
}

func parseCSVList(val string) []string {
	parts := strings.Split(val, ",")
	seen := make(map[string]struct{}, len(parts))
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		v := strings.ToLower(strings.TrimSpace(p))
		if v == "" {
			continue
		}
		if _, ok := seen[v]; ok {
			continue
		}
		seen[v] = struct{}{}
		out = append(out, v)
	}
	return out
}

