// app/api/v1/settings/route.js

import { NextResponse } from 'next/server';
import { requireMember, requireAdmin } from '@/lib/authGuard';
import { CURRENCY, DEFAULT_SETTINGS } from '@/lib/masterData';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    // Any allowlisted household member can read settings
    const auth = await requireMember();
    if (auth.error) return auth.error;
    const { supabase, member } = auth;

    const { data, error } = await supabase
      .from('app_settings')
      .select(
        'household_id, currency, categories, properties, payment_modes, family_members, defaults, updated_at',
      )
      .eq('household_id', member.household_id)
      .maybeSingle();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    if (!data) {
      return NextResponse.json({
        ...DEFAULT_SETTINGS,
        household_id: member.household_id,
        is_customized: false,
      });
    }

    return NextResponse.json({
      ...DEFAULT_SETTINGS,
      ...data,
      defaults: { ...DEFAULT_SETTINGS.defaults, ...(data.defaults || {}) },
      is_customized: true,
    });
  } catch {
    return NextResponse.json(
      { error: 'Failed to load settings' },
      { status: 500 },
    );
  }
}

export async function PUT(request) {
  try {
    // Only household admins can modify settings
    const auth = await requireAdmin();
    if (auth.error) return auth.error;
    const { supabase, user, member } = auth;

    const body = await request.json();

    if (
      !body.categories ||
      typeof body.categories !== 'object' ||
      Array.isArray(body.categories) ||
      !Array.isArray(body.properties) ||
      !Array.isArray(body.payment_modes) ||
      !Array.isArray(body.family_members)
    ) {
      return NextResponse.json(
        { error: 'Invalid settings payload structure' },
        { status: 400 },
      );
    }

    const sanitizedCategories = {};
    for (const [cat, subs] of Object.entries(body.categories)) {
      const cleanCat = String(cat || '').trim();
      if (!cleanCat) continue;
      sanitizedCategories[cleanCat] = Array.isArray(subs)
        ? [...new Set(subs.map((s) => String(s || '').trim()).filter(Boolean))]
        : [];
    }

    const properties = [
      ...new Set(
        body.properties.map((v) => String(v || '').trim()).filter(Boolean),
      ),
    ];
    const payment_modes = [
      ...new Set(
        body.payment_modes.map((v) => String(v || '').trim()).filter(Boolean),
      ),
    ];
    const family_members = [
      ...new Set(
        body.family_members.map((v) => String(v || '').trim()).filter(Boolean),
      ),
    ];

    const payload = {
      household_id: member.household_id,
      currency: body.currency || CURRENCY,
      categories: sanitizedCategories,
      properties,
      payment_modes,
      family_members,
      defaults: {
        payment_mode: body.defaults?.payment_mode || payment_modes[0] || '',
        paid_for: body.defaults?.paid_for || family_members[0] || '',
        property_location:
          body.defaults?.property_location || properties[0] || '',
      },
      updated_at: new Date().toISOString(),
      updated_by: user.id,
    };

    const { data, error } = await supabase
      .from('app_settings')
      .upsert(payload, { onConflict: 'household_id' })
      .select(
        'household_id, currency, categories, properties, payment_modes, family_members, defaults, updated_at',
      )
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({
      ...data,
      is_customized: true,
    });
  } catch {
    return NextResponse.json(
      { error: 'Failed to update settings' },
      { status: 500 },
    );
  }
}

export async function DELETE() {
  try {
    // Only household admins can reset settings back to config/household.config.json defaults
    const auth = await requireAdmin();
    if (auth.error) return auth.error;
    const { supabase, member } = auth;

    const { error } = await supabase
      .from('app_settings')
      .delete()
      .eq('household_id', member.household_id);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({
      ...DEFAULT_SETTINGS,
      household_id: member.household_id,
      is_customized: false,
    });
  } catch {
    return NextResponse.json(
      { error: 'Failed to reset settings to app defaults' },
      { status: 500 },
    );
  }
}