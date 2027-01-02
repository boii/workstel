import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ModuleRequestError } from '../../core/module-rpc';
import { createDemoChecklistApi, demoHotelId } from './demo-api';
import { createLiveChecklistApi, parseDay, parseHistory, parseItem } from './live-api';
import type { CheckAction, DayItem } from './types';
import {
  addDays,
  canFillIn,
  hotelToday,
  parseItems,
  progress,
  tickStays,
  toggled,
  validateList,
} from './validation';

const hotel = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const listId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const itemId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const department = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const item = {
  id: itemId,
  text: 'Sweep the lobby',
  listed: true,
  state: 'done',
  note: '',
  version: 1,
  by_name: 'Siti',
  mine: false,
  at: '2027-01-02T00:10:00Z',
  solved_by_name: '',
  solved_at: null,
  checked_by_name: 'Budi',
  checked_at: '2027-01-02T00:30:00Z',
  checked_by_me: true,
  redo_by_name: '',
  redo_at: null,
  redo_note: '',
};
const event = { id: 7, action: 'redo', note: 'Once more', by_name: 'Budi', at: item.at };
const problem = {
  id: itemId,
  list_id: listId,
  list_name: 'Morning',
  department_id: department,
  department_name: 'Housekeeping',
  day: '2027-01-01',
  text: 'Sweep the lobby',
  note: 'The broom is broken',
  version: 2,
  by_name: 'Siti',
  at: '2027-01-01T00:10:00Z',
};
const row = {
  id: listId,
  hotel_id: hotel,
  department_id: department,
  department_name: 'Housekeeping',
  name: 'Morning',
  status: 'active',
  version: 2,
  started: true,
  items: [item],
};
const meta = {
  today: '2027-01-02',
  day: '2027-01-02',
  archived: 0,
  problems: [problem],
  problem_count: 3,
};
const fails = (code: string) => (error: unknown) =>
  error instanceof ModuleRequestError && error.code === code;

test('the hotel day follows Jakarta, and only today and yesterday can be filled in', () => {
  assert.equal(hotelToday(new Date('2027-01-01T16:59:00Z')), '2027-01-01');
  assert.equal(hotelToday(new Date('2027-01-01T17:00:00Z')), '2027-01-02');
  assert.equal(addDays('2027-01-01', -1), '2026-12-31');
  assert.equal(addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(canFillIn('2027-01-02', '2027-01-02'), true);
  assert.equal(canFillIn('2027-01-01', '2027-01-02'), true);
  assert.equal(canFillIn('2026-12-31', '2027-01-02'), false);
  assert.equal(canFillIn('2027-01-03', '2027-01-02'), false);
});

test('a pasted list becomes one item per line', () => {
  assert.deepEqual(
    parseItems('1. Sweep\r\n\r\n  - Mop\n• Dust\n☐ Bins\t\n2 towels per room\n10) Lights'),
    ['Sweep', 'Mop', 'Dust', 'Bins', '2 towels per room', 'Lights'].map((text) => ({ text })),
  );
  assert.deepEqual(parseItems(' \n\n'), []);
});

test('an unchanged line keeps its item, also after moving, and a changed one is new', () => {
  const current = [
    { id: 'a', text: 'Sweep' },
    { id: 'b', text: 'Mop' },
    { id: 'c', text: 'Mop' },
  ];
  assert.deepEqual(parseItems('Mop\nSweep\nMop\nMop', current), [
    { id: 'b', text: 'Mop' },
    { id: 'a', text: 'Sweep' },
    { id: 'c', text: 'Mop' },
    { text: 'Mop' },
  ]);
  assert.deepEqual(parseItems('Sweep well', current), [{ text: 'Sweep well' }]);
});

test('a list needs a name and items within the limits', () => {
  const input = { name: 'Morning', departmentId: department, items: [{ text: 'Sweep' }] };
  assert.deepEqual(validateList(input), {});
  assert.deepEqual(validateList({ name: ' ', departmentId: '', items: [] }), {
    name: 'required',
    departmentId: 'required',
    items: 'required',
  });
  assert.equal(validateList({ ...input, name: 'x'.repeat(101) }).name, 'tooLong');
  assert.equal(validateList({ ...input, items: [{ text: 'x'.repeat(201) }] }).items, 'itemTooLong');
  const many = Array.from({ length: 101 }, () => ({ text: 'x' }));
  assert.equal(validateList({ ...input, items: many }).items, 'tooManyItems');
});

test('one tap ticks or unticks, and a note is never lost', () => {
  assert.deepEqual(toggled({ state: 'open', note: '' }), { state: 'done', note: '' });
  assert.deepEqual(toggled({ state: 'done', note: '' }), { state: 'open', note: '' });
  const solved = toggled({ state: 'issue', note: 'Light is off' });
  assert.deepEqual(solved, { state: 'done', note: 'Light is off' });
  assert.deepEqual(toggled(solved), { state: 'open', note: '' }, 'the server has the note');
});

test('work of a colleague and checked work stay ticked', () => {
  const at = '2027-01-02T00:10:00Z';
  assert.equal(tickStays({ state: 'done', mine: false, checkedAt: null }), true);
  assert.equal(tickStays({ state: 'done', mine: true, checkedAt: at }), true);
  assert.equal(tickStays({ state: 'done', mine: true, checkedAt: null }), false);
  assert.equal(tickStays({ state: 'issue', mine: false, checkedAt: null }), false);
  assert.equal(tickStays({ state: 'open', mine: false, checkedAt: null }), false);
});

test('a solved problem no longer counts as a problem, and not as a done task', () => {
  const at = '2027-01-02T00:10:00Z';
  const plain = { solvedAt: null, checkedAt: null, redoAt: null };
  assert.deepEqual(
    progress([
      { ...plain, state: 'done' },
      { ...plain, state: 'done', checkedAt: at },
      { ...plain, state: 'issue' },
      { ...plain, state: 'issue', solvedAt: at },
      { ...plain, state: 'open' },
      { ...plain, state: 'open', redoAt: at },
    ]),
    { total: 6, done: 2, checked: 1, redo: 1, issues: 1 },
  );
});

test('answers of another shape or hotel are refused', () => {
  const day = parseDay([row], meta, hotel);
  assert.equal(day.lists[0].items[0].byName, 'Siti');
  assert.equal(day.archivedCount, 0);
  assert.equal(day.problemCount, 3);
  assert.equal(day.problems[0].listName, 'Morning');
  for (const wrong of [
    { ...row, hotel_id: listId },
    { ...row, id: 'x' },
    { ...row, status: 'deleted' },
    { ...row, items: null },
    { ...row, started: 'yes' },
    null,
  ])
    assert.throws(() => parseDay([wrong], meta, hotel), fails('INVALID_RESPONSE'));
  for (const wrong of [
    undefined,
    { ...meta, today: 'today' },
    { ...meta, archived: -1 },
    { ...meta, problems: undefined },
    { ...meta, problem_count: null },
    { ...meta, problems: [null] },
    { ...meta, problems: [{ ...problem, list_id: 'x' }] },
    { ...meta, problems: [{ ...problem, day: 'yesterday' }] },
    { ...meta, problems: [{ ...problem, at: null }] },
    { ...meta, problems: [{ ...problem, note: null }] },
  ])
    assert.throws(() => parseDay([row], wrong, hotel), fails('INVALID_RESPONSE'));
  assert.throws(() => parseDay({}, meta, hotel), fails('INVALID_RESPONSE'));
  for (const wrong of [
    null,
    { ...item, state: 'maybe' },
    { ...item, version: 1.5 },
    { ...item, at: 'yesterday' },
    { ...item, by_name: null },
    { ...item, mine: undefined },
    { ...item, solved_by_name: undefined },
    { ...item, solved_at: 'today' },
    { ...item, checked_by_name: undefined },
    { ...item, checked_at: 'today' },
    { ...item, checked_by_me: null },
    { ...item, redo_by_name: undefined },
    { ...item, redo_at: 'today' },
    { ...item, redo_note: null },
  ])
    assert.throws(() => parseItem(wrong), fails('INVALID_RESPONSE'));
  for (const wrong of [
    {},
    [null],
    [{ ...event, id: 'x' }],
    [{ ...event, action: 'deleted' }],
    [{ ...event, note: null }],
    [{ ...event, by_name: null }],
    [{ ...event, at: 'today' }],
  ])
    assert.throws(() => parseHistory(wrong), fails('INVALID_RESPONSE'));
});

test('the live service sends the scope and the version of what was on the screen', async () => {
  const calls: [string, Record<string, unknown>][] = [];
  const answers: Record<string, unknown> = {
    checklist_get_day: [row],
    checklist_set_item: item,
    checklist_solve_problem: item,
    checklist_check_item: item,
    checklist_item_history: [event],
  };
  const api = createLiveChecklistApi((async (name: string, args: Record<string, unknown>) => {
    calls.push([name, args]);
    return { data: answers[name] ?? {}, meta };
  }) as never);
  const { lists } = await api.getDay({ hotelId: hotel, day: null, includeArchived: false });
  await api.saveList(hotel, { departmentId: department, name: ' Night ', items: [{ text: 'x' }] });
  await api.setArchived(hotel, lists[0], true);
  await api.setItem(hotel, {
    listId,
    day: '2027-01-02',
    itemId,
    state: 'issue',
    note: ' Light is off ',
    version: 3,
  });
  await api.solveProblem(hotel, {
    listId,
    day: '2027-01-01',
    itemId,
    solved: true,
    version: 4,
  });
  const place = { listId, day: '2027-01-02', itemId };
  const redo = { ...place, action: 'redo' as const, note: ' Once more ', version: 5 };
  assert.equal((await api.checkItem(hotel, redo)).checkedBy, 'Budi');
  assert.deepEqual(await api.itemHistory(hotel, place), [
    { id: 7, action: 'redo', note: 'Once more', byName: 'Budi', at: item.at },
  ]);
  assert.deepEqual(calls.splice(-2), [
    [
      'checklist_check_item',
      {
        p_hotel_id: hotel,
        p_list_id: listId,
        p_day: '2027-01-02',
        p_item_id: itemId,
        p_action: 'redo',
        p_note: 'Once more',
        p_expected_version: 5,
      },
    ],
    [
      'checklist_item_history',
      { p_hotel_id: hotel, p_list_id: listId, p_day: '2027-01-02', p_item_id: itemId },
    ],
  ]);
  assert.deepEqual(calls, [
    [
      'checklist_get_day',
      { p_hotel_id: hotel, p_department_id: null, p_day: null, p_include_archived: false },
    ],
    [
      'checklist_save_list',
      {
        p_hotel_id: hotel,
        p_department_id: department,
        p_input: { name: 'Night', items: [{ text: 'x' }] },
        p_list_id: null,
        p_expected_version: null,
        p_action: 'save',
      },
    ],
    [
      'checklist_save_list',
      {
        p_hotel_id: hotel,
        p_department_id: department,
        p_input: null,
        p_list_id: listId,
        p_expected_version: 2,
        p_action: 'archive',
      },
    ],
    [
      'checklist_set_item',
      {
        p_hotel_id: hotel,
        p_list_id: listId,
        p_day: '2027-01-02',
        p_item_id: itemId,
        p_state: 'issue',
        p_note: 'Light is off',
        p_expected_version: 3,
      },
    ],
    [
      'checklist_solve_problem',
      {
        p_hotel_id: hotel,
        p_list_id: listId,
        p_day: '2027-01-01',
        p_item_id: itemId,
        p_solved: true,
        p_expected_version: 4,
      },
    ],
  ]);
});

test('the demo follows the rules of the server', async () => {
  const api = createDemoChecklistApi();
  const at = (day: string | null, includeArchived = false) =>
    api.getDay({ hotelId: demoHotelId, day, includeArchived });
  const { today, lists } = await at(null);
  const [morning] = lists;
  const set = (target: DayItem, state: DayItem['state'], note = '', day = today) =>
    api.setItem(demoHotelId, {
      listId: morning.id,
      day,
      itemId: target.id,
      state,
      note,
      version: target.version,
    });

  const open = morning.items.find((entry) => entry.state === 'open')!;
  const done = await set(open, 'done');
  assert.deepEqual([done.byName, done.mine], ['Demo Admin', true]);
  await assert.rejects(set(open, 'issue', 'Late'), fails('VERSION_CONFLICT'));
  assert.equal((await set(open, 'done')).version, done.version, 'repeating changes nothing');
  assert.equal((await set(done, 'open')).byName, '');
  await assert.rejects(set(open, 'done', '', addDays(today, -2)), fails('DAY_CLOSED'));

  // Leaves only the first item, which Siti already did, and one new item.
  const [first] = morning.items;
  await api.saveList(
    demoHotelId,
    { ...morning, items: [{ id: first.id, text: first.text }, { text: 'New task' }] },
    morning,
  );
  const changed = (await at(null)).lists[0];
  assert.deepEqual(
    changed.items.map(({ listed, state }) => [listed, state]),
    [
      [true, 'done'],
      [true, 'open'],
      [false, 'done'],
      [false, 'done'],
      [false, 'issue'],
    ],
  );
  assert.equal((await at(addDays(today, -1))).lists[0].items.length, 6, 'yesterday stays');

  await api.setArchived(demoHotelId, changed, true);
  assert.equal((await at(null)).lists.length, 2);
  assert.equal((await at(null, true)).lists.length, 3);
  assert.equal((await at(null)).archivedCount, 1);
  await assert.rejects(set(first, 'open'), fails('LIST_ARCHIVED'));
});

test('in the demo an open problem of an earlier day stays until somebody solves it', async () => {
  const api = createDemoChecklistApi();
  const at = (day: string | null) =>
    api.getDay({ hotelId: demoHotelId, day, includeArchived: false });
  const { today, problems, problemCount } = await at(null);
  assert.equal(problemCount, 1);
  const [open] = problems;
  assert.equal(open.day, addDays(today, -1));
  assert.equal((await at(open.day)).problems.length, 0, 'only today lists them');

  const mark = (version: number, solved: boolean) =>
    api.solveProblem(demoHotelId, {
      listId: open.listId,
      day: open.day,
      itemId: open.id,
      solved,
      version,
    });
  await assert.rejects(mark(open.version + 1, true), fails('VERSION_CONFLICT'));
  const solved = await mark(open.version, true);
  assert.deepEqual(
    [solved.state, solved.byName, solved.solvedBy],
    ['issue', open.byName, 'Demo Admin'],
  );
  assert.equal((await mark(open.version, true)).version, solved.version, 'repeating is safe');
  assert.equal((await at(null)).problemCount, 0);

  await mark(solved.version, false);
  assert.equal((await at(null)).problemCount, 1);
});

test('in the demo a tick stays, and a colleague checks it or asks for it again', async () => {
  const api = createDemoChecklistApi();
  const { today, lists } = await api.getDay({
    hotelId: demoHotelId,
    day: null,
    includeArchived: false,
  });
  const [{ id, items }] = lists;
  const place = (target: DayItem) => ({ listId: id, day: today, itemId: target.id });
  const set = (target: DayItem, state: DayItem['state'], note = '') =>
    api.setItem(demoHotelId, { ...place(target), state, note, version: target.version });
  const check = (target: DayItem, action: CheckAction, note = '') =>
    api.checkItem(demoHotelId, { ...place(target), action, note, version: target.version });
  const actions = async (target: DayItem) =>
    (await api.itemHistory(demoHotelId, place(target))).map((entry) => entry.action);

  const [byBudi, bySiti, , untouched, again] = items;
  assert.deepEqual([byBudi.checkedBy, again.redoBy, again.state], ['Budi', 'Budi', 'open']);
  await assert.rejects(set(bySiti, 'open'), fails('ITEM_LOCKED'));
  await assert.rejects(check(byBudi, 'unchecked'), fails('ITEM_LOCKED'));
  await assert.rejects(check(untouched, 'checked'), fails('VERSION_CONFLICT'));

  const checked = await check(bySiti, 'checked');
  assert.deepEqual(
    [checked.byName, checked.at, checked.checkedBy, checked.checkedByMe],
    ['Siti', bySiti.at, 'Demo Admin', true],
  );
  assert.equal((await check(bySiti, 'checked')).version, checked.version, 'repeating is safe');
  const unchecked = await check(checked, 'unchecked');
  assert.equal(unchecked.checkedAt, null);
  const redo = await check(unchecked, 'redo', ' Once more ');
  assert.deepEqual([redo.state, redo.byName, redo.redoNote], ['open', '', 'Once more']);

  const mine = await set(redo, 'done');
  assert.deepEqual([mine.mine, mine.redoAt], [true, null]);
  await assert.rejects(check(mine, 'checked'), fails('ITEM_LOCKED'));
  assert.equal((await set(mine, 'open')).redoNote, 'Once more');
  assert.deepEqual(await actions(bySiti), [
    'undone',
    'done',
    'redo',
    'unchecked',
    'checked',
    'done',
  ]);

  // A problem cannot remove a tick: without the problem the tick is back.
  const problem = await set(byBudi, 'issue', 'Wet floor');
  assert.equal(problem.checkedAt, null);
  const back = await set(problem, 'open');
  assert.deepEqual([back.state, back.byName, back.at], ['done', 'Siti', byBudi.at]);
  assert.deepEqual(await actions(untouched), []);
});
