import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createClient } from '@supabase/supabase-js';
import { makeSessionHandler } from '../../backend/auth/session';
import { confirmPassword, endSession } from './confirm-password';
import { createSessionFetch } from './sessionFetch';
import { sessionId } from './shared-session';
import { createAuthStorage } from './storage';

const origin = 'https://workstel.pages.dev';
const service = 'https://auth.example.com';
const email = 'staff@example.com';
const user = { id: 'fictional-id', aud: 'authenticated', email };
const token = (id: string) =>
  ['{}', JSON.stringify({ session_id: id, exp: 9999999999 }), 'signature']
    .map((part) => Buffer.from(part).toString('base64url'))
    .join('.');

/** One browser: the real SDK and cookie bridge in front of a sign-in service that keeps sessions. */
function browser() {
  const alive = new Set<string>();
  let cookie = '';
  let count = 0;
  let screen = email;
  let answering: (() => Promise<void>) | undefined;
  const authService: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const headers = new Headers(init?.headers);
    const id = sessionId(headers.get('authorization')?.slice('Bearer '.length));
    if (url.pathname.endsWith('/user'))
      return id && alive.has(id)
        ? Response.json(user)
        : Response.json({ error_code: 'session_not_found' }, { status: 403 });
    if (url.pathname.endsWith('/logout')) {
      assert.equal(url.search, '?scope=local', 'other devices stay signed in');
      assert.equal(headers.get('apikey'), 'public-key');
      return new Response(null, { status: id && alive.delete(id) ? 204 : 403 });
    }
    const body = JSON.parse(String(init?.body));
    if (body.password !== 'fictional-password') return Response.json({}, { status: 400 });
    const next = 's' + ++count;
    alive.add(next);
    await answering?.();
    return Response.json({
      access_token: token(next),
      refresh_token: 'refresh-' + next,
      expires_in: 3600,
      user,
    });
  };
  const handler = makeSessionHandler(
    {
      SESSION_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64url'),
      SESSION_SUPABASE_URL: service,
      SESSION_SUPABASE_PUBLIC_KEY: 'public-key',
    },
    authService,
  );
  const network: typeof fetch = async (input, init) => {
    if (!String(input).startsWith('/api/session')) return authService(input, init);
    const headers = new Headers(init?.headers);
    headers.set('Origin', origin);
    headers.set('Cookie', cookie);
    const response = await handler(new Request(origin + String(input), { ...init, headers }));
    const saved = response.headers.get('set-cookie');
    if (saved) cookie = saved.includes('Max-Age=0') ? '' : saved.split(';')[0];
    return response;
  };
  const client = createClient(service, 'public-key', {
    global: { fetch: createSessionFetch(service, network) },
    auth: { storage: createAuthStorage(), autoRefreshToken: false, detectSessionInUrl: false },
  });
  const signOut = async () => {
    screen = '';
    await client.auth.signOut({ scope: 'local' });
  };
  return {
    alive,
    client,
    signOut,
    cookie: () => cookie,
    whileAnswering: (run: () => Promise<void>) => (answering = run),
    show: (value: string) => (screen = value),
    signIn: () => client.auth.signInWithPassword({ email, password: 'fictional-password' }),
    confirm: async (password = 'fictional-password') => {
      const ended: Promise<void>[] = [];
      const result = await confirmPassword(client, password, {
        email: () => screen,
        signOut,
        endSession: (old) => {
          ended.push(endSession(service, 'public-key', old, network));
          return ended[0];
        },
      });
      await Promise.all(ended);
      return result;
    },
  };
}

test('SEC-23: confirming leaves one session, and signing out leaves none', async () => {
  const page = browser();
  await page.signIn();
  assert.equal(await page.confirm(), 'confirmed');
  assert.deepEqual([...page.alive], ['s2']);
  assert.equal(await page.confirm(), 'confirmed');
  assert.deepEqual([...page.alive], ['s3']);
  assert.notEqual(page.cookie(), '', 'ending the old session keeps the new cookie');
  await page.signOut();
  assert.deepEqual([...page.alive], []);
  assert.equal(page.cookie(), '');
});

test('a wrong password keeps the session as it was', async () => {
  const page = browser();
  await page.signIn();
  assert.equal(await page.confirm('another-password'), 'confirmSignInWrong');
  assert.deepEqual([...page.alive], ['s1']);
  assert.ok((await page.client.auth.getSession()).data.session);
});

test('signing out while the password is checked leaves nobody signed in', async () => {
  const page = browser();
  await page.signIn();
  page.whileAnswering(page.signOut);
  assert.equal(await page.confirm(), 'confirmSignInFailed');
  assert.deepEqual([...page.alive], []);
  assert.equal(page.cookie(), '');
  assert.equal((await page.client.auth.getSession()).data.session, null);
});

test('another account than the one on screen cannot confirm', async () => {
  const page = browser();
  await page.signIn();
  page.show('colleague@example.com');
  assert.equal(await page.confirm(), 'confirmSignInFailed');
  assert.deepEqual([...page.alive], ['s1']);
});

test('a lost request to end the old session does not fail the confirmation', async () => {
  await endSession(service, 'public-key', token('s1'), async () => {
    throw Error('offline');
  });
});
