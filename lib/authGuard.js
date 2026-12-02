import { NextResponse } from 'next/server';
import { createClient } from './supabase/server';

// Returns { supabase, user, member } for allowlisted users, or { error: NextResponse } for everyone else.
// Every API route calls this first; RLS in the database enforces the same rule as a second line of defence.
export async function requireMember() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user?.email) return { error: NextResponse.json({ error: 'Sign in to continue.' }, { status: 401 }) };

  const { data: member, error } = await supabase
    .from('authorized_members')
    .select('email, display_name, role, household_id')
    .eq('email', user.email.toLowerCase())
    .maybeSingle();

  if (error) return { error: NextResponse.json({ error: 'Could not verify access.' }, { status: 500 }) };
  if (!member) return { error: NextResponse.json({ error: 'This Google account is not on the household allowlist.', code: 'NOT_AUTHORIZED' }, { status: 403 }), user };
  return { supabase, user, member };
}
