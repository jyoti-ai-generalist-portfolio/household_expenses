// lib/controlPlane.js
import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { decryptSecret, encryptSecret, maskSecret } from './crypto';
import { isValidSchemaName, isValidSupabaseUrl } from './tenantCrypto';

const CACHE_TTL_MS = 60_000; // 60 seconds
const tenantCache = new Map(); // householdId -> { data, expiresAt }

function getControlPlaneClient() {
  const url = process.env.CONTROL_PLANE_SUPABASE_URL;
  
  const serviceKey =
  process.env.CONTROL_PLANE_SUPABASE_SECRET_KEY ||
  process.env.CONTROL_PLANE_SERVICE_ROLE_KEY;
  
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

    if (error) {
      console.error('[resolveTenantByEmail] Supabase error:', error);
    }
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
  const { data: existing } = await cp
    .from('household_member_directory')
    .select('household_id')
    .eq('email', normalizedEmail)
    .maybeSingle();

  if (existing && existing.household_id !== householdId) {
    const err = new Error('Email already belongs to another household.');
    err.code = 'EMAIL_BELONGS_TO_OTHER_HOUSEHOLD';
    throw err;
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