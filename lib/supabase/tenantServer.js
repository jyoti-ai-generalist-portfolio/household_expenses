// lib/supabase/tenantServer.js
//Dynamic Server Component & Route Handler Supabase client factory (replaces static NEXT_PUBLIC_SUPABASE_URL usage):

import 'server-only';
import { cookies } from 'next/headers';
import { createServerClient } from '@supabase/ssr';
import { getTenantByHouseholdId } from '../controlPlane';
import { readTenantCookie } from '../tenantCookie';

/**
 * Resolves the active verified household tenant for the current request.
 * Re-validates against the Control-Plane (cached 60s) so suspended households
 * or rotated anon keys take effect promptly.
 */
export async function getActiveTenant() {
  const cookieTenant = await readTenantCookie();
  if (!cookieTenant) return null;

  const liveTenant = await getTenantByHouseholdId(cookieTenant.householdId);
  return liveTenant; // returns null if tenant was suspended or removed
}

/**
 * Creates a Supabase SSR client pointed at the active household's own Supabase
 * and `household_expenses` schema, using the user's own tenant JWT cookies.
 */
export async function createTenantServerClient() {
  const tenant = await getActiveTenant();
  if (!tenant) {
    throw new Error('NO_ACTIVE_TENANT');
  }

  const cookieStore = await cookies();

  const supabase = createServerClient(tenant.supabaseUrl, tenant.supabaseAnonKey, {
    db: { schema: tenant.dbSchema },
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // Safe to ignore when called from a read-only Server Component;
          // middleware.js handles session token refreshes.
        }
      },
    },
  });

  return { supabase, tenant };
}

/**
 * Creates a Supabase client bound to a specific tenant and collects any
 * Set-Cookie mutations so Route Handlers can apply them onto a NextResponse
 * (crucial for PKCE cookies in /api/auth/start and session cookies in /auth/callback).
 */
export function createTenantRouteClient(tenant, requestCookies) {
  const pendingCookies = [];

  const supabase = createServerClient(tenant.supabaseUrl, tenant.supabaseAnonKey, {
    db: { schema: tenant.dbSchema },
    cookies: {
      getAll() {
        return requestCookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach((c) => pendingCookies.push(c));
      },
    },
  });

  function applyCookies(response) {
    pendingCookies.forEach(({ name, value, options }) => {
      response.cookies.set(name, value, options);
    });
    return response;
  }

  return { supabase, applyCookies };
}