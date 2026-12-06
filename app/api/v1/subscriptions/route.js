// app/api/v1/subscriptions/route.js
import { getMemberContext, getSettings, json } from '@/lib/routeContext';
import { validateMandate } from '@/lib/validateMandate';
import { isActiveOn, monthlyEquivalent, nextDue, todayISO } from '@/lib/mandateSchedule';

export const runtime = 'nodejs';

const decorate = (m) => ({ ...m, monthly_equivalent: monthlyEquivalent(m), next_due: nextDue(m) });

// GET /api/v1/subscriptions?status=Active&payment_mode=...&activeOn=YYYY-MM-DD&q=netflix
export async function GET(req) {
  const ctx = await getMemberContext();
  if (ctx.response) return ctx.response;
  const { supabase, householdId } = ctx;
  const sp = new URL(req.url).searchParams;

  let query = supabase
    .from('recurring_mandates')
    .select('*')
    .eq('household_id', householdId)
    .order('status')
    .order('service_name');
  if (sp.get('status')) query = query.eq('status', sp.get('status'));
  if (sp.get('payment_mode')) query = query.eq('payment_mode', sp.get('payment_mode'));

  const { data, error } = await query;
  if (error) return json({ error: error.message }, 500);

  let list = data;
  const activeOn = sp.get('activeOn');
  if (activeOn) list = list.filter((m) => isActiveOn(m, activeOn));
  const q = sp.get('q')?.toLowerCase();
  if (q) list = list.filter((m) => m.service_name.toLowerCase().includes(q));

  const mandates = list.map(decorate);
  const active = mandates.filter((m) => isActiveOn(m, todayISO()));
  return json({
    mandates,
    summary: {
      total: mandates.length,
      active_count: active.length,
      monthly_commitment_inr: Math.round(active.reduce((s, m) => s + m.monthly_equivalent, 0) * 100) / 100,
    },
  });
}

export async function POST(req) {
  const ctx = await getMemberContext();
  if (ctx.response) return ctx.response;
  const { supabase, householdId } = ctx;

  const body = await req.json().catch(() => null);
  if (!body) return json({ error: 'Invalid JSON' }, 400);

  //const settings = await getSettings(supabase, householdId );
    // Household settings (custom lists merged over static defaults).
    let settings;
  try {
    settings = await getSettings(supabase, householdId);
  } catch (e) {
    console.error('settings load failed:', e);
    return json({ error: 'Could not load household settings.' }, 500);
  }

  const v = validateMandate(body, settings);
  
  if (!v.ok) return json({ error: 'Please fix the highlighted fields.', fields: v.errors }, 400);

  const { data, error } = await supabase
    .from('recurring_mandates')
    .insert({ ...v.value, household_id: householdId })
    .select()
    .single();
  if (error) {
    const dup = error.code === '23505';
    return json(dup ? { error: 'A mandate with this name already exists.', fields: { service_name: 'Already exists' } } : { error: error.message }, dup ? 409 : 500);
  }
  return json({ mandate: decorate(data) }, 201);
}

// PATCH /api/v1/subscriptions   body: { id, ...fields }  (status / start_date / end_date / any field)
export async function PATCH(req) {
  const ctx = await getMemberContext();
  if (ctx.response) return ctx.response;
  const { supabase, householdId } = ctx;

  const body = await req.json().catch(() => null);
  if (!body?.id) return json({ error: 'id is required' }, 400);
  const { id, ...patch } = body;

  const { data: existing, error: findErr } = await supabase
    .from('recurring_mandates').select('*').eq('id', id).eq('household_id', householdId).maybeSingle();
  if (findErr) return json({ error: findErr.message }, 500);
  if (!existing) return json({ error: 'Not found' }, 404);

  const merged = { ...existing, ...patch };
  // Marking completed without an explicit end date closes the mandate today.
  if (patch.status === 'Completed' && existing.status !== 'Completed' && !('end_date' in patch)) {
    const today = todayISO();
    if (!existing.end_date || existing.end_date > today) merged.end_date = today < existing.start_date ? existing.start_date : today;
  }

     // Household settings (custom lists merged over static defaults).
   let settings;
  try {
    settings = await getSettings(supabase, householdId);
  } catch (e) {
    console.error('settings load failed:', e);
    return json({ error: 'Could not load household settings.' }, 500);
  }

  const v = validateMandate(merged, settings);
  if (!v.ok) return json({ error: 'Please fix the highlighted fields.', fields: v.errors }, 400);

  const { data, error } = await supabase
    .from('recurring_mandates').update(v.value).eq('id', id).eq('household_id', householdId).select().single();
  if (error) return json({ error: error.message }, 500);
  return json({ mandate: decorate(data) });
}
