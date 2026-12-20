import React, { useMemo, useState } from 'react';
import { ArrowUpDown, Download, Filter, Search, X } from 'lucide-react';

interface CsvTableViewerProps {
  text: string;
  delimiter?: string; // 'auto' | ',' | ';' | '\t' | '|'
  title?: string;
  maxHeightClass?: string;
}

export function parseCsvMatrix(text: string, delimiter = 'auto'): { headers: string[]; rows: string[][]; detectedDelimiter: string } {
  const trimmed = (text || '').trim();
  if (!trimmed) return { headers: [], rows: [], detectedDelimiter: ',' };

  let delim = delimiter;
  if (delim === 'auto') {
    const firstLine = trimmed.split(/\r?\n/)[0] || '';
    const counts: [string, number][] = [
      [',', (firstLine.match(/,/g) || []).length],
      [';', (firstLine.match(/;/g) || []).length],
      ['\t', (firstLine.match(/\t/g) || []).length],
      ['|', (firstLine.match(/\|/g) || []).length],
    ];
    counts.sort((a, b) => b[1] - a[1]);
    delim = counts[0][1] > 0 ? counts[0][0] : ',';
  }

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (inQuotes) {
      if (ch === '"' && trimmed[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && trimmed[i + 1] === '\n') i++;
      row.push(cell.trim());
      if (row.some(c => c !== '')) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some(c => c !== '')) rows.push(row);

  if (rows.length === 0) return { headers: [], rows: [], detectedDelimiter: delim };
  return { headers: rows[0], rows: rows.slice(1), detectedDelimiter: delim };
}

function evalQueryExpression(query: string, headers: string[], row: string[]): boolean {
  const q = query.trim();
  if (!q) return true;

  // Support OR (||) groups of AND (&&) clauses
  const orGroups = q.split('||').map(g => g.trim()).filter(Boolean);
  if (orGroups.length === 0) return true;

  const headerMap = new Map<string, number>();
  headers.forEach((h, i) => headerMap.set(h.toLowerCase().trim(), i));

  const matchClause = (clause: string): boolean => {
    const m = clause.match(/^([a-zA-Z0-9_ .-]+?)\s*(==|!=|>=|<=|=|~|>|<)\s*(.+)$/);
    if (!m) {
      const needle = clause.toLowerCase();
      return row.some(c => c.toLowerCase().includes(needle));
    }
    const colName = m[1].trim().toLowerCase();
    const op = m[2];
    let val = m[3].trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    const colIdx = headerMap.get(colName);
    if (colIdx === undefined) return false;
    const cellVal = (row[colIdx] ?? '').trim();
    const numCell = Number(cellVal);
    const numVal = Number(val);
    const bothNum = cellVal !== '' && val !== '' && !Number.isNaN(numCell) && !Number.isNaN(numVal);

    switch (op) {
      case '=':
      case '==':
        return bothNum ? numCell === numVal : cellVal.toLowerCase() === val.toLowerCase();
      case '!=':
        return bothNum ? numCell !== numVal : cellVal.toLowerCase() !== val.toLowerCase();
      case '~':
        return cellVal.toLowerCase().includes(val.toLowerCase());
      case '>':
        return bothNum ? numCell > numVal : cellVal > val;
      case '>=':
        return bothNum ? numCell >= numVal : cellVal >= val;
      case '<':
        return bothNum ? numCell < numVal : cellVal < val;
      case '<=':
        return bothNum ? numCell <= numVal : cellVal <= val;
      default:
        return true;
    }
  };

  return orGroups.some(group =>
    group
      .split('&&')
      .map(c => c.trim())
      .filter(Boolean)
      .every(matchClause)
  );
}

export const CsvTableViewer: React.FC<CsvTableViewerProps> = ({
  text,
  delimiter = 'auto',
  title = 'data',
  maxHeightClass = 'max-h-[65vh]',
}) => {
  const [search, setSearch] = useState('');
  const [queryExpr, setQueryExpr] = useState('');
  const [colFilters, setColFilters] = useState<Record<number, string>>({});
  const [showColFilters, setShowColFilters] = useState(false);
  const [sortCol, setSortCol] = useState<number | null>(null);
  const [sortAsc, setSortAsc] = useState(true);
  const [page, setPage] = useState(1);
  const pageSize = 50;

  const { headers, rows } = useMemo(() => parseCsvMatrix(text, delimiter), [text, delimiter]);

  const filteredRows = useMemo(() => {
    let result = rows;
    if (search.trim()) {
      const s = search.toLowerCase();
      result = result.filter(r => r.some(c => c.toLowerCase().includes(s)));
    }
    if (queryExpr.trim()) {
      result = result.filter(r => evalQueryExpression(queryExpr, headers, r));
    }
    const activeFilters = Object.entries(colFilters).filter(([, v]) => v.trim() !== '');
    if (activeFilters.length > 0) {
      result = result.filter(r =>
        activeFilters.every(([ci, f]) => (r[Number(ci)] ?? '').toLowerCase().includes(f.toLowerCase()))
      );
    }
    if (sortCol !== null && headers[sortCol] !== undefined) {
      result = [...result].sort((a, b) => {
        const va = a[sortCol] ?? '';
        const vb = b[sortCol] ?? '';
        const na = Number(va);
        const nb = Number(vb);
        if (va !== '' && vb !== '' && !Number.isNaN(na) && !Number.isNaN(nb)) {
          return sortAsc ? na - nb : nb - na;
        }
        return sortAsc ? va.localeCompare(vb) : vb.localeCompare(va);
      });
    }
    return result;
  }, [rows, headers, search, queryExpr, colFilters, sortCol, sortAsc]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageRows = filteredRows.slice((safePage - 1) * pageSize, safePage * pageSize);

  const exportCsv = () => {
    const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const out = [headers.map(esc).join(','), ...filteredRows.map(r => headers.map((_, i) => esc(r[i] ?? '')).join(','))].join('\n');
    const blob = new Blob([out], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title.replace(/\.[^.]+$/, '')}-filtered.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (headers.length === 0) {
    return <div className="p-8 text-center text-xs text-gray-400">No tabular data available.</div>;
  }

  return (
    <div className="space-y-3">
      {/* Query & Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 pt-3">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
          <div className="relative flex-1 min-w-[180px] max-w-xs">
            <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={e => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Global search..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg text-xs text-gray-900 dark:text-white"
            />
          </div>

          <div className="relative flex-1 min-w-[220px] max-w-md">
            <input
              type="text"
              value={queryExpr}
              onChange={e => {
                setQueryExpr(e.target.value);
                setPage(1);
              }}
              placeholder='Query: e.g. status = Active && id > 102'
              className="w-full px-3 py-1.5 rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg font-mono text-xs text-gray-900 dark:text-white"
            />
            {queryExpr && (
              <button
                type="button"
                onClick={() => setQueryExpr('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowColFilters(v => !v)}
            className={`inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
              showColFilters
                ? 'bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-500/15 dark:border-emerald-500/30 dark:text-emerald-300'
                : 'border-gray-200 dark:border-dark-border text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-dark-hover'
            }`}
          >
            <Filter className="w-3.5 h-3.5" />
            <span>Column Filters</span>
          </button>
        </div>

        <div className="flex items-center space-x-2 text-xs">
          <span className="font-mono text-gray-500 dark:text-dark-muted">
            {filteredRows.length} / {rows.length} rows
          </span>
          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface text-gray-700 dark:text-gray-200 font-semibold hover:bg-gray-50 dark:hover:bg-dark-hover cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-emerald-500" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Table */}
      <div className={`overflow-x-auto ${maxHeightClass} border-t border-gray-200 dark:border-dark-border`}>
        <table className="w-full text-left border-collapse text-xs">
          <thead className="sticky top-0 bg-gray-100 dark:bg-[#1a1d27] border-b border-gray-200 dark:border-dark-border z-10">
            <tr>
              <th className="py-2 px-3 text-gray-400 font-mono w-12 border-r border-gray-200 dark:border-dark-border">#</th>
              {headers.map((col, ci) => (
                <th
                  key={ci}
                  onClick={() => {
                    if (sortCol === ci) setSortAsc(a => !a);
                    else {
                      setSortCol(ci);
                      setSortAsc(true);
                    }
                  }}
                  className="py-2 px-3 font-bold text-gray-700 dark:text-gray-200 whitespace-nowrap cursor-pointer hover:bg-gray-200/60 dark:hover:bg-white/5 select-none"
                >
                  <span className="inline-flex items-center space-x-1">
                    <span>{col}</span>
                    <ArrowUpDown className={`w-3 h-3 ${sortCol === ci ? 'text-emerald-500' : 'text-gray-400'}`} />
                  </span>
                </th>
              ))}
            </tr>
            {showColFilters && (
              <tr className="bg-gray-50 dark:bg-dark-bg border-b border-gray-200 dark:border-dark-border">
                <th className="py-1.5 px-3 border-r border-gray-200 dark:border-dark-border" />
                {headers.map((_, ci) => (
                  <th key={ci} className="py-1.5 px-2">
                    <input
                      type="text"
                      value={colFilters[ci] || ''}
                      onChange={e => {
                        setColFilters(prev => ({ ...prev, [ci]: e.target.value }));
                        setPage(1);
                      }}
                      placeholder="Filter..."
                      className="w-full min-w-[80px] px-2 py-1 rounded border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface text-[11px] font-normal text-gray-800 dark:text-gray-200"
                    />
                  </th>
                ))}
              </tr>
            )}
          </thead>
          <tbody className="divide-y divide-gray-100 dark:divide-dark-border">
            {pageRows.length === 0 ? (
              <tr>
                <td colSpan={headers.length + 1} className="py-8 text-center text-gray-400">
                  No matching rows.
                </td>
              </tr>
            ) : (
              pageRows.map((row, ri) => (
                <tr key={ri} className="hover:bg-gray-50 dark:hover:bg-white/[0.02]">
                  <td className="py-2 px-3 text-gray-400 font-mono border-r border-gray-200 dark:border-dark-border">
                    {(safePage - 1) * pageSize + ri + 1}
                  </td>
                  {headers.map((_, ci) => (
                    <td key={ci} className="py-2 px-3 text-gray-700 dark:text-gray-300 whitespace-nowrap">
                      {row[ci] ?? ''}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-between px-4 pb-3 text-xs text-gray-500">
          <span>
            Page {safePage} of {totalPages}
          </span>
          <div className="flex items-center space-x-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage(p => Math.max(1, p - 1))}
              className="px-2.5 py-1 rounded border border-gray-200 dark:border-dark-border disabled:opacity-40 cursor-pointer"
            >
              Prev
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage(p => Math.min(totalPages, p + 1))}
              className="px-2.5 py-1 rounded border border-gray-200 dark:border-dark-border disabled:opacity-40 cursor-pointer"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
