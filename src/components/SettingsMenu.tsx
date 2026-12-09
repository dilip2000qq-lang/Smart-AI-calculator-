import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Settings, Sun, Moon, Volume2, VolumeX, PanelTop, X } from 'lucide-react';

export type ThemeMode = 'light' | 'dark';

interface SettingsMenuProps {
  theme: ThemeMode;
  onToggleTheme: (next?: ThemeMode) => void;
  voiceReplyEnabled: boolean;
  setVoiceReplyEnabled: (v: boolean) => void;
  showTopBar: boolean;
  setShowTopBar: (v: boolean) => void;
  isOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export function SettingsMenu({
  theme,
  onToggleTheme,
  voiceReplyEnabled,
  setVoiceReplyEnabled,
  showTopBar,
  setShowTopBar,
  isOpen,
  onOpenChange,
}: SettingsMenuProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = isOpen !== undefined ? isOpen : internalOpen;
  const setOpen = (next: boolean | ((prev: boolean) => boolean)) => {
    const resolved = typeof next === 'function' ? next(open) : next;
    if (isOpen === undefined) {
      setInternalOpen(resolved);
    }
    onOpenChange?.(resolved);
  };
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    // Move focus into the dialog when opened
    const focusTimer = window.setTimeout(() => {
      closeButtonRef.current?.focus();
    }, 0);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        window.setTimeout(() => triggerRef.current?.focus(), 0);
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  const handleClose = () => {
    setOpen(false);
    window.setTimeout(() => triggerRef.current?.focus(), 0);
  };

  const isDark = theme === 'dark';

  const modalContent =
    open && typeof document !== 'undefined'
      ? createPortal(
          <div
            role="presentation"
            onClick={handleClose}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-black/65 dark:bg-black/75 backdrop-blur-xs overflow-y-auto"
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="settings-modal-title"
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md max-h-[88dvh] my-auto flex flex-col rounded-xl sm:rounded-lg border border-slate-200 dark:border-slate-700/90 bg-white dark:bg-[#0B0F18] shadow-2xl overflow-hidden animate-workspace-fade"
            >
              {/* Modal Header */}
              <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#07090E] flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Settings className="w-4 h-4 text-cyan-600 dark:text-cyan-400 shrink-0" />
                  <div className="min-w-0">
                    <h2
                      id="settings-modal-title"
                      className="font-display text-sm sm:text-base font-bold uppercase tracking-wider text-slate-900 dark:text-white truncate"
                    >
                      Settings
                    </h2>
                    <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      {isDark ? 'Dark Mode' : 'Light Mode'}
                    </p>
                  </div>
                </div>

                <button
                  ref={closeButtonRef}
                  type="button"
                  onClick={handleClose}
                  aria-label="Close settings modal"
                  className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] inline-flex items-center justify-center rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B0F18] hover:border-slate-400 dark:hover:border-slate-600 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Scrollable Settings Body */}
              <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
                {/* Light / Dark Mode Theme Toggle */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-3 min-h-[44px]">
                    <div className="flex items-center gap-2.5 text-sm font-medium text-slate-800 dark:text-slate-100">
                      {isDark ? (
                        <Moon className="w-4 h-4 text-cyan-500 dark:text-cyan-400 shrink-0" />
                      ) : (
                        <Sun className="w-4 h-4 text-amber-500 shrink-0" />
                      )}
                      <div>
                        <div>Theme</div>
                        <div className="text-xs font-normal text-slate-500 dark:text-slate-400">
                          Switch between Light and Dark appearance
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={isDark}
                      aria-label="Toggle dark mode"
                      onClick={() => onToggleTheme(isDark ? 'light' : 'dark')}
                      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-md border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 ${
                        isDark
                          ? 'bg-cyan-500/20 border-cyan-500/50'
                          : 'bg-slate-200 border-slate-300'
                      }`}
                    >
                      <span
                        className={`inline-flex h-5 w-5 items-center justify-center rounded transition-transform ${
                          isDark
                            ? 'translate-x-6 bg-cyan-400 text-slate-950'
                            : 'translate-x-1 bg-white text-amber-500 shadow-xs'
                        }`}
                      >
                        {isDark ? (
                          <Moon className="w-3 h-3" />
                        ) : (
                          <Sun className="w-3 h-3" />
                        )}
                      </span>
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2 p-1 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#07090E]">
                    <button
                      type="button"
                      onClick={() => onToggleTheme('light')}
                      aria-pressed={!isDark}
                      className={`min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-2 py-2 px-3 rounded text-xs sm:text-sm font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 ${
                        !isDark
                          ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 border border-transparent'
                      }`}
                    >
                      <Sun className="w-4 h-4 text-amber-500 shrink-0" />
                      <span>Light</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleTheme('dark')}
                      aria-pressed={isDark}
                      className={`min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-2 py-2 px-3 rounded text-xs sm:text-sm font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 ${
                        isDark
                          ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                          : 'text-slate-600 hover:text-slate-900 border border-transparent'
                      }`}
                    >
                      <Moon className="w-4 h-4 text-cyan-500 dark:text-cyan-400 shrink-0" />
                      <span>Dark</span>
                    </button>
                  </div>
                </div>

                {/* Preferences */}
                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={voiceReplyEnabled}
                    onClick={() => setVoiceReplyEnabled(!voiceReplyEnabled)}
                    className="w-full min-h-[52px] flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#07090E] hover:border-cyan-500/40 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      {voiceReplyEnabled ? (
                        <Volume2 className="w-4 h-4 text-cyan-600 dark:text-cyan-400 shrink-0" />
                      ) : (
                        <VolumeX className="w-4 h-4 text-slate-400 shrink-0" />
                      )}
                      <span className="min-w-0">
                        <span className="block text-sm font-medium text-slate-800 dark:text-slate-100">
                          Voice Readout
                        </span>
                        <span className="block text-xs text-slate-500 dark:text-slate-400">
                          Speak calculation answers aloud
                        </span>
                      </span>
                    </span>
                    <span
                      className={`font-mono text-xs font-semibold px-2 py-1 rounded border shrink-0 ${
                        voiceReplyEnabled
                          ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
                          : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F18] text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {voiceReplyEnabled ? 'ON' : 'OFF'}
                    </span>
                  </button>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={showTopBar}
                    onClick={() => setShowTopBar(!showTopBar)}
                    className="w-full min-h-[52px] flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#07090E] hover:border-cyan-500/40 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <PanelTop className="w-4 h-4 text-cyan-600 dark:text-cyan-400 shrink-0" />
                      <span className="min-w-0">
                        <span className="block text-sm font-medium text-slate-800 dark:text-slate-100">
                          Top Navigation Bar
                        </span>
                        <span className="block text-xs text-slate-500 dark:text-slate-400">
                          Show full header or compact toolbar
                        </span>
                      </span>
                    </span>
                    <span
                      className={`font-mono text-xs font-semibold px-2 py-1 rounded border shrink-0 ${
                        showTopBar
                          ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
                          : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F18] text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {showTopBar ? 'Shown' : 'Compact'}
                    </span>
                  </button>
                </div>
              </div>

              {/* Modal Footer */}
              <div className="px-4 sm:px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#07090E] flex items-center justify-between gap-3">
                <span className="hidden sm:inline text-xs text-slate-500 dark:text-slate-400">
                  Press{' '}
                  <kbd className="px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0D111A] font-mono text-[11px] text-slate-700 dark:text-slate-200">
                    Esc
                  </kbd>{' '}
                  to close
                </span>
                <button
                  type="button"
                  onClick={handleClose}
                  className="w-full sm:w-auto min-h-[44px] sm:min-h-[36px] px-4 py-2 sm:py-1.5 rounded-md bg-cyan-600 hover:bg-cyan-500 dark:bg-cyan-500 dark:hover:bg-cyan-400 text-white dark:text-slate-950 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 sm:ml-auto"
                >
                  Done
                </button>
              </div>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <div className="relative shrink-0">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="Open Settings menu"
        title="Settings"
        className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-md border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 ${
          open
            ? 'border-cyan-500/60 bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
            : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B0F18] hover:border-cyan-500/50 text-slate-700 dark:text-slate-300 hover:text-cyan-700 dark:hover:text-cyan-300'
        }`}
      >
        <Settings className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
        <span className="hidden xs:inline sm:inline">Settings</span>
      </button>

      {modalContent}
    </div>
  );
}
