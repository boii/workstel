import { nextTick, onBeforeUnmount, watch } from 'vue';
import type { Ref } from 'vue';

/** Where the focus was when the latest dialog opened, and before the dialogs it came from. */
let trail: HTMLElement[] = [];

/** The focused control. An item of a menu leaves with its menu, so the menu's button counts. */
function focusedControl(): HTMLElement | null {
  const focused = document.activeElement;
  const menu = focused?.closest('.v-menu')?.id;
  const control = menu
    ? document.querySelector(`[aria-haspopup="menu"][aria-controls="${CSS.escape(menu)}"]`)
    : focused;
  return control instanceof HTMLElement && control !== document.body ? control : null;
}

/**
 * Gives the focus back to the control that opened a dialog when the dialog closes (UI-23).
 * When that control is gone, such as a button in a dialog that closed too, the one before it
 * gets the focus. Nothing happens when the focus already moved on, for example to a next dialog.
 */
export function useReturnFocus(open: Ref<boolean>, content: () => HTMLElement | null | undefined) {
  let openers: HTMLElement[] = [];
  function giveBack(dialog: Element | null | undefined) {
    const focused = document.activeElement;
    if (focused && focused !== document.body && !dialog?.contains(focused)) return;
    for (const opener of openers) {
      if (!opener.isConnected || dialog?.contains(opener)) continue;
      opener.focus({ preventScroll: true });
      if (document.activeElement === opener) return;
    }
  }
  const overlay = () => content()?.closest('.v-overlay');
  watch(
    open,
    async (value, before) => {
      if (value) {
        const control = focusedControl();
        const fromDialog = !control || !!control.closest('.v-dialog');
        openers = [...(control ? [control] : []), ...(fromDialog ? trail : [])];
        trail = openers;
      } else if (before) {
        const dialog = overlay();
        await nextTick();
        giveBack(dialog);
      }
    },
    { immediate: true },
  );
  // Some pages remove the dialog instead of closing it.
  onBeforeUnmount(() => {
    if (!open.value) return;
    const dialog = overlay();
    void nextTick(() => giveBack(dialog));
  });
}
