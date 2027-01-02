export const signOutMarkKey = 'workstel.sign-out';
/** `started`: a tab is signing out. `failed`: the server did not answer, so it is not finished. */
type SignOutState = 'started' | 'failed';

/**
 * Remembers in this browser that somebody wants to be signed out, until the server has done it.
 * Loading the page again, another tab and a new sign-in then finish it first. It holds no
 * account or session data. Without browser storage only this tab remembers it.
 */
export function signOutMark(storage = () => window.localStorage) {
  let unsaved: SignOutState | null = null;
  return {
    get(): SignOutState | null {
      try {
        const saved = storage().getItem(signOutMarkKey);
        return saved === 'started' || saved === 'failed' ? saved : unsaved;
      } catch {
        return unsaved;
      }
    },
    set(state: SignOutState | null) {
      unsaved = null;
      try {
        if (state) storage().setItem(signOutMarkKey, state);
        else storage().removeItem(signOutMarkKey);
      } catch {
        unsaved = state;
      }
    },
  };
}
