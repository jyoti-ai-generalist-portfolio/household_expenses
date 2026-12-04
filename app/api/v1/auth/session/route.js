// app/api/v1/auth/session/route.js
import { NextResponse } from 'next/server';
import { requireMember } from '@/lib/authGuard';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const auth = await requireMember();
    if (auth.error) {
      const status = auth.error.status ?? 401;
      const body = await auth.error.json().catch(() => ({ error: 'Unauthorized' }));
      return NextResponse.json(
        {
          authenticated: status === 403,
          authorized: false,
          email: auth.user?.email ?? null,
          error: body.error,
        },
        { status },
      );
    }

    const { user, member, tenant } = auth;
    return NextResponse.json({
      authenticated: true,
      authorized: true,
      user: { id: user.id, email: user.email },
      member: {
        display_name: member.display_name,
        role: member.role,
        household_id: member.household_id,
      },
      household_name: tenant?.householdName ?? null,
    });
  } catch (err) {
    console.error('GET /api/v1/auth/session error:', err);
    return NextResponse.json(
      { authenticated: false, authorized: false, email: null, error: 'Unauthorized' },
      { status: 401 },
    );
  }
}