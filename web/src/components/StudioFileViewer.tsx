import React, { useMemo, useState } from 'react';
import { Download, ExternalLink, FileText } from 'lucide-react';

interface StudioFileViewerProps {
  title: string;
  summary?: string;
  content: string; // data:<mime>;base64,... or plain text
}

function parseDataUrl(dataUrl: string): { mime: string; isBase64: boolean; rawPayload: string } {
  const m = dataUrl.match(/^data:([^;]+);(base64,)?([\s\S]*)$/i);
  if (!m) {
    return { mime: 'text/plain', isBase64: false, rawPayload: dataUrl };
  }
  return {
    mime: m[1].toLowerCase(),
    isBase64: Boolean(m[2]),
    rawPayload: m[3] || '',
  };
}

function decodeBase64Text(b64: string): string {
  try {
    const bin = atob(b64.replace(/\s+/g, ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  } catch {
    return '';
  }
}

function parseCsvRows(text: string): string[][] {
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
    } else if (ch === ',') {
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

export const StudioFileViewer: React.FC<StudioFileViewerProps> = ({ title, summary, content }) => {
  const [imgBg, setImgBg] = useState<'checker' | 'light' | 'dark'>('checker');
  const { mime, isBase64, rawPayload } = useMemo(() => parseDataUrl(content || ''), [content]);

  const isPdf = mime === 'application/pdf';
  const isImage = mime.startsWith('image/');
  const isCsv = mime === 'text/csv' || title.toLowerCase().endsWith('.csv');
  const isText = mime.startsWith('text/') && !isCsv;

  const textContent = useMemo(() => {
    if (!isCsv && !isText) return '';
    return isBase64 ? decodeBase64Text(rawPayload) : rawPayload;
  }, [isCsv, isText, isBase64, rawPayload]);

  const csvRows = useMemo(() => (isCsv ? parseCsvRows(textContent) : []), [isCsv, textContent]);

  return (
    <div className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface overflow-hidden">
      <div className="px-4 py-2.5 border-b border-gray-200 dark:border-dark-border bg-gray-50/70 dark:bg-white/[0.02] flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center space-x-2 text-gray-600 dark:text-gray-300 font-medium">
          <FileText className="w-4 h-4 text-emerald-500" />
          <span className="font-mono">{mime}</span>
          {summary && <span className="text-gray-400">• {summary}</span>}
        </div>
        <div className="flex items-center space-x-3">
          {isPdf && (
            <a
              href={content}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center space-x-1 text-emerald-600 dark:text-emerald-400 font-semibold hover:underline"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Open PDF</span>
            </a>
          )}
          <a
            href={content}
            download={title}
            className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-md border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface text-gray-700 dark:text-gray-200 font-semibold hover:bg-gray-50 dark:hover:bg-dark-hover"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download</span>
          </a>
        </div>
      </div>

      {isPdf ? (
        <iframe src={content} title={title} className="w-full h-[76vh] border-0 bg-white" />
      ) : isImage ? (
        <div className="p-4 space-y-3">
          <div className="flex items-center space-x-1.5 text-xs">
            <span className="text-gray-500 dark:text-dark-muted font-semibold">Backdrop:</span>
            {(['checker', 'light', 'dark'] as const).map(bg => (
              <button
                key={bg}
                type="button"
                onClick={() => setImgBg(bg)}
                className={`px-2 py-1 rounded border capitalize cursor-pointer ${
                  imgBg === bg
                    ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold'
                    : 'border-gray-200 dark:border-dark-border text-gray-600 dark:text-dark-muted'
                }`}
              >
                {bg}
              </button>
            ))}
          </div>
          <div
            className={`rounded-xl border border-gray-200 dark:border-dark-border p-6 flex items-center justify-center min-h-[340px] ${
              imgBg === 'dark'
                ? 'bg-[#0d1117]'
                : imgBg === 'light'
                ? 'bg-white'
                : 'bg-[length:16px_16px] bg-[linear-gradient(45deg,#e5e7eb_25%,transparent_25%,transparent_75%,#e5e7eb_75%,#e5e7eb),linear-gradient(45deg,#e5e7eb_25%,transparent_25%,transparent_75%,#e5e7eb_75%,#e5e7eb)] dark:bg-[linear-gradient(45deg,#1f2937_25%,transparent_25%,transparent_75%,#1f2937_75%,#1f2937),linear-gradient(45deg,#1f2937_25%,transparent_25%,transparent_75%,#1f2937_75%,#1f2937)] bg-[position:0_0,8px_8px]'
            }`}
          >
            <img src={content} alt={title} className="max-h-[68vh] max-w-full object-contain rounded" />
          </div>
        </div>
      ) : isCsv ? (
        <div className="overflow-x-auto max-h-[72vh]">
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
      ) : isText ? (
        <pre className="p-5 text-xs font-mono text-gray-800 dark:text-gray-200 overflow-x-auto whitespace-pre-wrap max-h-[70vh]">
          {textContent}
        </pre>
      ) : (
        <div className="py-16 px-6 text-center space-y-3">
          <FileText className="w-10 h-10 text-gray-400 mx-auto" />
          <div className="text-sm font-semibold text-gray-700 dark:text-gray-200">{title}</div>
          <p className="text-xs text-gray-500 dark:text-dark-muted">
            Preview is available for PDF, PNG/JPG/WebP/GIF/SVG, CSV, and TXT files. Use Download above to open this file.
          </p>
        </div>
      )}
    </div>
  );
};
