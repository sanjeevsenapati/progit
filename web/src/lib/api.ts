export interface User {
  id: number;
  username: string;
  email: string;
  full_name: string;
  avatar_url: string;
  is_admin: boolean;
  is_active: boolean;
  can_download?: boolean;
  location: string;
  website: string;
  bio: string;
  max_repo_creation: number;
  max_org_creation: number;
  num_repos?: number;
  num_orgs?: number;
  num_followers?: number;
  num_following?: number;
  is_following?: boolean;
  created_at: string;
}

export interface Repository {
  id: number;
  owner_id: number;
  owner_name: string;
  owner_is_org?: boolean;
  name: string;
  description: string;
  is_private: boolean;
  is_fork: boolean;
  fork_parent_id?: number;
  fork_parent?: Repository;
  default_branch: string;
  num_stars: number;
  num_forks: number;
  num_watches: number;
  num_issues: number;
  num_pulls: number;
  size_bytes: number;
  is_archived: boolean;
  allow_download_and_pulls?: boolean;
  secret_scan_enabled?: boolean;
  secret_scan_severity?: string;
  secret_scan_block?: boolean;
  repo_type?: 'development' | 'executive';
  enable_wiki?: boolean;
  enable_pages?: boolean;
  enable_packages?: boolean;
  enable_projects?: boolean;
  enable_actions?: boolean;
  pages_branch?: string;
  pages_folder?: string;
  created_at: string;
  updated_at: string;
}

export interface WikiPageMeta {
  slug: string;
  title: string;
  updated_at: string;
  author: string;
}

export interface WikiPage {
  slug: string;
  title: string;
  content: string;
  updated_at: string;
  author: string;
  message?: string;
}

export interface PagesConfig {
  enable_pages: boolean;
  pages_branch: string;
  pages_folder: string;
  pages_url: string;
  branches: string[];
}

export interface TreeEntry {
  mode: string;
  type: 'blob' | 'tree';
  sha: string;
  name: string;
  path: string;
  size?: number;
}

export interface Commit {
  sha: string;
  short_sha: string;
  author: string;
  email: string;
  message: string;
  timestamp: string;
}

export interface BranchDetail {
  name: string;
  is_default: boolean;
  commit_sha: string;
  commit_message: string;
  author_name: string;
  commit_time: number;
}

export interface FileDiff {
  old_path: string;
  new_path: string;
  status: string;
  patch: string;
  additions: number;
  deletions: number;
}

export interface CommitDiff {
  commit: Commit;
  files: FileDiff[];
}

export interface Issue {
  id: number;
  repo_id: number;
  repo_owner?: string;
  repo_name?: string;
  index_number: number;
  poster_id: number;
  poster_name: string;
  poster_avatar: string;
  assignee_id?: number;
  assignee_name?: string;
  assignee_avatar?: string;
  title: string;
  content: string;
  is_pull: boolean;
  is_closed: boolean;
  closed_at?: string;
  num_comments: number;
  issue_type?: 'story' | 'task' | 'bug' | 'epic' | 'support';
  priority?: 'critical' | 'high' | 'medium' | 'low';
  story_points?: number;
  sprint_id?: number;
  status_column?: 'todo' | 'in_progress' | 'in_review' | 'done';
  due_date?: string;
  labels?: string;
  reviewer_id?: number;
  reviewer_name?: string;
  reviewer_avatar?: string;
  review_approved?: boolean;
  review_approved_by?: string;
  review_approved_at?: string;
  created_at: string;
}

export interface Sprint {
  id: number;
  repo_id: number;
  name: string;
  goal: string;
  status: 'planning' | 'active' | 'completed';
  start_date: string;
  end_date: string;
  created_by?: number;
  completed_at?: string;
  created_at: string;
  updated_at: string;
  total_issues: number;
  done_issues: number;
  total_points: number;
  done_points: number;
}

export interface DailyCallTaskItem {
  issue_id: number;
  index_number: number;
  repo_owner: string;
  repo_name: string;
  title: string;
  status_column: string;
  last_action: string;
  last_updated_at: string;
}

export interface DailyCallUserSummary {
  username: string;
  tasks_touched: number;
  total_updates: number;
  status_moves: number;
  reviews_done: number;
  comments_added: number;
  tasks: DailyCallTaskItem[];
}

export interface SprintReport {
  sprint: Sprint;
  total_issues: number;
  completed_issues: number;
  open_issues: number;
  total_points: number;
  completed_points: number;
  completion_pct: number;
  overdue_count: number;
  avg_cycle_time_hrs: number;
  by_type: Record<string, number>;
  by_priority: Record<string, number>;
  by_status: Record<string, number>;
  by_assignee: {
    username: string;
    total_issues: number;
    completed_issues: number;
    total_points: number;
    completed_points: number;
  }[];
  burndown: {
    date: string;
    ideal_points: number;
    remaining_points: number;
    completed_today: number;
  }[];
  velocity: {
    sprint_id: number;
    name: string;
    status: string;
    committed_points: number;
    completed_points: number;
    total_issues: number;
    completed_issues: number;
  }[];
  issues: Issue[];
  daily_call_date?: string;
  daily_call_report?: DailyCallUserSummary[];
}

export interface Comment {
  id: number;
  issue_id: number;
  poster_id: number;
  poster_name: string;
  poster_avatar: string;
  type: string;
  content: string;
  created_at: string;
}

export interface PullRequest {
  id: number;
  issue_id: number;
  issue?: Issue;
  head_repo_id: number;
  base_repo_id: number;
  head_branch: string;
  base_branch: string;
  head_branch_exists?: boolean;
  merge_base: string;
  is_merged: boolean;
  merged_at?: string;
  merge_commit_sha?: string;
}

export interface PullReview {
  id: number;
  issue_id: number;
  pull_id: number;
  reviewer_id: number;
  reviewer_name: string;
  state: 'APPROVED' | 'CHANGES_REQUESTED' | 'COMMENTED';
  content: string;
  comments?: PullReviewComment[];
  created_at: string;
  updated_at: string;
}

export interface PullReviewComment {
  id: number;
  review_id: number;
  issue_id: number;
  user_id: number;
  user_name: string;
  file_path: string;
  line_number: number;
  diff_hunk?: string;
  content: string;
  created_at: string;
}

export interface AccessToken {
  id: number;
  name: string;
  token_prefix: string;
  scopes: string;
  created_at: string;
  last_used_at?: string;
}

export interface SSHKey {
  id: number;
  title: string;
  fingerprint: string;
  public_key: string;
  created_at: string;
}

export interface Activity {
  id: number;
  user_id: number;
  username: string;
  repo_id?: number;
  repo_name?: string;
  op_type: string;
  content: string;
  created_at: string;
}

export interface CollaboratorUser {
  user_id: number;
  username: string;
  email: string;
  full_name: string;
  avatar_url: string;
  mode: string;
  created_at: string;
}

export interface Organization {
  id: number;
  name: string;
  full_name: string;
  description: string;
  avatar_url: string;
  location: string;
  website: string;
  num_members?: number;
  num_repos?: number;
  num_teams?: number;
  created_at: string;
  updated_at?: string;
}

export interface OrgMember {
  org_id: number;
  user_id: number;
  username: string;
  full_name: string;
  email: string;
  avatar_url: string;
  role: string;
  created_at: string;
}

export interface Team {
  id: number;
  org_id: number;
  name: string;
  description: string;
  permission: string;
  num_members?: number;
  created_at: string;
}

export interface Project {
  id: number;
  repo_id: number;
  title: string;
  description: string;
  is_closed: boolean;
  creator_id: number;
  creator_name?: string;
  columns?: ProjectColumn[];
  total_cards?: number;
  done_cards?: number;
  created_at: string;
  updated_at: string;
}

export interface ProjectColumn {
  id: number;
  project_id: number;
  title: string;
  order_num: number;
  cards?: ProjectCard[];
  created_at: string;
}

export interface ProjectCard {
  id: number;
  column_id: number;
  project_id: number;
  issue_id?: number;
  issue?: Issue;
  content: string;
  order_num: number;
  creator_id: number;
  creator_name?: string;
  created_at: string;
  updated_at: string;
}

export interface Message {
  id: number;
  sender_id: number;
  sender_username: string;
  sender_full_name?: string;
  sender_avatar_url?: string;
  recipient_id: number;
  recipient_username: string;
  recipient_full_name?: string;
  recipient_avatar_url?: string;
  subject: string;
  content: string;
  status: 'pending' | 'accepted' | 'rejected';
  invite_type?: '' | 'org_invite' | 'repo_invite';
  invite_target_id?: number;
  invite_role?: string;
  is_read: boolean;
  read_at?: string;
  created_at: string;
}

export type Developer = User;

export interface Webhook {
  id: number;
  repo_id: number;
  url: string;
  has_secret?: boolean;
  content_type: string;
  events: string;
  is_active: boolean;
  created_at: string;
}

export interface WebhookDelivery {
  id: number;
  webhook_id: number;
  event: string;
  payload: string;
  status_code: number;
  response_body: string;
  duration_ms: number;
  delivered_at: string;
}

async function fetchJSON<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...options?.headers,
    },
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || `HTTP ${res.status}`);
  }

  return res.json();
}

export interface RepoResponse {
  repository: Repository;
  is_starred: boolean;
  can_write?: boolean;
  permissions?: {
    admin: boolean;
    write: boolean;
    read: boolean;
    download?: boolean;
    view_only?: boolean;
  };
  branches: string[];
  tags: string[];
  clone_url_http: string;
  clone_url_ssh: string;
  wiki_clone_url_http?: string;
  wiki_clone_url_ssh?: string;
  pages_url?: string;
}

export interface DashboardResponse {
  user: User;
  repositories: Repository[];
  activities: Activity[];
  organizations?: Organization[];
  starred?: Repository[];
  root_url?: string;
  domain?: string;
  ssh_port?: number;
  ssh_enabled?: boolean;
}

// In-memory UI cache for sub-second tab switching & back-navigation
const repoCache = new Map<string, { data: RepoResponse; timestamp: number }>();
let dashboardCache: { data: DashboardResponse; timestamp: number } | null = null;

export const api = {
  // Auth
  async register(data: { username: string; email: string; password: string; full_name?: string }) {
    return fetchJSON<{ user: User; token: string }>('/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async login(data: { username: string; password: string }) {
    return fetchJSON<{ user: User; token: string }>('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async logout() {
    return fetchJSON<{ message: string }>('/api/v1/auth/logout', { method: 'POST' });
  },

  async me() {
    return fetchJSON<User>('/api/v1/auth/me');
  },

  // Dashboard & Explore
  getCachedDashboard(): DashboardResponse | null {
    return dashboardCache?.data || null;
  },

  async getDashboard() {
    const data = await fetchJSON<DashboardResponse>('/api/v1/user/dashboard');
    dashboardCache = { data, timestamp: Date.now() };
    return data;
  },

  async explore(query?: string, page = 1, limit = 12) {
    const params = new URLSearchParams();
    if (query) params.set('q', query);
    if (page > 1) params.set('page', String(page));
    if (limit) params.set('limit', String(limit));
    const qs = params.toString();
    const url = qs ? `/api/v1/explore?${qs}` : '/api/v1/explore';
    return fetchJSON<{
      repositories: Repository[];
      data?: Repository[];
      total: number;
      page?: number;
      limit?: number;
      total_pages?: number;
    }>(url);
  },

  async searchRepos(query: string) {
    return fetchJSON<{ ok: boolean; repositories: Repository[]; data: Repository[]; total: number }>(
      `/api/v1/repos/search?q=${encodeURIComponent(query)}`
    );
  },

  // Repositories
  async listRepos(owner?: string, query?: string) {
    const params = new URLSearchParams();
    if (owner) params.set('owner', owner);
    if (query) params.set('q', query);
    const qs = params.toString();
    const url = qs ? `/api/v1/repos?${qs}` : '/api/v1/repos';
    return fetchJSON<Repository[]>(url);
  },

  async createRepo(data: {
    name: string;
    owner?: string;
    description: string;
    private: boolean;
    auto_init: boolean;
    default_branch?: string;
    secret_scan_enabled?: boolean;
    secret_scan_severity?: string;
    secret_scan_block?: boolean;
    repo_type?: 'development' | 'executive';
    auto_setup_scan?: boolean;
    enable_wiki?: boolean;
    enable_pages?: boolean;
    enable_packages?: boolean;
    enable_projects?: boolean;
    enable_actions?: boolean;
  }) {
    return fetchJSON<Repository>('/api/v1/repos', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async importRepo(data: {
    clone_url: string;
    owner?: string;
    name: string;
    description: string;
    private: boolean;
    auth_username?: string;
    auth_password?: string;
  }) {
    return fetchJSON<Repository>('/api/v1/repos/import', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  getCachedRepo(owner: string, repo: string): RepoResponse | null {
    const key = `${owner.toLowerCase()}/${repo.toLowerCase()}`;
    const item = repoCache.get(key);
    return item ? item.data : null;
  },

  async getRepo(owner: string, repo: string) {
    const key = `${owner.toLowerCase()}/${repo.toLowerCase()}`;
    const res = await fetchJSON<RepoResponse>(`/api/v1/repos/${owner}/${repo}`);
    repoCache.set(key, { data: res, timestamp: Date.now() });
    return res;
  },

  clearRepoCache(owner?: string, repo?: string) {
    if (owner && repo) {
      repoCache.delete(`${owner.toLowerCase()}/${repo.toLowerCase()}`);
    } else {
      repoCache.clear();
    }
  },

  async deleteRepo(owner: string, repo: string) {
    const res = await fetchJSON<{ message: string }>(`/api/v1/repos/${owner}/${repo}`, { method: 'DELETE' });
    this.clearRepoCache(owner, repo);
    dashboardCache = null;
    return res;
  },

  async toggleStar(owner: string, repo: string) {
    const res = await fetchJSON<{ starred: boolean; num_stars: number }>(`/api/v1/repos/${owner}/${repo}/star`, { method: 'POST' });
    const key = `${owner.toLowerCase()}/${repo.toLowerCase()}`;
    const cached = repoCache.get(key);
    if (cached) {
      cached.data.is_starred = res.starred;
      cached.data.repository.num_stars = res.num_stars;
    }
    return res;
  },

  async forkRepo(owner: string, repo: string, data?: { organization?: string; name?: string }) {
    return fetchJSON<Repository>(`/api/v1/repos/${owner}/${repo}/forks`, {
      method: 'POST',
      body: JSON.stringify(data || {}),
    });
  },

  async listForks(owner: string, repo: string) {
    return fetchJSON<Repository[]>(`/api/v1/repos/${owner}/${repo}/forks`);
  },

  // Git Code Browsing
  async getTree(
    owner: string,
    repo: string,
    ref?: string,
    path?: string,
    options?: { treeOnly?: boolean; signal?: AbortSignal }
  ) {
    const params = new URLSearchParams();
    if (ref) params.set('ref', ref);
    if (path) params.set('path', path);
    if (options?.treeOnly) params.set('tree_only', '1');
    return fetchJSON<{
      entries: TreeEntry[];
      readme?: string;
      latest_commit?: Commit | null;
      total_commits?: number;
    }>(`/api/v1/repos/${owner}/${repo}/tree?${params.toString()}`, {
      signal: options?.signal,
    });
  },

  getArchiveUrl(owner: string, repo: string, ref?: string, format: 'zip' = 'zip') {
    const params = new URLSearchParams();
    if (ref) params.set('ref', ref);
    if (format) params.set('format', format);
    return `/api/v1/repos/${owner}/${repo}/archive?${params.toString()}`;
  },

  async getBlob(
    owner: string,
    repo: string,
    ref: string,
    path: string,
    options?: { signal?: AbortSignal }
  ) {
    return fetchJSON<{ size: number; content: string; is_binary: boolean; truncated?: boolean }>(
      `/api/v1/repos/${owner}/${repo}/blob?ref=${encodeURIComponent(ref)}&path=${encodeURIComponent(path)}`,
      { signal: options?.signal }
    );
  },

  async getCommits(owner: string, repo: string, ref?: string, limit?: number) {
    const params = new URLSearchParams();
    if (ref) params.set('ref', ref);
    if (limit && limit > 0) params.set('limit', String(limit));
    const qs = params.toString();
    const url = qs ? `/api/v1/repos/${owner}/${repo}/commits?${qs}` : `/api/v1/repos/${owner}/${repo}/commits`;
    return fetchJSON<Commit[]>(url);
  },

  async revertCommit(
    owner: string,
    repo: string,
    sha: string,
    data: { branch?: string; new_branch?: string; message?: string }
  ) {
    return fetchJSON<{ message: string; sha: string; branch: string }>(
      `/api/v1/repos/${owner}/${repo}/commits/${encodeURIComponent(sha)}/revert`,
      {
        method: 'POST',
        body: JSON.stringify(data),
      }
    );
  },

  async deleteHeadCommit(owner: string, repo: string, sha: string, branch?: string) {
    const qs = branch ? `?branch=${encodeURIComponent(branch)}` : '';
    return fetchJSON<{ message: string; branch: string; new_head: string }>(
      `/api/v1/repos/${owner}/${repo}/commits/${encodeURIComponent(sha)}${qs}`,
      {
        method: 'DELETE',
      }
    );
  },

  async getCommitDiff(owner: string, repo: string, sha: string) {
    return fetchJSON<CommitDiff>(`/api/v1/repos/${owner}/${repo}/commits/${sha}`);
  },

  async getBranches(owner: string, repo: string) {
    return fetchJSON<string[]>(`/api/v1/repos/${owner}/${repo}/branches`);
  },

  async getBranchDetails(owner: string, repo: string) {
    return fetchJSON<BranchDetail[]>(`/api/v1/repos/${owner}/${repo}/branches?detail=true`);
  },

  async createBranch(owner: string, repo: string, branchName: string, baseRef?: string, secretScanMode?: string) {
    return fetchJSON<{ message: string; branch?: string }>(`/api/v1/repos/${owner}/${repo}/branches`, {
      method: 'POST',
      body: JSON.stringify({
        branch_name: branchName,
        base_ref: baseRef,
        secret_scan_mode: secretScanMode && secretScanMode !== 'inherit' ? secretScanMode : undefined,
      }),
    });
  },

  async deleteBranch(owner: string, repo: string, branchName: string) {
    const encoded = branchName.split('/').map(encodeURIComponent).join('/');
    const res = await fetchJSON<{ message: string }>(`/api/v1/repos/${owner}/${repo}/branches/${encoded}`, {
      method: 'DELETE',
    });
    this.clearRepoCache(owner, repo);
    return res;
  },

  // Online File Operations
  async saveFile(
    owner: string,
    repo: string,
    filePath: string,
    data: { branch?: string; new_branch?: string; content: string; message: string }
  ) {
    return fetchJSON<{ message: string; commit_sha: string; branch: string; file_path: string }>(
      `/api/v1/repos/${owner}/${repo}/contents/${filePath}`,
      {
        method: 'POST',
        body: JSON.stringify(data),
      }
    );
  },

  async deleteFile(
    owner: string,
    repo: string,
    filePath: string,
    data: { branch?: string; new_branch?: string; message: string }
  ) {
    return fetchJSON<{ message: string; commit_sha: string; branch: string; file_path: string }>(
      `/api/v1/repos/${owner}/${repo}/contents/${filePath}`,
      {
        method: 'DELETE',
        body: JSON.stringify(data),
      }
    );
  },

  async uploadFiles(owner: string, repo: string, formData: FormData) {
    const res = await fetch(`/api/v1/repos/${owner}/${repo}/upload`, {
      method: 'POST',
      body: formData,
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(err.error || `HTTP ${res.status}`);
    }
    return res.json() as Promise<{ message: string; commit_sha: string; branch: string; num_files: number }>;
  },

  // Issues
  async listIssues(owner: string, repo: string, state: 'open' | 'closed' = 'open', assignee?: string) {
    let url = `/api/v1/repos/${owner}/${repo}/issues?state=${state}`;
    if (assignee) {
      url += `&assignee=${encodeURIComponent(assignee)}`;
    }
    return fetchJSON<Issue[]>(url);
  },

  async createIssue(
    owner: string,
    repo: string,
    data: {
      title: string;
      content: string;
      assignee?: string;
      reviewer?: string;
      issue_type?: string;
      priority?: string;
      story_points?: number;
      sprint_id?: number;
      status_column?: string;
      due_date?: string;
      labels?: string;
    }
  ) {
    return fetchJSON<Issue>(`/api/v1/repos/${owner}/${repo}/issues`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async listSprints(owner: string, repo: string) {
    return fetchJSON<{ sprints: Sprint[]; issues: Issue[] }>(`/api/v1/repos/${owner}/${repo}/sprints`);
  },

  async createSprint(owner: string, repo: string, data: { name: string; goal?: string; start_date?: string; end_date?: string }) {
    return fetchJSON<Sprint>(`/api/v1/repos/${owner}/${repo}/sprints`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async startSprint(owner: string, repo: string, sprintId: number) {
    return fetchJSON<Sprint>(`/api/v1/repos/${owner}/${repo}/sprints/${sprintId}/start`, {
      method: 'POST',
    });
  },

  async completeSprint(owner: string, repo: string, sprintId: number, rolloverSprintId?: number | null) {
    return fetchJSON<Sprint>(`/api/v1/repos/${owner}/${repo}/sprints/${sprintId}/complete`, {
      method: 'POST',
      body: JSON.stringify({ rollover_sprint_id: rolloverSprintId || undefined }),
    });
  },

  async updateIssueTicket(
    owner: string,
    repo: string,
    index: number,
    data: Partial<{
      issue_type: string;
      priority: string;
      story_points: number;
      sprint_id: number;
      clear_sprint: boolean;
      status_column: string;
      due_date: string;
      labels: string;
      reviewer: string;
    }>
  ) {
    return fetchJSON<Issue>(`/api/v1/repos/${owner}/${repo}/issues/${index}/ticket`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  },

  async reviewIssueTicket(
    owner: string,
    repo: string,
    index: number,
    data: {
      action: 'approve' | 'request_changes';
      target_column?: 'in_progress' | 'todo' | 'backlog';
      comment?: string;
    }
  ) {
    return fetchJSON<Issue>(`/api/v1/repos/${owner}/${repo}/issues/${index}/review`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async getSprintReport(owner: string, repo: string, sprintId: number, date?: string) {
    const q = date ? `?date=${encodeURIComponent(date)}` : '';
    return fetchJSON<SprintReport>(`/api/v1/repos/${owner}/${repo}/sprints/${sprintId}/report${q}`);
  },

  async listOrgSprints(org: string) {
    return fetchJSON<{ sprints: Sprint[]; issues: Issue[]; repos: Repository[]; can_write: boolean }>(
      `/api/v1/orgs/${encodeURIComponent(org)}/sprints`
    );
  },

  async createOrgSprint(org: string, data: { name: string; goal?: string; start_date?: string; end_date?: string }) {
    return fetchJSON<Sprint>(`/api/v1/orgs/${encodeURIComponent(org)}/sprints`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async startOrgSprint(org: string, sprintId: number) {
    return fetchJSON<Sprint>(`/api/v1/orgs/${encodeURIComponent(org)}/sprints/${sprintId}/start`, {
      method: 'POST',
    });
  },

  async completeOrgSprint(org: string, sprintId: number, rolloverSprintId?: number | null) {
    return fetchJSON<Sprint>(`/api/v1/orgs/${encodeURIComponent(org)}/sprints/${sprintId}/complete`, {
      method: 'POST',
      body: JSON.stringify({ rollover_sprint_id: rolloverSprintId || undefined }),
    });
  },

  async getOrgSprintReport(org: string, sprintId: number, date?: string) {
    const q = date ? `?date=${encodeURIComponent(date)}` : '';
    return fetchJSON<SprintReport>(`/api/v1/orgs/${encodeURIComponent(org)}/sprints/${sprintId}/report${q}`);
  },

  async getIssue(owner: string, repo: string, index: number) {
    return fetchJSON<Issue>(`/api/v1/repos/${owner}/${repo}/issues/${index}`);
  },

  async updateIssue(owner: string, repo: string, index: number, closed?: boolean, assignee?: string | null) {
    const payload: any = {};
    if (closed !== undefined) payload.closed = closed;
    if (assignee !== undefined) payload.assignee = assignee;
    return fetchJSON<Issue>(`/api/v1/repos/${owner}/${repo}/issues/${index}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  async assignIssue(owner: string, repo: string, index: number, assignee: string | null) {
    return fetchJSON<Issue>(`/api/v1/repos/${owner}/${repo}/issues/${index}/assignee`, {
      method: 'PUT',
      body: JSON.stringify({ assignee: assignee || '' }),
    });
  },

  async listRepoAssignees(owner: string, repo: string) {
    return fetchJSON<User[]>(`/api/v1/repos/${owner}/${repo}/assignees`);
  },

  async listComments(owner: string, repo: string, index: number) {
    return fetchJSON<Comment[]>(`/api/v1/repos/${owner}/${repo}/issues/${index}/comments`);
  },

  async addComment(owner: string, repo: string, index: number, content: string) {
    return fetchJSON<Comment>(`/api/v1/repos/${owner}/${repo}/issues/${index}/comments`, {
      method: 'POST',
      body: JSON.stringify({ content }),
    });
  },

  // Pull Requests
  async listPulls(owner: string, repo: string, state: 'open' | 'closed' = 'open') {
    return fetchJSON<PullRequest[]>(`/api/v1/repos/${owner}/${repo}/pulls?state=${state}`);
  },

  async createPull(owner: string, repo: string, data: { title: string; content: string; head_branch: string; base_branch: string }) {
    return fetchJSON<PullRequest>(`/api/v1/repos/${owner}/${repo}/pulls`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async getPull(owner: string, repo: string, index: number) {
    return fetchJSON<PullRequest>(`/api/v1/repos/${owner}/${repo}/pulls/${index}`);
  },

  async getPullDiff(owner: string, repo: string, index: number) {
    return fetchJSON<{ base_branch: string; head_branch: string; files: FileDiff[]; mergeable: boolean }>(
      `/api/v1/repos/${owner}/${repo}/pulls/${index}/diff`
    );
  },

  async compareBranches(owner: string, repo: string, base: string, head: string) {
    return fetchJSON<{ base_branch: string; head_branch: string; commits: Commit[]; files: FileDiff[]; mergeable: boolean }>(
      `/api/v1/repos/${owner}/${repo}/compare?base=${encodeURIComponent(base)}&head=${encodeURIComponent(head)}`
    );
  },

  async mergePull(owner: string, repo: string, index: number, mergeStyle: 'merge' | 'squash' | 'rebase' = 'merge', otpCode?: string) {
    return fetchJSON<{ message: string; merge_commit_sha: string }>(`/api/v1/repos/${owner}/${repo}/pulls/${index}/merge`, {
      method: 'POST',
      body: JSON.stringify({ merge_style: mergeStyle, otp_code: otpCode || undefined }),
    });
  },

  async requestPullOTP(owner: string, repo: string, index: number, channel: 'email' | 'mobile' = 'email', target?: string) {
    return fetchJSON<{
      sent: boolean;
      channel: 'email' | 'mobile';
      masked_target: string;
      delivery_mode: 'smtp' | 'webhook' | 'local_log';
      expires_at: string;
      dev_otp?: string;
    }>(`/api/v1/repos/${owner}/${repo}/pulls/${index}/otp/request`, {
      method: 'POST',
      body: JSON.stringify({ channel, target: target || undefined }),
    });
  },

  async listPullReviews(owner: string, repo: string, index: number) {
    return fetchJSON<PullReview[]>(`/api/v1/repos/${owner}/${repo}/pulls/${index}/reviews`);
  },

  async createPullReview(owner: string, repo: string, index: number, data: { state: 'APPROVED' | 'CHANGES_REQUESTED' | 'COMMENTED'; content?: string }) {
    return fetchJSON<PullReview>(`/api/v1/repos/${owner}/${repo}/pulls/${index}/reviews`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async listPullReviewComments(owner: string, repo: string, index: number) {
    return fetchJSON<PullReviewComment[]>(`/api/v1/repos/${owner}/${repo}/pulls/${index}/reviews/comments`);
  },

  async addPullReviewComment(
    owner: string,
    repo: string,
    index: number,
    data: { review_id?: number; file_path: string; line_number: number; diff_hunk?: string; content: string }
  ) {
    return fetchJSON<PullReviewComment>(`/api/v1/repos/${owner}/${repo}/pulls/${index}/reviews/comments`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  // Settings: Tokens & SSH Keys
  async listTokens() {
    return fetchJSON<AccessToken[]>('/api/v1/user/tokens');
  },

  async createToken(name: string, scopes: string = 'repo,user') {
    return fetchJSON<{ token: AccessToken; raw_token: string }>('/api/v1/user/tokens', {
      method: 'POST',
      body: JSON.stringify({ name, scopes }),
    });
  },

  async deleteToken(id: number) {
    return fetchJSON<{ message: string }>(`/api/v1/user/tokens/${id}`, { method: 'DELETE' });
  },

  async listSSHKeys() {
    return fetchJSON<SSHKey[]>('/api/v1/user/keys');
  },

  async createSSHKey(title: string, key: string) {
    return fetchJSON<SSHKey>('/api/v1/user/keys', {
      method: 'POST',
      body: JSON.stringify({ title, key }),
    });
  },

  async deleteSSHKey(id: number) {
    return fetchJSON<{ message: string }>(`/api/v1/user/keys/${id}`, { method: 'DELETE' });
  },

  async getUserProfile(username: string) {
    return fetchJSON<{
      user: User;
      repositories: Repository[];
      activities?: Activity[];
      organizations?: Organization[];
      starred?: Repository[];
      is_org?: boolean;
      organization?: Organization;
      followers_count?: number;
      following_count?: number;
      is_following?: boolean;
    }>(`/api/v1/users/${username}`);
  },

  async followUser(username: string) {
    return fetchJSON<{ message: string; following: boolean; followers_count: number }>(`/api/v1/user/following/${username}`, {
      method: 'POST',
    });
  },

  async unfollowUser(username: string) {
    return fetchJSON<{ message: string; following: boolean; followers_count: number }>(`/api/v1/user/following/${username}`, {
      method: 'DELETE',
    });
  },

  async checkFollowing(username: string) {
    return fetchJSON<{ following: boolean }>(`/api/v1/user/following/${username}`);
  },

  async listFollowers(username: string) {
    return fetchJSON<User[]>(`/api/v1/users/${username}/followers`);
  },

  async listFollowing(username: string) {
    return fetchJSON<User[]>(`/api/v1/users/${username}/following`);
  },

  async updateUserSettings(data: {
    full_name?: string;
    email?: string;
    bio?: string;
    location?: string;
    website?: string;
    avatar_url?: string;
  }) {
    return fetchJSON<User>('/api/v1/user/settings', {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  async updateUserPassword(data: { old_password: string; new_password: string }) {
    return fetchJSON<{ message: string }>('/api/v1/user/password', {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  // Wiki
  async listWikiPages(owner: string, repo: string) {
    return fetchJSON<WikiPageMeta[]>(`/api/v1/repos/${owner}/${repo}/wiki/pages`);
  },

  async getWikiPage(owner: string, repo: string, slug: string) {
    return fetchJSON<WikiPage>(`/api/v1/repos/${owner}/${repo}/wiki/pages/${encodeURIComponent(slug)}`);
  },

  async saveWikiPage(owner: string, repo: string, data: { slug: string; title: string; content: string; message?: string }) {
    return fetchJSON<WikiPage>(`/api/v1/repos/${owner}/${repo}/wiki/pages`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async deleteWikiPage(owner: string, repo: string, slug: string) {
    return fetchJSON<{ message: string }>(`/api/v1/repos/${owner}/${repo}/wiki/pages/${encodeURIComponent(slug)}`, {
      method: 'DELETE',
    });
  },

  async getWikiPageHistory(owner: string, repo: string, slug: string) {
    return fetchJSON<Commit[]>(`/api/v1/repos/${owner}/${repo}/wiki/pages/${encodeURIComponent(slug)}/history`);
  },

  // ProGit Pages & Repository Settings
  async getPagesConfig(owner: string, repo: string) {
    return fetchJSON<PagesConfig>(`/api/v1/repos/${owner}/${repo}/pages`);
  },

  async updatePagesConfig(owner: string, repo: string, data: { enable_pages: boolean; pages_branch: string; pages_folder: string }) {
    const res = await fetchJSON<{ message: string; repository: Repository; pages_url: string }>(`/api/v1/repos/${owner}/${repo}/pages`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
    this.clearRepoCache(owner, repo);
    return res;
  },

  async updateRepoSettings(owner: string, repo: string, data: {
    description?: string;
    default_branch?: string;
    is_private?: boolean;
    enable_wiki?: boolean;
    enable_pages?: boolean;
    enable_packages?: boolean;
    enable_projects?: boolean;
    enable_actions?: boolean;
    pages_branch?: string;
    pages_folder?: string;
    allow_download_and_pulls?: boolean;
    secret_scan_enabled?: boolean;
    secret_scan_severity?: string;
    secret_scan_block?: boolean;
    repo_type?: 'development' | 'executive';
  }) {
    const res = await fetchJSON<Repository>(`/api/v1/repos/${owner}/${repo}/settings`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
    this.clearRepoCache(owner, repo);
    return res;
  },

  // Installation
  async getInstallStatus() {
    return fetchJSON<{
      install_locked: boolean;
      users_count: number;
      app_name: string;
      domain: string;
      http_port: number;
      https_port?: number;
      protocol?: string;
      root_url: string;
      database_path: string;
      repositories_path: string;
      ssh_port: number;
      enable_registry?: boolean;
      enable_artifactory?: boolean;
      enable_pages?: boolean;
      enable_forms?: boolean;
      enable_studio?: boolean;
      enable_sprints?: boolean;
      enable_landing_page?: boolean;
    }>('/api/v1/install/status');
  },

  async install(data: {
    app_name: string;
    domain: string;
    http_port: number;
    https_port?: number;
    protocol?: string;
    root_url: string;
    admin_username: string;
    admin_email: string;
    admin_password: string;
    enable_registry?: boolean;
    enable_artifactory?: boolean;
    enable_pages?: boolean;
    enable_forms?: boolean;
    enable_studio?: boolean;
    enable_sprints?: boolean;
    enable_landing_page?: boolean;
  }) {
    return fetchJSON<{ message: string; token: string; user: User }>('/api/v1/install', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  // Admin
  async getAdminStats() {
    return fetchJSON<{
      users_count: number;
      repositories_count: number;
      uptime: string;
      database_path: string;
      repositories_path: string;
      ssh_enabled: boolean;
      ssh_port: number;
      domain: string;
      http_port: number;
      root_url: string;
      app_name: string;
      go_version: string;
      num_goroutines: number;
      memory_alloc_mb: number;
      memory_sys_mb: number;
      active_sessions_count: number;
      install_locked: boolean;
      default_branch: string;
      default_repo_max_creation_limit: number;
      default_org_max_creation_limit: number;
      enable_toolbox?: boolean;
      enable_toolbox_dns?: boolean;
      disabled_toolbox_tools?: string[];
      enable_vault?: boolean;
      enable_registry?: boolean;
      enable_artifactory?: boolean;
      enable_pages?: boolean;
      enable_forms?: boolean;
      enable_studio?: boolean;
      enable_sprints?: boolean;
      enable_landing_page?: boolean;
    }>('/api/v1/admin/stats');
  },

  async getAdminAuditLogs(params?: { q?: string; op_type?: string; limit?: number }) {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    if (params?.op_type) qs.set('op_type', params.op_type);
    if (params?.limit) qs.set('limit', String(params.limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return fetchJSON<{ logs: Activity[]; total: number }>(`/api/v1/admin/audit-logs${suffix}`);
  },

  async updateAdminConfig(config: {
    app_name?: string;
    domain?: string;
    root_url?: string;
    ssh_port?: number;
    http_port?: number;
    default_branch?: string;
    default_repo_max_creation_limit?: number;
    default_org_max_creation_limit?: number;
    enable_toolbox?: boolean;
    enable_toolbox_dns?: boolean;
    disabled_toolbox_tools?: string[];
    enable_vault?: boolean;
    enable_registry?: boolean;
    enable_artifactory?: boolean;
    enable_pages?: boolean;
    enable_forms?: boolean;
    enable_studio?: boolean;
    enable_sprints?: boolean;
    enable_landing_page?: boolean;
  }) {
    return fetchJSON<{
      message: string;
      app_name: string;
      domain: string;
      root_url: string;
      ssh_port: number;
      http_port: number;
      default_branch?: string;
      default_repo_max_creation_limit?: number;
      default_org_max_creation_limit?: number;
      enable_toolbox?: boolean;
      enable_toolbox_dns?: boolean;
      disabled_toolbox_tools?: string[];
      enable_vault?: boolean;
      enable_registry?: boolean;
      enable_artifactory?: boolean;
      enable_pages?: boolean;
      enable_forms?: boolean;
      enable_studio?: boolean;
      enable_sprints?: boolean;
      enable_landing_page?: boolean;
    }>('/api/v1/admin/config', {
      method: 'PUT',
      body: JSON.stringify(config),
    });
  },

  async getAdminOIDCConfig() {
    return fetchJSON<{
      enabled: boolean;
      active: boolean;
      provider: string;
      display_name: string;
      client_id: string;
      client_secret_set: boolean;
      issuer_url: string;
      auth_url: string;
      token_url: string;
      userinfo_url: string;
      scopes: string;
      allowed_domains: string;
      auto_provision: boolean;
      callback_url: string;
      discovered: boolean;
      resolved_auth_url: string;
      resolved_token_url: string;
      resolved_userinfo_url: string;
    }>('/api/v1/admin/oidc');
  },

  async updateAdminOIDCConfig(payload: {
    enabled: boolean;
    provider: string;
    display_name: string;
    client_id: string;
    client_secret?: string;
    clear_client_secret?: boolean;
    issuer_url?: string;
    auth_url?: string;
    token_url?: string;
    userinfo_url?: string;
    scopes?: string;
    allowed_domains?: string;
    auto_provision: boolean;
  }) {
    return fetchJSON<{
      message: string;
      enabled: boolean;
      active: boolean;
      provider: string;
      display_name: string;
      client_id: string;
      client_secret_set: boolean;
      issuer_url: string;
      auth_url: string;
      token_url: string;
      userinfo_url: string;
      scopes: string;
      allowed_domains: string;
      auto_provision: boolean;
      callback_url: string;
      discovered: boolean;
      resolved_auth_url: string;
      resolved_token_url: string;
      resolved_userinfo_url: string;
    }>('/api/v1/admin/oidc', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  async testAdminOIDCDiscovery(issuer_url: string) {
    return fetchJSON<{
      message: string;
      issuer: string;
      authorization_endpoint: string;
      token_endpoint: string;
      userinfo_endpoint: string;
      scopes_supported?: string[];
    }>('/api/v1/admin/oidc/discover', {
      method: 'POST',
      body: JSON.stringify({ issuer_url }),
    });
  },

  async getAdminUsers(q?: string, limit?: number, offset?: number) {
    const params = new URLSearchParams();
    if (q && q.trim()) params.set('q', q.trim());
    if (limit !== undefined) params.set('limit', String(limit));
    if (offset !== undefined) params.set('offset', String(offset));
    const qs = params.toString();
    return fetchJSON<User[]>(`/api/v1/admin/users${qs ? `?${qs}` : ''}`);
  },

  async adminCreateUser(data: {
    username: string;
    email: string;
    password: string;
    full_name: string;
    is_admin: boolean;
    can_download?: boolean;
    max_repo_creation?: number;
    max_org_creation?: number;
  }) {
    return fetchJSON<User>('/api/v1/admin/users', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async adminUpdateUser(id: number, data: { is_admin?: boolean; is_active?: boolean; can_download?: boolean; max_repo_creation?: number; max_org_creation?: number }) {
    return fetchJSON<User>(`/api/v1/admin/users/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  },

  async adminDeleteUser(id: number) {
    return fetchJSON<{ message: string }>(`/api/v1/admin/users/${id}`, {
      method: 'DELETE',
    });
  },

  async getAdminRepos(q?: string, visibility?: string, limit?: number, offset?: number) {
    const params = new URLSearchParams();
    if (q && q.trim()) params.set('q', q.trim());
    if (visibility && visibility !== 'all') params.set('visibility', visibility);
    if (limit !== undefined) params.set('limit', String(limit));
    if (offset !== undefined) params.set('offset', String(offset));
    const qs = params.toString();
    return fetchJSON<Repository[]>(`/api/v1/admin/repos${qs ? `?${qs}` : ''}`);
  },

  async getAdminReposPage(q?: string, visibility?: string, limit = 20, offset = 0): Promise<{ repos: Repository[]; total: number }> {
    const params = new URLSearchParams();
    if (q && q.trim()) params.set('q', q.trim());
    if (visibility && visibility !== 'all') params.set('visibility', visibility);
    params.set('limit', String(limit));
    params.set('offset', String(offset));
    const token = localStorage.getItem('progit_token');
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const res = await fetch(`/api/v1/admin/repos?${params.toString()}`, { headers, credentials: 'include' });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error((errData as any).error || `Request failed: ${res.status}`);
    }
    const repos: Repository[] = await res.json();
    const totalHeader = res.headers.get('X-Total-Count');
    const total = totalHeader !== null ? parseInt(totalHeader, 10) : repos.length;
    return { repos: repos || [], total: isNaN(total) ? repos.length : total };
  },

  async adminArchiveRepo(id: number, isArchived: boolean) {
    return fetchJSON<Repository>(`/api/v1/admin/repos/${id}/archive`, {
      method: 'PATCH',
      body: JSON.stringify({ is_archived: isArchived }),
    });
  },

  async adminDeleteRepo(id: number) {
    return fetchJSON<{ message: string }>(`/api/v1/admin/repos/${id}`, {
      method: 'DELETE',
    });
  },

  async getAdminGitOverview() {
    return fetchJSON<AdminGitOverview>('/api/v1/admin/git');
  },

  async inspectAdminGitRepo(id: number) {
    return fetchJSON<AdminGitInspectResponse>(`/api/v1/admin/git/repos/${id}`);
  },

  async runAdminGitMaintenance(
    operation: 'gc' | 'repack' | 'prune' | 'fsck' | 'update_server_info' | 'gc_all',
    repoId?: number
  ) {
    return fetchJSON<{
      message: string;
      operation: string;
      target?: string;
      size_bytes?: number;
      output?: string;
      processed?: number;
      failed?: number;
      freed_bytes?: number;
    }>('/api/v1/admin/git/maintenance', {
      method: 'POST',
      body: JSON.stringify({ operation, ...(repoId ? { repo_id: repoId } : {}) }),
    });
  },

  async adminRunMaintenance(operation: 'checkpoint_wal' | 'vacuum') {
    return fetchJSON<{ message: string }>('/api/v1/admin/maintenance', {
      method: 'POST',
      body: JSON.stringify({ operation }),
    });
  },

  async getHealth() {
    return fetchJSON<{ status: string; uptime: string; database: string; default_branch?: string }>('/api/health');
  },

  // Collaborators
  async getCollaborators(owner: string, repo: string) {
    return fetchJSON<CollaboratorUser[]>(`/api/v1/repos/${owner}/${repo}/collaborators`);
  },

  async addCollaborator(owner: string, repo: string, username: string, mode: string = 'write') {
    return fetchJSON<{ message: string; username: string; mode: string; invited?: boolean }>(
      `/api/v1/repos/${owner}/${repo}/collaborators/${username}`,
      {
        method: 'PUT',
        body: JSON.stringify({ mode }),
      }
    );
  },

  async removeCollaborator(owner: string, repo: string, username: string) {
    return fetchJSON<{ message: string }>(`/api/v1/repos/${owner}/${repo}/collaborators/${username}`, {
      method: 'DELETE',
    });
  },

  // Webhooks
  async listWebhooks(owner: string, repo: string) {
    return fetchJSON<Webhook[]>(`/api/v1/repos/${owner}/${repo}/hooks`);
  },

  async createWebhook(owner: string, repo: string, data: { url: string; secret?: string; content_type?: string; events?: string; is_active?: boolean }) {
    return fetchJSON<Webhook>(`/api/v1/repos/${owner}/${repo}/hooks`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async getWebhook(owner: string, repo: string, id: number) {
    return fetchJSON<Webhook>(`/api/v1/repos/${owner}/${repo}/hooks/${id}`);
  },

  async updateWebhook(owner: string, repo: string, id: number, data: { url?: string; secret?: string; content_type?: string; events?: string; is_active?: boolean }) {
    return fetchJSON<Webhook>(`/api/v1/repos/${owner}/${repo}/hooks/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  },

  async deleteWebhook(owner: string, repo: string, id: number) {
    return fetchJSON<{ message: string }>(`/api/v1/repos/${owner}/${repo}/hooks/${id}`, {
      method: 'DELETE',
    });
  },

  async testWebhook(owner: string, repo: string, id: number) {
    return fetchJSON<{ message: string; delivery: WebhookDelivery }>(`/api/v1/repos/${owner}/${repo}/hooks/${id}/test`, {
      method: 'POST',
    });
  },

  async listWebhookDeliveries(owner: string, repo: string, id: number) {
    return fetchJSON<WebhookDelivery[]>(`/api/v1/repos/${owner}/${repo}/hooks/${id}/deliveries`);
  },

  // Danger Zone Actions
  async changeRepoVisibility(owner: string, repo: string, isPrivate: boolean) {
    return fetchJSON<{ message: string; is_private: boolean; repository: Repository }>(
      `/api/v1/repos/${owner}/${repo}/visibility`,
      {
        method: 'POST',
        body: JSON.stringify({ is_private: isPrivate }),
      }
    );
  },

  async toggleRepoArchive(owner: string, repo: string, archive: boolean) {
    return fetchJSON<{ message: string; is_archived: boolean; repository: Repository }>(
      `/api/v1/repos/${owner}/${repo}/archive`,
      {
        method: 'POST',
        body: JSON.stringify({ archive }),
      }
    );
  },

  async transferRepo(owner: string, repo: string, newOwner: string) {
    return fetchJSON<{ message: string; new_owner: string; redirect_url: string; repository: Repository }>(
      `/api/v1/repos/${owner}/${repo}/transfer`,
      {
        method: 'POST',
        body: JSON.stringify({ new_owner: newOwner }),
      }
    );
  },

  // Organizations
  async createOrg(data: { name: string; full_name?: string; description?: string; location?: string; website?: string }) {
    return fetchJSON<Organization>('/api/v1/orgs', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async listOrgs() {
    return fetchJSON<Organization[]>('/api/v1/orgs');
  },

  async listUserOrgs() {
    return fetchJSON<Organization[]>('/api/v1/user/orgs');
  },

  async getOrg(name: string) {
    return fetchJSON<{ organization: Organization; is_member: boolean; is_admin: boolean }>(`/api/v1/orgs/${name}`);
  },

  async updateOrg(name: string, data: { full_name?: string; description?: string; location?: string; website?: string; avatar_url?: string }) {
    return fetchJSON<{ organization: Organization; message: string }>(`/api/v1/orgs/${name}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  },

  async deleteOrg(name: string) {
    return fetchJSON<{ message: string }>(`/api/v1/orgs/${encodeURIComponent(name)}`, {
      method: 'DELETE',
    });
  },

  async listOrgMembers(orgName: string) {
    return fetchJSON<OrgMember[]>(`/api/v1/orgs/${orgName}/members`);
  },

  async addOrgMember(orgName: string, username: string, role: string = 'member') {
    return fetchJSON<{ message: string; username: string; role: string; invited?: boolean }>(`/api/v1/orgs/${orgName}/members`, {
      method: 'POST',
      body: JSON.stringify({ username, role }),
    });
  },

  async removeOrgMember(orgName: string, username: string) {
    return fetchJSON<{ message: string }>(`/api/v1/orgs/${orgName}/members/${username}`, {
      method: 'DELETE',
    });
  },

  async listOrgTeams(orgName: string) {
    return fetchJSON<Team[]>(`/api/v1/orgs/${orgName}/teams`);
  },

  async createOrgTeam(orgName: string, data: { name: string; description?: string; permission: string }) {
    return fetchJSON<Team>(`/api/v1/orgs/${orgName}/teams`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async listOrgRepos(orgName: string) {
    return fetchJSON<Repository[]>(`/api/v1/orgs/${orgName}/repos`);
  },

  // Projects (Kanban Boards)
  async listProjects(owner: string, repo: string) {
    return fetchJSON<Project[]>(`/api/v1/repos/${owner}/${repo}/projects`);
  },

  async createProject(owner: string, repo: string, data: { title: string; description?: string }) {
    return fetchJSON<Project>(`/api/v1/repos/${owner}/${repo}/projects`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async getProject(owner: string, repo: string, id: number) {
    return fetchJSON<Project>(`/api/v1/repos/${owner}/${repo}/projects/${id}`);
  },

  async updateProject(owner: string, repo: string, id: number, data: { title: string; description?: string; is_closed?: boolean }) {
    return fetchJSON<Project>(`/api/v1/repos/${owner}/${repo}/projects/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  async deleteProject(owner: string, repo: string, id: number) {
    return fetchJSON<{ message: string }>(`/api/v1/repos/${owner}/${repo}/projects/${id}`, {
      method: 'DELETE',
    });
  },

  async createProjectColumn(owner: string, repo: string, projectId: number, data: { title: string; order_num: number }) {
    return fetchJSON<ProjectColumn>(`/api/v1/repos/${owner}/${repo}/projects/${projectId}/columns`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async updateProjectColumn(owner: string, repo: string, projectId: number, columnId: number, data: { title: string; order_num?: number }) {
    return fetchJSON<{ message: string }>(`/api/v1/repos/${owner}/${repo}/projects/${projectId}/columns/${columnId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  async deleteProjectColumn(owner: string, repo: string, projectId: number, columnId: number) {
    return fetchJSON<{ message: string }>(`/api/v1/repos/${owner}/${repo}/projects/${projectId}/columns/${columnId}`, {
      method: 'DELETE',
    });
  },

  async createProjectCard(owner: string, repo: string, projectId: number, data: { column_id: number; issue_id?: number; content: string; order_num: number }) {
    return fetchJSON<ProjectCard>(`/api/v1/repos/${owner}/${repo}/projects/${projectId}/cards`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async moveProjectCard(owner: string, repo: string, projectId: number, cardId: number, data: { column_id?: number; order_num?: number; content?: string }) {
    return fetchJSON<{ message: string }>(`/api/v1/repos/${owner}/${repo}/projects/${projectId}/cards/${cardId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  async updateProjectCard(owner: string, repo: string, projectId: number, cardId: number, data: { column_id?: number; order_num?: number; content?: string }) {
    return fetchJSON<{ message: string }>(`/api/v1/repos/${owner}/${repo}/projects/${projectId}/cards/${cardId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  async deleteProjectCard(owner: string, repo: string, projectId: number, cardId: number) {
    return fetchJSON<{ message: string }>(`/api/v1/repos/${owner}/${repo}/projects/${projectId}/cards/${cardId}`, {
      method: 'DELETE',
    });
  },

  // Direct Messaging (Developer Communication)
  async sendMessage(data: { recipient_username: string; subject?: string; content: string }) {
    return fetchJSON<Message>('/api/v1/messages', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async listInboxMessages() {
    return fetchJSON<Message[]>('/api/v1/messages/inbox');
  },

  async listSentMessages() {
    return fetchJSON<Message[]>('/api/v1/messages/sent');
  },

  async getFeatures() {
    return fetchJSON<{
      messaging_enabled: boolean;
      toolbox_enabled?: boolean;
      toolbox_dns_enabled?: boolean;
      disabled_toolbox_tools?: string[];
      vault_enabled?: boolean;
      registry_enabled?: boolean;
      artifactory_enabled?: boolean;
      pages_enabled?: boolean;
      forms_enabled?: boolean;
      studio_enabled?: boolean;
      sprints_enabled?: boolean;
      landing_page_enabled?: boolean;
    }>('/api/v1/features');
  },

  // ProGit Docs & Decks Studio (with Offline Browser Cache)
  async listStudioItems() {
    return fetchJSON<{ items: StudioItem[] }>('/api/v1/studio/items');
  },

  async createStudioItem(data: {
    kind: 'doc' | 'deck' | 'file';
    title: string;
    slug?: string;
    summary?: string;
    folder?: string;
    content: string;
    theme?: string;
    is_public?: boolean;
  }) {
    return fetchJSON<{ item: StudioItem }>('/api/v1/studio/items', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async getStudioItem(owner: string, slug: string) {
    return fetchJSON<{ item: StudioItem }>(`/api/v1/studio/items/${encodeURIComponent(owner)}/${encodeURIComponent(slug)}`);
  },

  async updateStudioItem(
    owner: string,
    slug: string,
    data: {
      title?: string;
      summary?: string;
      folder?: string;
      content?: string;
      theme?: string;
      is_public?: boolean;
      expected_version?: number;
      commit_message?: string;
    }
  ) {
    const res = await fetch(`/api/v1/studio/items/${encodeURIComponent(owner)}/${encodeURIComponent(slug)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(data),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err: any = new Error(json.error || `HTTP ${res.status}`);
      err.status = res.status;
      err.serverItem = json.server_item;
      throw err;
    }
    return json as { item: StudioItem };
  },

  async deleteStudioItem(owner: string, slug: string) {
    return fetchJSON<{ deleted: boolean }>(`/api/v1/studio/items/${encodeURIComponent(owner)}/${encodeURIComponent(slug)}`, {
      method: 'DELETE',
    });
  },

  async getStudioItemHistory(owner: string, slug: string) {
    return fetchJSON<{ history: StudioHistoryEntry[] }>(
      `/api/v1/studio/items/${encodeURIComponent(owner)}/${encodeURIComponent(slug)}/history`
    );
  },

  // Certificate Manager & Password Vault
  async listVaultItems() {
    return fetchJSON<VaultItem[]>('/api/v1/vault');
  },

  async createVaultItem(data: {
    kind: 'password' | 'api_key' | 'certificate';
    name: string;
    username?: string;
    url?: string;
    folder?: string;
    secret?: string;
    private_key?: string;
    cert_pem?: string;
    notes?: string;
  }) {
    return fetchJSON<VaultItem>('/api/v1/vault', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async revealVaultItem(id: number) {
    return fetchJSON<{ id: number; secret: string; private_key: string }>(`/api/v1/vault/${id}/reveal`, {
      method: 'POST',
    });
  },

  async deleteVaultItem(id: number) {
    return fetchJSON<{ deleted: boolean; id: number }>(`/api/v1/vault/${id}`, {
      method: 'DELETE',
    });
  },

  // Bookmark Links
  async listBookmarks() {
    return fetchJSON<BookmarkItem[]>('/api/v1/bookmarks');
  },

  async createBookmark(data: {
    title: string;
    url: string;
    description?: string;
    folder?: string;
    tags?: string;
    is_pinned?: boolean;
  }) {
    return fetchJSON<BookmarkItem>('/api/v1/bookmarks', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async updateBookmark(
    id: number,
    data: Partial<{
      title: string;
      url: string;
      description: string;
      folder: string;
      tags: string;
      is_pinned: boolean;
    }>
  ) {
    return fetchJSON<BookmarkItem>(`/api/v1/bookmarks/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  async deleteBookmark(id: number) {
    return fetchJSON<{ deleted: boolean; id: number }>(`/api/v1/bookmarks/${id}`, {
      method: 'DELETE',
    });
  },

  // ProGit Forms (Designer, Submit & Tabular Data)
  async listForms() {
    return fetchJSON<{ forms: ProGitForm[] }>('/api/v1/forms');
  },

  async createForm(data: {
    owner?: string;
    slug?: string;
    title: string;
    description: string;
    fields: FormField[];
    design?: FormDesign;
    is_open?: boolean;
    require_auth?: boolean;
    one_per_user?: boolean;
    confirm_message?: string;
  }) {
    return fetchJSON<ProGitForm>('/api/v1/forms', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async getForm(owner: string, slug: string) {
    return fetchJSON<{ form: ProGitForm; can_manage: boolean; already_submitted: boolean }>(
      `/api/v1/forms/${encodeURIComponent(owner)}/${encodeURIComponent(slug)}`
    );
  },

  async updateForm(
    owner: string,
    slug: string,
    data: {
      title: string;
      description: string;
      fields: FormField[];
      design?: FormDesign;
      is_open: boolean;
      require_auth: boolean;
      one_per_user: boolean;
      confirm_message: string;
    }
  ) {
    return fetchJSON<ProGitForm>(`/api/v1/forms/${encodeURIComponent(owner)}/${encodeURIComponent(slug)}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  async deleteForm(owner: string, slug: string) {
    return fetchJSON<{ message: string }>(`/api/v1/forms/${encodeURIComponent(owner)}/${encodeURIComponent(slug)}`, {
      method: 'DELETE',
    });
  },

  async submitForm(owner: string, slug: string, answers: Record<string, any>) {
    return fetchJSON<{ message: string; submission: FormSubmission }>(
      `/api/v1/forms/${encodeURIComponent(owner)}/${encodeURIComponent(slug)}/submit`,
      {
        method: 'POST',
        body: JSON.stringify({ answers }),
      }
    );
  },

  async listFormResponses(owner: string, slug: string, q = '', limit = 200, offset = 0) {
    const sp = new URLSearchParams();
    if (q) sp.set('q', q);
    if (limit > 0) sp.set('limit', String(limit));
    if (offset > 0) sp.set('offset', String(offset));
    const qs = sp.toString() ? `?${sp.toString()}` : '';
    return fetchJSON<{ form: ProGitForm; submissions: FormSubmission[]; total: number }>(
      `/api/v1/forms/${encodeURIComponent(owner)}/${encodeURIComponent(slug)}/responses${qs}`
    );
  },

  async deleteFormResponse(owner: string, slug: string, id: number) {
    return fetchJSON<{ message: string }>(
      `/api/v1/forms/${encodeURIComponent(owner)}/${encodeURIComponent(slug)}/responses/${id}`,
      { method: 'DELETE' }
    );
  },

  getFormExportUrl(owner: string, slug: string, format: 'csv' | 'json') {
    return `/api/v1/forms/${encodeURIComponent(owner)}/${encodeURIComponent(slug)}/export?format=${format}`;
  },

  async lookupToolboxDNS(name: string, type: string = 'ALL') {
    const params = new URLSearchParams({ name, type });
    return fetchJSON<DNSLookupResponse>(`/api/v1/toolbox/dns?${params.toString()}`);
  },

  async getUnreadMessageCount() {
    return fetchJSON<{ unread_count: number; messaging_enabled?: boolean }>('/api/v1/messages/unread-count');
  },

  async getMessage(id: number) {
    return fetchJSON<Message>(`/api/v1/messages/${id}`);
  },

  async markMessageRead(id: number) {
    return fetchJSON<{ message: string }>(`/api/v1/messages/${id}/read`, {
      method: 'PATCH',
    });
  },

  async deleteMessage(id: number) {
    return fetchJSON<{ message: string }>(`/api/v1/messages/${id}`, {
      method: 'DELETE',
    });
  },

  async acceptMessage(id: number) {
    return fetchJSON<Message>(`/api/v1/messages/${id}/accept`, {
      method: 'POST',
    });
  },

  async rejectMessage(id: number) {
    return fetchJSON<Message>(`/api/v1/messages/${id}/reject`, {
      method: 'POST',
    });
  },

  async searchDevelopers(query: string, limit = 10) {
    const q = query.trim();
    if (!q) return [];
    return fetchJSON<User[]>(`/api/v1/developers?q=${encodeURIComponent(q)}&limit=${limit}`);
  },

  async listDevelopers(query = '', limit = 10) {
    const q = query.trim();
    if (!q) return [];
    return fetchJSON<User[]>(`/api/v1/developers?q=${encodeURIComponent(q)}&limit=${limit}`);
  },

  // P0 & P1 & P2 & P3 Features
  async getRecentPushes(owner: string, repo: string) {
    return fetchJSON<{ recent_pushes: RecentPush[] }>(`/api/v1/repos/${owner}/${repo}/recent-pushes`);
  },

  async getBlame(owner: string, repo: string, branch: string, path: string) {
    return fetchJSON<{ branch: string; path: string; lines: BlameLine[] }>(
      `/api/v1/repos/${owner}/${repo}/blame?branch=${encodeURIComponent(branch)}&path=${encodeURIComponent(path)}`
    );
  },

  async searchRepoCode(owner: string, repo: string, query: string, branch?: string) {
    const b = branch ? `&branch=${encodeURIComponent(branch)}` : '';
    return fetchJSON<{ query: string; branch: string; matches: CodeMatch[] }>(
      `/api/v1/repos/${owner}/${repo}/code-search?q=${encodeURIComponent(query)}${b}`
    );
  },

  async listBranchProtections(owner: string, repo: string) {
    return fetchJSON<BranchProtection[]>(`/api/v1/repos/${owner}/${repo}/branch-protections`);
  },

  async setBranchProtection(owner: string, repo: string, data: {
    branch_name: string;
    require_pr: boolean;
    required_approvals?: number;
    prevent_force_push: boolean;
    secret_scan_mode?: string;
    require_otp?: boolean;
  }) {
    return fetchJSON<BranchProtection>(`/api/v1/repos/${owner}/${repo}/branch-protections`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async deleteBranchProtection(owner: string, repo: string, branch: string) {
    return fetchJSON<{ message: string }>(`/api/v1/repos/${owner}/${repo}/branch-protections/${encodeURIComponent(branch)}`, {
      method: 'DELETE',
    });
  },

  async listReleases(owner: string, repo: string) {
    return fetchJSON<Release[]>(`/api/v1/repos/${owner}/${repo}/releases`);
  },

  async createRelease(
    owner: string,
    repo: string,
    data: { tag_name: string; target?: string; title: string; note: string; is_draft?: boolean; is_prerelease?: boolean }
  ) {
    return fetchJSON<Release>(`/api/v1/repos/${owner}/${repo}/releases`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async updateRelease(
    owner: string,
    repo: string,
    id: number,
    data: { title: string; note: string; is_draft?: boolean; is_prerelease?: boolean }
  ) {
    return fetchJSON<Release>(`/api/v1/repos/${owner}/${repo}/releases/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  },

  async deleteRelease(owner: string, repo: string, id: number) {
    return fetchJSON<{ message: string }>(`/api/v1/repos/${owner}/${repo}/releases/${id}`, {
      method: 'DELETE',
    });
  },

  async uploadReleaseAsset(owner: string, repo: string, releaseId: number, file: File): Promise<ReleaseAsset> {
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch(`/api/v1/repos/${owner}/${repo}/releases/${releaseId}/assets`, {
      method: 'POST',
      body: fd,
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(err.error || `HTTP ${res.status}`);
    }
    return res.json();
  },

  async deleteReleaseAsset(owner: string, repo: string, releaseId: number, assetId: number) {
    return fetchJSON<{ deleted: boolean }>(`/api/v1/repos/${owner}/${repo}/releases/${releaseId}/assets/${assetId}`, {
      method: 'DELETE',
    });
  },

  getReleaseAssetDownloadUrl(owner: string, repo: string, releaseId: number, assetId: number) {
    return `/api/v1/repos/${owner}/${repo}/releases/${releaseId}/assets/${assetId}/download`;
  },

  // Built-in CI/CD Actions & Repository Secrets
  async listActionTemplates() {
    return fetchJSON<{ templates: ActionTemplate[] }>('/api/v1/actions/templates');
  },

  async listRepoWorkflows(owner: string, repo: string, ref?: string) {
    const qs = ref ? `?ref=${encodeURIComponent(ref)}` : '';
    return fetchJSON<{ workflows: WorkflowSummary[] }>(`/api/v1/repos/${owner}/${repo}/actions/workflows${qs}`);
  },

  async listWorkflowRuns(owner: string, repo: string, params?: { branch?: string; sha?: string; pr?: number; limit?: number }) {
    const sp = new URLSearchParams();
    if (params?.branch) sp.set('branch', params.branch);
    if (params?.sha) sp.set('sha', params.sha);
    if (params?.pr && params.pr > 0) sp.set('pr', String(params.pr));
    if (params?.limit && params.limit > 0) sp.set('limit', String(params.limit));
    const qs = sp.toString() ? `?${sp.toString()}` : '';
    return fetchJSON<{ runs: WorkflowRun[] }>(`/api/v1/repos/${owner}/${repo}/actions/runs${qs}`);
  },

  async dispatchWorkflow(owner: string, repo: string, workflowPath: string, branch?: string) {
    return fetchJSON<WorkflowRun>(`/api/v1/repos/${owner}/${repo}/actions/dispatch`, {
      method: 'POST',
      body: JSON.stringify({ workflow_path: workflowPath, branch: branch || '' }),
    });
  },

  async getWorkflowRun(owner: string, repo: string, runId: number) {
    return fetchJSON<{ run: WorkflowRun; jobs: WorkflowJob[]; artifacts: WorkflowArtifact[] }>(
      `/api/v1/repos/${owner}/${repo}/actions/runs/${runId}`
    );
  },

  async cancelWorkflowRun(owner: string, repo: string, runId: number) {
    return fetchJSON<WorkflowRun>(`/api/v1/repos/${owner}/${repo}/actions/runs/${runId}/cancel`, {
      method: 'POST',
    });
  },

  async rerunWorkflow(owner: string, repo: string, runId: number) {
    return fetchJSON<WorkflowRun>(`/api/v1/repos/${owner}/${repo}/actions/runs/${runId}/rerun`, {
      method: 'POST',
    });
  },

  async listRepoSecrets(owner: string, repo: string) {
    return fetchJSON<{ secrets: RepoSecret[] }>(`/api/v1/repos/${owner}/${repo}/actions/secrets`);
  },

  async setRepoSecret(owner: string, repo: string, name: string, value: string) {
    return fetchJSON<{ message: string; name: string }>(`/api/v1/repos/${owner}/${repo}/actions/secrets`, {
      method: 'POST',
      body: JSON.stringify({ name, value }),
    });
  },

  async deleteRepoSecret(owner: string, repo: string, name: string) {
    return fetchJSON<{ message: string }>(`/api/v1/repos/${owner}/${repo}/actions/secrets/${encodeURIComponent(name)}`, {
      method: 'DELETE',
    });
  },

  // Built-in OCI Container Registry APIs
  async listRegistryImages(params?: { owner?: string; repo?: string; q?: string }) {
    const sp = new URLSearchParams();
    if (params?.owner) sp.set('owner', params.owner);
    if (params?.repo) sp.set('repo', params.repo);
    if (params?.q) sp.set('q', params.q);
    const qs = sp.toString() ? `?${sp.toString()}` : '';
    return fetchJSON<{ images: ContainerRepository[] }>(`/api/v1/registry/images${qs}`);
  },

  async getRegistryRepo(id: number) {
    return fetchJSON<{
      image: ContainerRepository;
      tags: ContainerTag[];
      manifests: ContainerManifest[];
      can_write: boolean;
      can_admin: boolean;
    }>(`/api/v1/registry/repos/${id}`);
  },

  async updateRegistryRepoVisibility(id: number, visibility: 'public' | 'private') {
    return fetchJSON<ContainerRepository>(`/api/v1/registry/repos/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ visibility }),
    });
  },

  async deleteRegistryRepo(id: number) {
    return fetchJSON<{ message: string; gc?: RegistryGCReport }>(`/api/v1/registry/repos/${id}`, {
      method: 'DELETE',
    });
  },

  async deleteRegistryTag(id: number, tag: string) {
    return fetchJSON<{ message: string }>(`/api/v1/registry/repos/${id}/tags/${encodeURIComponent(tag)}`, {
      method: 'DELETE',
    });
  },

  async getRegistryRetention(owner: string) {
    return fetchJSON<ContainerRetentionPolicy>(`/api/v1/registry/retention/${encodeURIComponent(owner)}`);
  },

  async updateRegistryRetention(owner: string, keepLastTags: number, expireUntaggedDays: number) {
    return fetchJSON<ContainerRetentionPolicy>(`/api/v1/registry/retention/${encodeURIComponent(owner)}`, {
      method: 'PUT',
      body: JSON.stringify({ keep_last_tags: keepLastTags, expire_untagged_days: expireUntaggedDays }),
    });
  },

  async runAdminRegistryGC(pruneAll = false) {
    return fetchJSON<RegistryGCReport>(`/api/v1/admin/registry/gc${pruneAll ? '?prune_all=1' : ''}`, {
      method: 'POST',
    });
  },

  // Built-in Package Artifactory (Generic / Maven / npm / PyPI / Go)
  async listArtifactPackages(params?: { owner?: string; type?: string; repo?: string; q?: string }) {
    const qs = new URLSearchParams();
    if (params?.owner) qs.set('owner', params.owner);
    if (params?.type && params.type !== 'all') qs.set('type', params.type);
    if (params?.repo) qs.set('repo', params.repo);
    if (params?.q) qs.set('q', params.q);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return fetchJSON<{ packages: ArtifactPackage[]; count: number }>(`/api/v1/artifacts/packages${suffix}`);
  },

  async getArtifactPackage(id: number) {
    return fetchJSON<{
      package: ArtifactPackage;
      versions: ArtifactPackageVersion[];
      linked_repo_name: string;
      can_write: boolean;
      can_admin: boolean;
    }>(`/api/v1/artifacts/packages/${id}`);
  },

  async updateArtifactPackageVisibility(id: number, visibility: 'private' | 'internal' | 'public', linkedRepoId?: number) {
    return fetchJSON<ArtifactPackage>(`/api/v1/artifacts/packages/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ visibility, linked_repo_id: linkedRepoId }),
    });
  },

  async deleteArtifactPackage(id: number) {
    return fetchJSON<{ deleted: boolean; gc?: PackageGCReport }>(`/api/v1/artifacts/packages/${id}`, {
      method: 'DELETE',
    });
  },

  async deleteArtifactPackageVersion(id: number, version: string) {
    return fetchJSON<{ deleted: boolean; gc?: PackageGCReport }>(
      `/api/v1/artifacts/packages/${id}/versions/${encodeURIComponent(version)}`,
      { method: 'DELETE' }
    );
  },

  async runAdminPackagesGC() {
    return fetchJSON<PackageGCReport>('/api/v1/admin/packages/gc', {
      method: 'POST',
    });
  },

  // Admin Storage, Database, Hot Backup Archives & Restore
  async getAdminStorage() {
    return fetchJSON<AdminStorageReport>('/api/v1/admin/storage');
  },

  async createAdminBackup(opts?: { include_registry?: boolean; include_packages?: boolean; include_config?: boolean }) {
    return fetchJSON<BackupEntry>('/api/v1/admin/backups', {
      method: 'POST',
      body: JSON.stringify(opts || { include_registry: true, include_packages: true, include_config: true }),
    });
  },

  async uploadAdminBackup(file: File): Promise<BackupEntry> {
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch('/api/v1/admin/backups/upload', {
      method: 'POST',
      body: fd,
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(err.error || `HTTP ${res.status}`);
    }
    return res.json();
  },

  async deleteAdminBackup(name: string) {
    return fetchJSON<{ deleted: boolean }>(`/api/v1/admin/backups/${encodeURIComponent(name)}`, {
      method: 'DELETE',
    });
  },

  async restoreAdminBackup(name: string) {
    return fetchJSON<{ restored: boolean; filename: string; manifest?: BackupManifest }>(
      `/api/v1/admin/backups/${encodeURIComponent(name)}/restore`,
      { method: 'POST' }
    );
  },

  async updateAdminBackupSchedule(schedule: {
    enabled: boolean;
    interval_hours: number;
    keep_last: number;
    include_registry: boolean;
    include_packages: boolean;
  }) {
    return fetchJSON<BackupSchedule>('/api/v1/admin/backups/schedule', {
      method: 'PUT',
      body: JSON.stringify(schedule),
    });
  },
};

export interface ContainerTag {
  id: number;
  container_repo_id: number;
  tag: string;
  digest: string;
  manifest_id: number;
  architecture: string;
  os: string;
  size_bytes: number;
  pushed_by: string;
  updated_at: string;
}

export interface ContainerRepository {
  id: number;
  owner_name: string;
  owner_id: number;
  repo_id: number;
  repo_name?: string;
  name: string;
  full_name: string;
  visibility: 'public' | 'private';
  pull_count: number;
  tag_count: number;
  total_size_bytes: number;
  created_at: string;
  updated_at: string;
  tags?: ContainerTag[];
}

export interface ContainerManifest {
  id: number;
  container_repo_id: number;
  digest: string;
  media_type: string;
  schema_version: number;
  config_digest: string;
  total_size_bytes: number;
  architecture: string;
  os: string;
  is_index: boolean;
  pushed_by: string;
  commit_sha: string;
  workflow_run_id: number;
  created_at: string;
}

export interface ContainerRetentionPolicy {
  id: number;
  owner_name: string;
  keep_last_tags: number;
  expire_untagged_days: number;
  updated_at: string;
}

export interface RegistryGCReport {
  expired_manifests: number;
  pruned_tags: number;
  blobs_removed: number;
  uploads_removed: number;
  bytes_reclaimed: number;
}

export interface ArtifactPackageFile {
  id: number;
  version_id: number;
  filename: string;
  blob_digest: string;
  sha1: string;
  md5: string;
  content_type: string;
  size_bytes: number;
  download_count: number;
  created_at: string;
}

export interface ArtifactPackageVersion {
  id: number;
  package_id: number;
  version: string;
  metadata_json: string;
  total_size_bytes: number;
  download_count: number;
  commit_sha?: string;
  workflow_run_id?: number;
  file_count?: number;
  files?: ArtifactPackageFile[];
  created_at: string;
  updated_at: string;
}

export interface ArtifactPackage {
  id: number;
  owner_name: string;
  pkg_type: 'generic' | 'maven' | 'npm' | 'pypi' | 'go' | string;
  name: string;
  full_name: string;
  visibility: 'private' | 'internal' | 'public';
  linked_repo_id: number;
  description: string;
  download_count: number;
  version_count?: number;
  latest_version?: string;
  total_bytes?: number;
  created_at: string;
  updated_at: string;
}

export interface PackageGCReport {
  blobs_checked: number;
  blobs_deleted: number;
  bytes_freed: number;
  duration_ms: number;
}

export interface ActionTemplate {
  id: string;
  name: string;
  category: string;
  description: string;
  filename: string;
  content: string;
}

export interface WorkflowSummary {
  name: string;
  path: string;
  triggers: string[];
  job_count: number;
  parse_error?: string;
}

export interface WorkflowStep {
  id: number;
  job_id: number;
  run_id: number;
  step_order: number;
  name: string;
  status: string;
  conclusion: string;
  command: string;
  log_output: string;
  started_at?: string;
  completed_at?: string;
}

export interface WorkflowJob {
  id: number;
  run_id: number;
  repo_id: number;
  job_key: string;
  job_name: string;
  status: string;
  conclusion: string;
  runner_name: string;
  started_at?: string;
  completed_at?: string;
  steps?: WorkflowStep[];
}

export interface WorkflowRun {
  id: number;
  repo_id: number;
  run_number: number;
  workflow_name: string;
  workflow_path: string;
  event: string;
  status: string;
  conclusion: string;
  branch: string;
  head_sha: string;
  commit_message: string;
  actor: string;
  pr_index: number;
  started_at?: string;
  completed_at?: string;
  created_at: string;
}

export interface WorkflowArtifact {
  id: number;
  run_id: number;
  repo_id: number;
  name: string;
  size_bytes: number;
  created_at: string;
}

export interface RepoSecret {
  id: number;
  repo_id: number;
  name: string;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface RecentPush {
  branch: string;
  time_ago: string;
  commit_sha: string;
  commit_msg: string;
}

export interface BlameLine {
  line_number: number;
  commit_sha: string;
  short_sha: string;
  author: string;
  author_mail: string;
  timestamp: string;
  summary: string;
  content: string;
}

export interface CodeMatch {
  path: string;
  line_number: number;
  content: string;
}

export interface BranchProtection {
  id: number;
  repo_id: number;
  branch_name: string;
  require_pr: boolean;
  required_approvals: number;
  prevent_force_push: boolean;
  secret_scan_mode?: string;
  require_otp?: boolean;
  created_at: string;
}

export interface ReleaseAsset {
  id: number;
  release_id: number;
  name: string;
  size_bytes: number;
  download_count: number;
  content_type: string;
  created_at: string;
}

export interface Release {
  id: number;
  repo_id: number;
  publisher_id: number;
  publisher_name: string;
  tag_name: string;
  title: string;
  note: string;
  is_draft: boolean;
  is_prerelease: boolean;
  created_at: string;
  published_at?: string;
  assets: ReleaseAsset[];
}

export interface DNSRecord {
  type: string;
  name: string;
  value: string;
  priority?: number;
}

export interface DNSLookupResponse {
  name: string;
  record_type: string;
  records: DNSRecord[];
  duration_ms: number;
  errors?: string[];
}

export interface AdminGitRepoEntry {
  id: number;
  owner_name: string;
  name: string;
  full_name: string;
  default_branch: string;
  is_private: boolean;
  is_archived: boolean;
  is_fork: boolean;
  size_bytes: number;
  has_wiki: boolean;
  exists_on_disk: boolean;
}

export interface AdminGitOverview {
  git_version: string;
  storage_root: string;
  storage_accessible: boolean;
  default_branch: string;
  ssh_enabled: boolean;
  ssh_port: number;
  http_protocol: string;
  summary: {
    total_repos: number;
    public_repos: number;
    private_repos: number;
    archived_repos: number;
    fork_repos: number;
    wiki_repos: number;
    total_size_bytes: number;
    bare_repos_on_disk: number;
    missing_on_disk: number;
    wiki_repos_on_disk: number;
    scanned_repos: number;
    scan_truncated: boolean;
  };
  largest_repos: AdminGitRepoEntry[];
}

export interface AdminGitInspectResponse {
  repo_id: number;
  full_name: string;
  default_branch: string;
  exists_on_disk: boolean;
  error?: string;
  telemetry?: {
    disk_size_bytes: number;
    branches_count: number;
    tags_count: number;
    head_ref: string;
    loose_objects: number;
    loose_size_kb: number;
    in_pack_objects: number;
    pack_files: number;
    size_pack_kb: number;
    prune_packable: number;
    garbage_files: number;
    has_wiki: boolean;
    wiki_size_bytes: number;
  };
}

export interface BackupManifest {
  version: string;
  created_at: string;
  trigger: string;
  db_sha256: string;
  db_size_bytes: number;
  repositories_count: number;
  users_count: number;
  includes_registry: boolean;
  includes_packages: boolean;
}

export interface BackupEntry {
  filename: string;
  size_bytes: number;
  created_at: string;
  manifest?: BackupManifest;
  verified: boolean;
}

export interface BackupSchedule {
  enabled: boolean;
  interval_hours: number;
  keep_last: number;
  include_registry: boolean;
  include_packages: boolean;
  last_run_at?: string;
  next_run_at?: string;
  last_status?: string;
  last_archive?: string;
}

export interface AdminStorageReport {
  data_root: string;
  backups_dir: string;
  database_path: string;
  database_bytes: number;
  wal_bytes: number;
  shm_bytes: number;
  database_journal_mode: string;
  database_page_size: number;
  database_page_count: number;
  database_freelist: number;
  repositories_path: string;
  repositories_bytes: number;
  repositories_files: number;
  registry_bytes: number;
  artifactory_bytes: number;
  actions_bytes: number;
  backups_bytes: number;
  backups_count: number;
  total_progit_bytes: number;
  filesystem_total_bytes: number;
  filesystem_free_bytes: number;
  schedule: BackupSchedule;
  backups: BackupEntry[];
}

export type FormFieldType =
  | 'text'
  | 'textarea'
  | 'email'
  | 'number'
  | 'date'
  | 'select'
  | 'radio'
  | 'checkbox'
  | 'boolean';

export interface FormField {
  id: string;
  label: string;
  type: FormFieldType;
  required: boolean;
  placeholder?: string;
  help_text?: string;
  options?: string[];
}

export type FormLayout = 'conversational' | 'classic';
export type FormTheme = 'emerald' | 'ocean' | 'midnight' | 'sunset' | 'minimal';

export interface FormDesign {
  layout: FormLayout;
  theme: FormTheme;
  welcome_screen: boolean;
  cta_text?: string;
}

export interface StudioItem {
  id: number;
  owner_id: number;
  owner_name: string;
  repo_id: number;
  repo_name: string;
  slug: string;
  kind: 'doc' | 'deck' | 'file';
  title: string;
  summary: string;
  folder: string;
  content: string;
  theme: string;
  is_public: boolean;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface StudioHistoryEntry {
  sha: string;
  message: string;
  author: string;
  timestamp: string;
  content: string;
}

export interface ProGitForm {
  id: number;
  owner_id: number;
  owner_name: string;
  repo_id?: number;
  repo_name: string;
  slug: string;
  title: string;
  description: string;
  fields: FormField[];
  design?: FormDesign;
  is_open: boolean;
  require_auth: boolean;
  one_per_user: boolean;
  confirm_message: string;
  num_submissions: number;
  created_at: string;
  updated_at: string;
}

export interface VaultItem {
  id: number;
  user_id: number;
  kind: 'password' | 'api_key' | 'certificate';
  name: string;
  username: string;
  url: string;
  folder: string;
  has_secret: boolean;
  has_private_key: boolean;
  cert_pem?: string;
  cert_subject?: string;
  cert_issuer?: string;
  cert_sans?: string;
  cert_not_before?: string;
  cert_not_after?: string;
  cert_status?: 'valid' | 'expiring_soon' | 'expired';
  days_remaining?: number;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface BookmarkItem {
  id: number;
  user_id: number;
  title: string;
  url: string;
  description: string;
  folder: string;
  tags: string;
  is_pinned: boolean;
  created_at: string;
  updated_at: string;
}

export interface FormSubmission {
  id: number;
  form_id: number;
  submitter_id?: number;
  submitter_username: string;
  answers: Record<string, any>;
  created_at: string;
}

