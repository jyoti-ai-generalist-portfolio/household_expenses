// lib/tenantCookie.js
import 'server-only';
import { cookies } from 'next/headers';
import {
  TENANT_COOKIE_NAME,
  signTenantCookie,
  verifyTenantCookie,
} from './tenantCrypto';

export function getTenantCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 7, // 7 days
  };
}

export async function readTenantCookie() {
  const cookieStore = await cookies();
  const raw = cookieStore.get(TENANT_COOKIE_NAME)?.value;
  return verifyTenantCookie(raw);
}

export async function attachTenantCookie(response, tenant) {
  const signed = await signTenantCookie(tenant);
  response.cookies.set(TENANT_COOKIE_NAME, signed, getTenantCookieOptions());
  return response;
}

export function clearTenantCookie(response) {
  response.cookies.set(TENANT_COOKIE_NAME, '', {
    ...getTenantCookieOptions(),
    maxAge: 0,
  });
  return response;
}