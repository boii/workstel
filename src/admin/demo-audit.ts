import type { AuditEvent } from './audit-api';

/** Sample platform events for demo mode, held in memory only. */
export function demoAuditEvents(now = Date.now()): AuditEvent[] {
  const hotel = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const frontOffice = 'aaaaaaaa-1111-4111-8111-111111111111';
  const admin = {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Demo Admin',
    email: 'demo.admin@example.com',
  };
  const staff = {
    id: '22222222-2222-4222-8222-222222222222',
    name: 'Front Desk',
    email: 'front.desk@example.com',
  };
  const rows: [
    string,
    'success' | 'denied',
    number,
    typeof admin | null,
    typeof admin | null,
    boolean?,
  ][] = [
    ['platform.audit.read', 'success', 1, admin, null],
    ['staff.access.update', 'success', 18, admin, staff, true],
    ['staff.module-access.insert', 'success', 18, admin, staff, true],
    ['platform.module.documents.enable', 'success', 42, admin, null],
    ['platform.user.list', 'denied', 95, staff, null],
    ['platform.user.change-password', 'success', 130, staff, staff],
    ['platform.user.create', 'success', 240, admin, staff],
    ['platform.admin.insert', 'success', 1440, null, admin],
  ];
  return rows.map(([action, outcome, minutes, actor, target, scoped], index) => ({
    id: `00000000-0000-4000-8000-00000000000${index + 1}`,
    actor_id: actor?.id ?? null,
    actor_database_role: actor ? 'authenticated' : 'postgres',
    hotel_id: scoped ? hotel : null,
    hotel_name: scoped ? 'Demo Hotel' : null,
    department_id: scoped ? frontOffice : null,
    department_name: scoped ? 'Front Office' : null,
    resource_id: target?.id ?? null,
    action,
    outcome,
    occurred_at: new Date(now - minutes * 60_000).toISOString(),
    correlation_id: `00000000-0000-4000-9000-00000000000${index + 1}`,
    actor_name: actor?.name ?? null,
    actor_email: actor?.email ?? null,
    target_name: target?.name ?? null,
    target_email: target?.email ?? null,
  }));
}
