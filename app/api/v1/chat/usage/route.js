// GET /api/v1/chat/usage?month=YYYY-MM&months=6&format=json|csv&section=attempts|daily|members|models|chats|monthly
// ADMINISTRATOR ONLY (enforced via lib/authGuard.js requireAdmin() + Postgres RLS).
// Returns aggregate household AI & DB usage analytics (daily trends, provider/model split,
// household member breakdown, chat-wise breakdown, failures/fallbacks, monthly comparison)
// or streams a downloadable CSV report. Contains NO chat text and NO email PII.
import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/authGuard';
import { json } from '@/lib/routeContext';
import { aggregateAiUsage, buildUsageCsv, toIstMonth } from '@/lib/chatUsageLogger';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const PAGE = 1000;
const MAX_LOGS = 25000;
const MONTH_RE = /^20\d{2}-(0[1-9]|1[0-2])$/;
const VALID_SECTIONS = new Set(['attempts', 'daily', 'members', 'models', 'chats', 'monthly']);

const USAGE_COLS = [
  'id',
  'member_id',
  'user_id',
  'chat_id',
  'request_id',
  'turn_number',
  'attempt_number',
  'response_source',
  'route_used',
  'attempt_status',
  'query_intent',
  'requested_tier',
  'llm_provider',
  'model_used',
  'is_fallback_attempt',
  'fallback_from_provider',
  'fallback_reason',
  'error_kind',
  'http_status',
  'prompt_tokens',
  'completion_tokens',
  'total_tokens',
  'token_count_source',
  'latency_ms',
  'created_at',
].join(',');

/** Converts YYYY-MM (IST) into inclusive start and exclusive end UTC ISO timestamps. */
function istMonthBounds(monthStr) {
  const [y, m] = monthStr.split('-').map(Number);
  const startIst = `${y}-${String(m).padStart(2, '0')}-01T00:00:00+05:30`;
  const nextY = m === 12 ? y + 1 : y;
  const nextM = m === 12 ? 1 : m + 1;
  const endIst = `${nextY}-${String(nextM).padStart(2, '0')}-01T00:00:00+05:30`;
  return {
    fromIso: new Date(startIst).toISOString(),
    toExclusiveIso: new Date(endIst).toISOString(),
  };
}

function shiftMonth(monthStr, deltaMonths) {
  const [y, m] = monthStr.split('-').map(Number);
  const total = y * 12 + (m - 1) + deltaMonths;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return `${ny}-${String(nm).padStart(2, '0')}`;
}

async function fetchUsageRows(supabase, householdId, { fromIso, toExclusiveIso }) {
  const rows = [];
  for (let offset = 0; offset < MAX_LOGS; offset += PAGE) {
    let q = supabase
      .from('ai_chat_usage_logs')
      .select(USAGE_COLS)
      .eq('household_id', householdId)
      .order('created_at', { ascending: false });

    if (fromIso) q = q.gte('created_at', fromIso);
    if (toExclusiveIso) q = q.lt('created_at', toExclusiveIso);

    const { data, error } = await q.range(offset, offset + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data || []));
    if (!data || data.length < PAGE) break;
  }
  return rows;
}

export async function GET(request) {
  // Strictly enforce household administrator access.
  const auth = await requireAdmin();
  if (auth.error) return auth.error;
  const { supabase, member } = auth;
  const householdId = member.household_id;

  const { searchParams } = new URL(request.url);
  const currentMonth = toIstMonth(new Date().toISOString());
  const rawMonth = searchParams.get('month')?.trim();
  const isAllTime = rawMonth === 'all';
  const selectedMonth = isAllTime
    ? 'all'
    : (rawMonth && MONTH_RE.test(rawMonth) ? rawMonth : currentMonth);

  const compareMonthsRaw = Number(searchParams.get('months'));
  const compareMonths = Number.isInteger(compareMonthsRaw) && compareMonthsRaw >= 2 && compareMonthsRaw <= 12
    ? compareMonthsRaw
    : 6;

  const format = (searchParams.get('format') || 'json').toLowerCase();
  const rawSection = (searchParams.get('section') || 'attempts').toLowerCase();
  const section = VALID_SECTIONS.has(rawSection) ? rawSection : 'attempts';

  try {
    // Load multi-month window for Monthly Comparison + filter for selected period.
    const compareStartMonth = shiftMonth(selectedMonth === 'all' ? currentMonth : selectedMonth, -(compareMonths - 1));
    const compareBounds = isAllTime
      ? { fromIso: null, toExclusiveIso: null }
      : {
          fromIso: istMonthBounds(compareStartMonth).fromIso,
          toExclusiveIso: istMonthBounds(selectedMonth).toExclusiveIso,
        };

    const [allRows, membersRes] = await Promise.all([
      fetchUsageRows(supabase, householdId, compareBounds),
      supabase
        .from('authorized_members')
        .select('id,display_name,role')
        .eq('household_id', householdId),
    ]);

    const memberDirectory = membersRes.data || [];

    const periodRows = isAllTime
      ? allRows
      : allRows.filter((r) => toIstMonth(r.created_at) === selectedMonth);

    const analytics = aggregateAiUsage({
      periodRows,
      allMonthlyRows: allRows,
      memberDirectory,
    });

    if (format === 'csv') {
      const csv = buildUsageCsv(analytics, section, periodRows, memberDirectory);
      const filename = `ai-usage-${selectedMonth}-${section}.csv`;
      return new NextResponse(csv, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'Cache-Control': 'no-store',
        },
      });
    }

    return json({
      scope: 'household_admin',
      selectedMonth,
      currentMonth,
      compareMonths,
      ...analytics,
    });
  } catch (e) {
    console.error('[chat/usage] failed:', e?.message);
    return json({ error: 'Could not load AI usage analytics right now.' }, 500);
  }
}
