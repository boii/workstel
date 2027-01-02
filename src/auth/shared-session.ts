import type { Session, SupabaseClient, User } from '@supabase/supabase-js';
import type { signOutMark } from './sign-out-mark';

/** Stands for the refresh token in the HttpOnly cookie; it is never a credential itself. */
export const cookieMarker = { refresh_token: 'http-only-session' };

/** The sign-in service's ID of the session that an access token belongs to. */
export function sessionId(accessToken: string | undefined): string | undefined {
  try {
    const claims = accessToken!.split('.')[1].replaceAll('-', '+').replaceAll('_', '/');
    const id = JSON.parse(atob(claims)).session_id;
    return typeof id === 'string' ? id : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Asks the sign-in service who is signed in; null when it no longer accepts the token.
 * The SDK's getUser() is not used here: when a session has ended, it signs out every tab,
 * also the ones that already use the next session.
 */
export async function readUser(
  supabaseUrl: string,
  anonKey: string,
  accessToken: string,
  fetcher: typeof fetch = globalThis.fetch,
): Promise<User | null> {
  const response = await fetcher(supabaseUrl + '/auth/v1/user', {
    headers: { apikey: anonKey, Authorization: 'Bearer ' + accessToken },
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
  });
  if (response.status === 401 || response.status === 403) return null;
  if (!response.ok) throw Error('Sign-in service unavailable');
  const user = (await response.json()) as User | null;
  if (typeof user?.id !== 'string') throw Error('Invalid user response');
  return user;
}

/**
 * The session of this tab. All tabs share one cookie, but each keeps its own access token in
 * memory, so a new sign-in in one tab leaves the others with a session that has ended.
 */
export function sharedSession(
  client: SupabaseClient,
  user: (accessToken: string) => Promise<User | null>,
  channelName: string,
  /** Ends the session in the cookie. The SDK asks for that only while it holds a session itself. */
  endCookieSession: () => Promise<void>,
  mark: ReturnType<typeof signOutMark>,
) {
  /** Tells the other tabs that somebody signs out; the SDK's SIGNED_OUT has other causes too. */
  const signOuts = new BroadcastChannel(channelName);
  let leavingElsewhere = 0;
  signOuts.addEventListener('message', () => (leavingElsewhere = Date.now()));
  let renewing: Promise<void> | undefined;
  let leaving: Promise<void> | undefined;
  /** Sessions taken from the cookie since the service last accepted one; stops a loop. */
  let refused = 0;
  const token = async () => (await client.auth.getSession()).data.session?.access_token;

  /** Takes the session that the cookie holds now. When that fails, the tab keeps its own. */
  function renew(): Promise<void> {
    const run = client.auth
      .refreshSession(cookieMarker)
      .then(
        () => undefined,
        () => undefined,
      )
      .finally(() => {
        if (renewing === run) renewing = undefined;
      });
    return (renewing = run);
  }

  /**
   * Checks the session of a sign-in event and runs `load` beside the check. Moves this tab to
   * the session in the cookie when the event is about another one, or when its own has ended.
   * Null means: not signed in, or no longer `wanted`.
   */
  async function verify<T>(
    session: Session,
    wanted: () => boolean,
    load: () => Promise<T>,
  ): Promise<{ user: User; loaded: T } | null> {
    const own = await token();
    if (!wanted()) return null;
    if (sessionId(own) !== sessionId(session.access_token)) await renew();
    for (;;) {
      const current = await token();
      if (!current || !wanted()) return null;
      const [account, loaded] = await Promise.all([user(current), load()]);
      if (!wanted()) return null;
      if (account) {
        refused = 0;
        return { user: account, loaded };
      }
      if (refused >= 2) return null;
      await renew();
      if ((await token()) === current) return null;
      refused++;
    }
  }

  /**
   * /api/session also ends the session in the cookie, so this does not wait for a renewal.
   * Rejects when the service could not be reached. The cookie then still holds the session, and
   * calling this again ends it, also after this tab has dropped its own. The mark stays until
   * then, for the other tabs and for loading the page again.
   */
  async function signOut(): Promise<void> {
    const previous = leaving;
    const run = (async () => {
      await previous?.catch(() => undefined);
      if (!mark.get()) mark.set('started');
      signOuts.postMessage(null);
      const held = await token();
      const { error } = await client.auth.signOut({ scope: 'local' });
      if (error) throw error;
      if (!held) await endCookieSession();
    })();
    leaving = run;
    try {
      await run;
      mark.set(null);
    } catch (error) {
      mark.set('failed');
      throw error;
    } finally {
      if (leaving === run) leaving = undefined;
    }
  }

  return {
    verify,
    signOut,
    /** Whether a session must not be used now: this tab signs out, or a sign-out has failed. */
    signingOut: () => leaving !== undefined || mark.get() === 'failed',
    /** Whether a sign-out has to be finished before anybody signs in or a session is restored. */
    signOutLeft: () => mark.get() !== null,
    /**
     * For a SIGNED_OUT event: whether somebody signed out in another tab. False when the SDK
     * sent the event because a tab could not restore its session; that session stays valid.
     */
    signedOutElsewhere: () => {
      // Signing out usually takes under 20 seconds, and longer when a token is renewed first. A
      // message older than this is most likely from a tab that was closed.
      const left = Date.now() - leavingElsewhere < 30000;
      leavingElsewhere = 0;
      return left;
    },
    close: () => signOuts.close(),
    /** A new sign-in waits for this, because a late answer would replace its cookie. */
    signedOut: async () => {
      await leaving?.catch(() => undefined);
      await renewing;
    },
  };
}
