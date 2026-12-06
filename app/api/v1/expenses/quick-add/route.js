//app/api/v1/expenses/quick-add/route.js
import { NextResponse } from 'next/server';
import { requireMember } from '@/lib/authGuard';
import { validateExpense } from '@/lib/validateExpense';
import { getSettings } from '@/lib/routeContext';

export const dynamic = 'force-dynamic';

export async function GET() {
  const auth = await requireMember();
  if (auth.error) return auth.error;
  const { supabase, member } = auth;
  const { data, error } = await supabase
    .from('quick_add_templates').select('*')
    .eq('household_id', member.household_id).eq('is_active', true)
    .order('sort_order', { ascending: true });
  if (error) return NextResponse.json({ error: 'Could not load quick-add presets.' }, { status: 500 });
  return NextResponse.json({ templates: data });
}

// One-click "Done": logs the preset as an expense. Body: { template_id, amount_inr?, expense_date? }
export async function POST(request) {
  const auth = await requireMember();
  if (auth.error) return auth.error;
  const { supabase, user, member } = auth;

  const body = await request.json().catch(() => null);
  if (!body?.template_id) return NextResponse.json({ error: 'Choose a quick-add preset.' }, { status: 400 });

  /*
  const [{ data: t, error: tErr }, settings] = await Promise.all([
  supabase
    .from('quick_add_templates').select('*')
    .eq('id', body.template_id).eq('household_id', member.household_id).eq('is_active', true).maybeSingle(),
  getSettings(supabase, member.household_id).catch((e) => {
    console.error('settings load failed:', e);
    return null;
  }),
]);*/
  const [{ data: t, error: tErr }, settings] = await Promise.all([
  supabase
    .from('quick_add_templates').select('*')
    .eq('id', body.template_id).eq('household_id', member.household_id).eq('is_active', true).maybeSingle(),
  getSettings(supabase, member.household_id).catch((e) => {
    console.error('settings load failed:', e);
    return null;
  }),
  ]);
  if (!settings) return NextResponse.json({ error: 'Could not load household settings.' }, { status: 500 });
  

  if (tErr) return NextResponse.json({ error: 'Could not load the preset.' }, { status: 500 });
  if (!t) return NextResponse.json({ error: 'Preset not found.' }, { status: 404 });

  const today = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10); // IST calendar date
  const { ok, errors, value } = validateExpense(
    {
      expense_date: body.expense_date ?? today,
      amount_inr: body.amount_inr ?? t.default_amount_inr,
      category: t.category, sub_category: t.sub_category, merchant: t.merchant,
      payment_mode: t.payment_mode, paid_for: t.paid_for, property_location: t.property_location,
      notes: null,
    },
    settings || {}
  );
  if (!ok) return NextResponse.json({ error: errors.amount_inr ?? 'Fix the preset details.', fields: errors }, { status: 422 });

  const { data, error } = await supabase
    .from('expenses').insert({ ...value, household_id: member.household_id, source_type: 'quick_add', created_by: user.id })
    .select().single();
  if (error) return NextResponse.json({ error: 'Could not log the expense.' }, { status: 500 });
  return NextResponse.json({ expense: data }, { status: 201 });
}
