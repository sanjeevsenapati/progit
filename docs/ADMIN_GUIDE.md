# ProGit Super Administrator & Management Guide

This guide details how to create the **Super Administrator** account during installation, manage all platform resources using the ProGit Administration Panel, and configure enterprise domain, SSL/TLS, and persistence settings.

Official Documentation Portal: [https://progit.co.in](https://progit.co.in)

---

## 1. Creating the Super Administrator Account

ProGit provides three methods to initialize the Super Admin account:

### Method A: Web Installation Wizard (`/install`)
When ProGit is launched for the first time:
1. Navigate to `https://progit.local:3443/install` (or `http://localhost:3000/install`).
2. The **ProGit Initial Setup** wizard prompts you for:
   - **Application Settings**: Application Name (default: `ProGit`), Domain (default: `progit.local`), Protocol (`https`), HTTP Port (`3000`), HTTPS Port (`3443`), Root URL (`https://progit.local/`).
   - **Super Administrator Account**:
     - Admin Username (e.g. `admin` or custom)
     - Admin Email Address
     - Admin Password (minimum 6 characters)
3. Click **Complete Installation & Create Super Admin**.
4. The wizard initializes the Super Admin account with full administrative privileges, sets `INSTALL_LOCK = true` in `app.ini`, automatically signs in the Super Admin, and redirects to the **Administration Dashboard**.

### Method B: Environment Variables (Automated / Container Deployments)
For hands-free container deployments, set the following environment variables:
```bash
PROGIT_ADMIN_USER="admin"
PROGIT_ADMIN_EMAIL="admin@example.com"
PROGIT_ADMIN_PASSWORD="YourSecurePassword123!"
```
On startup, ProGit automatically verifies if the Super Admin user exists; if not, it initializes the account with `is_admin = true`.

### Method C: Command-Line Interface (CLI Operations)
At any time, the Ops team can manage administrators and users directly from the command line without using the web browser:

**1. Create a New Administrator:**
```bash
# Inside Podman Container
podman exec -it progit /usr/local/bin/progit admin create-user \
  --username="opsadmin" \
  --email="ops@example.com" \
  --password="SecurePassword123!" \
  --admin

# Using Local Binary
./progit admin create-user --username="opsadmin" --email="ops@example.com" --password="SecurePassword123!" --admin
```

**2. Reset an Administrator / User Password:**
```bash
podman exec -it progit /usr/local/bin/progit admin reset-password \
  --username="admin" \
  --password="NewSecurePassword456!"
```

**3. Promote an Existing User to Administrator:**
```bash
podman exec -it progit /usr/local/bin/progit admin make-admin --username="developer1"
```

**4. List All Users & Administrative Roles:**
```bash
podman exec -it progit /usr/local/bin/progit admin list-users
```

**5. Permanently Lock the Web Installation Wizard:**
```bash
podman exec -it progit /usr/local/bin/progit admin lock-install
```

> [!IMPORTANT]
> **Automatic Defense-in-Depth Installation Locking**:
> Once an administrator or any user account exists in the database, ProGit automatically locks the installation wizard (`INSTALL_LOCK = true`) and persists it to `app.ini`. All subsequent web browser requests to `/install` are immediately redirected to `/login` (returning HTTP 403 / 404 to API clients) to prevent account hijacking or unauthorized reconfiguration.

---

## 2. Managing ProGit from the Administration Panel

Once logged in as a Super Admin, click the **Admin** link in the top navigation or navigate to `https://progit.local:3443/admin`. The Administration Console (`v3.8.0+`) uses a sticky grouped left-side navigation bar:
- **Platform**: `System Overview`, `Storage, DB & Backups`
- **Management**: `Users`, `Repositories`
- **Security & Settings**: `SSO / OIDC`, `Configuration`

### 2.1 System Settings & Base URL Configuration
Administrators can update core server parameters live from the **Configuration** section of the Admin Console:
- **Application Name**: Name displayed in headers and browser tabs.
- **Domain & Base URL**: Change `progit.local` to a corporate domain (e.g., `git.company.internal` or `https://git.company.com/`).
- **Platform Feature Toggles**: Dynamically enable or disable the **OCI Container Registry** (`enable_registry`) and **Native Artifactory** (`enable_artifactory`) alongside global repo/org creation limits.
- **Dynamic Propagation**: Updating the base URL immediately updates all Git clone instructions (Smart HTTP and SSH), Git CLI Quick Reference cards, container/package registry endpoints, and web links across all repositories without requiring a server reboot.
- **Persistence**: Configuration is automatically saved to `app.ini` so it survives binary or container restarts.

![ProGit Admin Configuration and Platform Feature Toggles](../assets/images/progit-admin-configuration.jpg)

### 2.2 User Management
- **Search & Filter Users**:
  - Use the live search box in the **Users** tab to filter accounts by `username`, `email`, or `full_name`, and narrow the list with status filters (`All`, `Admins`, `Standard`, `Suspended`, or `Download Restricted`).
- **Add New User**:
  - Click **Create User** in the admin header.
  - Fill in Username, Email, Full Name, and Password.
  - Check **Grant Administrator Privileges** if the user should also have admin rights, or uncheck **Allow code downloads, ZIP & Git clone/pull** to provision the account in download-restricted (view-only) mode.
- **Restrict / Allow Code Downloads (`can_download`)**:
  - Click **Restrict Download** (and confirm **Confirm Restrict**) on any non-administrator user row to globally revoke code downloads, ZIP archives, raw file downloads, release asset downloads, forking, and Git `clone`/`pull` (HTTP & SSH) across all repositories while keeping Web UI code browsing intact.
  - Click **Allow Download** (and **Confirm Allow**) to restore download and clone access at any time.
  - *Safety Guard*: Super Administrators (`is_admin = true`) cannot restrict their own account and remain exempt from global download restrictions.
- **Promote / Demote Admins**:
  - Click **Make Admin** on any standard user to grant full administrative rights.
  - Click **Demote** to convert an administrator back to a standard user.
  - *Safety Guard*: Super Admins cannot demote themselves to prevent accidental lockouts.
- **Suspend / Activate Accounts**:
  - Click **Suspend** on any user to immediately revoke active access.
  - Click **Activate** to restore access.
- **Delete User**:
  - Click the **Trash** icon to delete a user account and their bare repositories from disk.

### 2.3 Repository Oversight & Feature Controls
- **Global Repository Oversight**:
  - Switch to the **Repositories** tab to see all public and private repositories across all users and organizations.
- **Repository Feature Controls**:
  - Each repository provides granular toggles under **Settings > Features** for **Allow Downloads (ZIP / Clone) & Pull Requests** (`allow_download_and_pulls`), **Wikis** (`enable_wiki`), and **ProGit Pages** (`enable_pages`).
  - When **Allow Downloads & Pull Requests** is disabled, `Read`, `View-Only`, and anonymous/public visitors cannot download ZIP archives, raw files, fork, or `git clone`/`git pull` (returning `403 Forbidden`), while `Write` collaborators, Repo Admins, Repo Owners, and Super Admins retain download/clone access; Pull Requests and Compare endpoints are disabled repository-wide (`403 Forbidden`), and related navigation/clone UI elements are hidden.
  - When Wikis or Pages are disabled, backend endpoints enforce `403 Forbidden` checks and navigation items are dynamically hidden.
### 2.3 Repository Search & Moderation
- **Global Search & Filtering**: Search repositories globally across owner usernames, repository names, descriptions, and default branches (`?q=`), and filter by `Public`, `Private`, `Archived`, or `Active` state without hitting a 100-repo list cap.
- **Administrative Git GC & Delete**: Run per-repository `git gc --prune=now` directly from the repository row, or click **Delete Repo** to immediately remove any repository from SQLite and purge the bare repository tree from disk.

### 2.4 System Diagnostics, Git Management Dashboard & Database Operations
- **Git Management Dashboard**: Displays Git CLI engine version, bare repository storage root accessibility, visibility & archive breakdown, total bare + wiki disk usage, top storage-consuming repositories, per-repository Git object-store inspection (`git count-objects -v`, branch/tag counts, loose vs packed objects), and administrative `git gc`, `git repack`, `git fsck`, `git prune`, `git update-server-info`, and global `gc_all` maintenance.
- **System Metrics**: Go runtime version, active goroutines, memory allocation, active sessions, and SSH uptime.
- **Checkpoint & Truncate WAL**: Flushes and truncates the SQLite write-ahead log (`PRAGMA wal_checkpoint(TRUNCATE)`), reclaiming storage.
- **Database VACUUM**: Defragments the database file and reclaims freed storage space.

### 2.5 Storage, DB Telemetry, Hot Archives, Live Restore & Scheduled Backups (`v3.8.0+`)
Located under **Platform &rarr; Storage, DB & Backups** in the Admin left sidebar, this unified disaster-recovery workbench (`internal/backup/`) provides:

![ProGit Admin Storage Breakdown, SQLite WAL Engine, Hot Archives and Scheduled Backups](../assets/images/progit-admin-storage-backups.jpg)

- **Subsystem Footprint Telemetry (`GET /api/v1/admin/storage`)**: Real-time breakdown across `Git Repositories`, `SQLite DB + WAL`, `Container Registry`, `Artifactory`, `Backup Archives`, and `Actions Cache & Logs`, plus SQLite journal mode, page count/size, and freelist diagnostics.
- **On-Demand Hot Snapshot Archives (`POST /api/v1/admin/backups`)**: Creates atomic, non-blocking `.tar.gz` archives using SQLite `VACUUM INTO` paired with an embedded `manifest.json` storing SHA-256 checksums. Admins can optionally toggle **Include Container Registry Images** and **Include Artifactory Packages**.
- **Archive Portability & Point-in-Time Live Restore**: Download any stored `.tar.gz` snapshot (`GET /api/v1/admin/backups/{name}/download`), upload external `.tar.gz` archives (`POST /api/v1/admin/backups/upload`), delete obsolete backups (`DELETE /api/v1/admin/backups/{name}`), or trigger a SHA-256-verified live restore (`POST /api/v1/admin/backups/{name}/restore`).
- **Scheduled Backups (`PUT /api/v1/admin/backups/schedule`)**: Autonomous background scheduler (`schedule.json`) supporting configurable run intervals, subsystem inclusion flags, and `keep_last` retention pruning so older scheduled archives are rotated automatically.

**Example — Trigger Hot Backup & Configure Daily Retention via API:**
```bash
# 1. Inspect storage & SQLite WAL status
curl -s http://localhost:3000/api/v1/admin/storage -H "Authorization: Bearer $ADMIN_TOKEN"

# 2. Create atomic .tar.gz hot archive including Registry & Artifactory
curl -s -X POST http://localhost:3000/api/v1/admin/backups \
  -H "Authorization: Bearer $ADMIN_TOKEN" -H "Content-Type: application/json" \
  -d '{"include_registry":true,"include_artifactory":true}'

# 3. Enable daily scheduled backups retaining the last 7 archives
curl -s -X PUT http://localhost:3000/api/v1/admin/backups/schedule \
  -H "Authorization: Bearer $ADMIN_TOKEN" -H "Content-Type: application/json" \
  -d '{"enabled":true,"interval_hours":24,"keep_last":7,"include_registry":true,"include_artifactory":true}'
```

---

## 3. Administrative REST API Endpoints

All admin endpoints require an active session or Personal Access Token from a user with `is_admin = true`:

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/health` | Public service health check (checks DB & repositories) |
| `GET` | `/api/ready` | Public service readiness probe (returns HTTP 200) |
| `GET` | `/api/v1/install/status` | Check installation lock status and server configuration |
| `POST` | `/api/v1/install` | Complete setup wizard and create Super Admin |
| `GET` | `/api/v1/admin/stats` | System telemetry, runtime metrics, and storage paths |
| `PUT` | `/api/v1/admin/config` | Update application name, domain, root URL, ports, global default branch, and creation limits |
| `GET` | `/api/v1/admin/users` | List or search users (`?q=`) across the system |
| `POST` | `/api/v1/admin/users` | Admin creates user account with optional `is_admin` / `can_download` flags |
| `PATCH` | `/api/v1/admin/users/{id}` | Update user (`is_admin`, `is_active`, `can_download`, creation limits) |
| `DELETE` | `/api/v1/admin/users/{id}` | Delete user account and all repositories |
| `GET` | `/api/v1/admin/repos` | Search or list repositories (`?q=`, `?visibility=`, `?limit=`) across the system |
| `DELETE` | `/api/v1/admin/repos/{id}` | Admin deletes any repository from database and disk |
| `GET` | `/api/v1/admin/git` | Git Management Dashboard summary, disk usage, and largest repositories |
| `GET` | `/api/v1/admin/git/repos/{id}` | Inspect bare repository Git internals (refs, pack files, loose objects) |
| `POST` | `/api/v1/admin/git/maintenance` | Execute Git maintenance (`gc`, `repack`, `prune`, `fsck`, `update_server_info`, `gc_all`) |
| `POST` | `/api/v1/admin/maintenance` | Run maintenance: `checkpoint_wal` or `vacuum` |
| `GET` | `/api/v1/admin/storage` | Live storage footprint across Git, SQLite, Registry, Artifactory, Actions & Backups |
| `POST` | `/api/v1/admin/backups` | Create an atomic `.tar.gz` hot backup archive (`VACUUM INTO` + `manifest.json`) |
| `POST` | `/api/v1/admin/backups/upload` | Upload an external `.tar.gz` backup archive |
| `PUT` | `/api/v1/admin/backups/schedule` | Configure autonomous scheduled backups and `keep_last` retention policy |
| `GET` | `/api/v1/admin/backups/{name}/download` | Download a stored backup `.tar.gz` archive |
| `DELETE` | `/api/v1/admin/backups/{name}` | Delete a stored backup archive |
| `POST` | `/api/v1/admin/backups/{name}/restore` | Execute SHA-256 verified point-in-time live restore from archive |
| `POST` | `/api/v1/admin/registry/gc` | Run mark-and-sweep garbage collection on Container Registry blobs |
| `POST` | `/api/v1/admin/packages/gc` | Run mark-and-sweep garbage collection on Artifactory blobs |

---

## 4. Configuring HTTPS & TLS

ProGit includes native, pure-Go HTTPS support with zero CGO dependencies.

### 4.1 Zero-Config Self-Signed HTTPS (Out-of-the-Box Default)
ProGit defaults to HTTPS with automatic ECDSA self-signed certificate generation:
```ini
[server]
PROTOCOL = https
DOMAIN = progit.local
ROOT_URL = https://progit.local/
HTTPS_PORT = 3443
HTTP_PORT = 3000
REDIRECT_OTHER_PORT = true
GENERATE_LOCAL_CERT = true
CERT_FILE = /data/config/https/cert.pem
KEY_FILE = /data/config/https/key.pem
HSTS_MAX_AGE = 31536000
```
When ProGit launches:
1. It automatically generates a secure ECDSA P-256 certificate with Subject Alternative Names (SANs) covering `progit.local`, `*.progit.local`, `localhost`, `*.localhost`, `127.0.0.1`, and `::1`.
2. It listens on port `3443` for HTTPS and starts an HTTP redirect server on port `3000`.
3. Health check requests to `/api/health` respond with `200 OK` on both ports without redirection delay.

### 4.2 Custom Corporate TLS Certificates
Place your certificate and private key in the persistent config directory:
```ini
[server]
PROTOCOL = https
DOMAIN = git.yourcompany.com
ROOT_URL = https://git.yourcompany.com/
HTTPS_PORT = 443
HTTP_PORT = 80
CERT_FILE = /data/config/https/cert.pem
KEY_FILE = /data/config/https/key.pem
REDIRECT_OTHER_PORT = true
HSTS_MAX_AGE = 31536000
```

### 4.3 Automated Let's Encrypt / ACME
For public domains with automated TLS certificate issuance and zero-downtime renewal:
```ini
[server]
PROTOCOL = https
DOMAIN = git.yourcompany.com
ROOT_URL = https://git.yourcompany.com/
HTTPS_PORT = 443
HTTP_PORT = 80
ENABLE_ACME = true
ACME_DOMAIN = git.yourcompany.com
ACME_EMAIL = devops@yourcompany.com
ACME_DIR = /data/config/https/acme
REDIRECT_OTHER_PORT = true
```
ProGit automatically responds to ACME challenges, issues certificates, and handles renewals.

---

## 5. OpenID Connect (OIDC) & OAuth2 Single Sign-On (SSO)

ProGit features built-in support for OpenID Connect (OIDC) and OAuth2 identity providers, allowing developers to authenticate using their corporate Google Workspace, GitHub, Microsoft 365, or Keycloak credentials with automated Just-In-Time (JIT) account provisioning.

### 5.1 Provider Presets & Configuration

ProGit supports built-in presets for major identity providers or standard OIDC auto-discovery via `/.well-known/openid-configuration`:

| Provider Preset | Parameter `PROVIDER` | Discovery / Auth Flow | Notes |
| :--- | :--- | :--- | :--- |
| **Google Workspace** | `google` | Auto-configured endpoints (`accounts.google.com`) | Ideal for corporate Google accounts |
| **GitHub** | `github` | OAuth2 (`github.com/login/oauth/authorize`) | Standard developer OAuth2 login |
| **Microsoft 365** | `microsoft` | Multi-tenant OIDC (`login.microsoftonline.com/common`) | Azure AD / Entra ID |
| **Keycloak / Okta / Generic** | `keycloak` or `generic` | Auto-discovery via `ISSUER_URL` (`/.well-known/openid-configuration`) | Self-hosted or enterprise IDP |

### 5.2 Configuration via `app.ini`

Add the `[oidc]` section to `/data/config/app.ini`:

```ini
[oidc]
ENABLED = true
PROVIDER = google
CLIENT_ID = your-client-id.apps.googleusercontent.com
CLIENT_SECRET = your-google-client-secret
DISPLAY_NAME = Google Workspace
ALLOWED_DOMAINS = yourcompany.com,subsidiary.com
AUTO_PROVISION = true
```

#### Generic OIDC / Keycloak Example:
```ini
[oidc]
ENABLED = true
PROVIDER = generic
CLIENT_ID = progit-client
CLIENT_SECRET = your-keycloak-secret
ISSUER_URL = https://idp.yourcompany.com/realms/master
DISPLAY_NAME = Corporate SSO
ALLOWED_DOMAINS = yourcompany.com
AUTO_PROVISION = true
```

### 5.3 Configuration via Environment Variables

For container and cloud deployments, configure OIDC via `PROGIT_OIDC_*` environment variables:

```bash
PROGIT_OIDC_ENABLED="true"
PROGIT_OIDC_PROVIDER="google"
PROGIT_OIDC_CLIENT_ID="your-client-id.apps.googleusercontent.com"
PROGIT_OIDC_CLIENT_SECRET="your-client-secret"
PROGIT_OIDC_DISPLAY_NAME="Google Workspace"
PROGIT_OIDC_ALLOWED_DOMAINS="yourcompany.com"
PROGIT_OIDC_AUTO_PROVISION="true"
```

> [!TIP]
> **Explicit Disable**: To temporarily disable OIDC without removing credentials from environment files, set `PROGIT_OIDC_ENABLED="false"`. The explicit disable flag takes precedence over configured client credentials.

### 5.4 Security & Domain Whitelisting

- **Domain Restriction**: Setting `ALLOWED_DOMAINS` strictly rejects authentication attempts from email addresses outside authorized domain suffixes (e.g., blocks personal `@gmail.com` when only `@yourcompany.com` is whitelisted).
- **Cryptographic State Protection**: Authentication requests generate a cryptographically random 32-byte CSRF token stored in a `SameSite=Lax`, `HttpOnly`, `Secure` cookie (`progit_oidc_state`). Mismatched or missing states are immediately rejected.
- **Fail-Safe Local Authentication**: Standard database credentials remain active alongside SSO, ensuring administrators can access the system even during third-party IDP outages.

---

## 6. Platform Feature Flags & Collaboration Security

### 6.1 Developer Direct Messaging Feature Flag (`ENABLE_MESSAGING`)
Administrators can enable or disable developer direct messaging globally across the instance:

**Configuration in `conf/app.ini`:**
```ini
[features]
ENABLE_MESSAGING = true   ; Set to false to disable messaging entirely
```

**Configuration via Environment Variables:**
```bash
PROGIT_ENABLE_MESSAGING="false"            # Disables messaging
# or
PROGIT_FEATURES_ENABLE_MESSAGING="false"
```

**Enforcement Behavior:**
- **Navigation & Polling**: The messages envelope icon is completely removed from the navbar header, unread polling is stopped, and "Messages" is hidden from user menus.
- **API Guarding**: All messaging endpoints (`POST /api/v1/messages`, `GET /api/v1/messages/inbox`, `GET /api/v1/messages/sent`, `GET /api/v1/developers`, etc.) return `403 Forbidden` with a descriptive error message.
- **Direct Navigation**: Visiting `/messages` renders a clean "Direct Messaging Disabled" informational screen.

### 6.2 Pull Request Permissions & Public Visibility
ProGit implements a granular, zero-trust permission model for pull requests on public repositories:
- **Public Browsing (Anonymous / Unauthenticated)**: Anyone can view pull requests, commit lists, diffs, and review comments on public repositories without logging in.
- **Restricted Creation**: Only authenticated (logged-in) users can create pull requests.
- **Restricted Merge Execution**: The **Merge** action and merge strategy selector (Create merge commit, Squash and merge, Rebase and merge) are strictly restricted to:
  1. Repository collaborators / members with write permissions, OR
  2. The author (requester) of the pull request.
- **API Defense**: Direct HTTP POST requests to `/api/v1/repos/{owner}/{repo}/pulls/{index}/merge` require a valid session (`401 Unauthorized` for anonymous requests) and verify that the user is either a repo collaborator or the PR author (`403 Forbidden` for other logged-in users).

### 6.3 Developer Toolbox & Server DNS Controls (`ENABLE_TOOLBOX`, `ENABLE_TOOLBOX_DNS`)
Administrators can independently toggle the entire Developer Toolbox or disable server-side DNS resolution in air-gapped environments:

**Configuration in `conf/app.ini`:**
```ini
[features]
ENABLE_TOOLBOX = true       ; Set to false to disable /toolbox completely
ENABLE_TOOLBOX_DNS = true   ; Set to false to disable GET /api/v1/toolbox/dns only
```

**Environment Variables:**
```bash
PROGIT_ENABLE_TOOLBOX="true"
PROGIT_ENABLE_TOOLBOX_DNS="true"
```

**Isolation & Security Controls:**
- **Browser-First Processing**: Password, UUID, Base64, Hash, JSON, XML, YAML, JWT, Cron, and Text Diff execute strictly in client memory.
- **Bounded DNS Resolution**: `GET /api/v1/toolbox/dns` requires authentication, restricts queries to `A`, `AAAA`, `CNAME`, `MX`, `TXT`, `NS`, `PTR`, or `ALL`, validates RFC hostnames/IPs, enforces a per-user/IP `30 req/min` rate limit, bounds concurrent server lookups with an `8`-slot semaphore, and cancels resolvers after `3s`.
- **Reserved Route Namespace**: `toolbox` is reserved alongside system account names (`explore`, `admin`, `settings`, `messages`, etc.) to prevent owner/route collisions.

### 6.4 Container Registry, Artifactory & ProGit Forms Toggles (`ENABLE_REGISTRY`, `ENABLE_ARTIFACTORY`, `ENABLE_FORMS`)
Both the built-in OCI Container Registry (`/v2/`), the Native Artifactory (`/api/v1/packages/...`), and **ProGit Forms** (`/forms`, `/f/...`) can be independently enabled or disabled during **initial installation** (`/install`), via **`conf/app.ini`**, via **environment variables**, or live inside **Admin &rarr; Configuration**.

**Configuration in `conf/app.ini`:**
```ini
[features]
ENABLE_REGISTRY = true      ; Enables /v2/ OCI Container Registry & /registry UI
ENABLE_ARTIFACTORY = true   ; Enables /api/v1/packages/* Artifactory & /packages UI
ENABLE_FORMS = true         ; Enables ProGit Forms designer, /f/* submissions & Data View
```

**Environment Variables:**
```bash
PROGIT_ENABLE_REGISTRY="true"
PROGIT_ENABLE_ARTIFACTORY="true"
PROGIT_ENABLE_FORMS="true"
```

**Enforcement Behavior:**
- **Feature Discovery (`GET /api/v1/features`)**: Publishes live capability flags (`registry_enabled`, `artifactory_enabled`, `forms_enabled`) consumed by the web UI navigation (`Navbar`, `RepoNav`) to dynamically hide disabled subsystems.
- **API & Protocol Gating**: When disabled, `/api/v1/registry/*`, `/api/v1/admin/registry/gc`, `/v2/*`, `/api/v1/packages/*`, `/api/v1/artifacts/*`, `/api/v1/admin/packages/gc`, and `/api/v1/forms*` are cleanly blocked rather than exposing orphaned storage or routes.

---

## 7. Administrative REST API Reference

ProGit exposes a comprehensive set of administrative REST endpoints under `/api/v1/admin/*` and `/api/enterprise/*`.

### 7.1 Authentication & Authorization
All administrative endpoints require **Super Administrator privileges** (`is_admin = true`).
Pass an admin-scoped Personal Access Token via header:
```http
Authorization: Bearer <admin_token>
```
Or authenticate via the browser session cookie (`progit_session`). Unauthenticated requests receive `401 Unauthorized`; non-admin users receive `403 Forbidden: Administrator privileges required`.

---

### 7.2 Administrative Endpoint Directory

| Method | Endpoint | Description | Scope / Edition |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/admin/stats` | System telemetry, runtime metrics, and memory statistics | Open Source & Enterprise |
| `GET` | `/api/v1/admin/users` | List or search users (`?q=`) across the system | Open Source & Enterprise |
| `POST` | `/api/v1/admin/users` | Create a new user with role, `can_download`, and creation limits | Open Source & Enterprise |
| `PATCH` | `/api/v1/admin/users/{id}` | Update admin status, active state, `can_download`, or creation limits | Open Source & Enterprise |
| `DELETE` | `/api/v1/admin/users/{id}` | Permanently delete user and delete repository files | Open Source & Enterprise |
| `GET` | `/api/v1/admin/repos` | Search or list repositories (`?q=`, `?visibility=`) across the entire instance | Open Source & Enterprise |
| `DELETE` | `/api/v1/admin/repos/{id}` | Permanently delete any repository and disk storage | Open Source & Enterprise |
| `GET` | `/api/v1/admin/git` | Git engine telemetry, disk usage, and largest repositories | Open Source & Enterprise |
| `GET` | `/api/v1/admin/git/repos/{id}` | Inspect bare repository Git object store & ref counts | Open Source & Enterprise |
| `POST` | `/api/v1/admin/git/maintenance` | Run Git maintenance (`gc`, `repack`, `fsck`, `prune`, `gc_all`) | Open Source & Enterprise |
| `POST` | `/api/v1/admin/maintenance` | Execute database WAL checkpoint or VACUUM | Open Source & Enterprise |
| `GET` | `/api/v1/admin/storage` | Inspect subsystem storage, DB WAL stats, backups & schedule | Open Source & Enterprise |
| `POST` | `/api/v1/admin/backups` | Create hot `.tar.gz` archive (`VACUUM INTO` + `manifest.json`) | Open Source & Enterprise |
| `POST` | `/api/v1/admin/backups/upload` | Import external `.tar.gz` backup archive | Open Source & Enterprise |
| `PUT` | `/api/v1/admin/backups/schedule` | Update autonomous backup schedule & `keep_last` policy | Open Source & Enterprise |
| `GET` | `/api/v1/admin/backups/{name}/download` | Download `.tar.gz` backup snapshot | Open Source & Enterprise |
| `DELETE` | `/api/v1/admin/backups/{name}` | Delete stored `.tar.gz` backup snapshot | Open Source & Enterprise |
| `POST` | `/api/v1/admin/backups/{name}/restore` | SHA-256 verified live point-in-time restore | Open Source & Enterprise |
| `POST` | `/api/v1/admin/registry/gc` | Trigger OCI Container Registry blob GC | Open Source & Enterprise |
| `POST` | `/api/v1/admin/packages/gc` | Trigger Artifactory SHA-256 blob GC | Open Source & Enterprise |
| `PUT` | `/api/v1/admin/config` | Update server configuration, feature toggles, and global creation limits | Open Source & Enterprise |
| `GET` | `/api/enterprise/cluster` | Inspect multi-node cluster topology and status | Enterprise Edition |
| `GET` | `/api/enterprise/license` | Query active cryptographic license status & seats | Enterprise Edition |
| `POST` | `/api/enterprise/license` | Activate / update enterprise license payload | Enterprise Edition |
| `GET` | `/api/enterprise/audit-logs` | Query SIEM security compliance audit events | Enterprise Edition |

---

### 7.3 Detailed API Documentation & `curl` Examples

#### 1. System Telemetry & Statistics
```bash
curl -X GET "https://git.company.com/api/v1/admin/stats" \
  -H "Authorization: Bearer <ADMIN_TOKEN>"
```
**Response (200 OK):**
```json
{
  "users_count": 25,
  "repositories_count": 48,
  "uptime": "2d14h30m",
  "database_path": "./data/progit.db",
  "repositories_path": "./data/repositories",
  "ssh_enabled": true,
  "ssh_port": 2222,
  "domain": "git.company.com",
  "http_port": 3000,
  "https_port": 3443,
  "protocol": "https",
  "is_https": true,
  "enable_acme": false,
  "generate_local_cert": true,
  "root_url": "https://git.company.com/",
  "app_name": "ProGit",
  "go_version": "go1.24.0",
  "num_goroutines": 35,
  "memory_alloc_mb": 14.8,
  "memory_sys_mb": 38.2,
  "active_sessions_count": 5,
  "install_locked": true,
  "default_repo_max_creation_limit": -1,
  "default_org_max_creation_limit": -1
}
```

#### 2. User Management APIs

**List or Search Users:**
```bash
curl -X GET "https://git.company.com/api/v1/admin/users?q=alice&limit=50&offset=0" \
  -H "Authorization: Bearer <ADMIN_TOKEN>"
```

**Create User:**
```bash
curl -X POST "https://git.company.com/api/v1/admin/users" \
  -H "Authorization: Bearer <ADMIN_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{
    "username": "developer1",
    "email": "dev1@company.com",
    "password": "SecurePassword123!",
    "full_name": "Developer One",
    "is_admin": false,
    "can_download": true,
    "max_repo_creation": 10,
    "max_org_creation": 2
  }'
```

**Update User Privileges, Download Permission & Limits:**
```bash
curl -X PATCH "https://git.company.com/api/v1/admin/users/4" \
  -H "Authorization: Bearer <ADMIN_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{
    "is_admin": false,
    "is_active": true,
    "can_download": false,
    "max_repo_creation": 25,
    "max_org_creation": 5
  }'
```

**Delete User:**
```bash
curl -X DELETE "https://git.company.com/api/v1/admin/users/4" \
  -H "Authorization: Bearer <ADMIN_TOKEN>"
```

#### 3. Repository Administration APIs

**List All Repositories:**
```bash
curl -X GET "https://git.company.com/api/v1/admin/repos?limit=100" \
  -H "Authorization: Bearer <ADMIN_TOKEN>"
```

**Delete Repository:**
```bash
curl -X DELETE "https://git.company.com/api/v1/admin/repos/12" \
  -H "Authorization: Bearer <ADMIN_TOKEN>"
```

#### 4. System Maintenance API

**Execute SQLite WAL Checkpoint:**
```bash
curl -X POST "https://git.company.com/api/v1/admin/maintenance" \
  -H "Authorization: Bearer <ADMIN_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"operation": "checkpoint_wal"}'
```

**Execute Database VACUUM:**
```bash
curl -X POST "https://git.company.com/api/v1/admin/maintenance" \
  -H "Authorization: Bearer <ADMIN_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"operation": "vacuum"}'
```

#### 5. Dynamic Configuration & Global Creation Limits API

**Update Server Config & Global Quotas:**
```bash
curl -X PUT "https://git.company.com/api/v1/admin/config" \
  -H "Authorization: Bearer <ADMIN_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{
    "app_name": "ProGit Production",
    "domain": "git.company.com",
    "root_url": "https://git.company.com/",
    "ssh_port": 2222,
    "http_port": 3000,
    "default_branch": "main",
    "default_repo_max_creation_limit": 5,
    "default_org_max_creation_limit": 2
  }'
```

You can also set the global initial branch in `conf/app.ini` (`[repository] DEFAULT_BRANCH = main`) or via the `PROGIT_DEFAULT_BRANCH` environment variable, or edit it in **Admin > Configuration > Edit Configuration**.

#### 6. Enterprise Endpoints (Enterprise Edition)

**Activate Signed Enterprise License:**
```bash
curl -X POST "https://git.company.com/api/enterprise/license" \
  -H "Authorization: Bearer <ADMIN_TOKEN>" \
  -H "Content-Type: text/plain" \
  --data-binary @/path/to/enterprise.lic
```

**Export SIEM Audit Logs:**
```bash
curl -X GET "https://git.company.com/api/enterprise/audit-logs?limit=250" \
  -H "Authorization: Bearer <ADMIN_TOKEN>"
```

