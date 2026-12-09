import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const portArgIdx = process.argv.indexOf('--port');
const cliPort = portArgIdx !== -1 ? Number(process.argv[portArgIdx + 1]) : NaN;
const npmPort = Number(process.env.npm_config_port);
const envPort = Number(process.env.PORT);
const isValidPort = (val: number) => Number.isInteger(val) && val > 0 && val <= 65535;
const PORT = isValidPort(cliPort)
  ? cliPort
  : isValidPort(npmPort)
    ? npmPort
    : isValidPort(envPort)
      ? envPort
      : 3000;
const isProd = process.env.NODE_ENV === 'production';

import {
  buildTtsFriendlySummary,
  interpretMathOrVoiceCommand,
  isModelNotFoundError,
  isQuotaExhaustedError,
  transcribeAudioWithFallback,
  withTimeoutAndRetry,
} from './server/aiMathInterpreter.ts';

const VALID_ANGLE_UNITS = new Set(['DEG', 'RAD', 'GRAD'] as const);
const VALID_SPEAK_LANGUAGES = new Set(['en', 'hi', 'en-US', 'hi-IN']);
const ALLOWED_AUDIO_MIME_TYPES = new Set([
  'audio/webm',
  'audio/ogg',
  'audio/opus',
  'audio/mp4',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
  'audio/aac',
  'audio/flac',
]);

const MAX_TRANSCRIPT_CHARS = 12_000;
const MAX_SPEAK_TEXT_CHARS = 4_000;
const MAX_AUDIO_BASE64_CHARS = 7_500_000;
const MAX_HISTORY_ITEMS = 50;
const MAX_HISTORY_TEXT_CHARS = 4_000;
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;
const TTS_RESOLUTION_TTL_MS = 30 * 60_000;
const TTS_BROWSER_COOLDOWN_MS = 60_000;

let cachedTtsResolution: { mode: string; expiresAt: number } | null = null;

class ApiKeyNotConfiguredError extends Error {
  constructor() {
    super('GEMINI_API_KEY is not configured.');
    this.name = 'ApiKeyNotConfiguredError';
  }
}

class RequestValidationError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = 'RequestValidationError';
    this.status = status;
  }
}

function redactSecrets(input: string): string {
  let sanitized = input;
  const configuredKey = process.env.GEMINI_API_KEY?.trim();
  if (configuredKey && configuredKey.length >= 6) {
    sanitized = sanitized.split(configuredKey).join('[REDACTED]');
  }
  return sanitized
    .replace(/AIza[0-9A-Za-z_-]{16,}/g, '[REDACTED_API_KEY]')
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+/gi, 'Bearer [REDACTED]')
    .replace(/([?&](?:key|api_key|apikey|token|secret|access_token)=)[^&\s"']+/gi, '$1[REDACTED]');
}

function safeLogError(context: string, err: unknown): void {
  if (err instanceof Error) {
    const cleanMsg = redactSecrets(err.message || 'Unknown error');
    console.error(`[server] ${context} (${err.name}): ${cleanMsg}`);
  } else {
    console.error(`[server] ${context}: ${redactSecrets(String(err))}`);
  }
}

function getServerApiKey(): string {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new ApiKeyNotConfiguredError();
  }
  return apiKey;
}

async function getGenAi(apiVersion?: 'v1' | 'v1beta') {
  const apiKey = getServerApiKey();
  const { GoogleGenAI, ThinkingLevel, Type } = await import('@google/genai');
  // TTS models (gemini-3.8-flash-lite-tts, etc.) require v1beta;
  // general generateContent models use SDK default unless apiVersion is specified.
  const ai = new GoogleGenAI({
    apiKey,
    ...(apiVersion ? { apiVersion } : {}),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
      retryOptions: {
        attempts: 1,
      },
    },
  });
  return { ai, ThinkingLevel, Type };
}

function extractUpstreamStatus(err: unknown): number | undefined {
  const anyErr = err as {
    status?: number;
    code?: number | string;
    cause?: { status?: number; code?: number | string };
    error?: { code?: number | string; status?: string };
  };
  const candidate = Number(
    anyErr?.status ?? anyErr?.code ?? anyErr?.cause?.status ?? anyErr?.error?.code
  );
  return Number.isInteger(candidate) && candidate >= 400 && candidate < 600
    ? candidate
    : undefined;
}

function formatGeminiError(err: unknown, context: string): { status: number; message: string } {
  if (err instanceof RequestValidationError) {
    return { status: err.status, message: err.message };
  }
  if (err instanceof ApiKeyNotConfiguredError) {
    return {
      status: 503,
      message: 'Voice AI service is not configured on the server.',
    };
  }

  safeLogError(context, err);
  const raw = err instanceof Error ? err.message : String(err);
  const status = extractUpstreamStatus(err);

  if (
    status === 401 ||
    status === 403 ||
    raw.includes('PERMISSION_DENIED') ||
    raw.includes('UNAUTHENTICATED') ||
    raw.includes('API_KEY_INVALID') ||
    /\b403\b/.test(raw)
  ) {
    return {
      status: 403,
      message: 'Voice AI service credentials were rejected or lack required permissions (403).',
    };
  }
  if (isQuotaExhaustedError(err) || status === 429 || /\b429\b/.test(raw)) {
    return {
      status: 429,
      message: 'Voice AI quota exceeded (429). Please wait a moment and try again.',
    };
  }
  if (isModelNotFoundError(err) || status === 404) {
    return {
      status: 404,
      message: 'Requested Gemini model or endpoint was not found (404). Please verify the model name and API version.',
    };
  }
  if (status === 400 || raw.includes('INVALID_ARGUMENT') || /\b400\b/.test(raw)) {
    return {
      status: 400,
      message: 'Voice audio format or input could not be processed (400). Please try speaking again or type your question.',
    };
  }
  if (raw.includes('timed out') || raw.includes('ETIMEDOUT') || (err instanceof Error && err.name === 'AbortError')) {
    return {
      status: 504,
      message: 'Voice AI took too long to respond. Please retry or simplify your question.',
    };
  }
  if (raw === 'UNREADABLE_AI_RESPONSE') {
    return {
      status: 502,
      message: 'Voice AI returned an unreadable response. Please retry.',
    };
  }
  return {
    status: 500,
    message: 'Unable to process voice request right now. Please try again.',
  };
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function stripControlChars(str: string): string {
  return str.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
}

function sanitizeAudioMimeType(rawMime: unknown): string {
  if (rawMime === undefined || rawMime === null || rawMime === '') {
    return 'audio/webm';
  }
  if (typeof rawMime !== 'string') {
    throw new RequestValidationError('Invalid audio MIME type.');
  }
  let baseMime = rawMime.split(';')[0].trim().toLowerCase();
  // Firefox or mobile browsers may report container MIME variants for audio-only MediaRecorder blobs
  if (baseMime === 'video/webm') baseMime = 'audio/webm';
  if (baseMime === 'video/ogg' || baseMime === 'application/ogg') baseMime = 'audio/ogg';
  if (baseMime === 'audio/opus') baseMime = 'audio/ogg';
  if (!ALLOWED_AUDIO_MIME_TYPES.has(baseMime)) {
    throw new RequestValidationError('Unsupported audio MIME type.');
  }
  return baseMime;
}

interface ValidatedInterpretInput {
  transcript: string;
  audioBase64: string;
  audioMimeType: string;
  angleUnit: 'DEG' | 'RAD' | 'GRAD';
  ans: number;
  conversationHistory: Array<{ role: 'user' | 'assistant'; text: string }>;
}

function validateInterpretRequest(body: unknown): ValidatedInterpretInput {
  if (!isPlainObject(body)) {
    throw new RequestValidationError('Request body must be a JSON object.');
  }

  let transcript = '';
  if (body.transcript !== undefined && body.transcript !== null) {
    if (typeof body.transcript !== 'string') {
      throw new RequestValidationError('transcript must be a string.');
    }
    transcript = stripControlChars(body.transcript).trim();
    if (transcript.length > MAX_TRANSCRIPT_CHARS) {
      throw new RequestValidationError(`transcript exceeds maximum length of ${MAX_TRANSCRIPT_CHARS} characters.`);
    }
  }

  let audioBase64 = '';
  if (body.audioBase64 !== undefined && body.audioBase64 !== null) {
    if (typeof body.audioBase64 !== 'string') {
      throw new RequestValidationError('audioBase64 must be a base64 string.');
    }
    const trimmedAudio = body.audioBase64.trim();
    if (trimmedAudio.length > MAX_AUDIO_BASE64_CHARS) {
      throw new RequestValidationError('Audio recording exceeds the maximum allowed size.', 413);
    }
    if (trimmedAudio.length > 0) {
      const commaIdx = trimmedAudio.indexOf(',');
      const stripped = commaIdx !== -1 ? trimmedAudio.slice(commaIdx + 1) : trimmedAudio;
      const compact = stripped.replace(/\s+/g, '');
      if (!compact || compact.length % 4 !== 0 || !BASE64_PATTERN.test(compact)) {
        throw new RequestValidationError('audioBase64 is not valid base64 audio data.');
      }
      audioBase64 = compact;
    }
  }

  if (!transcript && !audioBase64) {
    throw new RequestValidationError('Please provide either a transcript or an audio recording.');
  }

  const audioMimeType = sanitizeAudioMimeType(body.audioMimeType);

  let angleUnit: 'DEG' | 'RAD' | 'GRAD' = 'DEG';
  if (body.angleUnit !== undefined && body.angleUnit !== null) {
    if (typeof body.angleUnit !== 'string' || !VALID_ANGLE_UNITS.has(body.angleUnit as 'DEG' | 'RAD' | 'GRAD')) {
      throw new RequestValidationError('angleUnit must be DEG, RAD, or GRAD.');
    }
    angleUnit = body.angleUnit as 'DEG' | 'RAD' | 'GRAD';
  }

  let ans = 0;
  if (body.ans !== undefined && body.ans !== null) {
    if (typeof body.ans !== 'number' || !Number.isFinite(body.ans)) {
      throw new RequestValidationError('ans must be a finite number.');
    }
    ans = body.ans;
  }

  const conversationHistory: Array<{ role: 'user' | 'assistant'; text: string }> = [];
  if (body.conversationHistory !== undefined && body.conversationHistory !== null) {
    if (!Array.isArray(body.conversationHistory)) {
      throw new RequestValidationError('conversationHistory must be an array.');
    }
    if (body.conversationHistory.length > MAX_HISTORY_ITEMS) {
      throw new RequestValidationError(`conversationHistory cannot exceed ${MAX_HISTORY_ITEMS} entries.`);
    }
    for (const item of body.conversationHistory) {
      if (!isPlainObject(item)) {
        throw new RequestValidationError('Each conversationHistory entry must be an object.');
      }
      if (item.role !== 'user' && item.role !== 'assistant') {
        throw new RequestValidationError('conversationHistory role must be user or assistant.');
      }
      if (typeof item.text !== 'string') {
        throw new RequestValidationError('conversationHistory text must be a string.');
      }
      const cleanText = stripControlChars(item.text).trim().slice(0, MAX_HISTORY_TEXT_CHARS);
      if (cleanText) {
        conversationHistory.push({ role: item.role, text: cleanText });
      }
    }
  }

  return {
    transcript,
    audioBase64,
    audioMimeType,
    angleUnit,
    ans,
    conversationHistory,
  };
}

function validateSpeakRequest(body: unknown): { text: string; language?: string } {
  if (!isPlainObject(body)) {
    throw new RequestValidationError('Request body must be a JSON object.');
  }
  if (typeof body.text !== 'string' || !body.text.trim()) {
    throw new RequestValidationError('Text is required for speech synthesis.');
  }
  const cleanText = stripControlChars(body.text).trim();
  if (!cleanText) {
    throw new RequestValidationError('Text is required for speech synthesis.');
  }
  if (cleanText.length > MAX_SPEAK_TEXT_CHARS) {
    throw new RequestValidationError(`Text exceeds maximum length of ${MAX_SPEAK_TEXT_CHARS} characters.`);
  }

  let language: string | undefined;
  if (body.language !== undefined && body.language !== null && body.language !== '') {
    if (typeof body.language !== 'string' || !VALID_SPEAK_LANGUAGES.has(body.language)) {
      throw new RequestValidationError('language must be one of en, hi, en-US, or hi-IN.');
    }
    language = body.language;
  }

  return { text: cleanText, language };
}

function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
}): express.RequestHandler {
  const { windowMs, maxRequests, keyPrefix } = options;
  const buckets = new Map<string, { count: number; resetAt: number }>();
  const MAX_BUCKETS = 10_000;

  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of buckets) {
      if (entry.resetAt <= now) {
        buckets.delete(key);
      }
    }
  }, Math.max(windowMs, 60_000));
  cleanupTimer.unref();

  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const bucketKey = `${keyPrefix}:${clientIp}`;

    if (buckets.size >= MAX_BUCKETS && !buckets.has(bucketKey)) {
      for (const [k, v] of buckets) {
        if (v.resetAt <= now) buckets.delete(k);
        if (buckets.size < MAX_BUCKETS) break;
      }
      if (buckets.size >= MAX_BUCKETS) {
        const oldestKey = buckets.keys().next().value;
        if (oldestKey !== undefined) buckets.delete(oldestKey);
      }
    }

    let entry = buckets.get(bucketKey);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      buckets.set(bucketKey, entry);
    }

    entry.count += 1;
    const remaining = Math.max(0, maxRequests - entry.count);
    const resetSeconds = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));

    res.setHeader('RateLimit-Limit', String(maxRequests));
    res.setHeader('RateLimit-Remaining', String(remaining));
    res.setHeader('RateLimit-Reset', String(resetSeconds));

    if (entry.count > maxRequests) {
      res.setHeader('Retry-After', String(resetSeconds));
      res.status(429).json({
        error: 'Too many voice requests. Please wait a moment before trying again.',
      });
      return;
    }

    next();
  };
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Security headers compatible with embedded preview and SPA serving
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    if (req.path.startsWith('/api/')) {
      res.setHeader('Cache-Control', 'no-store');
    }
    next();
  });

  const interpretJsonParser = express.json({ limit: '8mb' });
  const compactJsonParser = express.json({ limit: '16kb' });

  const interpretLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 30,
    keyPrefix: 'voice-interpret',
  });
  const speakLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 40,
    keyPrefix: 'voice-speak',
  });

  const ensureWavAudio = (
    base64Data: string,
    rawMimeType?: string
  ): { audioBase64: string; mimeType: string } => {
    const rawBuf = Buffer.from(base64Data, 'base64');
    const isRiffWav =
      rawBuf.length >= 12 &&
      rawBuf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      rawBuf.subarray(8, 12).toString('ascii') === 'WAVE';
    if (isRiffWav) {
      return { audioBase64: base64Data, mimeType: 'audio/wav' };
    }
    const lowerMime = (rawMimeType || '').toLowerCase();
    if (
      lowerMime &&
      !lowerMime.includes('l16') &&
      !lowerMime.includes('pcm') &&
      !lowerMime.includes('wav')
    ) {
      return { audioBase64: base64Data, mimeType: rawMimeType || 'audio/wav' };
    }

    // Parse sample rate if present (e.g. "audio/L16;codec=pcm;rate=24000"), default 24000 Hz mono 16-bit LE
    const rateMatch = lowerMime.match(/rate=(\d+)/);
    const sampleRate = rateMatch ? Number(rateMatch[1]) || 24000 : 24000;
    const numChannels = 1;
    const bitsPerSample = 16;
    const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
    const blockAlign = (numChannels * bitsPerSample) / 8;

    const header = Buffer.alloc(44);
    header.write('RIFF', 0, 'ascii');
    header.writeUInt32LE(36 + rawBuf.length, 4);
    header.write('WAVE', 8, 'ascii');
    header.write('fmt ', 12, 'ascii');
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20);
    header.writeUInt16LE(numChannels, 22);
    header.writeUInt32LE(sampleRate, 24);
    header.writeUInt32LE(byteRate, 28);
    header.writeUInt16LE(blockAlign, 32);
    header.writeUInt16LE(bitsPerSample, 34);
    header.write('data', 36, 'ascii');
    header.writeUInt32LE(rawBuf.length, 40);

    const wavBuf = Buffer.concat([header, rawBuf]);
    return { audioBase64: wavBuf.toString('base64'), mimeType: 'audio/wav' };
  };

  // Fast health check endpoint
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  // Voice command transcription & conversational AI agent parsing
  app.post('/api/voice/interpret', interpretLimiter, interpretJsonParser, async (req, res) => {
    try {
      const {
        transcript: rawTranscript,
        audioBase64,
        audioMimeType,
        angleUnit,
        ans,
        conversationHistory,
      } = validateInterpretRequest(req.body);

      const { ai, ThinkingLevel, Type } = await getGenAi();

      let transcript = rawTranscript;
      if (!transcript && audioBase64) {
        const preferredLang =
          req.body && typeof (req.body as Record<string, unknown>).language === 'string' &&
          ((req.body as Record<string, unknown>).language === 'hi' ||
            (req.body as Record<string, unknown>).language === 'en')
            ? ((req.body as Record<string, unknown>).language as 'hi' | 'en')
            : undefined;
        const transcribed = await transcribeAudioWithFallback({
          ai,
          ThinkingLevel,
          audioBase64,
          audioMimeType,
          preferredLanguage: preferredLang,
        });
        transcript = stripControlChars(transcribed).trim().slice(0, MAX_TRANSCRIPT_CHARS);
      }

      if (!transcript) {
        res.status(400).json({ error: 'No speech or transcript detected.' });
        return;
      }

      const intent = await interpretMathOrVoiceCommand({
        ai,
        ThinkingLevel,
        Type,
        transcript,
        angleUnit,
        ans,
        conversationHistory,
      });

      res.json({ transcript, intent });
    } catch (err) {
      const formatted = formatGeminiError(err, 'voice/interpret');
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Neural TTS Readout via Gemini generateContent with model fallback + WAV normalization
  app.post('/api/voice/speak', speakLimiter, compactJsonParser, async (req, res) => {
    try {
      const { text: cleanedText, language } = validateSpeakRequest(req.body);

      const cleaned = cleanedText.replace(/(^|[^.\d])(-?\d+)\.0+(?![.\d])/g, '$1$2');
      const hasDevanagari = /[\u0900-\u097F]/.test(cleaned);
      const speechLang =
        language === 'hi' || language === 'hi-IN' || hasDevanagari ? 'hi-IN' : 'en-US';

      const smallHi: Record<string, string> = {
        '0': 'शून्य', '1': 'एक', '2': 'दो', '3': 'तीन', '4': 'चार',
        '5': 'पांच', '6': 'छह', '7': 'सात', '8': 'आठ', '9': 'नौ',
        '10': 'दस', '11': 'ग्यारह', '12': 'बारह', '13': 'तेरह', '14': 'चौदह',
        '15': 'पंद्रह', '16': 'सोलह', '17': 'सत्रह', '18': 'अठारह', '19': 'उन्नीस', '20': 'बीस',
      };
      const smallEn: Record<string, string> = {
        '0': 'zero', '1': 'one', '2': 'two', '3': 'three', '4': 'four',
        '5': 'five', '6': 'six', '7': 'seven', '8': 'eight', '9': 'nine',
        '10': 'ten', '11': 'eleven', '12': 'twelve', '13': 'thirteen', '14': 'fourteen',
        '15': 'fifteen', '16': 'sixteen', '17': 'seventeen', '18': 'eighteen', '19': 'nineteen', '20': 'twenty',
      };
      let ttsText = buildTtsFriendlySummary(cleaned, 1200);
      if (/^-?\d+$/.test(cleaned)) {
        const isNeg = cleaned.startsWith('-');
        const absStr = isNeg ? cleaned.slice(1) : cleaned;
        const word = speechLang === 'hi-IN' ? smallHi[absStr] : smallEn[absStr];
        if (word) {
          ttsText = isNeg ? `${speechLang === 'hi-IN' ? 'माइनस' : 'minus'} ${word}` : word;
        }
      }

      const stylePrompt =
        speechLang === 'hi-IN'
          ? 'Clear, friendly, natural Hindi conversational assistant voice. Speak whole numbers directly without adding point zero.'
          : 'Clear, friendly, concise voice assistant. Speak whole numbers directly without adding point zero.';

      const { ai } = await getGenAi('v1beta');

      if (cachedTtsResolution && cachedTtsResolution.expiresAt > Date.now() && cachedTtsResolution.mode === 'browser') {
        res.json({ fallback: 'browser' });
        return;
      }

      const allCandidates: Array<{ model: string; useSpeechMetadata: boolean }> = [
        { model: 'gemini-3.8-flash-lite-tts', useSpeechMetadata: true },
        { model: 'gemini-3.8-flash-tts', useSpeechMetadata: true },
        { model: 'gemini-2.5-flash-preview-tts', useSpeechMetadata: false },
      ];

      const ttsCandidates =
        cachedTtsResolution && cachedTtsResolution.expiresAt > Date.now()
          ? [
              ...allCandidates.filter((c) => c.model === cachedTtsResolution!.mode),
              ...allCandidates.filter((c) => c.model !== cachedTtsResolution!.mode),
            ]
          : allCandidates;

      let rawAudioData: string | undefined;
      let rawAudioMime: string | undefined;
      let fallbackToBrowser = true;

      for (const candidate of ttsCandidates) {
        try {
          const response = await withTimeoutAndRetry(
            (signal) =>
              ai.models.generateContent({
                model: candidate.model,
                contents: [
                  {
                    role: 'user',
                    parts: [
                      candidate.useSpeechMetadata
                        ? {
                            text: ttsText,
                            speechMetadata: { style: stylePrompt },
                          }
                        : {
                            text: ttsText,
                          },
                    ],
                  },
                ],
                config: {
                  abortSignal: signal,
                  responseModalities: ['AUDIO'],
                  speechConfig: {
                    voiceConfig: {
                      prebuiltVoiceConfig: { voiceName: 'Kore' },
                    },
                  },
                },
              }),
            { timeoutMs: 8_500, maxRetries: 0 }
          );

          const audioPart = response.candidates?.[0]?.content?.parts?.find(
            (p) => p.inlineData?.data
          );
          if (audioPart?.inlineData?.data) {
            rawAudioData = audioPart.inlineData.data;
            rawAudioMime = audioPart.inlineData.mimeType;
            cachedTtsResolution = {
              mode: candidate.model,
              expiresAt: Date.now() + TTS_RESOLUTION_TTL_MS,
            };
            fallbackToBrowser = false;
            break;
          }
          fallbackToBrowser = false;
        } catch (modelErr) {
          const errStatus = (modelErr as { status?: number })?.status;
          const errMsg = modelErr instanceof Error ? modelErr.message : String(modelErr);
          const isRateLimited =
            errStatus === 429 ||
            errMsg.includes('RESOURCE_EXHAUSTED') ||
            errMsg.includes('429');
          if (isRateLimited) {
            // Fall back cleanly to browser SpeechSynthesis without burning additional TTS calls
            fallbackToBrowser = true;
            break;
          }
          const isUnsupportedForCandidate =
            isModelNotFoundError(modelErr) ||
            errStatus === 400 ||
            errMsg.includes('INVALID_ARGUMENT');
          if (!isUnsupportedForCandidate) {
            throw modelErr;
          }
          if (cachedTtsResolution?.mode === candidate.model) {
            cachedTtsResolution = null;
          }
        }
      }

      if (!rawAudioData) {
        if (fallbackToBrowser) {
          cachedTtsResolution = {
            mode: 'browser',
            expiresAt: Date.now() + TTS_BROWSER_COOLDOWN_MS,
          };
          // Graceful fallback so frontend switches to Web Speech Synthesis cleanly
          res.json({ fallback: 'browser' });
          return;
        }
        res.status(502).json({ error: 'No audio returned from speech model.' });
        return;
      }

      const normalizedAudio = ensureWavAudio(rawAudioData, rawAudioMime);
      res.json(normalizedAudio);
    } catch (err) {
      const formatted = formatGeminiError(err, 'voice/speak');
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Safe JSON error handler for API routes (body parser limits, malformed JSON, unexpected errors)
  app.use('/api', (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const typedErr = err as { type?: string; status?: number };
    if (typedErr?.type === 'entity.too.large' || typedErr?.status === 413) {
      res.status(413).json({ error: 'Request payload is too large.' });
      return;
    }
    if (typedErr?.type === 'entity.parse.failed' || (err instanceof SyntaxError && typedErr?.status === 400)) {
      res.status(400).json({ error: 'Invalid JSON request body.' });
      return;
    }
    safeLogError('API middleware error', err);
    res.status(500).json({ error: 'Internal server error.' });
  });

  // JSON 404 for unmatched API routes so SPA fallback never masks missing endpoints
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  const server = http.createServer(app);
  let viteDevServer: { close: () => Promise<void> } | null = null;

  if (!isProd) {
    const hmrConfig = process.env.DISABLE_HMR === 'true' ? false : { server };
    const viteMiddlewarePromise = import('vite')
      .then(({ createServer: createViteServer }) =>
        createViteServer({
          server: { middlewareMode: true, hmr: hmrConfig },
          appType: 'spa',
        }).then((vite) => {
          viteDevServer = vite;
          return vite.middlewares;
        })
      )
      .catch((err) => {
        safeLogError('Vite dev middleware initialization failed', err);
        throw err;
      });
    app.use((req, res, next) => {
      viteMiddlewarePromise
        .then((middlewares) => middlewares(req, res, next))
        .catch(next);
    });
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const indexHtmlPath = path.join(distDir, 'index.html');
    app.use(
      '/assets',
      express.static(path.join(distDir, 'assets'), {
        maxAge: '1y',
        immutable: true,
      })
    );
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      if (!fs.existsSync(indexHtmlPath)) {
        res.status(503).send('Application build not found. Run "npm run build" before starting in production.');
        return;
      }
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(indexHtmlPath, (err) => {
        if (err && !res.headersSent) {
          safeLogError('SPA fallback sendFile failed', err);
          res.status(500).send('Unable to load application.');
        }
      });
    });
  }

  server.on('error', (err) => {
    safeLogError('HTTP server listen failed', err);
    process.exit(1);
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Axiom Lab server running on http://0.0.0.0:${PORT} (${isProd ? 'production' : 'development'})`);
  });

  const shutdown = (signal: string) => {
    console.log(`[server] Received ${signal}, shutting down gracefully...`);
    Promise.resolve(viteDevServer?.close())
      .catch(() => {})
      .finally(() => {
        server.close(() => {
          process.exit(0);
        });
      });
    const forceTimer = setTimeout(() => {
      process.exit(1);
    }, 10_000);
    forceTimer.unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

startServer().catch((err) => {
  safeLogError('Failed to start server', err);
  process.exit(1);
});
