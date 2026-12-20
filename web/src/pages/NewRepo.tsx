import React, { useEffect, useState } from 'react';
import { api, Organization } from '../lib/api';
import { useAuth } from '../lib/theme';
import { navigate } from '../lib/router';
import { ThemedSelect } from '../components/ThemedSelect';
import { ToggleSwitch } from '../components/ToggleSwitch';
import { GitBranch, Lock, Globe, AlertCircle, Building2, ShieldCheck, BookOpen, Package, Kanban, PlayCircle, Briefcase } from 'lucide-react';

export const NewRepo: React.FC = () => {
  const { user } = useAuth();
  const [name, setName] = useState('');
  const [selectedOwner, setSelectedOwner] = useState('');
  const [orgs, setOrgs] = useState<Organization[]>([]);
  const [description, setDescription] = useState('');
  const [defaultBranch, setDefaultBranch] = useState('main');
  const [instanceDefaultBranch, setInstanceDefaultBranch] = useState('main');
  const [isPrivate, setIsPrivate] = useState(false);
  const [autoInit, setAutoInit] = useState(true);
  const [secretScanEnabled, setSecretScanEnabled] = useState(true);
  const [secretScanSeverity, setSecretScanSeverity] = useState<'medium' | 'high' | 'critical'>('medium');
  const [secretScanBlock, setSecretScanBlock] = useState(true);
  const [autoSetupScan, setAutoSetupScan] = useState(false);
  const [enableWiki, setEnableWiki] = useState(true);
  const [enablePages, setEnablePages] = useState(true);
  const [enablePackages, setEnablePackages] = useState(true);
  const [enableProjects, setEnableProjects] = useState(true);
  const [enableActions, setEnableActions] = useState(true);
  const [repoType, setRepoType] = useState<'development' | 'executive'>('development');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (user) {
      setSelectedOwner(user.username);
    }
    const params = new URLSearchParams(window.location.search);
    const initialOwner = params.get('owner');
    if (initialOwner) {
      setSelectedOwner(initialOwner);
    }

    api.getHealth().then((h) => {
      if (h?.default_branch) {
        setInstanceDefaultBranch(h.default_branch);
        setDefaultBranch(prev => (prev === 'main' ? h.default_branch! : prev));
      }
    }).catch(() => {});

    api.listUserOrgs().then((list) => {
      setOrgs(list || []);
      if (initialOwner) {
        setSelectedOwner(initialOwner);
      }
    }).catch(console.error);
  }, [user]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const repo = await api.createRepo({
        name,
        owner: selectedOwner || (user ? user.username : undefined),
        description,
        private: isPrivate,
        auto_init: autoInit,
        default_branch: defaultBranch.trim() || undefined,
        secret_scan_enabled: secretScanEnabled,
        secret_scan_severity: secretScanSeverity,
        secret_scan_block: secretScanBlock,
        auto_setup_scan: autoInit && secretScanEnabled ? autoSetupScan : false,
        enable_wiki: enableWiki,
        enable_pages: enablePages,
        enable_packages: enablePackages,
        enable_projects: enableProjects,
        enable_actions: enableActions,
        repo_type: repoType,
      });
      navigate(`/${repo.owner_name}/${repo.name}`);
    } catch (err: any) {
      setError(err.message || 'Failed to create repository');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10">
      <div className="border-b border-gray-200 dark:border-dark-border pb-5 mb-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white flex items-center">
            <GitBranch className="w-6 h-6 mr-2 text-emerald-600 dark:text-emerald-400" />
            Create a new repository
          </h1>
          <p className="text-sm text-gray-500 dark:text-dark-muted mt-1">
            A repository contains all project files, revision history, and collaboration tools.
          </p>
        </div>
        <a
          href="/new/import"
          className="text-xs sm:text-sm font-semibold text-emerald-600 dark:text-emerald-400 hover:underline flex items-center space-x-1 shrink-0"
        >
          <span>Import a repository</span>
          <span>&rarr;</span>
        </a>
      </div>

      {error && (
        <div className="mb-6 p-4 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-400 text-sm flex items-center space-x-2">
          <AlertCircle className="w-5 h-5 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        <div>
          <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1 uppercase tracking-wider">
            Owner & Repository Name *
          </label>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            {/* Owner Dropdown */}
            <div className="sm:w-56">
              <ThemedSelect
                value={selectedOwner}
                onChange={setSelectedOwner}
                ariaLabel="Repository Owner"
                buttonClassName="w-full py-2 text-sm bg-gray-50 dark:bg-dark-hover"
                options={[
                  ...(user ? [{ value: user.username, label: `${user.username} (personal)` }] : []),
                  ...orgs.map(o => ({ value: o.name, label: `${o.name} (organization)` })),
                ]}
              />
            </div>

            <span className="hidden sm:inline text-gray-400 dark:text-dark-muted font-bold text-base">/</span>

            {/* Repository Name Input */}
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="flex-1 px-3 py-2 rounded-lg bg-white dark:bg-dark-surface border border-gray-300 dark:border-dark-border text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 text-sm font-mono"
              placeholder="my-awesome-project"
            />
          </div>
          <p className="text-xs text-gray-500 dark:text-dark-muted mt-1">
            Choose whether to create under your personal account or an organization you manage.
          </p>
        </div>

        <div>
          <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1 uppercase tracking-wider">
            Description (optional)
          </label>
          <input
            type="text"
            value={description}
            onChange={e => setDescription(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-white dark:bg-dark-surface border border-gray-300 dark:border-dark-border text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 text-sm"
            placeholder="Short description of this project"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1 uppercase tracking-wider">
            Default Branch
          </label>
          <input
            type="text"
            value={defaultBranch}
            onChange={e => setDefaultBranch(e.target.value)}
            className="w-full sm:w-64 px-3 py-2 rounded-lg bg-white dark:bg-dark-surface border border-gray-300 dark:border-dark-border text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 text-sm font-mono"
            placeholder={instanceDefaultBranch}
          />
          <p className="text-xs text-gray-500 dark:text-dark-muted mt-1">
            Initial branch for this repository (instance default: <code className="font-mono">{instanceDefaultBranch}</code>).
          </p>
        </div>

        {/* Visibility */}
        <div className="pt-4 border-t border-gray-200 dark:border-dark-border space-y-3">
          <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text uppercase tracking-wider">
            Repository Visibility
          </label>

          <label className="flex items-start space-x-3 p-3 rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface cursor-pointer hover:border-emerald-500 transition-colors">
            <input
              type="radio"
              name="visibility"
              checked={!isPrivate}
              onChange={() => setIsPrivate(false)}
              className="mt-1 text-emerald-600 focus:ring-emerald-500"
            />
            <div className="flex-1">
              <div className="flex items-center space-x-1.5 font-semibold text-sm text-gray-900 dark:text-white">
                <Globe className="w-4 h-4 text-emerald-500" />
                <span>Public</span>
              </div>
              <p className="text-xs text-gray-500 dark:text-dark-muted mt-0.5">
                Anyone on the internet can see this repository. You choose who can commit.
              </p>
            </div>
          </label>

          <label className="flex items-start space-x-3 p-3 rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface cursor-pointer hover:border-emerald-500 transition-colors">
            <input
              type="radio"
              name="visibility"
              checked={isPrivate}
              onChange={() => setIsPrivate(true)}
              className="mt-1 text-emerald-600 focus:ring-emerald-500"
            />
            <div className="flex-1">
              <div className="flex items-center space-x-1.5 font-semibold text-sm text-gray-900 dark:text-white">
                <Lock className="w-4 h-4 text-amber-500" />
                <span>Private</span>
              </div>
              <p className="text-xs text-gray-500 dark:text-dark-muted mt-0.5">
                You choose who can see and commit to this repository.
              </p>
            </div>
          </label>
        </div>

        {/* Repository Type */}
        <div className="space-y-2.5 pt-4 border-t border-gray-200 dark:border-dark-border">
          <label className="block text-sm font-semibold text-gray-800 dark:text-gray-200">
            Repository Type
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className={`flex items-start space-x-3 p-3 rounded-lg border cursor-pointer transition-colors ${repoType === 'development' ? 'border-emerald-500 bg-emerald-50/40 dark:bg-emerald-950/20' : 'border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface'}`}>
              <input
                type="radio"
                name="repoType"
                checked={repoType === 'development'}
                onChange={() => setRepoType('development')}
                className="mt-1 text-emerald-600 focus:ring-emerald-500"
              />
              <div className="flex-1">
                <div className="flex items-center space-x-1.5 font-semibold text-sm text-gray-900 dark:text-white">
                  <GitBranch className="w-4 h-4 text-emerald-500" />
                  <span>Development</span>
                </div>
                <p className="text-xs text-gray-500 dark:text-dark-muted mt-0.5">
                  Pure Git &amp; DevOps: full history, PRs, Issues, CI/CD Actions, Releases, and Registry.
                </p>
              </div>
            </label>

            <label className={`flex items-start space-x-3 p-3 rounded-lg border cursor-pointer transition-colors ${repoType === 'executive' ? 'border-emerald-500 bg-emerald-50/40 dark:bg-emerald-950/20' : 'border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface'}`}>
              <input
                type="radio"
                name="repoType"
                checked={repoType === 'executive'}
                onChange={() => {
                  setRepoType('executive');
                  setIsPrivate(true);
                  setEnableWiki(false);
                  setEnablePages(false);
                  setEnablePackages(false);
                  setEnableProjects(false);
                  setEnableActions(false);
                }}
                className="mt-1 text-emerald-600 focus:ring-emerald-500"
              />
              <div className="flex-1">
                <div className="flex items-center space-x-1.5 font-semibold text-sm text-gray-900 dark:text-white">
                  <Briefcase className="w-4 h-4 text-indigo-500" />
                  <span>Executive Workspace</span>
                </div>
                <p className="text-xs text-gray-500 dark:text-dark-muted mt-0.5">
                  Docs, Slides, Forms &amp; PDFs without Git complexity. Retains last 3 snapshots + full audit trail.
                </p>
              </div>
            </label>
          </div>
        </div>

        {/* Initialize with README */}
        <div className="pt-4 border-t border-gray-200 dark:border-dark-border">
          <label className="flex items-center space-x-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={autoInit}
              onChange={e => setAutoInit(e.target.checked)}
              className="rounded text-emerald-600 focus:ring-emerald-500"
            />
            <span className="text-sm font-medium text-gray-800 dark:text-dark-text">
              Initialize this repository with a README
            </span>
          </label>
          <p className="text-xs text-gray-500 dark:text-dark-muted ml-6 mt-0.5">
            Allows you to immediately clone the repository to your computer.
          </p>
        </div>

        {/* Secret & Leak Scan Policy */}
        <div className="pt-4 border-t border-gray-200 dark:border-dark-border space-y-3">
          <div className="flex items-center justify-between">
            <label className="flex items-center space-x-2 text-xs font-semibold text-gray-700 dark:text-dark-text uppercase tracking-wider">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>Secret &amp; Leak Scan Policy</span>
            </label>
            <label className="inline-flex items-center space-x-2 cursor-pointer text-xs font-semibold text-gray-700 dark:text-dark-text">
              <ToggleSwitch
                checked={secretScanEnabled}
                onChange={setSecretScanEnabled}
                ariaLabel="Enable Secret & Leak Scan"
              />
              <span>{secretScanEnabled ? 'Enabled' : 'Disabled'}</span>
            </label>
          </div>

          {secretScanEnabled ? (
            <div className="p-4 rounded-xl border border-gray-200 dark:border-dark-border bg-gray-50/70 dark:bg-dark-surface/80 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1">
                    Minimum Severity Threshold
                  </label>
                  <ThemedSelect
                    value={secretScanSeverity}
                    onChange={v => setSecretScanSeverity(v as 'medium' | 'high' | 'critical')}
                    ariaLabel="Minimum Severity Threshold"
                    buttonClassName="w-full py-2 font-normal bg-white dark:bg-dark-bg"
                    options={[
                      { value: 'medium', label: 'Medium — Plain passwords, API keys & all leaks' },
                      { value: 'high', label: 'High — Tokens, JWTs, DB URIs & private keys' },
                      { value: 'critical', label: 'Critical — Cloud keys, PATs & private keys only' },
                    ]}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1">
                    Pipeline Action on Findings
                  </label>
                  <ThemedSelect
                    value={secretScanBlock ? 'block' : 'warn'}
                    onChange={v => setSecretScanBlock(v === 'block')}
                    ariaLabel="Pipeline Action on Findings"
                    buttonClassName="w-full py-2 font-normal bg-white dark:bg-dark-bg"
                    options={[
                      { value: 'block', label: 'Block / Fail Pipeline on Leak' },
                      { value: 'warn', label: 'Warn Only (Allow Build to Pass)' },
                    ]}
                  />
                </div>
              </div>

              {autoInit && (
                <label className="flex items-center space-x-2.5 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={autoSetupScan}
                    onChange={e => setAutoSetupScan(e.target.checked)}
                    className="rounded text-emerald-600 focus:ring-emerald-500"
                  />
                  <span className="text-xs text-gray-700 dark:text-dark-text">
                    Preconfigure <code className="font-mono">.progit/workflows/security-scan.yml</code> on initial commit
                  </span>
                </label>
              )}
            </div>
          ) : (
            <p className="text-xs text-gray-500 dark:text-dark-muted">
              Secret &amp; leak checks in ProGit Actions will be skipped for this repository until re-enabled in Repository Settings.
            </p>
          )}
        </div>

        {/* Repository Features (Projects, Wiki, Packages, Pages) */}
        <div className="pt-4 border-t border-gray-200 dark:border-dark-border space-y-3">
          <div className="flex items-center justify-between">
            <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text uppercase tracking-wider">
              Repository Features
            </label>
            <span className="text-[11px] text-gray-400 dark:text-dark-muted">
              All enabled by default — uncheck any you do not need
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex items-center justify-between gap-3 p-3 rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface cursor-pointer hover:border-emerald-500 transition-colors">
              <div>
                <div className="flex items-center space-x-1.5 text-xs font-semibold text-gray-900 dark:text-white">
                  <Kanban className="w-3.5 h-3.5 text-emerald-500" />
                  <span>Projects</span>
                </div>
                <p className="text-[11px] text-gray-500 dark:text-dark-muted mt-0.5">
                  Kanban boards &amp; sprint tracking
                </p>
              </div>
              <ToggleSwitch
                checked={enableProjects}
                onChange={setEnableProjects}
                ariaLabel="Enable Projects"
              />
            </label>

            <label className="flex items-center justify-between gap-3 p-3 rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface cursor-pointer hover:border-emerald-500 transition-colors">
              <div>
                <div className="flex items-center space-x-1.5 text-xs font-semibold text-gray-900 dark:text-white">
                  <BookOpen className="w-3.5 h-3.5 text-emerald-500" />
                  <span>Wikis</span>
                </div>
                <p className="text-[11px] text-gray-500 dark:text-dark-muted mt-0.5">
                  Git-backed repo documentation
                </p>
              </div>
              <ToggleSwitch
                checked={enableWiki}
                onChange={setEnableWiki}
                ariaLabel="Enable Wikis"
              />
            </label>

            <label className="flex items-center justify-between gap-3 p-3 rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface cursor-pointer hover:border-emerald-500 transition-colors">
              <div>
                <div className="flex items-center space-x-1.5 text-xs font-semibold text-gray-900 dark:text-white">
                  <Package className="w-3.5 h-3.5 text-emerald-500" />
                  <span>Packages</span>
                </div>
                <p className="text-[11px] text-gray-500 dark:text-dark-muted mt-0.5">
                  Container Registry &amp; Artifactory tab
                </p>
              </div>
              <ToggleSwitch
                checked={enablePackages}
                onChange={setEnablePackages}
                ariaLabel="Enable Packages"
              />
            </label>

            <label className="flex items-center justify-between gap-3 p-3 rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface cursor-pointer hover:border-emerald-500 transition-colors">
              <div>
                <div className="flex items-center space-x-1.5 text-xs font-semibold text-gray-900 dark:text-white">
                  <PlayCircle className="w-3.5 h-3.5 text-emerald-500" />
                  <span>ProGit Actions</span>
                </div>
                <p className="text-[11px] text-gray-500 dark:text-dark-muted mt-0.5">
                  CI/CD builds, tests &amp; deploy pipelines
                </p>
              </div>
              <ToggleSwitch
                checked={enableActions}
                onChange={setEnableActions}
                ariaLabel="Enable ProGit Actions"
              />
            </label>

            <label className="flex items-center justify-between gap-3 p-3 rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface cursor-pointer hover:border-emerald-500 transition-colors">
              <div>
                <div className="flex items-center space-x-1.5 text-xs font-semibold text-gray-900 dark:text-white">
                  <Globe className="w-3.5 h-3.5 text-emerald-500" />
                  <span>ProGit Pages</span>
                </div>
                <p className="text-[11px] text-gray-500 dark:text-dark-muted mt-0.5">
                  Static site hosting from branch
                </p>
              </div>
              <ToggleSwitch
                checked={enablePages}
                onChange={setEnablePages}
                ariaLabel="Enable ProGit Pages"
              />
            </label>
          </div>
        </div>

        <div className="pt-4 border-t border-gray-200 dark:border-dark-border">
          <button
            type="submit"
            disabled={loading}
            className="px-6 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-semibold text-sm shadow-sm transition-colors"
          >
            {loading ? 'Creating repository...' : 'Create repository'}
          </button>
        </div>
      </form>
    </div>
  );
};

