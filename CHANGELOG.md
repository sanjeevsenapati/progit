# Changelog

All notable changes to **ProGit** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [5.0.0] - 2026-12-21

### Added
- **Organization Sprints & Project Management (`/sprints`)**:
  - Cross-repository Agile sprint boards with swimlanes (`Assignee`, `Repository`, `Priority`), WIP limits, search/filter, and drag-and-drop backlog assignment.
  - Dedicated **Standup** tab with Daily Sprint Call Report (active users, tasks updated, moves, reviews, comments, and clickable task links).
  - **Gantt / Timeline** view and **Reports & Charts** (burndown, velocity, CSV/Markdown/Studio export).
  - Review workflow enforcement: `✓ Mark Reviewed` / `Approve Review` is shown only when a ticket is in **In Review**; tasks require review approval before moving to **Done**; **Done** tickets and closed sprints are locked.
  - **Back** navigation button on `IssueDetail` to return directly to the Sprint page.
  - Admin toggle `ENABLE_SPRINTS` to enable or disable Sprints platform-wide.
- **Admin Feature & Per-Tool Controls**:
  - Added **Developer Toolbox** (`ENABLE_TOOLBOX`) and **Certs & Vault** (`ENABLE_VAULT`) toggles to Admin Configuration.
  - Added individual per-tool enable/disable controls (`DISABLED_TOOLBOX_TOOLS`) with search and Enable All / Disable All actions.
  - Made the Admin Edit Server Configuration modal scrollable with a sticky header and footer.

### Fixed & Improved
- **QR Code Generator (`/toolbox/qr-generator`)**: Upgraded to the standard `qrcode` library for full ISO/IEC 18004 compliance across versions 1–40 with responsive SVG preview and 600px PNG export.
- **Organization Settings (`/orgs/<org>`)**: Redesigned with a balanced 2-column grid and Live Profile Preview card.
- **Top Navbar Search**: Widened the repository search dropdown (`sm:w-[26rem] md:w-[28rem]`) and prevented `owner / repo` line wrapping.

---

## [4.4.0] - 2026-12-20

### Added
- **Docs & Decks Studio (`/studio`)**: Added an offline-capable document and Marp-compatible presentation studio with PDF/SVG/image viewer, Git version history, `executive` vs `development` repository modes, and `ENABLE_STUDIO` admin toggle.
- **Certificate Manager & Password Vault (`/vault`)**: Added AES-256-GCM encrypted storage for passwords, API tokens, and TLS X.509 certificates with automatic PEM parsing (Subject CN, Issuer, SANs, expiry badges), strong password generator, 60-second auto-hide, and `vault_create` / `vault_reveal` / `vault_delete` audit logging.
- **Bookmark Links (`/bookmarks`)**: Added a folder- and tag-organized link manager with pinning, search, URL sanitization, and IndexedDB offline caching.
- **CSV to Table Viewer with Query & Filter**: Added a shared `CsvTableViewer` across **Toolbox → CSV Viewer**, **Repo FileView**, and **Studio** supporting boolean/comparison query expressions (`==`, `!=`, `~`, `>`, `<`, `&&`, `||`), column filters, sorting, and filtered CSV export.
- **OTP-Based PR Merger**: Added `require_otp` branch protection, `POST /api/v1/repos/{owner}/{repo}/pulls/{index}/otp/request` (Email SMTP / Webhook / local dev fallback), 6-digit OTP enforcement on merge, and a 5-attempt brute-force lockout.
- **Themed Folder Drag-and-Drop**: Added recursive `webkitGetAsEntry()` folder reading and a ProGit-themed staging modal on the repository Upload page.

### Security
- Enforced 5-attempt OTP lockout (`attempts` tracking) in `pr_otps`.
- Added SMTP header-injection validation (`net/mail.ParseAddress`, `\r`/`\n` rejection) in PR OTP email delivery.
- Added `ReadHeaderTimeout` on all `http.Server` instances (Slowloris protection), `Permissions-Policy` global header, `path.Base` sanitization on package `Content-Disposition` headers, and client-side `safeBookmarkHref` sanitization.

---

## [4.0.0] - 2026-12-16

### Added
- **ProGit Forms (Youform-Inspired Conversational Runner, Git Storage & Full-Width Data View)**:
  - Added `/forms` Form Designer & Live Preview supporting 9 field types (`text`, `textarea`, `email`, `number`, `date`, `select`, `radio`, `checkbox`, `boolean`), `Accepting Responses` / `Require Sign-in` / `Limit 1 Per User` policies, and 5 curated appearance themes (`ProGit Emerald`, `Ocean Indigo`, `Midnight Violet`, `Warm Sunset`, `Minimal Paper`).
  - Added distraction-free `/f/<owner>/<slug>` public form runner with Welcome Cover Screen, Conversational one-by-one mode (`Enter ↵`, `A`–`Z` and `Y`/`N` keycap shortcuts), and Classic Editorial Card mode.
  - Auto-provisions a private `<owner>/progit-forms` Git repository and atomically commits `forms/<slug>/README.md`, `schema.json`, `responses.csv`, and `responses.jsonl` via `git.SaveFiles`.
  - Added a Full-Width Tabular Data View (`/forms/<owner>/<slug>/responses`) with `← Back to Designer` button, type-aware column sorting, per-column inline filters (`ThemedSelect` + text), global instant search, column visibility picker, density toggle (`Comfort` / `Compact`), CSV/JSON export, and Prev/Next Row Detail inspection.
  - Added platform feature toggle `ENABLE_FORMS` (`PROGIT_ENABLE_FORMS` / `/install` / Admin Configuration / `/api/v1/features`).
- **Built-in Secret & Leak Scanning & Repository Feature Toggles**:
  - Added preconfigured secret-scanning Actions workflow support with repository-level and branch-protection severity/blocking controls.
  - Added grouped left-sidebar Repository Settings UI with toggle switches (`ToggleSwitch`) for ProGit Actions, Wikis, Projects, Packages & Registry, and ProGit Pages, and moved Pages deployment settings directly inside the Pages tab.

### Fixed & Improved
- Cleaned up Dashboard **Top Repositories** layout (`Import` + `New` header buttons).
- Standardized dropdowns across pages with `ThemedSelect` to match light/dark UI themes.
- Fixed `Hash & Checksum Generator` crash in non-HTTPS contexts (`Cannot read properties of undefined (reading 'digest')`) using pure-JS fallback hashing.

---

## [3.8.0] - 2026-12-14

### Major Feature & Platform Release
ProGit `3.8.0` is the latest standard feature release expanding ProGit into a complete self-hosted DevOps, CI/CD, container registry, and artifact platform while preserving full backward compatibility with the `2.0-LTS` (`2.0.1-LTS` / `2.0.0-LTS`) maintenance track.

### Added
- **Built-in ProGit Actions CI/CD Runner (`internal/actions/`)**:
  - Zero-agent workflow engine reading `.progit/workflows/*.yml` and `.github/workflows/*.yml`, triggered automatically on `push`, `pull_request`, or manual `workflow_dispatch`, with host execution and isolated `container: <image>` execution via Podman/Docker.
  - Starter workflow templates (`quickstart`, `go-ci`, `java-ci`) and AES-256-GCM encrypted repository secrets (`POST/GET/DELETE /api/v1/repos/{owner}/{repo}/actions/secrets`), build artifacts upload/download (`/api/v1/repos/{owner}/{repo}/actions/artifacts/{artifactId}/download`), live log viewer, cancel, and re-run APIs.
  - Built-in workflow actions: `actions/checkout`, `actions/upload-artifact`, `progit/deploy-pages@v1`, pure-Go `progit/ssh-deploy@v1` (also `progit/scp-deploy`, `progit/ansible-deploy` with file transfer, systemd rollout, and playbook execution), `progit/container-deploy@v1` (Docker/Podman/Compose), `progit/k8s-deploy@v1`, and `progit/publish-package@v1` (`progit/artifactory-push`, `progit/maven-deploy`).
- **Built-in OCI Container Registry (`/v2/`, `internal/registry/`)**:
  - Docker Registry HTTP API V2 & OCI Distribution Specification support for multi-architecture images pushed/pulled with `docker` or `podman`.
  - Bearer token authentication (`/v2/token`) with ephemeral CI/CD job tokens (`$PROGIT_JOB_TOKEN`), `_catalog`, chunked & monolithic blob uploads, cross-repository blob mounts, digest pinning, GHCR-style `docker pull` / `podman pull` snippets in the web UI, per-owner retention policies (`GET/PUT /api/v1/registry/retention/{owner}`), and mark-and-sweep registry GC (`POST /api/v1/admin/registry/gc`).
- **Native Artifactory (`/api/v1/packages/{owner}/...`, `internal/packages/`)**:
  - Multi-format package & build artifact repository supporting **Generic** (`generic`), **Maven 2** (`maven` with `maven-metadata.xml`, `.pom`, `.sha1`, `.md5`, `.sha256`), **npm** (`npm` tarball & JSON metadata), **PyPI** (`pypi` `twine` upload & PEP 503 simple index), and **Go Module Proxy** (`go` `@v/list`, `.info`, `.mod`, `.zip`).
  - Backed by a unified content-addressable SHA-256 blob store (`512 MiB` per-upload limit), web UI package browser (`/api/v1/artifacts/packages`), version management, and unreferenced blob GC (`POST /api/v1/admin/packages/gc`).
- **Registry & Artifactory Runtime Feature Toggles**:
  - Independent `ENABLE_REGISTRY` and `ENABLE_ARTIFACTORY` toggles (`conf/app.ini` `[features]`, `PROGIT_ENABLE_REGISTRY` / `PROGIT_ENABLE_ARTIFACTORY` env vars, initial Web Installation Wizard `/install`, and Admin Configuration `/api/v1/admin/config`), exposed dynamically via `GET /api/v1/features`.
- **Redesigned Admin Console & Storage, DB, Hot Archive, Restore & Scheduled Backups (`internal/backup/`, `AdminStorageBackupPanel.tsx`)**:
  - Sticky grouped left sidebar navigation in Administration: **Platform** (`System Overview`, `Storage, DB & Backups`), **Management** (`Users`, `Repositories`), and **Security & Settings** (`SSO / OIDC`, `Configuration`).
  - Live subsystem footprint telemetry (`GET /api/v1/admin/storage`) across Git repositories, SQLite DB + WAL, Container Registry, Artifactory, Backup Archives, and Actions Cache & Logs.
  - One-click atomic `.tar.gz` hot snapshots (`VACUUM INTO` + `manifest.json` SHA-256 verification), optional registry/artifactory inclusion, `.tar.gz` upload/download, point-in-time live restore (`POST /api/v1/admin/backups/{name}/restore`), and autonomous scheduled backups (`PUT /api/v1/admin/backups/schedule`) with configurable `keep_last` retention pruning.
- **GitHub-Style Releases & Asset Distribution**:
  - Dedicated `Releases` view (`/{owner}/{repo}/releases`) alongside `Tags | Releases` switcher and repository code right-sidebar `About` & `Releases` (`Latest` badge) card.
  - Full Releases REST API (`GET/POST/PATCH/DELETE /api/v1/repos/{owner}/{repo}/releases`), automatic Git tag creation on release publish, Markdown release notes, and multi-asset upload/download/delete (`/api/v1/repos/{owner}/{repo}/releases/{id}/assets...`).

### Fixed
- **Pull Request Post-Merge Deleted Branch Persistence**:
  - Fixed merged PR banner in `PullDetail.tsx` and backend pull payload (`head_branch_exists`) so deleting a merged source branch immediately updates state and persists across page refreshes ("Branch deleted" instead of repeating "Delete branch").
- **File Explorer Hang on Large Nested Files & Multi-Nested Directories**:
  - Added fast object-size inspection (`git cat-file -s`) and bounded streaming preview (`GetBlobWithLimit`: 1 MB cap, 256 KB UTF-8-safe preview) in `internal/git/git.go` and `handleGetBlob`, plus a 1 MB size cap in `GetBlame`.
  - Added `?tree_only=1` lightweight tree listing (`GetTreeEntries` omitting `-l`, with `-c core.quotePath=false`) and parallelized `GetTreeEntries`, `GetCommits`, and `CountCommits` in `handleGetTree`.
  - Split root tree loading from parallel ancestor folder expansion in `FileExplorerSidebar.tsx`, fixed aborted-load cleanup for `loadingFolders`, and paginated directory entries in chunks (`100` in sidebar, `200` in `RepoCode.tsx`).
  - Added chunked line rendering (`1,000` lines/page), `MAX_HIGHLIGHT_CHARS` / `MAX_HIGHLIGHT_LINE_CHARS` syntax-highlighting guards, binary/truncated file handling, and online-edit protection in `FileView.tsx`, `FileEditor.tsx`, `codeEditor.ts`, and `MarkdownViewer.tsx`.
  - Added parallel `getTree` + `getRepo` loading, `AbortController` cancellation, parent directory `..` navigation, and URL segment encode/decode handling in `App.tsx`, `RepoCode.tsx`, and `FileView.tsx`.
- **Pull Requests, Branch Comparison & Bare-Repo Diffs**:
  - Updated `HasMergedPullCoveringCommit` and `handleGetRecentPushes` so branches covered by already-merged or squash-merged PRs stay hidden from the "recent pushes" banner.
  - Updated `CompareBranches.tsx` and `App.tsx` to honor `?base=&head=` query parameters, sync selector state, and disable "Create pull request" when there are zero changed files.
  - Fixed `GetBranchDiff` in `internal/git/git.go` to use bare-repository-safe three-dot `git diff-tree -p -r -M` and `git merge-tree --write-tree` conflict detection, and fixed quoted path parsing in `parseDiffOutput`.
- **HTTPS Self-Signed SAN & TLS Log Noise**:
  - Added `NewFilteredHTTPErrorLogger` in `internal/https/cert.go` and wired it into `server.ErrorLog` (`cmd/progit/main.go`) to suppress benign client-rejected TLS handshake alerts (`tls: unknown certificate`, `bad certificate`, `unrecognized name`, client `EOF`) while preserving real server errors.
  - Extended `LoadOrGenerateCert` and `cmd/progit/main.go` to include `ROOT_URL` hostname/IP SANs in auto-generated certificates.

### Performance
- **Multi-User Concurrency, Memory, CPU & Disk Utilization**:
  - Bounded concurrent Git subprocesses (`gitCmdSem`) and Git Smart-HTTP clone/push RPCs (`gitRPCSem`) in `internal/git/git.go` and `internal/git/http.go`.
  - Added `PRAGMA wal_autocheckpoint = 1000` and 5-minute throttled `last_used_at` updates in `GetUserByAccessToken` (`internal/database/db.go`) to remove SQLite write-lock contention under concurrent API load.
  - Switched `handleGetRaw` (`internal/api/api.go`) to O(1) `ResolveBlobSHA` ETag (`304 Not Modified`) and `StreamRaw` streaming; switched `GetCommitDiff`/`GetBranchDiff` to bounded `streamAndParseDiff` (256 KB per-file / 4 MB total caps).
  - Added `sync.Pool`-backed GZIP response compression (`> 1024` bytes for compressible endpoints), `ipRateLimiter` expired-IP pruning, 60s cached `DirSizeBytes` disk telemetry, route-normalized bounded metrics (`internal/metrics/metrics.go`), periodic DB/memory session pruning (`PruneExpiredSessions`), cached embedded UI asset serving (`internal/ui/ui.go`), and a 2-worker `InspectRepositoryObjectCounts` maintenance loop (`internal/maintenance/maintenance.go`).

---

## [2.0.1-LTS] - 2026-12-05

### Maintenance & Documentation Patch Release
ProGit `2.0.1-LTS` is the first patch release on the `2.0-LTS` maintenance track, updating cross-platform release artifacts and documentation assets.

### Changed & Added
- **Documentation & Visual Portal Enhancements**:
  - Enriched `README.md`, `docs/USER_GUIDE.md`, and the documentation portal (`index.html`, `docs/index.html`) with authentic UI screenshots across the Developer Toolbox and all 15 Features Guide subsections.
  - Updated Open Graph / Twitter social preview banners (`progit-og.png`, `progit-og.jpg`, `progit-og.svg`) with cache-busted metadata and custom domain configuration (`CNAME`, `.nojekyll`).
- **Multi-Platform Release Packaging**:
  - Updated version metadata to `2.0.1-LTS` across CLI, API, metrics, container build files (`Dockerfile`, `Containerfile`), and frontend package manifests.

---

## [2.0.0-LTS] - 2026-11-20

### Major Release Milestone: Long-Term Support (LTS), Security Hardening & Performance Optimizations
ProGit 2.0.0-LTS marks the inaugural enterprise Long-Term Support release of the platform. This release includes full vulnerability assessment remediations across 13 security vectors, high-performance Go runtime tuning, SQLite WAL optimization, comprehensive Keycloak/Okta OIDC SSO integration, a complete 36-tool developer productivity suite, and portal-backed select menus.

### Security & Vulnerability Assessment (VA) Remediations
- **OIDC SSO Credential Predictability (VA-OIDC-1 / CWE-330 / CWE-287)**:
  - Replaced deterministic local password hashes on auto-provisioned SSO user records with 256 bits of cryptographically secure random entropy (`crypto/rand`) encoded as 64 hex characters. Local password authentication cannot be guessed or bypassed without SSO provider authentication.
- **Cloud Instance Metadata (IMDS) SSRF Defense (VA-OIDC-2 / CWE-918)**:
  - Added strict network and hostname validation to OIDC Dynamic Discovery (`auth.DiscoverOIDC`).
  - Blocked IPv4 link-local CIDR `169.254.0.0/16` (including `169.254.169.254`), IPv6 link-local `fe80::/10`, AWS IMDSv6 `fd00:ec2::254`, multicast, unspecified, and cloud metadata hostnames (`metadata.google.internal`, `instance-data`, `*.internal.cloudapp.net`).
- **Repository Name Path Traversal & Flag Injection Prevention (VA-REPO-1 / CWE-22 / CWE-88)**:
  - Added centralized `git.IsValidRepoName(name)` enforcing `^[a-zA-Z0-9][a-zA-Z0-9_.-]*$` (1-100 characters, no `..`, slashes, leading hyphens, or `.git`/`.wiki` suffixes) across creation, forking, and import endpoints.
  - Hardened `git.ForkRepository` with `--` argument terminator and `-c core.hooksPath=/dev/null` to eliminate hook execution and argument injection during bare clones.
- **Markdown Editor DOM XSS Neutralization (VA-XSS-1 / CWE-79)**:
  - Enforced strict URL protocol allowlisting (`http:`, `https:`, `mailto:`, `tel:`, `#`, relative paths) and full HTML attribute escaping (`"`, `'`, `&`, `<`, `>`) in `MarkdownEditorTool.tsx`.
- **SVG Optimizer DOM/Stored XSS Neutralization (VA-XSS-2 / CWE-79)**:
  - Replaced `dangerouslySetInnerHTML` vector preview with a W3C-sandboxed `<img>` data URL (`data:image/svg+xml;utf8,...`), where browser engines strictly disable script execution.
  - Sanitized `<script>`, `<foreignObject>`, and `on*` event handlers during SVG optimization.

### Performance Fixes & Optimizations
- **Frontend Code Splitting & Bundle Size Optimization**:
  - Vite 6 build configuration splits all 36 Toolbox developer utilities into 48 dynamic chunks with `React.lazy()` loading.
  - Initial application bundle size kept under 212 kB gzip, reducing initial page load latency to under 300ms.
- **Database Concurrency & WAL Performance**:
  - Pure-Go zero-CGO SQLite engine operates with Write-Ahead Logging (`WAL`) mode, `busy_timeout=10000`, and `synchronous=NORMAL`, providing sub-millisecond database queries under concurrent read/write load.
- **Git Engine Process Isolation**:
  - Enforced Unix process group termination (`syscall.SysProcAttr{Setpgid: true}`) and `maintenance.autoDetach=false` across all Git plumbing operations, preventing orphaned background worker processes.

### UI/UX & Developer Experience
- **Portal-Backed Select Dropdowns (`ThemedSelect.tsx`)**:
  - Converted custom select components to React `createPortal` attached to `document.body` with `fixed` coordinates and `z-index: 9999`, preventing dropdown menus from being clipped by cards or modals.
- **Repository Fork Conflict Detection**:
  - Added real-time conflict checking when selecting destination accounts, automatically proposing distinct repository names (e.g. `<repo>-fork`).
- **Mermaid Live Editor Full Page View**:
  - Added dedicated full page presentation and editing mode (`Maximize2` / `Minimize2` toggle) with flexible layout controls (`Split`, `Diagram Only`, `Code Only`), canvas zoom controls, and quick <kbd>Esc</kbd> keyboard dismissal.

### Governance & Release Management
- **Formal Release Cycle & Version Management Policy**:
  - Published [Release Cycle and Version Management Document](docs/RELEASE_CYCLE_AND_VERSIONING.md) codifying Semantic Versioning (`MAJOR.MINOR.PATCH`), the **10-Minor Rule** (every 10 minor versions triggers a major rollover), and a 36-month enterprise Long-Term Support (LTS) lifecycle vs. 6-month standard feature releases.


## [1.19.0] - 2026-11-20

### Highlights: Developer Productivity Suite (20 Tools), Fork Modal Lifecycle & Keycloak OIDC SSO
Added a comprehensive suite of 20 developer productivity utilities to the Toolbox covering diagrams, regex, code management, log analysis, and generators. Resolved an issue where the repository fork modal would stay open in a spinning state, and verified Keycloak OIDC SSO.

### Added
- **Developer Productivity Tools Category (`web/src/pages/toolbox/`)**:
  - **Mermaid Live Editor**: Interactive diagram and flowchart editor supporting Flowcharts (TD/LR), Sequence Diagrams, State Diagrams, and Pie Charts with pan/zoom and SVG/PNG export.
  - **Regex Library**: Searchable library of production regular expressions (Web, Forms, Numbers, Code, Security) with live syntax tester and group extraction.
  - **Code Snippet Manager**: Browser-persisted developer snippet vault with language categorization, tag search, starter templates, and JSON backup/restore.
  - **JSON Path Tester**: Real-time JSONPath evaluator supporting `$`, child/wildcard access, recursive descent `..`, array slicing, and predicate filters `[?(@.field == val)]`.
  - **XPath Tester**: XML XPath 1.0 tester with DOM evaluation, matched node serialization, and error detection.
  - **SQL Query Explainer**: Static SQL analyzer detailing logical query execution order, clause mechanics, complexity estimates, and performance/index warnings.
  - **Stack Trace Explainer**: Stack trace parser for Java, Python, Node.js, and Go; highlights root cause exceptions, filters runtime noise, and recommends code fixes.
  - **Error Code Search**: Directory of HTTP status codes, Linux/POSIX errno & signals, Java exceptions, and Docker/Git error remediations.
  - **Log Analyzer**: Log parser with severity level badges, text/regex search, and filtered log export.
  - **Log Pattern Extractor**: Log clustering utility that groups high-volume log streams by replacing variable timestamps, UUIDs, IPs, and numbers with abstraction tokens.
  - **CSV Viewer**: Large tabular CSV/TSV viewer with auto delimiter detection, pagination, column sorting, and JSON export.
  - **Markdown Editor**: GitHub-flavored Markdown editor with split-pane live preview, toolbar formatting, and `.md` file download.
  - **Markdown Table Generator**: Interactive WYSIWYG spreadsheet grid with alignment selectors, row/col management, and Markdown table output.
  - **Color Picker**: Color space converter (HEX, RGB, HSL, HSV, CMYK) with WCAG 2.1 contrast ratio checker and Tailwind-style shades/tints.
  - **CSS Gradient Generator**: Builder for linear, radial, and conic CSS gradients with angle controls, draggable color stops, and CSS copy.
  - **SVG Optimizer**: SVG markup cleaner removing comments, editor namespaces, and metadata with precision rounding and byte savings metrics.
  - **QR Code Generator**: Standard QR matrix generator (ISO/IEC 18004) for URLs, text, and Wi-Fi networks with error correction and SVG/PNG download.
  - **Barcode Generator**: Linear barcode generator supporting Code 128, Code 39, EAN-13, and UPC-A symbologies with check digit calculation.
  - **Image Compressor**: Canvas-based client-side image compression and resizing for PNG, JPEG, and WebP with savings percentages.
  - **Favicon Generator**: Multi-resolution website icon suite generator (16px to 512px) with browser tab preview mockup and HTML `<head>` snippet.

### Fixed
- **Repository Fork Modal Lifecycle (`web/src/components/RepoNav.tsx`)**:
  - Fixed perpetual spinning "Forking..." state on fork submission by resetting modal state (`setShowForkModal(false)`, `setForking(false)`) and triggering a hard browser reload (`window.location.href`) to newly forked repositories.
  - Added robust case-insensitive comparison (`toLowerCase()`) for repository owner matching across user and organization accounts.
  - Synchronized form validation so that name collision alerts immediately disable submission and clear cleanly upon changing the repository name or owner.
  - Bound modal backdrop clicks, modal close buttons, and cancel buttons to safely reset state.

### Verified
- **Keycloak OIDC SSO End-to-End (`internal/auth/oidc.go`, `internal/api/api.go`)**:
  - Deployed local Keycloak instance on container bridge network `progit-net`.
  - Configured OIDC realm `progit`, client `progit-oidc`, client secret, and redirect URI `http://localhost:3000/api/v1/auth/oidc/callback`.
  - Verified live dynamic discovery (`POST /api/v1/admin/oidc/discover`), auth redirect (`GET /api/v1/auth/oidc/login`), authorization code token exchange, and automatic user provisioning (`sanjeev_sso`).

---

## [1.18.0] - 2026-11-20

### Highlights: Flexible Repository Forking & Same-Account Fork Support
Fixed public repository forking restrictions that previously prevented users from forking repositories in their account or organizations. Users can now fork any accessible repository into the same account or organization by specifying a distinct repository name, with intelligent auto-suggested `-fork` naming.

### Fixed
- **Same-Account Repository Forking (`web/src/components/RepoNav.tsx`, `internal/api/api.go`)**:
  - Removed unconditional prohibition against forking repositories within the same account or organization (`selectedOwner === repo.owner_name`).
  - Added smart collision detection: when forking into the same account, the fork modal automatically pre-fills `${repo.name}-fork` and dynamically validates against name collisions.
  - Allowed creating standalone forks under distinct repository names within the same user or organization namespace across both frontend modal and backend API (`POST /api/v1/repos/{owner}/{repo}/forks`).
  - Updated inline guidance to clearly display when a fork will be created in the current account under a new name and only block submission when an exact name collision exists.

---

## [1.17.0] - 2026-11-18

### Highlights: Portal-Backed Select Dropdowns & Registration Placeholder Updates
Fixed clipped dropdown menus inside Toolbox cards (such as DNS Lookup record type selection) by upgrading `ThemedSelect` to a viewport-aware portal overlay, and updated registration/reset placeholder examples.

### Fixed
- **DNS Lookup & Toolbox Dropdown Clipping (`web/src/components/ThemedSelect.tsx`, `web/src/pages/Toolbox.tsx`)**:
  - Upgraded `ThemedSelect` to render its dropdown menu via a React Portal (`document.body`) with fixed viewport coordinates, automatic upward flipping when near the bottom of the screen, horizontal viewport clamping, and scroll/resize tracking so options like `NS` and `PTR` in DNS Lookup are never cut off by parent cards.
  - Changed the Toolbox workspace card container from `overflow-hidden` to `overflow-visible` with `rounded-t-2xl` header styling as an extra safeguard against popout clipping.

### Changed
- **Updated Example User Placeholders (`web/src/pages/Register.tsx`, `web/src/pages/ForgotPassword.tsx`)**:
  - Replaced `alex` / `alex@example.com` / `Alex Mercer` placeholders with `sanjeev` / `sanjeev@example.com` / `Sanjeev`.

---

## [1.16.0] - 2026-11-18

### Highlights: Developer Toolbox Database Utilities (SQL Suite, Connection String Builder & JDBC URL Generator)
Expanded the Developer Toolbox (`/toolbox`) with a dedicated **Database** category containing 6 pure client-side, zero-dependency developer utilities.

### Added
- **SQL Formatter (`/toolbox/sql-formatter`)**: Dialect-aware SQL formatter supporting ANSI, PostgreSQL, MySQL/MariaDB, SQLite, SQL Server (T-SQL), and Oracle (PL/SQL) with configurable indentation (2/4 spaces, tabs), keyword casing, leading/trailing commas, and optional comment stripping.
- **SQL Beautifier (`/toolbox/sql-beautifier`)**: Advanced query readability tool with 4 presets (**Aligned Clauses**, **Readable 4sp**, **Analytics Leading Commas**, **Compact**), CTE & `CASE`/`WHEN` formatting, and a Fullscreen/Expand comparison toggle (`Escape` to exit).
- **SQL Minifier (`/toolbox/sql-minifier`)**: Safely minifies SQL into compact single-line queries while preserving single-quoted strings, dollar-quoted PostgreSQL strings, and quoted identifiers, plus byte-savings metrics and JSON-string escaping.
- **SQL Validator (`/toolbox/sql-validator`)**: Client-side SQL lexer and validator detecting unclosed quotes/comments, mismatched parentheses and `CASE`/`END` blocks, trailing/unexpected commas, invalid clause order, dialect-specific warnings, destructive `UPDATE`/`DELETE` without `WHERE` alerts, and a parsed statement breakdown table.
- **Connection String Builder (`/toolbox/conn-string`)**: Interactive builder and reverse URI parser supporting PostgreSQL, MySQL, MariaDB, JDBC, SQL Server, Oracle, SQLite, MongoDB, and Redis with automatic password URL-encoding, SSL/TLS options, custom query parameters, and ready-to-copy `.env` / driver DSN outputs.
- **JDBC URL Generator (`/toolbox/jdbc-url`)**: Dedicated Java JDBC URL generator for PostgreSQL, MySQL, MariaDB, Oracle Thin (Service Name & SID), SQL Server, H2, SQLite, and IBM DB2 with auto-filled Driver class names, Spring Boot HikariCP (`application.properties` & `application.yml`), Maven XML, Gradle, and Java `DriverManager` snippets.

---

## [1.15.0] - 2026-11-18

### Highlights: Comprehensive Keycloak & ZTrust OIDC Documentation + First-Class ZTrust Preset
Added step-by-step documentation for configuring and using OpenID Connect Single Sign-On with **Keycloak** and **ZTrust IAM**, along with first-class `ztrust` preset support across the backend and Admin Dashboard UI.

### Added
- **First-Class ZTrust IAM OIDC Preset (`ztrust`)**:
  - Added `ztrust` (default display name `ZTrust SSO`) and `keycloak` (default display name `Keycloak SSO`) presets in `internal/auth/oidc.go`, `internal/api/api.go`, and the Admin Dashboard **SSO / OIDC** dropdown (`web/src/pages/AdminDashboard.tsx`).
- **Complete Keycloak & ZTrust OIDC Documentation**:
  - Created standalone runbook [`docs/OIDC_SSO_GUIDE.md`](docs/OIDC_SSO_GUIDE.md) and upgraded `#page-config-oidc` in `docs/index.html` & `index.html`.
  - Covers Keycloak (v24/v25/v26+) and ZTrust IAM client setup, live Admin Web UI hot-reload & discovery testing, `app.ini` / Podman / Kubernetes configuration, end-user SSO login & Git CLI authentication (SSH Keys & Personal Access Tokens), local Podman pod testing, and troubleshooting.

---

## [1.14.0] - 2026-11-18

### Highlights: Full Built-in OSS OIDC / SSO Admin Panel, Live Discovery & Hot-Reload
OpenID Connect (OIDC) and OAuth2 Single Sign-On are now first-class, live-configurable directly from the Admin Dashboard in ProGit OSS with zero server restarts and no license wall.

### Added
- **Admin Dashboard SSO / OIDC Management Tab (`web/src/pages/AdminDashboard.tsx`)**:
  - Dedicated **SSO / OIDC** tab for enabling, disabling, and configuring Google Workspace, GitHub, Microsoft 365 / Entra ID, Keycloak, Okta, Authentik, and Generic OIDC directly from the browser.
  - One-click copyable **Authorized Redirect / Callback URI** (`<RootURL>/api/v1/auth/oidc/callback`).
  - Live **Test Discovery** button querying `/.well-known/openid-configuration` and displaying resolved Authorization, Token, and UserInfo endpoints.
  - Supports allowed email domain whitelisting, custom scopes, manual endpoint overrides, masked client secret preservation, and JIT auto-provisioning toggle.
- **Admin OIDC REST API (`internal/api/api.go`)**:
  - `GET /api/v1/admin/oidc`: Returns active OIDC configuration metadata (without leaking raw Client Secret), resolved endpoints, and computed callback URL.
  - `PUT /api/v1/admin/oidc`: Validates, persists to `app.ini`, and live hot-reloads `auth.InitOIDC()` immediately with zero downtime.
  - `POST /api/v1/admin/oidc/discover`: Tests live OIDC discovery against any Issuer URL.

### Fixed & Improved
- **OIDC Engine Hardening (`internal/auth/oidc.go`)**:
  - Added JWT `id_token` payload claim fallback parsing when identity providers omit `userinfo_endpoint` or email claims from userinfo.
  - Improved GitHub OAuth2 login mapping so `PreferredUsername` is always populated from GitHub `login` even when public email is set.
  - Handled IdP consent error redirects (`?error=access_denied`) cleanly on `/api/v1/auth/oidc/callback` and expanded error messaging in `web/src/pages/Login.tsx`.
- **Config Persistence (`internal/config/config.go` & `conf/app.ini`)**:
  - Preserved `[oidc]` settings in `app.ini` even when temporarily toggled off (`ENABLED = false`) and added a clean `[oidc]` template section to default `conf/app.ini`.

---

## [1.13.0] - 2026-11-17

### Highlights: Resilient Git Working Tree Clean Handling & Toast Spam Prevention
This release hardens wiki page and repository file saving against clean working tree errors, and optimizes toast notifications to prevent alert stacking from obscuring the user interface.

### Fixed
- **Resilient Clean Working Tree Handling on Wiki & File Operations**:
  - Added direct error interception for `nothing to commit` and `working tree clean` across `SaveWikiPage`, `SaveFile`, `DeleteFile`, and `UploadFiles` in `internal/git/git.go`.
  - Saving an unchanged wiki page or changing only the page title without modifying content now safely succeeds as an idempotent no-op instead of triggering `commit wiki page failed: exit status 1 (stderr: )`.
- **Toast Notification Spam Prevention & Viewport Guard (`ModalDialog.tsx`)**:
  - Added automatic deduplication in `handleCustomToast` so identical toasts are not repeated when users click save buttons multiple times.
  - Capped maximum simultaneous visible toasts to 3, preventing notification banners from stacking vertically and hiding form fields or controls.

---

## [1.12.0] - 2026-11-17

### Highlights: Left-and-Right Toolbox Layout & Fullscreen / Expand Comparison
This release transforms the Developer Toolbox (`/toolbox`) into an intuitive two-column side-by-side architecture with persistent left navigation and right workspace. Additionally, all comparison views across the platform (Text Diff, Git Branch Compare, PR Review, and Docs Comparison Matrix) now feature full-screen expand modes.

### Added
- **Left-and-Right Toolbox Navigation**:
  - Replaced stacked top-and-bottom categories with a sticky left sidebar menu housing quick search (⌘K), category quick-filters, active utility indicator, favorites, and recently used shortcuts.
  - Right-side workspace dynamically hosts the selected tool component with full-width controls or the hub overview dashboard.
- **Universal Fullscreen & Expand Option for All Comparisons**:
  - **Toolbox Diff Tool (`/toolbox/diff`)**: Added full-screen comparison toggle (`Maximize2` / `Minimize2`) with multi-line side-by-side and unified expansion and Escape key dismissal.
  - **Branch Comparison (`/:owner/:repo/compare`)**: Added whole-comparison and per-file diff fullscreen maximize buttons with dedicated Escape key listeners and syntax-highlighted expansion.
  - **Pull Request Review (`/:owner/:repo/pulls/:index`)**: Added full-screen diff review toggle in the PR review bar for immersive code audits.
  - **Technical Comparison Matrix**: Added an interactive "Expand Fullscreen" button with dedicated modal overlay on the Git Services Comparison matrix table in documentation.

---

## [1.11.0] - 2026-11-17

### Highlights: Resilient Viewport Clamping & Inward Alignment for Mega Dropdowns
This release fixes dropdown menu alignment and page boundary crossing in the documentation header navigation. Dropdowns are now anchored inward with viewport boundary detection, preventing menu cards from overflowing the browser window or hiding content.

### Fixed
- **Inward & Right-Aligned Dropdown Positioning**: Anchored dropdown panels inward (`right: 0; left: auto`) relative to the header trigger buttons, ensuring panels open cleanly within the visible viewport instead of crossing off-screen to the right.
- **Dynamic Viewport Boundary Auto-Clamping (`alignDropdownPanel`)**: Added real-time bounding client rect inspection that dynamically detects screen edges on hover, focus, and click. If a menu would exceed the right or left viewport boundary (with a 16px safety margin), it is automatically clamped to stay completely within view.
- **Responsive Viewport Clamping**: Enforced `max-width: calc(100vw - 32px)` and box-sizing constraints across all mega dropdown panels and grids to guarantee clean rendering on small laptops, tablets, and high-DPI displays.
- **Dynamic Window Resize Alignment**: Added active window resize listeners that recalculate and smoothly readjust dropdown placement when changing display orientation or window dimensions.

---

## [1.10.0] - 2026-11-17

### Highlights: Modern Bigin-Style Dropdown Mega Navigation & Enhanced UI/UX
This release introduces a top-header navigation redesign inspired by Zoho's Bigin (`www.bigin.com`), featuring rich multi-column dropdown mega menus, icon containers with semantic color tints, descriptive microcopy, bottom featured callout strips, responsive mobile drawer integration, and direct GitHub integration.

### Added
- **Bigin-Style Dropdown Mega Navigation**:
  - Replaced cluttered flat header links with 4 organized mega-dropdown categories: **Features ▾**, **Deployment ▾**, **Resources ▾**, and **Releases ▾**.
  - **Visual Icon Containers**: Integrated custom SVG icons with distinct semantic tints (Emerald for Core/Container, Blue for Git/K8s, Purple for Collaboration/Binary, Amber for Quickstart/Tools, Cyan for TLS/Docs, Rose for Zero-Ops/Solutions).
  - **Descriptive Microcopy**: Added subheadings for every menu destination clarifying capabilities before clicking.
  - **Bigin-Style Bottom Callout Strips**: Added full-width footer action strips to each dropdown directing users to comparisons, Kubernetes runbooks, masterclass decks, and full release history.
  - **Interactive Animations**: Smooth elevation transitions, hover bridges preventing accidental menu closure, click-outside handling, and 180-degree rotating chevrons.
- **Dedicated GitHub Header Button**: Added prominent GitHub octocat button with border transitions in the primary header controls.

---

## [1.9.0] - 2026-11-15

### Highlights: Resilient Wiki & File Operations with Clean Working Tree Handling
This release fixes wiki page saving and web-based file editing when changes are clean or unchanged, eliminates false-positive `exit status 1` commit errors, captures standard output diagnostics, and adds automatic dynamic default branch resolution for bare wiki repositories.

### Fixed
- **Idempotent Wiki Page Saving**: Resolved `commit wiki page failed: exit status 1 (stderr: )` by inspecting `git status --porcelain` before executing commits. Saving an unchanged wiki page or double-clicking "Save Changes" is now treated as a successful idempotent no-op instead of triggering a fatal Git working tree clean error.
- **Web File Editor Clean Tree Resilience**: Enhanced `SaveFile` to inspect staged changes via `git status --porcelain` and return the current HEAD commit SHA gracefully when saving an unchanged file.
- **Git Error Output Capture**: Enhanced `RunGit` to capture STDOUT when STDERR is empty upon non-zero exit, ensuring complete diagnostic visibility for Git operations.
- **Dynamic Bare Wiki Default Branch Detection**: Updated `ListWikiPages`, `GetWikiPage`, `SaveWikiPage`, and `DeleteWikiPage` to dynamically resolve the repository's default branch (`main`, `master`, etc.) via `GetDefaultBranch()` instead of assuming a hardcoded branch name.

---

## [1.8.0] - 2026-11-14

### Highlights: Best-in-Class Performance & Autonomous Zero-Ops
This release introduces high-throughput kernel-level database optimizations, automated Git commit-graph acceleration, native Prometheus observability, and autonomous background self-healing.

### Added
- **`progit doctor` Self-Diagnostic CLI**: Embedded diagnostic command (`progit doctor`) testing 15 criteria across operating system, Go runtime, Git version, commit-graph capabilities, configuration parsing, install-lock security, storage writability, SQLite integrity (`PRAGMA integrity_check`), user/repo counts, port availability (3000, 3443, 2222), and TLS certificates.
- **Zero-Dependency Prometheus Metrics Subsystem**: Real-time telemetry exposed at `GET /metrics` and `GET /api/v1/metrics`:
  - Runtime & process telemetry: `progit_info`, `progit_uptime_seconds`, `progit_goroutines`, `progit_memory_alloc_bytes`, `progit_memory_sys_bytes`, `progit_heap_inuse_bytes`.
  - HTTP telemetry: `progit_http_requests_total`, status class counters (`status_class="2xx|3xx|4xx|5xx"`), cumulative duration `progit_http_request_duration_seconds_sum`, and per-route group counters.
  - Git engine telemetry: `progit_git_operations_total{operation="clone|push|gc"}`.
  - Database pool telemetry: `progit_db_open_connections`, `progit_db_in_use_connections`, `progit_db_idle_connections`, `progit_db_wait_count_total`.
  - System entity gauges: `progit_users_total`, `progit_repositories_total`, `progit_disk_used_bytes`.
- **Autonomous Background Maintenance Worker**: Scheduled zero-ops background worker (`internal/maintenance`) executing hourly non-blocking housekeeping:
  - Truncates SQLite WAL journals (`PRAGMA wal_checkpoint(TRUNCATE);`).
  - Refreshes query planner statistics (`PRAGMA optimize;`).
  - Scans bare repositories and runs `git gc --auto` and commit-graph generation when loose objects exceed threshold.
- **Administrative Maintenance API**: Added operations to `POST /api/v1/admin/maintenance`:
  - `"optimize"`: Runs query planner histogram optimization.
  - `"integrity_check"`: Executes SQLite PRAGMA integrity check.
  - `"checkpoint_wal"`: Truncates WAL journal.
  - `"run_full_cycle"`: Executes complete non-blocking maintenance across all hosted repositories and database.
- **Git Commit-Graph & Changed-Path Bloom Filters**: Added native `commit-graph` maintenance operation to `internal/git/admin.go` (`git commit-graph write --reachable --changed-paths`), automatically invoked after `git gc` and during repository maintenance.
- **Atomic Hot Backup (`VACUUM INTO`)**: Enhanced `progit backup` to produce consistent SQLite snapshots via `database.CreateHotBackup` without locking active write transactions, generating an automated SHA-256 `manifest.json`.
- **Deterministic SHA ETag & HTTP 304 Caching**: Added strong ETag and `Cache-Control: public, max-age=86400, stale-while-revalidate=3600` headers on `handleGetBlob` and `handleGetRaw`. Matching `If-None-Match` returns instant **`304 Not Modified`** without disk reads.
- **Production Kubernetes Manifests & Podman Kube Compatibility**:
  - Full Kubernetes deployment suite (`deploy/k8s/progit-deployment.yaml`, `deploy/k8s/kustomization.yaml`): PersistentVolumeClaim (10Gi+), ConfigMap, Secrets, Deployment (`strategy: Recreate`, UID/GID 1000 rootless), Service (ports 3000, 3443, 2222), and Ingress (`proxy-body-size: "1024m"`).
  - Automated Podman Kubernetes validation script (`deploy/k8s/test-podman-kube.sh`) executing `podman kube play`, health probes, Prometheus metrics, and in-container `progit doctor` diagnostics.
  - Comprehensive production deployment runbook in `docs/KUBERNETES_DEPLOYMENT.md` and updated interactive documentation portal.

### Performance
- **SQLite Kernel MMAP Direct I/O**: Configured `_pragma=mmap_size(268435456)` (256 MB) to bypass user-space buffer copies via direct kernel memory mapping.
- **Dedicated B-Tree Page Cache**: Configured `_pragma=cache_size(-64000)` (64 MB) and `_pragma=temp_store(MEMORY)` for in-memory sorts.
- **Commit History Traversals**: `git log -- <path>` queries accelerated by **10x to 50x** via generation numbers and changed-path Bloom filters.

---

## [1.7.0] - 2026-11-13

### Added
- **Global Repository Search**: Full-text substring search in Administration Panel with filtering across repository names, owners, and visibility states (`public`, `private`, `archived`, `active`).
- **Git Management Dashboard**: Real-time object store telemetry under System Overview with `git count-objects -v` inspection, single-repo maintenance (`gc`, `repack`, `prune`, `fsck`), and 1-click global `gc_all`.
- **ProGit Masterclass Slides**: 20-slide interactive educational presentation deck (`slides.html`) covering Git architecture, installation, administration, operations, developer toolbox, verified performance benchmarks, and interactive 3-year TCO calculator.

---

## [1.6.2] - 2026-11-12

### Fixed
- **Toolbox Menu Clipping**: Fixed dropdown clipping and overflow in Developer Toolbox cards (DNS lookup, JWT, Hash, Regex).

---

## [1.6.1] - 2026-11-12

### Fixed
- **ThemedSelect Dropdown Styling**: Harmonized dropdown components to match dark and light mode themes across the platform.

---

## [1.6.0] - 2026-11-12

### Added
- **Developer Productivity Toolbox**: 11 offline-first developer utilities accessible at `/toolbox`:
  1. JSON/YAML Validator & Converter
  2. JWT Token Decoder & Claim Inspector
  3. Regex Live Tester
  4. Base64 Encoder / Decoder
  5. Cryptographic Hash Generator (MD5, SHA-1, SHA-256, SHA-512)
  6. UUID v4 / v7 Generator
  7. Unix Timestamp Converter
  8. Side-by-Side Text Diff Comparator
  9. Curl to Go / Fetch Code Generator
  10. Server-Assisted Rate-Limited DNS Lookup
  11. GitHub-Flavored Markdown Live Previewer

---

## [1.5.0] - 2026-11-08

### Added
- **Default Branch Governance**:
  - Global default branch configuration (`trunk`, `main`, `master`) via `app.ini` and environment variable `PROGIT_DEFAULT_BRANCH`.
  - Per-repository default branch switcher with automatic `HEAD` symref update.
  - Branch protection validation preventing default branch deletion.

---

## [1.4.0] - 2026-11-05

### Added
- **Data Loss Prevention (DLP) Download Restriction**: `can_download: false` flag restricting git clone and archive downloads for specific users while maintaining web read-only access.
- **Creation Quotas**: Per-user and per-organization repository creation limits.
- **ProGit Pages**: Static documentation site hosting served at `/pages/{owner}/{repo}/`.

---

## [1.3.0] - 2026-11-03

### Added
- **Built-in TLS & ACME**: Auto-generated ECDSA local TLS certificates and Let's Encrypt ACME automated certificate renewal.
- **Multi-Architecture OCI Images**: Official container builds supporting both `linux/amd64` and `linux/arm64`.

---

## [1.2.0] - 2026-11-02

### Added
- **Rootless Container Deployment**: Multi-volume rootless Podman and Docker configurations (`progit-data`, `progit-repositories`, `progit-config`, `progit-logs`).
- **Health & Readiness Probes**: Kubernetes/Docker Compose health endpoints at `/api/health` and `/api/ready`.

---

## [1.1.0] - 2026-10-31

### Added
- **Pure-Go Smart HTTP**: In-process Smart HTTP protocol handler with process group isolation (`proc_unix.go`).
- **Native SSH Daemon**: Built-in SSH server on port 2222 with Ed25519/RSA public key authentication.
- **SQLite WAL Concurrency**: High-concurrency SQLite storage with Write-Ahead Logging.

---

## [1.0.0] - 2026-10-28

### Added
- **Initial Release**: Sovereign single-binary Git platform with user authentication, repository hosting, tree/blob browsing, pull requests, issues, Kanban project boards, and markdown wikis.

