import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api, FormDesign, FormField, FormTheme, ProGitForm } from '../lib/api';
import { useAuth, useTheme } from '../lib/theme';
import { usePlatformFeatures } from '../lib/useFeatures';
import { ThemedSelect } from '../components/ThemedSelect';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Ban,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Clock,
  Layers,
  ListChecks,
  Loader2,
  Lock,
  Moon,
  RotateCcw,
  Send,
  Sparkles,
  Sun,
} from 'lucide-react';

export interface FormThemeSpec {
  id: FormTheme;
  name: string;
  tagline: string;
  swatchPrimary: string;
  swatchSecondary: string;
  canvasBg: string;
  orbTop: string;
  orbBottom: string;
  progressBar: string;
  accentText: string;
  accentBadge: string;
  primaryButton: string;
  optionSelected: string;
  keycapActive: string;
  focusBorder: string;
}

export const FORM_THEMES: Record<FormTheme, FormThemeSpec> = {
  emerald: {
    id: 'emerald',
    name: 'ProGit Emerald',
    tagline: 'Crisp emerald & slate',
    swatchPrimary: '#10b981',
    swatchSecondary: '#14b8a6',
    canvasBg: 'bg-[#f6fbf9] dark:bg-[#090d12]',
    orbTop: 'bg-emerald-400/20 dark:bg-emerald-500/12',
    orbBottom: 'bg-teal-400/20 dark:bg-teal-500/10',
    progressBar: 'from-emerald-500 via-teal-400 to-emerald-600',
    accentText: 'text-emerald-600 dark:text-emerald-400',
    accentBadge: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
    primaryButton:
      'bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-600/25 focus:ring-emerald-500',
    optionSelected:
      'border-emerald-500 bg-emerald-50/90 dark:bg-emerald-500/15 shadow-sm shadow-emerald-500/10',
    keycapActive: 'bg-emerald-600 text-white border-emerald-600',
    focusBorder: 'focus:border-emerald-500 focus:ring-emerald-500/25',
  },
  ocean: {
    id: 'ocean',
    name: 'Ocean Indigo',
    tagline: 'Modern SaaS sky blue',
    swatchPrimary: '#0ea5e9',
    swatchSecondary: '#6366f1',
    canvasBg: 'bg-[#f4f8ff] dark:bg-[#070c18]',
    orbTop: 'bg-sky-400/25 dark:bg-sky-500/15',
    orbBottom: 'bg-indigo-400/20 dark:bg-indigo-500/12',
    progressBar: 'from-sky-500 via-blue-500 to-indigo-500',
    accentText: 'text-sky-600 dark:text-sky-400',
    accentBadge: 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/25',
    primaryButton: 'bg-sky-600 hover:bg-sky-500 text-white shadow-lg shadow-sky-600/25 focus:ring-sky-500',
    optionSelected: 'border-sky-500 bg-sky-50/90 dark:bg-sky-500/15 shadow-sm shadow-sky-500/10',
    keycapActive: 'bg-sky-600 text-white border-sky-600',
    focusBorder: 'focus:border-sky-500 focus:ring-sky-500/25',
  },
  midnight: {
    id: 'midnight',
    name: 'Midnight Violet',
    tagline: 'Rich studio violet',
    swatchPrimary: '#8b5cf6',
    swatchSecondary: '#ec4899',
    canvasBg: 'bg-[#faf7ff] dark:bg-[#0b0915]',
    orbTop: 'bg-violet-400/25 dark:bg-violet-500/16',
    orbBottom: 'bg-fuchsia-400/15 dark:bg-fuchsia-500/10',
    progressBar: 'from-violet-500 via-purple-500 to-fuchsia-500',
    accentText: 'text-violet-600 dark:text-violet-400',
    accentBadge: 'bg-violet-500/10 text-violet-700 dark:text-violet-300 border-violet-500/25',
    primaryButton:
      'bg-violet-600 hover:bg-violet-500 text-white shadow-lg shadow-violet-600/25 focus:ring-violet-500',
    optionSelected:
      'border-violet-500 bg-violet-50/90 dark:bg-violet-500/15 shadow-sm shadow-violet-500/10',
    keycapActive: 'bg-violet-600 text-white border-violet-600',
    focusBorder: 'focus:border-violet-500 focus:ring-violet-500/25',
  },
  sunset: {
    id: 'sunset',
    name: 'Warm Sunset',
    tagline: 'Warm coral & amber',
    swatchPrimary: '#f97316',
    swatchSecondary: '#fb7185',
    canvasBg: 'bg-[#fff9f5] dark:bg-[#120b0a]',
    orbTop: 'bg-orange-400/22 dark:bg-orange-500/14',
    orbBottom: 'bg-rose-400/18 dark:bg-rose-500/10',
    progressBar: 'from-orange-500 via-amber-500 to-rose-500',
    accentText: 'text-orange-600 dark:text-orange-400',
    accentBadge: 'bg-orange-500/10 text-orange-700 dark:text-orange-300 border-orange-500/25',
    primaryButton:
      'bg-orange-600 hover:bg-orange-500 text-white shadow-lg shadow-orange-600/25 focus:ring-orange-500',
    optionSelected:
      'border-orange-500 bg-orange-50/90 dark:bg-orange-500/15 shadow-sm shadow-orange-500/10',
    keycapActive: 'bg-orange-600 text-white border-orange-600',
    focusBorder: 'focus:border-orange-500 focus:ring-orange-500/25',
  },
  minimal: {
    id: 'minimal',
    name: 'Minimal Paper',
    tagline: 'Sharp monochrome',
    swatchPrimary: '#18181b',
    swatchSecondary: '#71717a',
    canvasBg: 'bg-white dark:bg-[#0a0a0c]',
    orbTop: 'bg-zinc-300/30 dark:bg-zinc-700/15',
    orbBottom: 'bg-zinc-200/40 dark:bg-zinc-800/20',
    progressBar: 'from-zinc-900 via-zinc-600 to-zinc-800 dark:from-white dark:via-zinc-300 dark:to-zinc-400',
    accentText: 'text-zinc-900 dark:text-zinc-100',
    accentBadge:
      'bg-zinc-100 dark:bg-zinc-800/80 text-zinc-800 dark:text-zinc-200 border-zinc-300 dark:border-zinc-700',
    primaryButton:
      'bg-zinc-900 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-200 text-white dark:text-zinc-950 shadow-lg shadow-zinc-950/15 focus:ring-zinc-500',
    optionSelected:
      'border-zinc-900 dark:border-white bg-zinc-100/90 dark:bg-white/10 shadow-sm',
    keycapActive: 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 border-zinc-900 dark:border-white',
    focusBorder: 'focus:border-zinc-900 dark:focus:border-white focus:ring-zinc-500/20',
  },
};

export function resolveFormDesign(design?: FormDesign): FormDesign {
  const themeId = design?.theme && FORM_THEMES[design.theme] ? design.theme : 'emerald';
  return {
    layout: design?.layout === 'classic' ? 'classic' : 'conversational',
    theme: themeId,
    welcome_screen: design?.welcome_screen !== false,
    cta_text: design?.cta_text || '',
  };
}

function keycapLetter(index: number): string {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  return letters[index % letters.length] || String(index + 1);
}

function isFieldAnswered(field: FormField, val: any): boolean {
  if (val === undefined || val === null) return false;
  if (field.type === 'boolean') return typeof val === 'boolean';
  if (field.type === 'checkbox') return Array.isArray(val) && val.length > 0;
  if (typeof val === 'number') return !Number.isNaN(val);
  return String(val).trim().length > 0;
}

function validateSingleField(field: FormField, val: any): string {
  const empty =
    val === undefined ||
    val === null ||
    (typeof val === 'string' && val.trim() === '') ||
    (field.type === 'checkbox' && (!Array.isArray(val) || val.length === 0));

  if (field.type === 'boolean') {
    if (field.required && val !== true) {
      return `Please select Yes for "${field.label}".`;
    }
    return '';
  }

  if (empty) {
    return field.required ? `Please provide an answer for "${field.label}".` : '';
  }

  if (field.type === 'email') {
    const s = String(val).trim();
    if (!s.includes('@') || !s.includes('.')) {
      return 'Please enter a valid email address (e.g. alex@company.com).';
    }
  }

  if (field.type === 'number') {
    const num = Number(val);
    if (Number.isNaN(num)) {
      return 'Please enter a valid number.';
    }
  }

  return '';
}

interface ModernFieldInputProps {
  field: FormField;
  value: any;
  onChange: (value: any) => void;
  theme: FormThemeSpec;
  disabled?: boolean;
  conversational?: boolean;
  autoFocus?: boolean;
  onAdvanceRequest?: () => void;
}

const ModernFieldInput: React.FC<ModernFieldInputProps> = ({
  field,
  value,
  onChange,
  theme,
  disabled = false,
  conversational = false,
  autoFocus = false,
  onAdvanceRequest,
}) => {
  const inputRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (autoFocus && inputRef.current && (field.type === 'text' || field.type === 'email' || field.type === 'number' || field.type === 'date' || field.type === 'textarea')) {
      const timer = window.setTimeout(() => {
        inputRef.current?.focus();
      }, 60);
      return () => window.clearTimeout(timer);
    }
  }, [autoFocus, field.id, field.type]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey && onAdvanceRequest && field.type !== 'textarea') {
      e.preventDefault();
      onAdvanceRequest();
    } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && onAdvanceRequest && field.type === 'textarea') {
      e.preventDefault();
      onAdvanceRequest();
    }
  };

  if (field.type === 'text' || field.type === 'email') {
    return (
      <input
        ref={inputRef as React.RefObject<HTMLInputElement>}
        type={field.type}
        disabled={disabled}
        value={typeof value === 'string' ? value : ''}
        onChange={e => onChange(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder={field.placeholder || (field.type === 'email' ? 'name@company.com' : 'Type your answer here...')}
        className={
          conversational
            ? `w-full px-1 py-3 bg-transparent border-0 border-b-2 border-gray-300/80 dark:border-white/20 text-xl sm:text-2xl font-medium text-gray-900 dark:text-white placeholder:text-gray-400/70 dark:placeholder:text-white/25 focus:outline-none ${theme.focusBorder} transition-colors`
            : `w-full px-4 py-3 rounded-xl border border-gray-200 dark:border-white/12 bg-gray-50/60 dark:bg-white/[0.03] text-sm sm:text-base text-gray-900 dark:text-white placeholder:text-gray-400 dark:placeholder:text-white/30 focus:outline-none focus:ring-2 ${theme.focusBorder} transition-all`
        }
      />
    );
  }

  if (field.type === 'number') {
    return (
      <input
        ref={inputRef as React.RefObject<HTMLInputElement>}
        type="number"
        step="any"
        disabled={disabled}
        value={value === undefined || value === null ? '' : String(value)}
        onChange={e => onChange(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder={field.placeholder || '0'}
        className={
          conversational
            ? `w-full sm:w-64 px-1 py-3 bg-transparent border-0 border-b-2 border-gray-300/80 dark:border-white/20 text-2xl sm:text-3xl font-mono font-semibold text-gray-900 dark:text-white placeholder:text-gray-400/70 dark:placeholder:text-white/25 focus:outline-none ${theme.focusBorder} transition-colors`
            : `w-full sm:w-56 px-4 py-3 rounded-xl border border-gray-200 dark:border-white/12 bg-gray-50/60 dark:bg-white/[0.03] text-sm sm:text-base font-mono text-gray-900 dark:text-white focus:outline-none focus:ring-2 ${theme.focusBorder} transition-all`
        }
      />
    );
  }

  if (field.type === 'date') {
    return (
      <input
        ref={inputRef as React.RefObject<HTMLInputElement>}
        type="date"
        disabled={disabled}
        value={typeof value === 'string' ? value : ''}
        onChange={e => onChange(e.target.value)}
        onKeyDown={handleKeyDown}
        className={
          conversational
            ? `w-full sm:w-72 px-4 py-3.5 rounded-2xl border border-gray-200/90 dark:border-white/15 bg-white/80 dark:bg-white/[0.04] text-lg font-medium text-gray-900 dark:text-white focus:outline-none focus:ring-2 ${theme.focusBorder} transition-all`
            : `w-full sm:w-64 px-4 py-3 rounded-xl border border-gray-200 dark:border-white/12 bg-gray-50/60 dark:bg-white/[0.03] text-sm sm:text-base text-gray-900 dark:text-white focus:outline-none focus:ring-2 ${theme.focusBorder} transition-all`
        }
      />
    );
  }

  if (field.type === 'textarea') {
    return (
      <div className="space-y-1.5">
        <textarea
          ref={inputRef as React.RefObject<HTMLTextAreaElement>}
          rows={conversational ? 4 : 3}
          disabled={disabled}
          value={typeof value === 'string' ? value : ''}
          onChange={e => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={field.placeholder || 'Share your detailed response...'}
          className={`w-full px-4 py-3.5 rounded-2xl border border-gray-200/90 dark:border-white/15 bg-white/80 dark:bg-white/[0.04] text-gray-900 dark:text-white placeholder:text-gray-400 dark:placeholder:text-white/30 focus:outline-none focus:ring-2 ${theme.focusBorder} transition-all ${
            conversational ? 'text-base sm:text-lg leading-relaxed' : 'text-sm leading-relaxed'
          }`}
        />
        {conversational && (
          <p className="text-[11px] text-gray-400 dark:text-white/40">
            Shift + Enter for a new line · Ctrl/Cmd + Enter to continue
          </p>
        )}
      </div>
    );
  }

  if (field.type === 'select') {
    return (
      <ThemedSelect
        disabled={disabled}
        value={typeof value === 'string' ? value : ''}
        onChange={v => onChange(v)}
        ariaLabel={field.label}
        placeholder="Choose an option..."
        buttonClassName={`w-full ${
          conversational ? 'py-3.5 px-4 text-base rounded-2xl' : 'py-3 px-4 text-sm rounded-xl'
        } font-medium bg-white/90 dark:bg-white/[0.04] border-gray-200 dark:border-white/15`}
        options={[
          { value: '', label: 'Choose an option...' },
          ...(field.options || []).map(o => ({ value: o, label: o })),
        ]}
      />
    );
  }

  if (field.type === 'radio') {
    const opts = field.options || [];
    return (
      <div className={`grid gap-2.5 ${opts.length <= 4 && conversational ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'}`}>
        {opts.map((opt, idx) => {
          const selected = value === opt;
          const letter = keycapLetter(idx);
          return (
            <label
              key={opt}
              className={`group flex items-center justify-between gap-3 px-4 py-3.5 rounded-2xl border transition-all duration-150 cursor-pointer select-none ${
                selected
                  ? `${theme.optionSelected} text-gray-900 dark:text-white`
                  : 'border-gray-200/90 dark:border-white/12 bg-white/75 dark:bg-white/[0.03] hover:bg-white dark:hover:bg-white/[0.07] hover:border-gray-300 dark:hover:border-white/25 text-gray-700 dark:text-gray-200'
              }`}
            >
              <input
                type="radio"
                disabled={disabled}
                name={`field_${field.id}`}
                checked={selected}
                onChange={() => onChange(opt)}
                className="sr-only"
              />
              <div className="flex items-center space-x-3 min-w-0">
                <span
                  className={`w-7 h-7 rounded-lg border text-xs font-mono font-bold flex items-center justify-center shrink-0 transition-colors ${
                    selected
                      ? theme.keycapActive
                      : 'border-gray-300 dark:border-white/20 bg-gray-100/80 dark:bg-white/[0.06] text-gray-500 dark:text-white/60 group-hover:border-gray-400'
                  }`}
                >
                  {letter}
                </span>
                <span className={`${conversational ? 'text-base' : 'text-sm'} font-semibold truncate`}>{opt}</span>
              </div>
              <span
                className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 transition-all ${
                  selected
                    ? `${theme.keycapActive} scale-105`
                    : 'border-gray-300 dark:border-white/25 opacity-40 group-hover:opacity-80'
                }`}
              >
                {selected && <Check className="w-3 h-3 stroke-[3]" />}
              </span>
            </label>
          );
        })}
      </div>
    );
  }

  if (field.type === 'checkbox') {
    const opts = field.options || [];
    const arr: string[] = Array.isArray(value) ? value : [];
    return (
      <div className={`grid gap-2.5 ${opts.length <= 4 && conversational ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'}`}>
        {opts.map((opt, idx) => {
          const checked = arr.includes(opt);
          const letter = keycapLetter(idx);
          return (
            <label
              key={opt}
              className={`group flex items-center justify-between gap-3 px-4 py-3.5 rounded-2xl border transition-all duration-150 cursor-pointer select-none ${
                checked
                  ? `${theme.optionSelected} text-gray-900 dark:text-white`
                  : 'border-gray-200/90 dark:border-white/12 bg-white/75 dark:bg-white/[0.03] hover:bg-white dark:hover:bg-white/[0.07] hover:border-gray-300 dark:hover:border-white/25 text-gray-700 dark:text-gray-200'
              }`}
            >
              <input
                type="checkbox"
                disabled={disabled}
                checked={checked}
                onChange={e => {
                  const next = e.target.checked ? [...arr, opt] : arr.filter(x => x !== opt);
                  onChange(next);
                }}
                className="sr-only"
              />
              <div className="flex items-center space-x-3 min-w-0">
                <span
                  className={`w-7 h-7 rounded-lg border text-xs font-mono font-bold flex items-center justify-center shrink-0 transition-colors ${
                    checked
                      ? theme.keycapActive
                      : 'border-gray-300 dark:border-white/20 bg-gray-100/80 dark:bg-white/[0.06] text-gray-500 dark:text-white/60 group-hover:border-gray-400'
                  }`}
                >
                  {letter}
                </span>
                <span className={`${conversational ? 'text-base' : 'text-sm'} font-semibold truncate`}>{opt}</span>
              </div>
              <span
                className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-all ${
                  checked
                    ? `${theme.keycapActive}`
                    : 'border-gray-300 dark:border-white/25 opacity-40 group-hover:opacity-80'
                }`}
              >
                {checked && <Check className="w-3 h-3 stroke-[3]" />}
              </span>
            </label>
          );
        })}
      </div>
    );
  }

  // Boolean: sleek Yes / No pill buttons (just like Typeform / Youform)
  return (
    <div className="grid grid-cols-2 gap-3 max-w-sm">
      {[
        { val: true, label: 'Yes', keycap: 'Y' },
        { val: false, label: 'No', keycap: 'N' },
      ].map(item => {
        const active = value === item.val;
        return (
          <button
            key={item.keycap}
            type="button"
            disabled={disabled}
            onClick={() => onChange(item.val)}
            className={`group flex items-center justify-between px-4 py-3.5 rounded-2xl border transition-all duration-150 cursor-pointer ${
              active
                ? `${theme.optionSelected} text-gray-900 dark:text-white`
                : 'border-gray-200/90 dark:border-white/12 bg-white/75 dark:bg-white/[0.03] hover:bg-white dark:hover:bg-white/[0.07] text-gray-700 dark:text-gray-200'
            }`}
          >
            <div className="flex items-center space-x-3">
              <span
                className={`w-7 h-7 rounded-lg border text-xs font-mono font-bold flex items-center justify-center transition-colors ${
                  active
                    ? theme.keycapActive
                    : 'border-gray-300 dark:border-white/20 bg-gray-100/80 dark:bg-white/[0.06] text-gray-500 dark:text-white/60'
                }`}
              >
                {item.keycap}
              </span>
              <span className="text-sm sm:text-base font-bold">{item.label}</span>
            </div>
            {active && <Check className={`w-4 h-4 ${theme.accentText}`} />}
          </button>
        );
      })}
    </div>
  );
};

interface FormFieldRendererProps {
  fields: FormField[];
  answers: Record<string, any>;
  onChange: (fieldId: string, value: any) => void;
  disabled?: boolean;
  design?: FormDesign;
}

/** Modern flat classic renderer preserved as a reusable export. */
export const FormFieldsRenderer: React.FC<FormFieldRendererProps> = ({
  fields,
  answers,
  onChange,
  disabled = false,
  design,
}) => {
  const resolved = resolveFormDesign(design);
  const theme = FORM_THEMES[resolved.theme];

  return (
    <div className="rounded-2xl border border-gray-200 dark:border-white/10 bg-white dark:bg-[#10151c] divide-y divide-gray-200/80 dark:divide-white/10 overflow-hidden">
      {fields.map((field, idx) => (
        <div
          key={field.id}
          className="p-4 sm:p-6 space-y-3"
        >
          <div className="flex items-start gap-3">
            <span
              className={`inline-flex items-center justify-center px-2 py-0.5 rounded-md border text-[11px] font-mono font-bold mt-0.5 shrink-0 ${theme.accentBadge}`}
            >
              {String(idx + 1).padStart(2, '0')}
            </span>
            <div className="space-y-1 flex-1 min-w-0">
              <label className="block text-base font-bold text-gray-900 dark:text-white leading-snug">
                {field.label}
                {field.required && <span className="text-rose-500 ml-1">*</span>}
              </label>
              {field.help_text && (
                <p className="text-xs text-gray-500 dark:text-gray-400">{field.help_text}</p>
              )}
            </div>
          </div>
          <div className="pt-0.5">
            <ModernFieldInput
              field={field}
              value={answers[field.id]}
              onChange={v => onChange(field.id, v)}
              theme={theme}
              disabled={disabled}
            />
          </div>
        </div>
      ))}
    </div>
  );
};

export interface ModernFormExperienceProps {
  form: ProGitForm;
  answers: Record<string, any>;
  onChange: (fieldId: string, value: any) => void;
  onSubmit: () => Promise<void> | void;
  submitting?: boolean;
  submittedMsg?: string;
  onReset?: () => void;
  error?: string;
  isPreview?: boolean;
  canManage?: boolean;
  user?: { username: string } | null;
  alreadySubmitted?: boolean;
}

/** Youform-inspired modern conversational + classic form runner shared between public links and builder live preview. */
export const ModernFormExperience: React.FC<ModernFormExperienceProps> = ({
  form,
  answers,
  onChange,
  onSubmit,
  submitting = false,
  submittedMsg = '',
  onReset,
  error = '',
  isPreview = false,
  canManage = false,
  user = null,
  alreadySubmitted = false,
}) => {
  const { theme: colorMode, toggleTheme } = useTheme();
  const design = resolveFormDesign(form.design);
  const theme = FORM_THEMES[design.theme];
  const fields = form.fields || [];

  const [viewMode, setViewMode] = useState<'conversational' | 'classic'>(design.layout);
  const [stepIndex, setStepIndex] = useState<number>(design.welcome_screen && fields.length > 0 ? -1 : 0);
  const [stepError, setStepError] = useState('');

  // Reset step state if form schema/layout changes
  useEffect(() => {
    setViewMode(design.layout);
    setStepIndex(design.welcome_screen && fields.length > 0 ? -1 : 0);
    setStepError('');
  }, [form.slug, design.layout, design.welcome_screen, fields.length]);

  const answeredCount = useMemo(
    () => fields.filter(f => isFieldAnswered(f, answers[f.id])).length,
    [fields, answers]
  );

  const conversationalProgress = useMemo(() => {
    if (fields.length === 0) return 100;
    if (submittedMsg) return 100;
    if (stepIndex < 0) return 0;
    return Math.round(((stepIndex + 1) / fields.length) * 100);
  }, [fields.length, stepIndex, submittedMsg]);

  const classicProgress = useMemo(() => {
    if (fields.length === 0) return 100;
    return Math.round((answeredCount / fields.length) * 100);
  }, [answeredCount, fields.length]);

  const activeField = stepIndex >= 0 && stepIndex < fields.length ? fields[stepIndex] : null;
  const estMinutes = Math.max(1, Math.ceil(fields.length * 0.25));

  const goToNextStep = async () => {
    setStepError('');
    if (stepIndex < 0) {
      setStepIndex(0);
      return;
    }
    if (!activeField) return;
    const msg = validateSingleField(activeField, answers[activeField.id]);
    if (msg) {
      setStepError(msg);
      return;
    }
    if (stepIndex < fields.length - 1) {
      setStepIndex(prev => prev + 1);
    } else {
      await onSubmit();
    }
  };

  const goToPrevStep = () => {
    setStepError('');
    if (stepIndex > 0) {
      setStepIndex(prev => prev - 1);
    } else if (stepIndex === 0 && design.welcome_screen) {
      setStepIndex(-1);
    }
  };

  // Keyboard shortcuts in Conversational mode (Enter to start/advance; A-Z or Y/N for option cards)
  useEffect(() => {
    if (viewMode !== 'conversational' || submittedMsg || !form.is_open || (form.require_auth && !user && !isPreview) || alreadySubmitted) {
      return;
    }
    const handleKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase() || '';
      const isTyping = tag === 'input' || tag === 'textarea' || tag === 'select';

      if (e.key === 'Enter' && !isTyping) {
        e.preventDefault();
        goToNextStep();
        return;
      }

      if (!isTyping && activeField) {
        const key = e.key.toUpperCase();
        if (activeField.type === 'boolean') {
          if (key === 'Y') {
            e.preventDefault();
            onChange(activeField.id, true);
            setStepError('');
          } else if (key === 'N') {
            e.preventDefault();
            onChange(activeField.id, false);
            setStepError('');
          }
        } else if ((activeField.type === 'radio' || activeField.type === 'checkbox') && activeField.options?.length) {
          const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
          const idx = letters.indexOf(key);
          if (idx >= 0 && idx < activeField.options.length) {
            e.preventDefault();
            const chosen = activeField.options[idx];
            if (activeField.type === 'radio') {
              onChange(activeField.id, chosen);
            } else {
              const cur: string[] = Array.isArray(answers[activeField.id]) ? answers[activeField.id] : [];
              const next = cur.includes(chosen) ? cur.filter(x => x !== chosen) : [...cur, chosen];
              onChange(activeField.id, next);
            }
            setStepError('');
          }
        }
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  });

  const handleClassicSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSubmit();
  };

  const progressPct = viewMode === 'conversational' ? conversationalProgress : classicProgress;

  return (
    <div
      className={`relative flex flex-col overflow-x-hidden transition-colors duration-300 ${theme.canvasBg} ${
        isPreview ? 'min-h-[600px] rounded-2xl border border-gray-200 dark:border-dark-border shadow-xl' : 'min-h-[100dvh]'
      }`}
    >
      <style>{`
        @keyframes yfSlideUp {
          from { opacity: 0; transform: translateY(14px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .yf-animate-in {
          animation: yfSlideUp 0.28s cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
      `}</style>

      {/* Ambient decorative background orbs */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden z-0">
        <div className={`absolute -top-32 -right-24 w-[480px] h-[480px] rounded-full blur-[110px] ${theme.orbTop}`} />
        <div className={`absolute -bottom-32 -left-24 w-[420px] h-[420px] rounded-full blur-[110px] ${theme.orbBottom}`} />
      </div>

      {/* Slim Top Progress Bar */}
      <div className="relative z-20 w-full h-1.5 bg-gray-200/70 dark:bg-white/10">
        <div
          className={`h-full bg-gradient-to-r ${theme.progressBar} transition-all duration-500 ease-out`}
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {/* Minimal Youform-style Top Header Bar */}
      <header className="relative z-20 flex items-center justify-between gap-3 px-4 sm:px-8 py-3.5 border-b border-gray-200/50 dark:border-white/[0.07] bg-white/55 dark:bg-black/20 backdrop-blur-md">
        <div className="flex items-center space-x-2.5 min-w-0">
          {!isPreview && (
            <a
              href={user ? '/forms' : '/'}
              className="w-8 h-8 rounded-xl bg-white dark:bg-white/10 border border-gray-200/80 dark:border-white/15 flex items-center justify-center text-gray-700 dark:text-gray-200 hover:scale-105 transition-transform shrink-0 shadow-2xs"
              title={user ? 'Back to ProGit Forms' : 'ProGit Home'}
            >
              <ClipboardList className={`w-4 h-4 ${theme.accentText}`} />
            </a>
          )}
          <div className="min-w-0">
            <div className="flex items-center space-x-1.5 text-xs font-bold text-gray-900 dark:text-white truncate">
              <span className="truncate">{form.title}</span>
              {isPreview && (
                <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${theme.accentBadge}`}>
                  PREVIEW
                </span>
              )}
            </div>
            <div className="text-[11px] text-gray-500 dark:text-gray-400 truncate">
              @{form.owner_name} · {fields.length} {fields.length === 1 ? 'question' : 'questions'}
            </div>
          </div>
        </div>

        <div className="flex items-center space-x-2 shrink-0">
          {/* Mode Switcher Pill (only shown in Designer Live Preview, never on shared public URLs) */}
          {isPreview && (
            <div className="inline-flex items-center p-0.5 rounded-xl bg-gray-200/70 dark:bg-white/10 border border-gray-200/80 dark:border-white/10 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => {
                  setViewMode('conversational');
                  if (stepIndex < 0 && !design.welcome_screen) setStepIndex(0);
                }}
                aria-label="One-by-one mode"
                title="One-by-one conversational mode"
                className={`inline-flex items-center space-x-1 px-2 sm:px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                  viewMode === 'conversational'
                    ? 'bg-white dark:bg-zinc-900 text-gray-900 dark:text-white shadow-xs'
                    : 'text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white'
                }`}
              >
                <Layers className="w-3 h-3" />
                <span className="hidden sm:inline">One-by-one</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('classic')}
                aria-label="All fields mode"
                title="All fields editorial mode"
                className={`inline-flex items-center space-x-1 px-2 sm:px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                  viewMode === 'classic'
                    ? 'bg-white dark:bg-zinc-900 text-gray-900 dark:text-white shadow-xs'
                    : 'text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white'
                }`}
              >
                <ListChecks className="w-3 h-3" />
                <span className="hidden sm:inline">All fields</span>
              </button>
            </div>
          )}

          {canManage && !isPreview && (
            <a
              href={`/forms/${form.owner_name}/${form.slug}/responses`}
              className={`inline-flex items-center space-x-1 px-3 py-1.5 rounded-xl border text-xs font-bold transition-colors ${theme.accentBadge}`}
            >
              <span>Responses ({form.num_submissions})</span>
            </a>
          )}

          {!isPreview && (
            <button
              type="button"
              onClick={toggleTheme}
              className="p-2 rounded-xl border border-gray-200/80 dark:border-white/15 bg-white/70 dark:bg-white/[0.06] text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white cursor-pointer"
              aria-label="Toggle color mode"
              title="Toggle light/dark appearance"
            >
              {colorMode === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
          )}
        </div>
      </header>

      {/* Main Content Stage */}
      <div className="relative z-10 flex-1 flex flex-col justify-center px-4 sm:px-8 py-8 sm:py-12">
        <div className="w-full max-w-2xl mx-auto min-w-0">
          {/* Confirmation State */}
          {submittedMsg ? (
            <div className="yf-animate-in p-8 sm:p-12 rounded-3xl border border-gray-200/80 dark:border-white/12 bg-white/85 dark:bg-white/[0.04] backdrop-blur-xl shadow-2xl text-center space-y-5">
              <div className={`w-16 h-16 rounded-2xl border mx-auto flex items-center justify-center ${theme.accentBadge}`}>
                <CheckCircle2 className={`w-9 h-9 ${theme.accentText}`} />
              </div>
              <div className="space-y-2">
                <span className={`inline-flex items-center space-x-1 text-[11px] font-bold uppercase tracking-wider ${theme.accentText}`}>
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Submitted</span>
                </span>
                <h2 className="text-2xl sm:text-3xl font-extrabold text-gray-900 dark:text-white tracking-tight">
                  All set — thank you!
                </h2>
                <p className="text-sm sm:text-base text-gray-600 dark:text-gray-300 max-w-md mx-auto leading-relaxed">
                  {submittedMsg}
                </p>
              </div>
              {!(form.require_auth && form.one_per_user) && form.is_open && onReset && (
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      onReset();
                      setStepIndex(design.welcome_screen && fields.length > 0 ? -1 : 0);
                      setStepError('');
                    }}
                    className="inline-flex items-center space-x-2 px-5 py-2.5 rounded-xl border border-gray-300 dark:border-white/20 bg-white dark:bg-white/5 text-xs font-bold text-gray-800 dark:text-white hover:bg-gray-50 dark:hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Submit another response</span>
                  </button>
                </div>
              )}
            </div>
          ) : !form.is_open ? (
            <div className="yf-animate-in p-8 sm:p-10 rounded-3xl border border-amber-200/80 dark:border-amber-500/30 bg-white/85 dark:bg-amber-950/20 backdrop-blur-xl text-center space-y-3 shadow-xl">
              <Ban className="w-10 h-10 text-amber-500 mx-auto" />
              <h2 className="text-xl font-bold text-gray-900 dark:text-white">Form Closed</h2>
              <p className="text-sm text-gray-600 dark:text-gray-300">
                This form is currently closed and no longer accepting new responses.
              </p>
            </div>
          ) : form.require_auth && !user && !isPreview ? (
            <div className="yf-animate-in p-8 sm:p-10 rounded-3xl border border-gray-200/80 dark:border-white/12 bg-white/85 dark:bg-white/[0.04] backdrop-blur-xl text-center space-y-4 shadow-xl">
              <Lock className={`w-10 h-10 mx-auto ${theme.accentText}`} />
              <h2 className="text-xl font-bold text-gray-900 dark:text-white">Sign in required</h2>
              <p className="text-sm text-gray-600 dark:text-gray-300 max-w-md mx-auto">
                Sign in with your ProGit account to complete <strong>{form.title}</strong>.
              </p>
              <a
                href="/login"
                className={`inline-flex items-center space-x-2 px-6 py-3 rounded-xl text-sm font-bold transition-all ${theme.primaryButton}`}
              >
                <span>Sign in to Continue</span>
                <ArrowRight className="w-4 h-4" />
              </a>
            </div>
          ) : alreadySubmitted && !isPreview ? (
            <div className="yf-animate-in p-8 sm:p-10 rounded-3xl border border-gray-200/80 dark:border-white/12 bg-white/85 dark:bg-white/[0.04] backdrop-blur-xl text-center space-y-3 shadow-xl">
              <CheckCircle2 className={`w-11 h-11 mx-auto ${theme.accentText}`} />
              <h2 className="text-xl font-bold text-gray-900 dark:text-white">Response Already Received</h2>
              <p className="text-sm text-gray-600 dark:text-gray-300">
                This form allows one response per signed-in user (@{user?.username}).
              </p>
            </div>
          ) : viewMode === 'conversational' ? (
            /* ==================== YOUFORM CONVERSATIONAL STAGE ==================== */
            stepIndex < 0 ? (
              /* Welcome Screen */
              <div key="welcome" className="yf-animate-in space-y-6 py-4">
                <div className="inline-flex items-center space-x-2 px-3 py-1 rounded-full border text-xs font-semibold backdrop-blur-sm bg-white/60 dark:bg-white/[0.05] border-gray-200/80 dark:border-white/15 text-gray-700 dark:text-gray-300">
                  <Sparkles className={`w-3.5 h-3.5 ${theme.accentText}`} />
                  <span>@{form.owner_name}</span>
                  <span>·</span>
                  <span>{fields.length} {fields.length === 1 ? 'question' : 'questions'}</span>
                </div>

                <div className="space-y-4">
                  <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-gray-900 dark:text-white leading-[1.12]">
                    {form.title}
                  </h1>
                  {form.description && (
                    <p className="text-base sm:text-lg text-gray-600 dark:text-gray-300 whitespace-pre-line leading-relaxed max-w-xl">
                      {form.description}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-4 pt-2">
                  <button
                    type="button"
                    onClick={() => setStepIndex(0)}
                    className={`inline-flex items-center space-x-2.5 px-7 py-3.5 rounded-2xl text-base font-bold transition-all active:scale-[0.98] cursor-pointer focus:outline-none focus:ring-2 ${theme.primaryButton}`}
                  >
                    <span>{design.cta_text || 'Start'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>

                  <div className="flex items-center space-x-3 text-xs text-gray-500 dark:text-gray-400 font-medium">
                    <span className="inline-flex items-center space-x-1.5">
                      <span>press</span>
                      <kbd className="px-1.5 py-0.5 rounded border border-gray-300 dark:border-white/20 bg-white/70 dark:bg-white/10 font-mono text-[10px] font-bold">
                        Enter ↵
                      </kbd>
                    </span>
                    <span className="inline-flex items-center space-x-1">
                      <Clock className="w-3.5 h-3.5" />
                      <span>Takes ~{estMinutes} min</span>
                    </span>
                  </div>
                </div>
              </div>
            ) : activeField ? (
              /* Active Conversational Question */
              <div key={activeField.id} className="yf-animate-in space-y-6">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-lg border text-xs font-mono font-bold ${theme.accentBadge}`}
                  >
                    <span>Question {stepIndex + 1}</span>
                    <span>of {fields.length}</span>
                  </span>
                  {activeField.required ? (
                    <span className="text-[11px] font-semibold text-rose-500 dark:text-rose-400">* Required</span>
                  ) : (
                    <span className="text-[11px] font-medium text-gray-400 dark:text-white/40">Optional</span>
                  )}
                </div>

                <div className="space-y-2">
                  <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-gray-900 dark:text-white leading-snug">
                    {activeField.label}
                  </h2>
                  {activeField.help_text && (
                    <p className="text-sm sm:text-base text-gray-500 dark:text-gray-400 leading-relaxed">
                      {activeField.help_text}
                    </p>
                  )}
                </div>

                <div className="pt-1">
                  <ModernFieldInput
                    field={activeField}
                    value={answers[activeField.id]}
                    onChange={v => {
                      onChange(activeField.id, v);
                      if (stepError) setStepError('');
                    }}
                    theme={theme}
                    conversational
                    autoFocus
                    onAdvanceRequest={goToNextStep}
                  />
                </div>

                {(stepError || error) && (
                  <div className="p-3 rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50/90 dark:bg-rose-950/30 text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-center space-x-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{stepError || error}</span>
                  </div>
                )}

                <div className="flex items-center justify-between gap-4 pt-2">
                  <div className="flex items-center space-x-3">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={goToNextStep}
                      className={`inline-flex items-center space-x-2 px-6 py-3 rounded-2xl text-sm font-bold transition-all active:scale-[0.98] disabled:opacity-50 cursor-pointer focus:outline-none focus:ring-2 ${theme.primaryButton}`}
                    >
                      {submitting ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Submitting...</span>
                        </>
                      ) : stepIndex === fields.length - 1 ? (
                        <>
                          <span>{design.cta_text || 'Submit'}</span>
                          <Check className="w-4 h-4" />
                        </>
                      ) : (
                        <>
                          <span>Continue</span>
                          <ArrowRight className="w-4 h-4" />
                        </>
                      )}
                    </button>

                    <span className="hidden sm:inline-flex items-center space-x-1 text-xs text-gray-500 dark:text-gray-400">
                      <span>press</span>
                      <kbd className="px-1.5 py-0.5 rounded border border-gray-300 dark:border-white/20 bg-white/70 dark:bg-white/10 font-mono text-[10px] font-bold">
                        Enter ↵
                      </kbd>
                    </span>
                  </div>

                  {/* Step Up/Down Pill Nav */}
                  <div className="inline-flex items-center rounded-xl border border-gray-200 dark:border-white/15 bg-white/75 dark:bg-white/[0.05] overflow-hidden shadow-2xs">
                    <button
                      type="button"
                      disabled={stepIndex === 0 && !design.welcome_screen}
                      onClick={goToPrevStep}
                      className="p-2 text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/10 disabled:opacity-30 cursor-pointer border-r border-gray-200 dark:border-white/10"
                      title="Previous question"
                      aria-label="Previous question"
                    >
                      <ChevronUp className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={stepIndex >= fields.length - 1}
                      onClick={goToNextStep}
                      className="p-2 text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/10 disabled:opacity-30 cursor-pointer"
                      title="Next question"
                      aria-label="Next question"
                    >
                      <ChevronDown className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            ) : null
          ) : (
            /* ==================== CLASSIC LOOK (MODERN & FLAT) ==================== */
            <form onSubmit={handleClassicSubmit} className="yf-animate-in space-y-4 min-w-0">
              {/* Flat Editorial Header */}
              <div className="rounded-2xl border border-gray-200/90 dark:border-white/10 bg-white dark:bg-[#10151c] overflow-hidden">
                <div className={`h-1.5 bg-gradient-to-r ${theme.progressBar}`} />
                <div
                  className="p-5 sm:p-8 space-y-5"
                  style={{
                    backgroundImage: `radial-gradient(560px circle at 100% 0%, ${theme.swatchPrimary}14, transparent 58%)`,
                  }}
                >
                  {/* Top Editorial Eyebrow & Metadata */}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center space-x-3 min-w-0">
                      <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${theme.accentBadge}`}>
                        <ClipboardList className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className={`text-[10px] font-bold uppercase tracking-[0.14em] ${theme.accentText}`}>
                          ProGit Forms
                        </div>
                        <div className="flex items-center space-x-2 text-xs text-gray-500 dark:text-gray-400 truncate">
                          <span className="font-semibold text-gray-700 dark:text-gray-200 truncate">@{form.owner_name}</span>
                          {form.is_open && (
                            <>
                              <span className="text-gray-300 dark:text-gray-600">•</span>
                              <span className="inline-flex items-center space-x-1 text-emerald-600 dark:text-emerald-400 font-medium">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                <span>Open</span>
                              </span>
                            </>
                          )}
                          {form.require_auth && (
                            <>
                              <span className="text-gray-300 dark:text-gray-600">•</span>
                              <span className="inline-flex items-center space-x-1 text-gray-500 dark:text-gray-400">
                                <Lock className="w-3 h-3" />
                                <span>Sign-in required</span>
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-gray-500 dark:text-gray-400">
                      <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-lg bg-gray-100/80 dark:bg-white/[0.05] border border-gray-200/70 dark:border-white/10">
                        <ListChecks className="w-3.5 h-3.5" />
                        <span>{fields.length} {fields.length === 1 ? 'question' : 'questions'}</span>
                      </span>
                      <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-lg bg-gray-100/80 dark:bg-white/[0.05] border border-gray-200/70 dark:border-white/10">
                        <Clock className="w-3.5 h-3.5" />
                        <span>~{estMinutes} min</span>
                      </span>
                    </div>
                  </div>

                  {/* Title & Description */}
                  <div className="space-y-2 pt-1">
                    <h1 className="text-2xl sm:text-[2rem] font-extrabold tracking-tight leading-[1.15] text-gray-900 dark:text-white break-words">
                      {form.title}
                    </h1>
                    {form.description && (
                      <p className="text-sm sm:text-base text-gray-600 dark:text-gray-300 whitespace-pre-line leading-relaxed max-w-2xl">
                        {form.description}
                      </p>
                    )}
                  </div>
                </div>

                {/* Sleek Completion Progress Footer */}
                <div className="px-5 sm:px-8 py-3 border-t border-gray-100 dark:border-white/[0.07] bg-gray-50/70 dark:bg-white/[0.02] flex items-center justify-between gap-4">
                  <span className="text-xs font-medium text-gray-500 dark:text-gray-400">
                    <span className="font-semibold text-gray-800 dark:text-gray-200">{answeredCount}</span> of {fields.length} answered
                  </span>
                  <div className="flex items-center space-x-2.5">
                    <div className="w-24 sm:w-32 h-1.5 rounded-full bg-gray-200 dark:bg-white/10 overflow-hidden">
                      <div
                        className={`h-full rounded-full bg-gradient-to-r ${theme.progressBar} transition-all duration-300`}
                        style={{
                          width: `${fields.length > 0 ? Math.round((answeredCount / fields.length) * 100) : 0}%`,
                        }}
                      />
                    </div>
                    <span className="text-[11px] font-bold tabular-nums text-gray-600 dark:text-gray-300 w-8 text-right">
                      {fields.length > 0 ? Math.round((answeredCount / fields.length) * 100) : 0}%
                    </span>
                  </div>
                </div>
              </div>

              {error && (
                <div className="p-4 rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50/90 dark:bg-rose-950/30 text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-center space-x-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <FormFieldsRenderer
                fields={fields}
                answers={answers}
                onChange={onChange}
                design={design}
              />

              <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3 pt-1">
                <span className="text-xs text-gray-500 dark:text-gray-400 text-center sm:text-left">
                  {user ? `Submitting as @${user.username}` : 'Anonymous submission enabled'}
                </span>
                <button
                  type="submit"
                  disabled={submitting}
                  className={`w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center space-x-2 px-7 py-3 rounded-xl text-sm font-bold transition-all active:scale-[0.98] disabled:opacity-50 cursor-pointer focus:outline-none focus:ring-2 ${theme.primaryButton}`}
                >
                  {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  <span>{submitting ? 'Submitting...' : design.cta_text || 'Submit Response'}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>

      {/* Subtle Footer Attribution */}
      <footer className="relative z-10 px-6 py-4 flex items-center justify-between text-[11px] text-gray-400 dark:text-white/35">
        <a
          href={user ? '/forms' : '/'}
          className="inline-flex items-center space-x-1 hover:text-gray-600 dark:hover:text-white/60 transition-colors"
        >
          <ArrowLeft className="w-3 h-3" />
          <span>{user ? 'ProGit Forms Workspace' : 'ProGit'}</span>
        </a>
        <span>
          Powered by <strong className={theme.accentText}>ProGit Forms</strong> · Backed by Git
        </span>
      </footer>
    </div>
  );
};

interface PublicFormProps {
  owner: string;
  slug: string;
}

export const PublicForm: React.FC<PublicFormProps> = ({ owner, slug }) => {
  const { user } = useAuth();
  const features = usePlatformFeatures();
  const [form, setForm] = useState<ProGitForm | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [alreadySubmitted, setAlreadySubmitted] = useState(false);
  const [answers, setAnswers] = useState<Record<string, any>>({});
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [submittedMsg, setSubmittedMsg] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setSubmittedMsg('');
    api
      .getForm(owner, slug)
      .then(res => {
        if (!active) return;
        setForm(res.form);
        setCanManage(Boolean(res.can_manage));
        setAlreadySubmitted(Boolean(res.already_submitted));
      })
      .catch((err: any) => {
        if (!active) return;
        setError(err.message || 'Form not found');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [owner, slug]);

  const handleFieldChange = (fieldId: string, val: any) => {
    setAnswers(prev => ({ ...prev, [fieldId]: val }));
  };

  const handleSubmit = async () => {
    setError('');
    try {
      setSubmitting(true);
      const res = await api.submitForm(owner, slug, answers);
      setSubmittedMsg(res.message || form?.confirm_message || 'Thank you! Your response has been recorded.');
      if (form?.require_auth && form?.one_per_user) {
        setAlreadySubmitted(true);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to submit response');
    } finally {
      setSubmitting(false);
    }
  };

  if (features.loaded && !features.formsEnabled) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center px-4 text-center space-y-3 bg-gray-50 dark:bg-dark-bg">
        <Ban className="w-10 h-10 text-amber-500 mx-auto" />
        <h1 className="text-lg font-bold text-gray-900 dark:text-white">ProGit Forms Disabled</h1>
        <p className="text-xs text-gray-500 dark:text-dark-muted">
          The site administrator has disabled ProGit Forms on this instance.
        </p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center text-gray-400 space-y-3 bg-gray-50 dark:bg-dark-bg">
        <Loader2 className="w-7 h-7 animate-spin text-emerald-500" />
        <span className="text-xs font-semibold">Loading form...</span>
      </div>
    );
  }

  if (!form) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center px-4 text-center space-y-3 bg-gray-50 dark:bg-dark-bg">
        <AlertCircle className="w-10 h-10 text-red-500 mx-auto" />
        <h1 className="text-xl font-bold text-gray-900 dark:text-white">Form Not Found</h1>
        <p className="text-sm text-gray-500 dark:text-dark-muted">{error || 'This form may have been deleted or moved.'}</p>
        <a href="/" className="inline-block text-xs font-bold text-emerald-600 hover:underline">
          Return to ProGit
        </a>
      </div>
    );
  }

  return (
    <ModernFormExperience
      form={form}
      answers={answers}
      onChange={handleFieldChange}
      onSubmit={handleSubmit}
      submitting={submitting}
      submittedMsg={submittedMsg}
      onReset={() => {
        setAnswers({});
        setSubmittedMsg('');
      }}
      error={error}
      canManage={canManage}
      user={user}
      alreadySubmitted={alreadySubmitted}
    />
  );
};
