// app/api/v1/settings/llm/route.js
//(Admin-Only BYO LLM Settings Endpoint)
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