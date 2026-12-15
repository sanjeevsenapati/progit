import React, { useEffect, useState, useCallback } from 'react';
import { ThemedSelect } from '../components/ThemedSelect';
import {
  Play,
  PlayCircle,
  CheckCircle2,
  XCircle,
  Loader2,
  Slash,
  Clock,
  Plus,
  KeyRound,
  Trash2,
  RotateCcw,
  Square,
  Download,
  ChevronDown,
  ChevronRight,
  Terminal,
  GitBranch,
  GitCommit,
  FileCode2,
  Sparkles,
  Copy,
  Check,
  AlertCircle,
  ArrowLeft,
  ShieldCheck,
} from 'lucide-react';
import {
  api,
  Repository,
  RepoResponse,
  ActionTemplate,
  WorkflowSummary,
  WorkflowRun,
  WorkflowJob,
  WorkflowArtifact,
  RepoSecret,
} from '../lib/api';
import { RepoNav } from '../components/RepoNav';
import { useAuth } from '../lib/theme';
import { navigate } from '../lib/router';

interface ActionsProps {
  owner: string;
  repo: string;
  runId?: number;
}

function StatusIcon({ status, conclusion }: { status: string; conclusion: string }) {
  if (status === 'queued' || status === 'in_progress') {
    return <Loader2 className="w-4 h-4 text-amber-500 animate-spin shrink-0" />;
  }
  switch (conclusion) {
    case 'success':
      return <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />;
    case 'failure':
      return <XCircle className="w-4 h-4 text-red-500 shrink-0" />;
    case 'cancelled':
    case 'skipped':
      return <Slash className="w-4 h-4 text-gray-400 shrink-0" />;
    default:
      return <Clock className="w-4 h-4 text-gray-400 shrink-0" />;
  }
}

function StatusBadge({ status, conclusion }: { status: string; conclusion: string }) {
  let label = conclusion || status;
  let cls = 'bg-gray-100 text-gray-700 dark:bg-dark-hover dark:text-gray-300 border-gray-200 dark:border-dark-border';
  if (status === 'queued') {
    label = 'Queued';
    cls = 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300 border-amber-200 dark:border-amber-800';
  } else if (status === 'in_progress') {
    label = 'Running';
    cls = 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300 border-amber-200 dark:border-amber-800';
  } else if (conclusion === 'success') {
    label = 'Passed';
    cls = 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';
  } else if (conclusion === 'failure') {
    label = 'Failed';
    cls = 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300 border-red-200 dark:border-red-800';
  } else if (conclusion === 'cancelled') {
    label = 'Cancelled';
  } else if (conclusion === 'skipped') {
    label = 'Skipped';
  }
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${cls}`}>
      {label}
    </span>
  );
}

function formatDuration(start?: string, end?: string): string {
  if (!start) return '—';
  const s = new Date(start).getTime();
  const e = end ? new Date(end).getTime() : Date.now();
  if (Number.isNaN(s) || Number.isNaN(e) || e < s) return '—';
  const sec = Math.floor((e - s) / 1000);
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${min}m ${rem}s`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const Actions: React.FC<ActionsProps> = ({ owner, repo: repoName, runId }) => {
  const { user } = useAuth();
  const [repo, setRepo] = useState<Repository | null>(null);
  const [permissions, setPermissions] = useState<RepoResponse['permissions']>();
  const [workflows, setWorkflows] = useState<WorkflowSummary[]>([]);
  const [runs, setRuns] = useState<WorkflowRun[]>([]);
  const [branches, setBranches] = useState<string[]>([]);
  const [templates, setTemplates] = useState<ActionTemplate[]>([]);
  const [secrets, setSecrets] = useState<RepoSecret[]>([]);
  const [loading, setLoading] = useState(true);

  const [subView, setSubView] = useState<'runs' | 'create' | 'secrets'>(runId ? 'runs' : 'runs');
  const [selectedWorkflowFilter, setSelectedWorkflowFilter] = useState<string>('');
  const [dispatchPath, setDispatchPath] = useState<string>('');
  const [dispatchBranch, setDispatchBranch] = useState<string>('main');
  const [dispatching, setDispatching] = useState(false);

  // Selected Run Detail State
  const [activeRun, setActiveRun] = useState<WorkflowRun | null>(null);
  const [activeJobs, setActiveJobs] = useState<WorkflowJob[]>([]);
  const [activeArtifacts, setActiveArtifacts] = useState<WorkflowArtifact[]>([]);
  const [expandedSteps, setExpandedSteps] = useState<Record<number, boolean>>({});
  const [copiedLogId, setCopiedLogId] = useState<number | null>(null);

  // Pipeline Creator State
  const [pipelinePath, setPipelinePath] = useState('.progit/workflows/ci.yml');
  const [pipelineYAML, setPipelineYAML] = useState('');
  const [pipelineBranch, setPipelineBranch] = useState('main');
  const [savingPipeline, setSavingPipeline] = useState(false);
  const [runningQuickScan, setRunningQuickScan] = useState(false);

  // Secrets Form State
  const [secretName, setSecretName] = useState('');
  const [secretValue, setSecretValue] = useState('');
  const [savingSecret, setSavingSecret] = useState(false);

  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const showToast = (message: string, type: 'success' | 'error' = 'success') => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4000);
  };

  const canWrite = !!(
    user &&
    (user.is_admin ||
      permissions?.write ||
      permissions?.admin ||
      (repo && user.username === repo.owner_name))
  );
  const canAdmin = !!(
    user &&
    (user.is_admin || permissions?.admin || (repo && user.username === repo.owner_name))
  );

  const loadOverview = useCallback(async () => {
    try {
      const repoData = await api.getRepo(owner, repoName);
      const r = repoData.repository;
      setRepo(r);
      setPermissions(repoData.permissions);

      if (r.enable_actions === false) {
        setWorkflows([]);
        setRuns([]);
        setBranches([]);
        setTemplates([]);
        return;
      }

      const [wfRes, runRes, brRes, tmplRes] = await Promise.all([
        api.listRepoWorkflows(owner, repoName).catch(() => ({ workflows: [] })),
        api.listWorkflowRuns(owner, repoName, { limit: 50 }).catch(() => ({ runs: [] })),
        api.getBranches(owner, repoName).catch(() => []),
        api.listActionTemplates().catch(() => ({ templates: [] })),
      ]);
      const wfList = wfRes.workflows || [];
      setWorkflows(wfList);
      setRuns(runRes.runs || []);
      setBranches(brRes || []);
      setTemplates(tmplRes.templates || []);

      const defBranch = r.default_branch || 'main';
      setDispatchBranch(prev => prev || defBranch);
      setPipelineBranch(defBranch);
      if (wfList.length > 0 && !dispatchPath) {
        setDispatchPath(wfList[0].path);
      }
      if ((tmplRes.templates || []).length > 0 && !pipelineYAML) {
        const t = tmplRes.templates[0];
        setPipelinePath(t.filename);
        setPipelineYAML(t.content);
      }
    } catch (err: any) {
      showToast(err.message || 'Failed to load Actions', 'error');
    } finally {
      setLoading(false);
    }
  }, [owner, repoName]);

  const loadRunDetail = useCallback(async (id: number) => {
    try {
      const res = await api.getWorkflowRun(owner, repoName, id);
      setActiveRun(res.run);
      setActiveJobs(res.jobs || []);
      setActiveArtifacts(res.artifacts || []);
      // Automatically expand failed or in-progress steps
      setExpandedSteps(prev => {
        const next = { ...prev };
        for (const j of res.jobs || []) {
          for (const s of j.steps || []) {
            if (next[s.id] === undefined && (s.status === 'in_progress' || s.conclusion === 'failure')) {
              next[s.id] = true;
            }
          }
        }
        return next;
      });
    } catch (err: any) {
      showToast(err.message || 'Failed to load run details', 'error');
    }
  }, [owner, repoName]);

  const loadSecrets = useCallback(async () => {
    if (!canAdmin) return;
    try {
      const res = await api.listRepoSecrets(owner, repoName);
      setSecrets(res.secrets || []);
    } catch {
      setSecrets([]);
    }
  }, [owner, repoName, canAdmin]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (runId) {
      loadRunDetail(runId);
    } else {
      setActiveRun(null);
      setActiveJobs([]);
      setActiveArtifacts([]);
    }
  }, [runId, loadRunDetail]);

  useEffect(() => {
    if (subView === 'secrets' && canAdmin) {
      loadSecrets();
    }
  }, [subView, canAdmin, loadSecrets]);

  // Live polling while runs are queued or in_progress
  useEffect(() => {
    const hasActiveRun =
      (activeRun && (activeRun.status === 'queued' || activeRun.status === 'in_progress')) ||
      runs.some(r => r.status === 'queued' || r.status === 'in_progress');
    if (!hasActiveRun) return;
    const timer = setInterval(() => {
      if (runId) {
        loadRunDetail(runId);
      } else {
        api.listWorkflowRuns(owner, repoName, { limit: 50 }).then(r => setRuns(r.runs || [])).catch(() => {});
      }
    }, 1500);
    return () => clearInterval(timer);
  }, [activeRun, runs, runId, owner, repoName, loadRunDetail]);

  const handleDispatch = async (workflowPathToRun?: string) => {
    const targetPath = workflowPathToRun || dispatchPath;
    if (!targetPath) return;
    setDispatching(true);
    try {
      const created = await api.dispatchWorkflow(owner, repoName, targetPath, dispatchBranch);
      showToast(`Started workflow run #${created.run_number}`);
      await loadOverview();
      navigate(`/${owner}/${repoName}/actions/${created.id}`);
    } catch (err: any) {
      showToast(err.message || 'Failed to run workflow', 'error');
    } finally {
      setDispatching(false);
    }
  };

  const handleSaveAndRunPipeline = async (andRun: boolean) => {
    const cleanPath = pipelinePath.trim().replace(/^\/+/, '');
    if (!cleanPath || !pipelineYAML.trim()) {
      showToast('Workflow path and YAML content are required', 'error');
      return;
    }
    setSavingPipeline(true);
    try {
      await api.saveFile(owner, repoName, cleanPath, {
        branch: pipelineBranch,
        content: pipelineYAML,
        message: `Add CI/CD workflow ${cleanPath}`,
      });
      showToast(`Committed ${cleanPath} to branch ${pipelineBranch}`);
      setSubView('runs');
      setDispatchPath(cleanPath);
      await loadOverview();
      if (andRun) {
        const created = await api.dispatchWorkflow(owner, repoName, cleanPath, pipelineBranch);
        navigate(`/${owner}/${repoName}/actions/${created.id}`);
      }
    } catch (err: any) {
      showToast(err.message || 'Failed to save workflow', 'error');
    } finally {
      setSavingPipeline(false);
    }
  };

  const securityWorkflow = workflows.find(
    w => w.path.endsWith('/security-scan.yml') || w.path.endsWith('/security-scan.yaml')
  );

  const handleQuickSecurityScan = async () => {
    const branch = repo?.default_branch || dispatchBranch || 'main';
    setRunningQuickScan(true);
    try {
      let targetWfPath = securityWorkflow?.path;
      if (!targetWfPath) {
        const tmpl = templates.find(t => t.id === 'secret-scan');
        if (!tmpl) {
          showToast('Preconfigured security scan template is unavailable', 'error');
          return;
        }
        targetWfPath = tmpl.filename;
        await api.saveFile(owner, repoName, targetWfPath, {
          branch,
          content: tmpl.content,
          message: 'Add preconfigured ProGit secret & leak scan workflow',
        });
        await loadOverview();
      }
      const created = await api.dispatchWorkflow(owner, repoName, targetWfPath, branch);
      showToast(`Started secret leak scan #${created.run_number}`);
      navigate(`/${owner}/${repoName}/actions/${created.id}`);
    } catch (err: any) {
      showToast(err.message || 'Failed to launch security scan', 'error');
    } finally {
      setRunningQuickScan(false);
    }
  };

  const handleCancelRun = async (id: number) => {
    try {
      await api.cancelWorkflowRun(owner, repoName, id);
      showToast('Workflow run cancelled');
      loadRunDetail(id);
      loadOverview();
    } catch (err: any) {
      showToast(err.message || 'Cancel failed', 'error');
    }
  };

  const handleRerun = async (id: number) => {
    try {
      const created = await api.rerunWorkflow(owner, repoName, id);
      showToast(`Queued re-run #${created.run_number}`);
      navigate(`/${owner}/${repoName}/actions/${created.id}`);
    } catch (err: any) {
      showToast(err.message || 'Re-run failed', 'error');
    }
  };

  const handleSaveSecret = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!secretName.trim() || !secretValue) return;
    setSavingSecret(true);
    try {
      await api.setRepoSecret(owner, repoName, secretName.trim(), secretValue);
      showToast(`Saved secret ${secretName.trim().toUpperCase()}`);
      setSecretName('');
      setSecretValue('');
      loadSecrets();
    } catch (err: any) {
      showToast(err.message || 'Failed to save secret', 'error');
    } finally {
      setSavingSecret(false);
    }
  };

  const handleDeleteSecret = async (name: string) => {
    try {
      await api.deleteRepoSecret(owner, repoName, name);
      showToast(`Deleted secret ${name}`);
      loadSecrets();
    } catch (err: any) {
      showToast(err.message || 'Failed to delete secret', 'error');
    }
  };

  const filteredRuns = selectedWorkflowFilter
    ? runs.filter(r => r.workflow_path === selectedWorkflowFilter)
    : runs;

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-dark-bg flex items-center justify-center">
        <Loader2 className="w-6 h-6 text-emerald-500 animate-spin" />
      </div>
    );
  }

  if (repo && repo.enable_actions === false) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-dark-bg">
        <RepoNav repo={repo} permissions={permissions} activeTab="actions" />
        <div className="max-w-xl mx-auto px-4 sm:px-6 py-16">
          <div className="p-8 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface text-center space-y-3 shadow-sm">
            <PlayCircle className="w-10 h-10 text-gray-400 mx-auto" />
            <h2 className="text-base font-bold text-gray-900 dark:text-white">
              ProGit Actions Disabled for {owner}/{repoName}
            </h2>
            <p className="text-xs text-gray-500 dark:text-dark-muted max-w-md mx-auto">
              CI/CD pipelines and workflow automation are disabled in Repository Settings &rarr; Features. Re-enable ProGit Actions there to run workflows and manage secrets.
            </p>
            <div className="pt-2">
              <a
                href={`/${owner}/${repoName}/settings?section=features`}
                className="inline-flex items-center px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-sm transition-colors"
              >
                Open Repository Settings
              </a>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-dark-bg">
      {repo && <RepoNav repo={repo} permissions={permissions} activeTab="actions" />}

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

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* Top Action Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center space-x-2">
            <PlayCircle className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            <h1 className="text-lg font-bold text-gray-900 dark:text-white">ProGit Actions — Build &amp; Deploy</h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => {
                setSubView('runs');
                if (runId) navigate(`/${owner}/${repoName}/actions`);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                subView === 'runs' && !runId
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-white dark:bg-dark-surface text-gray-700 dark:text-dark-text border-gray-200 dark:border-dark-border hover:bg-gray-50 dark:hover:bg-dark-hover'
              }`}
            >
              Pipeline Runs ({runs.length})
            </button>

            {canWrite && (
              <button
                onClick={handleQuickSecurityScan}
                disabled={runningQuickScan}
                title="Commit & run preconfigured secret and password leak scan workflow"
                className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-950/50 disabled:opacity-50 transition-colors cursor-pointer"
              >
                {runningQuickScan ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ShieldCheck className="w-3.5 h-3.5" />
                )}
                <span>{securityWorkflow ? 'Run Leak Scan' : 'Enable & Run Leak Scan'}</span>
              </button>
            )}

            {canWrite && (
              <button
                onClick={() => {
                  setSubView('create');
                  if (runId) navigate(`/${owner}/${repoName}/actions`);
                }}
                className={`inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                  subView === 'create'
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-white dark:bg-dark-surface text-emerald-700 dark:text-emerald-400 border-emerald-300 dark:border-emerald-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/30'
                }`}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Pipeline</span>
              </button>
            )}

            {canAdmin && (
              <button
                onClick={() => {
                  setSubView('secrets');
                  if (runId) navigate(`/${owner}/${repoName}/actions`);
                }}
                className={`inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                  subView === 'secrets'
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-white dark:bg-dark-surface text-gray-700 dark:text-dark-text border-gray-200 dark:border-dark-border hover:bg-gray-50 dark:hover:bg-dark-hover'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>Secrets</span>
              </button>
            )}
          </div>
        </div>

        {/* RUN DETAIL VIEW */}
        {runId && activeRun ? (
          <div className="space-y-5">
            <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface p-5 shadow-xs space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1.5">
                  <button
                    onClick={() => navigate(`/${owner}/${repoName}/actions`)}
                    className="inline-flex items-center space-x-1 text-xs font-semibold text-gray-500 hover:text-emerald-600 dark:text-dark-muted dark:hover:text-emerald-400 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>All workflow runs</span>
                  </button>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <StatusIcon status={activeRun.status} conclusion={activeRun.conclusion} />
                    <h2 className="text-base font-bold text-gray-900 dark:text-white">
                      {activeRun.workflow_name} <span className="text-gray-400 font-mono">#{activeRun.run_number}</span>
                    </h2>
                    <StatusBadge status={activeRun.status} conclusion={activeRun.conclusion} />
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-gray-500 dark:text-dark-muted">
                    <span className="inline-flex items-center space-x-1">
                      <GitBranch className="w-3.5 h-3.5" />
                      <code className="font-mono text-gray-800 dark:text-gray-200">{activeRun.branch}</code>
                    </span>
                    <span className="inline-flex items-center space-x-1">
                      <GitCommit className="w-3.5 h-3.5" />
                      <code className="font-mono">{activeRun.head_sha?.slice(0, 7) || 'HEAD'}</code>
                    </span>
                    <span>Event: <strong>{activeRun.event}</strong></span>
                    <span>Actor: <strong>{activeRun.actor || 'system'}</strong></span>
                    <span>Duration: <strong>{formatDuration(activeRun.started_at, activeRun.completed_at)}</strong></span>
                  </div>
                </div>

                {canWrite && (
                  <div className="flex items-center space-x-2">
                    {(activeRun.status === 'queued' || activeRun.status === 'in_progress') ? (
                      <button
                        onClick={() => handleCancelRun(activeRun.id)}
                        className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
                      >
                        <Square className="w-3.5 h-3.5" />
                        <span>Cancel run</span>
                      </button>
                    ) : (
                      <button
                        onClick={() => handleRerun(activeRun.id)}
                        className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Re-run workflow</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Artifacts Box */}
              {activeArtifacts.length > 0 && (
                <div className="pt-3 border-t border-gray-100 dark:border-dark-border space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-dark-muted">
                    Build Artifacts ({activeArtifacts.length})
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    {activeArtifacts.map(art => (
                      <a
                        key={art.id}
                        href={`/api/v1/repos/${owner}/${repoName}/actions/artifacts/${art.id}/download`}
                        className="inline-flex items-center space-x-2 px-3 py-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/30 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-950/60"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>{art.name}</span>
                        <span className="text-[11px] opacity-75">({formatBytes(art.size_bytes)})</span>
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Jobs & Steps */}
            <div className="space-y-4">
              {activeJobs.map(job => (
                <div
                  key={job.id}
                  className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface overflow-hidden shadow-xs"
                >
                  <div className="px-4 py-3 bg-gray-50 dark:bg-dark-hover/50 border-b border-gray-200 dark:border-dark-border flex items-center justify-between">
                    <div className="flex items-center space-x-2.5">
                      <StatusIcon status={job.status} conclusion={job.conclusion} />
                      <span className="font-bold text-sm text-gray-900 dark:text-white">{job.job_name}</span>
                      <StatusBadge status={job.status} conclusion={job.conclusion} />
                    </div>
                    <span className="text-xs text-gray-500 dark:text-dark-muted font-mono">
                      runner: {job.runner_name} • {formatDuration(job.started_at, job.completed_at)}
                    </span>
                  </div>

                  <div className="divide-y divide-gray-100 dark:divide-dark-border">
                    {(job.steps || []).map(step => {
                      const isOpen = !!expandedSteps[step.id];
                      return (
                        <div key={step.id}>
                          <button
                            type="button"
                            onClick={() => setExpandedSteps(prev => ({ ...prev, [step.id]: !prev[step.id] }))}
                            className="w-full px-4 py-2.5 flex items-center justify-between text-left hover:bg-gray-50/70 dark:hover:bg-dark-hover/30 transition-colors cursor-pointer"
                          >
                            <div className="flex items-center space-x-2.5 min-w-0">
                              {isOpen ? (
                                <ChevronDown className="w-4 h-4 text-gray-400 shrink-0" />
                              ) : (
                                <ChevronRight className="w-4 h-4 text-gray-400 shrink-0" />
                              )}
                              <StatusIcon status={step.status} conclusion={step.conclusion} />
                              <span className="text-xs font-semibold text-gray-800 dark:text-dark-text truncate">
                                {step.step_order}. {step.name}
                              </span>
                            </div>
                            <span className="text-[11px] font-mono text-gray-400 ml-3 shrink-0">
                              {formatDuration(step.started_at, step.completed_at)}
                            </span>
                          </button>

                          {isOpen && (
                            <div className="bg-slate-950 text-slate-100 border-t border-slate-800">
                              <div className="px-4 py-1.5 border-b border-slate-800/80 flex items-center justify-between text-[11px] text-slate-400">
                                <span className="inline-flex items-center space-x-1.5">
                                  <Terminal className="w-3.5 h-3.5" />
                                  <span>Step Output (Secrets Masked)</span>
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    navigator.clipboard.writeText(step.log_output || '');
                                    setCopiedLogId(step.id);
                                    setTimeout(() => setCopiedLogId(null), 1500);
                                  }}
                                  className="inline-flex items-center space-x-1 hover:text-white cursor-pointer"
                                >
                                  {copiedLogId === step.id ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                                  <span>{copiedLogId === step.id ? 'Copied' : 'Copy'}</span>
                                </button>
                              </div>
                              <pre className="p-4 text-xs font-mono leading-relaxed overflow-x-auto max-h-96 whitespace-pre-wrap break-all">
                                {step.log_output || (step.status === 'queued' ? 'Waiting to start...' : '(no output)')}
                              </pre>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : subView === 'create' ? (
          /* PIPELINE TEMPLATE CREATOR */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 space-y-3">
              <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface p-4 shadow-xs space-y-3">
                <div className="flex items-center space-x-2">
                  <Sparkles className="w-4 h-4 text-emerald-500" />
                  <h2 className="text-sm font-bold text-gray-900 dark:text-white">1-Click Starter Templates</h2>
                </div>
                <p className="text-xs text-gray-500 dark:text-dark-muted">
                  Pick a ready template, customize it on the right, and commit directly to your repository.
                </p>

                <div className="space-y-2">
                  {templates.map(tmpl => (
                    <button
                      key={tmpl.id}
                      type="button"
                      onClick={() => {
                        setPipelinePath(tmpl.filename);
                        setPipelineYAML(tmpl.content);
                      }}
                      className={`w-full text-left p-3 rounded-lg border transition-all cursor-pointer ${
                        pipelinePath === tmpl.filename
                          ? 'border-emerald-500 bg-emerald-50/40 dark:bg-emerald-950/20'
                          : 'border-gray-200 dark:border-dark-border hover:border-emerald-400/70'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-gray-900 dark:text-white">{tmpl.name}</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-gray-100 dark:bg-dark-hover text-gray-600 dark:text-dark-muted font-semibold">
                          {tmpl.category}
                        </span>
                      </div>
                      <p className="text-[11px] text-gray-500 dark:text-dark-muted mt-1">{tmpl.description}</p>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="lg:col-span-7">
              <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface p-5 shadow-xs space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1">
                      Workflow File Path
                    </label>
                    <input
                      type="text"
                      value={pipelinePath}
                      onChange={e => setPipelinePath(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-900 dark:text-white"
                      placeholder=".progit/workflows/ci.yml"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1">
                      Target Branch
                    </label>
                    <ThemedSelect
                      value={pipelineBranch}
                      onChange={setPipelineBranch}
                      ariaLabel="Target Branch"
                      buttonClassName="w-full py-2 font-mono bg-white dark:bg-dark-bg"
                      options={(branches.length > 0 ? branches : ['main']).map(b => ({ value: b, label: b }))}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1">
                    Pipeline YAML (compatible with GitHub Actions syntax)
                  </label>
                  <textarea
                    value={pipelineYAML}
                    onChange={e => setPipelineYAML(e.target.value)}
                    rows={18}
                    spellCheck={false}
                    className="w-full p-3 text-xs font-mono rounded-lg border border-gray-300 dark:border-dark-border bg-slate-950 text-slate-100 leading-relaxed focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    disabled={savingPipeline}
                    onClick={() => handleSaveAndRunPipeline(false)}
                    className="px-4 py-2 rounded-lg border border-gray-300 dark:border-dark-border text-xs font-semibold text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-hover cursor-pointer"
                  >
                    Commit Workflow Only
                  </button>
                  <button
                    type="button"
                    disabled={savingPipeline}
                    onClick={() => handleSaveAndRunPipeline(true)}
                    className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold shadow-xs cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>{savingPipeline ? 'Saving...' : 'Commit & Run Now'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        ) : subView === 'secrets' && canAdmin ? (
          /* ENCRYPTED SECRETS MANAGER */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5">
              <form
                onSubmit={handleSaveSecret}
                className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface p-5 shadow-xs space-y-4"
              >
                <div className="flex items-center space-x-2">
                  <KeyRound className="w-4 h-4 text-emerald-500" />
                  <h2 className="text-sm font-bold text-gray-900 dark:text-white">Add or Update Secret</h2>
                </div>
                <p className="text-xs text-gray-500 dark:text-dark-muted">
                  Secrets are encrypted at rest (AES-256-GCM), injected into workflows as{' '}
                  <code className="font-mono text-emerald-600 dark:text-emerald-400">${'{{ secrets.NAME }}'}</code>, and automatically masked from logs.
                </p>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1">Secret Name</label>
                  <input
                    type="text"
                    required
                    value={secretName}
                    onChange={e => setSecretName(e.target.value.toUpperCase())}
                    placeholder="DEPLOY_TOKEN"
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1">Secret Value</label>
                  <textarea
                    required
                    rows={4}
                    value={secretValue}
                    onChange={e => setSecretValue(e.target.value)}
                    placeholder="Paste API key, password, SSH private key, or webhook URL..."
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-900 dark:text-white"
                  />
                </div>

                <button
                  type="submit"
                  disabled={savingSecret}
                  className="w-full py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                >
                  {savingSecret ? 'Encrypting...' : 'Save Encrypted Secret'}
                </button>
              </form>
            </div>

            <div className="lg:col-span-7">
              <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-xs overflow-hidden">
                <div className="px-4 py-3 bg-gray-50 dark:bg-dark-hover/50 border-b border-gray-200 dark:border-dark-border flex items-center justify-between">
                  <span className="text-xs font-bold text-gray-800 dark:text-white">
                    Repository Secrets ({secrets.length})
                  </span>
                </div>
                {secrets.length === 0 ? (
                  <div className="p-8 text-center text-xs text-gray-500 dark:text-dark-muted">
                    No secrets configured yet. Add secrets like <code>SSH_PRIVATE_KEY</code>, <code>REGISTRY_TOKEN</code>, or <code>DEPLOY_WEBHOOK_URL</code>.
                  </div>
                ) : (
                  <div className="divide-y divide-gray-100 dark:divide-dark-border">
                    {secrets.map(s => (
                      <div key={s.id} className="px-4 py-3 flex items-center justify-between">
                        <div>
                          <code className="text-xs font-mono font-bold text-gray-900 dark:text-white">{s.name}</code>
                          <p className="text-[11px] text-gray-500 dark:text-dark-muted">
                            Updated by {s.created_by || 'admin'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteSecret(s.name)}
                          className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                          title="Delete secret"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          /* WORKFLOWS & RUNS OVERVIEW */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left Sidebar: Discovered Workflows & Manual Run */}
            <div className="lg:col-span-4 space-y-4">
              <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface p-4 shadow-xs space-y-3">
                <h2 className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-dark-muted">
                  Workflows ({workflows.length})
                </h2>

                {workflows.length === 0 ? (
                  <div className="p-4 rounded-lg bg-gray-50 dark:bg-dark-bg border border-dashed border-gray-300 dark:border-dark-border text-xs text-gray-500 dark:text-dark-muted space-y-2">
                    <p>No workflow files found under <code>.progit/workflows/</code> or <code>.github/workflows/</code>.</p>
                    {canWrite && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          type="button"
                          onClick={handleQuickSecurityScan}
                          disabled={runningQuickScan}
                          className="inline-flex items-center space-x-1 text-amber-700 dark:text-amber-300 font-bold hover:underline cursor-pointer"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>Enable &amp; Run Leak Scan</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setSubView('create')}
                          className="inline-flex items-center space-x-1 text-emerald-600 dark:text-emerald-400 font-bold hover:underline cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Create custom pipeline</span>
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedWorkflowFilter('')}
                      className={`w-full px-3 py-2 rounded-lg text-left text-xs font-semibold transition-colors cursor-pointer ${
                        selectedWorkflowFilter === ''
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                          : 'text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-hover'
                      }`}
                    >
                      All Workflows
                    </button>
                    {workflows.map(wf => (
                      <button
                        key={wf.path}
                        type="button"
                        onClick={() => {
                          setSelectedWorkflowFilter(wf.path);
                          setDispatchPath(wf.path);
                        }}
                        className={`w-full px-3 py-2 rounded-lg text-left transition-colors cursor-pointer ${
                          selectedWorkflowFilter === wf.path
                            ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                            : 'text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-hover'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold truncate">{wf.name}</span>
                          <FileCode2 className="w-3.5 h-3.5 opacity-60 shrink-0" />
                        </div>
                        <div className="text-[11px] text-gray-500 dark:text-dark-muted font-mono truncate">{wf.path}</div>
                        {wf.parse_error && (
                          <div className="text-[11px] text-red-500 mt-0.5">YAML error: {wf.parse_error}</div>
                        )}
                      </button>
                    ))}
                  </div>
                )}

                {canWrite && workflows.length > 0 && (
                  <div className="pt-3 border-t border-gray-100 dark:border-dark-border space-y-2">
                    <div className="text-xs font-bold text-gray-800 dark:text-white">Run Workflow Manually</div>
                    <ThemedSelect
                      value={dispatchPath}
                      onChange={setDispatchPath}
                      ariaLabel="Workflow File"
                      buttonClassName="w-full py-1.5 font-normal bg-white dark:bg-dark-bg"
                      options={workflows.map(w => ({ value: w.path, label: w.name }))}
                    />
                    <ThemedSelect
                      value={dispatchBranch}
                      onChange={setDispatchBranch}
                      ariaLabel="Workflow Branch"
                      buttonClassName="w-full py-1.5 font-mono bg-white dark:bg-dark-bg"
                      options={(branches.length > 0 ? branches : ['main']).map(b => ({ value: b, label: b }))}
                    />
                    <button
                      type="button"
                      disabled={dispatching}
                      onClick={() => handleDispatch()}
                      className="w-full inline-flex items-center justify-center space-x-1.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>{dispatching ? 'Triggering...' : 'Run Workflow'}</span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Right Column: Run History */}
            <div className="lg:col-span-8">
              <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-xs overflow-hidden">
                <div className="px-4 py-3 bg-gray-50 dark:bg-dark-hover/50 border-b border-gray-200 dark:border-dark-border flex items-center justify-between">
                  <span className="text-xs font-bold text-gray-800 dark:text-white">
                    Workflow Runs ({filteredRuns.length})
                  </span>
                </div>

                {filteredRuns.length === 0 ? (
                  <div className="p-10 text-center space-y-3">
                    <PlayCircle className="w-9 h-9 text-gray-300 dark:text-gray-600 mx-auto" />
                    <div className="text-sm font-bold text-gray-800 dark:text-white">No pipeline runs yet</div>
                    <p className="text-xs text-gray-500 dark:text-dark-muted max-w-md mx-auto">
                      Push commits, open a pull request, or create a workflow template from{' '}
                      <strong>New Pipeline</strong> to run automated builds and deployments directly inside ProGit.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-gray-100 dark:divide-dark-border">
                    {filteredRuns.map(run => (
                      <a
                        key={run.id}
                        href={`/${owner}/${repoName}/actions/${run.id}`}
                        className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-gray-50 dark:hover:bg-dark-hover/40 transition-colors block"
                      >
                        <div className="flex items-start space-x-3 min-w-0">
                          <div className="mt-0.5">
                            <StatusIcon status={run.status} conclusion={run.conclusion} />
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-bold text-gray-900 dark:text-white truncate">
                                {run.commit_message?.split('\n')[0] || run.workflow_name}
                              </span>
                              <StatusBadge status={run.status} conclusion={run.conclusion} />
                            </div>
                            <div className="text-xs text-gray-500 dark:text-dark-muted mt-0.5 flex flex-wrap items-center gap-2">
                              <span>{run.workflow_name} #{run.run_number}</span>
                              <span>•</span>
                              <span className="font-mono">{run.event}</span>
                              <span>•</span>
                              <span>by <strong>{run.actor || 'system'}</strong></span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center space-x-3 text-xs text-gray-500 dark:text-dark-muted shrink-0">
                          <code className="px-2 py-0.5 rounded bg-gray-100 dark:bg-dark-hover font-mono text-gray-700 dark:text-gray-300">
                            {run.branch}
                          </code>
                          <span className="font-mono">{formatDuration(run.started_at, run.completed_at)}</span>
                        </div>
                      </a>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
