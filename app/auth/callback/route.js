// app/auth/callback/route.js
import { NextResponse } from 'next/server';
import { getTenantByHouseholdId, isEmailInHouseholdDirectory } from '@/lib/controlPlane';
import { clearTenantCookie, readTenantCookie } from '@/lib/tenantCookie';
import { createTenantRouteClient } from '@/lib/supabase/tenantServer';

export async function GET(request) {
  const url = new URL(request.url);
  const origin = process.env.NEXT_PUBLIC_APP_URL || url.origin;
  const code = url.searchParams.get('code');

  const cookieTenant = await readTenantCookie();
  if (!code || !cookieTenant) {
    return NextResponse.redirect(`${origin}/?auth_error=missing_context`);
  }

  // Always verify against live Control-Plane (bypass cache during login)
  const tenant = await getTenantByHouseholdId(cookieTenant.householdId, { bypassCache: true });
  if (!tenant) {
    const res = NextResponse.redirect(`${origin}/?auth_error=tenant_inactive`);
    return clearTenantCookie(res);
  }

  const { supabase, applyCookies } = createTenantRouteClient(tenant, request.cookies);
  const { data: sessionData, error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);

  if (exchangeError || !sessionData?.user?.email) {
    const res = NextResponse.redirect(`${origin}/?auth_error=oauth_exchange_failed`);
    return clearTenantCookie(res);
  }

  const authedEmail = sessionData.user.email.trim().toLowerCase();

  // Security Check 1: Authenticated Google email MUST belong to this household in Control-Plane
  const inDirectory = await isEmailInHouseholdDirectory(tenant.householdId, authedEmail);

  // Security Check 2: Authenticated email MUST exist in the tenant's own authorized_members table
  const { data: memberRow, error: memberError } = await supabase
    .from('authorized_members')
    .select('household_id, role')
    .eq('email', authedEmail)
    .maybeSingle();

  if (!inDirectory || memberError || !memberRow) {
    await supabase.auth.signOut();
    const blockedRes = NextResponse.redirect(`${origin}/?auth_error=not_authorized`);
    applyCookies(blockedRes);
    return clearTenantCookie(blockedRes);
  }

  const okRes = NextResponse.redirect(`${origin}/`);
  return applyCookies(okRes);
}