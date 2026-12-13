import React, { useState, useEffect, useRef, useCallback } from 'react';
import { api, TreeEntry } from '../lib/api';
import { 
  Folder, 
  FolderOpen, 
  FileCode, 
  FileText, 
  File, 
  ChevronRight, 
  ChevronDown, 
  GitBranch, 
  Plus, 
  Search, 
  PanelLeftClose, 
  PanelLeft, 
  Check,
  Loader2 
} from 'lucide-react';

interface FileExplorerSidebarProps {
  owner: string;
  repo: string;
  branch: string;
  currentPath: string;
  branches?: string[];
  isOpen: boolean;
  onToggleOpen: () => void;
  onSelectFile: (filePath: string) => void;
  onBranchChange?: (branch: string) => void;
  onNewFile?: () => void;
}

const TREE_PAGE_SIZE = 100;

interface TreeItemProps {
  entry: TreeEntry;
  depth: number;
  activePath: string;
  expandedFolders: Set<string>;
  loadingFolders: Set<string>;
  folderChildren: Record<string, TreeEntry[]>;
  folderLimits: Record<string, number>;
  onToggleFolder: (path: string) => void;
  onSelectFile: (path: string) => void;
  onShowMore: (folderPath: string) => void;
}

const TreeItem: React.FC<TreeItemProps> = React.memo(({
  entry,
  depth,
  activePath,
  expandedFolders,
  loadingFolders,
  folderChildren,
  folderLimits,
  onToggleFolder,
  onSelectFile,
  onShowMore,
}) => {
  const isTree = entry.type === 'tree';
  const isExpanded = expandedFolders.has(entry.path);
  const isLoading = loadingFolders.has(entry.path);
  const isActive = entry.path === activePath;
  const children = folderChildren[entry.path];
  const visibleLimit = folderLimits[entry.path] ?? TREE_PAGE_SIZE;
  const visibleChildren = children ? children.slice(0, visibleLimit) : [];
  const hiddenCount = children ? Math.max(0, children.length - visibleChildren.length) : 0;

  return (
    <div>
      <button
        type="button"
        onClick={() => {
          if (isTree) {
            onToggleFolder(entry.path);
          } else {
            onSelectFile(entry.path);
          }
        }}
        style={{ paddingLeft: `${Math.max(6, depth * 14 + 6)}px` }}
        className={`w-full text-left py-1.5 px-2 flex items-center space-x-1.5 text-xs transition-colors rounded-md group cursor-pointer ${
          isActive
            ? 'border-l-[3px] border-blue-600 dark:border-blue-500 bg-blue-50/80 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 font-semibold'
            : 'text-gray-700 dark:text-dark-text hover:bg-gray-100 dark:hover:bg-dark-hover/70'
        }`}
      >
        {isTree ? (
          <>
            <ChevronRight
              className={`w-3.5 h-3.5 text-gray-400 shrink-0 transition-transform duration-150 ${
                isExpanded ? 'rotate-90 text-gray-600 dark:text-gray-300' : ''
              }`}
            />
            {isExpanded ? (
              <FolderOpen className="w-4 h-4 text-sky-500 fill-sky-500/20 shrink-0" />
            ) : (
              <Folder className="w-4 h-4 text-sky-500 fill-sky-500/20 shrink-0" />
            )}
          </>
        ) : (
          <>
            <span className="w-3.5 shrink-0" />
            {entry.name.endsWith('.md') ? (
              <FileText className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
            ) : entry.name.endsWith('.json') || entry.name.endsWith('.js') || entry.name.endsWith('.ts') || entry.name.endsWith('.tsx') || entry.name.endsWith('.go') || entry.name.endsWith('.py') ? (
              <FileCode className="w-4 h-4 text-gray-500 dark:text-dark-muted shrink-0" />
            ) : (
              <File className="w-4 h-4 text-gray-400 shrink-0" />
            )}
          </>
        )}
        <span className="truncate flex-1 font-mono text-[12px]">{entry.name}</span>
      </button>

      {isTree && isExpanded && (
        <div className="space-y-0.5">
          {isLoading && !children ? (
            <div
              style={{ paddingLeft: `${(depth + 1) * 14 + 18}px` }}
              className="py-1 text-[11px] text-gray-400 flex items-center space-x-1.5"
            >
              <Loader2 className="w-3 h-3 animate-spin text-emerald-500" />
              <span>Loading...</span>
            </div>
          ) : !children || children.length === 0 ? (
            <div
              style={{ paddingLeft: `${(depth + 1) * 14 + 18}px` }}
              className="py-1 text-[11px] text-gray-400 italic"
            >
              Empty directory
            </div>
          ) : (
            <>
              {visibleChildren.map((child) => (
                <TreeItem
                  key={child.path}
                  entry={child}
                  depth={depth + 1}
                  activePath={activePath}
                  expandedFolders={expandedFolders}
                  loadingFolders={loadingFolders}
                  folderChildren={folderChildren}
                  folderLimits={folderLimits}
                  onToggleFolder={onToggleFolder}
                  onSelectFile={onSelectFile}
                  onShowMore={onShowMore}
                />
              ))}
              {hiddenCount > 0 && (
                <button
                  type="button"
                  onClick={() => onShowMore(entry.path)}
                  style={{ paddingLeft: `${(depth + 1) * 14 + 18}px` }}
                  className="w-full text-left py-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                >
                  Show {Math.min(hiddenCount, TREE_PAGE_SIZE)} more ({hiddenCount} remaining)...
                </button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
});

export const FileExplorerSidebar: React.FC<FileExplorerSidebarProps> = ({
  owner,
  repo,
  branch,
  currentPath,
  branches = [],
  isOpen,
  onToggleOpen,
  onSelectFile,
  onBranchChange,
  onNewFile,
}) => {
  const [treeEntries, setTreeEntries] = useState<TreeEntry[]>([]);
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set());
  const [loadingFolders, setLoadingFolders] = useState<Set<string>>(new Set());
  const [folderChildren, setFolderChildren] = useState<Record<string, TreeEntry[]>>({});
  const [folderLimits, setFolderLimits] = useState<Record<string, number>>({});
  const [rootLimit, setRootLimit] = useState<number>(TREE_PAGE_SIZE);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('');
  const [showBranchMenu, setShowBranchMenu] = useState(false);
  const [branchFilter, setBranchFilter] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);
  const branchMenuRef = useRef<HTMLDivElement>(null);
  const folderChildrenRef = useRef<Record<string, TreeEntry[]>>({});
  const inFlightFoldersRef = useRef<Set<string>>(new Set());
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  folderChildrenRef.current = folderChildren;

  // Load root tree when repository or branch changes
  useEffect(() => {
    const controller = new AbortController();
    setFolderChildren({});
    folderChildrenRef.current = {};
    inFlightFoldersRef.current.clear();
    setExpandedFolders(new Set());
    setLoadingFolders(new Set());
    setFolderLimits({});
    setRootLimit(TREE_PAGE_SIZE);

    async function loadRootTree() {
      try {
        setLoading(true);
        const res = await api.getTree(owner, repo, branch, '', {
          treeOnly: true,
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        setTreeEntries(res.entries || []);
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          console.error('Failed to load tree:', err);
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    loadRootTree();
    return () => {
      controller.abort();
    };
  }, [owner, repo, branch]);

  // Auto-expand missing ancestor folders along currentPath in parallel without re-fetching cached ones
  useEffect(() => {
    if (!currentPath || !currentPath.includes('/')) return;

    const controller = new AbortController();
    const parts = currentPath.split('/');
    parts.pop();
    const ancestors: string[] = [];
    let acc = '';
    for (const p of parts) {
      if (!p) continue;
      acc = acc ? `${acc}/${p}` : p;
      ancestors.push(acc);
    }
    if (ancestors.length === 0) return;

    setExpandedFolders((prev) => {
      const next = new Set(prev);
      for (const a of ancestors) next.add(a);
      return next;
    });

    const missing = ancestors.filter(
      (a) => !folderChildrenRef.current[a] && !inFlightFoldersRef.current.has(a)
    );
    if (missing.length === 0) return;

    missing.forEach((a) => inFlightFoldersRef.current.add(a));
    setLoadingFolders((prev) => {
      const next = new Set(prev);
      missing.forEach((a) => next.add(a));
      return next;
    });

    Promise.all(
      missing.map(async (dir) => {
        try {
          const sub = await api.getTree(owner, repo, branch, dir, {
            treeOnly: true,
            signal: controller.signal,
          });
          return { dir, entries: sub.entries || [] };
        } catch {
          return null;
        } finally {
          inFlightFoldersRef.current.delete(dir);
        }
      })
    ).then((results) => {
      if (controller.signal.aborted) return;
      setLoadingFolders((prev) => {
        const next = new Set(prev);
        missing.forEach((a) => next.delete(a));
        return next;
      });
      const updates: Record<string, TreeEntry[]> = {};
      for (const r of results) {
        if (r) updates[r.dir] = r.entries;
      }
      if (Object.keys(updates).length > 0) {
        setFolderChildren((prev) => ({ ...prev, ...updates }));
      }
    });

    return () => {
      controller.abort();
      missing.forEach((a) => inFlightFoldersRef.current.delete(a));
      setLoadingFolders((prev) => {
        let changed = false;
        const next = new Set(prev);
        for (const a of missing) {
          if (next.delete(a)) changed = true;
        }
        return changed ? next : prev;
      });
    };
  }, [owner, repo, branch, currentPath]);

  // Global keydown: Press 't' to focus "Go to file"
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 't' && !['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement)?.tagName)) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Close branch menu on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (branchMenuRef.current && !branchMenuRef.current.contains(e.target as Node)) {
        setShowBranchMenu(false);
      }
    };
    if (showBranchMenu) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showBranchMenu]);

  const handleToggleFolder = useCallback(async (folderPath: string) => {
    setExpandedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(folderPath)) {
        next.delete(folderPath);
      } else {
        next.add(folderPath);
      }
      return next;
    });

    if (!folderChildrenRef.current[folderPath] && !inFlightFoldersRef.current.has(folderPath)) {
      inFlightFoldersRef.current.add(folderPath);
      setLoadingFolders((prev) => new Set(prev).add(folderPath));
      try {
        const res = await api.getTree(owner, repo, branch, folderPath, { treeOnly: true });
        if (isMountedRef.current) {
          setFolderChildren((prev) => ({ ...prev, [folderPath]: res.entries || [] }));
        }
      } catch (err) {
        console.error(`Failed to load directory ${folderPath}:`, err);
      } finally {
        inFlightFoldersRef.current.delete(folderPath);
        if (isMountedRef.current) {
          setLoadingFolders((prev) => {
            const next = new Set(prev);
            next.delete(folderPath);
            return next;
          });
        }
      }
    }
  }, [owner, repo, branch]);

  const handleShowMore = useCallback((folderPath: string) => {
    setFolderLimits((prev) => ({
      ...prev,
      [folderPath]: (prev[folderPath] ?? TREE_PAGE_SIZE) + TREE_PAGE_SIZE,
    }));
  }, []);

  const filteredEntries = filter.trim()
    ? treeEntries.filter((e) => e.name.toLowerCase().includes(filter.toLowerCase()))
    : treeEntries;
  const visibleRootEntries = filteredEntries.slice(0, rootLimit);
  const hiddenRootCount = Math.max(0, filteredEntries.length - visibleRootEntries.length);

  const filteredBranches = branches.filter((b) =>
    b.toLowerCase().includes(branchFilter.toLowerCase())
  );

  if (!isOpen) return null;

  return (
    <aside className="w-full lg:w-72 xl:w-80 shrink-0 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-xs overflow-hidden flex flex-col select-none">
      {/* Top Header: Collapse icon + "Files" */}
      <div className="px-3 py-2.5 bg-gray-50 dark:bg-dark-hover/50 border-b border-gray-200 dark:border-dark-border flex items-center justify-between">
        <div className="flex items-center space-x-2">
          <button
            type="button"
            onClick={onToggleOpen}
            className="p-1 rounded text-gray-500 hover:text-gray-800 dark:hover:text-white hover:bg-gray-200 dark:hover:bg-dark-hover transition-colors cursor-pointer"
            title="Collapse file tree"
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>
          <span className="font-bold text-sm text-gray-900 dark:text-white">Files</span>
        </div>

        <div className="flex items-center space-x-1">
          {onNewFile && (
            <button
              type="button"
              onClick={onNewFile}
              className="p-1 rounded text-gray-500 hover:text-emerald-600 hover:bg-gray-200 dark:hover:bg-dark-hover transition-colors cursor-pointer"
              title="Create new file"
            >
              <Plus className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => searchInputRef.current?.focus()}
            className="p-1 rounded text-gray-500 hover:text-gray-800 dark:hover:text-white hover:bg-gray-200 dark:hover:bg-dark-hover transition-colors cursor-pointer"
            title="Find file (T)"
          >
            <Search className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Row 2: Branch selector button */}
      <div className="p-2 border-b border-gray-100 dark:border-dark-border/50 relative" ref={branchMenuRef}>
        <div className="flex items-center space-x-1.5">
          <button
            type="button"
            onClick={() => setShowBranchMenu(!showBranchMenu)}
            className="flex-1 flex items-center justify-between px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-gray-800 dark:text-dark-text hover:bg-gray-100 dark:hover:bg-dark-hover transition-colors cursor-pointer"
          >
            <div className="flex items-center space-x-1.5 truncate">
              <GitBranch className="w-3.5 h-3.5 text-gray-500 shrink-0" />
              <span className="truncate">{branch}</span>
            </div>
            <ChevronDown className="w-3 h-3 text-gray-400 shrink-0 ml-1" />
          </button>

          {onNewFile && (
            <button
              type="button"
              onClick={onNewFile}
              className="p-1.5 rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-gray-600 dark:text-dark-muted hover:text-emerald-600 hover:bg-gray-100 dark:hover:bg-dark-hover transition-colors cursor-pointer"
              title="Create new file (+)"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Branch Dropdown Menu */}
        {showBranchMenu && (
          <div className="absolute left-2 right-2 top-11 z-50 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface shadow-lg overflow-hidden animate-in fade-in zoom-in-95 duration-100">
            <div className="p-2 border-b border-gray-100 dark:border-dark-border">
              <input
                type="text"
                value={branchFilter}
                onChange={(e) => setBranchFilter(e.target.value)}
                placeholder="Filter branches..."
                className="w-full px-2.5 py-1 text-xs rounded-md border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
              />
            </div>
            <div className="max-h-48 overflow-y-auto p-1 space-y-0.5">
              {filteredBranches.length === 0 ? (
                <div className="py-2 text-center text-xs text-gray-400">No branches found</div>
              ) : (
                filteredBranches.map((b) => (
                  <button
                    key={b}
                    type="button"
                    onClick={() => {
                      setShowBranchMenu(false);
                      if (onBranchChange) onBranchChange(b);
                    }}
                    className={`w-full text-left px-2.5 py-1.5 text-xs font-mono rounded flex items-center justify-between cursor-pointer ${
                      b === branch
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 font-bold'
                        : 'text-gray-700 dark:text-dark-text hover:bg-gray-100 dark:hover:bg-dark-hover'
                    }`}
                  >
                    <span className="truncate">{b}</span>
                    {b === branch && <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0 ml-2" />}
                  </button>
                ))
              )}
            </div>
          </div>
        )}
      </div>

      {/* Row 3: "Go to file" search input */}
      <div className="p-2 border-b border-gray-100 dark:border-dark-border/50">
        <div className="relative flex items-center">
          <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 pointer-events-none" />
          <input
            ref={searchInputRef}
            type="text"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Go to file"
            className="w-full pl-8 pr-7 py-1 text-xs rounded-md border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-1 focus:ring-emerald-500"
          />
          <span className="absolute right-2 px-1 py-0.2 text-[10px] font-mono text-gray-400 border border-gray-200 dark:border-dark-border rounded bg-white dark:bg-dark-surface shadow-2xs pointer-events-none">
            t
          </span>
        </div>
      </div>

      {/* Tree Content */}
      <div className="p-1.5 overflow-y-auto max-h-[calc(100vh-280px)] min-h-[320px] space-y-0.5">
        {loading && treeEntries.length === 0 ? (
          <div className="py-12 text-center text-xs text-gray-400 space-y-2">
            <Loader2 className="w-4 h-4 animate-spin mx-auto text-emerald-500" />
            <span>Loading file tree...</span>
          </div>
        ) : filteredEntries.length === 0 ? (
          <div className="py-8 text-center text-xs text-gray-400">
            No matching files found
          </div>
        ) : (
          <>
            {visibleRootEntries.map((entry) => (
              <TreeItem
                key={entry.path}
                entry={entry}
                depth={0}
                activePath={currentPath}
                expandedFolders={expandedFolders}
                loadingFolders={loadingFolders}
                folderChildren={folderChildren}
                folderLimits={folderLimits}
                onToggleFolder={handleToggleFolder}
                onSelectFile={onSelectFile}
                onShowMore={handleShowMore}
              />
            ))}
            {hiddenRootCount > 0 && (
              <button
                type="button"
                onClick={() => setRootLimit((c) => c + TREE_PAGE_SIZE)}
                className="w-full text-left px-3 py-1.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
              >
                Show {Math.min(hiddenRootCount, TREE_PAGE_SIZE)} more ({hiddenRootCount} remaining)...
              </button>
            )}
          </>
        )}
      </div>
    </aside>
  );
};
