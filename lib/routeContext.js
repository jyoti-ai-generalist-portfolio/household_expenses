// lib/routeContext.js
import { NextResponse } from 'next/server';
import { requireMember, requireAdmin } from '@/lib/authGuard';
import { createClient } from '@/lib/supabase/server';
import { DEFAULT_SETTINGS } from '@/lib/masterData';

export const json = (data, status = 200) => NextResponse.json(data, { status });

/**
 * requireMember() returns { supabase, user, member, isAdmin } or { error: NextResponse }.
 * Returns { response } when the caller must stop, else { supabase, user, member, householdId, isAdmin }.
 */
export async function getMemberContext() {
  const auth = await requireMember();
  if (auth.error) return { response: auth.error };
  return {
    supabase: auth.supabase,
    user: auth.user,
    member: auth.member,
    householdId: auth.member.household_id,
    isAdmin: auth.isAdmin,
  };
}


/**
 * Enforces `role === 'admin'`. Returns { response } on 401/403, else { supabase, user, member, householdId, isAdmin: true }.
 */
export async function getAdminContext() {
  const auth = await requireAdmin();
  if (auth.error) return { response: auth.error };
  return {
    supabase: auth.supabase,
    user: auth.user,
    member: auth.member,
    householdId: auth.member.household_id,
    isAdmin: true,
  };
}

/**
 * Dynamic lists from `app_settings` scoped to `householdId`.
 * Falls back cleanly to `DEFAULT_SETTINGS` from `config/household.config.json` on first-time setup or after reset.
 */
export async function getSettings(supabase, householdId) {
  const client = supabase ?? (await createClient());

  let targetHouseholdId = householdId;
  if (!targetHouseholdId) {
    const { data: { user } } = await client.auth.getUser();
    if (user?.email) {
      const { data: member } = await client
        .from('authorized_members')
        .select('household_id')
        .eq('email', user.email.toLowerCase())
        .maybeSingle();
      targetHouseholdId = member?.household_id;
    }
  }

  let query = client
    .from('app_settings')
    .select('household_id, currency, categories, properties, payment_modes, family_members, defaults, updated_at');

  if (targetHouseholdId) {
    query = query.eq('household_id', targetHouseholdId);
  }

  const { data, error } = await query.maybeSingle();
  if (error) throw new Error(`Could not load app_settings: ${error.message}`);

  return data
    ? {
        ...DEFAULT_SETTINGS,
        ...data,
        defaults: { ...DEFAULT_SETTINGS.defaults, ...(data.defaults || {}) },
      }
    : { ...DEFAULT_SETTINGS, household_id: targetHouseholdId ?? null };
}
