// lib/llmConfigResolver.js
import 'server-only';
import { getDecryptedLlmConfig } from './controlPlane';
/** Call this inside your existing /api/v1/chat route instead of reading process.env.GEMINI_API_KEY directly:
 * 
 */
/**
 * Resolves the active household's BYO LLM configuration.
 * - Direct DB queries (0 LLM tokens) should continue working even if this returns hasLlm: false.
 * - Falls back to platform env vars ONLY when ALLOW_PLATFORM_LLM_FALLBACK === 'true'.
 */
export async function resolveHouseholdLlmConfig(householdId) {
  const byo = await getDecryptedLlmConfig(householdId);

  if (byo && (byo.llm1ApiKey || byo.llm2ApiKey)) {
    return {
      source: 'byo',
      hasLlm: true,
      llm1: byo.llm1ApiKey
        ? {
            provider: byo.llm1Provider,
            model: byo.llm1Model,
            apiKey: byo.llm1ApiKey,
          }
        : null,
      llm2:
        byo.llm2Provider && byo.llm2ApiKey
          ? {
              provider: byo.llm2Provider,
              model: byo.llm2Model,
              apiKey: byo.llm2ApiKey,
            }
          : null,
      timeoutMs: byo.llmTimeoutMs || 12000,
      sendMerchants: Boolean(byo.aiSendMerchants),
    };
  }

  if (process.env.ALLOW_PLATFORM_LLM_FALLBACK === 'true') {
    return {
      source: 'platform_fallback',
      hasLlm: Boolean(process.env.GEMINI_API_KEY || process.env.LLM2_API_KEY),
      llm1: process.env.GEMINI_API_KEY
        ? {
            provider: 'gemini',
            model: process.env.LLM1_MODEL || 'gemini-2.5-flash-lite',
            apiKey: process.env.GEMINI_API_KEY,
          }
        : null,
      llm2:
        process.env.LLM2_PROVIDER && process.env.LLM2_API_KEY
          ? {
              provider: process.env.LLM2_PROVIDER,
              model: process.env.LLM2_MODEL,
              apiKey: process.env.LLM2_API_KEY,
            }
          : null,
      timeoutMs: Number(process.env.LLM_TIMEOUT_MS) || 12000,
      sendMerchants: process.env.AI_SEND_MERCHANTS === 'true',
    };
  }

  return {
    source: 'none',
    hasLlm: false,
    llm1: null,
    llm2: null,
    timeoutMs: 12000,
    sendMerchants: false,
  };
}