//lib/tenantCookieCrypto.js
//Works in both Vercel Edge Middleware and Node.js Route Handlers (uses built-in Web Crypto API crypto.subtle):
// lib/tenantCookieCrypto.js
export const TENANT_COOKIE_NAME = 'hl_tenant_ctx';
const SUPABASE_URL_RE = /^https:\/\/[a-z0-9-]+\.supabase\.co$/;
const SCHEMA_RE = /^[a-z_][a-z0-9_]*$/;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function isValidSupabaseUrl(url) {
  return typeof url === 'string' && SUPABASE_URL_RE.test(url.trim());
}

export function isValidSchemaName(schema) {
  return typeof schema === 'string' && SCHEMA_RE.test(schema);
}

function toBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function importHmacKey(secret) {
  if (!secret || secret.length < 32) {
    throw new Error('TENANT_COOKIE_SECRET must be at least 32 characters.');
  }
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

/**
 * Signs a tenant context payload into `<base64url-payload>.<base64url-sig>`.
 * Note: Only non-secret publishable tenant coordinates are stored inside the cookie;
 * HMAC prevents client-side tampering or SSRF URL injection.
 */
export async function signTenantCookie(payload, secret = process.env.TENANT_COOKIE_SECRET) {
  if (!isValidSupabaseUrl(payload.supabaseUrl)) {
    throw new Error('Refusing to sign invalid Supabase URL.');
  }
  const body = {
    householdId: payload.householdId,
    householdName: payload.householdName || '',
    supabaseUrl: payload.supabaseUrl,
    supabaseAnonKey: payload.supabaseAnonKey,
    dbSchema: isValidSchemaName(payload.dbSchema) ? payload.dbSchema : 'household_expenses',
    verifiedAt: Date.now(),
    exp: Date.now() + 1000 * 60 * 60 * 24 * 7, // 7 days
  };
  const encodedPayload = toBase64Url(encoder.encode(JSON.stringify(body)));
  const key = await importHmacKey(secret);
  const sigBuf = await crypto.subtle.sign('HMAC', key, encoder.encode(encodedPayload));
  const encodedSig = toBase64Url(new Uint8Array(sigBuf));
  return `${encodedPayload}.${encodedSig}`;
}

/**
 * Verifies the HMAC signature, expiration, and URL format.
 * Returns the parsed tenant context or null if invalid/expired.
 */
export async function verifyTenantCookie(token, secret = process.env.TENANT_COOKIE_SECRET) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, encodedSig] = parts;

  try {
    const key = await importHmacKey(secret);
    const sigBytes = fromBase64Url(encodedSig);
    const valid = await crypto.subtle.verify(
      'HMAC',
      key,
      sigBytes,
      encoder.encode(encodedPayload)
    );
    if (!valid) return null;

    const data = JSON.parse(decoder.decode(fromBase64Url(encodedPayload)));
    if (!data?.householdId || !data?.supabaseAnonKey) return null;
    if (!isValidSupabaseUrl(data.supabaseUrl)) return null;
    if (!isValidSchemaName(data.dbSchema)) return null;
    if (typeof data.exp !== 'number' || Date.now() > data.exp) return null;

    return data;
  } catch {
    return null;
  }
}