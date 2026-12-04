import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ModuleRequestError } from '../core/module-rpc';
import { createDemoUsersApi, demoSelfId } from './demo-users-api';
import { userErrorKey } from './user-errors';

const code = (error: unknown) => (error instanceof ModuleRequestError ? error.code : '');

test('demo Vault offers follow the server offboarding rules', async () => {
  const api = createDemoUsersApi();
  const users = await api.list();
  const leaver = users.users.find((u) => u.email === 'front.desk@example.com')!;
  const other = users.users.find((u) => u.email === 'store.keeper@example.com')!;
  await assert.rejects(
    api.offerVaultTransfer(leaver.id, other.id),
    (e) => code(e) === 'SOURCE_ACTIVE',
  );
  await api.setBlocked(leaver.id, true);
  await assert.rejects(
    api.offerVaultTransfer(leaver.id, demoSelfId),
    (e) => code(e) === 'SELF_ACTION',
  );
  await api.setBlocked(other.id, true);
  await assert.rejects(
    api.offerVaultTransfer(leaver.id, other.id),
    (e) => code(e) === 'RECIPIENT_UNAVAILABLE',
  );
  await api.setBlocked(other.id, false);
  // The other user cannot edit in Front Office, so the offer would move nothing.
  const offer = await api.offerVaultTransfer(leaver.id, other.id);
  assert.equal(offer.accounts, 2);
  assert.equal(offer.movable, 0);
  // Nothing moves until the recipient accepts; the offer stays open and can be cancelled.
  const owned = await api.ownedVaultAccounts(leaver.id);
  assert.equal(owned?.accounts.length, 2);
  assert.equal(owned?.pendingOffer?.toEmail, 'store.keeper@example.com');
  await api.cancelVaultOffer(leaver.id);
  assert.equal((await api.ownedVaultAccounts(leaver.id))?.pendingOffer, null);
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
  // A changed password ends every Auth session, so the shell signs out with a notice instead of
  // reusing the revoked session.
  assert.ok(app.includes("endSession('passwordChangedSignIn');"));
  assert.ok(!auth.includes('refresh()'));
  assert.ok(auth.includes('if (notice) failure.value = notice;'));
  // Accounts without workspace access stop at the password screen before self check-in.
  const empty = auth.slice(auth.indexOf('!data.data.length'));
  assert.ok(
    empty.indexOf('mustChangePassword') < empty.indexOf("rpc('casual_attendance_self_status')"),
  );
});
