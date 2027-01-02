import type { SupabaseClient } from '@supabase/supabase-js';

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
 * Ends one session by its own access token. It goes straight to the sign-in service: through the
 * SDK or /api/session it would also clear the cookie, which already holds the new session.
 */
export async function endSession(
  supabaseUrl: string,
  anonKey: string,
  accessToken: string,
  fetcher: typeof fetch = globalThis.fetch,
): Promise<void> {
  try {
    await fetcher(supabaseUrl + '/auth/v1/logout?scope=local', {
      method: 'POST',
      headers: { apikey: anonKey, Authorization: 'Bearer ' + accessToken },
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      keepalive: true,
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    // The new sign-in is valid either way, so this does not fail the confirmation.
  }
}

interface Shown {
  /** The signed-in account on screen; empty once it signed out. */
  email: () => string;
  signOut: () => Promise<void>;
  endSession: (accessToken: string) => Promise<void>;
}

/** Signs the same account in again with its password, for actions that need a recent sign-in. */
export async function confirmPassword(
  client: SupabaseClient,
  password: string,
  shown: Shown,
): Promise<'confirmed' | 'confirmSignInWrong' | 'confirmSignInLimited' | 'confirmSignInFailed'> {
  try {
    const email = shown.email();
    const current = await client.auth.getUser();
    const user = current.data.user;
    const replaced = (await client.auth.getSession()).data.session?.access_token;
    if (current.error || !user?.email || user.email !== email || !replaced)
      return 'confirmSignInFailed';
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    if (error?.status === 429) return 'confirmSignInLimited';
    if (error?.code === 'invalid_credentials') return 'confirmSignInWrong';
    if (error || !data.session) return 'confirmSignInFailed';
    void shown.endSession(replaced);
    // Signing out while the password was checked wins over the sign-in that arrived after it.
    if (shown.email() !== email) {
      await shown.signOut();
      return 'confirmSignInFailed';
    }
    return data.user.id === user.id ? 'confirmed' : 'confirmSignInFailed';
  } catch {
    return 'confirmSignInFailed';
  }
}
