import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Calendar,
  CalendarRange,
  CheckCircle2,
  Clock,
  Download,
  Flag,
  GripVertical,
  Kanban,
  Layers,
  ListTodo,
  Lock,
  MessageSquare,
  Play,
  Plus,
  Search,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { api, Comment, Issue, Repository, Sprint, SprintReport, User } from '../lib/api';
import { useAuth } from '../lib/theme';
import { RepoNav } from '../components/RepoNav';
import { ThemedSelect } from '../components/ThemedSelect';

interface SprintsPageProps {
  owner?: string;
  repo?: string;
  org?: string;
  embedded?: boolean;
}

const COLUMNS: { id: 'todo' | 'in_progress' | 'in_review' | 'done'; label: string; dot: string }[] = [
  { id: 'todo', label: 'To Do', dot: 'bg-slate-400' },
  { id: 'in_progress', label: 'In Progress', dot: 'bg-sky-500' },
  { id: 'in_review', label: 'In Review', dot: 'bg-amber-500' },
  { id: 'done', label: 'Done', dot: 'bg-emerald-500' },
];

const TYPE_BADGE: Record<string, string> = {
  story: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20',
  task: 'bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/20',
  bug: 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20',
  epic: 'bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20',
  support: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20',
};

const PRIO_BADGE: Record<string, string> = {
  critical: 'text-rose-600 dark:text-rose-400',
  high: 'text-orange-500',
  medium: 'text-amber-500',
  low: 'text-slate-400',
};

export const SprintsPage: React.FC<SprintsPageProps> = ({ owner = '', repo: repoName = '', org = '', embedded = false }) => {
  const { user } = useAuth();
  const isOrgMode = Boolean(org);
  const [repoData, setRepoData] = useState<Repository | null>(() =>
    !isOrgMode && owner && repoName ? api.getCachedRepo(owner, repoName)?.repository || null : null
  );
  const [orgRepos, setOrgRepos] = useState<Repository[]>([]);
  const [repoFilter, setRepoFilter] = useState<string>('ALL');
  const [canWrite, setCanWrite] = useState(false);
  const [sprints, setSprints] = useState<Sprint[]>([]);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [tab, setTab] = useState<'board' | 'backlog' | 'sprints' | 'timeline' | 'standup' | 'reports'>('board');
  const [selectedSprintId, setSelectedSprintId] = useState<number | null>(null);
  const [report, setReport] = useState<SprintReport | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [studioNotice, setStudioNotice] = useState('');
  const [callReportDate, setCallReportDate] = useState(() => new Date().toISOString().slice(0, 10));

  // Sprint Settings (cadence / duration)
  const cadenceStorageKey = `progit_sprint_cadence_${isOrgMode ? `org_${org}` : `repo_${owner}_${repoName}`}`;
  const [showSprintSettings, setShowSprintSettings] = useState(false);
  const [sprintCadence, setSprintCadence] = useState<'7' | '14' | '15' | '30' | 'custom'>(() => {
    const saved = typeof window !== 'undefined' ? window.localStorage.getItem(cadenceStorageKey) : null;
    return saved === '7' || saved === '14' || saved === '15' || saved === '30' || saved === 'custom' ? saved : '14';
  });

  const computeEndDate = (startIso: string, cadence: string, fallback: string) => {
    if (cadence === 'custom') return fallback;
    const days = Number(cadence);
    if (!days || !startIso) return fallback;
    const base = new Date(`${startIso}T00:00:00Z`);
    if (Number.isNaN(base.getTime())) return fallback;
    base.setUTCDate(base.getUTCDate() + Math.max(1, days - 1));
    return base.toISOString().slice(0, 10);
  };

  // Drag & Drop + Search state
  const [draggedIssue, setDraggedIssue] = useState<Issue | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<string | null>(null);
  const [dragOverSprintId, setDragOverSprintId] = useState<number | null>(null);
  const [dragOverBacklog, setDragOverBacklog] = useState(false);
  const [backlogSearch, setBacklogSearch] = useState('');
  const [backlogPage, setBacklogPage] = useState(1);

  // Agile Board Filters, Swimlanes & WIP Limits
  const [boardSearch, setBoardSearch] = useState('');
  const [boardMyOnly, setBoardMyOnly] = useState(false);
  const [boardPriority, setBoardPriority] = useState('ALL');
  const [boardType, setBoardType] = useState('ALL');
  const [boardSwimlane, setBoardSwimlane] = useState<'none' | 'assignee' | 'repo' | 'priority'>('none');
  const wipStorageKey = `progit_sprint_wip_${isOrgMode ? `org_${org}` : `repo_${owner}_${repoName}`}`;
  const [wipLimit, setWipLimit] = useState<number>(() => {
    const saved = typeof window !== 'undefined' ? Number(window.localStorage.getItem(wipStorageKey)) : 0;
    return saved > 0 ? saved : 5;
  });

  // Gantt / Timeline Controls
  const [ganttScope, setGanttScope] = useState<'all' | 'sprint'>('all');

  // Create Sprint Modal
  const [showSprintModal, setShowSprintModal] = useState(false);
  const [sprintName, setSprintName] = useState('');
  const [sprintGoal, setSprintGoal] = useState('');
  const [sprintStart, setSprintStart] = useState(() => new Date().toISOString().slice(0, 10));
  const [sprintEnd, setSprintEnd] = useState(() => computeEndDate(new Date().toISOString().slice(0, 10), sprintCadence, new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10)));
  const [modalCadence, setModalCadence] = useState<'7' | '14' | '15' | '30' | 'custom'>(sprintCadence);

  // Quick New Ticket Modal
  const [showTicketModal, setShowTicketModal] = useState(false);
  const [tRepoName, setTRepoName] = useState('');
  const [tTitle, setTTitle] = useState('');
  const [tContent, setTContent] = useState('');
  const [tType, setTType] = useState('story');
  const [tPriority, setTPriority] = useState('medium');
  const [tPoints, setTPoints] = useState('3');
  const [tSprintId, setTSprintId] = useState<string>('');
  const [tDueDate, setTDueDate] = useState('');
  const [tReviewer, setTReviewer] = useState('');

  // Complete Sprint Modal
  const [showCompleteModal, setShowCompleteModal] = useState(false);
  const [rolloverId, setRolloverId] = useState<string>('0');

  // Task Review & History Modal
  const [selectedTicket, setSelectedTicket] = useState<Issue | null>(null);
  const [ticketComments, setTicketComments] = useState<Comment[]>([]);
  const [ticketCommentsLoading, setTicketCommentsLoading] = useState(false);
  const [ticketNewComment, setTicketNewComment] = useState('');
  const [eligibleReviewers, setEligibleReviewers] = useState<User[]>([]);
  const [reviewActionBusy, setReviewActionBusy] = useState(false);

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      if (isOrgMode) {
        const spData = await api.listOrgSprints(org);
        const sList = spData.sprints || [];
        const rList = spData.repos || [];
        setSprints(sList);
        setIssues(spData.issues || []);
        setOrgRepos(rList);
        setCanWrite(Boolean(spData.can_write));
        if (rList.length > 0 && !tRepoName) {
          setTRepoName(rList[0].name);
        }
        const active = sList.find((s) => s.status === 'active') || sList[0] || null;
        setSelectedSprintId((prev) => (prev && sList.some((s) => s.id === prev) ? prev : active?.id ?? null));
      } else {
        const [rInfo, spData] = await Promise.all([
          api.getRepo(owner, repoName),
          api.listSprints(owner, repoName),
        ]);
        setRepoData(rInfo.repository);
        setCanWrite(Boolean(rInfo.can_write || rInfo.permissions?.write || rInfo.permissions?.admin));
        const sList = spData.sprints || [];
        setSprints(sList);
        setIssues(spData.issues || []);
        const active = sList.find((s) => s.status === 'active') || sList[0] || null;
        setSelectedSprintId((prev) => (prev && sList.some((s) => s.id === prev) ? prev : active?.id ?? null));
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load sprints');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [owner, repoName, org]);

  useEffect(() => {
    if ((tab === 'reports' || tab === 'standup') && selectedSprintId) {
      setReportLoading(true);
      const promise = isOrgMode
        ? api.getOrgSprintReport(org, selectedSprintId, callReportDate)
        : api.getSprintReport(owner, repoName, selectedSprintId, callReportDate);
      promise
        .then(setReport)
        .catch(() => setReport(null))
        .finally(() => setReportLoading(false));
    }
  }, [tab, selectedSprintId, owner, repoName, org, isOrgMode, callReportDate]);

  const activeSprint = useMemo(
    () => sprints.find((s) => s.id === selectedSprintId) || sprints.find((s) => s.status === 'active') || null,
    [sprints, selectedSprintId]
  );

  const visibleIssues = useMemo(() => {
    if (!isOrgMode || repoFilter === 'ALL') return issues;
    return issues.filter((i) => i.repo_name === repoFilter);
  }, [issues, isOrgMode, repoFilter]);

  const boardIssues = useMemo(() => {
    if (!activeSprint) return [];
    return visibleIssues.filter((i) => i.sprint_id === activeSprint.id);
  }, [visibleIssues, activeSprint]);

  const backlogIssues = useMemo(() => visibleIssues.filter((i) => !i.sprint_id), [visibleIssues]);

  const handleCreateSprint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sprintName.trim()) return;
    try {
      const payload = {
        name: sprintName.trim(),
        goal: sprintGoal.trim(),
        start_date: sprintStart,
        end_date: sprintEnd,
      };
      const created = isOrgMode
        ? await api.createOrgSprint(org, payload)
        : await api.createSprint(owner, repoName, payload);
      setSprints((prev) => [created, ...prev]);
      setSelectedSprintId(created.id);
      setShowSprintModal(false);
      setSprintName('');
      setSprintGoal('');
    } catch (err: any) {
      setError(err?.message || 'Failed to create sprint');
    }
  };

  const handleStartSprint = async (s: Sprint) => {
    try {
      const updated = isOrgMode
        ? await api.startOrgSprint(org, s.id)
        : await api.startSprint(owner, repoName, s.id);
      setSprints((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
      setSelectedSprintId(updated.id);
      setTab('board');
    } catch (err: any) {
      setError(err?.message || 'Failed to start sprint');
    }
  };

  const handleCompleteSprint = async () => {
    if (!activeSprint) return;
    try {
      const roll = Number(rolloverId) > 0 ? Number(rolloverId) : null;
      if (isOrgMode) {
        await api.completeOrgSprint(org, activeSprint.id, roll);
      } else {
        await api.completeSprint(owner, repoName, activeSprint.id, roll);
      }
      setShowCompleteModal(false);
      await loadData();
      setTab('reports');
    } catch (err: any) {
      setError(err?.message || 'Failed to complete sprint');
    }
  };

  const handleMoveStatus = async (iss: Issue, col: 'todo' | 'in_progress' | 'in_review' | 'done') => {
    const targetOwner = iss.repo_owner || (isOrgMode ? org : owner);
    const targetRepo = iss.repo_name || repoName;
    try {
      const updated = await api.updateIssueTicket(targetOwner, targetRepo, iss.index_number, { status_column: col });
      setIssues((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
      if (selectedTicket && selectedTicket.id === updated.id) {
        setSelectedTicket(updated);
        const cList = await api.listComments(targetOwner, targetRepo, updated.index_number);
        setTicketComments(cList || []);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to update ticket status');
    }
  };

  const handleMoveToBacklog = async (iss: Issue) => {
    const targetOwner = iss.repo_owner || (isOrgMode ? org : owner);
    const targetRepo = iss.repo_name || repoName;
    try {
      const updated = await api.updateIssueTicket(targetOwner, targetRepo, iss.index_number, {
        clear_sprint: true,
        status_column: 'todo',
      });
      setIssues((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
      if (selectedTicket && selectedTicket.id === updated.id) {
        setSelectedTicket(updated);
        const cList = await api.listComments(targetOwner, targetRepo, updated.index_number);
        setTicketComments(cList || []);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to move task to backlog');
    }
  };

  const openTicketModal = async (iss: Issue) => {
    const targetOwner = iss.repo_owner || (isOrgMode ? org : owner);
    const targetRepo = iss.repo_name || repoName;
    setSelectedTicket(iss);
    setTicketCommentsLoading(true);
    setTicketNewComment('');
    try {
      const [cList, rList] = await Promise.all([
        api.listComments(targetOwner, targetRepo, iss.index_number),
        api.listRepoAssignees(targetOwner, targetRepo),
      ]);
      setTicketComments(cList || []);
      setEligibleReviewers(rList || []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load task history');
    } finally {
      setTicketCommentsLoading(false);
    }
  };

  const handleAssignReviewer = async (iss: Issue, reviewerUsername: string) => {
    const targetOwner = iss.repo_owner || (isOrgMode ? org : owner);
    const targetRepo = iss.repo_name || repoName;
    setReviewActionBusy(true);
    try {
      const updated = await api.updateIssueTicket(targetOwner, targetRepo, iss.index_number, { reviewer: reviewerUsername });
      setIssues((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
      if (selectedTicket && selectedTicket.id === updated.id) {
        setSelectedTicket(updated);
        const cList = await api.listComments(targetOwner, targetRepo, updated.index_number);
        setTicketComments(cList || []);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to update reviewer');
    } finally {
      setReviewActionBusy(false);
    }
  };

  const handleReviewDecision = async (
    iss: Issue,
    action: 'approve' | 'request_changes',
    targetColumn?: 'in_progress' | 'backlog',
    commentText?: string
  ) => {
    const targetOwner = iss.repo_owner || (isOrgMode ? org : owner);
    const targetRepo = iss.repo_name || repoName;
    setReviewActionBusy(true);
    try {
      const updated = await api.reviewIssueTicket(targetOwner, targetRepo, iss.index_number, {
        action,
        target_column: targetColumn,
        comment: commentText,
      });
      setIssues((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
      if (selectedTicket && selectedTicket.id === updated.id) {
        setSelectedTicket(updated);
        const cList = await api.listComments(targetOwner, targetRepo, updated.index_number);
        setTicketComments(cList || []);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to submit review');
    } finally {
      setReviewActionBusy(false);
    }
  };

  const handlePostTicketComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket || !ticketNewComment.trim()) return;
    const targetOwner = selectedTicket.repo_owner || (isOrgMode ? org : owner);
    const targetRepo = selectedTicket.repo_name || repoName;
    setReviewActionBusy(true);
    try {
      const created = await api.addComment(targetOwner, targetRepo, selectedTicket.index_number, ticketNewComment.trim());
      setTicketComments((prev) => [...prev, created]);
      setTicketNewComment('');
    } catch (err: any) {
      setError(err?.message || 'Failed to post comment');
    } finally {
      setReviewActionBusy(false);
    }
  };

  const handleAssignSprint = async (iss: Issue, sprintIdStr: string) => {
    const sid = Number(sprintIdStr);
    const targetOwner = iss.repo_owner || (isOrgMode ? org : owner);
    const targetRepo = iss.repo_name || repoName;
    try {
      const updated = await api.updateIssueTicket(
        targetOwner,
        targetRepo,
        iss.index_number,
        sid > 0 ? { sprint_id: sid } : { clear_sprint: true }
      );
      setIssues((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
    } catch (err: any) {
      setError(err?.message || 'Failed to assign sprint');
    }
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tTitle.trim()) return;
    const targetOwner = isOrgMode ? org : owner;
    const targetRepo = isOrgMode ? (tRepoName || orgRepos[0]?.name || '') : repoName;
    if (!targetRepo) {
      setError('Please create a repository in this organization first.');
      return;
    }
    try {
      const created = await api.createIssue(targetOwner, targetRepo, {
        title: tTitle.trim(),
        content: tContent.trim(),
        issue_type: tType,
        priority: tPriority,
        story_points: Number(tPoints) || 0,
        sprint_id: Number(tSprintId) > 0 ? Number(tSprintId) : (activeSprint && activeSprint.status !== 'completed' ? activeSprint.id : undefined),
        due_date: tDueDate,
        reviewer: tReviewer || undefined,
      });
      setIssues((prev) => [created, ...prev]);
      setShowTicketModal(false);
      setTTitle('');
      setTContent('');
      setTReviewer('');
    } catch (err: any) {
      setError(err?.message || 'Failed to create ticket');
    }
  };

  useEffect(() => {
    if (!showTicketModal) return;
    const targetOwner = isOrgMode ? org : owner;
    const targetRepo = isOrgMode ? (tRepoName || orgRepos[0]?.name || '') : repoName;
    if (!targetOwner || !targetRepo) return;
    api.listRepoAssignees(targetOwner, targetRepo).then((list) => setEligibleReviewers(list || [])).catch(() => {});
  }, [showTicketModal, isOrgMode, org, owner, repoName, tRepoName, orgRepos]);

  const exportUrlBase = isOrgMode
    ? `/api/v1/orgs/${encodeURIComponent(org)}/sprints`
    : `/api/v1/repos/${owner}/${repoName}/sprints`;

  const handleExportToStudio = async () => {
    if (!report) return;
    setStudioNotice('');
    try {
      const res = await fetch(`${exportUrlBase}/${report.sprint.id}/report/export?format=md`, {
        credentials: 'include',
      });
      const md = await res.text();
      await api.createStudioItem({
        title: `${isOrgMode ? org : repoName}: ${report.sprint.name} Review`,
        kind: 'deck',
        folder: 'Sprint Reports',
        summary: `Completion ${report.completion_pct}% (${report.completed_points}/${report.total_points} pts)`,
        content: md,
        theme: 'emerald',
      });
      setStudioNotice('Sprint Review slide deck saved to Docs & Decks Studio!');
      setTimeout(() => setStudioNotice(''), 4000);
    } catch (err: any) {
      setError(err?.message || 'Failed to export to Studio');
    }
  };

  return (
    <div className={embedded ? '' : 'min-h-screen bg-gray-50 dark:bg-dark-bg'}>
      {!embedded && !isOrgMode && repoData && <RepoNav repo={repoData} activeTab="projects" />}

      <div className={embedded ? 'space-y-3' : 'max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 space-y-3'}>
        {/* Header Bar (full title only when standalone; compact toolbar when embedded) */}
        {!embedded && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-lg font-bold text-gray-900 dark:text-white flex items-center space-x-2">
                <Kanban className="w-5 h-5 text-emerald-500" />
                <span>{isOrgMode ? `${org} — Sprints & Project Board` : 'Sprints, Backlog & Delivery Reports'}</span>
              </h1>
            </div>
          </div>
        )}

        {/* Row 1: Tabs + Primary Actions */}
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2.5">
          <div className="flex overflow-x-auto max-w-full rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface p-1 text-xs font-semibold">
            {[
              { id: 'board', label: 'Sprint Board', icon: Kanban },
              { id: 'backlog', label: `Backlog (${backlogIssues.length})`, icon: ListTodo },
              { id: 'sprints', label: `Sprints (${sprints.length})`, icon: Layers },
              { id: 'timeline', label: 'Gantt / Timeline', icon: CalendarRange },
              { id: 'standup', label: 'Standup', icon: Users },
              { id: 'reports', label: 'Reports & Charts', icon: BarChart3 },
            ].map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  onClick={() => setTab(t.id as any)}
                  className={`inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg whitespace-nowrap shrink-0 transition-colors ${
                    tab === t.id
                      ? 'bg-emerald-600 text-white'
                      : 'text-gray-600 dark:text-dark-muted hover:text-gray-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>

          {canWrite && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => setShowSprintSettings(true)}
                className="inline-flex items-center space-x-1.5 px-2.5 py-1.5 rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface text-xs font-semibold text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-hover"
                title="Sprint Settings (duration & cadence)"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-gray-500" />
                <span className="hidden sm:inline">Settings</span>
              </button>
              <button
                onClick={() => {
                  setTSprintId(activeSprint && activeSprint.status !== 'completed' ? String(activeSprint.id) : '');
                  setShowTicketModal(true);
                }}
                className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface text-xs font-semibold text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-hover"
              >
                <Plus className="w-3.5 h-3.5 text-emerald-500" />
                <span>New Ticket</span>
              </button>
              <button
                onClick={() => {
                  const today = new Date().toISOString().slice(0, 10);
                  setModalCadence(sprintCadence);
                  setSprintStart(today);
                  setSprintEnd(computeEndDate(today, sprintCadence, sprintEnd));
                  setShowSprintModal(true);
                }}
                className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-sm"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Create Sprint</span>
              </button>
            </div>
          )}
        </div>

        {/* Row 2: Compact Sprint Selector, Repo Filter & Sprint Meta */}
        {(sprints.length > 0 || (isOrgMode && orgRepos.length > 0)) && (
          <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface px-3.5 py-2 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              {isOrgMode && orgRepos.length > 0 && (
                <div className="w-full sm:w-44">
                  <ThemedSelect
                    value={repoFilter}
                    onChange={setRepoFilter}
                    options={[
                      { value: 'ALL', label: 'All Repositories' },
                      ...orgRepos.map((rp) => ({ value: rp.name, label: rp.name })),
                    ]}
                  />
                </div>
              )}
              {sprints.length > 0 && (
                <div className="w-full sm:w-56">
                  <ThemedSelect
                    value={selectedSprintId ? String(selectedSprintId) : ''}
                    onChange={(v) => setSelectedSprintId(Number(v))}
                    options={sprints.map((s) => ({
                      value: String(s.id),
                      label: `${s.name} (${s.status})`,
                    }))}
                  />
                </div>
              )}
              {canWrite && activeSprint?.status === 'planning' && (
                <button
                  onClick={() => handleStartSprint(activeSprint)}
                  className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Start Sprint</span>
                </button>
              )}
              {canWrite && activeSprint?.status === 'active' && (
                <button
                  onClick={() => setShowCompleteModal(true)}
                  className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Complete Sprint</span>
                </button>
              )}
            </div>

            {activeSprint && (
              <div className="flex flex-wrap items-center gap-3 text-xs text-gray-500 dark:text-dark-muted">
                {activeSprint.goal && (
                  <span className="truncate max-w-xs text-gray-600 dark:text-dark-text" title={activeSprint.goal}>
                    {activeSprint.goal}
                  </span>
                )}
                <span className="inline-flex items-center space-x-1">
                  <Calendar className="w-3.5 h-3.5" />
                  <span>{activeSprint.start_date} → {activeSprint.end_date}</span>
                </span>
                <span className="font-semibold text-gray-800 dark:text-white">
                  {boardIssues.filter((i) => i.is_closed || i.status_column === 'done').length} / {boardIssues.length} tickets
                </span>
              </div>
            )}
          </div>
        )}

        {error && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs font-medium">
            {error}
          </div>
        )}
        {studioNotice && (
          <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 text-xs font-semibold flex items-center justify-between">
            <span>{studioNotice}</span>
            <a href="/studio" className="underline">Open Studio →</a>
          </div>
        )}

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-64 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface animate-pulse" />
            ))}
          </div>
        ) : (
          <>
            {/* TAB 1: SPRINT BOARD */}
            {tab === 'board' && (
              !activeSprint ? (
                <div className="rounded-2xl border border-dashed border-gray-300 dark:border-dark-border bg-white/50 dark:bg-dark-surface/50 p-12 text-center space-y-3">
                  <Layers className="w-10 h-10 mx-auto text-gray-300 dark:text-gray-600" />
                  <h3 className="text-sm font-bold text-gray-800 dark:text-white">No sprints created yet</h3>
                  <p className="text-xs text-gray-500 dark:text-dark-muted">
                    Create your first sprint and assign tickets from the Backlog to start tracking delivery.
                  </p>
                  {canWrite && (
                    <button
                      onClick={() => setShowSprintModal(true)}
                      className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Create First Sprint</span>
                    </button>
                  )}
                </div>
              ) : (() => {
                const filteredBoardIssues = boardIssues.filter((iss) => {
                  if (boardMyOnly && user) {
                    const isMine = iss.assignee_name === user.username || iss.reviewer_name === user.username;
                    if (!isMine) return false;
                  }
                  if (boardPriority !== 'ALL' && (iss.priority || 'medium') !== boardPriority) return false;
                  if (boardType !== 'ALL' && (iss.issue_type || 'task') !== boardType) return false;
                  const q = boardSearch.trim().toLowerCase();
                  if (q) {
                    const match =
                      iss.title.toLowerCase().includes(q) ||
                      `#${iss.index_number}`.includes(q) ||
                      (iss.assignee_name || '').toLowerCase().includes(q);
                    if (!match) return false;
                  }
                  return true;
                });

                const swimlaneGroups: { key: string; label: string; items: Issue[] }[] = (() => {
                  if (boardSwimlane === 'none') {
                    return [{ key: 'ALL', label: '', items: filteredBoardIssues }];
                  }
                  const map = new Map<string, Issue[]>();
                  for (const iss of filteredBoardIssues) {
                    const key =
                      boardSwimlane === 'assignee'
                        ? iss.assignee_name
                          ? `@${iss.assignee_name}`
                          : 'Unassigned'
                        : boardSwimlane === 'repo'
                        ? iss.repo_name || repoName || 'Repository'
                        : (iss.priority || 'medium').toUpperCase();
                    if (!map.has(key)) map.set(key, []);
                    map.get(key)!.push(iss);
                  }
                  return Array.from(map.entries()).map(([key, items]) => ({ key, label: key, items }));
                })();

                return (
                <div className="space-y-3">
                  {/* Agile Board Quick Filters & Swimlanes */}
                  <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface px-3.5 py-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
                      <div className="relative w-full sm:w-48">
                        <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={boardSearch}
                          onChange={(e) => setBoardSearch(e.target.value)}
                          placeholder="Filter board..."
                          className="w-full pl-8 pr-2.5 py-1 rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-xs text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        />
                      </div>
                      {user && (
                        <button
                          type="button"
                          onClick={() => setBoardMyOnly((v) => !v)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                            boardMyOnly
                              ? 'bg-emerald-600 border-emerald-600 text-white'
                              : 'border-gray-200 dark:border-dark-border text-gray-600 dark:text-dark-muted hover:bg-gray-50 dark:hover:bg-dark-hover'
                          }`}
                        >
                          My Tasks
                        </button>
                      )}
                      <div className="w-28">
                        <ThemedSelect
                          fullWidth
                          buttonClassName="py-1 text-[11px] rounded-lg"
                          value={boardPriority}
                          onChange={setBoardPriority}
                          options={[
                            { value: 'ALL', label: 'All Priority' },
                            { value: 'critical', label: 'Critical' },
                            { value: 'high', label: 'High' },
                            { value: 'medium', label: 'Medium' },
                            { value: 'low', label: 'Low' },
                          ]}
                        />
                      </div>
                      <div className="w-28">
                        <ThemedSelect
                          fullWidth
                          buttonClassName="py-1 text-[11px] rounded-lg"
                          value={boardType}
                          onChange={setBoardType}
                          options={[
                            { value: 'ALL', label: 'All Types' },
                            { value: 'story', label: 'Story' },
                            { value: 'task', label: 'Task' },
                            { value: 'bug', label: 'Bug' },
                            { value: 'epic', label: 'Epic' },
                            { value: 'support', label: 'Support' },
                          ]}
                        />
                      </div>
                    </div>

                    <div className="flex items-center space-x-2 shrink-0">
                      <span className="text-[11px] font-semibold text-gray-400">Swimlanes:</span>
                      <div className="w-36">
                        <ThemedSelect
                          fullWidth
                          buttonClassName="py-1 text-[11px] rounded-lg"
                          value={boardSwimlane}
                          onChange={(v) => setBoardSwimlane(v as any)}
                          options={[
                            { value: 'none', label: 'None' },
                            { value: 'assignee', label: 'By Assignee' },
                            { value: 'repo', label: 'By Repository' },
                            { value: 'priority', label: 'By Priority' },
                          ]}
                        />
                      </div>
                    </div>
                  </div>

                  {swimlaneGroups.map((lane) => (
                    <div key={lane.key} className="space-y-2">
                      {boardSwimlane !== 'none' && (
                        <div className="flex items-center justify-between px-2 py-1 rounded-lg bg-gray-100 dark:bg-dark-surface border border-gray-200 dark:border-dark-border text-xs font-bold text-gray-700 dark:text-dark-text">
                          <span>{lane.label}</span>
                          <span className="text-[11px] font-mono text-gray-400">{lane.items.length} tickets</span>
                        </div>
                      )}
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                    {COLUMNS.map((col) => {
                      const colTickets = lane.items.filter((iss) => {
                        const effective = iss.is_closed ? 'done' : (iss.status_column || 'todo');
                        return effective === col.id;
                      });
                      const colPoints = colTickets.reduce((sum, x) => sum + (x.story_points || 0), 0);
                      const isWipCol = col.id === 'in_progress' || col.id === 'in_review';
                      const wipExceeded = boardSwimlane === 'none' && isWipCol && wipLimit > 0 && colTickets.length > wipLimit;
                      return (
                        <div
                          key={col.id}
                          onDragOver={(e) => {
                            if (!canWrite || activeSprint.status === 'completed') return;
                            e.preventDefault();
                            setDragOverColumn(col.id);
                          }}
                          onDragLeave={() => setDragOverColumn((prev) => (prev === col.id ? null : prev))}
                          onDrop={(e) => {
                            e.preventDefault();
                            setDragOverColumn(null);
                            if (!canWrite || activeSprint.status === 'completed' || !draggedIssue) return;
                            const fromCol = draggedIssue.is_closed ? 'done' : (draggedIssue.status_column || 'todo');
                            if (fromCol === col.id) {
                              setDraggedIssue(null);
                              return;
                            }
                            if (col.id === 'done' && fromCol !== 'done' && !draggedIssue.review_approved) {
                              setError('Task cannot move to Done until reviewed and approved');
                              setDraggedIssue(null);
                              return;
                            }
                            handleMoveStatus(draggedIssue, col.id);
                            setDraggedIssue(null);
                          }}
                          className={`rounded-xl border p-3 space-y-3 min-h-[240px] transition-colors ${
                            dragOverColumn === col.id
                              ? 'border-emerald-500 bg-emerald-500/5 ring-2 ring-emerald-500/30'
                              : wipExceeded
                              ? 'border-rose-400/70 bg-rose-500/5 dark:bg-rose-950/10'
                              : 'border-gray-200 dark:border-dark-border bg-gray-100/60 dark:bg-dark-surface/60'
                          }`}
                        >
                          <div className="flex items-center justify-between px-1 gap-1">
                            <div className="flex items-center space-x-2 min-w-0">
                              <span className={`w-2 h-2 rounded-full ${col.dot}`} />
                              <span className="text-xs font-bold text-gray-800 dark:text-white uppercase tracking-wider truncate">
                                {col.label}
                              </span>
                              <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                wipExceeded
                                  ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                                  : 'bg-white dark:bg-dark-bg text-gray-500'
                              }`}>
                                {colTickets.length}{isWipCol && boardSwimlane === 'none' && wipLimit > 0 ? `/${wipLimit}` : ''}
                              </span>
                            </div>
                            <span className="text-[11px] font-mono text-gray-400 shrink-0">{colPoints} pts</span>
                          </div>

                          <div className="space-y-2.5">
                            {colTickets.map((iss) => {
                              const issOwner = iss.repo_owner || (isOrgMode ? org : owner);
                              const issRepo = iss.repo_name || repoName;
                              const isTaskLocked = activeSprint.status === 'completed' || col.id === 'done';
                              return (
                                <div
                                  key={iss.id}
                                  draggable={canWrite && !isTaskLocked}
                                  onDragStart={() => setDraggedIssue(iss)}
                                  onDragEnd={() => {
                                    setDraggedIssue(null);
                                    setDragOverColumn(null);
                                  }}
                                  className={`rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface p-3 space-y-2 shadow-2xs ${
                                    canWrite && !isTaskLocked ? 'cursor-grab active:cursor-grabbing' : ''
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-1">
                                    <div className="flex items-center space-x-1 min-w-0">
                                      <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase ${TYPE_BADGE[iss.issue_type || 'task'] || TYPE_BADGE.task}`}>
                                        {iss.issue_type || 'task'}
                                      </span>
                                      {isOrgMode && issRepo && (
                                        <span className="px-1.5 py-0.5 rounded bg-gray-100 dark:bg-dark-bg text-[10px] font-mono text-gray-600 dark:text-dark-muted truncate">
                                          {issRepo}
                                        </span>
                                      )}
                                    </div>
                                    <div className="flex items-center space-x-1.5 text-[11px] shrink-0">
                                      <Flag className={`w-3 h-3 ${PRIO_BADGE[iss.priority || 'medium']}`} />
                                      <span className="px-1.5 py-0.5 rounded bg-gray-100 dark:bg-dark-bg font-mono font-bold text-gray-700 dark:text-dark-text">
                                        {iss.story_points || 0}p
                                      </span>
                                    </div>
                                  </div>

                                  <a
                                    href={`/${issOwner}/${issRepo}/issues/${iss.index_number}`}
                                    className="block text-xs font-semibold text-gray-900 dark:text-white hover:text-emerald-600 dark:hover:text-emerald-400 leading-snug"
                                  >
                                    <span className="text-gray-400 font-mono mr-1">#{iss.index_number}</span>
                                    {iss.title}
                                  </a>

                                  <div className="flex items-center justify-between text-[11px] text-gray-400">
                                    <span>{iss.assignee_name ? `@${iss.assignee_name}` : 'Unassigned'}</span>
                                    {iss.due_date && <span className="font-mono">{iss.due_date}</span>}
                                  </div>

                                  {(col.id === 'in_progress' || col.id === 'in_review' || iss.reviewer_name) && (
                                    <div className="flex items-center justify-between gap-1 text-[10px]">
                                      <span className="inline-flex items-center space-x-1 text-gray-500 dark:text-dark-muted truncate">
                                        <ShieldCheck className="w-3 h-3 text-amber-500 shrink-0" />
                                        <span>{iss.reviewer_name ? `Rev: @${iss.reviewer_name}` : 'No reviewer'}</span>
                                      </span>
                                      {iss.review_approved ? (
                                        <span className="px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-bold shrink-0">
                                          Reviewed
                                        </span>
                                      ) : col.id === 'in_review' ? (
                                        <span className="px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 font-bold shrink-0">
                                          Needs Approval
                                        </span>
                                      ) : col.id === 'in_progress' && canWrite && !iss.reviewer_name ? (
                                        <button
                                          type="button"
                                          onClick={() => openTicketModal(iss)}
                                          className="text-amber-600 dark:text-amber-400 hover:underline font-semibold shrink-0"
                                        >
                                          + Reviewer
                                        </button>
                                      ) : null}
                                    </div>
                                  )}

                                  <div className="flex items-center justify-between pt-1">
                                    <button
                                      type="button"
                                      onClick={() => openTicketModal(iss)}
                                      className="inline-flex items-center space-x-1 text-[10px] font-semibold text-gray-500 hover:text-emerald-600 dark:text-dark-muted dark:hover:text-emerald-400"
                                    >
                                      <MessageSquare className="w-3 h-3" />
                                      <span>History &amp; Review ({iss.num_comments || 0})</span>
                                    </button>
                                    {canWrite &&
                                      !isTaskLocked &&
                                      col.id === 'in_review' &&
                                      !iss.review_approved &&
                                      user &&
                                      user.username !== iss.assignee_name &&
                                      (!iss.reviewer_name || user.username === iss.reviewer_name || user.username === iss.poster_name || user.is_admin) && (
                                        <button
                                          type="button"
                                          disabled={reviewActionBusy}
                                          onClick={() => handleReviewDecision(iss, 'approve')}
                                          className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-semibold"
                                        >
                                          ✓ Mark Reviewed
                                        </button>
                                      )}
                                  </div>

                                  {canWrite && (
                                    isTaskLocked ? (
                                      <div className="pt-1.5 border-t border-gray-100 dark:border-dark-border/60 flex items-center space-x-1 text-[10px] font-semibold text-gray-400 dark:text-dark-muted">
                                        <Lock className="w-2.5 h-2.5" />
                                        <span>{activeSprint.status === 'completed' ? 'Sprint closed (locked)' : 'Done (locked)'}</span>
                                      </div>
                                    ) : (
                                      <div className="pt-1.5 border-t border-gray-100 dark:border-dark-border/60 flex flex-wrap gap-1">
                                        {COLUMNS.filter((c) => c.id !== col.id).map((targetCol) => {
                                          const lockedDone = targetCol.id === 'done' && !iss.review_approved;
                                          return (
                                            <button
                                              key={targetCol.id}
                                              disabled={lockedDone}
                                              title={lockedDone ? 'Task requires review approval before moving to Done' : undefined}
                                              onClick={() => handleMoveStatus(iss, targetCol.id)}
                                              className={`inline-flex items-center space-x-1 px-2 py-0.5 rounded text-[10px] font-semibold transition-colors ${
                                                lockedDone
                                                  ? 'bg-gray-100 dark:bg-dark-bg/50 text-gray-400 dark:text-dark-muted/50 cursor-not-allowed'
                                                  : 'bg-gray-100 dark:bg-dark-bg hover:bg-emerald-500/10 hover:text-emerald-600 text-gray-600 dark:text-dark-muted'
                                              }`}
                                            >
                                              {lockedDone && <Lock className="w-2.5 h-2.5" />}
                                              <span>→ {targetCol.label}</span>
                                            </button>
                                          );
                                        })}
                                        {col.id === 'in_review' && (
                                          <button
                                            onClick={() => handleMoveToBacklog(iss)}
                                            className="px-2 py-0.5 rounded bg-gray-100 dark:bg-dark-bg hover:bg-amber-500/10 hover:text-amber-600 text-[10px] font-semibold text-gray-600 dark:text-dark-muted transition-colors"
                                          >
                                            → Backlog
                                          </button>
                                        )}
                                      </div>
                                    )
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                    </div>
                  ))}
                </div>
                );
              })()
            )}

            {/* TAB 2: BACKLOG & PLANNING */}
            {tab === 'backlog' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Left: Draggable Unscheduled Backlog */}
                <div
                  onDragOver={(e) => {
                    if (!canWrite) return;
                    e.preventDefault();
                    setDragOverBacklog(true);
                  }}
                  onDragLeave={() => setDragOverBacklog(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOverBacklog(false);
                    if (canWrite && draggedIssue && draggedIssue.sprint_id) {
                      handleMoveToBacklog(draggedIssue);
                    }
                    setDraggedIssue(null);
                  }}
                  className={`lg:col-span-7 rounded-xl border bg-white dark:bg-dark-surface overflow-hidden transition-colors ${
                    dragOverBacklog ? 'border-amber-500 ring-2 ring-amber-500/30' : 'border-gray-200 dark:border-dark-border'
                  }`}
                >
                  <div className="px-4 py-3 bg-gray-50 dark:bg-dark-bg/50 border-b border-gray-200 dark:border-dark-border flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-gray-600 dark:text-dark-muted">
                      Unscheduled Backlog ({backlogIssues.length} tickets)
                    </span>
                    <div className="relative w-full sm:w-56">
                      <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={backlogSearch}
                        onChange={(e) => setBacklogSearch(e.target.value)}
                        placeholder="Filter backlog..."
                        className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface text-xs text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                  </div>
                  {backlogIssues.length === 0 ? (
                    <div className="p-8 text-center text-xs text-gray-400">
                      All open tickets are assigned to a sprint.
                    </div>
                  ) : (() => {
                    const filteredBacklog = backlogIssues.filter((iss) => {
                      const q = backlogSearch.trim().toLowerCase();
                      if (!q) return true;
                      return iss.title.toLowerCase().includes(q) || `#${iss.index_number}`.includes(q);
                    });
                    const pageSize = 15;
                    const totalPages = Math.max(1, Math.ceil(filteredBacklog.length / pageSize));
                    const safePage = Math.min(backlogPage, totalPages);
                    const pageItems = filteredBacklog.slice((safePage - 1) * pageSize, safePage * pageSize);
                    const openSprints = sprints.filter((s) => s.status !== 'completed');
                    return (
                      <>
                        <div className="divide-y divide-gray-100 dark:divide-dark-border">
                          {pageItems.map((iss) => {
                            const issOwner = iss.repo_owner || (isOrgMode ? org : owner);
                            const issRepo = iss.repo_name || repoName;
                            return (
                              <div
                                key={iss.id}
                                draggable={canWrite}
                                onDragStart={() => setDraggedIssue(iss)}
                                onDragEnd={() => {
                                  setDraggedIssue(null);
                                  setDragOverSprintId(null);
                                  setDragOverBacklog(false);
                                }}
                                className={`px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 hover:bg-gray-50/70 dark:hover:bg-dark-hover/40 transition-colors ${
                                  canWrite ? 'cursor-grab active:cursor-grabbing' : ''
                                }`}
                              >
                                <div className="flex items-center space-x-2 min-w-0 flex-1">
                                  {canWrite && <GripVertical className="w-3.5 h-3.5 text-gray-300 dark:text-gray-600 shrink-0 hidden sm:block" />}
                                  <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase shrink-0 ${TYPE_BADGE[iss.issue_type || 'task'] || TYPE_BADGE.task}`}>
                                    {iss.issue_type || 'task'}
                                  </span>
                                  {isOrgMode && issRepo && (
                                    <span className="px-1.5 py-0.5 rounded bg-gray-100 dark:bg-dark-bg text-[10px] font-mono text-gray-600 dark:text-dark-muted shrink-0">
                                      {issRepo}
                                    </span>
                                  )}
                                  <a
                                    href={`/${issOwner}/${issRepo}/issues/${iss.index_number}`}
                                    className="text-xs font-semibold text-gray-900 dark:text-white hover:text-emerald-600 truncate"
                                    title={iss.title}
                                  >
                                    <span className="font-mono text-gray-400 mr-1">#{iss.index_number}</span>
                                    {iss.title}
                                  </a>
                                </div>

                                <div className="flex items-center justify-end space-x-2 shrink-0">
                                  <span className="px-1.5 py-0.5 rounded bg-gray-100 dark:bg-dark-bg text-[10px] font-mono font-bold text-gray-600 dark:text-dark-muted">
                                    {iss.story_points || 0}p
                                  </span>
                                  {canWrite && openSprints.length === 1 && (
                                    <button
                                      type="button"
                                      onClick={() => handleAssignSprint(iss, String(openSprints[0].id))}
                                      className="px-2.5 py-1 rounded-lg bg-emerald-500/10 hover:bg-emerald-600 text-emerald-700 dark:text-emerald-400 hover:text-white text-[11px] font-semibold transition-colors"
                                    >
                                      + {openSprints[0].name}
                                    </button>
                                  )}
                                  {canWrite && openSprints.length > 1 && (
                                    <div className="w-36">
                                      <ThemedSelect
                                        fullWidth
                                        buttonClassName="py-1 text-[11px] rounded-lg"
                                        value=""
                                        onChange={(v) => handleAssignSprint(iss, v)}
                                        options={[
                                          { value: '', label: '+ Sprint...' },
                                          ...openSprints.map((s) => ({ value: String(s.id), label: s.name })),
                                        ]}
                                      />
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                        {totalPages > 1 && (
                          <div className="px-4 py-2.5 bg-gray-50 dark:bg-dark-bg/50 border-t border-gray-200 dark:border-dark-border flex items-center justify-between text-xs text-gray-500">
                            <span>
                              Showing {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, filteredBacklog.length)} of {filteredBacklog.length}
                            </span>
                            <div className="flex items-center space-x-1.5">
                              <button
                                type="button"
                                disabled={safePage <= 1}
                                onClick={() => setBacklogPage(safePage - 1)}
                                className="px-2.5 py-1 rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface disabled:opacity-40 text-[11px] font-semibold"
                              >
                                Prev
                              </button>
                              <span className="px-2 text-[11px] font-mono">{safePage}/{totalPages}</span>
                              <button
                                type="button"
                                disabled={safePage >= totalPages}
                                onClick={() => setBacklogPage(safePage + 1)}
                                className="px-2.5 py-1 rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface disabled:opacity-40 text-[11px] font-semibold"
                              >
                                Next
                              </button>
                            </div>
                          </div>
                        )}
                      </>
                    );
                  })()}
                </div>

                {/* Right: Sprint Drop Zones (Active & Future Sprints only) */}
                <div className="lg:col-span-5 space-y-3">
                  <div className="px-1 flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-gray-600 dark:text-dark-muted">
                      Drag Tickets into Open Sprints
                    </span>
                    <span className="text-[11px] text-gray-400">
                      {sprints.filter((s) => s.status !== 'completed').length} open
                    </span>
                  </div>

                  {sprints.filter((s) => s.status !== 'completed').length === 0 ? (
                    <div className="rounded-xl border border-dashed border-gray-300 dark:border-dark-border p-6 text-center text-xs text-gray-400 space-y-2">
                      <p>No active or future sprints available.</p>
                      {canWrite && (
                        <button
                          onClick={() => setShowSprintModal(true)}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold text-xs"
                        >
                          + Create Sprint
                        </button>
                      )}
                    </div>
                  ) : (
                    sprints
                      .filter((s) => s.status !== 'completed')
                      .map((s) => {
                        const sIssues = visibleIssues.filter((i) => i.sprint_id === s.id);
                        const sPoints = sIssues.reduce((sum, x) => sum + (x.story_points || 0), 0);
                        const isOver = dragOverSprintId === s.id;
                        return (
                          <div
                            key={s.id}
                            onDragOver={(e) => {
                              if (!canWrite) return;
                              e.preventDefault();
                              setDragOverSprintId(s.id);
                            }}
                            onDragLeave={() => setDragOverSprintId((prev) => (prev === s.id ? null : prev))}
                            onDrop={(e) => {
                              e.preventDefault();
                              setDragOverSprintId(null);
                              if (canWrite && draggedIssue && draggedIssue.sprint_id !== s.id) {
                                handleAssignSprint(draggedIssue, String(s.id));
                              }
                              setDraggedIssue(null);
                            }}
                            className={`rounded-xl border p-4 space-y-2 transition-all ${
                              isOver
                                ? 'border-emerald-500 bg-emerald-500/10 ring-2 ring-emerald-500/30'
                                : 'border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center space-x-2 min-w-0">
                                <span className="text-xs font-bold text-gray-900 dark:text-white truncate">{s.name}</span>
                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                  s.status === 'active'
                                    ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                                    : 'bg-sky-500/10 text-sky-600 dark:text-sky-400'
                                }`}>
                                  {s.status === 'planning' ? 'future' : s.status}
                                </span>
                              </div>
                              <button
                                onClick={() => {
                                  setSelectedSprintId(s.id);
                                  setTab('board');
                                }}
                                className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline shrink-0"
                              >
                                Open Board →
                              </button>
                            </div>
                            <div className="flex items-center justify-between text-[11px] text-gray-500 dark:text-dark-muted">
                              <span>{s.start_date} → {s.end_date}</span>
                              <span className="font-mono font-semibold">{sIssues.length} tickets · {sPoints} pts</span>
                            </div>
                          </div>
                        );
                      })
                  )}

                  {sprints.some((s) => s.status === 'completed') && (
                    <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg/40 p-3 text-[11px] text-gray-500 dark:text-dark-muted flex items-center justify-between">
                      <span>{sprints.filter((s) => s.status === 'completed').length} closed sprint(s) — locked from backlog assignment</span>
                      <button onClick={() => setTab('sprints')} className="text-emerald-600 dark:text-emerald-400 font-semibold hover:underline">
                        View All
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB 2.5: SPRINTS OVERVIEW (ACTIVE, FUTURE & CLOSED) */}
            {tab === 'sprints' && (
              <div className="space-y-6">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
                  {[
                    { label: 'Total Sprints', value: sprints.length, tone: 'text-gray-900 dark:text-white' },
                    { label: 'Active Sprints', value: sprints.filter((s) => s.status === 'active').length, tone: 'text-emerald-600 dark:text-emerald-400' },
                    { label: 'Future Sprints', value: sprints.filter((s) => s.status === 'planning').length, tone: 'text-sky-600 dark:text-sky-400' },
                    { label: 'Closed Sprints', value: sprints.filter((s) => s.status === 'completed').length, tone: 'text-gray-500 dark:text-dark-muted' },
                  ].map((stat) => (
                    <div key={stat.label} className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface p-4">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-gray-400">{stat.label}</div>
                      <div className={`text-2xl font-extrabold mt-1 ${stat.tone}`}>{stat.value}</div>
                    </div>
                  ))}
                </div>

                {[
                  { title: 'Active Sprints', status: 'active', empty: 'No active sprint running right now.' },
                  { title: 'Future / Planning Sprints', status: 'planning', empty: 'No future sprints scheduled yet.' },
                  { title: 'Closed / Completed Sprints', status: 'completed', empty: 'No closed sprints yet.' },
                ].map((group) => {
                  const list = sprints.filter((s) => s.status === group.status);
                  return (
                    <div key={group.status} className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface overflow-hidden">
                      <div className="px-4 py-3 bg-gray-50 dark:bg-dark-bg/50 border-b border-gray-200 dark:border-dark-border flex items-center justify-between">
                        <span className="text-xs font-bold uppercase tracking-wider text-gray-700 dark:text-dark-text">
                          {group.title} ({list.length})
                        </span>
                      </div>
                      {list.length === 0 ? (
                        <div className="p-6 text-center text-xs text-gray-400">{group.empty}</div>
                      ) : (
                        <div className="divide-y divide-gray-100 dark:divide-dark-border">
                          {list.map((s) => {
                            const sIssues = visibleIssues.filter((i) => i.sprint_id === s.id);
                            const doneCount = sIssues.filter((i) => i.is_closed || i.status_column === 'done').length;
                            return (
                              <div key={s.id} className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                                <div className="space-y-1 min-w-0">
                                  <div className="flex items-center space-x-2">
                                    <span className="text-sm font-bold text-gray-900 dark:text-white truncate">{s.name}</span>
                                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                      s.status === 'active'
                                        ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                                        : s.status === 'completed'
                                        ? 'bg-gray-200/70 dark:bg-dark-bg text-gray-600 dark:text-dark-muted'
                                        : 'bg-sky-500/10 text-sky-600 dark:text-sky-400'
                                    }`}>
                                      {s.status === 'completed' ? 'Closed' : s.status === 'planning' ? 'Future' : 'Active'}
                                    </span>
                                  </div>
                                  {s.goal && <p className="text-xs text-gray-500 dark:text-dark-muted">{s.goal}</p>}
                                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-gray-400">
                                    <span className="inline-flex items-center space-x-1">
                                      <Calendar className="w-3 h-3" />
                                      <span>{s.start_date} → {s.end_date}</span>
                                    </span>
                                    <span>{doneCount}/{sIssues.length} tickets done</span>
                                  </div>
                                </div>
                                <div className="flex flex-wrap items-center gap-2 shrink-0">
                                  {canWrite && s.status === 'planning' && (
                                    <button
                                      onClick={() => handleStartSprint(s)}
                                      className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold"
                                    >
                                      <Play className="w-3 h-3" />
                                      <span>Start Sprint</span>
                                    </button>
                                  )}
                                  {s.status !== 'completed' ? (
                                    <button
                                      onClick={() => {
                                        setSelectedSprintId(s.id);
                                        setTab('board');
                                      }}
                                      className="px-3 py-1.5 rounded-lg border border-gray-200 dark:border-dark-border hover:bg-gray-50 dark:hover:bg-dark-hover text-xs font-semibold text-gray-700 dark:text-dark-text"
                                    >
                                      Open Board
                                    </button>
                                  ) : (
                                    <button
                                      onClick={() => {
                                        setSelectedSprintId(s.id);
                                        setTab('reports');
                                      }}
                                      className="px-3 py-1.5 rounded-lg border border-gray-200 dark:border-dark-border hover:bg-gray-50 dark:hover:bg-dark-hover text-xs font-semibold text-gray-700 dark:text-dark-text"
                                    >
                                      View Report
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* TAB 2.7: GANTT / TIMELINE */}
            {tab === 'timeline' && (() => {
              const targetSprints = ganttScope === 'sprint' && activeSprint ? [activeSprint] : sprints;
              const targetIssues = ganttScope === 'sprint' && activeSprint ? boardIssues : visibleIssues;
              const todayStr = new Date().toISOString().slice(0, 10);
              const parseMs = (iso?: string) => {
                if (!iso) return null;
                const d = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
                return Number.isNaN(d.getTime()) ? null : d.getTime();
              };

              let minMs = parseMs(todayStr)! - 7 * 86400000;
              let maxMs = parseMs(todayStr)! + 21 * 86400000;
              const allPoints: number[] = [];
              for (const s of targetSprints) {
                const a = parseMs(s.start_date);
                const b = parseMs(s.end_date);
                if (a) allPoints.push(a);
                if (b) allPoints.push(b);
              }
              for (const iss of targetIssues) {
                const a = parseMs(iss.created_at);
                const b = parseMs(iss.due_date);
                if (a) allPoints.push(a);
                if (b) allPoints.push(b);
              }
              if (allPoints.length > 0) {
                minMs = Math.min(...allPoints) - 2 * 86400000;
                maxMs = Math.max(...allPoints) + 2 * 86400000;
              }
              const totalSpanMs = Math.max(7 * 86400000, maxMs - minMs);
              const todayMs = parseMs(todayStr)!;
              const todayPct = Math.max(0, Math.min(100, ((todayMs - minMs) / totalSpanMs) * 100));

              const ticks: { label: string; pct: number }[] = [];
              const tickCount = 6;
              for (let i = 0; i <= tickCount; i++) {
                const ms = minMs + (totalSpanMs * i) / tickCount;
                const d = new Date(ms);
                ticks.push({
                  label: d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
                  pct: (i / tickCount) * 100,
                });
              }

              const barPos = (startMs: number, endMs: number) => {
                const s = Math.max(minMs, Math.min(maxMs, startMs));
                const e = Math.max(s + 86400000, Math.min(maxMs, endMs));
                const left = ((s - minMs) / totalSpanMs) * 100;
                const width = Math.max(2.5, ((e - s) / totalSpanMs) * 100);
                return { left: `${left}%`, width: `${Math.min(100 - left, width)}%` };
              };

              const colBarCls: Record<string, string> = {
                todo: 'bg-slate-400',
                in_progress: 'bg-sky-500',
                in_review: 'bg-amber-500',
                done: 'bg-emerald-500',
              };

              return (
                <div className="space-y-4">
                  <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center space-x-2">
                      <CalendarRange className="w-4 h-4 text-emerald-500" />
                      <span className="text-xs font-bold text-gray-800 dark:text-white">Sprint &amp; Delivery Gantt Chart</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <div className="inline-flex rounded-lg border border-gray-200 dark:border-dark-border p-0.5 bg-gray-50 dark:bg-dark-bg">
                        <button
                          type="button"
                          onClick={() => setGanttScope('all')}
                          className={`px-2.5 py-1 rounded-md font-semibold ${ganttScope === 'all' ? 'bg-emerald-600 text-white' : 'text-gray-600 dark:text-dark-muted'}`}
                        >
                          All Sprints
                        </button>
                        <button
                          type="button"
                          onClick={() => setGanttScope('sprint')}
                          className={`px-2.5 py-1 rounded-md font-semibold ${ganttScope === 'sprint' ? 'bg-emerald-600 text-white' : 'text-gray-600 dark:text-dark-muted'}`}
                        >
                          Selected Sprint
                        </button>
                      </div>
                      <div className="hidden sm:flex items-center space-x-3 pl-2 text-gray-500 dark:text-dark-muted">
                        <span className="inline-flex items-center space-x-1"><span className="w-2 h-2 rounded-full bg-slate-400" /><span>To Do</span></span>
                        <span className="inline-flex items-center space-x-1"><span className="w-2 h-2 rounded-full bg-sky-500" /><span>In Progress</span></span>
                        <span className="inline-flex items-center space-x-1"><span className="w-2 h-2 rounded-full bg-amber-500" /><span>In Review</span></span>
                        <span className="inline-flex items-center space-x-1"><span className="w-2 h-2 rounded-full bg-emerald-500" /><span>Done</span></span>
                      </div>
                    </div>
                  </div>

                  {targetSprints.length === 0 && targetIssues.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-gray-300 dark:border-dark-border p-10 text-center text-xs text-gray-400">
                      Create a sprint or ticket with dates to visualize the Gantt timeline.
                    </div>
                  ) : (
                    <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface overflow-x-auto">
                      <div className="min-w-[760px]">
                        {/* Timeline Date Axis */}
                        <div className="grid grid-cols-12 border-b border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg/50 text-[10px] font-bold text-gray-500 uppercase tracking-wider">
                          <div className="col-span-4 px-4 py-2.5 border-r border-gray-200 dark:border-dark-border">
                            Sprint / Ticket
                          </div>
                          <div className="col-span-8 relative px-3 py-2.5">
                            <div className="relative h-4">
                              {ticks.map((tk, idx) => (
                                <span
                                  key={idx}
                                  style={{ left: `${tk.pct}%` }}
                                  className="absolute -translate-x-1/2 whitespace-nowrap text-[10px]"
                                >
                                  {tk.label}
                                </span>
                              ))}
                            </div>
                          </div>
                        </div>

                        <div className="divide-y divide-gray-100 dark:divide-dark-border">
                          {targetSprints.map((s) => {
                            const sStart = parseMs(s.start_date) ?? minMs;
                            const sEnd = parseMs(s.end_date) ?? sStart + 14 * 86400000;
                            const sIssues = targetIssues.filter((i) => i.sprint_id === s.id);
                            const doneCnt = sIssues.filter((i) => i.is_closed || i.status_column === 'done').length;
                            const pct = sIssues.length > 0 ? Math.round((doneCnt / sIssues.length) * 100) : 0;
                            const pos = barPos(sStart, sEnd);
                            return (
                              <React.Fragment key={s.id}>
                                <div className="grid grid-cols-12 items-center bg-gray-50/70 dark:bg-dark-bg/30">
                                  <div className="col-span-4 px-4 py-2.5 border-r border-gray-100 dark:border-dark-border min-w-0">
                                    <div className="flex items-center space-x-2">
                                      <span className="text-xs font-bold text-gray-900 dark:text-white truncate">{s.name}</span>
                                      <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                                        s.status === 'active'
                                          ? 'bg-emerald-500/15 text-emerald-600'
                                          : s.status === 'completed'
                                          ? 'bg-gray-200 dark:bg-dark-bg text-gray-500'
                                          : 'bg-sky-500/15 text-sky-600'
                                      }`}>
                                        {s.status === 'completed' ? 'Closed' : s.status === 'planning' ? 'Future' : 'Active'}
                                      </span>
                                    </div>
                                    <div className="text-[10px] text-gray-400 mt-0.5">
                                      {s.start_date} → {s.end_date} · {doneCnt}/{sIssues.length} done ({pct}%)
                                    </div>
                                  </div>
                                  <div className="col-span-8 relative px-3 py-3">
                                    {todayPct > 0 && todayPct < 100 && (
                                      <div style={{ left: `${todayPct}%` }} className="absolute top-0 bottom-0 w-px bg-rose-400/60 z-0" />
                                    )}
                                    <div className="relative h-5">
                                      <div
                                        style={pos}
                                        className="absolute top-0.5 h-4 rounded-md bg-emerald-500/20 border border-emerald-500/40 overflow-hidden"
                                        title={`${s.name}: ${s.start_date} → ${s.end_date} (${pct}%)`}
                                      >
                                        <div style={{ width: `${pct}%` }} className="h-full bg-emerald-500/70" />
                                      </div>
                                    </div>
                                  </div>
                                </div>

                                {sIssues.slice(0, 25).map((iss) => {
                                  const effectiveCol = iss.is_closed ? 'done' : (iss.status_column || 'todo');
                                  const iStart = parseMs(iss.created_at) ? Math.max(sStart, parseMs(iss.created_at)!) : sStart;
                                  const iEnd = parseMs(iss.due_date) ?? sEnd;
                                  const isOverdue = Boolean(iss.due_date && iss.due_date < todayStr && effectiveCol !== 'done');
                                  const iPos = barPos(Math.min(iStart, iEnd), Math.max(iStart, iEnd));
                                  return (
                                    <div
                                      key={iss.id}
                                      onClick={() => openTicketModal(iss)}
                                      className="grid grid-cols-12 items-center hover:bg-gray-50 dark:hover:bg-dark-hover/40 cursor-pointer"
                                    >
                                      <div className="col-span-4 pl-7 pr-3 py-2 border-r border-gray-100 dark:border-dark-border min-w-0 flex items-center justify-between gap-2">
                                        <span className="text-xs text-gray-800 dark:text-dark-text truncate">
                                          <span className="font-mono text-gray-400 mr-1">#{iss.index_number}</span>
                                          {iss.title}
                                        </span>
                                        {isOverdue && (
                                          <span className="px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-600 text-[9px] font-bold shrink-0">
                                            Overdue
                                          </span>
                                        )}
                                      </div>
                                      <div className="col-span-8 relative px-3 py-2">
                                        {todayPct > 0 && todayPct < 100 && (
                                          <div style={{ left: `${todayPct}%` }} className="absolute top-0 bottom-0 w-px bg-rose-400/40 z-0" />
                                        )}
                                        <div className="relative h-4">
                                          <div
                                            style={iPos}
                                            className={`absolute top-0.5 h-3 rounded-full ${colBarCls[effectiveCol] || 'bg-slate-400'} ${isOverdue ? 'ring-2 ring-rose-500/60' : ''}`}
                                            title={`#${iss.index_number} ${iss.title} (${effectiveCol})${iss.assignee_name ? ` · @${iss.assignee_name}` : ''}`}
                                          />
                                        </div>
                                      </div>
                                    </div>
                                  );
                                })}
                              </React.Fragment>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* TAB 3: REPORTS & ANALYTICS */}
            {tab === 'reports' && (
              reportLoading ? (
                <div className="h-64 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface animate-pulse" />
              ) : !report ? (
                <div className="rounded-xl border border-dashed border-gray-300 dark:border-dark-border p-12 text-center text-xs text-gray-400">
                  Select or create a sprint to view burndown, velocity, and delivery reports.
                </div>
              ) : (
                <div className="space-y-6">
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface p-4">
                    <div>
                      <h2 className="text-sm font-bold text-gray-900 dark:text-white">
                        {report.sprint.name} — Executive Delivery Report
                      </h2>
                      <p className="text-xs text-gray-500 dark:text-dark-muted">
                        {report.sprint.start_date} to {report.sprint.end_date} • Status: {report.sprint.status}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={`${exportUrlBase}/${report.sprint.id}/report/export?format=csv`}
                        className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border border-gray-200 dark:border-dark-border text-xs font-semibold text-gray-700 dark:text-dark-text hover:bg-gray-50"
                      >
                        <Download className="w-3.5 h-3.5 text-emerald-500" />
                        <span>Export CSV</span>
                      </a>
                      <a
                        href={`${exportUrlBase}/${report.sprint.id}/report/export?format=md`}
                        className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border border-gray-200 dark:border-dark-border text-xs font-semibold text-gray-700 dark:text-dark-text hover:bg-gray-50"
                      >
                        <Download className="w-3.5 h-3.5 text-sky-500" />
                        <span>Export Markdown</span>
                      </a>
                      <button
                        onClick={handleExportToStudio}
                        className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Create Studio Slide Deck</span>
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface p-4">
                      <div className="text-xs text-gray-500 dark:text-dark-muted">Sprint Completion</div>
                      <div className="text-2xl font-bold text-emerald-500 mt-1">{report.completion_pct}%</div>
                      <div className="text-[11px] text-gray-400 mt-1">{report.completed_issues} of {report.total_issues} tickets</div>
                    </div>
                    <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface p-4">
                      <div className="text-xs text-gray-500 dark:text-dark-muted">Story Points Burned</div>
                      <div className="text-2xl font-bold text-gray-900 dark:text-white mt-1">
                        {report.completed_points} <span className="text-sm font-normal text-gray-400">/ {report.total_points}</span>
                      </div>
                      <div className="text-[11px] text-gray-400 mt-1">Committed vs delivered</div>
                    </div>
                    <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface p-4">
                      <div className="text-xs text-gray-500 dark:text-dark-muted flex items-center space-x-1">
                        <Clock className="w-3.5 h-3.5" />
                        <span>Avg Cycle Time</span>
                      </div>
                      <div className="text-2xl font-bold text-sky-500 mt-1">{report.avg_cycle_time_hrs}h</div>
                      <div className="text-[11px] text-gray-400 mt-1">Created → Closed</div>
                    </div>
                    <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface p-4">
                      <div className="text-xs text-gray-500 dark:text-dark-muted flex items-center space-x-1">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        <span>Overdue Open</span>
                      </div>
                      <div className={`text-2xl font-bold mt-1 ${report.overdue_count > 0 ? 'text-rose-500' : 'text-emerald-500'}`}>
                        {report.overdue_count}
                      </div>
                      <div className="text-[11px] text-gray-400 mt-1">Past due date</div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-gray-600 dark:text-dark-muted">
                          Sprint Burndown (Story Points)
                        </h3>
                        <div className="flex items-center space-x-3 text-[11px]">
                          <span className="inline-flex items-center space-x-1 text-gray-400">
                            <span className="w-3 h-0.5 bg-gray-400 inline-block" />
                            <span>Ideal</span>
                          </span>
                          <span className="inline-flex items-center space-x-1 text-emerald-500 font-semibold">
                            <span className="w-3 h-0.5 bg-emerald-500 inline-block" />
                            <span>Remaining</span>
                          </span>
                        </div>
                      </div>
                      {(() => {
                        const pts = report.burndown || [];
                        const maxY = Math.max(1, report.total_points);
                        const W = 500;
                        const H = 180;
                        const pad = 20;
                        const xFor = (i: number) => pad + (pts.length > 1 ? (i / (pts.length - 1)) * (W - pad * 2) : 0);
                        const yFor = (val: number) => H - pad - (val / maxY) * (H - pad * 2);
                        const idealPath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${xFor(i)},${yFor(p.ideal_points)}`).join(' ');
                        const remPath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${xFor(i)},${yFor(p.remaining_points)}`).join(' ');
                        return (
                          <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-44">
                            <line x1={pad} y1={H - pad} x2={W - pad} y2={H - pad} stroke="currentColor" className="text-gray-200 dark:text-dark-border" />
                            <line x1={pad} y1={pad} x2={pad} y2={H - pad} stroke="currentColor" className="text-gray-200 dark:text-dark-border" />
                            {pts.length > 0 && (
                              <>
                                <path d={idealPath} fill="none" stroke="#9ca3af" strokeWidth="2" strokeDasharray="5 4" />
                                <path d={remPath} fill="none" stroke="#10b981" strokeWidth="2.5" />
                              </>
                            )}
                          </svg>
                        );
                      })()}
                    </div>

                    <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-gray-600 dark:text-dark-muted">
                          Team Velocity Across Sprints
                        </h3>
                        <div className="flex items-center space-x-3 text-[11px]">
                          <span className="inline-flex items-center space-x-1 text-gray-400">
                            <span className="w-2.5 h-2.5 rounded-xs bg-slate-400/50 inline-block" />
                            <span>Committed</span>
                          </span>
                          <span className="inline-flex items-center space-x-1 text-emerald-500 font-semibold">
                            <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500 inline-block" />
                            <span>Completed</span>
                          </span>
                        </div>
                      </div>
                      <div className="space-y-2.5 pt-1">
                        {report.velocity.map((v) => {
                          const maxV = Math.max(1, ...report.velocity.map((x) => x.committed_points));
                          const commPct = Math.round((v.committed_points / maxV) * 100);
                          const compPct = Math.round((v.completed_points / maxV) * 100);
                          return (
                            <div key={v.sprint_id} className="space-y-1 text-xs">
                              <div className="flex justify-between">
                                <span className="font-semibold text-gray-800 dark:text-dark-text truncate">{v.name}</span>
                                <span className="font-mono text-gray-500">{v.completed_points} / {v.committed_points} pts</span>
                              </div>
                              <div className="h-3 rounded-full bg-gray-100 dark:bg-dark-bg overflow-hidden relative">
                                <div className="h-full bg-slate-400/40 rounded-full" style={{ width: `${commPct}%` }} />
                                <div className="h-full bg-emerald-500 rounded-full absolute inset-y-0 left-0" style={{ width: `${compPct}%` }} />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface p-4 space-y-2">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500">By Ticket Type</h3>
                      {Object.entries(report.by_type).map(([k, v]) => (
                        <div key={k} className="flex items-center justify-between text-xs py-1 border-b border-gray-100 dark:border-dark-border/50 last:border-0">
                          <span className="capitalize font-medium text-gray-700 dark:text-dark-text">{k}</span>
                          <span className="font-mono font-bold text-gray-900 dark:text-white">{v}</span>
                        </div>
                      ))}
                    </div>
                    <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface p-4 space-y-2">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500">By Priority</h3>
                      {Object.entries(report.by_priority).map(([k, v]) => (
                        <div key={k} className="flex items-center justify-between text-xs py-1 border-b border-gray-100 dark:border-dark-border/50 last:border-0">
                          <span className="capitalize font-medium text-gray-700 dark:text-dark-text">{k}</span>
                          <span className="font-mono font-bold text-gray-900 dark:text-white">{v}</span>
                        </div>
                      ))}
                    </div>
                    <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface p-4 space-y-2">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500">Assignee Workload</h3>
                      {report.by_assignee.map((a) => (
                        <div key={a.username} className="flex items-center justify-between text-xs py-1 border-b border-gray-100 dark:border-dark-border/50 last:border-0">
                          <span className="font-medium text-gray-700 dark:text-dark-text">@{a.username}</span>
                          <span className="font-mono text-gray-500">
                            {a.completed_issues}/{a.total_issues} ({a.completed_points}/{a.total_points}p)
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )
            )}

            {/* TAB 4: STANDUP */}
            {tab === 'standup' && (
              reportLoading ? (
                <div className="h-64 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface animate-pulse" />
              ) : !report ? (
                <div className="rounded-xl border border-dashed border-gray-300 dark:border-dark-border p-12 text-center text-xs text-gray-400">
                  Select or create a sprint to view the daily standup report.
                </div>
              ) : (
                <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface overflow-hidden">
                  <div className="px-4 py-3 bg-gray-50 dark:bg-dark-bg/50 border-b border-gray-200 dark:border-dark-border flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-xs font-bold uppercase tracking-wider text-gray-700 dark:text-dark-text">
                        {report.sprint.name} — Daily Standup Report
                      </h3>
                      <p className="text-[11px] text-gray-500 dark:text-dark-muted">
                        Users who updated sprint tasks on {report.daily_call_date || callReportDate}
                      </p>
                    </div>
                    <div className="flex items-center space-x-2">
                      <span className="text-[11px] font-semibold text-gray-500">Date:</span>
                      <input
                        type="date"
                        value={callReportDate}
                        onChange={(e) => setCallReportDate(e.target.value)}
                        className="px-2.5 py-1 rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface text-xs text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                  </div>

                  {(() => {
                    const dailyList = report.daily_call_report || [];
                    const totalTasksTouched = new Set(
                      dailyList.flatMap((u) => (u.tasks || []).map((t) => t.issue_id))
                    ).size;
                    const totalActions = dailyList.reduce((sum, u) => sum + (u.total_updates || 0), 0);

                    return (
                      <div className="p-4 space-y-4">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <div className="rounded-lg bg-gray-50 dark:bg-dark-bg/50 border border-gray-100 dark:border-dark-border p-3">
                            <div className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Active Users</div>
                            <div className="text-lg font-extrabold text-emerald-600 dark:text-emerald-400">{dailyList.length}</div>
                          </div>
                          <div className="rounded-lg bg-gray-50 dark:bg-dark-bg/50 border border-gray-100 dark:border-dark-border p-3">
                            <div className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Tasks Updated</div>
                            <div className="text-lg font-extrabold text-gray-900 dark:text-white">{totalTasksTouched}</div>
                          </div>
                          <div className="rounded-lg bg-gray-50 dark:bg-dark-bg/50 border border-gray-100 dark:border-dark-border p-3">
                            <div className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Total Updates</div>
                            <div className="text-lg font-extrabold text-sky-600 dark:text-sky-400">{totalActions}</div>
                          </div>
                        </div>

                        {dailyList.length === 0 ? (
                          <div className="py-8 text-center text-xs text-gray-400 border border-dashed border-gray-200 dark:border-dark-border rounded-xl">
                            No task updates recorded on {report.daily_call_date || callReportDate}.
                          </div>
                        ) : (
                          <div className="divide-y divide-gray-100 dark:divide-dark-border border border-gray-200 dark:border-dark-border rounded-xl overflow-hidden">
                            {dailyList.map((u) => (
                              <div key={u.username} className="p-3.5 space-y-2.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex items-center space-x-2">
                                    <span className="w-6 h-6 rounded-full bg-emerald-600 text-white text-[11px] font-bold flex items-center justify-center">
                                      {u.username.charAt(0).toUpperCase()}
                                    </span>
                                    <span className="text-xs font-bold text-gray-900 dark:text-white">@{u.username}</span>
                                    <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold">
                                      {u.tasks_touched} {u.tasks_touched === 1 ? 'task' : 'tasks'} updated
                                    </span>
                                  </div>
                                  <div className="flex items-center space-x-2 text-[11px] text-gray-500 dark:text-dark-muted">
                                    <span>{u.status_moves} moves</span>
                                    <span>·</span>
                                    <span>{u.reviews_done} reviews</span>
                                    <span>·</span>
                                    <span>{u.comments_added} comments</span>
                                  </div>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pl-8">
                                  {(u.tasks || []).map((t) => (
                                    <a
                                      key={t.issue_id}
                                      href={`/${t.repo_owner}/${t.repo_name}/issues/${t.index_number}`}
                                      className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg border border-gray-100 dark:border-dark-border bg-gray-50/70 dark:bg-dark-bg/40 hover:border-emerald-500/40 text-xs transition-colors"
                                    >
                                      <span className="truncate text-gray-800 dark:text-dark-text">
                                        <span className="font-mono text-gray-400 mr-1">#{t.index_number}</span>
                                        {t.title}
                                      </span>
                                      <span className="text-[10px] font-semibold text-gray-500 dark:text-dark-muted shrink-0">
                                        {t.status_column}
                                      </span>
                                    </a>
                                  ))}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              )
            )}
          </>
        )}
      </div>

      {/* Create Sprint Modal */}
      {showSprintModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-4">
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-2xl">
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200 dark:border-dark-border">
              <h2 className="text-sm font-bold text-gray-900 dark:text-white">Create Sprint</h2>
              <button onClick={() => setShowSprintModal(false)} className="text-gray-400 hover:text-gray-600"><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleCreateSprint} className="p-4 sm:p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1">Sprint Name *</label>
                <input
                  type="text"
                  required
                  value={sprintName}
                  onChange={(e) => setSprintName(e.target.value)}
                  placeholder="e.g., Sprint 12 — Core Platform"
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1">Sprint Goal</label>
                <textarea
                  rows={2}
                  value={sprintGoal}
                  onChange={(e) => setSprintGoal(e.target.value)}
                  placeholder="Deliver cross-repo auth & reporting"
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1">Sprint Duration</label>
                <ThemedSelect
                  fullWidth
                  buttonClassName="rounded-xl py-2 text-xs"
                  value={modalCadence}
                  onChange={(val) => {
                    const next = val as '7' | '14' | '15' | '30' | 'custom';
                    setModalCadence(next);
                    setSprintEnd(computeEndDate(sprintStart, next, sprintEnd));
                  }}
                  options={[
                    { value: '7', label: '7 Days (1 Week)' },
                    { value: '14', label: '14 Days (2 Weeks)' },
                    { value: '15', label: '15 Days (Half-Month)' },
                    { value: '30', label: '30 Days (Monthly)' },
                    { value: 'custom', label: 'Custom Dates' },
                  ]}
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1">Start Date</label>
                  <input
                    type="date"
                    value={sprintStart}
                    onChange={(e) => {
                      const nextStart = e.target.value;
                      setSprintStart(nextStart);
                      setSprintEnd(computeEndDate(nextStart, modalCadence, sprintEnd));
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1">End Date</label>
                  <input
                    type="date"
                    value={sprintEnd}
                    onChange={(e) => {
                      setModalCadence('custom');
                      setSprintEnd(e.target.value);
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 text-xs"
                  />
                </div>
              </div>
              <div className="flex justify-end space-x-2 pt-2">
                <button type="button" onClick={() => setShowSprintModal(false)} className="px-4 py-2 rounded-xl border border-gray-200 dark:border-dark-border text-xs font-semibold text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-hover">Cancel</button>
                <button type="submit" className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold">Create Sprint</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Sprint Settings Modal */}
      {showSprintSettings && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-4">
          <div className="w-full max-w-md rounded-2xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200 dark:border-dark-border">
              <div className="flex items-center space-x-2">
                <SlidersHorizontal className="w-4 h-4 text-emerald-500" />
                <h2 className="text-sm font-bold text-gray-900 dark:text-white">Sprint Settings</h2>
              </div>
              <button onClick={() => setShowSprintSettings(false)} className="text-gray-400 hover:text-gray-600"><X className="w-4 h-4" /></button>
            </div>
            <div className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1.5">
                  Default Sprint Duration / Cadence
                </label>
                <p className="text-[11px] text-gray-500 dark:text-dark-muted mb-2">
                  Automatically calculates the end date whenever you create a new sprint.
                </p>
                <ThemedSelect
                  fullWidth
                  buttonClassName="rounded-xl py-2 text-xs"
                  value={sprintCadence}
                  onChange={(val) => {
                    const next = val as '7' | '14' | '15' | '30' | 'custom';
                    setSprintCadence(next);
                    if (typeof window !== 'undefined') {
                      window.localStorage.setItem(cadenceStorageKey, next);
                    }
                  }}
                  options={[
                    { value: '7', label: '7 Days (Weekly)' },
                    { value: '14', label: '14 Days (Bi-Weekly)' },
                    { value: '15', label: '15 Days (Half-Month)' },
                    { value: '30', label: '30 Days (Monthly)' },
                    { value: 'custom', label: 'Custom Duration' },
                  ]}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1.5">
                  Board WIP Limit (In Progress / In Review)
                </label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={wipLimit}
                  onChange={(e) => {
                    const next = Math.max(1, Number(e.target.value) || 5);
                    setWipLimit(next);
                    if (typeof window !== 'undefined') {
                      window.localStorage.setItem(wipStorageKey, String(next));
                    }
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 text-xs"
                />
              </div>
              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  onClick={() => setShowSprintSettings(false)}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
                >
                  Save Settings
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Quick Ticket Modal */}
      {showTicketModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-4">
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-2xl">
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200 dark:border-dark-border">
              <h2 className="text-sm font-bold text-gray-900 dark:text-white">Create Ticket</h2>
              <button onClick={() => setShowTicketModal(false)} className="text-gray-400 hover:text-gray-600"><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleCreateTicket} className="p-4 sm:p-5 space-y-3.5">
              <div className={`grid grid-cols-1 ${isOrgMode && orgRepos.length > 0 ? 'sm:grid-cols-2' : ''} gap-3`}>
                {isOrgMode && orgRepos.length > 0 && (
                  <div>
                    <label className="block text-[11px] font-semibold text-gray-700 dark:text-dark-text mb-1">Target Repository *</label>
                    <ThemedSelect
                      fullWidth
                      buttonClassName="rounded-xl py-2 text-xs"
                      value={tRepoName || orgRepos[0]?.name || ''}
                      onChange={setTRepoName}
                      options={orgRepos.map((rp) => ({ value: rp.name, label: `${org}/${rp.name}` }))}
                    />
                  </div>
                )}
                <div>
                  <label className="block text-[11px] font-semibold text-gray-700 dark:text-dark-text mb-1">Reviewer (optional)</label>
                  <ThemedSelect
                    fullWidth
                    buttonClassName="rounded-xl py-2 text-xs"
                    value={tReviewer}
                    onChange={setTReviewer}
                    options={[
                      { value: '', label: 'Unassigned Reviewer' },
                      ...eligibleReviewers.map((u) => ({ value: u.username, label: `@${u.username}` })),
                    ]}
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-gray-700 dark:text-dark-text mb-1">Summary / Title *</label>
                <input
                  type="text"
                  required
                  value={tTitle}
                  onChange={(e) => setTTitle(e.target.value)}
                  placeholder="As a user, I want..."
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 text-sm"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-gray-700 dark:text-dark-text mb-1">Type</label>
                  <ThemedSelect
                    fullWidth
                    buttonClassName="rounded-xl py-2 text-xs"
                    value={tType}
                    onChange={setTType}
                    options={[
                      { value: 'story', label: 'Story' },
                      { value: 'task', label: 'Task' },
                      { value: 'bug', label: 'Bug' },
                      { value: 'epic', label: 'Epic' },
                      { value: 'support', label: 'Support' },
                    ]}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-gray-700 dark:text-dark-text mb-1">Priority</label>
                  <ThemedSelect
                    fullWidth
                    buttonClassName="rounded-xl py-2 text-xs"
                    value={tPriority}
                    onChange={setTPriority}
                    options={[
                      { value: 'critical', label: 'Critical' },
                      { value: 'high', label: 'High' },
                      { value: 'medium', label: 'Medium' },
                      { value: 'low', label: 'Low' },
                    ]}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-gray-700 dark:text-dark-text mb-1">Story Points</label>
                  <ThemedSelect
                    fullWidth
                    buttonClassName="rounded-xl py-2 text-xs"
                    value={tPoints}
                    onChange={setTPoints}
                    options={[
                      { value: '1', label: '1 pt' },
                      { value: '2', label: '2 pts' },
                      { value: '3', label: '3 pts' },
                      { value: '5', label: '5 pts' },
                      { value: '8', label: '8 pts' },
                      { value: '13', label: '13 pts' },
                    ]}
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-gray-700 dark:text-dark-text mb-1">Sprint</label>
                  <ThemedSelect
                    fullWidth
                    buttonClassName="rounded-xl py-2 text-xs"
                    value={tSprintId}
                    onChange={setTSprintId}
                    options={[
                      { value: '', label: 'Backlog' },
                      ...sprints
                        .filter((s) => s.status !== 'completed')
                        .map((s) => ({ value: String(s.id), label: s.name })),
                    ]}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-gray-700 dark:text-dark-text mb-1">Due Date</label>
                  <input type="date" value={tDueDate} onChange={(e) => setTDueDate(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 text-xs" />
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-gray-700 dark:text-dark-text mb-1">Description</label>
                <textarea rows={3} value={tContent} onChange={(e) => setTContent(e.target.value)} placeholder="Add acceptance criteria, links, or notes..." className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 text-sm" />
              </div>
              <div className="flex justify-end space-x-2 pt-2">
                <button type="button" onClick={() => setShowTicketModal(false)} className="px-4 py-2 rounded-xl border border-gray-200 dark:border-dark-border text-xs font-semibold">Cancel</button>
                <button type="submit" className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold">Create Ticket</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Complete Sprint Modal */}
      {showCompleteModal && activeSprint && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-2xl p-5 space-y-4">
            <h2 className="text-sm font-bold text-gray-900 dark:text-white">Complete {activeSprint.name}?</h2>
            <p className="text-xs text-gray-500 dark:text-dark-muted">
              Choose where to move any unfinished open tickets from this sprint:
            </p>
            <ThemedSelect
              value={rolloverId}
              onChange={setRolloverId}
              options={[
                { value: '0', label: 'Move open tickets back to Backlog' },
                ...sprints.filter((s) => s.id !== activeSprint.id && s.status !== 'completed').map((s) => ({
                  value: String(s.id),
                  label: `Roll over to: ${s.name}`,
                })),
              ]}
            />
            <div className="flex justify-end space-x-2 pt-2">
              <button onClick={() => setShowCompleteModal(false)} className="px-4 py-2 rounded-xl border border-gray-200 dark:border-dark-border text-xs font-semibold">Cancel</button>
              <button onClick={handleCompleteSprint} className="px-4 py-2 rounded-xl bg-amber-600 text-white text-xs font-semibold">Complete Sprint</button>
            </div>
          </div>
        </div>
      )}

      {/* Task Review & History Modal */}
      {selectedTicket && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-2xl max-h-[85vh] flex flex-col rounded-2xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200 dark:border-dark-border">
              <div className="min-w-0 pr-3">
                <div className="flex items-center space-x-2">
                  <span className="text-xs font-mono text-gray-400">#{selectedTicket.index_number}</span>
                  <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase ${TYPE_BADGE[selectedTicket.issue_type || 'task'] || TYPE_BADGE.task}`}>
                    {selectedTicket.issue_type || 'task'}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-gray-100 dark:bg-dark-bg text-[10px] font-semibold text-gray-600 dark:text-dark-muted">
                    {COLUMNS.find((c) => c.id === (selectedTicket.is_closed ? 'done' : (selectedTicket.status_column || 'todo')))?.label || 'To Do'}
                  </span>
                </div>
                <h2 className="text-sm font-bold text-gray-900 dark:text-white truncate mt-1">
                  {selectedTicket.title}
                </h2>
              </div>
              <button onClick={() => setSelectedTicket(null)} className="text-gray-400 hover:text-gray-600 shrink-0">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 flex-1">
              {/* Reviewer & Approval Controls */}
              <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg/50 p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center space-x-2">
                    <ShieldCheck className="w-4 h-4 text-amber-500" />
                    <span className="text-xs font-bold text-gray-800 dark:text-white">Reviewer Assignment</span>
                  </div>
                  {selectedTicket.review_approved ? (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold">
                      Approved by @{selectedTicket.review_approved_by || selectedTicket.reviewer_name}
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 text-[10px] font-bold">
                      {selectedTicket.reviewer_name ? `Awaiting @${selectedTicket.reviewer_name}` : 'No reviewer assigned'}
                    </span>
                  )}
                </div>

                {canWrite && (
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="w-56">
                      <ThemedSelect
                        value={selectedTicket.reviewer_name || ''}
                        onChange={(val) => handleAssignReviewer(selectedTicket, val)}
                        options={[
                          { value: '', label: 'Unassigned Reviewer' },
                          ...eligibleReviewers.map((u) => ({ value: u.username, label: `@${u.username}` })),
                        ]}
                      />
                    </div>
                    {user &&
                      user.username !== selectedTicket.assignee_name &&
                      (!selectedTicket.reviewer_name || user.username === selectedTicket.reviewer_name || user.username === selectedTicket.poster_name || user.is_admin) && (
                      <>
                        {!selectedTicket.review_approved && selectedTicket.status_column === 'in_review' && (
                          <button
                            type="button"
                            disabled={reviewActionBusy}
                            onClick={() => handleReviewDecision(selectedTicket, 'approve')}
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold"
                          >
                            Approve Review
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={reviewActionBusy}
                          onClick={() => handleReviewDecision(selectedTicket, 'request_changes', 'in_progress')}
                          className="px-3 py-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 text-xs font-semibold"
                        >
                          Back to In Progress
                        </button>
                        <button
                          type="button"
                          disabled={reviewActionBusy}
                          onClick={() => handleReviewDecision(selectedTicket, 'request_changes', 'backlog')}
                          className="px-3 py-1.5 rounded-lg border border-gray-200 dark:border-dark-border hover:bg-gray-100 dark:hover:bg-dark-hover text-gray-600 dark:text-dark-muted text-xs font-semibold"
                        >
                          Back to Backlog
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Task History & Comments */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-dark-muted">
                  Task History &amp; Comments ({ticketComments.length})
                </h3>
                {ticketCommentsLoading ? (
                  <div className="py-6 text-center text-xs text-gray-400">Loading history...</div>
                ) : ticketComments.length === 0 ? (
                  <div className="py-6 text-center text-xs text-gray-400 border border-dashed border-gray-200 dark:border-dark-border rounded-xl">
                    No comments or history recorded yet.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {ticketComments.map((c) => {
                      const isEvent = c.type !== 'comment';
                      if (isEvent) {
                        return (
                          <div key={c.id} className="flex items-start space-x-2 text-xs text-gray-600 dark:text-dark-muted px-3 py-2 rounded-lg bg-gray-50 dark:bg-dark-bg/40 border border-gray-100 dark:border-dark-border/60">
                            {c.type === 'review' ? (
                              <ShieldCheck className="w-3.5 h-3.5 text-amber-500 mt-0.5 shrink-0" />
                            ) : (
                              <Clock className="w-3.5 h-3.5 text-sky-500 mt-0.5 shrink-0" />
                            )}
                            <div className="flex-1">
                              <strong className="text-gray-900 dark:text-white">{c.poster_name}</strong>{' '}
                              <span>{c.type === 'close' ? 'closed this issue' : c.type === 'reopen' ? 'reopened this issue' : c.content}</span>
                              <span className="ml-2 text-[10px] text-gray-400">{new Date(c.created_at).toLocaleString()}</span>
                            </div>
                          </div>
                        );
                      }
                      return (
                        <div key={c.id} className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg/20 p-3 space-y-1">
                          <div className="flex items-center justify-between text-[11px] text-gray-500">
                            <strong className="text-gray-900 dark:text-white">{c.poster_name}</strong>
                            <span>{new Date(c.created_at).toLocaleString()}</span>
                          </div>
                          <div className="text-xs text-gray-800 dark:text-dark-text whitespace-pre-wrap">{c.content}</div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {user && (
                <form onSubmit={handlePostTicketComment} className="flex items-start space-x-2 pt-2 border-t border-gray-100 dark:border-dark-border">
                  <input
                    type="text"
                    value={ticketNewComment}
                    onChange={(e) => setTicketNewComment(e.target.value)}
                    placeholder="Add a comment..."
                    className="flex-1 px-3 py-2 rounded-xl border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-xs"
                  />
                  <button
                    type="submit"
                    disabled={reviewActionBusy || !ticketNewComment.trim()}
                    className="inline-flex items-center space-x-1 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Post</span>
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default SprintsPage;
