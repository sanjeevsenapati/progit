import React from 'react';

interface ToggleSwitchProps {
  id?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
}

/**
 * Accessible pill toggle switch backed by a visually hidden checkbox input.
 * Wrap in an outer <label> (or pass an explicit <label> wrapper) so clicking
 * the switch toggles its underlying checkbox natively.
 */
export const ToggleSwitch: React.FC<ToggleSwitchProps> = ({
  id,
  checked,
  onChange,
  disabled = false,
  ariaLabel,
  className = '',
}) => {
  return (
    <span
      className={`relative inline-flex items-center shrink-0 ${
        disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
      } ${className}`}
    >
      <input
        id={id}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        aria-label={ariaLabel}
        onChange={e => onChange(e.target.checked)}
        className="sr-only peer"
      />
      <span
        aria-hidden="true"
        className="w-11 h-6 rounded-full bg-gray-200 dark:bg-gray-700 peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-emerald-500/60 peer-checked:bg-emerald-600 dark:peer-checked:bg-emerald-500 transition-colors after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border after:border-gray-300 dark:after:border-gray-600 after:rounded-full after:h-5 after:w-5 after:shadow-xs after:transition-all peer-checked:after:translate-x-5 peer-checked:after:border-white"
      />
    </span>
  );
};
