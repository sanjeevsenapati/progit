# ProGit

<p align="center">
  <strong>A modern, lightweight, self-hosted Git collaboration platform and GitHub alternative written in Go and React.</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Latest-v5.0.0-emerald.svg?style=flat" alt="Latest v5.0.0" />
  <img src="https://img.shields.io/badge/LTS-v2.0.1--LTS-blue.svg?style=flat" alt="LTS v2.0.1-LTS" />
  <img src="https://img.shields.io/badge/Go-1.22+-00ADD8?style=flat&logo=go" alt="Go Version" />
  <img src="https://img.shields.io/badge/React-19-61DAFB?style=flat&logo=react" alt="React 19" />
  <img src="https://img.shields.io/badge/Tailwind-CSS-38B2AC?style=flat&logo=tailwind-css" alt="Tailwind CSS" />
  <img src="https://img.shields.io/badge/Database-SQLite%20(Pure--Go)-003B57?style=flat&logo=sqlite" alt="SQLite" />
  <img src="https://img.shields.io/badge/Container-Podman%20%2F%20Docker-892CA0?style=flat&logo=podman" alt="Podman / Docker" />
  <img src="https://img.shields.io/badge/License-MIT-green.svg" alt="License: MIT" />
</p>

<p align="center">
  <img src="assets/images/progit-og-banner.jpg" alt="ProGit Platform Architecture &amp; Dashboard" width="100%" style="border-radius: 8px;" />
</p>

---

## Highlights

- **Dual Release Tracks (`v5.0.0` Latest & `v2.0.1-LTS` Long-Term Support)**: Track `v5.0.0` (`ghcr.io/sanjeevsenapati/progit:5.0.0` / `:latest`) for Organization Sprints & Standup, Gantt & Agile Boards, Certificate Manager & Vault, Admin Feature & Per-Tool Controls, ProGit Forms, Secret Scanning, Actions CI/CD, Container Registry, Native Artifactory, Releases, and scheduled hot backups, or standardize on the frozen `2.0-LTS` enterprise track (`v2.0.1-LTS` / `v2.0.0-LTS`, 36-month support lifecycle).
- **Single Static Binary**: Built with pure Go (`modernc.org/sqlite`, zero CGO) and embedded modern React single-page application using `embed.FS`.
- **Full Git Engine**: Native Git Smart HTTP (`git-upload-pack`, `git-receive-pack`) and integrated pure-Go SSH server on port 2222.
- **Built-in ProGit Actions CI/CD Runner**: YAML workflows in `.progit/workflows/*.yml` with host & Podman/Docker container jobs, encrypted AES-256-GCM repository secrets, workflow artifacts, `progit/deploy-pages@v1`, pure-Go `progit/ssh-deploy@v1` (SCP/systemd/Ansible-lite), `progit/container-deploy@v1`, `progit/k8s-deploy@v1`, and `progit/publish-package@v1`.
- **OCI Container Registry & Native Artifactory**: Built-in Docker/Podman `/v2/` container registry with Bearer `/v2/token` auth and retention GC, plus multi-format Artifactory (`/api/v1/packages/{owner}/...`) supporting Generic, Maven 2, npm, PyPI, and Go Module Proxy (`GOPROXY`) — each toggleable at install time or in Admin Configuration (`ENABLE_REGISTRY`, `ENABLE_ARTIFACTORY`).
- **GitHub-Style Releases & Asset Distribution**: Dedicated Releases view with `Tags | Releases` switcher, repository sidebar `About` & `Releases` (`Latest`) card, automatic Git tag creation, Markdown release notes, and binary asset hosting.
- **ProGit Forms (Conversational Forms & Tabular Git Data Views)**: Design Youform-inspired conversational step-by-step or editorial card forms across 5 color themes (`ProGit Emerald`, `Ocean Indigo`, `Midnight Violet`, `Warm Sunset`, `Minimal Paper`), share clean distraction-free links (`/f/<owner>/<slug>`), auto-persist `schema.json`, `responses.csv`, and `responses.jsonl` into private `<owner>/progit-forms` repositories, and analyze submissions in a full-width Data View with clickable column sorting, per-column filters, global search, and CSV/JSON export (`ENABLE_FORMS`).
- **Built-in Secret Scanner & Granular Repository Toggles**: Preconfigured Actions leak-scanning workflow jobs with repository and branch-level severity thresholds, grouped left-sidebar Repository Settings toggles for Actions, Wikis, Projects, Packages & Registry, and ProGit Pages, plus `ToggleSwitch` and theme-aware `ThemedSelect` controls across all pages.
- **Organization Sprints, Standup & Delivery Reports (`/sprints`)**: Cross-repository Agile sprint planning at the organization layer with Sprint Board (swimlanes, WIP limits, search/filter, drag-and-drop), Backlog management, Sprints lifecycle & cadence settings (`7`/`14`/`15`/`30` days), Gantt / Timeline view, dedicated **Standup** daily call report, **Reports & Charts** (burndown, velocity, CSV/Markdown/Studio export), and strict **In Review → Approved → Done** workflow enforcement (`ENABLE_SPRINTS`).
- **Developer Toolbox Suite & Granular Admin Controls**: Integrated 37-tool productivity suite (including ISO/IEC 18004 QR Generator, Mermaid Live Editor, Regex Library, Code Snippets, JSONPath/XPath testers, SQL/Stack Trace explainers, and CSV Query Viewer) — toggleable as a whole (`ENABLE_TOOLBOX`) and individually per tool (`DISABLED_TOOLBOX_TOOLS`) from the Admin panel.
- **Certificate Manager & Password Vault (`/vault`)**: AES-256-GCM encrypted storage for passwords, API keys, and TLS X.509 certificates with automatic PEM parsing, expiry badges, strong password generator, audited reveal events, and Admin toggle (`ENABLE_VAULT`).
- **Modern GitHub-Like Experience**: React 19 + TypeScript + Vite + Tailwind CSS with dark mode, responsive layout, and reactive updates.
- **Git-Backed Wiki Engine**: Every repository features an independent, real Git-backed wiki (`<owner>/<repo>.wiki.git`) accessible via Web UI (Markdown preview, revisions, history) and Git CLI (HTTP/SSH).
- **ProGit Pages (GitHub Pages)**: Host static websites, portfolios, or documentation directly from `gh-pages` or `main` branches with automatic Markdown rendering and access control.
- **Complete Developer Collaboration**:
  - Issues & Labels, Milestones, and threaded Markdown comments.
  - Pull Requests with live syntax diffing, comparison, native Git merges (Merge Commit, Squash, Rebase), and merged-branch cleanup tracking.
  - Branch protection, forks, stars, and activity feeds.

<p align="center">
  <img src="assets/images/repo-code-browser.jpg" alt="ProGit Repository Code Browser &amp; File Tree" width="100%" style="border-radius: 8px;" />
</p>

- **OpenID Connect (OIDC) & OAuth2 SSO**: Native single sign-on with Google Workspace, GitHub, Microsoft 365, Keycloak, and generic OIDC providers with Just-In-Time (JIT) provisioning and corporate domain whitelisting.
- **Self-Hosted Administration & Hot Backups**: First-run setup installation wizard, left-sidebar Admin console (**Platform**, **Management**, **Security & Settings**), live storage & SQLite WAL telemetry, one-click atomic `.tar.gz` archives (`VACUUM INTO` + SHA-256 `manifest.json`), point-in-time live restore, and autonomous scheduled backups with `keep_last` retention pruning.

---

## Architecture Overview

```
                      +---------------------------------------+
                      |       Clients (Browser / Git CLI)     |
                      +-------------------+-------------------+
                                          |
                        HTTP / HTTPS (3000)   SSH (2222)
                                          |        |
                      +-------------------|--------|----------+
                      |                   v        v          |
                      |        ProGit Single Binary           |
                      |  +---------------------------------+  |
                      |  |     Embedded React 19 SPA       |  |
                      |  +---------------------------------+  |
                      |  |   REST API & Git Smart HTTP     |  |
                      |  +---------------------------------+  |
                      |  |     Native Pure-Go SSH Server   |  |
                      |  +---------------------------------+  |
                      |  | Git Operations (Repos & Wikis)  |  |
                      |  +---------------------------------+  |
                      |  |  SQLite Engine (WAL, Zero CGO)  |  |
                      |  +---------------------------------+  |
                      +-------------------|-------------------+
                                          |
                      +-------------------|-------------------+
                      |                   v                   |
                      |          Persistent Storage           |
                      |  - /data/db/progit.db (WAL mode)      |
                      |  - /data/repositories/<user>/<repo>   |
                      |  - /data/config/                      |
                      +---------------------------------------+
```

---

## 🛠️ Developer Productivity Toolbox (37 Built-in Tools)

ProGit features a built-in, zero-overhead developer productivity suite at `/toolbox` with instant fuzzy search (`Cmd+K` / `Ctrl+K`), local-first offline execution, and browser favorites:

<p align="center">
  <img src="assets/images/toolbox-dashboard.jpg" alt="ProGit Developer Toolbox Dashboard" width="100%" style="border-radius: 8px;" />
</p>

### Highlighted Capabilities

- **Mermaid Live Editor (with Full Page View)**: Interactive flowchart, sequence diagram, state machine, and pie chart editor with live preview, SVG/PNG download, and full-screen overlay mode.
  <p align="center">
    <img src="assets/images/toolbox-mermaid-editor.jpg" alt="Mermaid Live Editor Full Page View" width="100%" style="border-radius: 8px;" />
  </p>

- **Regex Library & Live Tester**: Comprehensive pattern directory (web, forms, security, code) with real-time match highlighting and regex capture group extraction.
  <p align="center">
    <img src="assets/images/toolbox-regex-library.jpg" alt="Regex Library" width="100%" style="border-radius: 8px;" />
  </p>

- **Code Snippet Vault & JSONPath Tester**: In-browser reusable code snippet manager with tag filters, syntax highlighting, and live JSONPath evaluator.
  <p align="center">
    <img src="assets/images/toolbox-snippet-manager.jpg" alt="Code Snippet Manager" width="100%" style="border-radius: 8px;" />
  </p>

### Complete Directory of 37 Utilities

| Category | Count | Tools Included |
| :--- | :---: | :--- |
| **Developer Productivity** | 20 | Mermaid Live Editor (with Full Page View), Regex Library, Code Snippets, JSONPath Tester, XPath Tester, SQL Query Explainer, Stack Trace Explainer, Error Code Search, Log Analyzer, Log Pattern Extractor, CSV Viewer, Markdown Editor, Markdown Table Generator, Color Picker, CSS Gradient Generator, SVG Optimizer, QR Code Generator, Barcode Generator, Image Compressor, Favicon Generator |
| **Database Suite** | 6 | SQL Formatter, SQL Beautifier, SQL Minifier, SQL Validator, Connection String Builder, Java JDBC URL Generator |
| **Security & Crypto** | 3 | Password Generator (`crypto.getRandomValues`), JWT Decoder & Verifier, Hash & Checksum Generator (MD5/SHA/HMAC) |
| **Formatters & Converters**| 4 | JSON Formatter/Validator, XML Formatter/Validator, YAML Formatter & YAML ↔ JSON, Base64 Encode/Decode |
| **Network** | 1 | Server-assisted DNS Lookup (A, AAAA, CNAME, MX, TXT, NS, PTR) |
| **Cron & Scheduling** | 1 | Cron Expression Parser (Linux 5-field, Quartz 6-field, Spring) + Next 10 Runs |
| **Text & Identifiers** | 2 | Text Diff Viewer (Side-by-side & Unified), UUID Generator (v4 & RFC 9562 v7 time-ordered) |

---

## Quickstart with Docker & Podman

ProGit provides production-grade containerization with zero CGO dependencies and automated HTTPS:

### Quick Start with Docker
```bash
# 1. Clone repository
git clone https://github.com/sanjeevsenapati/progit.git
cd progit

# 2. Launch with Docker Compose
docker compose up -d

# Or run the automated deployment script:
./docker/deploy.sh
```
> See the [Docker Deployment Guide (docs/DOCKER_DEPLOYMENT.md)](docs/DOCKER_DEPLOYMENT.md) for full instructions, multi-arch tags, backups, and reverse proxy recipes.

### Quick Start with Podman
```bash
# 1. Clone repository
git clone https://github.com/sanjeevsenapati/progit.git
cd progit

# 2. Deploy container with persistent volumes
./podman/deploy.sh

# 3. Run the functional integration test suite
./podman/test.sh
```
> See the [Podman Deployment Guide (docs/PODMAN_DEPLOYMENT.md)](docs/PODMAN_DEPLOYMENT.md) for rootless execution, RHEL 9 manual setup, and systemd integration.

Navigate to `https://localhost:3443` (or `http://localhost:3000`) in your web browser.

---

## Building from Source

### Prerequisites
- Go 1.22+
- Node.js 20+ & npm

### Build Steps

```bash
# 1. Build frontend assets
cd web
npm install
npm run build
cd ..

# 2. Synchronize frontend bundle for Go embedding
rm -rf internal/ui/dist && cp -r web/dist internal/ui/dist

# 3. Compile the standalone binary
CGO_ENABLED=0 go build -o progit ./cmd/progit

# 4. Start ProGit
./progit web
```

---

## What's New in v5.0.0

### Organization Sprints, Standup, Gantt & Delivery Reports

Manage cross-repository Agile delivery from the organization layer (`/sprints` or `/orgs/<org>/sprints`):
- **Sprint Board**: Drag-and-drop Kanban across `To Do`, `In Progress`, `In Review`, and `Done` with swimlanes (`Assignee`, `Repository`, `Priority`), WIP limits, and instant filters. Moving a ticket to `Done` requires **In Review** approval (`✓ Mark Reviewed` / `Approve Review`), and completed sprints/done tickets are locked with full history tracking.
- **Dedicated Standup Menu**: Daily Sprint Call Report showing active users, tasks updated, status moves, reviews, comments, and direct task links with a `Back` navigation button.
- **Gantt / Timeline & Reports**: Visual sprint schedule timeline plus burndown/velocity analytics with CSV, Markdown, and Docs & Decks Studio export.

<p align="center">
  <img src="assets/images/progit-sprints-board.png" alt="ProGit v5.0.0 Organization Sprint Board" width="100%" style="border-radius: 8px;" />
</p>

<p align="center">
  <img src="assets/images/progit-sprints-standup.png" alt="ProGit v5.0.0 Dedicated Standup Report" width="100%" style="border-radius: 8px;" />
</p>

<p align="center">
  <img src="assets/images/progit-sprints-gantt.png" alt="ProGit v5.0.0 Sprint Gantt Timeline" width="100%" style="border-radius: 8px;" />
</p>

<p align="center">
  <img src="assets/images/progit-sprints-reports.png" alt="ProGit v5.0.0 Sprint Delivery Reports &amp; Charts" width="100%" style="border-radius: 8px;" />
</p>

### Certificate Manager & Vault, QR Generator & Admin Controls

- **Certs & Vault (`/vault`)**: Store AES-256-GCM encrypted passwords, API keys, and X.509 certificates, now toggleable from Admin Configuration (`ENABLE_VAULT`).
- **Developer Toolbox (`/toolbox`)**: Toggle the entire Toolbox (`ENABLE_TOOLBOX`) or enable/disable individual utilities one by one (`DISABLED_TOOLBOX_TOOLS`) from Admin Configuration, plus an upgraded ISO/IEC 18004 QR Code Generator (`/toolbox/qr-generator`) with SVG & PNG export.
- **Organization Settings & Navbar Search**: Balanced 2-column Organization Settings with Live Profile Preview and wider non-wrapping repository search dropdown.

<p align="center">
  <img src="assets/images/progit-vault-certs.png" alt="ProGit v5.0.0 Certificate Manager &amp; Password Vault" width="100%" style="border-radius: 8px;" />
</p>

<p align="center">
  <img src="assets/images/progit-qr-generator.png" alt="ProGit v5.0.0 Developer Toolbox QR Code Generator" width="100%" style="border-radius: 8px;" />
</p>

---

## CLI Management Commands

ProGit includes CLI subcommands for maintenance and user management:

```bash
# Create an Administrator
./progit admin create-user --username=admin --email=admin@example.com --password=SecretPassword123! --admin

# List Users
./progit admin list-users

# Check database and health
curl http://localhost:3000/api/health
```

---

## Documentation

Detailed architectural and deployment documentation is available in the [`docs/`](./docs) directory:
- [Release Cycle & Version Management Policy](./docs/RELEASE_CYCLE_AND_VERSIONING.md)
- [Architecture & Design Decisions](./docs/ARCHITECTURE.md)
- [Feature Inventory & Roadmap](./docs/FEATURE_INVENTORY.md)
- [Database Design & Schema](./docs/DATABASE_DESIGN.md)
- [REST API Specification](./docs/API_DESIGN.md)
- [Security Model & Hardening](./docs/SECURITY.md)
- [User Guide & Workflows](./docs/USER_GUIDE.md)
- [Podman Deployment & Operations](./docs/PODMAN_DEPLOYMENT.md)
- [Platform Changelog](./CHANGELOG.md)

---

## 📜 Attribution & Credits

Supported by **PDIH** and created by **ProGit Team and Sanjeev**.  
Built on top of the Gogs source code. Released under the open-source MIT License.

---

## License

ProGit is licensed under the [MIT License](./project.md).

