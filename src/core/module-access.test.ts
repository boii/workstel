import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canUseModule, canUseVault, noModuleAccess, parseModuleAccess } from './module-access';

const row = {
  moduleId: 'vehicle',
  hotelId: 'h',
  hotelName: 'Hotel',
  departmentId: 'd',
  departmentCode: 'front-office',
  departmentName: 'Front Office',
  canRead: true,
  canWrite: false,
  canManage: false,
};

test('module access opens only installed modules with read access', () => {
  const access = parseModuleAccess({ data: [row], meta: { installedModules: ['vehicle'] } });
  assert.equal(canUseModule(access, 'vehicle'), true);
  assert.equal(canUseModule(access, 'bin-card'), false);
});

test('malformed or older-server responses fail closed', () => {
  assert.deepEqual(parseModuleAccess(null), noModuleAccess);
  assert.deepEqual(parseModuleAccess({ data: [row] }), noModuleAccess);
  assert.deepEqual(
    parseModuleAccess({
      data: [{ ...row, canRead: 'yes' }],
      meta: { installedModules: ['vehicle'] },
    }),
    noModuleAccess,
  );
  // A grant for a module the server does not report as installed is rejected.
  assert.deepEqual(
    parseModuleAccess({ data: [row], meta: { installedModules: ['bin-card'] } }),
    noModuleAccess,
  );
});

test('only an explicit server flag marks a platform developer', () => {
  const base = { data: [row], meta: { installedModules: ['vehicle'] } };
  assert.equal(parseModuleAccess(base).platformAdmin, false);
  assert.equal(
    parseModuleAccess({ ...base, meta: { ...base.meta, platformAdmin: 'true' } }).platformAdmin,
    false,
  );
  assert.equal(
    parseModuleAccess({ ...base, meta: { ...base.meta, platformAdmin: true } }).platformAdmin,
    true,
  );
});

test('Vault opens only with a read or activity right in some department', () => {
  const none = { canRead: false, canAudit: false };
  assert.equal(canUseVault([]), false);
  assert.equal(canUseVault([none]), false);
  assert.equal(canUseVault([none, { ...none, canRead: true }]), true);
  assert.equal(canUseVault([{ ...none, canAudit: true }]), true);
});
