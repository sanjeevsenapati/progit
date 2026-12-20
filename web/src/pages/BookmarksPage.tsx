import React, { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  Check,
  Copy,
  Edit3,
  ExternalLink,
  Folder,
  Globe,
  Pin,
  Plus,
  Search,
  Tag,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import { api, BookmarkItem, User } from '../lib/api';

interface BookmarksPageProps {
  currentUser: User | null;
  onNavigate: (path: string) => void;
}

const IDB_NAME = 'progit_bookmarks_cache';
const IDB_STORE = 'bookmarks';

function saveBookmarksToCache(items: BookmarkItem[]) {
  try {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.clear();
      items.forEach((item) => store.put(item));
      tx.oncomplete = () => db.close();
    };
  } catch {
    // Ignore cache errors in restricted contexts
  }
}

function loadBookmarksFromCache(): Promise<BookmarkItem[]> {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction(IDB_STORE, 'readonly');
        const store = tx.objectStore(IDB_STORE);
        const getAll = store.getAll();
        getAll.onsuccess = () => {
          resolve((getAll.result as BookmarkItem[]) || []);
          db.close();
        };
        getAll.onerror = () => {
          resolve([]);
          db.close();
        };
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

function copyTextFallback(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    return navigator.clipboard.writeText(text).then(() => true).catch(() => fallbackExecCopy(text));
  }
  return Promise.resolve(fallbackExecCopy(text));
}

function fallbackExecCopy(text: string): boolean {
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

function safeBookmarkHref(rawUrl: string): string {
  const u = (rawUrl || '').trim();
  if (u.startsWith('/') || /^https?:\/\//i.test(u)) return u;
  return '#';
}

function getHostname(rawUrl: string): string {
  try {
    if (rawUrl.startsWith('/')) return 'ProGit';
    return new URL(rawUrl).hostname;
  } catch {
    return rawUrl;
  }
}

const DOMAIN_THEMES: { match: RegExp; gradient: string; accent: string }[] = [
  { match: /progit|^\/|localhost|127\.0\.0\.1/i, gradient: 'from-emerald-600/20 via-teal-500/10 to-transparent', accent: 'bg-emerald-600 text-white' },
  { match: /github/i, gradient: 'from-slate-600/25 via-zinc-500/10 to-transparent', accent: 'bg-slate-800 text-white' },
  { match: /gitlab/i, gradient: 'from-orange-500/20 via-amber-500/10 to-transparent', accent: 'bg-orange-600 text-white' },
  { match: /grafana|prometheus|datadog|kibana/i, gradient: 'from-amber-500/20 via-orange-500/10 to-transparent', accent: 'bg-amber-600 text-white' },
  { match: /kubernetes|k8s|docker|ghcr|azure|cloud/i, gradient: 'from-sky-500/20 via-blue-500/10 to-transparent', accent: 'bg-sky-600 text-white' },
  { match: /docs|wiki|notion|confluence|figma/i, gradient: 'from-violet-500/20 via-purple-500/10 to-transparent', accent: 'bg-violet-600 text-white' },
];

const FALLBACK_ACCENTS = [
  { gradient: 'from-emerald-500/20 via-teal-500/10 to-transparent', accent: 'bg-emerald-600 text-white' },
  { gradient: 'from-sky-500/20 via-indigo-500/10 to-transparent', accent: 'bg-sky-600 text-white' },
  { gradient: 'from-purple-500/20 via-pink-500/10 to-transparent', accent: 'bg-purple-600 text-white' },
  { gradient: 'from-amber-500/20 via-rose-500/10 to-transparent', accent: 'bg-amber-600 text-white' },
];

function getDomainTheme(rawUrl: string) {
  const host = getHostname(rawUrl);
  for (const t of DOMAIN_THEMES) {
    if (t.match.test(host) || t.match.test(rawUrl)) return t;
  }
  let hash = 0;
  for (let i = 0; i < host.length; i++) {
    hash = (hash * 31 + host.charCodeAt(i)) | 0;
  }
  return FALLBACK_ACCENTS[Math.abs(hash) % FALLBACK_ACCENTS.length];
}

function getFaviconUrl(rawUrl: string): string | null {
  try {
    if (rawUrl.startsWith('/')) return null;
    const u = new URL(rawUrl);
    if (!u.hostname || u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname.endsWith('.internal') || u.hostname.endsWith('.local')) {
      return null;
    }
    return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(u.hostname)}&sz=64`;
  } catch {
    return null;
  }
}

const BookmarkIconBadge: React.FC<{ url: string; title: string }> = ({ url, title }) => {
  const [imgFailed, setImgFailed] = useState(false);
  const favicon = getFaviconUrl(url);
  const host = getHostname(url);
  const theme = getDomainTheme(url);
  const initial = (host === 'ProGit' ? 'P' : host.replace(/^www\./i, '').charAt(0) || title.charAt(0) || 'B').toUpperCase();

  if (favicon && !imgFailed) {
    return (
      <div className="w-10 h-10 rounded-xl bg-white dark:bg-dark-bg border border-gray-200 dark:border-dark-border shadow-xs flex items-center justify-center shrink-0 overflow-hidden p-1.5">
        <img
          src={favicon}
          alt={host}
          onError={() => setImgFailed(true)}
          className="w-full h-full object-contain rounded"
          loading="lazy"
        />
      </div>
    );
  }

  return (
    <div className={`w-10 h-10 rounded-xl ${theme.accent} shadow-xs flex items-center justify-center shrink-0 font-bold text-sm`}>
      {url.startsWith('/') ? <Globe className="w-5 h-5" /> : initial}
    </div>
  );
};

export const BookmarksPage: React.FC<BookmarksPageProps> = ({ currentUser, onNavigate }) => {
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [offlineMode, setOfflineMode] = useState(false);
  const [error, setError] = useState('');

  const [search, setSearch] = useState('');
  const [selectedFolder, setSelectedFolder] = useState<string>('ALL');
  const [selectedTag, setSelectedTag] = useState<string>('ALL');
  const [copiedId, setCopiedId] = useState<number | null>(null);

  // Modal state
  const [showModal, setShowModal] = useState(false);
  const [editingItem, setEditingItem] = useState<BookmarkItem | null>(null);
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [description, setDescription] = useState('');
  const [folder, setFolder] = useState('General');
  const [tags, setTags] = useState('');
  const [isPinned, setIsPinned] = useState(false);
  const [saving, setSaving] = useState(false);

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const list = await api.listBookmarks();
      setBookmarks(list);
      setOfflineMode(false);
      saveBookmarksToCache(list);
    } catch (err: any) {
      const cached = await loadBookmarksFromCache();
      if (cached.length > 0) {
        setBookmarks(cached);
        setOfflineMode(true);
      } else {
        setError(err?.message || 'Failed to load bookmarks');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (currentUser) {
      loadData();
    } else {
      setLoading(false);
    }
  }, [currentUser]);

  const folders = useMemo(() => {
    const map = new Map<string, number>();
    bookmarks.forEach((b) => {
      const f = (b.folder || 'General').trim() || 'General';
      map.set(f, (map.get(f) || 0) + 1);
    });
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [bookmarks]);

  const allTags = useMemo(() => {
    const set = new Set<string>();
    bookmarks.forEach((b) => {
      (b.tags || '')
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .forEach((t) => set.add(t));
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [bookmarks]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bookmarks.filter((b) => {
      const f = (b.folder || 'General').trim() || 'General';
      if (selectedFolder !== 'ALL' && f !== selectedFolder) return false;
      if (selectedTag !== 'ALL') {
        const bTags = (b.tags || '').split(',').map((t) => t.trim());
        if (!bTags.includes(selectedTag)) return false;
      }
      if (q) {
        const hay = `${b.title} ${b.url} ${b.description} ${b.folder} ${b.tags}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [bookmarks, selectedFolder, selectedTag, search]);

  const openCreateModal = () => {
    setEditingItem(null);
    setTitle('');
    setUrl('https://');
    setDescription('');
    setFolder(selectedFolder !== 'ALL' ? selectedFolder : 'General');
    setTags('');
    setIsPinned(false);
    setShowModal(true);
  };

  const openEditModal = (b: BookmarkItem) => {
    setEditingItem(b);
    setTitle(b.title);
    setUrl(b.url);
    setDescription(b.description);
    setFolder(b.folder || 'General');
    setTags(b.tags || '');
    setIsPinned(b.is_pinned);
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !url.trim()) return;
    setSaving(true);
    setError('');
    try {
      if (editingItem) {
        const updated = await api.updateBookmark(editingItem.id, {
          title: title.trim(),
          url: url.trim(),
          description: description.trim(),
          folder: folder.trim() || 'General',
          tags: tags.trim(),
          is_pinned: isPinned,
        });
        const next = bookmarks.map((b) => (b.id === updated.id ? updated : b));
        setBookmarks(next);
        saveBookmarksToCache(next);
      } else {
        const created = await api.createBookmark({
          title: title.trim(),
          url: url.trim(),
          description: description.trim(),
          folder: folder.trim() || 'General',
          tags: tags.trim(),
          is_pinned: isPinned,
        });
        const next = [created, ...bookmarks];
        setBookmarks(next);
        saveBookmarksToCache(next);
      }
      setShowModal(false);
    } catch (err: any) {
      setError(err?.message || 'Failed to save bookmark');
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePin = async (b: BookmarkItem) => {
    try {
      const updated = await api.updateBookmark(b.id, { is_pinned: !b.is_pinned });
      const next = bookmarks
        .map((item) => (item.id === updated.id ? updated : item))
        .sort((a, bItem) => Number(bItem.is_pinned) - Number(a.is_pinned));
      setBookmarks(next);
      saveBookmarksToCache(next);
    } catch (err: any) {
      setError(err?.message || 'Failed to update pin');
    }
  };

  const handleDelete = async (b: BookmarkItem) => {
    if (!window.confirm(`Delete bookmark "${b.title}"?`)) return;
    try {
      await api.deleteBookmark(b.id);
      const next = bookmarks.filter((item) => item.id !== b.id);
      setBookmarks(next);
      saveBookmarksToCache(next);
    } catch (err: any) {
      setError(err?.message || 'Failed to delete bookmark');
    }
  };

  const handleCopyUrl = async (b: BookmarkItem) => {
    const ok = await copyTextFallback(b.url);
    if (ok) {
      setCopiedId(b.id);
      setTimeout(() => setCopiedId(null), 1500);
    }
  };

  if (!currentUser) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center">
        <Bookmark className="w-12 h-12 mx-auto text-emerald-500 mb-3" />
        <h1 className="text-2xl font-bold text-gray-900 dark:text-dark-text">Bookmark Links</h1>
        <p className="text-sm text-gray-500 dark:text-dark-muted mt-2 mb-6">
          Sign in to organize your personal &amp; team engineering links, docs, and runbooks.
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
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center space-x-2.5">
            <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
              <Bookmark className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-dark-text">
                Bookmark Links
              </h1>
              <p className="text-xs sm:text-sm text-gray-500 dark:text-dark-muted">
                Organize quick-access links, internal runbooks, dashboards, and docs with folders &amp; tags.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center space-x-2">
          {offlineMode && (
            <span className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400 text-xs font-semibold">
              <WifiOff className="w-3.5 h-3.5" />
              <span>Offline Cache</span>
            </span>
          )}
          <button
            onClick={openCreateModal}
            className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-semibold shadow-sm transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Add Bookmark</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs font-medium">
          {error}
        </div>
      )}

      {/* Search & Filters */}
      <div className="flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search bookmarks by title, URL, description, folder, or tag..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface text-sm text-gray-900 dark:text-dark-text focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
        {/* Sidebar: Folders & Tags */}
        <div className="space-y-4">
          <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface p-3 space-y-1.5">
            <div className="px-2 py-1 text-[11px] font-bold uppercase tracking-wider text-gray-400 flex items-center space-x-1.5">
              <Folder className="w-3.5 h-3.5" />
              <span>Folders</span>
            </div>
            <button
              onClick={() => setSelectedFolder('ALL')}
              className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-semibold transition-colors ${
                selectedFolder === 'ALL'
                  ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                  : 'text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-bg'
              }`}
            >
              <span>All Bookmarks</span>
              <span className="text-[11px] opacity-70">{bookmarks.length}</span>
            </button>
            {folders.map(([name, count]) => (
              <button
                key={name}
                onClick={() => setSelectedFolder(name)}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-semibold transition-colors ${
                  selectedFolder === name
                    ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                    : 'text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-bg'
                }`}
              >
                <span className="truncate">{name}</span>
                <span className="text-[11px] opacity-70">{count}</span>
              </button>
            ))}
          </div>

          {allTags.length > 0 && (
            <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface p-3 space-y-2">
              <div className="px-1 text-[11px] font-bold uppercase tracking-wider text-gray-400 flex items-center space-x-1.5">
                <Tag className="w-3.5 h-3.5" />
                <span>Tags</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  onClick={() => setSelectedTag('ALL')}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors ${
                    selectedTag === 'ALL'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-gray-100 dark:bg-dark-bg text-gray-600 dark:text-dark-muted hover:bg-gray-200'
                  }`}
                >
                  All
                </button>
                {allTags.map((t) => (
                  <button
                    key={t}
                    onClick={() => setSelectedTag(t === selectedTag ? 'ALL' : t)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors ${
                      selectedTag === t
                        ? 'bg-emerald-600 text-white'
                        : 'bg-gray-100 dark:bg-dark-bg text-gray-600 dark:text-dark-muted hover:bg-gray-200'
                    }`}
                  >
                    #{t}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Main Grid */}
        <div className="lg:col-span-3">
          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {[1, 2, 3, 4].map((n) => (
                <div
                  key={n}
                  className="h-32 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface animate-pulse"
                />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-gray-300 dark:border-dark-border bg-white/50 dark:bg-dark-surface/50 p-12 text-center">
              <Bookmark className="w-10 h-10 mx-auto text-gray-300 dark:text-gray-600 mb-3" />
              <p className="text-sm font-semibold text-gray-700 dark:text-dark-text">No bookmarks found</p>
              <p className="text-xs text-gray-500 dark:text-dark-muted mt-1 mb-4">
                Save your favorite repositories, dashboards, docs, and external resources here.
              </p>
              <button
                onClick={openCreateModal}
                className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Your First Bookmark</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filtered.map((b) => {
                const tagList = (b.tags || '')
                  .split(',')
                  .map((t) => t.trim())
                  .filter(Boolean);
                const domainTheme = getDomainTheme(b.url);
                return (
                  <div
                    key={b.id}
                    className={`rounded-xl border overflow-hidden bg-white dark:bg-dark-surface transition-all flex flex-col justify-between ${
                      b.is_pinned
                        ? 'border-emerald-500/40 ring-1 ring-emerald-500/15'
                        : 'border-gray-200 dark:border-dark-border hover:border-gray-300 dark:hover:border-gray-600'
                    }`}
                  >
                    {/* Visual URL Header Banner */}
                    <div className={`px-4 pt-3.5 pb-2.5 bg-gradient-to-r ${domainTheme.gradient} border-b border-gray-100 dark:border-dark-border/50 flex items-center justify-between gap-2`}>
                      <div className="flex items-center space-x-3 min-w-0">
                        <BookmarkIconBadge url={b.url} title={b.title} />
                        <div className="min-w-0">
                          <a
                            href={safeBookmarkHref(b.url)}
                            target={b.url.startsWith('/') ? undefined : '_blank'}
                            rel="noopener noreferrer"
                            onClick={(e) => {
                              const href = safeBookmarkHref(b.url);
                              if (href === '#') {
                                e.preventDefault();
                                return;
                              }
                              if (href.startsWith('/')) {
                                e.preventDefault();
                                onNavigate(href);
                              }
                            }}
                            className="inline-flex items-center space-x-1.5 text-sm font-bold text-gray-900 dark:text-dark-text hover:text-emerald-600 dark:hover:text-emerald-400 truncate max-w-full"
                          >
                            <span className="truncate">{b.title}</span>
                            <ExternalLink className="w-3 h-3 opacity-60 shrink-0" />
                          </a>
                          <div className="text-[11px] text-gray-500 dark:text-dark-muted font-mono truncate" title={b.url}>
                            {getHostname(b.url)}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center space-x-1 shrink-0">
                        <button
                          onClick={() => handleTogglePin(b)}
                          title={b.is_pinned ? 'Unpin' : 'Pin to top'}
                          className={`p-1.5 rounded-lg transition-colors ${
                            b.is_pinned
                              ? 'text-emerald-600 bg-emerald-500/15'
                              : 'text-gray-400 hover:text-gray-600 hover:bg-white/60 dark:hover:bg-dark-bg'
                          }`}
                        >
                          <Pin className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleCopyUrl(b)}
                          title="Copy URL"
                          className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-dark-text hover:bg-white/60 dark:hover:bg-dark-bg"
                        >
                          {copiedId === b.id ? (
                            <Check className="w-3.5 h-3.5 text-emerald-500" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          onClick={() => openEditModal(b)}
                          title="Edit"
                          className="p-1.5 rounded-lg text-gray-400 hover:text-sky-600 hover:bg-white/60 dark:hover:bg-dark-bg"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleDelete(b)}
                          title="Delete"
                          className="p-1.5 rounded-lg text-gray-400 hover:text-rose-600 hover:bg-white/60 dark:hover:bg-dark-bg"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="p-4 pt-3 space-y-3 flex-1 flex flex-col justify-between">
                      <div className="space-y-1.5">
                        <div className="text-[11px] text-gray-400 font-mono truncate" title={b.url}>
                          {b.url}
                        </div>
                        {b.description && (
                          <p className="text-xs text-gray-600 dark:text-dark-muted line-clamp-2">
                            {b.description}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-gray-100 dark:border-dark-border/60">
                        <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-md bg-gray-100 dark:bg-dark-bg text-[11px] font-medium text-gray-600 dark:text-dark-muted">
                          <Folder className="w-3 h-3" />
                          <span>{b.folder || 'General'}</span>
                        </span>
                        <div className="flex flex-wrap gap-1">
                          {tagList.map((t) => (
                            <span
                              key={t}
                              className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[10px] font-semibold"
                            >
                              #{t}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Add/Edit Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <div className="w-full max-w-lg rounded-2xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200 dark:border-dark-border">
              <h2 className="text-base font-bold text-gray-900 dark:text-dark-text">
                {editingItem ? 'Edit Bookmark' : 'Add Bookmark'}
              </h2>
              <button
                onClick={() => setShowModal(false)}
                className="p-1 rounded-lg text-gray-400 hover:text-gray-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1">
                  Title *
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Production Grafana Dashboard"
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-sm text-gray-900 dark:text-dark-text focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1">
                  URL *
                </label>
                <input
                  type="text"
                  required
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://... or /owner/repo"
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-sm font-mono text-gray-900 dark:text-dark-text focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1">
                    Folder
                  </label>
                  <input
                    type="text"
                    value={folder}
                    onChange={(e) => setFolder(e.target.value)}
                    placeholder="General"
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-sm text-gray-900 dark:text-dark-text focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1">
                    Tags (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={tags}
                    onChange={(e) => setTags(e.target.value)}
                    placeholder="ops, k8s, runbook"
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-sm text-gray-900 dark:text-dark-text focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1">
                  Description
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Optional notes..."
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-sm text-gray-900 dark:text-dark-text focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                />
              </div>

              <label className="inline-flex items-center space-x-2 text-xs font-semibold text-gray-700 dark:text-dark-text cursor-pointer">
                <input
                  type="checkbox"
                  checked={isPinned}
                  onChange={(e) => setIsPinned(e.target.checked)}
                  className="rounded border-gray-300 text-emerald-600 focus:ring-emerald-500"
                />
                <span>Pin this bookmark to top</span>
              </label>

              <div className="flex items-center justify-end space-x-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 rounded-xl border border-gray-200 dark:border-dark-border text-xs font-semibold text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-bg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold disabled:opacity-50"
                >
                  {saving ? 'Saving...' : editingItem ? 'Update Bookmark' : 'Save Bookmark'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default BookmarksPage;
