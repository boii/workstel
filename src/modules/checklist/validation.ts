import type { DayItem, ItemState, ListInput } from './types';

export const nameLength = 100;
export const itemLength = 200;
export const itemCount = 100;
export const noteLength = 500;

export type ListField = 'name' | 'departmentId' | 'items';
export type ValidationError = 'required' | 'tooLong' | 'itemTooLong' | 'tooManyItems';

/** The current day at the hotel, as YYYY-MM-DD. */
export function hotelToday(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(now);
}

export function addDays(day: string, count: number) {
  const date = new Date(day + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

/** Staff fill in today and yesterday, like the server; older days are a record. */
export const canFillIn = (day: string, today: string) =>
  day === today || day === addDays(today, -1);

/**
 * One item per line. Text pasted from a document or a sheet loses its bullet or number, and blank
 * lines are left out. A line that is still the same keeps the id of its item, so what was filled in
 * today stays with it. A changed line is a new item: nobody has done the new wording yet.
 */
export function parseItems(
  text: string,
  current: Pick<DayItem, 'id' | 'text'>[] = [],
): ListInput['items'] {
  const left = [...current];
  return text
    .split(/\r\n?|[\n\u2028\u2029]/)
    .map((line) =>
      line
        .replace(/\p{Cc}/gu, ' ')
        .replace(/^\s*(?:[-•*–☐□]|\d{1,3}[.)])\s+/u, '')
        .trim(),
    )
    .filter(Boolean)
    .map((line) => {
      const at = left.findIndex((item) => item.text === line);
      return at < 0 ? { text: line } : { id: left.splice(at, 1)[0].id, text: line };
    });
}

export function validateList(input: ListInput) {
  const errors: Partial<Record<ListField, ValidationError>> = {};
  if (!input.name.trim()) errors.name = 'required';
  else if (input.name.trim().length > nameLength) errors.name = 'tooLong';
  if (!input.departmentId) errors.departmentId = 'required';
  if (!input.items.length) errors.items = 'required';
  else if (input.items.length > itemCount) errors.items = 'tooManyItems';
  else if (input.items.some((item) => item.text.length > itemLength)) errors.items = 'itemTooLong';
  return errors;
}

/**
 * What one tap on the box does. Ticking keeps the note. Taking back a tick sends none: the server
 * brings back the problem that was there before the tick.
 */
export function toggled(item: Pick<DayItem, 'state' | 'note'>): { state: ItemState; note: string } {
  return item.state === 'done' ? { state: 'open', note: '' } : { state: 'done', note: item.note };
}

/** Work of a colleague and checked work stay ticked: a tap shows what can be done instead. */
export const tickStays = (item: Pick<DayItem, 'state' | 'mine' | 'checkedAt'>) =>
  item.state === 'done' && (!item.mine || !!item.checkedAt);

export function progress(items: Pick<DayItem, 'state' | 'solvedAt' | 'checkedAt' | 'redoAt'>[]) {
  const count = (test: (item: (typeof items)[number]) => boolean) => items.filter(test).length;
  return {
    total: items.length,
    done: count((item) => item.state === 'done'),
    checked: count((item) => !!item.checkedAt),
    redo: count((item) => !!item.redoAt),
    issues: count((item) => item.state === 'issue' && !item.solvedAt),
  };
}
