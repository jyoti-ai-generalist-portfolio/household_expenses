// app/api/v1/expenses/summary/route.js
// GET /api/v1/expenses/summary?month=YYYY-MM   (defaults to the current month in IST)
// Returns the full-month total, count and category breakdown, so the dashboard
// never has to sum a limited page of rows.
import { NextResponse } from 'next/server';
import { requireMember } from '@/lib/authGuard';

export const dynamic = 'force-dynamic';

const PAGE = 1000;
const round2 = (n) => Math.round(n * 100) / 100;

function istMonth() {
  return new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 7);
}

export async function GET(request) {
  const auth = await requireMember();
  if (auth.error) return auth.error;
  const { supabase, member } = auth;

  const raw = new URL(request.url).searchParams.get('month') ?? istMonth();
  const m = raw.match(/^(\d{4})-(\d{2})$/);
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) {
    return NextResponse.json({ error: 'month must be YYYY-MM.' }, { status: 400 });
  }
  const year = Number(m[1]);
  const mon = Number(m[2]);
  const lastDay = new Date(Date.UTC(year, mon, 0)).getUTCDate();
  const from = `${raw}-01`;
  const to = `${raw}-${String(lastDay).padStart(2, '0')}`;

  let total = 0;
  let count = 0;
  const byCategory = new Map();

  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await supabase
      .from('expenses')
      .select('category, amount_inr')
      .eq('household_id', member.household_id)
      .gte('expense_date', from)
      .lte('expense_date', to)
      .order('expense_date', { ascending: true })
      .order('id', { ascending: true }) // stable order so pages never overlap
      .range(offset, offset + PAGE - 1);

    if (error) {
      console.error('expenses summary error:', error);
      return NextResponse.json({ error: 'Could not load the monthly summary.' }, { status: 500 });
    }

    for (const r of data) {
      const amt = Number(r.amount_inr) || 0;
      total += amt;
      count += 1;
      byCategory.set(r.category, (byCategory.get(r.category) || 0) + amt);
    }
    if (data.length < PAGE) break;
  }

  return NextResponse.json({
    month: raw,
    total_inr: round2(total),
    count,
    by_category: [...byCategory.entries()]
      .map(([category, amt]) => ({ category, total_inr: round2(amt) }))
      .sort((a, b) => b.total_inr - a.total_inr),
  });
}
