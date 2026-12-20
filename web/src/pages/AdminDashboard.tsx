import React, { useEffect, useRef, useState } from 'react';
import { api, User, Repository, AdminGitOverview, AdminGitInspectResponse } from '../lib/api';
import { showModalConfirm } from '../components/ModalDialog';
import { ThemedSelect } from '../components/ThemedSelect';
import { ToggleSwitch } from '../components/ToggleSwitch';
import { AdminStorageBackupPanel } from '../components/AdminStorageBackupPanel';
import { TOOLBOX_TOOLS } from './toolbox/registry';
import {
  Shield,
  Users,
  Database,
  Server,
  FolderGit2,
  GitBranch,
  Clock,
  CheckCircle2,
  AlertCircle,
  UserPlus,
  Trash2,
  UserCheck,
  UserX,
  RefreshCw,
  Cpu,
  Layers,
  Settings,
  HardDrive,
  Edit3,
  SlidersHorizontal,
  ScrollText,
  Search,
  Download,
  Ban,
  Wrench,
  Activity,
  Archive,
  Lock,
  Globe,
  KeyRound,
  Copy,
  Check,
  X
} from 'lucide-react';

const formatBytes = (bytes?: number): string => {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val < 10 && idx > 0 ? val.toFixed(1) : Math.round(val)} ${units[idx]}`;
};

export const AdminDashboard: React.FC = () => {
  const [stats, setStats] = useState<any>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [repos, setRepos] = useState<Repository[]>([]);
  const [gitOverview, setGitOverview] = useState<AdminGitOverview | null>(null);
  const [gitLoading, setGitLoading] = useState(false);
  const [inspectedRepo, setInspectedRepo] = useState<AdminGitInspectResponse | null>(null);
  const [inspectLoadingId, setInspectLoadingId] = useState<number | null>(null);
  const [gitBusyKey, setGitBusyKey] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<'overview' | 'storage' | 'users' | 'repos' | 'oidc' | 'audit' | 'system'>('overview');
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditSearch, setAuditSearch] = useState('');
  const [auditType, setAuditType] = useState('all');
  const [loading, setLoading] = useState(true);

  // User search & filter
  const [userSearch, setUserSearch] = useState('');
  const [userFilter, setUserFilter] = useState<'all' | 'admin' | 'standard' | 'suspended' | 'restricted'>('all');
  const [userSearching, setUserSearching] = useState(false);
  const userSearchRef = useRef('');
  const searchSeqRef = useRef(0);

  // Repository search & filter
  const [repoSearch, setRepoSearch] = useState('');
  const [repoFilter, setRepoFilter] = useState<'all' | 'public' | 'private' | 'archived' | 'active'>('all');
  const [repoSearching, setRepoSearching] = useState(false);
  const [repoPage, setRepoPage] = useState(1);
  const [repoPageSize, setRepoPageSize] = useState(20);
  const [repoTotal, setRepoTotal] = useState(0);
  const [archivingRepoId, setArchivingRepoId] = useState<number | null>(null);
  const repoSearchRef = useRef('');
  const repoFilterRef = useRef<'all' | 'public' | 'private' | 'archived' | 'active'>('all');
  const repoPageRef = useRef(1);
  const repoPageSizeRef = useRef(20);
  const repoSearchSeqRef = useRef(0);

  const hasMountedRef = useRef(false);

  // User creation modal
  const [showAddUserModal, setShowAddUserModal] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newIsAdmin, setNewIsAdmin] = useState(false);
  const [newCanDownload, setNewCanDownload] = useState(true);
  const [newMaxRepo, setNewMaxRepo] = useState(-1);
  const [newMaxOrg, setNewMaxOrg] = useState(-1);
  const [modalLoading, setModalLoading] = useState(false);

  // Edit user creation limits modal
  const [showEditLimitsModal, setShowEditLimitsModal] = useState(false);
  const [selectedUserForLimits, setSelectedUserForLimits] = useState<User | null>(null);
  const [userRepoLimit, setUserRepoLimit] = useState(-1);
  const [userOrgLimit, setUserOrgLimit] = useState(-1);
  const [userLimitsLoading, setUserLimitsLoading] = useState(false);

  // Server configuration modal
  const [showEditConfigModal, setShowEditConfigModal] = useState(false);
  const [cfgAppName, setCfgAppName] = useState('');
  const [cfgDomain, setCfgDomain] = useState('');
  const [cfgRootUrl, setCfgRootUrl] = useState('');
  const [cfgSshPort, setCfgSshPort] = useState(2222);
  const [cfgDefaultBranch, setCfgDefaultBranch] = useState('main');
  const [cfgDefaultRepoLimit, setCfgDefaultRepoLimit] = useState(-1);
  const [cfgDefaultOrgLimit, setCfgDefaultOrgLimit] = useState(-1);
  const [cfgEnableToolbox, setCfgEnableToolbox] = useState(true);
  const [cfgDisabledToolboxTools, setCfgDisabledToolboxTools] = useState<string[]>([]);
  const [cfgToolboxToolFilter, setCfgToolboxToolFilter] = useState('');
  const [cfgEnableVault, setCfgEnableVault] = useState(true);
  const [cfgEnableRegistry, setCfgEnableRegistry] = useState(true);
  const [cfgEnableArtifactory, setCfgEnableArtifactory] = useState(true);
  const [cfgEnablePages, setCfgEnablePages] = useState(true);
  const [cfgEnableForms, setCfgEnableForms] = useState(true);
  const [cfgEnableStudio, setCfgEnableStudio] = useState(true);
  const [cfgEnableSprints, setCfgEnableSprints] = useState(true);
  const [cfgEnableLandingPage, setCfgEnableLandingPage] = useState(true);
  const [cfgLoading, setCfgLoading] = useState(false);

  // OIDC / SSO Configuration state
  const [oidcEnabled, setOidcEnabled] = useState(false);
  const [oidcActive, setOidcActive] = useState(false);
  const [oidcProvider, setOidcProvider] = useState('google');
  const [oidcDisplayName, setOidcDisplayName] = useState('');
  const [oidcClientId, setOidcClientId] = useState('');
  const [oidcClientSecret, setOidcClientSecret] = useState('');
  const [oidcClientSecretSet, setOidcClientSecretSet] = useState(false);
  const [oidcIssuerUrl, setOidcIssuerUrl] = useState('');
  const [oidcAuthUrl, setOidcAuthUrl] = useState('');
  const [oidcTokenUrl, setOidcTokenUrl] = useState('');
  const [oidcUserInfoUrl, setOidcUserInfoUrl] = useState('');
  const [oidcScopes, setOidcScopes] = useState('');
  const [oidcAllowedDomains, setOidcAllowedDomains] = useState('');
  const [oidcAutoProvision, setOidcAutoProvision] = useState(true);
  const [oidcCallbackUrl, setOidcCallbackUrl] = useState('');
  const [oidcResolvedEndpoints, setOidcResolvedEndpoints] = useState<{
    discovered: boolean;
    auth_url: string;
    token_url: string;
    userinfo_url: string;
  }>({ discovered: false, auth_url: '', token_url: '', userinfo_url: '' });
  const [oidcShowAdvanced, setOidcShowAdvanced] = useState(false);
  const [oidcSaving, setOidcSaving] = useState(false);
  const [oidcDiscovering, setOidcDiscovering] = useState(false);
  const [oidcDiscoveryMsg, setOidcDiscoveryMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [oidcCopied, setOidcCopied] = useState(false);

  // Status message
  const [statusMsg, setStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const fetchAdminUsers = async (query: string) => {
    const seq = ++searchSeqRef.current;
    setUserSearching(true);
    try {
      const uList = await api.getAdminUsers(query);
      if (seq === searchSeqRef.current) {
        setUsers(uList || []);
      }
    } catch (err: any) {
      if (seq === searchSeqRef.current) {
        setStatusMsg({ type: 'error', text: err.message || 'Failed to search users.' });
      }
    } finally {
      if (seq === searchSeqRef.current) {
        setUserSearching(false);
      }
    }
  };

  const fetchAdminRepos = async (query: string, visibility: string, page = repoPageRef.current, pageSize = repoPageSizeRef.current) => {
    const seq = ++repoSearchSeqRef.current;
    setRepoSearching(true);
    try {
      const { repos: rList, total } = await api.getAdminReposPage(query, visibility, pageSize, (page - 1) * pageSize);
      if (seq === repoSearchSeqRef.current) {
        setRepos(rList || []);
        setRepoTotal(total);
      }
    } catch (err: any) {
      if (seq === repoSearchSeqRef.current) {
        setStatusMsg({ type: 'error', text: err.message || 'Failed to search repositories.' });
      }
    } finally {
      if (seq === repoSearchSeqRef.current) {
        setRepoSearching(false);
      }
    }
  };

  const loadGitOverview = async () => {
    setGitLoading(true);
    try {
      const g = await api.getAdminGitOverview();
      setGitOverview(g);
    } catch (err: any) {
      console.error(err);
    } finally {
      setGitLoading(false);
    }
  };

  const applyOIDCResponse = (o: any) => {
    if (!o) return;
    setOidcEnabled(Boolean(o.enabled));
    setOidcActive(Boolean(o.active));
    setOidcProvider(o.provider || 'google');
    setOidcDisplayName(o.display_name || '');
    setOidcClientId(o.client_id || '');
    setOidcClientSecret('');
    setOidcClientSecretSet(Boolean(o.client_secret_set));
    setOidcIssuerUrl(o.issuer_url || '');
    setOidcAuthUrl(o.auth_url || '');
    setOidcTokenUrl(o.token_url || '');
    setOidcUserInfoUrl(o.userinfo_url || '');
    setOidcScopes(o.scopes || '');
    setOidcAllowedDomains(o.allowed_domains || '');
    setOidcAutoProvision(o.auto_provision !== undefined ? Boolean(o.auto_provision) : true);
    setOidcCallbackUrl(o.callback_url || '');
    setOidcResolvedEndpoints({
      discovered: Boolean(o.discovered),
      auth_url: o.resolved_auth_url || '',
      token_url: o.resolved_token_url || '',
      userinfo_url: o.resolved_userinfo_url || '',
    });
  };

  const handleSaveOIDC = async (e: React.FormEvent) => {
    e.preventDefault();
    setOidcSaving(true);
    setStatusMsg(null);
    setOidcDiscoveryMsg(null);
    try {
      const res = await api.updateAdminOIDCConfig({
        enabled: oidcEnabled,
        provider: oidcProvider,
        display_name: oidcDisplayName,
        client_id: oidcClientId,
        client_secret: oidcClientSecret || undefined,
        issuer_url: oidcIssuerUrl,
        auth_url: oidcAuthUrl,
        token_url: oidcTokenUrl,
        userinfo_url: oidcUserInfoUrl,
        scopes: oidcScopes,
        allowed_domains: oidcAllowedDomains,
        auto_provision: oidcAutoProvision,
      });
      applyOIDCResponse(res);
      setStatusMsg({
        type: 'success',
        text: res.message || 'OIDC Single Sign-On settings saved and applied live.',
      });
    } catch (err: any) {
      setStatusMsg({ type: 'error', text: err.message || 'Failed to update OIDC settings.' });
    } finally {
      setOidcSaving(false);
    }
  };

  const handleTestOIDCDiscovery = async () => {
    if (!oidcIssuerUrl.trim()) {
      setOidcDiscoveryMsg({ type: 'error', text: 'Enter an Issuer URL first (e.g. https://keycloak.example.com/realms/main).' });
      return;
    }
    setOidcDiscovering(true);
    setOidcDiscoveryMsg(null);
    try {
      const res = await api.testAdminOIDCDiscovery(oidcIssuerUrl.trim());
      setOidcResolvedEndpoints({
        discovered: true,
        auth_url: res.authorization_endpoint || '',
        token_url: res.token_endpoint || '',
        userinfo_url: res.userinfo_endpoint || '',
      });
      setOidcDiscoveryMsg({
        type: 'success',
        text: `Discovery succeeded for ${res.issuer || oidcIssuerUrl.trim()}. Endpoints resolved automatically.`,
      });
    } catch (err: any) {
      setOidcDiscoveryMsg({
        type: 'error',
        text: err.message || 'Failed to discover OIDC endpoints.',
      });
    } finally {
      setOidcDiscovering(false);
    }
  };

  const handleCopyOIDCCallback = () => {
    if (!oidcCallbackUrl) return;
    navigator.clipboard?.writeText(oidcCallbackUrl).then(() => {
      setOidcCopied(true);
      setTimeout(() => setOidcCopied(false), 2000);
    }).catch(() => {});
  };

  useEffect(() => {
    if (activeTab === 'audit') {
      setAuditLoading(true);
      api.getAdminAuditLogs({ q: auditSearch, op_type: auditType, limit: 300 })
        .then(res => setAuditLogs(res.logs || []))
        .catch(() => setAuditLogs([]))
        .finally(() => setAuditLoading(false));
    }
  }, [activeTab, auditSearch, auditType]);

  const loadData = async () => {
    try {
      const [s, uList, rPageData, gData, oidcData] = await Promise.all([
        api.getAdminStats(),
        api.getAdminUsers(userSearchRef.current),
        api.getAdminReposPage(repoSearchRef.current, repoFilterRef.current, repoPageSizeRef.current, (repoPageRef.current - 1) * repoPageSizeRef.current),
        api.getAdminGitOverview().catch(() => null),
        api.getAdminOIDCConfig().catch(() => null),
      ]);
      setStats(s);
      setUsers(uList || []);
      setRepos(rPageData.repos || []);
      setRepoTotal(rPageData.total);
      if (gData) setGitOverview(gData);
      if (oidcData) applyOIDCResponse(oidcData);
    } catch (err: any) {
      console.error(err);
      setStatusMsg({ type: 'error', text: err.message || 'Failed to load administration data.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    hasMountedRef.current = true;
  }, []);

  useEffect(() => {
    userSearchRef.current = userSearch;
    if (!hasMountedRef.current) return;
    const timer = window.setTimeout(() => {
      fetchAdminUsers(userSearch);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [userSearch]);

  useEffect(() => {
    repoSearchRef.current = repoSearch;
    repoFilterRef.current = repoFilter;
    if (!hasMountedRef.current) return;
    setRepoPage(1);
    repoPageRef.current = 1;
    const timer = window.setTimeout(() => {
      fetchAdminRepos(repoSearch, repoFilter, 1, repoPageSizeRef.current);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [repoSearch, repoFilter]);

  const handleRepoPageChange = (nextPage: number, nextPageSize = repoPageSize) => {
    setRepoPage(nextPage);
    setRepoPageSize(nextPageSize);
    repoPageRef.current = nextPage;
    repoPageSizeRef.current = nextPageSize;
    fetchAdminRepos(repoSearchRef.current, repoFilterRef.current, nextPage, nextPageSize);
  };

  const handleToggleArchiveRepo = async (r: Repository) => {
    const nextArchived = !r.is_archived;
    const confirmed = await showModalConfirm({
      title: nextArchived ? 'Archive Repository' : 'Unarchive Repository',
      message: nextArchived
        ? `Archive "${r.owner_name}/${r.name}"? Archived repositories become read-only.`
        : `Unarchive "${r.owner_name}/${r.name}" to restore write access?`,
      confirmText: nextArchived ? 'Archive Repo' : 'Unarchive Repo',
      cancelText: 'Cancel',
      isDanger: nextArchived,
    });
    if (!confirmed) return;

    setArchivingRepoId(r.id);
    try {
      const updated = await api.adminArchiveRepo(r.id, nextArchived);
      setRepos(prev => prev.map(item => (item.id === r.id ? updated : item)));
      setStatusMsg({
        type: 'success',
        text: `${r.owner_name}/${r.name} has been ${nextArchived ? 'archived' : 'unarchived'}.`,
      });
    } catch (err: any) {
      setStatusMsg({ type: 'error', text: err.message || 'Failed to update archive status.' });
    } finally {
      setArchivingRepoId(null);
    }
  };

  const handleToggleAdmin = async (u: User) => {
    const action = u.is_admin ? 'revoke' : 'grant';
    const confirmed = await showModalConfirm({
      title: `${u.is_admin ? 'Revoke' : 'Grant'} Admin Privileges`,
      message: `Are you sure you want to ${action} admin privileges for @${u.username}?`,
      confirmText: `${u.is_admin ? 'Revoke' : 'Grant'} privileges`,
      cancelText: 'Cancel',
      isDanger: u.is_admin,
    });
    if (!confirmed) return;

    try {
      await api.adminUpdateUser(u.id, { is_admin: !u.is_admin });
      setStatusMsg({ type: 'success', text: `Updated admin privileges for @${u.username}.` });
      loadData();
    } catch (err: any) {
      setStatusMsg({ type: 'error', text: err.message || 'Failed to update user.' });
    }
  };

  const handleToggleActive = async (u: User) => {
    const action = u.is_active ? 'suspend' : 'reactivate';
    const confirmed = await showModalConfirm({
      title: `${u.is_active ? 'Suspend' : 'Reactivate'} Account`,
      message: `Are you sure you want to ${action} account @${u.username}?`,
      confirmText: `${u.is_active ? 'Suspend' : 'Reactivate'} account`,
      cancelText: 'Cancel',
      isDanger: u.is_active,
    });
    if (!confirmed) return;

    try {
      await api.adminUpdateUser(u.id, { is_active: !u.is_active });
      setStatusMsg({ type: 'success', text: `Account @${u.username} has been ${u.is_active ? 'suspended' : 'activated'}.` });
      loadData();
    } catch (err: any) {
      setStatusMsg({ type: 'error', text: err.message || 'Failed to update user status.' });
    }
  };

  const handleToggleDownload = async (u: User) => {
    const currentlyAllowed = u.can_download !== false;
    const nextAllowed = !currentlyAllowed;
    const confirmed = await showModalConfirm({
      title: currentlyAllowed ? 'Restrict User Downloads' : 'Allow User Downloads',
      message: currentlyAllowed
        ? `Restrict @${u.username} from downloading ZIP archives, Raw files, Release assets, Forking repositories, and running git clone/pull across all repositories? They will still be able to view code in the web browser.`
        : `Restore code download, ZIP archive, Fork, and git clone/pull permissions for @${u.username}?`,
      confirmText: currentlyAllowed ? 'Restrict Download' : 'Allow Download',
      cancelText: 'Cancel',
      isDanger: currentlyAllowed,
    });
    if (!confirmed) return;

    try {
      await api.adminUpdateUser(u.id, { can_download: nextAllowed });
      setStatusMsg({
        type: 'success',
        text: nextAllowed
          ? `Restored download and Git clone/pull permissions for @${u.username}.`
          : `Restricted downloads and Git clone/pull for @${u.username} (web view-only).`,
      });
      loadData();
    } catch (err: any) {
      setStatusMsg({ type: 'error', text: err.message || 'Failed to update download permission.' });
    }
  };

  const handleDeleteUser = async (u: User) => {
    const confirmed = await showModalConfirm({
      title: 'Delete User Account',
      message: `Are you sure you want to permanently delete user @${u.username} and all their repositories? This action cannot be undone.`,
      confirmText: 'Delete user',
      cancelText: 'Cancel',
      isDanger: true,
    });
    if (!confirmed) return;

    try {
      await api.adminDeleteUser(u.id);
      setStatusMsg({ type: 'success', text: `User @${u.username} and associated repositories deleted.` });
      loadData();
    } catch (err: any) {
      setStatusMsg({ type: 'error', text: err.message || 'Failed to delete user.' });
    }
  };

  const handleDeleteRepo = async (r: Repository) => {
    const confirmed = await showModalConfirm({
      title: 'Delete Repository Permanently',
      message: `Are you sure you want to permanently delete repository ${r.owner_name}/${r.name} from disk? This action cannot be undone.`,
      confirmText: 'Delete repository',
      cancelText: 'Cancel',
      isDanger: true,
    });
    if (!confirmed) return;

    try {
      await api.adminDeleteRepo(r.id);
      setStatusMsg({ type: 'success', text: `Repository ${r.owner_name}/${r.name} deleted successfully.` });
      loadData();
    } catch (err: any) {
      setStatusMsg({ type: 'error', text: err.message || 'Failed to delete repository.' });
    }
  };

  const handleOpenEditLimits = (u: User) => {
    setSelectedUserForLimits(u);
    setUserRepoLimit(u.max_repo_creation ?? -1);
    setUserOrgLimit(u.max_org_creation ?? -1);
    setShowEditLimitsModal(true);
  };

  const handleSaveUserLimits = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUserForLimits) return;
    setUserLimitsLoading(true);
    try {
      await api.adminUpdateUser(selectedUserForLimits.id, {
        max_repo_creation: Number(userRepoLimit),
        max_org_creation: Number(userOrgLimit),
      });
      setShowEditLimitsModal(false);
      setStatusMsg({ type: 'success', text: `Updated creation limits for @${selectedUserForLimits.username}.` });
      loadData();
    } catch (err: any) {
      setStatusMsg({ type: 'error', text: err.message || 'Failed to update user creation limits.' });
    } finally {
      setUserLimitsLoading(false);
    }
  };

  const handleOpenEditConfig = () => {
    if (stats) {
      setCfgAppName(stats.app_name || 'ProGit');
      setCfgDomain(stats.domain || 'progit.local');
      setCfgRootUrl(stats.root_url || 'https://progit.local/');
      setCfgSshPort(stats.ssh_port || 2222);
      setCfgDefaultBranch(stats.default_branch || 'main');
      setCfgDefaultRepoLimit(stats.default_repo_max_creation_limit ?? -1);
      setCfgDefaultOrgLimit(stats.default_org_max_creation_limit ?? -1);
      setCfgEnableToolbox(stats.enable_toolbox !== false);
      setCfgDisabledToolboxTools(Array.isArray(stats.disabled_toolbox_tools) ? stats.disabled_toolbox_tools : []);
      setCfgToolboxToolFilter('');
      setCfgEnableVault(stats.enable_vault !== false);
      setCfgEnableRegistry(stats.enable_registry !== false);
      setCfgEnableArtifactory(stats.enable_artifactory !== false);
      setCfgEnablePages(stats.enable_pages !== false);
      setCfgEnableForms(stats.enable_forms !== false);
      setCfgEnableStudio(stats.enable_studio !== false);
      setCfgEnableSprints(stats.enable_sprints !== false);
      setCfgEnableLandingPage(stats.enable_landing_page !== false);
    }
    setShowEditConfigModal(true);
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setCfgLoading(true);
    try {
      const res = await api.updateAdminConfig({
        app_name: cfgAppName,
        domain: cfgDomain,
        root_url: cfgRootUrl,
        ssh_port: Number(cfgSshPort),
        default_branch: cfgDefaultBranch.trim() || 'main',
        default_repo_max_creation_limit: Number(cfgDefaultRepoLimit),
        default_org_max_creation_limit: Number(cfgDefaultOrgLimit),
        enable_toolbox: cfgEnableToolbox,
        enable_toolbox_dns: cfgEnableToolbox && !cfgDisabledToolboxTools.includes('dns'),
        disabled_toolbox_tools: cfgDisabledToolboxTools,
        enable_vault: cfgEnableVault,
        enable_registry: cfgEnableRegistry,
        enable_artifactory: cfgEnableArtifactory,
        enable_pages: cfgEnablePages,
        enable_forms: cfgEnableForms,
        enable_studio: cfgEnableStudio,
        enable_sprints: cfgEnableSprints,
        enable_landing_page: cfgEnableLandingPage,
      });
      setShowEditConfigModal(false);
      window.dispatchEvent(new CustomEvent('progit:features-updated'));
      setStatusMsg({ type: 'success', text: res.message || 'Server configuration updated successfully.' });
      loadData();
    } catch (err: any) {
      setStatusMsg({ type: 'error', text: err.message || 'Failed to update server configuration.' });
    } finally {
      setCfgLoading(false);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalLoading(true);
    try {
      await api.adminCreateUser({
        username: newUsername,
        email: newEmail,
        password: newPassword,
        full_name: newFullName,
        is_admin: newIsAdmin,
        can_download: newIsAdmin ? true : newCanDownload,
        max_repo_creation: Number(newMaxRepo),
        max_org_creation: Number(newMaxOrg),
      });
      setShowAddUserModal(false);
      setNewUsername('');
      setNewEmail('');
      setNewPassword('');
      setNewFullName('');
      setNewIsAdmin(false);
      setNewCanDownload(true);
      setNewMaxRepo(-1);
      setNewMaxOrg(-1);
      setStatusMsg({ type: 'success', text: `User @${newUsername} created successfully.` });
      loadData();
    } catch (err: any) {
      setStatusMsg({ type: 'error', text: err.message || 'Failed to create user.' });
    } finally {
      setModalLoading(false);
    }
  };

  const handleMaintenance = async (op: 'checkpoint_wal' | 'vacuum') => {
    try {
      const res = await api.adminRunMaintenance(op);
      setStatusMsg({ type: 'success', text: res.message });
      loadData();
    } catch (err: any) {
      setStatusMsg({ type: 'error', text: err.message || 'Maintenance failed.' });
    }
  };

  const handleInspectGitRepo = async (repoId: number) => {
    if (inspectedRepo?.repo_id === repoId) {
      setInspectedRepo(null);
      return;
    }
    setInspectLoadingId(repoId);
    try {
      const res = await api.inspectAdminGitRepo(repoId);
      setInspectedRepo(res);
    } catch (err: any) {
      setStatusMsg({ type: 'error', text: err.message || 'Failed to inspect Git repository.' });
    } finally {
      setInspectLoadingId(null);
    }
  };

  const handleGitMaintenance = async (
    op: 'gc' | 'repack' | 'prune' | 'fsck' | 'update_server_info' | 'gc_all',
    repoId?: number,
    repoName?: string
  ) => {
    if (op === 'gc_all') {
      const confirmed = await showModalConfirm({
        title: 'Run Global Git Garbage Collection',
        message: 'Run `git gc --prune=now` sequentially across bare repositories on disk to reclaim unused Git pack space? Active clones and reads remain unaffected.',
        confirmText: 'Run Global Git GC',
        cancelText: 'Cancel',
        isDanger: false,
      });
      if (!confirmed) return;
    }

    const key = `${op}:${repoId ?? 'all'}`;
    setGitBusyKey(key);
    try {
      const res = await api.runAdminGitMaintenance(op, repoId);
      const freedText = res.freed_bytes && res.freed_bytes > 0 ? ` Freed ${formatBytes(res.freed_bytes)}.` : '';
      setStatusMsg({
        type: 'success',
        text: `${res.message}${freedText}${repoName && !res.message.includes(repoName) ? ` (${repoName})` : ''}`,
      });
      await loadGitOverview();
      if (repoId && inspectedRepo?.repo_id === repoId) {
        const refreshed = await api.inspectAdminGitRepo(repoId);
        setInspectedRepo(refreshed);
      }
      if (activeTab === 'repos') {
        await fetchAdminRepos(repoSearchRef.current, repoFilterRef.current);
      }
    } catch (err: any) {
      setStatusMsg({ type: 'error', text: err.message || 'Git maintenance command failed.' });
    } finally {
      setGitBusyKey(null);
    }
  };

  const normalizedQuery = userSearch.trim().toLowerCase();
  const filteredUsers = users.filter(u => {
    if (normalizedQuery) {
      const matchesText =
        u.username.toLowerCase().includes(normalizedQuery) ||
        (u.email && u.email.toLowerCase().includes(normalizedQuery)) ||
        (u.full_name && u.full_name.toLowerCase().includes(normalizedQuery));
      if (!matchesText) return false;
    }
    if (userFilter === 'admin' && !u.is_admin) return false;
    if (userFilter === 'standard' && u.is_admin) return false;
    if (userFilter === 'suspended' && u.is_active) return false;
    if (userFilter === 'restricted' && (u.is_admin || u.can_download !== false)) return false;
    return true;
  });

  if (loading) {
    return <div className="py-24 text-center text-sm text-gray-400">Loading admin console...</div>;
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="border-b border-gray-200 dark:border-dark-border pb-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white flex items-center">
            <Shield className="w-6 h-6 mr-2 text-emerald-600 dark:text-emerald-400" />
            ProGit Administration Panel
          </h1>
          <p className="text-sm text-gray-500 dark:text-dark-muted mt-1">
            Super Administrator management for users, repositories, maintenance, and server runtime.
          </p>
        </div>
        <div className="flex items-center space-x-2">
          <button
            onClick={() => setShowAddUserModal(true)}
            className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs flex items-center space-x-1.5 shadow-sm transition-colors"
          >
            <UserPlus className="w-4 h-4" />
            <span>Create User</span>
          </button>
        </div>
      </div>

      {statusMsg && (
        <div
          className={`p-4 rounded-xl text-sm flex items-center justify-between border ${
            statusMsg.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
              : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-800 dark:text-red-300'
          }`}
        >
          <div className="flex items-center space-x-2">
            {statusMsg.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
            )}
            <span>{statusMsg.text}</span>
          </div>
          <button
            onClick={() => setStatusMsg(null)}
            className="text-xs font-semibold hover:underline ml-4"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Left Side Menu + Content Pane */}
      <div className="flex flex-col lg:flex-row gap-6 items-start">
        <aside className="w-full lg:w-64 shrink-0 lg:sticky lg:top-20 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface p-3 shadow-sm">
          <div className="flex lg:flex-col gap-1 overflow-x-auto lg:overflow-visible pb-1 lg:pb-0">
            <div className="hidden lg:block px-3 pt-1 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-gray-400">
              Platform
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('overview')}
              className={`shrink-0 lg:w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === 'overview'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/60'
                  : 'text-gray-600 dark:text-dark-muted hover:bg-gray-100 dark:hover:bg-dark-hover border border-transparent'
              }`}
            >
              <span className="flex items-center space-x-2.5">
                <Activity className="w-4 h-4 shrink-0" />
                <span>System Overview</span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('storage')}
              className={`shrink-0 lg:w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === 'storage'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/60'
                  : 'text-gray-600 dark:text-dark-muted hover:bg-gray-100 dark:hover:bg-dark-hover border border-transparent'
              }`}
            >
              <span className="flex items-center space-x-2.5">
                <HardDrive className="w-4 h-4 shrink-0" />
                <span>Storage, DB &amp; Backups</span>
              </span>
            </button>

            <div className="hidden lg:block px-3 pt-3 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-gray-400">
              Management
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('users')}
              className={`shrink-0 lg:w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === 'users'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/60'
                  : 'text-gray-600 dark:text-dark-muted hover:bg-gray-100 dark:hover:bg-dark-hover border border-transparent'
              }`}
            >
              <span className="flex items-center space-x-2.5">
                <Users className="w-4 h-4 shrink-0" />
                <span>Users</span>
              </span>
              <span className="ml-2 px-2 py-0.5 rounded-full text-[10px] font-bold bg-gray-100 dark:bg-dark-hover text-gray-700 dark:text-dark-text">
                {stats?.users_count ?? users.length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('repos')}
              className={`shrink-0 lg:w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === 'repos'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/60'
                  : 'text-gray-600 dark:text-dark-muted hover:bg-gray-100 dark:hover:bg-dark-hover border border-transparent'
              }`}
            >
              <span className="flex items-center space-x-2.5">
                <FolderGit2 className="w-4 h-4 shrink-0" />
                <span>Repositories</span>
              </span>
              <span className="ml-2 px-2 py-0.5 rounded-full text-[10px] font-bold bg-gray-100 dark:bg-dark-hover text-gray-700 dark:text-dark-text">
                {stats?.repositories_count ?? repos.length}
              </span>
            </button>

            <div className="hidden lg:block px-3 pt-3 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-gray-400">
              Security &amp; Settings
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('oidc')}
              className={`shrink-0 lg:w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === 'oidc'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/60'
                  : 'text-gray-600 dark:text-dark-muted hover:bg-gray-100 dark:hover:bg-dark-hover border border-transparent'
              }`}
            >
              <span className="flex items-center space-x-2.5">
                <KeyRound className="w-4 h-4 shrink-0" />
                <span>SSO / OIDC</span>
              </span>
              <span
                className={`ml-2 w-2 h-2 rounded-full ${
                  oidcActive ? 'bg-emerald-500' : 'bg-gray-300 dark:bg-gray-600'
                }`}
                title={oidcActive ? 'OIDC SSO Active' : 'OIDC SSO Disabled'}
              />
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('system')}
              className={`shrink-0 lg:w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === 'system'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/60'
                  : 'text-gray-600 dark:text-dark-muted hover:bg-gray-100 dark:hover:bg-dark-hover border border-transparent'
              }`}
            >
              <span className="flex items-center space-x-2.5">
                <SlidersHorizontal className="w-4 h-4 shrink-0" />
                <span>Configuration</span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('audit')}
              className={`shrink-0 lg:w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === 'audit'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/60'
                  : 'text-gray-600 dark:text-dark-muted hover:bg-gray-100 dark:hover:bg-dark-hover border border-transparent'
              }`}
            >
              <span className="flex items-center space-x-2.5">
                <ScrollText className="w-4 h-4 shrink-0" />
                <span>Audit Logs</span>
              </span>
            </button>
          </div>
        </aside>

        <div className="flex-1 min-w-0 w-full space-y-6">

      {/* Audit Logs Tab */}
      {activeTab === 'audit' && (
        <div className="bg-white dark:bg-dark-surface border border-gray-200 dark:border-dark-border rounded-xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-gray-900 dark:text-white flex items-center space-x-2">
                <ScrollText className="w-4 h-4 text-emerald-500" />
                <span>Platform Audit Logs</span>
              </h2>
              <p className="text-xs text-gray-500 dark:text-dark-muted">
                Every user, repository, form, studio, and administrative action recorded for auditability.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={auditSearch}
                onChange={e => setAuditSearch(e.target.value)}
                placeholder="Search user, action, details..."
                className="px-3 py-1.5 rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-xs text-gray-900 dark:text-white"
              />
              <select
                value={auditType}
                onChange={e => setAuditType(e.target.value)}
                className="px-3 py-1.5 rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-xs text-gray-900 dark:text-white"
              >
                <option value="all">All Actions</option>
                <option value="auth_login">Auth Login</option>
                <option value="auth_register">Auth Register</option>
                <option value="auth_logout">Auth Logout</option>
                <option value="create_repo">Repo Create</option>
                <option value="push">Git Push / File</option>
                <option value="pull">Pull Request</option>
                <option value="issue">Issue</option>
                <option value="studio_create">Studio Create</option>
                <option value="studio_update">Studio Update</option>
                <option value="studio_delete">Studio Delete</option>
                <option value="form">Form Create</option>
                <option value="form_update">Form Update</option>
                <option value="form_delete">Form Delete</option>
                <option value="form_export">Form Export</option>
                <option value="admin_config">Admin Config</option>
                <option value="admin_backup">Admin Backup</option>
              </select>
              <button
                type="button"
                onClick={() => {
                  const csv = [
                    ['ID', 'Timestamp', 'User', 'Action', 'Repository', 'Details'].join(','),
                    ...auditLogs.map(l =>
                      [
                        l.id,
                        JSON.stringify(l.created_at),
                        JSON.stringify(l.username),
                        JSON.stringify(l.op_type),
                        JSON.stringify(l.repo_name || ''),
                        JSON.stringify(l.content || ''),
                      ].join(',')
                    ),
                  ].join('\n');
                  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `progit-audit-logs-${new Date().toISOString().slice(0, 10)}.csv`;
                  a.click();
                  URL.revokeObjectURL(url);
                }}
                className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-lg border border-gray-200 dark:border-dark-border text-xs font-semibold text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-dark-hover cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export CSV</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border border-gray-200 dark:border-dark-border">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-gray-50 dark:bg-dark-hover border-b border-gray-200 dark:border-dark-border text-gray-500 dark:text-dark-muted uppercase text-[11px]">
                  <th className="py-2.5 px-3">Time</th>
                  <th className="py-2.5 px-3">Actor</th>
                  <th className="py-2.5 px-3">Action</th>
                  <th className="py-2.5 px-3">Target</th>
                  <th className="py-2.5 px-3">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-dark-border">
                {auditLoading ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-gray-400">Loading audit logs...</td>
                  </tr>
                ) : auditLogs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-gray-400">No matching audit entries.</td>
                  </tr>
                ) : (
                  auditLogs.map(log => (
                    <tr key={log.id} className="hover:bg-gray-50/70 dark:hover:bg-white/[0.02]">
                      <td className="py-2.5 px-3 text-gray-500 whitespace-nowrap font-mono text-[11px]">
                        {new Date(log.created_at).toLocaleString()}
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-gray-900 dark:text-white whitespace-nowrap">
                        @{log.username}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-mono text-[11px] font-semibold">
                          {log.op_type}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-gray-600 dark:text-gray-300 whitespace-nowrap font-mono">
                        {log.repo_name || '—'}
                      </td>
                      <td className="py-2.5 px-3 text-gray-700 dark:text-gray-300">
                        {log.content}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Storage, DB, Archives & Scheduled Backups Tab */}
      {activeTab === 'storage' && (
        <AdminStorageBackupPanel
          onStatus={(type, text) => setStatusMsg({ type, text })}
          onRefreshOverview={loadData}
        />
      )}

      {/* Overview Tab */}
      {activeTab === 'overview' && stats && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-5 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-sm space-y-2">
              <span className="text-xs font-bold text-gray-400 uppercase">Total Users</span>
              <p className="text-2xl font-bold text-gray-900 dark:text-white">{stats.users_count}</p>
            </div>
            <div className="p-5 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-sm space-y-2">
              <span className="text-xs font-bold text-gray-400 uppercase">Total Repositories</span>
              <p className="text-2xl font-bold text-gray-900 dark:text-white">{stats.repositories_count}</p>
            </div>
            <div className="p-5 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-sm space-y-2">
              <span className="text-xs font-bold text-gray-400 uppercase">Server Uptime</span>
              <p className="text-xl font-bold text-gray-900 dark:text-white font-mono">{stats.uptime}</p>
            </div>
            <div className="p-5 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-sm space-y-2">
              <span className="text-xs font-bold text-gray-400 uppercase">Built-in SSH Server</span>
              <p className="text-base font-bold text-emerald-600 dark:text-emerald-400">
                {stats.ssh_enabled ? `Active (Port ${stats.ssh_port || 2222})` : 'Disabled'}
              </p>
            </div>
          </div>

          {/* Git Management Dashboard */}
          <div className="p-6 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-sm space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-gray-100 dark:border-dark-border">
              <div>
                <h3 className="font-bold text-base text-gray-900 dark:text-white flex items-center space-x-2">
                  <FolderGit2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                  <span>Git Management Dashboard</span>
                  {gitOverview?.git_version && (
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900">
                      git {gitOverview.git_version}
                    </span>
                  )}
                </h3>
                <p className="text-xs text-gray-500 dark:text-dark-muted mt-1">
                  Bare repository storage telemetry, object-store inspection, and live Git maintenance (`gc`, `repack`, `fsck`, `prune`).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={loadGitOverview}
                  disabled={gitLoading}
                  className="px-3 py-1.5 rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-hover hover:bg-gray-50 dark:hover:bg-dark-border text-gray-700 dark:text-dark-text text-xs font-semibold flex items-center space-x-1.5 transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${gitLoading ? 'animate-spin' : ''}`} />
                  <span>{gitLoading ? 'Scanning...' : 'Refresh Git Metrics'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleGitMaintenance('gc_all')}
                  disabled={gitBusyKey === 'gc_all:all'}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center space-x-1.5 shadow-sm transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <Wrench className="w-3.5 h-3.5" />
                  <span>{gitBusyKey === 'gc_all:all' ? 'Running GC...' : 'Run Global Git GC'}</span>
                </button>
              </div>
            </div>

            {gitOverview ? (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
                  <div className="p-4 rounded-xl bg-gray-50 dark:bg-dark-hover border border-gray-100 dark:border-dark-border space-y-1">
                    <span className="text-gray-400 font-semibold uppercase tracking-wide flex items-center justify-between">
                      <span>Total Git Disk Usage</span>
                      <HardDrive className="w-3.5 h-3.5 text-emerald-500" />
                    </span>
                    <p className="text-xl font-bold text-gray-900 dark:text-white font-mono">
                      {formatBytes(gitOverview.summary.total_size_bytes)}
                    </p>
                    <p className="text-[11px] text-gray-500 dark:text-dark-muted">
                      {gitOverview.summary.bare_repos_on_disk} bare repos • {gitOverview.summary.wiki_repos_on_disk} wiki stores
                      {gitOverview.summary.missing_on_disk > 0 ? ` • ${gitOverview.summary.missing_on_disk} missing` : ''}
                    </p>
                  </div>

                  <div className="p-4 rounded-xl bg-gray-50 dark:bg-dark-hover border border-gray-100 dark:border-dark-border space-y-1">
                    <span className="text-gray-400 font-semibold uppercase tracking-wide flex items-center justify-between">
                      <span>Visibility &amp; State</span>
                      <Layers className="w-3.5 h-3.5 text-emerald-500" />
                    </span>
                    <p className="text-lg font-bold text-gray-900 dark:text-white">
                      {gitOverview.summary.public_repos} Public <span className="text-gray-400 font-normal">/</span> {gitOverview.summary.private_repos} Private
                    </p>
                    <p className="text-[11px] text-gray-500 dark:text-dark-muted">
                      {gitOverview.summary.archived_repos} archived • {gitOverview.summary.fork_repos} forks
                    </p>
                  </div>

                  <div className="p-4 rounded-xl bg-gray-50 dark:bg-dark-hover border border-gray-100 dark:border-dark-border space-y-1">
                    <span className="text-gray-400 font-semibold uppercase tracking-wide flex items-center justify-between">
                      <span>Default Branch &amp; Root</span>
                      <GitBranch className="w-3.5 h-3.5 text-emerald-500" />
                    </span>
                    <p className="text-lg font-bold text-gray-900 dark:text-white font-mono">
                      {gitOverview.default_branch || 'main'}
                    </p>
                    <p className="text-[11px] text-gray-500 dark:text-dark-muted font-mono truncate" title={gitOverview.storage_root}>
                      {gitOverview.storage_root}
                    </p>
                  </div>

                  <div className="p-4 rounded-xl bg-gray-50 dark:bg-dark-hover border border-gray-100 dark:border-dark-border space-y-1">
                    <span className="text-gray-400 font-semibold uppercase tracking-wide flex items-center justify-between">
                      <span>Git Transport Health</span>
                      <Activity className="w-3.5 h-3.5 text-emerald-500" />
                    </span>
                    <p className={`text-base font-bold ${gitOverview.storage_accessible ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                      {gitOverview.storage_accessible ? 'Storage Online' : 'Storage Inaccessible'}
                    </p>
                    <p className="text-[11px] text-gray-500 dark:text-dark-muted font-mono">
                      HTTP ({gitOverview.http_protocol || 'http'}) • {gitOverview.ssh_enabled ? `SSH :${gitOverview.ssh_port}` : 'SSH Off'}
                    </p>
                  </div>
                </div>

                {/* Largest Repositories & Quick Object-Store Inspector */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-dark-muted">
                      Top Bare Repositories by Storage ({gitOverview.largest_repos.length})
                      {gitOverview.summary.scan_truncated ? ' • partial scan (time-bounded)' : ''}
                    </h4>
                    <button
                      type="button"
                      onClick={() => setActiveTab('repos')}
                      className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                    >
                      Search All Repositories →
                    </button>
                  </div>

                  {gitOverview.largest_repos.length === 0 ? (
                    <div className="p-6 text-center text-xs text-gray-500 dark:text-dark-muted rounded-xl border border-dashed border-gray-200 dark:border-dark-border">
                      No Git repositories initialized yet.
                    </div>
                  ) : (
                    <div className="rounded-xl border border-gray-200 dark:border-dark-border divide-y divide-gray-100 dark:divide-dark-border">
                      {gitOverview.largest_repos.map(repo => {
                        const isInspected = inspectedRepo?.repo_id === repo.id;
                        const gcBusy = gitBusyKey === `gc:${repo.id}`;
                        const fsckBusy = gitBusyKey === `fsck:${repo.id}`;
                        return (
                          <div key={repo.id} className="p-3.5 space-y-3">
                            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                              <div className="min-w-0 flex flex-wrap items-center gap-2">
                                <a
                                  href={`/${repo.full_name}`}
                                  className="font-bold text-sm text-emerald-600 dark:text-emerald-400 hover:underline truncate"
                                >
                                  {repo.full_name}
                                </a>
                                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-gray-100 dark:bg-dark-hover text-gray-600 dark:text-dark-muted inline-flex items-center space-x-1">
                                  {repo.is_private ? <Lock className="w-2.5 h-2.5" /> : <Globe className="w-2.5 h-2.5" />}
                                  <span>{repo.is_private ? 'Private' : 'Public'}</span>
                                </span>
                                {repo.is_archived && (
                                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 inline-flex items-center space-x-1">
                                    <Archive className="w-2.5 h-2.5" />
                                    <span>Archived</span>
                                  </span>
                                )}
                                <span className="px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400">
                                  {formatBytes(repo.size_bytes)}
                                </span>
                                <span className="text-[11px] font-mono text-gray-400">
                                  HEAD: {repo.default_branch}
                                </span>
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleInspectGitRepo(repo.id)}
                                  disabled={inspectLoadingId === repo.id}
                                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                                    isInspected
                                      ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                                      : 'border-gray-200 dark:border-dark-border text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-hover'
                                  }`}
                                >
                                  {inspectLoadingId === repo.id ? 'Inspecting...' : isInspected ? 'Hide Internals' : 'Inspect Git'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleGitMaintenance('gc', repo.id, repo.full_name)}
                                  disabled={gcBusy || !repo.exists_on_disk}
                                  className="px-2.5 py-1 rounded-lg text-xs font-semibold border border-gray-200 dark:border-dark-border text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-hover disabled:opacity-40 cursor-pointer"
                                >
                                  {gcBusy ? 'GC...' : 'git gc'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleGitMaintenance('fsck', repo.id, repo.full_name)}
                                  disabled={fsckBusy || !repo.exists_on_disk}
                                  className="px-2.5 py-1 rounded-lg text-xs font-semibold border border-gray-200 dark:border-dark-border text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-hover disabled:opacity-40 cursor-pointer"
                                >
                                  {fsckBusy ? 'Checking...' : 'git fsck'}
                                </button>
                              </div>
                            </div>

                            {isInspected && inspectedRepo && (
                              <div className="p-3.5 rounded-lg bg-gray-50 dark:bg-dark-hover border border-gray-200 dark:border-dark-border space-y-3">
                                {inspectedRepo.exists_on_disk && inspectedRepo.telemetry ? (
                                  <>
                                    <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5 text-xs font-mono">
                                      <div>
                                        <span className="text-gray-400 block text-[10px]">HEAD Ref</span>
                                        <span className="font-bold text-gray-900 dark:text-white">{inspectedRepo.telemetry.head_ref}</span>
                                      </div>
                                      <div>
                                        <span className="text-gray-400 block text-[10px]">Branches / Tags</span>
                                        <span className="font-bold text-gray-900 dark:text-white">
                                          {inspectedRepo.telemetry.branches_count} / {inspectedRepo.telemetry.tags_count}
                                        </span>
                                      </div>
                                      <div>
                                        <span className="text-gray-400 block text-[10px]">Packed Objects</span>
                                        <span className="font-bold text-gray-900 dark:text-white">
                                          {inspectedRepo.telemetry.in_pack_objects} ({inspectedRepo.telemetry.pack_files} packs)
                                        </span>
                                      </div>
                                      <div>
                                        <span className="text-gray-400 block text-[10px]">Loose Objects</span>
                                        <span className="font-bold text-gray-900 dark:text-white">
                                          {inspectedRepo.telemetry.loose_objects} ({inspectedRepo.telemetry.loose_size_kb} KB)
                                        </span>
                                      </div>
                                      <div>
                                        <span className="text-gray-400 block text-[10px]">Disk / Wiki</span>
                                        <span className="font-bold text-gray-900 dark:text-white">
                                          {formatBytes(inspectedRepo.telemetry.disk_size_bytes)}
                                          {inspectedRepo.telemetry.has_wiki ? ` + ${formatBytes(inspectedRepo.telemetry.wiki_size_bytes)}` : ''}
                                        </span>
                                      </div>
                                      <div>
                                        <span className="text-gray-400 block text-[10px]">Prunable / Garbage</span>
                                        <span className="font-bold text-gray-900 dark:text-white">
                                          {inspectedRepo.telemetry.prune_packable} / {inspectedRepo.telemetry.garbage_files}
                                        </span>
                                      </div>
                                    </div>
                                    <div className="flex flex-wrap gap-2 pt-1 border-t border-gray-200 dark:border-dark-border">
                                      {(['repack', 'prune', 'update_server_info'] as const).map(cmd => (
                                        <button
                                          key={cmd}
                                          type="button"
                                          onClick={() => handleGitMaintenance(cmd, repo.id, repo.full_name)}
                                          disabled={gitBusyKey === `${cmd}:${repo.id}`}
                                          className="px-2.5 py-1 rounded-md bg-white dark:bg-dark-surface border border-gray-200 dark:border-dark-border text-[11px] font-mono font-semibold text-gray-700 dark:text-dark-text hover:border-emerald-500 transition-colors cursor-pointer disabled:opacity-40"
                                        >
                                          {gitBusyKey === `${cmd}:${repo.id}` ? `Running ${cmd}...` : `git ${cmd.replace(/_/g, '-')}`}
                                        </button>
                                      ))}
                                    </div>
                                  </>
                                ) : (
                                  <p className="text-xs text-red-600 dark:text-red-400 font-mono">
                                    {inspectedRepo.error || 'Bare repository directory missing on disk.'}
                                  </p>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="text-xs text-gray-400 py-4">Loading Git subsystem telemetry...</div>
            )}
          </div>

          {/* Runtime Metrics */}
          <div className="p-6 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-sm space-y-4">
            <h3 className="font-bold text-base text-gray-900 dark:text-white flex items-center space-x-2">
              <Cpu className="w-5 h-5 text-emerald-600" />
              <span>Go Runtime & Memory Telemetry</span>
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs font-mono">
              <div className="p-3 rounded-lg bg-gray-50 dark:bg-dark-hover">
                <span className="text-gray-400 block mb-1">Go Version</span>
                <span className="font-bold text-gray-900 dark:text-white">{stats.go_version || 'Go 1.26+'}</span>
              </div>
              <div className="p-3 rounded-lg bg-gray-50 dark:bg-dark-hover">
                <span className="text-gray-400 block mb-1">Goroutines</span>
                <span className="font-bold text-gray-900 dark:text-white">{stats.num_goroutines || 0}</span>
              </div>
              <div className="p-3 rounded-lg bg-gray-50 dark:bg-dark-hover">
                <span className="text-gray-400 block mb-1">Allocated Memory</span>
                <span className="font-bold text-gray-900 dark:text-white">
                  {stats.memory_alloc_mb ? `${stats.memory_alloc_mb.toFixed(2)} MB` : 'N/A'}
                </span>
              </div>
              <div className="p-3 rounded-lg bg-gray-50 dark:bg-dark-hover">
                <span className="text-gray-400 block mb-1">Active Sessions</span>
                <span className="font-bold text-gray-900 dark:text-white">{stats.active_sessions_count || 1}</span>
              </div>
            </div>
          </div>

          {/* Maintenance Actions */}
          <div className="p-6 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-sm space-y-4">
            <h3 className="font-bold text-base text-gray-900 dark:text-white flex items-center space-x-2">
              <HardDrive className="w-5 h-5 text-emerald-600" />
              <span>Database Operations & Maintenance</span>
            </h3>
            <p className="text-xs text-gray-500 dark:text-dark-muted">
              Perform online transactional maintenance on the SQLite database and WAL write-ahead log.
            </p>
            <div className="flex flex-wrap gap-3">
              <button
                onClick={() => handleMaintenance('checkpoint_wal')}
                className="px-4 py-2 rounded-lg bg-gray-100 hover:bg-gray-200 dark:bg-dark-hover dark:hover:bg-dark-border text-gray-800 dark:text-dark-text text-xs font-semibold transition-colors flex items-center space-x-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Checkpoint & Truncate WAL</span>
              </button>
              <button
                onClick={() => handleMaintenance('vacuum')}
                className="px-4 py-2 rounded-lg bg-gray-100 hover:bg-gray-200 dark:bg-dark-hover dark:hover:bg-dark-border text-gray-800 dark:text-dark-text text-xs font-semibold transition-colors flex items-center space-x-1.5"
              >
                <Database className="w-3.5 h-3.5" />
                <span>Run Database VACUUM</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Users Tab */}
      {activeTab === 'users' && (
        <div className="space-y-4">
          {/* Search & Filter Toolbar */}
          <div className="p-4 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={userSearch}
                onChange={e => setUserSearch(e.target.value)}
                placeholder="Search users by username, email, or full name..."
                aria-label="Search users"
                className="w-full pl-9 pr-8 py-2 text-xs rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              {userSearch && (
                <button
                  type="button"
                  onClick={() => setUserSearch('')}
                  title="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 p-0.5 rounded"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center space-x-2">
              <ThemedSelect
                value={userFilter}
                onChange={v => setUserFilter(v as 'all' | 'admin' | 'standard' | 'suspended' | 'restricted')}
                ariaLabel="Filter users by role or status"
                align="right"
                options={[
                  { value: 'all', label: 'All Users' },
                  { value: 'admin', label: 'Super Admins' },
                  { value: 'standard', label: 'Standard Users' },
                  { value: 'restricted', label: 'Download Restricted' },
                  { value: 'suspended', label: 'Suspended' },
                ]}
              />

              <span className="text-xs text-gray-500 dark:text-dark-muted whitespace-nowrap px-2">
                {userSearching ? 'Searching...' : `${filteredUsers.length} user${filteredUsers.length === 1 ? '' : 's'}`}
              </span>
            </div>
          </div>

          <div className="bg-white dark:bg-dark-surface rounded-xl border border-gray-200 dark:border-dark-border shadow-sm divide-y divide-gray-100 dark:divide-dark-border overflow-hidden">
            <div className="p-4 bg-gray-50 dark:bg-dark-hover flex justify-between items-center text-xs font-bold text-gray-500 uppercase tracking-wider">
              <span>User Account</span>
              <span>Administrative Controls</span>
            </div>
            {filteredUsers.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                <p className="text-sm font-medium text-gray-700 dark:text-gray-300">
                  No users found{userSearch.trim() ? ` matching "${userSearch.trim()}"` : ''}.
                </p>
                {(userSearch || userFilter !== 'all') && (
                  <button
                    type="button"
                    onClick={() => {
                      setUserSearch('');
                      setUserFilter('all');
                    }}
                    className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
                  >
                    Clear search and filters
                  </button>
                )}
              </div>
            ) : (
              filteredUsers.map(u => (
            <div key={u.id} className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center space-x-2">
                  <a href={`/user/${u.username}`} className="font-bold text-sm text-gray-900 dark:text-white hover:underline">
                    @{u.username}
                  </a>
                  {u.is_admin ? (
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400">
                      Super Admin
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-gray-100 dark:bg-dark-hover text-gray-600 dark:text-dark-muted">
                      Standard User
                    </span>
                  )}
                  {!u.is_active && (
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-400">
                      Suspended
                    </span>
                  )}
                  {!u.is_admin && u.can_download === false && (
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                      Download Restricted
                    </span>
                  )}
                </div>
                <div className="text-xs text-gray-500 dark:text-dark-muted flex items-center space-x-2">
                  <span>{u.email}</span>
                  {u.full_name && <span>• {u.full_name}</span>}
                  <span>• Joined {new Date(u.created_at).toLocaleDateString()}</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px]">
                  <span className="px-2 py-0.5 rounded bg-gray-100 dark:bg-dark-hover text-gray-700 dark:text-dark-text border border-gray-200 dark:border-dark-border">
                    Repos: <strong className="text-gray-900 dark:text-white">{u.num_repos ?? 0}</strong> / {u.max_repo_creation === -1 ? (stats?.default_repo_max_creation_limit === -1 ? 'Unlimited' : `${stats?.default_repo_max_creation_limit} (Global)`) : u.max_repo_creation}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-gray-100 dark:bg-dark-hover text-gray-700 dark:text-dark-text border border-gray-200 dark:border-dark-border">
                    Orgs: <strong className="text-gray-900 dark:text-white">{u.num_orgs ?? 0}</strong> / {u.max_org_creation === -1 ? (stats?.default_org_max_creation_limit === -1 ? 'Unlimited' : `${stats?.default_org_max_creation_limit} (Global)`) : u.max_org_creation}
                  </span>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => handleOpenEditLimits(u)}
                  title="Configure repository and organization creation limits"
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50 dark:bg-indigo-950/30 text-indigo-700 dark:text-indigo-400 hover:bg-indigo-100 dark:hover:bg-indigo-900/40 transition-colors flex items-center space-x-1"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>Limits</span>
                </button>

                {!u.is_admin && (
                  <button
                    onClick={() => handleToggleDownload(u)}
                    title={u.can_download !== false ? 'Restrict code downloads, ZIP archives, Forking, and Git clone/pull (view-only)' : 'Allow code downloads and Git clone/pull'}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors flex items-center space-x-1 ${
                      u.can_download !== false
                        ? 'border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/40'
                        : 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-900/40'
                    }`}
                  >
                    {u.can_download !== false ? <Ban className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
                    <span>{u.can_download !== false ? 'Restrict Download' : 'Allow Download'}</span>
                  </button>
                )}

                <button
                  onClick={() => handleToggleAdmin(u)}
                  title={u.is_admin ? 'Demote to regular user' : 'Promote to administrator'}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors flex items-center space-x-1 ${
                    u.is_admin
                      ? 'border-amber-200 bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-400 hover:bg-amber-100'
                      : 'border-emerald-200 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-100'
                  }`}
                >
                  <Shield className="w-3.5 h-3.5" />
                  <span>{u.is_admin ? 'Demote' : 'Make Admin'}</span>
                </button>

                <button
                  onClick={() => handleToggleActive(u)}
                  title={u.is_active ? 'Suspend account' : 'Reactivate account'}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors flex items-center space-x-1 ${
                    u.is_active
                      ? 'border-gray-200 dark:border-dark-border text-gray-700 dark:text-dark-text hover:bg-gray-100 dark:hover:bg-dark-hover'
                      : 'border-emerald-200 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-100'
                  }`}
                >
                  {u.is_active ? <UserX className="w-3.5 h-3.5" /> : <UserCheck className="w-3.5 h-3.5" />}
                  <span>{u.is_active ? 'Suspend' : 'Activate'}</span>
                </button>

                <button
                  onClick={() => handleDeleteUser(u)}
                  title="Permanently delete user account and repositories"
                  className="p-1.5 rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Repositories Tab */}
      {activeTab === 'repos' && (
        <div className="space-y-4">
          {/* Repository Search & Filter Toolbar */}
          <div className="p-4 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={repoSearch}
                onChange={e => setRepoSearch(e.target.value)}
                placeholder="Search repositories by owner/name, description, or default branch..."
                aria-label="Search repositories"
                className="w-full pl-9 pr-8 py-2 text-xs rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              {repoSearch && (
                <button
                  type="button"
                  onClick={() => setRepoSearch('')}
                  title="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 p-0.5 rounded"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center space-x-2">
              <ThemedSelect
                value={repoFilter}
                onChange={v => setRepoFilter(v as 'all' | 'public' | 'private' | 'archived' | 'active')}
                ariaLabel="Filter repositories by visibility or archive state"
                align="right"
                options={[
                  { value: 'all', label: 'All Repositories' },
                  { value: 'public', label: 'Public Only' },
                  { value: 'private', label: 'Private Only' },
                  { value: 'archived', label: 'Archived' },
                  { value: 'active', label: 'Active (Non-Archived)' },
                ]}
              />

              <span className="text-xs text-gray-500 dark:text-dark-muted whitespace-nowrap px-2">
                {repoSearching ? 'Searching...' : `${repoTotal} repo${repoTotal === 1 ? '' : 's'}`}
              </span>
            </div>
          </div>

          <div className="bg-white dark:bg-dark-surface rounded-xl border border-gray-200 dark:border-dark-border shadow-sm divide-y divide-gray-100 dark:divide-dark-border overflow-hidden">
            <div className="p-4 bg-gray-50 dark:bg-dark-hover flex justify-between items-center text-xs font-bold text-gray-500 uppercase tracking-wider">
              <span>Repository</span>
              <span>Administrative Controls</span>
            </div>
            {repos.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                <p className="text-sm font-medium text-gray-700 dark:text-gray-300">
                  No repositories found{repoSearch.trim() ? ` matching "${repoSearch.trim()}"` : ''}.
                </p>
                {(repoSearch || repoFilter !== 'all') && (
                  <button
                    type="button"
                    onClick={() => {
                      setRepoSearch('');
                      setRepoFilter('all');
                    }}
                    className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                  >
                    Clear search and filters
                  </button>
                )}
              </div>
            ) : (
              repos.map(r => (
                <div key={r.id} className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <a href={`/${r.owner_name}/${r.name}`} className="font-bold text-sm text-emerald-600 dark:text-emerald-400 hover:underline">
                        {r.owner_name} / {r.name}
                      </a>
                      {r.is_private ? (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-gray-100 dark:bg-dark-hover text-gray-600 dark:text-dark-muted">
                          Private
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400">
                          Public
                        </span>
                      )}
                      {r.is_archived && (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300">
                          Archived
                        </span>
                      )}
                      {r.size_bytes > 0 && (
                        <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-gray-100 dark:bg-dark-hover text-gray-600 dark:text-dark-muted">
                          {formatBytes(r.size_bytes)}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-gray-500 dark:text-dark-muted mt-0.5">{r.description || 'No description'}</p>
                    <div className="flex items-center space-x-3 text-xs text-gray-400 mt-1">
                      <span>{r.num_stars} stars</span>
                      <span>•</span>
                      <span>Branch: {r.default_branch}</span>
                    </div>
                  </div>
                  <div className="flex items-center space-x-2 flex-shrink-0">
                    <button
                      type="button"
                      onClick={() => handleGitMaintenance('gc', r.id, `${r.owner_name}/${r.name}`)}
                      disabled={gitBusyKey === `gc:${r.id}`}
                      title="Run git gc --prune=now on bare repository"
                      className="px-3 py-1.5 rounded-lg border border-gray-200 dark:border-dark-border text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-hover text-xs font-semibold flex items-center space-x-1.5 transition-colors cursor-pointer disabled:opacity-40"
                    >
                      <Wrench className="w-3.5 h-3.5" />
                      <span>{gitBusyKey === `gc:${r.id}` ? 'Running GC...' : 'Git GC'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleArchiveRepo(r)}
                      disabled={archivingRepoId === r.id}
                      title={r.is_archived ? 'Unarchive repository (restore writes)' : 'Archive inactive repository (make read-only)'}
                      className={`px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center space-x-1.5 transition-colors cursor-pointer disabled:opacity-40 ${
                        r.is_archived
                          ? 'border-emerald-200 dark:border-emerald-900/60 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
                          : 'border-amber-200 dark:border-amber-900/60 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40'
                      }`}
                    >
                      <Archive className="w-3.5 h-3.5" />
                      <span>{archivingRepoId === r.id ? 'Updating...' : r.is_archived ? 'Unarchive' : 'Archive'}</span>
                    </button>
                    <button
                      onClick={() => handleDeleteRepo(r)}
                      title="Permanently delete repository from disk"
                      className="px-3 py-1.5 rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 text-xs font-semibold flex items-center space-x-1.5 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete Repo</span>
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Repository Pagination */}
          {repoTotal > 0 && (() => {
            const totalPages = Math.max(1, Math.ceil(repoTotal / repoPageSize));
            const startIdx = (repoPage - 1) * repoPageSize + 1;
            const endIdx = Math.min(repoPage * repoPageSize, repoTotal);
            return (
              <div className="px-4 py-3 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface flex flex-wrap items-center justify-between gap-3 text-xs text-gray-600 dark:text-dark-muted">
                <div className="flex items-center space-x-3">
                  <span>
                    Showing <strong className="text-gray-900 dark:text-white">{startIdx}</strong>–<strong className="text-gray-900 dark:text-white">{endIdx}</strong> of <strong className="text-gray-900 dark:text-white">{repoTotal}</strong> repositories
                  </span>
                  <div className="w-28">
                    <ThemedSelect
                      value={String(repoPageSize)}
                      onChange={v => handleRepoPageChange(1, Number(v))}
                      ariaLabel="Repositories per page"
                      options={[
                        { value: '10', label: '10 / page' },
                        { value: '20', label: '20 / page' },
                        { value: '50', label: '50 / page' },
                        { value: '100', label: '100 / page' },
                      ]}
                    />
                  </div>
                </div>
                <div className="flex items-center space-x-1.5">
                  <button
                    type="button"
                    disabled={repoPage <= 1 || repoSearching}
                    onClick={() => handleRepoPageChange(Math.max(1, repoPage - 1))}
                    className="px-3 py-1.5 rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg hover:bg-gray-100 dark:hover:bg-dark-hover font-semibold disabled:opacity-40 cursor-pointer"
                  >
                    Previous
                  </button>
                  <span className="px-2.5 font-semibold text-gray-800 dark:text-dark-text">
                    Page {repoPage} of {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={repoPage >= totalPages || repoSearching}
                    onClick={() => handleRepoPageChange(Math.min(totalPages, repoPage + 1))}
                    className="px-3 py-1.5 rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg hover:bg-gray-100 dark:hover:bg-dark-hover font-semibold disabled:opacity-40 cursor-pointer"
                  >
                    Next
                  </button>
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* SSO / OIDC Tab */}
      {activeTab === 'oidc' && (
        <div className="space-y-6">
          {/* Header & Status Banner */}
          <div className="p-6 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-sm space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-gray-100 dark:border-dark-border">
              <div className="flex items-start space-x-3">
                <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/60">
                  <KeyRound className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-base text-gray-900 dark:text-white flex items-center space-x-2">
                    <span>OpenID Connect (OIDC) &amp; OAuth2 Single Sign-On</span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400">
                      Built-in OSS
                    </span>
                  </h3>
                  <p className="text-xs text-gray-500 dark:text-dark-muted mt-0.5">
                    Allow team members to sign in with Keycloak, ZTrust, Google Workspace, GitHub, Microsoft 365, Okta, Authentik, or any standard OIDC provider. Changes hot-reload live without restarting ProGit.
                  </p>
                </div>
              </div>
              <div className="flex items-center space-x-2 flex-shrink-0">
                <span
                  className={`inline-flex items-center space-x-1.5 px-3 py-1 rounded-full text-xs font-bold ${
                    oidcActive
                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/60'
                      : 'bg-gray-100 text-gray-600 dark:bg-dark-hover dark:text-dark-muted border border-gray-200 dark:border-dark-border'
                  }`}
                >
                  <span className={`w-2 h-2 rounded-full ${oidcActive ? 'bg-emerald-500 animate-pulse' : 'bg-gray-400'}`} />
                  <span>{oidcActive ? 'Active on /login' : 'Disabled'}</span>
                </span>
              </div>
            </div>

            {/* Callback / Redirect URI Box */}
            <div className="p-4 rounded-xl bg-gray-50 dark:bg-dark-bg border border-gray-200 dark:border-dark-border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[11px] font-bold uppercase tracking-wider text-gray-500 dark:text-dark-muted">
                  Authorized Redirect / Callback URI (Register this in your Identity Provider)
                </div>
                <div className="font-mono text-xs sm:text-sm font-semibold text-emerald-700 dark:text-emerald-400 mt-1 break-all">
                  {oidcCallbackUrl || `${window.location.origin}/api/v1/auth/oidc/callback`}
                </div>
              </div>
              <button
                type="button"
                onClick={handleCopyOIDCCallback}
                className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-surface hover:bg-gray-100 dark:hover:bg-dark-hover text-xs font-semibold text-gray-700 dark:text-dark-text transition-colors flex-shrink-0 cursor-pointer"
              >
                {oidcCopied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{oidcCopied ? 'Copied!' : 'Copy URI'}</span>
              </button>
            </div>

            <form onSubmit={handleSaveOIDC} className="space-y-5">
              {/* Master Enable Toggle */}
              <div className="flex items-center justify-between p-4 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg/50">
                <div>
                  <div className="text-sm font-bold text-gray-900 dark:text-white">
                    Enable OpenID Connect (OIDC) SSO
                  </div>
                  <div className="text-xs text-gray-500 dark:text-dark-muted">
                    Show the Single Sign-On button on the login page. Local password login always remains available as an emergency fallback.
                  </div>
                </div>
                <label className="relative inline-flex items-center cursor-pointer flex-shrink-0 ml-4">
                  <input
                    type="checkbox"
                    checked={oidcEnabled}
                    onChange={e => setOidcEnabled(e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-emerald-500 rounded-full peer dark:bg-gray-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-gray-600 peer-checked:bg-emerald-600" />
                </label>
              </div>

              {/* Provider Preset & Display Name */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1 uppercase">
                    Identity Provider *
                  </label>
                  <ThemedSelect
                    value={oidcProvider}
                    onChange={val => {
                      setOidcProvider(val);
                      setOidcDiscoveryMsg(null);
                    }}
                    ariaLabel="Identity Provider"
                    buttonClassName="w-full py-2 text-sm font-normal bg-white dark:bg-dark-bg"
                    options={[
                      { value: 'keycloak', label: 'Keycloak (OIDC Discovery)' },
                      { value: 'ztrust', label: 'ZTrust IAM (OIDC Discovery)' },
                      { value: 'google', label: 'Google Workspace / Gmail' },
                      { value: 'github', label: 'GitHub OAuth2' },
                      { value: 'microsoft', label: 'Microsoft 365 / Entra ID' },
                      { value: 'okta', label: 'Okta (OIDC Discovery)' },
                      { value: 'authentik', label: 'Authentik (OIDC Discovery)' },
                      { value: 'generic', label: 'Generic OpenID Connect' },
                    ]}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1 uppercase">
                    Login Button Display Name (Optional)
                  </label>
                  <input
                    type="text"
                    value={oidcDisplayName}
                    onChange={e => setOidcDisplayName(e.target.value)}
                    placeholder={
                      oidcProvider === 'keycloak'
                        ? 'Keycloak SSO'
                        : oidcProvider === 'ztrust'
                        ? 'ZTrust SSO'
                        : oidcProvider === 'google'
                        ? 'Google Workspace'
                        : oidcProvider === 'github'
                        ? 'GitHub'
                        : oidcProvider === 'microsoft'
                        ? 'Microsoft 365'
                        : 'Corporate SSO (OIDC)'
                    }
                    className="w-full px-3 py-2 text-sm rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              {/* Client ID & Client Secret */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1 uppercase">
                    Client ID {oidcEnabled ? '*' : ''}
                  </label>
                  <input
                    type="text"
                    required={oidcEnabled}
                    value={oidcClientId}
                    onChange={e => setOidcClientId(e.target.value)}
                    placeholder="e.g. 123456789-abcdef.apps.googleusercontent.com"
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text uppercase">
                      Client Secret
                    </label>
                    {oidcClientSecretSet && (
                      <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                        Secret Configured
                      </span>
                    )}
                  </div>
                  <input
                    type="password"
                    value={oidcClientSecret}
                    onChange={e => setOidcClientSecret(e.target.value)}
                    placeholder={oidcClientSecretSet ? '•••••••••••• (leave blank to keep existing)' : 'Enter OAuth2 / OIDC Client Secret'}
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              {/* Issuer / Discovery URL (Keycloak / Okta / Authentik / Generic) */}
              {!['google', 'github', 'microsoft'].includes(oidcProvider) && (
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text uppercase">
                    Issuer / Discovery URL (`/.well-known/openid-configuration`)
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="url"
                      value={oidcIssuerUrl}
                      onChange={e => setOidcIssuerUrl(e.target.value)}
                      placeholder="https://sso.yourcompany.com/realms/main"
                      className="flex-1 px-3 py-2 text-sm font-mono rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                    <button
                      type="button"
                      disabled={oidcDiscovering}
                      onClick={handleTestOIDCDiscovery}
                      className="inline-flex items-center justify-center space-x-1.5 px-4 py-2 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-emerald-700 dark:text-emerald-400 text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer flex-shrink-0"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${oidcDiscovering ? 'animate-spin' : ''}`} />
                      <span>{oidcDiscovering ? 'Discovering...' : 'Test Discovery'}</span>
                    </button>
                  </div>
                  {oidcDiscoveryMsg && (
                    <div
                      className={`p-3 rounded-lg text-xs flex items-center space-x-2 border ${
                        oidcDiscoveryMsg.type === 'success'
                          ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-400'
                          : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800 text-red-700 dark:text-red-400'
                      }`}
                    >
                      {oidcDiscoveryMsg.type === 'success' ? (
                        <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
                      ) : (
                        <AlertCircle className="w-4 h-4 flex-shrink-0" />
                      )}
                      <span>{oidcDiscoveryMsg.text}</span>
                    </div>
                  )}
                </div>
              )}

              {/* Security & Provisioning */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1 uppercase">
                    Allowed Email Domains (Optional Whitelist)
                  </label>
                  <input
                    type="text"
                    value={oidcAllowedDomains}
                    onChange={e => setOidcAllowedDomains(e.target.value)}
                    placeholder="e.g. yourcompany.com, subsidiary.io (blank = allow all)"
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <div className="flex items-center justify-between p-3.5 rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50/70 dark:bg-dark-bg/50">
                  <div>
                    <div className="text-xs font-bold text-gray-900 dark:text-white uppercase">
                      Auto-Provision Users (JIT)
                    </div>
                    <div className="text-[11px] text-gray-500 dark:text-dark-muted mt-0.5">
                      Automatically create ProGit accounts on first OIDC login
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={oidcAutoProvision}
                    onChange={e => setOidcAutoProvision(e.target.checked)}
                    className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                  />
                </div>
              </div>

              {/* Advanced Manual Endpoints Toggle */}
              <div className="border-t border-gray-100 dark:border-dark-border pt-3">
                <button
                  type="button"
                  onClick={() => setOidcShowAdvanced(!oidcShowAdvanced)}
                  className="text-xs font-semibold text-gray-600 dark:text-dark-muted hover:text-emerald-600 dark:hover:text-emerald-400 flex items-center space-x-1 cursor-pointer"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>{oidcShowAdvanced ? 'Hide Advanced Endpoints & Scopes' : 'Show Advanced Manual Endpoints & Scopes'}</span>
                </button>

                {oidcShowAdvanced && (
                  <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4 p-4 rounded-xl bg-gray-50 dark:bg-dark-bg border border-gray-200 dark:border-dark-border">
                    <div>
                      <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1 uppercase">
                        Custom Scopes
                      </label>
                      <input
                        type="text"
                        value={oidcScopes}
                        onChange={e => setOidcScopes(e.target.value)}
                        placeholder="openid email profile"
                        className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-surface text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1 uppercase">
                        Authorization URL Override
                      </label>
                      <input
                        type="url"
                        value={oidcAuthUrl}
                        onChange={e => setOidcAuthUrl(e.target.value)}
                        placeholder="Auto-resolved from preset or discovery"
                        className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-surface text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1 uppercase">
                        Token URL Override
                      </label>
                      <input
                        type="url"
                        value={oidcTokenUrl}
                        onChange={e => setOidcTokenUrl(e.target.value)}
                        placeholder="Auto-resolved from preset or discovery"
                        className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-surface text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1 uppercase">
                        UserInfo URL Override
                      </label>
                      <input
                        type="url"
                        value={oidcUserInfoUrl}
                        onChange={e => setOidcUserInfoUrl(e.target.value)}
                        placeholder="Auto-resolved from preset or discovery"
                        className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-surface text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Active Resolved Endpoints Summary */}
              {oidcResolvedEndpoints.auth_url && (
                <div className="p-4 rounded-xl bg-emerald-50/50 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-900/50 space-y-1.5 text-xs font-mono">
                  <div className="font-sans font-bold text-emerald-800 dark:text-emerald-300 text-[11px] uppercase tracking-wider mb-1">
                    Active Resolved OIDC Endpoints {oidcResolvedEndpoints.discovered ? '(Auto-Discovered)' : '(Preset / Manual)'}
                  </div>
                  <div className="text-gray-700 dark:text-dark-text truncate">
                    <span className="text-gray-500">Auth: </span>{oidcResolvedEndpoints.auth_url}
                  </div>
                  <div className="text-gray-700 dark:text-dark-text truncate">
                    <span className="text-gray-500">Token: </span>{oidcResolvedEndpoints.token_url}
                  </div>
                  {oidcResolvedEndpoints.userinfo_url && (
                    <div className="text-gray-700 dark:text-dark-text truncate">
                      <span className="text-gray-500">UserInfo: </span>{oidcResolvedEndpoints.userinfo_url}
                    </div>
                  )}
                </div>
              )}

              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  disabled={oidcSaving}
                  className="inline-flex items-center space-x-2 px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-sm transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{oidcSaving ? 'Saving & Hot-Reloading...' : 'Save OIDC Settings & Apply Live'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Configuration Tab */}
      {activeTab === 'system' && stats && (
        <div className="p-6 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-sm space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-gray-100 dark:border-dark-border">
            <h3 className="font-bold text-base text-gray-900 dark:text-white flex items-center space-x-2">
              <Settings className="w-5 h-5 text-emerald-600" />
              <span>Active Server Configuration</span>
            </h3>
            <button
              type="button"
              onClick={handleOpenEditConfig}
              className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>Edit Configuration</span>
            </button>
          </div>
          <div className="space-y-2 text-xs font-mono">
            <div className="p-3 rounded-lg bg-gray-50 dark:bg-dark-hover flex justify-between">
              <span className="text-gray-500">Application Name:</span>
              <span className="font-bold text-gray-800 dark:text-white">{stats.app_name}</span>
            </div>
            <div className="p-3 rounded-lg bg-gray-50 dark:bg-dark-hover flex justify-between">
              <span className="text-gray-500">Server Domain:</span>
              <span className="font-bold text-gray-800 dark:text-white">{stats.domain}</span>
            </div>
            <div className="p-3 rounded-lg bg-gray-50 dark:bg-dark-hover flex justify-between">
              <span className="text-gray-500">Root URL:</span>
              <span className="font-bold text-gray-800 dark:text-white">{stats.root_url}</span>
            </div>
            <div className="p-3 rounded-lg bg-gray-50 dark:bg-dark-hover flex justify-between">
              <span className="text-gray-500">Database Path:</span>
              <span className="font-bold text-gray-800 dark:text-white">{stats.database_path}</span>
            </div>
            <div className="p-3 rounded-lg bg-gray-50 dark:bg-dark-hover flex justify-between">
              <span className="text-gray-500">Repositories Directory:</span>
              <span className="font-bold text-gray-800 dark:text-white">{stats.repositories_path}</span>
            </div>
            <div className="p-3 rounded-lg bg-gray-50 dark:bg-dark-hover flex justify-between">
              <span className="text-gray-500">Global Default Branch:</span>
              <span className="font-bold text-gray-800 dark:text-white">{stats.default_branch || 'main'}</span>
            </div>
            <div className="p-3 rounded-lg bg-gray-50 dark:bg-dark-hover flex justify-between">
              <span className="text-gray-500">Global Default Repo Creation Limit:</span>
              <span className="font-bold text-gray-800 dark:text-white">
                {stats.default_repo_max_creation_limit === -1 ? 'Unlimited (-1)' : `${stats.default_repo_max_creation_limit} repos/user`}
              </span>
            </div>
            <div className="p-3 rounded-lg bg-gray-50 dark:bg-dark-hover flex justify-between">
              <span className="text-gray-500">Global Default Org Creation Limit:</span>
              <span className="font-bold text-gray-800 dark:text-white">
                {stats.default_org_max_creation_limit === -1 ? 'Unlimited (-1)' : `${stats.default_org_max_creation_limit} orgs/user`}
              </span>
            </div>
            <div className="p-3 rounded-lg bg-gray-50 dark:bg-dark-hover flex justify-between">
              <span className="text-gray-500">OCI Container Registry:</span>
              <span className={`font-bold ${stats.enable_registry !== false ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                {stats.enable_registry !== false ? 'Enabled' : 'Disabled'}
              </span>
            </div>
            <div className="p-3 rounded-lg bg-gray-50 dark:bg-dark-hover flex justify-between">
              <span className="text-gray-500">Artifactory (Maven / Generic / npm / PyPI / Go):</span>
              <span className={`font-bold ${stats.enable_artifactory !== false ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                {stats.enable_artifactory !== false ? 'Enabled' : 'Disabled'}
              </span>
            </div>
            <div className="p-3 rounded-lg bg-gray-50 dark:bg-dark-hover flex justify-between">
              <span className="text-gray-500">ProGit Pages Static Hosting:</span>
              <span className={`font-bold ${stats.enable_pages !== false ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                {stats.enable_pages !== false ? 'Enabled' : 'Disabled'}
              </span>
            </div>
            <div className="p-3 rounded-lg bg-gray-50 dark:bg-dark-hover flex justify-between">
              <span className="text-gray-500">ProGit Forms (Online Forms &amp; Data Tables):</span>
              <span className={`font-bold ${stats.enable_forms !== false ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                {stats.enable_forms !== false ? 'Enabled' : 'Disabled'}
              </span>
            </div>
            <div className="p-3 rounded-lg bg-gray-50 dark:bg-dark-hover flex justify-between">
              <span className="text-gray-500">Docs &amp; Decks Studio (Offline Docs &amp; Slides):</span>
              <span className={`font-bold ${stats.enable_studio !== false ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                {stats.enable_studio !== false ? 'Enabled' : 'Disabled'}
              </span>
            </div>
            <div className="p-3 rounded-lg bg-gray-50 dark:bg-dark-hover flex justify-between">
              <span className="text-gray-500">Sprints &amp; Project Management:</span>
              <span className={`font-bold ${stats.enable_sprints !== false ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                {stats.enable_sprints !== false ? 'Enabled' : 'Disabled'}
              </span>
            </div>
            <div className="p-3 rounded-lg bg-gray-50 dark:bg-dark-hover flex justify-between">
              <span className="text-gray-500">Default Landing Page (at /):</span>
              <span className={`font-bold ${stats.enable_landing_page !== false ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                {stats.enable_landing_page !== false ? 'Enabled' : 'Disabled (Shows Login)'}
              </span>
            </div>
            <div className="p-3 rounded-lg bg-gray-50 dark:bg-dark-hover flex justify-between">
              <span className="text-gray-500">Installation Lock Status:</span>
              <span className="font-bold text-emerald-600 dark:text-emerald-400">
                {stats.install_locked ? 'Locked (Production Safe)' : 'Unlocked'}
              </span>
            </div>
          </div>
        </div>
      )}
        </div>
      </div>

      {/* Add User Modal */}
      {showAddUserModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 dark:bg-black/75 backdrop-blur-sm">
          <div className="bg-white dark:bg-dark-surface rounded-xl max-w-md w-full p-6 border border-gray-200 dark:border-dark-border shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-gray-200 dark:border-dark-border">
              <h3 className="font-bold text-base text-gray-900 dark:text-white flex items-center space-x-2">
                <UserPlus className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                <span>Create New User</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowAddUserModal(false)}
                className="text-gray-400 hover:text-gray-600 dark:hover:text-white p-1 rounded-lg transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateUser} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1 uppercase">
                  Username *
                </label>
                <input
                  type="text"
                  required
                  value={newUsername}
                  onChange={e => setNewUsername(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1 uppercase">
                  Email Address *
                </label>
                <input
                  type="email"
                  required
                  value={newEmail}
                  onChange={e => setNewEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1 uppercase">
                  Full Name
                </label>
                <input
                  type="text"
                  value={newFullName}
                  onChange={e => setNewFullName(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1 uppercase">
                  Initial Password *
                </label>
                <input
                  type="password"
                  required
                  value={newPassword}
                  onChange={e => setNewPassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
              <div className="flex items-center space-x-2 pt-2">
                <input
                  type="checkbox"
                  id="isAdminCheckbox"
                  checked={newIsAdmin}
                  onChange={e => setNewIsAdmin(e.target.checked)}
                  className="rounded text-emerald-600 focus:ring-emerald-500"
                />
                <label htmlFor="isAdminCheckbox" className="text-xs font-medium text-gray-700 dark:text-dark-text">
                  Grant Administrator Privileges
                </label>
              </div>
              <div className="flex items-center space-x-2">
                <input
                  type="checkbox"
                  id="canDownloadCheckbox"
                  checked={newIsAdmin || newCanDownload}
                  disabled={newIsAdmin}
                  onChange={e => setNewCanDownload(e.target.checked)}
                  className="rounded text-emerald-600 focus:ring-emerald-500 disabled:opacity-50"
                />
                <label htmlFor="canDownloadCheckbox" className="text-xs font-medium text-gray-700 dark:text-dark-text">
                  Allow code downloads, ZIP &amp; Git clone/pull
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1 uppercase">
                    Max Repos (-1 = global)
                  </label>
                  <input
                    type="number"
                    value={newMaxRepo}
                    onChange={e => setNewMaxRepo(parseInt(e.target.value, 10) || -1)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1 uppercase">
                    Max Orgs (-1 = global)
                  </label>
                  <input
                    type="number"
                    value={newMaxOrg}
                    onChange={e => setNewMaxOrg(parseInt(e.target.value, 10) || -1)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 font-mono text-xs"
                  />
                </div>
              </div>

              <div className="flex justify-end space-x-2 pt-4">
                <button
                  type="button"
                  onClick={() => setShowAddUserModal(false)}
                  className="px-4 py-2 rounded-lg text-xs font-semibold border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-hover text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-border/60 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={modalLoading}
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-sm transition-colors disabled:opacity-50"
                >
                  {modalLoading ? 'Creating...' : 'Create Account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Server Configuration Modal */}
      {showEditConfigModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 dark:bg-black/75 backdrop-blur-sm">
          <div className="bg-white dark:bg-dark-surface rounded-xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden border border-gray-200 dark:border-dark-border shadow-2xl">
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-dark-border shrink-0">
              <h3 className="font-bold text-base text-gray-900 dark:text-white flex items-center space-x-2">
                <Settings className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                <span>Configure Server Base URLs</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowEditConfigModal(false)}
                className="text-gray-400 hover:text-gray-600 dark:hover:text-white p-1 rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveConfig} className="flex flex-col flex-1 min-h-0">
              <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1 uppercase">
                  Server Root / Base URL *
                </label>
                <input
                  type="url"
                  required
                  placeholder="http://192.168.1.50:3000/ or https://git.company.com/"
                  value={cfgRootUrl}
                  onChange={e => setCfgRootUrl(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 font-mono text-xs"
                />
                <p className="mt-1 text-xs text-gray-500 dark:text-dark-muted">
                  Used as the public base URL for Git HTTP clone commands and dashboard quick references.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1 uppercase">
                  Server Domain / Hostname *
                </label>
                <input
                  type="text"
                  required
                  placeholder="192.168.1.50 or git.company.com"
                  value={cfgDomain}
                  onChange={e => setCfgDomain(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 font-mono text-xs"
                />
                <p className="mt-1 text-xs text-gray-500 dark:text-dark-muted">
                  Hostname used in Native SSH clone commands (e.g. <code>ssh://git@domain:port/</code>).
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1 uppercase">
                    Application Name
                  </label>
                  <input
                    type="text"
                    value={cfgAppName}
                    onChange={e => setCfgAppName(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1 uppercase">
                    SSH Port
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="65535"
                    value={cfgSshPort}
                    onChange={e => setCfgSshPort(parseInt(e.target.value, 10) || 2222)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1 uppercase">
                    Default Branch
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="main"
                    value={cfgDefaultBranch}
                    onChange={e => setCfgDefaultBranch(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 font-mono text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-1 border-t border-gray-100 dark:border-dark-border">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1 uppercase">
                    Default Repo Limit (-1 = Unlimited)
                  </label>
                  <input
                    type="number"
                    value={cfgDefaultRepoLimit}
                    onChange={e => setCfgDefaultRepoLimit(parseInt(e.target.value, 10) || -1)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 font-mono text-xs"
                  />
                  <p className="mt-1 text-[11px] text-gray-500 dark:text-dark-muted">
                    Global maximum repositories per user.
                  </p>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1 uppercase">
                    Default Org Limit (-1 = Unlimited)
                  </label>
                  <input
                    type="number"
                    value={cfgDefaultOrgLimit}
                    onChange={e => setCfgDefaultOrgLimit(parseInt(e.target.value, 10) || -1)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 font-mono text-xs"
                  />
                  <p className="mt-1 text-[11px] text-gray-500 dark:text-dark-muted">
                    Global maximum organizations per user.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-gray-100 dark:border-dark-border">
                <label className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg cursor-pointer">
                  <span className="text-xs">
                    <span className="block font-bold text-gray-900 dark:text-white">Container Registry</span>
                    <span className="text-[11px] text-gray-500 dark:text-dark-muted">Docker &amp; Podman `/v2`</span>
                  </span>
                  <ToggleSwitch
                    checked={cfgEnableRegistry}
                    onChange={setCfgEnableRegistry}
                    ariaLabel="Enable Container Registry"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg cursor-pointer">
                  <span className="text-xs">
                    <span className="block font-bold text-gray-900 dark:text-white">Artifactory</span>
                    <span className="text-[11px] text-gray-500 dark:text-dark-muted">Maven, npm, PyPI &amp; Go</span>
                  </span>
                  <ToggleSwitch
                    checked={cfgEnableArtifactory}
                    onChange={setCfgEnableArtifactory}
                    ariaLabel="Enable Artifactory"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg cursor-pointer">
                  <span className="text-xs">
                    <span className="block font-bold text-gray-900 dark:text-white">ProGit Pages</span>
                    <span className="text-[11px] text-gray-500 dark:text-dark-muted">Static site hosting</span>
                  </span>
                  <ToggleSwitch
                    checked={cfgEnablePages}
                    onChange={setCfgEnablePages}
                    ariaLabel="Enable ProGit Pages"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg cursor-pointer">
                  <span className="text-xs">
                    <span className="block font-bold text-gray-900 dark:text-white">ProGit Forms</span>
                    <span className="text-[11px] text-gray-500 dark:text-dark-muted">Forms &amp; tabular repo data</span>
                  </span>
                  <ToggleSwitch
                    checked={cfgEnableForms}
                    onChange={setCfgEnableForms}
                    ariaLabel="Enable ProGit Forms"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg cursor-pointer">
                  <span className="text-xs">
                    <span className="block font-bold text-gray-900 dark:text-white">Docs &amp; Decks Studio</span>
                    <span className="text-[11px] text-gray-500 dark:text-dark-muted">Offline docs &amp; Marp slides</span>
                  </span>
                  <ToggleSwitch
                    checked={cfgEnableStudio}
                    onChange={setCfgEnableStudio}
                    ariaLabel="Enable Docs & Decks Studio"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg cursor-pointer">
                  <span className="text-xs">
                    <span className="block font-bold text-gray-900 dark:text-white">Sprints &amp; Project Management</span>
                    <span className="text-[11px] text-gray-500 dark:text-dark-muted">Org sprint boards, backlog &amp; reports</span>
                  </span>
                  <ToggleSwitch
                    checked={cfgEnableSprints}
                    onChange={setCfgEnableSprints}
                    ariaLabel="Enable Sprints & Project Management"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg cursor-pointer">
                  <span className="text-xs">
                    <span className="block font-bold text-gray-900 dark:text-white">Developer Toolbox</span>
                    <span className="text-[11px] text-gray-500 dark:text-dark-muted">All-in-one developer utilities hub</span>
                  </span>
                  <ToggleSwitch
                    checked={cfgEnableToolbox}
                    onChange={setCfgEnableToolbox}
                    ariaLabel="Enable Developer Toolbox"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg cursor-pointer">
                  <span className="text-xs">
                    <span className="block font-bold text-gray-900 dark:text-white">Certs &amp; Vault</span>
                    <span className="text-[11px] text-gray-500 dark:text-dark-muted">Encrypted secrets &amp; TLS certificates</span>
                  </span>
                  <ToggleSwitch
                    checked={cfgEnableVault}
                    onChange={setCfgEnableVault}
                    ariaLabel="Enable Certs & Vault"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg cursor-pointer">
                  <span className="text-xs">
                    <span className="block font-bold text-gray-900 dark:text-white">Default Landing Page</span>
                    <span className="text-[11px] text-gray-500 dark:text-dark-muted">Disable to show Login at /</span>
                  </span>
                  <ToggleSwitch
                    checked={cfgEnableLandingPage}
                    onChange={setCfgEnableLandingPage}
                    ariaLabel="Enable Default Landing Page"
                  />
                </label>
              </div>

              {cfgEnableToolbox && (
                <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-gray-50/70 dark:bg-dark-bg/60 p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="block text-xs font-bold text-gray-900 dark:text-white">
                        Toolbox Individual Tools ({TOOLBOX_TOOLS.length - cfgDisabledToolboxTools.length}/{TOOLBOX_TOOLS.length} enabled)
                      </span>
                      <span className="text-[11px] text-gray-500 dark:text-dark-muted">
                        Enable or disable individual utilities inside Developer Toolbox
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setCfgDisabledToolboxTools([])}
                        className="px-2 py-1 rounded-md border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30"
                      >
                        Enable All
                      </button>
                      <button
                        type="button"
                        onClick={() => setCfgDisabledToolboxTools(TOOLBOX_TOOLS.map(t => t.id))}
                        className="px-2 py-1 rounded-md border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                      >
                        Disable All
                      </button>
                    </div>
                  </div>
                  <input
                    type="text"
                    value={cfgToolboxToolFilter}
                    onChange={(e) => setCfgToolboxToolFilter(e.target.value)}
                    placeholder="Filter tools by name or id..."
                    className="w-full px-2.5 py-1.5 rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface text-xs text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-52 overflow-y-auto pr-1">
                    {TOOLBOX_TOOLS.filter((tool) => {
                      const q = cfgToolboxToolFilter.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        tool.name.toLowerCase().includes(q) ||
                        tool.shortName.toLowerCase().includes(q) ||
                        tool.id.toLowerCase().includes(q)
                      );
                    }).map((tool) => {
                      const isEnabled = !cfgDisabledToolboxTools.includes(tool.id);
                      return (
                        <label
                          key={tool.id}
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface cursor-pointer"
                        >
                          <span className="min-w-0">
                            <span className="block text-[11px] font-semibold text-gray-900 dark:text-white truncate">
                              {tool.shortName}
                            </span>
                            <span className="block text-[10px] font-mono text-gray-400 truncate">{tool.id}</span>
                          </span>
                          <ToggleSwitch
                            checked={isEnabled}
                            onChange={(checked) => {
                              setCfgDisabledToolboxTools((prev) =>
                                checked ? prev.filter((id) => id !== tool.id) : Array.from(new Set([...prev, tool.id]))
                              );
                            }}
                            ariaLabel={`Toggle ${tool.name}`}
                          />
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              </div>
              <div className="flex justify-end space-x-2 px-6 py-4 border-t border-gray-200 dark:border-dark-border bg-gray-50/60 dark:bg-dark-bg/40 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowEditConfigModal(false)}
                  className="px-4 py-2 rounded-lg text-xs font-semibold border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-hover text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-border/60 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={cfgLoading}
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-sm transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {cfgLoading ? 'Saving...' : 'Save Configuration'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit User Limits Modal */}
      {showEditLimitsModal && selectedUserForLimits && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 dark:bg-black/75 backdrop-blur-sm">
          <div className="bg-white dark:bg-dark-surface rounded-xl max-w-md w-full p-6 border border-gray-200 dark:border-dark-border shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-gray-200 dark:border-dark-border">
              <h3 className="font-bold text-base text-gray-900 dark:text-white flex items-center space-x-2">
                <SlidersHorizontal className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
                <span>Creation Limits for @{selectedUserForLimits.username}</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowEditLimitsModal(false)}
                className="text-gray-400 hover:text-gray-600 dark:hover:text-white p-1 rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveUserLimits} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1 uppercase">
                  Max Repository Creation Limit
                </label>
                <input
                  type="number"
                  required
                  value={userRepoLimit}
                  onChange={e => setUserRepoLimit(parseInt(e.target.value, 10) || 0)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono text-xs"
                />
                <p className="mt-1 text-[11px] text-gray-500 dark:text-dark-muted">
                  Set to <strong>-1</strong> to inherit the global server limit ({stats?.default_repo_max_creation_limit === -1 ? 'Unlimited' : stats?.default_repo_max_creation_limit}), <strong>0</strong> to disable repository creation, or a positive number (e.g. 5) for a custom cap. Currently owns {selectedUserForLimits.num_repos ?? 0} repositories.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1 uppercase">
                  Max Organization Creation Limit
                </label>
                <input
                  type="number"
                  required
                  value={userOrgLimit}
                  onChange={e => setUserOrgLimit(parseInt(e.target.value, 10) || 0)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono text-xs"
                />
                <p className="mt-1 text-[11px] text-gray-500 dark:text-dark-muted">
                  Set to <strong>-1</strong> to inherit the global server limit ({stats?.default_org_max_creation_limit === -1 ? 'Unlimited' : stats?.default_org_max_creation_limit}), <strong>0</strong> to disable organization creation, or a positive number (e.g. 2) for a custom cap. Currently owns {selectedUserForLimits.num_orgs ?? 0} organizations.
                </p>
              </div>

              <div className="flex justify-end space-x-2 pt-4 border-t border-gray-100 dark:border-dark-border">
                <button
                  type="button"
                  onClick={() => setShowEditLimitsModal(false)}
                  className="px-4 py-2 rounded-lg text-xs font-semibold border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-hover text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-border/60 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={userLimitsLoading}
                  className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow-sm transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {userLimitsLoading ? 'Saving...' : 'Save Limits'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
