// lib/routeContext.js
import { NextResponse } from 'next/server';
import { requireMember } from '@/lib/authGuard';
import { createClient } from '@/lib/supabase/server';

export const json = (data, status = 200) => NextResponse.json(data, { status });

/**
 * requireMember() returns { supabase, user, member } or { error: NextResponse }.
 * Returns { response } when the caller must stop, else { supabase, user, member, householdId }.
 */
export async function getMemberContext() {
  const auth = await requireMember();
  if (auth.error) return { response: auth.error };
  return {
    supabase: auth.supabase,
    user: auth.user,
    member: auth.member,
    householdId: auth.member.household_id,
  };
}

/** Dynamic lists from app_settings (id = 1) using the configured DB schema. */
export async function getSettings(supabase) {
  const client = supabase ?? (await createClient());
  const { data, error } = await client
    .from('app_settings')
    .select('categories, properties, payment_modes, family_members, defaults')
    .eq('id', 1)
    .single();
  if (error) throw new Error(`Could not load app_settings: ${error.message}`);
  return data;
}