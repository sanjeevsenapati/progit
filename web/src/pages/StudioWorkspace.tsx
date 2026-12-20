import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, StudioHistoryEntry, StudioItem } from '../lib/api';
import { useAuth } from '../lib/theme';
import { usePlatformFeatures } from '../lib/useFeatures';
import { navigate } from '../lib/router';
import { MarkdownViewer } from '../components/MarkdownViewer';
import { StudioFileViewer } from '../components/StudioFileViewer';
import { ToggleSwitch } from '../components/ToggleSwitch';
import { ThemedSelect } from '../components/ThemedSelect';
import {
  createDefaultMarpMarkdown,
  createDefaultSlides,
  DECK_THEMES,
  DeckPresenterModal,
  DeckSlide,
  markdownToSlides,
  parseDeckSlides,
  parseMarpDeck,
  SlideCanvas,
  SlideLayout,
} from '../components/DeckPresenter';
import {
  enqueueSyncOp,
  getForceOfflinePref,
  itemKey,
  listCachedItems,
  listSyncQueue,
  OfflineCachedItem,
  OfflineSyncOp,
  putCachedItem,
  removeCachedItem,
  removeSyncOp,
  setForceOfflinePref,
} from '../lib/offlineStudio';
import { showToast } from '../components/ModalDialog';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  Bold,
  BookOpen,
  Check,
  CheckSquare,
  Cloud,
  CloudOff,
  Code,
  Copy,
  Eye,
  FileText,
  Folder,
  Globe,
  Heading1,
  Heading2,
  History,
  Italic,
  List,
  Loader2,
  Lock,
  Pin,
  PinOff,
  Play,
  Plus,
  Presentation,
  Quote,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Share2,
  Sparkles,
  Table,
  Trash2,
  Upload,
  Wifi,
  WifiOff,
} from 'lucide-react';

interface StudioWorkspaceProps {
  initialOwner?: string;
  initialSlug?: string;
}

type DirectoryTab = 'all' | 'doc' | 'deck' | 'file' | 'offline' | 'pending';

const DEFAULT_DOC_CONTENT = `# Executive Summary

Write clearly with headings, checklists, tables, and callouts. Everything saves cleanly to your private Git history and can be pinned for offline use.

## Key Objectives
- [x] Draft proposal and align stakeholders
- [ ] Review metrics and timeline
- [ ] Share final summary with team

## Milestones
| Phase | Owner | Target | Status |
| :--- | :--- | :--- | :--- |
| Discovery | @admin | Week 1 | Complete |
| Rollout | Team | Week 2 | In Progress |
`;

export const StudioWorkspace: React.FC<StudioWorkspaceProps> = ({ initialOwner, initialSlug }) => {
  const { user } = useAuth();
  const features = usePlatformFeatures();

  const [browserOnline, setBrowserOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [forceOffline, setForceOffline] = useState(() => getForceOfflinePref());
  const isOffline = !browserOnline || forceOffline;

  const [items, setItems] = useState<OfflineCachedItem[]>([]);
  const [queue, setQueue] = useState<OfflineSyncOp[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);

  // Directory filters
  const [tab, setTab] = useState<DirectoryTab>('all');
  const [folderFilter, setFolderFilter] = useState('all');
  const [search, setSearch] = useState('');

  // Active editor state
  const [selectedKey, setSelectedKey] = useState<string | null>(
    initialOwner && initialSlug ? itemKey(initialOwner, initialSlug) : null
  );
  const [draftTitle, setDraftTitle] = useState('');
  const [draftSummary, setDraftSummary] = useState('');
  const [draftFolder, setDraftFolder] = useState('General');
  const [draftContent, setDraftContent] = useState('');
  const [draftTheme, setDraftTheme] = useState('emerald');
  const [draftPublic, setDraftPublic] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  // Doc view mode
  const [docViewMode, setDocViewMode] = useState<'write' | 'split' | 'preview'>('split');
  const docTextareaRef = useRef<HTMLTextAreaElement>(null);

  // Deck state
  const [slides, setSlides] = useState<DeckSlide[]>([]);
  const [activeSlideIdx, setActiveSlideIdx] = useState(0);
  const [presenting, setPresenting] = useState(false);
  const [deckMode, setDeckMode] = useState<'visual' | 'marp'>('visual');
  const [marpSource, setMarpSource] = useState('');

  // History drawer
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyEntries, setHistoryEntries] = useState<StudioHistoryEntry[]>([]);

  // Conflict modal state
  const [conflict, setConflict] = useState<{
    op: OfflineSyncOp;
    serverItem: StudioItem;
  } | null>(null);

  const [copiedShare, setCopiedShare] = useState(false);

  useEffect(() => {
    const onOnline = () => setBrowserOnline(true);
    const onOffline = () => setBrowserOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const refreshAll = useCallback(async () => {
    setLoading(true);
    const [cachedList, queuedOps] = await Promise.all([listCachedItems(), listSyncQueue()]);
    setQueue(queuedOps);

    if (!isOffline && user) {
      try {
        const res = await api.listStudioItems();
        const serverItems = res.items || [];
        const cachedMap = new Map(cachedList.map(c => [c.key, c]));
        const queueMap = new Map(queuedOps.map(q => [q.id, q]));

        // Merge: cache server items (keeping pinnedOffline), keep any local-only queued creates, and overlay pending updates
        const merged: OfflineCachedItem[] = [];
        for (const s of serverItems) {
          const k = itemKey(s.owner_name, s.slug);
          const pending = queueMap.get(k);
          if (pending?.action === 'delete') continue;
          const prevCache = cachedMap.get(k);
          const base: OfflineCachedItem = {
            ...s,
            key: k,
            pinnedOffline: Boolean(prevCache?.pinnedOffline),
            cachedAt: prevCache?.cachedAt || new Date().toISOString(),
            isLocalOnly: false,
          };
          if (pending && pending.action === 'update') {
            base.title = pending.title;
            base.summary = pending.summary;
            base.folder = pending.folder;
            base.content = pending.content;
            base.theme = pending.theme;
            base.is_public = pending.is_public;
          }
          // Auto-refresh IndexedDB cache for pinned items or previously cached items
          if (prevCache) {
            await putCachedItem(base, prevCache.pinnedOffline, false);
          }
          merged.push(base);
        }

        // Add local-only creates not yet synced
        for (const q of queuedOps) {
          if (q.action === 'create' && !merged.some(m => m.key === q.id)) {
            const c = cachedMap.get(q.id);
            if (c) merged.unshift(c);
          }
        }

        setItems(merged);
        setLoading(false);
        return;
      } catch {
        // Fall back seamlessly to IndexedDB cache if server is unreachable
      }
    }

    setItems(
      [...cachedList].sort(
        (a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
      )
    );
    setLoading(false);
  }, [isOffline, user]);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  const selectedItem = useMemo(
    () => items.find(it => it.key === selectedKey) || null,
    [items, selectedKey]
  );

  // Sync editor fields when selectedItem changes
  useEffect(() => {
    if (!selectedItem) return;
    setDraftTitle(selectedItem.title);
    setDraftSummary(selectedItem.summary || '');
    setDraftFolder(selectedItem.folder || 'General');
    setDraftContent(selectedItem.content || '');
    setDraftTheme(selectedItem.theme || 'emerald');
    setDraftPublic(Boolean(selectedItem.is_public));
    setDirty(false);
    setHistoryOpen(false);
    if (selectedItem.kind === 'deck') {
      const raw = selectedItem.content || '';
      const isMarpText = raw.trim().length > 0 && !raw.trim().startsWith('[') && !raw.trim().startsWith('{');
      if (isMarpText) {
        setDeckMode('marp');
        setMarpSource(raw);
        const parsed = parseMarpDeck(raw, selectedItem.title);
        setSlides(parsed.slides);
        if (parsed.meta.theme) setDraftTheme(parsed.meta.theme);
      } else {
        setDeckMode('visual');
        setMarpSource(createDefaultMarpMarkdown(selectedItem.title));
        setSlides(parseDeckSlides(raw, selectedItem.title));
      }
      setActiveSlideIdx(0);
    }
    // Automatically cache opened items in IndexedDB for instant offline access
    putCachedItem(selectedItem, selectedItem.pinnedOffline, selectedItem.isLocalOnly);
  }, [selectedItem?.key]);

  const toggleWorkOffline = () => {
    const next = !forceOffline;
    setForceOffline(next);
    setForceOfflinePref(next);
    showToast(
      next
        ? 'Switched to Offline Mode — edits will save to your browser cache'
        : 'Back Online — ready to sync changes',
      'info'
    );
  };

  const syncNow = useCallback(async () => {
    if (isOffline) {
      showToast('You are currently in Offline Mode. Switch online to sync.', 'error');
      return;
    }
    const ops = await listSyncQueue();
    if (ops.length === 0) {
      showToast('Everything is already synced', 'success');
      return;
    }
    setSyncing(true);
    let syncedCount = 0;
    try {
      for (const op of ops) {
        try {
          if (op.action === 'create') {
            const res = await api.createStudioItem({
              kind: op.kind,
              title: op.title,
              slug: op.slug,
              summary: op.summary,
              folder: op.folder,
              content: op.content,
              theme: op.theme,
              is_public: op.is_public,
            });
            await removeSyncOp(op.id);
            await removeCachedItem(op.owner_name, op.slug);
            await putCachedItem(res.item, true, false);
            syncedCount++;
          } else if (op.action === 'update') {
            const res = await api.updateStudioItem(op.owner_name, op.slug, {
              title: op.title,
              summary: op.summary,
              folder: op.folder,
              content: op.content,
              theme: op.theme,
              is_public: op.is_public,
              expected_version: op.expected_version,
              commit_message: `Offline sync: ${op.title}`,
            });
            await removeSyncOp(op.id);
            await putCachedItem(res.item, true, false);
            syncedCount++;
          } else if (op.action === 'delete') {
            await api.deleteStudioItem(op.owner_name, op.slug).catch(() => {});
            await removeSyncOp(op.id);
            await removeCachedItem(op.owner_name, op.slug);
            syncedCount++;
          }
        } catch (err: any) {
          if (err?.status === 409 && err?.serverItem) {
            setConflict({ op, serverItem: err.serverItem });
            setSyncing(false);
            await refreshAll();
            return;
          }
          throw err;
        }
      }
      showToast(`Synced ${syncedCount} ${syncedCount === 1 ? 'change' : 'changes'} to ProGit`, 'success');
      await refreshAll();
    } catch (err: any) {
      showToast(err?.message || 'Sync failed', 'error');
    } finally {
      setSyncing(false);
    }
  }, [isOffline, refreshAll]);

  // Auto-sync when returning online with pending ops
  useEffect(() => {
    if (!isOffline && queue.length > 0 && !syncing && !conflict) {
      syncNow();
    }
  }, [isOffline]);

  const handleCreate = async (kind: 'doc' | 'deck') => {
    if (!user) return;
    const title = kind === 'doc' ? 'Untitled Document' : 'Untitled Presentation';
    const initialSlides = createDefaultSlides(title);
    const content = kind === 'doc' ? DEFAULT_DOC_CONTENT : JSON.stringify(initialSlides, null, 2);

    if (isOffline) {
      const slug = `${kind}-${Date.now()}`;
      const now = new Date().toISOString();
      const localItem: OfflineCachedItem = {
        id: -Date.now(),
        owner_id: user.id,
        owner_name: user.username,
        repo_id: 0,
        repo_name: 'progit-docs',
        slug,
        kind,
        title,
        summary: '',
        folder: 'General',
        content,
        theme: 'emerald',
        is_public: false,
        version: 1,
        created_at: now,
        updated_at: now,
        key: itemKey(user.username, slug),
        pinnedOffline: true,
        cachedAt: now,
        isLocalOnly: true,
      };
      await putCachedItem(localItem, true, true);
      await enqueueSyncOp({
        id: localItem.key,
        action: 'create',
        owner_name: user.username,
        slug,
        kind,
        title,
        summary: '',
        folder: 'General',
        content,
        theme: 'emerald',
        is_public: false,
        queuedAt: now,
      });
      await refreshAll();
      setSelectedKey(localItem.key);
      showToast('Created offline — pinned in browser cache', 'success');
      return;
    }

    try {
      const res = await api.createStudioItem({
        kind,
        title,
        folder: 'General',
        content,
        theme: 'emerald',
      });
      await putCachedItem(res.item, false, false);
      await refreshAll();
      const k = itemKey(res.item.owner_name, res.item.slug);
      setSelectedKey(k);
      navigate(`/studio/${res.item.owner_name}/${res.item.slug}`);
    } catch (err: any) {
      showToast(err?.message || 'Failed to create item', 'error');
    }
  };

  const handleUploadFile = async (file: File) => {
    if (!user) return;
    if (file.size > 10 * 1024 * 1024) {
      showToast('File size must be 10 MB or less', 'error');
      return;
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Failed to read file'));
      reader.readAsDataURL(file);
    });
    const sizeLabel = `${(file.size / 1024).toFixed(1)} KB`;
    if (isOffline) {
      const slug = `file-${Date.now()}`;
      const now = new Date().toISOString();
      const localItem: OfflineCachedItem = {
        id: -Date.now(),
        owner_id: user.id,
        owner_name: user.username,
        repo_id: 0,
        repo_name: 'progit-docs',
        slug,
        kind: 'file',
        title: file.name,
        summary: sizeLabel,
        folder: 'Files',
        content: dataUrl,
        theme: 'emerald',
        is_public: false,
        version: 1,
        created_at: now,
        updated_at: now,
        key: itemKey(user.username, slug),
        pinnedOffline: true,
        cachedAt: now,
        isLocalOnly: true,
      };
      await putCachedItem(localItem, true, true);
      await enqueueSyncOp({
        id: localItem.key,
        action: 'create',
        owner_name: user.username,
        slug,
        kind: 'file',
        title: file.name,
        summary: sizeLabel,
        folder: 'Files',
        content: dataUrl,
        theme: 'emerald',
        is_public: false,
        queuedAt: now,
      });
      await refreshAll();
      setSelectedKey(localItem.key);
      showToast(`Uploaded "${file.name}" offline`, 'success');
      return;
    }
    try {
      const res = await api.createStudioItem({
        kind: 'file',
        title: file.name,
        summary: sizeLabel,
        folder: 'Files',
        content: dataUrl,
        theme: 'emerald',
      });
      await putCachedItem(res.item, false, false);
      await refreshAll();
      const k = itemKey(res.item.owner_name, res.item.slug);
      setSelectedKey(k);
      navigate(`/studio/${res.item.owner_name}/${res.item.slug}`);
      showToast(`Uploaded "${file.name}"`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to upload file', 'error');
    }
  };

  const handleSave = async () => {
    if (!selectedItem) return;
    const payloadContent =
      selectedItem.kind === 'deck'
        ? deckMode === 'marp'
          ? marpSource
          : JSON.stringify(slides, null, 2)
        : draftContent;

    setSaving(true);
    try {
      if (isOffline || selectedItem.isLocalOnly) {
        const updatedLocal: OfflineCachedItem = {
          ...selectedItem,
          title: draftTitle.trim() || selectedItem.title,
          summary: draftSummary.trim(),
          folder: draftFolder.trim() || 'General',
          content: payloadContent,
          theme: draftTheme,
          is_public: draftPublic,
          updated_at: new Date().toISOString(),
        };
        await putCachedItem(updatedLocal, true, selectedItem.isLocalOnly);
        await enqueueSyncOp({
          id: selectedItem.key,
          action: selectedItem.isLocalOnly ? 'create' : 'update',
          owner_name: selectedItem.owner_name,
          slug: selectedItem.slug,
          kind: selectedItem.kind,
          title: updatedLocal.title,
          summary: updatedLocal.summary,
          folder: updatedLocal.folder,
          content: payloadContent,
          theme: draftTheme,
          is_public: draftPublic,
          expected_version: selectedItem.isLocalOnly ? undefined : selectedItem.version,
          queuedAt: new Date().toISOString(),
        });
        setDirty(false);
        await refreshAll();
        showToast('Saved locally in browser cache (pending sync)', 'success');
        return;
      }

      const res = await api.updateStudioItem(selectedItem.owner_name, selectedItem.slug, {
        title: draftTitle.trim() || selectedItem.title,
        summary: draftSummary.trim(),
        folder: draftFolder.trim() || 'General',
        content: payloadContent,
        theme: draftTheme,
        is_public: draftPublic,
        expected_version: selectedItem.version,
      });
      await putCachedItem(res.item, selectedItem.pinnedOffline, false);
      setDirty(false);
      await refreshAll();
      showToast('Saved & synced to Git history', 'success');
    } catch (err: any) {
      if (err?.status === 409 && err?.serverItem) {
        setConflict({
          op: {
            id: selectedItem.key,
            action: 'update',
            owner_name: selectedItem.owner_name,
            slug: selectedItem.slug,
            kind: selectedItem.kind,
            title: draftTitle,
            summary: draftSummary,
            folder: draftFolder,
            content: payloadContent,
            theme: draftTheme,
            is_public: draftPublic,
            expected_version: selectedItem.version,
            queuedAt: new Date().toISOString(),
          },
          serverItem: err.serverItem,
        });
      } else {
        showToast(err?.message || 'Failed to save', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePinOffline = async (it: OfflineCachedItem, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const nextPinned = !it.pinnedOffline;
    await putCachedItem(it, nextPinned, it.isLocalOnly);
    await refreshAll();
    showToast(
      nextPinned ? `"${it.title}" is now available offline` : `Removed offline pin for "${it.title}"`,
      'info'
    );
  };

  const handleDelete = async (it: OfflineCachedItem, e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (isOffline && !it.isLocalOnly) {
      await enqueueSyncOp({
        id: it.key,
        action: 'delete',
        owner_name: it.owner_name,
        slug: it.slug,
        kind: it.kind,
        title: it.title,
        summary: it.summary,
        folder: it.folder,
        content: it.content,
        theme: it.theme,
        is_public: it.is_public,
        queuedAt: new Date().toISOString(),
      });
      await removeCachedItem(it.owner_name, it.slug);
    } else if (it.isLocalOnly) {
      await removeSyncOp(it.key);
      await removeCachedItem(it.owner_name, it.slug);
    } else {
      await api.deleteStudioItem(it.owner_name, it.slug);
      await removeCachedItem(it.owner_name, it.slug);
    }
    if (selectedKey === it.key) {
      setSelectedKey(null);
      navigate('/studio');
    }
    await refreshAll();
    showToast(`Deleted "${it.title}"`, 'success');
  };

  const loadHistory = async () => {
    if (!selectedItem || isOffline) return;
    setHistoryOpen(v => !v);
    if (!historyOpen) {
      setHistoryLoading(true);
      try {
        const res = await api.getStudioItemHistory(selectedItem.owner_name, selectedItem.slug);
        setHistoryEntries(res.history || []);
      } catch {
        setHistoryEntries([]);
      } finally {
        setHistoryLoading(false);
      }
    }
  };

  const insertDocSnippet = (before: string, after = '') => {
    const el = docTextareaRef.current;
    if (!el) {
      setDraftContent(prev => prev + before + after);
      setDirty(true);
      return;
    }
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const sel = draftContent.slice(start, end);
    const next = draftContent.slice(0, start) + before + sel + after + draftContent.slice(end);
    setDraftContent(next);
    setDirty(true);
    setTimeout(() => {
      el.focus();
      el.setSelectionRange(start + before.length, start + before.length + sel.length);
    }, 0);
  };

  const queueMap = useMemo(() => new Map(queue.map(q => [q.id, q])), [queue]);
  const folders = useMemo(() => {
    const set = new Set<string>(['General']);
    items.forEach(i => i.folder && set.add(i.folder));
    return Array.from(set).sort();
  }, [items]);

  const filteredItems = useMemo(() => {
    return items.filter(it => {
      if (tab === 'doc' && it.kind !== 'doc') return false;
      if (tab === 'deck' && it.kind !== 'deck') return false;
      if (tab === 'file' && it.kind !== 'file') return false;
      if (tab === 'offline' && !it.pinnedOffline) return false;
      if (tab === 'pending' && !queueMap.has(it.key)) return false;
      if (folderFilter !== 'all' && it.folder !== folderFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        if (
          !it.title.toLowerCase().includes(q) &&
          !it.folder.toLowerCase().includes(q) &&
          !(it.summary || '').toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [items, tab, folderFilter, search, queueMap]);

  if (!features.studioEnabled) {
    return (
      <div className="max-w-xl mx-auto py-24 px-4 text-center space-y-2">
        <h1 className="text-xl font-bold text-gray-900 dark:text-white">
          Docs & Decks Studio is Disabled
        </h1>
        <p className="text-sm text-gray-500 dark:text-dark-muted">
          An administrator has disabled this feature.
        </p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="max-w-xl mx-auto py-24 px-4 text-center space-y-4">
        <Lock className="w-10 h-10 text-emerald-500 mx-auto" />
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
          Sign in to access ProGit Docs & Decks
        </h1>
        <p className="text-sm text-gray-500 dark:text-dark-muted">
          Create executive documents and slide presentations with version history and offline browser sync.
        </p>
        <a
          href="/login"
          className="inline-flex items-center px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold"
        >
          Sign in
        </a>
      </div>
    );
  }

  const activeSlide = slides[Math.min(activeSlideIdx, Math.max(slides.length - 1, 0))];

  const updateSlide = (patch: Partial<DeckSlide>) => {
    setSlides(prev => prev.map((s, idx) => (idx === activeSlideIdx ? { ...s, ...patch } : s)));
    setDirty(true);
  };

  const addSlide = () => {
    const next: DeckSlide = {
      id: `slide-${Date.now()}`,
      layout: 'bullets',
      title: 'New Slide',
      subtitle: '',
      body: 'First key point\nSecond key point',
    };
    setSlides(prev => [...prev, next]);
    setActiveSlideIdx(slides.length);
    setDirty(true);
  };

  const moveSlide = (dir: -1 | 1) => {
    const target = activeSlideIdx + dir;
    if (target < 0 || target >= slides.length) return;
    setSlides(prev => {
      const copy = [...prev];
      const [item] = copy.splice(activeSlideIdx, 1);
      copy.splice(target, 0, item);
      return copy;
    });
    setActiveSlideIdx(target);
    setDirty(true);
  };

  const deleteSlide = () => {
    if (slides.length <= 1) return;
    setSlides(prev => prev.filter((_, i) => i !== activeSlideIdx));
    setActiveSlideIdx(i => Math.max(0, i - 1));
    setDirty(true);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
      {/* Top Studio Header & Offline Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 pb-4 border-b border-gray-200 dark:border-dark-border">
        <div className="flex items-center space-x-3">
          {selectedItem ? (
            <button
              type="button"
              onClick={() => {
                setSelectedKey(null);
                navigate('/studio');
              }}
              className="p-2 rounded-lg border border-gray-200 dark:border-dark-border hover:bg-gray-100 dark:hover:bg-dark-hover text-gray-600 dark:text-dark-text cursor-pointer"
              title="Back to Docs & Decks"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          ) : (
            <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <BookOpen className="w-5 h-5" />
            </div>
          )}
          <div>
            <h1 className="text-xl font-bold text-gray-900 dark:text-white tracking-tight">
              {selectedItem ? selectedItem.title : 'Docs & Decks Studio'}
            </h1>
            <p className="text-xs text-gray-500 dark:text-dark-muted">
              {selectedItem
                ? `${selectedItem.kind === 'deck' ? 'Presentation' : 'Document'} · ${selectedItem.folder} · Version ${selectedItem.version}`
                : 'Create documents and presentations with automatic version history & offline browser sync'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Online / Offline Mode Pill */}
          <button
            type="button"
            onClick={toggleWorkOffline}
            className={`inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
              isOffline
                ? 'bg-amber-50 border-amber-200 text-amber-800 dark:bg-amber-500/15 dark:border-amber-500/30 dark:text-amber-300'
                : 'bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-500/15 dark:border-emerald-500/30 dark:text-emerald-300'
            }`}
            title={
              !browserOnline
                ? 'Browser reports no network connection'
                : 'Click to toggle Offline Mode'
            }
          >
            {isOffline ? <WifiOff className="w-3.5 h-3.5" /> : <Wifi className="w-3.5 h-3.5" />}
            <span>{!browserOnline ? 'Network Offline' : forceOffline ? 'Working Offline' : 'Online'}</span>
          </button>

          {/* Pending Sync Button */}
          {queue.length > 0 && (
            <button
              type="button"
              disabled={isOffline || syncing}
              onClick={syncNow}
              className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span>Sync {queue.length} pending</span>
            </button>
          )}

          {!selectedItem && (
            <>
              <label className="inline-flex items-center space-x-1.5 px-3.5 py-1.5 rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface hover:bg-gray-50 dark:hover:bg-dark-hover text-xs font-semibold text-gray-800 dark:text-white cursor-pointer">
                <Upload className="w-3.5 h-3.5 text-emerald-600" />
                <span>Upload PDF / Image</span>
                <input
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.gif,.webp,.svg,.csv,.txt"
                  className="hidden"
                  onChange={e => {
                    const f = e.target.files?.[0];
                    if (f) handleUploadFile(f);
                    e.target.value = '';
                  }}
                />
              </label>
              <button
                type="button"
                onClick={() => handleCreate('doc')}
                className="inline-flex items-center space-x-1.5 px-3.5 py-1.5 rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface hover:bg-gray-50 dark:hover:bg-dark-hover text-xs font-semibold text-gray-800 dark:text-white cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-emerald-600" />
                <span>New Document</span>
              </button>
              <button
                type="button"
                onClick={() => handleCreate('deck')}
                className="inline-flex items-center space-x-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
              >
                <Presentation className="w-3.5 h-3.5" />
                <span>New Presentation</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* ==================== DIRECTORY VIEW ==================== */}
      {!selectedItem && (
        <div className="space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: `All (${items.length})` },
                  { id: 'doc', label: 'Documents' },
                  { id: 'deck', label: 'Presentations' },
                  { id: 'file', label: 'Files & PDFs' },
                  { id: 'offline', label: 'Available Offline' },
                  { id: 'pending', label: `Pending Sync (${queue.length})` },
                ] as { id: DirectoryTab; label: string }[]
              ).map(t => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    tab === t.id
                      ? 'bg-emerald-600 text-white'
                      : 'bg-white dark:bg-dark-surface border border-gray-200 dark:border-dark-border text-gray-600 dark:text-dark-muted hover:text-gray-900 dark:hover:text-white'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <div className="w-40">
                <ThemedSelect
                  value={folderFilter}
                  onChange={setFolderFilter}
                  options={[
                    { value: 'all', label: 'All Folders' },
                    ...folders.map(f => ({ value: f, label: f })),
                  ]}
                />
              </div>
              <div className="relative flex-1 sm:w-64">
                <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="Search docs & decks..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface text-xs text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                />
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface overflow-x-auto">
            {loading ? (
              <div className="py-16 text-center text-xs text-gray-500 dark:text-dark-muted flex items-center justify-center space-x-2">
                <Loader2 className="w-4 h-4 animate-spin text-emerald-500" />
                <span>Loading workspace...</span>
              </div>
            ) : filteredItems.length === 0 ? (
              <div className="py-16 px-4 text-center space-y-3">
                <Sparkles className="w-8 h-8 text-emerald-500 mx-auto" />
                <h2 className="text-sm font-bold text-gray-900 dark:text-white">
                  No documents or presentations yet
                </h2>
                <p className="text-xs text-gray-500 dark:text-dark-muted max-w-md mx-auto">
                  Start a Document for notes, SOPs, and specs — or a Presentation Deck with fullscreen slides and speaker notes. Pin any item to keep it editable offline.
                </p>
              </div>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-gray-200 dark:border-dark-border bg-gray-50/70 dark:bg-white/[0.02] text-gray-500 dark:text-dark-muted uppercase tracking-wider text-[11px]">
                    <th className="py-3 px-4 font-semibold">Title & Folder</th>
                    <th className="py-3 px-4 font-semibold">Type</th>
                    <th className="py-3 px-4 font-semibold">Offline Cache</th>
                    <th className="py-3 px-4 font-semibold">Sync Status</th>
                    <th className="py-3 px-4 font-semibold">Updated</th>
                    <th className="py-3 px-4 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-dark-border">
                  {filteredItems.map(it => {
                    const isPending = queueMap.has(it.key);
                    return (
                      <tr
                        key={it.key}
                        onClick={() => {
                          setSelectedKey(it.key);
                          if (!it.isLocalOnly) navigate(`/studio/${it.owner_name}/${it.slug}`);
                        }}
                        className="hover:bg-gray-50/80 dark:hover:bg-white/[0.02] cursor-pointer transition-colors"
                      >
                        <td className="py-3 px-4">
                          <div className="flex items-center space-x-2.5">
                            <div
                              className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                                it.kind === 'deck'
                                  ? 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400'
                                  : 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400'
                              }`}
                            >
                              {it.kind === 'deck' ? (
                                <Presentation className="w-4 h-4" />
                              ) : (
                                <FileText className="w-4 h-4" />
                              )}
                            </div>
                            <div>
                              <div className="font-semibold text-gray-900 dark:text-white text-sm">
                                {it.title}
                              </div>
                              <div className="flex items-center space-x-1.5 text-[11px] text-gray-500 dark:text-dark-muted">
                                <Folder className="w-3 h-3" />
                                <span>{it.folder}</span>
                                {it.is_public && (
                                  <>
                                    <span>·</span>
                                    <span className="text-emerald-600 dark:text-emerald-400">Public</span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4 text-gray-600 dark:text-gray-300 font-medium">
                          {it.kind === 'deck' ? 'Presentation' : it.kind === 'file' ? 'File / PDF' : 'Document'}
                        </td>
                        <td className="py-3 px-4">
                          <button
                            type="button"
                            onClick={e => handleTogglePinOffline(it, e)}
                            className={`inline-flex items-center space-x-1 px-2.5 py-1 rounded-full border text-[11px] font-semibold cursor-pointer ${
                              it.pinnedOffline
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-500/15 dark:border-emerald-500/30 dark:text-emerald-300'
                                : 'border-gray-200 dark:border-dark-border text-gray-500 dark:text-dark-muted hover:text-gray-800 dark:hover:text-white'
                            }`}
                          >
                            {it.pinnedOffline ? <Pin className="w-3 h-3" /> : <PinOff className="w-3 h-3" />}
                            <span>{it.pinnedOffline ? 'Pinned Offline' : 'Pin Offline'}</span>
                          </button>
                        </td>
                        <td className="py-3 px-4">
                          {isPending ? (
                            <span className="inline-flex items-center space-x-1 text-amber-600 dark:text-amber-400 font-semibold">
                              <CloudOff className="w-3.5 h-3.5" />
                              <span>Pending Sync</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center space-x-1 text-emerald-600 dark:text-emerald-400 font-medium">
                              <Cloud className="w-3.5 h-3.5" />
                              <span>Synced</span>
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-gray-500 dark:text-dark-muted">
                          {new Date(it.updated_at).toLocaleString()}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={e => handleDelete(it, e)}
                            className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                            title="Delete"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* ==================== EDITOR VIEW (DOC OR DECK) ==================== */}
      {selectedItem && (
        <div className="space-y-4">
          {/* Metadata & Action Bar */}
          <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-1 flex-wrap items-center gap-2.5">
              <input
                type="text"
                value={draftTitle}
                onChange={e => {
                  setDraftTitle(e.target.value);
                  setDirty(true);
                }}
                placeholder="Title"
                className="px-3 py-1.5 rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-sm font-bold text-gray-900 dark:text-white min-w-[200px] flex-1"
              />
              <input
                type="text"
                value={draftFolder}
                onChange={e => {
                  setDraftFolder(e.target.value);
                  setDirty(true);
                }}
                placeholder="Folder (e.g. Executive)"
                className="px-3 py-1.5 rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-xs text-gray-700 dark:text-gray-200 w-40"
              />
              <button
                type="button"
                onClick={() => handleTogglePinOffline(selectedItem)}
                className={`inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                  selectedItem.pinnedOffline
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-500/15 dark:border-emerald-500/30 dark:text-emerald-300'
                    : 'border-gray-200 dark:border-dark-border text-gray-600 dark:text-dark-muted'
                }`}
              >
                {selectedItem.pinnedOffline ? <Pin className="w-3.5 h-3.5" /> : <PinOff className="w-3.5 h-3.5" />}
                <span>{selectedItem.pinnedOffline ? 'Available Offline' : 'Keep Offline'}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center space-x-2 px-2.5 py-1 rounded-lg border border-gray-200 dark:border-dark-border text-xs">
                <Globe className="w-3.5 h-3.5 text-gray-500" />
                <span className="text-gray-600 dark:text-gray-300">Public</span>
                <ToggleSwitch
                  checked={draftPublic}
                  onChange={v => {
                    setDraftPublic(v);
                    setDirty(true);
                  }}
                />
              </div>

              {draftPublic && !selectedItem.isLocalOnly && (
                <button
                  type="button"
                  onClick={async () => {
                    if (!selectedItem.is_public && !isOffline) {
                      try {
                        const res = await api.updateStudioItem(selectedItem.owner_name, selectedItem.slug, {
                          is_public: true,
                        });
                        await putCachedItem(res.item, selectedItem.pinnedOffline, false);
                        await refreshAll();
                      } catch {}
                    }
                    const url = `${window.location.origin}/s/${selectedItem.owner_name}/${selectedItem.slug}`;
                    let copied = false;
                    try {
                      if (navigator.clipboard?.writeText) {
                        await navigator.clipboard.writeText(url);
                        copied = true;
                      }
                    } catch {}
                    if (!copied) {
                      try {
                        const ta = document.createElement('textarea');
                        ta.value = url;
                        ta.style.position = 'fixed';
                        ta.style.opacity = '0';
                        document.body.appendChild(ta);
                        ta.select();
                        copied = document.execCommand('copy');
                        document.body.removeChild(ta);
                      } catch {}
                    }
                    setCopiedShare(true);
                    showToast(copied ? `Copied share link: ${url}` : `Share URL: ${url}`, 'success');
                    setTimeout(() => setCopiedShare(false), 2000);
                  }}
                  className="inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-lg border border-gray-200 dark:border-dark-border text-xs font-semibold text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-dark-hover cursor-pointer"
                >
                  {copiedShare ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Share2 className="w-3.5 h-3.5" />}
                  <span>{copiedShare ? 'Copied Link' : 'Share Link'}</span>
                </button>
              )}

              {!isOffline && !selectedItem.isLocalOnly && (
                <button
                  type="button"
                  onClick={loadHistory}
                  className="inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-lg border border-gray-200 dark:border-dark-border text-xs font-semibold text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-dark-hover cursor-pointer"
                >
                  <History className="w-3.5 h-3.5" />
                  <span>History</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setPresenting(true)}
                className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
                title={selectedItem.kind === 'doc' ? 'Present this Markdown document as slides' : 'Present deck fullscreen'}
              >
                <Play className="w-3.5 h-3.5" />
                <span>Present</span>
              </button>

              <button
                type="button"
                disabled={saving}
                onClick={handleSave}
                className="inline-flex items-center space-x-1.5 px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                <span>{isOffline ? 'Save Offline' : dirty ? 'Save Changes' : 'Saved'}</span>
              </button>
            </div>
          </div>

          {/* Version History Drawer */}
          {historyOpen && (
            <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-dark-muted">
                  Version History (Git-backed Snapshots)
                </h3>
                <button
                  type="button"
                  onClick={() => setHistoryOpen(false)}
                  className="text-xs text-gray-500 hover:text-gray-800 dark:hover:text-white cursor-pointer"
                >
                  Close
                </button>
              </div>
              {historyLoading ? (
                <div className="text-xs text-gray-400">Loading snapshots...</div>
              ) : historyEntries.length === 0 ? (
                <div className="text-xs text-gray-400">No saved snapshots yet.</div>
              ) : (
                <div className="space-y-2 max-h-56 overflow-y-auto">
                  {historyEntries.map(h => (
                    <div
                      key={h.sha}
                      className="flex items-center justify-between p-2.5 rounded-lg border border-gray-100 dark:border-dark-border text-xs"
                    >
                      <div>
                        <div className="font-semibold text-gray-800 dark:text-gray-200">{h.message}</div>
                        <div className="text-[11px] text-gray-500 dark:text-dark-muted">
                          {h.author} · {new Date(h.timestamp).toLocaleString()}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (selectedItem.kind === 'deck') {
                            setSlides(parseDeckSlides(h.content, draftTitle));
                          } else {
                            setDraftContent(h.content);
                          }
                          setDirty(true);
                          setHistoryOpen(false);
                          showToast('Loaded version into editor — click Save to apply', 'info');
                        }}
                        className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-md border border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300 font-semibold hover:bg-emerald-50 dark:hover:bg-emerald-500/15 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Restore</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* FILE / PDF / IMAGE VIEWER */}
          {selectedItem.kind === 'file' && (
            <StudioFileViewer
              title={draftTitle || selectedItem.title}
              summary={selectedItem.summary}
              content={draftContent}
            />
          )}

          {/* DOCUMENT EDITOR */}
          {selectedItem.kind === 'doc' && (
            <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-gray-200 dark:border-dark-border bg-gray-50/70 dark:bg-white/[0.02]">
                <div className="flex flex-wrap items-center gap-1">
                  {[
                    { icon: Heading1, title: 'Heading 1', fn: () => insertDocSnippet('# ') },
                    { icon: Heading2, title: 'Heading 2', fn: () => insertDocSnippet('## ') },
                    { icon: Bold, title: 'Bold', fn: () => insertDocSnippet('**', '**') },
                    { icon: Italic, title: 'Italic', fn: () => insertDocSnippet('*', '*') },
                    { icon: List, title: 'Bullet List', fn: () => insertDocSnippet('\n- ') },
                    { icon: CheckSquare, title: 'Checklist', fn: () => insertDocSnippet('\n- [ ] ') },
                    { icon: Quote, title: 'Callout Quote', fn: () => insertDocSnippet('\n> ') },
                    { icon: Code, title: 'Code Block', fn: () => insertDocSnippet('\n```\n', '\n```\n') },
                    {
                      icon: Table,
                      title: 'Table',
                      fn: () =>
                        insertDocSnippet(
                          '\n| Column A | Column B |\n| :--- | :--- |\n| Value 1 | Value 2 |\n'
                        ),
                    },
                  ].map((btn, idx) => {
                    const Icon = btn.icon;
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={btn.fn}
                        title={btn.title}
                        className="p-1.5 rounded-md text-gray-600 dark:text-gray-300 hover:bg-gray-200/70 dark:hover:bg-white/10 cursor-pointer"
                      >
                        <Icon className="w-4 h-4" />
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center rounded-lg border border-gray-200 dark:border-dark-border overflow-hidden text-xs font-semibold">
                  {(['write', 'split', 'preview'] as const).map(m => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setDocViewMode(m)}
                      className={`px-2.5 py-1 capitalize cursor-pointer ${
                        docViewMode === m
                          ? 'bg-emerald-600 text-white'
                          : 'text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/5'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              <div
                className={`grid ${
                  docViewMode === 'split' ? 'grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-gray-200 dark:divide-dark-border' : 'grid-cols-1'
                }`}
              >
                {docViewMode !== 'preview' && (
                  <textarea
                    ref={docTextareaRef}
                    value={draftContent}
                    onChange={e => {
                      setDraftContent(e.target.value);
                      setDirty(true);
                    }}
                    rows={22}
                    placeholder="Start writing your document..."
                    className="w-full p-5 bg-transparent text-sm text-gray-900 dark:text-gray-100 font-mono leading-relaxed focus:outline-none resize-y"
                  />
                )}
                {docViewMode !== 'write' && (
                  <div className="p-6 overflow-auto max-h-[650px]">
                    <MarkdownViewer content={draftContent || '*Nothing to preview yet.*'} />
                  </div>
                )}
              </div>
            </div>
          )}

          {/* PRESENTATION DECK EDITOR */}
          {selectedItem.kind === 'deck' && activeSlide && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface px-4 py-2.5">
                <div className="flex items-center space-x-2 text-xs">
                  <span className="font-bold text-gray-700 dark:text-gray-200">Deck Editor Mode:</span>
                  <div className="inline-flex rounded-lg border border-gray-200 dark:border-dark-border p-0.5 bg-gray-50 dark:bg-dark-bg">
                    <button
                      type="button"
                      onClick={() => setDeckMode('visual')}
                      className={`px-3 py-1 rounded-md font-semibold cursor-pointer ${
                        deckMode === 'visual' ? 'bg-emerald-600 text-white' : 'text-gray-600 dark:text-gray-300'
                      }`}
                    >
                      Visual Slides
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const nextMarp = marpSource || createDefaultMarpMarkdown(draftTitle || selectedItem.title);
                        setMarpSource(nextMarp);
                        const parsed = parseMarpDeck(nextMarp, draftTitle || selectedItem.title);
                        setSlides(parsed.slides);
                        if (parsed.meta.theme) setDraftTheme(parsed.meta.theme);
                        setDeckMode('marp');
                        setDirty(true);
                      }}
                      className={`px-3 py-1 rounded-md font-semibold cursor-pointer ${
                        deckMode === 'marp' ? 'bg-emerald-600 text-white' : 'text-gray-600 dark:text-gray-300'
                      }`}
                    >
                      Marp Markdown
                    </button>
                  </div>
                </div>
                <span className="text-[11px] text-gray-500 dark:text-dark-muted">
                  Supports Marp YAML frontmatter, <code className="font-mono">---</code>, <code className="font-mono">![bg]</code>, and <code className="font-mono">&lt;!-- notes --&gt;</code>
                </span>
              </div>

              {deckMode === 'marp' ? (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                  <div className="lg:col-span-5 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface overflow-hidden">
                    <div className="px-4 py-2 border-b border-gray-200 dark:border-dark-border bg-gray-50/70 dark:bg-white/[0.02] text-xs font-bold text-gray-600 dark:text-gray-300">
                      Marp Markdown Source
                    </div>
                    <textarea
                      value={marpSource}
                      onChange={e => {
                        const val = e.target.value;
                        setMarpSource(val);
                        const parsed = parseMarpDeck(val, draftTitle || selectedItem.title);
                        setSlides(parsed.slides);
                        if (parsed.meta.theme) setDraftTheme(parsed.meta.theme);
                        setActiveSlideIdx(idx => Math.min(idx, Math.max(parsed.slides.length - 1, 0)));
                        setDirty(true);
                      }}
                      rows={22}
                      className="w-full p-4 bg-transparent font-mono text-xs leading-relaxed text-gray-900 dark:text-gray-100 focus:outline-none resize-y"
                    />
                  </div>
                  <div className="lg:col-span-7 space-y-3">
                    <SlideCanvas
                      slide={activeSlide}
                      themeKey={draftTheme}
                      slideNumber={activeSlideIdx + 1}
                      totalSlides={slides.length}
                      compact
                    />
                    <div className="flex flex-wrap items-center gap-1.5">
                      {slides.map((s, idx) => (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => setActiveSlideIdx(idx)}
                          className={`px-2.5 py-1 rounded-md text-xs font-semibold border cursor-pointer ${
                            idx === activeSlideIdx
                              ? 'bg-emerald-600 border-emerald-600 text-white'
                              : 'border-gray-200 dark:border-dark-border text-gray-600 dark:text-gray-300'
                          }`}
                        >
                          {idx + 1}. {s.title.slice(0, 18)}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Left Slide Strip */}
              <div className="lg:col-span-3 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface p-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-dark-muted">
                    Slides ({slides.length})
                  </span>
                  <button
                    type="button"
                    onClick={addSlide}
                    className="inline-flex items-center space-x-1 px-2 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Add</span>
                  </button>
                </div>

                <div className="space-y-1.5 max-h-[480px] overflow-y-auto">
                  {slides.map((s, idx) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setActiveSlideIdx(idx)}
                      className={`w-full text-left p-2.5 rounded-lg border text-xs transition-colors cursor-pointer ${
                        idx === activeSlideIdx
                          ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-500/15'
                          : 'border-gray-200 dark:border-dark-border hover:bg-gray-50 dark:hover:bg-white/[0.03]'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[10px] font-bold text-gray-400 mb-0.5">
                        <span>SLIDE {idx + 1}</span>
                        <span className="uppercase">{s.layout}</span>
                      </div>
                      <div className="font-semibold text-gray-800 dark:text-gray-200 truncate">
                        {s.title || 'Untitled Slide'}
                      </div>
                    </button>
                  ))}
                </div>

                <div className="pt-2 border-t border-gray-100 dark:border-dark-border space-y-2">
                  <label className="block text-[11px] font-semibold text-gray-500 dark:text-dark-muted">
                    Deck Theme
                  </label>
                  <ThemedSelect
                    value={draftTheme}
                    onChange={val => {
                      setDraftTheme(val);
                      setDirty(true);
                    }}
                    options={Object.entries(DECK_THEMES).map(([k, v]) => ({
                      value: k,
                      label: v.name,
                    }))}
                  />
                </div>
              </div>

              {/* Center Live Slide + Field Controls */}
              <div className="lg:col-span-9 space-y-4">
                <SlideCanvas
                  slide={activeSlide}
                  themeKey={draftTheme}
                  slideNumber={activeSlideIdx + 1}
                  totalSlides={slides.length}
                  compact
                />

                <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center space-x-2">
                      <span className="text-xs font-bold text-gray-700 dark:text-gray-200">
                        Slide {activeSlideIdx + 1} Layout:
                      </span>
                      <div className="w-40">
                        <ThemedSelect
                          value={activeSlide.layout}
                          onChange={val => updateSlide({ layout: val as SlideLayout })}
                          options={[
                            { value: 'title', label: 'Title Cover' },
                            { value: 'bullets', label: 'Bullet Points' },
                            { value: 'two-col', label: 'Two Columns' },
                            { value: 'quote', label: 'Quote / Callout' },
                          ]}
                        />
                      </div>
                    </div>

                    <div className="flex items-center space-x-1.5">
                      <button
                        type="button"
                        disabled={activeSlideIdx === 0}
                        onClick={() => moveSlide(-1)}
                        className="p-1.5 rounded-md border border-gray-200 dark:border-dark-border disabled:opacity-30 cursor-pointer"
                        title="Move slide up"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={activeSlideIdx >= slides.length - 1}
                        onClick={() => moveSlide(1)}
                        className="p-1.5 rounded-md border border-gray-200 dark:border-dark-border disabled:opacity-30 cursor-pointer"
                        title="Move slide down"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={slides.length <= 1}
                        onClick={deleteSlide}
                        className="p-1.5 rounded-md border border-gray-200 dark:border-dark-border text-red-500 disabled:opacity-30 cursor-pointer"
                        title="Delete slide"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-gray-500 mb-1">
                        Slide Title
                      </label>
                      <input
                        type="text"
                        value={activeSlide.title}
                        onChange={e => updateSlide({ title: e.target.value })}
                        className="w-full px-3 py-1.5 rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-xs text-gray-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-gray-500 mb-1">
                        Subtitle / Attribution
                      </label>
                      <input
                        type="text"
                        value={activeSlide.subtitle || ''}
                        onChange={e => updateSlide({ subtitle: e.target.value })}
                        className="w-full px-3 py-1.5 rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-xs text-gray-900 dark:text-white"
                      />
                    </div>
                  </div>

                  {activeSlide.layout !== 'title' && (
                    <div
                      className={`grid gap-3 ${
                        activeSlide.layout === 'two-col' ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'
                      }`}
                    >
                      <div>
                        <label className="block text-[11px] font-semibold text-gray-500 mb-1">
                          {activeSlide.layout === 'two-col'
                            ? 'Left Column (one point per line)'
                            : activeSlide.layout === 'quote'
                            ? 'Quote Text'
                            : 'Bullet Points (one per line)'}
                        </label>
                        <textarea
                          rows={4}
                          value={activeSlide.body || ''}
                          onChange={e => updateSlide({ body: e.target.value })}
                          className="w-full px-3 py-2 rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-xs text-gray-900 dark:text-white"
                        />
                      </div>
                      {activeSlide.layout === 'two-col' && (
                        <div>
                          <label className="block text-[11px] font-semibold text-gray-500 mb-1">
                            Right Column (one point per line)
                          </label>
                          <textarea
                            rows={4}
                            value={activeSlide.rightBody || ''}
                            onChange={e => updateSlide({ rightBody: e.target.value })}
                            className="w-full px-3 py-2 rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-xs text-gray-900 dark:text-white"
                          />
                        </div>
                      )}
                    </div>
                  )}

                  <div>
                    <label className="block text-[11px] font-semibold text-gray-500 mb-1">
                      Speaker Notes (visible in Presenter Mode)
                    </label>
                    <textarea
                      rows={2}
                      value={activeSlide.notes || ''}
                      onChange={e => updateSlide({ notes: e.target.value })}
                      placeholder="Optional talking points..."
                      className="w-full px-3 py-1.5 rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-xs text-gray-900 dark:text-white"
                    />
                  </div>
                </div>
              </div>
            </div>
              )}
            </div>
          )}
        </div>
      )}

      {presenting && selectedItem && (
        <DeckPresenterModal
          title={draftTitle || selectedItem.title}
          slides={selectedItem.kind === 'deck' ? slides : markdownToSlides(draftContent, draftTitle || selectedItem.title)}
          themeKey={draftTheme}
          initialIndex={selectedItem.kind === 'deck' ? activeSlideIdx : 0}
          onClose={() => setPresenting(false)}
        />
      )}

      {/* Non-technical Offline Conflict Resolution Modal */}
      {conflict && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="max-w-md w-full rounded-2xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface p-6 space-y-4 shadow-2xl">
            <div className="flex items-center space-x-2.5 text-amber-600 dark:text-amber-400">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h3 className="text-base font-bold text-gray-900 dark:text-white">
                Sync Conflict Detected
              </h3>
            </div>
            <p className="text-xs text-gray-600 dark:text-gray-300 leading-relaxed">
              <strong>“{conflict.op.title}”</strong> was updated on the server while you were working offline. Choose how you want to keep your changes:
            </p>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={async () => {
                  const res = await api.updateStudioItem(conflict.op.owner_name, conflict.op.slug, {
                    title: conflict.op.title,
                    summary: conflict.op.summary,
                    folder: conflict.op.folder,
                    content: conflict.op.content,
                    theme: conflict.op.theme,
                    is_public: conflict.op.is_public,
                  });
                  await removeSyncOp(conflict.op.id);
                  await putCachedItem(res.item, true, false);
                  setConflict(null);
                  await refreshAll();
                  showToast('Kept your offline version and synced', 'success');
                }}
                className="w-full py-2 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
              >
                Keep My Version (Overwrite Server)
              </button>
              <button
                type="button"
                onClick={async () => {
                  await removeSyncOp(conflict.op.id);
                  await putCachedItem(conflict.serverItem, true, false);
                  setConflict(null);
                  await refreshAll();
                  showToast('Loaded latest server version', 'info');
                }}
                className="w-full py-2 px-3 rounded-lg border border-gray-200 dark:border-dark-border text-xs font-semibold text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-dark-hover cursor-pointer"
              >
                Use Latest Server Version
              </button>
              <button
                type="button"
                onClick={async () => {
                  const copyRes = await api.createStudioItem({
                    kind: conflict.op.kind,
                    title: `${conflict.op.title} (Offline Copy)`,
                    summary: conflict.op.summary,
                    folder: conflict.op.folder,
                    content: conflict.op.content,
                    theme: conflict.op.theme,
                    is_public: false,
                  });
                  await removeSyncOp(conflict.op.id);
                  await putCachedItem(conflict.serverItem, true, false);
                  await putCachedItem(copyRes.item, true, false);
                  setConflict(null);
                  await refreshAll();
                  showToast('Saved your offline version as a separate copy', 'success');
                }}
                className="w-full py-2 px-3 rounded-lg border border-indigo-200 dark:border-indigo-500/30 text-xs font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-500/15 cursor-pointer"
              >
                Save Mine as a Copy
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
