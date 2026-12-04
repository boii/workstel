import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ModuleRequestError } from '../core/module-rpc';
import { createDemoUsersApi, demoSelfId } from './demo-users-api';
import { userErrorKey } from './user-errors';

const code = (error: unknown) => (error instanceof ModuleRequestError ? error.code : '');

test('demo Vault transfers follow the server offboarding rules', async () => {
  const api = createDemoUsersApi();
  const users = await api.list();
  const leaver = users.users.find((u) => u.email === 'front.desk@example.com')!;
  const other = users.users.find((u) => u.email === 'store.keeper@example.com')!;
  await assert.rejects(
    api.transferVaultAccounts(leaver.id, other.id),
    (e) => code(e) === 'SOURCE_ACTIVE',
  );
  await api.setBlocked(leaver.id, true);
  await assert.rejects(
    api.transferVaultAccounts(leaver.id, demoSelfId),
    (e) => code(e) === 'SELF_ACTION',
  );
  await api.setBlocked(other.id, true);
  await assert.rejects(
    api.transferVaultAccounts(leaver.id, other.id),
    (e) => code(e) === 'RECIPIENT_UNAVAILABLE',
  );
  await api.setBlocked(other.id, false);
  // The other user cannot edit in Front Office, so both accounts stay and are reported.
  const result = await api.transferVaultAccounts(leaver.id, other.id);
  assert.equal(result.transferred, 0);
  assert.equal(result.skipped.length, 2);
});

test('transfer refusals have their own messages', () => {
  assert.equal(userErrorKey(new ModuleRequestError('SOURCE_ACTIVE')), 'userVaultBlockFirst');
  assert.equal(
    userErrorKey(new ModuleRequestError('RECIPIENT_UNAVAILABLE')),
    'userVaultRecipientUnavailable',
  );
  assert.equal(userErrorKey(new ModuleRequestError('SELF_ACTION')), 'userErrorSelf');
});

test('every signed-in account replaces a temporary password first', async () => {
  const { readFile } = await import('node:fs/promises');
  const app = await readFile('src/App.vue', 'utf8');
  const auth = await readFile('src/auth/useAuth.ts', 'utf8');
  assert.ok(
    app.indexOf('v-else-if="mustChangePassword"') <
      app.indexOf('v-else-if="!runtime.demo && auth.attendanceOnly.value"'),
    'the password screen comes before the attendance-only shell',
  );
  assert.ok(app.includes('() => !runtime.demo && auth.moduleAccess.value.mustChangePassword'));
  assert.ok(app.includes('await auth.refresh();'));
  // Accounts without workspace access stop at the password screen before self check-in.
  const empty = auth.slice(auth.indexOf('!data.data.length'));
  assert.ok(
    empty.indexOf('mustChangePassword') < empty.indexOf("rpc('casual_attendance_self_status')"),
  );
});
