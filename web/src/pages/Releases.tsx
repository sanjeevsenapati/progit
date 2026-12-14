import React, { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  ChevronDown,
  ChevronRight,
  Code,
  Download,
  Edit3,
  FileArchive,
  GitBranch,
  Loader2,
  Package,
  Plus,
  Search,
  Tag as TagIcon,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { api, Release, Repository, RepoResponse } from '../lib/api';
import { RepoNav } from '../components/RepoNav';
import { MarkdownViewer } from '../components/MarkdownViewer';
import { showModalConfirm, showToast } from '../components/ModalDialog';
import { navigate } from '../lib/router';

interface ReleasesProps {
  owner: string;
  repo: string;
  initialTab?: 'releases' | 'tags';
  initialCompose?: boolean;
  filterTag?: string;
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatRelDate(dateStr?: string): string {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export const Releases: React.FC<ReleasesProps> = ({
  owner,
  repo: repoName,
  initialTab = 'releases',
  initialCompose = false,
  filterTag = '',
}) => {
  const cachedRepo = api.getCachedRepo(owner, repoName);
  const [repoData, setRepoData] = useState<Repository | null>(() => cachedRepo?.repository || null);
  const [repoPermissions, setRepoPermissions] = useState<RepoResponse['permissions'] | undefined>(
    cachedRepo?.permissions
  );
  const [branches, setBranches] = useState<string[]>(() => cachedRepo?.branches || ['main']);
  const [tags, setTags] = useState<string[]>(() => cachedRepo?.tags || []);
  const [releases, setReleases] = useState<Release[]>([]);
  const [canWrite, setCanWrite] = useState(() =>
    Boolean(cachedRepo?.can_write || cachedRepo?.permissions?.write)
  );
  const [canDownload, setCanDownload] = useState(() =>
    cachedRepo?.permissions ? cachedRepo.permissions.download !== false : true
  );
  const [loading, setLoading] = useState(true);

  const [tab, setTab] = useState<'releases' | 'tags'>(initialTab);
  const [search, setSearch] = useState(filterTag);
  const [collapsedAssets, setCollapsedAssets] = useState<Record<number, boolean>>({});

  // Compose / Edit release state
  const [composeOpen, setComposeOpen] = useState(initialCompose);
  const [editingRelease, setEditingRelease] = useState<Release | null>(null);
  const [tagName, setTagName] = useState('');
  const [targetBranch, setTargetBranch] = useState('main');
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [notePreview, setNotePreview] = useState(false);
  const [isDraft, setIsDraft] = useState(false);
  const [isPrerelease, setIsPrerelease] = useState(false);
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [r, rels] = await Promise.all([
        api.getRepo(owner, repoName),
        api.listReleases(owner, repoName).catch(() => [] as Release[]),
      ]);
      setRepoData(r.repository);
      setRepoPermissions(r.permissions);
      setCanWrite(Boolean(r.can_write || r.permissions?.write));
      setCanDownload(r.permissions ? r.permissions.download !== false : true);
      setBranches(r.branches || [r.repository.default_branch || 'main']);
      setTargetBranch(r.repository.default_branch || r.branches?.[0] || 'main');
      setTags(r.tags || []);
      setReleases(rels || []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [owner, repoName]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const openNewRelease = (prefillTag = '') => {
    setEditingRelease(null);
    setTagName(prefillTag);
    setTitle(prefillTag ? `Release ${prefillTag}` : '');
    setNote('');
    setNotePreview(false);
    setIsDraft(false);
    setIsPrerelease(false);
    setPendingFiles([]);
    setComposeOpen(true);
    setTab('releases');
  };

  const openEditRelease = (rel: Release) => {
    setEditingRelease(rel);
    setTagName(rel.tag_name);
    setTitle(rel.title);
    setNote(rel.note);
    setNotePreview(false);
    setIsDraft(rel.is_draft);
    setIsPrerelease(rel.is_prerelease);
    setPendingFiles([]);
    setComposeOpen(true);
    setTab('releases');
  };

  const handleSaveRelease = async (e: React.FormEvent, saveAsDraft?: boolean) => {
    e.preventDefault();
    const draftFlag = saveAsDraft !== undefined ? saveAsDraft : isDraft;
    if (!editingRelease && !tagName.trim()) {
      showToast('Please enter a tag version (e.g. v1.0.0)', 'error');
      return;
    }
    setSubmitting(true);
    try {
      let targetRel: Release;
      if (editingRelease) {
        targetRel = await api.updateRelease(owner, repoName, editingRelease.id, {
          title: title.trim() || editingRelease.tag_name,
          note,
          is_draft: draftFlag,
          is_prerelease: isPrerelease,
        });
      } else {
        targetRel = await api.createRelease(owner, repoName, {
          tag_name: tagName.trim(),
          target: targetBranch,
          title: title.trim() || tagName.trim(),
          note,
          is_draft: draftFlag,
          is_prerelease: isPrerelease,
        });
      }

      // Upload attached binaries sequentially
      for (const file of pendingFiles) {
        await api.uploadReleaseAsset(owner, repoName, targetRel.id, file);
      }

      showToast(
        editingRelease
          ? `Updated release ${targetRel.tag_name}`
          : draftFlag
            ? `Saved draft release ${targetRel.tag_name}`
            : `Published release ${targetRel.tag_name}`,
        'success'
      );
      setComposeOpen(false);
      setEditingRelease(null);
      setPendingFiles([]);
      await loadAll();
    } catch (err: any) {
      showToast(err.message || 'Failed to save release', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteRelease = async (rel: Release) => {
    const ok = await showModalConfirm({
      title: 'Delete Release',
      message: `Delete release ${rel.title || rel.tag_name} (${rel.tag_name})? Attached release binaries will be removed (the Git tag itself remains intact).`,
      confirmText: 'Delete Release',
      isDanger: true,
    });
    if (!ok) return;
    try {
      await api.deleteRelease(owner, repoName, rel.id);
      showToast(`Deleted release ${rel.tag_name}`, 'success');
      await loadAll();
    } catch (err: any) {
      showToast(err.message || 'Failed to delete release', 'error');
    }
  };

  const handleDeleteAsset = async (relId: number, assetId: number, assetName: string) => {
    const ok = await showModalConfirm({
      title: 'Remove Asset',
      message: `Remove attached binary "${assetName}" from this release?`,
      confirmText: 'Remove Asset',
      isDanger: true,
    });
    if (!ok) return;
    try {
      await api.deleteReleaseAsset(owner, repoName, relId, assetId);
      showToast(`Removed asset ${assetName}`, 'success');
      await loadAll();
    } catch (err: any) {
      showToast(err.message || 'Failed to delete asset', 'error');
    }
  };

  if (loading && !repoData) {
    return <div className="py-20 text-center text-sm text-gray-400">Loading releases &amp; tags...</div>;
  }

  if (!repoData) {
    return <div className="py-20 text-center text-sm">Repository not found</div>;
  }

  // Visible releases (hide drafts for non-writers)
  const visibleReleases = releases.filter(r => {
    if (r.is_draft && !canWrite) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return (
        r.tag_name.toLowerCase().includes(q) ||
        r.title.toLowerCase().includes(q) ||
        r.note.toLowerCase().includes(q)
      );
    }
    return true;
  });

  // Identify newest non-draft non-prerelease release for the green "Latest" badge
  const latestPublishedId = releases.find(r => !r.is_draft && !r.is_prerelease)?.id;

  const visibleTags = tags.filter(t => !search.trim() || t.toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <div>
      <RepoNav repo={repoData} permissions={repoPermissions} activeTab="code" />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* Top GitHub-style Header Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-200 dark:border-dark-border pb-4">
          <div className="flex items-center space-x-3">
            <div className="inline-flex rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface p-0.5 text-xs font-semibold">
              <button
                type="button"
                onClick={() => {
                  setTab('releases');
                  setComposeOpen(false);
                  navigate(`/${owner}/${repoName}/releases`);
                }}
                className={`inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-md cursor-pointer transition-colors ${
                  tab === 'releases'
                    ? 'bg-emerald-600 text-white shadow-2xs'
                    : 'text-gray-600 dark:text-dark-muted hover:text-gray-900 dark:hover:text-white'
                }`}
              >
                <Package className="w-3.5 h-3.5" />
                <span>Releases</span>
                <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-black/15 dark:bg-white/15">
                  {releases.filter(r => canWrite || !r.is_draft).length}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('tags');
                  setComposeOpen(false);
                  navigate(`/${owner}/${repoName}/tags`);
                }}
                className={`inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-md cursor-pointer transition-colors ${
                  tab === 'tags'
                    ? 'bg-emerald-600 text-white shadow-2xs'
                    : 'text-gray-600 dark:text-dark-muted hover:text-gray-900 dark:hover:text-white'
                }`}
              >
                <TagIcon className="w-3.5 h-3.5" />
                <span>Tags</span>
                <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-black/15 dark:bg-white/15">
                  {tags.length}
                </span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder={tab === 'releases' ? 'Find a release...' : 'Find a tag...'}
                className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-surface text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            {canWrite && !composeOpen && (
              <button
                type="button"
                onClick={() => openNewRelease()}
                className="inline-flex items-center space-x-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Draft a new release</span>
              </button>
            )}
          </div>
        </div>

        {/* Compose / Edit Release Form */}
        {composeOpen && canWrite && (
          <form
            onSubmit={e => handleSaveRelease(e, false)}
            className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface p-6 shadow-sm space-y-5"
          >
            <div className="flex items-center justify-between border-b border-gray-100 dark:border-dark-border pb-3">
              <h2 className="text-base font-bold text-gray-900 dark:text-white flex items-center space-x-2">
                <TagIcon className="w-4 h-4 text-emerald-600" />
                <span>{editingRelease ? `Edit release ${editingRelease.tag_name}` : 'New release'}</span>
              </h2>
              <button
                type="button"
                onClick={() => {
                  setComposeOpen(false);
                  setEditingRelease(null);
                }}
                className="p-1 text-gray-400 hover:text-gray-600 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Tag + Target Branch */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 dark:text-dark-text mb-1">
                  Tag version *
                </label>
                <input
                  type="text"
                  required
                  disabled={Boolean(editingRelease)}
                  value={tagName}
                  onChange={e => setTagName(e.target.value)}
                  placeholder="v1.0.0"
                  list="existing-repo-tags"
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-900 dark:text-white disabled:opacity-60"
                />
                <datalist id="existing-repo-tags">
                  {tags.map(t => (
                    <option key={t} value={t} />
                  ))}
                </datalist>
                <p className="mt-1 text-[11px] text-gray-500 dark:text-dark-muted">
                  Choose an existing tag or type a new tag name to create on publish.
                </p>
              </div>

              {!editingRelease && (
                <div>
                  <label className="block text-xs font-bold text-gray-700 dark:text-dark-text mb-1">
                    Target branch (if creating new tag)
                  </label>
                  <div className="relative">
                    <GitBranch className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <select
                      value={targetBranch}
                      onChange={e => setTargetBranch(e.target.value)}
                      className="w-full pl-8 pr-3 py-2 text-xs font-mono rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-900 dark:text-white"
                    >
                      {branches.map(b => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
            </div>

            {/* Release Title */}
            <div>
              <label className="block text-xs font-bold text-gray-700 dark:text-dark-text mb-1">
                Release title
              </label>
              <input
                type="text"
                value={title}
                onChange={e => setTitle(e.target.value)}
                placeholder="Release title (defaults to tag name)"
                className="w-full px-3 py-2 text-sm rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-900 dark:text-white"
              />
            </div>

            {/* Markdown Notes with Write/Preview */}
            <div className="rounded-lg border border-gray-300 dark:border-dark-border overflow-hidden">
              <div className="px-3 py-2 bg-gray-50 dark:bg-dark-hover/50 border-b border-gray-200 dark:border-dark-border flex items-center justify-between text-xs">
                <div className="flex space-x-2">
                  <button
                    type="button"
                    onClick={() => setNotePreview(false)}
                    className={`px-2.5 py-1 rounded font-semibold cursor-pointer ${
                      !notePreview ? 'bg-white dark:bg-dark-surface shadow-2xs text-gray-900 dark:text-white' : 'text-gray-500'
                    }`}
                  >
                    Write
                  </button>
                  <button
                    type="button"
                    onClick={() => setNotePreview(true)}
                    className={`px-2.5 py-1 rounded font-semibold cursor-pointer ${
                      notePreview ? 'bg-white dark:bg-dark-surface shadow-2xs text-gray-900 dark:text-white' : 'text-gray-500'
                    }`}
                  >
                    Preview
                  </button>
                </div>
                <span className="text-[11px] text-gray-400">Markdown supported</span>
              </div>

              {notePreview ? (
                <div className="p-4 min-h-[140px] bg-white dark:bg-dark-surface">
                  {note.trim() ? (
                    <MarkdownViewer content={note} />
                  ) : (
                    <span className="text-xs text-gray-400">Nothing to preview</span>
                  )}
                </div>
              ) : (
                <textarea
                  rows={6}
                  value={note}
                  onChange={e => setNote(e.target.value)}
                  placeholder="## What's Changed&#10;* Feature or fix summary&#10;* Full Changelog..."
                  className="w-full p-3 text-xs font-mono bg-white dark:bg-dark-bg text-gray-900 dark:text-white focus:outline-none"
                />
              )}
            </div>

            {/* Existing assets in edit mode */}
            {editingRelease && editingRelease.assets && editingRelease.assets.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs font-bold text-gray-700 dark:text-dark-text">Existing attached assets</div>
                <div className="divide-y divide-gray-100 dark:divide-dark-border rounded-lg border border-gray-200 dark:border-dark-border">
                  {editingRelease.assets.map(a => (
                    <div key={a.id} className="px-3 py-2 flex items-center justify-between text-xs">
                      <span className="font-mono text-gray-800 dark:text-gray-200">
                        {a.name} ({formatBytes(a.size_bytes)})
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDeleteAsset(editingRelease.id, a.id, a.name)}
                        className="text-red-600 hover:underline font-semibold cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Attach Binaries */}
            <div className="space-y-2">
              <label className="flex flex-col items-center justify-center p-5 rounded-lg border-2 border-dashed border-gray-300 dark:border-dark-border bg-gray-50/70 dark:bg-dark-bg hover:border-emerald-500 transition-colors cursor-pointer text-xs text-gray-600 dark:text-dark-muted">
                <Upload className="w-5 h-5 text-emerald-600 mb-1" />
                <span className="font-semibold text-gray-800 dark:text-white">
                  Attach binaries (JAR, tar.gz, zip, deb, exe)
                </span>
                <span className="text-[11px]">Click to select one or more files (up to 100 MB each)</span>
                <input
                  type="file"
                  multiple
                  className="hidden"
                  onChange={e => {
                    const picked = Array.from(e.target.files || []);
                    if (picked.length > 0) {
                      setPendingFiles(prev => [...prev, ...picked]);
                    }
                    e.target.value = '';
                  }}
                />
              </label>

              {pendingFiles.length > 0 && (
                <div className="divide-y divide-gray-100 dark:divide-dark-border rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg">
                  {pendingFiles.map((f, idx) => (
                    <div key={`${f.name}-${idx}`} className="px-3 py-2 flex items-center justify-between text-xs">
                      <span className="font-mono text-gray-800 dark:text-gray-200">
                        {f.name} <span className="text-gray-400">({formatBytes(f.size)})</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setPendingFiles(prev => prev.filter((_, i) => i !== idx))}
                        className="text-gray-400 hover:text-red-500 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Flags + Submit */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-gray-100 dark:border-dark-border">
              <label className="inline-flex items-center space-x-2 text-xs font-semibold text-gray-700 dark:text-dark-text cursor-pointer">
                <input
                  type="checkbox"
                  checked={isPrerelease}
                  onChange={e => setIsPrerelease(e.target.checked)}
                  className="rounded border-gray-300 text-amber-600 focus:ring-amber-500"
                />
                <span>Set as a pre-release</span>
              </label>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={e => handleSaveRelease(e as any, true)}
                  className="px-3.5 py-2 rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg hover:bg-gray-50 dark:hover:bg-dark-hover text-xs font-semibold text-gray-800 dark:text-dark-text cursor-pointer"
                >
                  Save draft
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                >
                  {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{editingRelease ? 'Update release' : 'Publish release'}</span>
                </button>
              </div>
            </div>
          </form>
        )}

        {/* RELEASES VIEW */}
        {tab === 'releases' ? (
          visibleReleases.length === 0 ? (
            <div className="p-12 rounded-xl border border-dashed border-gray-300 dark:border-dark-border bg-white dark:bg-dark-surface text-center space-y-3">
              <Package className="w-10 h-10 text-gray-300 dark:text-gray-600 mx-auto" />
              <h3 className="text-base font-bold text-gray-900 dark:text-white">
                {search.trim() ? 'No matching releases found' : "There aren't any releases here"}
              </h3>
              <p className="text-xs text-gray-500 dark:text-dark-muted max-w-md mx-auto">
                Releases bundle release notes, Git tags, source archives, and downloadable build binaries (JAR, tar.gz, installers).
              </p>
              {canWrite && !composeOpen && (
                <button
                  type="button"
                  onClick={() => openNewRelease(tags[0] || '')}
                  className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Create a new release</span>
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-6">
              {visibleReleases.map(rel => {
                const isLatest = rel.id === latestPublishedId;
                const assetsExpanded = collapsedAssets[rel.id] !== false; // default open like GitHub
                const assetCount = (rel.assets?.length || 0) + (canDownload ? 1 : 0);

                return (
                  <div
                    key={rel.id}
                    className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-sm p-5 sm:p-6 flex flex-col md:flex-row gap-6"
                  >
                    {/* Left Metadata Rail (GitHub style) */}
                    <div className="md:w-48 shrink-0 space-y-2.5 text-xs text-gray-500 dark:text-dark-muted">
                      <div className="font-semibold text-gray-700 dark:text-dark-text">
                        {formatRelDate(rel.published_at || rel.created_at)}
                      </div>
                      <div className="flex items-center space-x-2">
                        <div className="w-5 h-5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 font-bold flex items-center justify-center text-[10px]">
                          {(rel.publisher_name || owner).charAt(0).toUpperCase()}
                        </div>
                        <a
                          href={`/${rel.publisher_name || owner}`}
                          className="font-semibold text-gray-700 dark:text-dark-text hover:underline truncate"
                        >
                          @{rel.publisher_name || owner}
                        </a>
                      </div>
                      <div>
                        <a
                          href={`/${owner}/${repoName}/tree/${encodeURIComponent(rel.tag_name)}`}
                          className="inline-flex items-center space-x-1.5 px-2 py-0.5 rounded-md bg-gray-100 dark:bg-dark-hover text-gray-800 dark:text-gray-200 font-mono hover:text-emerald-600"
                        >
                          <TagIcon className="w-3 h-3" />
                          <span>{rel.tag_name}</span>
                        </a>
                      </div>
                    </div>

                    {/* Right Content Column */}
                    <div className="flex-1 min-w-0 space-y-4">
                      <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-gray-100 dark:border-dark-border">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <h3 className="text-xl font-extrabold text-gray-900 dark:text-white">
                            {rel.title || rel.tag_name}
                          </h3>
                          {isLatest && (
                            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300">
                              Latest
                            </span>
                          )}
                          {rel.is_prerelease && (
                            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300">
                              Pre-release
                            </span>
                          )}
                          {rel.is_draft && (
                            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold border border-gray-300 dark:border-gray-600 bg-gray-100 dark:bg-dark-hover text-gray-700 dark:text-gray-300">
                              Draft
                            </span>
                          )}
                        </div>

                        {canWrite && (
                          <div className="flex items-center space-x-1.5">
                            <button
                              type="button"
                              onClick={() => openEditRelease(rel)}
                              className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg border border-gray-200 dark:border-dark-border text-xs font-semibold text-gray-600 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-hover cursor-pointer"
                            >
                              <Edit3 className="w-3 h-3" />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteRelease(rel)}
                              className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg border border-red-200 dark:border-red-900/60 text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Delete</span>
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Markdown Notes */}
                      {rel.note && (
                        <div className="text-sm text-gray-800 dark:text-gray-200">
                          <MarkdownViewer content={rel.note} />
                        </div>
                      )}

                      {/* Assets Accordion (GitHub Style) */}
                      <div className="pt-2">
                        <button
                          type="button"
                          onClick={() =>
                            setCollapsedAssets(prev => ({
                              ...prev,
                              [rel.id]: !assetsExpanded,
                            }))
                          }
                          className="inline-flex items-center space-x-1.5 text-sm font-bold text-gray-900 dark:text-white mb-2 cursor-pointer"
                        >
                          {assetsExpanded ? (
                            <ChevronDown className="w-4 h-4 text-gray-500" />
                          ) : (
                            <ChevronRight className="w-4 h-4 text-gray-500" />
                          )}
                          <span>Assets</span>
                          <span className="px-2 py-0.5 rounded-full text-[11px] bg-gray-100 dark:bg-dark-hover text-gray-600 dark:text-dark-muted">
                            {assetCount}
                          </span>
                        </button>

                        {assetsExpanded && (
                          <div className="rounded-xl border border-gray-200 dark:border-dark-border divide-y divide-gray-100 dark:divide-dark-border overflow-hidden">
                            {(rel.assets || []).map(asset => (
                              <div
                                key={asset.id}
                                className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs hover:bg-gray-50/70 dark:hover:bg-dark-hover/40"
                              >
                                <div className="flex items-center space-x-2.5 min-w-0">
                                  <Package className="w-4 h-4 text-emerald-600 shrink-0" />
                                  {canDownload ? (
                                    <a
                                      href={api.getReleaseAssetDownloadUrl(owner, repoName, rel.id, asset.id)}
                                      className="font-mono font-bold text-emerald-600 dark:text-emerald-400 hover:underline truncate"
                                    >
                                      {asset.name}
                                    </a>
                                  ) : (
                                    <span className="font-mono font-bold text-gray-700 dark:text-gray-300 truncate">
                                      {asset.name}
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center space-x-4 shrink-0 text-gray-500 dark:text-dark-muted font-mono">
                                  <span>{formatBytes(asset.size_bytes)}</span>
                                  <span>{asset.download_count} downloads</span>
                                  {canDownload && (
                                    <a
                                      href={api.getReleaseAssetDownloadUrl(owner, repoName, rel.id, asset.id)}
                                      className="p-1 rounded hover:bg-gray-100 dark:hover:bg-dark-hover text-gray-700 dark:text-dark-text"
                                      title={`Download ${asset.name}`}
                                    >
                                      <Download className="w-3.5 h-3.5" />
                                    </a>
                                  )}
                                </div>
                              </div>
                            ))}

                            {canDownload && (
                              <div className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs hover:bg-gray-50/70 dark:hover:bg-dark-hover/40">
                                <div className="flex items-center space-x-2.5">
                                  <FileArchive className="w-4 h-4 text-gray-400 shrink-0" />
                                  <a
                                    href={api.getArchiveUrl(owner, repoName, rel.tag_name)}
                                    download={`${repoName}-${rel.tag_name}.zip`}
                                    className="font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
                                  >
                                    Source code (zip)
                                  </a>
                                </div>
                                <a
                                  href={api.getArchiveUrl(owner, repoName, rel.tag_name)}
                                  download={`${repoName}-${rel.tag_name}.zip`}
                                  className="text-gray-500 hover:text-gray-800 dark:hover:text-white"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                </a>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : (
          /* TAGS VIEW */
          <div className="bg-white dark:bg-dark-surface rounded-xl border border-gray-200 dark:border-dark-border shadow-sm divide-y divide-gray-100 dark:divide-dark-border overflow-hidden">
            {visibleTags.length === 0 ? (
              <div className="p-8 text-center text-sm text-gray-400">
                There aren't any Git tags yet.
              </div>
            ) : (
              visibleTags.map(t => {
                const matchingRel = releases.find(r => r.tag_name === t && (canWrite || !r.is_draft));
                return (
                  <div
                    key={t}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-gray-50 dark:hover:bg-dark-hover transition-colors"
                  >
                    <div className="flex items-center space-x-2.5">
                      <TagIcon className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      <a
                        href={`/${owner}/${repoName}/tree/${encodeURIComponent(t)}`}
                        className="font-mono text-sm font-bold text-gray-900 dark:text-white hover:underline"
                      >
                        {t}
                      </a>
                      {matchingRel && (
                        <button
                          type="button"
                          onClick={() => {
                            setTab('releases');
                            setSearch(t);
                          }}
                          className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 cursor-pointer"
                        >
                          <Archive className="w-3 h-3" />
                          <span>{matchingRel.title || 'Release'}</span>
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {canWrite && !matchingRel && (
                        <button
                          type="button"
                          onClick={() => openNewRelease(t)}
                          className="px-3 py-1 rounded bg-gray-100 dark:bg-dark-hover text-xs font-semibold text-gray-700 dark:text-dark-text hover:text-emerald-600 cursor-pointer"
                        >
                          Create release
                        </button>
                      )}
                      {canDownload && (
                        <a
                          href={api.getArchiveUrl(owner, repoName, t)}
                          download={`${repoName}-${t}.zip`}
                          className="px-3 py-1 rounded bg-emerald-50 dark:bg-emerald-950/40 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-800/60 flex items-center space-x-1 transition-colors"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>zip</span>
                        </a>
                      )}
                      <a
                        href={`/${owner}/${repoName}/tree/${encodeURIComponent(t)}`}
                        className="px-3 py-1 rounded bg-gray-100 dark:bg-dark-hover text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline flex items-center space-x-1"
                      >
                        <Code className="w-3.5 h-3.5" />
                        <span>Browse files</span>
                      </a>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    </div>
  );
};
