// app/api/auth/logout/route.js
import { NextResponse } from 'next/server';
import { clearTenantCookie, readTenantCookie } from '@/lib/tenantCookie';
import { createTenantRouteClient } from '@/lib/supabase/tenantServer';

export async function POST(request) {
  const response = NextResponse.json({ ok: true });
  try {
    const tenant = await readTenantCookie();
    if (tenant) {
      const { supabase, applyCookies } = createTenantRouteClient(tenant, request.cookies);
      await supabase.auth.signOut();
      applyCookies(response);
    }
  } catch (err) {
    console.error('Logout warning:', err?.message);
  }
  return clearTenantCookie(response);
}