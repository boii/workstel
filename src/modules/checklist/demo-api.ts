import { ModuleRequestError } from '../../core/module-rpc';
import type { ChecklistApi } from './api';
import type { DayItem, DayList, ListInput, OpenProblem } from './types';
import { addDays, canFillIn, hotelToday } from './validation';

export const demoHotelId = 'demo-hotel';
export const demoDepartments = [{ id: 'housekeeping', name: 'Housekeeping' }];

type Item = Pick<DayItem, 'id' | 'text'>;
type Entry = Omit<DayItem, 'id' | 'text' | 'listed'>;
interface StoredList extends Pick<DayList, 'id' | 'departmentId' | 'name' | 'status' | 'version'> {
  items: Item[];
  since: string;
}
interface Run {
  name: string;
  items: Item[];
  entries: Map<string, Entry>;
}
const unsolved = { solvedBy: '', solvedAt: null };
const untouched: Entry = {
  state: 'open',
  note: '',
  version: 0,
  byName: '',
  mine: false,
  at: null,
  ...unsolved,
};

/** In-memory demo data that mirrors the server rules; it resets on reload. */
export function createDemoChecklistApi(): ChecklistApi {
  const start = hotelToday();
  const lists: StoredList[] = [];
  const runs = new Map<string, Run>();
  const runKey = (listId: string, day: string) => listId + ' ' + day;
  const startRun = (list: StoredList, day: string) => {
    const key = runKey(list.id, day);
    if (!runs.has(key))
      runs.set(key, { name: list.name, items: [...list.items], entries: new Map() });
    return runs.get(key)!;
  };
  const find = (id: string) => {
    const list = lists.find((entry) => entry.id === id);
    if (!list) throw new ModuleRequestError('ACCESS_DENIED');
    return list;
  };
  const view = (item: Item, run: Run | undefined, list: StoredList): DayItem => ({
    ...item,
    ...(run?.entries.get(item.id) ?? untouched),
    listed: list.items.some((entry) => entry.id === item.id),
  });

  // For each day, from today backwards: who did which item at what time, and its problem if any.
  type Filled = { item: number; by: string; time: string; problem?: string };
  const sample = (name: string, items: string[], days: Filled[][]) => {
    const list: StoredList = {
      id: crypto.randomUUID(),
      departmentId: 'housekeeping',
      name,
      status: 'active',
      version: 1,
      since: addDays(start, -7),
      items: items.map((text) => ({ id: crypto.randomUUID(), text })),
    };
    lists.push(list);
    days.forEach((filled, daysAgo) => {
      const day = addDays(start, -daysAgo);
      for (const { item, by, time, problem } of filled)
        startRun(list, day).entries.set(list.items[item].id, {
          state: problem ? 'issue' : 'done',
          note: problem ?? '',
          version: 1,
          byName: by,
          mine: false,
          at: new Date(day + 'T' + time + ':00+07:00').toISOString(),
          ...unsolved,
        });
    });
  };
  sample(
    'Morning — public area',
    [
      'Sweep and mop the lobby floor',
      'Clean the lobby glass doors',
      'Refill soap and tissue in the lobby toilets',
      'Wipe the lift buttons and mirrors',
      'Empty the bins in the corridors',
      'Check the corridor lights',
    ],
    [
      [
        { item: 0, by: 'Siti', time: '07:10' },
        { item: 1, by: 'Siti', time: '07:25' },
        { item: 2, by: 'Budi', time: '07:40' },
        { item: 5, by: 'Budi', time: '07:55', problem: 'Light near room 305 is off' },
      ],
      [10, 18, 26, 34, 42, 50].map((minute, item) => ({ item, by: 'Siti', time: '07:' + minute })),
    ],
  );
  sample(
    'Linen and trolleys',
    ['Count the clean bed linen', 'Count the clean towels', 'Restock the room trolleys'],
    [
      [10, 15, 20].map((minute, item) => ({ item, by: 'Dewi', time: '08:' + minute })),
      [
        { item: 0, by: 'Dewi', time: '08:10' },
        { item: 1, by: 'Dewi', time: '08:20' },
        { item: 2, by: 'Dewi', time: '08:30', problem: 'Trolley 3 has a broken wheel' },
      ],
    ],
  );
  sample(
    'Night — before handover',
    ['Lock the linen room', 'Return the master keys', 'Write down the unfinished rooms'],
    [],
  );

  const departmentName = (id: string) => demoDepartments.find((d) => d.id === id)!.name;
  /** The open problems of the days before today, oldest first. */
  const openProblems = (today: string): OpenProblem[] =>
    [...runs]
      .flatMap(([key, run]) => {
        const [listId, day] = key.split(' ');
        const { departmentId } = find(listId);
        return run.items.flatMap((item) => {
          const entry = run.entries.get(item.id);
          if (day >= today || entry?.state !== 'issue' || entry.solvedAt) return [];
          return {
            ...item,
            listId,
            listName: run.name,
            departmentId,
            departmentName: departmentName(departmentId),
            day,
            note: entry.note,
            version: entry.version,
            byName: entry.byName,
            at: entry.at!,
          };
        });
      })
      .sort((a, b) => a.at.localeCompare(b.at));

  return {
    async getDay(query) {
      const today = hotelToday();
      const day = query.day ?? today;
      if (day > today) throw new ModuleRequestError('INVALID_INPUT');
      const shown = lists.filter((list) =>
        day === today
          ? list.status === 'active' || query.includeArchived
          : runs.has(runKey(list.id, day)) || (list.status === 'active' && list.since <= day),
      );
      const problems = day === today ? openProblems(today) : [];
      return {
        today,
        day,
        problems,
        problemCount: problems.length,
        archivedCount: lists.filter((list) => list.status === 'archived').length,
        lists: shown.map((list) => {
          const run = runs.get(runKey(list.id, day));
          const items = run?.items ?? (canFillIn(day, today) ? list.items : []);
          return {
            id: list.id,
            hotelId: demoHotelId,
            departmentId: list.departmentId,
            departmentName: departmentName(list.departmentId),
            name: run?.name ?? list.name,
            status: list.status,
            version: list.version,
            started: !!run,
            items: items.map((item) => view(item, run, list)),
          };
        }),
      };
    },
    async saveList(_hotelId, input, existing) {
      const items = input.items.map(({ id, text }) => ({ id: id ?? crypto.randomUUID(), text }));
      const name = input.name.trim();
      if (!existing) {
        lists.push({
          id: crypto.randomUUID(),
          departmentId: input.departmentId,
          name,
          items,
          status: 'active',
          version: 1,
          since: hotelToday(),
        });
        return;
      }
      const list = find(existing.id);
      if (list.version !== existing.version) throw new ModuleRequestError('VERSION_CONFLICT');
      const known = (item: ListInput['items'][number]) =>
        !item.id || list.items.some((entry) => entry.id === item.id && entry.text === item.text);
      if (!input.items.every(known)) throw new ModuleRequestError('INVALID_INPUT');
      Object.assign(list, { name, items, version: list.version + 1 });
      const run = runs.get(runKey(list.id, hotelToday()));
      if (!run) return;
      const filled = run.items.filter(
        (item) =>
          !items.some((entry) => entry.id === item.id) &&
          (run.entries.get(item.id)?.state ?? 'open') !== 'open',
      );
      Object.assign(run, { name, items: [...items, ...filled] });
    },
    async setArchived(_hotelId, target, archived) {
      const list = find(target.id);
      if (list.version !== target.version) throw new ModuleRequestError('VERSION_CONFLICT');
      Object.assign(list, {
        status: archived ? 'archived' : 'active',
        version: list.version + 1,
      });
    },
    async setItem(_hotelId, change) {
      const list = find(change.listId);
      if (!canFillIn(change.day, hotelToday())) throw new ModuleRequestError('DAY_CLOSED');
      if (list.status !== 'active') throw new ModuleRequestError('LIST_ARCHIVED');
      const run = startRun(list, change.day);
      const item = run.items.find((entry) => entry.id === change.itemId);
      if (!item) throw new ModuleRequestError('VERSION_CONFLICT');
      const entry = run.entries.get(item.id) ?? untouched;
      const note = change.note.trim();
      if (entry.state !== change.state || entry.note !== note) {
        if (entry.version !== change.version) throw new ModuleRequestError('VERSION_CONFLICT');
        const open = change.state === 'open';
        run.entries.set(item.id, {
          state: change.state,
          note,
          version: entry.version + 1,
          byName: open ? '' : 'Demo Admin',
          mine: !open,
          at: open ? null : new Date().toISOString(),
          ...unsolved,
        });
      }
      return view(item, run, list);
    },
    async solveProblem(_hotelId, change) {
      const list = find(change.listId);
      const run = runs.get(runKey(list.id, change.day));
      const item = run?.items.find((entry) => entry.id === change.itemId);
      const entry = run?.entries.get(change.itemId);
      if (!item || entry?.state !== 'issue') throw new ModuleRequestError('VERSION_CONFLICT');
      if (!!entry.solvedAt !== change.solved) {
        if (entry.version !== change.version) throw new ModuleRequestError('VERSION_CONFLICT');
        run!.entries.set(item.id, {
          ...entry,
          version: entry.version + 1,
          ...(change.solved
            ? { solvedBy: 'Demo Admin', solvedAt: new Date().toISOString() }
            : unsolved),
        });
      }
      return view(item, run, list);
    },
  };
}
