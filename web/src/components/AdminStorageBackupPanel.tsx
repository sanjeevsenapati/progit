import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ThemedSelect } from './ThemedSelect';
import {
  Archive,
  CalendarClock,
  CheckCircle2,
  Database,
  Download,
  HardDrive,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { api, AdminStorageReport } from '../lib/api';
import { showModalConfirm } from './ModalDialog';

interface AdminStorageBackupPanelProps {
  onStatus: (type: 'success' | 'error', text: string) => void;
  onRefreshOverview?: () => void;
}

function fmtBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val < 10 && idx > 0 ? val.toFixed(1) : Math.round(val)} ${units[idx]}`;
}

export const AdminStorageBackupPanel: React.FC<AdminStorageBackupPanelProps> = ({
  onStatus,
  onRefreshOverview,
}) => {
  const [report, setReport] = useState<AdminStorageReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [restoringName, setRestoringName] = useState<string | null>(null);
  const [savingSched, setSavingSched] = useState(false);
  const [dbBusy, setDbBusy] = useState(false);

  const [includeRegistry, setIncludeRegistry] = useState(true);
  const [includePackages, setIncludePackages] = useState(true);

  // Schedule state
  const [schedEnabled, setSchedEnabled] = useState(false);
  const [schedHours, setSchedHours] = useState(24);
  const [schedKeepLast, setSchedKeepLast] = useState(7);
  const [schedIncReg, setSchedIncReg] = useState(true);
  const [schedIncPkg, setSchedIncPkg] = useState(true);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadStorage = useCallback(async () => {
    try {
      const data = await api.getAdminStorage();
      setReport(data);
      if (data.schedule) {
        setSchedEnabled(data.schedule.enabled);
        setSchedHours(data.schedule.interval_hours || 24);
        setSchedKeepLast(data.schedule.keep_last || 7);
        setSchedIncReg(data.schedule.include_registry !== false);
        setSchedIncPkg(data.schedule.include_packages !== false);
      }
    } catch (err: any) {
      onStatus('error', err.message || 'Failed to inspect storage & backups.');
    } finally {
      setLoading(false);
    }
  }, [onStatus]);

  useEffect(() => {
    loadStorage();
  }, [loadStorage]);

  const handleDbAction = async (action: 'checkpoint_wal' | 'vacuum') => {
    setDbBusy(true);
    try {
      const res = await api.adminRunMaintenance(action);
      onStatus('success', res.message);
      await loadStorage();
      onRefreshOverview?.();
    } catch (err: any) {
      onStatus('error', err.message || 'Database maintenance failed.');
    } finally {
      setDbBusy(false);
    }
  };

  const handleCreateBackup = async () => {
    setCreating(true);
    try {
      const entry = await api.createAdminBackup({
        include_registry: includeRegistry,
        include_packages: includePackages,
        include_config: true,
      });
      onStatus('success', `Hot backup archive ${entry.filename} created (${fmtBytes(entry.size_bytes)}).`);
      await loadStorage();
    } catch (err: any) {
      onStatus('error', err.message || 'Backup creation failed.');
    } finally {
      setCreating(false);
    }
  };

  const handleUploadArchive = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    try {
      const entry = await api.uploadAdminBackup(file);
      onStatus('success', `Uploaded verified archive ${entry.filename} (${fmtBytes(entry.size_bytes)}).`);
      await loadStorage();
    } catch (err: any) {
      onStatus('error', err.message || 'Archive upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteArchive = async (filename: string) => {
    const ok = await showModalConfirm({
      title: 'Delete Backup Archive',
      message: `Delete backup archive ${filename}? This permanently removes the tarball from disk.`,
      confirmText: 'Delete Archive',
      isDanger: true,
    });
    if (!ok) return;
    try {
      await api.deleteAdminBackup(filename);
      onStatus('success', `Deleted archive ${filename}.`);
      await loadStorage();
    } catch (err: any) {
      onStatus('error', err.message || 'Delete failed.');
    }
  };

  const handleRestoreArchive = async (filename: string) => {
    const ok = await showModalConfirm({
      title: 'Confirm Live Restore',
      message: `Restore ProGit state from ${filename}? Existing SQLite database, repositories, and archived registry/artifactory data will be replaced cleanly after SHA-256 verification.`,
      confirmText: 'Restore System',
      isDanger: true,
    });
    if (!ok) return;
    setRestoringName(filename);
    try {
      await api.restoreAdminBackup(filename);
      onStatus('success', `System restored from ${filename}.`);
      await loadStorage();
      onRefreshOverview?.();
    } catch (err: any) {
      onStatus('error', err.message || 'Restore failed.');
    } finally {
      setRestoringName(null);
    }
  };

  const handleSaveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSched(true);
    try {
      await api.updateAdminBackupSchedule({
        enabled: schedEnabled,
        interval_hours: Number(schedHours) || 24,
        keep_last: Number(schedKeepLast) || 7,
        include_registry: schedIncReg,
        include_packages: schedIncPkg,
      });
      onStatus('success', schedEnabled ? 'Scheduled automatic backups enabled.' : 'Scheduled automatic backups disabled.');
      await loadStorage();
    } catch (err: any) {
      onStatus('error', err.message || 'Failed to update backup schedule.');
    } finally {
      setSavingSched(false);
    }
  };

  if (loading || !report) {
    return (
      <div className="py-16 flex items-center justify-center text-sm text-gray-400 space-x-2">
        <Loader2 className="w-4 h-4 animate-spin text-emerald-500" />
        <span>Inspecting storage, database &amp; backups...</span>
      </div>
    );
  }

  const fsUsed = Math.max(0, report.filesystem_total_bytes - report.filesystem_free_bytes);
  const fsUsedPct = report.filesystem_total_bytes > 0
    ? Math.min(100, Math.round((fsUsed / report.filesystem_total_bytes) * 100))
    : 0;

  const segments = [
    { label: 'Git Repositories', bytes: report.repositories_bytes, color: 'bg-emerald-500' },
    { label: 'SQLite DB + WAL', bytes: report.database_bytes + report.wal_bytes + report.shm_bytes, color: 'bg-sky-500' },
    { label: 'Container Registry', bytes: report.registry_bytes, color: 'bg-indigo-500' },
    { label: 'Artifactory', bytes: report.artifactory_bytes, color: 'bg-amber-500' },
    { label: 'Backup Archives', bytes: report.backups_bytes, color: 'bg-rose-500' },
    { label: 'Actions Cache & Logs', bytes: report.actions_bytes, color: 'bg-teal-500' },
  ];
  const progitTotal = Math.max(1, report.total_progit_bytes);

  return (
    <div className="space-y-6">
      {/* Disk & Subsystem Footprint */}
      <div className="p-6 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-sm space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-gray-900 dark:text-white flex items-center space-x-2">
              <HardDrive className="w-5 h-5 text-emerald-600" />
              <span>Storage &amp; Disk Utilization</span>
            </h2>
            <p className="text-xs text-gray-500 dark:text-dark-muted mt-0.5">
              Live footprint across Git repositories, SQLite DB, Container Registry, Artifactory, and Backup Archives (<code className="font-mono">{report.data_root}</code>).
            </p>
          </div>
          <button
            type="button"
            onClick={loadStorage}
            className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border border-gray-300 dark:border-dark-border text-xs font-semibold text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-hover cursor-pointer self-start sm:self-auto"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh Telemetry</span>
          </button>
        </div>

        {/* Summary Metric Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="p-3.5 rounded-lg bg-gray-50 dark:bg-dark-hover border border-gray-100 dark:border-dark-border">
            <span className="text-gray-500 block">ProGit Total Data</span>
            <span className="text-lg font-bold font-mono text-gray-900 dark:text-white">
              {fmtBytes(report.total_progit_bytes)}
            </span>
          </div>
          <div className="p-3.5 rounded-lg bg-gray-50 dark:bg-dark-hover border border-gray-100 dark:border-dark-border">
            <span className="text-gray-500 block">Filesystem Free Space</span>
            <span className="text-lg font-bold font-mono text-emerald-600 dark:text-emerald-400">
              {fmtBytes(report.filesystem_free_bytes)}
            </span>
            <span className="text-[11px] text-gray-400 block">{fsUsedPct}% of {fmtBytes(report.filesystem_total_bytes)} used</span>
          </div>
          <div className="p-3.5 rounded-lg bg-gray-50 dark:bg-dark-hover border border-gray-100 dark:border-dark-border">
            <span className="text-gray-500 block">Git Repositories</span>
            <span className="text-lg font-bold font-mono text-gray-900 dark:text-white">
              {fmtBytes(report.repositories_bytes)}
            </span>
            <span className="text-[11px] text-gray-400 block">{report.repositories_files.toLocaleString()} objects/files</span>
          </div>
          <div className="p-3.5 rounded-lg bg-gray-50 dark:bg-dark-hover border border-gray-100 dark:border-dark-border">
            <span className="text-gray-500 block">Stored Archives</span>
            <span className="text-lg font-bold font-mono text-gray-900 dark:text-white">
              {report.backups_count} ({fmtBytes(report.backups_bytes)})
            </span>
            <span className="text-[11px] text-gray-400 block font-mono truncate">{report.backups_dir}</span>
          </div>
        </div>

        {/* Stacked Distribution Bar */}
        <div className="space-y-2">
          <div className="h-3 w-full rounded-full overflow-hidden bg-gray-100 dark:bg-dark-hover flex">
            {segments.map(seg => {
              const pct = (seg.bytes / progitTotal) * 100;
              if (pct <= 0) return null;
              return (
                <div
                  key={seg.label}
                  style={{ width: `${Math.max(pct, 1.5)}%` }}
                  title={`${seg.label}: ${fmtBytes(seg.bytes)}`}
                  className={`${seg.color} h-full`}
                />
              );
            })}
          </div>
          <div className="flex flex-wrap gap-4 text-xs text-gray-600 dark:text-dark-muted">
            {segments.map(seg => (
              <div key={seg.label} className="inline-flex items-center space-x-1.5">
                <span className={`w-2.5 h-2.5 rounded-xs ${seg.color}`} />
                <span>{seg.label}:</span>
                <strong className="font-mono text-gray-900 dark:text-white">{fmtBytes(seg.bytes)}</strong>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* SQLite Database Health & Operations */}
      <div className="p-6 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-gray-900 dark:text-white flex items-center space-x-2">
              <Database className="w-5 h-5 text-sky-600" />
              <span>SQLite Database Engine</span>
            </h3>
            <p className="text-xs text-gray-500 dark:text-dark-muted mt-0.5 font-mono">{report.database_path}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={dbBusy}
              onClick={() => handleDbAction('checkpoint_wal')}
              className="px-3 py-1.5 rounded-lg border border-gray-300 dark:border-dark-border bg-gray-50 hover:bg-gray-100 dark:bg-dark-hover text-xs font-semibold text-gray-800 dark:text-dark-text flex items-center space-x-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${dbBusy ? 'animate-spin' : ''}`} />
              <span>Checkpoint WAL</span>
            </button>
            <button
              type="button"
              disabled={dbBusy}
              onClick={() => handleDbAction('vacuum')}
              className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold flex items-center space-x-1.5 cursor-pointer disabled:opacity-50"
            >
              <Database className="w-3.5 h-3.5" />
              <span>Run VACUUM</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs font-mono">
          <div className="p-3 rounded-lg bg-gray-50 dark:bg-dark-hover">
            <span className="text-gray-400 block mb-0.5">Journal Mode</span>
            <span className="font-bold text-emerald-600 dark:text-emerald-400">{report.database_journal_mode || 'WAL'}</span>
          </div>
          <div className="p-3 rounded-lg bg-gray-50 dark:bg-dark-hover">
            <span className="text-gray-400 block mb-0.5">Main DB Size</span>
            <span className="font-bold text-gray-900 dark:text-white">{fmtBytes(report.database_bytes)}</span>
          </div>
          <div className="p-3 rounded-lg bg-gray-50 dark:bg-dark-hover">
            <span className="text-gray-400 block mb-0.5">WAL / SHM Size</span>
            <span className="font-bold text-gray-900 dark:text-white">{fmtBytes(report.wal_bytes + report.shm_bytes)}</span>
          </div>
          <div className="p-3 rounded-lg bg-gray-50 dark:bg-dark-hover">
            <span className="text-gray-400 block mb-0.5">Pages (Size)</span>
            <span className="font-bold text-gray-900 dark:text-white">{report.database_page_count} ({report.database_page_size} B)</span>
          </div>
          <div className="p-3 rounded-lg bg-gray-50 dark:bg-dark-hover">
            <span className="text-gray-400 block mb-0.5">Freelist Pages</span>
            <span className="font-bold text-gray-900 dark:text-white">{report.database_freelist}</span>
          </div>
        </div>
      </div>

      {/* On-Demand Archive Creation, Upload & Scheduled Backup Side-by-Side */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Hot Snapshot Archive */}
        <div className="p-6 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-sm space-y-4">
          <div>
            <h3 className="text-base font-bold text-gray-900 dark:text-white flex items-center space-x-2">
              <Archive className="w-5 h-5 text-emerald-600" />
              <span>Create &amp; Import Hot Archives</span>
            </h3>
            <p className="text-xs text-gray-500 dark:text-dark-muted mt-1">
              Uses atomic SQLite <code className="font-mono">VACUUM INTO</code> + SHA-256 verification without locking live Git traffic.
            </p>
          </div>

          <div className="space-y-2 text-xs">
            <label className="flex items-center space-x-2.5 p-2.5 rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg cursor-pointer">
              <input
                type="checkbox"
                checked={includeRegistry}
                onChange={e => setIncludeRegistry(e.target.checked)}
                className="rounded border-gray-300 text-emerald-600 focus:ring-emerald-500"
              />
              <span className="font-semibold text-gray-800 dark:text-white">
                Include Container Registry Images ({fmtBytes(report.registry_bytes)})
              </span>
            </label>
            <label className="flex items-center space-x-2.5 p-2.5 rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg cursor-pointer">
              <input
                type="checkbox"
                checked={includePackages}
                onChange={e => setIncludePackages(e.target.checked)}
                className="rounded border-gray-300 text-emerald-600 focus:ring-emerald-500"
              />
              <span className="font-semibold text-gray-800 dark:text-white">
                Include Artifactory Packages ({fmtBytes(report.artifactory_bytes)})
              </span>
            </label>
          </div>

          <div className="flex flex-wrap gap-2.5 pt-1">
            <button
              type="button"
              disabled={creating}
              onClick={handleCreateBackup}
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold flex items-center space-x-1.5 cursor-pointer"
            >
              {creating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Archive className="w-3.5 h-3.5" />}
              <span>{creating ? 'Creating Hot Archive...' : 'Create Backup Archive Now'}</span>
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept=".tar.gz,.tgz"
              className="hidden"
              onChange={handleUploadArchive}
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="px-4 py-2 rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg hover:bg-gray-50 dark:hover:bg-dark-hover text-xs font-semibold text-gray-800 dark:text-dark-text flex items-center space-x-1.5 cursor-pointer"
            >
              {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
              <span>{uploading ? 'Uploading...' : 'Upload .tar.gz Archive'}</span>
            </button>
          </div>
        </div>

        {/* Scheduled Backup Policy */}
        <form
          onSubmit={handleSaveSchedule}
          className="p-6 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-sm space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-gray-900 dark:text-white flex items-center space-x-2">
              <CalendarClock className="w-5 h-5 text-emerald-600" />
              <span>Scheduled Backups</span>
            </h3>
            <label className="inline-flex items-center space-x-2 text-xs font-bold cursor-pointer">
              <input
                type="checkbox"
                checked={schedEnabled}
                onChange={e => setSchedEnabled(e.target.checked)}
                className="rounded border-gray-300 text-emerald-600 focus:ring-emerald-500"
              />
              <span className={schedEnabled ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-500'}>
                {schedEnabled ? 'Enabled' : 'Disabled'}
              </span>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block font-semibold text-gray-700 dark:text-dark-text mb-1">Cadence Interval</label>
              <ThemedSelect
                value={String(schedHours)}
                onChange={v => setSchedHours(parseInt(v, 10) || 24)}
                ariaLabel="Backup Cadence Interval"
                buttonClassName="w-full py-2 font-normal bg-white dark:bg-dark-bg"
                options={[
                  { value: '1', label: 'Every 1 Hour' },
                  { value: '6', label: 'Every 6 Hours' },
                  { value: '12', label: 'Every 12 Hours' },
                  { value: '24', label: 'Daily (24 Hours)' },
                  { value: '168', label: 'Weekly (7 Days)' },
                ]}
              />
            </div>
            <div>
              <label className="block font-semibold text-gray-700 dark:text-dark-text mb-1">Retention (Keep Last)</label>
              <input
                type="number"
                min={1}
                max={365}
                value={schedKeepLast}
                onChange={e => setSchedKeepLast(parseInt(e.target.value, 10) || 7)}
                className="w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-900 dark:text-white font-mono"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-4 text-xs text-gray-700 dark:text-dark-text">
            <label className="inline-flex items-center space-x-2 cursor-pointer">
              <input
                type="checkbox"
                checked={schedIncReg}
                onChange={e => setSchedIncReg(e.target.checked)}
                className="rounded border-gray-300 text-emerald-600"
              />
              <span>Container Registry</span>
            </label>
            <label className="inline-flex items-center space-x-2 cursor-pointer">
              <input
                type="checkbox"
                checked={schedIncPkg}
                onChange={e => setSchedIncPkg(e.target.checked)}
                className="rounded border-gray-300 text-emerald-600"
              />
              <span>Artifactory Packages</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-gray-500 dark:text-dark-muted border-t border-gray-100 dark:border-dark-border">
            <div className="space-y-0.5">
              {report.schedule?.last_run_at && (
                <div>Last run: <span className="font-mono">{report.schedule.last_run_at}</span> ({report.schedule.last_status})</div>
              )}
              {report.schedule?.next_run_at && schedEnabled && (
                <div>Next run: <span className="font-mono">{report.schedule.next_run_at}</span></div>
              )}
            </div>
            <button
              type="submit"
              disabled={savingSched}
              className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              {savingSched ? 'Saving...' : 'Save Schedule'}
            </button>
          </div>
        </form>
      </div>

      {/* Stored Backup Archives & Restore Table */}
      <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-sm overflow-hidden">
        <div className="px-5 py-3.5 border-b border-gray-100 dark:border-dark-border flex items-center justify-between bg-gray-50/70 dark:bg-dark-hover/40">
          <div className="font-bold text-sm text-gray-900 dark:text-white flex items-center space-x-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            <span>Backup Archives &amp; Point-in-Time Restore ({report.backups?.length || 0})</span>
          </div>
          <span className="text-[11px] text-gray-500 font-mono">SHA-256 verified hot snapshots</span>
        </div>

        {!report.backups || report.backups.length === 0 ? (
          <div className="p-8 text-center text-xs text-gray-500 dark:text-dark-muted">
            No backup archives stored yet. Create a hot archive above or enable Scheduled Backups.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="text-gray-500 dark:text-dark-muted border-b border-gray-100 dark:border-dark-border">
                <tr>
                  <th className="py-2.5 px-4 font-semibold">Archive</th>
                  <th className="py-2.5 px-4 font-semibold">Trigger &amp; Scope</th>
                  <th className="py-2.5 px-4 font-semibold">Size</th>
                  <th className="py-2.5 px-4 font-semibold">Created</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-dark-border">
                {report.backups.map(b => (
                  <tr key={b.filename} className="hover:bg-gray-50/60 dark:hover:bg-dark-hover/40">
                    <td className="py-3 px-4">
                      <div className="font-mono font-bold text-gray-900 dark:text-white flex items-center space-x-1.5">
                        {b.verified && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />}
                        <span>{b.filename}</span>
                      </div>
                      {b.manifest?.db_sha256 && (
                        <div className="text-[10px] font-mono text-gray-400">
                          DB sha256: {b.manifest.db_sha256.slice(0, 16)}… · {b.manifest.repositories_count} repos · {b.manifest.users_count} users
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex flex-wrap gap-1">
                        <span className="px-1.5 py-0.5 rounded bg-gray-100 dark:bg-dark-hover text-gray-700 dark:text-gray-300 font-semibold uppercase text-[10px]">
                          {b.manifest?.trigger || 'archive'}
                        </span>
                        {b.manifest?.includes_registry && (
                          <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 text-[10px] font-semibold">
                            Registry
                          </span>
                        )}
                        {b.manifest?.includes_packages && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 text-[10px] font-semibold">
                            Artifactory
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-gray-700 dark:text-gray-300">{fmtBytes(b.size_bytes)}</td>
                    <td className="py-3 px-4 font-mono text-gray-500 dark:text-dark-muted">{b.created_at}</td>
                    <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                      <a
                        href={`/api/v1/admin/backups/${encodeURIComponent(b.filename)}/download`}
                        className="inline-flex items-center space-x-1 px-2.5 py-1 rounded border border-gray-300 dark:border-dark-border hover:bg-gray-100 dark:hover:bg-dark-hover text-gray-700 dark:text-dark-text font-semibold"
                      >
                        <Download className="w-3 h-3" />
                        <span>Download</span>
                      </a>
                      <button
                        type="button"
                        disabled={restoringName === b.filename}
                        onClick={() => handleRestoreArchive(b.filename)}
                        className="inline-flex items-center space-x-1 px-2.5 py-1 rounded bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white font-semibold cursor-pointer"
                      >
                        {restoringName === b.filename ? <Loader2 className="w-3 h-3 animate-spin" /> : <RotateCcw className="w-3 h-3" />}
                        <span>{restoringName === b.filename ? 'Restoring...' : 'Restore'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteArchive(b.filename)}
                        className="inline-flex items-center space-x-1 px-2 py-1 rounded border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 font-semibold cursor-pointer"
                        title="Delete Archive"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
