// app/api/v1/subscriptions/[id]/log/route.js
import { NextResponse } from 'next/server';
import { requireMember } from '@/lib/authGuard';
import { validateExpense } from '@/lib/validateExpense';
import { getSettings } from '@/lib/routeContext';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function normalizeDate(raw) {
  const s = String(raw ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const dmy = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
  return s;
}

export async function POST(request, { params }) {
  const auth = await requireMember();
  if (auth.error) return auth.error;
  const { supabase, user, member } = auth;
  const { id } = await params;

  if (!id) {
    return NextResponse.json({ error: 'Subscription ID is required.' }, { status: 400 });
  }

  const body = await request.json().catch(() => null);
  if (!body) {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  // 1. Fetch the recurring mandate scoped to the member's household
  const { data: mandate, error: mandateErr } = await supabase
    .from('recurring_mandates')
    .select('*')
    .eq('id', id)
    .eq('household_id', member.household_id)
    .maybeSingle();

  if (mandateErr) {
    console.error('[POST /api/v1/subscriptions/[id]/log] mandate fetch error:', mandateErr);
    return NextResponse.json({ error: 'Could not load subscription mandate.' }, { status: 500 });
  }
  if (!mandate) {
    return NextResponse.json({ error: 'Subscription not found.' }, { status: 404 });
  }

  const expenseDate = normalizeDate(body.expense_date);
  const amountInr = Number(body.amount_inr ?? mandate.amount_inr);
  const force = Boolean(body.force);

  // 2. Check for duplicate expense on the same date/merchant unless `force: true`
  if (!force && /^\d{4}-\d{2}-\d{2}$/.test(expenseDate) && mandate.service_name) {
    const { data: existing, error: dupErr } = await supabase
      .from('expenses')
      .select('id, expense_date, amount_inr, merchant')
      .eq('household_id', member.household_id)
      .eq('expense_date', expenseDate)
      .eq('merchant', mandate.service_name)
      .limit(1);

    if (dupErr) {
      console.error('[POST /api/v1/subscriptions/[id]/log] duplicate check error:', dupErr);
    } else if (existing && existing.length > 0) {
      return NextResponse.json(
        {
          error: `An expense for "${mandate.service_name}" is already logged on ${expenseDate}. Log anyway?`,
          duplicate: existing[0],
        },
        { status: 409 }
      );
    }
  }

  // 3. Load household settings (custom lists merged over defaults) and validate
  
   // Household settings (custom lists merged over static defaults).
  let settings;
  try {
   settings = await getSettings(supabase, member.household_id);
  } catch (e) {
    console.error('settings load failed:', e);
    return NextResponse.json({ error: 'Could not load household settings.' }, { status: 500 });
  }


  const candidate = {
    expense_date: expenseDate,
    amount_inr: amountInr,
    category: body.category ?? mandate.category,
    sub_category: body.sub_category ?? mandate.sub_category ?? '',
    merchant: body.merchant ?? mandate.service_name,
    payment_mode: body.payment_mode ?? mandate.payment_mode,
    paid_for: body.paid_for ?? mandate.paid_for,
    property_location: body.property_location ?? mandate.property_location,
    notes:
      body.notes ??
      (mandate.notes ? `${mandate.service_name} — ${mandate.notes}` : `Logged from ${mandate.service_name}`),
  };

  const { ok, errors, value } = validateExpense(candidate, settings || {});
  if (!ok) {
    const firstMsg = Object.values(errors)[0] || 'Please check the expense details.';
    return NextResponse.json(
      { error: firstMsg, fields: errors },
      { status: 422 }
    );
  }

  // 4. Insert into `expenses`
  const { data: created, error: insertErr } = await supabase
    .from('expenses')
    .insert({
      ...value,
      household_id: member.household_id,
      source_type: 'subscription',
      created_by: user.id,
    })
    .select()
    .single();

  if (insertErr) {
    console.error('[POST /api/v1/subscriptions/[id]/log] insert error:', insertErr);
    return NextResponse.json(
      { error: 'Could not save the expense.' },
      { status: 500 }
    );
  }

  return NextResponse.json({ expense: created }, { status: 201 });
}
