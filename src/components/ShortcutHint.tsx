import React from 'react';

interface ShortcutLegendProps {
  keys: string;
  className?: string;
}

/**
 * Compact inline keycap badge (e.g. Space, ?) rendered inside buttons.
 */
export function ShortcutLegend({ keys, className = '' }: ShortcutLegendProps) {
  return (
    <kbd
      aria-hidden="true"
      className={`inline-flex items-center px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-700/90 bg-slate-100 dark:bg-[#07090E]/90 font-mono text-[10px] font-medium leading-none text-slate-600 dark:text-slate-400 group-hover:border-cyan-500/50 group-hover:text-cyan-700 dark:group-hover:text-cyan-300 transition-colors ${className}`}
    >
      {keys}
    </kbd>
  );
}

interface KeypadCornerHintProps {
  keys: string;
  className?: string;
}

/**
 * Subtle top-right corner shortcut key indicator for calculator keypad buttons.
 */
export function KeypadCornerHint({ keys, className = '' }: KeypadCornerHintProps) {
  return (
    <kbd
      aria-hidden="true"
      className={`pointer-events-none absolute top-1 right-1 font-mono text-[9px] leading-none text-slate-400 dark:text-slate-500 group-hover:text-cyan-700 dark:group-hover:text-cyan-300 transition-colors ${className}`}
    >
      {keys}
    </kbd>
  );
}

interface ShortcutTooltipProps {
  label: string;
  shortcut: string;
  position?: 'top' | 'bottom';
  align?: 'center' | 'left' | 'right';
}

/**
 * Styled hover and keyboard-focus tooltip showing action label + shortcut keycap.
 * Requires `group relative` on the parent interactive element.
 */
export function ShortcutTooltip({
  label,
  shortcut,
  position = 'top',
  align = 'center',
}: ShortcutTooltipProps) {
  const posCls = position === 'bottom' ? 'top-full mt-2' : 'bottom-full mb-2';
  const alignCls =
    align === 'left'
      ? 'left-0'
      : align === 'right'
      ? 'right-0'
      : 'left-1/2 -translate-x-1/2';

  return (
    <span
      role="tooltip"
      className={`pointer-events-none absolute ${posCls} ${alignCls} z-50 hidden sm:inline-flex items-center gap-1.5 px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700/90 bg-white/95 dark:bg-[#07090E]/95 shadow-xl whitespace-nowrap opacity-0 scale-95 group-hover:opacity-100 group-hover:scale-100 group-focus-visible:opacity-100 group-focus-visible:scale-100 transition-all duration-150`}
    >
      <span className="text-[11px] font-sans font-medium text-slate-800 dark:text-slate-200">{label}</span>
      <kbd className="px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-[#0D111A] font-mono text-[10px] font-semibold leading-none text-cyan-700 dark:text-cyan-300">
        {shortcut}
      </kbd>
    </span>
  );
}
