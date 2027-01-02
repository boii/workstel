import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { createClient } from '@supabase/supabase-js';
import type { Session } from '@supabase/supabase-js';
import { makeSessionHandler } from '../../backend/auth/session';
import { confirmPassword } from './confirm-password';
import { createSessionFetch, endCookieSession } from './sessionFetch';
import { cookieMarker, readUser, sessionId, sharedSession } from './shared-session';
import { signOutMark } from './sign-out-mark';
import { createAuthStorage, takeAccessToken } from './storage';

// The SDK connects tabs only in a browser. Node has the same BroadcastChannel.
Object.assign(globalThis, { window: {}, document: { visibilityState: 'hidden' } });
console.warn = () => undefined; // The SDK warns about several clients on one page.

const origin = 'https://workstel.pages.dev';
const service = 'https://auth.example.com';
const email = 'staff@example.com';
const user = { id: 'fictional-id', aud: 'authenticated', email };
const password = 'fictional-password';
const opened: (() => unknown)[] = [];
after(() => Promise.all(opened.map((close) => close())));
let browsers = 0;
let tokens = 0;

/** One browser whose tabs share a cookie; every tab is a real SDK client with its own memory. */
function browser() {
  const channel = 'test-' + ++browsers;
  const alive = new Set<string>();
  const saved = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => void saved.set(key, value),
    removeItem: (key: string) => void saved.delete(key),
  } as Storage;
  let cookie = '';
  let count = 0;
  let requests = 0;
  let acceptsNobody = false;
  let refusal = 0;
  let offline = false;
  const authService: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const id = sessionId(new Headers(init?.headers).get('authorization')?.slice(7));
    requests++;
    await wait(1);
    if (url.pathname.endsWith('/user'))
      return id && alive.has(id) && !acceptsNobody
        ? Response.json(user)
        : Response.json({ error_code: 'session_not_found' }, { status: 403 });
    if (url.pathname.endsWith('/logout'))
      return new Response(null, { status: id && alive.delete(id) ? 204 : 403 });
    const body = JSON.parse(String(init?.body));
    if (body.password) alive.add('s' + ++count);
    if (refusal && !body.password) return Response.json({}, { status: refusal });
    const next: string = body.password ? 's' + count : body.refresh_token;
    if (!alive.has(next)) return Response.json({}, { status: 400 });
    return Response.json({
      access_token: ['{}', JSON.stringify({ session_id: next, jti: ++tokens }), 'signature']
        .map((part) => Buffer.from(part).toString('base64url'))
        .join('.'),
      refresh_token: next,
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

  /** How long this tab waits for a session from the cookie, and for the answer to signing out. */
  function tab(delay = 0, leavingDelay = 0) {
    const network: typeof fetch = async (input, init) => {
      const url = String(input);
      if (offline) throw new TypeError('Failed to fetch');
      if (!url.startsWith('/api/session')) return authService(input, init);
      const headers = new Headers(init?.headers);
      headers.set('Origin', origin);
      headers.set('Cookie', cookie);
      const response = await handler(new Request(origin + url, { ...init, headers }));
      if (url.includes('grant_type=refresh_token')) await wait(delay);
      if (init?.method === 'DELETE') await wait(leavingDelay);
      // As in a browser: an answer sets the cookie when it arrives, also when it is late.
      const saved = response.headers.get('set-cookie');
      if (saved) cookie = saved.includes('Max-Age=0') ? '' : saved.split(';')[0];
      return response;
    };
    const storage = createAuthStorage();
    const client = createClient(service, 'public-key', {
      global: { fetch: createSessionFetch(service, network) },
      auth: {
        storage,
        storageKey: channel,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
    opened.push(() => client.auth.dispose());
    const shared = sharedSession(
      client,
      (token) => readUser(service, 'public-key', token, network),
      channel + '-sign-out',
      () => endCookieSession(service, network),
      signOutMark(() => localStorage),
    );
    opened.push(shared.close);
    // The same steps as useAuth, without the workspace access.
    let screen = '';
    let generation = 0;
    let listening = true;
    async function synchronize(session: Session | null) {
      const current = ++generation;
      if (!session) return void (screen = '');
      const wanted = () => current === generation;
      const verified = await shared.verify(session, wanted, async () => 'loaded');
      if (wanted()) screen = verified?.user.email ?? '';
    }
    client.auth.onAuthStateChange((event, session) => {
      if (!listening || (session && shared.signingOut())) return;
      queueMicrotask(() => {
        if (event === 'SIGNED_OUT') {
          const held = takeAccessToken(storage, channel);
          if (shared.signedOutElsewhere() && held) alive.delete(sessionId(held)!);
        }
        void synchronize(session);
      });
    });
    const own = async () =>
      sessionId((await client.auth.getSession()).data.session?.access_token) ?? null;
    const signOut = () => {
      generation++;
      screen = '';
      return shared.signOut();
    };
    return {
      own,
      signOut,
      screen: () => screen,
      listen: (value: boolean) => (listening = value),
      /** What the SDK sends when somebody returns to this tab. */
      focus: async () => synchronize((await client.auth.getSession()).data.session),
      /** As the SDK does it: the other tabs hear about this tab's session too. */
      returnTo: async () => {
        const channelToOthers = new BroadcastChannel(channel);
        const session = (await client.auth.getSession()).data.session;
        channelToOthers.postMessage({ event: 'SIGNED_IN', session });
        await wait(20);
        channelToOthers.close();
      },
      restore: () => client.auth.refreshSession(cookieMarker),
      /** Loading the page: a sign-out that is left comes before the session in the cookie. */
      open: async () => {
        if (shared.signOutLeft()) await signOut().catch(() => undefined);
        if (!shared.signOutLeft()) await client.auth.refreshSession(cookieMarker);
      },
      signOutLeft: shared.signOutLeft,
      signIn: async () => {
        await shared.signedOut();
        await client.auth.signInWithPassword({ email, password });
      },
      confirm: () =>
        confirmPassword(client, password, {
          email: () => screen,
          signOut,
          endSession: async (token) => void alive.delete(sessionId(token)!),
        }),
    };
  }
  return {
    tab,
    alive: () => [...alive],
    requests: () => requests,
    acceptNobody: () => (acceptsNobody = true),
    goOffline: (value: boolean) => (offline = value),
    /** The status with which the service refuses to renew a session; 0 renews again. */
    refuseRenewal: (status: number) => (refusal = status),
  };
}

/** Lets every tab finish what the last step started. */
const settle = () => wait(150);

test('SEC-23: confirming in one tab keeps every other tab signed in', async () => {
  const shared = browser();
  const tabs = [0, 5, 20, 60].map(shared.tab);
  await tabs[0].signIn();
  await settle();
  for (const [turn, tab] of tabs.entries()) {
    assert.equal(await tab.confirm(), 'confirmed');
    await settle();
    const next = 's' + (turn + 2);
    assert.deepEqual(shared.alive(), [next]);
    assert.deepEqual(
      await Promise.all(tabs.map((each) => each.own())),
      tabs.map(() => next),
    );
    assert.ok(tabs.every((each) => each.screen() === email));
  }
  await tabs[2].signOut();
  await settle();
  assert.deepEqual(shared.alive(), []);
  assert.ok(tabs.every((each) => each.screen() === ''));
});

test('a tab that missed the new sign-in takes it over when somebody returns to it', async () => {
  const shared = browser();
  const [first, second, asleep] = [0, 5, 0].map(shared.tab);
  await first.signIn();
  await settle();
  asleep.listen(false);
  await first.confirm();
  await settle();
  assert.equal(await asleep.own(), 's1');
  asleep.listen(true);
  await asleep.focus();
  await settle();
  assert.equal(await asleep.own(), 's2');
  assert.ok([first, second, asleep].every((each) => each.screen() === email));
});

test('signing out while the new session is on its way ends that session too', async () => {
  const shared = browser();
  const [first, second] = [0, 300].map(shared.tab);
  await first.signIn();
  await wait(400);
  await first.confirm();
  await wait(50); // The second tab now waits for the new session.
  assert.equal(await second.own(), 's1');
  const leaving = second.signOut();
  assert.equal(second.screen(), '', 'the screen signs out at once');
  await leaving;
  assert.deepEqual(shared.alive(), [], 'before the late answer arrives');
  await wait(400);
  assert.ok([first, second].every((each) => each.screen() === ''));
  const reopened = shared.tab();
  await reopened.restore();
  assert.equal(await reopened.own(), null, 'the late answer brought nobody back');
});

test('signing out in a tab that missed the new sign-in signs every tab out for good', async () => {
  const shared = browser();
  const [first, asleep] = [60, 0].map(shared.tab);
  await first.signIn();
  await settle();
  asleep.listen(false);
  await first.confirm();
  await settle();
  // Returning to the tab tells the others about the old session, so they ask for the cookie.
  // Somebody signs out there before the tab has asked for it too.
  const returning = asleep.returnTo();
  await wait(5);
  await asleep.signOut();
  await returning;
  await settle();
  assert.deepEqual(shared.alive(), []);
  assert.ok([first, asleep].every((each) => each.screen() === ''));
  const reopened = shared.tab();
  await reopened.restore();
  assert.equal(await reopened.own(), null);
});

test('signing out in one tab while another gets its new session leaves nobody signed in', async () => {
  const shared = browser();
  const confirming = shared.tab();
  const leaving = shared.tab(0, 60);
  const third = shared.tab(120);
  await confirming.signIn();
  await wait(200);
  const left = leaving.signOut();
  assert.equal(await confirming.confirm(), 'confirmed', 'the news has not arrived yet');
  await left;
  await wait(200);
  assert.deepEqual(shared.alive(), []);
  assert.ok([confirming, leaving, third].every((each) => each.screen() === ''));
  const reopened = shared.tab();
  await reopened.restore();
  assert.equal(await reopened.own(), null);
});

test('a tab that cannot restore its session does not end the session of the others', async () => {
  for (const status of [429, 409]) {
    const shared = browser();
    const [first, second] = [0, 5].map(shared.tab);
    await first.signIn();
    await settle();
    shared.refuseRenewal(status);
    await shared.tab().restore();
    await settle();
    assert.deepEqual(shared.alive(), ['s1'], `status ${status}`);
    shared.refuseRenewal(0);
    const reloaded = shared.tab();
    await reloaded.restore();
    await settle();
    assert.equal(await reloaded.own(), 's1', 'loading the page again signs in');
    assert.ok([first, second].every((each) => each.screen() === email));
    // An earlier sign-out does not count for a later refusal either.
    await second.signOut();
    await settle();
    assert.deepEqual(shared.alive(), []);
    await first.signIn();
    await settle();
    shared.refuseRenewal(status);
    await shared.tab().restore();
    await settle();
    assert.deepEqual(shared.alive(), ['s2'], `status ${status} after signing out`);
  }
});

test('a new sign-in waits for the sign-out before it', async () => {
  const shared = browser();
  const [first, second] = [0, 60].map(shared.tab);
  await first.signIn();
  await settle();
  await first.confirm();
  await wait(20);
  void second.signOut();
  await second.signIn();
  await settle();
  assert.deepEqual(shared.alive(), ['s3']);
  assert.equal(second.screen(), email);
  const reopened = shared.tab();
  await reopened.restore();
  assert.equal(await reopened.own(), 's3', 'the cookie holds the new sign-in');
});

test('signing out without internet fails, and signing out again ends the session', async () => {
  const shared = browser();
  const tab = shared.tab();
  await tab.signIn();
  await settle();
  shared.goOffline(true);
  await assert.rejects(tab.signOut());
  assert.equal(tab.screen(), '', 'the screen signs out at once');
  assert.equal(await tab.own(), null);
  await assert.rejects(tab.signOut(), 'still offline');
  shared.goOffline(false);
  assert.deepEqual(shared.alive(), ['s1']);
  await tab.signOut();
  assert.deepEqual(shared.alive(), []);
  assert.equal(tab.signOutLeft(), false);
  const reopened = shared.tab();
  await reopened.restore();
  assert.equal(await reopened.own(), null);
});

test('a sign-out that failed is finished before the session in the cookie is used', async () => {
  const shared = browser();
  const [first, second] = [0, 0].map(() => shared.tab());
  await first.signIn();
  await settle();
  shared.goOffline(true);
  await assert.rejects(first.signOut());
  await settle();
  shared.goOffline(false);
  // The other tab still tells about the session that somebody wanted to end.
  await second.returnTo();
  await settle();
  assert.equal(first.screen(), '', 'another tab does not sign this one in again');
  shared.goOffline(true);
  const offline = shared.tab();
  await offline.open();
  assert.equal(offline.signOutLeft(), true);
  assert.equal(await offline.own(), null);
  shared.goOffline(false);
  assert.deepEqual(shared.alive(), ['s1']);
  const online = shared.tab();
  await online.open();
  await settle();
  assert.deepEqual(shared.alive(), []);
  assert.equal(await online.own(), null);
  assert.equal(first.signOutLeft(), false, 'every tab knows that it is finished');
  await first.signIn();
  await settle();
  assert.equal(first.screen(), email, 'a new sign-in works again');
});

test('a service that refuses every session ends on the sign-in page, without a loop', async () => {
  const shared = browser();
  const tab = shared.tab();
  await tab.signIn();
  await settle();
  const before = shared.requests();
  shared.acceptNobody();
  await tab.focus();
  await settle();
  assert.equal(tab.screen(), '');
  assert.ok(shared.requests() - before <= 6, `${shared.requests() - before} requests`);
});

test('a service that is down does not count as an ended session', async () => {
  const down = async () => new Response(null, { status: 503 });
  await assert.rejects(readUser(service, 'public-key', 'token', down));
  const unusable = async () => Response.json(null);
  await assert.rejects(readUser(service, 'public-key', 'token', unusable));
});
