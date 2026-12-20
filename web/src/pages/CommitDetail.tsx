import React, { useEffect, useState } from 'react';
import { api, Repository, CommitDiff } from '../lib/api';
import { useAuth } from '../lib/theme';
import { navigate } from '../lib/router';
import { RepoNav } from '../components/RepoNav';
import { ThemedSelect } from '../components/ThemedSelect';
import { showToast } from '../components/ModalDialog';
import { GitBranch, FileText, Plus, Minus, ArrowLeft, X, AlertCircle, RotateCcw, Trash2, AlertTriangle } from 'lucide-react';

interface CommitDetailProps {
  owner: string;
  repo: string;
  sha: string;
}

export const CommitDetail: React.FC<CommitDetailProps> = ({ owner, repo: repoName, sha }) => {
  const { user } = useAuth();
  const [repoData, setRepoData] = useState<Repository | null>(() => api.getCachedRepo(owner, repoName)?.repository || null);
  const [diff, setDiff] = useState<CommitDiff | null>(null);
  const [loading, setLoading] = useState(true);
  const [canWrite, setCanWrite] = useState(false);

  const [showBranchModal, setShowBranchModal] = useState(false);
  const [newBranchName, setNewBranchName] = useState('');
  const [creatingBranch, setCreatingBranch] = useState(false);
  const [branchError, setBranchError] = useState('');

  const [branches, setBranches] = useState<string[]>([]);
  const [showRevertModal, setShowRevertModal] = useState(false);
  const [revertBranch, setRevertBranch] = useState('');
  const [revertNewBranch, setRevertNewBranch] = useState('');
  const [revertMessage, setRevertMessage] = useState('');
  const [reverting, setReverting] = useState(false);
  const [revertError, setRevertError] = useState('');

  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteBranch, setDeleteBranch] = useState('');
  const [deletingCommit, setDeletingCommit] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  useEffect(() => {
    async function load() {
      try {
        const r = await api.getRepo(owner, repoName);
        setRepoData(r.repository);
        setCanWrite(Boolean(r.can_write || r.permissions?.write));
        const defBranch = r.repository.default_branch || 'main';
        setRevertBranch(defBranch);
        setDeleteBranch(defBranch);

        const [d, bDetails] = await Promise.all([
          api.getCommitDiff(owner, repoName, sha),
          api.getBranchDetails(owner, repoName).catch(() => []),
        ]);
        setDiff(d);
        const headBranches = (bDetails || [])
          .filter(b => b.commit_sha && (b.commit_sha === sha || b.commit_sha.startsWith(sha)))
          .map(b => b.name);
        setBranches(headBranches);
        if (headBranches.length > 0) {
          const preferred = headBranches.includes(defBranch) ? defBranch : headBranches[0];
          setRevertBranch(preferred);
          setDeleteBranch(preferred);
        }
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [owner, repoName, sha]);

  const handleCreateBranchFromCommit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newBranchName.trim();
    if (!clean) {
      setBranchError('Branch name is required');
      return;
    }
    try {
      setCreatingBranch(true);
      setBranchError('');
      await api.createBranch(owner, repoName, clean, sha);
      setShowBranchModal(false);
      setNewBranchName('');
      showToast(`Created branch '${clean}' from commit ${sha.slice(0, 7)}`);
      navigate(`/${owner}/${repoName}/src/${encodeURIComponent(clean)}`);
    } catch (err: any) {
      setBranchError(err.message || 'Failed to create branch');
    } finally {
      setCreatingBranch(false);
    }
  };

  const handleRevertCommit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setReverting(true);
      setRevertError('');
      const res = await api.revertCommit(owner, repoName, sha, {
        branch: revertBranch,
        new_branch: revertNewBranch.trim() || undefined,
        message: revertMessage.trim() || undefined,
      });
      setShowRevertModal(false);
      showToast(`Reverted commit on '${res.branch}'`);
      navigate(`/${owner}/${repoName}/commit/${res.sha}`);
    } catch (err: any) {
      setRevertError(err.message || 'Failed to revert commit');
    } finally {
      setReverting(false);
    }
  };

  const handleDeleteCommit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setDeletingCommit(true);
      setDeleteError('');
      const res = await api.deleteHeadCommit(owner, repoName, sha, deleteBranch);
      setShowDeleteModal(false);
      showToast(res.message || 'Commit removed from branch');
      navigate(`/${owner}/${repoName}/commits`);
    } catch (err: any) {
      setDeleteError(err.message || 'Failed to remove commit');
    } finally {
      setDeletingCommit(false);
    }
  };

  if (loading && !repoData) {
    return <div className="py-20 text-center text-sm text-gray-400">Loading commit diff...</div>;
  }

  if (!repoData || !diff) {
    return <div className="py-20 text-center text-sm">Commit not found</div>;
  }

  const files = Array.isArray(diff.files) ? diff.files : [];
  const totalAdditions = files.reduce((acc, f) => acc + (f.additions || 0), 0);
  const totalDeletions = files.reduce((acc, f) => acc + (f.deletions || 0), 0);

  return (
    <div>
      <RepoNav repo={repoData} activeTab="commits" />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* Back Link */}
        <a
          href={`/${owner}/${repoName}/commits`}
          className="inline-flex items-center text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
        >
          <ArrowLeft className="w-3.5 h-3.5 mr-1" />
          Back to Commits
        </a>

        {/* Commit Header Banner */}
        <div className="p-6 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-sm space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <h1 className="text-xl font-bold text-gray-900 dark:text-white">
              {diff.commit ? diff.commit.message : 'Commit'}
            </h1>
            {user && canWrite && !repoData.is_archived && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setBranchError('');
                    setNewBranchName('');
                    setShowBranchModal(true);
                  }}
                  className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/30 hover:bg-emerald-100 dark:hover:bg-emerald-950/50 text-xs font-bold text-emerald-700 dark:text-emerald-300 transition-colors cursor-pointer"
                >
                  <GitBranch className="w-3.5 h-3.5" />
                  <span>Create branch from commit</span>
                </button>
                {branches.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setRevertError('');
                        setRevertNewBranch('');
                        setRevertMessage('');
                        setShowRevertModal(true);
                      }}
                      className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border border-amber-500/40 bg-amber-50 dark:bg-amber-950/30 hover:bg-amber-100 dark:hover:bg-amber-950/50 text-xs font-bold text-amber-700 dark:text-amber-300 transition-colors cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Revert</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDeleteError('');
                        setShowDeleteModal(true);
                      }}
                      className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border border-red-500/40 bg-red-50 dark:bg-red-950/30 hover:bg-red-100 dark:hover:bg-red-950/50 text-xs font-bold text-red-700 dark:text-red-300 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Remove commit</span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs text-gray-500 dark:text-dark-muted font-mono">
            {diff.commit && (
              <span>
                Authored by <strong className="text-gray-800 dark:text-gray-200">{diff.commit.author}</strong> on{' '}
                {new Date(diff.commit.timestamp).toLocaleString()}
              </span>
            )}
            <span className="px-2 py-0.5 rounded bg-gray-100 dark:bg-dark-hover font-bold text-emerald-600 dark:text-emerald-400">
              commit {sha}
            </span>
          </div>
          <div className="flex items-center space-x-3 text-xs font-semibold pt-2 border-t border-gray-100 dark:border-dark-border">
            <span>Showing {files.length} changed files</span>
            <span className="text-emerald-600 flex items-center">
              <Plus className="w-3 h-3 mr-0.5" /> {totalAdditions}
            </span>
            <span className="text-red-600 flex items-center">
              <Minus className="w-3 h-3 mr-0.5" /> {totalDeletions}
            </span>
          </div>
        </div>

        {/* Diff Patches */}
        <div className="space-y-6">
          {files.length === 0 ? (
            <div className="p-8 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface text-center text-xs text-gray-500 dark:text-dark-muted">
              No changed files in this commit.
            </div>
          ) : (
            files.map((file, idx) => (
              <div key={idx} className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-sm overflow-hidden">
                <div className="px-4 py-2.5 bg-gray-50 dark:bg-dark-hover/40 border-b border-gray-200 dark:border-dark-border flex items-center justify-between text-xs font-mono">
                  <span className="font-bold text-gray-900 dark:text-white flex items-center space-x-2">
                    <FileText className="w-4 h-4 text-gray-400" />
                    <span>{file.new_path || file.old_path}</span>
                  </span>
                  <span className="text-gray-400">
                    +{file.additions || 0} -{file.deletions || 0}
                  </span>
                </div>

                <div className="p-4 overflow-x-auto text-xs font-mono leading-relaxed bg-gray-950 text-gray-100">
                  <pre className="whitespace-pre">
                    {(file.patch || '').split('\n').map((line, lIdx) => {
                    let color = 'text-gray-400';
                    let bg = '';
                    if (line.startsWith('+') && !line.startsWith('+++')) {
                      color = 'text-emerald-400';
                      bg = 'bg-emerald-950/40';
                    } else if (line.startsWith('-') && !line.startsWith('---')) {
                      color = 'text-red-400';
                      bg = 'bg-red-950/40';
                    } else if (line.startsWith('@@')) {
                      color = 'text-sky-400 font-semibold';
                    }
                    return (
                      <div key={lIdx} className={`${color} ${bg} px-2`}>
                        {line}
                      </div>
                    );
                    })}
                  </pre>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {showBranchModal && (
        <div className="fixed inset-0 z-50 bg-black/60 dark:bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-dark-surface border border-gray-200 dark:border-dark-border rounded-xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-gray-200 dark:border-dark-border pb-3">
              <div className="flex items-center space-x-2">
                <GitBranch className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                <h3 className="text-base font-bold text-gray-900 dark:text-white">Create Branch from Commit</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowBranchModal(false)}
                className="text-gray-400 hover:text-gray-600 dark:hover:text-white p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {branchError && (
              <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/40 text-xs font-semibold text-red-700 dark:text-red-400 flex items-center">
                <AlertCircle className="w-4 h-4 mr-2 shrink-0" />
                <span>{branchError}</span>
              </div>
            )}

            <form onSubmit={handleCreateBranchFromCommit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1 uppercase tracking-wider">
                  Base Commit SHA
                </label>
                <div className="px-3 py-2 text-xs font-mono rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-emerald-600 dark:text-emerald-400 break-all">
                  {sha}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1 uppercase tracking-wider">
                  New branch name
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  placeholder="e.g. hotfix-from-commit"
                  value={newBranchName}
                  onChange={e => setNewBranchName(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="flex items-center justify-end space-x-3 pt-3 border-t border-gray-200 dark:border-dark-border">
                <button
                  type="button"
                  onClick={() => setShowBranchModal(false)}
                  className="px-4 py-2 text-xs font-semibold rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-hover text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-border/60 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingBranch || !newBranchName.trim()}
                  className="px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg shadow-sm disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {creatingBranch ? 'Creating...' : 'Create branch'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Revert Commit Modal (Safe history-preserving undo) */}
      {showRevertModal && (
        <div className="fixed inset-0 z-50 bg-black/60 dark:bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-dark-surface border border-gray-200 dark:border-dark-border rounded-xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-gray-200 dark:border-dark-border pb-3">
              <div className="flex items-center space-x-2">
                <RotateCcw className="w-5 h-5 text-amber-500" />
                <h3 className="text-base font-bold text-gray-900 dark:text-white">Revert Commit</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowRevertModal(false)}
                className="text-gray-400 hover:text-gray-600 dark:hover:text-white p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-gray-500 dark:text-dark-muted">
              Creates a new commit that cleanly undoes <code className="font-mono text-emerald-600 dark:text-emerald-400">{sha.slice(0, 7)}</code> while preserving Git history.
            </p>

            {revertError && (
              <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/40 text-xs font-semibold text-red-700 dark:text-red-400 flex items-center">
                <AlertCircle className="w-4 h-4 mr-2 shrink-0" />
                <span>{revertError}</span>
              </div>
            )}

            <form onSubmit={handleRevertCommit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1 uppercase tracking-wider">
                  Target Branch
                </label>
                <ThemedSelect
                  value={revertBranch}
                  onChange={setRevertBranch}
                  ariaLabel="Revert Target Branch"
                  buttonClassName="w-full py-2 font-mono bg-white dark:bg-dark-bg"
                  options={branches.map(b => ({ value: b, label: b }))}
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1 uppercase tracking-wider">
                  New Branch Name (Optional — for Pull Request)
                </label>
                <input
                  type="text"
                  placeholder="Leave blank to commit directly to target branch"
                  value={revertNewBranch}
                  onChange={e => setRevertNewBranch(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1 uppercase tracking-wider">
                  Commit Message (Optional)
                </label>
                <input
                  type="text"
                  placeholder={`Revert "${diff.commit?.message || sha.slice(0, 7)}"`}
                  value={revertMessage}
                  onChange={e => setRevertMessage(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="flex items-center justify-end space-x-3 pt-3 border-t border-gray-200 dark:border-dark-border">
                <button
                  type="button"
                  onClick={() => setShowRevertModal(false)}
                  className="px-4 py-2 text-xs font-semibold rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-hover text-gray-700 dark:text-dark-text cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={reverting}
                  className="px-4 py-2 text-xs font-bold text-white bg-amber-600 hover:bg-amber-500 rounded-lg shadow-sm disabled:opacity-50 cursor-pointer"
                >
                  {reverting ? 'Reverting...' : 'Create Revert Commit'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Remove Tip Commit Modal (Unprotected branch history reset) */}
      {showDeleteModal && (
        <div className="fixed inset-0 z-50 bg-black/60 dark:bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-dark-surface border border-red-200 dark:border-red-900/60 rounded-xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-gray-200 dark:border-dark-border pb-3">
              <div className="flex items-center space-x-2">
                <AlertTriangle className="w-5 h-5 text-red-500" />
                <h3 className="text-base font-bold text-gray-900 dark:text-white">Remove Tip Commit</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowDeleteModal(false)}
                className="text-gray-400 hover:text-gray-600 dark:hover:text-white p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-lg bg-red-50/80 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-xs text-red-800 dark:text-red-300 space-y-1">
              <p className="font-bold">Rewrites branch history (only works if this commit is the tip/HEAD of an unprotected branch):</p>
              <p>
                Resets the selected branch ref to this commit&apos;s parent. Collaborators who already pulled this commit will need to re-sync. For shared/protected branches, use <strong>Revert</strong> instead.
              </p>
            </div>

            {deleteError && (
              <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/40 text-xs font-semibold text-red-700 dark:text-red-400 flex items-center">
                <AlertCircle className="w-4 h-4 mr-2 shrink-0" />
                <span>{deleteError}</span>
              </div>
            )}

            <form onSubmit={handleDeleteCommit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1 uppercase tracking-wider">
                  Branch Where This Commit Is HEAD
                </label>
                <ThemedSelect
                  value={deleteBranch}
                  onChange={setDeleteBranch}
                  ariaLabel="Branch to Remove Commit From"
                  buttonClassName="w-full py-2 font-mono bg-white dark:bg-dark-bg"
                  options={branches.map(b => ({ value: b, label: b }))}
                />
              </div>

              <div className="flex items-center justify-end space-x-3 pt-3 border-t border-gray-200 dark:border-dark-border">
                <button
                  type="button"
                  onClick={() => setShowDeleteModal(false)}
                  className="px-4 py-2 text-xs font-semibold rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-hover text-gray-700 dark:text-dark-text cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={deletingCommit}
                  className="px-4 py-2 text-xs font-bold text-white bg-red-600 hover:bg-red-500 rounded-lg shadow-sm disabled:opacity-50 cursor-pointer"
                >
                  {deletingCommit ? 'Removing...' : 'Remove Commit'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

