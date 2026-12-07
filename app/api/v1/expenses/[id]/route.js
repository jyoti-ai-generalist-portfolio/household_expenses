// app/api/v1/expenses/[id]/route.js
import { NextResponse } from 'next/server';
import { requireMember } from '@/lib/authGuard';
import { validateExpense } from '@/lib/validateExpense';
import { getSettings } from '@/lib/routeContext';

export const dynamic = 'force-dynamic';

export async function GET(request, { params }) {
  const auth = await requireMember();
  if (auth.error) return auth.error;
  const { supabase, member } = auth;
  const { id } = await params;

  const { data, error } = await supabase
    .from('expenses')
    .select('*')
    .eq('id', id)
    .eq('household_id', member.household_id)
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: 'Could not load the expense.' }, { status: 500 });
  }
  if (!data) {
    return NextResponse.json({ error: 'Expense not found.' }, { status: 404 });
  }

  return NextResponse.json({ expense: data });
}

export async function PATCH(request, { params }) {
  const auth = await requireMember();
  if (auth.error) return auth.error;
  const { supabase, member } = auth;
  const { id } = await params;

  const body = await request.json().catch(() => null);
  if (!body) {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const [{ data: existing, error: fetchErr }, settings] = await Promise.all([
    supabase
      .from('expenses')
      .select('*')
      .eq('id', id)
      .eq('household_id', member.household_id)
      .maybeSingle(),
    getSettings(supabase, member.household_id).catch((e) => {
      console.error('settings load failed:', e);
      return null;
    }),
  ]);

  if (!settings) {
    return NextResponse.json({ error: 'Could not load household settings.' }, { status: 500 });
  }
  if (fetchErr) {
    return NextResponse.json({ error: 'Could not load the expense.' }, { status: 500 });
  }
  if (!existing) {
    return NextResponse.json({ error: 'Expense not found.' }, { status: 404 });
  }

  const { ok, errors, value } = validateExpense(
    {
      expense_date: body.expense_date ?? existing.expense_date,
      amount_inr: body.amount_inr ?? existing.amount_inr,
      category: body.category ?? existing.category,
      sub_category: body.sub_category ?? existing.sub_category,
      merchant: body.merchant !== undefined ? body.merchant : existing.merchant,
      payment_mode: body.payment_mode ?? existing.payment_mode,
      paid_for: body.paid_for ?? existing.paid_for,
      property_location: body.property_location ?? existing.property_location,
      notes: body.notes !== undefined ? body.notes : existing.notes,
    },
    settings
  );

  if (!ok) {
    return NextResponse.json(
      { error: 'Fix the highlighted fields.', fields: errors },
      { status: 422 }
    );
  }

  const { data, error } = await supabase
    .from('expenses')
    .update(value)
    .eq('id', id)
    .eq('household_id', member.household_id)
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: 'Could not update the expense.' }, { status: 500 });
  }

  return NextResponse.json({ expense: data });
}

export async function DELETE(request, { params }) {
  const auth = await requireMember();
  if (auth.error) return auth.error;
  const { supabase, member } = auth;
  const { id } = await params;

  const { data, error } = await supabase
    .from('expenses')
    .delete()
    .eq('id', id)
    .eq('household_id', member.household_id)
    .select('id')
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: 'Could not delete the expense.' }, { status: 500 });
  }
  if (!data) {
    return NextResponse.json({ error: 'Expense not found.' }, { status: 404 });
  }

  return NextResponse.json({ ok: true });
}
