import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { ModuleRequestError } from '../core/module-rpc';
import { VaultRequestError } from '../modules/vault/live-api';
import { signInRequest, withRecentSignIn } from './recent-sign-in';

const refusal = () => new ModuleRequestError('REAUTH_REQUIRED');
const settle = () => new Promise((done) => setTimeout(done));
beforeEach(() => signInRequest.value?.answer(false));

test('SEC-23: an action that the server accepts asks nothing', async () => {
  assert.equal(await withRecentSignIn(async () => 'saved'), 'saved');
  assert.equal(signInRequest.value, null);
});

test('SEC-23: a confirmed sign-in runs the action once more, from its start', async () => {
  for (const error of [refusal(), new VaultRequestError('REAUTH_REQUIRED')]) {
    let runs = 0;
    const result = withRecentSignIn(async () => {
      if (++runs === 1) throw error;
      return 'saved';
    });
    await settle();
    assert.equal(runs, 1, 'nothing runs before the answer');
    signInRequest.value!.answer(true);
    assert.equal(await result, 'saved');
    assert.equal(runs, 2);
    assert.equal(signInRequest.value, null);
  }
});

test('SEC-23: cancelling runs nothing again', async () => {
  let runs = 0;
  const result = withRecentSignIn(async () => {
    runs++;
    throw refusal();
  });
  await settle();
  signInRequest.value!.answer(false);
  await assert.rejects(result, { message: 'REAUTH_REQUIRED' });
  assert.equal(runs, 1);
});

test('SEC-23: a second refusal ends the action instead of asking without end', async () => {
  let runs = 0;
  const result = withRecentSignIn(async () => {
    runs++;
    throw refusal();
  });
  await settle();
  signInRequest.value!.answer(true);
  await assert.rejects(result, { message: 'REAUTH_REQUIRED' });
  assert.equal(runs, 2);
  assert.equal(signInRequest.value, null);
});

test('other errors never ask for a sign-in', async () => {
  await assert.rejects(
    withRecentSignIn(async () => {
      throw new ModuleRequestError('ACCESS_DENIED');
    }),
    { message: 'ACCESS_DENIED' },
  );
  assert.equal(signInRequest.value, null);
});

test('two refused actions share one window', async () => {
  const runs = [0, 0];
  const results = runs.map((_, i) =>
    withRecentSignIn(async () => {
      if (++runs[i] === 1) throw refusal();
      return i;
    }),
  );
  await settle();
  signInRequest.value!.answer(true);
  assert.deepEqual(await Promise.all(results), [0, 1]);
  assert.deepEqual(runs, [2, 2]);
});

test('a refusal that arrives after leaving the page does not ask there', async (context) => {
  const place = { pathname: '/admin/users' };
  Object.defineProperty(globalThis, 'location', { value: place, configurable: true });
  context.after(() => Reflect.deleteProperty(globalThis, 'location'));
  let runs = 0;
  await assert.rejects(
    withRecentSignIn(async () => {
      runs++;
      place.pathname = '/settings';
      throw refusal();
    }),
    { message: 'REAUTH_REQUIRED' },
  );
  assert.equal(signInRequest.value, null);
  assert.equal(runs, 1);
});
