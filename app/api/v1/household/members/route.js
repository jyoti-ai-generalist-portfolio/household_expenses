// app/api/v1/household/members/route.js

import { NextResponse } from 'next/server';
import { requireMember, requireAdmin } from '@/lib/authGuard';
import { syncMemberDirectory } from '@/lib/controlPlane';

export const dynamic = 'force-dynamic';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ALLOWED_ROLES = ['admin', 'member'];

export async function GET() {
  try {
    const auth = await requireMember();
    if (auth.error) return auth.error;
    const { supabase, member } = auth;

    const { data, error } = await supabase
      .from('authorized_members')
      .select('id, household_id, email, display_name, role, created_at')
      .eq('household_id', member.household_id)
      .order('created_at', { ascending: true });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({
      members: data || [],
      current_user_role: member.role,
    });
  } catch {
    return NextResponse.json({ error: 'Failed to load household members' }, { status: 500 });
  }
}

export async function POST(request) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;
    const { supabase, member } = auth;

    const body = await request.json();
    const email = String(body.email || '').trim().toLowerCase();
    const displayName = String(body.display_name || '').trim() || null;
    const role = ALLOWED_ROLES.includes(body.role) ? body.role : 'member';

    if (!email || !EMAIL_RE.test(email)) {
      return NextResponse.json(
        { error: 'Enter a valid Google email address.', fields: { email: 'Valid email is required' } },
        { status: 422 }
      );
    }

    const { data: created, error } = await supabase
      .from('authorized_members')
      .insert({
        household_id: member.household_id,
        email,
        display_name: displayName,
        role,
      })
      .select('id, household_id, email, display_name, role, created_at')
      .single();

    if (error) {
      if (error.code === '23505') {
        return NextResponse.json(
          { error: 'This email address is already allowlisted.' },
          { status: 409 }
        );
      }
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    // Sync to Control-Plane routing directory so this member can log in via the common Vercel app
    try {
      await syncMemberDirectory({
        householdId: member.household_id,
        email: created.email,
        role: created.role,
        action: 'upsert',
      });
    } catch (syncErr) {
      // Roll back tenant allowlist insert to avoid inconsistent state
      await supabase
        .from('authorized_members')
        .delete()
        .eq('id', created.id)
        .eq('household_id', member.household_id);
      console.error('[members POST] Control-Plane directory sync failed:', syncErr);
      const status = syncErr?.code === 'EMAIL_BELONGS_TO_OTHER_HOUSEHOLD' ? 409 : 500;
      return NextResponse.json(
        {
          error:
            status === 409
              ? 'This email is already registered with another household.'
              : 'Failed to register member in login directory. Please retry.',
        },
        { status }
      );
    }

    return NextResponse.json({ member: created }, { status: 201 });
  } catch {
    return NextResponse.json({ error: 'Failed to add household member' }, { status: 500 });
  }
}

export async function PATCH(request) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;
    const { supabase, member } = auth;

    const body = await request.json();
    const id = String(body.id || '').trim();
    const role = body.role;

    if (!id || !ALLOWED_ROLES.includes(role)) {
      return NextResponse.json({ error: 'Valid member id and role are required.' }, { status: 400 });
    }

    const { data: target, error: fetchErr } = await supabase
      .from('authorized_members')
      .select('id, email, role, household_id')
      .eq('id', id)
      .eq('household_id', member.household_id)
      .maybeSingle();

    if (fetchErr) return NextResponse.json({ error: fetchErr.message }, { status: 500 });
    if (!target) return NextResponse.json({ error: 'Member not found.' }, { status: 404 });

    if (target.role === 'admin' && role === 'member') {
      const { count } = await supabase
        .from('authorized_members')
        .select('id', { count: 'exact', head: true })
        .eq('household_id', member.household_id)
        .eq('role', 'admin');

      if ((count ?? 0) <= 1) {
        return NextResponse.json(
          { error: 'At least one admin must remain in the household.' },
          { status: 400 }
        );
      }
    }

    const { data: updated, error } = await supabase
      .from('authorized_members')
      .update({ role })
      .eq('id', id)
      .eq('household_id', member.household_id)
      .select('id, household_id, email, display_name, role, created_at')
      .single();

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    try {
      await syncMemberDirectory({
        householdId: member.household_id,
        email: updated.email,
        role: updated.role,
        action: 'upsert',
      });
    } catch (syncErr) {
      console.error('[members PATCH] Control-Plane directory sync failed:', syncErr);
    }

    return NextResponse.json({ member: updated });
  } catch {
    return NextResponse.json({ error: 'Failed to update member role' }, { status: 500 });
  }
}

export async function DELETE(request) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;
    const { supabase, user, member } = auth;

    const { searchParams } = new URL(request.url);
    const id = String(searchParams.get('id') || '').trim();

    if (!id) {
      return NextResponse.json({ error: 'Member id is required.' }, { status: 400 });
    }

    const { data: target, error: fetchErr } = await supabase
      .from('authorized_members')
      .select('id, email, role, household_id')
      .eq('id', id)
      .eq('household_id', member.household_id)
      .maybeSingle();

    if (fetchErr) return NextResponse.json({ error: fetchErr.message }, { status: 500 });
    if (!target) return NextResponse.json({ error: 'Member not found.' }, { status: 404 });

    if (target.email === user.email?.toLowerCase()) {
      return NextResponse.json(
        { error: 'You cannot remove your own account from the allowlist.' },
        { status: 400 }
      );
    }

    if (target.role === 'admin') {
      const { count } = await supabase
        .from('authorized_members')
        .select('id', { count: 'exact', head: true })
        .eq('household_id', member.household_id)
        .eq('role', 'admin');

      if ((count ?? 0) <= 1) {
        return NextResponse.json(
          { error: 'At least one admin must remain in the household.' },
          { status: 400 }
        );
      }
    }

    const { error } = await supabase
      .from('authorized_members')
      .delete()
      .eq('id', id)
      .eq('household_id', member.household_id);

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    try {
      await syncMemberDirectory({
        householdId: member.household_id,
        email: target.email,
        action: 'delete',
      });
    } catch (syncErr) {
      console.error('[members DELETE] Control-Plane directory sync failed:', syncErr);
    }

    return NextResponse.json({ deleted: true, id });
  } catch {
    return NextResponse.json({ error: 'Failed to remove household member' }, { status: 500 });
  }
}
