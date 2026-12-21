import { headers } from 'next/headers';
import { auth } from './auth';
import { pool } from './db';

export type Scope = { userId: string; companyId: string; role: 'owner' | 'professional'; staffId: string | null };
export async function currentScope(): Promise<Scope | null> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return null;
  const result = await pool.query('SELECT user_id, company_id, role, staff_id FROM memberships WHERE user_id=$1', [session.user.id]);
  const row = result.rows[0];
  return row ? { userId: row.user_id, companyId: row.company_id, role: row.role, staffId: row.staff_id } : null;
}
export function assertOwner(scope: Scope) { if (scope.role !== 'owner') throw new Error('FORBIDDEN'); }
export function canAccessStaff(scope: Scope, staffId: string) { return scope.role === 'owner' || scope.staffId === staffId; }
