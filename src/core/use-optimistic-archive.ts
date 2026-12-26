import { ref, watch } from 'vue';
import type { Ref } from 'vue';

/**
 * A notice for the module snackbar, optionally with an Undo action. Pages may still
 * assign `notice` directly; any message not set through `show` drops the Undo.
 */
export function useUndoNotice() {
  const notice = ref('');
  const undoAction = ref<(() => void) | null>(null);
  let showing = false;
  watch(
    notice,
    () => {
      if (!showing) undoAction.value = null;
    },
    { flush: 'sync' },
  );
  function show(message: string, undo: (() => void) | null = null) {
    showing = true;
    notice.value = message;
    undoAction.value = undo;
    showing = false;
  }
  return { notice, undoAction, show };
}

export interface ArchivableRecord {
  id: string;
  status: 'active' | 'archived';
  version: number;
}

interface OptimisticArchiveOptions<T extends ArchivableRecord> {
  /** The rows currently on screen. */
  rows: Ref<T[]>;
  /** The list's status filter; rows that no longer match leave the list. */
  statusFilter: () => 'active' | 'archived' | 'all';
  /**
   * Everything that decides which rows the server returns: search, status, department and so
   * on. Leave it empty when the page itself filters `rows`. After a change here only the
   * server knows whether a row still belongs in the list, so Undo reloads instead of adding it.
   * New results count as a change by themselves; the page does not have to report them.
   */
  filters: () => readonly unknown[];
  /** Calls the module API. The server still checks permissions and the version. */
  commit: (record: T, archived: boolean) => Promise<void>;
  show: (message: string, undo?: (() => void) | null) => void;
  messages: () => { archived: string; restored: string };
  errorMessage: (error: unknown) => string;
  /** Reloads from the server when an Undo is rejected or the list changed meanwhile. */
  reload: () => Promise<void> | void;
}

/**
 * Archive and restore update the list at once and offer Undo. A rejected change puts
 * the row back, or reloads when the list shows something else by then. Every
 * archive/restore RPC raises the record version by one, which Undo relies on to send the
 * expected version without reloading.
 */
export function useOptimisticArchive<T extends ArchivableRecord>(
  options: OptimisticArchiveOptions<T>,
) {
  // Counts every change of what the list shows. `flush: 'sync'` matters: a filter that is
  // changed and changed back while a request runs must still count.
  let view = 0;
  let placing = false;
  watch(options.filters, () => view++, { flush: 'sync' });
  // New results can arrive long after the filter changed, so they count as well. "Load more"
  // only adds rows at the end and keeps the current view.
  watch(
    options.rows,
    (rows, before) => {
      const extended =
        before.length > 0 &&
        rows.length > before.length &&
        before.every((entry, at) => entry === rows[at]);
      if (!placing && !extended) view++;
    },
    { flush: 'sync' },
  );

  function place(row: T, index: number) {
    const rest = options.rows.value.filter((entry) => entry.id !== row.id);
    const filter = options.statusFilter();
    if (filter === 'all' || row.status === filter)
      rest.splice(Math.min(index, rest.length), 0, row);
    placing = true;
    options.rows.value = rest;
    placing = false;
  }
  const doneMessage = (archived: boolean) =>
    archived ? options.messages().archived : options.messages().restored;

  async function toggle(record: T) {
    const archiving = record.status === 'active';
    const index = options.rows.value.findIndex((entry) => entry.id === record.id);
    const startedIn = view;
    const changed = { ...record, status: archiving ? 'archived' : 'active' } as T;
    place(changed, index);
    options.show(doneMessage(archiving));
    try {
      await options.commit(record, archiving);
    } catch (error) {
      options.show(options.errorMessage(error));
      if (view === startedIn) place(record, index);
      else await options.reload();
      return;
    }
    const committed = { ...changed, version: record.version + 1 };
    options.show(doneMessage(archiving), () => void undo(committed, record, index, startedIn));
    if (view !== startedIn) await options.reload();
    else if (options.rows.value.some((entry) => entry.id === committed.id)) place(committed, index);
  }

  async function undo(committed: T, original: T, index: number, archivedIn: number) {
    if (view === archivedIn) place({ ...original, version: committed.version + 1 }, index);
    options.show(doneMessage(original.status === 'archived'));
    try {
      await options.commit(committed, original.status === 'archived');
    } catch (error) {
      options.show(options.errorMessage(error));
      await options.reload();
      return;
    }
    if (view !== archivedIn) await options.reload();
  }

  return { toggle };
}
