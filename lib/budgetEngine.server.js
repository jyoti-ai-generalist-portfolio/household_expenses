// lib/budgetEngine.server.js
import 'server-only';
import { createClient } from '@/lib/supabase/server';

export async function fetchYearExpenses(supabase, householdId, year) {
  const client = supabase ?? (await createClient());
  const startDate = `${year}-01-01`;
  const endDate = `${year}-12-31`;

  const { data, error } = await client
    .from('expenses')
    .select('category, sub_category, amount_inr, expense_date')
    .eq('household_id', householdId)
    .gte('expense_date', startDate)
    .lte('expense_date', endDate);

  if (error) throw new Error(error.message);
  return data ?? [];
}