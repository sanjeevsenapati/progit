import React, { useMemo, useState } from 'react';
import { Download, Upload } from 'lucide-react';
import { ThemedSelect } from '../components/ToolUI';
import { CsvTableViewer, parseCsvMatrix } from '../../../components/CsvTableViewer';

const SAMPLE_CSV = `id,name,role,email,status,created_at
101,Sanjeev Senapati,Owner,sanjeev@progit.co.in,Active,2026-01-15
102,Alex Chen,Senior SRE,alex@progit.co.in,Active,2026-02-01
103,Sarah Miller,Core Developer,sarah@progit.co.in,Active,2026-02-14
104,DevOps Bot,Service Account,bot@progit.co.in,Active,2026-03-01
105,Guest User,Auditor,guest@external.com,Suspended,2026-03-20
106,Elena Rostova,Security Architect,elena@progit.co.in,Active,2026-04-05
107,Marcus Vance,Frontend Lead,marcus@progit.co.in,Active,2026-04-18
108,CiCd Runner,Automation,runner@internal.net,Active,2026-05-01`;

export const CsvViewerTool: React.FC = () => {
  const [csvText, setCsvText] = useState<string>(SAMPLE_CSV);
  const [delimiter, setDelimiter] = useState<string>('auto');

  const { headers, rows, detectedDelimiter } = useMemo(
    () => parseCsvMatrix(csvText, delimiter),
    [csvText, delimiter]
  );

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => {
      if (typeof ev.target?.result === 'string') {
        setCsvText(ev.target.result);
      }
    };
    reader.readAsText(file);
  };

  const handleExportJson = () => {
    const jsonArr = rows.map(r => {
      const obj: Record<string, string> = {};
      headers.forEach((h, idx) => {
        obj[h] = r[idx] || '';
      });
      return obj;
    });
    const blob = new Blob([JSON.stringify(jsonArr, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `csv-export-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {/* Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-700 dark:text-dark-text hover:bg-gray-50 cursor-pointer font-semibold">
            <Upload className="w-3.5 h-3.5 text-emerald-500" />
            <span>Upload CSV</span>
            <input type="file" accept=".csv,.tsv,.txt" onChange={handleFileUpload} className="hidden" />
          </label>

          <div className="w-36">
            <ThemedSelect
              value={delimiter}
              onChange={setDelimiter}
              options={[
                { value: 'auto', label: `Auto (${detectedDelimiter})` },
                { value: ',', label: 'Comma (,)' },
                { value: ';', label: 'Semicolon (;)' },
                { value: '\t', label: 'Tab (\\t)' },
                { value: '|', label: 'Pipe (|)' },
              ]}
            />
          </div>

          <button
            type="button"
            onClick={handleExportJson}
            disabled={rows.length === 0}
            className="inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg text-gray-700 dark:text-dark-text hover:bg-gray-50 text-xs font-semibold disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5 text-sky-500" />
            <span>Export JSON</span>
          </button>
        </div>
      </div>

      {/* Raw CSV Input */}
      <details className="rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface overflow-hidden">
        <summary className="px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-gray-600 dark:text-dark-muted cursor-pointer hover:bg-gray-50 dark:hover:bg-dark-bg/50 select-none">
          Raw CSV Input ({rows.length} rows, {headers.length} columns)
        </summary>
        <div className="p-3 border-t border-gray-200 dark:border-dark-border">
          <textarea
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            rows={6}
            placeholder="Paste CSV/TSV data here..."
            className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-gray-900 dark:text-dark-text focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
          />
        </div>
      </details>

      {/* Queryable Interactive CSV Table */}
      <CsvTableViewer text={csvText} delimiter={delimiter} title="toolbox" />
    </div>
  );
};

export default CsvViewerTool;
