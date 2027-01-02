import { ModuleRequestError } from '../../core/module-rpc';
import type { ChecklistApi } from './api';
import type { DayItem, DayList, HistoryEntry, ItemPlace, ListInput, OpenProblem } from './types';
import { addDays, canFillIn, hotelToday } from './validation';

export const demoHotelId = 'demo-hotel';
export const demoDepartments = [{ id: 'housekeeping', name: 'Housekeeping' }];

type Item = Pick<DayItem, 'id' | 'text'>;
interface Entry extends Omit<DayItem, 'id' | 'text' | 'listed'> {
  /** The tick, which stays behind a problem that is reported later. */
  tick: Pick<DayItem, 'byName' | 'mine' | 'at'> | null;
}
interface StoredList extends Pick<DayList, 'id' | 'departmentId' | 'name' | 'status' | 'version'> {
  items: Item[];
  since: string;
}
interface Run {
  name: string;
  items: Item[];
  entries: Map<string, Entry>;
  history: Map<string, HistoryEntry[]>;
}
const nobody = { byName: '', mine: false, at: null };
const unsolved = { solvedBy: '', solvedAt: null };
const unchecked = { checkedBy: '', checkedAt: null, checkedByMe: false };
const noRedo = { redoBy: '', redoAt: null, redoNote: '' };
const untouched: Entry = {
  state: 'open',
  note: '',
  version: 0,
  tick: null,
  ...nobody,
  ...unsolved,
  ...unchecked,
  ...noRedo,
};
const me = () => ({ byName: 'Demo Admin', mine: true, at: new Date().toISOString() });

/** In-memory demo data that mirrors the server rules; it resets on reload. */
export function createDemoChecklistApi(): ChecklistApi {
  const start = hotelToday();
  const lists: StoredList[] = [];
  const runs = new Map<string, Run>();
  const runKey = (listId: string, day: string) => listId + ' ' + day;
  const startRun = (list: StoredList, day: string) => {
    const key = runKey(list.id, day);
    if (!runs.has(key))
      runs.set(key, {
        name: list.name,
        items: [...list.items],
        entries: new Map(),
        history: new Map(),
      });
    return runs.get(key)!;
  };
  const find = (id: string) => {
    const list = lists.find((entry) => entry.id === id);
    if (!list) throw new ModuleRequestError('ACCESS_DENIED');
    return list;
  };
  const view = (item: Item, run: Run | undefined, list: StoredList): DayItem => {
    const entry = run?.entries.get(item.id) ?? untouched;
    return {
      ...item,
      ...entry,
      ...(entry.state === 'open' ? {} : noRedo),
      listed: list.items.some((current) => current.id === item.id),
    };
  };
  let events = 0;
  const record = (
    run: Run,
    itemId: string,
    entry: Entry,
    event: Omit<HistoryEntry, 'id' | 'byName' | 'at'> & Partial<HistoryEntry>,
  ) => {
    const { byName, at } = me();
    run.entries.set(itemId, entry);
    run.history.set(itemId, [
      { id: ++events, byName, at, ...event },
      ...(run.history.get(itemId) ?? []),
    ]);
  };
  /** The item that a save is about; only today and yesterday can be filled in. */
  const target = ({ listId, day, itemId }: ItemPlace) => {
    const list = find(listId);
    if (!canFillIn(day, hotelToday())) throw new ModuleRequestError('DAY_CLOSED');
    if (list.status !== 'active') throw new ModuleRequestError('LIST_ARCHIVED');
    const run = startRun(list, day);
    const item = run.items.find((entry) => entry.id === itemId);
    if (!item) throw new ModuleRequestError('VERSION_CONFLICT');
    return { list, run, item, entry: run.entries.get(itemId) ?? untouched };
  };

  // For each day, from today backwards: who did which item at what time, its problem if any, and
  // what a colleague said about it.
  type Said = { by: string; time: string; again?: string };
  type Filled = { item: number; by: string; time: string; problem?: string; said?: Said };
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
      const moment = (time: string) => new Date(day + 'T' + time + ':00+07:00').toISOString();
      for (const { item, by, time, problem, said } of filled) {
        const run = startRun(list, day);
        const { id } = list.items[item];
        const who = { byName: by, mine: false, at: moment(time) };
        const note = problem ?? '';
        const entry: Entry = {
          ...untouched,
          ...who,
          state: problem ? 'issue' : 'done',
          note,
          version: 1,
          tick: problem ? null : who,
        };
        record(run, id, entry, { action: problem ? 'issue' : 'done', note, ...who });
        if (!said) continue;
        const colleague = { byName: said.by, at: moment(said.time) };
        if (said.again)
          record(
            run,
            id,
            {
              ...untouched,
              version: 2,
              redoBy: said.by,
              redoAt: colleague.at,
              redoNote: said.again,
            },
            { action: 'redo', note: said.again, ...colleague },
          );
        else
          record(
            run,
            id,
            { ...entry, version: 2, checkedBy: said.by, checkedAt: colleague.at },
            { action: 'checked', note: '', ...colleague },
          );
      }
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
        { item: 0, by: 'Siti', time: '07:10', said: { by: 'Budi', time: '07:35' } },
        { item: 1, by: 'Siti', time: '07:25' },
        { item: 2, by: 'Budi', time: '07:40' },
        {
          item: 4,
          by: 'Siti',
          time: '07:45',
          said: { by: 'Budi', time: '07:50', again: 'The bin near room 210 is still full' },
        },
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
      const { list, run, item, entry } = target(change);
      const note = change.note.trim();
      const { state } = change;
      if (entry.state !== state || (state === 'issue' && entry.note !== note)) {
        if (entry.version !== change.version) throw new ModuleRequestError('VERSION_CONFLICT');
        const clear = { ...entry, ...unsolved, ...unchecked, version: entry.version + 1 };
        if (state === 'open' && entry.state === 'done') {
          if (!entry.mine || entry.checkedAt) throw new ModuleRequestError('ITEM_LOCKED');
          const back: Entry = entry.note
            ? { ...clear, ...me(), state: 'issue', tick: null }
            : { ...clear, ...nobody, state: 'open', tick: null };
          record(run, item.id, back, { action: 'undone', note: '' });
        } else if (state === 'open') {
          const back: Entry = {
            ...clear,
            ...(entry.tick ?? nobody),
            state: entry.tick ? 'done' : 'open',
            note: '',
          };
          record(run, item.id, back, { action: 'issue_removed', note: '' });
        } else {
          const who = me();
          const tick = state === 'done' ? who : entry.tick;
          record(
            run,
            item.id,
            { ...clear, ...who, state, note, tick },
            { action: state, note: state === 'issue' ? note : '' },
          );
        }
      }
      return view(item, run, list);
    },
    async checkItem(_hotelId, change) {
      const { list, run, item, entry } = target(change);
      const { action } = change;
      if (entry.state !== 'done') throw new ModuleRequestError('VERSION_CONFLICT');
      if (action === 'redo' || !entry.checkedAt === (action === 'checked')) {
        if (entry.version !== change.version) throw new ModuleRequestError('VERSION_CONFLICT');
        if (action === 'unchecked' ? !entry.checkedByMe : entry.mine)
          throw new ModuleRequestError('ITEM_LOCKED');
        const { byName, at } = me();
        const note = change.note.trim();
        const version = entry.version + 1;
        const next: Entry =
          action === 'redo'
            ? { ...untouched, version, redoBy: byName, redoAt: at, redoNote: note }
            : action === 'checked'
              ? { ...entry, version, checkedBy: byName, checkedAt: at, checkedByMe: true }
              : { ...entry, version, ...unchecked };
        record(run, item.id, next, { action, note });
      }
      return view(item, run, list);
    },
    async itemHistory(_hotelId, { listId, day, itemId }) {
      return [...(runs.get(runKey(find(listId).id, day))?.history.get(itemId) ?? [])];
    },
    async solveProblem(_hotelId, change) {
      const list = find(change.listId);
      const run = runs.get(runKey(list.id, change.day));
      const item = run?.items.find((entry) => entry.id === change.itemId);
      const entry = run?.entries.get(change.itemId);
      if (!run || !item || entry?.state !== 'issue')
        throw new ModuleRequestError('VERSION_CONFLICT');
      if (!!entry.solvedAt !== change.solved) {
        if (entry.version !== change.version) throw new ModuleRequestError('VERSION_CONFLICT');
        const { byName, at } = me();
        const solved = change.solved ? { solvedBy: byName, solvedAt: at } : unsolved;
        record(
          run,
          item.id,
          { ...entry, ...solved, version: entry.version + 1 },
          { action: change.solved ? 'solved' : 'reopened', note: '' },
        );
      }
      return view(item, run, list);
    },
  };
}
