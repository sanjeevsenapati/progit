import React, { useEffect, useState } from 'react';
import { api, Repository, RepoResponse, TreeEntry, Commit, RecentPush, Release } from '../lib/api';
import { useAuth } from '../lib/theme';
import { RepoNav } from '../components/RepoNav';
import { MarkdownViewer } from '../components/MarkdownViewer';
import { showToast } from '../components/ModalDialog';
import { 
  GitBranch, 
  Folder, 
  FileText, 
  Download, 
  Copy, 
  Check, 
  Terminal, 
  BookOpen, 
  FileCode,
  ChevronRight,
  Clock,
  Plus,
  ChevronDown,
  UploadCloud,
  FilePlus,
  History,
  GitCommit,
  DownloadCloud,
  Eye,
  Globe,
  ExternalLink,
  Tag,
  Star,
  GitFork,
  Package
} from 'lucide-react';

interface RepoCodeProps {
  owner: string;
  repo: string;
  initialPath?: string;
  initialBranch?: string;
}

function formatRelativeTime(dateInput: string | Date | number): string {
  if (!dateInput) return '';
  const date = typeof dateInput === 'string' || typeof dateInput === 'number' ? new Date(dateInput) : dateInput;
  const now = new Date();
  const diffInSeconds = Math.max(0, Math.floor((now.getTime() - date.getTime()) / 1000));

  if (diffInSeconds < 5) return 'just now';
  if (diffInSeconds < 60) return `${diffInSeconds}s ago`;
  const diffInMinutes = Math.floor(diffInSeconds / 60);
  if (diffInMinutes < 60) return `${diffInMinutes}m ago`;
  const diffInHours = Math.floor(diffInMinutes / 60);
  if (diffInHours < 24) return `${diffInHours}h ago`;
  const diffInDays = Math.floor(diffInSeconds / 86400);
  if (diffInDays < 30) return `${diffInDays}d ago`;
  const diffInMonths = Math.floor(diffInDays / 30);
  if (diffInMonths < 12) return `${diffInMonths}mo ago`;
  return `${Math.floor(diffInDays / 365)}y ago`;
}

function encodePathSegments(pathStr: string): string {
  return pathStr
    .split('/')
    .filter(Boolean)
    .map((s) => encodeURIComponent(s))
    .join('/');
}

export const RepoCode: React.FC<RepoCodeProps> = ({ owner, repo: repoName, initialPath = '', initialBranch = '' }) => {
  const { user } = useAuth();
  const cachedRepo = api.getCachedRepo(owner, repoName);
  const [repoData, setRepoData] = useState<Repository | null>(() => cachedRepo?.repository || null);
  const [isStarred, setIsStarred] = useState(() => cachedRepo?.is_starred || false);
  const [branches, setBranches] = useState<string[]>(() => cachedRepo?.branches || ['main']);
  const [currentBranch, setCurrentBranch] = useState(
    () => initialBranch || cachedRepo?.repository?.default_branch || cachedRepo?.branches?.[0] || 'main'
  );
  const [entries, setEntries] = useState<TreeEntry[]>([]);
  const [readme, setReadme] = useState<string | null>(null);
  const [latestCommit, setLatestCommit] = useState<Commit | null>(null);
  const [totalCommits, setTotalCommits] = useState<number>(0);
  const [releases, setReleases] = useState<Release[]>([]);
  const [tagsCount, setTagsCount] = useState<number>(() => cachedRepo?.tags?.length || 0);
  const [copiedSha, setCopiedSha] = useState(false);
  const [cloneHTTP, setCloneHTTP] = useState(() => cachedRepo?.clone_url_http || '');
  const [cloneSSH, setCloneSSH] = useState(() => cachedRepo?.clone_url_ssh || '');
  const [cloneTab, setCloneTab] = useState<'http' | 'ssh'>('http');
  const [showCloneModal, setShowCloneModal] = useState(false);
  const [showAddFileModal, setShowAddFileModal] = useState(false);
  const [repoPermissions, setRepoPermissions] = useState<RepoResponse['permissions'] | undefined>(cachedRepo?.permissions);
  const [canWrite, setCanWrite] = useState(() => Boolean(cachedRepo?.can_write || cachedRepo?.permissions?.write));
  const [canDownload, setCanDownload] = useState(() => cachedRepo?.permissions ? cachedRepo.permissions.download !== false : true);
  const [pagesURL, setPagesURL] = useState(() => (cachedRepo?.repository?.enable_pages ? (cachedRepo?.pages_url || '') : ''));
  const [copiedPages, setCopiedPages] = useState(false);
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(true);
  const [showBranchDropdown, setShowBranchDropdown] = useState(false);
  const [branchFilter, setBranchFilter] = useState('');
  const [creatingBranch, setCreatingBranch] = useState(false);
  const [copiedQuick, setCopiedQuick] = useState(false);
  const [copiedBlock1, setCopiedBlock1] = useState(false);
  const [copiedBlock2, setCopiedBlock2] = useState(false);
  const [recentPushes, setRecentPushes] = useState<RecentPush[]>([]);
  const [visibleEntryLimit, setVisibleEntryLimit] = useState(200);

  const canAdmin = Boolean(user && (user.is_admin || user.username === owner || repoPermissions?.admin));

  const selectedCloneUrl = cloneTab === 'ssh' && cloneSSH ? cloneSSH : (cloneHTTP || `${window.location.origin}/${owner}/${repoName}.git`);
  const isEmptyRepo = !loading && !initialPath && entries.length === 0 && !latestCommit;

  const emptyDefaultBranch = repoData?.default_branch || currentBranch || 'main';
  const block1Commands = `echo "# ${repoName}" >> README.md\ngit init\ngit add README.md\ngit commit -m "first commit"\ngit branch -M ${emptyDefaultBranch}\ngit remote add origin ${selectedCloneUrl}\ngit push -u origin ${emptyDefaultBranch}`;

  const block2Commands = `git remote add origin ${selectedCloneUrl}\ngit branch -M ${emptyDefaultBranch}\ngit push -u origin ${emptyDefaultBranch}`;

  const handleCopyCode = (text: string, type: 'quick' | 'block1' | 'block2') => {
    navigator.clipboard.writeText(text);
    if (type === 'quick') {
      setCopiedQuick(true);
      setTimeout(() => setCopiedQuick(false), 2000);
    } else if (type === 'block1') {
      setCopiedBlock1(true);
      setTimeout(() => setCopiedBlock1(false), 2000);
    } else if (type === 'block2') {
      setCopiedBlock2(true);
      setTimeout(() => setCopiedBlock2(false), 2000);
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);

    async function loadRepo() {
      try {
        const cached = api.getCachedRepo(owner, repoName);
        const optimisticBranch =
          initialBranch ||
          cached?.repository?.default_branch ||
          cached?.branches?.[0] ||
          '';

        const repoPromise = api.getRepo(owner, repoName);
        const treePromise = optimisticBranch
          ? api.getTree(owner, repoName, optimisticBranch, initialPath, { signal: controller.signal }).catch(() => null)
          : Promise.resolve(null);

        const [data, preTreeData] = await Promise.all([repoPromise, treePromise]);
        if (controller.signal.aborted) return;

        setRepoData(data.repository);
        setRepoPermissions(data.permissions);
        setIsStarred(data.is_starred);
        setCanWrite(Boolean(data.can_write || data.permissions?.write));
        setCanDownload(data.permissions ? data.permissions.download !== false : true);
        const branchList = data.branches || [];
        setBranches(branchList);
        setTagsCount(data.tags?.length || 0);
        if (!initialPath) {
          api.listReleases(owner, repoName).then(rels => {
            if (!controller.signal.aborted) {
              setReleases(rels || []);
            }
          }).catch(() => {});
        }
        const repoDefault = data.repository.default_branch || 'main';
        const branch =
          (initialBranch && branchList.includes(initialBranch) ? initialBranch : '') ||
          (branchList.includes(repoDefault) ? repoDefault : '') ||
          branchList[0] ||
          repoDefault;
        setCurrentBranch(branch);
        setCloneHTTP(data.clone_url_http);
        setCloneSSH(data.clone_url_ssh);
        setPagesURL(
          data.repository.enable_pages
            ? (data.pages_url || `${window.location.origin}/pages/${owner}/${repoName}/`)
            : ''
        );

        if (data.repository.allow_download_and_pulls !== false) {
          api.getRecentPushes(owner, repoName).then(res => {
            if (!controller.signal.aborted) {
              setRecentPushes(res?.recent_pushes || []);
            }
          }).catch(() => {});
        } else {
          setRecentPushes([]);
        }

        const treeData =
          preTreeData && optimisticBranch === branch
            ? preTreeData
            : await api.getTree(owner, repoName, branch, initialPath, { signal: controller.signal });
        if (controller.signal.aborted) return;

        setEntries(treeData.entries || []);
        setVisibleEntryLimit(200);
        setReadme(treeData.readme || null);
        if (treeData.latest_commit) {
          setLatestCommit(treeData.latest_commit);
          setTotalCommits(treeData.total_commits || 1);
        } else {
          try {
            const commits = await api.getCommits(owner, repoName, branch, 1);
            if (!controller.signal.aborted && commits && commits.length > 0) {
              setLatestCommit(commits[0]);
              setTotalCommits(commits.length);
            }
          } catch {}
        }
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          console.error(err);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }
    loadRepo();
    return () => {
      controller.abort();
    };
  }, [owner, repoName, initialPath, initialBranch]);

  const handleBranchChange = async (newBranch: string) => {
    setCurrentBranch(newBranch);
    setLoading(true);
    try {
      const treeData = await api.getTree(owner, repoName, newBranch, initialPath);
      setEntries(treeData.entries || []);
      setReadme(treeData.readme || null);
      if (treeData.latest_commit) {
        setLatestCommit(treeData.latest_commit);
        setTotalCommits(treeData.total_commits || 1);
      } else {
        try {
          const commits = await api.getCommits(owner, repoName, newBranch);
          if (commits && commits.length > 0) {
            setLatestCommit(commits[0]);
            setTotalCommits(commits.length);
          } else {
            setLatestCommit(null);
            setTotalCommits(0);
          }
        } catch {}
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleToggleStar = async () => {
    if (!repoData) return;
    try {
      const res = await api.toggleStar(owner, repoName);
      setIsStarred(res.starred);
      setRepoData(prev => prev ? { ...prev, num_stars: res.num_stars } : null);
    } catch (err) {
      console.error(err);
    }
  };

  const handleCopyClone = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleQuickCreateBranch = async (name: string) => {
    const cleanName = name.trim();
    if (!cleanName || creatingBranch) return;
    try {
      setCreatingBranch(true);
      await api.createBranch(owner, repoName, cleanName, currentBranch);
      setBranches(prev => [...prev, cleanName]);
      setShowBranchDropdown(false);
      setBranchFilter('');
      showToast(`Branch "${cleanName}" created`, 'success');
      handleBranchChange(cleanName);
    } catch (err: any) {
      showToast(err.message || 'Failed to create branch', 'error');
    } finally {
      setCreatingBranch(false);
    }
  };

  if (loading && !repoData) {
    return <div className="py-20 text-center text-sm text-gray-400">Loading repository...</div>;
  }

  if (!repoData) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-20 text-center">
        <h2 className="text-xl font-bold text-gray-900 dark:text-white">Repository not found</h2>
      </div>
    );
  }

  const pathSegments = initialPath ? initialPath.split('/').filter(Boolean) : [];

  return (
    <div>
      <RepoNav
        repo={repoData}
        permissions={repoPermissions}
        isStarred={isStarred}
        onToggleStar={handleToggleStar}
        activeTab="code"
      />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* Controls: Branch Switcher & Clone Popover */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center space-x-3">
            {/* Branch Selector Popover */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowBranchDropdown(!showBranchDropdown)}
                className="inline-flex items-center space-x-2 px-3 py-1.5 text-sm font-semibold rounded-lg bg-gray-50 dark:bg-dark-surface border border-gray-300 dark:border-dark-border text-gray-800 dark:text-white hover:bg-gray-100 dark:hover:bg-dark-hover shadow-xs transition-colors"
              >
                <GitBranch className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span className="font-mono text-xs sm:text-sm">{currentBranch}</span>
                <ChevronDown className="w-4 h-4 text-gray-400" />
              </button>

              {showBranchDropdown && (
                <div className="absolute left-0 mt-1 w-72 rounded-xl bg-white dark:bg-dark-surface border border-gray-200 dark:border-dark-border shadow-xl z-50 overflow-hidden">
                  <div className="p-2.5 border-b border-gray-100 dark:border-dark-border flex items-center justify-between">
                    <span className="text-xs font-bold text-gray-900 dark:text-white">Switch branches</span>
                    <button
                      type="button"
                      onClick={() => setShowBranchDropdown(false)}
                      className="text-gray-400 hover:text-gray-600 dark:hover:text-white text-base leading-none p-1 rounded-lg transition-colors"
                    >
                      ×
                    </button>
                  </div>

                  {/* Filter input */}
                  <div className="p-2 border-b border-gray-100 dark:border-dark-border">
                    <input
                      type="text"
                      autoFocus
                      placeholder="Find or create a branch..."
                      value={branchFilter}
                      onChange={(e) => setBranchFilter(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs rounded border border-gray-300 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-emerald-500 font-mono"
                    />
                  </div>

                  {/* Quick create branch option if filter doesn't match existing */}
                  {canWrite && branchFilter.trim() && !branches.includes(branchFilter.trim()) && (
                    <button
                      type="button"
                      disabled={creatingBranch}
                      onClick={() => handleQuickCreateBranch(branchFilter.trim())}
                      className="w-full p-2.5 text-left text-xs bg-emerald-50/50 dark:bg-emerald-950/20 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-b border-gray-100 dark:border-dark-border flex items-center space-x-2 font-medium"
                    >
                      <Plus className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span className="truncate">
                        Create branch <strong className="font-mono">{branchFilter.trim()}</strong> from <span className="font-mono">{currentBranch}</span>
                      </span>
                    </button>
                  )}

                  {/* Branch List */}
                  <div className="max-h-56 overflow-y-auto divide-y divide-gray-50 dark:divide-dark-border/40">
                    {branches
                      .filter((b) => b.toLowerCase().includes(branchFilter.toLowerCase()))
                      .map((b) => (
                        <button
                          key={b}
                          type="button"
                          onClick={() => {
                            setShowBranchDropdown(false);
                            setBranchFilter('');
                            handleBranchChange(b);
                          }}
                          className={`w-full px-3 py-2 text-left text-xs font-mono flex items-center justify-between hover:bg-gray-50 dark:hover:bg-dark-hover transition-colors ${
                            b === currentBranch
                              ? 'text-emerald-600 dark:text-emerald-400 font-bold bg-emerald-50/30 dark:bg-emerald-950/10'
                              : 'text-gray-700 dark:text-dark-text'
                          }`}
                        >
                          <span className="truncate flex items-center space-x-1.5">
                            <span>{b}</span>
                            {b === (repoData?.default_branch || 'main') && (
                              <span className="px-1.5 py-0.2 rounded text-[9px] font-sans font-semibold bg-gray-100 dark:bg-dark-hover text-gray-500 dark:text-dark-muted border border-gray-200 dark:border-dark-border">
                                default
                              </span>
                            )}
                          </span>
                          {b === currentBranch && <Check className="w-3.5 h-3.5 text-emerald-600" />}
                        </button>
                      ))}
                  </div>

                  {/* Footer link to full branches page */}
                  <div className="p-2 bg-gray-50 dark:bg-dark-hover/40 border-t border-gray-100 dark:border-dark-border text-center">
                    <a
                      href={`/${owner}/${repoName}/branches`}
                      className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
                    >
                      View all branches ({branches.length})
                    </a>
                  </div>
                </div>
              )}
            </div>

            {/* Direct Link to all branches */}
            <a
              href={`/${owner}/${repoName}/branches`}
              className="hidden sm:inline-flex items-center space-x-1.5 text-xs font-semibold text-gray-500 dark:text-dark-muted hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors"
            >
              <GitBranch className="w-4 h-4" />
              <span>{branches.length} branches</span>
            </a>

            {/* Breadcrumb Path */}
            <div className="flex items-center space-x-1.5 text-sm sm:text-base font-semibold">
              <a href={`/${owner}/${repoName}`} className="text-emerald-600 dark:text-emerald-400 hover:underline">
                {repoName}
              </a>
              {pathSegments.map((segment, idx) => {
                const subPath = pathSegments.slice(0, idx + 1).join('/');
                return (
                  <React.Fragment key={subPath}>
                    <ChevronRight className="w-4 h-4 text-gray-400" />
                    <a
                      href={`/${owner}/${repoName}/tree/${encodeURIComponent(currentBranch)}/${encodePathSegments(subPath)}`}
                      className="text-emerald-600 dark:text-emerald-400 hover:underline"
                    >
                      {segment}
                    </a>
                  </React.Fragment>
                );
              })}
            </div>
          </div>

          <div className="flex items-center space-x-2">
            {/* Add File Dropdown (restricted to repo owner / collaborators with write access) */}
            {canWrite && (
              <div className="relative">
                <button
                  onClick={() => setShowAddFileModal(!showAddFileModal)}
                  className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-surface hover:bg-gray-50 dark:hover:bg-dark-hover text-gray-700 dark:text-dark-text font-semibold text-sm shadow-xs transition-colors"
                >
                  <span>Add file</span>
                  <ChevronDown className="w-4 h-4 text-gray-400" />
                </button>

                {showAddFileModal && (
                  <div className="absolute right-0 mt-2 w-48 rounded-xl shadow-xl bg-white dark:bg-dark-surface border border-gray-200 dark:border-dark-border p-1.5 text-xs z-50 divide-y divide-gray-100 dark:divide-dark-border/40">
                    <div className="py-1">
                      <a
                        href={`/${owner}/${repoName}/new/${currentBranch}${initialPath ? '/' + initialPath : ''}`}
                        className="flex items-center space-x-2 px-3 py-2 rounded-lg text-gray-700 dark:text-dark-text hover:bg-emerald-50 dark:hover:bg-emerald-950/30 hover:text-emerald-700 dark:hover:text-emerald-400 font-medium text-xs"
                      >
                        <FilePlus className="w-4 h-4 text-emerald-600" />
                        <span>Create new file</span>
                      </a>
                    </div>
                    <div className="py-1">
                      <a
                        href={`/${owner}/${repoName}/upload/${currentBranch}${initialPath ? '/' + initialPath : ''}`}
                        className="flex items-center space-x-2 px-3 py-2 rounded-lg text-gray-700 dark:text-dark-text hover:bg-emerald-50 dark:hover:bg-emerald-950/30 hover:text-emerald-700 dark:hover:text-emerald-400 font-medium text-xs"
                      >
                        <UploadCloud className="w-4 h-4 text-emerald-600" />
                        <span>Upload files</span>
                      </a>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Clone & Download ZIP Popover Button */}
            {canDownload ? (
              <div className="relative">
                <button
                  onClick={() => setShowCloneModal(!showCloneModal)}
                  className="inline-flex items-center space-x-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm shadow-xs transition-colors"
                >
                  <Download className="w-4 h-4" />
                  <span>Code</span>
                </button>

                {showCloneModal && (
                  <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-xl shadow-2xl bg-white dark:bg-dark-surface border border-gray-200 dark:border-dark-border p-4 text-xs z-50 space-y-3">
                    <div className="flex space-x-2 border-b border-gray-200 dark:border-dark-border pb-2">
                      <button
                        onClick={() => setCloneTab('http')}
                        className={`font-semibold pb-1 border-b-2 transition-colors ${
                          cloneTab === 'http'
                            ? 'border-emerald-600 text-emerald-600 dark:text-emerald-400'
                            : 'border-transparent text-gray-500 hover:text-gray-700 dark:text-dark-muted dark:hover:text-dark-text'
                        }`}
                      >
                        HTTPS / HTTP
                      </button>
                      <button
                        onClick={() => setCloneTab('ssh')}
                        className={`font-semibold pb-1 border-b-2 transition-colors ${
                          cloneTab === 'ssh'
                            ? 'border-emerald-600 text-emerald-600 dark:text-emerald-400'
                            : 'border-transparent text-gray-500 hover:text-gray-700 dark:text-dark-muted dark:hover:text-dark-text'
                        }`}
                      >
                        SSH
                      </button>
                    </div>

                    <div className="flex items-center space-x-1.5">
                      <input
                        type="text"
                        readOnly
                        value={cloneTab === 'http' ? cloneHTTP : cloneSSH}
                        className="flex-1 px-2.5 py-1.5 rounded-lg bg-gray-50 dark:bg-dark-bg border border-gray-300 dark:border-dark-border text-xs font-mono text-gray-800 dark:text-dark-text select-all"
                      />
                      <button
                        onClick={() => handleCopyClone(cloneTab === 'http' ? cloneHTTP : cloneSSH)}
                        className="p-1.5 rounded-lg border border-gray-300 dark:border-dark-border hover:bg-gray-100 dark:hover:bg-dark-hover"
                        title="Copy URL"
                      >
                        {copied ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4 text-gray-500" />}
                      </button>
                    </div>

                    {cloneTab === 'http' && (
                      <div className="pt-2 border-t border-gray-100 dark:border-dark-border space-y-1.5">
                        <div className="flex items-center justify-between text-[11px] text-gray-500 dark:text-dark-muted">
                          <span>Bypass self-signed SSL:</span>
                          <button
                            type="button"
                            onClick={() => handleCopyClone(`git -c http.sslVerify=false clone ${cloneHTTP}`)}
                            className="text-emerald-600 dark:text-emerald-400 font-semibold hover:underline inline-flex items-center space-x-1 cursor-pointer"
                          >
                            <Copy className="w-3 h-3" />
                            <span>Copy command</span>
                          </button>
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-gray-500 dark:text-dark-muted">
                          <span>Root CA Certificate:</span>
                          <a
                            href="/api/v1/server/cert"
                            download="progit-cert.pem"
                            className="text-emerald-600 dark:text-emerald-400 font-semibold hover:underline inline-flex items-center space-x-1 cursor-pointer"
                          >
                            <Download className="w-3 h-3" />
                            <span>Download (.pem)</span>
                          </a>
                        </div>
                      </div>
                    )}

                    <div className="pt-2 border-t border-gray-100 dark:border-dark-border">
                      <a
                        href={api.getArchiveUrl(owner, repoName, currentBranch)}
                        download={`${repoName}-${currentBranch}.zip`}
                        onClick={() => setShowCloneModal(false)}
                        className="flex items-center justify-center space-x-2 w-full px-3 py-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60 font-semibold transition-colors"
                      >
                        <Download className="w-4 h-4" />
                        <span>Download ZIP ({currentBranch})</span>
                      </a>
                    </div>

                    <p className="text-xs text-gray-500 dark:text-dark-muted">
                      Use Git or download an archive snapshot of this branch.
                    </p>
                  </div>
                )}
              </div>
            ) : (
              <span
                title="Downloads and Git clone/pull are restricted for your access on this repository"
                className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 font-semibold text-xs"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>View Only</span>
              </span>
            )}
          </div>
        </div>

        {/* Recently Pushed Branches Banner with 1-click Compare & PR */}
        {repoData.allow_download_and_pulls !== false && recentPushes.length > 0 && (
          <div className="space-y-2 mb-4">
            {recentPushes.map((rp) => (
              <div
                key={rp.branch}
                className="p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 rounded-xl flex items-center justify-between gap-3 text-xs shadow-xs"
              >
                <div className="flex items-center space-x-2.5 min-w-0">
                  <GitBranch className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span className="font-mono font-bold text-gray-900 dark:text-white truncate">{rp.branch}</span>
                  <span className="text-gray-500 dark:text-dark-muted hidden sm:inline truncate">
                    had recent pushes {rp.time_ago}
                  </span>
                </div>
                <a
                  href={`/${owner}/${repoName}/compare?base=${repoData?.default_branch || 'main'}&head=${encodeURIComponent(rp.branch)}`}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs shrink-0 shadow-sm transition-colors cursor-pointer"
                >
                  Compare & pull request
                </a>
              </div>
            ))}
          </div>
        )}

        {/* Published ProGit Pages URL Banner (visible to all when Pages is enabled) */}
        {!initialPath && repoData.enable_pages && pagesURL && (
          <div className="p-3.5 rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs shadow-xs">
            <div className="flex items-center space-x-2.5 min-w-0">
              <div className="p-1.5 rounded-lg bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 shrink-0">
                <Globe className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="font-bold text-gray-900 dark:text-white flex items-center space-x-1.5">
                  <span>ProGit Pages</span>
                  <span className="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300">
                    Live
                  </span>
                </div>
                <div className="flex items-center space-x-1.5 mt-0.5">
                  <a
                    href={pagesURL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-mono font-semibold text-emerald-700 dark:text-emerald-400 hover:underline truncate"
                  >
                    {pagesURL}
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(pagesURL);
                      setCopiedPages(true);
                      setTimeout(() => setCopiedPages(false), 2000);
                    }}
                    className="text-gray-400 hover:text-gray-600 dark:hover:text-dark-text shrink-0 cursor-pointer"
                    title="Copy Pages URL"
                  >
                    {copiedPages ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
            </div>
            <div className="flex items-center space-x-2 shrink-0">
              {canAdmin && (
                <a
                  href={`/${owner}/${repoName}/pages`}
                  className="px-3 py-1.5 rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-surface hover:bg-gray-50 dark:hover:bg-dark-hover text-gray-700 dark:text-dark-text font-semibold transition-colors"
                >
                  Configure
                </a>
              )}
              <a
                href={pagesURL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold transition-colors shadow-xs"
              >
                <span>Visit Site</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        )}

        {/* GitHub-Style Blank / Empty Repo Quick Setup OR File Tree Table */}
        {isEmptyRepo ? (
          <div className="space-y-6">
            {/* Quick setup — if you've done this kind of thing before */}
            <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-xs overflow-hidden">
              <div className="p-4 sm:p-5 bg-gradient-to-r from-emerald-500/10 via-emerald-500/5 to-transparent dark:from-emerald-950/20 dark:via-dark-surface border-b border-gray-200 dark:border-dark-border flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <h3 className="font-bold text-gray-900 dark:text-white text-base flex items-center space-x-2">
                    <Terminal className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                    <span>Quick setup — if you've done this kind of thing before</span>
                  </h3>
                  <p className="text-xs text-gray-500 dark:text-dark-muted mt-1">
                    Get started by{' '}
                    <a
                      href={`/${owner}/${repoName}/new/${currentBranch || 'main'}`}
                      className="font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
                    >
                      creating a new file
                    </a>{' '}
                    or{' '}
                    <a
                      href={`/${owner}/${repoName}/upload/${currentBranch || 'main'}`}
                      className="font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
                    >
                      uploading an existing file
                    </a>
                    . We recommend every repository include a README, LICENSE, and .gitignore.
                  </p>
                </div>

                {/* Clone switcher & URL */}
                {canDownload && (
                  <div className="flex items-center space-x-2 shrink-0">
                    <div className="inline-flex rounded-lg p-0.5 bg-gray-100 dark:bg-dark-hover border border-gray-200 dark:border-dark-border text-xs font-semibold">
                      <button
                        type="button"
                        onClick={() => setCloneTab('http')}
                        className={`px-2.5 py-1 rounded-md transition-colors ${
                          cloneTab === 'http'
                            ? 'bg-white dark:bg-dark-surface text-emerald-600 dark:text-emerald-400 shadow-xs'
                            : 'text-gray-500 dark:text-dark-muted hover:text-gray-800 dark:hover:text-white'
                        }`}
                      >
                        HTTPS
                      </button>
                      <button
                        type="button"
                        onClick={() => setCloneTab('ssh')}
                        className={`px-2.5 py-1 rounded-md transition-colors ${
                          cloneTab === 'ssh'
                            ? 'bg-white dark:bg-dark-surface text-emerald-600 dark:text-emerald-400 shadow-xs'
                            : 'text-gray-500 dark:text-dark-muted hover:text-gray-800 dark:hover:text-white'
                        }`}
                      >
                        SSH
                      </button>
                    </div>

                    <div className="flex items-center space-x-1">
                      <input
                        type="text"
                        readOnly
                        value={selectedCloneUrl}
                        className="w-56 sm:w-72 px-2.5 py-1.5 rounded-lg bg-gray-50 dark:bg-dark-bg border border-gray-300 dark:border-dark-border text-xs font-mono text-gray-800 dark:text-dark-text select-all"
                      />
                      <button
                        type="button"
                        onClick={() => handleCopyCode(selectedCloneUrl, 'quick')}
                        className="p-1.5 rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-surface hover:bg-gray-100 dark:hover:bg-dark-hover text-gray-600 dark:text-dark-text shadow-xs transition-colors cursor-pointer"
                        title="Copy clone URL"
                      >
                        {copiedQuick ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Terminal Card 1: create a new repo on the command line */}
            {canDownload && (
              <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-xs p-5 space-y-3">
                <h4 className="font-bold text-gray-900 dark:text-white text-sm">
                  …or create a new repository on the command line
                </h4>
                <div className="relative rounded-xl bg-gray-900 dark:bg-black/90 border border-gray-800 p-4 text-xs font-mono text-gray-200 overflow-x-auto shadow-inner">
                  <button
                    type="button"
                    onClick={() => handleCopyCode(block1Commands, 'block1')}
                    className="absolute top-3 right-3 p-1.5 rounded-md bg-gray-800 hover:bg-gray-700 text-gray-300 border border-gray-700 transition-colors shadow-xs cursor-pointer"
                    title="Copy commands"
                  >
                    {copiedBlock1 ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                  </button>
                  <div className="space-y-1">
                    <div><span className="text-emerald-400">echo</span> &quot;# {repoName}&quot; &gt;&gt; README.md</div>
                    <div><span className="text-emerald-400">git</span> init</div>
                    <div><span className="text-emerald-400">git</span> add README.md</div>
                    <div><span className="text-emerald-400">git</span> commit -m &quot;first commit&quot;</div>
                    <div><span className="text-emerald-400">git</span> branch -M {currentBranch || 'main'}</div>
                    <div><span className="text-emerald-400">git</span> remote add origin {selectedCloneUrl}</div>
                    <div><span className="text-emerald-400">git</span> push -u origin {currentBranch || 'main'}</div>
                  </div>
                </div>
              </div>
            )}

            {/* Terminal Card 2: push an existing repository from the command line */}
            {canDownload && (
              <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-xs p-5 space-y-3">
                <h4 className="font-bold text-gray-900 dark:text-white text-sm">
                  …or push an existing repository from the command line
                </h4>
                <div className="relative rounded-xl bg-gray-900 dark:bg-black/90 border border-gray-800 p-4 text-xs font-mono text-gray-200 overflow-x-auto shadow-inner">
                  <button
                    type="button"
                    onClick={() => handleCopyCode(block2Commands, 'block2')}
                    className="absolute top-3 right-3 p-1.5 rounded-md bg-gray-800 hover:bg-gray-700 text-gray-300 border border-gray-700 transition-colors shadow-xs cursor-pointer"
                    title="Copy commands"
                  >
                    {copiedBlock2 ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                  </button>
                  <div className="space-y-1">
                    <div><span className="text-emerald-400">git</span> remote add origin {selectedCloneUrl}</div>
                    <div><span className="text-emerald-400">git</span> branch -M {currentBranch || 'main'}</div>
                    <div><span className="text-emerald-400">git</span> push -u origin {currentBranch || 'main'}</div>
                  </div>
                </div>
              </div>
            )}

            {/* Card 3: import code from another repository */}
            <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-xs p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <h4 className="font-bold text-gray-900 dark:text-white text-sm">
                  …or import code from another repository
                </h4>
                <p className="text-xs text-gray-500 dark:text-dark-muted">
                  You can initialize this repository with code from Subversion, Mercurial, TFS, or an existing Git repository.
                </p>
              </div>
              <a
                href={`/new/import?owner=${owner}&name=${repoName}`}
                className="inline-flex items-center space-x-1.5 px-4 py-2 text-xs font-semibold rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-surface hover:bg-gray-50 dark:hover:bg-dark-hover text-gray-700 dark:text-dark-text shadow-xs transition-colors shrink-0"
              >
                <DownloadCloud className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span>Import code</span>
              </a>
            </div>
          </div>
        ) : (
          <div className={!initialPath ? 'grid grid-cols-1 lg:grid-cols-12 gap-6 items-start' : ''}>
            <div className={!initialPath ? 'lg:col-span-9 space-y-6' : 'space-y-6'}>
              <div className="bg-white dark:bg-dark-surface rounded-xl border border-gray-200 dark:border-dark-border shadow-sm overflow-hidden">
            {/* Latest Commit Bar (GitHub Style) */}
            {latestCommit ? (
              <div className="px-4 py-3 bg-gray-50/90 dark:bg-dark-hover/40 border-b border-gray-200 dark:border-dark-border flex flex-col md:flex-row md:items-center justify-between gap-3 text-sm">
                {/* Left: Avatar + Author + Commit message */}
                <div className="flex items-center space-x-3 min-w-0">
                  <div className="w-6 h-6 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-400 font-bold flex items-center justify-center shrink-0 border border-emerald-300 dark:border-emerald-800 text-xs shadow-2xs">
                    {latestCommit.author ? latestCommit.author.charAt(0).toUpperCase() : 'U'}
                  </div>
                  <div className="flex items-center space-x-2 truncate">
                    <a
                      href={`/${latestCommit.author || owner}`}
                      className="font-bold text-gray-900 dark:text-white hover:underline shrink-0"
                    >
                      {latestCommit.author || owner}
                    </a>
                    <a
                      href={`/${owner}/${repoName}/commit/${latestCommit.sha}`}
                      className="text-gray-700 dark:text-dark-text hover:text-emerald-600 dark:hover:text-emerald-400 truncate hover:underline"
                      title={latestCommit.message}
                    >
                      {latestCommit.message}
                    </a>
                  </div>
                </div>

                {/* Right: Short SHA + Copy + Relative Time + Total Commits link */}
                <div className="flex items-center space-x-3 shrink-0 text-xs text-gray-500 dark:text-dark-muted self-end md:self-center">
                  <div className="flex items-center space-x-1 font-mono">
                    <a
                      href={`/${owner}/${repoName}/commit/${latestCommit.sha}`}
                      className="px-2 py-0.5 rounded-md bg-white dark:bg-dark-hover hover:bg-gray-100 dark:hover:bg-dark-border text-gray-800 dark:text-dark-text border border-gray-200 dark:border-dark-border text-xs hover:underline shadow-2xs"
                      title="View commit details"
                    >
                      {latestCommit.short_sha || latestCommit.sha.slice(0, 7)}
                    </a>
                    <button
                      onClick={() => {
                        navigator.clipboard.writeText(latestCommit.sha);
                        setCopiedSha(true);
                        setTimeout(() => setCopiedSha(false), 2000);
                      }}
                      className="p-1 rounded-md hover:bg-gray-200 dark:hover:bg-dark-hover text-gray-400 hover:text-gray-700 dark:hover:text-dark-text transition-colors"
                      title="Copy full SHA"
                    >
                      {copiedSha ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>

                  <span
                    className="flex items-center text-gray-500 dark:text-dark-muted"
                    title={new Date(latestCommit.timestamp).toLocaleString()}
                  >
                    <Clock className="w-3.5 h-3.5 mr-1 text-gray-400" />
                    {formatRelativeTime(latestCommit.timestamp)}
                  </span>

                  <a
                    href={`/${owner}/${repoName}/commits/${currentBranch}`}
                    className="flex items-center space-x-1 font-semibold text-gray-700 dark:text-dark-text hover:text-emerald-600 dark:hover:text-emerald-400 hover:underline pl-3 border-l border-gray-200 dark:border-dark-border"
                    title="View complete commit history"
                  >
                    <History className="w-3.5 h-3.5" />
                    <span>{totalCommits || 1} {totalCommits === 1 ? 'commit' : 'commits'}</span>
                  </a>
                </div>
              </div>
            ) : (
              <div className="px-4 py-2.5 bg-gray-50 dark:bg-dark-hover/40 border-b border-gray-200 dark:border-dark-border flex items-center justify-between text-xs text-gray-500 dark:text-dark-muted">
                <span className="font-semibold text-gray-900 dark:text-white">Files</span>
                <span>Latest revision</span>
              </div>
            )}

            <div className="divide-y divide-gray-100 dark:divide-dark-border">
              {initialPath && (
                <a
                  href={
                    pathSegments.length > 1
                      ? `/${owner}/${repoName}/tree/${encodeURIComponent(currentBranch)}/${encodePathSegments(pathSegments.slice(0, -1).join('/'))}`
                      : `/${owner}/${repoName}/tree/${encodeURIComponent(currentBranch)}`
                  }
                  className="flex items-center px-4 py-2.5 text-sm text-emerald-600 dark:text-emerald-400 hover:bg-gray-50 dark:hover:bg-dark-hover font-semibold transition-colors"
                >
                  ..
                </a>
              )}

              {loading ? (
                <div className="p-8 text-center text-sm text-gray-400 flex items-center justify-center space-x-2">
                  <div className="w-4 h-4 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin"></div>
                  <span>Loading files...</span>
                </div>
              ) : entries.length === 0 ? (
                <div className="p-8 text-center text-sm text-gray-400">
                  This repository is empty. Push commits or initialize with a README.
                </div>
              ) : (
                <>
                  {entries.slice(0, visibleEntryLimit).map(entry => {
                    const isDir = entry.type === 'tree';
                    const encodedEntryPath = encodePathSegments(entry.path);
                    const encodedBranch = encodeURIComponent(currentBranch);
                    const linkHref = isDir
                      ? `/${owner}/${repoName}/tree/${encodedBranch}/${encodedEntryPath}`
                      : `/${owner}/${repoName}/blob/${encodedBranch}/${encodedEntryPath}`;

                    return (
                      <div
                        key={entry.sha + entry.name}
                        className="flex items-center justify-between px-4 py-2.5 hover:bg-gray-50 dark:hover:bg-dark-hover transition-colors text-sm"
                      >
                        <a href={linkHref} className="flex items-center space-x-2.5 text-gray-900 dark:text-white hover:text-emerald-600 dark:hover:text-emerald-400 truncate font-medium">
                          {isDir ? (
                            <Folder className="w-4 h-4 text-sky-500 shrink-0" />
                          ) : (
                            <FileText className="w-4 h-4 text-gray-400 shrink-0" />
                          )}
                          <span className="truncate">{entry.name}</span>
                        </a>
                        {entry.size !== undefined && (
                          <span className="text-xs text-gray-400 font-mono">
                            {(entry.size / 1024).toFixed(1)} KB
                          </span>
                        )}
                      </div>
                    );
                  })}
                  {entries.length > visibleEntryLimit && (
                    <div className="px-4 py-3 flex items-center justify-center gap-3 text-xs bg-gray-50/60 dark:bg-dark-hover/20">
                      <button
                        type="button"
                        onClick={() => setVisibleEntryLimit((c) => c + 200)}
                        className="px-3 py-1.5 rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-surface hover:bg-gray-50 font-semibold cursor-pointer"
                      >
                        Show next {Math.min(200, entries.length - visibleEntryLimit)} entries
                      </button>
                      <button
                        type="button"
                        onClick={() => setVisibleEntryLimit(entries.length)}
                        className="px-3 py-1.5 rounded-lg text-emerald-600 dark:text-emerald-400 hover:underline font-semibold cursor-pointer"
                      >
                        Show all ({entries.length - visibleEntryLimit} remaining)
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
              {readme && (
                <div className="bg-white dark:bg-dark-surface rounded-xl border border-gray-200 dark:border-dark-border shadow-sm overflow-hidden">
                  <div className="px-4 py-3 bg-gray-50/80 dark:bg-dark-hover/40 border-b border-gray-200 dark:border-dark-border flex items-center space-x-2 text-sm font-semibold text-gray-800 dark:text-white">
                    <BookOpen className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span>README.md</span>
                  </div>
                  <div className="p-6">
                    <MarkdownViewer content={readme} />
                  </div>
                </div>
              )}
            </div>

            {!initialPath && (() => {
              const publishedReleases = releases.filter(r => !r.is_draft);
              const latestRel = publishedReleases.find(r => !r.is_prerelease) || publishedReleases[0];
              return (
                <aside className="lg:col-span-3 space-y-4">
                  {/* About Card */}
                  <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface p-4 shadow-xs space-y-3 text-xs">
                    <h3 className="font-bold text-sm text-gray-900 dark:text-white">About</h3>
                    <p className="text-gray-600 dark:text-dark-muted leading-relaxed">
                      {repoData.description || 'No description, website, or topics provided.'}
                    </p>
                    {pagesURL && (
                      <a
                        href={pagesURL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center space-x-1.5 text-emerald-600 dark:text-emerald-400 font-semibold hover:underline truncate"
                      >
                        <Globe className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{pagesURL}</span>
                      </a>
                    )}
                    <div className="pt-2 border-t border-gray-100 dark:border-dark-border space-y-1.5 text-gray-600 dark:text-dark-muted">
                      <div className="flex items-center space-x-2">
                        <Star className="w-3.5 h-3.5 text-amber-500" />
                        <span><strong className="text-gray-900 dark:text-white">{repoData.num_stars}</strong> stars</span>
                      </div>
                      <div className="flex items-center space-x-2">
                        <Eye className="w-3.5 h-3.5 text-gray-400" />
                        <span><strong className="text-gray-900 dark:text-white">{repoData.num_watches}</strong> watching</span>
                      </div>
                      <div className="flex items-center space-x-2">
                        <GitFork className="w-3.5 h-3.5 text-gray-400" />
                        <span><strong className="text-gray-900 dark:text-white">{repoData.num_forks}</strong> forks</span>
                      </div>
                    </div>
                  </div>

                  {/* Releases Card (GitHub Style) */}
                  <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface p-4 shadow-xs space-y-3 text-xs">
                    <div className="flex items-center justify-between">
                      <a
                        href={`/${owner}/${repoName}/releases`}
                        className="font-bold text-sm text-gray-900 dark:text-white hover:text-emerald-600 flex items-center space-x-1.5"
                      >
                        <span>Releases</span>
                        {publishedReleases.length > 0 && (
                          <span className="px-2 py-0.5 rounded-full text-[11px] bg-gray-100 dark:bg-dark-hover text-gray-700 dark:text-dark-text">
                            {publishedReleases.length}
                          </span>
                        )}
                      </a>
                      <a
                        href={`/${owner}/${repoName}/tags`}
                        className="text-[11px] text-gray-500 hover:text-emerald-600 flex items-center space-x-1"
                      >
                        <Tag className="w-3 h-3" />
                        <span>{tagsCount} tags</span>
                      </a>
                    </div>

                    {latestRel ? (
                      <div className="space-y-2">
                        <a
                          href={`/${owner}/${repoName}/releases/tag/${encodeURIComponent(latestRel.tag_name)}`}
                          className="flex items-start space-x-2 group"
                        >
                          <Tag className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-bold text-gray-900 dark:text-white group-hover:text-emerald-600 truncate">
                                {latestRel.title || latestRel.tag_name}
                              </span>
                              {!latestRel.is_prerelease && (
                                <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold border border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40">
                                  Latest
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-gray-500 dark:text-dark-muted font-mono">
                              {latestRel.tag_name} · {formatRelativeTime(latestRel.published_at || latestRel.created_at)}
                            </div>
                          </div>
                        </a>
                        {publishedReleases.length > 1 && (
                          <a
                            href={`/${owner}/${repoName}/releases`}
                            className="inline-block text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
                          >
                            + {publishedReleases.length - 1} more releases
                          </a>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <p className="text-gray-500 dark:text-dark-muted">No releases published</p>
                        {canWrite && (
                          <a
                            href={`/${owner}/${repoName}/releases/new`}
                            className="inline-flex items-center space-x-1 font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
                          >
                            <Package className="w-3.5 h-3.5" />
                            <span>Create a new release</span>
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                </aside>
              );
            })()}
          </div>
        )}
      </div>
    </div>
  );
};

