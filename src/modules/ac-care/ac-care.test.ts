import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ModuleRequestError } from '../../core/module-rpc';
import { createLiveAcCareApi, parseHistory, parseUnits } from './live-api';
import type { ServiceInput } from './types';
import {
  attentionUnits,
  canQuickFinish,
  canTake,
  checkQuickFinish,
  defaultIntervals,
  dueTasks,
  earlyService,
  groupByArea,
  parseNumber,
  parseUnitLines,
  previewReasons,
  quickFilterInput,
  suggestedService,
  validateService,
  validateUnit,
} from './validation';

const hotel = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const unitId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const row = {
  id: unitId,
  hotel_id: hotel,
  department_id: 'd',
  department_name: 'Engineering',
  code: '512-A',
  location: 'Room 512',
  area: 'Floor 5',
  unit_type: 'split',
  brand: 'Daikin',
  capacity: '1.5 PK',
  refrigerant: 'r32',
  rated_current: 5.5,
  installed_on: '2022-03-01',
  warranty_until: null,
  filter_days: 21,
  routine_days: 90,
  major_days: 0,
  annual_days: 365,
  condition: 'normal',
  archived: false,
  version: 1,
  area_mine: true,
  complaints_60d: 0,
  refills_90d: 0,
  last_service: null,
  schedule: [
    { type: 'filter', interval_days: 21, last_done_at: null, due_on: '2026-11-20', work: null },
    {
      type: 'routine',
      interval_days: 90,
      last_done_at: '2026-10-01T02:00:00Z',
      due_on: '2026-12-30',
      work: {
        state: 'claimed',
        user_email: 'tech@example.com',
        mine: false,
        note: '',
        at: '2026-11-25T01:00:00Z',
        expires_at: '2026-11-25T09:00:00Z',
        assigned: true,
      },
    },
  ],
};
const unitInput = {
  code: '512-a',
  location: 'Room 512',
  area: '',
  unitType: 'split' as const,
  brand: '',
  capacity: '',
  refrigerant: 'r32' as const,
  ratedCurrent: null,
  installedOn: '',
  warrantyUntil: '',
  intervals: { ...defaultIntervals },
};
const service = (extra: Partial<ServiceInput> = {}): ServiceInput => ({
  serviceType: 'routine',
  items: { filter: 'ok', evaporator: 'ok', drain: 'ok', noise: 'ok' },
  returnTemp: 25,
  supplyTemp: 15,
  pressurePsi: null,
  currentAmp: null,
  refrigerantAdded: false,
  notes: '',
  ...extra,
});

test('unit validation and import parsing mirror the server rules', () => {
  assert.deepEqual(validateUnit(unitInput), {});
  assert.deepEqual(
    validateUnit({
      ...unitInput,
      code: '#1',
      location: ' ',
      intervals: { ...defaultIntervals, filter: 800 },
    }),
    { code: 'invalidCode', location: 'required', filter: 'invalidInterval' },
  );
  const parsed = parseUnitLines(
    '512-a\tRoom 512\tFloor 5\tcassette\tDaikin\t2 PK\tR-410A\n\nX; Lobby\n#; bad\n9, Hall, , window',
  );
  assert.deepEqual(parsed.invalid, [4, 5]);
  assert.equal(parsed.rows[0].code, '512-A');
  assert.equal(parsed.rows[0].unitType, 'cassette');
  assert.equal(parsed.rows[0].refrigerant, 'r410a');
  assert.equal(parsed.rows[1].refrigerant, 'r32');
  assert.equal(parseNumber('12,5'), 12.5);
  assert.equal(parseNumber(''), null);
  assert.equal(parseNumber('abc'), undefined);
});

test('import keeps a decimal comma in the capacity', () => {
  const capacity = (line: string) => {
    const { rows, invalid } = parseUnitLines(line);
    assert.deepEqual(invalid, [], line);
    return [rows[0].brand, rows[0].capacity, rows[0].refrigerant];
  };
  const expected = ['Daikin', '1,5 PK', 'r410a'];
  assert.deepEqual(capacity('512-A, Kamar 512, Lantai 5, split, Daikin, 1,5 PK, R410A'), expected);
  assert.deepEqual(capacity('512-A,Kamar 512,Lantai 5,split,Daikin,1,5pk,R410A')[1], '1,5pk');
  assert.deepEqual(capacity('512-A,Kamar 512,Lantai 5,split,Daikin,"1,5 PK",R410A'), expected);
  assert.deepEqual(capacity('512-A;Kamar 512;Lantai 5;split;Daikin;1,5 PK;R410A'), expected);
  assert.deepEqual(capacity('512-A\tKamar 512\tLantai 5\tsplit\tDaikin\t1,5 PK\tR410A'), expected);
  assert.deepEqual(capacity('512-A,Kamar 512,Lantai 5,split,Daikin,2 PK,R410A')[1], '2 PK');
  // Commas between numbers in other columns still separate them.
  const [numbers] = parseUnitLines('101,102,5,split').rows;
  assert.deepEqual([numbers.code, numbers.location, numbers.area], ['101', '102', '5']);
  // A comma inside a cell pasted from a spreadsheet stays in that cell.
  assert.equal(parseUnitLines('A1\tLobby, left\tGround').rows[0].location, 'Lobby, left');
});

test('units with a problem are listed first, broken ones on top', () => {
  const [unit] = parseUnits([row], hotel);
  const make = (code: string, extra: Partial<typeof unit>) => ({
    ...unit,
    id: code,
    code,
    ...extra,
  });
  assert.deepEqual(
    attentionUnits([
      make('1', {}),
      make('10', { condition: 'attention' }),
      make('2', { condition: 'attention' }),
      make('3', { condition: 'attention', complaints60d: 2 }),
      make('4', { condition: 'broken' }),
      make('5', { condition: 'broken', archived: true }),
    ]).map((u) => u.code),
    ['4', '3', '2', '10'],
  );
});

test('tasks are grouped per area in natural order, units without an area last', () => {
  const [unit] = parseUnits([row], hotel);
  const make = (code: string, area: string, dueOn: string) => ({
    ...unit,
    id: code,
    code,
    area,
    schedule: [{ ...unit.schedule[0], dueOn }],
  });
  const tasks = dueTasks(
    [
      make('1', '', '2026-11-01'),
      make('2', 'Floor 10', '2026-11-02'),
      make('3', 'Floor 2', '2026-11-20'),
      make('4', 'Floor 2', '2026-11-10'),
    ],
    '2026-11-25',
  );
  assert.deepEqual(
    groupByArea(tasks).map((group) => [group.area, group.tasks.map((t) => t.unit.code)]),
    [
      ['Floor 2', ['4', '3']],
      ['Floor 10', ['2']],
      ['', ['1']],
    ],
  );
});

test('only a due filter cleaning on a normal unit can be finished without the form', () => {
  const [unit] = parseUnits([row], hotel);
  const [task] = dueTasks([unit], '2026-11-25');
  assert.equal(task.entry.type, 'filter');
  assert.equal(canQuickFinish(task), true);
  assert.equal(canQuickFinish({ ...task, bucket: 'upcoming' }), false);
  assert.equal(canQuickFinish({ ...task, entry: unit.schedule[1] }), false);
  // A normal service would clear the open complaint.
  for (const condition of ['attention', 'broken'] as const)
    assert.equal(canQuickFinish({ ...task, unit: { ...unit, condition } }), false);
  assert.deepEqual(validateService(quickFilterInput(), unit), {});
});

test('a quick finish is checked against the newly loaded unit', () => {
  const [unit] = parseUnits([row], hotel);
  const today = '2026-11-25';
  const check = (fresh: typeof unit, retry = false) =>
    checkQuickFinish([fresh], unit.id, today, retry);
  const [filter, routine] = unit.schedule;
  assert.equal(check(unit), 'ok');
  // A complaint or a fault that came in while the dialog was open, also before a retry.
  for (const condition of ['attention', 'broken'] as const) {
    assert.equal(check({ ...unit, condition }), 'problem');
    // The first try may have been saved before its reply was lost, so "not saved" could be wrong.
    assert.equal(check({ ...unit, condition }, true), 'unsure');
  }
  assert.equal(check({ ...unit, archived: true }), 'changed');
  assert.equal(checkQuickFinish([], unit.id, today, false), 'changed');
  const taken = { ...unit, schedule: [{ ...filter, work: routine.work }, routine] };
  assert.equal(check(taken), 'changed');
  assert.equal(check(taken, true), 'unsure');
  const mine = { ...filter, work: { ...routine.work!, mine: true } };
  assert.equal(check({ ...unit, schedule: [mine, routine] }), 'ok');
  // Done by someone else: stop. After a lost reply it may be this record, so the retry is sent.
  const done = { ...unit, schedule: [{ ...filter, dueOn: '2026-12-16' }, routine] };
  assert.equal(check(done), 'changed');
  assert.equal(check(done, true), 'ok');
});

test('a new record starts with a service that nobody else has taken', () => {
  const [unit] = parseUnits([row], hotel);
  const [filter, routine] = unit.schedule;
  assert.equal(suggestedService(unit, '2026-11-25'), 'filter');
  const free = { ...routine, work: null };
  const taken = { ...filter, work: routine.work };
  assert.equal(suggestedService({ ...unit, schedule: [taken, free] }, '2026-11-25'), 'routine');
  assert.equal(suggestedService({ ...unit, schedule: [taken, routine] }, '2026-11-25'), 'filter');
  assert.equal(suggestedService({ ...unit, schedule: [] }, '2026-11-25'), 'filter');
});

test('service validation asks for readings and notes before the server does', () => {
  const unit = { refrigerant: 'r22' as const, ratedCurrent: 5 };
  assert.deepEqual(validateService(service(), unit), {});
  assert.equal(
    validateService(service({ returnTemp: null, supplyTemp: null }), unit).temperatures,
    'readingsRequired',
  );
  assert.equal(validateService(service({ items: { filter: 'ok' } }), unit).items, 'required');
  assert.deepEqual(
    previewReasons(unit, service({ supplyTemp: 20, pressurePsi: 120, currentAmp: 6 })),
    ['temperature-drop', 'pressure', 'current'],
  );
  assert.equal(validateService(service({ supplyTemp: 20 }), unit).notes, 'notesRequired');
  const major = validateService(service({ serviceType: 'major' }), unit);
  assert.equal(major.pressurePsi, 'readingsRequired');
  assert.equal(major.items, 'required');
});

test('due tasks keep the larger service and sort the most urgent first', () => {
  const [unit] = parseUnits([row], hotel);
  assert.deepEqual(
    dueTasks([unit], '2026-11-25').map((task) => [task.entry.type, task.bucket, task.daysLeft]),
    [['filter', 'overdue', -5]],
  );
  const sameDay = { ...unit, schedule: unit.schedule.map((e) => ({ ...e, dueOn: '2026-11-27' })) };
  assert.deepEqual(
    dueTasks([sameDay], '2026-11-25').map((task) => task.entry.type),
    ['routine'],
  );
});

test('a task can be taken only when overdue or due within 7 days', () => {
  const [unit] = parseUnits([row], hotel);
  // Filter cleaning recorded today comes back due in 21 days: listed, but not yet takeable.
  const justDone = {
    ...unit,
    schedule: [{ ...unit.schedule[0], lastDoneAt: '2026-11-25T03:00:00Z', dueOn: '2026-12-16' }],
  };
  const [task] = dueTasks([justDone], '2026-11-25');
  assert.equal(task.bucket, 'upcoming');
  assert.equal(canTake(task), false);
  assert.equal(canTake({ bucket: 'week' }), true);
  assert.equal(canTake({ bucket: 'overdue' }), true);
});

test('recording a service that is not due yet needs a reason', () => {
  const [unit] = parseUnits([row], hotel);
  // Routine is due 2026-12-30 (35 days ahead); filter is overdue.
  assert.equal(earlyService(unit, 'routine', '2026-11-25')?.dueOn, '2026-12-30');
  assert.equal(earlyService(unit, 'filter', '2026-11-25'), null);
  assert.equal(earlyService(unit, 'routine', '2026-12-23'), null);
  assert.equal(earlyService(unit, 'major', '2026-11-25'), null);
  const r22 = { refrigerant: 'r22' as const, ratedCurrent: 5 };
  assert.equal(validateService(service(), r22, true).notes, 'earlyNotesRequired');
  assert.deepEqual(validateService(service({ notes: 'Guest complaint' }), r22, true), {});
  assert.deepEqual(validateService(service(), r22, false), {});
});

test('unit and history responses are validated before display', () => {
  const [unit] = parseUnits([row], hotel);
  assert.equal(unit.schedule[1].work?.assigned, true);
  assert.equal(unit.intervals.major, 0);
  assert.throws(() => parseUnits([{ ...row, hotel_id: 'other' }], hotel), ModuleRequestError);
  assert.throws(() => parseUnits([{ ...row, condition: 'gone' }], hotel), ModuleRequestError);
  assert.throws(
    () => parseUnits([{ ...row, schedule: [{ ...row.schedule[0], due_on: 'soon' }] }], hotel),
    ModuleRequestError,
  );
  const page = parseHistory(
    [
      {
        kind: 'service',
        id: unitId,
        at: '2026-11-25T01:00:00Z',
        by_email: 'tech@example.com',
        service_type: 'filter',
        items: { filter: 'ok' },
        return_temp: null,
        supply_temp: null,
        pressure_psi: null,
        current_amp: null,
        refrigerant_added: false,
        result: 'normal',
        reasons: [],
        notes: '',
      },
    ],
    { nextCursor: { at: '2026-11-25T01:00:00Z', id: unitId } },
  );
  assert.equal(page.nextCursor?.id, unitId);
  assert.throws(
    () => parseHistory([{ kind: 'service', id: unitId, at: 'x', by_email: '' }], {}),
    ModuleRequestError,
  );
  assert.throws(() => parseHistory([], { nextCursor: 'bad' }), ModuleRequestError);
});

test('live API sends canonical unit input', async () => {
  const calls: [string, Record<string, unknown>][] = [];
  const api = createLiveAcCareApi(async (name, args) => {
    calls.push([name, args]);
    return { data: { id: unitId, version: 1 } };
  });
  await api.saveUnit(hotel, 'd', { ...unitInput, location: ' Room 512 ' });
  assert.equal(calls[0][0], 'ac_care_unit_save');
  assert.deepEqual(calls[0][1].p_input, {
    code: '512-A',
    location: 'Room 512',
    area: '',
    unitType: 'split',
    brand: '',
    capacity: '',
    refrigerant: 'r32',
    ratedCurrent: null,
    installedOn: '',
    warrantyUntil: '',
    filterDays: 21,
    routineDays: 90,
    majorDays: 180,
    annualDays: 365,
  });
  await assert.rejects(
    api.listUnits(hotel, null, false),
    (error: unknown) => error instanceof ModuleRequestError && error.code === 'INVALID_RESPONSE',
  );
});
