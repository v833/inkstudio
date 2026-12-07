import OpenAI from 'openai';

export interface LlmEndpoint {
  client: OpenAI;
  model: string;
  apiMode: string;
}

/**
 * Shared OpenAI-compatible clients. Reusing instances keeps underlying
 * HTTP keep-alive connection pools warm across tutor calls, debate turns, and OKF distillation.
 * Returns null when no API key is configured (callers fall back to local demo).
 */
let primaryClient: OpenAI | null = null;
let primaryKey = '';
let primaryBaseUrl = '';

let criticClient: OpenAI | null = null;
let criticKey = '';
let criticBaseUrl = '';

export function getLlmClient(): OpenAI | null {
  const apiKey = process.env.LLM_API_KEY?.trim();
  if (!apiKey) return null;
  const baseURL = process.env.LLM_BASE_URL?.trim() || 'https://api.openai.com/v1';
  if (!primaryClient || primaryKey !== apiKey || primaryBaseUrl !== baseURL) {
    primaryClient = new OpenAI({ apiKey, baseURL });
    primaryKey = apiKey;
    primaryBaseUrl = baseURL;
  }
  return primaryClient;
}

export function getLlmModel(): string {
  return process.env.LLM_MODEL?.trim() || 'gpt-4o-mini';
}

export function getLlmApiMode(): string {
  return (process.env.LLM_API_MODE || 'chat').trim().toLowerCase();
}

export function getPrimaryLlmEndpoint(): LlmEndpoint | null {
  const client = getLlmClient();
  if (!client) return null;
  return {
    client,
    model: getLlmModel(),
    apiMode: getLlmApiMode(),
  };
}

/**
 * Optional dedicated second LLM endpoint for the Debate Mode critic speaker
 * (configured via DEBATE_CRITIC_* env vars; falls back to primary LLM when unset).
 */
export function getDebateCriticLlmEndpoint(): LlmEndpoint | null {
  const apiKey = process.env.DEBATE_CRITIC_API_KEY?.trim();
  if (!apiKey) return null;
  const baseURL =
    process.env.DEBATE_CRITIC_BASE_URL?.trim() ||
    process.env.LLM_BASE_URL?.trim() ||
    'https://api.openai.com/v1';
  if (!criticClient || criticKey !== apiKey || criticBaseUrl !== baseURL) {
    criticClient = new OpenAI({ apiKey, baseURL });
    criticKey = apiKey;
    criticBaseUrl = baseURL;
  }
  return {
    client: criticClient,
    model: process.env.DEBATE_CRITIC_MODEL?.trim() || getLlmModel(),
    apiMode: (process.env.DEBATE_CRITIC_API_MODE || getLlmApiMode()).trim().toLowerCase(),
  };
}
