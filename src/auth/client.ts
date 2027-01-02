import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient, SupportedStorage } from '@supabase/supabase-js';
import { runtime } from '../config/runtime';
import { createAuthStorage, takeAccessToken } from './storage';
import { createSessionFetch } from './sessionFetch';
const storageKey = 'workstel-auth';
let client: SupabaseClient | undefined;
let storage: SupportedStorage | undefined;
export function getSupabase(): SupabaseClient {
  if (!runtime.configured) throw Error('Production authentication is not configured.');
  if (!client)
    client = createClient(runtime.supabaseUrl, runtime.anonKey, {
      global: { fetch: createSessionFetch(runtime.supabaseUrl) },
      auth: {
        flowType: 'pkce',
        persistSession: true,
        storage: (storage = createAuthStorage(window.sessionStorage)),
        storageKey,
        detectSessionInUrl: true,
        autoRefreshToken: true,
      },
    });
  return client;
}
/** Drops this tab's session from memory and returns its token; tells nobody else. */
export function forgetSession(): string | undefined {
  return storage && takeAccessToken(storage, storageKey);
}
