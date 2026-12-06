//app/api/v1/expenses/route.js
import { NextResponse } from 'next/server';
import { requireMember } from '@/lib/authGuard';
import { validateExpense } from '@/lib/validateExpense';
import { getSettings } from '@/lib/routeContext';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const auth = await requireMember();
  if (auth.error) return auth.error;
  const { supabase, member } = auth;
  const p = new URL(request.url).searchParams;

  const limit = Math.min(Math.max(parseInt(p.get('limit') ?? '25', 10) || 25, 1), 100);
  const offset = Math.max(parseInt(p.get('offset') ?? '0', 10) || 0, 0);

  let q = supabase
    .from('expenses')
    .select('*', { count: 'exact' })
    .eq('household_id', member.household_id)
    .order('expense_date', { ascending: false })
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1);

  if (p.get('from')) q = q.gte('expense_date', p.get('from'));
  if (p.get('to')) q = q.lte('expense_date', p.get('to'));
  for (const f of ['category', 'sub_category', 'payment_mode', 'paid_for', 'property_location']) {
    if (p.get(f)) q = q.eq(f, p.get(f));
  }
  const search = (p.get('q') ?? '').replace(/[%,()*]/g, ' ').trim();
  if (search) q = q.or(`merchant.ilike.%${search}%,notes.ilike.%${search}%`);

  const { data, count, error } = await q;
  if (error) return NextResponse.json({ error: 'Could not load expenses.' }, { status: 500 });
  return NextResponse.json({ expenses: data, total: count ?? data.length, limit, offset });
}

export async function POST(request) {
  const auth = await requireMember();
  if (auth.error) return auth.error;
  const { supabase, user, member } = auth;

  const body = await request.json().catch(() => null);
  if (!body) return NextResponse.json({ error: 'Send a JSON body.' }, { status: 400 });


  // Household settings (custom lists merged over static defaults).
  let settings;
  try {
   settings = await getSettings(supabase, member.household_id);
  } catch (e) {
    console.error('settings load failed:', e);
    return NextResponse.json({ error: 'Could not load household settings.' }, { status: 500 });
  }

  

  const rawDate = String(body.expense_date ?? body.date ?? '').trim();
  const dmy = rawDate.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  const normalizedDate = dmy ? `${dmy[3]}-${dmy[2]}-${dmy[1]}` : rawDate;

  const normalizedInput = {
    ...body,
    expense_date: normalizedDate,
    amount_inr: body.amount_inr ?? body.amount,
  };

  const { ok, errors, value } = validateExpense(normalizedInput, settings || {});
  if (!ok) {
    return NextResponse.json(
      { error: 'Fix the highlighted fields.', fields: errors },
      { status: 422 }
    );
  }

  const { data, error } = await supabase
    .from('expenses')
    .insert({ ...value, household_id: member.household_id, source_type: 'manual', created_by: user.id })
    .select()
    .single();
  if (error) return NextResponse.json({ error: 'Could not save the expense.' }, { status: 500 });
  return NextResponse.json({ expense: data }, { status: 201 });
}
