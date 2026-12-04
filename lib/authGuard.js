// lib/authGuard.js (adapted for dynamic BYO Supabase)
import 'server-only';
import { NextResponse } from 'next/server';
import { createTenantServerClient } from './supabase/tenantServer';

// Returns { supabase, tenant, user, member, isAdmin } for allowlisted users,
// or { error: NextResponse, user? } for everyone else.
// Every API route calls this first; RLS in the database enforces the same rule as a second line of defence.
export async function requireMember() {
  let supabase;
  let tenant;

  try {
    ({ supabase, tenant } = await createTenantServerClient());
  } catch (err) {
    if (err?.message === 'NO_ACTIVE_TENANT') {
      return {
        error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
      };
    }
    console.error('Tenant client initialization failed:', err);
    return {
      error: NextResponse.json({ error: 'Failed to resolve household database' }, { status: 500 }),
    };
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user?.email) {
    return {
      error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
    };
  }

  const { data: member, error: memberError } = await supabase
    .from('authorized_members')
    .select('household_id, email, display_name, role')
    .eq('email', user.email.toLowerCase())
    .maybeSingle();

  if (memberError) {
    console.error('Allowlist lookup failed:', memberError);
    return {
      error: NextResponse.json({ error: 'Failed to verify household membership' }, { status: 500 }),
      user,
    };
  }

  if (!member) {
    return {
      error: NextResponse.json({ error: 'Not an authorized household member' }, { status: 403 }),
      user,
    };
  }

  return {
    supabase,
    tenant,
    user,
    member,
    isAdmin: member.role === 'admin',
  };
}

export async function requireAdmin() {
  const res = await requireMember();
  if (res.error) return res;
  if (!res.isAdmin) {
    return {
      error: NextResponse.json({ error: 'Admin access required' }, { status: 403 }),
      user: res.user,
    };
  }
  return res;
}