import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hasModule, roleChange, storedRole, vaultFlags, vaultLevel } from './access-roles';
import type { Membership, ModuleLevel, UserRecord } from './users-api';

const off = { canRead: false, canWrite: false, canArchive: false, canAudit: false };
function user(
  grants: Record<string, ModuleLevel>,
  flags: Partial<Membership> = {},
  enabled = true,
): UserRecord {
  return {
    id: 'u',
    email: 'u@example.com',
    createdAt: '',
    lastSignInAt: null,
    blocked: false,
    developer: false,
    mustChangePassword: false,
    memberships: [{ departmentId: 'd', enabled, ...off, ...flags }],
    moduleGrants: Object.entries(grants).map(([moduleId, level]) => ({
      moduleId,
      departmentId: 'd',
      level,
    })),
  };
}
const staffVault = { canRead: true, canWrite: true, canArchive: true };

test('one shared level reads back as that role', () => {
  assert.equal(storedRole(user({ vehicle: 'read' }, { canRead: true }), 'd'), 'read');
  assert.equal(
    storedRole(user({ vehicle: 'write', 'bin-card': 'write' }, staffVault), 'd'),
    'write',
  );
  assert.equal(storedRole(user({ vehicle: 'manage' }, staffVault), 'd'), 'manage');
  assert.equal(storedRole(user({ vehicle: 'manage' }), 'd'), 'manage');
  assert.equal(storedRole(user({}, staffVault), 'd'), 'write');
  assert.equal(storedRole(user({}), 'd'), 'read');
  assert.equal(storedRole(null, 'd'), 'read');
});

test('mixed rights read back as custom, never as a role', () => {
  assert.equal(storedRole(user({ vehicle: 'read', 'bin-card': 'write' }), 'd'), 'custom');
  assert.equal(storedRole(user({ vehicle: 'manage' }, { canRead: true }), 'd'), 'custom');
  assert.equal(storedRole(user({ vehicle: 'read' }, staffVault), 'd'), 'custom');
  for (const flags of [
    { canRead: true, canWrite: true },
    { canRead: true, canArchive: true },
    { canWrite: true },
    { canAudit: true },
  ])
    assert.equal(vaultLevel({ ...off, ...flags }), 'custom');
});

test('the Vault activity right does not change the role and is never granted by one', () => {
  assert.equal(storedRole(user({}, { ...staffVault, canAudit: true }), 'd'), 'write');
  for (const role of ['read', 'write', 'manage'] as const) {
    assert.equal(roleChange(user({}, { canRead: true }), 'd', role).membership.canAudit, false);
    assert.equal(
      roleChange(user({}, { canRead: true, canAudit: true }), 'd', role).membership.canAudit,
      true,
    );
  }
  assert.deepEqual(vaultFlags('none', true), off);
});

test('a role changes only modules the user has and adds none', () => {
  const change = roleChange(user({ vehicle: 'read', 'bin-card': 'write' }), 'd', 'write');
  assert.deepEqual(change.levels, [{ moduleId: 'vehicle', level: 'write' }]);
  assert.deepEqual(change.membership, { enabled: true, ...off });
  // A stray flag without read access is not a Vault user, so a role does not open Vault.
  assert.deepEqual(roleChange(user({}, { canAudit: true }), 'd', 'manage').membership, {
    enabled: true,
    ...off,
  });
});

test('every role reads back as itself after it is applied', () => {
  for (const role of ['read', 'write', 'manage'] as const)
    for (const flags of [{}, { canRead: true }, { ...staffVault, canAudit: true }]) {
      const before = user({ vehicle: 'read', 'bin-card': 'manage' }, flags);
      const { levels, membership } = roleChange(before, 'd', role);
      const grants = Object.fromEntries(
        before.moduleGrants.map((g) => [
          g.moduleId,
          levels.find((l) => l.moduleId === g.moduleId)?.level ?? g.level,
        ]),
      );
      assert.equal(storedRole(user(grants, membership), 'd'), role);
    }
});

test('no access and restoring custom rights keep the stored rights', () => {
  const mixed = user({ vehicle: 'read', 'bin-card': 'manage' }, { canRead: true, canWrite: true });
  const stored = { ...off, canRead: true, canWrite: true };
  assert.deepEqual(roleChange(mixed, 'd', 'none'), {
    levels: [],
    membership: { enabled: false, ...stored },
  });
  assert.deepEqual(roleChange(mixed, 'd', 'custom'), {
    levels: [],
    membership: { enabled: true, ...stored },
  });
});

test('the module filter counts only active departments with access', () => {
  const staff = user({ vehicle: 'read' }, { canRead: true });
  assert.equal(hasModule(staff, 'vehicle'), true);
  assert.equal(hasModule(staff, 'vehicle', 'd'), true);
  assert.equal(hasModule(staff, 'vehicle', 'other'), false);
  assert.equal(hasModule(staff, 'bin-card'), false);
  assert.equal(hasModule(staff, 'vault'), true);
  assert.equal(hasModule(user({ vehicle: 'read' }, { canRead: true }, false), 'vehicle'), false);
  assert.equal(hasModule(user({}, { canRead: true }, false), 'vault'), false);
});
