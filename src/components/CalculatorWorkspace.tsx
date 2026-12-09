import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Delete,
  RotateCcw,
  Volume2,
  Mic,
  TrendingUp,
  History,
  Trash2,
  ArrowRightLeft,
  ChevronDown,
  ChevronUp,
  Sigma,
  Variable,
  X,
} from 'lucide-react';
import {
  AngleUnit,
  EvalResult,
  evaluateExpression,
  evaluateFunctionAt,
  sampleFunction,
  solveEquation,
  SolveEquationResult,
  validateGraphExpression,
  formatSciNumber,
} from '../lib/mathEngine';
import {
  ShortcutLegend,
  KeypadCornerHint,
  ShortcutTooltip,
} from './ShortcutHint';

export interface CalcHistoryItem {
  id: string;
  expression: string;
  result: string;
  numericValue: number;
  angleUnit: AngleUnit;
  source: 'keypad' | 'voice' | 'converter';
  timestamp: string;
}

interface CalculatorWorkspaceProps {
  expression: string;
  setExpression: React.Dispatch<React.SetStateAction<string>>;
  lastAnswer: number;
  lastFormatted: string;
  evalError: string | null;
  angleUnit: AngleUnit;
  setAngleUnit: (u: AngleUnit) => void;
  sciNotation: boolean;
  setSciNotation: (v: boolean) => void;
  memoryValue: number;
  onMemoryAction: (op: 'MC' | 'MR' | 'M+' | 'M-' | 'MS') => void;
  onEvaluate: (exprOverride?: string, source?: CalcHistoryItem['source']) => EvalResult | null;
  onClearAll: () => void;
  history: CalcHistoryItem[];
  onClearHistory: () => void;
  onSpeakText: (text: string, language?: 'en' | 'hi') => void;
  voiceLang?: 'hi' | 'en';
  graphExpression: string;
  setGraphExpression: (expr: string) => void;
  equationExpression: string;
  setEquationExpression: (expr: string) => void;
  onRecordHistory: (
    expr: string,
    formatted: string,
    numericValue: number,
    source: CalcHistoryItem['source']
  ) => void;
  onUseSolvedValue: (val: number, label: string) => void;
  rightTab: 'tape' | 'graph' | 'solve';
  setRightTab: (tab: 'tape' | 'graph' | 'solve') => void;
  rightPanelOpen: boolean;
  setRightPanelOpen: (open: boolean) => void;
  lastEvalMeta?: { id: number; expression: string } | null;
  onTransferToConverter: (val: number) => void;
  voiceBarOpen: boolean;
  onTriggerVoice: () => void;
}

export function CalculatorWorkspace({
  expression,
  setExpression,
  lastAnswer,
  lastFormatted,
  evalError,
  angleUnit,
  setAngleUnit,
  sciNotation,
  setSciNotation,
  memoryValue,
  onMemoryAction,
  onEvaluate,
  onClearAll,
  history,
  onClearHistory,
  onSpeakText,
  voiceLang = 'hi',
  graphExpression,
  setGraphExpression,
  equationExpression,
  setEquationExpression,
  onRecordHistory,
  onUseSolvedValue,
  rightTab,
  setRightTab,
  rightPanelOpen,
  setRightPanelOpen,
  lastEvalMeta,
  onTransferToConverter,
  voiceBarOpen,
  onTriggerVoice,
}: CalculatorWorkspaceProps) {
  const [secondMode, setSecondMode] = useState(false);
  const [hypMode, setHypMode] = useState(false);
  const [showScientificKeys, setShowScientificKeys] = useState(false);
  const [justEvaluated, setJustEvaluated] = useState(false);
  const [lastCompletedExpr, setLastCompletedExpr] = useState('');
  const [xMinInput, setXMinInput] = useState('-10');
  const [xMaxInput, setXMaxInput] = useState('10');
  const [hoverPoint, setHoverPoint] = useState<{ x: number; y: number } | null>(null);
  const [solvedResult, setSolvedResult] = useState<SolveEquationResult | null>(() =>
    solveEquation(equationExpression, angleUnit, lastAnswer, sciNotation)
  );
  const inputRef = useRef<HTMLInputElement | null>(null);
  const equationInputRef = useRef<HTMLInputElement | null>(null);
  const sidePanelRef = useRef<HTMLDivElement | null>(null);
  const lastEvalIdRef = useRef<number | null>(null);

  const xRangeValidation = useMemo(() => {
    const MAX_LIMIT = 1_000_000;
    const MIN_SPAN = 1e-6;
    const minStr = xMinInput.trim();
    const maxStr = xMaxInput.trim();
    const minVal = minStr === '' ? Number.NaN : Number(minStr);
    const maxVal = maxStr === '' ? Number.NaN : Number(maxStr);

    let minError: string | null = null;
    let maxError: string | null = null;
    let rangeError: string | null = null;

    if (!minStr || !Number.isFinite(minVal)) {
      minError = 'Enter a valid number for x min.';
    } else if (Math.abs(minVal) > MAX_LIMIT) {
      minError = 'x min must be between -1,000,000 and 1,000,000.';
    }

    if (!maxStr || !Number.isFinite(maxVal)) {
      maxError = 'Enter a valid number for x max.';
    } else if (Math.abs(maxVal) > MAX_LIMIT) {
      maxError = 'x max must be between -1,000,000 and 1,000,000.';
    }

    if (!minError && !maxError) {
      if (minVal === maxVal) {
        rangeError = 'x min and x max cannot be equal (x min must be less than x max).';
      } else if (minVal > maxVal) {
        rangeError = 'Invalid range: x min must be less than x max.';
      } else if (maxVal - minVal < MIN_SPAN) {
        rangeError = 'Range span must be at least 0.000001.';
      }
    }

    const error = minError || maxError || rangeError;
    if (error) {
      return {
        valid: false as const,
        min: -10,
        max: 10,
        minError,
        maxError,
        rangeError,
        error,
      };
    }

    return {
      valid: true as const,
      min: minVal,
      max: maxVal,
      minError: null,
      maxError: null,
      rangeError: null,
      error: null,
    };
  }, [xMinInput, xMaxInput]);

  useEffect(() => {
    setHoverPoint(null);
  }, [xRangeValidation.valid, xRangeValidation.min, xRangeValidation.max, graphExpression]);

  useEffect(() => {
    if (lastEvalMeta && lastEvalMeta.id !== lastEvalIdRef.current) {
      lastEvalIdRef.current = lastEvalMeta.id;
      setLastCompletedExpr(lastEvalMeta.expression);
      setJustEvaluated(true);
    } else if (!lastEvalMeta && lastEvalIdRef.current !== null) {
      lastEvalIdRef.current = null;
      setLastCompletedExpr('');
      setJustEvaluated(false);
    }
  }, [lastEvalMeta]);

  useEffect(() => {
    if (!equationExpression.trim()) return;
    setSolvedResult(solveEquation(equationExpression, angleUnit, lastAnswer, sciNotation));
  }, [equationExpression, angleUnit, lastAnswer, sciNotation]);

  const handleSolveEquationSubmit = (exprToSolve = equationExpression, shouldRecordHistory = true) => {
    const trimmedEq = exprToSolve.trim();
    const res = solveEquation(trimmedEq, angleUnit, lastAnswer, sciNotation);
    setSolvedResult(res);
    if (shouldRecordHistory && res.ok) {
      const primaryVal = res.solutions[0] ?? 0;
      onRecordHistory(trimmedEq, res.summary, primaryVal, 'keypad');
    }
  };

  const liveEval = useMemo(() => {
    const trimmed = expression.trim();
    if (!trimmed) return { formatted: null as string | null, liveError: null as string | null };
    if (trimmed.includes('=')) {
      const eqRes = solveEquation(trimmed, angleUnit, lastAnswer, sciNotation);
      if (eqRes.ok && eqRes.solutions.length > 0) {
        return { formatted: eqRes.summary, liveError: null as string | null };
      }
      return { formatted: null as string | null, liveError: null as string | null };
    }
    const cleaned = trimmed.replace(/[+\-*/^]+$/, '').trim();
    if (!cleaned) return { formatted: null as string | null, liveError: null as string | null };
    const res = evaluateExpression(cleaned, angleUnit, lastAnswer, sciNotation);
    if (res.ok) {
      return { formatted: res.formatted ?? null, liveError: null as string | null };
    }
    const isHardMathError =
      res.error &&
      /divide by zero|overflow|asymptote|logarithm|unmatched closing/i.test(res.error);
    return {
      formatted: null as string | null,
      liveError: isHardMathError ? res.error || null : null,
    };
  }, [expression, angleUnit, lastAnswer, sciNotation]);

  const livePreview = liveEval.formatted;

  const pressDigitOrDot = (token: string) => {
    if (justEvaluated) {
      setExpression(token === '.' ? '0.' : token);
      setJustEvaluated(false);
      return;
    }

    setExpression((prev) => {
      if (token === '.') {
        const currentNumber = prev.split(/[+\-*/^()]/).pop() ?? '';
        if (currentNumber.includes('.')) return prev;
        return currentNumber === '' ? `${prev}0.` : `${prev}.`;
      }
      if (prev === '0') return token;
      if (/([+\-*/^(])0$/.test(prev)) {
        return prev.slice(0, -1) + token;
      }
      return prev + token;
    });
  };

  const pressOperator = (op: '+' | '-' | '*' | '/' | '^') => {
    const ansText = formatSciNumber(lastAnswer);
    if (justEvaluated) {
      setExpression(`${ansText}${op}`);
      setJustEvaluated(false);
      return;
    }

    setExpression((prev) => {
      const trimmed = prev.trimEnd();
      if (!trimmed) {
        if (op === '-') return '-';
        return `${lastAnswer !== 0 ? ansText : '0'}${op}`;
      }
      if (op === '-' && /[*/^(]$/.test(trimmed)) {
        return `${trimmed}-`;
      }
      if (/[*/^]-$/.test(trimmed)) {
        return trimmed.slice(0, -2) + op;
      }
      if (/[+\-*/^]$/.test(trimmed)) {
        if (trimmed === '-' && op !== '-') return op === '+' ? '' : trimmed;
        return trimmed.slice(0, -1) + op;
      }
      return prev + op;
    });
  };

  const pressPercent = () => {
    if (justEvaluated) {
      setExpression(`${formatSciNumber(lastAnswer)}%`);
      setJustEvaluated(false);
      return;
    }

    setExpression((prev) => {
      const trimmed = prev.trimEnd();
      if (!trimmed || /[+\-*/^(%]$/.test(trimmed)) return prev;
      return `${prev}%`;
    });
  };

  const pressSciToken = (token: string) => {
    const isPostfix = token.startsWith('^');
    const ansText = formatSciNumber(lastAnswer);
    const safeAnsBase = lastAnswer < 0 || ansText.startsWith('-') ? `(${ansText})` : ansText;
    if (justEvaluated) {
      setExpression(isPostfix ? `${safeAnsBase}${token}` : token);
      setJustEvaluated(false);
      return;
    }
    setExpression((prev) => {
      const trimmed = prev.trimEnd();
      if (isPostfix) {
        if (!trimmed) {
          return `${safeAnsBase}${token}`;
        }
        if (/[+\-*/^(,]$/.test(trimmed)) {
          return prev;
        }
        return prev + token;
      }

      if (trimmed) {
        const startsWithDigit = /^\d/.test(token);
        const endsWithValue = /(?:\d|\.|%|\b(?:pi|phi|e|ANS|ans)|\))$/.test(trimmed);
        const endsWithConstantOrPercent = /(?:\b(?:pi|phi|e|ANS|ans)|%)$/.test(trimmed);
        const startsWithIdentOrParen = /^[a-zA-Z(]/.test(token);

        if ((startsWithDigit && endsWithValue) || (endsWithConstantOrPercent && startsWithIdentOrParen)) {
          return `${trimmed}*${token}`;
        }
      }

      return prev + token;
    });
  };

  const handleBackspace = () => {
    if (justEvaluated) {
      setExpression('');
      setJustEvaluated(false);
      return;
    }
    setExpression((prev) => prev.slice(0, -1));
  };

  const handleClear = () => {
    setJustEvaluated(false);
    setLastCompletedExpr('');
    onClearAll();
  };

  const triggerEvaluate = () => {
    const trimmed = expression.trim().replace(/[+\-*/^]+$/, '').trim();
    if (!trimmed) return;
    const res = onEvaluate(trimmed, 'keypad');
    if (res && res.ok) {
      setLastCompletedExpr(trimmed);
      setJustEvaluated(true);
    }
  };

  // Global calculator keyboard shortcuts when active
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const target = e.target as HTMLElement | null;
      const isAnyInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      const isOtherInput = isAnyInput && target !== inputRef.current;
      if (isOtherInput) return;

      // Evaluate on Enter or '=' (both globally and inside expression input)
      if (e.key === 'Enter' || (e.key === '=' && !e.shiftKey)) {
        e.preventDefault();
        triggerEvaluate();
        return;
      }

      // Clear All on Escape (and Delete when not editing inside the text field)
      if (e.key === 'Escape' || (e.key === 'Delete' && target !== inputRef.current)) {
        e.preventDefault();
        handleClear();
        return;
      }

      // Let the user type freely inside the expression input box
      if (target === inputRef.current) return;

      // Spacebar is reserved for the global voice command trigger
      if (e.code === 'Space' || e.key === ' ') return;

      if (/^[0-9.]$/.test(e.key)) {
        e.preventDefault();
        pressDigitOrDot(e.key);
        return;
      }

      if (e.key === '+' || e.key === '-' || e.key === '*' || e.key === '/' || e.key === '^') {
        e.preventDefault();
        pressOperator(e.key);
        return;
      }

      if (e.key === '%') {
        e.preventDefault();
        pressPercent();
        return;
      }

      if (e.key === '(' || e.key === ')' || e.key === ',') {
        e.preventDefault();
        pressSciToken(e.key);
        return;
      }

      if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
        return;
      }

      // Accessible single-key scientific function shortcuts when outside text inputs
      const lower = e.key.toLowerCase();
      if (lower === 's') {
        e.preventDefault();
        pressSciToken('sin(');
      } else if (lower === 'c') {
        e.preventDefault();
        pressSciToken('cos(');
      } else if (lower === 't') {
        e.preventDefault();
        pressSciToken('tan(');
      } else if (lower === 'r') {
        e.preventDefault();
        pressSciToken('sqrt(');
      } else if (lower === 'l') {
        e.preventDefault();
        pressSciToken('ln(');
      } else if (lower === 'p') {
        e.preventDefault();
        pressSciToken('pi');
      } else if (lower === 'a') {
        e.preventDefault();
        pressSciToken('ANS');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  // SVG Grapher data
  const graphData = useMemo(() => {
    if (!xRangeValidation.valid) {
      return {
        pts: [] as Array<{ x: number; y: number | null }>,
        yMin: -10,
        yMax: 10,
        pathD: '',
        funcError: null as string | null,
      };
    }

    const exprCheck = validateGraphExpression(graphExpression);
    if (!exprCheck.ok) {
      return {
        pts: [] as Array<{ x: number; y: number | null }>,
        yMin: -10,
        yMax: 10,
        pathD: '',
        funcError: exprCheck.error || 'Invalid function expression.',
      };
    }

    const xMin = xRangeValidation.min;
    const xMax = xRangeValidation.max;
    const pts = sampleFunction(graphExpression, xMin, xMax, 220, angleUnit);
    const validYs = pts.map((p) => p.y).filter((y): y is number => y !== null);
    if (validYs.length === 0) {
      return {
        pts,
        yMin: -10,
        yMax: 10,
        pathD: '',
        funcError: 'No real finite y-values found in this X range.',
      };
    }
    let yMin = Math.min(...validYs);
    let yMax = Math.max(...validYs);
    if (Math.abs(yMax - yMin) < 1e-6) {
      yMin -= 5;
      yMax += 5;
    } else {
      const pad = (yMax - yMin) * 0.14;
      yMin -= pad;
      yMax += pad;
    }

    const W = 440;
    const H = 260;
    const spanX = xMax - xMin;
    const spanY = yMax - yMin;
    if (!Number.isFinite(spanX) || spanX <= 0 || !Number.isFinite(spanY) || spanY <= 0) {
      return { pts, yMin: -10, yMax: 10, pathD: '', funcError: 'Unable to scale graph axes.' };
    }

    const toSvgX = (x: number) => ((x - xMin) / spanX) * W;
    const toSvgY = (y: number) => H - ((y - yMin) / spanY) * H;

    let d = '';
    let drawing = false;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (p.y === null) {
        drawing = false;
        continue;
      }
      const sx = toSvgX(p.x);
      const sy = toSvgY(p.y);
      if (!Number.isFinite(sx) || !Number.isFinite(sy)) {
        drawing = false;
        continue;
      }
      if (!drawing) {
        d += `M ${sx.toFixed(2)} ${sy.toFixed(2)} `;
        drawing = true;
      } else {
        const prev = pts[i - 1];
        if (prev && prev.y !== null && Math.abs(p.y - prev.y) > spanY * 0.85) {
          d += `M ${sx.toFixed(2)} ${sy.toFixed(2)} `;
        } else {
          d += `L ${sx.toFixed(2)} ${sy.toFixed(2)} `;
        }
      }
    }

    return { pts, yMin, yMax, pathD: d, funcError: null as string | null };
  }, [graphExpression, xRangeValidation, angleUnit]);

  const trigLabel = (base: 'sin' | 'cos' | 'tan') => {
    if (hypMode && secondMode) return `a${base}h`;
    if (hypMode) return `${base}h`;
    if (secondMode) return `a${base}`;
    return base;
  };

  const sciButtonCls =
    'group relative h-11 px-1.5 sm:px-2 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#0F141F] hover:bg-slate-200/80 dark:hover:bg-slate-800/80 hover:border-slate-300 dark:hover:border-slate-700 active:scale-[0.98] text-slate-700 dark:text-slate-200 text-[11px] sm:text-xs font-mono font-medium transition-all duration-150 flex items-center justify-center whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500';
  const numButtonCls =
    'group relative h-11 sm:h-12 px-2 sm:px-3 rounded-md border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#141A28] hover:bg-slate-100 dark:hover:bg-slate-800 hover:border-slate-300 dark:hover:border-slate-700 active:scale-[0.98] text-slate-900 dark:text-slate-50 text-base font-mono font-semibold tabular-nums shadow-xs dark:shadow-none transition-all duration-150 flex items-center justify-center whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500';
  const opButtonCls =
    'group relative h-11 sm:h-12 px-2 sm:px-3 rounded-md border border-slate-200 dark:border-slate-700/80 bg-slate-100 dark:bg-[#111827] hover:bg-slate-200/80 dark:hover:bg-slate-800 hover:border-cyan-500/50 dark:hover:border-cyan-500/40 active:scale-[0.98] text-cyan-700 dark:text-cyan-300 text-base font-mono font-semibold transition-all duration-150 flex items-center justify-center whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500';

  const toggleSidePanel = (tab: 'tape' | 'graph' | 'solve') => {
    if (rightPanelOpen && rightTab === tab) {
      setRightPanelOpen(false);
    } else {
      setRightTab(tab);
      setRightPanelOpen(true);
      if (tab === 'solve') {
        window.setTimeout(() => {
          if (window.innerWidth < 1024) {
            sidePanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          }
          equationInputRef.current?.focus();
        }, 60);
      }
    }
  };

  return (
    <div
      className={
        rightPanelOpen
          ? 'grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-start'
          : 'max-w-xl mx-auto'
      }
    >
      {/* Left Primary Console: LCD Display + Calculator Keypad */}
      <div
        className={`${
          rightPanelOpen ? 'lg:col-span-7 xl:col-span-7' : 'w-full'
        } bg-white dark:bg-[#0B0F18] border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 sm:p-5 shadow-sm dark:shadow-none transition-colors`}
      >
        {/* Calibrated Mode, History & Memory Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-200 dark:border-slate-800/90">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-[#07090E] border border-slate-200 dark:border-slate-800 rounded-md">
            {(['DEG', 'RAD', 'GRAD'] as AngleUnit[]).map((unit) => (
              <button
                key={unit}
                type="button"
                onClick={() => setAngleUnit(unit)}
                className={`px-2.5 py-1 text-xs font-mono font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  angleUnit === unit
                    ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-500/40'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 border border-transparent'
                }`}
              >
                {unit}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => toggleSidePanel('tape')}
              aria-expanded={rightPanelOpen && rightTab === 'tape'}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-mono rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                rightPanelOpen && rightTab === 'tape'
                  ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border-cyan-500/40'
                  : 'bg-slate-100 dark:bg-[#07090E] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-cyan-500/40 hover:text-cyan-700 dark:hover:text-cyan-300'
              }`}
              title="Open Calculation History"
            >
              <History className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
              <span>History{history.length > 0 ? ` (${history.length})` : ''}</span>
            </button>

            <button
              type="button"
              onClick={() => toggleSidePanel('graph')}
              aria-expanded={rightPanelOpen && rightTab === 'graph'}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-mono rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                rightPanelOpen && rightTab === 'graph'
                  ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border-cyan-500/40'
                  : 'bg-slate-100 dark:bg-[#07090E] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-cyan-500/40 hover:text-cyan-700 dark:hover:text-cyan-300'
              }`}
              title="Open Function Plotter"
            >
              <TrendingUp className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
              <span>Graph</span>
            </button>

            <button
              type="button"
              onClick={() => toggleSidePanel('solve')}
              aria-expanded={rightPanelOpen && rightTab === 'solve'}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-mono rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                rightPanelOpen && rightTab === 'solve'
                  ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border-cyan-500/40'
                  : 'bg-slate-100 dark:bg-[#07090E] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-cyan-500/40 hover:text-cyan-700 dark:hover:text-cyan-300'
              }`}
              title="Open Equation Solver"
            >
              <Variable className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
              <span>Solve Eq</span>
            </button>

            <button
              type="button"
              onClick={() => setSciNotation(!sciNotation)}
              className={`px-2.5 py-1 text-xs font-mono rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                sciNotation
                  ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border-cyan-500/40'
                  : 'bg-slate-100 dark:bg-[#07090E] text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
              title="Toggle Engineering/Scientific Notation"
            >
              SCI {sciNotation ? 'ON' : 'AUTO'}
            </button>

            <div className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums px-1">
              M: <span className="text-slate-800 dark:text-slate-200">{formatSciNumber(memoryValue)}</span>
            </div>
          </div>
        </div>

        {/* Precision Readout Viewport */}
        <div className="my-3.5 sm:my-4 bg-slate-50 dark:bg-[#07090E] border border-slate-200 dark:border-slate-800 rounded-md p-3.5 sm:p-4 transition-colors">
          <div className="flex items-center justify-between gap-2 mb-1 min-h-[18px]">
            {justEvaluated && lastCompletedExpr ? (
              <button
                type="button"
                onClick={() => {
                  setJustEvaluated(false);
                  setExpression(lastCompletedExpr);
                  inputRef.current?.focus();
                }}
                className="text-xs font-mono text-slate-500 dark:text-slate-400 hover:text-cyan-700 dark:hover:text-cyan-300 truncate cursor-pointer text-left"
                title="Click to edit expression"
              >
                {lastCompletedExpr} =
              </button>
            ) : (
              <span className="text-xs font-mono text-slate-500 uppercase tracking-wider truncate">
                Expression Input
              </span>
            )}
          </div>

          <input
            ref={inputRef}
            type="text"
            value={justEvaluated ? '' : expression}
            onChange={(e) => {
              setJustEvaluated(false);
              setExpression(e.target.value);
            }}
            placeholder={justEvaluated ? 'Type or speak next...' : '0'}
            aria-label="Mathematical expression"
            className="w-full bg-transparent text-right font-mono text-xl sm:text-2xl text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:outline-none tabular-nums"
          />

          <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-800/80 flex flex-col-reverse sm:flex-row sm:items-end sm:justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onTriggerVoice}
                aria-pressed={voiceBarOpen}
                aria-keyshortcuts="Space Control+M"
                className={`group relative inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
                  voiceBarOpen
                    ? 'border-cyan-500/60 bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D111A] hover:border-cyan-500/40 text-slate-700 dark:text-slate-300'
                }`}
              >
                <Mic className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                <span>Voice</span>
                <ShortcutLegend keys="Space" className="hidden sm:inline-flex" />
                <ShortcutTooltip
                  label="Voice AI"
                  shortcut="Space / Ctrl+M"
                  position="top"
                  align="left"
                />
              </button>
              <button
                type="button"
                onClick={() =>
                  onSpeakText(
                    !justEvaluated && livePreview ? livePreview : lastFormatted,
                    voiceLang
                  )
                }
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D111A] hover:border-slate-300 dark:hover:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                title="Read result aloud"
              >
                <Volume2 className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                <span>Speak</span>
              </button>
              <button
                type="button"
                onClick={() => onTransferToConverter(lastAnswer)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D111A] hover:border-slate-300 dark:hover:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                title="Convert this value in Unit Converter"
              >
                <ArrowRightLeft className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                <span>Convert</span>
              </button>
            </div>

            <div className="text-right min-w-0" aria-live="polite" aria-atomic="true">
              {evalError ? (
                <div className="text-sm font-mono text-rose-600 dark:text-rose-400 truncate" role="alert">
                  Error: {evalError}
                </div>
              ) : !justEvaluated && expression.trim() && liveEval.liveError ? (
                <div className="text-sm font-mono text-rose-600 dark:text-rose-400 truncate" role="alert">
                  Error: {liveEval.liveError}
                </div>
              ) : !justEvaluated && expression.trim() && livePreview !== null ? (
                <div className="text-2xl sm:text-3xl font-mono font-bold text-cyan-700 dark:text-cyan-300 tabular-nums tracking-tight truncate">
                  {livePreview.includes('=') ? livePreview : `= ${livePreview}`}
                </div>
              ) : (
                <div className="text-3xl sm:text-4xl font-mono font-bold text-slate-950 dark:text-white tabular-nums tracking-tight truncate">
                  {lastFormatted}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Memory Register Row */}
        <div className="grid grid-cols-5 gap-1.5 sm:gap-2 mb-3">
          {(['MC', 'MR', 'M+', 'M-', 'MS'] as const).map((memOp) => (
            <button
              key={memOp}
              type="button"
              onClick={() => onMemoryAction(memOp)}
              className="h-9 rounded border border-slate-200 dark:border-slate-800/80 bg-slate-100 dark:bg-[#07090E] hover:bg-slate-200/80 dark:hover:bg-slate-800/80 text-xs font-mono font-medium text-slate-700 dark:text-slate-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {memOp}
            </button>
          ))}
        </div>

        {/* Toggle for 4-Row Scientific Matrix */}
        <div className="mb-3">
          <button
            type="button"
            onClick={() => setShowScientificKeys((prev) => !prev)}
            aria-expanded={showScientificKeys}
            className={`w-full h-9 px-3 rounded border text-xs font-mono font-medium flex items-center justify-between gap-2 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 ${
              showScientificKeys
                ? 'border-cyan-500/40 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300'
                : 'border-slate-200 dark:border-slate-800/80 bg-slate-100 dark:bg-[#07090E] hover:border-cyan-500/40 text-slate-700 dark:text-slate-300 hover:text-cyan-700 dark:hover:text-cyan-300'
            }`}
          >
            <span className="inline-flex items-center gap-2">
              <Sigma className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
              <span>
                {showScientificKeys ? 'Hide Scientific Functions' : 'Show Scientific Functions'}
              </span>
            </span>
            {showScientificKeys ? (
              <ChevronUp className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-500 dark:text-slate-400" />
            )}
          </button>
        </div>

        {/* Scientific Matrix (4 Rows) */}
        {showScientificKeys && (
          <div className="grid grid-cols-5 gap-1.5 sm:gap-2 mb-3">
            <button
              type="button"
              onClick={() => setSecondMode(!secondMode)}
              aria-pressed={secondMode}
              title="Toggle secondary scientific functions"
              className={`${sciButtonCls} ${
                secondMode ? 'border-amber-500/60 bg-amber-500/15 text-amber-700 dark:text-amber-300' : ''
              }`}
            >
              2nd
            </button>
            <button
              type="button"
              onClick={() => setHypMode(!hypMode)}
              aria-pressed={hypMode}
              title="Toggle hyperbolic trigonometric functions"
              className={`${sciButtonCls} ${
                hypMode ? 'border-cyan-500/60 bg-cyan-500/15 text-cyan-700 dark:text-cyan-300' : ''
              }`}
            >
              HYP
            </button>
            <button
              type="button"
              onClick={() => pressSciToken(`${trigLabel('sin')}(`)}
              aria-keyshortcuts={!secondMode && !hypMode ? 's' : undefined}
              className={sciButtonCls}
            >
              <span>{trigLabel('sin')}</span>
              {!secondMode && !hypMode && (
                <>
                  <KeypadCornerHint keys="s" />
                  <ShortcutTooltip label="sin(" shortcut="s" />
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => pressSciToken(`${trigLabel('cos')}(`)}
              aria-keyshortcuts={!secondMode && !hypMode ? 'c' : undefined}
              className={sciButtonCls}
            >
              <span>{trigLabel('cos')}</span>
              {!secondMode && !hypMode && (
                <>
                  <KeypadCornerHint keys="c" />
                  <ShortcutTooltip label="cos(" shortcut="c" />
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => pressSciToken(`${trigLabel('tan')}(`)}
              aria-keyshortcuts={!secondMode && !hypMode ? 't' : undefined}
              className={sciButtonCls}
            >
              <span>{trigLabel('tan')}</span>
              {!secondMode && !hypMode && (
                <>
                  <KeypadCornerHint keys="t" />
                  <ShortcutTooltip label="tan(" shortcut="t" align="right" />
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => pressSciToken(secondMode ? '^(1/3)' : '^2')}
              title={secondMode ? 'Raise to power 1/3' : 'Square (^2)'}
              className={sciButtonCls}
            >
              {secondMode ? 'x^(1/3)' : 'x²'}
            </button>
            <button
              type="button"
              onClick={() => (secondMode ? pressSciToken('nthRoot(') : pressOperator('^'))}
              aria-keyshortcuts={!secondMode ? '^' : undefined}
              title={secondMode ? 'Nth root: nthRoot(x, n)' : 'Power (^)'}
              className={sciButtonCls}
            >
              <span>{secondMode ? 'ⁿ√x' : 'xʸ'}</span>
              {!secondMode && (
                <>
                  <KeypadCornerHint keys="^" />
                  <ShortcutTooltip label="Power" shortcut="^" />
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => pressSciToken(secondMode ? 'cbrt(' : 'sqrt(')}
              aria-keyshortcuts={!secondMode ? 'r' : undefined}
              title={secondMode ? 'Cube root: cbrt(x)' : 'Square root: sqrt(x)'}
              className={sciButtonCls}
            >
              <span>{secondMode ? '∛x' : '√x'}</span>
              {!secondMode && (
                <>
                  <KeypadCornerHint keys="r" />
                  <ShortcutTooltip label="Square Root" shortcut="r" />
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => pressSciToken(secondMode ? '10^(' : 'log10(')}
              title={secondMode ? '10 raised to x: 10^(x)' : 'Base-10 logarithm: log10(x)'}
              className={sciButtonCls}
            >
              {secondMode ? '10ˣ' : 'log₁₀'}
            </button>
            <button
              type="button"
              onClick={() => pressSciToken(secondMode ? 'e^(' : 'ln(')}
              aria-keyshortcuts={!secondMode ? 'l' : undefined}
              title={secondMode ? 'Exponential: e^(x)' : 'Natural logarithm: ln(x)'}
              className={sciButtonCls}
            >
              <span>{secondMode ? 'eˣ' : 'ln'}</span>
              {!secondMode && (
                <>
                  <KeypadCornerHint keys="l" />
                  <ShortcutTooltip label="Natural Log" shortcut="l" align="right" />
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => pressSciToken(secondMode ? '2^(' : 'log2(')}
              title={secondMode ? '2 raised to x: 2^(x)' : 'Base-2 logarithm: log2(x)'}
              className={sciButtonCls}
            >
              {secondMode ? '2ˣ' : 'log₂'}
            </button>
            <button
              type="button"
              onClick={() => pressSciToken('abs(')}
              title="Absolute value: abs(x)"
              className={sciButtonCls}
            >
              |x|
            </button>
            <button
              type="button"
              onClick={() => pressSciToken('factorial(')}
              title="Factorial: factorial(n)"
              className={sciButtonCls}
            >
              n!
            </button>
            <button
              type="button"
              onClick={() => pressSciToken(secondMode ? 'nPr(' : 'nCr(')}
              title={secondMode ? 'Permutation: nPr(n, r)' : 'Combination: nCr(n, r)'}
              className={sciButtonCls}
            >
              {secondMode ? 'nPr' : 'nCr'}
            </button>
            <button
              type="button"
              onClick={() => pressSciToken('^(-1)')}
              title="Reciprocal: ^(-1)"
              className={sciButtonCls}
            >
              1/x
            </button>

            <button
              type="button"
              onClick={() => pressSciToken('pi')}
              aria-keyshortcuts="p"
              className={sciButtonCls}
            >
              <span>π</span>
              <KeypadCornerHint keys="p" />
              <ShortcutTooltip label="Pi (π)" shortcut="p" align="left" />
            </button>
            <button
              type="button"
              onClick={() => pressSciToken('e')}
              title="Euler's number (e)"
              className={sciButtonCls}
            >
              e
            </button>
            <button
              type="button"
              onClick={() => pressSciToken('phi')}
              title="Golden ratio (φ)"
              className={sciButtonCls}
            >
              φ
            </button>
            <button
              type="button"
              onClick={() => pressSciToken('(')}
              aria-keyshortcuts="("
              className={sciButtonCls}
            >
              <span>(</span>
              <ShortcutTooltip label="Open Bracket" shortcut="(" />
            </button>
            <button
              type="button"
              onClick={() => pressSciToken(')')}
              aria-keyshortcuts=")"
              className={sciButtonCls}
            >
              <span>)</span>
              <ShortcutTooltip label="Close Bracket" shortcut=")" align="right" />
            </button>
          </div>
        )}

        {/* Standard Numeric & Operator Keypad */}
        <div className="grid grid-cols-5 gap-1.5 sm:gap-2">
          <button type="button" onClick={() => pressDigitOrDot('7')} aria-keyshortcuts="7" className={numButtonCls}>
            <span>7</span>
            <ShortcutTooltip label="Key" shortcut="7" align="left" />
          </button>
          <button type="button" onClick={() => pressDigitOrDot('8')} aria-keyshortcuts="8" className={numButtonCls}>
            <span>8</span>
            <ShortcutTooltip label="Key" shortcut="8" />
          </button>
          <button type="button" onClick={() => pressDigitOrDot('9')} aria-keyshortcuts="9" className={numButtonCls}>
            <span>9</span>
            <ShortcutTooltip label="Key" shortcut="9" />
          </button>
          <button
            type="button"
            onClick={handleBackspace}
            aria-label="Backspace"
            aria-keyshortcuts="Backspace"
            className="group relative h-11 sm:h-12 px-2 sm:px-3 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#141A28] hover:bg-slate-200/80 dark:hover:bg-slate-800 text-amber-700 dark:text-amber-300 font-mono text-sm flex items-center justify-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
          >
            <Delete className="w-4 h-4" />
            <KeypadCornerHint keys="⌫" className="hidden sm:inline" />
            <ShortcutTooltip label="Backspace" shortcut="Backspace" />
          </button>
          <button
            type="button"
            onClick={handleClear}
            aria-label="All Clear"
            aria-keyshortcuts="Escape Delete"
            className="group relative h-11 sm:h-12 px-2 sm:px-3 rounded-md border border-rose-300 dark:border-rose-900/50 bg-rose-50 dark:bg-rose-950/30 hover:bg-rose-100 dark:hover:bg-rose-950/60 text-rose-700 dark:text-rose-300 font-mono text-sm font-semibold flex items-center justify-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
          >
            <span>AC</span>
            <KeypadCornerHint keys="Esc" className="text-rose-600/75 dark:text-rose-300/70 group-hover:text-rose-800 dark:group-hover:text-rose-200" />
            <ShortcutTooltip label="All Clear" shortcut="Esc / Del" align="right" />
          </button>

          <button type="button" onClick={() => pressDigitOrDot('4')} aria-keyshortcuts="4" className={numButtonCls}>
            <span>4</span>
            <ShortcutTooltip label="Key" shortcut="4" align="left" />
          </button>
          <button type="button" onClick={() => pressDigitOrDot('5')} aria-keyshortcuts="5" className={numButtonCls}>
            <span>5</span>
            <ShortcutTooltip label="Key" shortcut="5" />
          </button>
          <button type="button" onClick={() => pressDigitOrDot('6')} aria-keyshortcuts="6" className={numButtonCls}>
            <span>6</span>
            <ShortcutTooltip label="Key" shortcut="6" />
          </button>
          <button
            type="button"
            onClick={() => pressOperator('*')}
            aria-label="Multiply"
            aria-keyshortcuts="*"
            className={opButtonCls}
          >
            <span>×</span>
            <KeypadCornerHint keys="*" />
            <ShortcutTooltip label="Multiply" shortcut="*" />
          </button>
          <button
            type="button"
            onClick={() => pressOperator('/')}
            aria-label="Divide"
            aria-keyshortcuts="/"
            className={opButtonCls}
          >
            <span>÷</span>
            <KeypadCornerHint keys="/" />
            <ShortcutTooltip label="Divide" shortcut="/" align="right" />
          </button>

          <button type="button" onClick={() => pressDigitOrDot('1')} aria-keyshortcuts="1" className={numButtonCls}>
            <span>1</span>
            <ShortcutTooltip label="Key" shortcut="1" align="left" />
          </button>
          <button type="button" onClick={() => pressDigitOrDot('2')} aria-keyshortcuts="2" className={numButtonCls}>
            <span>2</span>
            <ShortcutTooltip label="Key" shortcut="2" />
          </button>
          <button type="button" onClick={() => pressDigitOrDot('3')} aria-keyshortcuts="3" className={numButtonCls}>
            <span>3</span>
            <ShortcutTooltip label="Key" shortcut="3" />
          </button>
          <button
            type="button"
            onClick={() => pressOperator('+')}
            aria-label="Add"
            aria-keyshortcuts="+"
            className={opButtonCls}
          >
            <span>+</span>
            <ShortcutTooltip label="Add" shortcut="+" />
          </button>
          <button
            type="button"
            onClick={() => pressOperator('-')}
            aria-label="Subtract"
            aria-keyshortcuts="-"
            className={opButtonCls}
          >
            <span>−</span>
            <KeypadCornerHint keys="-" />
            <ShortcutTooltip label="Subtract" shortcut="-" align="right" />
          </button>

          <button type="button" onClick={() => pressDigitOrDot('0')} aria-keyshortcuts="0" className={numButtonCls}>
            <span>0</span>
            <ShortcutTooltip label="Key" shortcut="0" align="left" />
          </button>
          <button type="button" onClick={() => pressDigitOrDot('.')} aria-keyshortcuts="." className={numButtonCls}>
            <span>.</span>
            <ShortcutTooltip label="Decimal" shortcut="." />
          </button>
          <button
            type="button"
            onClick={pressPercent}
            aria-label="Percent"
            aria-keyshortcuts="%"
            className={opButtonCls}
          >
            <span>%</span>
            <ShortcutTooltip label="Percent" shortcut="%" />
          </button>
          <button
            type="button"
            onClick={() => pressSciToken('ANS')}
            aria-keyshortcuts="a"
            className={sciButtonCls + ' h-11 sm:h-12'}
          >
            <span>ANS</span>
            <KeypadCornerHint keys="a" />
            <ShortcutTooltip label="Last Answer" shortcut="a" />
          </button>
          <button
            type="button"
            onClick={triggerEvaluate}
            aria-label="Evaluate expression"
            aria-keyshortcuts="Enter ="
            className="group relative h-11 sm:h-12 px-3 sm:px-4 rounded-md bg-cyan-500 hover:bg-cyan-400 active:scale-[0.98] text-slate-950 font-mono text-lg font-bold transition-all duration-150 flex items-center justify-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
          >
            <span>=</span>
            <KeypadCornerHint
              keys="↵"
              className="text-slate-950/70 group-hover:text-slate-950"
            />
            <ShortcutTooltip label="Evaluate" shortcut="Enter / =" align="right" />
          </button>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 font-mono">
          <span>Space: Voice · Enter / =: Evaluate · Esc: Clear</span>
          <span>0–9 + − * / % ( ) · s/c/t/r/l/p/a: Sci</span>
        </div>
      </div>

      {/* Right Column: History Tape, Function Plotter & Solve Equation */}
      {rightPanelOpen && (
      <div
        ref={sidePanelRef}
        className="lg:col-span-5 xl:col-span-5 bg-white dark:bg-[#0B0F18] border border-slate-200 dark:border-slate-800 rounded-lg p-4 sm:p-5 shadow-sm dark:shadow-none transition-colors"
      >
        <div className="flex items-start justify-between gap-2 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-[#07090E] border border-slate-200 dark:border-slate-800 rounded-md">
            <button
              type="button"
              onClick={() => setRightTab('tape')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                rightTab === 'tape'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs dark:shadow-none'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              <span>History Tape</span>
            </button>
            <button
              type="button"
              onClick={() => setRightTab('graph')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                rightTab === 'graph'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs dark:shadow-none'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <TrendingUp className="w-3.5 h-3.5" />
              <span>Function Plotter</span>
            </button>
            <button
              type="button"
              onClick={() => setRightTab('solve')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                rightTab === 'solve'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs dark:shadow-none'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Variable className="w-3.5 h-3.5" />
              <span>Solve Equation</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {rightTab === 'tape' && history.length > 0 && (
              <button
                type="button"
                onClick={onClearHistory}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setRightPanelOpen(false)}
              aria-label="Close panel"
              title="Close panel"
              className="p-1.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#07090E] hover:border-slate-300 dark:hover:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {rightTab === 'tape' ? (
          <div className="mt-4">
            {history.length === 0 ? (
              <div className="py-12 text-center border border-dashed border-slate-300 dark:border-slate-800 rounded-md">
                <p className="text-sm text-slate-600 dark:text-slate-400">No calculations recorded yet.</p>
                <p className="text-xs text-slate-500 mt-1">
                  Try saying &ldquo;square root of 1728 plus sine of 45 degrees&rdquo; or enter an equation.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800/80 max-h-[430px] overflow-y-auto pr-1">
                {history.map((item) => (
                  <div
                    key={item.id}
                    className="py-3 flex items-center justify-between gap-4 hover:bg-slate-100 dark:hover:bg-slate-900/50 px-2 rounded transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (item.expression.includes('=')) {
                          setEquationExpression(item.expression);
                          setRightTab('solve');
                          return;
                        }
                        setJustEvaluated(false);
                        setExpression(item.expression);
                      }}
                      className="text-left min-w-0 flex-1 cursor-pointer"
                      title={item.expression.includes('=') ? 'Click to load equation' : 'Click to load expression'}
                    >
                      <div className="text-xs text-slate-500 flex items-center gap-2">
                        <span>{item.source === 'voice' ? 'Voice' : item.source === 'converter' ? 'Converter' : 'Keypad'}</span>
                        <span aria-hidden="true">·</span>
                        <span>{item.angleUnit}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{item.timestamp}</span>
                      </div>
                      <div className="font-mono text-sm text-slate-700 dark:text-slate-300 truncate mt-0.5">
                        {item.expression}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => pressSciToken(item.expression.includes('=') ? String(item.numericValue) : item.result)}
                      className="font-mono text-base font-semibold text-cyan-700 dark:text-cyan-300 hover:text-cyan-600 dark:hover:text-cyan-200 tabular-nums shrink-0 cursor-pointer"
                      title="Insert result into expression"
                    >
                      {item.expression.includes('=') ? item.result : `= ${item.result}`}
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Quick Voice Command Reference */}
            <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800">
              <h3 className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2.5">
                Hands-Free Voice Examples
              </h3>
              <div className="space-y-1.5 text-xs text-slate-500 dark:text-slate-400">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-700 dark:text-slate-300">&ldquo;Cube root of 1728 plus cosine of 60 degrees&rdquo;</span>
                  <span className="font-mono text-slate-500 shrink-0">Calculate</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-700 dark:text-slate-300">&ldquo;Convert 88 miles per hour to meters per second&rdquo;</span>
                  <span className="font-mono text-slate-500 shrink-0">Convert</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-700 dark:text-slate-300">&ldquo;Plot sine of x times x squared&rdquo;</span>
                  <span className="font-mono text-slate-500 shrink-0">Graph</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-700 dark:text-slate-300">&ldquo;Distance from Tokyo to San Francisco&rdquo;</span>
                  <span className="font-mono text-slate-500 shrink-0">Map</span>
                </div>
              </div>
            </div>
          </div>
        ) : rightTab === 'solve' ? (
          <div className="mt-4 space-y-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSolveEquationSubmit(equationExpression, true);
              }}
              className="space-y-2.5"
            >
              <label htmlFor="solve-equation-input" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Enter an equation in x
              </label>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <div className="relative flex-1 min-w-0">
                  <input
                    id="solve-equation-input"
                    ref={equationInputRef}
                    type="text"
                    value={equationExpression}
                    onChange={(e) => setEquationExpression(e.target.value)}
                    placeholder="2x + 5 = 15"
                    aria-label="Equation to solve for x"
                    className="w-full min-h-[44px] bg-slate-50 dark:bg-[#07090E] border border-slate-200 dark:border-slate-800 rounded-md pl-3 pr-9 py-2 font-mono text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:outline-none focus:border-cyan-500"
                  />
                  {equationExpression && (
                    <button
                      type="button"
                      onClick={() => {
                        setEquationExpression('');
                        setSolvedResult(null);
                        equationInputRef.current?.focus();
                      }}
                      aria-label="Clear equation"
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <button
                  type="submit"
                  className="min-h-[44px] px-4 py-2 rounded-md bg-cyan-600 hover:bg-cyan-500 dark:bg-cyan-500 dark:hover:bg-cyan-400 text-white dark:text-slate-950 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
                >
                  Solve for x
                </button>
              </div>
            </form>

            {/* Quick Sample Equations */}
            <div className="space-y-1.5">
              <div className="text-xs text-slate-500 dark:text-slate-400">Try an example</div>
              <div className="flex flex-wrap gap-1.5">
                {[
                  '2x + 5 = 15',
                  '3(x - 2) = 2x + 4',
                  'x^2 - 5x + 6 = 0',
                  'sqrt(x + 3) = 5',
                ].map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => {
                      setEquationExpression(sample);
                      handleSolveEquationSubmit(sample, true);
                    }}
                    className={`px-2.5 py-1.5 min-h-[34px] rounded border font-mono text-xs transition-colors cursor-pointer ${
                      equationExpression.trim() === sample
                        ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#07090E] text-slate-700 dark:text-slate-300 hover:border-cyan-500/40'
                    }`}
                  >
                    {sample}
                  </button>
                ))}
              </div>
            </div>

            {/* Result & Steps */}
            {solvedResult && !solvedResult.ok && solvedResult.error && (
              <div
                role="alert"
                className="px-3.5 py-2.5 rounded-md border border-rose-500/40 bg-rose-500/10 text-xs sm:text-sm text-rose-700 dark:text-rose-300"
              >
                {solvedResult.error}
              </div>
            )}

            {solvedResult && solvedResult.ok && (
              <div className="bg-slate-50 dark:bg-[#07090E] border border-slate-200 dark:border-slate-800 rounded-md p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
                    <span>
                      {solvedResult.equationType === 'linear'
                        ? 'Linear Equation'
                        : solvedResult.equationType === 'quadratic'
                          ? 'Quadratic Equation'
                          : solvedResult.equationType === 'identity'
                            ? 'Identity'
                            : solvedResult.equationType === 'contradiction'
                              ? 'Contradiction'
                              : 'Nonlinear Equation'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{angleUnit}</span>
                    {solvedResult.verification && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-cyan-700 dark:text-cyan-300">Verified</span>
                      </>
                    )}
                  </div>
                </div>

                <div
                  aria-live="polite"
                  className="font-mono text-xl sm:text-2xl font-bold text-cyan-700 dark:text-cyan-300 tabular-nums break-words"
                >
                  {solvedResult.summary}
                </div>

                {solvedResult.verification && (
                  <div className="text-xs font-mono text-slate-600 dark:text-slate-400 tabular-nums">
                    {solvedResult.verification}
                  </div>
                )}

                {solvedResult.steps.length > 0 && (
                  <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
                    <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Step-by-step solution
                    </div>
                    <ol className="space-y-1 text-xs text-slate-700 dark:text-slate-300 font-mono list-decimal list-inside">
                      {solvedResult.steps.map((step, idx) => (
                        <li key={idx} className="leading-relaxed break-words">
                          {step}
                        </li>
                      ))}
                    </ol>
                  </div>
                )}

                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onSpeakText(solvedResult.summary, voiceLang)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B0F18] hover:border-cyan-500/40 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer"
                  >
                    <Volume2 className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                    <span>Speak</span>
                  </button>

                  {solvedResult.solutions.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setJustEvaluated(false);
                        onUseSolvedValue(solvedResult.solutions[0], solvedResult.equation);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B0F18] hover:border-cyan-500/40 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer"
                    >
                      <span>Use x in Calculator</span>
                    </button>
                  )}

                  {solvedResult.lhs && solvedResult.rhs && (
                    <button
                      type="button"
                      onClick={() => {
                        setGraphExpression(`(${solvedResult.lhs}) - (${solvedResult.rhs})`);
                        setRightTab('graph');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B0F18] hover:border-cyan-500/40 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer"
                    >
                      <TrendingUp className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                      <span>Plot Root</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            <div className="flex items-center gap-2">
              <span className="font-mono text-sm text-cyan-600 dark:text-cyan-400 shrink-0">f(x) =</span>
              <input
                type="text"
                value={graphExpression}
                onChange={(e) => setGraphExpression(e.target.value)}
                placeholder="sin(x) * x"
                className="flex-1 bg-slate-50 dark:bg-[#07090E] border border-slate-200 dark:border-slate-800 rounded px-3 py-2 font-mono text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-cyan-500"
              />
              <button
                type="button"
                onClick={() => setGraphExpression('sin(x) * cos(x/2)')}
                className="p-2 rounded border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#07090E] hover:border-slate-300 dark:hover:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 cursor-pointer"
                title="Reset sample curve"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="block text-xs text-slate-600 dark:text-slate-400">
                <span>x min</span>
                <input
                  type="number"
                  step="any"
                  value={xMinInput}
                  onChange={(e) => setXMinInput(e.target.value)}
                  aria-invalid={Boolean(xRangeValidation.minError || xRangeValidation.rangeError)}
                  className={`mt-1 w-full bg-slate-50 dark:bg-[#07090E] border rounded px-2.5 py-1.5 font-mono text-xs text-slate-800 dark:text-slate-200 tabular-nums focus:outline-none ${
                    xRangeValidation.minError || xRangeValidation.rangeError
                      ? 'border-rose-500/80 focus:border-rose-500'
                      : 'border-slate-200 dark:border-slate-800 focus:border-cyan-500'
                  }`}
                />
              </label>
              <label className="block text-xs text-slate-600 dark:text-slate-400">
                <span>x max</span>
                <input
                  type="number"
                  step="any"
                  value={xMaxInput}
                  onChange={(e) => setXMaxInput(e.target.value)}
                  aria-invalid={Boolean(xRangeValidation.maxError || xRangeValidation.rangeError)}
                  className={`mt-1 w-full bg-slate-50 dark:bg-[#07090E] border rounded px-2.5 py-1.5 font-mono text-xs text-slate-800 dark:text-slate-200 tabular-nums focus:outline-none ${
                    xRangeValidation.maxError || xRangeValidation.rangeError
                      ? 'border-rose-500/80 focus:border-rose-500'
                      : 'border-slate-200 dark:border-slate-800 focus:border-cyan-500'
                  }`}
                />
              </label>
            </div>

            {!xRangeValidation.valid && (
              <div
                role="alert"
                className="flex items-center justify-between gap-2 px-3 py-2 rounded border border-rose-500/40 bg-rose-500/10 text-xs text-rose-700 dark:text-rose-300"
              >
                <span>{xRangeValidation.error}</span>
                <button
                  type="button"
                  onClick={() => {
                    setXMinInput('-10');
                    setXMaxInput('10');
                  }}
                  className="px-2 py-0.5 rounded border border-rose-500/40 hover:bg-rose-500/20 font-mono text-[11px] shrink-0 cursor-pointer"
                >
                  Reset [-10, 10]
                </button>
              </div>
            )}

            {xRangeValidation.valid && graphData.funcError && (
              <div
                role="alert"
                className="px-3 py-2 rounded border border-amber-500/40 bg-amber-500/10 text-xs text-amber-700 dark:text-amber-300"
              >
                {graphData.funcError}
              </div>
            )}

            <div className="relative bg-slate-50 dark:bg-[#07090E] border border-slate-200 dark:border-slate-800 rounded-md p-2">
              <svg
                viewBox="0 0 440 260"
                className={`w-full h-64 select-none ${
                  xRangeValidation.valid && graphData.pathD ? 'cursor-crosshair' : 'cursor-not-allowed'
                }`}
                onMouseMove={(e) => {
                  if (!xRangeValidation.valid || !graphData.pathD) {
                    setHoverPoint(null);
                    return;
                  }
                  const rect = e.currentTarget.getBoundingClientRect();
                  if (rect.width <= 0) return;
                  const nx = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
                  const x = xRangeValidation.min + nx * (xRangeValidation.max - xRangeValidation.min);
                  const yVal = evaluateFunctionAt(graphExpression, x, angleUnit);
                  if (yVal !== null && Number.isFinite(yVal)) {
                    setHoverPoint({ x, y: yVal });
                  } else {
                    setHoverPoint(null);
                  }
                }}
                onMouseLeave={() => setHoverPoint(null)}
              >
                {/* Grid lines */}
                {[0.25, 0.5, 0.75].map((frac) => (
                  <g key={frac}>
                    <line
                      x1={440 * frac}
                      y1={0}
                      x2={440 * frac}
                      y2={260}
                      className="stroke-slate-200 dark:stroke-slate-800"
                      strokeWidth="1"
                      strokeDasharray="3 3"
                    />
                    <line
                      x1={0}
                      y1={260 * frac}
                      x2={440}
                      y2={260 * frac}
                      className="stroke-slate-200 dark:stroke-slate-800"
                      strokeWidth="1"
                      strokeDasharray="3 3"
                    />
                  </g>
                ))}

                {/* Zero axes if in view */}
                {xRangeValidation.valid && xRangeValidation.min < 0 && xRangeValidation.max > 0 && (
                  <line
                    x1={((-xRangeValidation.min) / (xRangeValidation.max - xRangeValidation.min)) * 440}
                    y1={0}
                    x2={((-xRangeValidation.min) / (xRangeValidation.max - xRangeValidation.min)) * 440}
                    y2={260}
                    className="stroke-slate-400 dark:stroke-slate-700"
                    strokeWidth="1.2"
                  />
                )}
                {xRangeValidation.valid && graphData.pathD && graphData.yMin < 0 && graphData.yMax > 0 && (
                  <line
                    x1={0}
                    y1={260 - ((-graphData.yMin) / (graphData.yMax - graphData.yMin)) * 260}
                    x2={440}
                    y2={260 - ((-graphData.yMin) / (graphData.yMax - graphData.yMin)) * 260}
                    className="stroke-slate-400 dark:stroke-slate-700"
                    strokeWidth="1.2"
                  />
                )}

                {xRangeValidation.valid && graphData.pathD && (
                  <path
                    d={graphData.pathD}
                    fill="none"
                    className="stroke-cyan-600 dark:stroke-cyan-500"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                  />
                )}
              </svg>

              <div className="flex items-center justify-between px-2 pt-2 border-t border-slate-200 dark:border-slate-800/80 text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                <span>
                  {!xRangeValidation.valid
                    ? 'Invalid X range'
                    : graphData.pathD
                      ? `y ∈ [${formatSciNumber(graphData.yMin)}, ${formatSciNumber(graphData.yMax)}]`
                      : 'y ∈ [—]'}
                </span>
                {xRangeValidation.valid && hoverPoint ? (
                  <span className="text-cyan-700 dark:text-cyan-300">
                    ({hoverPoint.x.toFixed(3)}, {formatSciNumber(hoverPoint.y)})
                  </span>
                ) : (
                  <span>
                    {xRangeValidation.valid && graphData.pathD
                      ? 'Hover curve to probe (x, y)'
                      : 'Fix X limits or f(x) to plot'}
                  </span>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
      )}
    </div>
  );
}
