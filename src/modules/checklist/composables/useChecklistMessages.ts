import { computed } from 'vue';
import { locale } from '../../../i18n';
import { ModuleRequestError } from '../../../core/module-rpc';
import en from '../locales/en';
import id from '../locales/id';
import type { HistoryEntry } from '../types';
import { hotelToday } from '../validation';

type Messages = Record<keyof typeof en, string>;

export function useChecklistMessages() {
  return computed<Messages>(() => (locale.value === 'id' ? id : en));
}

const errorKeys: Record<string, keyof typeof en> = {
  ACCESS_DENIED: 'accessDenied',
  VERSION_CONFLICT: 'versionConflict',
  ITEM_LOCKED: 'itemLocked',
  DAY_CLOSED: 'readOnlyDay',
  LIST_ARCHIVED: 'listArchived',
  LIST_LIMIT: 'listLimit',
};
/** Map a server error code to safe, localized copy; unknown failures stay generic. */
export function errorMessage(messages: Messages, error: unknown) {
  const code = error instanceof ModuleRequestError ? error.code : '';
  return messages[errorKeys[code] ?? 'loadError'];
}

export const historyKeys: Record<HistoryEntry['action'], keyof typeof en> = {
  done: 'didTick',
  undone: 'didUntick',
  issue: 'didReport',
  issue_removed: 'didRemoveProblem',
  redo: 'didRedo',
  checked: 'didCheck',
  unchecked: 'didUncheck',
  solved: 'didSolve',
  reopened: 'didReopen',
};

export const problemCount = (messages: Messages, count: number) =>
  count === 1 ? messages.problemOne : messages.problems.replace('{count}', String(count));

const language = () => (locale.value === 'id' ? 'id-ID' : 'en-GB');

/** A hotel day with its weekday: "Saturday, 2 Jan 2027". */
export function formatDay(day: string) {
  return new Intl.DateTimeFormat(language(), {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(day + 'T00:00:00Z'));
}

/** When an item was filled in, in hotel time; with the date when that was on another day. */
export function formatTime(value: string, day: string) {
  const at = new Date(value);
  return new Intl.DateTimeFormat(language(), {
    dateStyle: hotelToday(at) === day ? undefined : 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Jakarta',
  }).format(at);
}

/** "Done · Siti · 07:25"; what is not known yet is left out. */
export const factLine = (label: string, name: string, at: string | null, day: string) =>
  [label, name, at && formatTime(at, day)].filter(Boolean).join(' · ');
