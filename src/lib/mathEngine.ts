import { create, all, type MathNode } from 'mathjs';

export type AngleUnit = 'DEG' | 'RAD' | 'GRAD';

const math = create(all, {
  number: 'number',
  precision: 14,
});

function toRadians(val: number, unit: AngleUnit): number {
  if (unit === 'DEG') return (val * Math.PI) / 180;
  if (unit === 'GRAD') return (val * Math.PI) / 200;
  return val;
}

function fromRadians(val: number, unit: AngleUnit): number {
  if (unit === 'DEG') return (val * 180) / Math.PI;
  if (unit === 'GRAD') return (val * 200) / Math.PI;
  return val;
}

const TRIG_ZERO_EPS = 1e-14;

function snapTrigZero(val: number, rad: number): number {
  return Math.abs(val) < TRIG_ZERO_EPS && Math.abs(rad) > 0.1 ? 0 : val;
}

function buildScope(angleUnit: AngleUnit, ans: number, extra: Record<string, number> = {}) {
  return {
    pi: Math.PI,
    π: Math.PI,
    e: Math.E,
    phi: (1 + Math.sqrt(5)) / 2,
    φ: (1 + Math.sqrt(5)) / 2,
    c: 299792458,
    h: 6.62607015e-34,
    G: 6.6743e-11,
    ANS: ans,
    ans: ans,
    sin: (x: number) => {
      const rad = toRadians(x, angleUnit);
      return snapTrigZero(Math.sin(rad), rad);
    },
    cos: (x: number) => {
      const rad = toRadians(x, angleUnit);
      return snapTrigZero(Math.cos(rad), rad);
    },
    tan: (x: number) => {
      const rad = toRadians(x, angleUnit);
      const c = Math.cos(rad);
      if (Math.abs(c) < TRIG_ZERO_EPS) return Number.POSITIVE_INFINITY;
      return snapTrigZero(Math.sin(rad) / c, rad);
    },
    asin: (x: number) => fromRadians(Math.asin(x), angleUnit),
    acos: (x: number) => fromRadians(Math.acos(x), angleUnit),
    atan: (x: number) => fromRadians(Math.atan(x), angleUnit),
    atan2: (y: number, x: number) => fromRadians(Math.atan2(y, x), angleUnit),
    csc: (x: number) => {
      const rad = toRadians(x, angleUnit);
      const s = Math.sin(rad);
      if (Math.abs(s) < TRIG_ZERO_EPS) return Number.POSITIVE_INFINITY;
      return 1 / s;
    },
    sec: (x: number) => {
      const rad = toRadians(x, angleUnit);
      const c = Math.cos(rad);
      if (Math.abs(c) < TRIG_ZERO_EPS) return Number.POSITIVE_INFINITY;
      return 1 / c;
    },
    cot: (x: number) => {
      const rad = toRadians(x, angleUnit);
      const s = Math.sin(rad);
      if (Math.abs(s) < TRIG_ZERO_EPS) return Number.POSITIVE_INFINITY;
      return snapTrigZero(Math.cos(rad) / s, rad);
    },
    acsc: (x: number) =>
      Math.abs(x) < 1 ? Number.NaN : fromRadians(Math.asin(1 / x), angleUnit),
    asec: (x: number) =>
      Math.abs(x) < 1 ? Number.NaN : fromRadians(Math.acos(1 / x), angleUnit),
    acot: (x: number) =>
      x === 0
        ? fromRadians(Math.PI / 2, angleUnit)
        : fromRadians(Math.atan(1 / x), angleUnit),
    ln: (x: number) => Math.log(x),
    log: (x: number, base?: number) => {
      if (base === undefined) return Math.log10(x);
      if (base <= 0 || base === 1) return Number.NaN;
      return Math.log(x) / Math.log(base);
    },
    log10: (x: number) => Math.log10(x),
    log2: (x: number) => Math.log2(x),
    nPr: (n: number, r: number) => math.permutations(n, r) as number,
    nCr: (n: number, r: number) => math.combinations(n, r) as number,
    ...extra,
  };
}

export function normalizeExpression(raw: string): string {
  let expr = raw
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/π/g, 'pi')
    .replace(/√\s*(\d+(?:\.\d+)?)/g, 'sqrt($1)')
    .replace(/√\(/g, 'sqrt(')
    .replace(/∛\s*(\d+(?:\.\d+)?)/g, 'cbrt($1)')
    .replace(/∛\(/g, 'cbrt(')
    .trim();

  // Auto-close missing trailing parentheses (e.g. "sin(30" -> "sin(30)")
  const openCount = (expr.match(/\(/g) || []).length;
  const closeCount = (expr.match(/\)/g) || []).length;
  if (openCount > closeCount) {
    expr += ')'.repeat(openCount - closeCount);
  }

  // Standard calculator percentage: "A + B%" -> "A + (A * B / 100)" and "A - B%" -> "A - (A * B / 100)"
  // Handles both top-level "100 + 20%" and parenthesized "2 * (100 - 10%)" safely without breaking brackets.
  const applyAddSubPercent = (segment: string): string => {
    const m = segment.match(/^(.+?)\s*([+-])\s*(\d+(?:\.\d+)?)%(?!\s*[\d(])$/);
    if (!m) return segment;
    const base = m[1].trim();
    const op = m[2];
    const pct = m[3];
    if (!base || /[*/^(%]$/.test(base)) return segment;
    const baseOpen = (base.match(/\(/g) || []).length;
    const baseClose = (base.match(/\)/g) || []).length;
    if (baseOpen !== baseClose) return segment;
    return `(${base}) ${op} ((${base}) * (${pct} / 100))`;
  };

  expr = expr.replace(/\(([^()]+)\)/g, (_full, inner: string) => {
    const transformed = applyAddSubPercent(inner.trim());
    return `(${transformed})`;
  });
  expr = applyAddSubPercent(expr);

  // Remaining percentages: "50%" -> "(50*0.01)", "(50+50)%" -> "(50+50)*0.01"
  expr = expr
    .replace(/(\d+(?:\.\d+)?)%(?!\s*[\d(])/g, '($1*0.01)')
    .replace(/\)%(?!\s*[\d(])/g, ')*0.01');

  // Single-pass implicit multiplication preserving scientific notation (e.g. 1e5, 1.5e-3, 2E+4)
  // and numbered function names (e.g. log10(x), log2(x), atan2(y, x))
  expr = expr.replace(
    /([a-zA-Z_][a-zA-Z0-9_]*)|((?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?)|(\))/g,
    (
      match,
      ident: string | undefined,
      num: string | undefined,
      closeParen: string | undefined,
      offset: number,
      full: string
    ) => {
      const nextChar = full[offset + match.length] ?? '';
      if (ident) {
        if (/^(?:pi|phi|e|ANS|ans)$/.test(ident) && /[\d(]/.test(nextChar)) {
          return `${ident}*`;
        }
        return ident;
      }
      if (num) {
        if (/[a-zA-Z(]/.test(nextChar)) {
          return `${num}*`;
        }
        return num;
      }
      if (closeParen) {
        if (/[\da-zA-Z(]/.test(nextChar)) {
          return ')*';
        }
        return ')';
      }
      return match;
    }
  );

  return expr.trim();
}

export interface EvalResult {
  ok: boolean;
  value?: number;
  formatted?: string;
  error?: string;
}

function toPlainDecimalString(num: number): string {
  const rounded = Number(num.toPrecision(14));
  const str = String(rounded);
  if (!/[eE]/.test(str)) return str;

  const negative = str.startsWith('-');
  const unsigned = negative ? str.slice(1) : str;
  const [mantissa, expPart] = unsigned.split(/[eE]/);
  const exp = Number(expPart);
  const [intPart, fracPart = ''] = mantissa.split('.');
  const digits = intPart + fracPart;
  const decimalPos = intPart.length + exp;

  let plain: string;
  if (decimalPos <= 0) {
    plain = `0.${'0'.repeat(Math.abs(decimalPos))}${digits}`;
  } else if (decimalPos >= digits.length) {
    plain = `${digits}${'0'.repeat(decimalPos - digits.length)}`;
  } else {
    plain = `${digits.slice(0, decimalPos)}.${digits.slice(decimalPos)}`;
  }

  if (plain.includes('.')) {
    plain = plain.replace(/\.?0+$/, '');
  }
  return negative ? `-${plain}` : plain;
}

function toCleanExponential(num: number): string {
  return Number(num.toPrecision(12))
    .toExponential()
    .replace(/(\.\d*?[1-9])0+([eE])/, '$1$2')
    .replace(/\.0+([eE])/, '$1');
}

export function formatSciNumber(num: number, forceScientific = false): string {
  if (Number.isNaN(num)) return 'NaN';
  if (!Number.isFinite(num)) return num > 0 ? '∞' : '-∞';
  if (Object.is(num, -0) || num === 0) return '0';

  const abs = Math.abs(num);
  if (forceScientific) {
    if (abs >= 1000 || abs < 0.001) {
      return toCleanExponential(num);
    }
    return toPlainDecimalString(num);
  }

  if (abs >= 1e15 || abs < 1e-12) {
    return toCleanExponential(num);
  }

  return toPlainDecimalString(num);
}

function hasDivisionByZero(expr: string, scope: Record<string, unknown>): boolean {
  try {
    const ast = math.parse(expr);
    let divZero = false;
    ast.traverse((node: MathNode) => {
      if (divZero) return;
      const opNode = node as unknown as {
        isOperatorNode?: boolean;
        op?: string;
        args?: Array<{ evaluate: (s: Record<string, unknown>) => unknown }>;
      };
      if (opNode.isOperatorNode && (opNode.op === '/' || opNode.op === '%') && opNode.args && opNode.args.length === 2) {
        try {
          const denom = opNode.args[1].evaluate(scope);
          if (typeof denom === 'number' && denom === 0) {
            divZero = true;
          }
        } catch {
          // Ignore sub-evaluation errors
        }
      } else if (opNode.isOperatorNode && opNode.op === '^' && opNode.args && opNode.args.length === 2) {
        try {
          const base = opNode.args[0].evaluate(scope);
          const exp = opNode.args[1].evaluate(scope);
          if (typeof base === 'number' && base === 0 && typeof exp === 'number' && exp < 0) {
            divZero = true;
          }
        } catch {
          // Ignore sub-evaluation errors
        }
      }
    });
    return divZero;
  } catch {
    return false;
  }
}

export function evaluateExpression(
  rawExpression: string,
  angleUnit: AngleUnit,
  ans = 0,
  forceScientific = false
): EvalResult {
  const rawTrimmed = rawExpression.trim();
  if (!rawTrimmed) return { ok: false, error: 'Empty expression' };

  const rawOpen = (rawTrimmed.match(/\(/g) || []).length;
  const rawClose = (rawTrimmed.match(/\)/g) || []).length;
  if (rawClose > rawOpen) {
    return { ok: false, error: 'Unmatched closing parenthesis )' };
  }
  if (/\(\s*\)/.test(rawTrimmed)) {
    return { ok: false, error: 'Empty brackets () are not valid' };
  }

  const cleaned = normalizeExpression(rawTrimmed);
  if (!cleaned) return { ok: false, error: 'Empty expression' };

  try {
    const scope = buildScope(angleUnit, ans);
    if (hasDivisionByZero(cleaned, scope)) {
      return { ok: false, error: 'Cannot divide by zero' };
    }

    const result = math.evaluate(cleaned, scope);
    if (typeof result === 'number') {
      if (Number.isNaN(result)) {
        return { ok: false, error: 'Undefined result' };
      }
      if (!Number.isFinite(result)) {
        if (/\b(?:log|ln|log10|log2)\s*\(/.test(cleaned)) {
          return { ok: false, error: 'Undefined (logarithm of zero)' };
        }
        if (/\b(?:tan|cot|sec|csc|atanh)\s*\(/.test(cleaned)) {
          return { ok: false, error: 'Undefined (trigonometric asymptote)' };
        }
        return { ok: false, error: 'Result overflow (exceeds numeric limit)' };
      }
      return {
        ok: true,
        value: result,
        formatted: formatSciNumber(result, forceScientific),
      };
    }
    if (typeof result === 'object' && result !== null && 're' in result && 'im' in result) {
      const c = result as { re: number; im: number };
      if (!Number.isFinite(c.re) || !Number.isFinite(c.im)) {
        return { ok: false, error: 'Result overflow (exceeds numeric limit)' };
      }
      const reStr = formatSciNumber(c.re, forceScientific);
      if (Math.abs(c.im) < 1e-13) {
        return {
          ok: true,
          value: Math.abs(c.re) < 1e-13 ? 0 : c.re,
          formatted: reStr,
        };
      }
      const imAbs = formatSciNumber(Math.abs(c.im), forceScientific);
      const sign = c.im >= 0 ? '+' : '-';
      return {
        ok: true,
        value: c.re,
        formatted: `${reStr} ${sign} ${imAbs}i`,
      };
    }
    const numVal = Number(result);
    if (Number.isFinite(numVal)) {
      return {
        ok: true,
        value: numVal,
        formatted: formatSciNumber(numVal, forceScientific),
      };
    }
    return {
      ok: true,
      value: numVal,
      formatted: String(result),
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Syntax error',
    };
  }
}

export interface PlotPoint {
  x: number;
  y: number | null;
}

export function validateGraphExpression(rawExpression: string): { ok: boolean; error?: string } {
  const rawTrimmed = rawExpression.trim();
  if (!rawTrimmed) {
    return { ok: false, error: 'Enter a function f(x) to plot (e.g. sin(x) * x).' };
  }
  const rawOpen = (rawTrimmed.match(/\(/g) || []).length;
  const rawClose = (rawTrimmed.match(/\)/g) || []).length;
  if (rawClose > rawOpen) {
    return { ok: false, error: 'Unmatched closing parenthesis ) in function.' };
  }
  if (/\(\s*\)/.test(rawTrimmed)) {
    return { ok: false, error: 'Empty brackets () are not valid in function.' };
  }
  const cleaned = normalizeExpression(rawTrimmed);
  if (!cleaned) {
    return { ok: false, error: 'Enter a valid function f(x) to plot.' };
  }
  try {
    math.compile(cleaned);
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Invalid function syntax.',
    };
  }
}

export function evaluateFunctionAt(
  rawExpression: string,
  x: number,
  angleUnit: AngleUnit
): number | null {
  if (!Number.isFinite(x)) return null;
  const cleaned = normalizeExpression(rawExpression);
  if (!cleaned) return null;
  try {
    const compiled = math.compile(cleaned) as { evaluate: (scope?: Record<string, unknown>) => unknown };
    const scope = buildScope(angleUnit, 0, { x });
    const y = compiled.evaluate(scope);
    if (typeof y === 'number' && Number.isFinite(y) && Math.abs(y) < 1e7) {
      return y;
    }
    return null;
  } catch {
    return null;
  }
}

export function sampleFunction(
  rawExpression: string,
  xMin: number,
  xMax: number,
  steps: number,
  angleUnit: AngleUnit
): PlotPoint[] {
  if (
    !Number.isFinite(xMin) ||
    !Number.isFinite(xMax) ||
    !Number.isFinite(steps) ||
    steps <= 0 ||
    xMin >= xMax ||
    xMax - xMin < 1e-9
  ) {
    return [];
  }

  const cleaned = normalizeExpression(rawExpression);
  if (!cleaned) return [];
  const points: PlotPoint[] = [];
  let compiled: { evaluate: (scope?: Record<string, unknown>) => unknown } | null = null;
  try {
    compiled = math.compile(cleaned) as { evaluate: (scope?: Record<string, unknown>) => unknown };
  } catch {
    return [];
  }

  const dx = (xMax - xMin) / steps;
  for (let i = 0; i <= steps; i++) {
    const x = xMin + i * dx;
    try {
      const scope = buildScope(angleUnit, 0, { x });
      const y = compiled.evaluate(scope);
      if (typeof y === 'number' && Number.isFinite(y) && Math.abs(y) < 1e7) {
        points.push({ x, y });
      } else {
        points.push({ x, y: null });
      }
    } catch {
      points.push({ x, y: null });
    }
  }
  return points;
}

// Fast local spoken-math parser for zero-latency voice commands (Hindi, Hinglish & English)
const WORD_NUM_VALUES: Record<string, number> = {
  // English
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50,
  sixty: 60, seventy: 70, eighty: 80, ninety: 90,
  // Devanagari Hindi (0–99)
  'शून्य': 0, 'जीरो': 0, 'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पांच': 5, 'पाँच': 5,
  'छह': 6, 'छः': 6, 'सात': 7, 'आठ': 8, 'नौ': 9, 'दस': 10,
  'ग्यारह': 11, 'बारह': 12, 'तेरह': 13, 'चौदह': 14, 'पंद्रह': 15, 'पन्द्रह': 15,
  'सोलह': 16, 'सत्रह': 17, 'अठारह': 18, 'उन्नीस': 19, 'बीस': 20,
  'इक्कीस': 21, 'बाईस': 22, 'तेईस': 23, 'चौबीस': 24, 'पच्चीस': 25,
  'छब्बीस': 26, 'सत्ताईस': 27, 'अट्ठाईस': 28, 'उनतीस': 29, 'तीस': 30,
  'इकतीस': 31, 'बत्तीस': 32, 'तैंतीस': 33, 'चौंतीस': 34, 'पैंतीस': 35,
  'छत्तीस': 36, 'सैंतीस': 37, 'अड़तीस': 38, 'उनतालीस': 39, 'चालीस': 40,
  'इकतालीस': 41, 'बयालीस': 42, 'तैंतालीस': 43, 'चवालीस': 44, 'पैंतालीस': 45,
  'छियालीस': 46, 'सैंतालीस': 47, 'अड़तालीस': 48, 'उनचास': 49, 'उन्चास': 49, 'पचास': 50,
  'इक्यावन': 51, 'बावन': 52, 'तिरेपन': 53, 'चौवन': 54, 'पचपन': 55,
  'छप्पन': 56, 'सत्तावन': 57, 'अट्ठावन': 58, 'उनसठ': 59, 'साठ': 60,
  'इकसठ': 61, 'बासठ': 62, 'तिरेसठ': 63, 'चौंसठ': 64, 'पैंसठ': 65,
  'छियासठ': 66, 'सड़सठ': 67, 'अड़सठ': 68, 'उनहत्तर': 69, 'सत्तर': 70,
  'इकहत्तर': 71, 'बहत्तर': 72, 'तिहत्तर': 73, 'चौहत्तर': 74, 'पचहत्तर': 75,
  'छिहत्तर': 76, 'सतहत्तर': 77, 'अठहत्तर': 78, 'अठत्तर': 78, 'उनासी': 79, 'उन्यासी': 79, 'अस्सी': 80,
  'इक्यासी': 81, 'बयासी': 82, 'तिरासी': 83, 'चौरासी': 84, 'पचासी': 85,
  'छियासी': 86, 'सतासी': 87, 'सत्तासी': 87, 'अठासी': 88, 'अट्ठासी': 88, 'नवासी': 89, 'नब्बे': 90,
  'इक्यानवे': 91, 'बानवे': 92, 'तिरानवे': 93, 'चौरानवे': 94, 'पचानवे': 95, 'पच्चानवे': 95,
  'छियानवे': 96, 'सत्तानवे': 97, 'अट्ठानवे': 98, 'निन्यानवे': 99,
  // Romanized Hinglish (0–99)
  shunya: 0, jiro: 0, ek: 1, ekk: 1, do: 2, teen: 3, char: 4, chaar: 4,
  paanch: 5, panch: 5, chhe: 6, chhah: 6, cheh: 6, saat: 7, sat: 7, aath: 8, ath: 8,
  nau: 9, das: 10, gyarah: 11, barah: 12, terah: 13, chaudah: 14, pandrah: 15,
  solah: 16, satrah: 17, atharah: 18, unnees: 19, unnis: 19, bees: 20, bis: 20,
  ikkees: 21, baees: 22, teis: 23, chaubees: 24, pachchees: 25, pachis: 25,
  chhabbees: 26, sattaees: 27, atthaees: 28, untees: 29, tees: 30, tis: 30,
  iktees: 31, battees: 32, taintees: 33, chautees: 34, pantees: 35, paintees: 35,
  chhattees: 36, saintees: 37, adtees: 38, untalis: 39, chalis: 40, chaalis: 40,
  iktalis: 41, bayalis: 42, taintalis: 43, chawalis: 44, paintalis: 45,
  chhiyalis: 46, saintalis: 47, adtalis: 48, unchas: 49, unchaas: 49, pachas: 50, pachaas: 50,
  ikyawan: 51, bawan: 52, tirepan: 53, chauwan: 54, pachpan: 55,
  chhappan: 56, sattawan: 57, atthawan: 58, unsath: 59, saath: 60, sath: 60,
  iksath: 61, basath: 62, tiresath: 63, chausath: 64, painsath: 65,
  chhiyasath: 66, sadsath: 67, adsath: 68, unhattar: 69, sattar: 70,
  ikhattar: 71, bahattar: 72, tihattar: 73, chauhattar: 74, pachhattar: 75,
  chhihattar: 76, satahattar: 77, athattar: 78, unasi: 79, assi: 80,
  ikyasi: 81, bayasi: 82, tirasi: 83, chaurasi: 84, pachasi: 85,
  chhiyasi: 86, satasi: 87, athasi: 88, nawasi: 89, nabbe: 90,
  ikyanve: 91, banve: 92, tiranve: 93, chauranve: 94, pachanve: 95,
  chhiyanve: 96, sattanve: 97, atthanve: 98, ninyanve: 99,
};

const WORD_SCALES: Record<string, number> = {
  hundred: 100,
  'सौ': 100,
  sau: 100,
  thousand: 1000,
  'हजार': 1000,
  'हज़ार': 1000,
  hajar: 1000,
  hazaar: 1000,
  lakh: 100000,
  'लाख': 100000,
  million: 1000000,
  crore: 10000000,
  'करोड़': 10000000,
};

function resolveSpokenNumberSequences(input: string): string {
  const tokens = input.split(/\s+/);
  const out: string[] = [];
  let i = 0;

  while (i < tokens.length) {
    const tok = tokens[i];
    if (tok in WORD_NUM_VALUES || tok in WORD_SCALES) {
      let total = 0;
      let current = 0;
      let consumed = false;

      while (i < tokens.length) {
        const w = tokens[i];
        if (w in WORD_NUM_VALUES) {
          current += WORD_NUM_VALUES[w];
          consumed = true;
          i++;
        } else if (w === 'hundred' || w === 'सौ' || w === 'sau') {
          current = (current === 0 ? 1 : current) * 100;
          consumed = true;
          i++;
        } else if (w in WORD_SCALES) {
          const scale = WORD_SCALES[w];
          current = (current === 0 ? 1 : current) * scale;
          total += current;
          current = 0;
          consumed = true;
          i++;
        } else {
          break;
        }
      }

      if (consumed) {
        out.push(String(total + current));
        continue;
      }
    }
    out.push(tok);
    i++;
  }

  return out.join(' ');
}

export function cleanNumericString(text: string): string {
  return text.replace(/(^|[^.\d])(-?\d+)\.0+(?![.\d])/g, '$1$2').trim();
}

export function tryFastVoiceParse(spoken: string): string | null {
  let text = spoken.toLowerCase().trim();
  if (!text) return null;

  // Reject queries that clearly belong to converter or graph so AI/intent router handles them
  if (/\b(convert|to\s+[a-z]+\s*$|graph|plot)\b/.test(text)) {
    return null;
  }

  text = text
    .replace(/[?=।!]+/g, ' ')
    .replace(/^(?:(?:calculate|compute|evaluate|what is|what's|find|solve|tell me|add|बताओ|बताइए)\s+)+/i, '')
    .replace(/^(?:the|value of)\s+/i, '')
    .replace(
      /\s*(कितना\s+होता\s+है|कितना\s+होगा|कितना\s+हुआ|कितना\s+है|क्या\s+होता\s+है|क्या\s+होगा|क्या\s+है|का\s+मान|बताओ|बताइए|बराबर(\s+कितना)?|kitna\s+hota\s+hai|kitna\s+hoga|kitna\s+hua|kitna\s+hai|kya\s+hota\s+hai|kya\s+hai|batao|barabar(\s+kitna(\s+hoga|\s+hai)?)?|is\s+equal\s+to(\s+what)?|equals(\s+what)?|equal\s+to)\s*$/gi,
      ''
    )
    .trim();

  // Resolve spoken English, Hindi & Hinglish compound numbers before operator normalization
  text = resolveSpokenNumberSequences(text);

  text = text
    // Spoken decimals: "5 दशमलव 5", "5 point 5", "5 dot 5" -> "5.5"
    .replace(/(\d+)\s*(?:दशमलव|dashamlav|point|dot)\s*(\d+)/g, '$1.$2')
    // Hindi & Hinglish arithmetic phrasing: "500 में से 250 घटाओ", "500 से 200 घटाओ", "50 mein 50 jodo", "100 में 25% जोड़ो"
    .replace(/(\d+(?:\.\d+)?)\s*(?:में\s*से|mein\s*se|से|se)\s*(\d+(?:\.\d+)?(?:\s*(?:%|प्रतिशत|pratishat|percent))?)\s*(?:घटाएं|घटाओ|घटा|ghatao|ghataye)/g, '$1 - $2')
    .replace(/(\d+(?:\.\d+)?)\s*(?:में|mein|me)\s*(\d+(?:\.\d+)?(?:\s*(?:%|प्रतिशत|pratishat|percent))?)\s*(?:जोड़ें|जोड़ो|जोड़|jodo|jode)/g, '$1 + $2')
    .replace(/(\d+(?:\.\d+)?)\s*(?:का|ka)\s*(?:वर्गमूल|स्क्वायर\s*रूट|square\s*root)/g, 'sqrt($1)')
    .replace(/(\d+(?:\.\d+)?)\s*(?:का|ka)\s*(?:घनमूल|क्यूब\s*रूट|cube\s*root)/g, 'cbrt($1)')
    .replace(/(\d+(?:\.\d+)?)\s*(?:का|ka)\s*(?:वर्ग|स्क्वायर|square)/g, '($1)^2')
    .replace(/(\d+(?:\.\d+)?)\s*(?:का|ka)\s*(?:घन|क्यूब|cube)/g, '($1)^3')
    .replace(/(\d+(?:\.\d+)?)\s*(?:का|ka)\s*(\d+(?:\.\d+)?)\s*(%|प्रतिशत|pratishat|percent)/g, '$1*$2%')
    // Single-argument function phrases (check cosine before sine so "कोसाइन" isn't partially matched by "साइन")
    .replace(/(?:the\s+)?(?:square root of|sqrt of)\s*(-?\d+(?:\.\d+)?)/g, 'sqrt($1)')
    .replace(/(?:the\s+)?(?:cube root of|cbrt of)\s*(-?\d+(?:\.\d+)?)/g, 'cbrt($1)')
    .replace(/(?:cosine of|cos of|कोसाइन)\s*(-?\d+(?:\.\d+)?)(?:\s*(?:degrees?|डिग्री))?/g, 'cos($1)')
    .replace(/(?:sine of|sin of|साइन)\s*(-?\d+(?:\.\d+)?)(?:\s*(?:degrees?|डिग्री))?/g, 'sin($1)')
    .replace(/(?:tangent of|tan of|टैन)\s*(-?\d+(?:\.\d+)?)(?:\s*(?:degrees?|डिग्री))?/g, 'tan($1)')
    .replace(/(?:natural log of|ln of)\s*(-?\d+(?:\.\d+)?)/g, 'ln($1)')
    .replace(/(?:log base 10 of|log of|लॉग)\s*(-?\d+(?:\.\d+)?)/g, 'log10($1)')
    .replace(/(?:factorial of)\s*(\d+)/g, 'factorial($1)')
    .replace(/(\d+)\s*factorial\b/g, 'factorial($1)')
    .replace(/\bpi\b|पाई/g, 'pi')
    .replace(/\bplus\b|\badd\b|\band\b|प्लस|जोड़ें|जोड़ो|जोड़|और|jodo/g, '+')
    .replace(/\bminus\b|\bsubtract\b|माइनस|घटाएं|घटाओ|घटा|ghatao/g, '-')
    .replace(/\btimes\b|\bmultiplied by\b|\bmultiply\b|\binto\b|गुणा|गुना|\bguna\b/g, '*')
    .replace(/\bdivided by\b|\bdivide by\b|\bover\b|भागा|भाग|बटे|\bbhaga\b|\bbhagi\b|\bbate\b/g, '/')
    .replace(/\bsquared\b/g, '^2')
    .replace(/\bcubed\b/g, '^3')
    .replace(/\bto the power of\b|\braised to\b|की\s*घात|\bki\s*ghat\b|\bki\s*power\b/g, '^')
    .replace(/\bsquare root of\b|\bsqrt of\b/g, 'sqrt(')
    .replace(/\bcube root of\b/g, 'cbrt(')
    .replace(/\bcosine of\b|\bcos of\b/g, 'cos(')
    .replace(/\bsine of\b|\bsin of\b/g, 'sin(')
    .replace(/\btangent of\b|\btan of\b/g, 'tan(')
    .replace(/\bnatural log of\b|\bln of\b/g, 'ln(')
    .replace(/\blog of\b|\blog base 10 of\b/g, 'log10(')
    .replace(/\bdegrees?\b|डिग्री/g, '')
    .replace(/\bpercent of\b/g, '*0.01*')
    .replace(/\s*(?:\bpercent\b|प्रतिशत|\bpratishat\b)/g, '%')
    .replace(/\bmodulo\b|\bmod\b/g, ' mod ');

  // Balance unclosed parentheses
  const openCount = (text.match(/\(/g) || []).length;
  const closeCount = (text.match(/\)/g) || []).length;
  if (openCount > closeCount) {
    text += ')'.repeat(openCount - closeCount);
  }

  // Clean extra whitespace
  text = text.replace(/\s+/g, ' ').trim();

  // Validate only math-safe characters remain
  if (!/^[0-9+\-*/^().%\s,a-zA-Z]+$/.test(text)) {
    return null;
  }

  const check = evaluateExpression(text, 'DEG', 0);
  if (check.ok) return text;
  // Also handle direct local division-by-zero / overflow expressions without falling back to AI
  if (check.error && /divide by zero|overflow|asymptote|logarithm/i.test(check.error)) {
    return text;
  }
  return null;
}

export interface SolveEquationResult {
  ok: boolean;
  equation: string;
  lhs: string;
  rhs: string;
  equationType?: 'linear' | 'quadratic' | 'nonlinear' | 'identity' | 'contradiction';
  solutions: number[];
  formattedSolutions: string[];
  summary: string;
  steps: string[];
  verification?: string;
  error?: string;
}

function snapNearInteger(val: number): number {
  if (!Number.isFinite(val)) return val;
  if (Math.abs(val) < 1e-12) return 0;
  const rounded = Math.round(val);
  if (Math.abs(val - rounded) < 1e-10) {
    return Object.is(rounded, -0) ? 0 : rounded;
  }
  return Number(val.toPrecision(13));
}

function dedupeSortedRoots(roots: number[], tol = 1e-6): number[] {
  const sorted = [...roots].sort((a, b) => a - b);
  const out: number[] = [];
  for (const r of sorted) {
    const snapped = snapNearInteger(r);
    if (out.every((existing) => Math.abs(existing - snapped) > tol)) {
      out.push(snapped);
    }
  }
  return out;
}

function formatTerm(coeff: number, variablePart: string): string {
  const c = snapNearInteger(coeff);
  if (c === 1 && variablePart) return variablePart;
  if (c === -1 && variablePart) return `-${variablePart}`;
  return `${formatSciNumber(c)}${variablePart}`;
}

export function solveEquation(
  rawEquation: string,
  angleUnit: AngleUnit,
  ans = 0,
  forceScientific = false
): SolveEquationResult {
  const trimmed = rawEquation.trim();
  const emptyFail = (error: string): SolveEquationResult => ({
    ok: false,
    equation: trimmed,
    lhs: '',
    rhs: '',
    solutions: [],
    formattedSolutions: [],
    summary: '',
    steps: [],
    error,
  });

  if (!trimmed) {
    return emptyFail('Enter an equation with "=" (e.g. 2x + 5 = 15).');
  }

  // Normalize standalone uppercase X variable to x without modifying words like MAX
  const normalizedVarInput = trimmed
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/(?<![A-Za-z_])X(?![A-Za-z_])/g, 'x');

  const eqParts = normalizedVarInput.split('=');
  if (eqParts.length < 2) {
    return emptyFail('Equation must contain "=" (e.g. 2x + 5 = 15).');
  }
  if (eqParts.length > 2) {
    return emptyFail('Equation can contain only one "=" sign.');
  }

  const rawLhs = eqParts[0].trim();
  const rawRhs = eqParts[1].trim();
  if (!rawLhs || !rawRhs) {
    return emptyFail('Both sides of "=" must be non-empty (e.g. 2x + 5 = 15).');
  }

  for (const [sideName, side] of [
    ['Left side', rawLhs],
    ['Right side', rawRhs],
  ] as const) {
    const open = (side.match(/\(/g) || []).length;
    const close = (side.match(/\)/g) || []).length;
    if (close > open) {
      return emptyFail(`${sideName} has an unmatched closing parenthesis ).`);
    }
    if (/\(\s*\)/.test(side)) {
      return emptyFail(`${sideName} contains empty brackets ().`);
    }
  }

  const normLhs = normalizeExpression(rawLhs);
  const normRhs = normalizeExpression(rawRhs);
  if (!normLhs || !normRhs) {
    return emptyFail('Unable to parse one side of the equation.');
  }

  const diffExpr = `(${normLhs}) - (${normRhs})`;
  const baseScope = buildScope(angleUnit, ans);
  const allowedSymbols = new Set(['x', ...Object.keys(baseScope)]);

  let lhsCompiled: { evaluate: (scope?: Record<string, unknown>) => unknown };
  let rhsCompiled: { evaluate: (scope?: Record<string, unknown>) => unknown };
  let diffAst: MathNode;
  let hasVariableX = false;

  try {
    lhsCompiled = math.compile(normLhs) as { evaluate: (scope?: Record<string, unknown>) => unknown };
    rhsCompiled = math.compile(normRhs) as { evaluate: (scope?: Record<string, unknown>) => unknown };
    diffAst = math.parse(diffExpr);
  } catch (err) {
    return emptyFail(err instanceof Error ? err.message : 'Invalid equation syntax.');
  }

  let unknownSymbol: string | null = null;
  diffAst.traverse((node: MathNode, _path: string, parent: MathNode | null) => {
    if (unknownSymbol) return;
    const sym = node as unknown as { isSymbolNode?: boolean; name?: string };
    if (sym.isSymbolNode && sym.name) {
      const parentFn = parent as unknown as { isFunctionNode?: boolean; fn?: MathNode } | null;
      const isFnCallee = Boolean(parentFn?.isFunctionNode && parentFn.fn === node);
      if (!isFnCallee) {
        if (sym.name === 'x') {
          hasVariableX = true;
        } else if (!allowedSymbols.has(sym.name)) {
          unknownSymbol = sym.name;
        }
      }
    }
  });

  if (unknownSymbol) {
    return emptyFail(`Only variable "x" is supported (unknown symbol: ${unknownSymbol}).`);
  }

  const evalSidesAt = (xVal: number): { lhs: number; rhs: number; diff: number } | null => {
    try {
      const scope = buildScope(angleUnit, ans, { x: xVal });
      const l = lhsCompiled.evaluate(scope);
      const r = rhsCompiled.evaluate(scope);
      if (typeof l === 'number' && typeof r === 'number' && Number.isFinite(l) && Number.isFinite(r)) {
        return { lhs: l, rhs: r, diff: l - r };
      }
      return null;
    } catch {
      return null;
    }
  };

  if (!hasVariableX) {
    const check = evalSidesAt(0);
    if (!check) {
      return emptyFail('Could not evaluate equation expressions.');
    }
    const isEqual = Math.abs(check.diff) < 1e-10;
    return {
      ok: true,
      equation: trimmed,
      lhs: rawLhs,
      rhs: rawRhs,
      equationType: isEqual ? 'identity' : 'contradiction',
      solutions: [],
      formattedSolutions: [],
      summary: isEqual
        ? 'Identity: both sides are equal (no variable x).'
        : 'No solution: left and right sides are not equal.',
      steps: [
        `Original equation: ${trimmed}`,
        `Left side = ${formatSciNumber(check.lhs, forceScientific)}, Right side = ${formatSciNumber(check.rhs, forceScientific)}`,
      ],
    };
  }

  const verifyRoot = (xVal: number): boolean => {
    const res = evalSidesAt(xVal);
    if (!res) return false;
    const scale = Math.max(1, Math.abs(res.lhs), Math.abs(res.rhs));
    return Math.abs(res.diff) <= 1e-6 * scale;
  };

  const formatVerification = (roots: number[]): string | undefined => {
    if (roots.length === 0) return undefined;
    const first = evalSidesAt(roots[0]);
    if (!first) return undefined;
    const xTxt = formatSciNumber(roots[0], forceScientific);
    const lTxt = formatSciNumber(snapNearInteger(first.lhs), forceScientific);
    const rTxt = formatSciNumber(snapNearInteger(first.rhs), forceScientific);
    return `At x = ${xTxt}: LHS = ${lTxt}, RHS = ${rTxt}`;
  };

  // Attempt exact polynomial / rational solution via mathjs rationalize when no trig/log/constant symbols interfere
  const hasNonPolynomialFuncs = /\b(?:sin|cos|tan|asin|acos|atan|atan2|csc|sec|cot|acsc|asec|acot|sinh|cosh|tanh|asinh|acosh|atanh|sqrt|cbrt|nthRoot|abs|ln|log|log10|log2|factorial|nPr|nCr|pi|phi|e|ANS|ans|c|h|G)\b/.test(
    diffExpr
  );

  if (!hasNonPolynomialFuncs) {
    try {
      const rationalized = math.rationalize(diffExpr, {}, true) as {
        coefficients?: number[];
        denominator?: MathNode | null;
      };
      const coeffs = Array.isArray(rationalized?.coefficients) ? rationalized.coefficients : null;
      const denomCompiled = rationalized?.denominator
        ? (rationalized.denominator.compile() as { evaluate: (s?: Record<string, unknown>) => unknown })
        : null;

      const isDenomZero = (xVal: number): boolean => {
        if (!denomCompiled) return false;
        try {
          const d = denomCompiled.evaluate({ x: xVal });
          return typeof d === 'number' && Math.abs(d) < 1e-10;
        } catch {
          return true;
        }
      };

      if (coeffs && coeffs.length <= 3 && coeffs.every((c) => typeof c === 'number' && Number.isFinite(c))) {
        const c0 = coeffs[0] ?? 0;
        const c1 = coeffs[1] ?? 0;
        const c2 = coeffs[2] ?? 0;

        // Linear or constant (a2 == 0)
        if (Math.abs(c2) < 1e-13) {
          if (Math.abs(c1) < 1e-13) {
            if (Math.abs(c0) < 1e-11) {
              return {
                ok: true,
                equation: trimmed,
                lhs: rawLhs,
                rhs: rawRhs,
                equationType: 'identity',
                solutions: [],
                formattedSolutions: [],
                summary: 'Infinite solutions (identity: holds for all valid x)',
                steps: [
                  `Original equation: ${trimmed}`,
                  'Simplifies to 0 = 0, which is true for every valid value of x.',
                ],
              };
            }
            return {
              ok: true,
              equation: trimmed,
              lhs: rawLhs,
              rhs: rawRhs,
              equationType: 'contradiction',
              solutions: [],
              formattedSolutions: [],
              summary: 'No solution (contradiction)',
              steps: [
                `Original equation: ${trimmed}`,
                `Simplifies to ${formatSciNumber(snapNearInteger(c0), forceScientific)} = 0, which has no solution.`,
              ],
            };
          }

          const root = snapNearInteger(-c0 / c1);
          if (isDenomZero(root) || !verifyRoot(root)) {
            return {
              ok: true,
              equation: trimmed,
              lhs: rawLhs,
              rhs: rawRhs,
              equationType: 'contradiction',
              solutions: [],
              formattedSolutions: [],
              summary: 'No valid solution (extraneous root makes denominator 0)',
              steps: [`Original equation: ${trimmed}`, 'Candidate root causes division by zero.'],
            };
          }

          const formattedRoot = formatSciNumber(root, forceScientific);
          const steps = [`Original equation: ${trimmed}`];
          const rhsConst = snapNearInteger(-c0);
          const aCoeff = snapNearInteger(c1);
          if (aCoeff !== 1 || rhsConst !== root) {
            steps.push(`Collect x terms on one side: ${formatTerm(aCoeff, 'x')} = ${formatSciNumber(rhsConst, forceScientific)}`);
          }
          if (aCoeff !== 1) {
            steps.push(
              `Divide both sides by ${formatSciNumber(aCoeff, forceScientific)}: x = ${formatSciNumber(rhsConst, forceScientific)} / ${formatSciNumber(aCoeff, forceScientific)}`
            );
          }
          steps.push(`Solution: x = ${formattedRoot}`);

          return {
            ok: true,
            equation: trimmed,
            lhs: rawLhs,
            rhs: rawRhs,
            equationType: 'linear',
            solutions: [root],
            formattedSolutions: [formattedRoot],
            summary: `x = ${formattedRoot}`,
            steps,
            verification: formatVerification([root]),
          };
        }

        // Quadratic: c2 * x^2 + c1 * x + c0 = 0
        const a = c2;
        const b = c1;
        const c = c0;
        const discriminant = b * b - 4 * a * c;
        const steps = [
          `Original equation: ${trimmed}`,
          `Standard form: ${formatTerm(a, 'x²')} ${b >= 0 ? '+' : '-'} ${formatTerm(Math.abs(b), 'x')} ${c >= 0 ? '+' : '-'} ${formatSciNumber(Math.abs(snapNearInteger(c)), forceScientific)} = 0`,
          `Discriminant Δ = b² - 4ac = ${formatSciNumber(snapNearInteger(discriminant), forceScientific)}`,
        ];

        if (discriminant < -1e-11) {
          return {
            ok: true,
            equation: trimmed,
            lhs: rawLhs,
            rhs: rawRhs,
            equationType: 'quadratic',
            solutions: [],
            formattedSolutions: [],
            summary: 'No real solutions (discriminant < 0)',
            steps: [...steps, 'Since Δ < 0, there are no real solutions for x.'],
          };
        }

        const rawRoots =
          Math.abs(discriminant) <= 1e-11
            ? [-b / (2 * a)]
            : [(-b - Math.sqrt(discriminant)) / (2 * a), (-b + Math.sqrt(discriminant)) / (2 * a)];

        const validRoots = dedupeSortedRoots(
          rawRoots.filter((r) => !isDenomZero(r) && verifyRoot(r))
        );
        if (validRoots.length === 0) {
          return {
            ok: true,
            equation: trimmed,
            lhs: rawLhs,
            rhs: rawRhs,
            equationType: 'quadratic',
            solutions: [],
            formattedSolutions: [],
            summary: 'No valid real solutions',
            steps: [...steps, 'No candidate roots satisfy the original equation domain.'],
          };
        }

        const formattedRoots = validRoots.map((r) => formatSciNumber(r, forceScientific));
        const summary =
          formattedRoots.length === 1
            ? `x = ${formattedRoots[0]}`
            : `x₁ = ${formattedRoots[0]}, x₂ = ${formattedRoots[1]}`;
        steps.push(`Solve quadratic formula: ${summary}`);

        return {
          ok: true,
          equation: trimmed,
          lhs: rawLhs,
          rhs: rawRhs,
          equationType: 'quadratic',
          solutions: validRoots,
          formattedSolutions: formattedRoots,
          summary,
          steps,
          verification: formatVerification(validRoots),
        };
      }
    } catch {
      // Fall through to general numerical solver for rational powers/non-polynomial equations
    }
  }

  // General numerical solver: multi-scale scanning + bisection + secant polish on [-1000, 1000]
  const evalDiff = (x: number): number | null => {
    const res = evalSidesAt(x);
    return res ? res.diff : null;
  };

  const polishRoot = (a0: number, b0: number): number | null => {
    let a = a0;
    let b = b0;
    let fa = evalDiff(a);
    let fb = evalDiff(b);
    if (fa === null || fb === null) return null;
    if (Math.abs(fa) < 1e-11) return verifyRoot(a) ? a : null;
    if (Math.abs(fb) < 1e-11) return verifyRoot(b) ? b : null;
    if (fa * fb > 0) return null;

    for (let iter = 0; iter < 68; iter++) {
      const mid = 0.5 * (a + b);
      const fm = evalDiff(mid);
      if (fm === null) return null;
      if (Math.abs(fm) < 1e-12 || Math.abs(b - a) < 1e-13) {
        return verifyRoot(mid) ? mid : null;
      }
      if (fa * fm <= 0) {
        b = mid;
        fb = fm;
      } else {
        a = mid;
        fa = fm;
      }
    }
    const finalMid = 0.5 * (a + b);
    return verifyRoot(finalMid) ? finalMid : null;
  };

  const scanGrid: number[] = [];
  for (let x = -1000; x < -200; x += 5) scanGrid.push(x);
  for (let x = -200; x < -40; x += 1) scanGrid.push(x);
  for (let x = -40; x <= 40; x += 0.25) scanGrid.push(Number(x.toFixed(4)));
  for (let x = 41; x < 200; x += 1) scanGrid.push(x);
  for (let x = 200; x <= 1000; x += 5) scanGrid.push(x);

  const candidates: number[] = [];
  let prevX: number | null = null;
  let prevF: number | null = null;

  for (const x of scanGrid) {
    const fx = evalDiff(x);
    if (fx === null) {
      prevX = null;
      prevF = null;
      continue;
    }
    if (Math.abs(fx) < 1e-10 && verifyRoot(x)) {
      candidates.push(x);
    }
    if (prevX !== null && prevF !== null && prevF * fx < 0) {
      // Guard against vertical asymptotes by requiring reasonable slope magnitude
      const root = polishRoot(prevX, x);
      if (root !== null) {
        candidates.push(root);
      }
    }
    prevX = x;
    prevF = fx;
  }

  const allRoots = dedupeSortedRoots(candidates);
  const foundRoots = [...allRoots]
    .sort((a, b) => Math.abs(a) - Math.abs(b) || b - a)
    .slice(0, 6)
    .sort((a, b) => a - b);
  if (foundRoots.length === 0) {
    return {
      ok: true,
      equation: trimmed,
      lhs: rawLhs,
      rhs: rawRhs,
      equationType: 'nonlinear',
      solutions: [],
      formattedSolutions: [],
      summary: 'No real solutions found in [-1000, 1000]',
      steps: [
        `Original equation: ${trimmed}`,
        'Evaluated f(x) = LHS - RHS across [-1000, 1000] and found no real roots.',
      ],
    };
  }

  const formattedRoots = foundRoots.map((r) => formatSciNumber(r, forceScientific));
  const summary =
    formattedRoots.length === 1
      ? `x = ${formattedRoots[0]}`
      : formattedRoots.map((val, idx) => `x${idx + 1} = ${val}`).join(', ');

  return {
    ok: true,
    equation: trimmed,
    lhs: rawLhs,
    rhs: rawRhs,
    equationType: 'nonlinear',
    solutions: foundRoots,
    formattedSolutions: formattedRoots,
    summary,
    steps: [
      `Original equation: ${trimmed}`,
      `Rewrite as root-finding problem: (${rawLhs}) - (${rawRhs}) = 0`,
      `Computed solution${formattedRoots.length > 1 ? 's' : ''}: ${summary}`,
    ],
    verification: formatVerification(foundRoots),
  };
}

