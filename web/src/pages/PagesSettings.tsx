import React, { useEffect, useState } from 'react';
import { api, Repository, RepoResponse, PagesConfig } from '../lib/api';
import { useAuth } from '../lib/theme';
import { usePlatformFeatures } from '../lib/useFeatures';
import { RepoNav } from '../components/RepoNav';
import { ThemedSelect } from '../components/ThemedSelect';
import { showToast } from '../components/ModalDialog';
import { 
  Globe, 
  ExternalLink, 
  Check, 
  Copy, 
  GitBranch, 
  Folder, 
  ShieldCheck, 
  ShieldAlert,
  FileCode, 
  Sparkles,
  AlertCircle
} from 'lucide-react';

interface PagesSettingsProps {
  owner: string;
  repo: string;
}

export const PagesSettings: React.FC<PagesSettingsProps> = ({ owner, repo: repoName }) => {
  const { user } = useAuth();
  const { loaded: featuresLoaded, pagesEnabled } = usePlatformFeatures();
  const cachedRepo = api.getCachedRepo(owner, repoName);
  const [repoData, setRepoData] = useState<Repository | null>(() => cachedRepo?.repository || null);
  const [repoPermissions, setRepoPermissions] = useState<RepoResponse['permissions'] | undefined>(cachedRepo?.permissions);
  const [canAdmin, setCanAdmin] = useState(() =>
    Boolean(user && (user.is_admin || user.username === owner || cachedRepo?.permissions?.admin))
  );
  const [pagesConfig, setPagesConfig] = useState<PagesConfig | null>(null);
  const [publicPagesURL, setPublicPagesURL] = useState<string>(() => cachedRepo?.pages_url || '');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Form state
  const [enablePages, setEnablePages] = useState(false);
  const [pagesBranch, setPagesBranch] = useState('gh-pages');
  const [pagesFolder, setPagesFolder] = useState('/');
  const [branches, setBranches] = useState<string[]>([]);

  const [copiedURL, setCopiedURL] = useState(false);
  const [successMessage, setSuccessMessage] = useState('');

  useEffect(() => {
    loadData();
  }, [owner, repoName, user]);

  const loadData = async () => {
    try {
      setLoading(true);
      const repoRes = await api.getRepo(owner, repoName);
      setRepoData(repoRes.repository);
      setRepoPermissions(repoRes.permissions);
      const hasAdminAccess = !!(user && (user.is_admin || user.username === owner || repoRes.permissions?.admin));
      setCanAdmin(hasAdminAccess);
      setPublicPagesURL(
        repoRes.repository.enable_pages
          ? (repoRes.pages_url || `${window.location.origin}/pages/${owner}/${repoName}/`)
          : ''
      );

      if (!hasAdminAccess) {
        setPagesConfig(null);
        return;
      }

      const configRes = await api.getPagesConfig(owner, repoName);
      setPagesConfig(configRes);
      setEnablePages(configRes.enable_pages);
      const availBranches = configRes.branches || repoRes.branches || [];
      setBranches(availBranches);
      let selectedBranch = configRes.pages_branch;
      if (!selectedBranch || (availBranches.length > 0 && !availBranches.includes(selectedBranch))) {
        if (availBranches.includes(repoRes.repository.default_branch)) {
          selectedBranch = repoRes.repository.default_branch;
        } else if (availBranches.includes('main')) {
          selectedBranch = 'main';
        } else if (availBranches.includes('gh-pages')) {
          selectedBranch = 'gh-pages';
        } else if (availBranches.length > 0) {
          selectedBranch = availBranches[0];
        } else {
          selectedBranch = repoRes.repository.default_branch || 'main';
        }
      }
      setPagesBranch(selectedBranch);
      setPagesFolder(configRes.pages_folder || '/');
    } catch (err) {
      console.error('Failed to load pages config:', err);
      setCanAdmin(false);
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSaving(true);
      const res = await api.updatePagesConfig(owner, repoName, {
        enable_pages: true,
        pages_branch: pagesBranch,
        pages_folder: pagesFolder,
      });
      setRepoData(res.repository);
      setPublicPagesURL(res.pages_url);
      setPagesConfig({
        enable_pages: true,
        pages_branch: pagesBranch,
        pages_folder: pagesFolder,
        pages_url: res.pages_url,
        branches,
      });
      setSuccessMessage('ProGit Pages settings saved successfully!');
      showToast('ProGit Pages settings saved successfully!', 'success');
      setTimeout(() => setSuccessMessage(''), 4000);
    } catch (err: any) {
      showToast(err.message || 'Failed to update pages settings', 'error');
    } finally {
      setSaving(false);
    }
  };

  const copyPagesURL = (urlToCopy?: string) => {
    const target = urlToCopy || pagesConfig?.pages_url || publicPagesURL;
    if (!target) return;
    navigator.clipboard.writeText(target);
    setCopiedURL(true);
    setTimeout(() => setCopiedURL(false), 2000);
  };

  if (loading && !repoData) {
    return (
      <div className="py-20 text-center text-sm text-gray-400">
        <div className="w-6 h-6 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin mx-auto mb-2"></div>
        Loading Pages Settings...
      </div>
    );
  }

  if (!repoData) {
    return <div className="py-20 text-center text-sm">Repository not found</div>;
  }

  if (loading && !canAdmin) {
    return (
      <div>
        <RepoNav repo={repoData} permissions={repoPermissions} activeTab="pages" />
        <div className="py-20 text-center text-sm text-gray-400">
          <div className="w-6 h-6 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin mx-auto mb-2"></div>
          Loading ProGit Pages...
        </div>
      </div>
    );
  }

  if (featuresLoaded && !pagesEnabled) {
    return (
      <div>
        <RepoNav repo={repoData} permissions={repoPermissions} activeTab="pages" />
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
          <div className="p-8 rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/30 text-center space-y-2">
            <Globe className="w-9 h-9 text-amber-500 mx-auto" />
            <h2 className="text-sm font-bold text-amber-900 dark:text-amber-200">ProGit Pages Disabled</h2>
            <p className="text-xs text-amber-800 dark:text-amber-300 max-w-md mx-auto">
              ProGit Pages static site hosting has been disabled site-wide by the administrator under Administration &rarr; Configuration.
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (!canAdmin) {
    if (repoData.enable_pages && publicPagesURL) {
      return (
        <div>
          <RepoNav repo={repoData} permissions={repoPermissions} activeTab="pages" />
          <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-6">
            <div>
              <h1 className="text-xl font-bold text-gray-900 dark:text-white flex items-center">
                <Globe className="w-5 h-5 mr-2 text-emerald-600 dark:text-emerald-400" />
                ProGit Pages
              </h1>
              <p className="text-xs text-gray-500 dark:text-dark-muted mt-1">
                Published static website for <strong>{owner}/{repoName}</strong>.
              </p>
            </div>

            <div className="p-5 rounded-xl border border-emerald-300 dark:border-emerald-800/80 bg-emerald-50/50 dark:bg-emerald-950/20 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start space-x-3">
                <Sparkles className="w-5 h-5 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
                <div>
                  <p className="text-sm font-bold text-gray-900 dark:text-white">
                    ProGit Pages site is live!
                  </p>
                  <div className="flex items-center space-x-2 mt-1">
                    <a
                      href={publicPagesURL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-mono font-semibold text-emerald-700 dark:text-emerald-400 hover:underline break-all"
                    >
                      {publicPagesURL}
                    </a>
                    <button
                      type="button"
                      onClick={() => copyPagesURL(publicPagesURL)}
                      className="text-gray-400 hover:text-gray-600 dark:hover:text-dark-text"
                      title="Copy URL"
                    >
                      {copiedURL ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
              </div>

              <a
                href={publicPagesURL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center px-4 py-2 text-xs font-bold rounded-lg text-white bg-emerald-600 hover:bg-emerald-500 shadow-sm transition-colors shrink-0"
              >
                <span>Visit Site</span>
                <ExternalLink className="w-3.5 h-3.5 ml-1.5" />
              </a>
            </div>

            <p className="text-xs text-gray-500 dark:text-dark-muted">
              Only repository owners and administrators can configure ProGit Pages settings.
            </p>
          </div>
        </div>
      );
    }

    return (
      <div>
        <RepoNav repo={repoData} permissions={repoPermissions} activeTab="pages" />
        <div className="max-w-xl mx-auto my-16 p-8 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface text-center space-y-4 shadow-2xl">
          <div className="w-12 h-12 rounded-full bg-red-100 dark:bg-red-950/40 text-red-600 dark:text-red-400 flex items-center justify-center mx-auto border border-red-200 dark:border-red-900/50">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-bold text-gray-900 dark:text-white">Access Restricted</h2>
          <p className="text-xs text-gray-500 dark:text-dark-muted leading-relaxed">
            Only repository owners and administrators can enable or configure ProGit Pages for <strong>{owner}/{repoName}</strong>.
          </p>
          <div className="pt-2">
            <a
              href={`/${owner}/${repoName}`}
              className="inline-flex items-center px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg shadow-sm transition-colors"
            >
              Return to repository
            </a>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      <RepoNav repo={repoData} permissions={repoPermissions} activeTab="pages" />

      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
        <div>
          <h1 className="text-xl font-bold text-gray-900 dark:text-white flex items-center">
            <Globe className="w-5 h-5 mr-2 text-emerald-600 dark:text-emerald-400" />
            ProGit Pages
          </h1>
          <p className="text-xs text-gray-500 dark:text-dark-muted mt-1">
            Host standalone static websites, portfolios, or documentation directly from your repository branches.
          </p>
        </div>

        {/* Live URL status banner */}
        {pagesConfig?.enable_pages && (
          <div className="p-5 rounded-xl border border-emerald-300 dark:border-emerald-800/80 bg-emerald-50/50 dark:bg-emerald-950/20 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start space-x-3">
              <Sparkles className="w-5 h-5 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
              <div>
                <p className="text-sm font-bold text-gray-900 dark:text-white">
                  Your ProGit Pages site is active!
                </p>
                <div className="flex items-center space-x-2 mt-1">
                  <a
                    href={pagesConfig.pages_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs font-mono font-semibold text-emerald-700 dark:text-emerald-400 hover:underline break-all"
                  >
                    {pagesConfig.pages_url}
                  </a>
                  <button
                    type="button"
                    onClick={() => copyPagesURL()}
                    className="text-gray-400 hover:text-gray-600 dark:hover:text-dark-text"
                    title="Copy URL"
                  >
                    {copiedURL ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
            </div>

            <a
              href={pagesConfig.pages_url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center px-4 py-2 text-xs font-bold rounded-lg text-white bg-emerald-600 hover:bg-emerald-500 shadow-sm transition-colors shrink-0"
            >
              <span>Visit Site</span>
              <ExternalLink className="w-3.5 h-3.5 ml-1.5" />
            </a>
          </div>
        )}

        {successMessage && (
          <div className="p-3 rounded-lg bg-emerald-100 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 text-xs font-semibold text-emerald-800 dark:text-emerald-300 flex items-center">
            <Check className="w-4 h-4 mr-1.5" />
            {successMessage}
          </div>
        )}

        {/* Configuration Form */}
        {!repoData.enable_pages && !enablePages ? (
          <div className="p-8 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface text-center space-y-3 shadow-sm">
            <Globe className="w-8 h-8 text-gray-400 mx-auto" />
            <div className="text-sm font-bold text-gray-900 dark:text-white">
              ProGit Pages Disabled for {owner}/{repoName}
            </div>
            <p className="text-xs text-gray-500 dark:text-dark-muted max-w-md mx-auto">
              Enable <strong>ProGit Pages Static Hosting</strong> inside <strong>Repository Settings &rarr; Features</strong> to configure your publishing branch and folder.
            </p>
            <div>
              <a
                href={`/${owner}/${repoName}/settings?section=features`}
                className="inline-flex items-center px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg shadow-sm transition-colors"
              >
                Open Repository Settings
              </a>
            </div>
          </div>
        ) : (
        <div className="p-6 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-sm space-y-6">
          <form onSubmit={handleSave} className="space-y-6">
              <div className="space-y-5">
                <h3 className="text-xs font-bold uppercase text-gray-700 dark:text-dark-text tracking-wider">
                  Build and Deployment Source
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Branch selector */}
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1 flex items-center">
                      <GitBranch className="w-3.5 h-3.5 mr-1 text-emerald-600" />
                      Source Branch
                    </label>
                    <ThemedSelect
                      value={pagesBranch}
                      onChange={setPagesBranch}
                      ariaLabel="Pages Source Branch"
                      buttonClassName="w-full py-2 font-mono bg-white dark:bg-dark-bg"
                      options={(branches.length > 0 ? branches : ['gh-pages', 'main']).map(b => ({
                        value: b,
                        label: b,
                      }))}
                    />
                  </div>

                  {/* Folder selector */}
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1 flex items-center">
                      <Folder className="w-3.5 h-3.5 mr-1 text-emerald-600" />
                      Source Folder
                    </label>
                    <ThemedSelect
                      value={pagesFolder}
                      onChange={setPagesFolder}
                      ariaLabel="Pages Source Folder"
                      buttonClassName="w-full py-2 bg-white dark:bg-dark-bg"
                      options={[
                        { value: '/', label: '/ (root)' },
                        { value: '/docs', label: '/docs' },
                      ]}
                    />
                  </div>
                </div>

                <div className="text-xs text-gray-500 dark:text-dark-muted space-y-1 bg-gray-50 dark:bg-dark-hover/30 p-3 rounded-lg border border-gray-200 dark:border-dark-border">
                  <div className="flex items-center space-x-1.5 font-semibold text-gray-700 dark:text-gray-300">
                    <FileCode className="w-4 h-4 text-emerald-600" />
                    <span>Serving Cascade:</span>
                  </div>
                  <p className="pl-5">
                    ProGit Pages checks for <code className="font-mono bg-gray-200 dark:bg-dark-hover px-1 rounded">index.html</code>, then falls back to <code className="font-mono bg-gray-200 dark:bg-dark-hover px-1 rounded">index.md</code> or <code className="font-mono bg-gray-200 dark:bg-dark-hover px-1 rounded">README.md</code> rendered as clean HTML, with custom <code className="font-mono bg-gray-200 dark:bg-dark-hover px-1 rounded">404.html</code> support.
                  </p>
                </div>
              </div>

            <div className="flex justify-end pt-3 border-t border-gray-200 dark:border-dark-border">
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg shadow-sm disabled:opacity-50 transition-colors"
              >
                {saving ? 'Saving...' : 'Save Pages Configuration'}
              </button>
            </div>
          </form>
        </div>
        )}

        {/* Feature Highlights */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="p-4 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-sm space-y-2">
            <div className="w-8 h-8 rounded-lg bg-emerald-100 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-bold">
              <FileCode className="w-4 h-4" />
            </div>
            <h3 className="font-bold text-xs text-gray-900 dark:text-white">Static Assets & Markdown</h3>
            <p className="text-[11px] text-gray-500 dark:text-dark-muted">
              Full support for CSS, JS, SVG, images, and automatic rendering of Markdown documents into styled HTML pages.
            </p>
          </div>

          <div className="p-4 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-sm space-y-2">
            <div className="w-8 h-8 rounded-lg bg-blue-100 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 flex items-center justify-center font-bold">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <h3 className="font-bold text-xs text-gray-900 dark:text-white">Permission Enforced</h3>
            <p className="text-[11px] text-gray-500 dark:text-dark-muted">
              Private repository Pages are strictly protected and require logged-in session credentials to view.
            </p>
          </div>

          <div className="p-4 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-sm space-y-2">
            <div className="w-8 h-8 rounded-lg bg-purple-100 dark:bg-purple-950/40 text-purple-600 dark:text-purple-400 flex items-center justify-center font-bold">
              <Globe className="w-4 h-4" />
            </div>
            <h3 className="font-bold text-xs text-gray-900 dark:text-white">Instant Deployment</h3>
            <p className="text-[11px] text-gray-500 dark:text-dark-muted">
              Every push to the selected branch updates the hosted site instantly with zero build queue wait times.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

