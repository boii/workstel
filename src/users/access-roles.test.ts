import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addModules,
  chooseDepartment,
  hasAnyModule,
  hasModule,
  roleChange,
  shownRole,
  storedRole,
  vaultFlags,
  vaultLevel,
} from './access-roles';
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
  assert.deepEqual(change.levels, { vehicle: 'write' });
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
        before.moduleGrants.map((g) => [g.moduleId, levels[g.moduleId] ?? g.level]),
      );
      assert.equal(storedRole(user(grants, membership), 'd'), role);
    }
});

test('a choice that the stored rights do not carry is never shown', () => {
  // Vault only: a failed save leaves the old rights, and the old role must come back.
  assert.equal(shownRole(user({}, staffVault), 'd', 'read'), 'write');
  assert.equal(shownRole(user({}, { canRead: true }), 'd', 'write'), 'read');
  assert.equal(shownRole(user({}, { canRead: true }), 'd', 'manage'), 'read');
  assert.equal(shownRole(user({ vehicle: 'read' }), 'd', 'manage'), 'read');
  assert.equal(shownRole(user({ vehicle: 'read' }, staffVault), 'd', 'write'), 'custom');
  assert.equal(shownRole(user({}, { canAudit: true }), 'd', 'write'), 'custom');
  assert.equal(shownRole(user({}, staffVault), 'd', 'none'), 'write');
});

test('a choice is remembered where the stored rights cannot tell roles apart', () => {
  assert.equal(shownRole(user({}, staffVault), 'd', 'manage'), 'manage');
  assert.equal(shownRole(user({}, staffVault), 'd'), 'write');
  for (const role of ['read', 'write', 'manage'] as const)
    assert.equal(shownRole(user({}), 'd', role), role);
  assert.equal(shownRole(null, 'd', 'write'), 'write');
});

test('no access and restoring custom rights keep the stored rights', () => {
  const mixed = user({ vehicle: 'read', 'bin-card': 'manage' }, { canRead: true, canWrite: true });
  const stored = { ...off, canRead: true, canWrite: true };
  assert.deepEqual(roleChange(mixed, 'd', 'none'), {
    levels: {},
    membership: { enabled: false, ...stored },
  });
  assert.deepEqual(roleChange(mixed, 'd', 'custom'), {
    levels: {},
    membership: { enabled: true, ...stored },
  });
});

test('adding modules gives only what is missing and never the Vault activity right', () => {
  const all = ['vault', 'bin-card', 'vehicle'];
  for (const role of ['read', 'write', 'manage'] as const) {
    const edits = role !== 'read';
    assert.deepEqual(addModules(null, 'd', all, role), {
      levels: { 'bin-card': role, vehicle: role },
      membership: {
        enabled: true,
        canRead: true,
        canWrite: edits,
        canArchive: edits,
        canAudit: false,
      },
    });
  }
  // Without Vault in the list, Vault stays closed.
  assert.deepEqual(addModules(null, 'd', ['vehicle'], 'manage'), {
    levels: { vehicle: 'manage' },
    membership: { enabled: true, ...off },
  });
  assert.deepEqual(addModules(null, 'd', [], 'write').levels, {});
  // What the user already has keeps its level, and so does the activity right.
  const owner = user({ vehicle: 'manage' }, { canRead: true, canAudit: true });
  assert.deepEqual(addModules(owner, 'd', all, 'write'), {
    levels: { 'bin-card': 'write' },
    membership: { enabled: true, ...off, canRead: true, canAudit: true },
  });
});

test('a new account starts without Vault selected and without a role', () => {
  assert.deepEqual(chooseDepartment('d', ['vault', 'bin-card', 'vehicle']), {
    departmentId: 'd',
    role: null,
    modules: ['bin-card', 'vehicle'],
  });
  assert.deepEqual(chooseDepartment(null, []), { departmentId: null, role: null, modules: [] });
});

test('a department without any module has no role to show', () => {
  assert.equal(hasAnyModule(user({}), 'd'), false);
  assert.equal(hasAnyModule(null, 'd'), false);
  assert.equal(hasAnyModule(user({ vehicle: 'none' }), 'd'), false);
  assert.equal(hasAnyModule(user({ vehicle: 'read' }), 'd'), true);
  assert.equal(hasAnyModule(user({}, { canRead: true }), 'd'), true);
  assert.equal(hasAnyModule(user({ vehicle: 'read' }), 'other'), false);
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
