// Inside your existing POST / DELETE member route handler (after requireAdmin()):
//Add these calls to your existing /account member management route whenever
//  an admin adds or removes a family member in the household's household_expenses.authorized_members table:

import { syncMemberDirectory } from '@/lib/controlPlane';

// 1) After inserting/updating a member in the tenant's household_expenses.authorized_members:
await syncMemberDirectory({
  householdId: tenant.householdId,
  email: newMemberEmail,
  role: newMemberRole, // 'admin' | 'member'
  action: 'upsert',
});

// 2) After deleting a member from the tenant's household_expenses.authorized_members:
await syncMemberDirectory({
  householdId: tenant.householdId,
  email: removedMemberEmail,
  action: 'delete',
});