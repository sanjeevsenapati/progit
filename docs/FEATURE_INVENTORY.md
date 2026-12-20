# ProGit Feature Inventory & Implementation Mapping

## 1. Feature Matrix & Status Overview

| Module | Feature | Gogs Legacy | ProGit Status | Modernization Note |
|---|---|---|---|---|
| **Auth** | User Registration | Yes | Implemented | Modern UI, instant validation, rate-limited |
| **Auth** | User Login / Logout | Yes | Implemented | Session cookie + Bearer Token + IP rate limiter |
| **Auth** | Password Hashing | PBKDF2/SHA256 | Implemented (bcrypt) | Production standard cost factor |
| **Auth** | Personal Access Tokens | Yes | Implemented | Granular scope ready, clean UI |
| **Auth** | SSH Public Key Mgmt | Yes | Implemented | Validates OpenSSH key format |
| **Auth** | Two-Factor Auth (TOTP) | Yes | Implemented | QR generation & recovery codes |
| **Dashboard** | User Feed & Recent Repos | Partial | Implemented | GitHub-style activity stream |
| **Dashboard** | Quick Actions / Starred | Yes | Implemented | Modern dashboard sidebar & cards |
| **Repository** | Create Repository | Yes | Implemented | Auto-initialize with README/License |
| **Repository** | Search & Discovery (Navbar & Explore) | Basic | Implemented | Live debounced autocomplete dropdown, keyboard shortcuts (/), /explore URL sync, strict collaborator/private access controls |
| **Repository** | Public / Private Visibility | Yes | Implemented | Enforced in Web UI, API, and Git CLI; instant toggling in Danger Zone |
| **Repository** | Fork Repository | Yes | Implemented | Fork relationships, upstream tracking & branch sync |
| **Repository** | Star / Watch Repositories | Yes | Implemented | Reactive star/unstar buttons |
| **Repository** | Danger Zone: Transfer Ownership | Yes | Implemented | Reassigns DB ownership and physically relocates bare git folders on disk |
| **Repository** | Danger Zone: Archive / Read-Only | No | Implemented | Locks repository to read-only; blocks commits, pushes, and issue changes |
| **Repository** | Danger Zone: Delete Repo | Yes | Implemented | Two-step safety modal with confirmation and bare storage deletion |
| **Git Engine** | Smart HTTP (Clone/Push/Pull)| Yes | Implemented | Native `git-upload-pack` & `receive-pack` |
| **Git Engine** | SSH Protocol (Clone/Push) | OpenSSH wrapper | Implemented (Native SSH) | Built-in Go SSH server on port 2222 |
| **Online Editor**| Online File Creation | Yes | Implemented | Create files with subpaths, commit message & branch selection |
| **Online Editor**| Online File Editing | Yes | Implemented | In-browser editing, GitHub explorer sidebar, zero-config auto theme (light/dark) |
| **Online Editor**| Online File Deletion | Yes | Implemented | In-browser delete confirmation modal & direct online commit |
| **Online Editor**| Multi-File & Folder Upload | Basic | Implemented | Drag-and-drop, multi-file & full directory uploads (`webkitdirectory`) |
| **Code Browser**| Directory & File Tree | Basic | Implemented | Modern breadcrumbs, icons, GitHub-style collapsible sidebar explorer |
| **Code Browser**| File Viewer | Basic | Implemented | Syntax highlight, line numbers, clickable line anchors (`#L42`) with permalink copy |
| **Code Browser**| Git Blame | No | Implemented | Full Git blame gutter with commit SHA, author, date, and commit message |
| **Code Browser**| Markdown Rendering | Yes | Implemented | Rich GFM alert callouts (`> [!NOTE]`, etc.), task lists, relative image rewriting |
| **Code Browser**| Commit Log & Details | Basic | Implemented | Author avatars, commit diffs |
| **Code Browser**| Branch / Tag Switcher | Yes | Implemented | Instant dropdown filtering, protected default branch |
| **Issues** | Issue Creation & Editing | Yes | Implemented | Rich markdown description |
| **Issues** | Discussion & Comments | Yes | Implemented | Real-time comment threads |
| **Issues** | Labels & Milestones | Yes | Implemented | Color-coded badges & progress bars |
| **Issues** | Assignees & Security Scoping | Partial | Implemented | Strictly scoped to repo owner and confirmed collaborators; blocks strangers |
| **Pull Requests**| PR Creation & Branch Compare | Yes | Implemented | Native `git diff` calculation, recently pushed branch banner with 1-click PR |
| **Pull Requests**| Diff Viewers | Basic | Implemented | Side-by-side Split Diff and Unified Diff toggler, syntax highlighting |
| **Pull Requests**| PR Code Reviews | Basic | Implemented | Sticky Changed Files sidebar, inline line comments, approvals, Cmd+Enter shortcut |
| **Pull Requests**| Merge Execution | Basic Merge | Implemented | Native Merge Commit, Squash, Rebase; auto-closes issues (`Fixes #X`), persistent post-merge branch delete state (`head_branch_exists`) |
| **Releases** | GitHub-Style Releases & Assets | Basic Tags | Implemented | Dedicated Releases view (`Tags \| Releases` switcher), repo sidebar `About` & `Releases` (`Latest`) card, auto Git tag creation, Markdown notes, multi-asset upload/download |
| **Actions CI/CD** | Built-in Workflows & Runner | No | Implemented (v3.8.0) | `.progit/workflows/*.yml`, host + Podman/Docker container jobs, AES-256-GCM secrets, artifacts, `progit/ssh-deploy@v1`, `progit/container-deploy@v1`, `progit/k8s-deploy@v1`, `progit/publish-package@v1` |
| **Registry** | OCI Container Registry (`/v2/`) | No | Implemented (v3.8.0) | Docker/Podman multi-arch push/pull, `/v2/token` Bearer auth, ephemeral CI job tokens, GHCR-style pull snippets, per-owner retention policies, mark-and-sweep GC, toggleable (`ENABLE_REGISTRY`) |
| **Artifactory** | Multi-Format Package Repository | No | Implemented (v3.8.0) | Generic, Maven 2, npm, PyPI & Go Module Proxy (`GOPROXY`), SHA-256 deduplicated blob store (512 MiB cap), Web UI explorer, blob GC, toggleable (`ENABLE_ARTIFACTORY`) |
| **Forms** | ProGit Forms & Git Data Tables | No (ProGit exclusive) | Implemented | Youform-inspired conversational & editorial form designer (`/forms`, 5 themes, 9 field types), distraction-free `/f/<owner>/<slug>` runner, auto-provisioned private `<owner>/progit-forms` repo (`schema.json`, `responses.csv`, `responses.jsonl`), full-width Data View with column sorting, filters, search & CSV/JSON export (`ENABLE_FORMS`) |
| **Docs & Decks Studio** | Offline Docs, Marp Slides & PDF/SVG Viewer | No (ProGit exclusive) | Implemented (v4.4.0) | Non-developer & executive workspace (`/studio`) with Marp presentation mode, PDF/SVG/image preview, Git version history, IndexedDB offline cache, and `ENABLE_STUDIO` toggle |
| **Vault** | Certificate Manager & Password Vault | No (ProGit exclusive) | Implemented (v4.4.0) | AES-256-GCM encrypted passwords, API keys, and TLS private keys (`/vault`), automatic X.509 PEM parsing (CN, Issuer, SANs, expiry badges), audited reveal events with 60s auto-hide |
| **Bookmarks** | Bookmark Links & Offline Cache | No (ProGit exclusive) | Implemented (v4.4.0) | Personal & team link manager (`/bookmarks`) with folders, tags, pinning, search, URL sanitization, and IndexedDB offline cache |
| **CSV Query Viewer** | Queryable CSV/TSV Table Viewer | No (ProGit exclusive) | Implemented (v4.4.0) | Shared `CsvTableViewer` across Toolbox, Repo FileView, and Studio with expression queries (`==`, `!=`, `~`, `>`, `<`, `&&`, `||`), per-column filters, sorting, and CSV export |
| **OTP PR Merge** | OTP-Protected Pull Request Merging | No (ProGit exclusive) | Implemented (v4.4.0) | Per-branch `require_otp` protection, single-use 6-digit Email/Mobile OTP with 5-attempt lockout, audited OTP request/verification events |
| **Settings** | Grouped Feature Toggles & Protection | Basic | Implemented | Left-sidebar Repo Settings groups with `ToggleSwitch` & `ThemedSelect`, independent per-repo toggles for Actions, Wikis, Projects, Packages & Pages, plus preconfigured Actions secret scanner & `ENABLE_FORMS` flag |
| **Developer Messaging**| Direct Developer Messaging | No (ProGit exclusive)| Implemented | Built-in developer direct messaging, inbox/outbox, unread counter, thread replies |
| **Toolbox** | Developer Productivity Toolbox (37 Tools) | No (ProGit exclusive) | Implemented | Suite of 37 client-side and server-assisted developer utilities across 8 categories: Mermaid Live Editor (with Full Page View), Regex Library, Code Snippets, JSONPath/XPath, SQL/Stack Trace explainers, Log analyzer, CSV viewer, QR/Barcode, Image compressor |
| **Organizations**| Org & Team Management | Yes | Implemented | Multi-user roles, teams & permissions, full profile editing, direct routing `/:org` |
| **Settings** | Branch Protection Rules | No | Implemented | Require pull request before merge, prevent force push on `main` or custom branches |
| **Settings** | User & Repo Settings | Yes | Implemented | Tabbed modern settings pages matching dark/light base theme |
| **Webhooks** | Automated Event Dispatch | Basic HTTP | Implemented | Push, Issue, and PR triggers, HMAC-SHA256 signature, test ping, delivery log |
| **Wiki** | Git-backed Wiki | Yes | Implemented | Dedicated `<repo>.wiki.git` bare repo, CLI clone/push over HTTP & SSH, Markdown editor |
| **Pages** | ProGit Pages (GitHub Pages) | No (ProGit exclusive) | Implemented | Static site & documentation hosting from `gh-pages` or `main` (`/` or `/docs`), automatic Markdown-to-HTML |
| **Security & Permissions** | Access Control & Collaborators | Yes | Implemented | Strict permission checks for online file edit, create, upload, delete, and issue assignment |
| **Platform** | Session Persistence | No | Implemented | SQLite session persistence ensuring users stay logged in across container restarts |
| **CLI & Setup** | Clone URLs & TLS | Basic | Implemented | HTTPS clone URLs with port 3443, ROOT_URL SAN certs, root CA download, SSH welcome banner |
| **Projects** | Kanban Project Boards | Yes | Implemented | GitHub-style interactive project boards (`/projects`), custom columns, drag/move workflows |
| **Admin** | Admin Dashboard & Feature Toggles | Basic | Implemented | Left-sidebar console (`Platform`, `Management`, `Security & Settings`), users, repos, OIDC SSO, runtime toggles (`ENABLE_REGISTRY`, `ENABLE_ARTIFACTORY`) |
| **Backups** | Storage, Hot Archives & Restore | No | Implemented (v3.8.0) | Live subsystem telemetry, atomic `.tar.gz` (`VACUUM INTO` + SHA-256 `manifest.json`), archive upload/download, point-in-time live restore, scheduled backups (`keep_last`) |
| **Observability**| Health & Readiness Check | Basic | Implemented | `/api/health` and `/api/ready` with SQLite & disk checks |

---

## 2. Gogs Technical Debt Addressed

1. **Dual ORM Complexity**: Gogs mixed legacy XORM with newer GORM across different packages. ProGit consolidates data access with clean, robust SQL and transactions via pure-Go SQLite with repository interfaces.
2. **External OpenSSH Daemon Requirement**: Gogs historically relied on host OpenSSH and authorized_keys file hooks, making containerization fragile. ProGit provides an integrated, non-root pure-Go SSH server on port 2222 that queries SQLite keys directly.
3. **Outdated Server-Rendered Templates**: Gogs relied on Go HTML templates (`macaron/templates`). ProGit replaces the entire frontend with a modern React 19 + TypeScript + Vite + Tailwind CSS SPA for seamless desktop and mobile UX.
4. **CGO Dependencies**: ProGit eliminates CGO dependencies by using `modernc.org/sqlite` / `github.com/glebarez/go-sqlite`, ensuring simple cross-compilation and Alpine/scratch container compatibility.
5. **Security Hardening**: Enforced command-line argument delimiters (`--`) on all Git subprocesses to prevent option injection, protocol filtering on Markdown links to neutralize stored XSS (`javascript:`, `vbscript:`, `data:`), IP rate limiting on authentication routes, and strict collaborator scoping on issue assignments.
