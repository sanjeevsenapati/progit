import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BookOpen,
  Check,
  ChevronDown,
  Copy,
  Flame,
  Hash,
  Info,
  Lightbulb,
  ListTree,
} from 'lucide-react';
import { escapeHtml, highlightLine } from '../lib/codeEditor';

interface MarkdownViewerProps {
  content: string;
  className?: string;
  owner?: string;
  repo?: string;
  branch?: string;
  showToc?: boolean;
}

const MAX_MARKDOWN_RENDER_CHARS = 300_000;
const MAX_MARKDOWN_INLINE_LINE_CHARS = 8_000;

function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .replace(/`([^`]+)`/g, '$1')
    .replace(/[*_~[\]()]/g, '')
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
}

export const MarkdownViewer: React.FC<MarkdownViewerProps> = ({
  content,
  className = '',
  owner,
  repo,
  branch,
  showToc = true,
}) => {
  const [forceRenderLarge, setForceRenderLarge] = useState(false);
  const [tocOpen, setTocOpen] = useState(false);

  const headings = useMemo(() => {
    if (!content || content.length > MAX_MARKDOWN_RENDER_CHARS) return [];
    const out: { level: number; text: string; id: string }[] = [];
    const seen = new Map<string, number>();
    let inFence = false;
    for (const line of content.split('\n')) {
      if (line.trim().startsWith('```')) {
        inFence = !inFence;
        continue;
      }
      if (inFence) continue;
      const m = line.match(/^(#{1,4})\s+(.+)$/);
      if (m) {
        const clean = m[2].replace(/\s+#+\s*$/, '').trim();
        let slug = slugifyHeading(clean) || 'section';
        const count = seen.get(slug) || 0;
        seen.set(slug, count + 1);
        if (count > 0) slug = `${slug}-${count}`;
        out.push({ level: m[1].length, text: clean, id: slug });
      }
    }
    return out;
  }, [content]);

  if (!content) return null;

  if (content.length > MAX_MARKDOWN_RENDER_CHARS && !forceRenderLarge) {
    return (
      <div className={`space-y-3 ${className}`}>
        <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg border border-amber-200 dark:border-amber-800/50 bg-amber-50/70 dark:bg-amber-950/30 text-xs text-amber-800 dark:text-amber-300">
          <span>
            Large Markdown document ({(content.length / 1024).toFixed(1)} KB) displayed as plain text to keep the browser responsive.
          </span>
          <button
            type="button"
            onClick={() => setForceRenderLarge(true)}
            className="px-2.5 py-1 rounded border border-amber-300 dark:border-amber-700 bg-white dark:bg-dark-surface font-semibold hover:bg-amber-100 dark:hover:bg-amber-900/40 cursor-pointer"
          >
            Render formatted preview
          </button>
        </div>
        <pre className="p-4 rounded-lg bg-gray-50 dark:bg-dark-bg border border-gray-200 dark:border-dark-border text-xs font-mono overflow-x-auto whitespace-pre-wrap break-words">
          {content}
        </pre>
      </div>
    );
  }

  // Extract footnote definitions [^id]: text
  const footnotes = new Map<string, string>();
  const rawLines = content.split('\n');
  const lines: string[] = [];
  for (let i = 0; i < rawLines.length; i++) {
    const fnMatch = rawLines[i].match(/^\[\^([^\]]+)\]:\s*(.+)$/);
    if (fnMatch) {
      footnotes.set(fnMatch[1], fnMatch[2].trim());
    } else {
      lines.push(rawLines[i]);
    }
  }

  const resolveRepoUrl = (rawSrc: string) => {
    if (owner && repo && !/^(https?:\/\/|data:|\/)/i.test(rawSrc)) {
      const cleanPath = rawSrc.replace(/^\.\//, '');
      return `/api/v1/repos/${owner}/${repo}/raw?ref=${encodeURIComponent(branch || 'main')}&path=${encodeURIComponent(cleanPath)}&inline=1`;
    }
    return rawSrc;
  };

  const renderInline = (text: string): React.ReactNode => {
    if (text.length > MAX_MARKDOWN_INLINE_LINE_CHARS) return text;

    let parts: (string | React.ReactNode)[] = [text];
    let keyCounter = 0;
    const nextKey = (prefix: string) => `${prefix}-${keyCounter++}`;

    // 1. Inline code first so underscores/asterisks inside backticks are preserved verbatim
    parts = parts.flatMap(part => {
      if (typeof part !== 'string') return [part];
      const regex = /`([^`]+)`/g;
      const out: (string | React.ReactNode)[] = [];
      let last = 0;
      let m: RegExpExecArray | null;
      while ((m = regex.exec(part)) !== null) {
        if (m.index > last) out.push(part.slice(last, m.index));
        out.push(
          <code
            key={nextKey('code')}
            className="px-1.5 py-0.5 rounded-md bg-gray-100 dark:bg-white/[0.08] border border-gray-200/70 dark:border-white/10 font-mono text-[0.86em] text-rose-600 dark:text-rose-400 font-medium"
          >
            {m[1]}
          </code>
        );
        last = m.index + m[0].length;
      }
      if (last < part.length) out.push(part.slice(last));
      return out;
    });

    // 2. Keyboard shortcuts <kbd>...</kbd>
    parts = parts.flatMap(part => {
      if (typeof part !== 'string') return [part];
      const regex = /<kbd>([^<]+)<\/kbd>/gi;
      const out: (string | React.ReactNode)[] = [];
      let last = 0;
      let m: RegExpExecArray | null;
      while ((m = regex.exec(part)) !== null) {
        if (m.index > last) out.push(part.slice(last, m.index));
        out.push(
          <kbd
            key={nextKey('kbd')}
            className="px-1.5 py-0.5 text-[11px] font-mono font-semibold rounded border border-gray-300 dark:border-white/20 bg-gray-100 dark:bg-white/10 text-gray-800 dark:text-gray-200 shadow-[0_1px_0_rgba(0,0,0,0.15)]"
          >
            {m[1]}
          </kbd>
        );
        last = m.index + m[0].length;
      }
      if (last < part.length) out.push(part.slice(last));
      return out;
    });

    // 3. Images ![alt](url "optional title")
    parts = parts.flatMap(part => {
      if (typeof part !== 'string') return [part];
      const regex = /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)/g;
      const out: (string | React.ReactNode)[] = [];
      let last = 0;
      let m: RegExpExecArray | null;
      while ((m = regex.exec(part)) !== null) {
        if (m.index > last) out.push(part.slice(last, m.index));
        const src = resolveRepoUrl(m[2].trim());
        const alt = m[1];
        const caption = m[3];
        if (caption) {
          out.push(
            <figure key={nextKey('fig')} className="my-3 inline-block max-w-full">
              <img
                src={src}
                alt={alt}
                loading="lazy"
                className="max-w-full rounded-xl border border-gray-200 dark:border-dark-border shadow-xs"
              />
              <figcaption className="mt-1.5 text-center text-xs text-gray-500 dark:text-dark-muted">
                {caption}
              </figcaption>
            </figure>
          );
        } else {
          out.push(
            <img
              key={nextKey('img')}
              src={src}
              alt={alt}
              loading="lazy"
              className="max-w-full rounded-xl border border-gray-200 dark:border-dark-border my-2 inline-block shadow-xs"
            />
          );
        }
        last = m.index + m[0].length;
      }
      if (last < part.length) out.push(part.slice(last));
      return out;
    });

    // 4. Footnote references [^id]
    parts = parts.flatMap(part => {
      if (typeof part !== 'string') return [part];
      const regex = /\[\^([^\]]+)\]/g;
      const out: (string | React.ReactNode)[] = [];
      let last = 0;
      let m: RegExpExecArray | null;
      while ((m = regex.exec(part)) !== null) {
        if (m.index > last) out.push(part.slice(last, m.index));
        const id = m[1];
        out.push(
          <sup key={nextKey('fn')} className="ml-0.5">
            <a
              href={`#fn-${id}`}
              className="px-1 py-0.2 rounded text-[10px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-500/15 hover:underline"
            >
              {id}
            </a>
          </sup>
        );
        last = m.index + m[0].length;
      }
      if (last < part.length) out.push(part.slice(last));
      return out;
    });

    // 5. Links [text](url)
    parts = parts.flatMap(part => {
      if (typeof part !== 'string') return [part];
      const regex = /\[([^\]]+)\]\(([^)]+)\)/g;
      const out: (string | React.ReactNode)[] = [];
      let last = 0;
      let m: RegExpExecArray | null;
      while ((m = regex.exec(part)) !== null) {
        if (m.index > last) out.push(part.slice(last, m.index));
        const rawHref = m[2].trim();
        const isSafe =
          /^(https?:\/\/|mailto:|#|\/)/i.test(rawHref) ||
          (!rawHref.includes(':') && !rawHref.startsWith('//'));
        const safeHref = isSafe ? rawHref : '#';
        const isExternal = safeHref.startsWith('http://') || safeHref.startsWith('https://');
        out.push(
          <a
            key={nextKey('link')}
            href={safeHref}
            target={isExternal ? '_blank' : undefined}
            rel={isExternal ? 'noopener noreferrer' : undefined}
            className="text-emerald-600 dark:text-emerald-400 font-medium underline decoration-emerald-500/35 underline-offset-2 hover:decoration-emerald-500"
          >
            {m[1]}
          </a>
        );
        last = m.index + m[0].length;
      }
      if (last < part.length) out.push(part.slice(last));
      return out;
    });

    // 6. Highlight ==text==
    parts = parts.flatMap(part => {
      if (typeof part !== 'string') return [part];
      const regex = /==([^=]+)==/g;
      const out: (string | React.ReactNode)[] = [];
      let last = 0;
      let m: RegExpExecArray | null;
      while ((m = regex.exec(part)) !== null) {
        if (m.index > last) out.push(part.slice(last, m.index));
        out.push(
          <mark
            key={nextKey('mark')}
            className="px-1 py-0.5 rounded bg-amber-200/70 dark:bg-amber-500/25 text-gray-900 dark:text-amber-100"
          >
            {m[1]}
          </mark>
        );
        last = m.index + m[0].length;
      }
      if (last < part.length) out.push(part.slice(last));
      return out;
    });

    // 7. Strikethrough ~~text~~
    parts = parts.flatMap(part => {
      if (typeof part !== 'string') return [part];
      const regex = /~~([^~]+)~~/g;
      const out: (string | React.ReactNode)[] = [];
      let last = 0;
      let m: RegExpExecArray | null;
      while ((m = regex.exec(part)) !== null) {
        if (m.index > last) out.push(part.slice(last, m.index));
        out.push(
          <del key={nextKey('del')} className="line-through text-gray-400 dark:text-gray-500">
            {m[1]}
          </del>
        );
        last = m.index + m[0].length;
      }
      if (last < part.length) out.push(part.slice(last));
      return out;
    });

    // 8. Bold **text** or __text__
    parts = parts.flatMap(part => {
      if (typeof part !== 'string') return [part];
      const regex = /(\*\*|__)(.*?)\1/g;
      const out: (string | React.ReactNode)[] = [];
      let last = 0;
      let m: RegExpExecArray | null;
      while ((m = regex.exec(part)) !== null) {
        if (m.index > last) out.push(part.slice(last, m.index));
        out.push(
          <strong key={nextKey('bold')} className="font-bold text-gray-900 dark:text-white">
            {m[2]}
          </strong>
        );
        last = m.index + m[0].length;
      }
      if (last < part.length) out.push(part.slice(last));
      return out;
    });

    // 9. Italic *text* or _text_
    parts = parts.flatMap(part => {
      if (typeof part !== 'string') return [part];
      const regex = /(\*|_)(.*?)\1/g;
      const out: (string | React.ReactNode)[] = [];
      let last = 0;
      let m: RegExpExecArray | null;
      while ((m = regex.exec(part)) !== null) {
        if (m.index > last) out.push(part.slice(last, m.index));
        out.push(
          <em key={nextKey('italic')} className="italic">
            {m[2]}
          </em>
        );
        last = m.index + m[0].length;
      }
      if (last < part.length) out.push(part.slice(last));
      return out;
    });

    // 10. Bare URLs
    parts = parts.flatMap(part => {
      if (typeof part !== 'string') return [part];
      const regex = /(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g;
      const out: (string | React.ReactNode)[] = [];
      let last = 0;
      let m: RegExpExecArray | null;
      while ((m = regex.exec(part)) !== null) {
        if (m.index > last) out.push(part.slice(last, m.index));
        out.push(
          <a
            key={nextKey('autolink')}
            href={m[1]}
            target="_blank"
            rel="noopener noreferrer"
            className="text-emerald-600 dark:text-emerald-400 hover:underline break-all"
          >
            {m[1]}
          </a>
        );
        last = m.index + m[0].length;
      }
      if (last < part.length) out.push(part.slice(last));
      return out;
    });

    return parts.map((p, idx) =>
      React.isValidElement(p) ? p : <React.Fragment key={idx}>{p}</React.Fragment>
    );
  };

  const elements: React.ReactNode[] = [];
  let inCodeBlock = false;
  let codeBlockLang = '';
  let codeBlockLines: string[] = [];
  let listItems: { text: string; isTask?: boolean; checked?: boolean; indent: number }[] = [];
  let listType: 'ul' | 'ol' | null = null;
  let tableRows: string[][] = [];
  let quoteLines: string[] = [];
  let headingIdx = 0;

  const flushList = () => {
    if (listItems.length > 0 && listType) {
      const Tag = listType === 'ul' ? 'ul' : 'ol';
      const hasOnlyTasks = listItems.every(it => it.isTask);
      elements.push(
        <Tag
          key={`list-${elements.length}`}
          className={`${
            hasOnlyTasks
              ? 'list-none pl-1'
              : listType === 'ul'
              ? 'list-disc pl-6'
              : 'list-decimal pl-6'
          } space-y-1.5 my-3 text-[15.5px] text-gray-700 dark:text-gray-300`}
        >
          {listItems.map((item, idx) => {
            const padLeft = item.indent > 0 ? Math.min(item.indent, 6) * 14 : 0;
            if (item.isTask) {
              return (
                <li
                  key={idx}
                  style={padLeft ? { marginLeft: padLeft } : undefined}
                  className="flex items-start space-x-2.5 leading-relaxed list-none"
                >
                  <span
                    className={`mt-1 w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                      item.checked
                        ? 'bg-emerald-600 border-emerald-600 text-white'
                        : 'border-gray-300 dark:border-white/25 bg-white dark:bg-dark-bg'
                    }`}
                  >
                    {item.checked && <Check className="w-3 h-3 stroke-[3]" />}
                  </span>
                  <span className={item.checked ? 'line-through text-gray-400 dark:text-gray-500' : ''}>
                    {renderInline(item.text)}
                  </span>
                </li>
              );
            }
            return (
              <li
                key={idx}
                style={padLeft ? { marginLeft: padLeft } : undefined}
                className="leading-relaxed"
              >
                {renderInline(item.text)}
              </li>
            );
          })}
        </Tag>
      );
      listItems = [];
      listType = null;
    }
  };

  const flushQuote = () => {
    if (quoteLines.length === 0) return;
    const first = quoteLines[0] || '';
    const alertMatch = first.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(.*)$/i);
    if (alertMatch) {
      const alertType = alertMatch[1].toUpperCase();
      const bodyLines = [alertMatch[2], ...quoteLines.slice(1)].filter(l => l !== '');
      const alertStyles: Record<
        string,
        { border: string; bg: string; text: string; label: string; Icon: React.FC<{ className?: string }> }
      > = {
        NOTE: {
          border: 'border-blue-500',
          bg: 'bg-blue-50/70 dark:bg-blue-950/25',
          text: 'text-blue-700 dark:text-blue-300',
          label: 'Note',
          Icon: Info,
        },
        TIP: {
          border: 'border-emerald-500',
          bg: 'bg-emerald-50/70 dark:bg-emerald-950/25',
          text: 'text-emerald-700 dark:text-emerald-300',
          label: 'Tip',
          Icon: Lightbulb,
        },
        IMPORTANT: {
          border: 'border-purple-500',
          bg: 'bg-purple-50/70 dark:bg-purple-950/25',
          text: 'text-purple-700 dark:text-purple-300',
          label: 'Important',
          Icon: AlertCircle,
        },
        WARNING: {
          border: 'border-amber-500',
          bg: 'bg-amber-50/70 dark:bg-amber-950/25',
          text: 'text-amber-700 dark:text-amber-300',
          label: 'Warning',
          Icon: AlertTriangle,
        },
        CAUTION: {
          border: 'border-red-500',
          bg: 'bg-red-50/70 dark:bg-red-950/25',
          text: 'text-red-700 dark:text-red-300',
          label: 'Caution',
          Icon: Flame,
        },
      };
      const s = alertStyles[alertType] || alertStyles.NOTE;
      const Icon = s.Icon;
      elements.push(
        <div
          key={`alert-${elements.length}`}
          className={`border-l-4 ${s.border} ${s.bg} px-4 py-3 my-4 rounded-r-xl space-y-1.5 text-sm`}
        >
          <div className={`font-bold flex items-center space-x-1.5 ${s.text}`}>
            <Icon className="w-4 h-4 shrink-0" />
            <span>{s.label}</span>
          </div>
          {bodyLines.map((b, idx) => (
            <p key={idx} className="text-gray-800 dark:text-gray-200 leading-relaxed">
              {renderInline(b)}
            </p>
          ))}
        </div>
      );
    } else {
      elements.push(
        <blockquote
          key={`quote-${elements.length}`}
          className="border-l-4 border-emerald-500/80 pl-4 pr-3 py-2.5 my-4 text-[15.5px] text-gray-600 dark:text-gray-300 bg-gray-50/70 dark:bg-white/[0.03] rounded-r-xl space-y-1.5"
        >
          {quoteLines.map((ql, idx) => (
            <p key={idx} className="leading-relaxed">
              {renderInline(ql)}
            </p>
          ))}
        </blockquote>
      );
    }
    quoteLines = [];
  };

  const flushTable = () => {
    if (tableRows.length === 0) return;
    const headerRow = tableRows[0];
    const alignRow = tableRows.length > 1 && tableRows[1].every(c => /^[\s:-]+$/.test(c)) ? tableRows[1] : null;
    const alignments = headerRow.map((_, idx) => {
      const cell = (alignRow?.[idx] || '').trim();
      if (cell.startsWith(':') && cell.endsWith(':')) return 'text-center';
      if (cell.endsWith(':')) return 'text-right';
      return 'text-left';
    });
    const bodyRows = tableRows.slice(alignRow ? 2 : 1);

    elements.push(
      <div
        key={`table-${elements.length}`}
        className="overflow-x-auto my-5 border border-gray-200 dark:border-dark-border rounded-xl"
      >
        <table className="min-w-full divide-y divide-gray-200 dark:divide-dark-border text-sm">
          <thead className="bg-gray-50 dark:bg-white/[0.04]">
            <tr>
              {headerRow.map((col, idx) => (
                <th
                  key={idx}
                  className={`px-4 py-2.5 ${alignments[idx] || 'text-left'} text-xs font-bold uppercase tracking-wider text-gray-600 dark:text-gray-300`}
                >
                  {renderInline(col.trim())}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 dark:divide-dark-border/50 bg-white dark:bg-dark-surface">
            {bodyRows.map((row, rIdx) => (
              <tr key={rIdx} className="hover:bg-gray-50/80 dark:hover:bg-white/[0.02]">
                {headerRow.map((_, cIdx) => (
                  <td
                    key={cIdx}
                    className={`px-4 py-2.5 ${alignments[cIdx] || 'text-left'} text-gray-700 dark:text-gray-300`}
                  >
                    {renderInline((row[cIdx] || '').trim())}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
    tableRows = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Fenced Code Block
    if (line.trim().startsWith('```')) {
      if (inCodeBlock) {
        const codeText = codeBlockLines.join('\n');
        elements.push(
          <CodeBlockSnippet key={`code-${elements.length}`} code={codeText} lang={codeBlockLang} />
        );
        inCodeBlock = false;
        codeBlockLines = [];
        codeBlockLang = '';
      } else {
        flushList();
        flushTable();
        flushQuote();
        inCodeBlock = true;
        codeBlockLang = line.trim().slice(3).trim();
        codeBlockLines = [];
      }
      continue;
    }

    if (inCodeBlock) {
      codeBlockLines.push(line);
      continue;
    }

    // Collapsible <details> block
    if (line.trim().toLowerCase().startsWith('<details')) {
      flushList();
      flushTable();
      flushQuote();
      let summary = 'Details';
      const innerLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().toLowerCase().startsWith('</details>')) {
        const sm = lines[i].match(/<summary>(.*?)<\/summary>/i);
        if (sm) {
          summary = sm[1].trim();
        } else {
          innerLines.push(lines[i]);
        }
        i++;
      }
      elements.push(
        <details
          key={`details-${elements.length}`}
          className="my-4 rounded-xl border border-gray-200 dark:border-dark-border bg-gray-50/50 dark:bg-white/[0.02] px-4 py-3"
        >
          <summary className="cursor-pointer font-semibold text-sm text-gray-900 dark:text-white select-none">
            {renderInline(summary)}
          </summary>
          <div className="mt-3 pt-3 border-t border-gray-200/70 dark:border-dark-border text-sm">
            <MarkdownViewer
              content={innerLines.join('\n')}
              owner={owner}
              repo={repo}
              branch={branch}
              showToc={false}
            />
          </div>
        </details>
      );
      continue;
    }

    // Table row: | col1 | col2 |
    if (line.trim().startsWith('|') && line.trim().endsWith('|')) {
      flushList();
      flushQuote();
      tableRows.push(line.trim().slice(1, -1).split('|'));
      continue;
    } else {
      flushTable();
    }

    // Blockquote & GFM Alerts (merged across consecutive > lines)
    if (line.trimStart().startsWith('>')) {
      flushList();
      quoteLines.push(line.trimStart().replace(/^>\s?/, ''));
      continue;
    } else {
      flushQuote();
    }

    // Task list items BEFORE regular unordered list
    const taskMatch = line.match(/^(\s*)[-*+]\s+\[([ xX])\]\s+(.*)$/);
    if (taskMatch) {
      if (listType !== 'ul') {
        flushList();
        listType = 'ul';
      }
      listItems.push({
        indent: Math.floor(taskMatch[1].length / 2),
        isTask: true,
        checked: taskMatch[2].toLowerCase() === 'x',
        text: taskMatch[3],
      });
      continue;
    }

    // Unordered List item
    const ulMatch = line.match(/^(\s*)[-*+]\s+(.*)$/);
    if (ulMatch) {
      if (listType !== 'ul') {
        flushList();
        listType = 'ul';
      }
      listItems.push({
        indent: Math.floor(ulMatch[1].length / 2),
        text: ulMatch[2],
      });
      continue;
    }

    // Ordered List item
    const olMatch = line.match(/^(\s*)\d+\.\s+(.*)$/);
    if (olMatch) {
      if (listType !== 'ol') {
        flushList();
        listType = 'ol';
      }
      listItems.push({
        indent: Math.floor(olMatch[1].length / 2),
        text: olMatch[2],
      });
      continue;
    }

    flushList();

    // Horizontal Rule
    if (/^(\*{3,}|-{3,}|_{3,})$/.test(line.trim())) {
      elements.push(<hr key={`hr-${elements.length}`} className="my-6 border-gray-200 dark:border-dark-border" />);
      continue;
    }

    // Headings (h1..h4) with anchor IDs
    const hMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (hMatch) {
      const level = hMatch[1].length;
      const rawHeading = hMatch[2].replace(/\s+#+\s*$/, '').trim();
      const id = headings[headingIdx]?.id || slugifyHeading(rawHeading);
      headingIdx++;

      const clsMap: Record<number, string> = {
        1: 'text-2xl sm:text-3xl font-extrabold text-gray-900 dark:text-white mt-7 mb-3.5 pb-2 border-b border-gray-200 dark:border-dark-border',
        2: 'text-xl sm:text-2xl font-bold text-gray-900 dark:text-white mt-6 mb-3 pb-1.5 border-b border-gray-200/80 dark:border-dark-border',
        3: 'text-lg sm:text-xl font-bold text-gray-900 dark:text-white mt-5 mb-2',
        4: 'text-base sm:text-lg font-semibold text-gray-900 dark:text-white mt-4 mb-1.5',
      };

      const HeadingTag = (`h${level}` as 'h1' | 'h2' | 'h3' | 'h4');
      elements.push(
        <HeadingTag key={`h-${elements.length}`} id={id} className={`group scroll-mt-20 flex items-center gap-2 ${clsMap[level]}`}>
          <span>{renderInline(rawHeading)}</span>
          <a
            href={`#${id}`}
            onClick={e => {
              e.preventDefault();
              document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
              window.history.replaceState(null, '', `#${id}`);
            }}
            className="opacity-0 group-hover:opacity-100 text-gray-400 hover:text-emerald-500 transition-opacity"
            aria-label={`Link to ${rawHeading}`}
          >
            <Hash className="w-4 h-4" />
          </a>
        </HeadingTag>
      );
      continue;
    }

    // Empty line
    if (!line.trim()) {
      elements.push(<div key={`empty-${elements.length}`} className="h-2" />);
      continue;
    }

    // Regular paragraph
    elements.push(
      <p key={`p-${elements.length}`} className="text-[15.5px] leading-[1.7] text-gray-800 dark:text-gray-200 my-2.5">
        {renderInline(line)}
      </p>
    );
  }

  flushList();
  flushTable();
  flushQuote();

  if (inCodeBlock && codeBlockLines.length > 0) {
    elements.push(
      <CodeBlockSnippet key="code-end" code={codeBlockLines.join('\n')} lang={codeBlockLang} />
    );
  }

  return (
    <div className={`markdown-body space-y-1 ${className}`}>
      {showToc && headings.length >= 3 && (
        <div className="mb-5 rounded-xl border border-gray-200 dark:border-dark-border bg-gray-50/70 dark:bg-white/[0.02]">
          <button
            type="button"
            onClick={() => setTocOpen(v => !v)}
            className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-bold text-gray-700 dark:text-gray-200 cursor-pointer"
          >
            <span className="inline-flex items-center space-x-2">
              <ListTree className="w-4 h-4 text-emerald-500" />
              <span>Table of Contents ({headings.length} sections)</span>
            </span>
            <ChevronDown className={`w-4 h-4 text-gray-400 transition-transform ${tocOpen ? 'rotate-180' : ''}`} />
          </button>
          {tocOpen && (
            <div className="px-4 pb-3 pt-1 border-t border-gray-200/70 dark:border-dark-border space-y-1">
              {headings.map(h => (
                <a
                  key={h.id}
                  href={`#${h.id}`}
                  onClick={e => {
                    e.preventDefault();
                    document.getElementById(h.id)?.scrollIntoView({ behavior: 'smooth' });
                  }}
                  style={{ paddingLeft: `${(h.level - 1) * 14}px` }}
                  className="block py-0.5 text-xs text-gray-600 dark:text-gray-300 hover:text-emerald-600 dark:hover:text-emerald-400 truncate"
                >
                  {h.text}
                </a>
              ))}
            </div>
          )}
        </div>
      )}

      {elements}

      {footnotes.size > 0 && (
        <div className="mt-8 pt-4 border-t border-gray-200 dark:border-dark-border space-y-1.5 text-xs text-gray-600 dark:text-gray-400">
          <div className="font-bold uppercase tracking-wider text-[11px] text-gray-500 flex items-center space-x-1.5">
            <BookOpen className="w-3.5 h-3.5" />
            <span>Footnotes</span>
          </div>
          {Array.from(footnotes.entries()).map(([id, text]) => (
            <div key={id} id={`fn-${id}`} className="flex items-start space-x-2">
              <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">[{id}]</span>
              <span>{renderInline(text)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

const CodeBlockSnippet: React.FC<{ code: string; lang?: string }> = ({ code, lang }) => {
  const [copied, setCopied] = useState(false);

  const normalizedLang = (lang || '').trim().toLowerCase();
  const lines = useMemo(() => code.split('\n'), [code]);

  const handleCopy = () => {
    navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="relative group my-4 rounded-xl overflow-hidden border border-gray-200 dark:border-dark-border bg-[#0d1117] text-gray-100 text-[13px] font-mono shadow-xs">
      <div className="flex items-center justify-between px-4 py-2 bg-[#161b22] border-b border-white/10 text-gray-400 text-xs">
        <span className="font-semibold uppercase tracking-wider text-[11px] text-emerald-400">
          {normalizedLang || 'code'}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="flex items-center space-x-1.5 px-2 py-0.5 rounded bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white transition-colors cursor-pointer"
          title="Copy code"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <div className="overflow-x-auto py-3">
        <table className="w-full border-collapse">
          <tbody>
            {lines.map((line, idx) => {
              const isDiffAdd = normalizedLang === 'diff' && line.startsWith('+');
              const isDiffDel = normalizedLang === 'diff' && line.startsWith('-');
              const html =
                normalizedLang && normalizedLang !== 'diff' && normalizedLang !== 'text'
                  ? highlightLine(line || ' ', normalizedLang)
                  : escapeHtml(line || ' ');

              return (
                <tr
                  key={idx}
                  className={
                    isDiffAdd
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : isDiffDel
                      ? 'bg-red-500/15 text-red-300'
                      : 'hover:bg-white/[0.03]'
                  }
                >
                  <td className="select-none text-right pr-3 pl-4 text-gray-600 text-[11px] w-10">
                    {idx + 1}
                  </td>
                  <td className="pr-4 whitespace-pre">
                    <span dangerouslySetInnerHTML={{ __html: html }} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
