// app/api/auth/start/route.js
//(Email Discovery → Tenant Google OAuth)
import { NextResponse } from 'next/server';
import { resolveTenantByEmail } from '@/lib/controlPlane';
import { attachTenantCookie } from '@/lib/tenantCookie';
import { createTenantRouteClient } from '@/lib/supabase/tenantServer';

export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const email = String(body?.email || '').trim().toLowerCase();

    if (!email || !email.includes('@')) {
      return NextResponse.json(
        { error: 'Please enter a valid email address.' },
        { status: 400 }
      );
    }

    const match = await resolveTenantByEmail(email);
    if (!match) {
      // Uniform message avoids exposing tenant URLs or internal registry details
      return NextResponse.json(
        { error: 'This email is not registered with an active household. Ask your household admin to add you.' },
        { status: 403 }
      );
    }

    const { tenant } = match;
    const origin = process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin;
    const { supabase, applyCookies } = createTenantRouteClient(tenant, request.cookies);

    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${origin}/auth/callback`,
        skipBrowserRedirect: true,
        queryParams: {
          login_hint: email,
          prompt: 'select_account',
        },
      },
    });

    if (error || !data?.url) {
      console.error('Tenant OAuth init failed:', error?.message);
      return NextResponse.json(
        { error: 'Unable to initialize Google sign-in for your household Supabase.' },
        { status: 502 }
      );
    }

    const response = NextResponse.json({
      url: data.url,
      householdName: tenant.householdName,
    });

    await attachTenantCookie(response, tenant);
    applyCookies(response); // Writes Supabase PKCE code_verifier cookie
    return response;
  } catch (err) {
    console.error('POST /api/auth/start error:', err);
    return NextResponse.json({ error: 'Unexpected sign-in error.' }, { status: 500 });
  }
}