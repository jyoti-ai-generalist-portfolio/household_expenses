import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveChatId,
  buildUsageLogRows,
  aggregateAiUsage,
  buildUsageCsv,
} from '../lib/chatUsageLogger.js';

// Note: lib/aiRouter.js uses Next.js `@/` path aliases for masterData/categoryUtils/budgetEngine,
// so we test lib/chatUsageLogger.js directly here and separately verify token extraction logic
// and syntax across all files.

test('resolveChatId keeps valid UUIDs and generates fresh UUID for missing/invalid values', () => {
  const valid = '11111111-2222-4333-8444-555555555555';
  assert.equal(resolveChatId(valid), valid);
  assert.equal(resolveChatId(valid.toUpperCase()), valid);
  const generated = resolveChatId('not-a-uuid');
  assert.match(generated, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
});

test('buildUsageLogRows: Direct DB query creates 1 row with db_query and NULL tokens, zero chat text/PII', () => {
  const rows = buildUsageLogRows({
    householdId: 'hh-1',
    userId: 'user-1',
    memberId: 'mem-1',
    chatId: '11111111-2222-4333-8444-555555555555',
    requestId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
    turnNumber: 1,
    result: {
      answer: 'SECRET CHAT ANSWER THAT MUST NEVER BE LOGGED',
      routeUsed: 'direct',
      responseSource: 'db_query',
      modelUsed: null,
      intent: 'total_spend',
      failover: null,
      dataSnapshot: { title: 'Secret snapshot' },
      usage: { responseSource: 'db_query', latencyMs: 120 },
    },
  });

  assert.equal(rows.length, 1);
  const row = rows[0];
  assert.equal(row.response_source, 'db_query');
  assert.equal(row.route_used, 'direct');
  assert.equal(row.attempt_status, 'ok');
  assert.equal(row.query_intent, 'total_spend');
  assert.equal(row.llm_provider, null);
  assert.equal(row.model_used, null);
  assert.equal(row.prompt_tokens, null);
  assert.equal(row.completion_tokens, null);
  assert.equal(row.total_tokens, null);
  assert.equal(row.token_count_source, null);
  assert.equal(row.latency_ms, 120);

  // Privacy: no chat text, no email/name PII keys
  const serialized = JSON.stringify(row);
  assert.ok(!serialized.includes('SECRET CHAT ANSWER'));
  assert.ok(!serialized.includes('Secret snapshot'));
  assert.equal('member_email' in row, false);
  assert.equal('message' in row, false);
  assert.equal('answer' in row, false);
});

test('buildUsageLogRows: LLM failover records EVERY provider attempt as its own row', () => {
  const rows = buildUsageLogRows({
    householdId: 'hh-1',
    userId: 'user-1',
    memberId: 'mem-1',
    chatId: '11111111-2222-4333-8444-555555555555',
    requestId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
    turnNumber: 2,
    result: {
      answer: 'Groq analysis...',
      routeUsed: 'llm2',
      responseSource: 'llm',
      modelUsed: 'openai/gpt-oss-120b',
      tier: 1,
      usage: {
        responseSource: 'llm',
        provider: 'groq',
        model: 'openai/gpt-oss-120b',
        promptTokens: 800,
        completionTokens: 200,
        totalTokens: 1000,
        tokenCountSource: 'provider',
        latencyMs: 1400,
      },
      attempts: [
        {
          attemptNumber: 1,
          provider: 'llm1',
          providerName: 'gemini',
          model: 'gemini-3.5-flash-lite',
          status: 'failed',
          httpStatus: 429,
          kind: 'rate_limited',
          isFallbackAttempt: false,
          fallbackFromProvider: null,
          fallbackReason: null,
          latencyMs: 280,
          tokenUsage: null,
        },
        {
          attemptNumber: 2,
          provider: 'llm2',
          providerName: 'groq',
          model: 'openai/gpt-oss-120b',
          status: 'ok',
          httpStatus: 200,
          kind: 'ok',
          isFallbackAttempt: true,
          fallbackFromProvider: 'gemini',
          fallbackReason: 'rate_limited',
          latencyMs: 1100,
          tokenUsage: {
            promptTokens: 800,
            completionTokens: 200,
            totalTokens: 1000,
            tokenCountSource: 'provider',
          },
        },
      ],
    },
  });

  assert.equal(rows.length, 2);

  // Attempt 1: failed Gemini call
  assert.equal(rows[0].attempt_number, 1);
  assert.equal(rows[0].attempt_status, 'failed');
  assert.equal(rows[0].llm_provider, 'gemini');
  assert.equal(rows[0].error_kind, 'rate_limited');
  assert.equal(rows[0].http_status, 429);
  assert.equal(rows[0].total_tokens, null);
  assert.equal(rows[0].is_fallback_attempt, false);

  // Attempt 2: succeeded Groq fallback call
  assert.equal(rows[1].attempt_number, 2);
  assert.equal(rows[1].attempt_status, 'ok');
  assert.equal(rows[1].llm_provider, 'groq');
  assert.equal(rows[1].is_fallback_attempt, true);
  assert.equal(rows[1].fallback_from_provider, 'gemini');
  assert.equal(rows[1].fallback_reason, 'rate_limited');
  assert.equal(rows[1].prompt_tokens, 800);
  assert.equal(rows[1].completion_tokens, 200);
  assert.equal(rows[1].total_tokens, 1000);
  assert.equal(rows[1].token_count_source, 'provider');
  assert.equal(rows[0].request_id, rows[1].request_id);
});

test('buildUsageLogRows: Both LLMs fail -> 2 failed LLM rows + 1 db_fallback row with NULL tokens', () => {
  const rows = buildUsageLogRows({
    householdId: 'hh-1',
    userId: 'user-1',
    memberId: 'mem-1',
    chatId: '11111111-2222-4333-8444-555555555555',
    requestId: 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff',
    turnNumber: 3,
    result: {
      routeUsed: 'fallback',
      responseSource: 'db_fallback',
      modelUsed: null,
      tier: 2,
      usage: { responseSource: 'db_fallback', latencyMs: 2500 },
      attempts: [
        { attemptNumber: 1, provider: 'llm2', providerName: 'groq', model: 'openai/gpt-oss-120b', status: 'failed', httpStatus: null, kind: 'timeout', isFallbackAttempt: false, latencyMs: 1200, tokenUsage: null },
        { attemptNumber: 2, provider: 'llm1', providerName: 'gemini', model: 'gemini-3.5-flash-lite', status: 'failed', httpStatus: 503, kind: 'unavailable', isFallbackAttempt: true, fallbackFromProvider: 'groq', fallbackReason: 'timeout', latencyMs: 900, tokenUsage: null },
      ],
    },
  });

  assert.equal(rows.length, 3);
  assert.equal(rows[0].attempt_status, 'failed');
  assert.equal(rows[1].attempt_status, 'failed');
  assert.equal(rows[2].response_source, 'db_fallback');
  assert.equal(rows[2].attempt_status, 'ok');
  assert.equal(rows[2].is_fallback_attempt, true);
  assert.equal(rows[2].llm_provider, null);
  assert.equal(rows[2].total_tokens, null);
});

test('aggregateAiUsage & buildUsageCsv: computes accurate KPIs, provider shares, member/chat breakdowns, trends, failures & safe CSV', () => {
  const members = [
    { id: 'mem-admin', display_name: 'Asha', role: 'admin' },
    { id: 'mem-2', display_name: '=FormulaName', role: 'member' },
  ];

  const rows = [
    // Direct DB query by Asha
    {
      id: '1', member_id: 'mem-admin', chat_id: 'c1', request_id: 'r1', turn_number: 1, attempt_number: 1,
      response_source: 'db_query', route_used: 'direct', attempt_status: 'ok', query_intent: 'total_spend',
      llm_provider: null, model_used: null, is_fallback_attempt: false, prompt_tokens: null, completion_tokens: null, total_tokens: null, token_count_source: null,
      latency_ms: 85, created_at: '2026-12-03T06:00:00.000Z',
    },
    // Gemini success by Asha
    {
      id: '2', member_id: 'mem-admin', chat_id: 'c1', request_id: 'r2', turn_number: 2, attempt_number: 1,
      response_source: 'llm', route_used: 'llm1', attempt_status: 'ok',
      llm_provider: 'gemini', model_used: 'gemini-3.5-flash-lite', is_fallback_attempt: false,
      prompt_tokens: 500, completion_tokens: 150, total_tokens: 650, token_count_source: 'provider',
      latency_ms: 900, created_at: '2026-12-03T06:05:00.000Z',
    },
    // Gemini 429 fail -> Groq fallback success by Member 2
    {
      id: '3', member_id: 'mem-2', chat_id: 'c2', request_id: 'r3', turn_number: 1, attempt_number: 1,
      response_source: 'llm', route_used: 'llm1', attempt_status: 'failed',
      llm_provider: 'gemini', model_used: 'gemini-3.5-flash-lite', is_fallback_attempt: false,
      error_kind: 'rate_limited', http_status: 429,
      prompt_tokens: null, completion_tokens: null, total_tokens: null, token_count_source: null,
      latency_ms: 250, created_at: '2026-12-04T04:00:00.000Z',
    },
    {
      id: '4', member_id: 'mem-2', chat_id: 'c2', request_id: 'r3', turn_number: 1, attempt_number: 2,
      response_source: 'llm', route_used: 'llm2', attempt_status: 'ok',
      llm_provider: 'groq', model_used: 'openai/gpt-oss-120b', is_fallback_attempt: true,
      fallback_from_provider: 'gemini', fallback_reason: 'rate_limited',
      prompt_tokens: 250, completion_tokens: 100, total_tokens: 350, token_count_source: 'estimated',
      latency_ms: 1100, created_at: '2026-12-04T04:00:02.000Z',
    },
  ];

  const analytics = aggregateAiUsage({ periodRows: rows, allMonthlyRows: rows, memberDirectory: members });

  assert.equal(analytics.summary.totalChats, 2);
  assert.equal(analytics.summary.totalUserTurns, 3);
  assert.equal(analytics.summary.dbQueryCount, 1);
  assert.equal(analytics.summary.totalLlmAttempts, 3);
  assert.equal(analytics.summary.successfulLlmRequests, 2);
  assert.equal(analytics.summary.failedLlmAttempts, 1);
  assert.equal(analytics.summary.inputTokens, 750);
  assert.equal(analytics.summary.outputTokens, 250);
  assert.equal(analytics.summary.totalTokens, 1000);
  assert.equal(analytics.summary.providerReportedTokens, 650);
  assert.equal(analytics.summary.estimatedTokens, 350);

  // Provider shares: Gemini 65%, Groq 35%
  assert.equal(analytics.byProvider[0].provider, 'gemini');
  assert.equal(analytics.byProvider[0].tokenSharePct, 65);
  assert.equal(analytics.byProvider[1].provider, 'groq');
  assert.equal(analytics.byProvider[1].tokenSharePct, 35);

  // Member breakdown & Chat breakdown
  assert.equal(analytics.byMember.length, 2);
  assert.equal(analytics.byChat.length, 2);
  assert.equal(analytics.dailyTrends.length, 2);
  assert.equal(analytics.monthlyComparison.length, 1);
  assert.equal(analytics.monthlyComparison[0].month, '2026-12');
  assert.equal(analytics.failures.totalFailedAttempts, 1);
  assert.equal(analytics.failures.byReason[0].errorKind, 'rate_limited');

  // CSV formula injection sanitization
  const csv = buildUsageCsv(analytics, 'members', rows, members);
  assert.ok(csv.includes("'=FormulaName"), 'Leading = in member display name must be formula-escaped');
  assert.ok(!csv.includes('@'), 'No email addresses in CSV export');
});
