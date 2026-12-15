import React, { useCallback, useEffect, useState } from 'react';
import { ThemedSelect } from './ThemedSelect';
import {
  Archive,
  ArrowLeft,
  Box,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  ShieldCheck,
  Tag,
  Terminal,
  Trash2,
  AlertCircle,
} from 'lucide-react';
import {
  api,
  ArtifactPackage,
  ArtifactPackageFile,
  ArtifactPackageVersion,
} from '../lib/api';
import { useAuth } from '../lib/theme';

interface ArtifactPackagesPanelProps {
  owner?: string;
  repo?: string;
  registryHost: string;
}

type EcosystemType = 'all' | 'generic' | 'maven' | 'npm' | 'pypi' | 'go';

const ECOSYSTEM_BADGES: Record<string, { label: string; color: string }> = {
  maven: { label: 'Maven', color: 'bg-orange-100 text-orange-800 border-orange-200 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-800' },
  generic: { label: 'Generic', color: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800' },
  npm: { label: 'npm', color: 'bg-red-100 text-red-800 border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800' },
  pypi: { label: 'PyPI', color: 'bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800' },
  go: { label: 'Go', color: 'bg-cyan-100 text-cyan-800 border-cyan-200 dark:bg-cyan-950/50 dark:text-cyan-300 dark:border-cyan-800' },
};

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function fileDownloadURL(pkg: ArtifactPackage, ver: ArtifactPackageVersion, file: ArtifactPackageFile): string {
  const base = `/api/v1/packages/${encodeURIComponent(pkg.owner_name)}`;
  switch (pkg.pkg_type) {
    case 'maven': {
      const parts = pkg.name.split(':');
      const groupPath = (parts[0] || '').split('.').join('/');
      const artifactId = parts[1] || pkg.name;
      return `${base}/maven/${groupPath}/${encodeURIComponent(artifactId)}/${encodeURIComponent(ver.version)}/${encodeURIComponent(file.filename)}`;
    }
    case 'npm':
      return `${base}/npm/${pkg.name}/-/${encodeURIComponent(file.filename)}`;
    case 'pypi':
      return `${base}/pypi/files/${encodeURIComponent(pkg.name)}/${encodeURIComponent(ver.version)}/${encodeURIComponent(file.filename)}`;
    case 'go':
      return `${base}/go/${pkg.name}/@v/${encodeURIComponent(file.filename)}`;
    default:
      return `${base}/generic/${encodeURIComponent(pkg.name)}/${encodeURIComponent(ver.version)}/${encodeURIComponent(file.filename)}`;
  }
}

function buildQuickPullSnippet(pkg: ArtifactPackage, ver: string, origin: string): string {
  const version = ver || pkg.latest_version || '1.0.0';
  const base = `${origin}/api/v1/packages/${pkg.owner_name}`;
  switch (pkg.pkg_type) {
    case 'maven': {
      const [groupId = 'com.example', artifactId = pkg.name] = pkg.name.split(':');
      return `<dependency>\n  <groupId>${groupId}</groupId>\n  <artifactId>${artifactId}</artifactId>\n  <version>${version}</version>\n</dependency>\n<!-- Repository URL: ${base}/maven -->`;
    }
    case 'npm':
      return `npm config set registry ${base}/npm\nnpm install ${pkg.name}@${version}`;
    case 'pypi':
      return `pip install --index-url ${base}/pypi/simple/ ${pkg.name}==${version}`;
    case 'go':
      return `GOPROXY=${base}/go go get ${pkg.name}@${version}`;
    default:
      return `curl -fsSL -O -u $PROGIT_USER:$PROGIT_TOKEN ${base}/generic/${pkg.name}/${version}/<filename>`;
  }
}

export const ArtifactPackagesPanel: React.FC<ArtifactPackagesPanelProps> = ({ owner, repo, registryHost }) => {
  const { user } = useAuth();
  const origin = typeof window !== 'undefined' ? window.location.origin : `http://${registryHost}`;

  const [packagesList, setPackagesList] = useState<ArtifactPackage[]>([]);
  const [ecosystem, setEcosystem] = useState<EcosystemType>('all');
  const [cliTab, setCliTab] = useState<Exclude<EcosystemType, 'all'>>('maven');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detailPkg, setDetailPkg] = useState<ArtifactPackage | null>(null);
  const [detailVersions, setDetailVersions] = useState<ArtifactPackageVersion[]>([]);
  const [linkedRepoName, setLinkedRepoName] = useState('');
  const [canWrite, setCanWrite] = useState(false);
  const [canAdmin, setCanAdmin] = useState(false);

  const [gcRunning, setGcRunning] = useState(false);
  const [copiedText, setCopiedText] = useState('');
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const showToast = (message: string, type: 'success' | 'error' = 'success') => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4000);
  };

  const copyText = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedText(text);
    setTimeout(() => setCopiedText(''), 1500);
  };

  const loadPackages = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.listArtifactPackages({
        owner,
        type: ecosystem === 'all' ? undefined : ecosystem,
        repo,
        q: search.trim() || undefined,
      });
      setPackagesList(res.packages || []);
    } catch (err: any) {
      showToast(err.message || 'Failed to load packages', 'error');
    } finally {
      setLoading(false);
    }
  }, [owner, repo, ecosystem, search]);

  const loadDetail = useCallback(async (id: number) => {
    try {
      const res = await api.getArtifactPackage(id);
      setDetailPkg(res.package);
      setDetailVersions(res.versions || []);
      setLinkedRepoName(res.linked_repo_name || '');
      setCanWrite(res.can_write);
      setCanAdmin(res.can_admin);
    } catch (err: any) {
      showToast(err.message || 'Failed to load package details', 'error');
    }
  }, []);

  useEffect(() => {
    loadPackages();
  }, [loadPackages]);

  useEffect(() => {
    if (selectedId) {
      loadDetail(selectedId);
    } else {
      setDetailPkg(null);
      setDetailVersions([]);
      setLinkedRepoName('');
    }
  }, [selectedId, loadDetail]);

  const handleVisibilityChange = async (vis: 'private' | 'internal' | 'public') => {
    if (!detailPkg) return;
    try {
      const updated = await api.updateArtifactPackageVisibility(detailPkg.id, vis);
      setDetailPkg(updated);
      showToast(`Package visibility set to ${vis}`);
      loadPackages();
    } catch (err: any) {
      showToast(err.message || 'Failed to update visibility', 'error');
    }
  };

  const handleDeleteVersion = async (ver: string) => {
    if (!detailPkg) return;
    try {
      await api.deleteArtifactPackageVersion(detailPkg.id, ver);
      showToast(`Deleted version ${ver}`);
      loadDetail(detailPkg.id);
      loadPackages();
    } catch (err: any) {
      showToast(err.message || 'Failed to delete version', 'error');
    }
  };

  const handleDeletePackage = async () => {
    if (!detailPkg) return;
    try {
      const res = await api.deleteArtifactPackage(detailPkg.id);
      const freed = res.gc ? formatBytes(res.gc.bytes_freed) : '0 B';
      showToast(`Deleted ${detailPkg.full_name} (freed ${freed})`);
      setSelectedId(null);
      loadPackages();
    } catch (err: any) {
      showToast(err.message || 'Failed to delete package', 'error');
    }
  };

  const handleRunGC = async () => {
    setGcRunning(true);
    try {
      const rep = await api.runAdminPackagesGC();
      showToast(`Package GC: checked ${rep.blobs_checked} blobs, deleted ${rep.blobs_deleted} (${formatBytes(rep.bytes_freed)})`);
    } catch (err: any) {
      showToast(err.message || 'Package GC failed', 'error');
    } finally {
      setGcRunning(false);
    }
  };

  const sampleOwner = owner || user?.username || 'admin';
  const sampleRepo = repo || 'myapp';
  const cliExamples: Record<Exclude<EcosystemType, 'all'>, string> = {
    maven: `mvn deploy -DaltDeploymentRepository=progit::default::${origin}/api/v1/packages/${sampleOwner}/maven`,
    generic: `curl -fsSL -u ${user?.username || 'admin'}:$PROGIT_TOKEN -T target/app.jar \\\n  ${origin}/api/v1/packages/${sampleOwner}/generic/${sampleRepo}/1.0.0/app.jar`,
    npm: `npm config set //${registryHost}/api/v1/packages/${sampleOwner}/npm/:_authToken=$PROGIT_TOKEN\nnpm publish --registry=${origin}/api/v1/packages/${sampleOwner}/npm`,
    pypi: `twine upload --repository-url ${origin}/api/v1/packages/${sampleOwner}/pypi/ -u ${user?.username || 'admin'} -p $PROGIT_TOKEN dist/*`,
    go: `curl -fsSL -u ${user?.username || 'admin'}:$PROGIT_TOKEN -T v1.0.0.zip \\\n  ${origin}/api/v1/packages/${sampleOwner}/go/${sampleOwner}/${sampleRepo}/@v/v1.0.0.zip`,
  };
  const activeCliCmd = cliExamples[cliTab];

  return (
    <div className="space-y-5">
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

      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center space-x-2.5">
          <Archive className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
          <div>
            <h2 className="text-lg font-bold text-gray-900 dark:text-white">
              Artifactory
              {owner ? ` — ${owner}${repo ? '/' + repo : ''}` : ''}
            </h2>
            <p className="text-xs text-gray-500 dark:text-dark-muted">
              Host versioned Maven, Generic, npm, PyPI &amp; Go artifacts with deduplicated SHA-256 blob storage
            </p>
          </div>
        </div>

        {user?.is_admin && (
          <button
            type="button"
            disabled={gcRunning}
            onClick={handleRunGC}
            className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer self-start sm:self-auto"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${gcRunning ? 'animate-spin' : ''}`} />
            <span>{gcRunning ? 'Running GC...' : 'Run Blob GC'}</span>
          </button>
        )}
      </div>

      {/* Quick CLI Card */}
      <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-slate-950 text-slate-100 p-4 space-y-2 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
          <div className="flex items-center space-x-3">
            <span className="inline-flex items-center space-x-1.5 font-semibold">
              <Terminal className="w-3.5 h-3.5 text-emerald-400" />
              <span>Publish / Consume CLI</span>
            </span>
            <div className="inline-flex rounded-md border border-slate-800 bg-slate-900 p-0.5 text-[11px]">
              {(['maven', 'generic', 'npm', 'pypi', 'go'] as const).map(eco => (
                <button
                  key={eco}
                  type="button"
                  onClick={() => setCliTab(eco)}
                  className={`px-2 py-0.5 rounded font-semibold uppercase cursor-pointer ${
                    cliTab === eco ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {eco}
                </button>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={() => copyText(activeCliCmd)}
            className="inline-flex items-center space-x-1 hover:text-white cursor-pointer"
          >
            {copiedText === activeCliCmd ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedText === activeCliCmd ? 'Copied' : 'Copy'}</span>
          </button>
        </div>
        <pre className="text-xs font-mono text-emerald-300 overflow-x-auto leading-relaxed">{activeCliCmd}</pre>
      </div>

      {/* Detail or List */}
      {selectedId && detailPkg ? (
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
                  <span>All Packages</span>
                </button>
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`px-2 py-0.5 rounded text-[11px] font-bold border ${ECOSYSTEM_BADGES[detailPkg.pkg_type]?.color || 'bg-gray-100 text-gray-700 border-gray-200'}`}>
                    {ECOSYSTEM_BADGES[detailPkg.pkg_type]?.label || detailPkg.pkg_type}
                  </span>
                  <h3 className="text-lg font-bold font-mono text-gray-900 dark:text-white">
                    {detailPkg.owner_name}/{detailPkg.name}
                  </h3>
                  <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border border-gray-200 dark:border-dark-border">
                    {detailPkg.visibility === 'public' ? (
                      <Globe className="w-3 h-3 text-emerald-500" />
                    ) : detailPkg.visibility === 'internal' ? (
                      <ShieldCheck className="w-3 h-3 text-sky-500" />
                    ) : (
                      <Lock className="w-3 h-3 text-amber-500" />
                    )}
                    <span>{detailPkg.visibility}</span>
                  </span>
                </div>
                {detailPkg.description && (
                  <p className="text-xs text-gray-600 dark:text-dark-muted">{detailPkg.description}</p>
                )}
                <div className="flex flex-wrap items-center gap-4 text-xs text-gray-500 dark:text-dark-muted">
                  <span>{detailPkg.version_count || detailVersions.length} versions</span>
                  <span>{detailPkg.download_count} downloads</span>
                  <span>{formatBytes(detailPkg.total_bytes || 0)} total</span>
                  {linkedRepoName && (
                    <a
                      href={`/${linkedRepoName}`}
                      className="inline-flex items-center space-x-1 text-emerald-600 dark:text-emerald-400 hover:underline font-semibold"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>Repo: {linkedRepoName}</span>
                    </a>
                  )}
                </div>
              </div>

              {canAdmin && (
                <div className="flex flex-wrap items-center gap-2">
                  <ThemedSelect
                    value={detailPkg.visibility}
                    onChange={v => handleVisibilityChange(v as 'private' | 'internal' | 'public')}
                    ariaLabel="Package Visibility"
                    buttonClassName="py-1.5 bg-white dark:bg-dark-bg text-gray-700 dark:text-dark-text"
                    options={[
                      { value: 'private', label: 'Private' },
                      { value: 'internal', label: 'Internal (Logged-in Users)' },
                      { value: 'public', label: 'Public' },
                    ]}
                  />
                  <button
                    type="button"
                    onClick={handleDeletePackage}
                    className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-lg border border-red-300 dark:border-red-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 text-xs font-semibold cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Package</span>
                  </button>
                </div>
              )}
            </div>

            {/* Install Snippet */}
            <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span className="font-semibold">Install / Reference</span>
                <button
                  type="button"
                  onClick={() => copyText(buildQuickPullSnippet(detailPkg, detailVersions[0]?.version || '', origin))}
                  className="inline-flex items-center space-x-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                >
                  <Copy className="w-3 h-3" />
                  <span>Copy</span>
                </button>
              </div>
              <pre className="text-xs font-mono text-emerald-300 overflow-x-auto leading-relaxed">
                {buildQuickPullSnippet(detailPkg, detailVersions[0]?.version || '', origin)}
              </pre>
            </div>
          </div>

          {/* Versions & Files */}
          <div className="space-y-3">
            {detailVersions.length === 0 ? (
              <div className="p-6 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface text-xs text-gray-500 text-center">
                No versions published yet.
              </div>
            ) : (
              detailVersions.map(ver => (
                <div
                  key={ver.id}
                  className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface overflow-hidden shadow-xs"
                >
                  <div className="px-4 py-3 border-b border-gray-100 dark:border-dark-border flex flex-wrap items-center justify-between gap-2 bg-gray-50/70 dark:bg-dark-hover/40">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <Tag className="w-4 h-4 text-emerald-600" />
                      <span className="font-bold font-mono text-sm text-gray-900 dark:text-white">
                        {ver.version}
                      </span>
                      <span className="text-xs text-gray-500 dark:text-dark-muted">
                        {formatBytes(ver.total_size_bytes)} · {ver.download_count} downloads
                      </span>
                      {ver.commit_sha && (
                        <code className="px-1.5 py-0.5 rounded bg-gray-200/70 dark:bg-dark-hover text-[11px] font-mono text-gray-700 dark:text-gray-300">
                          commit {ver.commit_sha.slice(0, 7)}
                        </code>
                      )}
                      {ver.workflow_run_id ? (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold">
                          Actions Run #{ver.workflow_run_id}
                        </span>
                      ) : null}
                    </div>
                    {canWrite && (
                      <button
                        type="button"
                        onClick={() => handleDeleteVersion(ver.version)}
                        className="inline-flex items-center space-x-1 px-2.5 py-1 rounded border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 text-[11px] font-semibold cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Delete Version</span>
                      </button>
                    )}
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="text-gray-500 dark:text-dark-muted border-b border-gray-100 dark:border-dark-border">
                        <tr>
                          <th className="py-2 px-4 font-semibold">File</th>
                          <th className="py-2 px-4 font-semibold">SHA-256 Digest</th>
                          <th className="py-2 px-4 font-semibold">Size</th>
                          <th className="py-2 px-4 font-semibold">Downloads</th>
                          <th className="py-2 px-4 font-semibold text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100 dark:divide-dark-border">
                        {(ver.files || []).map(f => {
                          const dlURL = fileDownloadURL(detailPkg, ver, f);
                          const hex256 = f.blob_digest.replace('sha256:', '');
                          return (
                            <tr key={f.id}>
                              <td className="py-2.5 px-4 font-mono font-semibold text-gray-800 dark:text-gray-200">
                                {f.filename}
                              </td>
                              <td className="py-2.5 px-4 font-mono text-gray-500 dark:text-dark-muted">
                                <button
                                  type="button"
                                  onClick={() => copyText(hex256)}
                                  title={hex256}
                                  className="inline-flex items-center space-x-1 hover:text-emerald-600 cursor-pointer"
                                >
                                  <span>{hex256.slice(0, 16)}…</span>
                                  {copiedText === hex256 ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                                </button>
                              </td>
                              <td className="py-2.5 px-4 text-gray-600 dark:text-dark-text">{formatBytes(f.size_bytes)}</td>
                              <td className="py-2.5 px-4 text-gray-600 dark:text-dark-text">{f.download_count}</td>
                              <td className="py-2.5 px-4 text-right">
                                <a
                                  href={dlURL}
                                  className="inline-flex items-center space-x-1 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold"
                                >
                                  <Download className="w-3 h-3" />
                                  <span>Download</span>
                                </a>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Ecosystem Filter Chips + Search */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {(['all', 'maven', 'generic', 'npm', 'pypi', 'go'] as const).map(eco => (
                <button
                  key={eco}
                  type="button"
                  onClick={() => setEcosystem(eco)}
                  className={`px-3 py-1 rounded-full text-xs font-semibold border cursor-pointer transition-colors ${
                    ecosystem === eco
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-white dark:bg-dark-surface text-gray-600 dark:text-dark-muted border-gray-200 dark:border-dark-border hover:border-emerald-400'
                  }`}
                >
                  {eco === 'all' ? 'All Ecosystems' : ECOSYSTEM_BADGES[eco]?.label || eco}
                </button>
              ))}
            </div>

            <div className="relative w-full md:w-72">
              <Search className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Filter packages..."
                className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface text-gray-900 dark:text-white"
              />
            </div>
          </div>

          {loading ? (
            <div className="py-12 flex justify-center">
              <Loader2 className="w-6 h-6 text-emerald-500 animate-spin" />
            </div>
          ) : packagesList.length === 0 ? (
            <div className="p-10 rounded-xl border border-dashed border-gray-300 dark:border-dark-border bg-white dark:bg-dark-surface text-center space-y-2">
              <Box className="w-9 h-9 text-gray-300 dark:text-gray-600 mx-auto" />
              <div className="text-sm font-bold text-gray-800 dark:text-white">No Artifactory packages published yet</div>
              <p className="text-xs text-gray-500 dark:text-dark-muted max-w-md mx-auto">
                Publish Maven JARs, Generic binaries, npm packages, Python wheels, or Go modules using the CLI above or via <code className="font-mono">progit/publish-package@v1</code> in Actions.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {packagesList.map(pkg => {
                const badge = ECOSYSTEM_BADGES[pkg.pkg_type];
                return (
                  <div
                    key={pkg.id}
                    onClick={() => setSelectedId(pkg.id)}
                    className="p-4 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface hover:border-emerald-400/70 transition-all shadow-xs space-y-2.5 cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center space-x-2 min-w-0">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold border shrink-0 ${badge?.color || 'bg-gray-100 text-gray-700 border-gray-200'}`}>
                          {badge?.label || pkg.pkg_type}
                        </span>
                        <span className="font-bold text-sm font-mono text-emerald-600 dark:text-emerald-400 truncate">
                          {pkg.owner_name}/{pkg.name}
                        </span>
                      </div>
                      <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border border-gray-200 dark:border-dark-border text-gray-600 dark:text-dark-muted shrink-0">
                        {pkg.visibility === 'public' ? <Globe className="w-3 h-3 text-emerald-500" /> : <Lock className="w-3 h-3 text-amber-500" />}
                        <span>{pkg.visibility}</span>
                      </span>
                    </div>

                    {pkg.description && (
                      <p className="text-xs text-gray-600 dark:text-dark-muted line-clamp-2">{pkg.description}</p>
                    )}

                    <div className="flex flex-wrap items-center gap-4 text-xs text-gray-500 dark:text-dark-muted pt-1">
                      {pkg.latest_version && (
                        <code className="px-2 py-0.5 rounded bg-gray-100 dark:bg-dark-hover text-[11px] font-mono text-gray-700 dark:text-gray-300">
                          v{pkg.latest_version}
                        </code>
                      )}
                      <span>{pkg.version_count || 0} versions</span>
                      <span className="inline-flex items-center space-x-1">
                        <Download className="w-3.5 h-3.5" />
                        <span>{pkg.download_count} downloads</span>
                      </span>
                      <span>{formatBytes(pkg.total_bytes || 0)}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
