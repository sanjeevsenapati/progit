import React, { useCallback, useEffect, useState } from 'react';
import { ThemedSelect } from '../components/ThemedSelect';
import {
  Package,
  Copy,
  Check,
  Lock,
  Globe,
  Trash2,
  Download,
  Tag,
  Layers,
  Terminal,
  RefreshCw,
  Shield,
  Search,
  Loader2,
  ArrowLeft,
  AlertCircle,
  CheckCircle2,
  Archive,
  Box,
} from 'lucide-react';
import {
  api,
  Repository,
  RepoResponse,
  ContainerRepository,
  ContainerTag,
  ContainerManifest,
} from '../lib/api';
import { RepoNav } from '../components/RepoNav';
import { ArtifactPackagesPanel } from '../components/ArtifactPackagesPanel';
import { useAuth } from '../lib/theme';
import { usePlatformFeatures } from '../lib/useFeatures';

interface PackagesProps {
  owner?: string;
  repo?: string;
  embedded?: boolean;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export const Packages: React.FC<PackagesProps> = ({ owner, repo: repoName, embedded }) => {
  const { user } = useAuth();
  const features = usePlatformFeatures();
  const { registryEnabled, artifactoryEnabled } = features;
  const registryHost = typeof window !== 'undefined' ? window.location.host : 'localhost:3000';

  const [repoData, setRepoData] = useState<Repository | null>(null);
  const [repoPerms, setRepoPerms] = useState<RepoResponse['permissions']>();
  const [images, setImages] = useState<ContainerRepository[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detailImage, setDetailImage] = useState<ContainerRepository | null>(null);
  const [detailTags, setDetailTags] = useState<ContainerTag[]>([]);
  const [detailManifests, setDetailManifests] = useState<ContainerManifest[]>([]);
  const [canWrite, setCanWrite] = useState(false);
  const [canAdmin, setCanAdmin] = useState(false);

  const [keepLastTags, setKeepLastTags] = useState(20);
  const [expireDays, setExpireDays] = useState(7);
  const [showPolicy, setShowPolicy] = useState(false);
  const [gcRunning, setGcRunning] = useState(false);
  const [cliTool, setCliTool] = useState<'docker' | 'podman'>('docker');
  const [selectedTag, setSelectedTag] = useState<string>('');
  const [copiedText, setCopiedText] = useState('');
  const [activeRegistryTab, setActiveRegistryTab] = useState<'containers' | 'artifacts'>('containers');

  useEffect(() => {
    if (!registryEnabled && artifactoryEnabled) {
      setActiveRegistryTab('artifacts');
    } else if (registryEnabled && !artifactoryEnabled) {
      setActiveRegistryTab('containers');
    }
  }, [registryEnabled, artifactoryEnabled]);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const showToast = (message: string, type: 'success' | 'error' = 'success') => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4000);
  };

  const copyCommand = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedText(text);
    setTimeout(() => setCopiedText(''), 1500);
  };

  const loadImages = useCallback(async () => {
    try {
      const promises: Promise<any>[] = [
        api.listRegistryImages({ owner, repo: repoName, q: search.trim() || undefined }),
      ];
      if (owner && repoName && !embedded) {
        promises.push(api.getRepo(owner, repoName));
      }
      const results = await Promise.all(promises);
      setImages(results[0]?.images || []);
      if (results[1]?.repository) {
        setRepoData(results[1].repository);
        setRepoPerms(results[1].permissions);
      }
    } catch (err: any) {
      showToast(err.message || 'Failed to load container registry', 'error');
    } finally {
      setLoading(false);
    }
  }, [owner, repoName, search, embedded]);

  const loadDetail = useCallback(async (id: number) => {
    try {
      const res = await api.getRegistryRepo(id);
      setDetailImage(res.image);
      const tList = res.tags || [];
      setDetailTags(tList);
      setSelectedTag(prev => {
        if (prev && tList.some(t => t.tag === prev)) return prev;
        const latest = tList.find(t => t.tag === 'latest');
        return latest ? latest.tag : (tList[0]?.tag || 'latest');
      });
      setDetailManifests(res.manifests || []);
      setCanWrite(res.can_write);
      setCanAdmin(res.can_admin);
    } catch (err: any) {
      showToast(err.message || 'Failed to load image details', 'error');
    }
  }, []);

  useEffect(() => {
    loadImages();
  }, [loadImages]);

  useEffect(() => {
    if (selectedId) {
      loadDetail(selectedId);
    } else {
      setDetailImage(null);
      setDetailTags([]);
      setDetailManifests([]);
    }
  }, [selectedId, loadDetail]);

  useEffect(() => {
    if (owner && user) {
      api
        .getRegistryRetention(owner)
        .then(pol => {
          setKeepLastTags(pol.keep_last_tags);
          setExpireDays(pol.expire_untagged_days);
        })
        .catch(() => {});
    }
  }, [owner, user]);

  const handleToggleVisibility = async () => {
    if (!detailImage) return;
    const nextVis = detailImage.visibility === 'public' ? 'private' : 'public';
    try {
      const updated = await api.updateRegistryRepoVisibility(detailImage.id, nextVis);
      setDetailImage(updated);
      showToast(`Image visibility changed to ${nextVis}`);
      loadImages();
    } catch (err: any) {
      showToast(err.message || 'Visibility update failed', 'error');
    }
  };

  const handleDeleteTag = async (tag: string) => {
    if (!detailImage) return;
    try {
      await api.deleteRegistryTag(detailImage.id, tag);
      showToast(`Deleted tag :${tag}`);
      loadDetail(detailImage.id);
      loadImages();
    } catch (err: any) {
      showToast(err.message || 'Delete tag failed', 'error');
    }
  };

  const handleDeleteImageRepo = async () => {
    if (!detailImage) return;
    try {
      const res = await api.deleteRegistryRepo(detailImage.id);
      const freed = res.gc ? formatBytes(res.gc.bytes_reclaimed) : '0 B';
      showToast(`Deleted ${detailImage.full_name} (reclaimed ${freed})`);
      setSelectedId(null);
      loadImages();
    } catch (err: any) {
      showToast(err.message || 'Delete image failed', 'error');
    }
  };

  const handleSaveRetention = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!owner) return;
    try {
      await api.updateRegistryRetention(owner, keepLastTags, expireDays);
      showToast(`Saved retention policy for ${owner}`);
      setShowPolicy(false);
    } catch (err: any) {
      showToast(err.message || 'Failed to save retention policy', 'error');
    }
  };

  const handleRunGC = async () => {
    setGcRunning(true);
    try {
      const report = await api.runAdminRegistryGC(true);
      showToast(
        `Registry GC finished: ${report.blobs_removed} blobs removed, ${formatBytes(report.bytes_reclaimed)} reclaimed`
      );
      loadImages();
      if (selectedId) loadDetail(selectedId);
    } catch (err: any) {
      showToast(err.message || 'Garbage collection failed', 'error');
    } finally {
      setGcRunning(false);
    }
  };

  const sampleNS = owner || user?.username || 'admin';
  const sampleImg = repoName || 'myapp';
  const pushExample = `${cliTool} login ${registryHost} -u ${user?.username || 'admin'} -p $PROGIT_TOKEN\n${cliTool} tag myimage:latest ${registryHost}/${sampleNS}/${sampleImg}:latest\n${cliTool} push ${registryHost}/${sampleNS}/${sampleImg}:latest`;

  const body = (
    <div className={embedded ? 'space-y-5' : 'max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6'}>
      {/* Unified Phase 1 & Phase 2 Tab Bar */}
      {(registryEnabled || artifactoryEnabled) && (
        <div className="flex flex-wrap items-center gap-2 border-b border-gray-200 dark:border-dark-border pb-3">
          {registryEnabled && (
            <button
              type="button"
              onClick={() => setActiveRegistryTab('containers')}
              className={`inline-flex items-center space-x-2 px-3.5 py-2 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                activeRegistryTab === 'containers'
                  ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                  : 'bg-white dark:bg-dark-surface text-gray-700 dark:text-dark-text border-gray-200 dark:border-dark-border hover:border-emerald-400'
              }`}
            >
              <Box className="w-4 h-4" />
              <span>Container Images (OCI)</span>
            </button>
          )}
          {artifactoryEnabled && (
            <button
              type="button"
              onClick={() => setActiveRegistryTab('artifacts')}
              className={`inline-flex items-center space-x-2 px-3.5 py-2 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                activeRegistryTab === 'artifacts'
                  ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                  : 'bg-white dark:bg-dark-surface text-gray-700 dark:text-dark-text border-gray-200 dark:border-dark-border hover:border-emerald-400'
              }`}
            >
              <Archive className="w-4 h-4" />
              <span>Artifactory (Maven / Generic / npm / PyPI / Go)</span>
            </button>
          )}
        </div>
      )}

      {features.loaded && !registryEnabled && !artifactoryEnabled ? (
        <div className="p-10 rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/30 text-center space-y-2">
          <Package className="w-9 h-9 text-amber-500 mx-auto" />
          <div className="text-sm font-bold text-amber-900 dark:text-amber-200">
            Container Registry &amp; Artifactory Disabled
          </div>
          <p className="text-xs text-amber-800 dark:text-amber-300 max-w-md mx-auto">
            Both OCI Container Registry and Artifactory are disabled by the site administrator. Enable them under Administration &rarr; Configuration.
          </p>
        </div>
      ) : owner && repoName && repoData && repoData.enable_packages === false ? (
        <div className="p-10 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface text-center space-y-2">
          <Package className="w-9 h-9 text-gray-400 mx-auto" />
          <div className="text-sm font-bold text-gray-900 dark:text-white">
            Packages Disabled for {owner}/{repoName}
          </div>
          <p className="text-xs text-gray-500 dark:text-dark-muted max-w-md mx-auto">
            The Packages &amp; Registry tab is disabled in Repository Settings &rarr; Features. Re-enable it there to view repository packages.
          </p>
        </div>
      ) : activeRegistryTab === 'artifacts' && artifactoryEnabled ? (
        <ArtifactPackagesPanel owner={owner} repo={repoName} registryHost={registryHost} />
      ) : (
        <>
          {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-lg shadow-lg text-xs font-semibold flex items-center space-x-2 border ${
            toast.type === 'error'
              ? 'bg-red-600 text-white border-red-700'
              : 'bg-emerald-600 text-white border-emerald-700'
          }`}
        >
          {toast.type === 'error' ? <AlertCircle className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center space-x-2.5">
          <Package className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
          <div>
            <h2 className="text-lg font-bold text-gray-900 dark:text-white">
              OCI Container Registry
              {owner ? ` — ${owner}${repoName ? '/' + repoName : ''}` : ''}
            </h2>
            <p className="text-xs text-gray-500 dark:text-dark-muted">
              Push and pull multi-arch Docker &amp; Podman images directly via <code className="font-mono">{registryHost}</code>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {owner && user && (
            <button
              type="button"
              onClick={() => setShowPolicy(p => !p)}
              className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-surface text-xs font-semibold text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-hover cursor-pointer"
            >
              <Shield className="w-3.5 h-3.5" />
              <span>Retention Policy</span>
            </button>
          )}
          {user?.is_admin && (
            <button
              type="button"
              disabled={gcRunning}
              onClick={handleRunGC}
              className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${gcRunning ? 'animate-spin' : ''}`} />
              <span>{gcRunning ? 'Running GC...' : 'Run Blob GC'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Retention Policy Panel */}
      {showPolicy && owner && (
        <form
          onSubmit={handleSaveRetention}
          className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-white dark:bg-dark-surface p-4 shadow-xs grid grid-cols-1 sm:grid-cols-3 gap-4 items-end"
        >
          <div>
            <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1">
              Keep Recent Non-Release Tags
            </label>
            <input
              type="number"
              min={1}
              max={500}
              value={keepLastTags}
              onChange={e => setKeepLastTags(parseInt(e.target.value, 10) || 1)}
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1">
              Expire Untagged Manifests (Days)
            </label>
            <input
              type="number"
              min={0}
              max={365}
              value={expireDays}
              onChange={e => setExpireDays(parseInt(e.target.value, 10) || 0)}
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-900 dark:text-white"
            />
          </div>
          <div className="flex space-x-2">
            <button
              type="submit"
              className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
            >
              Save Policy
            </button>
            <button
              type="button"
              onClick={() => setShowPolicy(false)}
              className="px-3 py-1.5 rounded-lg border border-gray-300 dark:border-dark-border text-xs font-semibold text-gray-600 dark:text-dark-muted cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Quick CLI Card */}
      <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-slate-950 text-slate-100 p-4 space-y-2 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
          <div className="flex items-center space-x-3">
            <span className="inline-flex items-center space-x-1.5 font-semibold">
              <Terminal className="w-3.5 h-3.5 text-emerald-400" />
              <span>Push / Pull CLI</span>
            </span>
            <div className="inline-flex rounded-md border border-slate-800 bg-slate-900 p-0.5 text-[11px]">
              {(['docker', 'podman'] as const).map(tool => (
                <button
                  key={tool}
                  type="button"
                  onClick={() => setCliTool(tool)}
                  className={`px-2 py-0.5 rounded font-semibold capitalize cursor-pointer ${
                    cliTool === tool ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {tool}
                </button>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={() => copyCommand(pushExample)}
            className="inline-flex items-center space-x-1 hover:text-white cursor-pointer"
          >
            {copiedText === pushExample ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedText === pushExample ? 'Copied' : 'Copy'}</span>
          </button>
        </div>
        <pre className="text-xs font-mono text-emerald-300 overflow-x-auto leading-relaxed">{pushExample}</pre>
      </div>

      {/* DETAIL OR LIST VIEW */}
      {selectedId && detailImage ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface p-5 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <button
                  type="button"
                  onClick={() => setSelectedId(null)}
                  className="inline-flex items-center space-x-1 text-xs font-semibold text-gray-500 hover:text-emerald-600 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back to container images</span>
                </button>
                <div className="flex items-center space-x-2.5">
                  <h3 className="text-base font-bold text-gray-900 dark:text-white font-mono">
                    {detailImage.full_name}
                  </h3>
                  <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border border-gray-200 dark:border-dark-border text-gray-700 dark:text-dark-text">
                    {detailImage.visibility === 'public' ? <Globe className="w-3 h-3 text-emerald-500" /> : <Lock className="w-3 h-3 text-amber-500" />}
                    <span>{detailImage.visibility}</span>
                  </span>
                </div>
                <div className="text-xs text-gray-500 dark:text-dark-muted flex flex-wrap gap-3">
                  <span>Tags: <strong>{detailTags.length}</strong></span>
                  <span>Pulls: <strong>{detailImage.pull_count}</strong></span>
                  <span>Total Tagged Size: <strong>{formatBytes(detailImage.total_size_bytes)}</strong></span>
                </div>
              </div>

              {canAdmin && (
                <div className="flex items-center space-x-2">
                  <button
                    type="button"
                    onClick={handleToggleVisibility}
                    className="px-3 py-1.5 rounded-lg border border-gray-300 dark:border-dark-border text-xs font-semibold text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-hover cursor-pointer"
                  >
                    Make {detailImage.visibility === 'public' ? 'Private' : 'Public'}
                  </button>
                  <button
                    type="button"
                    onClick={handleDeleteImageRepo}
                    className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Image</span>
                  </button>
                </div>
              )}
            </div>

            {/* GHCR-Style Prominent Pull Container Image Box */}
            {(() => {
              const activeTagObj = detailTags.find(t => t.tag === selectedTag) || detailTags[0];
              const activeTagName = activeTagObj?.tag || 'latest';
              const activePullCmd = `${cliTool} pull ${registryHost}/${detailImage.full_name}:${activeTagName}`;
              const digestPullCmd = activeTagObj?.digest
                ? `${cliTool} pull ${registryHost}/${detailImage.full_name}@${activeTagObj.digest}`
                : '';
              return (
                <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center space-x-2">
                      <Terminal className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      <h4 className="text-xs font-bold text-gray-900 dark:text-white">
                        Using the container image
                      </h4>
                    </div>
                    <div className="flex items-center space-x-2">
                      {detailTags.length > 0 && (
                        <ThemedSelect
                          value={activeTagName}
                          onChange={setSelectedTag}
                          ariaLabel="Select Image Tag"
                          menuWidthClass="min-w-[8rem]"
                          buttonClassName="py-1 font-mono bg-white dark:bg-dark-surface"
                          options={detailTags.map(t => ({ value: t.tag, label: `:${t.tag}` }))}
                        />
                      )}
                      <div className="inline-flex rounded-md border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-surface p-0.5 text-[11px]">
                        {(['docker', 'podman'] as const).map(tool => (
                          <button
                            key={tool}
                            type="button"
                            onClick={() => setCliTool(tool)}
                            className={`px-2 py-0.5 rounded font-semibold capitalize cursor-pointer ${
                              cliTool === tool ? 'bg-emerald-600 text-white' : 'text-gray-600 dark:text-dark-muted'
                            }`}
                          >
                            {tool}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg bg-slate-950 text-emerald-300 font-mono text-xs border border-slate-800">
                    <code className="truncate select-all">{activePullCmd}</code>
                    <button
                      type="button"
                      onClick={() => copyCommand(activePullCmd)}
                      className="inline-flex items-center space-x-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-sans font-semibold shrink-0 cursor-pointer"
                    >
                      {copiedText === activePullCmd ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedText === activePullCmd ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>

                  {digestPullCmd && (
                    <div className="flex items-center justify-between gap-2 text-[11px] text-gray-500 dark:text-dark-muted">
                      <span className="font-mono truncate">
                        Or pull by digest: <code className="text-gray-700 dark:text-gray-300">{digestPullCmd}</code>
                      </span>
                      <button
                        type="button"
                        onClick={() => copyCommand(digestPullCmd)}
                        className="text-emerald-600 dark:text-emerald-400 font-semibold hover:underline shrink-0 cursor-pointer"
                      >
                        {copiedText === digestPullCmd ? 'Copied digest' : 'Copy digest'}
                      </button>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Tags Table */}
            <div className="border-t border-gray-100 dark:border-dark-border pt-4 space-y-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-dark-muted flex items-center space-x-1.5">
                <Tag className="w-3.5 h-3.5" />
                <span>Image Tags ({detailTags.length})</span>
              </h4>
              {detailTags.length === 0 ? (
                <p className="text-xs text-gray-400">No active tags.</p>
              ) : (
                <div className="divide-y divide-gray-100 dark:divide-dark-border">
                  {detailTags.map(t => {
                    const pullCmd = `${cliTool} pull ${registryHost}/${detailImage.full_name}:${t.tag}`;
                    return (
                      <div key={t.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center space-x-2">
                            <code className="px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-mono font-bold">
                              :{t.tag}
                            </code>
                            {(t.os || t.architecture) && (
                              <span className="text-[11px] font-mono text-gray-500 dark:text-dark-muted">
                                {t.os || 'linux'}/{t.architecture || 'amd64'}
                              </span>
                            )}
                            <span className="text-[11px] text-gray-400">{formatBytes(t.size_bytes)}</span>
                          </div>
                          <div className="text-[11px] font-mono text-gray-600 dark:text-gray-300 truncate">
                            {pullCmd}
                          </div>
                          <div className="text-[11px] text-gray-500 dark:text-dark-muted font-mono truncate">
                            {t.digest} • pushed by {t.pushed_by || 'ci'}
                          </div>
                        </div>

                        <div className="flex items-center space-x-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => copyCommand(pullCmd)}
                            className="inline-flex items-center space-x-1 px-2.5 py-1 rounded border border-gray-200 dark:border-dark-border text-[11px] font-semibold hover:bg-gray-50 dark:hover:bg-dark-hover cursor-pointer"
                          >
                            {copiedText === pullCmd ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                            <span>{copiedText === pullCmd ? 'Copied' : 'Copy pull'}</span>
                          </button>
                          {canWrite && (
                            <button
                              type="button"
                              onClick={() => handleDeleteTag(t.tag)}
                              className="p-1 rounded text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                              title="Delete tag"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Manifest Digests */}
            {detailManifests.length > 0 && (
              <div className="border-t border-gray-100 dark:border-dark-border pt-4 space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-dark-muted flex items-center space-x-1.5">
                  <Layers className="w-3.5 h-3.5" />
                  <span>Stored Manifests ({detailManifests.length})</span>
                </h4>
                <div className="space-y-1.5">
                  {detailManifests.map(m => (
                    <div
                      key={m.id}
                      className="px-3 py-2 rounded-lg bg-gray-50 dark:bg-dark-bg border border-gray-200 dark:border-dark-border flex flex-wrap items-center justify-between gap-2 text-[11px]"
                    >
                      <div className="font-mono text-gray-700 dark:text-gray-300 truncate">{m.digest}</div>
                      <div className="flex items-center space-x-3 text-gray-500 dark:text-dark-muted">
                        {m.is_index && (
                          <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 font-semibold">
                            Multi-Arch Index
                          </span>
                        )}
                        <span>{m.os || 'linux'}/{m.architecture || 'any'}</span>
                        <span>{formatBytes(m.total_size_bytes)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="relative max-w-md">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Filter container images..."
              className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface text-gray-900 dark:text-white"
            />
          </div>

          {loading ? (
            <div className="py-12 flex justify-center">
              <Loader2 className="w-6 h-6 text-emerald-500 animate-spin" />
            </div>
          ) : images.length === 0 ? (
            <div className="p-10 rounded-xl border border-dashed border-gray-300 dark:border-dark-border bg-white dark:bg-dark-surface text-center space-y-2">
              <Package className="w-9 h-9 text-gray-300 dark:text-gray-600 mx-auto" />
              <div className="text-sm font-bold text-gray-800 dark:text-white">No container images pushed yet</div>
              <p className="text-xs text-gray-500 dark:text-dark-muted max-w-md mx-auto">
                Push any OCI container via <code className="font-mono">podman push</code> / <code className="font-mono">docker push</code> or via ProGit Actions using <code className="font-mono">$PROGIT_REGISTRY</code>.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {images.map(img => {
                const primaryTag = img.tags?.[0]?.tag || 'latest';
                const cardPullCmd = `${cliTool} pull ${registryHost}/${img.full_name}:${primaryTag}`;
                return (
                  <div
                    key={img.id}
                    onClick={() => setSelectedId(img.id)}
                    className="text-left p-4 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface hover:border-emerald-400/70 transition-all shadow-xs space-y-2.5 cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-sm font-mono text-emerald-600 dark:text-emerald-400 truncate">
                        {img.full_name}
                      </span>
                      <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border border-gray-200 dark:border-dark-border text-gray-600 dark:text-dark-muted">
                        {img.visibility === 'public' ? <Globe className="w-3 h-3 text-emerald-500" /> : <Lock className="w-3 h-3 text-amber-500" />}
                        <span>{img.visibility}</span>
                      </span>
                    </div>

                    {img.tags && img.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {img.tags.map(t => (
                          <code
                            key={t.id}
                            className="px-2 py-0.5 rounded bg-gray-100 dark:bg-dark-hover text-[11px] font-mono text-gray-700 dark:text-gray-300"
                          >
                            :{t.tag}
                          </code>
                        ))}
                      </div>
                    )}

                    <div
                      onClick={e => e.stopPropagation()}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-950 text-emerald-300 font-mono text-[11px] border border-slate-800"
                    >
                      <code className="truncate select-all">{cardPullCmd}</code>
                      <button
                        type="button"
                        onClick={() => copyCommand(cardPullCmd)}
                        className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-sans font-semibold shrink-0 cursor-pointer"
                      >
                        {copiedText === cardPullCmd ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedText === cardPullCmd ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>

                    <div className="flex items-center space-x-4 text-xs text-gray-500 dark:text-dark-muted pt-1">
                      <span className="inline-flex items-center space-x-1">
                        <Tag className="w-3.5 h-3.5" />
                        <span>{img.tag_count} tags</span>
                      </span>
                      <span className="inline-flex items-center space-x-1">
                        <Download className="w-3.5 h-3.5" />
                        <span>{img.pull_count} pulls</span>
                      </span>
                      <span>{formatBytes(img.total_size_bytes)}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
        </>
      )}
    </div>
  );

  if (embedded) {
    return body;
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-dark-bg">
      {repoData && <RepoNav repo={repoData} permissions={repoPerms} activeTab="packages" />}
      {body}
    </div>
  );
};
