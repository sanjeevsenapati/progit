# ProGit User Guide

Welcome to **ProGit** — a modern, lightweight, self-hosted Git collaboration platform with full HTTPS encryption, zero-reload SPA performance, and built-in SSH.

Official Documentation Portal: [https://progit.co.in](https://progit.co.in)

---

## 1. Getting Started

### 1.1 Local Domain & Installation
1. Add `progit.local` to your client machine's `/etc/hosts`:
   ```bash
   echo "127.0.0.1 progit.local" | sudo tee -a /etc/hosts
   ```
2. If this is a fresh instance, navigate to `https://progit.local` (or `https://progit.local:3443`).
3. Configure application parameters and specify the **Super Administrator** username, email, and password.
4. Once completed, the Super Admin account is initialized with full management privileges and access to the **Administration Panel** (`/admin`).
5. Subsequent users can register at `/register` or be created directly by an administrator.

### 1.2 Accessing the Dashboard & Fast SPA Navigation
ProGit is built as a zero-page reload single-page application (SPA):
- Clicking any link, tab, branch, or repository navigates **instantly without full page flushes**.
- Dashboard telemetry and repository details are cached in memory for sub-millisecond tab switching.
- User authentication is persisted in `localStorage` eliminating flash-of-loading screens on page refreshes.

### 1.3 Logging In & Single Sign-On (SSO)
ProGit supports both standard local database authentication and enterprise Single Sign-On:
- **Local Login**: Enter your registered username and password to log in directly.
- **Single Sign-On (OIDC)**: If your administrator has enabled SSO, a branded login button appears on the sign-in page (e.g., **Sign in with Google Workspace**, **Sign in with GitHub**, **Sign in with Microsoft**, or **Sign in with SSO**).
- **Just-In-Time (JIT) Provisioning**: When signing in via corporate SSO for the first time, ProGit automatically creates your developer profile, maps your corporate email address, and logs you into the dashboard instantly without manual admin intervention.
- **Domain Restriction**: If domain filtering is enabled, only users with email addresses matching your organization's allowed domains can log in. Attempting to log in with an unauthorized email will present an immediate security alert.
- **Fail-Safe Access**: Administrators can always use standard credentials to log in even if third-party SSO providers experience temporary upstream downtime.

![ProGit Single Sign-On and Local Login Screen](../assets/images/progit-login-oidc.jpg)

---

## 2. Managing Repositories

### 2.1 Creating a Repository
1. Click the **+** (Create) icon in the top navigation or click **New Repository**.
2. Select the repository owner (yourself or an organization).
3. Provide a repository name and optional description.
4. Choose visibility: **Public** (open to anyone) or **Private** (restricted to collaborators).
5. Optionally select **Initialize with README**.
6. Click **Create Repository**.

### 2.2 Cloning & Downloading a Repository
From the repository **Code** popover, the **Tags** page, or the Git CLI Quick Reference card, download an archive or copy the clone URL:

- **Download ZIP Archive**:
  - Open the green **Code** dropdown on the repository home page and click **Download ZIP (<branch>)**, or click **Download ZIP** next to any release tag on the **Tags** page.
  - Note: Download ZIP, Raw file downloads, Fork, and Git `clone`/`pull` are hidden and blocked (`403 Forbidden`) if your user account is download-restricted by an administrator, if your repository/team role is `view_only`, or if the repository has **Allow Downloads (ZIP / Clone) & Pull Requests** disabled for non-write users.

- **Smart HTTP / HTTPS**:
  ```bash
  # Standard HTTPS clone with custom port:
  git clone https://progit.local:3443/<username>/<reponame>.git

  # If using the self-signed TLS certificate without installing root CA:
  git -c http.sslVerify=false clone https://progit.local:3443/<username>/<reponame>.git
  ```
  Authenticate with your ProGit username and password, or a Personal Access Token.
  > [!TIP]
  > You can download the ProGit Root CA certificate directly from the Clone dropdown in the web UI (`Download Root CA`) to trust it system-wide.

- **Native SSH**:
  ```bash
  git clone ssh://git@progit.local:2222/<username>/<reponame>.git
  ```
  Ensure your public SSH key is uploaded to your ProGit user settings. Connecting to `ssh -p 2222 git@progit.local` prints an interactive GitHub-style welcome banner:
  ```text
  Hi <username>! You've successfully authenticated over SSH on ProGit, but interactive shell access is disabled.
  ```

### 2.3 Recently Pushed Branches & Quick PR Creation
When pushing a new branch via the command line, ProGit automatically:
1. Prints the direct Pull Request creation URL in the Git terminal output (`remote: Create a pull request for 'branch': https://progit.local:3443/owner/repo/pulls/new`).
2. Displays a sticky **"Recently pushed branches"** banner on the repository homepage with a 1-click **[Compare & pull request]** button.

### 2.3 Pushing Commits
```bash
cd <reponame>
echo "Hello ProGit" > test.txt
git add test.txt
git commit -m "First commit"
git push origin main
```

### 2.4 Repository Search & Exploration
ProGit features a global, real-time repository search engine:
- **Navbar Instant Search**: Click the search input in the top navigation bar or press `/` on your keyboard from anywhere to immediately focus the search field.
- **Live Autocomplete Dropdown**: As you type, matching repositories appear with owner badges, repository name, star counts, private locks, and descriptions.
- **Keyboard Navigation**:
  - `ArrowDown` / `ArrowUp`: Navigate through autocomplete suggestions.
  - `Enter`: Navigate directly to the highlighted repository, or perform a full explore search for the typed query.
  - `Escape`: Dismiss the search dropdown.
- **Explore Page Search (`/explore?q=...`)**: Full search results page with deep URL synchronization, allowing users to bookmark or share search queries.
- **Access Control & Privacy**: Repository search strictly adheres to security boundaries. Public repositories are discoverable by everyone. Private repositories only appear in search results for their authenticated owners, collaborators, and organization members. Stranger and unauthenticated queries never leak the existence of private repositories.

![ProGit Explore & Repository Catalog](../assets/images/progit-explore.jpg)

### 2.5 Forking a Repository
1. Click the **Fork** button in the top right of any repository header.
2. Select the destination owner (your personal account or an organization you administer).
3. If forking into the same account, customize the fork name (pre-filled with `<repo>-fork`).
4. Click **Create fork**. ProGit creates a complete Git mirror clone preserving all branches, commits, tags, and history.

![ProGit Themed Repository Fork Modal and Destination Selector](../assets/images/repo-fork-dialog.jpg)

---

## 3. Code Browsing & Explorer Layout

ProGit features a GitHub-style two-column file explorer interface:
- **Collapsible File Explorer Sidebar**: Browse the full folder and file tree directly alongside the file content without losing context.
  - Quick keyboard search: Press `t` from anywhere in the file view to jump to the "Go to file" filter.
  - Branch switching within the explorer: Quickly switch branches while keeping your position in the tree.
  - Dedicated `+` button to create a new file in the active directory.
- **Syntax Highlighting & Auto-Theme**: Code highlighting automatically matches the global light or dark theme with zero user configuration required.
- **Clickable Line Anchors & Permalinks**: Click any line number in the code viewer to jump to that line and automatically copy the permalink (`#L42`) to your clipboard.
- **Git Blame View**: Switch between **Code** and **Blame** tabs to inspect line-by-line history, including commit author, short SHA, commit summary, and relative date.

![ProGit Repository View and Code Browser](../assets/images/repo-code-browser.jpg)

### 3.1 Online File Creation and Colorful Syntax Highlighting Editor
ProGit features a responsive, full-featured web code editor with live syntax highlighting:
- **Live Colorful Syntax Highlighting**: Real-time Prism-powered syntax highlighting renders as you type with vibrant token palettes (keywords in purple, strings in green, functions in blue, numbers/booleans in orange, tags/properties in coral, and comments in italic gray).
- **Synchronized Typography & Line Numbers**: Pixel-perfect alignment between code line numbers, transparent interactive editing textarea, and syntax underlay.
- **Language Auto-Detection & Override**: The editor automatically detects languages from file extensions (Go, Python, TypeScript, JavaScript, Rust, C, C++, Java, Bash/Shell, SQL, JSON, YAML, HTML, CSS, Markdown, Dockerfile, INI/Config). You can also manually switch syntax highlighters using the **Language** dropdown.
- **Syntax Highlighting Toggle**: Quickly switch between live colorful syntax highlighting and plain text mode with the 1-click **Syntax: Colorful / Plain** toggle.
- **Indentation Controls**: Toggle between 2 spaces and 4 spaces indentation on the fly, with automated Tab key capture.
- **Prettier Code Formatting**: 1-click **Format with Prettier** button standardizes indentation, brackets, JSON syntax, and spacing.
- **Real-Time Coordinates**: Status footer reports live cursor coordinates (`Ln X, Col Y`), total line count, character count, file size, encoding (UTF-8), and auto light/dark theme adaptation.
- **Create New File**: Click **Add file > Create new file** or click the `+` icon in the explorer sidebar. You can type nested paths (e.g. `src/utils/math.js`) and ProGit will automatically create the required directories.
- **Edit Existing File**: In the file view (`FileView`), click the **Edit** (pencil) button. This opens the online editor with the same explorer sidebar, auto-theme matching, line numbers, and a **Preview** tab for Markdown files.

![ProGit Online Code Editor with Live Syntax Highlighting and Prettier](../assets/images/repo-online-editor.jpg)

### 3.2 Uploading Files and Directories
- Click **Add file > Upload files** from any repository code view.
- **Drag & Drop**: Drag one or more files directly into the upload dropzone.
- **Choose Files**: Click **choose files** to pick multiple files.
- **Upload Directory**: Click **upload a directory** to select an entire folder structure. ProGit preserves relative subdirectories (e.g., `assets/images/logo.svg`).
- Review the staged file list, enter a commit message, select the target branch, and click **Commit changes**. All uploaded files are committed in a single atomic Git commit.

![ProGit Drag and Drop File and Directory Upload Dropzone](../assets/images/repo-file-upload.jpg)

### 3.3 Online File Deletion
- In the file view, click the **Delete** (trash) button.
- Enter a commit message in the confirmation modal and click **Delete file**. The file will be removed from the target branch with an online commit.

---

## 4. Collaboration: Issues & Pull Requests

### 4.1 Issues
1. Navigate to the **Issues** tab.
2. Click **New Issue** to report bugs or track feature ideas.
3. Add comments, assign team members, and track status.

![ProGit Issue Tracker with Filter and Assignee Dropdown](../assets/images/repo-issue-tracker.jpg)

### 4.2 Pull Requests & Merges
- **Public Visibility Without Login**: Pull requests on public repositories are accessible to the public without requiring a login, allowing open-source communities and external developers to browse code reviews, compare diffs, and inspect review comments.
- **Role-Based Merge & Review Security**: The **Merge pull request** button, merge strategy dropdown (Create merge commit, Squash and merge, Rebase and merge), and review changes panel are strictly protected. They are displayed and operable **only** for authenticated users who are:
  1. Repository collaborators / members with write permissions, OR
  2. The original author (requester) of the pull request.
- **Unauthenticated Visitor Experience**: Anonymous visitors browsing a pull request see the complete conversation and diffs, accompanied by an informational banner: `"Pull requests are open for public viewing. Sign in to merge or review this pull request"`.
- **Third-Party Logged-In User Experience**: Authenticated users who are not repository collaborators and not the pull request author see a clear notice: `"Merge options are restricted to repository members and the pull request author"`. Direct API merge attempts from unauthorized users are rejected with `403 Forbidden`.
- **New Pull Request Gating**: The **New pull request** button is visible exclusively to logged-in users. Anonymous visitors see a prompt to log in before creating a pull request.
- **Split Diff vs. Unified Diff**: Use the mode toggle on the review bar to switch between side-by-side **Split Diff** and classic **Unified Diff**.
- **Changed Files Sidebar**: Sticky file list on the left displays all changed files with additions and deletions counts; click any file to jump directly to its diff.
- **Line-by-Line Review**: Logged-in users can click the `+` icon on any line to leave an inline review comment.
- **Auto-Closing Issues**: Referencing issues in PR descriptions or commit messages using `Fixes #X`, `Closes #X`, or `Resolves #X` automatically closes the referenced issues when the PR is merged.
- **Post-Merge Branch Deletion**: Once merged, a 1-click **Delete branch** button is displayed to immediately delete the head branch and keep the repository clean.

![ProGit Pull Request Review, Branch Status and Native Git Merge](../assets/images/repo-pull-request.jpg)

---

## 5. Repository Settings & Branch Protection

![ProGit Branch Management, Default Branch Protection and Tracking](../assets/images/repo-branch-management.jpg)

### 5.1 Default Branch Settings
Repository owners and administrators can customize a repository's default branch at any stage:
- **During Creation (`/new`)**: Specify an optional **Default Branch** (pre-filled from the server's global default branch configured by the administrator, e.g., `main`, `master`, or `trunk`).
- **General Settings (`Settings > General Settings`)**: Switch the **Default Branch** from the dropdown (or edit it on empty repositories before the first push) and click **Save Settings**. ProGit atomically updates both the database metadata and the bare repository's Git `HEAD` symbolic ref.
- **Branches Page (`Branches`)**: Click **Set default** on any non-default branch to promote it immediately; once switched away from an older default branch (such as `master` or `main`), that legacy branch can also be deleted safely.

### 5.2 Branch Protection Rules
Protect important branches like `main` or release branches:
1. Navigate to **Settings > Branch Protection Rules**.
2. Enter the target branch name (e.g., `main`).
3. Configure enforcement rules:
   - **Require pull request before merging**: Blocks direct online commits and non-PR pushes to the branch.
   - **Prevent force pushes**: Blocks destructive force-pushes (`git push --force`) and branch deletion.
4. Click **Save Protection Rule**.

### 5.3 Access Controls & Collaborators
- **Combined Repository Feature Toggle (`Allow Downloads & Pull Requests`)**: Under **Settings > Features**, repository owners and admins can disable **Allow Downloads (ZIP / Clone) & Pull Requests** with a single switch. When disabled:
  - `Write` collaborators, Repo Admins, Repo Owners, and Super Admins retain ZIP download, Git clone/pull, Raw file, and Fork access.
  - `Read`, `View-Only`, and anonymous/public visitors can still browse code in the Web UI, while Download ZIP, Git clone/pull, Raw, `Copy`, and Fork are hidden/blocked (`403 Forbidden`).
  - Pull Requests and branch comparison are disabled repository-wide (`Pull Requests` tab hidden; API returns `403 Forbidden`).
- Grant users `view_only`, `read`, `write`, or `admin` permissions to match their workflow.

---

## 6. Organizations & Team Management

### 6.1 Organization Profile & Editing
- Organizations are accessible directly via `/org/:orgname` or `/:orgname` (e.g. `https://progit.local:3443/acme`).
- Organization owners can update display names, descriptions, locations, and website URLs either via the inline **Edit Organization** modal or the **Settings** tab.
- Quick navigation: Access all your organizations from the top-right user menu under **Your Organizations**.

---

## 7. Account Settings & Authentication

- **SSH Keys**: Go to **Settings > SSH Keys** to register your public key (`id_ed25519.pub`).
- **Personal Access Tokens (PAT)**: Go to **Settings > Access Tokens** to generate tokens for CLI or CI/CD pipelines.
- **Theme Preferences**: Toggle between Dark Mode and Light Mode using the sun/moon icon in the navigation bar.

---

## 6. Project Wiki Documentation

Each ProGit repository includes a built-in, Git-backed wiki for architecture documents, guides, walkthroughs, and roadmaps.

![ProGit Git-Backed Wiki Engine and Offline Clone URI](../assets/images/repo-wiki-engine.jpg)

### 6.1 First-Time Wiki Experience (GitHub-Style Onboarding)
When navigating to the **Wiki** tab for a repository that does not yet have any wiki content:
- **Clean Empty State**: ProGit does not automatically generate unneeded files or phantom commits. Instead, users are greeted with a welcoming, GitHub-style onboarding screen:
  - Feature highlights explaining documentation versioning, Markdown support, and offline Git cloning.
  - An informational notice for read-only visitors indicating the wiki has not yet been initialized.
  - A prominent **"Create the first page"** button for repository collaborators with write permissions.
- **One-Click Page Initialization**:
  - Clicking **"Create the first page"** immediately opens the full-featured wiki editor pre-populated with title `"Home"`, slug `"Home"`, and a structured starter template.
  - Saving creates the initial Git commit (`Initial wiki page Home`) authored by the logged-in user and smoothly transitions into the two-column wiki interface.

### 6.2 Browsing & Editing Pages
- Click the **Wiki** tab in the repository header.
- The sidebar lists all pages in the wiki, with instant search filtering.
- Click **New Wiki Page** to draft additional pages with a custom title, slug, and markdown body.
- Use the **Write / Preview** editor tabs with syntax-highlighted markdown to verify formatting before committing.
- Click **History** on any page to view previous revisions, commit hashes, timestamps, and author details.
- Collaborative editing is tracked natively in Git with full commit logs.

### 6.3 Enabling / Disabling Wikis (Repository Settings)
Repository administrators can toggle the Wiki feature on or off according to project needs:
1. Navigate to repository **Settings > Features**.
2. Locate the **Wikis** feature card.
3. Toggle the switch to **Disabled** or **Enabled** and click **Save Changes**.
4. **Behavior when Disabled**:
   - The **Wiki** tab is hidden from repository navigation.
   - Wiki clone URLs (`.wiki.git`) are removed from repository clone dropdowns.
   - All backend wiki API endpoints strictly enforce permissions and return `403 Forbidden` (`Wikis are disabled for this repository`).
   - Re-enabling the wiki at any time immediately restores access to all previously created pages and revision history without data loss.

### 6.4 Offline Editing via Git CLI
The wiki is backed by an independent bare Git repository:
```bash
git clone https://localhost:3443/<owner>/<repo>.wiki.git
# Or via SSH:
git clone ssh://git@progit.local:2222/<owner>/<repo>.wiki.git

cd <repo>.wiki
echo "# Architecture" > Architecture.md
git add Architecture.md
git commit -m "Add architecture guide"
git push origin main
```
Changes pushed over HTTPS or SSH are instantly indexed and reflected in the ProGit Web UI.

---

## 7. ProGit Pages (GitHub Pages Hosting)

ProGit Pages lets you host static websites, portfolios, or documentation directly from any Git branch.

![ProGit Pages Static Site Hosting and Branch Configuration](../assets/images/repo-pages-hosting.jpg)

### 7.1 Enabling ProGit Pages (Owner / Repository Admin Only)
1. Go to repository **Settings** (or the **Pages** tab — only visible for configuration to the repository owner and administrators).
2. Check **Enable ProGit Pages**.
3. Select the **Source Branch** (e.g. `gh-pages` or `main`).
4. Select the **Source Folder** (`/` root or `/docs`).
5. Click **Save Pages Configuration**.

### 7.2 Accessing Your Site
Once enabled, the live ProGit Pages URL is displayed to all visitors on the repository **Code** page (and via the **Pages** navigation link) without exposing configuration controls:
```
http://localhost:3000/pages/<owner>/<repo>/
```
- **Serving Cascade**: ProGit Pages looks for `index.html`. If not found, it automatically falls back to `index.md` or `README.md`, rendering clean styled HTML.
- **Static Assets**: Supported formats include `.css`, `.js`, `.png`, `.jpg`, `.svg`, `.json`, `.woff2`, etc.
- **Custom 404 Pages**: If a page is not found, ProGit serves `404.html` if present in the source folder.
- **Security**: For private repositories, pages are protected and require active session credentials.

---

## 8. Security & Collaborator Permissions

ProGit strictly enforces access control boundaries across all online write operations (file editing, file creation, file deletion, and file/folder uploading):

### 8.1 Write Access Rules
- **Authentication**: All online write operations strictly require an active authenticated user session or valid Bearer PAT. Unauthenticated requests return `HTTP 401 Unauthorized`.
- **Authorization**: Write operations are permitted only if:
  1. The user is a **Site Administrator** (`is_admin = true`).
  2. The user is the **Repository Owner**.
  3. The user is an **Explicit Collaborator** with `write` or `admin` permission mode.
  4. The user is an **Organization Owner/Admin** or a member of an authorized team for an organization-owned repository.
- **Unauthorized Protection**: Unauthorized users receive `HTTP 403 Forbidden` from the API, and the Web UI automatically hides the "Add file", "Edit", and "Delete" buttons, while direct navigation displays a warning and disables the commit buttons.

### 8.2 Managing Collaborators
1. In your repository, click **Settings**.
2. Scroll to the **Collaborators & Edit Permissions** section.
3. Enter the collaborator's username and select their permission level:
   - `view_only`: Web UI browsing only — can view code, commits, and issues in browser, but cannot Download ZIP, `git clone`/`git pull`, view Raw, download release assets, or fork.
   - `read`: Read-only access to browse code and clone/download repositories (when allowed by repository settings).
   - `write`: Can edit, create, delete, upload files, push code, download/clone, and open/manage issues and PRs.
   - `admin`: Full administrative control over the repository including settings and collaborator management.
4. Click **Add Collaborator**.
5. To revoke access, click the **Remove** button next to any collaborator in the list.

---

## 9. Organizations & Teams

Like GitHub, ProGit allows users to create Organizations to manage shared repositories, access permissions, and developer teams.

![ProGit Organization Profile, Team Roles and Repositories](../assets/images/org-profile-teams.jpg)

### 9.1 Creating an Organization
1. Click the **+** (Create) menu in the navigation bar and select **New Organization** (or visit `/org/new`).
2. Enter a unique organization handle (e.g. `acme-corp`), full name, and description.
3. Click **Create Organization**. The creator is automatically assigned the `owner` role.

### 9.2 Managing Organization Members & Teams
- Navigate to `/org/<orgname>` to view the organization profile.
- **Repositories Tab**: View all repositories owned by the organization or create a new one directly.
- **Members Tab**: Invite existing users by username and assign them roles (`owner`, `admin`, or `member`).
- **Teams Tab**: Create developer teams (e.g. `Frontend Engineers`, `DevOps`, `External Auditors`) and assign team-wide default permissions (`view_only`, `read`, `write`, `admin`).
- **Organization Repositories**: When creating a new repository (`/new`), choose the organization as the owner in the dropdown. Git clone/push URLs automatically reflect the organization namespace:
  ```bash
  git clone http://localhost:3000/acme-corp/service-backend.git
  ```

---

## 10. Projects & Kanban Boards

ProGit features interactive Kanban project boards for repositories to organize sprint tasks, roadmap epics, and repository issues.

![ProGit Kanban Project Board with Columns and Sprint Tasks](../assets/images/repo-project-board.jpg)

### 10.1 Creating a Project Board
1. In your repository header, click the **Projects** tab.
2. Click **New Project**.
3. Enter a title (e.g. `Q1 Sprint Roadmap`) and optional description.
4. Click **Create Project**. ProGit automatically provisions the board with default columns:
   - **To do**
   - **In progress**
   - **Done**

### 10.2 Kanban Board Workflows
- **Add Custom Columns**: Click **Add column** to insert custom stages (e.g., `In Review`, `QA Testing`).
- **Add Task Cards**: Click the **+** button on any column to create a card. You can create standalone Markdown notes or link directly to open repository issues.
- **Drag & Drop**: Easily drag task cards between columns as work progresses, or use the card position controls.
- **Automated Progress Tracking**: The project board automatically tracks completed tasks (`Done` column) against total cards, displaying real-time completion percentage bars.
- **Close & Reopen**: Mark projects as closed when completed, or reopen them anytime.

---

## 11. Developer Direct Messaging & Collaboration

ProGit includes a secure, privacy-preserving messaging portal allowing developers to collaborate directly without external tooling:

![ProGit Direct Developer Messages and Consent Workflow](../assets/images/progit-developer-messaging.jpg)

### 11.1 Recipient Discovery & Anti-Enumeration Protection
To safeguard user privacy and prevent account harvesting or credential scraping:
- **No Account Dumps**: ProGit strictly disallows bulk account listing. User directories are never enumerated in dropdowns.
- **Dynamic Search**: When composing a message, enter a username or numeric User ID. The system dynamically matches active developers and displays a search dropdown.
- **Account Verification**: If a developer account exists, their profile chip and user ID are shown for selection. If no match is found, an explicit `"User does not exist"` alert is presented.
- **Privacy Enforcement**: Unauthenticated requests to developer search endpoints are rejected (`401 Unauthorized`), and queries without search criteria return empty lists.

### 11.2 Message Request & Acceptance Workflow
Direct messages between developers require mutual consent to prevent unsolicited spam and harassment:
1. **Initial Message Request**: When Developer A sends an initial message to Developer B, it enters the **Pending Request** state (`status = 'pending'`).
2. **Review & Consent**: Developer B receives an action banner in their Inbox:
   - **Accept Request**: Confirms the conversation (`status = 'accepted'`), unlocks the **Reply** button, and enables bidirectional messaging.
   - **Decline Request**: Rejects the conversation (`status = 'rejected'`). Developer A is automatically sent a notification that their message request was declined, and further messages from Developer A to Developer B are strictly blocked (`403 Forbidden`).
3. **Status Badges**: Conversations clearly display their state:
   - `Request Pending` (Amber) - Awaiting receiver review.
   - `Accepted` (Emerald) - Mutual conversation active; replies allowed.
   - `Declined` (Red) - Request declined; replies blocked.
4. **Threaded Replies**: Once accepted, either party can reply with automated subject quoting (`Re: ...`).
5. **Inbox & Sent Mailboxes**: Switch between received and sent messages, and delete messages with confirmation.

### 11.3 Platform Feature Toggle (`ENABLE_MESSAGING`)
Server administrators can enable or disable direct developer messaging globally:
- **Configuration**:
  - `conf/app.ini`: Set `[features] ENABLE_MESSAGING = false`
  - Environment Variable: Set `PROGIT_ENABLE_MESSAGING=false` (or `PROGIT_FEATURES_ENABLE_MESSAGING=false`)
- **Seamless UI Adaptation**:
  - When disabled, the navigation envelope icon and unread polling are completely hidden.
  - Direct messaging links in user menus are removed.
  - If a user navigates directly to `/messages`, a dedicated `"Direct Messaging Disabled"` screen is presented.
  - Backend messaging API endpoints return `403 Forbidden` (`{"error": "Direct messaging feature is disabled on this server"}`).
- **Default State**: Enabled (`true`) by default for backward compatibility.

---

## 12. Webhooks & Automated Integrations

Webhooks allow external services (CI/CD engines, Slack, Discord, custom servers) to be notified whenever repository events occur.

![ProGit Webhook Management, HMAC Signature and Event Selection](../assets/images/repo-webhooks-management.jpg)

### 12.1 Configuring a Webhook
1. In your repository, navigate to **Settings > Webhooks**.
2. Click **Add Webhook**.
3. Configure the webhook parameters:
   - **Payload URL**: The HTTP/HTTPS target endpoint (e.g. `https://ci.example.com/hooks/progit`).
   - **Secret Token**: Optional secret used for cryptographic HMAC-SHA256 signature generation.
   - **Content Type**: `application/json`.
   - **Event Triggers**: Choose all events or select specific triggers (`push`, `issues`, `pull_request`).
4. Click **Create Webhook**.

### 12.2 Signature Verification (HMAC-SHA256)
ProGit signs every webhook request using your secret key. Verify incoming webhooks by checking the `X-Hub-Signature-256` or `X-ProGit-Signature` headers:
```http
X-ProGit-Event: push
X-ProGit-Delivery: 7f83b165-2134-4b52-b8ec-f6215a782b13
X-Hub-Signature-256: sha256=d254f3879...
```

### 12.3 Delivery History & Ping Testing
- Click **Test Delivery** to send an instant `ping` event.
- Inspect the **Deliveries Log** to view recent delivery status codes (e.g. `200 OK`), round-trip latency, request headers, and response payloads.

---

## 13. Repository Danger Zone & Protection

Located in **Settings > Danger Zone**, these actions provide high-stakes repository lifecycle operations with multiple confirmation safeguards:

![ProGit Danger Zone Administrative Actions and Safeguards](../assets/images/repo-danger-zone.jpg)

### 13.1 Changing Repository Visibility
- Toggle your repository between **Public** and **Private**.
- Public repositories are visible to any user or anonymous visitor; Private repositories require explicit collaborator permissions or team membership.

### 13.2 Archiving a Repository (Read-Only Lock)
- Mark a repository as **Archived** to place it into permanent read-only mode.
- When archived, all write operations are strictly blocked across the platform:
  - Git CLI pushes over HTTP and SSH (`receive-pack`) are rejected.
  - In-browser file editing, file creation, file deletion, and directory uploads are disabled.
  - Creating issues, opening pull requests, and modifying Kanban cards are blocked with `HTTP 400 Bad Request`.
- Owners can **Unarchive** the repository at any time to restore full write capabilities.

### 13.3 Transferring Ownership
- Transfer a repository to another developer or an organization.
- ProGit atomically moves the underlying bare Git directory on disk and reassigns all SQLite records to the new owner namespace.
- Clone and remote URLs update immediately to the new owner (e.g. `/<new_owner>/<repo>.git`).

### 13.4 Deleting a Repository
- Purges the repository permanently from SQLite and deletes the bare repository from disk (`/data/repositories/<owner>/<repo>.git`).
- Requires entering the exact repository name in a confirmation dialog.

---

## 14. Collaborator-Scoped Issue Assignment

To safeguard project privacy and prevent unauthorized user targeting, issue assignees are strictly restricted:
- Only confirmed **repository owners and collaborators** appear in the issue assignee selector (`/api/v1/repos/{owner}/{repo}/assignees`).
- Any attempt to assign an issue to an unauthorized external user is blocked with `HTTP 400 Bad Request`.

---

## 15. Developer Toolbox (`/toolbox`)

ProGit includes a built-in **Developer Toolbox** accessible from the top navigation bar (**Toolbox** &rarr; `/toolbox`) featuring 37 client-side and server-assisted developer utilities with instant fuzzy search (`⌘K` / `Ctrl+K`), favorite pinning, and recently used tracking.

![ProGit Developer Toolbox Dashboard](../assets/images/toolbox-dashboard.jpg)

### 15.1 Architecture & Zero Core Overhead
- **Two-Level Lazy Loading**: The Toolbox route and each individual tool chunk load dynamically on demand via Vite 6 code splitting (48 dynamic chunks), so repository, issue, pull request, and admin pages pay zero bundle overhead (< 212 kB initial load).
- **Browser-First Execution**: 36 of 37 utilities run 100% locally in your browser (`crypto.getRandomValues`, Web Crypto `crypto.subtle`, `DOMParser`, HTML5 Canvas, and client-side AST parsers) with zero server CPU load or database writes. Favorites and Recently Used tools persist in `localStorage`.
- **Server-Assisted Guard**: The sole server-assisted utility (DNS Lookup) requires an authenticated session, is strictly rate-limited at 30 req/min, and runs within a dedicated 8-slot worker pool with a 3-second timeout.

### 15.2 Complete Directory of 37 Utilities

#### 1. Developer Productivity Tools (20 Utilities)
- **Mermaid Live Editor**: Create flowcharts (TD/LR), sequence diagrams, state machines, and pie charts with live preview, zoom, split/diagram/code layouts, and dedicated **Full Page View** overlay mode.
  ![Mermaid Live Editor with Full Page View](../assets/images/toolbox-mermaid-editor.jpg)
- **Regex Library & Live Tester**: Comprehensive pattern directory (web, forms, security, code) with real-time match highlighting and regex capture group extraction.
  ![Regex Library Tool](../assets/images/toolbox-regex-library.jpg)
- **Code Snippet Manager**: Browser-persisted snippet vault with syntax highlighting, language filtering, tagging, and JSON backup/restore.
  ![ProGit Code Snippet Manager Vault](../assets/images/toolbox-snippet-manager.jpg)
- **JSON Path Tester**: Real-time JSONPath evaluator supporting root access (`$`), wildcards (`.*`), recursive descent (`..`), slice indexing, and predicate filters (`[?(@.price < 20)]`).
  ![ProGit JSONPath Evaluator and Tester](../assets/images/toolbox-jsonpath.jpg)
- **XPath Tester**: XML XPath 1.0 evaluator supporting DOM node matching, attribute selection, and serialized node output.
- **SQL Query Explainer**: Static SQL analyzer detailing query execution order (`FROM` &rarr; `WHERE` &rarr; `SELECT`), clause mechanics, and index recommendations.
  ![ProGit SQL Query Explainer and Optimizer](../assets/images/toolbox-sql-explainer.jpg)
- **Stack Trace Explainer**: Parser for Java, Python, Node.js, and Go; highlights root cause exceptions, filters runtime noise, and recommends actionable code remediations.
- **Error Code Search**: Directory of HTTP status codes, Linux/POSIX errno & signals, Java exceptions, and Docker/Git error codes.
- **Log Analyzer**: Log parser featuring automatic severity level classification (`ERROR`, `WARN`, `INFO`, `DEBUG`), regex filtering, timeline charts, and clean export.
- **Log Pattern Extractor**: Automatic log template mining, variable clustering, and repetition frequencies.
- **CSV Viewer**: High-performance CSV tabular viewer with column sorting, live search, pagination, and JSON export.
- **Markdown Editor**: Split-screen Markdown editor featuring live GitHub Flavored Markdown (GFM) preview, alert callouts (`> [!NOTE]`), table formatting, and `.md` export.
- **Markdown Table Generator**: Visual WYSIWYG table grid builder with cell alignment controls, row/column insertion, and bidirectional CSV import/export.
- **Color Picker**: Color manipulation supporting HEX, RGB, HSL, and HSV color models, alpha transparency, contrast ratios, and palette presets.
- **CSS Gradient Generator**: Interactive gradient designer supporting Linear & Radial modes, angle sliders, multi-stops, and 1-click CSS copy.
- **SVG Optimizer**: SVG cleaner removing redundant metadata, XML namespaces, comments, and empty attributes with a W3C-sandboxed safe preview.
- **QR Code Generator**: Generates customizable QR codes for URLs, WiFi credentials, vCards, and text with SVG/PNG download.
- **Barcode Generator**: Generates standard 1D linear barcodes including CODE128, EAN-13, UPC-A, CODE39, and ITF-14 with SVG/PNG export.
- **Image Compressor**: In-browser image compressor using HTML5 Canvas & WebP/JPEG encoding with quality sliders and file size savings.
- **Favicon Generator**: Multi-resolution website icon generator producing 16x16, 32x32, 48x48 `.ico` files, 180x180 Apple Touch Icons, and web manifest archives.

#### 2. Database Suite (6 Utilities)
- **SQL Formatter**: Standardize SQL keywords and formatting.
- **SQL Beautifier**: Advanced clause alignment with dedicated fullscreen expansion.
- **SQL Minifier**: Strip comments and whitespace for production ORMs and configuration files.
- **SQL Validator**: Syntax checking and query safety linter.
- **Connection String Builder**: Interactive generator for PostgreSQL, MySQL, SQL Server, Oracle, SQLite, MongoDB, and Redis.
- **Java JDBC URL Generator**: Tailored JDBC URLs for Spring Boot, HikariCP, Maven, and Gradle.

#### 3. Security & Cryptography (3 Utilities)
- **Password Generator**: Cryptographically secure random password generator utilizing `crypto.getRandomValues` with entropy metrics and bulk generation.
- **JWT Decoder & Verifier**: Decodes JWT headers and payload claims, verifies expiration timestamps, and validates HMAC-SHA signatures.
- **Hash & Checksum Generator**: Real-time cryptographic hashing (MD5, SHA-1, SHA-256, SHA-384, SHA-512), HMAC generation, and local file checksum verification.

#### 4. Formatters & Converters (4 Utilities)
- **JSON Formatter & Validator**: Pretty-prints, minifies, sorts keys alphabetically, and pinpoints JSON syntax errors.
- **XML Formatter & Validator**: Indents and formats XML documents using browser DOMParser with validation diagnostics.
- **YAML Formatter & Converter**: Bidirectional YAML ↔ JSON conversion, schema linting, and multi-document stream support.
- **Base64 Encode / Decode**: Encodes and decodes standard UTF-8 text, URL-safe Base64 strings, and binary files to Data URLs.

#### 5. Network & Infrastructure (1 Utility)
- **DNS Lookup**: Queries live `A`, `AAAA`, `CNAME`, `MX`, `TXT`, `NS`, and `PTR` records through ProGit's bounded server-assisted resolver.

#### 6. Cron & Scheduling (1 Utility)
- **Cron Expression Parser**: Translates 5-field Linux crontab and 6-field Quartz/Spring cron schedules into human language with the next 10 calculated execution timestamps.

#### 7. Text & Identifiers (2 Utilities)
- **Text Diff Viewer**: Visual side-by-side split diff and unified diff viewer with character-level difference highlighting.
- **UUID Generator**: Generates RFC 4122 v4 (random) and RFC 9562 v7 (time-ordered, database index-friendly) UUIDs in bulk.

---

## 10. ProGit Actions CI/CD, Container Registry, Artifactory & Releases (`v3.8.0+`)

### 10.1 Built-in ProGit Actions CI/CD Runner
ProGit `v3.8.0+` includes an integrated zero-agent CI/CD engine (`internal/actions/`) that executes workflows stored under `.progit/workflows/*.yml` or `.github/workflows/*.yml`:

![ProGit Actions CI/CD Pipeline Run and Masked Deployment Logs](../assets/images/progit-actions-cicd.jpg)

- **Triggers**: Runs automatically on `push` and `pull_request` events or manually via `workflow_dispatch` from the repository **Actions** tab (with built-in starter templates for **Quickstart**, **Go CI**, and **Java Maven CI**).
- **Host & Container Runners**: Execute steps directly on the ProGit host or specify `container: <image>` (for example `maven:3.9-eclipse-temurin-21` or `golang:1.24`) to run jobs inside isolated Docker/Podman containers while automatically preserving the checked-out workspace.
- **Encrypted Secrets & Artifacts**: Store AES-256-GCM encrypted secrets under repository **Settings &rarr; Secrets**, consume them via `${{ secrets.MY_SECRET }}`, and upload/download build artifacts via `actions/upload-artifact@v4`.
- **Built-in Deployment & Publishing Actions**:
  - `progit/deploy-pages@v1`: Publishes static build output directly to ProGit Pages.
  - `progit/ssh-deploy@v1` (aliases: `progit/scp-deploy`, `progit/ansible-deploy`): Pure-Go SCP file upload, systemd service restarts, and declarative playbook task execution over SSH without installing Ansible locally.
  - `progit/container-deploy@v1`: Builds and deploys Docker, Podman, or Compose stacks on remote hosts.
  - `progit/k8s-deploy@v1`: Applies Kubernetes manifests or rolling image updates cleanly.
  - `progit/publish-package@v1` (aliases: `progit/artifactory-push`, `progit/maven-deploy`): Publishes JARs, archives, and build outputs straight to ProGit's Native Artifactory using automatic ephemeral `$PROGIT_JOB_TOKEN` authentication.

**Example — Build & SSH Deploy to a Dev Server on `dev` Branch Push:**
```yaml
name: Auto-Deploy Dev Branch
on:
  push:
    branches: [dev]
jobs:
  deploy:
    runs-on: progit-local
    steps:
      - uses: actions/checkout@v4
      - name: Compile Java JAR
        run: mvn -B package -DskipTests
      - name: Deploy JAR via SCP + SSH
        uses: progit/ssh-deploy@v1
        with:
          host: ${{ secrets.DEV_HOST }}
          user: ${{ secrets.DEV_USER }}
          password: ${{ secrets.DEV_PASS }}
          source: target/app-dev.jar
          target: /srv/myapp-dev/app.jar
          post_script: |
            sudo systemctl restart myapp-dev
```

### 10.2 Built-in OCI Container Registry (`/v2/`)
When `ENABLE_REGISTRY` is enabled, ProGit acts as an OCI-compliant container registry compatible with Docker and Podman:

![ProGit OCI Container Registry with Docker and Podman Pull Snippets](../assets/images/progit-container-registry.jpg)

```bash
# Authenticate using your ProGit username and password/Personal Access Token
podman login progit.local:3443 -u admin
docker login progit.local:3443 -u admin

# Tag, push, and pull an image under <owner>/<image>:<tag>
docker tag my-app:latest progit.local:3443/admin/test-java-ci:1.0.0
docker push progit.local:3443/admin/test-java-ci:1.0.0
docker pull progit.local:3443/admin/test-java-ci:1.0.0
```
- Browse pushed repositories, digests, architecture manifests, and copy-ready GHCR-style `docker pull` / `podman pull` commands in **Packages &rarr; Container Images (OCI)**.
- Configure per-owner tag retention policies (`GET/PUT /api/v1/registry/retention/{owner}`) to automatically prune old tags while protecting recent builds.

### 10.3 Native Artifactory (`/api/v1/packages/{owner}/...`)
When `ENABLE_ARTIFACTORY` is enabled, teams can store and consume artifacts natively across **5 package ecosystems** backed by a unified SHA-256 deduplicated blob store (up to `512 MiB` per upload):

![ProGit Native Artifactory Supporting Maven, Generic, npm, PyPI and Go](../assets/images/progit-artifactory-packages.jpg)

```bash
# Generic artifact upload & download
curl -X PUT "http://localhost:3000/api/v1/packages/localtester/generic/orders-app/1.0.0/orders-app.jar" \
  -H "Authorization: Bearer $TOKEN" --data-binary @target/orders-app-1.0.0.jar
curl -O "http://localhost:3000/api/v1/packages/localtester/generic/orders-app/1.0.0/orders-app.jar"

# Maven deploy
mvn deploy -DaltDeploymentRepository=progit::default::http://localhost:3000/api/v1/packages/admin/maven

# Go module proxy
GOPROXY=http://localhost:3000/api/v1/packages/localtester/go go get progit.local/localtester/orders-app@v1.0.0

# PyPI upload with twine
twine upload --repository-url http://localhost:3000/api/v1/packages/localtester/pypi dist/*
```
- **Generic (`generic`)**: Versioned binary, installer, tarball, and `.jar` archives.
- **Maven 2 (`maven`)**: Full `.pom`, `.jar`, `maven-metadata.xml`, and `.sha1` / `.md5` / `.sha256` checksum resolution.
- **npm (`npm`)**: Scoped/unscoped tarball uploads and registry metadata (`/api/v1/packages/{owner}/npm/...`).
- **PyPI (`pypi`)**: Standard `twine upload` endpoint and PEP 503 `/simple/` HTML index.
- **Go Module Proxy (`go`)**: `GOPROXY`-compatible `@v/list`, `.info`, `.mod`, and `.zip` serving.

### 10.4 GitHub-Style Releases & Merged Branch Cleanup
- Open **Releases** (`/{owner}/{repo}/releases`) or click the **Releases (`Latest`)** card in the repository right sidebar to publish versioned releases with Markdown release notes, automatic Git tag creation, prerelease flags, and multi-asset binary uploads/downloads.

![ProGit GitHub-Style Releases Page and Binary Asset Downloads](../assets/images/progit-releases-ui.jpg)

![ProGit Repository Code Browser Right Sidebar Releases Card](../assets/images/progit-repo-releases-sidebar.jpg)

```bash
# Create a release and upload a binary asset via REST API
REL_ID=$(curl -s -X POST "http://localhost:3000/api/v1/repos/localtester/orders-app/releases" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"tag_name":"v1.0.1","title":"Orders Service v1.0.1","note":"Bugfixes and perf updates"}' | sed -n 's/.*"id":\([0-9]*\).*/\1/p')

curl -s -X POST "http://localhost:3000/api/v1/repos/localtester/orders-app/releases/${REL_ID}/assets" \
  -H "Authorization: Bearer $TOKEN" -F "file=@target/orders-app-1.0.1.jar"
```
- When merging a Pull Request, clicking **Delete branch** persistently records branch removal so page reloads accurately show **Branch deleted**.

### 10.5 ProGit Forms (Conversational Forms, Private Git Storage & Full-Width Data Tables)
ProGit includes a built-in online form designer and submission platform accessible from the top navigation bar at `/forms`:

![ProGit Forms Modern Conversational Runner](/assets/images/progit-forms-runner.jpg)

![ProGit Forms Designer & Live Theme Gallery](/assets/images/progit-forms-builder.jpg)

- **Youform-Inspired Conversational & Classic Modes**:
  - Public form URLs (`/f/<owner>/<slug>`) open on a distraction-free viewport with animated progress tracking, an optional **Welcome Cover Screen**, one-question-at-a-time navigation (`Enter ↵` to advance, `A`–`Z` / `Y`–`N` keycap shortcuts for multiple-choice and boolean inputs), plus an instant top-bar switcher between **One-by-one** and **All fields** views.
  - Customize presentation in **Form Designer &rarr; Appearance &amp; Flow Style** across 5 built-in themes (`ProGit Emerald`, `Ocean Indigo`, `Midnight Violet`, `Warm Sunset`, `Minimal Paper`) and preview Desktop vs. Mobile layouts live before sharing.
- **9 Field Types & Access Governance**: Supports `text`, `textarea`, `email`, `number`, `date`, `select`, `radio`, `checkbox`, and `boolean`, along with `Accepting Responses`, `Require Sign-in`, and `Limit 1 Per User` controls.
- **Automatic Private Git Repository Storage**: Saving or submitting a form automatically provisions a private `<owner>/progit-forms` repository and atomically commits `forms/<slug>/README.md`, `schema.json`, `responses.csv`, and `responses.jsonl`.
- **Full-Width Tabular Data View (`/forms/<owner>/<slug>/responses`)**:

![ProGit Forms Full-Width Tabular Data View with Sorting & Column Filters](/assets/images/progit-forms-dataview.jpg)

  - Collapses the sidebar automatically to maximize visible columns alongside a **&larr; Back to Designer** button and quick form switcher.
  - Click any column header (`#`, `Submitted At`, `User`, or any form field) for type-aware ascending/descending sorting, filter per column from the inline filter bar (`All users`, dropdown choices, text/ID/date substrings), search globally across all columns, toggle column visibility and row density (`Comfort` / `Compact`), inspect rows with **Prev / Next** navigation, or export `?format=csv` / `?format=json`.

### 10.6 Secret & Leak Scanner, Granular Repo Feature Toggles & Toolbox Updates
- **Built-in Secret & Leak Scanning**: Detect exposed credentials, API keys, and sensitive tokens directly in ProGit Actions pipelines, with per-repository and per-branch protection toggles and severity controls in **Repository Settings**.
- **Grouped Repository Feature Settings**: Repository **Settings** organizes feature toggles in a left-sidebar layout allowing owners to independently enable or disable **ProGit Actions**, **Wikis**, **Projects**, **Packages &amp; Registry**, and **ProGit Pages** (Pages source branch &amp; folder configuration lives cleanly inside the **Pages** tab).
- **Dashboard & Toolbox Polish**: Refined the Dashboard with a clean **Top Repositories** view (`Import` + `New` header actions), unified dark/light `ThemedSelect` dropdowns and `ToggleSwitch` controls, and added pure-JS SHA-256 fallback support so **Hash & Checksum Generator** works seamlessly on plain HTTP (`http://localhost:3000`).

### 10.7 Docs & Decks Studio, Vault, Bookmarks, CSV Query Viewer & OTP PR Merge (v4.4.0)

#### Docs & Decks Studio (`/studio`)
![ProGit Docs & Decks Studio](/assets/images/progit-docs-studio.png)
- **Non-Developer Workspace**: Create and manage Markdown documents, **Marp-compatible presentation decks**, PDFs, and SVG/images backed by Git version history and browser IndexedDB offline caching.
- **Executive vs. Development Repositories**: Choose `executive` repository mode to keep lightweight commit history (retaining only the latest snapshots) alongside `development` repositories.
- **Admin Toggle**: Controlled via `ENABLE_STUDIO` in Admin Configuration and `/install`.

#### Certificate Manager & Password Vault (`/vault`)
![ProGit Certificate Manager & Password Vault](/assets/images/progit-vault-certs.png)
- **AES-256-GCM Encrypted Secrets**: Store service passwords, API tokens, and TLS private keys encrypted at rest.
- **X.509 Certificate Inspector**: Upload PEM certificates to automatically parse **Subject (CN)**, **Issuer**, **SANs**, **Valid Until**, and live expiry status badges (`Valid`, `Expiring Soon`, `Expired`).
- **Audited Reveals**: Every secret reveal (`POST /api/v1/vault/{id}/reveal`) is recorded in Audit Logs and auto-hides in the UI after 60 seconds.

#### Bookmark Links (`/bookmarks`)
![ProGit Bookmark Links](/assets/images/progit-bookmarks.png)
- **Organized Engineering Links**: Save repository, dashboard, and runbook links with **Folders**, **Tags**, **Pinning**, instant search, and IndexedDB offline caching.

#### CSV to Table Viewer with Query & Filter
![ProGit CSV Query Table Viewer](/assets/images/progit-csv-query-viewer.png)
- **Interactive Query Expression Bar**: Filter CSV/TSV files directly in **Toolbox → CSV Viewer**, **Repository File View**, and **Docs & Decks Studio** using expressions such as `status == "Active"`, `role ~ "SRE" && id >= 102`, per-column filters, sorting, pagination, and filtered CSV export.

#### OTP-Based Pull Request Merger
![ProGit OTP-Protected Pull Request Merge](/assets/images/progit-otp-pr-merge.png)
- **Branch Protection Gate**: Enable **Require OTP verification to merge PR** per protected branch in **Repository Settings → Branch Protection**.
- **Email & Mobile OTP**: Request a single-use 6-digit OTP (`POST /api/v1/repos/{owner}/{repo}/pulls/{index}/otp/request`) via SMTP email, webhook (SMS/Slack), or local dev fallback, enforced with a 5-attempt brute-force lockout before merging.
- **Themed Folder Drag-and-Drop**: Dragging folders onto the repository **Upload Files** page reads directories recursively via `webkitGetAsEntry()` and presents a ProGit-themed staging confirmation modal.






