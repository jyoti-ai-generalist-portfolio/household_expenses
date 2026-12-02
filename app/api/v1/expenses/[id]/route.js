//app/api/v1/expenses/[id]/route.js
import { NextResponse } from 'next/server';
import { requireMember } from '@/lib/authGuard';
import { validateExpense } from '@/lib/validateExpense';

export async function PATCH(request, { params }) {
  const auth = await requireMember();
  if (auth.error) return auth.error;
  const { supabase, member } = auth;
  const { id } = await params;

  const body = await request.json().catch(() => null);

  const { data: settings } = await supabase
    .from('app_settings')
    .select('categories, properties, payment_modes, family_members')
    .eq('id', 1)
    .maybeSingle();

  const { ok, errors, value } = validateExpense(body ?? {}, settings || {});
  if (!ok) return NextResponse.json({ error: 'Fix the highlighted fields.', fields: errors }, { status: 422 });

  const { data, error } = await supabase
    .from('expenses').update(value).eq('id', id).eq('household_id', member.household_id).select().maybeSingle();
  if (error) return NextResponse.json({ error: 'Could not update the expense.' }, { status: 500 });
  if (!data) return NextResponse.json({ error: 'Expense not found.' }, { status: 404 });
  return NextResponse.json({ expense: data });
}

export async function DELETE(_request, { params }) {
  const auth = await requireMember();
  if (auth.error) return auth.error;
  const { supabase, member } = auth;
  const { id } = await params;

  const { data, error } = await supabase
    .from('expenses').delete().eq('id', id).eq('household_id', member.household_id).select('id').maybeSingle();
  if (error) return NextResponse.json({ error: 'Could not delete the expense.' }, { status: 500 });
  if (!data) return NextResponse.json({ error: 'Expense not found.' }, { status: 404 });
  return NextResponse.json({ deleted: true, id });
}
