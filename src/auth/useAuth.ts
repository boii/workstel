import { ref, onScopeDispose } from 'vue';
import type { Session } from '@supabase/supabase-js';
import { forgetSession, getSupabase } from './client';
import { confirmPassword as confirmAccountPassword, endSession } from './confirm-password';
import { endCookieSession } from './sessionFetch';
import { cookieMarker, readUser, sharedSession } from './shared-session';
import { signOutMark, signOutMarkKey } from './sign-out-mark';
import { runtime } from '../config/runtime';
import { noModuleAccess, parseModuleAccess } from '../core/module-access';
import type { ModuleAccess } from '../core/module-access';
export interface StaffAssignment {
  hotelId: string;
  hotelName: string;
  departmentId: string;
  departmentCode: string;
  departmentName: string;
  canRead: boolean;
  canWrite: boolean;
  canArchive: boolean;
  canAudit: boolean;
}
export function useAuth() {
  const authenticated = ref(false),
    restoring = ref(!runtime.demo && runtime.configured),
    busy = ref(false),
    failure = ref<'authFailed' | 'authUnavailable' | 'accessDenied' | null>(null),
    email = ref(''),
    vaultReady = ref(false),
    googleEnabled = ref(false),
    emailEnabled = ref(false),
    assignments = ref<StaffAssignment[]>([]),
    moduleAccess = ref<ModuleAccess>(noModuleAccess),
    /** Signed in without workspace access, but allowed to use Casual Attendance self check-in.
     * The account has no staff_access; every self check-in RPC checks its link on the server. */
    attendanceOnly = ref(false),
    /** Signing out here or in another tab did not reach the server, so it has to be repeated. */
    signOutUnfinished = ref(false),
    signingOut = ref(false);
  let generation = 0;
  let stop: (() => void) | undefined;
  let shared: ReturnType<typeof sharedSession> | undefined;
  const mark = signOutMark();
  const tab = () =>
    (shared ??= sharedSession(
      getSupabase(),
      (token) => readUser(runtime.supabaseUrl, runtime.anonKey, token),
      'workstel-sign-out',
      () => endCookieSession(runtime.supabaseUrl),
      mark,
    ));
  async function synchronize(session: Session | null) {
    const current = ++generation;
    if (!session) {
      vaultReady.value = false;
      moduleAccess.value = noModuleAccess;
      attendanceOnly.value = false;
      authenticated.value = false;
      assignments.value = [];
      email.value = '';
      return;
    }
    try {
      const client = getSupabase();
      // The three checks are independent, so they run together. Every RPC still verifies the
      // token on the server, and nothing is applied unless the user check also succeeds.
      const verified = await tab().verify(
        session,
        () => current === generation,
        () => Promise.all([client.rpc('workstel_session'), client.rpc('workstel_module_access')]),
      );
      if (current !== generation) return;
      if (!verified) throw Error('Invalid session');
      const { user } = verified;
      const [{ data, error }, modules] = verified.loaded;
      if (error) throw error;
      if (!Array.isArray(data?.data) || !data.data.length) {
        authenticated.value = false;
        assignments.value = [];
        // Casual workers have no workspace; they may still link to or use self check-in.
        // Servers without that migration answer with an error and keep access denied.
        const self = await client.rpc('casual_attendance_self_status');
        if (current !== generation) return;
        const linked = self.error ? undefined : self.data?.data?.linked;
        attendanceOnly.value = typeof linked === 'boolean';
        email.value = attendanceOnly.value ? (user.email ?? '') : '';
        failure.value = attendanceOnly.value ? null : 'accessDenied';
        return;
      }
      attendanceOnly.value = false;
      const rows = data.data as unknown[];
      if (
        !rows.every((item) => {
          if (!item || typeof item !== 'object') return false;
          const r = item as Record<string, unknown>;
          return (
            ['hotelId', 'hotelName', 'departmentId', 'departmentCode', 'departmentName'].every(
              (k) => typeof r[k] === 'string',
            ) &&
            ['canRead', 'canWrite', 'canArchive', 'canAudit'].every(
              (k) => typeof r[k] === 'boolean',
            )
          );
        })
      )
        throw Error('Invalid access response');
      // Servers without the operational-module migration keep those modules unavailable.
      moduleAccess.value = modules.error ? noModuleAccess : parseModuleAccess(modules.data);
      assignments.value = rows as StaffAssignment[];
      vaultReady.value = data.meta?.vaultPolicy === 'private-v1';
      email.value = user.email ?? '';
      failure.value = null;
      authenticated.value = true;
    } catch {
      if (current === generation) {
        authenticated.value = false;
        attendanceOnly.value = false;
        assignments.value = [];
        moduleAccess.value = noModuleAccess;
        email.value = '';
        failure.value = 'authFailed';
      }
    }
  }
  /** Loads which sign-in methods the server allows; resolves false when unavailable. */
  async function loadSignInSettings(): Promise<boolean> {
    try {
      const response = await fetch(runtime.supabaseUrl + '/auth/v1/settings', {
        headers: { apikey: runtime.anonKey },
        signal: AbortSignal.timeout(10000),
        redirect: 'error',
      });
      if (!response.ok) return false;
      const settings = await response.json();
      googleEnabled.value = settings.external?.google === true;
      emailEnabled.value = settings.external?.email === true;
      return true;
    } catch {
      return false;
    }
  }
  async function start() {
    if (runtime.demo || !runtime.configured || stop) return;
    const client = getSupabase();
    tab(); // Listens to the other tabs from now on.
    const { data } = client.auth.onAuthStateChange((event, session) => {
      // Password sign-in synchronizes once below; token refresh still rechecks access.
      if (busy.value && (event === 'SIGNED_IN' || restoring.value)) return;
      // A session that still arrives while somebody signs out, or after that has failed.
      if (session && tab().signingOut()) return;
      queueMicrotask(() => {
        // Another tab can send this too; the SDK then still holds a session here. When somebody
        // signed out there, it can be newer than the one that tab has ended, so end it as well.
        if (event === 'SIGNED_OUT') {
          const held = forgetSession();
          if (tab().signedOutElsewhere() && held)
            void endSession(runtime.supabaseUrl, runtime.anonKey, held);
        }
        void synchronize(session);
      });
    });
    window.addEventListener('storage', followSignOut);
    stop = () => {
      data.subscription.unsubscribe();
      window.removeEventListener('storage', followSignOut);
    };
    // Sign-in options only matter on the sign-in page, so they load alongside the session
    // restore instead of after it.
    const settingsLoaded = loadSignInSettings();
    try {
      if (!(await finishSignOut())) {
        if (!(await settingsLoaded)) failure.value = 'authUnavailable';
        return;
      }
      // INITIAL_SESSION may already contain an OAuth callback session. Otherwise restore
      // via the server cookie; the marker is never a real refresh credential.
      const initial = await client.auth.getSession();
      if (!initial.data.session) {
        busy.value = true;
        const restored = await client.auth.refreshSession(cookieMarker);
        await synchronize(restored.data.session);
        busy.value = false;
      }
      // A signed-in user sees the workspace at once; the sign-in page waits for its options.
      if (!authenticated.value && !(await settingsLoaded)) failure.value = 'authUnavailable';
    } catch {
      busy.value = false;
      failure.value = 'authUnavailable';
    } finally {
      restoring.value = false;
    }
    // The initial auth event also handles OAuth callbacks and token expiry.
  }
  /** A sign-out that failed in another tab counts here too, and so does finishing it there. */
  function followSignOut({ key }: StorageEvent) {
    if (key !== null && key !== signOutMarkKey) return;
    const failed = mark.get() === 'failed';
    if (failed && !signOutUnfinished.value) {
      forgetSession();
      void synchronize(null);
    }
    signOutUnfinished.value = failed;
  }
  /**
   * An earlier sign-out comes before a new sign-in, which replaces the cookie, and before the
   * session in the cookie is used again. False when it still fails; the page then says so.
   */
  async function finishSignOut(): Promise<boolean> {
    await tab().signedOut();
    if (tab().signOutLeft()) await signOut();
    return !tab().signOutLeft();
  }
  async function signIn(email: string, password: string) {
    if (busy.value) return;
    if (!runtime.configured || !emailEnabled.value) {
      failure.value = 'authUnavailable';
      return;
    }
    busy.value = true;
    failure.value = null;
    try {
      if (!(await finishSignOut())) return;
      const { data, error } = await getSupabase().auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) throw error;
      await synchronize(data.session);
    } catch {
      failure.value = 'authFailed';
    } finally {
      busy.value = false;
    }
  }
  const confirmPassword = (password: string) =>
    confirmAccountPassword(getSupabase(), password, {
      email: () => email.value,
      signOut,
      endSession: (token) => endSession(runtime.supabaseUrl, runtime.anonKey, token),
    });
  async function google() {
    if (busy.value) return;
    if (!runtime.configured || !googleEnabled.value) {
      failure.value = 'authUnavailable';
      return;
    }
    busy.value = true;
    failure.value = null;
    try {
      if (!(await finishSignOut())) {
        busy.value = false;
        return;
      }
      const { error } = await getSupabase().auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: window.location.origin + '/',
          queryParams: { prompt: 'select_account', access_type: 'online' },
        },
      });
      if (error) throw error;
    } catch {
      failure.value = 'authFailed';
      busy.value = false;
    }
  }
  /** Re-read module switches and grants, for example after a developer switches a module. */
  async function reloadModuleAccess() {
    if (runtime.demo || !authenticated.value) return;
    const current = generation;
    const modules = await getSupabase().rpc('workstel_module_access');
    if (current !== generation) return;
    moduleAccess.value = modules.error ? noModuleAccess : parseModuleAccess(modules.data);
  }
  async function signOut() {
    ++generation;
    authenticated.value = false;
    attendanceOnly.value = false;
    assignments.value = [];
    email.value = '';
    vaultReady.value = false;
    moduleAccess.value = noModuleAccess;
    signingOut.value = true;
    try {
      if (runtime.configured) await tab().signOut();
      signOutUnfinished.value = false;
      // The page was opened without internet, so it does not know yet how to sign in.
      if (failure.value === 'authUnavailable' && (await loadSignInSettings())) failure.value = null;
    } catch {
      forgetSession();
      signOutUnfinished.value = true;
    } finally {
      signingOut.value = false;
    }
  }
  onScopeDispose(() => {
    ++generation;
    stop?.();
    shared?.close();
  });
  return {
    authenticated,
    attendanceOnly,
    restoring,
    busy,
    failure,
    email,
    assignments,
    moduleAccess,
    reloadModuleAccess,
    vaultReady,
    googleEnabled,
    emailEnabled,
    start,
    signIn,
    confirmPassword,
    google,
    signOut,
    signOutUnfinished,
    signingOut,
  };
}
