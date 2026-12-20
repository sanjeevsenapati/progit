import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  api,
  FormDesign,
  FormField,
  FormFieldType,
  FormSubmission,
  FormTheme,
  Organization,
  ProGitForm,
} from '../lib/api';
import { useAuth } from '../lib/theme';
import { usePlatformFeatures } from '../lib/useFeatures';
import { navigate } from '../lib/router';
import { ThemedSelect } from '../components/ThemedSelect';
import { ToggleSwitch } from '../components/ToggleSwitch';
import { showModalConfirm, showToast } from '../components/ModalDialog';
import { FORM_THEMES, ModernFormExperience, resolveFormDesign } from './PublicForm';
import {
  ClipboardList,
  Plus,
  Table,
  Sliders,
  Eye,
  Trash2,
  Copy,
  Check,
  ExternalLink,
  GitBranch,
  Download,
  Search,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
  ArrowLeft,
  Filter,
  Columns,
  Save,
  X,
  Lock,
  Loader2,
  Ban,
  Palette,
  Layers,
  ListChecks,
  Monitor,
  Smartphone,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  Rows3,
} from 'lucide-react';

interface FormsWorkspaceProps {
  initialOwner?: string;
  initialSlug?: string;
  initialView?: 'builder' | 'responses';
}

const FIELD_TYPE_OPTIONS: { value: FormFieldType; label: string }[] = [
  { value: 'text', label: 'Short Text' },
  { value: 'textarea', label: 'Long Text (Paragraph)' },
  { value: 'select', label: 'Dropdown Menu' },
  { value: 'radio', label: 'Multiple Choice (Radio)' },
  { value: 'checkbox', label: 'Checkboxes (Multi-Select)' },
  { value: 'number', label: 'Number' },
  { value: 'email', label: 'Email Address' },
  { value: 'date', label: 'Date Picker' },
  { value: 'boolean', label: 'Yes / No Toggle' },
];

interface StarterPreset {
  id: string;
  name: string;
  title: string;
  description: string;
  fields: FormField[];
}

const STARTER_PRESETS: StarterPreset[] = [
  {
    id: 'blank',
    name: 'Blank Form',
    title: 'Untitled Form',
    description: '',
    fields: [{ id: 'question_1', label: 'Full Name', type: 'text', required: true, placeholder: 'Enter your name' }],
  },
  {
    id: 'bug',
    name: 'Bug & Issue Intake',
    title: 'Engineering Bug Report',
    description: 'Standardize bug triage across services and release teams.',
    fields: [
      { id: 'service', label: 'Affected Service', type: 'text', required: true, placeholder: 'e.g. orders-api' },
      { id: 'severity', label: 'Severity', type: 'select', required: true, options: ['Critical (P0)', 'High (P1)', 'Medium (P2)', 'Low (P3)'] },
      { id: 'env', label: 'Environment', type: 'radio', required: true, options: ['Production', 'Staging', 'Development'] },
      { id: 'details', label: 'Steps to Reproduce', type: 'textarea', required: true },
      { id: 'logs_attached', label: 'Attached Diagnostic Logs?', type: 'boolean', required: false },
    ],
  },
  {
    id: 'access',
    name: 'Access Request',
    title: 'Server & Repository Access Request',
    description: 'Request access to repositories, registries, or deployment targets.',
    fields: [
      { id: 'email', label: 'Work Email', type: 'email', required: true },
      { id: 'systems', label: 'Requested Resources', type: 'checkbox', required: true, options: ['Git Repositories', 'Container Registry', 'Artifactory', 'CI/CD Runners'] },
      { id: 'expiry', label: 'Access End Date', type: 'date', required: false },
      { id: 'reason', label: 'Business Justification', type: 'textarea', required: true },
    ],
  },
  {
    id: 'feedback',
    name: 'Release Feedback Survey',
    title: 'Product & Release Feedback',
    description: 'Share feedback after using the latest ProGit deployment.',
    fields: [
      { id: 'rating', label: 'Overall Rating (1-5)', type: 'number', required: true, placeholder: '5' },
      { id: 'favorite', label: 'Most Helpful Feature', type: 'select', required: false, options: ['ProGit Actions CI/CD', 'Container Registry & Artifactory', 'ProGit Pages', 'ProGit Forms'] },
      { id: 'comments', label: 'Comments & Suggestions', type: 'textarea', required: false },
    ],
  },
];

function formatCell(val: any): string {
  if (val === undefined || val === null || val === '') return '—';
  if (typeof val === 'boolean') return val ? 'Yes' : 'No';
  if (Array.isArray(val)) return val.join(', ');
  if (typeof val === 'object') return JSON.stringify(val);
  return String(val);
}

function badgeToneForOption(text: string): string {
  const lower = text.toLowerCase();
  if (lower.includes('critical') || lower.includes('p0') || lower.includes('urgent') || lower.includes('blocker')) {
    return 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/25';
  }
  if (lower.includes('high') || lower.includes('p1') || lower.includes('production') || lower.includes('prod')) {
    return 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25';
  }
  if (lower.includes('medium') || lower.includes('p2') || lower.includes('staging')) {
    return 'bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/25';
  }
  if (lower.includes('low') || lower.includes('p3') || lower.includes('dev')) {
    return 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25';
  }
  return 'bg-gray-100 dark:bg-white/[0.07] text-gray-700 dark:text-gray-200 border-gray-200 dark:border-white/10';
}

function renderDataCell(field: FormField, raw: any) {
  if (raw === undefined || raw === null || raw === '' || (Array.isArray(raw) && raw.length === 0)) {
    return <span className="text-gray-300 dark:text-white/20 select-none">—</span>;
  }
  if (field.type === 'boolean') {
    const yes = raw === true || raw === 'true' || raw === 'Yes';
    return (
      <span
        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold border ${
          yes
            ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
            : 'bg-gray-100 dark:bg-white/[0.06] text-gray-600 dark:text-gray-400 border-gray-200 dark:border-white/10'
        }`}
      >
        {yes ? 'Yes' : 'No'}
      </span>
    );
  }
  if (field.type === 'checkbox' && Array.isArray(raw)) {
    return (
      <div className="flex flex-wrap gap-1 max-w-[260px]">
        {raw.slice(0, 3).map((item, idx) => (
          <span
            key={`${item}-${idx}`}
            className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-gray-100 dark:bg-white/[0.07] text-gray-700 dark:text-gray-200 border border-gray-200 dark:border-white/10 truncate max-w-[140px]"
          >
            {String(item)}
          </span>
        ))}
        {raw.length > 3 && (
          <span className="text-[10px] font-bold text-gray-400 dark:text-gray-400 self-center">
            +{raw.length - 3}
          </span>
        )}
      </div>
    );
  }
  if (field.type === 'select' || field.type === 'radio') {
    const label = String(raw);
    return (
      <span
        className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold border whitespace-nowrap ${badgeToneForOption(
          label
        )}`}
      >
        {label}
      </span>
    );
  }
  if (field.type === 'number' || field.type === 'date') {
    return <span className="font-mono tabular-nums text-gray-900 dark:text-gray-100">{String(raw)}</span>;
  }
  if (field.type === 'email') {
    return <span className="font-mono text-emerald-700 dark:text-emerald-300">{String(raw)}</span>;
  }
  return <span className="text-gray-900 dark:text-gray-100">{formatCell(raw)}</span>;
}

export const FormsWorkspace: React.FC<FormsWorkspaceProps> = ({
  initialOwner,
  initialSlug,
  initialView = 'builder',
}) => {
  const { user } = useAuth();
  const features = usePlatformFeatures();

  const [forms, setForms] = useState<ProGitForm[]>([]);
  const [orgs, setOrgs] = useState<Organization[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [formSearch, setFormSearch] = useState('');

  // Active form editing & viewing state
  const [selectedForm, setSelectedForm] = useState<ProGitForm | null>(null);
  const [activeTab, setActiveTab] = useState<'builder' | 'preview' | 'responses'>(initialView);

  // Builder draft fields
  const [draftTitle, setDraftTitle] = useState('');
  const [draftDescription, setDraftDescription] = useState('');
  const [draftConfirmMsg, setDraftConfirmMsg] = useState('Thank you! Your response has been recorded.');
  const [draftIsOpen, setDraftIsOpen] = useState(true);
  const [draftRequireAuth, setDraftRequireAuth] = useState(false);
  const [draftOnePerUser, setDraftOnePerUser] = useState(false);
  const [draftFields, setDraftFields] = useState<FormField[]>([]);
  const [draftDesign, setDraftDesign] = useState<FormDesign>({
    layout: 'conversational',
    theme: 'emerald',
    welcome_screen: true,
    cta_text: '',
  });
  const [savingForm, setSavingForm] = useState(false);
  const [builderSection, setBuilderSection] = useState<'questions' | 'design' | 'settings'>('questions');
  const [selectedFieldIdx, setSelectedFieldIdx] = useState(0);
  const [previewAnswers, setPreviewAnswers] = useState<Record<string, any>>({});
  const [previewSubmittedMsg, setPreviewSubmittedMsg] = useState('');
  const [previewViewport, setPreviewViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [previewSeed, setPreviewSeed] = useState(0);

  // Tabular responses state
  const [submissions, setSubmissions] = useState<FormSubmission[]>([]);
  const [totalSubmissions, setTotalSubmissions] = useState(0);
  const [loadingResponses, setLoadingResponses] = useState(false);
  const [responseQuery, setResponseQuery] = useState('');
  const [inspectRow, setInspectRow] = useState<FormSubmission | null>(null);
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [columnFilters, setColumnFilters] = useState<Record<string, string>>({});
  const [showColumnFilters, setShowColumnFilters] = useState(true);
  const [hiddenColumns, setHiddenColumns] = useState<string[]>([]);
  const [showColumnPicker, setShowColumnPicker] = useState(false);
  const [denseRows, setDenseRows] = useState(false);

  // New Form Modal state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createPresetId, setCreatePresetId] = useState('bug');
  const [createLayout, setCreateLayout] = useState<'conversational' | 'classic'>('conversational');
  const [createOwner, setCreateOwner] = useState('');
  const [createTitle, setCreateTitle] = useState(STARTER_PRESETS[1].title);
  const [createDescription, setCreateDescription] = useState(STARTER_PRESETS[1].description);
  const [createSlug, setCreateSlug] = useState('');
  const [creating, setCreating] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const loadDraftFromForm = useCallback((f: ProGitForm) => {
    setSelectedForm(f);
    setDraftTitle(f.title);
    setDraftDescription(f.description || '');
    setDraftConfirmMsg(f.confirm_message || 'Thank you! Your response has been recorded.');
    setDraftIsOpen(f.is_open);
    setDraftRequireAuth(f.require_auth);
    setDraftOnePerUser(f.one_per_user);
    setDraftFields(JSON.parse(JSON.stringify(f.fields || [])));
    setDraftDesign(resolveFormDesign(f.design));
    setPreviewAnswers({});
    setPreviewSubmittedMsg('');
    setSelectedFieldIdx(0);
    setBuilderSection('questions');
    setSortCol(null);
    setSortDir('desc');
    setColumnFilters({});
    setHiddenColumns([]);
    setShowColumnPicker(false);
  }, []);

  const loadFormsList = useCallback(async () => {
    if (!user) return;
    try {
      setLoadingList(true);
      const [res, orgList] = await Promise.all([
        api.listForms(),
        api.listUserOrgs().catch(() => []),
      ]);
      const list = res.forms || [];
      setForms(list);
      setOrgs(orgList || []);

      if (initialOwner && initialSlug) {
        const match = list.find(
          f =>
            f.owner_name.toLowerCase() === initialOwner.toLowerCase() &&
            f.slug.toLowerCase() === initialSlug.toLowerCase()
        );
        if (match) {
          loadDraftFromForm(match);
          return;
        }
      }
    } catch (err: any) {
      showToast(err.message || 'Failed to load forms', 'error');
    } finally {
      setLoadingList(false);
    }
  }, [user, initialOwner, initialSlug, loadDraftFromForm]);

  useEffect(() => {
    if (user) {
      setCreateOwner(user.username);
      loadFormsList();
    } else {
      setLoadingList(false);
    }
  }, [user]);

  useEffect(() => {
    if (initialView) setActiveTab(initialView);
  }, [initialView]);

  const loadResponses = useCallback(
    async (f: ProGitForm, q = responseQuery) => {
      try {
        setLoadingResponses(true);
        const res = await api.listFormResponses(f.owner_name, f.slug, q, 500, 0);
        setSubmissions(res.submissions || []);
        setTotalSubmissions(res.total || 0);
      } catch (err: any) {
        showToast(err.message || 'Failed to load responses', 'error');
      } finally {
        setLoadingResponses(false);
      }
    },
    [responseQuery]
  );

  useEffect(() => {
    if (selectedForm && activeTab === 'responses') {
      loadResponses(selectedForm, responseQuery);
    }
  }, [selectedForm, activeTab]);

  const selectForm = (f: ProGitForm, targetTab: 'builder' | 'preview' | 'responses' = activeTab) => {
    loadDraftFromForm(f);
    setActiveTab(targetTab);
    const suffix = targetTab === 'responses' ? '/responses' : '';
    window.history.replaceState({}, '', `/forms/${f.owner_name}/${f.slug}${suffix}`);
  };

  const applyPreset = (id: string) => {
    setCreatePresetId(id);
    const preset = STARTER_PRESETS.find(p => p.id === id) || STARTER_PRESETS[0];
    setCreateTitle(preset.title);
    setCreateDescription(preset.description);
  };

  const handleCreateForm = async (e: React.FormEvent) => {
    e.preventDefault();
    const preset = STARTER_PRESETS.find(p => p.id === createPresetId) || STARTER_PRESETS[0];
    try {
      setCreating(true);
      const created = await api.createForm({
        owner: createOwner || user?.username,
        slug: createSlug.trim() || undefined,
        title: createTitle.trim(),
        description: createDescription.trim(),
        fields: preset.fields,
        design: {
          layout: createLayout,
          theme: 'emerald',
          welcome_screen: createLayout === 'conversational',
        },
        is_open: true,
      });
      setForms(prev => [created, ...prev]);
      selectForm(created, 'builder');
      setShowCreateModal(false);
      setCreateSlug('');
      showToast(`Created form "${created.title}" backed by ${created.owner_name}/${created.repo_name}`, 'success');
    } catch (err: any) {
      showToast(err.message || 'Failed to create form', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedForm) return;
    try {
      setSavingForm(true);
      const updated = await api.updateForm(selectedForm.owner_name, selectedForm.slug, {
        title: draftTitle,
        description: draftDescription,
        fields: draftFields,
        design: draftDesign,
        is_open: draftIsOpen,
        require_auth: draftRequireAuth,
        one_per_user: draftRequireAuth && draftOnePerUser,
        confirm_message: draftConfirmMsg,
      });
      setForms(prev => prev.map(item => (item.id === updated.id ? updated : item)));
      loadDraftFromForm(updated);
      showToast('Form saved & synced to Git repository', 'success');
    } catch (err: any) {
      showToast(err.message || 'Failed to save form', 'error');
    } finally {
      setSavingForm(false);
    }
  };

  const handleDeleteForm = async () => {
    if (!selectedForm) return;
    const confirmed = await showModalConfirm({
      title: 'Delete Form',
      message: `Delete "${selectedForm.title}" and all recorded rows from the database? Files already committed in ${selectedForm.owner_name}/${selectedForm.repo_name} remain preserved in Git history.`,
      confirmText: 'Delete Form',
      cancelText: 'Cancel',
      isDanger: true,
    });
    if (!confirmed) return;

    try {
      await api.deleteForm(selectedForm.owner_name, selectedForm.slug);
      const remaining = forms.filter(item => item.id !== selectedForm.id);
      setForms(remaining);
      if (remaining.length > 0) {
        selectForm(remaining[0], 'builder');
      } else {
        setSelectedForm(null);
        navigate('/forms');
      }
      showToast('Form deleted', 'info');
    } catch (err: any) {
      showToast(err.message || 'Failed to delete form', 'error');
    }
  };

  const addField = (type: FormFieldType) => {
    const num = draftFields.length + 1;
    const typeLabel = FIELD_TYPE_OPTIONS.find(o => o.value === type)?.label || 'Field';
    const needsOptions = type === 'select' || type === 'radio' || type === 'checkbox';
    setDraftFields(prev => [
      ...prev,
      {
        id: `field_${Date.now().toString(36)}_${num}`,
        label: `${typeLabel} ${num}`,
        type,
        required: false,
        placeholder: '',
        options: needsOptions ? ['Option 1', 'Option 2', 'Option 3'] : undefined,
      },
    ]);
    setSelectedFieldIdx(draftFields.length);
  };

  const duplicateField = (idx: number) => {
    const src = draftFields[idx];
    if (!src) return;
    const copy: FormField = {
      ...JSON.parse(JSON.stringify(src)),
      id: `field_${Date.now().toString(36)}_copy`,
      label: `${src.label} (Copy)`,
    };
    setDraftFields(prev => {
      const next = [...prev];
      next.splice(idx + 1, 0, copy);
      return next;
    });
    setSelectedFieldIdx(idx + 1);
  };

  const updateField = (idx: number, patch: Partial<FormField>) => {
    setDraftFields(prev =>
      prev.map((f, i) => {
        if (i !== idx) return f;
        const merged = { ...f, ...patch };
        if (
          patch.type &&
          (patch.type === 'select' || patch.type === 'radio' || patch.type === 'checkbox') &&
          (!merged.options || merged.options.length === 0)
        ) {
          merged.options = ['Option 1', 'Option 2'];
        }
        return merged;
      })
    );
  };

  const moveField = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= draftFields.length) return;
    setDraftFields(prev => {
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next;
    });
    if (selectedFieldIdx === idx) setSelectedFieldIdx(target);
  };

  const removeField = (idx: number) => {
    setDraftFields(prev => prev.filter((_, i) => i !== idx));
    setSelectedFieldIdx(prev => Math.max(0, Math.min(prev, draftFields.length - 2)));
  };

  const handleDeleteSubmission = async (subId: number) => {
    if (!selectedForm) return;
    const confirmed = await showModalConfirm({
      title: 'Delete Response Row',
      message: `Remove submission #${subId} and re-sync responses.csv in ${selectedForm.owner_name}/${selectedForm.repo_name}?`,
      confirmText: 'Delete Row',
      cancelText: 'Cancel',
      isDanger: true,
    });
    if (!confirmed) return;

    try {
      await api.deleteFormResponse(selectedForm.owner_name, selectedForm.slug, subId);
      setSubmissions(prev => prev.filter(s => s.id !== subId));
      setTotalSubmissions(t => Math.max(0, t - 1));
      setForms(prev =>
        prev.map(f =>
          f.id === selectedForm.id ? { ...f, num_submissions: Math.max(0, f.num_submissions - 1) } : f
        )
      );
      if (inspectRow?.id === subId) setInspectRow(null);
      showToast('Response deleted and Git CSV updated', 'info');
    } catch (err: any) {
      showToast(err.message || 'Failed to delete response', 'error');
    }
  };

  const filteredForms = useMemo(() => {
    const q = formSearch.trim().toLowerCase();
    if (!q) return forms;
    return forms.filter(
      f => f.title.toLowerCase().includes(q) || f.slug.toLowerCase().includes(q) || f.owner_name.toLowerCase().includes(q)
    );
  }, [forms, formSearch]);

  const visibleFields = useMemo(() => {
    if (!selectedForm) return [];
    const hidden = new Set(hiddenColumns);
    return selectedForm.fields.filter(f => !hidden.has(f.id));
  }, [selectedForm, hiddenColumns]);

  const uniqueUserFilterOptions = useMemo(() => {
    const names = new Set<string>();
    let hasAnon = false;
    submissions.forEach(s => {
      if (!s.submitter_username || s.submitter_username === 'anonymous') hasAnon = true;
      else names.add(s.submitter_username);
    });
    const opts = [{ value: '', label: 'All users' }];
    if (hasAnon) opts.push({ value: '__anonymous__', label: 'anonymous' });
    Array.from(names)
      .sort((a, b) => a.localeCompare(b))
      .forEach(u => opts.push({ value: u, label: `@${u}` }));
    return opts;
  }, [submissions]);

  const fieldFilterOptions = useMemo(() => {
    const map: Record<string, { value: string; label: string }[]> = {};
    if (!selectedForm) return map;
    for (const f of selectedForm.fields) {
      if (f.type === 'boolean') {
        map[f.id] = [
          { value: '', label: 'All' },
          { value: 'yes', label: 'Yes' },
          { value: 'no', label: 'No' },
        ];
      } else if (f.type === 'select' || f.type === 'radio' || f.type === 'checkbox') {
        const seen = new Set<string>(f.options || []);
        submissions.forEach(s => {
          const val = s.answers?.[f.id];
          if (Array.isArray(val)) val.forEach(v => v && seen.add(String(v)));
          else if (val !== undefined && val !== null && val !== '') seen.add(String(val));
        });
        map[f.id] = [
          { value: '', label: 'All' },
          ...Array.from(seen).map(opt => ({ value: opt, label: opt })),
        ];
      }
    }
    return map;
  }, [selectedForm, submissions]);

  const processedSubmissions = useMemo(() => {
    if (!selectedForm) return [];
    const globalQ = responseQuery.trim().toLowerCase();

    const matchesFilter = (sub: FormSubmission): boolean => {
      if (globalQ) {
        const parts = [
          `#${sub.id}`,
          String(sub.id),
          sub.submitter_username || 'anonymous',
          new Date(sub.created_at).toLocaleString(),
          ...selectedForm.fields.map(f => formatCell(sub.answers?.[f.id])),
        ];
        if (!parts.some(p => p.toLowerCase().includes(globalQ))) return false;
      }

      for (const [col, rawNeedle] of Object.entries(columnFilters)) {
        const needle = rawNeedle.trim().toLowerCase();
        if (!needle) continue;

        if (col === '__id') {
          if (!String(sub.id).includes(needle.replace('#', ''))) return false;
          continue;
        }
        if (col === '__created_at') {
          const formatted = `${sub.created_at} ${new Date(sub.created_at).toLocaleString()}`.toLowerCase();
          if (!formatted.includes(needle)) return false;
          continue;
        }
        if (col === '__user') {
          const uname = (sub.submitter_username || 'anonymous').toLowerCase();
          if (needle === '__anonymous__') {
            if (uname !== 'anonymous' && uname !== '') return false;
          } else if (uname !== needle && !uname.includes(needle.replace(/^@/, ''))) {
            return false;
          }
          continue;
        }

        const field = selectedForm.fields.find(f => f.id === col);
        const val = sub.answers?.[col];
        if (!field) continue;

        if (field.type === 'boolean') {
          const isYes = val === true || val === 'true' || val === 'Yes';
          const hasVal = val !== undefined && val !== null && val !== '';
          if (needle === 'yes' && !isYes) return false;
          if (needle === 'no' && (!hasVal || isYes)) return false;
          continue;
        }
        if (field.type === 'select' || field.type === 'radio') {
          if (String(val ?? '').trim().toLowerCase() !== needle) return false;
          continue;
        }
        if (field.type === 'checkbox') {
          const arr = Array.isArray(val) ? val.map(x => String(x).toLowerCase()) : [];
          if (!arr.includes(needle) && !formatCell(val).toLowerCase().includes(needle)) return false;
          continue;
        }
        if (!formatCell(val).toLowerCase().includes(needle)) return false;
      }
      return true;
    };

    const filtered = submissions.filter(matchesFilter);
    if (!sortCol) return filtered;

    const dir = sortDir === 'asc' ? 1 : -1;
    const fieldMeta = selectedForm.fields.find(f => f.id === sortCol);

    return [...filtered].sort((a, b) => {
      if (sortCol === '__id') return (a.id - b.id) * dir;
      if (sortCol === '__created_at') {
        return (new Date(a.created_at).getTime() - new Date(b.created_at).getTime()) * dir;
      }
      if (sortCol === '__user') {
        const ua = (a.submitter_username || 'anonymous').toLowerCase();
        const ub = (b.submitter_username || 'anonymous').toLowerCase();
        return ua.localeCompare(ub) * dir;
      }

      const va = a.answers?.[sortCol];
      const vb = b.answers?.[sortCol];
      const emptyA = va === undefined || va === null || va === '' || (Array.isArray(va) && va.length === 0);
      const emptyB = vb === undefined || vb === null || vb === '' || (Array.isArray(vb) && vb.length === 0);
      if (emptyA && emptyB) return 0;
      if (emptyA) return 1;
      if (emptyB) return -1;

      if (fieldMeta?.type === 'number') {
        return (Number(va) - Number(vb)) * dir;
      }
      if (fieldMeta?.type === 'date') {
        return (Date.parse(String(va)) - Date.parse(String(vb))) * dir;
      }
      if (fieldMeta?.type === 'boolean') {
        const ba = va === true || va === 'true' || va === 'Yes' ? 1 : 0;
        const bb = vb === true || vb === 'true' || vb === 'Yes' ? 1 : 0;
        return (ba - bb) * dir;
      }
      return formatCell(va).localeCompare(formatCell(vb), undefined, { numeric: true, sensitivity: 'base' }) * dir;
    });
  }, [selectedForm, submissions, responseQuery, columnFilters, sortCol, sortDir]);

  const toggleSort = (colId: string) => {
    if (sortCol !== colId) {
      setSortCol(colId);
      setSortDir('asc');
    } else if (sortDir === 'asc') {
      setSortDir('desc');
    } else {
      setSortCol(null);
    }
  };

  const activeColumnFilterCount = useMemo(
    () => Object.values(columnFilters).filter(v => v.trim() !== '').length,
    [columnFilters]
  );

  const toggleColumnVisibility = (colId: string) => {
    setHiddenColumns(prev => (prev.includes(colId) ? prev.filter(c => c !== colId) : [...prev, colId]));
  };

  const clearTableControls = () => {
    setResponseQuery('');
    setColumnFilters({});
    setSortCol(null);
    setHiddenColumns([]);
  };

  const inspectRowIndex = useMemo(
    () => (inspectRow ? processedSubmissions.findIndex(s => s.id === inspectRow.id) : -1),
    [inspectRow, processedSubmissions]
  );

  if (features.loaded && !features.formsEnabled) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-3">
        <Ban className="w-10 h-10 text-amber-500 mx-auto" />
        <h1 className="text-lg font-bold text-gray-900 dark:text-white">ProGit Forms Disabled</h1>
        <p className="text-xs text-gray-500 dark:text-dark-muted">
          ProGit Forms has been disabled by the site administrator under Admin &rarr; Configuration.
        </p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="max-w-xl mx-auto px-4 py-20 text-center space-y-3">
        <Lock className="w-10 h-10 text-emerald-500 mx-auto" />
        <h1 className="text-xl font-bold text-gray-900 dark:text-white">Sign in to Manage ProGit Forms</h1>
        <p className="text-xs text-gray-500 dark:text-dark-muted">
          Create online forms, store responses automatically in private Git repositories, and analyze submissions in a tabular view.
        </p>
        <a
          href="/login"
          className="inline-flex items-center px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm"
        >
          Sign in
        </a>
      </div>
    );
  }

  const publicUrl = selectedForm ? `${window.location.origin}/f/${selectedForm.owner_name}/${selectedForm.slug}` : '';
  const isFullWidthDataView = activeTab === 'responses' && Boolean(selectedForm);

  return (
    <div
      className={
        isFullWidthDataView
          ? 'w-full max-w-[1860px] mx-auto px-4 sm:px-6 lg:px-8 py-4 space-y-4'
          : 'max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6'
      }
    >
      {/* Page Header (hidden in full-width Data View so table gets maximum height) */}
      {!isFullWidthDataView && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-200 dark:border-dark-border pb-4">
          <div>
            <h1 className="text-xl font-bold text-gray-900 dark:text-white flex items-center space-x-2">
              <ClipboardList className="w-6 h-6 text-emerald-600 dark:text-emerald-400" />
              <span>ProGit Forms</span>
            </h1>
            <p className="text-xs text-gray-500 dark:text-dark-muted mt-0.5">
              Design shareable forms backed automatically by private Git repositories with live tabular response views.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>New Form</span>
          </button>
        </div>
      )}

      <div className="space-y-4">
        {/* TABULAR FORMS DIRECTORY (replaces stacked sidebar list) */}
        {!selectedForm ? (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={formSearch}
                  onChange={e => setFormSearch(e.target.value)}
                  placeholder="Filter forms by title, slug, or owner..."
                  className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
              <span className="text-xs font-semibold text-gray-500 dark:text-dark-muted">
                {filteredForms.length} {filteredForms.length === 1 ? 'form' : 'forms'}
              </span>
            </div>

            {loadingList ? (
              <div className="p-12 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface text-center text-xs text-gray-400 flex items-center justify-center space-x-2">
                <Loader2 className="w-4 h-4 animate-spin text-emerald-500" />
                <span>Loading forms...</span>
              </div>
            ) : filteredForms.length === 0 ? (
              <div className="p-12 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface text-center space-y-3 shadow-xs">
                <ClipboardList className="w-10 h-10 text-emerald-500 mx-auto" />
                <h2 className="text-base font-bold text-gray-900 dark:text-white">
                  {forms.length === 0 ? 'Create Your First Online Form' : 'No Matching Forms'}
                </h2>
                <p className="text-xs text-gray-500 dark:text-dark-muted max-w-md mx-auto">
                  Every form automatically provisions a private Git repository (<code className="font-mono">progit-forms</code>) storing <code className="font-mono">schema.json</code> and live CSV/JSONL response tables.
                </p>
                <button
                  type="button"
                  onClick={() => setShowCreateModal(true)}
                  className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Create New Form</span>
                </button>
              </div>
            ) : (
              <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-xs overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="min-w-full border-collapse text-xs">
                    <thead className="bg-gray-50 dark:bg-dark-hover/70 border-b border-gray-200 dark:border-dark-border">
                      <tr className="divide-x divide-gray-200/70 dark:divide-dark-border/70">
                        <th className="px-4 py-3 text-left font-bold uppercase tracking-wider text-gray-600 dark:text-gray-300 whitespace-nowrap">
                          Form
                        </th>
                        <th className="px-4 py-3 text-left font-bold uppercase tracking-wider text-gray-600 dark:text-gray-300 whitespace-nowrap">
                          Share Look
                        </th>
                        <th className="px-4 py-3 text-left font-bold uppercase tracking-wider text-gray-600 dark:text-gray-300 whitespace-nowrap">
                          Share URL
                        </th>
                        <th className="px-4 py-3 text-left font-bold uppercase tracking-wider text-gray-600 dark:text-gray-300 whitespace-nowrap">
                          Status
                        </th>
                        <th className="px-4 py-3 text-right font-bold uppercase tracking-wider text-gray-600 dark:text-gray-300 whitespace-nowrap">
                          Responses
                        </th>
                        <th className="px-4 py-3 text-left font-bold uppercase tracking-wider text-gray-600 dark:text-gray-300 whitespace-nowrap">
                          Backing Git Repo
                        </th>
                        <th className="px-4 py-3 text-right font-bold uppercase tracking-wider text-gray-600 dark:text-gray-300 whitespace-nowrap">
                          Actions
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-dark-border/60">
                      {filteredForms.map(f => {
                        const look = resolveFormDesign(f.design).layout;
                        return (
                          <tr
                            key={f.id}
                            onClick={() => selectForm(f, 'builder')}
                            className="hover:bg-emerald-50/40 dark:hover:bg-dark-hover/40 cursor-pointer transition-colors divide-x divide-gray-100 dark:divide-dark-border/50"
                          >
                            <td className="px-4 py-3 font-bold text-gray-900 dark:text-white whitespace-nowrap">
                              <div className="max-w-[220px] truncate">{f.title}</div>
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap">
                              <span
                                className={`inline-flex items-center space-x-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                                  look === 'conversational'
                                    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
                                    : 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/25'
                                }`}
                              >
                                {look === 'conversational' ? (
                                  <Layers className="w-3 h-3" />
                                ) : (
                                  <ListChecks className="w-3 h-3" />
                                )}
                                <span>{look === 'conversational' ? 'Modern Slides' : 'Classic Flat'}</span>
                              </span>
                            </td>
                            <td className="px-4 py-3 font-mono text-gray-500 dark:text-dark-muted whitespace-nowrap">
                              /f/{f.owner_name}/{f.slug}
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap">
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                  f.is_open
                                    ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                    : 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                                }`}
                              >
                                {f.is_open ? 'Open' : 'Closed'}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-right font-mono font-bold text-gray-900 dark:text-white whitespace-nowrap">
                              {f.num_submissions}
                            </td>
                            <td
                              className="px-4 py-3 font-mono whitespace-nowrap"
                              onClick={e => e.stopPropagation()}
                            >
                              <a
                                href={`/${f.owner_name}/${f.repo_name}/tree/main/forms/${f.slug}`}
                                className="inline-flex items-center space-x-1 text-emerald-600 dark:text-emerald-400 hover:underline"
                              >
                                <GitBranch className="w-3.5 h-3.5" />
                                <span>{f.owner_name}/{f.repo_name}</span>
                              </a>
                            </td>
                            <td
                              className="px-4 py-3 text-right whitespace-nowrap"
                              onClick={e => e.stopPropagation()}
                            >
                              <div className="inline-flex items-center space-x-1.5">
                                <button
                                  type="button"
                                  onClick={() => selectForm(f, 'builder')}
                                  className="px-2.5 py-1 rounded-md border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg hover:bg-gray-50 dark:hover:bg-dark-hover text-[11px] font-semibold text-gray-700 dark:text-dark-text cursor-pointer"
                                >
                                  Design
                                </button>
                                <button
                                  type="button"
                                  onClick={() => selectForm(f, 'responses')}
                                  className="px-2.5 py-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 text-[11px] font-bold text-emerald-700 dark:text-emerald-300 cursor-pointer"
                                >
                                  Data ({f.num_submissions})
                                </button>
                                <a
                                  href={`/f/${f.owner_name}/${f.slug}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="p-1.5 rounded-md border border-gray-200 dark:border-dark-border text-gray-500 hover:text-emerald-600 dark:hover:text-emerald-400"
                                  title="Open public form"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" />
                                </a>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        ) : (
          <section className="min-w-0 space-y-4">
              {/* Selected Form Header + Share Bar */}
              <div className="p-4 sm:p-5 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-xs space-y-3.5">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="min-w-0 flex items-start sm:items-center gap-3">
                    {isFullWidthDataView ? (
                      <button
                        type="button"
                        onClick={() => selectForm(selectedForm, 'builder')}
                        className="inline-flex items-center space-x-1.5 px-3 py-2 rounded-lg border border-gray-300 dark:border-dark-border bg-gray-50 dark:bg-dark-bg hover:bg-gray-100 dark:hover:bg-dark-hover text-xs font-bold text-gray-700 dark:text-white shrink-0 transition-colors cursor-pointer"
                        title="Return to Form Designer"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        <span>Back to Designer</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedForm(null);
                          window.history.replaceState({}, '', '/forms');
                        }}
                        className="inline-flex items-center space-x-1.5 px-3 py-2 rounded-lg border border-gray-300 dark:border-dark-border bg-gray-50 dark:bg-dark-bg hover:bg-gray-100 dark:hover:bg-dark-hover text-xs font-bold text-gray-700 dark:text-white shrink-0 transition-colors cursor-pointer"
                        title="Back to All Forms Table"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        <span>All Forms</span>
                      </button>
                    )}
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-lg font-bold text-gray-900 dark:text-white truncate">{selectedForm.title}</h2>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                            selectedForm.is_open
                              ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                              : 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                          }`}
                        >
                          {selectedForm.is_open ? 'Accepting Responses' : 'Closed'}
                        </span>
                      </div>
                      <div className="text-xs text-gray-500 dark:text-dark-muted font-mono mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span>/f/{selectedForm.owner_name}/{selectedForm.slug}</span>
                        <span>•</span>
                        <a
                          href={`/${selectedForm.owner_name}/${selectedForm.repo_name}/tree/main/forms/${selectedForm.slug}`}
                          className="inline-flex items-center space-x-1 text-emerald-600 dark:text-emerald-400 hover:underline font-sans font-semibold"
                        >
                          <GitBranch className="w-3.5 h-3.5" />
                          <span>Repo: {selectedForm.owner_name}/{selectedForm.repo_name} (Private)</span>
                        </a>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {isFullWidthDataView && forms.length > 1 && (
                      <div className="w-48">
                        <ThemedSelect
                          value={`${selectedForm.owner_name}/${selectedForm.slug}`}
                          onChange={val => {
                            const match = forms.find(f => `${f.owner_name}/${f.slug}` === val);
                            if (match) selectForm(match, 'responses');
                          }}
                          ariaLabel="Switch form dataset"
                          buttonClassName="w-full py-1.5 text-xs bg-white dark:bg-dark-bg"
                          options={forms.map(f => ({
                            value: `${f.owner_name}/${f.slug}`,
                            label: `${f.title} (${f.num_submissions})`,
                          }))}
                        />
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(publicUrl);
                        setCopiedLink(true);
                        setTimeout(() => setCopiedLink(false), 2000);
                      }}
                      className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg hover:bg-gray-50 dark:hover:bg-dark-hover text-xs font-semibold text-gray-700 dark:text-dark-text cursor-pointer"
                    >
                      {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedLink ? 'Copied' : 'Copy Link'}</span>
                    </button>
                    <a
                      href={`/f/${selectedForm.owner_name}/${selectedForm.slug}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-xs"
                    >
                      <span>Open Form</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </div>

                {/* Sub-navigation Tabs */}
                <div className="flex items-center space-x-1 border-t border-gray-100 dark:border-dark-border pt-3">
                  <button
                    type="button"
                    onClick={() => selectForm(selectedForm, 'builder')}
                    className={`inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      activeTab === 'builder'
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/60'
                        : 'text-gray-600 dark:text-dark-muted hover:bg-gray-100 dark:hover:bg-dark-hover border border-transparent'
                    }`}
                  >
                    <Sliders className="w-3.5 h-3.5" />
                    <span>Form Designer</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => selectForm(selectedForm, 'preview')}
                    className={`inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      activeTab === 'preview'
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/60'
                        : 'text-gray-600 dark:text-dark-muted hover:bg-gray-100 dark:hover:bg-dark-hover border border-transparent'
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Live Preview</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => selectForm(selectedForm, 'responses')}
                    className={`inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      activeTab === 'responses'
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/60'
                        : 'text-gray-600 dark:text-dark-muted hover:bg-gray-100 dark:hover:bg-dark-hover border border-transparent'
                    }`}
                  >
                    <Table className="w-3.5 h-3.5" />
                    <span>Data View (Table)</span>
                    <span className="ml-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-gray-100 dark:bg-dark-hover text-gray-700 dark:text-dark-text">
                      {selectedForm.num_submissions}
                    </span>
                  </button>
                </div>
              </div>

              {/* TAB 1: SPLIT STUDIO DESIGNER */}
              {activeTab === 'builder' && (
                <form onSubmit={handleSaveForm} className="space-y-4">
                  {/* Studio Sub-navigation & Sticky Save Bar */}
                  <div className="p-3 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-xs flex flex-wrap items-center justify-between gap-3">
                    <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-gray-100 dark:bg-dark-bg border border-gray-200/80 dark:border-dark-border">
                      <button
                        type="button"
                        onClick={() => setBuilderSection('questions')}
                        className={`inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-md text-xs font-bold transition-all cursor-pointer ${
                          builderSection === 'questions'
                            ? 'bg-white dark:bg-dark-surface text-gray-900 dark:text-white shadow-xs'
                            : 'text-gray-600 dark:text-dark-muted hover:text-gray-900 dark:hover:text-white'
                        }`}
                      >
                        <ListChecks className="w-3.5 h-3.5 text-emerald-500" />
                        <span>Questions ({draftFields.length})</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setBuilderSection('design')}
                        className={`inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-md text-xs font-bold transition-all cursor-pointer ${
                          builderSection === 'design'
                            ? 'bg-white dark:bg-dark-surface text-gray-900 dark:text-white shadow-xs'
                            : 'text-gray-600 dark:text-dark-muted hover:text-gray-900 dark:hover:text-white'
                        }`}
                      >
                        <Palette className="w-3.5 h-3.5 text-emerald-500" />
                        <span>Design &amp; Theme</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setBuilderSection('settings')}
                        className={`inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-md text-xs font-bold transition-all cursor-pointer ${
                          builderSection === 'settings'
                            ? 'bg-white dark:bg-dark-surface text-gray-900 dark:text-white shadow-xs'
                            : 'text-gray-600 dark:text-dark-muted hover:text-gray-900 dark:hover:text-white'
                        }`}
                      >
                        <Sliders className="w-3.5 h-3.5 text-emerald-500" />
                        <span>Settings &amp; Access</span>
                      </button>
                    </div>

                    <button
                      type="submit"
                      disabled={savingForm}
                      className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer"
                    >
                      {savingForm ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                      <span>{savingForm ? 'Saving...' : 'Save Changes'}</span>
                    </button>
                  </div>

                  {/* Two-Column Split: Left Focused Controls, Right Real-Time Preview */}
                  <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
                    <div className="xl:col-span-7 space-y-4">
                      {/* SECTION 1: QUESTIONS & VISUAL OPTIONS */}
                      {builderSection === 'questions' && (
                        <div className="space-y-3">
                          {draftFields.map((field, idx) => {
                            const isExpanded = selectedFieldIdx === idx;
                            const hasOptions = field.type === 'select' || field.type === 'radio' || field.type === 'checkbox';
                            const supportsPlaceholder =
                              field.type === 'text' ||
                              field.type === 'textarea' ||
                              field.type === 'email' ||
                              field.type === 'number';
                            const typeLabel = FIELD_TYPE_OPTIONS.find(o => o.value === field.type)?.label || field.type;

                            if (!isExpanded) {
                              return (
                                <div
                                  key={field.id}
                                  onClick={() => setSelectedFieldIdx(idx)}
                                  className="px-4 py-3 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface hover:border-emerald-500/60 flex items-center justify-between gap-3 cursor-pointer transition-colors"
                                >
                                  <div className="flex items-center space-x-3 min-w-0">
                                    <span className="px-2 py-0.5 rounded-md bg-gray-100 dark:bg-dark-bg font-mono text-[11px] font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
                                      #{idx + 1}
                                    </span>
                                    <span className="text-xs font-bold text-gray-900 dark:text-white truncate">
                                      {field.label || 'Untitled question'}
                                    </span>
                                    <span className="hidden sm:inline-block px-2 py-0.5 rounded text-[10px] font-semibold bg-gray-100 dark:bg-dark-hover text-gray-500 dark:text-dark-muted shrink-0">
                                      {typeLabel}
                                    </span>
                                    {field.required && (
                                      <span className="text-[10px] font-bold text-rose-500 shrink-0">* Required</span>
                                    )}
                                  </div>
                                  <div className="flex items-center space-x-1 shrink-0" onClick={e => e.stopPropagation()}>
                                    <button
                                      type="button"
                                      disabled={idx === 0}
                                      onClick={() => moveField(idx, -1)}
                                      className="p-1 text-gray-400 hover:text-gray-700 dark:hover:text-white disabled:opacity-25 cursor-pointer"
                                      title="Move up"
                                    >
                                      <ArrowUp className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={idx === draftFields.length - 1}
                                      onClick={() => moveField(idx, 1)}
                                      className="p-1 text-gray-400 hover:text-gray-700 dark:hover:text-white disabled:opacity-25 cursor-pointer"
                                      title="Move down"
                                    >
                                      <ArrowDown className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => duplicateField(idx)}
                                      className="p-1 text-gray-400 hover:text-emerald-500 cursor-pointer"
                                      title="Duplicate question"
                                    >
                                      <Copy className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={draftFields.length <= 1}
                                      onClick={() => removeField(idx)}
                                      className="p-1 text-gray-400 hover:text-red-500 disabled:opacity-25 cursor-pointer"
                                      title="Delete question"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>
                              );
                            }

                            return (
                              <div
                                key={field.id}
                                className="p-4 sm:p-5 rounded-xl border-2 border-emerald-500/70 bg-white dark:bg-dark-surface shadow-sm space-y-3.5"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-gray-100 dark:border-dark-border">
                                  <div className="flex items-center space-x-2">
                                    <span className="px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/25 font-mono text-xs font-bold text-emerald-600 dark:text-emerald-400">
                                      Question #{idx + 1}
                                    </span>
                                    <span className="text-[11px] font-medium text-gray-400 dark:text-dark-muted">
                                      Editing
                                    </span>
                                  </div>

                                  <div className="flex items-center space-x-1">
                                    <button
                                      type="button"
                                      disabled={idx === 0}
                                      onClick={() => moveField(idx, -1)}
                                      className="p-1.5 rounded-md border border-gray-200 dark:border-dark-border text-gray-500 hover:bg-gray-50 dark:hover:bg-dark-hover disabled:opacity-30 cursor-pointer"
                                      title="Move up"
                                    >
                                      <ArrowUp className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={idx === draftFields.length - 1}
                                      onClick={() => moveField(idx, 1)}
                                      className="p-1.5 rounded-md border border-gray-200 dark:border-dark-border text-gray-500 hover:bg-gray-50 dark:hover:bg-dark-hover disabled:opacity-30 cursor-pointer"
                                      title="Move down"
                                    >
                                      <ArrowDown className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => duplicateField(idx)}
                                      className="p-1.5 rounded-md border border-gray-200 dark:border-dark-border text-gray-500 hover:text-emerald-500 hover:bg-gray-50 dark:hover:bg-dark-hover cursor-pointer"
                                      title="Duplicate question"
                                    >
                                      <Copy className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={draftFields.length <= 1}
                                      onClick={() => removeField(idx)}
                                      className="p-1.5 rounded-md border border-red-200 dark:border-red-900/50 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-30 cursor-pointer"
                                      title="Delete question"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                  <div className="sm:col-span-2">
                                    <label className="block text-[11px] font-semibold text-gray-600 dark:text-dark-muted mb-1">
                                      Question Label *
                                    </label>
                                    <input
                                      type="text"
                                      required
                                      value={field.label}
                                      onChange={e => updateField(idx, { label: e.target.value })}
                                      placeholder="Ask your question..."
                                      className="w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-xs font-semibold text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[11px] font-semibold text-gray-600 dark:text-dark-muted mb-1">
                                      Answer Type
                                    </label>
                                    <ThemedSelect
                                      value={field.type}
                                      onChange={v => updateField(idx, { type: v as FormFieldType })}
                                      ariaLabel="Field Type"
                                      buttonClassName="w-full py-2 bg-white dark:bg-dark-bg"
                                      options={FIELD_TYPE_OPTIONS}
                                    />
                                  </div>
                                </div>

                                <div className={`grid grid-cols-1 ${supportsPlaceholder ? 'sm:grid-cols-2' : ''} gap-3`}>
                                  <div>
                                    <label className="block text-[11px] font-semibold text-gray-600 dark:text-dark-muted mb-1">
                                      Helper Subtitle (optional)
                                    </label>
                                    <input
                                      type="text"
                                      value={field.help_text || ''}
                                      onChange={e => updateField(idx, { help_text: e.target.value })}
                                      placeholder="Explain what to enter..."
                                      className="w-full px-3 py-1.5 rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-xs text-gray-700 dark:text-dark-text focus:outline-none focus:ring-2 focus:ring-emerald-500"
                                    />
                                  </div>
                                  {supportsPlaceholder && (
                                    <div>
                                      <label className="block text-[11px] font-semibold text-gray-600 dark:text-dark-muted mb-1">
                                        Input Placeholder (optional)
                                      </label>
                                      <input
                                        type="text"
                                        value={field.placeholder || ''}
                                        onChange={e => updateField(idx, { placeholder: e.target.value })}
                                        placeholder="e.g. Type your answer..."
                                        className="w-full px-3 py-1.5 rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-xs text-gray-700 dark:text-dark-text focus:outline-none focus:ring-2 focus:ring-emerald-500"
                                      />
                                    </div>
                                  )}
                                </div>

                                {/* Visual Options Builder (individual rows, no commas needed) */}
                                {hasOptions && (
                                  <div className="space-y-2 pt-1">
                                    <div className="flex items-center justify-between">
                                      <label className="text-[11px] font-semibold text-gray-600 dark:text-dark-muted">
                                        Choices ({(field.options || []).length})
                                      </label>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const opts = field.options || [];
                                          updateField(idx, { options: [...opts, `Option ${opts.length + 1}`] });
                                        }}
                                        className="inline-flex items-center space-x-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                                      >
                                        <Plus className="w-3 h-3" />
                                        <span>Add option</span>
                                      </button>
                                    </div>
                                    <div className="space-y-1.5">
                                      {(field.options || []).map((opt, optIdx) => (
                                        <div key={optIdx} className="flex items-center space-x-2">
                                          <span className="w-6 h-6 rounded-md border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-[10px] font-mono font-bold text-gray-500 flex items-center justify-center shrink-0">
                                            {String.fromCharCode(65 + (optIdx % 26))}
                                          </span>
                                          <input
                                            type="text"
                                            value={opt}
                                            onChange={e => {
                                              const next = [...(field.options || [])];
                                              next[optIdx] = e.target.value;
                                              updateField(idx, { options: next });
                                            }}
                                            placeholder={`Option ${optIdx + 1}`}
                                            className="flex-1 px-3 py-1.5 rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg text-xs text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                                          />
                                          <button
                                            type="button"
                                            disabled={(field.options || []).length <= 1}
                                            onClick={() => {
                                              const next = (field.options || []).filter((_, i) => i !== optIdx);
                                              updateField(idx, { options: next });
                                            }}
                                            className="p-1.5 text-gray-400 hover:text-red-500 disabled:opacity-25 cursor-pointer"
                                            title="Remove option"
                                          >
                                            <X className="w-3.5 h-3.5" />
                                          </button>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                )}

                                <div className="pt-2 border-t border-gray-100 dark:border-dark-border flex items-center justify-between">
                                  <label className="inline-flex items-center space-x-2.5 cursor-pointer">
                                    <ToggleSwitch
                                      checked={field.required}
                                      onChange={v => updateField(idx, { required: v })}
                                      ariaLabel={`Require ${field.label}`}
                                    />
                                    <span className="text-xs font-semibold text-gray-700 dark:text-dark-text">
                                      Required question
                                    </span>
                                  </label>
                                  <span className="text-[11px] font-mono text-gray-400">id: {field.id}</span>
                                </div>
                              </div>
                            );
                          })}

                          {/* Add New Question Palette */}
                          <div className="p-4 rounded-xl border border-dashed border-gray-300 dark:border-dark-border bg-gray-50/70 dark:bg-dark-surface/60 space-y-2.5">
                            <div className="text-[11px] font-bold uppercase tracking-wider text-gray-500 dark:text-dark-muted">
                              + Add Question Type
                            </div>
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                              {FIELD_TYPE_OPTIONS.map(opt => (
                                <button
                                  key={opt.value}
                                  type="button"
                                  onClick={() => addField(opt.value)}
                                  className="px-3 py-2 rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg hover:border-emerald-500 hover:text-emerald-600 dark:hover:text-emerald-400 text-left text-xs font-semibold text-gray-700 dark:text-dark-text transition-colors cursor-pointer"
                                >
                                  + {opt.label}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>
                      )}

                      {/* SECTION 2: DESIGN & THEME */}
                      {builderSection === 'design' && (
                        <div className="p-5 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-xs space-y-4">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <button
                              type="button"
                              onClick={() => setDraftDesign(prev => ({ ...prev, layout: 'conversational' }))}
                              className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                                draftDesign.layout === 'conversational'
                                  ? 'border-emerald-500 bg-emerald-50/60 dark:bg-emerald-950/30 ring-1 ring-emerald-500/30'
                                  : 'border-gray-200 dark:border-dark-border hover:border-gray-300 dark:hover:border-gray-600'
                              }`}
                            >
                              <div className="flex items-center space-x-2 text-xs font-bold text-gray-900 dark:text-white">
                                <Layers className="w-4 h-4 text-emerald-500" />
                                <span>Modern Look (Slides Style)</span>
                              </div>
                              <p className="text-[11px] text-gray-500 dark:text-dark-muted mt-1">
                                One focused question at a time with progress bar &amp; Enter-key flow.
                              </p>
                            </button>

                            <button
                              type="button"
                              onClick={() => setDraftDesign(prev => ({ ...prev, layout: 'classic' }))}
                              className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                                draftDesign.layout === 'classic'
                                  ? 'border-emerald-500 bg-emerald-50/60 dark:bg-emerald-950/30 ring-1 ring-emerald-500/30'
                                  : 'border-gray-200 dark:border-dark-border hover:border-gray-300 dark:hover:border-gray-600'
                              }`}
                            >
                              <div className="flex items-center space-x-2 text-xs font-bold text-gray-900 dark:text-white">
                                <ListChecks className="w-4 h-4 text-emerald-500" />
                                <span>Classic Look (Modern &amp; Flat)</span>
                              </div>
                              <p className="text-[11px] text-gray-500 dark:text-dark-muted mt-1">
                                Clean flat single-page sheet showing all fields on desktop &amp; mobile.
                              </p>
                            </button>
                          </div>

                          <div className="space-y-2">
                            <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text">
                              Color Theme Gallery
                            </label>
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                              {(Object.keys(FORM_THEMES) as FormTheme[]).map(tId => {
                                const spec = FORM_THEMES[tId];
                                const active = draftDesign.theme === tId;
                                return (
                                  <button
                                    key={tId}
                                    type="button"
                                    onClick={() => setDraftDesign(prev => ({ ...prev, theme: tId }))}
                                    className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                                      active
                                        ? 'border-emerald-500 bg-emerald-50/60 dark:bg-emerald-950/30 ring-1 ring-emerald-500/30'
                                        : 'border-gray-200 dark:border-dark-border hover:border-gray-300 dark:hover:border-gray-600'
                                    }`}
                                  >
                                    <div className="flex items-center space-x-1.5 mb-1.5">
                                      <span
                                        className="w-4 h-4 rounded-full border border-black/10"
                                        style={{ backgroundColor: spec.swatchPrimary }}
                                      />
                                      <span
                                        className="w-3 h-3 rounded-full border border-black/10 opacity-85"
                                        style={{ backgroundColor: spec.swatchSecondary }}
                                      />
                                    </div>
                                    <div className="text-[11px] font-bold text-gray-900 dark:text-white truncate">
                                      {spec.name}
                                    </div>
                                    <div className="text-[10px] text-gray-500 dark:text-dark-muted truncate">
                                      {spec.tagline}
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                            <label className="flex items-center justify-between gap-2 p-3 rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50/60 dark:bg-dark-bg/50 cursor-pointer">
                              <div>
                                <div className="text-xs font-semibold text-gray-800 dark:text-white">Welcome Cover Screen</div>
                                <div className="text-[11px] text-gray-500 dark:text-dark-muted">
                                  Intro screen in Slides mode
                                </div>
                              </div>
                              <ToggleSwitch
                                id="form_welcome_screen_toggle"
                                checked={draftDesign.welcome_screen}
                                onChange={v => setDraftDesign(prev => ({ ...prev, welcome_screen: v }))}
                                ariaLabel="Welcome Cover Screen"
                              />
                            </label>
                            <div className="p-3 rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50/60 dark:bg-dark-bg/50">
                              <label className="block text-[11px] font-semibold text-gray-700 dark:text-dark-text mb-1">
                                Action Button Label (optional)
                              </label>
                              <input
                                type="text"
                                value={draftDesign.cta_text || ''}
                                onChange={e => setDraftDesign(prev => ({ ...prev, cta_text: e.target.value }))}
                                placeholder="Default: Start / Submit"
                                className="w-full px-2.5 py-1 rounded-md border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-surface text-xs text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                              />
                            </div>
                          </div>
                        </div>
                      )}

                      {/* SECTION 3: SETTINGS & ACCESS */}
                      {builderSection === 'settings' && (
                        <div className="p-5 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-xs space-y-4">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div>
                              <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1">
                                Form Title *
                              </label>
                              <input
                                type="text"
                                required
                                value={draftTitle}
                                onChange={e => setDraftTitle(e.target.value)}
                                className="w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-xs text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1">
                                Confirmation Message
                              </label>
                              <input
                                type="text"
                                value={draftConfirmMsg}
                                onChange={e => setDraftConfirmMsg(e.target.value)}
                                className="w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-xs text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                              />
                            </div>
                          </div>

                          <div>
                            <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1">
                              Description
                            </label>
                            <textarea
                              rows={3}
                              value={draftDescription}
                              onChange={e => setDraftDescription(e.target.value)}
                              placeholder="Instructions for respondents..."
                              className="w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-xs text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                            />
                          </div>

                          <div className="space-y-2.5 pt-1">
                            <label className="flex items-center justify-between gap-2 p-3 rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50/60 dark:bg-dark-bg/50 cursor-pointer">
                              <span className="text-xs font-semibold text-gray-800 dark:text-white">Accepting Responses</span>
                              <ToggleSwitch
                                id="form_is_open_toggle"
                                checked={draftIsOpen}
                                onChange={setDraftIsOpen}
                                ariaLabel="Accepting Responses"
                              />
                            </label>
                            <label className="flex items-center justify-between gap-2 p-3 rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50/60 dark:bg-dark-bg/50 cursor-pointer">
                              <span className="text-xs font-semibold text-gray-800 dark:text-white">Require Sign-in</span>
                              <ToggleSwitch
                                id="form_require_auth_toggle"
                                checked={draftRequireAuth}
                                onChange={v => {
                                  setDraftRequireAuth(v);
                                  if (!v) setDraftOnePerUser(false);
                                }}
                                ariaLabel="Require Sign-in"
                              />
                            </label>
                            <label className="flex items-center justify-between gap-2 p-3 rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50/60 dark:bg-dark-bg/50 cursor-pointer">
                              <span className="text-xs font-semibold text-gray-800 dark:text-white">Limit 1 Per User</span>
                              <ToggleSwitch
                                id="form_one_per_user_toggle"
                                disabled={!draftRequireAuth}
                                checked={draftRequireAuth && draftOnePerUser}
                                onChange={setDraftOnePerUser}
                                ariaLabel="Limit 1 Per User"
                              />
                            </label>
                          </div>

                          <div className="pt-3 border-t border-gray-100 dark:border-dark-border flex items-center justify-between">
                            <span className="text-[11px] text-gray-500 dark:text-dark-muted">
                              Git commits in <code className="font-mono">{selectedForm.owner_name}/{selectedForm.repo_name}</code> remain in history.
                            </span>
                            <button
                              type="button"
                              onClick={handleDeleteForm}
                              className="inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 text-xs font-semibold cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Delete Form</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* RIGHT LIVE PREVIEW PANE (Real-time WYSIWYG beside builder) */}
                    <div className="xl:col-span-5 xl:sticky xl:top-4 space-y-2.5">
                      <div className="flex items-center justify-between px-1">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-gray-500 dark:text-dark-muted flex items-center space-x-1.5">
                          <Eye className="w-3.5 h-3.5 text-emerald-500" />
                          <span>Live Interactive Preview</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setPreviewAnswers({});
                            setPreviewSubmittedMsg('');
                            setPreviewSeed(s => s + 1);
                          }}
                          className="inline-flex items-center space-x-1 text-[11px] font-semibold text-gray-500 hover:text-emerald-500 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Restart</span>
                        </button>
                      </div>
                      <ModernFormExperience
                        key={`side-${selectedForm.id}-${previewSeed}-${draftDesign.layout}-${draftDesign.theme}`}
                        isPreview
                        form={{
                          ...selectedForm,
                          title: draftTitle || selectedForm.title,
                          description: draftDescription,
                          fields: draftFields,
                          design: draftDesign,
                          is_open: draftIsOpen,
                          require_auth: draftRequireAuth,
                          one_per_user: draftOnePerUser,
                          confirm_message: draftConfirmMsg,
                        }}
                        answers={previewAnswers}
                        onChange={(fid, v) => setPreviewAnswers(prev => ({ ...prev, [fid]: v }))}
                        onSubmit={() => {
                          setPreviewSubmittedMsg(
                            draftConfirmMsg || 'Preview complete! Real submissions sync directly to your private Git repo.'
                          );
                        }}
                        submittedMsg={previewSubmittedMsg}
                        onReset={() => {
                          setPreviewAnswers({});
                          setPreviewSubmittedMsg('');
                        }}
                        user={user}
                      />
                    </div>
                  </div>
                </form>
              )}

              {/* TAB 2: LIVE PREVIEW */}
              {activeTab === 'preview' && (
                <div className="space-y-4">
                  <div className="p-3.5 rounded-xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/40 dark:bg-emerald-950/20 text-xs text-emerald-800 dark:text-emerald-300 flex flex-wrap items-center justify-between gap-3">
                    <span>
                      Live interactive preview for <strong>{draftTitle || selectedForm.title}</strong>
                    </span>
                    <div className="flex items-center space-x-2">
                      <div className="inline-flex items-center p-0.5 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-white/80 dark:bg-dark-surface">
                        <button
                          type="button"
                          onClick={() => setPreviewViewport('desktop')}
                          className={`inline-flex items-center space-x-1 px-2 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                            previewViewport === 'desktop'
                              ? 'bg-emerald-600 text-white'
                              : 'text-gray-600 dark:text-dark-muted'
                          }`}
                        >
                          <Monitor className="w-3 h-3" />
                          <span>Desktop</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreviewViewport('mobile')}
                          className={`inline-flex items-center space-x-1 px-2 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                            previewViewport === 'mobile'
                              ? 'bg-emerald-600 text-white'
                              : 'text-gray-600 dark:text-dark-muted'
                          }`}
                        >
                          <Smartphone className="w-3 h-3" />
                          <span>Mobile</span>
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setPreviewAnswers({});
                          setPreviewSubmittedMsg('');
                          setPreviewSeed(s => s + 1);
                        }}
                        className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-white/80 dark:bg-dark-surface text-[11px] font-semibold cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Restart</span>
                      </button>
                      <a
                        href={`/f/${selectedForm.owner_name}/${selectedForm.slug}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-bold underline ml-1"
                      >
                        Open live public form &rarr;
                      </a>
                    </div>
                  </div>
                  <div className={previewViewport === 'mobile' ? 'max-w-[400px] mx-auto transition-all duration-300' : 'w-full transition-all duration-300'}>
                    <ModernFormExperience
                      key={`${selectedForm.id}-${previewSeed}`}
                      isPreview
                      form={{
                        ...selectedForm,
                        title: draftTitle || selectedForm.title,
                        description: draftDescription,
                        fields: draftFields,
                        design: draftDesign,
                        is_open: draftIsOpen,
                        require_auth: draftRequireAuth,
                        one_per_user: draftOnePerUser,
                        confirm_message: draftConfirmMsg,
                      }}
                      answers={previewAnswers}
                      onChange={(fid, v) => setPreviewAnswers(prev => ({ ...prev, [fid]: v }))}
                      onSubmit={() => {
                        setPreviewSubmittedMsg(
                          draftConfirmMsg || 'Preview complete! Real submissions sync directly to your private Git repo.'
                        );
                      }}
                      submittedMsg={previewSubmittedMsg}
                      onReset={() => {
                        setPreviewAnswers({});
                        setPreviewSubmittedMsg('');
                      }}
                      user={user}
                    />
                  </div>
                </div>
              )}

              {/* TAB 3: FULL-WIDTH TABULAR DATA VIEW */}
              {activeTab === 'responses' && (
                <div className="space-y-3">
                  {/* Unified Spreadsheet Toolbar (Search, Filters, Columns, Density, Export) */}
                  <div className="p-3 sm:p-4 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-xs space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/20 font-semibold text-emerald-700 dark:text-emerald-300">
                          <span className="font-mono font-bold">{processedSubmissions.length}</span>
                          <span>
                            {processedSubmissions.length === totalSubmissions
                              ? totalSubmissions === 1
                                ? 'Row'
                                : 'Rows'
                              : `of ${totalSubmissions} Rows`}
                          </span>
                        </span>
                        <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-lg bg-gray-100 dark:bg-dark-bg border border-gray-200 dark:border-dark-border font-semibold text-gray-700 dark:text-dark-text">
                          <span className="font-mono font-bold">{visibleFields.length}</span>
                          <span>
                            {hiddenColumns.length > 0 ? `/ ${selectedForm.fields.length} Columns` : 'Columns'}
                          </span>
                        </span>
                        <a
                          href={`/${selectedForm.owner_name}/${selectedForm.repo_name}/blob/main/forms/${selectedForm.slug}/responses.csv`}
                          className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-lg bg-gray-100 dark:bg-dark-bg border border-gray-200 dark:border-dark-border font-mono text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
                          title="Open synced CSV file in private Git repo"
                        >
                          <GitBranch className="w-3 h-3" />
                          <span>forms/{selectedForm.slug}/responses.csv</span>
                        </a>
                      </div>

                      {(responseQuery || activeColumnFilterCount > 0 || sortCol || hiddenColumns.length > 0) && (
                        <button
                          type="button"
                          onClick={clearTableControls}
                          className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg text-[11px] font-bold text-rose-600 dark:text-rose-400 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/20 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Reset view</span>
                        </button>
                      )}
                    </div>

                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
                      {/* Instant Global Search */}
                      <div className="relative flex-1 min-w-[220px]">
                        <Search className="w-4 h-4 text-gray-400 absolute left-3 top-2" />
                        <input
                          type="text"
                          value={responseQuery}
                          onChange={e => setResponseQuery(e.target.value)}
                          onKeyDown={e => {
                            if (e.key === 'Enter') loadResponses(selectedForm, responseQuery);
                          }}
                          placeholder="Search across all columns, answers, IDs, or usernames..."
                          aria-label="Search table responses"
                          className="w-full pl-9 pr-8 py-1.5 text-xs rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        />
                        {responseQuery && (
                          <button
                            type="button"
                            onClick={() => setResponseQuery('')}
                            className="absolute right-2.5 top-2 text-gray-400 hover:text-gray-700 dark:hover:text-white cursor-pointer"
                            aria-label="Clear search"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      {/* Controls & Export */}
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setShowColumnFilters(v => !v)}
                          className={`inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                            showColumnFilters || activeColumnFilterCount > 0
                              ? 'border-emerald-500/50 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                              : 'border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-hover'
                          }`}
                        >
                          <Filter className="w-3.5 h-3.5" />
                          <span>Column Filters</span>
                          {activeColumnFilterCount > 0 && (
                            <span className="px-1.5 py-0.2 rounded-full bg-emerald-600 text-white text-[10px] font-bold">
                              {activeColumnFilterCount}
                            </span>
                          )}
                        </button>

                        <div className="relative">
                          <button
                            type="button"
                            onClick={() => setShowColumnPicker(v => !v)}
                            className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-xs font-semibold text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-hover cursor-pointer"
                          >
                            <Columns className="w-3.5 h-3.5" />
                            <span>Columns</span>
                          </button>
                          {showColumnPicker && (
                            <div className="absolute right-0 mt-1.5 w-60 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-2xl p-2.5 z-40 space-y-1.5">
                              <div className="flex items-center justify-between pb-1.5 border-b border-gray-100 dark:border-dark-border">
                                <span className="text-[11px] font-bold uppercase text-gray-500 dark:text-dark-muted">
                                  Visible Columns
                                </span>
                                {hiddenColumns.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => setHiddenColumns([])}
                                    className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                                  >
                                    Show all
                                  </button>
                                )}
                              </div>
                              <div className="max-h-56 overflow-y-auto space-y-1">
                                {selectedForm.fields.map(f => {
                                  const visible = !hiddenColumns.includes(f.id);
                                  return (
                                    <label
                                      key={f.id}
                                      className="flex items-center space-x-2 px-2 py-1 rounded-lg hover:bg-gray-50 dark:hover:bg-dark-hover text-xs text-gray-800 dark:text-gray-200 cursor-pointer"
                                    >
                                      <input
                                        type="checkbox"
                                        checked={visible}
                                        onChange={() => toggleColumnVisibility(f.id)}
                                        className="rounded text-emerald-600 focus:ring-emerald-500"
                                      />
                                      <span className="truncate">{f.label}</span>
                                    </label>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => setDenseRows(v => !v)}
                          className={`inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                            denseRows
                              ? 'border-emerald-500/50 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                              : 'border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-hover'
                          }`}
                          title="Toggle row density"
                        >
                          <Rows3 className="w-3.5 h-3.5" />
                          <span>{denseRows ? 'Compact' : 'Comfort'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => loadResponses(selectedForm, responseQuery)}
                          className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-xs font-semibold text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-hover cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Refresh</span>
                        </button>
                        <a
                          href={api.getFormExportUrl(selectedForm.owner_name, selectedForm.slug, 'csv')}
                          className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-xs font-semibold text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-hover"
                        >
                          <Download className="w-3.5 h-3.5 text-emerald-500" />
                          <span>CSV</span>
                        </a>
                        <a
                          href={api.getFormExportUrl(selectedForm.owner_name, selectedForm.slug, 'json')}
                          className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-xs font-semibold text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-hover"
                        >
                          <Download className="w-3.5 h-3.5 text-blue-500" />
                          <span>JSON</span>
                        </a>
                      </div>
                    </div>
                  </div>

                  {/* Spreadsheet Data Grid */}
                  <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-sm overflow-hidden">
                    {loadingResponses ? (
                      <div className="py-20 text-center text-xs text-gray-400 flex items-center justify-center space-x-2">
                        <Loader2 className="w-5 h-5 animate-spin text-emerald-500" />
                        <span>Loading table data...</span>
                      </div>
                    ) : submissions.length === 0 ? (
                      <div className="py-20 text-center space-y-2 text-xs text-gray-500 dark:text-dark-muted">
                        <Table className="w-9 h-9 text-gray-300 dark:text-dark-border mx-auto" />
                        <p className="font-semibold text-gray-700 dark:text-white">No responses recorded yet</p>
                        <p>
                          Share <code className="font-mono">/f/{selectedForm.owner_name}/{selectedForm.slug}</code> to start collecting rows.
                        </p>
                      </div>
                    ) : (
                      <div className="overflow-auto max-h-[calc(100vh-260px)] min-h-[340px]">
                        <table className="min-w-full border-collapse text-xs">
                          <thead className="sticky top-0 z-20 bg-gray-50/95 dark:bg-[#131820]/95 backdrop-blur-md shadow-[0_1px_0_0_rgba(0,0,0,0.08)] dark:shadow-[0_1px_0_0_rgba(255,255,255,0.08)]">
                            {/* Row 1: Clickable Sortable Column Headers */}
                            <tr className="divide-x divide-gray-200/80 dark:divide-dark-border/80">
                              <th className="sticky left-0 z-30 bg-gray-50 dark:bg-[#131820] px-2.5 py-2.5 text-left whitespace-nowrap w-14 border-r border-gray-200/80 dark:border-dark-border/80">
                                <button
                                  type="button"
                                  onClick={() => toggleSort('__id')}
                                  className="inline-flex items-center space-x-1 font-bold uppercase tracking-wider text-gray-600 dark:text-gray-300 hover:text-emerald-600 dark:hover:text-emerald-400 cursor-pointer"
                                >
                                  <span>#</span>
                                  {sortCol === '__id' ? (
                                    sortDir === 'asc' ? (
                                      <ArrowUp className="w-3.5 h-3.5 text-emerald-500" />
                                    ) : (
                                      <ArrowDown className="w-3.5 h-3.5 text-emerald-500" />
                                    )
                                  ) : (
                                    <ArrowUpDown className="w-3 h-3 opacity-35" />
                                  )}
                                </button>
                              </th>

                              <th className="px-3 py-2.5 text-left whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => toggleSort('__created_at')}
                                  className="inline-flex items-center space-x-1 font-bold uppercase tracking-wider text-gray-600 dark:text-gray-300 hover:text-emerald-600 dark:hover:text-emerald-400 cursor-pointer"
                                >
                                  <span>Submitted At</span>
                                  {sortCol === '__created_at' ? (
                                    sortDir === 'asc' ? (
                                      <ArrowUp className="w-3.5 h-3.5 text-emerald-500" />
                                    ) : (
                                      <ArrowDown className="w-3.5 h-3.5 text-emerald-500" />
                                    )
                                  ) : (
                                    <ArrowUpDown className="w-3 h-3 opacity-35" />
                                  )}
                                </button>
                              </th>

                              <th className="px-3 py-2.5 text-left whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => toggleSort('__user')}
                                  className="inline-flex items-center space-x-1 font-bold uppercase tracking-wider text-gray-600 dark:text-gray-300 hover:text-emerald-600 dark:hover:text-emerald-400 cursor-pointer"
                                >
                                  <span>User</span>
                                  {sortCol === '__user' ? (
                                    sortDir === 'asc' ? (
                                      <ArrowUp className="w-3.5 h-3.5 text-emerald-500" />
                                    ) : (
                                      <ArrowDown className="w-3.5 h-3.5 text-emerald-500" />
                                    )
                                  ) : (
                                    <ArrowUpDown className="w-3 h-3 opacity-35" />
                                  )}
                                </button>
                              </th>

                              {visibleFields.map(f => (
                                <th key={f.id} className="px-3 py-2.5 text-left whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={() => toggleSort(f.id)}
                                    className={`inline-flex items-center space-x-1.5 font-bold uppercase tracking-wider cursor-pointer transition-colors ${
                                      sortCol === f.id
                                        ? 'text-emerald-600 dark:text-emerald-400'
                                        : 'text-gray-700 dark:text-gray-200 hover:text-emerald-600 dark:hover:text-emerald-400'
                                    }`}
                                  >
                                    <span>{f.label}</span>
                                    {sortCol === f.id ? (
                                      sortDir === 'asc' ? (
                                        <ArrowUp className="w-3.5 h-3.5 text-emerald-500" />
                                      ) : (
                                        <ArrowDown className="w-3.5 h-3.5 text-emerald-500" />
                                      )
                                    ) : (
                                      <ArrowUpDown className="w-3 h-3 opacity-35" />
                                    )}
                                  </button>
                                </th>
                              ))}

                              <th className="sticky right-0 z-30 bg-gray-50 dark:bg-[#131820] px-2.5 py-2.5 text-right font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider whitespace-nowrap border-l border-gray-200/80 dark:border-dark-border/80 shadow-[-6px_0_12px_-6px_rgba(0,0,0,0.22)]">
                                Actions
                              </th>
                            </tr>

                            {/* Row 2: Per-Column Inline Filters */}
                            {showColumnFilters && (
                              <tr className="divide-x divide-gray-200/80 dark:divide-dark-border/80 bg-gray-100/70 dark:bg-[#0e1218] border-t border-gray-200 dark:border-dark-border">
                                <th className="sticky left-0 z-30 bg-gray-100 dark:bg-[#0e1218] px-2 py-1.5 font-normal">
                                  <input
                                    type="text"
                                    value={columnFilters.__id || ''}
                                    onChange={e => setColumnFilters(prev => ({ ...prev, __id: e.target.value }))}
                                    placeholder="#"
                                    aria-label="Filter by ID"
                                    className="w-11 px-2 py-1 text-[11px] font-mono rounded-md border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-surface text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                                  />
                                </th>
                                <th className="px-2 py-1.5 font-normal">
                                  <input
                                    type="text"
                                    value={columnFilters.__created_at || ''}
                                    onChange={e => setColumnFilters(prev => ({ ...prev, __created_at: e.target.value }))}
                                    placeholder="Filter date..."
                                    aria-label="Filter Submitted At"
                                    className="w-full min-w-[85px] px-2 py-1 text-[11px] rounded-md border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-surface text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                                  />
                                </th>
                                <th className="px-2 py-1.5 font-normal">
                                  <ThemedSelect
                                    value={columnFilters.__user || ''}
                                    onChange={v => setColumnFilters(prev => ({ ...prev, __user: v }))}
                                    ariaLabel="Filter by User"
                                    buttonClassName="w-full min-w-[82px] py-1 px-2 text-[11px] bg-white dark:bg-dark-surface"
                                    options={uniqueUserFilterOptions}
                                  />
                                </th>
                                {visibleFields.map(f => {
                                  const selectOpts = fieldFilterOptions[f.id];
                                  return (
                                    <th key={f.id} className="px-2 py-1.5 font-normal">
                                      {selectOpts ? (
                                        <ThemedSelect
                                          value={columnFilters[f.id] || ''}
                                          onChange={v => setColumnFilters(prev => ({ ...prev, [f.id]: v }))}
                                          ariaLabel={`Filter ${f.label}`}
                                          buttonClassName="w-full min-w-[80px] py-1 px-2 text-[11px] bg-white dark:bg-dark-surface"
                                          options={selectOpts}
                                        />
                                      ) : (
                                        <input
                                          type="text"
                                          value={columnFilters[f.id] || ''}
                                          onChange={e => setColumnFilters(prev => ({ ...prev, [f.id]: e.target.value }))}
                                          placeholder={`Filter...`}
                                          aria-label={`Filter ${f.label}`}
                                          className="w-full min-w-[80px] px-2 py-1 text-[11px] rounded-md border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-surface text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                                        />
                                      )}
                                    </th>
                                  );
                                })}
                                <th className="sticky right-0 z-30 bg-gray-100 dark:bg-[#0e1218] px-2 py-1.5 font-normal text-right border-l border-gray-200/80 dark:border-dark-border/80 shadow-[-6px_0_12px_-6px_rgba(0,0,0,0.22)]">
                                  {activeColumnFilterCount > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => setColumnFilters({})}
                                      className="text-[10px] font-bold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                                    >
                                      Clear
                                    </button>
                                  )}
                                </th>
                              </tr>
                            )}
                          </thead>

                          <tbody className="divide-y divide-gray-200/70 dark:divide-dark-border/70">
                            {processedSubmissions.length === 0 ? (
                              <tr>
                                <td
                                  colSpan={4 + visibleFields.length}
                                  className="py-12 text-center text-xs text-gray-500 dark:text-dark-muted"
                                >
                                  <div className="space-y-2">
                                    <p className="font-semibold text-gray-700 dark:text-white">
                                      No rows match your current search or column filters
                                    </p>
                                    <button
                                      type="button"
                                      onClick={clearTableControls}
                                      className="text-emerald-600 dark:text-emerald-400 font-bold hover:underline cursor-pointer"
                                    >
                                      Clear filters &rarr;
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            ) : (
                              processedSubmissions.map((sub, rIdx) => {
                                const rowPad = denseRows ? 'py-1.5' : 'py-2.5';
                                const stripeBg =
                                  rIdx % 2 === 1
                                    ? 'bg-gray-50/45 dark:bg-white/[0.015]'
                                    : 'bg-white dark:bg-dark-surface';
                                return (
                                  <tr
                                    key={sub.id}
                                    onClick={() => setInspectRow(sub)}
                                    className={`group ${stripeBg} hover:bg-emerald-50/45 dark:hover:bg-emerald-950/25 cursor-pointer transition-colors divide-x divide-gray-200/60 dark:divide-dark-border/50`}
                                  >
                                    <td
                                      className={`sticky left-0 z-10 px-2.5 ${rowPad} font-mono font-bold text-gray-500 dark:text-gray-400 whitespace-nowrap bg-white dark:bg-dark-surface group-hover:bg-emerald-50/80 dark:group-hover:bg-[#11221c]`}
                                    >
                                      #{sub.id}
                                    </td>
                                    <td className={`px-3 ${rowPad} text-gray-500 dark:text-gray-400 whitespace-nowrap tabular-nums`}>
                                      {new Date(sub.created_at).toLocaleString()}
                                    </td>
                                    <td className={`px-3 ${rowPad} font-mono text-gray-700 dark:text-gray-200 whitespace-nowrap`}>
                                      {sub.submitter_username && sub.submitter_username !== 'anonymous'
                                        ? `@${sub.submitter_username}`
                                        : 'anonymous'}
                                    </td>
                                    {visibleFields.map(f => (
                                      <td
                                        key={f.id}
                                        className={`px-3 ${rowPad} max-w-[210px] truncate`}
                                        title={formatCell(sub.answers?.[f.id])}
                                      >
                                        {renderDataCell(f, sub.answers?.[f.id])}
                                      </td>
                                    ))}
                                    <td
                                      className={`sticky right-0 z-10 px-2.5 ${rowPad} text-right whitespace-nowrap bg-white dark:bg-dark-surface group-hover:bg-emerald-50/80 dark:group-hover:bg-[#11221c] border-l border-gray-200/80 dark:border-dark-border/80 shadow-[-6px_0_12px_-6px_rgba(0,0,0,0.22)]`}
                                      onClick={e => e.stopPropagation()}
                                    >
                                      <div className="inline-flex items-center space-x-1">
                                        <button
                                          type="button"
                                          onClick={() => setInspectRow(sub)}
                                          className="p-1 text-gray-400 hover:text-emerald-600 dark:hover:text-emerald-400 rounded cursor-pointer"
                                          title="Inspect full row"
                                        >
                                          <Eye className="w-3.5 h-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleDeleteSubmission(sub.id)}
                                          className="p-1 text-gray-400 hover:text-red-500 rounded cursor-pointer"
                                          title="Delete response"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })
                            )}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              )}
          </section>
        )}
      </div>

      {/* New Form Creation Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-black/60 dark:bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-dark-surface border border-gray-200 dark:border-dark-border rounded-xl max-w-lg w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-gray-200 dark:border-dark-border pb-3">
              <div className="flex items-center space-x-2">
                <ClipboardList className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                <h3 className="text-base font-bold text-gray-900 dark:text-white">Create ProGit Form</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="text-gray-400 hover:text-gray-600 dark:hover:text-white p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateForm} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1.5 uppercase tracking-wider">
                  Starter Template
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {STARTER_PRESETS.map(p => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => applyPreset(p.id)}
                      className={`p-2.5 rounded-lg border text-left text-xs transition-colors cursor-pointer ${
                        createPresetId === p.id
                          ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 font-bold'
                          : 'border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-gray-700 dark:text-dark-text'
                      }`}
                    >
                      {p.name}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1">
                    Owner Space
                  </label>
                  <ThemedSelect
                    value={createOwner}
                    onChange={setCreateOwner}
                    ariaLabel="Form Owner"
                    buttonClassName="w-full py-2 bg-white dark:bg-dark-bg"
                    options={[
                      { value: user.username, label: `${user.username} (personal)` },
                      ...orgs.map(o => ({ value: o.name, label: `${o.name} (org)` })),
                    ]}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1">
                    URL Slug (Optional)
                  </label>
                  <input
                    type="text"
                    value={createSlug}
                    onChange={e => setCreateSlug(e.target.value)}
                    placeholder="auto-from-title"
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-900 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1.5 uppercase tracking-wider">
                  Share Look (Presentation Style)
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setCreateLayout('conversational')}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      createLayout === 'conversational'
                        ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30 ring-1 ring-emerald-500/30'
                        : 'border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg'
                    }`}
                  >
                    <div className="flex items-center space-x-2 text-xs font-bold text-gray-900 dark:text-white">
                      <Layers className="w-4 h-4 text-emerald-500" />
                      <span>Modern Look (Slides Style)</span>
                    </div>
                    <p className="text-[11px] text-gray-500 dark:text-dark-muted mt-1">
                      One question per slide with progress bar &amp; mobile swipe/tap flow.
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCreateLayout('classic')}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      createLayout === 'classic'
                        ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30 ring-1 ring-emerald-500/30'
                        : 'border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg'
                    }`}
                  >
                    <div className="flex items-center space-x-2 text-xs font-bold text-gray-900 dark:text-white">
                      <ListChecks className="w-4 h-4 text-emerald-500" />
                      <span>Classic Look (Modern &amp; Flat)</span>
                    </div>
                    <p className="text-[11px] text-gray-500 dark:text-dark-muted mt-1">
                      Clean flat single-page sheet showing all fields on desktop &amp; mobile.
                    </p>
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1">
                  Form Title *
                </label>
                <input
                  type="text"
                  required
                  value={createTitle}
                  onChange={e => setCreateTitle(e.target.value)}
                  placeholder="e.g. Q4 Feedback Form"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1">
                  Description
                </label>
                <textarea
                  rows={2}
                  value={createDescription}
                  onChange={e => setCreateDescription(e.target.value)}
                  placeholder="Optional summary..."
                  className="w-full px-3 py-2 text-xs rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-900 dark:text-white"
                />
              </div>

              <div className="p-2.5 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/50 text-[11px] text-emerald-800 dark:text-emerald-300">
                Responses will automatically sync to private repository <strong className="font-mono">{createOwner || user.username}/progit-forms</strong>.
              </div>

              <div className="flex justify-end space-x-2 pt-3 border-t border-gray-200 dark:border-dark-border">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 text-xs font-semibold rounded-lg border border-gray-300 dark:border-dark-border text-gray-700 dark:text-dark-text cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-4 py-2 text-xs font-bold rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white cursor-pointer"
                >
                  {creating ? 'Creating...' : 'Create Form'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Row Detail Modal with Prev/Next navigation */}
      {inspectRow && selectedForm && (
        <div className="fixed inset-0 z-50 bg-black/60 dark:bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-dark-surface border border-gray-200 dark:border-dark-border rounded-xl max-w-xl w-full max-h-[85vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-dark-border">
              <div>
                <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                  Response #{inspectRow.id}
                </h3>
                <p className="text-[11px] text-gray-500 dark:text-dark-muted">
                  Submitted {new Date(inspectRow.created_at).toLocaleString()} by{' '}
                  <span className="font-mono">{inspectRow.submitter_username || 'anonymous'}</span>
                </p>
              </div>
              <div className="flex items-center space-x-1.5">
                <button
                  type="button"
                  disabled={inspectRowIndex <= 0}
                  onClick={() => {
                    if (inspectRowIndex > 0) setInspectRow(processedSubmissions[inspectRowIndex - 1]);
                  }}
                  className="p-1.5 rounded-lg border border-gray-200 dark:border-dark-border text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-dark-hover disabled:opacity-30 cursor-pointer"
                  title="Previous response"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={inspectRowIndex < 0 || inspectRowIndex >= processedSubmissions.length - 1}
                  onClick={() => {
                    if (inspectRowIndex >= 0 && inspectRowIndex < processedSubmissions.length - 1) {
                      setInspectRow(processedSubmissions[inspectRowIndex + 1]);
                    }
                  }}
                  className="p-1.5 rounded-lg border border-gray-200 dark:border-dark-border text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-dark-hover disabled:opacity-30 cursor-pointer"
                  title="Next response"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setInspectRow(null)}
                  className="text-gray-400 hover:text-gray-600 dark:hover:text-white p-1.5 ml-1 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-6 overflow-y-auto space-y-3 text-xs">
              {selectedForm.fields.map(f => (
                <div key={f.id} className="p-3 rounded-lg bg-gray-50 dark:bg-dark-bg border border-gray-200 dark:border-dark-border space-y-1.5">
                  <div className="font-bold text-gray-500 dark:text-dark-muted uppercase text-[10px]">
                    {f.label}
                  </div>
                  <div className="text-gray-900 dark:text-white whitespace-pre-wrap">
                    {renderDataCell(f, inspectRow.answers?.[f.id])}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
