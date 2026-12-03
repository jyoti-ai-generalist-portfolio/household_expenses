// app/api/v1/settings/route.js

import { NextResponse } from 'next/server';
import { requireMember } from '@/lib/authGuard';
import {
  CURRENCY,
  CATEGORIES,
  PROPERTIES,
  PAYMENT_MODES,
  FAMILY_MEMBERS,
  DEFAULTS,
} from '@/lib/masterData';

const DEFAULT_PAYLOAD = {
  currency: CURRENCY,
  categories: CATEGORIES,
  properties: PROPERTIES,
  payment_modes: PAYMENT_MODES,
  family_members: FAMILY_MEMBERS,
  defaults: DEFAULTS,
};

export async function GET() {
  try {
    // Only allowlisted household members may read settings.
    const auth = await requireMember();
    if (auth.error) return auth.error;
    const { supabase } = auth;

    const { data, error } = await supabase
      .from('app_settings')
      .select('currency, categories, properties, payment_modes, family_members, defaults, updated_at')
      .eq('id', 1)
      .maybeSingle();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json(data || DEFAULT_PAYLOAD);
  } catch (err) {
    return NextResponse.json({ error: 'Failed to load settings' }, { status: 500 });
  }
}

export async function PUT(request) {
  try {
    // Only allowlisted household members may change settings.
    const auth = await requireMember();
    if (auth.error) return auth.error;
    const { supabase, user } = auth;

    const body = await request.json();

    // Basic validation
    if (
      !body.categories ||
      typeof body.categories !== 'object' ||
      Array.isArray(body.categories) ||
      !Array.isArray(body.properties) ||
      !Array.isArray(body.payment_modes) ||
      !Array.isArray(body.family_members)
    ) {
      return NextResponse.json({ error: 'Invalid settings payload structure' }, { status: 400 });
    }

    const payload = {
      id: 1,
      currency: body.currency || CURRENCY,
      categories: body.categories,
      properties: body.properties,
      payment_modes: body.payment_modes,
      family_members: body.family_members,
      defaults: {
        payment_mode: body.defaults?.payment_mode || body.payment_modes[0] || '',
        paid_for: body.defaults?.paid_for || body.family_members[0] || '',
        property_location: body.defaults?.property_location || body.properties[0] || '',
      },
      updated_at: new Date().toISOString(),
      updated_by: user.id,
    };

    const { data, error } = await supabase
      .from('app_settings')
      .upsert(payload, { onConflict: 'id' })
      .select()
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json(data);
  } catch (err) {
    return NextResponse.json({ error: 'Failed to update settings' }, { status: 500 });
  }
}
