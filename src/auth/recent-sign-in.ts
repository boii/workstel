import { shallowRef } from 'vue';

/** The open question for a recent sign-in. The app shell shows one window for it. */
interface SignInRequest {
  answered: Promise<boolean>;
  answer: (confirmed: boolean) => void;
}
export const signInRequest = shallowRef<SignInRequest | null>(null);

/** Asks for a new sign-in. Requests made at the same time share one window and its answer. */
export function confirmSignIn(): Promise<boolean> {
  if (!signInRequest.value) {
    let resolve!: (confirmed: boolean) => void;
    const answered = new Promise<boolean>((done) => (resolve = done));
    signInRequest.value = {
      answered,
      answer(confirmed) {
        signInRequest.value = null;
        resolve(confirmed);
      },
    };
  }
  return signInRequest.value.answered;
}

/** Every request error class carries the server's code as its message. */
export const needsRecentSignIn = (error: unknown) =>
  error instanceof Error && error.message === 'REAUTH_REQUIRED';

/**
 * Runs an action that needs a recent sign-in (SEC-23). When the server refuses it for that reason,
 * this asks for one and runs the action once more, from its start. Cancelling, a second refusal, or
 * leaving the page before the refusal throws the server's error, so the caller ends as with any
 * failed action.
 */
export async function withRecentSignIn<T>(action: () => Promise<T>): Promise<T> {
  const page = globalThis.location?.pathname;
  try {
    return await action();
  } catch (error) {
    if (!needsRecentSignIn(error) || globalThis.location?.pathname !== page) throw error;
    if (!(await confirmSignIn())) throw error;
    return action();
  }
}
