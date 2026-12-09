import test from 'node:test';
import assert from 'node:assert/strict';
import { ThinkingLevel, Type, type GoogleGenAI } from '@google/genai';
import {
  interpretAudioCommandSinglePass,
  interpretMathOrVoiceCommand,
  isComplexMathQuestion,
  isModelNotFoundError,
  isTransientGeminiError,
  resetModelResolutionCache,
  safeParseGeminiJson,
  splitComplexQuestionHeuristically,
  transcribeAudioWithFallback,
  withTimeoutAndRetry,
} from './aiMathInterpreter.ts';

function createMockAi(
  handler: (params: { model: string; contents: unknown; config?: unknown }) => Promise<{
    text?: string;
    candidates?: Array<{ finishReason?: string }>;
  }>
): GoogleGenAI {
  return {
    models: {
      generateContent: handler,
    },
  } as unknown as GoogleGenAI;
}

test('isModelNotFoundError detects 404, NOT_FOUND, and nested SDK error shapes', () => {
  assert.equal(isModelNotFoundError(Object.assign(new Error('Not found'), { status: 404 })), true);
  assert.equal(isModelNotFoundError(new Error('404 Model gemini-missing-model not found')), true);
  assert.equal(isModelNotFoundError({ error: { code: 404, status: 'NOT_FOUND' }, message: 'missing' }), true);
  assert.equal(isModelNotFoundError(Object.assign(new Error('Rate limit'), { status: 429 })), false);
});

test('Audio transcription falls back cleanly on 404 and caches resolved model', async () => {
  resetModelResolutionCache();
  const calledModels: string[] = [];

  const mockAi = createMockAi(async ({ model }) => {
    calledModels.push(model);
    if (model === 'gemini-4-hydrogen') {
      const err = new Error("404 Model 'gemini-4-hydrogen' not found");
      (err as unknown as { status: number }).status = 404;
      throw err;
    }
    return { text: 'what is 25 squared plus 15' };
  });

  const first = await transcribeAudioWithFallback({
    ai: mockAi,
    ThinkingLevel,
    audioBase64: 'UklGRiQAAABXQVZF',
    audioMimeType: 'audio/wav',
  });
  assert.equal(first, 'what is 25 squared plus 15');
  assert.deepEqual(calledModels, ['gemini-4-hydrogen', 'gemini-3.1-flash-lite']);

  // Second recording should reuse cached working model without hitting 404 again
  calledModels.length = 0;
  const second = await transcribeAudioWithFallback({
    ai: mockAi,
    ThinkingLevel,
    audioBase64: 'UklGRiQAAABXQVZF',
    audioMimeType: 'audio/wav',
  });
  assert.equal(second, 'what is 25 squared plus 15');
  assert.deepEqual(calledModels, ['gemini-3.1-flash-lite']);
});

test('Short arithmetic question executes fast single-pass interpret with 404 fallback', async () => {
  resetModelResolutionCache();
  const calledModels: string[] = [];

  const mockAi = createMockAi(async ({ model }) => {
    calledModels.push(model);
    if (model === 'gemini-4-hydrogen') {
      const err = new Error('NOT_FOUND: model unavailable');
      (err as unknown as { status: number }).status = 404;
      throw err;
    }
    return {
      text: JSON.stringify({
        action: 'calculate',
        replyLanguage: 'en',
        expression: '400 * 25%',
        spokenSummary: '100.0',
      }),
    };
  });

  const res = await interpretMathOrVoiceCommand({
    ai: mockAi,
    ThinkingLevel,
    Type,
    transcript: 'what is 25 percent of 400',
    angleUnit: 'DEG',
    ans: 0,
    conversationHistory: [],
  });

  assert.equal(res.action, 'calculate');
  assert.equal(res.expression, '400 * 25%');
  assert.equal(res.spokenSummary, '100');
  assert.deepEqual(calledModels, ['gemini-4-hydrogen', 'gemini-3.1-flash-lite']);
});

test('Long multi-part math question splits into steps and recovers on MAX_TOKENS', async () => {
  resetModelResolutionCache();
  let callIndex = 0;

  const mockAi = createMockAi(async ({ contents }) => {
    callIndex += 1;
    const textContents = String(contents);
    if (textContents.includes('Step 1 of 3')) {
      return {
        text: JSON.stringify({
          working: 'First leg time = 120 / 60 = 2 hours',
          stepResult: '2 hours',
        }),
      };
    }
    if (textContents.includes('Step 2 of 3')) {
      return {
        text: JSON.stringify({
          working: 'Second leg time = 180 / 90 = 2 hours',
          stepResult: '2 hours',
        }),
      };
    }
    if (textContents.includes('Step 3 of 3')) {
      return {
        text: JSON.stringify({
          working: 'Total distance = 300 km, Total time = 4 hours, Average speed = 300 / 4 = 75 km/h',
          stepResult: '75 km/h',
        }),
      };
    }
    return {
      text: '{"action":"reply","replyLanguage":"en","spokenSummary":"truncated...',
      candidates: [{ finishReason: 'MAX_TOKENS' }],
    };
  });

  const longQuestion =
    'A train travels 120 km at 60 km/h. Then it travels 180 km at 90 km/h. Find the total distance and average speed step by step?';
  assert.equal(isComplexMathQuestion(longQuestion), true);
  assert.equal(splitComplexQuestionHeuristically(longQuestion).length, 3);

  const res = await interpretMathOrVoiceCommand({
    ai: mockAi,
    ThinkingLevel,
    Type,
    transcript: longQuestion,
    angleUnit: 'DEG',
    ans: 0,
    conversationHistory: [],
  });

  assert.equal(res.action, 'reply');
  assert.equal(res.replyLanguage, 'en');
  assert.equal(res.steps?.length, 3);
  assert.equal(res.finalAnswer, '75 km/h');
  assert.match(res.spokenSummary, /Step 1:/);
  assert.match(res.spokenSummary, /Final Answer: 75 km\/h/);
  assert.ok(callIndex >= 3);
});

test('safeParseGeminiJson handles code fences and unescaped LaTeX commands', () => {
  const raw =
    '```json\n{"action":"reply","replyLanguage":"en","spokenSummary":"Step 1: Value\\nStep 2: \\frac{1}{2} + \\sqrt{9}"}\n```';
  const parsed = safeParseGeminiJson<{ action: string; spokenSummary: string }>(raw);
  assert.ok(parsed);
  assert.equal(parsed.action, 'reply');
  assert.match(parsed.spokenSummary, /Step 1: Value\nStep 2:/);
  assert.match(parsed.spokenSummary, /\\frac\{1\}\{2\}/);
  assert.match(parsed.spokenSummary, /\\sqrt\{9\}/);
});

test('interpretAudioCommandSinglePass handles short audio in a single Gemini call with 404 fallback', async () => {
  resetModelResolutionCache();
  const calledModels: string[] = [];

  const mockAi = createMockAi(async ({ model }) => {
    calledModels.push(model);
    if (model === 'gemini-4-hydrogen') {
      const err = new Error("404 Model 'gemini-4-hydrogen' not found");
      (err as unknown as { status: number }).status = 404;
      throw err;
    }
    return {
      text: JSON.stringify({
        transcript: 'what is 12 times 15',
        action: 'calculate',
        replyLanguage: 'en',
        expression: '12 * 15',
        spokenSummary: '180.0',
      }),
    };
  });

  const result = await interpretAudioCommandSinglePass({
    ai: mockAi,
    ThinkingLevel,
    Type,
    audioBase64: 'UklGRiQAAABXQVZF',
    audioMimeType: 'audio/wav',
    angleUnit: 'DEG',
    ans: 0,
    conversationHistory: [],
  });

  assert.equal(result.transcript, 'what is 12 times 15');
  assert.equal(result.intent.action, 'calculate');
  assert.equal(result.intent.expression, '12 * 15');
  assert.equal(result.intent.spokenSummary, '180');
  // 404 on gemini-4-hydrogen falls back to gemini-3.1-flash-lite with no extra transcription call
  assert.deepEqual(calledModels, ['gemini-4-hydrogen', 'gemini-3.1-flash-lite']);
});

test('interpretAudioCommandSinglePass escalates to step splitting when spoken transcript is complex', async () => {
  resetModelResolutionCache();
  let callCount = 0;

  const mockAi = createMockAi(async ({ contents }) => {
    callCount += 1;
    const textContents = String(contents);
    if (textContents.includes('Step 1 of 3')) {
      return {
        text: JSON.stringify({ working: 'Distance 1 = 100 km', stepResult: '100 km' }),
      };
    }
    if (textContents.includes('Step 2 of 3')) {
      return {
        text: JSON.stringify({ working: 'Distance 2 = 150 km', stepResult: '150 km' }),
      };
    }
    if (textContents.includes('Step 3 of 3')) {
      return {
        text: JSON.stringify({ working: 'Total = 250 km', stepResult: '250 km' }),
      };
    }
    return {
      text: JSON.stringify({
        transcript:
          'A car drives 100 km in 2 hours. Then it drives 150 km in 3 hours. Find the total distance and average speed step by step?',
        action: 'reply',
        replyLanguage: 'en',
        spokenSummary: 'Partial summary',
      }),
    };
  });

  const result = await interpretAudioCommandSinglePass({
    ai: mockAi,
    ThinkingLevel,
    Type,
    audioBase64: 'UklGRiQAAABXQVZF',
    audioMimeType: 'audio/wav',
    angleUnit: 'DEG',
    ans: 0,
    conversationHistory: [],
  });

  assert.equal(result.intent.action, 'reply');
  assert.equal(result.intent.steps?.length, 3);
  assert.equal(result.intent.finalAnswer, '250 km');
  assert.equal(callCount, 4);
});

test('withTimeoutAndRetry does not retry 429 RESOURCE_EXHAUSTED quota errors', async () => {
  const quotaErr = Object.assign(new Error('429 RESOURCE_EXHAUSTED: Quota exceeded'), { status: 429 });
  assert.equal(isTransientGeminiError(quotaErr), false);

  let attempts = 0;
  await assert.rejects(
    () =>
      withTimeoutAndRetry(
        async () => {
          attempts += 1;
          throw quotaErr;
        },
        { timeoutMs: 2000, maxRetries: 3, baseDelayMs: 10 }
      ),
    /RESOURCE_EXHAUSTED/
  );
  assert.equal(attempts, 1);
});

test('transcribeAudioWithFallback falls back across multimodal models for Hindi audio and omits thinkingConfig on gemini-2.5-flash', async () => {
  resetModelResolutionCache();
  const calls: Array<{ model: string; hasThinkingConfig: boolean }> = [];

  const mockAi = createMockAi(async ({ model, config }) => {
    const typedCfg = config as { thinkingConfig?: unknown; abortSignal?: AbortSignal } | undefined;
    assert.ok(typedCfg?.abortSignal, `Expected abortSignal for ${model}`);
    calls.push({ model, hasThinkingConfig: Boolean(typedCfg?.thinkingConfig) });
    if (model !== 'gemini-2.5-flash') {
      const err = new Error(`429 RESOURCE_EXHAUSTED on ${model}`);
      (err as unknown as { status: number }).status = 429;
      throw err;
    }
    return { text: 'पच्चीस और पंद्रह कितने होते हैं' };
  });

  const text = await transcribeAudioWithFallback({
    ai: mockAi,
    ThinkingLevel,
    audioBase64: 'UklGRiQAAABXQVZF',
    audioMimeType: 'audio/wav',
    preferredLanguage: 'hi',
  });

  assert.equal(text, 'पच्चीस और पंद्रह कितने होते हैं');
  assert.deepEqual(calls, [
    { model: 'gemini-4-hydrogen', hasThinkingConfig: true },
    { model: 'gemini-3.1-flash-lite', hasThinkingConfig: true },
    { model: 'gemini-2.5-flash', hasThinkingConfig: false },
  ]);
});

test('transcribeAudioWithFallback extracts audioTranscription part text from generateContent', async () => {
  resetModelResolutionCache();
  const mockAi = {
    models: {
      generateContent: async () => ({
        text: undefined,
        candidates: [
          {
            content: {
              parts: [{ audioTranscription: { text: 'What is 25 + 15?' } }],
            },
          },
        ],
      }),
    },
  } as unknown as GoogleGenAI;

  const text = await transcribeAudioWithFallback({
    ai: mockAi,
    ThinkingLevel,
    audioBase64: 'UklGRiQAAABXQVZF',
    audioMimeType: 'audio/wav',
  });

  assert.equal(text, 'What is 25 + 15?');
});

test('interpretMathOrVoiceCommand falls back to gemini-3.1-flash-lite when gemini-4-hydrogen hits 429 quota', async () => {
  resetModelResolutionCache();
  const calledModels: string[] = [];

  const mockAi = createMockAi(async ({ model }) => {
    calledModels.push(model);
    if (model === 'gemini-4-hydrogen') {
      const err = new Error('429 RESOURCE_EXHAUSTED: Free tier quota exceeded for gemini-4-hydrogen');
      (err as unknown as { status: number }).status = 429;
      throw err;
    }
    return {
      text: JSON.stringify({
        action: 'calculate',
        replyLanguage: 'en',
        expression: '25 + 15',
        spokenSummary: '40',
      }),
    };
  });

  const res = await interpretMathOrVoiceCommand({
    ai: mockAi,
    ThinkingLevel,
    Type,
    transcript: 'what is 25 + 15',
    angleUnit: 'DEG',
    ans: 0,
    conversationHistory: [],
  });

  assert.equal(res.action, 'calculate');
  assert.equal(res.expression, '25 + 15');
  assert.equal(res.spokenSummary, '40');
  assert.deepEqual(calledModels, ['gemini-4-hydrogen', 'gemini-3.1-flash-lite']);
});

test('withTimeoutAndRetry aborts immediately on timeout without retrying and falls back cleanly', async () => {
  let attempts = 0;
  let aborted = false;

  await assert.rejects(
    () =>
      withTimeoutAndRetry(
        (signal) => {
          attempts += 1;
          signal.addEventListener('abort', () => {
            aborted = true;
          });
          return new Promise(() => {});
        },
        { timeoutMs: 30, maxRetries: 2, baseDelayMs: 5 }
      ),
    /timed out after 30ms/i
  );

  assert.equal(attempts, 1);
  assert.equal(aborted, true);
});

test('interpretMathOrVoiceCommand falls back cleanly when gemini-4-hydrogen hits timeout', async () => {
  resetModelResolutionCache();
  const calls: Array<{ model: string; thinkingLevel?: string }> = [];

  const mockAi = createMockAi(async ({ model, config }) => {
    const typedCfg = config as { thinkingConfig?: { thinkingLevel?: string } } | undefined;
    calls.push({ model, thinkingLevel: typedCfg?.thinkingConfig?.thinkingLevel });
    if (model === 'gemini-4-hydrogen') {
      throw new Error('Upstream AI request timed out after 28000ms.');
    }
    return {
      text: JSON.stringify({
        action: 'calculate',
        replyLanguage: 'en',
        expression: '18 * 5',
        spokenSummary: '90',
      }),
    };
  });

  const res = await interpretMathOrVoiceCommand({
    ai: mockAi,
    ThinkingLevel,
    Type,
    transcript: 'what is 18 times 5',
    angleUnit: 'DEG',
    ans: 0,
    conversationHistory: [],
  });

  assert.equal(res.action, 'calculate');
  assert.equal(res.expression, '18 * 5');
  assert.equal(res.spokenSummary, '90');
  assert.deepEqual(calls, [
    { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW },
    { model: 'gemini-3.1-flash-lite', thinkingLevel: ThinkingLevel.LOW },
  ]);
  assert.equal(
    calls.some((c) => c.thinkingLevel === ThinkingLevel.MINIMAL),
    false
  );
});

