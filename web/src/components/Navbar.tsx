import React, { useState, useEffect, useRef } from 'react';
import { useAuth, useTheme } from '../lib/theme';
import { api, Repository } from '../lib/api';
import { navigate, onNavigate } from '../lib/router';
import { 
  GitBranch, 
  Search, 
  Plus, 
  Sun, 
  Moon, 
  LogOut, 
  Settings, 
  User as UserIcon, 
  Shield, 
  Compass, 
  LayoutDashboard,
  Building2,
  Mail,
  Lock,
  Star,
  Loader2,
  X,
  DownloadCloud,
  Wrench,
  Package,
  ClipboardList,
  BookOpen,
  ChevronDown,
  Layers,
  Briefcase,
  Bookmark,
  ShieldCheck,
  Kanban
} from 'lucide-react';
import { usePlatformFeatures } from '../lib/useFeatures';

export const Navbar: React.FC = () => {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const features = usePlatformFeatures();
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const [openNavGroup, setOpenNavGroup] = useState<'devtools' | 'workspace' | null>(null);
  const navGroupRef = useRef<HTMLDivElement>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [currentPath, setCurrentPath] = useState(() =>
    typeof window !== 'undefined' ? window.location.pathname : '/'
  );
  const [messagingEnabled, setMessagingEnabled] = useState(features.messagingEnabled);
  const toolboxEnabled = features.toolboxEnabled;
  const formsEnabled = features.formsEnabled;
  const studioEnabled = features.studioEnabled;
  const packagesVisible = features.registryEnabled || features.artifactoryEnabled;
  const packagesLabel = !features.registryEnabled && features.artifactoryEnabled ? 'Artifactory' : 'Packages';

  useEffect(() => {
    setMessagingEnabled(features.messagingEnabled);
  }, [features.messagingEnabled]);

  useEffect(() => {
    const syncPath = () => {
      setCurrentPath(window.location.pathname);
      setOpenNavGroup(null);
    };
    const unsub = onNavigate((path) => {
      setCurrentPath(path);
      setOpenNavGroup(null);
    });
    window.addEventListener('popstate', syncPath);
    const onDocClick = (e: MouseEvent) => {
      if (navGroupRef.current && !navGroupRef.current.contains(e.target as Node)) {
        setOpenNavGroup(null);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => {
      unsub();
      window.removeEventListener('popstate', syncPath);
      document.removeEventListener('mousedown', onDocClick);
    };
  }, []);

  // Search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Repository[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchLoading, setSearchLoading] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(-1);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchDropdownRef = useRef<HTMLDivElement>(null);

  // Focus search with '/' shortcut and close on Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeEl = document.activeElement;
      const isInput = activeEl && (
        activeEl.tagName === 'INPUT' || 
        activeEl.tagName === 'TEXTAREA' || 
        (activeEl as HTMLElement).isContentEditable
      );
      if (e.key === '/' && !isInput) {
        e.preventDefault();
        e.stopPropagation();
        setTimeout(() => {
          if (searchInputRef.current) {
            // Ensure any accidental '/' inserted by keydown is not kept if field was empty
            if (searchInputRef.current.value === '/') {
              setSearchQuery('');
            }
            searchInputRef.current.focus();
            searchInputRef.current.select();
            setSearchOpen(true);
          }
        }, 0);
      }
      if (e.key === 'Escape') {
        setSearchOpen(false);
        searchInputRef.current?.blur();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Debounced search queries
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setSearchResults([]);
      setSearchLoading(false);
      setSelectedIndex(-1);
      return;
    }

    setSearchLoading(true);
    setSelectedIndex(-1);
    const timer = setTimeout(() => {
      api.searchRepos(trimmed)
        .then(data => {
          setSearchResults(data.repositories || data.data || []);
        })
        .catch(() => {
          setSearchResults([]);
        })
        .finally(() => {
          setSearchLoading(false);
        });
    }, 200);

    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Click outside listener
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        searchDropdownRef.current && 
        !searchDropdownRef.current.contains(e.target as Node) &&
        searchInputRef.current &&
        !searchInputRef.current.contains(e.target as Node)
      ) {
        setSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex(prev => (prev < searchResults.length - 1 ? prev + 1 : prev));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex(prev => (prev > 0 ? prev - 1 : -1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (selectedIndex >= 0 && selectedIndex < searchResults.length) {
        const target = searchResults[selectedIndex];
        setSearchOpen(false);
        navigate(`/${target.owner_name}/${target.name}`);
      } else if (searchQuery.trim()) {
        setSearchOpen(false);
        navigate(`/explore?q=${encodeURIComponent(searchQuery.trim())}`);
      }
    }
  };

  useEffect(() => {
    if (!user || !messagingEnabled) return;
    const fetchUnread = () => {
      api.getUnreadMessageCount().then(data => {
        if (data?.messaging_enabled === false) {
          setMessagingEnabled(false);
          setUnreadCount(0);
        } else {
          setUnreadCount(data?.unread_count || 0);
        }
      }).catch(() => {});
    };
    fetchUnread();
    const timer = setInterval(fetchUnread, 30000);
    return () => clearInterval(timer);
  }, [user, messagingEnabled]);

  return (
    <nav className="border-b border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface sticky top-0 z-50 transition-colors">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-14">
          {/* Left: Brand & Navigation */}
          <div className="flex items-center space-x-3 sm:space-x-6 flex-shrink-0">
            <a href="/" className="flex items-center space-x-2.5 font-bold text-lg text-gray-900 dark:text-white hover:opacity-90 flex-shrink-0">
              <div className="w-8 h-8 rounded-lg bg-emerald-600 flex items-center justify-center text-white shadow-sm">
                <GitBranch className="w-5 h-5" />
              </div>
              <span className="tracking-tight hidden xs:inline">ProGit</span>
            </a>

            <div ref={navGroupRef} className="hidden md:flex items-center space-x-1 text-sm font-medium">
              {(() => {
                const isDashboard = currentPath === '/dashboard';
                const isExplore = currentPath === '/explore' || currentPath.startsWith('/explore/');
                const isPackages = currentPath === '/packages' || currentPath.startsWith('/packages/');
                const isToolbox = currentPath === '/toolbox' || currentPath.startsWith('/toolbox/');
                const isVault = currentPath === '/vault' || currentPath.startsWith('/vault/');
                const isForms = currentPath === '/forms' || currentPath.startsWith('/forms/');
                const isStudio = currentPath === '/studio' || currentPath.startsWith('/studio/');
                const isBookmarks = currentPath === '/bookmarks' || currentPath.startsWith('/bookmarks/');
                const isSprints = currentPath === '/sprints' || currentPath.startsWith('/sprints/');
                const isAdmin = currentPath === '/admin' || currentPath.startsWith('/admin/');

                const isDevToolsActive = isPackages || isToolbox || isVault;
                const isWorkspaceActive = isForms || isStudio || isBookmarks;
                const showDevTools = packagesVisible || toolboxEnabled || (Boolean(user) && features.vaultEnabled);
                const showWorkspace = Boolean(user);

                const linkCls = (active: boolean) =>
                  `flex items-center space-x-1.5 px-3 py-1.5 rounded-md transition-colors ${
                    active
                      ? 'bg-emerald-50 text-emerald-700 font-semibold dark:bg-emerald-500/15 dark:text-emerald-300'
                      : 'text-gray-700 dark:text-dark-text hover:bg-gray-100 dark:hover:bg-dark-hover'
                  }`;
                const iconCls = (active: boolean) =>
                  `w-4 h-4 ${active ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-500 dark:text-dark-muted'}`;
                const dropItemCls = (active: boolean) =>
                  `flex items-start space-x-2.5 px-3 py-2 rounded-lg transition-colors ${
                    active
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                      : 'text-gray-700 dark:text-dark-text hover:bg-gray-100 dark:hover:bg-dark-hover'
                  }`;

                return (
                  <>
                    {user && (
                      <a href="/dashboard" aria-current={isDashboard ? 'page' : undefined} className={linkCls(isDashboard)}>
                        <LayoutDashboard className={iconCls(isDashboard)} />
                        <span>Dashboard</span>
                      </a>
                    )}
                    <a href="/explore" aria-current={isExplore ? 'page' : undefined} className={linkCls(isExplore)}>
                      <Compass className={iconCls(isExplore)} />
                      <span>Explore</span>
                    </a>

                    {showDevTools && (
                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => setOpenNavGroup(prev => (prev === 'devtools' ? null : 'devtools'))}
                          aria-expanded={openNavGroup === 'devtools'}
                          className={`${linkCls(isDevToolsActive)} cursor-pointer`}
                        >
                          <Layers className={iconCls(isDevToolsActive)} />
                          <span>Dev Tools</span>
                          <ChevronDown className={`w-3.5 h-3.5 opacity-60 transition-transform ${openNavGroup === 'devtools' ? 'rotate-180' : ''}`} />
                        </button>
                        {openNavGroup === 'devtools' && (
                          <div className="absolute left-0 mt-1.5 w-60 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-lg p-1.5 z-50">
                            {packagesVisible && (
                              <a
                                href="/packages"
                                aria-current={isPackages ? 'page' : undefined}
                                onClick={() => setOpenNavGroup(null)}
                                className={dropItemCls(isPackages)}
                              >
                                <Package className={`w-4 h-4 mt-0.5 shrink-0 ${isPackages ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-400'}`} />
                                <div>
                                  <div className="text-xs font-semibold">{packagesLabel}</div>
                                  <div className="text-[11px] text-gray-500 dark:text-dark-muted">Containers &amp; build artifacts</div>
                                </div>
                              </a>
                            )}
                            {toolboxEnabled && (
                              <a
                                href="/toolbox"
                                aria-current={isToolbox ? 'page' : undefined}
                                onClick={() => setOpenNavGroup(null)}
                                className={dropItemCls(isToolbox)}
                              >
                                <Wrench className={`w-4 h-4 mt-0.5 shrink-0 ${isToolbox ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-400'}`} />
                                <div>
                                  <div className="text-xs font-semibold">Toolbox</div>
                                  <div className="text-[11px] text-gray-500 dark:text-dark-muted">Offline developer utilities</div>
                                </div>
                              </a>
                            )}
                            {user && features.vaultEnabled && (
                              <a
                                href="/vault"
                                aria-current={isVault ? 'page' : undefined}
                                onClick={() => setOpenNavGroup(null)}
                                className={dropItemCls(isVault)}
                              >
                                <ShieldCheck className={`w-4 h-4 mt-0.5 shrink-0 ${isVault ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-400'}`} />
                                <div>
                                  <div className="text-xs font-semibold">Certs &amp; Vault</div>
                                  <div className="text-[11px] text-gray-500 dark:text-dark-muted">Passwords &amp; TLS certificates</div>
                                </div>
                              </a>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {showWorkspace && (
                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => setOpenNavGroup(prev => (prev === 'workspace' ? null : 'workspace'))}
                          aria-expanded={openNavGroup === 'workspace'}
                          className={`${linkCls(isWorkspaceActive)} cursor-pointer`}
                        >
                          <Briefcase className={iconCls(isWorkspaceActive)} />
                          <span>Workspace</span>
                          <ChevronDown className={`w-3.5 h-3.5 opacity-60 transition-transform ${openNavGroup === 'workspace' ? 'rotate-180' : ''}`} />
                        </button>
                        {openNavGroup === 'workspace' && (
                          <div className="absolute left-0 mt-1.5 w-60 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-lg p-1.5 z-50">
                            {formsEnabled && (
                              <a
                                href="/forms"
                                aria-current={isForms ? 'page' : undefined}
                                onClick={() => setOpenNavGroup(null)}
                                className={dropItemCls(isForms)}
                              >
                                <ClipboardList className={`w-4 h-4 mt-0.5 shrink-0 ${isForms ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-400'}`} />
                                <div>
                                  <div className="text-xs font-semibold">Forms</div>
                                  <div className="text-[11px] text-gray-500 dark:text-dark-muted">Online forms &amp; tabular data</div>
                                </div>
                              </a>
                            )}
                            {studioEnabled && (
                              <a
                                href="/studio"
                                aria-current={isStudio ? 'page' : undefined}
                                onClick={() => setOpenNavGroup(null)}
                                className={dropItemCls(isStudio)}
                              >
                                <BookOpen className={`w-4 h-4 mt-0.5 shrink-0 ${isStudio ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-400'}`} />
                                <div>
                                  <div className="text-xs font-semibold">Docs &amp; Decks</div>
                                  <div className="text-[11px] text-gray-500 dark:text-dark-muted">Offline docs &amp; Marp slides</div>
                                </div>
                              </a>
                            )}
                            {user && (
                              <a
                                href="/bookmarks"
                                aria-current={isBookmarks ? 'page' : undefined}
                                onClick={() => setOpenNavGroup(null)}
                                className={dropItemCls(isBookmarks)}
                              >
                                <Bookmark className={`w-4 h-4 mt-0.5 shrink-0 ${isBookmarks ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-400'}`} />
                                <div>
                                  <div className="text-xs font-semibold">Bookmarks</div>
                                  <div className="text-[11px] text-gray-500 dark:text-dark-muted">Saved links, folders &amp; tags</div>
                                </div>
                              </a>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                    {user && features.sprintsEnabled && (
                      <a href="/sprints" aria-current={isSprints ? 'page' : undefined} className={linkCls(isSprints)}>
                        <Kanban className={iconCls(isSprints)} />
                        <span>Sprints</span>
                      </a>
                    )}
                    {user?.is_admin && (
                      <a
                        href="/admin"
                        aria-current={isAdmin ? 'page' : undefined}
                        className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-md font-semibold transition-colors ${
                          isAdmin
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                            : 'text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
                        }`}
                      >
                        <Shield className="w-4 h-4" />
                        <span>Admin</span>
                      </a>
                    )}
                  </>
                );
              })()}
            </div>
          </div>

          {/* Center: Search */}
          <div className="flex flex-1 max-w-xs sm:max-w-sm md:max-w-md mx-2 sm:mx-6 relative">
            <div className="relative w-full">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-400">
                {searchLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin text-emerald-500" />
                ) : (
                  <Search className="h-4 w-4" />
                )}
              </div>
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={e => {
                  setSearchQuery(e.target.value);
                  setSearchOpen(true);
                }}
                onFocus={() => {
                  setSearchOpen(true);
                  if (searchResults.length === 0) {
                    setSearchLoading(true);
                    api.searchRepos(searchQuery.trim())
                      .then(data => {
                        setSearchResults(data.repositories || data.data || []);
                      })
                      .catch(() => {
                        setSearchResults([]);
                      })
                      .finally(() => {
                        setSearchLoading(false);
                      });
                  }
                }}
                onKeyDown={handleSearchKeyDown}
                placeholder="Search repositories..."
                className="w-full pl-9 pr-9 py-1.5 text-xs rounded-lg bg-gray-100 dark:bg-dark-bg border border-transparent focus:border-emerald-500 focus:bg-white dark:focus:bg-dark-bg focus:outline-none dark:text-white placeholder-gray-400 shadow-inner transition-all"
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSearchResults([]);
                    setSearchOpen(false);
                    searchInputRef.current?.focus();
                  }}
                  className="absolute inset-y-0 right-0 pr-2.5 flex items-center text-gray-400 hover:text-gray-600 dark:hover:text-dark-text"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              ) : (
                <div className="absolute inset-y-0 right-0 pr-2.5 flex items-center pointer-events-none">
                  <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-xs font-mono text-gray-400 bg-gray-200 dark:bg-dark-hover rounded border border-gray-300 dark:border-dark-border" title="Press / to focus">
                    /
                  </kbd>
                </div>
              )}
            </div>

            {/* Search Dropdown */}
            {searchOpen && (searchQuery.trim() !== '' || searchResults.length > 0) && (
              <div
                ref={searchDropdownRef}
                className="absolute left-0 sm:left-auto sm:right-0 top-full mt-2 w-[calc(100vw-2rem)] sm:w-[26rem] md:w-[28rem] bg-white dark:bg-dark-surface border border-gray-200 dark:border-dark-border rounded-xl shadow-2xl z-50 text-sm overflow-hidden divide-y divide-gray-100 dark:divide-dark-border"
              >
                {searchLoading && searchResults.length === 0 ? (
                  <div className="p-4 text-center text-gray-400 flex items-center justify-center space-x-2 text-sm">
                    <Loader2 className="w-4 h-4 animate-spin text-emerald-500" />
                    <span>Searching repositories...</span>
                  </div>
                ) : searchResults.length > 0 ? (
                  <div className="max-h-80 overflow-y-auto divide-y divide-gray-50 dark:divide-dark-border/40">
                    {searchResults.slice(0, 8).map((repo, idx) => (
                      <a
                        key={repo.id}
                        href={`/${repo.owner_name}/${repo.name}`}
                        className={`flex items-start justify-between px-3.5 py-2.5 hover:bg-emerald-50/50 dark:hover:bg-emerald-950/20 transition-colors ${
                          selectedIndex === idx ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400' : ''
                        }`}
                        onClick={(e) => {
                          e.preventDefault();
                          setSearchOpen(false);
                          navigate(`/${repo.owner_name}/${repo.name}`);
                        }}
                      >
                        <div className="flex items-start space-x-2.5 min-w-0 flex-1 pr-3">
                          <div className="mt-0.5 w-6 h-6 rounded-md bg-gray-100 dark:bg-dark-bg flex items-center justify-center text-gray-500 dark:text-dark-muted flex-shrink-0">
                            {repo.is_private ? <Lock className="w-3.5 h-3.5 text-amber-500" /> : <GitBranch className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="text-xs text-gray-500 dark:text-dark-muted font-normal whitespace-nowrap shrink-0">
                                {repo.owner_name} /
                              </span>
                              <span className="text-xs font-bold text-gray-900 dark:text-white truncate">
                                {repo.name}
                              </span>
                              {repo.is_private && (
                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full border border-amber-500/30 text-amber-600 dark:text-amber-400 bg-amber-500/10 shrink-0">
                                  Private
                                </span>
                              )}
                            </div>
                            {repo.description && (
                              <p className="text-xs text-gray-500 dark:text-dark-muted truncate mt-0.5">
                                {repo.description}
                              </p>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center space-x-1 text-gray-400 text-xs flex-shrink-0 pt-0.5">
                          <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                          <span>{repo.num_stars}</span>
                        </div>
                      </a>
                    ))}
                  </div>
                ) : (
                  <div className="p-4 text-center text-gray-500 dark:text-dark-muted">
                    No repositories found matching "<span className="font-semibold text-gray-800 dark:text-white">{searchQuery}</span>"
                  </div>
                )}

                <a
                  href={`/explore?q=${encodeURIComponent(searchQuery.trim())}`}
                  className="block px-3.5 py-2.5 text-center text-emerald-600 dark:text-emerald-400 hover:bg-gray-50 dark:hover:bg-dark-hover font-semibold transition-colors"
                  onClick={(e) => {
                    e.preventDefault();
                    setSearchOpen(false);
                    navigate(`/explore?q=${encodeURIComponent(searchQuery.trim())}`);
                  }}
                >
                  {searchQuery.trim() ? `Search all repositories for "${searchQuery}" \u2192` : 'Explore all repositories \u2192'}
                </a>
              </div>
            )}
          </div>

          {/* Right: Actions & User */}
          <div className="flex items-center space-x-3">
            {toolboxEnabled && (
              <a
                href="/toolbox"
                aria-label="Developer Toolbox"
                title="Developer Toolbox"
                className="md:hidden p-2 rounded-lg text-gray-500 dark:text-dark-muted hover:bg-gray-100 dark:hover:bg-dark-hover transition-colors"
              >
                <Wrench className="w-4 h-4 text-gray-600 dark:text-dark-muted" />
              </a>
            )}
            {/* Theme Toggle */}
            <button
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className="p-2 rounded-lg text-gray-500 dark:text-dark-muted hover:bg-gray-100 dark:hover:bg-dark-hover transition-colors"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-gray-600" />}
            </button>

            {user && messagingEnabled && (
              <a
                href="/messages"
                className="relative p-2 rounded-lg text-gray-500 dark:text-dark-muted hover:bg-gray-100 dark:hover:bg-dark-hover transition-colors"
                title="Messages"
              >
                <Mail className="w-4 h-4 text-gray-600 dark:text-dark-muted" />
                {unreadCount > 0 && (
                  <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-emerald-600 rounded-full ring-2 ring-white dark:ring-dark-surface" />
                )}
              </a>
            )}

            {user ? (
              <>
                {/* Create Menu */}
                <div className="relative">
                  <button
                    onClick={() => setCreateMenuOpen(!createMenuOpen)}
                    className="flex items-center space-x-1 p-1.5 rounded-md border border-gray-300 dark:border-dark-border hover:bg-gray-100 dark:hover:bg-dark-hover text-gray-700 dark:text-dark-text text-sm font-medium cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                  </button>

                  {createMenuOpen && (
                    <div 
                      className="absolute right-0 mt-2 w-52 rounded-xl shadow-2xl py-1.5 bg-white dark:bg-dark-surface border border-gray-200 dark:border-dark-border text-xs z-50 divide-y divide-gray-100 dark:divide-dark-border/40 overflow-hidden"
                      onClick={() => setCreateMenuOpen(false)}
                    >
                      <div className="py-1">
                        <a href="/new" className="flex items-center space-x-2.5 px-3.5 py-2 text-gray-700 dark:text-dark-text hover:bg-gray-100 dark:hover:bg-dark-hover hover:text-emerald-600 dark:hover:text-emerald-400 font-medium transition-colors">
                          <Plus className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                          <span>New repository</span>
                        </a>
                        <a href="/new/import" className="flex items-center space-x-2.5 px-3.5 py-2 text-gray-700 dark:text-dark-text hover:bg-gray-100 dark:hover:bg-dark-hover hover:text-emerald-600 dark:hover:text-emerald-400 font-medium transition-colors">
                          <DownloadCloud className="w-4 h-4 text-sky-500" />
                          <span>Import repository</span>
                        </a>
                        <a href="/org/new" className="flex items-center space-x-2.5 px-3.5 py-2 text-gray-700 dark:text-dark-text hover:bg-gray-100 dark:hover:bg-dark-hover hover:text-emerald-600 dark:hover:text-emerald-400 font-medium transition-colors">
                          <Building2 className="w-4 h-4 text-blue-500" />
                          <span>New organization</span>
                        </a>
                      </div>
                    </div>
                  )}
                </div>

                {/* User Dropdown */}
                <div className="relative">
                  <button
                    onClick={() => setUserMenuOpen(!userMenuOpen)}
                    className="flex items-center space-x-2 focus:outline-none cursor-pointer"
                  >
                    <div className="w-7 h-7 rounded-full bg-emerald-700 text-white flex items-center justify-center font-bold text-xs ring-2 ring-emerald-500/20">
                      {user.username.charAt(0).toUpperCase()}
                    </div>
                  </button>

                  {userMenuOpen && (
                    <div 
                      className="absolute right-0 mt-2 w-56 rounded-xl shadow-2xl py-1.5 bg-white dark:bg-dark-surface border border-gray-200 dark:border-dark-border text-sm z-50 divide-y divide-gray-100 dark:divide-dark-border/40 overflow-hidden"
                      onClick={() => setUserMenuOpen(false)}
                    >
                      <div className="px-4 py-2.5 bg-gray-50/50 dark:bg-dark-hover/30">
                        <p className="text-xs text-gray-500 dark:text-dark-muted">Signed in as</p>
                        <p className="font-bold text-gray-900 dark:text-white truncate text-sm">@{user.username}</p>
                      </div>

                      <div className="py-1">
                        <a href={`/user/${user.username}`} className="flex items-center px-4 py-2 text-gray-700 dark:text-dark-text hover:bg-gray-100 dark:hover:bg-dark-hover hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors">
                          <UserIcon className="w-4 h-4 mr-2.5 text-gray-400" />
                          <span>Your Profile</span>
                        </a>
                        <a href={`/user/${user.username}?tab=organizations`} className="flex items-center px-4 py-2 text-gray-700 dark:text-dark-text hover:bg-gray-100 dark:hover:bg-dark-hover hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors">
                          <Building2 className="w-4 h-4 mr-2.5 text-gray-400" />
                          <span>Your Organizations</span>
                        </a>
                        {messagingEnabled && (
                          <a href="/messages" className="flex items-center justify-between px-4 py-2 text-gray-700 dark:text-dark-text hover:bg-gray-100 dark:hover:bg-dark-hover hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors">
                            <div className="flex items-center">
                              <Mail className="w-4 h-4 mr-2.5 text-gray-400" />
                              <span>Messages</span>
                            </div>
                            {unreadCount > 0 && (
                              <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-xs font-bold">
                                {unreadCount}
                              </span>
                            )}
                          </a>
                        )}
                        <a href="/settings" className="flex items-center px-4 py-2 text-gray-700 dark:text-dark-text hover:bg-gray-100 dark:hover:bg-dark-hover hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors">
                          <Settings className="w-4 h-4 mr-2.5 text-gray-400" />
                          <span>Settings</span>
                        </a>
                        {user.is_admin && (
                          <a href="/admin" className="flex items-center px-4 py-2 text-emerald-600 dark:text-emerald-400 font-semibold hover:bg-emerald-50 dark:hover:bg-emerald-950/30 transition-colors">
                            <Shield className="w-4 h-4 mr-2.5" />
                            <span>Administration</span>
                          </a>
                        )}
                      </div>

                      <div className="py-1">
                        <button
                          onClick={logout}
                          className="w-full text-left flex items-center px-4 py-2 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/20 transition-colors cursor-pointer"
                        >
                          <LogOut className="w-4 h-4 mr-2.5" />
                          <span>Sign out</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="flex items-center space-x-2">
                <a
                  href="/login"
                  className="px-3 py-1.5 text-xs font-semibold text-gray-700 dark:text-dark-text hover:text-gray-900 dark:hover:text-white"
                >
                  Sign in
                </a>
                <a
                  href="/register"
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm transition-colors"
                >
                  Sign up
                </a>
              </div>
            )}
          </div>
        </div>
      </div>
    </nav>
  );
};
