import { NextResponse } from 'next/server';
import { requireMember } from '@/lib/authGuard';

export const dynamic = 'force-dynamic';

export async function GET() {
  const auth = await requireMember();
  if (auth.error) {
    const status = auth.error.status;
    const body = await auth.error.json();
    return NextResponse.json(
      { authenticated: status === 403, authorized: false, email: auth.user?.email ?? null, error: body.error },
      { status },
    );
  }
  const { user, member } = auth;
  return NextResponse.json({
    authenticated: true,
    authorized: true,
    user: { id: user.id, email: user.email },
    member: { display_name: member.display_name, role: member.role, household_id: member.household_id },
  });
}
