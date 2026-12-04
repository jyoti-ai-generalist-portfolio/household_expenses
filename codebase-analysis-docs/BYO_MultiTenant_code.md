# Household Ledger — BYO Supabase & BYO LLM Code Bundle

> Drop-in implementation for Next.js 15 App Router (ESM `.js`/`.jsx` aligned with `lib/authGuard.js` and `pnpm`).
>
> **Required packages** (verify in `package.json`):
> ```bash
> pnpm add @supabase/supabase-js @supabase/ssr server-only
> ```

---

## File Map

| File | Purpose |
| :--- | :--- |
| `vercel.json` | Restricts automatic GitHub deployments strictly to `production` and schedules the Control-Plane keep-alive cron every 4 days. |
| `supabase/control-plane/001_tenant_registry.sql` | Control-Plane DB schema (`household_tenants`, `household_member_directory`, `household_llm_configs`, `control_plane_heartbeat`) with strict RLS & auto-sync trigger. |
| `lib/tenantCookieCrypto.js` | Edge + Node compatible Web Crypto (`crypto.subtle`) HMAC-SHA256 signer/verifier + SSRF URL validator. |
| `lib/crypto.js` | Server-only Node `crypto` AES-256-GCM encrypt/decrypt for BYO LLM API keys + UI key masker. |
| `lib/controlPlane.js` | Server-only Control-Plane Supabase client, cached tenant resolver, member directory sync, and encrypted BYO-LLM CRUD. |
| `lib/tenantCookie.js` | Next.js 15 (`await cookies()`) helpers for setting, reading, and clearing `hl_tenant_ctx`. |
| `lib/supabase/tenantServer.js` | Dynamic per-request Server Supabase client bound to the logged-in household's own Supabase project & schema. |
| `components/TenantProvider.jsx` | Client context providing the active household's browser Supabase client (`useTenantSupabase()`). |
| `middleware.js` | Edge middleware verifying `hl_tenant_ctx` and refreshing the active household's Supabase session cookies (bypassing `/api/cron/keepalive`). |
| `app/api/auth/start/route.js` | Email-first tenant discovery → sets signed `hl_tenant_ctx` → initiates Google OAuth directly on the household's Supabase. |
| `app/auth/callback/route.js` | Completes PKCE OAuth on the household's Supabase + double-verifies email membership in Control-Plane and tenant `authorized_members`. |
| `app/api/auth/logout/route.js` | Signs out of the active household's Supabase and clears `hl_tenant_ctx`. |
| `app/login/page.jsx` | Email-first login screen ("Enter household email → Continue with Google"). |
| `lib/llmConfigResolver.js` | Resolves & decrypts the active household's BYO LLM keys inside `/api/v1/chat`. |
| `app/api/v1/settings/llm/route.js` | Admin-only `GET`/`PUT` endpoint to view (masked) and save (encrypted) BYO LLM keys from `/account`. |
| `snippets/member-sync-hook.js` | Drop-in snippet to add to your existing `/account` member add/remove API route. |
| `app/api/cron/keepalive/route.js` | `CRON_SECRET`-protected keep-alive endpoint pinged every 4 days by Vercel Cron to keep Control-Plane Supabase active on free tier. |

---

## 1. `vercel.json`

Place at the repository root and commit to **both** `main` and `production`:

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "git": {
    "deploymentEnabled": {
      "**": false,
      "production": true
    }
  },
  "crons": [
    {
      "path": "/api/cron/keepalive",
      "schedule": "0 6 */4 * *"
    }
  ]
}
```

> **Why `0 6 */4 * *` (every 4 days at 06:00 UTC)?**
> - Runs on days `1, 5, 9, 13, 17, 21, 25, 29` — safely inside Supabase's 7-day free-tier auto-pause window with a 3-day buffer.
> - Runs less than once per day, so it is **100% supported on Vercel's free Hobby plan** and automatically executes on your `production` deployment only (and never auto-disables after 60 days of Git inactivity, unlike GitHub Actions scheduled workflows).

---

## 2. `supabase/control-plane/001_tenant_registry.sql`

Run once in the **Platform Operator's Control-Plane Supabase SQL Editor**:

```sql
-- =============================================================================
-- Control-Plane Tenant Registry, Encrypted BYO-LLM Config & Keep-Alive Heartbeat
-- Access model: RLS enabled with ZERO public/authenticated policies.
-- Only Vercel server routes using CONTROL_PLANE_SERVICE_ROLE_KEY may access.
-- =============================================================================

create extension if not exists pgcrypto;

-- 1. Registered Households (1 row per BYO Supabase project)
create table if not exists public.household_tenants (
  household_id       uuid primary key,
  household_name     text not null check (char_length(trim(household_name)) between 1 and 120),
  admin_email        text not null check (admin_email = lower(trim(admin_email))),
  supabase_url       text not null check (supabase_url ~ '^https://[a-z0-9-]+\.supabase\.co$'),
  supabase_anon_key  text not null check (char_length(supabase_anon_key) >= 20),
  db_schema          text not null default 'household_expenses' check (db_schema ~ '^[a-z_][a-z0-9_]*$'),
  status             text not null default 'active' check (status in ('active', 'suspended')),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

-- 2. Email -> Household Routing Directory (1 household per email; includes admins & members)
create table if not exists public.household_member_directory (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.household_tenants(household_id) on delete cascade,
  email         text not null unique check (email = lower(trim(email))),
  role          text not null default 'member' check (role in ('admin', 'member')),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index if not exists idx_member_directory_household
  on public.household_member_directory(household_id);

-- 3. Per-Household BYO-LLM Configuration (API keys stored as AES-256-GCM ciphertext)
create table if not exists public.household_llm_configs (
  household_id       uuid primary key references public.household_tenants(household_id) on delete cascade,
  llm1_provider      text not null default 'gemini' check (llm1_provider in ('gemini', 'openai', 'anthropic', 'groq', 'openrouter')),
  llm1_model         text not null default 'gemini-2.5-flash-lite',
  llm1_api_key_enc   text,
  llm2_provider      text check (llm2_provider is null or llm2_provider in ('groq', 'openrouter', 'gemini', 'openai', 'anthropic')),
  llm2_model         text,
  llm2_api_key_enc   text,
  llm_timeout_ms     integer not null default 12000 check (llm_timeout_ms between 3000 and 60000),
  ai_send_merchants  boolean not null default false,
  updated_by_email   text,
  updated_at         timestamptz not null default now()
);

-- 4. Single-row Keep-Alive Heartbeat (prevents Supabase free-tier 7-day auto-pause)
create table if not exists public.control_plane_heartbeat (
  id            smallint primary key default 1 check (id = 1),
  last_ping_at  timestamptz not null default now(),
  ping_count    bigint not null default 0
);

insert into public.control_plane_heartbeat (id, last_ping_at, ping_count)
values (1, now(), 0)
on conflict (id) do nothing;

-- Updated-at maintenance trigger
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_household_tenants_updated_at on public.household_tenants;
create trigger trg_household_tenants_updated_at
  before update on public.household_tenants
  for each row execute function public.set_updated_at();

drop trigger if exists trg_member_directory_updated_at on public.household_member_directory;
create trigger trg_member_directory_updated_at
  before update on public.household_member_directory
  for each row execute function public.set_updated_at();

drop trigger if exists trg_llm_configs_updated_at on public.household_llm_configs;
create trigger trg_llm_configs_updated_at
  before update on public.household_llm_configs
  for each row execute function public.set_updated_at();

-- Automatically register admin_email in household_member_directory on tenant insert
create or replace function public.sync_primary_admin_to_directory()
returns trigger
language plpgsql
as $$
begin
  insert into public.household_member_directory (household_id, email, role)
  values (new.household_id, lower(trim(new.admin_email)), 'admin')
  on conflict (email) do update
    set household_id = excluded.household_id,
        role = 'admin',
        updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_sync_primary_admin on public.household_tenants;
create trigger trg_sync_primary_admin
  after insert or update of admin_email on public.household_tenants
  for each row execute function public.sync_primary_admin_to_directory();

-- Lock down ALL tables: enable RLS with NO anon/authenticated policies
alter table public.household_tenants enable row level security;
alter table public.household_member_directory enable row level security;
alter table public.household_llm_configs enable row level security;
alter table public.control_plane_heartbeat enable row level security;

revoke all on public.household_tenants from anon, authenticated;
revoke all on public.household_member_directory from anon, authenticated;
revoke all on public.household_llm_configs from anon, authenticated;
revoke all on public.control_plane_heartbeat from anon, authenticated;
```

---

## 3. `lib/tenantCookieCrypto.js`

Works in **both** Vercel Edge Middleware and Node.js Route Handlers (uses built-in Web Crypto API `crypto.subtle`):

```js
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
```

---

## 4. `lib/crypto.js`

Server-only AES-256-GCM encryption for per-household BYO LLM API keys:

```js
// lib/crypto.js
import 'server-only';
import crypto from 'node:crypto';

const ALGO = 'aes-256-gcm';
const IV_BYTES = 12;

function getEncryptionKey() {
  const raw = process.env.LLM_CONFIG_ENCRYPTION_KEY;
  if (!raw) {
    throw new Error('Missing LLM_CONFIG_ENCRYPTION_KEY environment variable.');
  }
  const key = Buffer.from(raw.trim(), 'hex');
  if (key.length !== 32) {
    throw new Error('LLM_CONFIG_ENCRYPTION_KEY must be a 64-character hex string (32 bytes).');
  }
  return key;
}

/**
 * Encrypts a plaintext API key into `base64(iv):base64(authTag):base64(ciphertext)`.
 */
export function encryptSecret(plaintext) {
  if (!plaintext || typeof plaintext !== 'string') return null;
  const trimmed = plaintext.trim();
  if (!trimmed) return null;

  const key = getEncryptionKey();
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(ALGO, key, iv);
  const encrypted = Buffer.concat([cipher.update(trimmed, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted.toString('base64')}`;
}

/**
 * Decrypts `iv:authTag:ciphertext` back into plaintext API key (server memory only).
 */
export function decryptSecret(encoded) {
  if (!encoded || typeof encoded !== 'string') return null;
  const parts = encoded.split(':');
  if (parts.length !== 3) {
    throw new Error('Malformed encrypted secret format.');
  }
  const [ivB64, tagB64, dataB64] = parts;
  const key = getEncryptionKey();
  const decipher = crypto.createDecipheriv(ALGO, key, Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, 'base64')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

/**
 * Safe masked display string for the /account UI (never leaks the real key).
 */
export function maskSecret(plaintext) {
  if (!plaintext || plaintext.length < 6) return '••••';
  return `••••${plaintext.slice(-4)}`;
}
```

---

## 5. `lib/controlPlane.js`

Server-only client for the Platform Operator's Control-Plane Supabase with short TTL caching:

```js
// lib/controlPlane.js
import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { decryptSecret, encryptSecret, maskSecret } from './crypto';
import { isValidSchemaName, isValidSupabaseUrl } from './tenantCookieCrypto';

const CACHE_TTL_MS = 60_000; // 60 seconds
const tenantCache = new Map(); // householdId -> { data, expiresAt }

function getControlPlaneClient() {
  const url = process.env.CONTROL_PLANE_SUPABASE_URL;
  const serviceKey = process.env.CONTROL_PLANE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    throw new Error('Control-Plane Supabase credentials are not configured.');
  }
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function normalizeTenantRow(row) {
  if (!row || row.status !== 'active') return null;
  if (!isValidSupabaseUrl(row.supabase_url)) {
    throw new Error(`Invalid tenant Supabase URL registered for household ${row.household_id}`);
  }
  return {
    householdId: row.household_id,
    householdName: row.household_name,
    adminEmail: row.admin_email,
    supabaseUrl: row.supabase_url,
    supabaseAnonKey: row.supabase_anon_key,
    dbSchema: isValidSchemaName(row.db_schema)
      ? row.db_schema
      : process.env.DEFAULT_DB_SCHEMA || 'household_expenses',
    status: row.status,
  };
}

/**
 * Resolves an active household tenant by any authorized member/admin email.
 */
export async function resolveTenantByEmail(rawEmail) {
  const email = String(rawEmail || '').trim().toLowerCase();
  if (!email || !email.includes('@')) return null;

  const cp = getControlPlaneClient();
  const { data, error } = await cp
    .from('household_member_directory')
    .select(`
      email,
      role,
      household_tenants!inner (
        household_id,
        household_name,
        admin_email,
        supabase_url,
        supabase_anon_key,
        db_schema,
        status
      )
    `)
    .eq('email', email)
    .eq('household_tenants.status', 'active')
    .maybeSingle();

  if (error || !data?.household_tenants) return null;

  const tenant = normalizeTenantRow(data.household_tenants);
  if (!tenant) return null;

  tenantCache.set(tenant.householdId, { data: tenant, expiresAt: Date.now() + CACHE_TTL_MS });
  return { tenant, directoryRole: data.role };
}

/**
 * Fetches an active household tenant by household_id (with 60s in-memory cache).
 */
export async function getTenantByHouseholdId(householdId, { bypassCache = false } = {}) {
  if (!householdId) return null;

  if (!bypassCache) {
    const cached = tenantCache.get(householdId);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data;
    }
  }

  const cp = getControlPlaneClient();
  const { data, error } = await cp
    .from('household_tenants')
    .select('household_id, household_name, admin_email, supabase_url, supabase_anon_key, db_schema, status')
    .eq('household_id', householdId)
    .eq('status', 'active')
    .maybeSingle();

  if (error || !data) {
    tenantCache.delete(householdId);
    return null;
  }

  const tenant = normalizeTenantRow(data);
  if (tenant) {
    tenantCache.set(householdId, { data: tenant, expiresAt: Date.now() + CACHE_TTL_MS });
  }
  return tenant;
}

/**
 * Verifies that an authenticated Google email belongs to the expected household_id.
 */
export async function isEmailInHouseholdDirectory(householdId, rawEmail) {
  const email = String(rawEmail || '').trim().toLowerCase();
  if (!householdId || !email) return false;

  const cp = getControlPlaneClient();
  const { data, error } = await cp
    .from('household_member_directory')
    .select('id, role')
    .eq('household_id', householdId)
    .eq('email', email)
    .maybeSingle();

  return !error && Boolean(data);
}

/**
 * Syncs member additions/removals from the household's /account admin UI
 * into the Control-Plane routing directory so family members can log in.
 */
export async function syncMemberDirectory({ householdId, email, role = 'member', action = 'upsert' }) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  if (!householdId || !normalizedEmail) {
    throw new Error('householdId and email are required to sync member directory.');
  }

  const cp = getControlPlaneClient();
  if (action === 'delete') {
    const { error } = await cp
      .from('household_member_directory')
      .delete()
      .eq('household_id', householdId)
      .eq('email', normalizedEmail);
    if (error) throw error;
    return;
  }

  const { error } = await cp
    .from('household_member_directory')
    .upsert(
      {
        household_id: householdId,
        email: normalizedEmail,
        role: role === 'admin' ? 'admin' : 'member',
      },
      { onConflict: 'email' }
    );
  if (error) throw error;
}

/**
 * Reads & decrypts a household's BYO LLM config (for server-side /api/v1/chat).
 */
export async function getDecryptedLlmConfig(householdId) {
  const cp = getControlPlaneClient();
  const { data, error } = await cp
    .from('household_llm_configs')
    .select('*')
    .eq('household_id', householdId)
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;

  return {
    llm1Provider: data.llm1_provider,
    llm1Model: data.llm1_model,
    llm1ApiKey: data.llm1_api_key_enc ? decryptSecret(data.llm1_api_key_enc) : null,
    llm2Provider: data.llm2_provider,
    llm2Model: data.llm2_model,
    llm2ApiKey: data.llm2_api_key_enc ? decryptSecret(data.llm2_api_key_enc) : null,
    llmTimeoutMs: data.llm_timeout_ms,
    aiSendMerchants: data.ai_send_merchants,
    updatedAt: data.updated_at,
  };
}

/**
 * Returns safe, masked BYO LLM settings for the Admin /account UI.
 */
export async function getMaskedLlmConfig(householdId) {
  const cfg = await getDecryptedLlmConfig(householdId);
  if (!cfg) {
    return {
      llm1Provider: 'gemini',
      llm1Model: 'gemini-2.5-flash-lite',
      hasLlm1Key: false,
      llm1KeyPreview: null,
      llm2Provider: null,
      llm2Model: '',
      hasLlm2Key: false,
      llm2KeyPreview: null,
      llmTimeoutMs: 12000,
      aiSendMerchants: false,
    };
  }
  return {
    llm1Provider: cfg.llm1Provider,
    llm1Model: cfg.llm1Model,
    hasLlm1Key: Boolean(cfg.llm1ApiKey),
    llm1KeyPreview: cfg.llm1ApiKey ? maskSecret(cfg.llm1ApiKey) : null,
    llm2Provider: cfg.llm2Provider,
    llm2Model: cfg.llm2Model || '',
    hasLlm2Key: Boolean(cfg.llm2ApiKey),
    llm2KeyPreview: cfg.llm2ApiKey ? maskSecret(cfg.llm2ApiKey) : null,
    llmTimeoutMs: cfg.llmTimeoutMs,
    aiSendMerchants: cfg.aiSendMerchants,
    updatedAt: cfg.updatedAt,
  };
}

/**
 * Encrypts and upserts a household's BYO LLM settings.
 * Leaving llm1ApiKey/llm2ApiKey undefined preserves existing encrypted keys.
 * Passing "" (empty string) clears the key.
 */
export async function upsertHouseholdLlmConfig(householdId, input, adminEmail) {
  const cp = getControlPlaneClient();
  const { data: existing } = await cp
    .from('household_llm_configs')
    .select('llm1_api_key_enc, llm2_api_key_enc')
    .eq('household_id', householdId)
    .maybeSingle();

  const nextLlm1Enc =
    input.llm1ApiKey === undefined
      ? existing?.llm1_api_key_enc ?? null
      : input.llm1ApiKey.trim() === ''
        ? null
        : encryptSecret(input.llm1ApiKey);

  const nextLlm2Enc =
    input.llm2ApiKey === undefined
      ? existing?.llm2_api_key_enc ?? null
      : input.llm2ApiKey.trim() === ''
        ? null
        : encryptSecret(input.llm2ApiKey);

  const record = {
    household_id: householdId,
    llm1_provider: input.llm1Provider || 'gemini',
    llm1_model: input.llm1Model || 'gemini-2.5-flash-lite',
    llm1_api_key_enc: nextLlm1Enc,
    llm2_provider: input.llm2Provider || null,
    llm2_model: input.llm2Model || null,
    llm2_api_key_enc: nextLlm2Enc,
    llm_timeout_ms: Number(input.llmTimeoutMs) || 12000,
    ai_send_merchants: Boolean(input.aiSendMerchants),
    updated_by_email: String(adminEmail || '').toLowerCase(),
  };

  const { error } = await cp
    .from('household_llm_configs')
    .upsert(record, { onConflict: 'household_id' });

  if (error) throw error;
  return getMaskedLlmConfig(householdId);
}
```

---

## 6. `lib/tenantCookie.js`

Next.js 15 async cookie helper:

```js
// lib/tenantCookie.js
import 'server-only';
import { cookies } from 'next/headers';
import {
  TENANT_COOKIE_NAME,
  signTenantCookie,
  verifyTenantCookie,
} from './tenantCookieCrypto';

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
```

---

## 7. `lib/supabase/tenantServer.js`

Dynamic Server Component & Route Handler Supabase client factory (replaces static `NEXT_PUBLIC_SUPABASE_URL` usage):

```js
// lib/supabase/tenantServer.js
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
```

---

## 8. `components/TenantProvider.jsx`

Provides a dynamic browser Supabase client to Client Components (wrap your authenticated layout in `<TenantProvider tenant={publicTenant}>`):

```jsx
// components/TenantProvider.jsx
'use client';

import { createContext, useContext, useMemo } from 'react';
import { createBrowserClient } from '@supabase/ssr';

const TenantContext = createContext(null);

export function TenantProvider({ tenant, children }) {
  const value = useMemo(() => {
    if (!tenant?.supabaseUrl || !tenant?.supabaseAnonKey) return null;
    const supabase = createBrowserClient(tenant.supabaseUrl, tenant.supabaseAnonKey, {
      db: { schema: tenant.dbSchema || 'household_expenses' },
    });
    return { tenant, supabase };
  }, [tenant]);

  return <TenantContext.Provider value={value}>{children}</TenantContext.Provider>;
}

export function useTenantSupabase() {
  const ctx = useContext(TenantContext);
  if (!ctx) {
    throw new Error('useTenantSupabase() must be used inside an authenticated <TenantProvider>.');
  }
  return ctx;
}
```

> **In your Server Layout (`app/(app)/layout.jsx`):**
> ```jsx
> import { redirect } from 'next/navigation';
> import { getActiveTenant } from '@/lib/supabase/tenantServer';
> import { TenantProvider } from '@/components/TenantProvider';
>
> export default async function AuthenticatedLayout({ children }) {
>   const tenant = await getActiveTenant();
>   if (!tenant) redirect('/login');
>
>   // Only pass publishable connection fields — never secrets
>   const publicTenant = {
>     householdId: tenant.householdId,
>     householdName: tenant.householdName,
>     supabaseUrl: tenant.supabaseUrl,
>     supabaseAnonKey: tenant.supabaseAnonKey,
>     dbSchema: tenant.dbSchema,
>   };
>
>   return <TenantProvider tenant={publicTenant}>{children}</TenantProvider>;
> }
> ```

---

## 9. `middleware.js`

Verifies the HMAC-signed `hl_tenant_ctx` cookie on the Edge and refreshes the active household's Supabase auth session without extra Control-Plane DB hops:

```js
// middleware.js
import { NextResponse } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { TENANT_COOKIE_NAME, verifyTenantCookie } from './lib/tenantCookieCrypto';

const PUBLIC_PATHS = [
  '/login',
  '/blocked',
  '/auth/callback',
  '/api/auth/start',
  '/api/auth/logout',
  '/api/cron/keepalive', // Protected inside the route handler by CRON_SECRET Bearer auth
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
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = '/login';
    return NextResponse.redirect(loginUrl);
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
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = '/login';
    return NextResponse.redirect(loginUrl);
  }

  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)'],
};
```

---

## 10. Auth Route Handlers

### A. `app/api/auth/start/route.js` (Email Discovery → Tenant Google OAuth)

```js
// app/api/auth/start/route.js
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
```

### B. `app/auth/callback/route.js` (PKCE Exchange + Double Membership Verification)

```js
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
    return NextResponse.redirect(`${origin}/login?error=missing_context`);
  }

  // Always verify against live Control-Plane (bypass cache during login)
  const tenant = await getTenantByHouseholdId(cookieTenant.householdId, { bypassCache: true });
  if (!tenant) {
    const res = NextResponse.redirect(`${origin}/blocked?reason=tenant_inactive`);
    return clearTenantCookie(res);
  }

  const { supabase, applyCookies } = createTenantRouteClient(tenant, request.cookies);
  const { data: sessionData, error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);

  if (exchangeError || !sessionData?.user?.email) {
    const res = NextResponse.redirect(`${origin}/login?error=oauth_exchange_failed`);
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
    const blockedRes = NextResponse.redirect(`${origin}/blocked?reason=not_authorized`);
    applyCookies(blockedRes);
    return clearTenantCookie(blockedRes);
  }

  const okRes = NextResponse.redirect(`${origin}/`);
  return applyCookies(okRes);
}
```

### C. `app/api/auth/logout/route.js`

```js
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
```

---

## 11. `app/login/page.jsx`

Email-first login UI (discovers household tenant, then redirects straight to Google OAuth):

```jsx
// app/login/page.jsx
'use client';

import { useState } from 'react';

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const res = await fetch('/api/auth/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim().toLowerCase() }),
      });

      const data = await res.json();
      if (!res.ok || !data?.url) {
        setError(data?.error || 'Unable to sign in. Please verify your email.');
        setLoading(false);
        return;
      }

      // Redirect to Google OAuth via the household's own Supabase project
      window.location.assign(data.url);
    } catch {
      setError('Network error. Please try again.');
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border p-6 shadow-sm space-y-5">
        <div>
          <h1 className="text-2xl font-semibold">Household Ledger</h1>
          <p className="text-sm text-gray-600 mt-1">
            Enter your registered email to connect to your household&apos;s private database.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="email" className="block text-sm font-medium mb-1">
              Google Email Address
            </label>
            <input
              id="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@gmail.com"
              className="w-full rounded-lg border px-3 py-2.5 text-base"
            />
          </div>

          {error && (
            <p role="alert" className="text-sm text-red-600 bg-red-50 rounded-lg p-3">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-black text-white py-2.5 font-medium disabled:opacity-60"
          >
            {loading ? 'Connecting to your household…' : 'Continue with Google'}
          </button>
        </form>
      </div>
    </main>
  );
}
```

---

## 12. BYO LLM Resolution & Admin Configuration API

### A. `lib/llmConfigResolver.js`

Call this inside your existing `/api/v1/chat` route instead of reading `process.env.GEMINI_API_KEY` directly:

```js
// lib/llmConfigResolver.js
import 'server-only';
import { getDecryptedLlmConfig } from './controlPlane';

/**
 * Resolves the active household's BYO LLM configuration.
 * - Direct DB queries (0 LLM tokens) should continue working even if this returns hasLlm: false.
 * - Falls back to platform env vars ONLY when ALLOW_PLATFORM_LLM_FALLBACK === 'true'.
 */
export async function resolveHouseholdLlmConfig(householdId) {
  const byo = await getDecryptedLlmConfig(householdId);

  if (byo && (byo.llm1ApiKey || byo.llm2ApiKey)) {
    return {
      source: 'byo',
      hasLlm: true,
      llm1: byo.llm1ApiKey
        ? {
            provider: byo.llm1Provider,
            model: byo.llm1Model,
            apiKey: byo.llm1ApiKey,
          }
        : null,
      llm2:
        byo.llm2Provider && byo.llm2ApiKey
          ? {
              provider: byo.llm2Provider,
              model: byo.llm2Model,
              apiKey: byo.llm2ApiKey,
            }
          : null,
      timeoutMs: byo.llmTimeoutMs || 12000,
      sendMerchants: Boolean(byo.aiSendMerchants),
    };
  }

  if (process.env.ALLOW_PLATFORM_LLM_FALLBACK === 'true') {
    return {
      source: 'platform_fallback',
      hasLlm: Boolean(process.env.GEMINI_API_KEY || process.env.LLM2_API_KEY),
      llm1: process.env.GEMINI_API_KEY
        ? {
            provider: 'gemini',
            model: process.env.LLM1_MODEL || 'gemini-2.5-flash-lite',
            apiKey: process.env.GEMINI_API_KEY,
          }
        : null,
      llm2:
        process.env.LLM2_PROVIDER && process.env.LLM2_API_KEY
          ? {
              provider: process.env.LLM2_PROVIDER,
              model: process.env.LLM2_MODEL,
              apiKey: process.env.LLM2_API_KEY,
            }
          : null,
      timeoutMs: Number(process.env.LLM_TIMEOUT_MS) || 12000,
      sendMerchants: process.env.AI_SEND_MERCHANTS === 'true',
    };
  }

  return {
    source: 'none',
    hasLlm: false,
    llm1: null,
    llm2: null,
    timeoutMs: 12000,
    sendMerchants: false,
  };
}
```

### B. `app/api/v1/settings/llm/route.js` (Admin-Only BYO LLM Settings Endpoint)

```js
// app/api/v1/settings/llm/route.js
import { NextResponse } from 'next/server';
import { createTenantServerClient } from '@/lib/supabase/tenantServer';
import { getMaskedLlmConfig, upsertHouseholdLlmConfig } from '@/lib/controlPlane';

const ALLOWED_LLM1 = new Set(['gemini', 'openai', 'anthropic', 'groq', 'openrouter']);
const ALLOWED_LLM2 = new Set(['groq', 'openrouter', 'gemini', 'openai', 'anthropic']);

async function requireHouseholdAdmin() {
  const { supabase, tenant } = await createTenantServerClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user?.email) {
    return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  }

  const { data: member, error: memberError } = await supabase
    .from('authorized_members')
    .select('household_id, email, role')
    .eq('email', user.email.toLowerCase())
    .maybeSingle();

  if (memberError || !member || member.role !== 'admin') {
    return { error: NextResponse.json({ error: 'Admin role required' }, { status: 403 }) };
  }

  return { tenant, adminEmail: member.email };
}

export async function GET() {
  try {
    const auth = await requireHouseholdAdmin();
    if (auth.error) return auth.error;

    const masked = await getMaskedLlmConfig(auth.tenant.householdId);
    return NextResponse.json({ config: masked });
  } catch (err) {
    if (err?.message === 'NO_ACTIVE_TENANT') {
      return NextResponse.json({ error: 'No active household context' }, { status: 401 });
    }
    console.error('GET /api/v1/settings/llm error:', err);
    return NextResponse.json({ error: 'Failed to load LLM configuration' }, { status: 500 });
  }
}

export async function PUT(request) {
  try {
    const auth = await requireHouseholdAdmin();
    if (auth.error) return auth.error;

    const body = await request.json().catch(() => null);
    if (!body) {
      return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
    }

    if (body.llm1Provider && !ALLOWED_LLM1.has(body.llm1Provider)) {
      return NextResponse.json({ error: 'Unsupported Primary LLM provider' }, { status: 400 });
    }
    if (body.llm2Provider && !ALLOWED_LLM2.has(body.llm2Provider)) {
      return NextResponse.json({ error: 'Unsupported Failover LLM provider' }, { status: 400 });
    }

    const timeoutMs = Number(body.llmTimeoutMs ?? 12000);
    if (!Number.isFinite(timeoutMs) || timeoutMs < 3000 || timeoutMs > 60000) {
      return NextResponse.json(
        { error: 'llmTimeoutMs must be between 3000 and 60000' },
        { status: 400 }
      );
    }

    const saved = await upsertHouseholdLlmConfig(
      auth.tenant.householdId,
      {
        llm1Provider: body.llm1Provider || 'gemini',
        llm1Model: String(body.llm1Model || 'gemini-2.5-flash-lite').trim(),
        llm1ApiKey: body.llm1ApiKey, // undefined = keep existing, "" = clear, string = encrypt & replace
        llm2Provider: body.llm2Provider || null,
        llm2Model: body.llm2Model ? String(body.llm2Model).trim() : null,
        llm2ApiKey: body.llm2ApiKey,
        llmTimeoutMs: timeoutMs,
        aiSendMerchants: Boolean(body.aiSendMerchants),
      },
      auth.adminEmail
    );

    return NextResponse.json({ ok: true, config: saved });
  } catch (err) {
    if (err?.message === 'NO_ACTIVE_TENANT') {
      return NextResponse.json({ error: 'No active household context' }, { status: 401 });
    }
    console.error('PUT /api/v1/settings/llm error:', err);
    return NextResponse.json({ error: 'Failed to save LLM configuration' }, { status: 500 });
  }
}
```

---

## 13. `snippets/member-sync-hook.js` (Sync Family Members Added in `/account`)

Add these calls to your existing `/account` member management route whenever an admin adds or removes a family member in the household's `household_expenses.authorized_members` table:

```js
// Inside your existing POST / DELETE member route handler (after requireAdmin()):
import { syncMemberDirectory } from '@/lib/controlPlane';

// 1) After inserting/updating a member in the tenant's household_expenses.authorized_members:
await syncMemberDirectory({
  householdId: tenant.householdId,
  email: newMemberEmail,
  role: newMemberRole, // 'admin' | 'member'
  action: 'upsert',
});

// 2) After deleting a member from the tenant's household_expenses.authorized_members:
await syncMemberDirectory({
  householdId: tenant.householdId,
  email: removedMemberEmail,
  action: 'delete',
});
```

---

## 14. Updating `lib/authGuard.js` (Minimal Adaptation)

Update your existing `lib/authGuard.js` so it uses `createTenantServerClient()` instead of a static Supabase client:

```js
// lib/authGuard.js (adapted for dynamic BYO Supabase)
import 'server-only';
import { createTenantServerClient } from './supabase/tenantServer';

export async function requireMember() {
  const { supabase, tenant } = await createTenantServerClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user?.email) {
    return { ok: false, status: 401, error: 'Unauthorized' };
  }

  const { data: member } = await supabase
    .from('authorized_members')
    .select('household_id, email, display_name, role')
    .eq('email', user.email.toLowerCase())
    .maybeSingle();

  if (!member) {
    return { ok: false, status: 403, error: 'Not an authorized household member' };
  }

  return { ok: true, supabase, tenant, user, member };
}

export async function requireAdmin() {
  const res = await requireMember();
  if (!res.ok) return res;
  if (res.member.role !== 'admin') {
    return { ok: false, status: 403, error: 'Admin access required' };
  }
  return res;
}
```

---

## 15. `app/api/cron/keepalive/route.js` (Control-Plane Keep-Alive Cron)

Called automatically by Vercel Cron every 4 days (`0 6 */4 * *` in `vercel.json`) to prevent Supabase free-tier 7-day auto-pause on your Control-Plane DB until you upgrade to Supabase Pro.

Vercel automatically sends `Authorization: Bearer <CRON_SECRET>` when `CRON_SECRET` is set in Vercel Production Environment Variables.

```js
// app/api/cron/keepalive/route.js
import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function isAuthorizedCron(request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;

  const authHeader = request.headers.get('authorization') || '';
  const expected = `Bearer ${secret}`;

  const a = Buffer.from(authHeader, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;

  return crypto.timingSafeEqual(a, b);
}

export async function GET(request) {
  if (!isAuthorizedCron(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const url = process.env.CONTROL_PLANE_SUPABASE_URL;
    const serviceKey = process.env.CONTROL_PLANE_SERVICE_ROLE_KEY;
    if (!url || !serviceKey) {
      return NextResponse.json({ error: 'Control-Plane env vars missing' }, { status: 500 });
    }

    const cp = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // 1. Read existing heartbeat count + active tenant count
    const [{ data: existing, error: readErr }, { count: activeTenants, error: countErr }] =
      await Promise.all([
        cp.from('control_plane_heartbeat').select('ping_count').eq('id', 1).maybeSingle(),
        cp
          .from('household_tenants')
          .select('household_id', { count: 'exact', head: true })
          .eq('status', 'active'),
      ]);

    if (readErr) throw readErr;
    if (countErr) throw countErr;

    const nowIso = new Date().toISOString();
    const nextCount = Number(existing?.ping_count || 0) + 1;

    // 2. Write heartbeat timestamp (guarantees genuine Postgres read+write activity)
    const { error: writeErr } = await cp
      .from('control_plane_heartbeat')
      .upsert({ id: 1, last_ping_at: nowIso, ping_count: nextCount }, { onConflict: 'id' });

    if (writeErr) throw writeErr;

    return NextResponse.json({
      ok: true,
      pingedAt: nowIso,
      pingCount: nextCount,
      activeTenants: activeTenants ?? 0,
    });
  } catch (err) {
    console.error('Control-Plane keep-alive cron failed:', err);
    return NextResponse.json({ ok: false, error: 'Keep-alive ping failed' }, { status: 500 });
  }
}
```

