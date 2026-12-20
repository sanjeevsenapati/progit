import React, { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  Maximize2,
  Minimize2,
  Printer,
  StickyNote,
  X,
} from 'lucide-react';
import { MarkdownViewer } from './MarkdownViewer';

export type SlideLayout = 'title' | 'bullets' | 'two-col' | 'quote' | 'marp';

export interface SlideBgImage {
  url: string;
  position: 'cover' | 'left' | 'right' | 'contain';
  opacity?: number;
}

export interface DeckSlide {
  id: string;
  layout: SlideLayout;
  title: string;
  subtitle?: string;
  body?: string;
  rightBody?: string;
  notes?: string;
  // Marp-compatible fields & directives
  marpMarkdown?: string;
  slideClass?: string;
  header?: string;
  footer?: string;
  paginate?: boolean;
  backgroundColor?: string;
  color?: string;
  bgImage?: SlideBgImage;
}

export interface MarpDeckMeta {
  theme?: string;
  paginate?: boolean;
  header?: string;
  footer?: string;
}

export const DECK_THEMES: Record<
  string,
  { name: string; bg: string; accent: string; pill: string; bar: string; isLight?: boolean }
> = {
  emerald: {
    name: 'ProGit Emerald',
    bg: 'bg-gradient-to-br from-emerald-950 via-[#0c1614] to-slate-950 text-white',
    accent: 'text-emerald-400',
    pill: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    bar: 'bg-emerald-500',
  },
  default: {
    name: 'Marp Default',
    bg: 'bg-white text-gray-900',
    accent: 'text-sky-600',
    pill: 'bg-sky-50 text-sky-700 border-sky-200',
    bar: 'bg-sky-600',
    isLight: true,
  },
  gaia: {
    name: 'Marp Gaia',
    bg: 'bg-gradient-to-br from-[#fff8e7] via-[#fffdf7] to-[#f4ecd8] text-[#45505b]',
    accent: 'text-[#0288d1]',
    pill: 'bg-[#0288d1]/10 text-[#0288d1] border-[#0288d1]/25',
    bar: 'bg-[#0288d1]',
    isLight: true,
  },
  uncover: {
    name: 'Marp Uncover',
    bg: 'bg-gradient-to-br from-slate-900 via-[#111827] to-[#0b0f19] text-slate-100',
    accent: 'text-cyan-400',
    pill: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
    bar: 'bg-cyan-400',
  },
  indigo: {
    name: 'Executive Indigo',
    bg: 'bg-gradient-to-br from-indigo-950 via-slate-950 to-[#0b1020] text-white',
    accent: 'text-sky-400',
    pill: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
    bar: 'bg-sky-500',
  },
  slate: {
    name: 'Minimal Paper',
    bg: 'bg-gradient-to-br from-slate-50 via-white to-gray-100 text-gray-900',
    accent: 'text-emerald-600',
    pill: 'bg-gray-900/5 text-gray-700 border-gray-300',
    bar: 'bg-gray-900',
    isLight: true,
  },
  warm: {
    name: 'Warm Sunset',
    bg: 'bg-gradient-to-br from-stone-950 via-[#1a120e] to-neutral-950 text-white',
    accent: 'text-amber-400',
    pill: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    bar: 'bg-amber-500',
  },
};

export function createDefaultSlides(title = 'Quarterly Business Review'): DeckSlide[] {
  return [
    {
      id: 'slide-1',
      layout: 'title',
      title,
      subtitle: 'Prepared in ProGit Docs & Decks · Available Offline',
      notes: 'Welcome everyone and introduce the key goals for this session.',
    },
    {
      id: 'slide-2',
      layout: 'bullets',
      title: 'Key Highlights',
      subtitle: 'Summary of progress & milestones',
      body: 'Delivered core platform milestones on schedule\nReduced operational overhead with self-hosted workflows\nEnabled offline-ready documents and presentations for leadership',
      notes: 'Walk through each bullet and share metrics.',
    },
    {
      id: 'slide-3',
      layout: 'two-col',
      title: 'What Worked vs. Next Focus',
      body: 'Wins\n- High team adoption\n- Zero vendor lock-in\n- Automated version history',
      rightBody: 'Next Quarter\n- Expand mobile & offline workflows\n- Streamline executive reporting\n- Automate weekly summaries',
    },
  ];
}

export function createDefaultMarpMarkdown(title = 'ProGit Marp Presentation'): string {
  return `---
marp: true
theme: gaia
paginate: true
header: "${title}"
footer: "ProGit Slides · Press Esc to exit"
---

<!-- _class: lead -->

# ${title}

Self-hosted Markdown presentations powered by **Marp** syntax

<!-- Speaker note: Welcome everyone! Use arrow keys or Space to advance slides. -->

---

## Why Marp in ProGit?

- Write slides in clean **Markdown** with \`---\` separators
- Full support for **code blocks**, **tables**, **checklists**, and **callouts**
- Supports Marp directives like \`<!-- _class: lead -->\`, \`header\`, \`footer\`, and \`paginate\`
- Embed background images with \`![bg right](url)\` or \`![bg](url)\`

---

## Code & Technical Specs

\`\`\`typescript
export function deployPresentation(deck: string): void {
  console.log(\`Presenting \${deck} offline or online!\`);
}
\`\`\`

> [!TIP]
> HTML comments like \`<!-- my speaker note -->\` automatically become **Speaker Notes**!

---

<!-- _class: lead -->
<!-- _backgroundColor: #064e3b -->
<!-- _color: #ecfdf5 -->

# Thank You!

Questions & Discussion
`;
}

export function parseDeckSlides(raw: string, fallbackTitle = 'Untitled Deck'): DeckSlide[] {
  if (!raw || !raw.trim()) return createDefaultSlides(fallbackTitle);
  const trimmed = raw.trim();
  // If raw content is Marp Markdown rather than JSON, parse it with Marp parser!
  if (!trimmed.startsWith('[') && !trimmed.startsWith('{')) {
    return parseMarpDeck(raw, fallbackTitle).slides;
  }
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed;
    }
    if (parsed && Array.isArray(parsed.slides) && parsed.slides.length > 0) {
      return parsed.slides;
    }
  } catch {}
  return createDefaultSlides(fallbackTitle);
}

function unquoteYamlVal(val: string): string {
  const t = val.trim();
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
    return t.slice(1, -1);
  }
  return t;
}

/**
 * Parses Marp-compatible Markdown (YAML frontmatter, `---` separators,
 * `<!-- _directive: value -->`, `<!-- speaker notes -->`, and `![bg ...](url)`).
 */
export function parseMarpDeck(
  markdown: string,
  fallbackTitle = 'Presentation'
): { slides: DeckSlide[]; meta: MarpDeckMeta } {
  const trimmed = (markdown || '').trim();
  if (!trimmed) {
    return { slides: createDefaultSlides(fallbackTitle), meta: {} };
  }

  let bodyMarkdown = trimmed;
  const meta: MarpDeckMeta = {};
  let globalClass = '';
  let globalBgColor = '';
  let globalColor = '';

  // 1. Parse optional YAML frontmatter at top of document
  const fmMatch = trimmed.match(/^---\s*\n([\s\S]*?)\n---\s*(?:\n([\s\S]*))?$/);
  if (fmMatch) {
    const fmLines = fmMatch[1].split('\n');
    for (const fl of fmLines) {
      const kv = fl.match(/^([a-zA-Z0-9_-]+)\s*:\s*(.+)$/);
      if (!kv) continue;
      const k = kv[1].trim().toLowerCase();
      const v = unquoteYamlVal(kv[2]);
      if (k === 'theme') meta.theme = v.toLowerCase();
      else if (k === 'paginate') meta.paginate = v === 'true';
      else if (k === 'header') meta.header = v;
      else if (k === 'footer') meta.footer = v;
      else if (k === 'class') globalClass = v;
      else if (k === 'backgroundcolor') globalBgColor = v;
      else if (k === 'color') globalColor = v;
    }
    bodyMarkdown = (fmMatch[2] || '').trim();
  }

  // 2. Split slides on `---` outside fenced code blocks
  const lines = bodyMarkdown.split('\n');
  const chunks: string[] = [];
  let buf: string[] = [];
  let inFence = false;
  let hasExplicitBreaks = false;

  for (const line of lines) {
    if (line.trim().startsWith('```')) inFence = !inFence;
    if (!inFence && /^\s*---\s*$/.test(line)) {
      hasExplicitBreaks = true;
      if (buf.join('\n').trim()) chunks.push(buf.join('\n').trim());
      buf = [];
      continue;
    }
    buf.push(line);
  }
  if (buf.join('\n').trim()) chunks.push(buf.join('\n').trim());

  // Fallback: if no `---` breaks exist, split on # or ## headings
  let sections = chunks;
  if (!hasExplicitBreaks) {
    const headingSections: string[] = [];
    let cur: string[] = [];
    inFence = false;
    for (const line of lines) {
      if (line.trim().startsWith('```')) inFence = !inFence;
      const hasRealContent = cur.some(l => {
        const t = l.trim();
        return t && !t.startsWith('<!--') && !t.endsWith('-->');
      });
      if (!inFence && /^#{1,2}\s+/.test(line) && hasRealContent) {
        headingSections.push(cur.join('\n').trim());
        cur = [line];
      } else {
        cur.push(line);
      }
    }
    if (cur.join('\n').trim()) headingSections.push(cur.join('\n').trim());
    if (headingSections.length > 0) sections = headingSections;
  }

  // Track persistent (non-underscore) directives across slides
  let persistHeader = meta.header || '';
  let persistFooter = meta.footer || '';
  let persistPaginate = meta.paginate !== false;
  let persistClass = globalClass;
  let persistBgColor = globalBgColor;
  let persistColor = globalColor;

  const slides: DeckSlide[] = sections.map((sec, idx) => {
    let localHeader: string | undefined;
    let localFooter: string | undefined;
    let localPaginate: boolean | undefined;
    let localClass: string | undefined;
    let localBgColor: string | undefined;
    let localColor: string | undefined;
    const notesList: string[] = [];

    // Extract HTML comments (directives vs speaker notes)
    let cleaned = sec.replace(/<!--([\s\S]*?)-->/g, (_, commentBody: string) => {
      const cTrim = commentBody.trim();
      const dirLines = cTrim.split('\n');
      let hadDirective = false;
      const noteLines: string[] = [];

      for (const dl of dirLines) {
        const dm = dl.trim().match(/^(_?)([a-zA-Z0-9_-]+)\s*:\s*(.+)$/);
        if (dm) {
          const isLocal = dm[1] === '_';
          const key = dm[2].toLowerCase();
          const val = unquoteYamlVal(dm[3]);
          if (
            ['class', 'header', 'footer', 'paginate', 'backgroundcolor', 'color'].includes(key)
          ) {
            hadDirective = true;
            if (key === 'class') {
              if (isLocal) localClass = val;
              else persistClass = val;
            } else if (key === 'header') {
              if (isLocal) localHeader = val;
              else persistHeader = val;
            } else if (key === 'footer') {
              if (isLocal) localFooter = val;
              else persistFooter = val;
            } else if (key === 'paginate') {
              if (isLocal) localPaginate = val === 'true';
              else persistPaginate = val === 'true';
            } else if (key === 'backgroundcolor') {
              if (isLocal) localBgColor = val;
              else persistBgColor = val;
            } else if (key === 'color') {
              if (isLocal) localColor = val;
              else persistColor = val;
            }
            continue;
          }
        }
        if (dl.trim()) noteLines.push(dl.trim());
      }

      if (!hadDirective && cTrim) {
        notesList.push(cTrim);
      } else if (noteLines.length > 0) {
        notesList.push(noteLines.join('\n'));
      }
      return '';
    });

    // Extract Marp background image syntax: ![bg ...](url)
    let bgImage: SlideBgImage | undefined;
    cleaned = cleaned.replace(/!\[bg([^\]]*)\]\(([^)\s]+)\)/gi, (_, opts: string, url: string) => {
      const lowerOpts = opts.toLowerCase();
      let position: SlideBgImage['position'] = 'cover';
      if (lowerOpts.includes('left')) position = 'left';
      else if (lowerOpts.includes('right')) position = 'right';
      else if (lowerOpts.includes('fit') || lowerOpts.includes('contain')) position = 'contain';
      const opMatch = lowerOpts.match(/opacity\s*:\s*([0-9.]+)/);
      const opacity = opMatch ? Math.min(1, Math.max(0.05, parseFloat(opMatch[1]))) : undefined;
      bgImage = { url: url.trim(), position, opacity };
      return '';
    });

    cleaned = cleaned.trim();

    // Determine slide title for thumbnail strip
    const firstHeading = cleaned.match(/^#{1,3}\s+(.+)$/m);
    const title = firstHeading
      ? firstHeading[1].trim()
      : idx === 0
      ? fallbackTitle
      : `Slide ${idx + 1}`;

    return {
      id: `marp-slide-${idx + 1}`,
      layout: 'marp',
      title,
      marpMarkdown: cleaned,
      notes: notesList.join('\n\n') || undefined,
      slideClass: localClass ?? persistClass,
      header: localHeader ?? persistHeader,
      footer: localFooter ?? persistFooter,
      paginate: localPaginate ?? persistPaginate,
      backgroundColor: localBgColor ?? persistBgColor,
      color: localColor ?? persistColor,
      bgImage,
    };
  });

  return { slides, meta };
}

export function markdownToSlides(markdown: string, fallbackTitle = 'Presentation'): DeckSlide[] {
  return parseMarpDeck(markdown, fallbackTitle).slides;
}

export const SlideCanvas: React.FC<{
  slide: DeckSlide;
  themeKey?: string;
  slideNumber: number;
  totalSlides: number;
  compact?: boolean;
}> = ({ slide, themeKey = 'emerald', slideNumber, totalSlides, compact = false }) => {
  const th = DECK_THEMES[themeKey] || DECK_THEMES.emerald;
  const isInverted = (slide.slideClass || '').toLowerCase().includes('invert');
  const isLead = (slide.slideClass || '').toLowerCase().includes('lead');
  const isLight = isInverted ? false : Boolean(th.isLight);
  const mutedText = isLight ? 'text-gray-600' : 'text-gray-300';
  const cardBg = isLight
    ? 'bg-white/80 border-gray-200'
    : 'bg-white/[0.05] border-white/10';

  const customStyle: React.CSSProperties = {};
  if (slide.backgroundColor) customStyle.background = slide.backgroundColor;
  if (slide.color) customStyle.color = slide.color;

  const renderLines = (text?: string) =>
    (text || '')
      .split('\n')
      .map(l => l.trim())
      .filter(Boolean)
      .map((line, idx) => {
        const clean = line.replace(/^[-*•]\s*/, '');
        return (
          <li key={idx} className="flex items-start space-x-3">
            <span className={`mt-2 w-2 h-2 rounded-full shrink-0 ${th.bar}`} />
            <span className={`${compact ? 'text-sm' : 'text-lg sm:text-xl'} leading-relaxed`}>
              {clean}
            </span>
          </li>
        );
      });

  const bgSplit = slide.bgImage && (slide.bgImage.position === 'left' || slide.bgImage.position === 'right');

  return (
    <div
      style={customStyle}
      className={`marp-slide-print relative w-full aspect-[16/9] rounded-2xl overflow-hidden border ${
        isLight ? 'border-gray-200' : 'border-white/10'
      } ${!slide.backgroundColor ? (isInverted ? 'bg-slate-950 text-white' : th.bg) : ''} flex flex-col justify-between ${
        compact ? 'p-5' : 'p-8 sm:p-12'
      }`}
    >
      {/* Full-bleed background image if ![bg](url) */}
      {slide.bgImage && !bgSplit && (
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none bg-center bg-no-repeat"
          style={{
            backgroundImage: `url("${slide.bgImage.url}")`,
            backgroundSize: slide.bgImage.position === 'contain' ? 'contain' : 'cover',
            opacity: slide.bgImage.opacity ?? 0.25,
          }}
        />
      )}

      {/* Header bar (Marp header + slide number) */}
      <div className="relative z-10 flex items-center justify-between text-xs opacity-75">
        <span className="font-semibold tracking-wide truncate">
          {slide.header || ''}
        </span>
        {slide.paginate !== false && (
          <span className={`px-2 py-0.5 rounded-full border font-mono text-[11px] ${th.pill}`}>
            {slideNumber} / {totalSlides}
          </span>
        )}
      </div>

      {/* Main Slide Stage */}
      <div
        className={`relative z-10 my-auto ${
          bgSplit ? 'grid grid-cols-12 gap-6 items-center' : ''
        }`}
      >
        {bgSplit && slide.bgImage?.position === 'left' && (
          <div className="col-span-5 h-full flex items-center justify-center">
            <img
              src={slide.bgImage.url}
              alt="Slide visual"
              className="w-full max-h-[340px] object-cover rounded-xl border border-white/15 shadow-md"
            />
          </div>
        )}

        <div className={bgSplit ? 'col-span-7' : 'w-full'}>
          {slide.layout === 'marp' && (
            <div
              className={`${isLead ? 'text-center max-w-3xl mx-auto [&_h1]:justify-center [&_h1]:border-b-0 [&_h2]:justify-center [&_h2]:border-b-0' : ''} ${
                isLight
                  ? '[&_h1]:!text-gray-900 [&_h2]:!text-gray-900 [&_h3]:!text-gray-900 [&_h4]:!text-gray-900 [&_p]:!text-gray-700 [&_li]:!text-gray-700 [&_strong]:!text-gray-900'
                  : '[&_h1]:!text-white [&_h2]:!text-white [&_h3]:!text-white [&_h4]:!text-white [&_p]:!text-gray-200 [&_li]:!text-gray-200 [&_strong]:!text-white'
              } overflow-y-auto max-h-[430px]`}
            >
              <MarkdownViewer
                content={slide.marpMarkdown || ''}
                showToc={false}
                className={compact ? 'text-sm' : 'text-base sm:text-lg'}
              />
            </div>
          )}

          {slide.layout === 'title' && (
            <div className="space-y-4 max-w-3xl">
              <h2
                className={`${
                  compact ? 'text-2xl sm:text-3xl' : 'text-3xl sm:text-5xl'
                } font-extrabold tracking-tight leading-tight`}
              >
                {slide.title || 'Untitled Slide'}
              </h2>
              {slide.subtitle && (
                <p className={`${compact ? 'text-sm' : 'text-lg sm:text-2xl'} ${mutedText}`}>
                  {slide.subtitle}
                </p>
              )}
            </div>
          )}

          {slide.layout === 'bullets' && (
            <div className="space-y-5">
              <div>
                <h2
                  className={`${
                    compact ? 'text-xl sm:text-2xl' : 'text-2xl sm:text-4xl'
                  } font-extrabold tracking-tight`}
                >
                  {slide.title || 'Slide Title'}
                </h2>
                {slide.subtitle && (
                  <p className={`mt-1 ${compact ? 'text-xs' : 'text-base'} ${mutedText}`}>
                    {slide.subtitle}
                  </p>
                )}
              </div>
              <ul className="space-y-3">{renderLines(slide.body)}</ul>
            </div>
          )}

          {slide.layout === 'two-col' && (
            <div className="space-y-5">
              <h2
                className={`${
                  compact ? 'text-xl sm:text-2xl' : 'text-2xl sm:text-4xl'
                } font-extrabold tracking-tight`}
              >
                {slide.title || 'Comparison'}
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6">
                <div className={`rounded-xl border p-4 sm:p-5 ${cardBg}`}>
                  <ul className="space-y-2">{renderLines(slide.body)}</ul>
                </div>
                <div className={`rounded-xl border p-4 sm:p-5 ${cardBg}`}>
                  <ul className="space-y-2">{renderLines(slide.rightBody)}</ul>
                </div>
              </div>
            </div>
          )}

          {slide.layout === 'quote' && (
            <div className="max-w-3xl mx-auto text-center space-y-4">
              <blockquote
                className={`${
                  compact ? 'text-xl sm:text-2xl' : 'text-2xl sm:text-4xl'
                } font-bold italic leading-snug`}
              >
                “{slide.body || slide.title || 'Key takeaway'}”
              </blockquote>
              {(slide.subtitle || slide.title) && (
                <p className={`text-sm sm:text-lg font-semibold ${th.accent}`}>
                  — {slide.subtitle || slide.title}
                </p>
              )}
            </div>
          )}
        </div>

        {bgSplit && slide.bgImage?.position === 'right' && (
          <div className="col-span-5 h-full flex items-center justify-center">
            <img
              src={slide.bgImage.url}
              alt="Slide visual"
              className="w-full max-h-[340px] object-cover rounded-xl border border-white/15 shadow-md"
            />
          </div>
        )}
      </div>

      {/* Footer & Progress Bar */}
      <div className="relative z-10 space-y-2">
        {slide.footer && (
          <div className="text-[11px] opacity-65 font-medium truncate">{slide.footer}</div>
        )}
        <div className="w-full h-1 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
          <div
            className={`h-full ${th.bar} transition-all duration-300`}
            style={{ width: `${Math.round((slideNumber / Math.max(totalSlides, 1)) * 100)}%` }}
          />
        </div>
      </div>
    </div>
  );
};

export const DeckPresenterModal: React.FC<{
  title: string;
  slides: DeckSlide[];
  themeKey: string;
  initialIndex?: number;
  onClose: () => void;
}> = ({ title, slides, themeKey, initialIndex = 0, onClose }) => {
  const [index, setIndex] = useState(initialIndex);
  const [showNotes, setShowNotes] = useState(false);
  const [showGrid, setShowGrid] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const safeSlides = slides.length > 0 ? slides : createDefaultSlides(title);
  const current = safeSlides[Math.min(index, safeSlides.length - 1)];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showGrid) setShowGrid(false);
        else onClose();
      }
      if (e.key === 'ArrowRight' || e.key === ' ') {
        e.preventDefault();
        setIndex(prev => Math.min(safeSlides.length - 1, prev + 1));
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setIndex(prev => Math.max(0, prev - 1));
      }
      if (e.key.toLowerCase() === 'g') {
        setShowGrid(v => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [safeSlides.length, onClose, showGrid]);

  const toggleFs = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen?.().catch(() => {});
      setIsFullscreen(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] bg-black/95 flex flex-col">
      <style>{`
        @media print {
          body > *:not(.marp-print-root) { display: none !important; }
          .marp-print-hide { display: none !important; }
          .marp-slide-print { page-break-after: always; break-after: page; border-radius: 0 !important; }
        }
      `}</style>

      <div className="marp-print-hide flex items-center justify-between px-4 sm:px-6 py-3 border-b border-white/10 text-white text-sm">
        <div className="font-semibold truncate">{title}</div>
        <div className="flex items-center space-x-2">
          <button
            type="button"
            onClick={() => setShowGrid(v => !v)}
            className={`inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
              showGrid ? 'bg-emerald-600 border-emerald-500 text-white' : 'border-white/15 text-gray-300 hover:bg-white/10'
            }`}
            title="Slide overview (G)"
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Grid</span>
          </button>
          <button
            type="button"
            onClick={() => setShowNotes(v => !v)}
            className={`inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
              showNotes ? 'bg-emerald-600 border-emerald-500 text-white' : 'border-white/15 text-gray-300 hover:bg-white/10'
            }`}
          >
            <StickyNote className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Notes</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="p-2 rounded-lg border border-white/15 text-gray-300 hover:bg-white/10 cursor-pointer"
            title="Print / Export PDF"
          >
            <Printer className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={toggleFs}
            className="p-2 rounded-lg border border-white/15 text-gray-300 hover:bg-white/10 cursor-pointer"
            title="Toggle fullscreen"
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg border border-white/15 text-gray-300 hover:bg-white/10 cursor-pointer"
            title="Exit presenter (Esc)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {showGrid ? (
        <div className="marp-print-hide flex-1 overflow-y-auto p-6">
          <div className="max-w-6xl mx-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {safeSlides.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  setIndex(idx);
                  setShowGrid(false);
                }}
                className={`text-left rounded-2xl p-1 border-2 transition-all cursor-pointer ${
                  idx === index ? 'border-emerald-500 scale-[1.01]' : 'border-transparent hover:border-white/25'
                }`}
              >
                <SlideCanvas
                  slide={s}
                  themeKey={themeKey}
                  slideNumber={idx + 1}
                  totalSlides={safeSlides.length}
                  compact
                />
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="flex-1 flex flex-col lg:flex-row items-center justify-center p-4 sm:p-8 gap-6 overflow-auto">
          <div className="w-full max-w-5xl">
            <SlideCanvas
              slide={current}
              themeKey={themeKey}
              slideNumber={index + 1}
              totalSlides={safeSlides.length}
            />
          </div>
          {showNotes && (
            <div className="marp-print-hide w-full lg:w-80 rounded-2xl border border-white/15 bg-white/5 p-5 text-gray-200 text-sm space-y-2 self-stretch">
              <div className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                Speaker Notes
              </div>
              <p className="whitespace-pre-line leading-relaxed text-gray-300">
                {current.notes?.trim() || 'No speaker notes for this slide.'}
              </p>
            </div>
          )}
        </div>
      )}

      <div className="marp-print-hide flex items-center justify-center space-x-4 py-3 border-t border-white/10 text-white">
        <button
          type="button"
          disabled={index === 0}
          onClick={() => setIndex(i => Math.max(0, i - 1))}
          className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-30 text-xs font-semibold cursor-pointer"
        >
          <ChevronLeft className="w-4 h-4" />
          <span>Prev</span>
        </button>
        <span className="text-xs font-mono text-gray-300">
          Slide {index + 1} of {safeSlides.length}
        </span>
        <button
          type="button"
          disabled={index >= safeSlides.length - 1}
          onClick={() => setIndex(i => Math.min(safeSlides.length - 1, i + 1))}
          className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-30 text-xs font-semibold cursor-pointer"
        >
          <span>Next</span>
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
