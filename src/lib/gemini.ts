import { GoogleGenAI } from '@google/genai';

let cachedClient: GoogleGenAI | null = null;
let cachedKey = '';

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please select or add a Gemini API key in Settings > Secrets.',
    );
  }
  if (!cachedClient || cachedKey !== apiKey) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
      },
    });
    cachedKey = apiKey;
  }
  return cachedClient;
}

export interface SearchSource {
  url: string;
  title?: string;
}

export function extractUrlCitations(interaction: {
  steps?: Array<{
    type?: string;
    content?: Array<{
      type?: string;
      annotations?: Array<{ type?: string; url?: string; title?: string }>;
    }>;
  }>;
}): SearchSource[] {
  const seen = new Set<string>();
  const sources: SearchSource[] = [];
  for (const step of interaction.steps ?? []) {
    if (step.type === 'model_output') {
      for (const block of step.content ?? []) {
        if (block.type === 'text') {
          for (const ann of block.annotations ?? []) {
            if (
              ann.type === 'url_citation' &&
              typeof ann.url === 'string' &&
              /^https?:\/\//i.test(ann.url) &&
              !seen.has(ann.url)
            ) {
              seen.add(ann.url);
              sources.push({ url: ann.url, title: ann.title });
            }
          }
        }
      }
    }
  }
  return sources;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export function extractGeminiError(error: unknown): { status: number; message: string } {
  const raw = error instanceof Error ? error.message : String(error);
  const lower = raw.toLowerCase();
  if (!process.env.GEMINI_API_KEY?.trim()) {
    return {
      status: 503,
      message: 'Gemini API key is not configured yet. Please select or add one in Settings > Secrets.',
    };
  }
  if (lower.includes('insufficient_scope') || lower.includes('access_token_scope_insufficient')) {
    return {
      status: 403,
      message:
        'The current server credentials do not have Gemini API scope. Please select a valid Gemini API key in Settings > Secrets.',
    };
  }
  if (lower.includes('429') || lower.includes('resource_exhausted') || lower.includes('quota')) {
    return {
      status: 429,
      message:
        'This model hit a quota limit or requires a paid billing-enabled API key in Settings > Secrets. Try switching to gemini-helium or gemini-3.5-flash-lite.',
    };
  }
  if (lower.includes('403') || lower.includes('permission_denied') || lower.includes('api_key_invalid')) {
    return {
      status: 403,
      message:
        'API key permission denied or invalid. Please verify your API key in Settings > Secrets.',
    };
  }
  return { status: 500, message: raw || 'Gemini request failed.' };
}
