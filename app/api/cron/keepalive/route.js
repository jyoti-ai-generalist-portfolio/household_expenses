// app/api/cron/keepalive/route.js
// Called automatically by Vercel Schedules every 4 days (0 6 */4 * * in vercel.json)
// to prevent Supabase free-tier 7-day auto-pause on your Control-Plane DB.

import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function isAuthorizedCron(request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;

  const authHeader = request.headers.get('authorization') || '';
  const expected = `Bearer ${secret}`;

  const a = Buffer.from(authHeader, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;

  return crypto.timingSafeEqual(a, b);
}

async function pingControlPlane(cp) {
  // Use regular GET queries (avoid head: true so Supabase always returns descriptive error bodies)
  const [{ data: existing, error: readErr }, { data: tenants, error: tenantErr }] =
    await Promise.all([
      cp.from('control_plane_heartbeat').select('ping_count').eq('id', 1).maybeSingle(),
      cp.from('household_tenants').select('household_id').eq('status', 'active'),
    ]);

  if (readErr) throw readErr;
  if (tenantErr) throw tenantErr;

  const nowIso = new Date().toISOString();
  const nextCount = Number(existing?.ping_count || 0) + 1;

  // Write heartbeat timestamp (guarantees genuine Postgres read+write activity)
  const { error: writeErr } = await cp
    .from('control_plane_heartbeat')
    .upsert({ id: 1, last_ping_at: nowIso, ping_count: nextCount }, { onConflict: 'id' });

  if (writeErr) throw writeErr;

  return {
    nowIso,
    nextCount,
    activeTenants: Array.isArray(tenants) ? tenants.length : 0,
  };
}

export async function GET(request) {
  if (!isAuthorizedCron(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const url = process.env.CONTROL_PLANE_SUPABASE_URL?.trim();
    const serviceKey = (
      process.env.CONTROL_PLANE_SUPABASE_SECRET_KEY ||
      process.env.CONTROL_PLANE_SERVICE_ROLE_KEY
    )?.trim();

    if (!url || !serviceKey) {
      return NextResponse.json({ error: 'Control-Plane env vars missing' }, { status: 500 });
    }

    const cp = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    let result;
    try {
      result = await pingControlPlane(cp);
    } catch (err) {
      if (err?.code === 'PGRST303') {
        await new Promise((resolve) => setTimeout(resolve, 2500));
        result = await pingControlPlane(cp);
      } else {
        throw err;
      }
    }

    return NextResponse.json({
      ok: true,
      pingedAt: result.nowIso,
      pingCount: result.nextCount,
      activeTenants: result.activeTenants,
    });
  } catch (err) {
    console.error('Control-Plane keep-alive cron failed:', {
      name: err?.name,
      code: err?.code,
      status: err?.status,
      message: err?.message,
      details: err?.details,
      hint: err?.hint,
      raw: String(err),
    });
    return NextResponse.json({ ok: false, error: 'Keep-alive ping failed' }, { status: 500 });
  }
}

export const POST = GET;
