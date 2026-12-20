import React, { useEffect, useMemo, useState } from 'react';
import { api, Repository, RepoResponse, Commit, BlameLine } from '../lib/api';
import { navigate } from '../lib/router';
import { useTheme } from '../lib/theme';
import { RepoNav } from '../components/RepoNav';
import { FileExplorerSidebar } from '../components/FileExplorerSidebar';
import { MarkdownViewer } from '../components/MarkdownViewer';
import { DeckPresenterModal, parseMarpDeck } from '../components/DeckPresenter';
import { showToast } from '../components/ModalDialog';
import { 
  detectLanguage, 
  escapeHtml,
  highlightLine, 
  MAX_HIGHLIGHT_CHARS,
  PrettierTheme 
} from '../lib/codeEditor';
import { 
  FileText, 
  Copy, 
  Download, 
  Check, 
  ChevronRight, 
  Edit2, 
  Trash2, 
  X, 
  AlertTriangle,
  BookOpen,
  Code, 
  History, 
  PanelLeft, 
  Clock,
  Presentation,
  Table as TableIcon,
  ExternalLink
} from 'lucide-react';

function parseDelimitedRows(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      if (row.some(c => c !== '')) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell);
  if (row.some(c => c !== '')) rows.push(row);
  return rows;
}

interface FileViewProps {
  owner: string;
  repo: string;
  branch: string;
  filePath: string;
}

const LINE_PAGE_SIZE = 1000;
const MAX_HIGHLIGHT_LINES = 3000;

export const FileView: React.FC<FileViewProps> = ({ owner, repo: repoName, branch, filePath }) => {
  const { theme } = useTheme();
  const autoEditorTheme: PrettierTheme = theme === 'dark' ? 'prettier-dark' : 'prettier-light';

  const cachedRepo = api.getCachedRepo(owner, repoName);
  const [repoData, setRepoData] = useState<Repository | null>(() => cachedRepo?.repository || null);
  const [repoPermissions, setRepoPermissions] = useState<RepoResponse['permissions'] | undefined>(cachedRepo?.permissions);
  const [branches, setBranches] = useState<string[]>([]);
  const [content, setContent] = useState('');
  const [size, setSize] = useState(0);
  const [isBinary, setIsBinary] = useState(false);
  const [isTruncated, setIsTruncated] = useState(false);
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(true);
  const [canWrite, setCanWrite] = useState(() => Boolean(cachedRepo?.can_write || cachedRepo?.permissions?.write));
  const [canDownload, setCanDownload] = useState(() => cachedRepo?.permissions ? cachedRepo.permissions.download !== false : true);
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [latestCommit, setLatestCommit] = useState<Commit | null>(null);
  const [visibleLineLimit, setVisibleLineLimit] = useState(LINE_PAGE_SIZE);
  const [visibleBlameLimit, setVisibleBlameLimit] = useState(LINE_PAGE_SIZE);

  // Delete modal state
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteMessage, setDeleteMessage] = useState(`Delete ${filePath}`);
  const [deleting, setDeleting] = useState(false);

  // Markdown / SVG / CSV / PDF / Image viewer modes
  const lowerPath = filePath.toLowerCase();
  const isMarkdown = lowerPath.endsWith('.md');
  const isSvg = lowerPath.endsWith('.svg');
  const isPdf = lowerPath.endsWith('.pdf');
  const isCsv = lowerPath.endsWith('.csv') || lowerPath.endsWith('.tsv');
  const isRasterImage = /\.(png|jpe?g|gif|webp|bmp|ico)$/i.test(lowerPath);
  const supportsPreview = isMarkdown || isSvg || isCsv;

  const [viewMode, setViewMode] = useState<'rendered' | 'source'>(supportsPreview ? 'rendered' : 'source');
  const [presentingMd, setPresentingMd] = useState(false);
  const [svgBg, setSvgBg] = useState<'checker' | 'light' | 'dark'>('checker');
  const [svgZoom, setSvgZoom] = useState<number>(100);

  // Code vs Blame view mode
  const [activeTab, setActiveTab] = useState<'code' | 'blame'>('code');
  const [blameLines, setBlameLines] = useState<BlameLine[]>([]);
  const [loadingBlame, setLoadingBlame] = useState(false);
  const [selectedLine, setSelectedLine] = useState<number | null>(null);

  useEffect(() => {
    const hash = window.location.hash;
    if (hash.startsWith('#L')) {
      const num = parseInt(hash.slice(2), 10);
      if (!isNaN(num)) {
        setSelectedLine(num);
        if (num > LINE_PAGE_SIZE) {
          setVisibleLineLimit(Math.ceil(num / LINE_PAGE_SIZE) * LINE_PAGE_SIZE);
        }
      }
    }
  }, [filePath]);

  const handleLineClick = (lineNum: number, e: React.MouseEvent) => {
    e.preventDefault();
    setSelectedLine(lineNum);
    const hash = `#L${lineNum}`;
    window.history.replaceState(null, '', `${window.location.pathname}${hash}`);
    navigator.clipboard.writeText(`${window.location.origin}${window.location.pathname}${hash}`);
    showToast(`Copied permalink for line ${lineNum}`);
  };

  const loadBlame = async () => {
    if (blameLines.length > 0) return;
    try {
      setLoadingBlame(true);
      const data = await api.getBlame(owner, repoName, branch, filePath);
      setBlameLines(data.lines || []);
    } catch (err: any) {
      showToast(err.message || 'Failed to load blame', 'error');
    } finally {
      setLoadingBlame(false);
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    setActiveTab('code');
    setBlameLines([]);
    setVisibleLineLimit(LINE_PAGE_SIZE);
    setVisibleBlameLimit(LINE_PAGE_SIZE);
    setDeleteMessage(`Delete ${filePath}`);

    async function load() {
      try {
        setLoading(true);
        const [r, b] = await Promise.all([
          api.getRepo(owner, repoName),
          api.getBlob(owner, repoName, branch, filePath, { signal: controller.signal }),
        ]);
        if (controller.signal.aborted) return;
        setRepoData(r.repository);
        setRepoPermissions(r.permissions);
        setBranches(r.branches || [branch]);
        setCanWrite(Boolean(r.can_write || r.permissions?.write));
        setCanDownload(r.permissions ? r.permissions.download !== false : true);
        const blobContent = b.content || '';
        setContent(blobContent);
        setSize(b.size || 0);
        setIsBinary(Boolean(b.is_binary));
        setIsTruncated(Boolean(b.truncated));
        const lower = filePath.toLowerCase();
        if (lower.endsWith('.md') || lower.endsWith('.svg') || lower.endsWith('.csv') || lower.endsWith('.tsv')) {
          setViewMode(b.truncated || (b.size || 0) > 300_000 ? 'source' : 'rendered');
        } else {
          setViewMode('source');
        }

        // Fetch latest commit details for this branch
        try {
          const commits = await api.getCommits(owner, repoName, branch, 1);
          if (!controller.signal.aborted && commits && commits.length > 0) {
            setLatestCommit(commits[0]);
          }
        } catch {}
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          console.error(err);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }
    load();
    return () => {
      controller.abort();
    };
  }, [owner, repoName, branch, filePath]);

  const handleCopy = () => {
    navigator.clipboard.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setDeleting(true);
      await api.deleteFile(owner, repoName, filePath, {
        branch,
        message: deleteMessage.trim() || `Delete ${filePath}`,
      });
      const parentDir = filePath.includes('/') ? filePath.substring(0, filePath.lastIndexOf('/')) : '';
      const targetUrl = parentDir ? `/${owner}/${repoName}/tree/${branch}/${parentDir}` : `/${owner}/${repoName}/tree/${branch}`;
      navigate(targetUrl);
    } catch (err: any) {
      showToast(err.message || 'Failed to delete file', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const lines = useMemo(() => (isBinary ? [] : content.split('\n')), [content, isBinary]);
  const csvRows = useMemo(() => {
    if (!isCsv || isBinary || !content) return [];
    return parseDelimitedRows(content, lowerPath.endsWith('.tsv') ? '\t' : ',');
  }, [isCsv, isBinary, content, lowerPath]);

  const inlineRawUrl = `/api/v1/repos/${owner}/${repoName}/raw?ref=${encodeURIComponent(branch)}&path=${encodeURIComponent(filePath)}&inline=1`;
  const downloadRawUrl = `/api/v1/repos/${owner}/${repoName}/raw?ref=${encodeURIComponent(branch)}&path=${encodeURIComponent(filePath)}`;
  const pathParts = filePath.split('/');
  const fileName = pathParts[pathParts.length - 1];
  const language = detectLanguage(filePath);
  const shouldHighlight = useMemo(
    () => !isBinary && content.length <= MAX_HIGHLIGHT_CHARS && lines.length <= MAX_HIGHLIGHT_LINES,
    [isBinary, content.length, lines.length]
  );
  const visibleLines = useMemo(() => lines.slice(0, visibleLineLimit), [lines, visibleLineLimit]);
  const highlightedVisibleLines = useMemo(
    () =>
      visibleLines.map((line) =>
        shouldHighlight ? highlightLine(line || ' ', language) : escapeHtml(line || ' ')
      ),
    [visibleLines, shouldHighlight, language]
  );
  const visibleBlameLines = useMemo(
    () => blameLines.slice(0, visibleBlameLimit),
    [blameLines, visibleBlameLimit]
  );
  const highlightedBlameLines = useMemo(
    () =>
      visibleBlameLines.map((blame) =>
        shouldHighlight ? highlightLine(blame.content || ' ', language) : escapeHtml(blame.content || ' ')
      ),
    [visibleBlameLines, shouldHighlight, language]
  );

  if (loading && !repoData) {
    return (
      <div className="py-20 text-center text-sm text-gray-400">
        <div className="w-6 h-6 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin mx-auto mb-2"></div>
        Loading file...
      </div>
    );
  }

  if (!repoData) {
    return <div className="py-20 text-center text-sm">Repository not found</div>;
  }

  return (
    <div>
      <RepoNav repo={repoData} permissions={repoPermissions} activeTab="code" />

      <div className="max-w-[1600px] mx-auto px-3 sm:px-6 lg:px-8 py-5">
        {/* Main Content: File Explorer Sidebar + File Content Viewer */}
        <div className="flex flex-col lg:flex-row gap-4 items-start">
          {/* File Explorer Sidebar */}
          <FileExplorerSidebar
            owner={owner}
            repo={repoName}
            branch={branch}
            currentPath={filePath}
            branches={branches}
            isOpen={isSidebarOpen}
            onToggleOpen={() => setIsSidebarOpen(false)}
            onSelectFile={(selectedPath) => {
              const encoded = selectedPath.split('/').filter(Boolean).map(encodeURIComponent).join('/');
              navigate(`/${owner}/${repoName}/blob/${encodeURIComponent(branch)}/${encoded}`);
            }}
            onBranchChange={(newBranch) => {
              const encoded = filePath.split('/').filter(Boolean).map(encodeURIComponent).join('/');
              navigate(`/${owner}/${repoName}/blob/${encodeURIComponent(newBranch)}/${encoded}`);
            }}
            onNewFile={() => {
              navigate(`/${owner}/${repoName}/new/${branch}`);
            }}
          />

          {/* Right: File Viewer Area */}
          <div className="flex-1 min-w-0 space-y-4 w-full">
            {/* Top Breadcrumb Bar (GitHub Style) */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-dark-surface p-3 rounded-xl border border-gray-200 dark:border-dark-border shadow-xs">
              <div className="flex items-center space-x-1.5 text-sm font-semibold text-gray-600 dark:text-dark-muted flex-wrap">
                {!isSidebarOpen && (
                  <button
                    type="button"
                    onClick={() => setIsSidebarOpen(true)}
                    className="p-1.5 mr-1.5 rounded-lg border border-gray-300 dark:border-dark-border bg-gray-50 dark:bg-dark-hover text-gray-700 dark:text-dark-text hover:bg-gray-100 transition-colors cursor-pointer flex items-center space-x-1"
                    title="Show file tree"
                  >
                    <PanelLeft className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span className="text-xs font-bold">Files</span>
                  </button>
                )}

                <a href={`/${owner}/${repoName}`} className="text-emerald-600 dark:text-emerald-400 hover:underline">
                  {repoName}
                </a>
                {pathParts.map((part, idx) => {
                  const isLast = idx === pathParts.length - 1;
                  const sub = pathParts.slice(0, idx + 1).join('/');
                  return (
                    <React.Fragment key={sub}>
                      <ChevronRight className="w-4 h-4 text-gray-400" />
                      {isLast ? (
                        <span className="text-gray-900 dark:text-white font-bold font-mono">{part}</span>
                      ) : (
                        <a
                          href={`/${owner}/${repoName}/tree/${encodeURIComponent(branch)}/${sub.split('/').filter(Boolean).map(encodeURIComponent).join('/')}`}
                          className="text-emerald-600 dark:text-emerald-400 hover:underline font-mono"
                        >
                          {part}
                        </a>
                      )}
                    </React.Fragment>
                  );
                })}

                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(filePath);
                    showToast('Copied file path to clipboard');
                  }}
                  className="p-1 text-gray-400 hover:text-gray-600 dark:hover:text-dark-text ml-1"
                  title="Copy path"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex items-center space-x-2">
                <a
                  href={`/${owner}/${repoName}/commits/${branch}`}
                  className="inline-flex items-center space-x-1 px-2.5 py-1 text-xs rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-hover text-gray-600 dark:text-dark-muted hover:text-emerald-600 transition-colors"
                >
                  <History className="w-3.5 h-3.5" />
                  <span>History</span>
                </a>
              </div>
            </div>

            {/* Latest Commit Bar (GitHub Style) */}
            {latestCommit && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-2.5 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface text-xs shadow-xs">
                <div className="flex items-center space-x-2 truncate">
                  <div className="w-5 h-5 rounded-full bg-emerald-600 text-white font-bold flex items-center justify-center text-[10px] shrink-0">
                    {latestCommit.author ? latestCommit.author.charAt(0).toUpperCase() : 'U'}
                  </div>
                  <span className="font-semibold text-gray-900 dark:text-white truncate">
                    {latestCommit.author}
                  </span>
                  <span className="text-gray-600 dark:text-dark-muted truncate">
                    {latestCommit.message}
                  </span>
                </div>
                <div className="flex items-center space-x-3 text-gray-500 dark:text-dark-muted shrink-0 text-[11px] font-mono">
                  <span className="bg-gray-100 dark:bg-dark-hover px-1.5 py-0.5 rounded">
                    {latestCommit.short_sha || latestCommit.sha?.substring(0, 7)}
                  </span>
                  <span className="text-gray-400">
                    {latestCommit.timestamp ? new Date(latestCommit.timestamp).toLocaleDateString() : ''}
                  </span>
                </div>
              </div>
            )}

            {/* File Content Box */}
            <div className="bg-white dark:bg-dark-surface rounded-xl border border-gray-200 dark:border-dark-border shadow-xs overflow-hidden">
              {/* Box Sub-header (Code/Blame, Lines/Size, Actions) */}
              <div className="px-4 py-2 bg-gray-50 dark:bg-[#14161f] border-b border-gray-200 dark:border-dark-border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-gray-600 dark:text-dark-muted">
                {/* Left: Code/Blame Switcher & Markdown Mode & Info */}
                <div className="flex items-center space-x-3 flex-wrap">
                  <div className="flex space-x-1 p-0.5 rounded-lg bg-gray-200/60 dark:bg-dark-hover border border-gray-200 dark:border-dark-border text-xs font-semibold">
                    <button
                      type="button"
                      onClick={() => setActiveTab('code')}
                      className={`flex items-center space-x-1 px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                        activeTab === 'code'
                          ? 'bg-white dark:bg-dark-surface shadow-2xs text-emerald-600 dark:text-emerald-400 font-bold'
                          : 'text-gray-600 dark:text-dark-muted hover:text-gray-900'
                      }`}
                    >
                      <Code className="w-3.5 h-3.5" />
                      <span>Code</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('blame');
                        loadBlame();
                      }}
                      className={`flex items-center space-x-1 px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                        activeTab === 'blame'
                          ? 'bg-white dark:bg-dark-surface shadow-2xs text-emerald-600 dark:text-emerald-400 font-bold'
                          : 'text-gray-600 dark:text-dark-muted hover:text-gray-900'
                      }`}
                    >
                      <History className="w-3.5 h-3.5" />
                      <span>Blame</span>
                    </button>
                  </div>

                  {supportsPreview && activeTab === 'code' && (
                    <div className="flex space-x-1 p-0.5 rounded-lg bg-gray-200/60 dark:bg-dark-hover border border-gray-200 dark:border-dark-border text-xs font-semibold">
                      <button
                        type="button"
                        onClick={() => setViewMode('rendered')}
                        className={`flex items-center space-x-1 px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                          viewMode === 'rendered'
                            ? 'bg-white dark:bg-dark-surface shadow-2xs text-emerald-600 dark:text-emerald-400 font-bold'
                            : 'text-gray-600 dark:text-dark-muted hover:text-gray-900'
                        }`}
                      >
                        {isCsv ? <TableIcon className="w-3.5 h-3.5" /> : <BookOpen className="w-3.5 h-3.5" />}
                        <span>{isCsv ? 'Table' : 'Preview'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode('source')}
                        className={`flex items-center space-x-1 px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                          viewMode === 'source'
                            ? 'bg-white dark:bg-dark-surface shadow-2xs text-emerald-600 dark:text-emerald-400 font-bold'
                            : 'text-gray-600 dark:text-dark-muted hover:text-gray-900'
                        }`}
                      >
                        <Code className="w-3.5 h-3.5" />
                        <span>Source</span>
                      </button>
                    </div>
                  )}

                  {isMarkdown && !isBinary && activeTab === 'code' && (
                    <button
                      type="button"
                      onClick={() => setPresentingMd(true)}
                      className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
                      title="Present this Markdown file as slides"
                    >
                      <Presentation className="w-3.5 h-3.5" />
                      <span>Present</span>
                    </button>
                  )}

                  <div className="flex items-center space-x-2 font-mono text-[11px] text-gray-500">
                    <span>{lines.length} lines</span>
                    <span>•</span>
                    <span>{(size / 1024).toFixed(1)} KB</span>
                  </div>
                </div>

                {/* Right: Actions */}
                <div className="flex items-center space-x-2">
                  {/* Edit file online */}
                  {canWrite && !isBinary && !isTruncated && (
                    <a
                      href={`/${owner}/${repoName}/edit/${branch}/${filePath}`}
                      className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-surface hover:bg-gray-50 dark:hover:bg-dark-hover text-gray-700 dark:text-dark-text shadow-2xs font-semibold"
                      title="Edit this file online"
                    >
                      <Edit2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span>Edit</span>
                    </a>
                  )}

                  {/* Copy & Raw Download (hidden when downloads restricted) */}
                  {canDownload && (
                    <>
                      <button
                        type="button"
                        onClick={handleCopy}
                        className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-surface hover:bg-gray-50 dark:hover:bg-dark-hover text-gray-700 dark:text-dark-text cursor-pointer"
                      >
                        {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copied ? 'Copied' : 'Copy'}</span>
                      </button>

                      <a
                        href={`/api/v1/repos/${owner}/${repoName}/raw?ref=${encodeURIComponent(branch)}&path=${encodeURIComponent(filePath)}`}
                        download={fileName}
                        className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-surface hover:bg-gray-50 dark:hover:bg-dark-hover text-gray-700 dark:text-dark-text"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Raw</span>
                      </a>
                    </>
                  )}

                  {/* Delete file */}
                  {canWrite && (
                    <button
                      type="button"
                      onClick={() => setShowDeleteModal(true)}
                      className="inline-flex items-center space-x-1 p-1 rounded-lg border border-red-200 dark:border-red-900/40 bg-red-50/50 dark:bg-red-950/20 hover:bg-red-100 text-red-600 dark:text-red-400 cursor-pointer"
                      title="Delete this file"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Large/Truncated File Banner */}
              {isTruncated && !isBinary && (
                <div className="px-4 py-2.5 bg-amber-50/80 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-800/50 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-800 dark:text-amber-300">
                  <span>
                    Large file ({(size / (1024 * 1024)).toFixed(2)} MB): showing a {(content.length / 1024).toFixed(0)} KB preview to keep the browser responsive.
                  </span>
                  {canDownload && (
                    <a
                      href={`/api/v1/repos/${owner}/${repoName}/raw?ref=${encodeURIComponent(branch)}&path=${encodeURIComponent(filePath)}`}
                      download={fileName}
                      className="font-semibold underline hover:text-amber-900 dark:hover:text-amber-200"
                    >
                      Download full file
                    </a>
                  )}
                </div>
              )}

              {/* File Content Body */}
              {isPdf ? (
                <div className="flex flex-col">
                  <div className="px-4 py-2 border-b border-gray-200 dark:border-dark-border bg-gray-50/60 dark:bg-white/[0.02] flex items-center justify-between text-xs">
                    <span className="font-semibold text-gray-700 dark:text-gray-300">
                      PDF Document Viewer ({(size / 1024).toFixed(1)} KB)
                    </span>
                    <div className="flex items-center space-x-3">
                      <a
                        href={inlineRawUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center space-x-1 text-emerald-600 dark:text-emerald-400 font-semibold hover:underline"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Open in New Tab</span>
                      </a>
                    </div>
                  </div>
                  <iframe
                    src={inlineRawUrl}
                    title={fileName}
                    className="w-full h-[78vh] border-0 bg-white"
                  />
                </div>
              ) : isBinary && isRasterImage ? (
                <div className="p-6 flex flex-col items-center justify-center space-y-3 bg-gray-50/50 dark:bg-[#0d1117]">
                  <img
                    src={inlineRawUrl}
                    alt={fileName}
                    className="max-h-[75vh] max-w-full object-contain rounded-lg border border-gray-200 dark:border-dark-border"
                  />
                  <div className="text-xs font-mono text-gray-500 dark:text-dark-muted">
                    {fileName} • {(size / 1024).toFixed(1)} KB
                  </div>
                </div>
              ) : isBinary ? (
                <div className="py-16 px-6 text-center space-y-3">
                  <FileText className="w-10 h-10 text-gray-400 mx-auto" />
                  <div className="text-sm font-semibold text-gray-700 dark:text-dark-text">
                    Binary file not shown ({(size / 1024).toFixed(1)} KB)
                  </div>
                  {canDownload && (
                    <a
                      href={downloadRawUrl}
                      download={fileName}
                      className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-hover text-xs font-semibold text-gray-700 dark:text-dark-text hover:bg-gray-50"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download raw file</span>
                    </a>
                  )}
                </div>
              ) : activeTab === 'blame' ? (
                <div className={`overflow-x-auto text-xs font-mono transition-colors ${autoEditorTheme}`}>
                  {loadingBlame ? (
                    <div className="py-16 text-center text-gray-400 space-y-2">
                      <div className="w-5 h-5 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin mx-auto"></div>
                      <p>Loading git blame information...</p>
                    </div>
                  ) : blameLines.length === 0 ? (
                    <div className="py-16 text-center text-gray-400">
                      No blame information available for this file.
                    </div>
                  ) : (
                    <>
                      <table className="w-full border-collapse">
                        <tbody>
                          {visibleBlameLines.map((blame, idx) => (
                            <tr
                              key={idx}
                              id={`L${blame.line_number}`}
                              className={`hover:bg-emerald-500/5 group ${
                                selectedLine === blame.line_number ? 'bg-amber-100/70 dark:bg-amber-950/40 ring-1 ring-amber-400' : ''
                              }`}
                            >
                              {/* Commit author & summary gutter */}
                              <td className="w-64 py-0.5 px-3 border-r border-gray-200 dark:border-dark-border text-gray-500 dark:text-dark-muted font-sans text-[11px] truncate select-none bg-gray-50/50 dark:bg-dark-bg/40">
                                <div className="flex items-center space-x-2 truncate">
                                  <a
                                    href={`/${owner}/${repoName}/commit/${blame.commit_sha}`}
                                    className="font-mono text-emerald-600 dark:text-emerald-400 hover:underline shrink-0"
                                    title={`Commit: ${blame.commit_sha} - ${blame.summary}`}
                                  >
                                    {blame.short_sha}
                                  </a>
                                  <span className="font-semibold text-gray-700 dark:text-gray-300 truncate">{blame.author}</span>
                                  <span className="text-[10px] text-gray-400 shrink-0">
                                    {blame.timestamp ? new Date(blame.timestamp).toLocaleDateString() : ''}
                                  </span>
                                </div>
                              </td>
                              {/* Clickable Line Number */}
                              <td className="w-12 text-right pr-3 pl-2 py-0.5 border-r border-gray-200 dark:border-dark-border select-none">
                                <a
                                  href={`#L${blame.line_number}`}
                                  onClick={(e) => handleLineClick(blame.line_number, e)}
                                  className={`text-[11px] font-mono block cursor-pointer transition-colors ${
                                    selectedLine === blame.line_number ? 'text-amber-600 font-bold' : 'text-gray-400 hover:text-gray-900 dark:hover:text-white'
                                  }`}
                                >
                                  {blame.line_number}
                                </a>
                              </td>
                              {/* Code Line */}
                              <td className="pl-4 pr-4 py-0.5 whitespace-pre overflow-x-auto">
                                <span dangerouslySetInnerHTML={{ __html: highlightedBlameLines[idx] || '' }} />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {blameLines.length > visibleBlameLimit && (
                        <div className="p-3 border-t border-gray-200 dark:border-dark-border flex items-center justify-center gap-3 text-xs font-sans">
                          <button
                            type="button"
                            onClick={() => setVisibleBlameLimit((c) => c + LINE_PAGE_SIZE)}
                            className="px-3 py-1.5 rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-surface hover:bg-gray-50 dark:hover:bg-dark-hover font-semibold cursor-pointer"
                          >
                            Show next {Math.min(LINE_PAGE_SIZE, blameLines.length - visibleBlameLimit)} lines
                          </button>
                          <button
                            type="button"
                            onClick={() => setVisibleBlameLimit(blameLines.length)}
                            className="px-3 py-1.5 rounded-lg text-emerald-600 dark:text-emerald-400 hover:underline font-semibold cursor-pointer"
                          >
                            Show all ({blameLines.length - visibleBlameLimit} remaining)
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              ) : isMarkdown && viewMode === 'rendered' ? (
                <div className="p-6">
                  <MarkdownViewer content={content || '*Empty markdown file*'} owner={owner} repo={repoName} branch={branch} />
                </div>
              ) : isSvg && viewMode === 'rendered' ? (
                <div className="p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center space-x-1.5">
                      <span className="text-gray-500 dark:text-dark-muted font-semibold">Backdrop:</span>
                      {(['checker', 'light', 'dark'] as const).map(bg => (
                        <button
                          key={bg}
                          type="button"
                          onClick={() => setSvgBg(bg)}
                          className={`px-2 py-1 rounded border capitalize cursor-pointer ${
                            svgBg === bg
                              ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold'
                              : 'border-gray-200 dark:border-dark-border text-gray-600 dark:text-dark-muted'
                          }`}
                        >
                          {bg}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center space-x-1.5">
                      <span className="text-gray-500 dark:text-dark-muted font-semibold">Zoom:</span>
                      {[50, 100, 150, 200].map(z => (
                        <button
                          key={z}
                          type="button"
                          onClick={() => setSvgZoom(z)}
                          className={`px-2 py-1 rounded border font-mono cursor-pointer ${
                            svgZoom === z
                              ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold'
                              : 'border-gray-200 dark:border-dark-border text-gray-600 dark:text-dark-muted'
                          }`}
                        >
                          {z}%
                        </button>
                      ))}
                    </div>
                  </div>
                  <div
                    className={`rounded-xl border border-gray-200 dark:border-dark-border p-8 flex items-center justify-center overflow-auto min-h-[320px] ${
                      svgBg === 'dark'
                        ? 'bg-[#0d1117]'
                        : svgBg === 'light'
                        ? 'bg-white'
                        : 'bg-[length:16px_16px] bg-[linear-gradient(45deg,#e5e7eb_25%,transparent_25%,transparent_75%,#e5e7eb_75%,#e5e7eb),linear-gradient(45deg,#e5e7eb_25%,transparent_25%,transparent_75%,#e5e7eb_75%,#e5e7eb)] dark:bg-[linear-gradient(45deg,#1f2937_25%,transparent_25%,transparent_75%,#1f2937_75%,#1f2937),linear-gradient(45deg,#1f2937_25%,transparent_25%,transparent_75%,#1f2937_75%,#1f2937)] bg-[position:0_0,8px_8px]'
                    }`}
                  >
                    <img
                      src={`data:image/svg+xml;utf8,${encodeURIComponent(content)}`}
                      alt={fileName}
                      style={{ transform: `scale(${svgZoom / 100})`, transformOrigin: 'center' }}
                      className="max-w-full max-h-[60vh] transition-transform"
                    />
                  </div>
                </div>
              ) : isCsv && viewMode === 'rendered' ? (
                <div className="overflow-x-auto max-h-[75vh]">
                  {csvRows.length === 0 ? (
                    <div className="p-8 text-center text-xs text-gray-400">Empty CSV file</div>
                  ) : (
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="sticky top-0 bg-gray-100 dark:bg-[#1a1d27] border-b border-gray-200 dark:border-dark-border">
                        <tr>
                          <th className="py-2 px-3 text-gray-400 font-mono w-12 border-r border-gray-200 dark:border-dark-border">#</th>
                          {csvRows[0].map((col, ci) => (
                            <th key={ci} className="py-2 px-3 font-bold text-gray-700 dark:text-gray-200 whitespace-nowrap">
                              {col}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100 dark:divide-dark-border">
                        {csvRows.slice(1).map((row, ri) => (
                          <tr key={ri} className="hover:bg-gray-50 dark:hover:bg-white/[0.02]">
                            <td className="py-2 px-3 text-gray-400 font-mono border-r border-gray-200 dark:border-dark-border">{ri + 1}</td>
                            {csvRows[0].map((_, ci) => (
                              <td key={ci} className="py-2 px-3 text-gray-700 dark:text-gray-300 whitespace-nowrap">
                                {row[ci] ?? ''}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              ) : (
                <div className={`overflow-x-auto text-xs font-mono transition-colors ${autoEditorTheme}`}>
                  <table className="w-full border-collapse">
                    <tbody>
                      {visibleLines.map((_, idx) => (
                        <tr
                          key={idx}
                          id={`L${idx + 1}`}
                          className={`hover:bg-emerald-500/5 group ${
                            selectedLine === idx + 1 ? 'bg-amber-100/70 dark:bg-amber-950/40 ring-1 ring-amber-400' : ''
                          }`}
                        >
                          <td
                            className={`select-none text-right pr-4 pl-4 py-0.5 border-r w-12 text-gray-400 font-mono text-[11px] ${
                              selectedLine === idx + 1
                                ? 'bg-amber-400 text-gray-950 font-bold border-amber-500'
                                : autoEditorTheme === 'prettier-light'
                                ? 'border-gray-200 bg-gray-50/70 text-gray-400'
                                : 'border-white/10 bg-black/20 text-gray-500'
                            }`}
                          >
                            <a
                              href={`#L${idx + 1}`}
                              onClick={(e) => handleLineClick(idx + 1, e)}
                              className="block cursor-pointer transition-colors hover:text-gray-900 dark:hover:text-white"
                            >
                              {idx + 1}
                            </a>
                          </td>
                          <td className="pl-4 pr-4 py-0.5 whitespace-pre overflow-x-auto">
                            <span
                              dangerouslySetInnerHTML={{
                                __html: highlightedVisibleLines[idx] || '',
                              }}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {lines.length > visibleLineLimit && (
                    <div className="p-3 border-t border-gray-200 dark:border-dark-border flex items-center justify-center gap-3 text-xs font-sans">
                      <button
                        type="button"
                        onClick={() => setVisibleLineLimit((c) => c + LINE_PAGE_SIZE)}
                        className="px-3 py-1.5 rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-surface hover:bg-gray-50 dark:hover:bg-dark-hover font-semibold cursor-pointer"
                      >
                        Show next {Math.min(LINE_PAGE_SIZE, lines.length - visibleLineLimit)} lines
                      </button>
                      <button
                        type="button"
                        onClick={() => setVisibleLineLimit(lines.length)}
                        className="px-3 py-1.5 rounded-lg text-emerald-600 dark:text-emerald-400 hover:underline font-semibold cursor-pointer"
                      >
                        Show all ({lines.length - visibleLineLimit} remaining)
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Delete Confirmation Modal */}
      {showDeleteModal && (
        <div className="fixed inset-0 bg-black/60 dark:bg-black/80 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-dark-surface rounded-xl border border-gray-200 dark:border-dark-border max-w-md w-full p-6 shadow-2xl space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-3 border-b border-gray-200 dark:border-dark-border">
              <div className="flex items-center space-x-2 text-red-600 dark:text-red-400">
                <AlertTriangle className="w-5 h-5" />
                <h3 className="font-bold text-base text-gray-900 dark:text-white">Delete file</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowDeleteModal(false)}
                className="text-gray-400 hover:text-gray-600 dark:hover:text-dark-text p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-gray-600 dark:text-dark-muted">
              Are you sure you want to delete <span className="font-mono font-bold text-gray-900 dark:text-white">{filePath}</span> from branch <span className="font-mono font-bold text-emerald-600">{branch}</span>? This action creates a commit removing the file.
            </p>

            <form onSubmit={handleDelete} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-dark-text mb-1 uppercase tracking-wider">
                  Commit message
                </label>
                <input
                  type="text"
                  required
                  value={deleteMessage}
                  onChange={(e) => setDeleteMessage(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-red-500"
                />
              </div>

              <div className="flex justify-end space-x-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowDeleteModal(false)}
                  className="px-4 py-2 text-xs font-semibold rounded-lg border border-gray-300 dark:border-dark-border bg-white dark:bg-dark-hover text-gray-700 dark:text-dark-text hover:bg-gray-50 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={deleting}
                  className="px-4 py-2 text-xs font-bold text-white bg-red-600 hover:bg-red-500 rounded-lg shadow-sm disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {deleting ? 'Deleting...' : 'Commit Deletion'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {presentingMd && (() => {
        const parsed = parseMarpDeck(content, fileName);
        return (
          <DeckPresenterModal
            title={fileName}
            slides={parsed.slides}
            themeKey={parsed.meta.theme || 'emerald'}
            onClose={() => setPresentingMd(false)}
          />
        );
      })()}
    </div>
  );
};
