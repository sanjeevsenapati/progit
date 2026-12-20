import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  FileKey2,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { api, User, VaultItem } from '../lib/api';
import { usePlatformFeatures } from '../lib/useFeatures';

interface VaultPageProps {
  currentUser: User | null;
  onNavigate: (path: string) => void;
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

function generateStrongPassword(length = 20): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*_-+=';
  const arr = new Uint32Array(length);
  crypto.getRandomValues(arr);
  return Array.from(arr, (x) => chars[x % chars.length]).join('');
}

export const VaultPage: React.FC<VaultPageProps> = ({ currentUser, onNavigate }) => {
  const { loaded: featuresLoaded, vaultEnabled } = usePlatformFeatures();
  const [items, setItems] = useState<VaultItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [tab, setTab] = useState<'all' | 'secrets' | 'certificates'>('all');
  const [search, setSearch] = useState('');
  const [revealed, setRevealed] = useState<Record<number, { secret: string; private_key: string }>>({});
  const [revealingId, setRevealingId] = useState<number | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Create Modal
  const [showModal, setShowModal] = useState(false);
  const [kind, setKind] = useState<'password' | 'api_key' | 'certificate'>('password');
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [url, setUrl] = useState('');
  const [folder, setFolder] = useState('General');
  const [secret, setSecret] = useState('');
  const [certPEM, setCertPEM] = useState('');
  const [privateKey, setPrivateKey] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const list = await api.listVaultItems();
      setItems(list);
    } catch (err: any) {
      setError(err?.message || 'Failed to load vault items');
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

  const stats = useMemo(() => {
    let passwords = 0;
    let certs = 0;
    let expiring = 0;
    items.forEach((it) => {
      if (it.kind === 'certificate') {
        certs++;
        if (it.cert_status === 'expired' || it.cert_status === 'expiring_soon') expiring++;
      } else {
        passwords++;
      }
    });
    return { passwords, certs, expiring };
  }, [items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((it) => {
      if (tab === 'secrets' && it.kind === 'certificate') return false;
      if (tab === 'certificates' && it.kind !== 'certificate') return false;
      if (q) {
        const hay = `${it.name} ${it.username} ${it.url} ${it.folder} ${it.cert_subject || ''} ${it.cert_issuer || ''} ${it.cert_sans || ''} ${it.notes}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, tab, search]);

  const handleRevealToggle = async (item: VaultItem) => {
    if (revealed[item.id]) {
      setRevealed((prev) => {
        const copy = { ...prev };
        delete copy[item.id];
        return copy;
      });
      return;
    }
    setRevealingId(item.id);
    setError('');
    try {
      const res = await api.revealVaultItem(item.id);
      setRevealed((prev) => ({
        ...prev,
        [item.id]: { secret: res.secret, private_key: res.private_key },
      }));
      // Auto-hide revealed secret after 60s to minimize exposure
      setTimeout(() => {
        setRevealed((prev) => {
          if (!prev[item.id]) return prev;
          const copy = { ...prev };
          delete copy[item.id];
          return copy;
        });
      }, 60000);
    } catch (err: any) {
      setError(err?.message || 'Failed to decrypt secret');
    } finally {
      setRevealingId(null);
    }
  };

  const handleCopy = async (key: string, text: string) => {
    const ok = await copyTextFallback(text);
    if (ok) {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1500);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    setError('');
    try {
      const created = await api.createVaultItem({
        kind,
        name: name.trim(),
        username: username.trim(),
        url: url.trim(),
        folder: folder.trim() || 'General',
        secret: kind === 'certificate' ? '' : secret,
        cert_pem: kind === 'certificate' ? certPEM : '',
        private_key: kind === 'certificate' ? privateKey : '',
        notes: notes.trim(),
      });
      setItems((prev) => [created, ...prev]);
      setShowModal(false);
      setName('');
      setUsername('');
      setUrl('');
      setSecret('');
      setCertPEM('');
      setPrivateKey('');
      setNotes('');
    } catch (err: any) {
      setError(err?.message || 'Failed to save vault item');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (item: VaultItem) => {
    if (!window.confirm(`Permanently delete "${item.name}" from Vault?`)) return;
    try {
      await api.deleteVaultItem(item.id);
      setItems((prev) => prev.filter((x) => x.id !== item.id));
    } catch (err: any) {
      setError(err?.message || 'Failed to delete vault item');
    }
  };

  if (featuresLoaded && !vaultEnabled) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center">
        <ShieldCheck className="w-12 h-12 mx-auto text-amber-500 mb-3" />
        <h1 className="text-2xl font-bold text-gray-900 dark:text-dark-text">Certificate Manager &amp; Vault is Disabled</h1>
        <p className="text-sm text-gray-500 dark:text-dark-muted mt-2 mb-6">
          Your administrator has disabled Certs &amp; Vault from the Admin Configuration panel.
        </p>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center">
        <ShieldCheck className="w-12 h-12 mx-auto text-emerald-500 mb-3" />
        <h1 className="text-2xl font-bold text-gray-900 dark:text-dark-text">Certificate Manager &amp; Vault</h1>
        <p className="text-sm text-gray-500 dark:text-dark-muted mt-2 mb-6">
          Sign in to securely store AES-256-GCM encrypted passwords, API tokens, and TLS X.509 certificates.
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
        <div className="flex items-center space-x-3">
          <div className="p-2.5 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-dark-text">
              Certificate Manager &amp; Password Vault
            </h1>
            <p className="text-xs sm:text-sm text-gray-500 dark:text-dark-muted">
              AES-256-GCM encrypted secrets at rest, X.509 certificate expiry tracking, and audited reveal events.
            </p>
          </div>
        </div>

        <button
          onClick={() => setShowModal(true)}
          className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-semibold shadow-sm transition-colors"
        >
          <Plus className="w-4 h-4" />
          <span>Add Vault Item</span>
        </button>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface p-4 flex items-center justify-between">
          <div>
            <div className="text-xs font-medium text-gray-500 dark:text-dark-muted">Passwords &amp; API Keys</div>
            <div className="text-2xl font-bold text-gray-900 dark:text-dark-text mt-0.5">{stats.passwords}</div>
          </div>
          <KeyRound className="w-8 h-8 text-emerald-500/70" />
        </div>
        <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface p-4 flex items-center justify-between">
          <div>
            <div className="text-xs font-medium text-gray-500 dark:text-dark-muted">TLS Certificates</div>
            <div className="text-2xl font-bold text-gray-900 dark:text-dark-text mt-0.5">{stats.certs}</div>
          </div>
          <FileKey2 className="w-8 h-8 text-sky-500/70" />
        </div>
        <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface p-4 flex items-center justify-between">
          <div>
            <div className="text-xs font-medium text-gray-500 dark:text-dark-muted">Expiring / Expired Certs</div>
            <div className={`text-2xl font-bold mt-0.5 ${stats.expiring > 0 ? 'text-amber-500' : 'text-emerald-500'}`}>
              {stats.expiring}
            </div>
          </div>
          <AlertTriangle className={`w-8 h-8 ${stats.expiring > 0 ? 'text-amber-500/80' : 'text-gray-300 dark:text-gray-700'}`} />
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs font-medium">
          {error}
        </div>
      )}

      {/* Filter Tabs & Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface p-1 text-xs font-semibold">
          {[
            { id: 'all', label: 'All Items' },
            { id: 'secrets', label: 'Passwords & Keys' },
            { id: 'certificates', label: 'TLS Certificates' },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id as any)}
              className={`px-3 py-1.5 rounded-lg transition-colors ${
                tab === t.id
                  ? 'bg-emerald-600 text-white'
                  : 'text-gray-600 dark:text-dark-muted hover:text-gray-900 dark:hover:text-dark-text'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, host, CN, SAN, or folder..."
            className="w-full pl-9 pr-4 py-2 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface text-xs sm:text-sm text-gray-900 dark:text-dark-text focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
          />
        </div>
      </div>

      {/* Items List */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-24 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-gray-300 dark:border-dark-border bg-white/50 dark:bg-dark-surface/50 p-12 text-center">
          <Lock className="w-10 h-10 mx-auto text-gray-300 dark:text-gray-600 mb-3" />
          <p className="text-sm font-semibold text-gray-700 dark:text-dark-text">No vault items yet</p>
          <p className="text-xs text-gray-500 dark:text-dark-muted mt-1 mb-4">
            Store encrypted service passwords, API keys, or monitor TLS certificate expirations.
          </p>
          <button
            onClick={() => setShowModal(true)}
            className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Vault Item</span>
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((item) => {
            const rev = revealed[item.id];
            return (
              <div
                key={item.id}
                className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start space-x-3 min-w-0">
                    <div
                      className={`p-2 rounded-lg shrink-0 ${
                        item.kind === 'certificate'
                          ? 'bg-sky-500/10 text-sky-600 dark:text-sky-400'
                          : item.kind === 'api_key'
                          ? 'bg-purple-500/10 text-purple-600 dark:text-purple-400'
                          : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {item.kind === 'certificate' ? (
                        <FileKey2 className="w-5 h-5" />
                      ) : (
                        <KeyRound className="w-5 h-5" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-bold text-gray-900 dark:text-dark-text">{item.name}</h3>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-gray-100 dark:bg-dark-bg text-gray-600 dark:text-dark-muted">
                          {item.kind.replace('_', ' ')}
                        </span>
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-medium bg-gray-100 dark:bg-dark-bg text-gray-500">
                          {item.folder || 'General'}
                        </span>
                        {item.kind === 'certificate' && item.cert_status && (
                          <span
                            className={`inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              item.cert_status === 'expired'
                                ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                                : item.cert_status === 'expiring_soon'
                                ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
                                : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {item.cert_status === 'expired' ? (
                              <XCircle className="w-3 h-3" />
                            ) : item.cert_status === 'expiring_soon' ? (
                              <AlertTriangle className="w-3 h-3" />
                            ) : (
                              <CheckCircle2 className="w-3 h-3" />
                            )}
                            <span>
                              {item.cert_status === 'expired'
                                ? 'Expired'
                                : item.cert_status === 'expiring_soon'
                                ? `Expiring in ${item.days_remaining}d`
                                : `Valid (${item.days_remaining}d)`}
                            </span>
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-500 dark:text-dark-muted mt-1">
                        {item.username && (
                          <span>
                            User: <strong className="text-gray-700 dark:text-dark-text font-mono">{item.username}</strong>
                          </span>
                        )}
                        {item.url && <span className="font-mono truncate max-w-xs">{item.url}</span>}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center space-x-2 shrink-0">
                    {(item.has_secret || item.has_private_key) && (
                      <button
                        onClick={() => handleRevealToggle(item)}
                        disabled={revealingId === item.id}
                        className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg hover:bg-gray-100 text-xs font-semibold text-gray-700 dark:text-dark-text"
                      >
                        {rev ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        <span>{revealingId === item.id ? 'Decrypting...' : rev ? 'Hide' : 'Reveal'}</span>
                      </button>
                    )}
                    <button
                      onClick={() => handleDelete(item)}
                      title="Delete"
                      className="p-1.5 rounded-lg text-gray-400 hover:text-rose-600 hover:bg-gray-100 dark:hover:bg-dark-bg"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Certificate Metadata */}
                {item.kind === 'certificate' && (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2 p-3 rounded-lg bg-gray-50 dark:bg-dark-bg text-xs">
                    <div>
                      <span className="text-[10px] font-bold uppercase text-gray-400 block">Subject (CN)</span>
                      <span className="font-mono text-gray-800 dark:text-dark-text break-all">{item.cert_subject || '—'}</span>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold uppercase text-gray-400 block">Issuer</span>
                      <span className="font-mono text-gray-800 dark:text-dark-text break-all">{item.cert_issuer || '—'}</span>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold uppercase text-gray-400 block">SANs</span>
                      <span className="font-mono text-gray-800 dark:text-dark-text break-all">{item.cert_sans || '—'}</span>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold uppercase text-gray-400 block">Valid Until</span>
                      <span className="font-mono text-gray-800 dark:text-dark-text">
                        {item.cert_not_after ? new Date(item.cert_not_after).toLocaleDateString() : '—'}
                      </span>
                    </div>
                  </div>
                )}

                {/* Revealed Secret / Private Key */}
                {rev && (
                  <div className="space-y-2 p-3 rounded-lg bg-emerald-500/5 border border-emerald-500/20">
                    {rev.secret && (
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <span className="text-[10px] font-bold uppercase text-emerald-600 dark:text-emerald-400 block">
                            Decrypted Secret
                          </span>
                          <code className="text-xs font-mono text-gray-900 dark:text-dark-text break-all">{rev.secret}</code>
                        </div>
                        <button
                          onClick={() => handleCopy(`sec-${item.id}`, rev.secret)}
                          className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-white dark:bg-dark-surface border border-gray-200 dark:border-dark-border text-xs font-semibold"
                        >
                          {copiedKey === `sec-${item.id}` ? (
                            <Check className="w-3.5 h-3.5 text-emerald-500" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>Copy</span>
                        </button>
                      </div>
                    )}
                    {rev.private_key && (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-bold uppercase text-emerald-600 dark:text-emerald-400">
                            Decrypted Private Key
                          </span>
                          <button
                            onClick={() => handleCopy(`pk-${item.id}`, rev.private_key)}
                            className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-white dark:bg-dark-surface border border-gray-200 dark:border-dark-border text-xs font-semibold"
                          >
                            {copiedKey === `pk-${item.id}` ? (
                              <Check className="w-3.5 h-3.5 text-emerald-500" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            <span>Copy Key</span>
                          </button>
                        </div>
                        <pre className="p-2 rounded bg-white dark:bg-dark-bg text-[11px] font-mono overflow-x-auto max-h-40 text-gray-800 dark:text-dark-text">
                          {rev.private_key}
                        </pre>
                      </div>
                    )}
                  </div>
                )}

                {item.notes && (
                  <p className="text-xs text-gray-500 dark:text-dark-muted">{item.notes}</p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Add Vault Item Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <div className="w-full max-w-xl rounded-2xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200 dark:border-dark-border">
              <h2 className="text-base font-bold text-gray-900 dark:text-dark-text">Add Vault Item</h2>
              <button onClick={() => setShowModal(false)} className="p-1 rounded-lg text-gray-400 hover:text-gray-600">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="p-5 space-y-4 overflow-y-auto">
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: 'password', label: 'Password' },
                  { id: 'api_key', label: 'API Key / Token' },
                  { id: 'certificate', label: 'TLS Certificate' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setKind(opt.id as any)}
                    className={`py-2 px-3 rounded-xl border text-xs font-semibold transition-colors ${
                      kind === opt.id
                        ? 'border-emerald-500 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                        : 'border-gray-200 dark:border-dark-border text-gray-600 dark:text-dark-muted'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1">Name *</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={kind === 'certificate' ? 'e.g., *.progit.co.in TLS' : 'e.g., Prod Postgres Admin'}
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-sm text-gray-900 dark:text-dark-text"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1">Folder</label>
                  <input
                    type="text"
                    value={folder}
                    onChange={(e) => setFolder(e.target.value)}
                    placeholder="Production"
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-sm text-gray-900 dark:text-dark-text"
                  />
                </div>
              </div>

              {kind !== 'certificate' ? (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1">Username / Key ID</label>
                      <input
                        type="text"
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder="admin@progit.co.in"
                        className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-sm font-mono text-gray-900 dark:text-dark-text"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1">URL / Host</label>
                      <input
                        type="text"
                        value={url}
                        onChange={(e) => setUrl(e.target.value)}
                        placeholder="https://db.internal"
                        className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-sm font-mono text-gray-900 dark:text-dark-text"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-semibold text-gray-700 dark:text-dark-text">
                        {kind === 'api_key' ? 'API Key / Token *' : 'Password *'}
                      </label>
                      <button
                        type="button"
                        onClick={() => setSecret(generateStrongPassword())}
                        className="inline-flex items-center space-x-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>Generate Strong</span>
                      </button>
                    </div>
                    <input
                      type="text"
                      required
                      value={secret}
                      onChange={(e) => setSecret(e.target.value)}
                      placeholder="Encrypted with AES-256-GCM at rest"
                      className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-sm font-mono text-gray-900 dark:text-dark-text"
                    />
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1">
                      X.509 Certificate (PEM) *
                    </label>
                    <textarea
                      required
                      rows={5}
                      value={certPEM}
                      onChange={(e) => setCertPEM(e.target.value)}
                      placeholder="-----BEGIN CERTIFICATE-----&#10;...&#10;-----END CERTIFICATE-----"
                      className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-xs font-mono text-gray-900 dark:text-dark-text"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1">
                      Private Key (PEM, optional — encrypted at rest)
                    </label>
                    <textarea
                      rows={3}
                      value={privateKey}
                      onChange={(e) => setPrivateKey(e.target.value)}
                      placeholder="-----BEGIN PRIVATE KEY-----"
                      className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-xs font-mono text-gray-900 dark:text-dark-text"
                    />
                  </div>
                </>
              )}

              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1">Notes</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Rotation schedule, owner, or usage notes..."
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-sm text-gray-900 dark:text-dark-text"
                />
              </div>

              <div className="flex items-center justify-end space-x-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 rounded-xl border border-gray-200 dark:border-dark-border text-xs font-semibold text-gray-700 dark:text-dark-text"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold disabled:opacity-50"
                >
                  {saving ? 'Encrypting & Saving...' : 'Save to Vault'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default VaultPage;
