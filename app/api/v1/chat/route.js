// POST /api/v1/chat -> { answer, routeUsed, modelUsed, responseSource, failover, dataSnapshot, chatId, usage }
// Authenticates via lib/authGuard.js, resolves per-household BYO LLM keys via lib/llmConfigResolver.js,
// routes query through lib/aiRouter.js, and logs per-attempt metadata-only analytics.
// NEVER stores prompts, assistant responses, conversation history, or personal information.
import crypto from 'node:crypto';
import { requireMember } from '@/lib/authGuard';
import { getSettings, json } from '@/lib/routeContext';
import { answerQuestion } from '@/lib/aiRouter';
import { recordChatUsage, resolveChatId } from '@/lib/chatUsageLogger';
import { resolveHouseholdLlmConfig } from '@/lib/llmConfigResolver';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30; // two LLM attempts (12s each by default) + DB time

const MAX_MESSAGE = 1000;
const MAX_HISTORY = 6;

function sanitizeHistory(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((h) => h && (h.role === 'user' || h.role === 'assistant') && typeof h.content === 'string' && h.content.trim())
    .slice(-MAX_HISTORY)
    .map((h) => ({ role: h.role, content: h.content.trim().slice(0, 1500) }));
}

async function resolveMemberId(supabase, member) {
  if (member?.id) return member.id;
  if (!member?.email || !member?.household_id) return null;
  try {
    const { data } = await supabase
      .from('authorized_members')
      .select('id')
      .eq('household_id', member.household_id)
      .eq('email', member.email.toLowerCase())
      .maybeSingle();
    return data?.id || null;
  } catch {
    return null;
  }
}

export async function POST(request) {
  // Enforce Google Auth + authorized_members allowlist via lib/authGuard.js.
  const auth = await requireMember();
  if (auth.error) return auth.error;
  const { supabase, user, member } = auth;
  const householdId = member.household_id;

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON body' }, 400);
  }

  const message = typeof body?.message === 'string' ? body.message.trim() : '';
  if (!message) return json({ error: 'Message is required' }, 400);
  if (message.length > MAX_MESSAGE) {
    return json({ error: `Message is too long (max ${MAX_MESSAGE} characters)` }, 422);
  }

  const history = sanitizeHistory(body?.history);
  const chatId = resolveChatId(body?.chatId);
  const requestId = crypto.randomUUID();
  const clientTurn = Number(body?.turnNumber);
  const turnNumber =
    Number.isInteger(clientTurn) && clientTurn >= 1
      ? clientTurn
      : Math.floor(history.length / 2) + 1;

  let settings = null;
  try {
    settings = await getSettings(supabase, householdId);
  } catch {
    /* falls back to static master data */
  }

  // Resolve decrypted BYO LLM configuration for this household (server-only)
  let llmConfig = null;
  try {
    llmConfig = await resolveHouseholdLlmConfig(householdId);
  } catch (err) {
    console.error('[chat] failed to load BYO LLM config:', err?.message);
  }

  try {
    const result = await answerQuestion({
      supabase,
      householdId,
      settings,
      message,
      history,
      llmConfig,
    });

    const memberId = await resolveMemberId(supabase, member);

    // Log every provider attempt (or direct DB query / DB fallback) with zero chat text and zero PII.
    await recordChatUsage(supabase, {
      householdId,
      userId: user?.id || null,
      memberId,
      chatId,
      requestId,
      turnNumber,
      result,
    });

    // Omit internal `attempts` duplicate at top-level (already inside sanitized `failover`)
    const { attempts: _internalAttempts, configuredProviders: _cfg, ...publicResult } = result;

    return json({
      ...publicResult,
      chatId,
    });
  } catch (e) {
    console.error('[chat] failed:', e?.message);
    return json({ error: 'The assistant could not read your data right now. Please try again.' }, 500);
  }
}
