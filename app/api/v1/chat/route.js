// POST /api/v1/chat  ->  { answer, routeUsed, modelUsed, failover, dataSnapshot }
import { getMemberContext, getSettings, json } from '@/lib/routeContext';
import { answerQuestion } from '@/lib/aiRouter';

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

export async function POST(request) {
  // Same allowlist gate as every other household route.
  const ctx = await getMemberContext();
  if (ctx.response) return ctx.response;
  const { supabase, householdId } = ctx;

  let body;
  try { body = await request.json(); } catch { return json({ error: 'Invalid JSON body' }, 400); }

  const message = typeof body?.message === 'string' ? body.message.trim() : '';
  if (!message) return json({ error: 'Message is required' }, 400);
  if (message.length > MAX_MESSAGE) return json({ error: `Message is too long (max ${MAX_MESSAGE} characters)` }, 422);

  let settings = null;
  try { settings = await getSettings(supabase); } catch { /* falls back to static master data */ }

  try {
    const result = await answerQuestion({ supabase, householdId, settings, message, history: sanitizeHistory(body.history) });
    return json(result);
  } catch (e) {
    console.error('[chat] failed:', e?.message);
    return json({ error: 'The assistant could not read your data right now. Please try again.' }, 500);
  }
}
