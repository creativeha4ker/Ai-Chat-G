import { GoogleGenAI } from '@google/genai';

const sharedHeaders = {
  'User-Agent': 'aistudio-build',
};

let _ai: GoogleGenAI | null = null;
let _ttsAi: GoogleGenAI | null = null;
let _imageBetaAi: GoogleGenAI | null = null;

function getApiKey(): string {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key || key === 'MY_GEMINI_API_KEY') {
    throw new GeminiServiceError(
      'GEMINI_API_KEY is not configured in server environment secrets. Add a valid key in Settings > Secrets.',
      503,
      'MISSING_API_KEY'
    );
  }
  return key;
}

export function getAiClient(): GoogleGenAI {
  const key = getApiKey();
  if (!_ai) {
    _ai = new GoogleGenAI({
      apiKey: key,
      httpOptions: {
        timeout: 120_000,
        headers: sharedHeaders,
      },
    });
  }
  return _ai;
}

export function getTtsAiClient(): GoogleGenAI {
  const key = getApiKey();
  if (!_ttsAi) {
    _ttsAi = new GoogleGenAI({
      apiKey: key,
      apiVersion: 'v1beta',
      httpOptions: {
        timeout: 60_000,
        headers: sharedHeaders,
      },
    });
  }
  return _ttsAi;
}

export function getBetaAiClient(): GoogleGenAI {
  const key = getApiKey();
  if (!_imageBetaAi) {
    _imageBetaAi = new GoogleGenAI({
      apiKey: key,
      apiVersion: 'v1beta',
      httpOptions: {
        timeout: 300_000,
        headers: sharedHeaders,
      },
    });
  }
  return _imageBetaAi;
}

export function isGeminiConfigured(): boolean {
  const key = process.env.GEMINI_API_KEY?.trim();
  return Boolean(key && key !== 'MY_GEMINI_API_KEY');
}

export class GeminiServiceError extends Error {
  statusCode: number;
  code: string;

  constructor(message: string, statusCode = 500, code = 'GEMINI_ERROR') {
    super(message);
    this.name = 'GeminiServiceError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function classifyGeminiError(error: unknown, model: string): GeminiServiceError {
  if (error instanceof GeminiServiceError) {
    return error;
  }

  const raw = error instanceof Error ? error.message : String(error);
  const lower = raw.toLowerCase();

  if (lower.includes('api_key_invalid') || lower.includes('api key not valid')) {
    return new GeminiServiceError(
      'The configured GEMINI_API_KEY is invalid. Verify your key in Settings > Secrets.',
      400,
      'API_KEY_INVALID'
    );
  }

  if (
    lower.includes('permission_denied') ||
    lower.includes('403') ||
    lower.includes('billing') ||
    lower.includes('paid')
  ) {
    return new GeminiServiceError(
      `Model "${model}" requires a billing-enabled (paid) GEMINI_API_KEY in Settings > Secrets.`,
      403,
      'PAID_KEY_REQUIRED'
    );
  }

  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return new GeminiServiceError(
      `Rate limit or quota reached for "${model}". If using a free-tier key, upgrade to a billing-enabled key in Settings > Secrets.`,
      429,
      'RESOURCE_EXHAUSTED'
    );
  }

  if (lower.includes('timeout') || lower.includes('aborted') || lower.includes('etimedout')) {
    return new GeminiServiceError(
      `Request to "${model}" timed out. Please retry with a shorter prompt or smaller file.`,
      504,
      'TIMEOUT'
    );
  }

  if (lower.includes('not_found') || lower.includes('404')) {
    return new GeminiServiceError(
      `Model "${model}" is unavailable on this API key or endpoint (${raw}).`,
      404,
      'MODEL_NOT_FOUND'
    );
  }

  return new GeminiServiceError(raw || 'AI request failed.', 500, 'GEMINI_ERROR');
}

export async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      const msg = error instanceof Error ? error.message.toLowerCase() : '';
      const isTransient =
        msg.includes('503') ||
        msg.includes('500') ||
        msg.includes('unavailable') ||
        msg.includes('econnreset') ||
        msg.includes('fetch failed');
      if (!isTransient || attempt === maxAttempts) {
        throw error;
      }
      const delayMs = 500 * Math.pow(2, attempt - 1) + Math.floor(Math.random() * 200);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}
