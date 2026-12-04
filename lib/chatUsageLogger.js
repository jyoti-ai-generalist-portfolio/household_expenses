// lib/chatUsageLogger.js
// Privacy-preserving, per-attempt analytics logger, aggregator, and CSV report builder.
//
// GUARANTEES:
// - NEVER stores chat prompts, assistant answers, history, financial snapshots, or PII (emails/names).
// - Counts EVERY API attempt: if failover occurs, each provider call gets its own DB record.
// - DB queries (`db_query`) and DB fallbacks (`db_fallback`) are explicitly marked with NULL tokens.
// - Prefers provider-reported token counts (`provider`) over fallback estimates (`estimated`);
//   never computes assumed costs.

import crypto from 'node:crypto';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_PROVIDERS = new Set(['gemini', 'groq', 'openrouter']);
const VALID_ROUTES = new Set(['direct', 'llm1', 'llm2', 'fallback']);

export function resolveChatId(candidate) {
  if (typeof candidate === 'string') {
    const trimmed = candidate.trim().toLowerCase();
    if (UUID_RE.test(trimmed)) return trimmed;
  }
  return crypto.randomUUID();
}

function safeInt(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n);
}

function sanitizeCode(v, maxLen = 64) {
  if (!v) return null;
  return String(v).trim().toLowerCase().slice(0, maxLen) || null;
}

/**
 * Builds one or more strictly metadata-only rows for `ai_chat_usage_logs`.
 * - Direct DB query: 1 row (`response_source = 'db_query'`, NULL LLM/token fields).
 * - LLM route: 1 row per provider API attempt (failed attempts have `attempt_status = 'failed'`
 *   and NULL token counts; successful attempt has `attempt_status = 'ok'` and token counts).
 * - DB fallback after LLM outage/unconfigured: appends a final `response_source = 'db_fallback'` row.
 */
export function buildUsageLogRows({
  householdId,
  userId,
  memberId,
  chatId,
  requestId = crypto.randomUUID(),
  turnNumber = 1,
  result,
}) {
  const safeChatId = resolveChatId(chatId);
  const safeRequestId = resolveChatId(requestId);
  const safeTurn = Number.isInteger(turnNumber) && turnNumber >= 1 ? Math.min(turnNumber, 10000) : 1;
  const requestedTier = result?.tier === 1 || result?.tier === 2 ? result.tier : null;

  const base = {
    household_id: householdId,
    user_id: userId || null,
    member_id: memberId || null,
    chat_id: safeChatId,
    request_id: safeRequestId,
    turn_number: safeTurn,
  };

  // Case 1: Deterministic zero-LLM DB query
  if (result?.responseSource === 'db_query' || result?.routeUsed === 'direct') {
    return [{
      ...base,
      attempt_number: 1,
      response_source: 'db_query',
      route_used: 'direct',
      attempt_status: 'ok',
      query_intent: sanitizeCode(result?.intent, 64),
      requested_tier: null,
      llm_provider: null,
      model_used: null,
      is_fallback_attempt: false,
      fallback_from_provider: null,
      fallback_reason: null,
      error_kind: null,
      http_status: null,
      prompt_tokens: null,
      completion_tokens: null,
      total_tokens: null,
      token_count_source: null,
      latency_ms: safeInt(result?.usage?.latencyMs),
    }];
  }

  const attempts = Array.isArray(result?.attempts) && result.attempts.length
    ? result.attempts
    : (Array.isArray(result?.failover?.attempts) ? result.failover.attempts : []);

  const rows = [];

  // Case 2: Record every LLM provider API attempt individually
  for (let i = 0; i < attempts.length; i += 1) {
    const a = attempts[i];
    const ok = a.status === 'ok';
    const providerName = VALID_PROVIDERS.has(a.providerName)
      ? a.providerName
      : (a.provider === 'llm1' ? 'gemini' : 'groq');
    const routeUsed = VALID_ROUTES.has(a.provider) ? a.provider : 'llm1';
    const fromProvider = VALID_PROVIDERS.has(a.fallbackFromProvider) ? a.fallbackFromProvider : null;
    const tu = ok ? (a.tokenUsage || result?.usage || {}) : null;

    const promptTokens = ok ? (safeInt(tu?.promptTokens) ?? 0) : null;
    const completionTokens = ok ? (safeInt(tu?.completionTokens) ?? 0) : null;
    const totalTokens = ok ? (safeInt(tu?.totalTokens) ?? ((promptTokens ?? 0) + (completionTokens ?? 0))) : null;
    const tokenCountSource = ok ? (tu?.tokenCountSource === 'estimated' ? 'estimated' : 'provider') : null;

    rows.push({
      ...base,
      attempt_number: i + 1,
      response_source: 'llm',
      route_used: routeUsed,
      attempt_status: ok ? 'ok' : 'failed',
      query_intent: null,
      requested_tier: requestedTier,
      llm_provider: providerName,
      model_used: String(a.model || result?.modelUsed || 'unknown').slice(0, 120),
      is_fallback_attempt: Boolean(a.isFallbackAttempt || i > 0),
      fallback_from_provider: fromProvider,
      fallback_reason: sanitizeCode(a.fallbackReason, 64),
      error_kind: ok ? null : sanitizeCode(a.kind || 'error', 64),
      http_status: Number.isInteger(a.httpStatus) && a.httpStatus >= 100 && a.httpStatus <= 599 ? a.httpStatus : null,
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      total_tokens: totalTokens,
      token_count_source: tokenCountSource,
      latency_ms: safeInt(a.latencyMs),
    });
  }

  // Fallback safeguard: if an LLM answered without populated attempts array
  if (!rows.length && (result?.responseSource === 'llm' || result?.routeUsed === 'llm1' || result?.routeUsed === 'llm2')) {
    const tu = result?.usage || {};
    const promptTokens = safeInt(tu.promptTokens) ?? 0;
    const completionTokens = safeInt(tu.completionTokens) ?? 0;
    const totalTokens = safeInt(tu.totalTokens) ?? (promptTokens + completionTokens);
    const providerName = VALID_PROVIDERS.has(tu.provider) ? tu.provider : (result.routeUsed === 'llm1' ? 'gemini' : 'groq');
    rows.push({
      ...base,
      attempt_number: 1,
      response_source: 'llm',
      route_used: VALID_ROUTES.has(result.routeUsed) ? result.routeUsed : 'llm1',
      attempt_status: 'ok',
      query_intent: null,
      requested_tier: requestedTier,
      llm_provider: providerName,
      model_used: String(tu.model || result.modelUsed || 'unknown').slice(0, 120),
      is_fallback_attempt: false,
      fallback_from_provider: null,
      fallback_reason: null,
      error_kind: null,
      http_status: 200,
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      total_tokens: totalTokens,
      token_count_source: tu.tokenCountSource === 'estimated' ? 'estimated' : 'provider',
      latency_ms: safeInt(tu.latencyMs),
    });
  }

  // Case 3: DB fallback returned because no LLM succeeded or none configured
  if (result?.responseSource === 'db_fallback' || result?.routeUsed === 'fallback') {
    const lastAttempt = attempts.length ? attempts[attempts.length - 1] : null;
    rows.push({
      ...base,
      attempt_number: rows.length + 1,
      response_source: 'db_fallback',
      route_used: 'fallback',
      attempt_status: 'ok',
      query_intent: null,
      requested_tier: requestedTier,
      llm_provider: null,
      model_used: null,
      is_fallback_attempt: true,
      fallback_from_provider: VALID_PROVIDERS.has(lastAttempt?.providerName) ? lastAttempt.providerName : null,
      fallback_reason: sanitizeCode(lastAttempt?.kind || (attempts.length === 0 ? 'no_llm_configured' : 'all_providers_failed'), 64),
      error_kind: null,
      http_status: null,
      prompt_tokens: null,
      completion_tokens: null,
      total_tokens: null,
      token_count_source: null,
      latency_ms: safeInt(result?.usage?.latencyMs),
    });
  }

  return rows;
}

/**
 * Batch-inserts all attempt records for one chat turn into `ai_chat_usage_logs`.
 * Never throws so analytics logging cannot disrupt the assistant response.
 */
export async function recordChatUsage(supabase, params) {
  try {
    const rows = buildUsageLogRows(params);
    if (!params?.householdId || !rows.length) {
      return { ok: false, error: 'Missing householdId or empty usage rows' };
    }
    const { error } = await supabase.from('ai_chat_usage_logs').insert(rows);
    if (error) {
      console.error('[chat] usage analytics insert failed:', error.message);
      return { ok: false, error: error.message };
    }
    return { ok: true, count: rows.length };
  } catch (err) {
    console.error('[chat] usage analytics unexpected error:', err?.message);
    return { ok: false, error: err?.message || 'Unexpected usage logging error' };
  }
}

/* ───────────────────────── IST date helpers for analytics ───────────────────────── */

const IST_DATE_FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function toIstDate(isoString) {
  if (!isoString) return null;
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return null;
  return IST_DATE_FMT.format(d); // YYYY-MM-DD
}

export function toIstMonth(isoString) {
  const day = toIstDate(isoString);
  return day ? day.slice(0, 7) : null; // YYYY-MM
}

const PROVIDER_LABELS = {
  gemini: 'Gemini',
  groq: 'Groq',
  openrouter: 'OpenRouter',
};

export function providerLabel(provider) {
  if (!provider) return 'Direct DB';
  return PROVIDER_LABELS[provider] || provider;
}

/* ───────────────────────── analytics aggregator (Admin dashboard) ───────────────────────── */

/**
 * Aggregates raw `ai_chat_usage_logs` rows for the Admin AI Usage Dashboard.
 * - `periodRows`: rows within the selected month/window.
 * - `allMonthlyRows`: broader multi-month rows for Monthly Usage Comparison.
 * - `memberDirectory`: `authorized_members` rows (`id, display_name, role`) used ONLY to map
 *   opaque `member_id` to household display labels (no email PII exposed in output).
 */
export function aggregateAiUsage({ periodRows = [], allMonthlyRows = null, memberDirectory = [] }) {
  const memberById = new Map();
  for (const m of memberDirectory) {
    if (!m?.id) continue;
    memberById.set(m.id, {
      memberId: m.id,
      memberLabel: (m.display_name && String(m.display_name).trim())
        ? String(m.display_name).trim()
        : `Member ${String(m.id).slice(0, 6)}`,
      role: m.role || 'member',
    });
  }

  const resolveMember = (row) => {
    if (row.member_id && memberById.has(row.member_id)) return memberById.get(row.member_id);
    const key = row.member_id || row.user_id || 'unknown';
    return {
      memberId: key,
      memberLabel: `Member ${String(key).slice(0, 6)}`,
      role: 'member',
    };
  };

  const chatIds = new Set();
  const requestIds = new Set();
  let dbQueryCount = 0;
  let dbFallbackCount = 0;
  let totalLlmAttempts = 0;
  let successfulLlmRequests = 0;
  let failedLlmAttempts = 0;
  let fallbackAttempts = 0;
  let llmFailoverAttempts = 0;

  let inputTokens = 0;
  let outputTokens = 0;
  let totalTokens = 0;
  let providerReportedTokens = 0;
  let estimatedTokens = 0;
  let providerReportedCount = 0;
  let estimatedCount = 0;

  const providerMap = new Map();
  const modelMap = new Map();
  const memberMap = new Map();
  const chatMap = new Map();
  const dailyMap = new Map();
  const failureReasonMap = new Map();

  for (const r of periodRows) {
    const source = r.response_source || 'db_query';
    const isLlm = source === 'llm';
    const isOk = r.attempt_status !== 'failed';
    const isLlmOk = isLlm && isOk;
    const isLlmFail = isLlm && !isOk;

    const pTok = isLlmOk ? (Number(r.prompt_tokens) || 0) : 0;
    const cTok = isLlmOk ? (Number(r.completion_tokens) || 0) : 0;
    const tTok = isLlmOk ? (Number(r.total_tokens) || (pTok + cTok)) : 0;
    const latency = Number.isFinite(Number(r.latency_ms)) ? Number(r.latency_ms) : null;

    if (r.chat_id) chatIds.add(r.chat_id);
    if (r.request_id) requestIds.add(r.request_id);

    if (source === 'db_query') dbQueryCount += 1;
    else if (source === 'db_fallback') dbFallbackCount += 1;
    else if (isLlm) {
      totalLlmAttempts += 1;
      if (isLlmOk) successfulLlmRequests += 1;
      else failedLlmAttempts += 1;
    }

    if (r.is_fallback_attempt) {
      fallbackAttempts += 1;
      if (isLlm) llmFailoverAttempts += 1;
    }

    if (isLlmOk) {
      inputTokens += pTok;
      outputTokens += cTok;
      totalTokens += tTok;
      if (r.token_count_source === 'estimated') {
        estimatedTokens += tTok;
        estimatedCount += 1;
      } else {
        providerReportedTokens += tTok;
        providerReportedCount += 1;
      }
    }

    // 1. Usage by Provider (LLM providers)
    if (isLlm && r.llm_provider) {
      const pKey = r.llm_provider;
      let pb = providerMap.get(pKey);
      if (!pb) {
        pb = {
          provider: pKey,
          label: providerLabel(pKey),
          attempts: 0,
          requests: 0,
          failed: 0,
          fallbackAttempts: 0,
          inputTokens: 0,
          outputTokens: 0,
          totalTokens: 0,
          providerReportedTokens: 0,
          estimatedTokens: 0,
        };
        providerMap.set(pKey, pb);
      }
      pb.attempts += 1;
      if (isLlmOk) {
        pb.requests += 1;
        pb.inputTokens += pTok;
        pb.outputTokens += cTok;
        pb.totalTokens += tTok;
        if (r.token_count_source === 'estimated') pb.estimatedTokens += tTok;
        else pb.providerReportedTokens += tTok;
      } else {
        pb.failed += 1;
      }
      if (r.is_fallback_attempt) pb.fallbackAttempts += 1;
    }

    // 2. Usage by Provider & Model (includes DB Query & DB Fallback rows)
    const mKey = isLlm
      ? `llm|${r.llm_provider || 'unknown'}|${r.model_used || 'unknown'}`
      : `${source}|db|${source}`;
    let mb = modelMap.get(mKey);
    if (!mb) {
      mb = {
        responseSource: source,
        provider: isLlm ? (r.llm_provider || 'unknown') : null,
        providerLabel: isLlm ? providerLabel(r.llm_provider) : (source === 'db_query' ? 'Direct DB Query' : 'DB Fallback'),
        model: isLlm ? (r.model_used || 'unknown') : (source === 'db_query' ? 'Parameterized SQL (0 tokens)' : 'Structured DB Summary (0 tokens)'),
        attempts: 0,
        succeeded: 0,
        failed: 0,
        fallbackAttempts: 0,
        inputTokens: isLlm ? 0 : null,
        outputTokens: isLlm ? 0 : null,
        totalTokens: isLlm ? 0 : null,
        _latSum: 0,
        _latCnt: 0,
      };
      modelMap.set(mKey, mb);
    }
    mb.attempts += 1;
    if (isOk) mb.succeeded += 1;
    else mb.failed += 1;
    if (r.is_fallback_attempt) mb.fallbackAttempts += 1;
    if (isLlmOk) {
      mb.inputTokens += pTok;
      mb.outputTokens += cTok;
      mb.totalTokens += tTok;
    }
    if (latency !== null) {
      mb._latSum += latency;
      mb._latCnt += 1;
    }

    // 3. Usage by Household Member
    const member = resolveMember(r);
    let ub = memberMap.get(member.memberId);
    if (!ub) {
      ub = {
        memberId: member.memberId,
        memberLabel: member.memberLabel,
        role: member.role,
        _chats: new Set(),
        _requests: new Set(),
        dbQueryCount: 0,
        dbFallbackCount: 0,
        llmAttempts: 0,
        llmRequests: 0,
        failedAttempts: 0,
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
        _models: new Set(),
        lastUsedAt: r.created_at || null,
      };
      memberMap.set(member.memberId, ub);
    }
    if (r.chat_id) ub._chats.add(r.chat_id);
    if (r.request_id) ub._requests.add(r.request_id);
    if (source === 'db_query') ub.dbQueryCount += 1;
    else if (source === 'db_fallback') ub.dbFallbackCount += 1;
    else if (isLlm) {
      ub.llmAttempts += 1;
      if (isLlmOk) {
        ub.llmRequests += 1;
        ub.inputTokens += pTok;
        ub.outputTokens += cTok;
        ub.totalTokens += tTok;
        if (r.model_used) ub._models.add(r.model_used);
      } else {
        ub.failedAttempts += 1;
      }
    }
    if (r.created_at && (!ub.lastUsedAt || r.created_at > ub.lastUsedAt)) ub.lastUsedAt = r.created_at;

    // 4. Chat-wise usage
    const cKey = r.chat_id || r.request_id || r.id;
    let cb = chatMap.get(cKey);
    if (!cb) {
      cb = {
        chatId: cKey,
        memberId: member.memberId,
        memberLabel: member.memberLabel,
        _requests: new Set(),
        dbQueryCount: 0,
        dbFallbackCount: 0,
        llmRequests: 0,
        failedAttempts: 0,
        fallbackAttempts: 0,
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
        _models: new Map(),
        startedAt: r.created_at || null,
        lastActivityAt: r.created_at || null,
      };
      chatMap.set(cKey, cb);
    }
    if (r.request_id) cb._requests.add(r.request_id);
    if (source === 'db_query') cb.dbQueryCount += 1;
    else if (source === 'db_fallback') cb.dbFallbackCount += 1;
    else if (isLlmOk) {
      cb.llmRequests += 1;
      cb.inputTokens += pTok;
      cb.outputTokens += cTok;
      cb.totalTokens += tTok;
      const mName = r.model_used || 'unknown';
      const prev = cb._models.get(mName) || { provider: r.llm_provider, model: mName, requests: 0, totalTokens: 0 };
      prev.requests += 1;
      prev.totalTokens += tTok;
      cb._models.set(mName, prev);
    } else if (isLlmFail) {
      cb.failedAttempts += 1;
    }
    if (r.is_fallback_attempt) cb.fallbackAttempts += 1;
    if (r.created_at) {
      if (!cb.startedAt || r.created_at < cb.startedAt) cb.startedAt = r.created_at;
      if (!cb.lastActivityAt || r.created_at > cb.lastActivityAt) cb.lastActivityAt = r.created_at;
    }

    // 5. Daily usage trends (IST date)
    const dayKey = toIstDate(r.created_at) || 'unknown';
    let db = dailyMap.get(dayKey);
    if (!db) {
      db = {
        date: dayKey,
        _chats: new Set(),
        _requests: new Set(),
        dbQueryCount: 0,
        dbFallbackCount: 0,
        llmRequests: 0,
        failedAttempts: 0,
        fallbackAttempts: 0,
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
      };
      dailyMap.set(dayKey, db);
    }
    if (r.chat_id) db._chats.add(r.chat_id);
    if (r.request_id) db._requests.add(r.request_id);
    if (source === 'db_query') db.dbQueryCount += 1;
    else if (source === 'db_fallback') db.dbFallbackCount += 1;
    else if (isLlmOk) {
      db.llmRequests += 1;
      db.inputTokens += pTok;
      db.outputTokens += cTok;
      db.totalTokens += tTok;
    } else if (isLlmFail) {
      db.failedAttempts += 1;
    }
    if (r.is_fallback_attempt) db.fallbackAttempts += 1;

    // 6. Failure & fallback reasons
    if (isLlmFail) {
      const fKey = `${r.llm_provider || 'unknown'}|${r.model_used || 'unknown'}|${r.error_kind || 'error'}|${r.http_status || ''}`;
      let fb = failureReasonMap.get(fKey);
      if (!fb) {
        fb = {
          provider: r.llm_provider || 'unknown',
          providerLabel: providerLabel(r.llm_provider),
          model: r.model_used || 'unknown',
          errorKind: r.error_kind || 'error',
          httpStatus: r.http_status || null,
          count: 0,
        };
        failureReasonMap.set(fKey, fb);
      }
      fb.count += 1;
    }
  }

  // 7. Monthly usage comparison (uses broader multi-month window if provided)
  const monthlySource = Array.isArray(allMonthlyRows) ? allMonthlyRows : periodRows;
  const monthlyMap = new Map();
  for (const r of monthlySource) {
    const mKey = toIstMonth(r.created_at) || 'unknown';
    let mb = monthlyMap.get(mKey);
    if (!mb) {
      mb = {
        month: mKey,
        _chats: new Set(),
        _requests: new Set(),
        dbQueryCount: 0,
        dbFallbackCount: 0,
        llmAttempts: 0,
        llmRequests: 0,
        failedAttempts: 0,
        fallbackAttempts: 0,
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
      };
      monthlyMap.set(mKey, mb);
    }
    const source = r.response_source || 'db_query';
    const isLlm = source === 'llm';
    const isOk = r.attempt_status !== 'failed';
    if (r.chat_id) mb._chats.add(r.chat_id);
    if (r.request_id) mb._requests.add(r.request_id);
    if (source === 'db_query') mb.dbQueryCount += 1;
    else if (source === 'db_fallback') mb.dbFallbackCount += 1;
    else if (isLlm) {
      mb.llmAttempts += 1;
      if (isOk) {
        mb.llmRequests += 1;
        const pTok = Number(r.prompt_tokens) || 0;
        const cTok = Number(r.completion_tokens) || 0;
        const tTok = Number(r.total_tokens) || (pTok + cTok);
        mb.inputTokens += pTok;
        mb.outputTokens += cTok;
        mb.totalTokens += tTok;
      } else {
        mb.failedAttempts += 1;
      }
    }
    if (r.is_fallback_attempt) mb.fallbackAttempts += 1;
  }

  const totalUserTurns = requestIds.size || (dbQueryCount + successfulLlmRequests + dbFallbackCount);
  const dbResolutionRatePct = totalUserTurns > 0 ? Math.round((dbQueryCount / totalUserTurns) * 1000) / 10 : 0;
  const failureRatePct = totalLlmAttempts > 0 ? Math.round((failedLlmAttempts / totalLlmAttempts) * 1000) / 10 : 0;
  const fallbackRatePct = totalUserTurns > 0 ? Math.round((fallbackAttempts / totalUserTurns) * 1000) / 10 : 0;

  const byProvider = [...providerMap.values()]
    .map((p) => ({
      ...p,
      tokenSharePct: totalTokens > 0 ? Math.round((p.totalTokens / totalTokens) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.totalTokens - a.totalTokens || b.requests - a.requests);

  const byModel = [...modelMap.values()]
    .map((m) => ({
      responseSource: m.responseSource,
      provider: m.provider,
      providerLabel: m.providerLabel,
      model: m.model,
      attempts: m.attempts,
      succeeded: m.succeeded,
      failed: m.failed,
      fallbackAttempts: m.fallbackAttempts,
      inputTokens: m.inputTokens,
      outputTokens: m.outputTokens,
      totalTokens: m.totalTokens,
      avgLatencyMs: m._latCnt > 0 ? Math.round(m._latSum / m._latCnt) : null,
    }))
    .sort((a, b) => (b.totalTokens ?? -1) - (a.totalTokens ?? -1) || b.attempts - a.attempts);

  const byMember = [...memberMap.values()]
    .map((u) => ({
      memberId: u.memberId,
      memberLabel: u.memberLabel,
      role: u.role,
      totalChats: u._chats.size,
      totalTurns: u._requests.size,
      dbQueryCount: u.dbQueryCount,
      dbFallbackCount: u.dbFallbackCount,
      llmAttempts: u.llmAttempts,
      llmRequests: u.llmRequests,
      failedAttempts: u.failedAttempts,
      inputTokens: u.inputTokens,
      outputTokens: u.outputTokens,
      totalTokens: u.totalTokens,
      modelsUsed: [...u._models],
      lastUsedAt: u.lastUsedAt,
    }))
    .sort((a, b) => b.totalTokens - a.totalTokens || b.totalTurns - a.totalTurns);

  const byChat = [...chatMap.values()]
    .map((c) => ({
      chatId: c.chatId,
      memberId: c.memberId,
      memberLabel: c.memberLabel,
      totalTurns: c._requests.size,
      dbQueryCount: c.dbQueryCount,
      dbFallbackCount: c.dbFallbackCount,
      llmRequests: c.llmRequests,
      failedAttempts: c.failedAttempts,
      fallbackAttempts: c.fallbackAttempts,
      inputTokens: c.inputTokens,
      outputTokens: c.outputTokens,
      totalTokens: c.totalTokens,
      modelsUsed: [...c._models.values()].sort((a, b) => b.totalTokens - a.totalTokens),
      startedAt: c.startedAt,
      lastActivityAt: c.lastActivityAt,
    }))
    .sort((a, b) => String(b.lastActivityAt || '').localeCompare(String(a.lastActivityAt || '')))
    .slice(0, 100);

  const dailyTrends = [...dailyMap.values()]
    .map((d) => ({
      date: d.date,
      totalChats: d._chats.size,
      totalTurns: d._requests.size,
      dbQueryCount: d.dbQueryCount,
      dbFallbackCount: d.dbFallbackCount,
      llmRequests: d.llmRequests,
      failedAttempts: d.failedAttempts,
      fallbackAttempts: d.fallbackAttempts,
      inputTokens: d.inputTokens,
      outputTokens: d.outputTokens,
      totalTokens: d.totalTokens,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const monthlyComparison = [...monthlyMap.values()]
    .map((m) => ({
      month: m.month,
      totalChats: m._chats.size,
      totalTurns: m._requests.size,
      dbQueryCount: m.dbQueryCount,
      dbFallbackCount: m.dbFallbackCount,
      llmAttempts: m.llmAttempts,
      llmRequests: m.llmRequests,
      failedAttempts: m.failedAttempts,
      fallbackAttempts: m.fallbackAttempts,
      inputTokens: m.inputTokens,
      outputTokens: m.outputTokens,
      totalTokens: m.totalTokens,
    }))
    .sort((a, b) => b.month.localeCompare(a.month));

  const failures = {
    totalFailedAttempts: failedLlmAttempts,
    failureRatePct,
    totalFallbackAttempts: fallbackAttempts,
    llmFailoverAttempts,
    dbFallbackCount,
    fallbackRatePct,
    byReason: [...failureReasonMap.values()].sort((a, b) => b.count - a.count),
  };

  return {
    summary: {
      totalChats: chatIds.size,
      totalUserTurns,
      dbQueryCount,
      dbFallbackCount,
      dbResolutionRatePct,
      totalLlmAttempts,
      successfulLlmRequests,
      failedLlmAttempts,
      fallbackAttempts,
      inputTokens,
      outputTokens,
      totalTokens,
      providerReportedTokens,
      estimatedTokens,
      providerReportedCount,
      estimatedCount,
    },
    byProvider,
    byModel,
    byMember,
    byChat,
    dailyTrends,
    failures,
    monthlyComparison,
  };
}

/* ───────────────────────── CSV report builder (no PII, no chat content) ───────────────────────── */

function csvEscape(value) {
  if (value === null || value === undefined) return '';
  let s = String(value);
  // Mitigate spreadsheet formula injection
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function buildUsageCsv(analytics, section = 'attempts', rawRows = [], memberDirectory = []) {
  const memberById = new Map(memberDirectory.map((m) => [
    m.id,
    (m.display_name && String(m.display_name).trim()) || `Member ${String(m.id).slice(0, 6)}`,
  ]));

  const lines = [];
  const pushRow = (cols) => lines.push(cols.map(csvEscape).join(','));

  if (section === 'daily') {
    pushRow(['Date (IST)', 'Chats', 'User Turns', 'DB Queries (0 tokens)', 'AI Requests', 'Failed Attempts', 'Fallbacks', 'Input Tokens', 'Output Tokens', 'Total Tokens']);
    for (const d of analytics.dailyTrends) {
      pushRow([d.date, d.totalChats, d.totalTurns, d.dbQueryCount, d.llmRequests, d.failedAttempts, d.fallbackAttempts, d.inputTokens, d.outputTokens, d.totalTokens]);
    }
  } else if (section === 'members') {
    pushRow(['Member', 'Chats', 'User Turns', 'DB Queries', 'AI Requests', 'Failed Attempts', 'Input Tokens', 'Output Tokens', 'Total Tokens', 'Models Used']);
    for (const u of analytics.byMember) {
      pushRow([u.memberLabel, u.totalChats, u.totalTurns, u.dbQueryCount, u.llmRequests, u.failedAttempts, u.inputTokens, u.outputTokens, u.totalTokens, u.modelsUsed.join('; ')]);
    }
  } else if (section === 'models') {
    pushRow(['Source', 'Provider', 'Model', 'Total Attempts', 'Succeeded', 'Failed', 'Fallback Attempts', 'Input Tokens', 'Output Tokens', 'Total Tokens', 'Avg Latency (ms)']);
    for (const m of analytics.byModel) {
      pushRow([m.responseSource, m.providerLabel, m.model, m.attempts, m.succeeded, m.failed, m.fallbackAttempts, m.inputTokens ?? '', m.outputTokens ?? '', m.totalTokens ?? '', m.avgLatencyMs ?? '']);
    }
  } else if (section === 'chats') {
    pushRow(['Chat ID', 'Member', 'Turns', 'DB Queries', 'AI Requests', 'DB Fallbacks', 'Failed Attempts', 'Input Tokens', 'Output Tokens', 'Total Tokens', 'Models Used', 'Started At', 'Last Activity']);
    for (const c of analytics.byChat) {
      pushRow([c.chatId, c.memberLabel, c.totalTurns, c.dbQueryCount, c.llmRequests, c.dbFallbackCount, c.failedAttempts, c.inputTokens, c.outputTokens, c.totalTokens, c.modelsUsed.map((x) => x.model).join('; '), c.startedAt, c.lastActivityAt]);
    }
  } else if (section === 'monthly') {
    pushRow(['Month (IST)', 'Chats', 'User Turns', 'DB Queries', 'AI Attempts', 'AI Requests', 'Failed Attempts', 'Fallbacks', 'Input Tokens', 'Output Tokens', 'Total Tokens']);
    for (const m of analytics.monthlyComparison) {
      pushRow([m.month, m.totalChats, m.totalTurns, m.dbQueryCount, m.llmAttempts, m.llmRequests, m.failedAttempts, m.fallbackAttempts, m.inputTokens, m.outputTokens, m.totalTokens]);
    }
  } else {
    // Default: per-attempt granular metadata report (zero chat text, zero email PII)
    pushRow([
      'Timestamp', 'Date (IST)', 'Chat ID', 'Request ID', 'Turn', 'Attempt', 'Member',
      'Source', 'Route', 'Status', 'Intent', 'Provider', 'Model',
      'Fallback Attempt', 'Fallback From', 'Fallback Reason', 'Error Kind', 'HTTP Status',
      'Input Tokens', 'Output Tokens', 'Total Tokens', 'Token Count Source', 'Latency (ms)',
    ]);
    for (const r of rawRows) {
      const memberLabel = (r.member_id && memberById.get(r.member_id)) || `Member ${String(r.member_id || r.user_id || 'unknown').slice(0, 6)}`;
      pushRow([
        r.created_at,
        toIstDate(r.created_at),
        r.chat_id,
        r.request_id,
        r.turn_number,
        r.attempt_number,
        memberLabel,
        r.response_source,
        r.route_used,
        r.attempt_status,
        r.query_intent ?? '',
        r.llm_provider ?? '',
        r.model_used ?? '',
        r.is_fallback_attempt ? 'yes' : 'no',
        r.fallback_from_provider ?? '',
        r.fallback_reason ?? '',
        r.error_kind ?? '',
        r.http_status ?? '',
        r.prompt_tokens ?? '',
        r.completion_tokens ?? '',
        r.total_tokens ?? '',
        r.token_count_source ?? '',
        r.latency_ms ?? '',
      ]);
    }
  }

  return `${lines.join('\r\n')}\r\n`;
}
