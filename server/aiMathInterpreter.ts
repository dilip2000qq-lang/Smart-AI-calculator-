import type { GoogleGenAI, ThinkingLevel as ThinkingLevelEnum, Type as SchemaTypeEnum } from '@google/genai';

export type AngleUnit = 'DEG' | 'RAD' | 'GRAD';

export interface ConversationMessage {
  role: 'user' | 'assistant';
  text: string;
}

export interface VoiceIntentResult {
  action:
    | 'calculate'
    | 'convert'
    | 'graph'
    | 'clear'
    | 'memory_add'
    | 'memory_recall'
    | 'memory_clear'
    | 'reply';
  replyLanguage: 'en' | 'hi';
  expression?: string;
  conversionCategory?: string;
  conversionValue?: number;
  conversionFrom?: string;
  conversionTo?: string;
  graphExpression?: string;
  spokenSummary: string;
  ttsSummary?: string;
  steps?: string[];
  finalAnswer?: string;
}

export interface TranscribeAudioInput {
  ai: GoogleGenAI;
  ThinkingLevel: typeof ThinkingLevelEnum;
  audioBase64: string;
  audioMimeType: string;
  preferredLanguage?: 'en' | 'hi';
}

export interface InterpretQuestionInput {
  ai: GoogleGenAI;
  ThinkingLevel: typeof ThinkingLevelEnum;
  Type: typeof SchemaTypeEnum;
  transcript: string;
  angleUnit: AngleUnit;
  ans: number;
  conversationHistory: ConversationMessage[];
}

const MODEL_CACHE_TTL_MS = 30 * 60_000;
const TRANSCRIBE_TIMEOUT_MS = 20_000;
const SINGLE_CALL_TIMEOUT_MS = 28_000;
const SUBSTEP_CALL_TIMEOUT_MS = 24_000;

// Verified supported multimodal models from Gemini API docs / @google/genai skill registry
const TRANSCRIPTION_MODEL_CANDIDATES = [
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
  'gemini-2.5-flash',
] as const;

const INTERPRET_MODEL_CANDIDATES = [
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
  'gemini-2.5-flash',
] as const;

let cachedTranscribeModel: { model: string; expiresAt: number } | null = null;
let cachedInterpretModel: { model: string; expiresAt: number } | null = null;

export function resetModelResolutionCache(): void {
  cachedTranscribeModel = null;
  cachedInterpretModel = null;
}

function supportsThinkingLevel(model: string): boolean {
  return model === 'gemini-4-hydrogen' || model === 'gemini-3.1-flash-lite';
}

function isTimeoutError(err: unknown): boolean {
  const anyErr = err as { name?: string; message?: string };
  const msg = (err instanceof Error ? err.message : String(err ?? '')).toLowerCase();
  return anyErr?.name === 'AbortError' || msg.includes('timed out') || msg.includes('timeout');
}

function sanitizeLogText(raw: string): string {
  return raw
    .replace(/AIza[0-9A-Za-z_-]{16,}/g, '[REDACTED_API_KEY]')
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+/gi, 'Bearer [REDACTED]')
    .replace(/([?&](?:key|api_key|apikey|token|secret|access_token)=)[^&\s"']+/gi, '$1[REDACTED]');
}

export function isModelNotFoundError(err: unknown): boolean {
  const anyErr = err as {
    status?: number;
    code?: number | string;
    cause?: { status?: number; code?: number | string };
    error?: { code?: number | string; status?: string };
    message?: string;
  };
  const status = Number(anyErr?.status ?? anyErr?.code ?? anyErr?.cause?.status ?? anyErr?.error?.code);
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return (
    status === 404 ||
    anyErr?.error?.status === 'NOT_FOUND' ||
    msg.includes('NOT_FOUND') ||
    /\b404\b/.test(msg) ||
    /model .* not found/i.test(msg) ||
    /is not found for API version/i.test(msg) ||
    /not supported for generateContent/i.test(msg)
  );
}

export function isUnsupportedAudioOrArgError(err: unknown): boolean {
  const anyErr = err as { status?: number; code?: number | string; error?: { code?: number | string; status?: string } };
  const status = Number(anyErr?.status ?? anyErr?.code ?? anyErr?.error?.code);
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return (
    status === 400 ||
    anyErr?.error?.status === 'INVALID_ARGUMENT' ||
    msg.includes('INVALID_ARGUMENT') ||
    /unsupported.*mime|mime.*not supported|invalid argument/i.test(msg)
  );
}

export function isQuotaExhaustedError(err: unknown): boolean {
  const anyErr = err as { status?: number; code?: number | string; error?: { code?: number | string; status?: string } };
  const status = Number(anyErr?.status ?? anyErr?.code ?? anyErr?.error?.code);
  const msg = (err instanceof Error ? err.message : String(err ?? '')).toLowerCase();
  return (
    status === 429 ||
    anyErr?.error?.status === 'RESOURCE_EXHAUSTED' ||
    msg.includes('resource_exhausted') ||
    msg.includes('quota')
  );
}

export function isTransientGeminiError(err: unknown): boolean {
  const anyErr = err as { status?: number; code?: number | string; name?: string; error?: { code?: number | string } };
  const status = Number(anyErr?.status ?? anyErr?.code ?? anyErr?.error?.code);
  const msg = (err instanceof Error ? err.message : String(err ?? '')).toLowerCase();
  // Do not retry 429 RESOURCE_EXHAUSTED rapidly; retrying worsens RPM quota limits.
  if (isQuotaExhaustedError(err)) {
    return false;
  }
  if (status === 500 || status === 502 || status === 503 || status === 504) {
    return true;
  }
  if (anyErr?.name === 'AbortError' || msg.includes('timed out') || msg.includes('timeout')) {
    return true;
  }
  return /overloaded|unavailable|econnreset|etimedout|fetch failed|network/i.test(msg);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function withTimeoutAndRetry<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  options: { timeoutMs: number; maxRetries?: number; baseDelayMs?: number }
): Promise<T> {
  const maxRetries = options.maxRetries ?? 1;
  const baseDelayMs = options.baseDelayMs ?? 450;

  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error(`Upstream AI request timed out after ${options.timeoutMs}ms.`));
        }, options.timeoutMs);
      });
      return await Promise.race([operation(controller.signal), timeoutPromise]);
    } catch (err) {
      lastError = err;
      if (
        isModelNotFoundError(err) ||
        isTimeoutError(err) ||
        attempt >= maxRetries ||
        !isTransientGeminiError(err)
      ) {
        throw err;
      }
      const jitter = Math.floor(Math.random() * 200);
      await sleep(baseDelayMs * Math.pow(2, attempt) + jitter);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }
  throw lastError;
}

export function stripTrailingDotZero(text: string): string {
  return text.replace(/(^|[^.\d])(-?\d+)\.0+(?![.\d])/g, '$1$2');
}

export function buildTtsFriendlySummary(text: string, maxChars = 600): string {
  const cleaned = stripTrailingDotZero(text)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[*_`#]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length <= maxChars) return cleaned;

  const sliced = cleaned.slice(0, maxChars);
  const lastStop = Math.max(
    sliced.lastIndexOf('. '),
    sliced.lastIndexOf('। '),
    sliced.lastIndexOf('? '),
    sliced.lastIndexOf('! ')
  );
  if (lastStop > maxChars * 0.45) {
    return sliced.slice(0, lastStop + 1).trim();
  }
  return `${sliced.trim()}...`;
}

export function safeParseGeminiJson<T extends Record<string, unknown>>(rawText: string): T | null {
  let cleaned = (rawText || '').trim();
  if (!cleaned) return null;

  // Strip optional markdown code fences
  const fenceMatch = cleaned.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenceMatch) {
    cleaned = fenceMatch[1].trim();
  }

  // Extract outermost JSON object if extra prose wrapped it
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    cleaned = cleaned.slice(firstBrace, lastBrace + 1);
  }

  // Escape unescaped LaTeX commands whose first letter overlaps JSON escapes (\f, \t, \b, \r, \n)
  const latexProtected = cleaned.replace(
    /(?<!\\)\\(?=frac|forall|fbox|times|theta|tau|tan|text|to\b|beta|binom|bar|begin|bmod|nabla|neq|nu\b|rho|right|rangle)/g,
    '\\\\'
  );

  try {
    return JSON.parse(latexProtected) as T;
  } catch {
    // Repair remaining invalid JSON backslashes from LaTeX expressions (\sqrt, \alpha, \pi, etc.)
    const repaired = latexProtected.replace(/\\(?!["\\/bfnrtu])/g, '\\\\');
    try {
      return JSON.parse(repaired) as T;
    } catch {
      return null;
    }
  }
}

export function isComplexMathQuestion(transcript: string): boolean {
  const text = transcript.trim();
  if (!text) return false;
  const wordCount = text.split(/\s+/).filter(Boolean).length;
  if (text.length >= 130 || wordCount >= 22) return true;

  // Multiple explicit sub-parts or multi-clause math prompts
  const questionMarks = (text.match(/\?/g) || []).length;
  if (questionMarks >= 2) return true;
  if (/(?:^|\s)(?:\(?[a-d1-4][).:]|\bstep\b|\bpart\b)/i.test(text) && wordCount >= 10) {
    return true;
  }

  const complexKeywords =
    /\b(step[\s-]*by[\s-]*step|explain|derive|derivation|proof|prove|solve|equation|quadratic|polynomial|system of|simultaneous|integral|integrate|derivative|differentiate|limit|matrix|determinant|eigen|probability|permutation|combination|variance|standard deviation|compound interest|simple interest|profit|loss|speed|distance|velocity|acceleration|train|boat|stream|pipe|cistern|work and time|age of|ratio|proportion|average|triangle|circle|cylinder|cone|sphere|volume|surface area|arithmetic progression|geometric progression|series|sequence|logarithm|inequality|factorize|factorise|roots of|vertex|discriminant|calculus|bayes|binomial)\b/i;
  if (complexKeywords.test(text)) return true;

  const hindiComplexKeywords =
    /(कदम दर कदम|स्टेप बाय स्टेप|समझाओ|सिद्ध करो|हल करो|समीकरण|द्विघात|ब्याज|चक्रवृद्धि|औसत|क्षेत्रफल|आयतन|प्रायिकता|त्रिकोणमिति|अवकलन|समाकलन|अनुपात|लाभ|हानि|चाल|दूरी|समय|मूल निकालो|गुणनखंड)/;
  return hindiComplexKeywords.test(text);
}

export function splitComplexQuestionHeuristically(question: string): string[] {
  const trimmed = question.trim();
  if (!trimmed) return [];

  // 1. Explicit numbered/lettered items like "(1) ... (2) ..." or "1. ... 2. ..." or "(a) ... (b) ..."
  const numberedParts = trimmed
    .split(/(?=(?:^|\n|\s)(?:\(?[1-9]\)|[1-9]\.|[a-d]\)|\([a-d]\))\s+)/i)
    .map((p) => p.trim())
    .filter((p) => p.length > 6);
  if (numberedParts.length >= 2 && numberedParts.length <= 6) {
    return numberedParts;
  }

  // 2. Multiple sentences / question marks
  const sentenceParts = trimmed
    .split(/(?<=[?।.!])\s+/)
    .map((p) => p.trim())
    .filter((p) => p.length > 8);
  if (sentenceParts.length >= 2 && sentenceParts.length <= 5) {
    return sentenceParts;
  }

  // 3. Long comma/and-separated sub-tasks ("Find X, calculate Y, and determine Z")
  const clauseParts = trimmed
    .split(/\s*(?:;|,\s*(?:and\s+)?(?=(?:find|calculate|determine|compute|what|how|also|then|निकालो|बताओ|ज्ञात)))\s*/i)
    .map((p) => p.trim())
    .filter((p) => p.length > 10);
  if (clauseParts.length >= 2 && clauseParts.length <= 5) {
    return clauseParts;
  }

  return [trimmed];
}

function getOrderedCandidates(
  allModels: readonly string[],
  cached: { model: string; expiresAt: number } | null
): string[] {
  if (cached && cached.expiresAt > Date.now() && allModels.includes(cached.model)) {
    return [cached.model, ...allModels.filter((m) => m !== cached.model)];
  }
  return [...allModels];
}

function extractTranscriptText(response: {
  text?: string;
  candidates?: Array<{
    content?: {
      parts?: Array<{
        text?: string;
        audioTranscription?: { text?: string };
      }>;
    };
  }>;
}): string {
  if (typeof response.text === 'string' && response.text.trim()) {
    return response.text.trim();
  }
  const parts = response.candidates?.[0]?.content?.parts;
  if (Array.isArray(parts)) {
    const collected = parts
      .map((p) => p.audioTranscription?.text ?? p.text ?? '')
      .filter((t) => typeof t === 'string' && t.trim().length > 0)
      .join(' ')
      .trim();
    if (collected) return collected;
  }
  return '';
}

export async function transcribeAudioWithFallback(input: TranscribeAudioInput): Promise<string> {
  const { ai, ThinkingLevel, audioBase64, audioMimeType, preferredLanguage } = input;
  const transcribePrompt =
    preferredLanguage === 'hi'
      ? 'Transcribe only clearly spoken words verbatim in their original language (Hindi in Devanagari script, Hinglish, or English). Do not include timestamps or commentary. If no intelligible speech is present, return an empty string.'
      : 'Transcribe only clearly spoken words verbatim in their original language (Hindi, Hinglish, or English) without translation. Do not include timestamps or commentary. If no intelligible speech is present, return an empty string.';

  const audioParts = {
    parts: [
      {
        inlineData: {
          mimeType: audioMimeType,
          data: audioBase64,
        },
      },
      {
        text: transcribePrompt,
      },
    ],
  };

  const candidates = getOrderedCandidates(TRANSCRIPTION_MODEL_CANDIDATES, cachedTranscribeModel);
  let lastModelErr: unknown = null;

  for (const model of candidates) {
    const startedAt = Date.now();
    try {
      const useThinking = supportsThinkingLevel(model);
      const response = await withTimeoutAndRetry(
        (signal) =>
          ai.models.generateContent({
            model,
            contents: audioParts,
            config: useThinking
              ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW }, abortSignal: signal }
              : { abortSignal: signal },
          }),
        { timeoutMs: TRANSCRIBE_TIMEOUT_MS, maxRetries: 1 }
      );

      cachedTranscribeModel = { model, expiresAt: Date.now() + MODEL_CACHE_TTL_MS };
      return extractTranscriptText(
        response as Parameters<typeof extractTranscriptText>[0]
      );
    } catch (err) {
      const errStatus = (err as { status?: number })?.status;
      const errMsg = sanitizeLogText(err instanceof Error ? err.message : String(err));
      const isRecoverable =
        isModelNotFoundError(err) ||
        isUnsupportedAudioOrArgError(err) ||
        isQuotaExhaustedError(err) ||
        isTransientGeminiError(err) ||
        isTimeoutError(err);
      const hasFallback = model !== candidates[candidates.length - 1];
      if (isRecoverable && hasFallback) {
        console.log(
          `[ai:transcribe] model=${model} fallback triggered after ${Date.now() - startedAt}ms (status=${errStatus ?? 'unknown'}): ${errMsg}`
        );
        lastModelErr = err;
        if (cachedTranscribeModel?.model === model) cachedTranscribeModel = null;
        continue;
      }
      if (isRecoverable) {
        lastModelErr = err;
        if (cachedTranscribeModel?.model === model) cachedTranscribeModel = null;
        continue;
      }
      throw err;
    }
  }

  throw lastModelErr ?? new Error('Audio transcription models are currently unavailable.');
}

export async function interpretAudioCommandSinglePass(input: {
  ai: GoogleGenAI;
  ThinkingLevel: typeof ThinkingLevelEnum;
  Type: typeof SchemaTypeEnum;
  audioBase64: string;
  audioMimeType: string;
  angleUnit: AngleUnit;
  ans: number;
  conversationHistory: ConversationMessage[];
}): Promise<{ transcript: string; intent: VoiceIntentResult }> {
  const { ai, ThinkingLevel, Type, audioBase64, audioMimeType, angleUnit, ans, conversationHistory } =
    input;

  const recentContext =
    conversationHistory.length > 0
      ? '\nRecent conversation:\n' +
        conversationHistory
          .slice(-6)
          .map((m) => `${m.role === 'user' ? 'User' : 'Agent'}: ${m.text}`)
          .join('\n')
      : '';

  const audioPart = {
    inlineData: {
      mimeType: audioMimeType,
      data: audioBase64,
    },
  };

  const response = await generateWithInterpretFallback(
    ai,
    (model, signal) => ({
      model,
      contents: {
        parts: [
          audioPart,
          {
            text:
              `Active angle mode: ${angleUnit}. Previous answer (ANS): ${ans}.${recentContext}\n` +
              '1. First transcribe the spoken audio verbatim into "transcript" in its original language (Hindi, Hinglish, or English). If no speech is audible, return transcript="" and action="reply".\n' +
              '2. Interpret the command and fill the structured calculator intent fields accurately.',
          },
        ],
      },
      config: {
        abortSignal: signal,
        systemInstruction:
          'You are a responsive, intelligent conversational AI voice agent built into a scientific calculator.\n' +
          'Understand Hindi, Hinglish, and English audio seamlessly.\n' +
          'Language rule: If the user speaks Hindi or Hinglish, set replyLanguage="hi" and write spokenSummary in natural Hindi (Devanagari script). Otherwise set replyLanguage="en" and write spokenSummary in clear English.\n\n' +
          'Choose the best structured action:\n' +
          '- action="calculate": For direct numeric arithmetic/trig/root/percentage calculations. Return a valid mathjs expression in "expression" and set "spokenSummary" to ONLY the exact numeric result (never ".0").\n' +
          '- action="convert": For unit conversions. Populate conversionValue, conversionFrom, conversionTo, conversionCategory, and set spokenSummary to the converted value and unit.\n' +
          '- action="graph": For plotting f(x). Populate graphExpression in terms of x.\n' +
          '- action="clear" | "memory_add" | "memory_recall" | "memory_clear": For calculator memory/clear commands.\n' +
          '- action="reply": For multi-step word problems, equations, science/math explanations, or greetings. Provide accurate step-by-step steps if complex, and put the concise spoken result in ttsSummary.',
        ...(supportsThinkingLevel(model)
          ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
          : {}),
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            transcript: { type: Type.STRING },
            action: {
              type: Type.STRING,
              enum: [
                'calculate',
                'convert',
                'graph',
                'clear',
                'memory_add',
                'memory_recall',
                'memory_clear',
                'reply',
              ],
            },
            replyLanguage: {
              type: Type.STRING,
              enum: ['en', 'hi'],
            },
            expression: { type: Type.STRING },
            conversionCategory: { type: Type.STRING },
            conversionValue: { type: Type.NUMBER },
            conversionFrom: { type: Type.STRING },
            conversionTo: { type: Type.STRING },
            graphExpression: { type: Type.STRING },
            steps: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            finalAnswer: { type: Type.STRING },
            ttsSummary: { type: Type.STRING },
            spokenSummary: { type: Type.STRING },
          },
          required: ['transcript', 'action', 'replyLanguage', 'spokenSummary'],
        },
      },
    }),
    SINGLE_CALL_TIMEOUT_MS
  );

  const parsed = safeParseGeminiJson<Record<string, unknown>>(response.text ?? '');
  if (!parsed) {
    throw new Error('UNREADABLE_AI_RESPONSE');
  }

  const transcript = typeof parsed.transcript === 'string' ? parsed.transcript.trim() : '';
  if (!transcript) {
    return {
      transcript: '',
      intent: {
        action: 'reply',
        replyLanguage: 'en',
        spokenSummary: '',
      },
    };
  }

  // If spoken question is complex/long or output truncated, run the full complex step solver
  const finishReason = response.candidates?.[0]?.finishReason;
  if (finishReason === 'MAX_TOKENS' || isComplexMathQuestion(transcript)) {
    const complexIntent = await interpretMathOrVoiceCommand({
      ai,
      ThinkingLevel,
      Type,
      transcript,
      angleUnit,
      ans,
      conversationHistory,
    });
    return { transcript, intent: complexIntent };
  }

  const action = (typeof parsed.action === 'string' ? parsed.action : 'reply') as VoiceIntentResult['action'];
  const replyLanguage = normalizeReplyLanguage(transcript, parsed.replyLanguage);
  const spokenSummary =
    typeof parsed.spokenSummary === 'string'
      ? stripTrailingDotZero(parsed.spokenSummary.trim())
      : '';
  const finalAnswer =
    typeof parsed.finalAnswer === 'string' && parsed.finalAnswer.trim()
      ? stripTrailingDotZero(parsed.finalAnswer.trim())
      : undefined;
  const steps = Array.isArray(parsed.steps)
    ? parsed.steps
        .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        .map((s) => stripTrailingDotZero(s.trim()))
    : undefined;
  const ttsSummary =
    typeof parsed.ttsSummary === 'string' && parsed.ttsSummary.trim()
      ? buildTtsFriendlySummary(parsed.ttsSummary)
      : buildTtsFriendlySummary(finalAnswer || spokenSummary);

  return {
    transcript,
    intent: {
      action,
      replyLanguage,
      expression: typeof parsed.expression === 'string' ? parsed.expression : undefined,
      conversionCategory:
        typeof parsed.conversionCategory === 'string' ? parsed.conversionCategory : undefined,
      conversionValue:
        typeof parsed.conversionValue === 'number' && Number.isFinite(parsed.conversionValue)
          ? parsed.conversionValue
          : undefined,
      conversionFrom: typeof parsed.conversionFrom === 'string' ? parsed.conversionFrom : undefined,
      conversionTo: typeof parsed.conversionTo === 'string' ? parsed.conversionTo : undefined,
      graphExpression: typeof parsed.graphExpression === 'string' ? parsed.graphExpression : undefined,
      steps,
      finalAnswer,
      ttsSummary,
      spokenSummary: spokenSummary || finalAnswer || 'Done.',
    },
  };
}

async function generateWithInterpretFallback(
  ai: GoogleGenAI,
  buildParams: (model: string, signal: AbortSignal) => Parameters<GoogleGenAI['models']['generateContent']>[0],
  timeoutMs: number
) {
  const candidates = getOrderedCandidates(INTERPRET_MODEL_CANDIDATES, cachedInterpretModel);
  let lastErr: unknown = null;

  for (const model of candidates) {
    const startedAt = Date.now();
    try {
      const res = await withTimeoutAndRetry(
        (signal) => ai.models.generateContent(buildParams(model, signal)),
        { timeoutMs, maxRetries: 1 }
      );
      cachedInterpretModel = { model, expiresAt: Date.now() + MODEL_CACHE_TTL_MS };
      return res;
    } catch (err) {
      const errStatus = (err as { status?: number })?.status;
      const errMsg = sanitizeLogText(err instanceof Error ? err.message : String(err));
      const isUnsupportedModelThinking =
        isUnsupportedAudioOrArgError(err) && /thinking/i.test(errMsg);
      const isRecoverable =
        isModelNotFoundError(err) ||
        isQuotaExhaustedError(err) ||
        isTransientGeminiError(err) ||
        isTimeoutError(err) ||
        isUnsupportedModelThinking;
      const hasFallback = model !== candidates[candidates.length - 1];
      if (isRecoverable && hasFallback) {
        console.log(
          `[ai:interpret] model=${model} fallback triggered after ${Date.now() - startedAt}ms (status=${errStatus ?? 'unknown'}): ${errMsg}`
        );
        lastErr = err;
        if (cachedInterpretModel?.model === model) cachedInterpretModel = null;
        continue;
      }
      if (isRecoverable) {
        lastErr = err;
        if (cachedInterpretModel?.model === model) cachedInterpretModel = null;
        continue;
      }
      throw err;
    }
  }

  throw lastErr ?? new Error('Gemini interpretation models are currently unavailable.');
}

function normalizeReplyLanguage(transcript: string, candidate?: unknown): 'en' | 'hi' {
  if (/[\u0900-\u097F]/.test(transcript)) return 'hi';
  return candidate === 'hi' ? 'hi' : 'en';
}

async function decomposeIntoSubSteps(
  ai: GoogleGenAI,
  ThinkingLevel: typeof ThinkingLevelEnum,
  Type: typeof SchemaTypeEnum,
  transcript: string
): Promise<string[]> {
  const heuristic = splitComplexQuestionHeuristically(transcript);
  if (heuristic.length >= 2) {
    return heuristic;
  }

  try {
    const res = await generateWithInterpretFallback(
      ai,
      (model, signal) => ({
        model,
        contents: `Break this math problem into 2 to 4 concise sequential sub-steps to solve accurately:\n"${transcript}"`,
        config: {
          abortSignal: signal,
          systemInstruction:
            'Split the given mathematical question into 2 to 4 small, logical sequential sub-problems/steps. Keep all given numbers and units exact.',
          ...(supportsThinkingLevel(model)
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              subSteps: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: ['subSteps'],
          },
        },
      }),
      SUBSTEP_CALL_TIMEOUT_MS
    );

    const parsed = safeParseGeminiJson<{ subSteps?: unknown }>(res.text || '');
    if (Array.isArray(parsed?.subSteps)) {
      const cleaned = parsed.subSteps
        .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        .map((s) => s.trim())
        .slice(0, 4);
      if (cleaned.length >= 2) return cleaned;
    }
  } catch {
    // Fallback to heuristic if decomposition fails
  }

  return heuristic.length > 0 ? heuristic : [transcript];
}

async function solveComplexBySplitting(
  input: InterpretQuestionInput,
  replyLanguage: 'en' | 'hi'
): Promise<VoiceIntentResult> {
  const { ai, ThinkingLevel, Type, transcript, angleUnit, ans } = input;
  const subSteps = await decomposeIntoSubSteps(ai, ThinkingLevel, Type, transcript);
  const solvedSteps: Array<{ prompt: string; explanation: string; result: string }> = [];

  for (let i = 0; i < subSteps.length; i++) {
    const stepPrompt = subSteps[i];
    const priorContext =
      solvedSteps.length > 0
        ? '\nVerified results from earlier steps:\n' +
          solvedSteps.map((s, idx) => `Step ${idx + 1}: ${s.explanation} -> ${s.result}`).join('\n')
        : '';

    const stepRes = await generateWithInterpretFallback(
      ai,
      (model, signal) => ({
        model,
        contents:
          `Original full problem: "${transcript}"\n` +
          `Active angle unit: ${angleUnit}. Calculator ANS: ${ans}.${priorContext}\n` +
          `Now solve ONLY Step ${i + 1} of ${subSteps.length}: "${stepPrompt}"`,
        config: {
          abortSignal: signal,
          systemInstruction:
            'You are a precision mathematics solver. Solve ONLY the requested step accurately with exact arithmetic.\n' +
            `Language: ${replyLanguage === 'hi' ? 'Hindi (Devanagari script)' : 'English'}.\n` +
            'Show clear working in 1-3 short lines and provide the exact result of this step. Write whole numbers as integers (never ".0").',
          ...(supportsThinkingLevel(model)
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              working: { type: Type.STRING },
              stepResult: { type: Type.STRING },
            },
            required: ['working', 'stepResult'],
          },
        },
      }),
      SUBSTEP_CALL_TIMEOUT_MS
    );

    const parsedStep = safeParseGeminiJson<{ working?: unknown; stepResult?: unknown }>(stepRes.text || '');
    if (parsedStep && typeof parsedStep.working === 'string') {
      const working = stripTrailingDotZero(parsedStep.working.trim());
      const result = stripTrailingDotZero(
        typeof parsedStep.stepResult === 'string' ? parsedStep.stepResult.trim() : ''
      );
      solvedSteps.push({ prompt: stepPrompt, explanation: working, result });
    } else if (stepRes.text?.trim()) {
      const raw = stripTrailingDotZero(stepRes.text.trim());
      solvedSteps.push({ prompt: stepPrompt, explanation: raw, result: '' });
    }
  }

  if (solvedSteps.length === 0) {
    throw new Error('Unable to solve multi-step math question.');
  }

  const stepLines = solvedSteps.map((s, idx) => {
    const label = replyLanguage === 'hi' ? `चरण ${idx + 1}` : `Step ${idx + 1}`;
    const resSuffix = s.result && !s.explanation.includes(s.result) ? ` => ${s.result}` : '';
    return `${label}: ${s.explanation}${resSuffix}`;
  });

  const finalResult = solvedSteps[solvedSteps.length - 1].result || solvedSteps[solvedSteps.length - 1].explanation;
  const finalLabel = replyLanguage === 'hi' ? 'अंतिम उत्तर' : 'Final Answer';
  const fullSummary = stripTrailingDotZero(
    `${stepLines.join('\n')}\n${finalLabel}: ${finalResult}`
  );
  const ttsSummary = buildTtsFriendlySummary(
    replyLanguage === 'hi' ? `अंतिम उत्तर ${finalResult}` : `Final answer: ${finalResult}`,
    400
  );

  return {
    action: 'reply',
    replyLanguage,
    steps: stepLines,
    finalAnswer: finalResult,
    spokenSummary: fullSummary,
    ttsSummary,
  };
}

export async function interpretMathOrVoiceCommand(
  input: InterpretQuestionInput
): Promise<VoiceIntentResult> {
  const { ai, ThinkingLevel, Type, transcript, angleUnit, ans, conversationHistory } = input;
  const recentContext =
    conversationHistory.length > 0
      ? '\nRecent conversation:\n' +
        conversationHistory
          .slice(-6)
          .map((m) => `${m.role === 'user' ? 'User' : 'Agent'}: ${m.text}`)
          .join('\n')
      : '';

  const isComplex = isComplexMathQuestion(transcript);
  const replyLanguageHint = normalizeReplyLanguage(transcript);

  // If the question is clearly very long or explicitly multi-part, go straight to step-splitting solver
  if (transcript.length > 600 || splitComplexQuestionHeuristically(transcript).length >= 3) {
    return solveComplexBySplitting(input, replyLanguageHint);
  }

  const systemInstruction = isComplex
    ? 'You are a high-precision mathematical reasoning and scientific calculator AI.\n' +
      'Understand Hindi, Hinglish, and English seamlessly.\n' +
      'Language rule: If the user writes/speaks Hindi or Hinglish, set replyLanguage="hi" and write steps, finalAnswer, and spokenSummary in clear Hindi (Devanagari script). Otherwise set replyLanguage="en" and answer in clear English.\n\n' +
      'For this complex/long mathematical question:\n' +
      '- Solve it carefully and accurately step by step.\n' +
      '- Use action="reply" whenever there are multiple steps, equations, variables, word problems, proofs, calculus, or explanations.\n' +
      '- Only use action="calculate" if it reduces cleanly to a single numeric mathjs expression (no variables like x/y, no equals sign).\n' +
      '- Populate "steps" as a clear numbered array of concise mathematical steps (e.g. "Step 1: ...", "Step 2: ...").\n' +
      '- Populate "finalAnswer" with the exact final result.\n' +
      '- Populate "spokenSummary" with the complete step-by-step solution (one step per line) ending with the Final Answer.\n' +
      '- Populate "ttsSummary" with a brief 1-2 sentence spoken summary of the final answer.\n' +
      '- Always write whole numbers as integers (e.g., "4", never "4.0").'
    : 'You are a responsive, intelligent conversational AI voice agent built into a scientific calculator and utility workspace.\n' +
      'Understand Hindi, Hinglish, and English seamlessly.\n' +
      'Language rule: If the user speaks Hindi or Hinglish, set replyLanguage="hi" and write spokenSummary in natural, conversational Hindi (Devanagari script). Otherwise set replyLanguage="en" and write spokenSummary in clear English.\n\n' +
      'Choose the best structured action:\n' +
      '- action="calculate": ALWAYS use this when the user asks a direct numeric arithmetic or math calculation (e.g. "2 + 2 कितना होता है", "500 plus 250", "sqrt(1728) + sin(45)", "15 का स्क्वायर", "what is 25% of 400"). Return a valid mathjs expression in "expression" (e.g. "2 + 2", "15^2", "400 * 25%"), and set "spokenSummary" to ONLY the exact numeric result (e.g. "4", "750", "225" — never sentences or ".0"). Trig functions sin, cos, tan, asin, acos, atan automatically respect the active angle mode.\n' +
      '- action="convert": When user asks to convert units. Populate conversionValue (number), conversionFrom, conversionTo, and conversionCategory (one of: length, mass, temperature, time, velocity, area, volume, energy, power, pressure, data, angle, frequency). Set spokenSummary to ONLY the converted value and unit.\n' +
      '- action="graph": When user says "plot ...", "graph ...", "ग्राफ बनाओ ...". Populate graphExpression in terms of x.\n' +
      '- action="clear" | "memory_add" | "memory_recall" | "memory_clear": For calculator memory/clear commands.\n' +
      '- action="reply": For word problems, step-by-step math explanations, algebraic equations, greetings, formulas, or follow-ups. Give an accurate, clear answer (and concise steps if helpful). Always write whole numbers as integers (e.g. "4", never "4.0").';

  const response = await generateWithInterpretFallback(
    ai,
    (model, signal) => ({
      model,
      contents: `Active angle mode: ${angleUnit}. Previous answer (ANS): ${ans}.${recentContext}\nCurrent user input: "${transcript}"`,
      config: {
        abortSignal: signal,
        systemInstruction,
        ...(supportsThinkingLevel(model)
          ? {
              thinkingConfig: {
                thinkingLevel: ThinkingLevel.LOW,
              },
            }
          : {}),
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            action: {
              type: Type.STRING,
              enum: [
                'calculate',
                'convert',
                'graph',
                'clear',
                'memory_add',
                'memory_recall',
                'memory_clear',
                'reply',
              ],
            },
            replyLanguage: {
              type: Type.STRING,
              enum: ['en', 'hi'],
            },
            expression: { type: Type.STRING },
            conversionCategory: { type: Type.STRING },
            conversionValue: { type: Type.NUMBER },
            conversionFrom: { type: Type.STRING },
            conversionTo: { type: Type.STRING },
            graphExpression: { type: Type.STRING },
            steps: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            finalAnswer: { type: Type.STRING },
            ttsSummary: { type: Type.STRING },
            spokenSummary: { type: Type.STRING },
          },
          required: ['action', 'replyLanguage', 'spokenSummary'],
        },
      },
    }),
    SINGLE_CALL_TIMEOUT_MS
  );

  const finishReason = response.candidates?.[0]?.finishReason;
  const parsed = safeParseGeminiJson<Record<string, unknown>>(response.text ?? '');

  // If output hit MAX_TOKENS or JSON got truncated/malformed on a complex problem, automatically recover by splitting into smaller steps!
  if ((!parsed || finishReason === 'MAX_TOKENS') && isComplex) {
    return solveComplexBySplitting(input, replyLanguageHint);
  }

  if (!parsed) {
    // Graceful plain-text fallback if model returned readable non-JSON prose
    const fallbackText = stripTrailingDotZero((response.text ?? '').trim());
    if (fallbackText && !fallbackText.startsWith('{')) {
      return {
        action: 'reply',
        replyLanguage: replyLanguageHint,
        spokenSummary: fallbackText,
        ttsSummary: buildTtsFriendlySummary(fallbackText),
      };
    }
    if (isComplex) {
      return solveComplexBySplitting(input, replyLanguageHint);
    }
    throw new Error('UNREADABLE_AI_RESPONSE');
  }

  const action = (typeof parsed.action === 'string' ? parsed.action : 'reply') as VoiceIntentResult['action'];
  const replyLanguage = normalizeReplyLanguage(transcript, parsed.replyLanguage);

  let spokenSummary =
    typeof parsed.spokenSummary === 'string' ? stripTrailingDotZero(parsed.spokenSummary.trim()) : '';

  const steps = Array.isArray(parsed.steps)
    ? parsed.steps
        .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        .map((s) => stripTrailingDotZero(s.trim()))
    : undefined;

  const finalAnswer =
    typeof parsed.finalAnswer === 'string' && parsed.finalAnswer.trim()
      ? stripTrailingDotZero(parsed.finalAnswer.trim())
      : undefined;

  if (steps && steps.length > 0 && (!spokenSummary || spokenSummary.length < steps.join('\n').length * 0.6)) {
    const finalLabel = replyLanguage === 'hi' ? 'अंतिम उत्तर' : 'Final Answer';
    spokenSummary = finalAnswer
      ? `${steps.join('\n')}\n${finalLabel}: ${finalAnswer}`
      : steps.join('\n');
  } else if (!spokenSummary && finalAnswer) {
    spokenSummary = finalAnswer;
  }

  const ttsSummary =
    typeof parsed.ttsSummary === 'string' && parsed.ttsSummary.trim()
      ? buildTtsFriendlySummary(parsed.ttsSummary)
      : buildTtsFriendlySummary(finalAnswer ? `${finalAnswer}` : spokenSummary);

  return {
    action,
    replyLanguage,
    expression: typeof parsed.expression === 'string' ? parsed.expression : undefined,
    conversionCategory:
      typeof parsed.conversionCategory === 'string' ? parsed.conversionCategory : undefined,
    conversionValue:
      typeof parsed.conversionValue === 'number' && Number.isFinite(parsed.conversionValue)
        ? parsed.conversionValue
        : undefined,
    conversionFrom: typeof parsed.conversionFrom === 'string' ? parsed.conversionFrom : undefined,
    conversionTo: typeof parsed.conversionTo === 'string' ? parsed.conversionTo : undefined,
    graphExpression: typeof parsed.graphExpression === 'string' ? parsed.graphExpression : undefined,
    steps,
    finalAnswer,
    ttsSummary,
    spokenSummary: spokenSummary || 'Done.',
  };
}
