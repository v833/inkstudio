import OpenAI from 'openai';

/**
 * Shared OpenAI-compatible client. Reusing one instance keeps the underlying
 * HTTP keep-alive connection pool warm across tutor calls, OKF distillation, etc.
 * Returns null when no API key is configured (callers fall back to local demo).
 */
let client: OpenAI | null = null;

export function getLlmClient(): OpenAI | null {
  const apiKey = process.env.LLM_API_KEY?.trim();
  if (!apiKey) return null;
  if (!client) {
    client = new OpenAI({
      apiKey,
      baseURL: process.env.LLM_BASE_URL || 'https://api.openai.com/v1',
    });
  }
  return client;
}

export function getLlmModel(): string {
  return process.env.LLM_MODEL || 'gpt-4o-mini';
}

export function getLlmApiMode(): string {
  return (process.env.LLM_API_MODE || 'chat').trim().toLowerCase();
}
