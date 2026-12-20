import React, { useEffect, useState } from 'react';
import { Building2, Kanban, Plus } from 'lucide-react';
import { api, Organization, User } from '../lib/api';
import { usePlatformFeatures } from '../lib/useFeatures';
import { ThemedSelect } from '../components/ThemedSelect';
import { SprintsPage } from './SprintsPage';

interface SprintsHubPageProps {
  currentUser: User | null;
  initialOrg?: string;
  onNavigate: (path: string) => void;
}

export const SprintsHubPage: React.FC<SprintsHubPageProps> = ({ currentUser, initialOrg = '', onNavigate }) => {
  const { loaded: featuresLoaded, sprintsEnabled } = usePlatformFeatures();
  const [orgs, setOrgs] = useState<Organization[]>([]);
  const [selectedOrg, setSelectedOrg] = useState<string>(initialOrg);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        let list = currentUser ? await api.listUserOrgs().catch(() => []) : [];
        if (!list || list.length === 0) {
          list = await api.listOrgs().catch(() => []);
        }
        if (cancelled) return;
        const safeList = list || [];
        setOrgs(safeList);
        if (initialOrg && safeList.some((o) => o.name.toLowerCase() === initialOrg.toLowerCase())) {
          setSelectedOrg(initialOrg);
        } else if (safeList.length > 0) {
          setSelectedOrg((prev) => (prev && safeList.some((o) => o.name === prev) ? prev : safeList[0].name));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [currentUser, initialOrg]);

  if (featuresLoaded && !sprintsEnabled) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-3">
        <Kanban className="w-12 h-12 mx-auto text-gray-300 dark:text-gray-600" />
        <h1 className="text-xl font-bold text-gray-900 dark:text-white">Sprints &amp; Project Management is Disabled</h1>
        <p className="text-xs text-gray-500 dark:text-dark-muted">
          An administrator has disabled Sprints &amp; Project Management in Admin Configuration.
        </p>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-3">
        <Kanban className="w-12 h-12 mx-auto text-emerald-500" />
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Organization Sprints &amp; Project Management</h1>
        <p className="text-sm text-gray-500 dark:text-dark-muted">
          Sign in to manage sprints, cross-repository backlogs, and delivery reports.
        </p>
        <button
          onClick={() => onNavigate('/login')}
          className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold"
        >
          Sign In
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 space-y-3">
      {/* Compact Organization Switcher Bar */}
      <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shadow-2xs">
        <div className="flex items-center space-x-2.5">
          <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
            <Building2 className="w-4 h-4" />
          </div>
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-gray-400 leading-none">
              Organization Sprints
            </div>
            <div className="text-sm font-bold text-gray-900 dark:text-white mt-0.5">
              {selectedOrg ? `@${selectedOrg}` : 'Select Organization'}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          {orgs.length > 0 && (
            <div className="w-full sm:w-auto sm:min-w-[220px] max-w-full shrink-0">
              <ThemedSelect
                value={selectedOrg}
                onChange={(val) => {
                  setSelectedOrg(val);
                  onNavigate(`/sprints/${encodeURIComponent(val)}`);
                }}
                options={orgs.map((o) => ({
                  value: o.name,
                  label: o.full_name ? `${o.full_name} (@${o.name})` : `@${o.name}`,
                }))}
              />
            </div>
          )}
          {selectedOrg && (
            <a
              href={`/org/${encodeURIComponent(selectedOrg)}`}
              className="px-3 py-1.5 rounded-lg border border-gray-200 dark:border-dark-border text-xs font-semibold text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-hover whitespace-nowrap shrink-0"
            >
              Org Profile
            </a>
          )}
          <a
            href="/org/new"
            className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Org</span>
          </a>
        </div>
      </div>

      {loading ? (
        <div className="h-64 rounded-2xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface animate-pulse" />
      ) : orgs.length === 0 || !selectedOrg ? (
        <div className="rounded-2xl border border-dashed border-gray-300 dark:border-dark-border bg-white/50 dark:bg-dark-surface/50 p-12 text-center space-y-3">
          <Building2 className="w-10 h-10 mx-auto text-gray-300 dark:text-gray-600" />
          <h2 className="text-base font-bold text-gray-900 dark:text-white">Create an Organization to Run Sprints</h2>
          <p className="text-xs text-gray-500 dark:text-dark-muted max-w-md mx-auto">
            Organization sprints let you plan iterations, manage tickets across multiple repositories, and generate unified Burndown &amp; Velocity reports.
          </p>
          <a
            href="/org/new"
            className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Create Organization</span>
          </a>
        </div>
      ) : (
        <SprintsPage key={selectedOrg} org={selectedOrg} embedded />
      )}
    </div>
  );
};

export default SprintsHubPage;
