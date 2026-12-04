// middleware.js
import { NextResponse } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { TENANT_COOKIE_NAME, verifyTenantCookie } from './lib/tenantCrypto';

// Verifies the HMAC-signed hl_tenant_ctx cookie on the Edge and
// refreshes the active household's Supabase auth session without extra Control-Plane DB hops.

const PUBLIC_PATHS = [
  '/login',
  '/blocked',
  '/auth/callback',
  '/api/auth/start',
  '/api/auth/logout',
  '/api/v1/auth/session', // AppShell checks this to render SignIn / Blocked / App states
  '/api/cron/keepalive',  // Protected inside the route handler by CRON_SECRET Bearer auth
];

function isPublicPath(pathname) {
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

export async function middleware(request) {
  const { pathname } = request.nextUrl;

  if (
    isPublicPath(pathname) ||
    pathname.startsWith('/_next') ||
    pathname.startsWith('/favicon') ||
    pathname.startsWith('/icons') ||
    pathname === '/manifest.json'
  ) {
    return NextResponse.next();
  }

  const rawCookie = request.cookies.get(TENANT_COOKIE_NAME)?.value;
  const tenant = await verifyTenantCookie(rawCookie);

  if (!tenant) {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json({ error: 'Tenant session required' }, { status: 401 });
    }
    // Let AppShell.jsx render the inline email-first sign-in UI cleanly without redirecting to /login
    return NextResponse.next();
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(tenant.supabaseUrl, tenant.supabaseAnonKey, {
    db: { schema: tenant.dbSchema },
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options)
        );
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }
    return response;
  }

  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)'],
};
