import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { createClient } from '@supabase/supabase-js';
import type { Session } from '@supabase/supabase-js';
import { confirmPassword } from './confirm-password';
import { createSessionFetch } from './sessionFetch';
import { cookieMarker, readUser, sessionId, sharedSession } from './shared-session';
import { createAuthStorage } from './storage';

// The SDK connects tabs only in a browser. Node has the same BroadcastChannel.
Object.assign(globalThis, { window: {}, document: { visibilityState: 'hidden' } });
console.warn = () => undefined; // The SDK warns about several clients on one page.

const service = 'https://auth.example.com';
const email = 'staff@example.com';
const user = { id: 'fictional-id', aud: 'authenticated', email };
const password = 'fictional-password';
const opened: { dispose: () => Promise<void> }[] = [];
after(() => Promise.all(opened.map((auth) => auth.dispose())));
let browsers = 0;
let tokens = 0;

/** One browser whose tabs share a cookie; every tab is a real SDK client with its own memory. */
function browser() {
  const channel = 'test-' + ++browsers;
  const alive = new Set<string>();
  let cookie: string | null = null;
  let count = 0;
  let requests = 0;
  let acceptsNobody = false;
  const reply = (id: string) =>
    Response.json({
      access_token: ['{}', JSON.stringify({ session_id: id, jti: ++tokens }), 'signature']
        .map((part) => Buffer.from(part).toString('base64url'))
        .join('.'),
      refresh_token: cookieMarker.refresh_token,
      expires_in: 3600,
      user,
    });

  /** `delay`: how long this tab waits for the answer that carries a session from the cookie. */
  function tab(delay = 0) {
    const network: typeof fetch = async (input, init) => {
      const url = String(input);
      const id = sessionId(new Headers(init?.headers).get('authorization')?.slice(7));
      requests++;
      await wait(1);
      if (url.endsWith('/user'))
        return id && alive.has(id) && !acceptsNobody
          ? Response.json(user)
          : Response.json({ error_code: 'session_not_found' }, { status: 403 });
      if (init?.method === 'DELETE') {
        if (id) alive.delete(id);
        cookie = null;
        return Response.json({});
      }
      if (url.includes('grant_type=password')) {
        cookie = 's' + ++count;
        alive.add(cookie);
        return reply(cookie);
      }
      const held = cookie;
      await wait(delay);
      if (!held || !alive.has(held)) return Response.json({}, { status: 401 });
      cookie = held; // As in a browser: a late answer sets the cookie again.
      return reply(held);
    };
    const client = createClient(service, 'public-key', {
      global: { fetch: createSessionFetch(service, network) },
      auth: {
        storage: createAuthStorage(),
        storageKey: channel,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
    opened.push(client.auth);
    const shared = sharedSession(client, (token) =>
      readUser(service, 'public-key', token, network),
    );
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
    client.auth.onAuthStateChange((_event, session) => {
      if (!listening || (session && shared.signingOut())) return;
      queueMicrotask(() => void synchronize(session));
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
    cookie: () => cookie,
    requests: () => requests,
    acceptNobody: () => (acceptsNobody = true),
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
  const [first, second] = [0, 60].map(shared.tab);
  await first.signIn();
  await settle();
  await first.confirm();
  await wait(20); // The second tab now waits for the new session.
  assert.equal(await second.own(), 's1');
  const leaving = second.signOut();
  assert.equal(second.screen(), '', 'the screen signs out at once');
  await leaving;
  await settle();
  assert.deepEqual(shared.alive(), []);
  assert.equal(shared.cookie(), null);
  assert.ok([first, second].every((each) => each.screen() === ''));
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
  assert.equal(shared.cookie(), 's3');
  assert.equal(second.screen(), email);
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
