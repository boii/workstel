import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile, readdir } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

type Row = Record<string, unknown>;
type RpcResult = { data?: Row & Row[]; error?: string; meta?: Row };

const hotel = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  housekeeping = 'aaaaaaaa-1111-4111-8111-111111111111',
  frontOffice = 'aaaaaaaa-2222-4222-8222-222222222222',
  supervisor = '11111111-1111-4111-8111-111111111111',
  staffA = '22222222-2222-4222-8222-222222222222',
  staffB = '33333333-3333-4333-8333-333333333333',
  viewer = '44444444-4444-4444-8444-444444444444',
  outsider = '55555555-5555-4555-8555-555555555555',
  unknown = '99999999-9999-4999-8999-999999999999';

async function setup() {
  const db = new PGlite();
  await db.exec(
    `create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key,email text unique,raw_app_meta_data jsonb not null default '{}',raw_user_meta_data jsonb not null default '{}');create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to anon,authenticated;`,
  );
  for (const file of (await readdir('supabase/migrations')).sort())
    await db.exec(await readFile('supabase/migrations/' + file, 'utf8'));
  for (const [index, user] of [supervisor, staffA, staffB, viewer, outsider].entries())
    await db.query('insert into auth.users(id,email) values ($1,$2)', [
      user,
      'user' + index + '@example.com',
    ]);
  await db.query("insert into public.workstel_hotels values ($1,'Hotel')", [hotel]);
  for (const [id, code, name] of [
    [housekeeping, 'housekeeping', 'Housekeeping'],
    [frontOffice, 'front-office', 'Front Office'],
  ])
    await db.query(
      'insert into public.workstel_departments(id,hotel_id,code,name) values ($1,$2,$3,$4)',
      [id, hotel, code, name],
    );
  const grant = async (user: string, dept: string, write: boolean, manage: boolean) => {
    await db.query(
      'insert into workstel_private.staff_access(user_id,hotel_id,department_id,can_read) values ($1,$2,$3,true) on conflict do nothing',
      [user, hotel, dept],
    );
    await db.query(
      "insert into workstel_private.module_access(user_id,hotel_id,department_id,module_id,can_read,can_write,can_manage) values ($1,$2,$3,'checklist',true,$4,$5)",
      [user, hotel, dept, write, manage],
    );
  };
  await grant(supervisor, housekeeping, true, true);
  await grant(staffA, housekeeping, true, false);
  await grant(staffB, housekeeping, true, false);
  await grant(viewer, housekeeping, false, false);
  await grant(outsider, frontOffice, true, true);

  const as = async (user: string) => {
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [user]);
    await db.exec('set role authenticated');
  };
  // Reads or changes the tables directly, past the functions.
  const direct = async <T = Row>(sql: string, args: unknown[] = []) => {
    await db.exec('reset role');
    return (await db.query<T>(sql, args)).rows;
  };
  const rpc = async (name: string, args: unknown[]) =>
    (
      await db.query<{ r: RpcResult }>(
        'select public.' + name + '(' + args.map((_, i) => '$' + (i + 1)).join(',') + ') as r',
        args,
      )
    ).rows[0].r;
  const day = async (date: string | null = null, archived = false) =>
    rpc('checklist_get_day', [hotel, null, date, archived]);
  const save = (input: unknown, id: string | null = null, version: number | null = null) =>
    rpc('checklist_save_list', [hotel, housekeeping, input, id, version, 'save']);
  const act = (action: string, id: string, version: number) =>
    rpc('checklist_save_list', [hotel, housekeeping, null, id, version, action]);
  const set = (
    list: string,
    date: string,
    item: unknown,
    state: string,
    note: string | null,
    version: number,
  ) => rpc('checklist_set_item', [hotel, list, date, item, state, note, version]);
  const solve = (
    list: string,
    date: string | null,
    item: unknown,
    solved: boolean | null,
    version: number | null,
  ) => rpc('checklist_solve_problem', [hotel, list, date, item, solved, version]);
  const check = (
    list: string,
    date: string | null,
    item: unknown,
    action: string | null,
    note: string | null,
    version: number | null,
  ) => rpc('checklist_check_item', [hotel, list, date, item, action, note, version]);
  // Oldest first, as "action by: note".
  const history = async (list: string, date: string, item: unknown) =>
    (await rpc('checklist_item_history', [hotel, list, date, item]))
      .data!.map((row) => row.action + ' ' + row.by_name + (row.note ? ': ' + row.note : ''))
      .reverse();
  const dates = (
    await direct<{ today: string; yesterday: string; older: string; tomorrow: string }>(
      `select d::text as today,(d-1)::text as yesterday,(d-2)::text as older,(d+1)::text as tomorrow from workstel_private.checklist_today() d`,
    )
  )[0];
  return { db, as, direct, rpc, day, save, act, set, solve, check, history, ...dates };
}

test('Daily Checklist lists are kept by supervisors and read by their department', async (t) => {
  const { db, as, day, save, act, rpc, direct } = await setup();
  try {
    let id = '';
    await t.test('only a supervisor of the department adds a list', async () => {
      const input = {
        name: ' Public area ',
        items: [{ text: ' Lobby floor ' }, { text: 'Lifts' }],
      };
      for (const user of [staffA, viewer, outsider]) {
        await as(user);
        assert.equal((await save(input)).error, 'ACCESS_DENIED');
      }
      await as(supervisor);
      const saved = await save(input);
      assert.equal(saved.data!.version, 1);
      id = String(saved.data!.id);
      const [list] = (await day()).data!;
      assert.equal(list.name, 'Public area');
      assert.equal(list.department_name, 'Housekeeping');
      assert.equal(list.started, false);
      assert.deepEqual(
        (list.items as Row[]).map((item) => [item.text, item.state, item.version, item.listed]),
        [
          ['Lobby floor', 'open', 0, true],
          ['Lifts', 'open', 0, true],
        ],
      );
    });

    await t.test('the department reads it, another department does not', async () => {
      await as(viewer);
      assert.equal((await day()).data!.length, 1);
      await as(outsider);
      assert.equal((await day()).data!.length, 0);
      assert.equal(
        (await rpc('checklist_get_day', [hotel, housekeeping, null, false])).error,
        'ACCESS_DENIED',
      );
      assert.equal(
        (await rpc('checklist_get_day', [unknown, null, null, false])).error,
        'ACCESS_DENIED',
      );
    });

    await t.test('wrong input is refused and changes nothing', async () => {
      await as(supervisor);
      const [list] = (await day()).data!;
      const own = (list.items as Row[])[0];
      const wrong: unknown[] = [
        null,
        [],
        {},
        { name: '', items: [{ text: 'a' }] },
        { name: 'a'.repeat(101), items: [{ text: 'a' }] },
        { name: 'a\nb', items: [{ text: 'a' }] },
        { name: 5, items: [{ text: 'a' }] },
        { name: 'a', items: [] },
        { name: 'a', items: {} },
        { name: 'a', items: ['a'] },
        { name: 'a', items: [{ text: ' ' }] },
        { name: 'a', items: [{ text: 'a'.repeat(201) }] },
        { name: 'a', items: [{ text: 'a\tb' }] },
        { name: 'a', items: [{ text: 'a', state: 'done' }] },
        { name: 'a', items: [{ text: 'a', id: unknown }] },
        { name: 'a', items: [{ text: 'a', id: null }] },
        // Other work under the id of an item that may already be ticked.
        { name: 'a', items: [{ text: 'Lobby', id: own.id }] },
        {
          name: 'a',
          items: [
            { text: own.text, id: own.id },
            { text: own.text, id: own.id },
          ],
        },
        { name: 'a', items: Array.from({ length: 101 }, () => ({ text: 'a' })) },
        { name: 'a', items: [{ text: 'a' }], hotel_id: unknown },
      ];
      for (const input of wrong)
        assert.equal((await save(input, id, 1)).error, 'INVALID_INPUT', JSON.stringify(input));
      assert.equal((await act('delete', id, 1)).error, 'INVALID_INPUT');
      assert.equal(
        (await rpc('checklist_save_list', [hotel, housekeeping, null, null, null, 'archive']))
          .error,
        'INVALID_INPUT',
      );
      assert.equal(
        (await save({ name: 'a', items: [{ text: 'a' }] }, id, 9)).error,
        'VERSION_CONFLICT',
      );
      assert.equal(
        (await save({ name: 'a', items: [{ text: 'a' }] }, unknown, 1)).error,
        'ACCESS_DENIED',
      );
      assert.equal((await day()).data![0].version, 1);
    });

    await t.test('an item keeps its id while it stays in the list', async () => {
      const before = (await day()).data![0].items as Row[];
      const saved = await save(
        {
          name: 'Public area',
          items: [{ text: 'Toilets' }, { id: before[0].id, text: ' Lobby floor ' }],
        },
        id,
        1,
      );
      assert.equal(saved.data!.version, 2);
      const after = (await day()).data![0].items as Row[];
      assert.deepEqual(
        after.map((item) => item.text),
        ['Toilets', 'Lobby floor'],
      );
      assert.equal(after[1].id, before[0].id);
    });

    await t.test('archived lists leave the day and can come back', async () => {
      assert.equal((await act('archive', id, 2)).data!.version, 3);
      const hidden = await day();
      assert.equal(hidden.data!.length, 0);
      assert.equal(hidden.meta!.archived, 1);
      assert.equal((await day(null, true)).data![0].status, 'archived');
      assert.equal((await act('restore', id, 3)).data!.version, 4);
      assert.equal((await day()).data!.length, 1);
    });

    await t.test('a department has at most 50 active lists', async () => {
      await direct(
        `insert into public.checklist_lists(hotel_id,department_id,name,items,created_by,updated_by)
         select hotel_id,department_id,'List '||n,items,created_by,updated_by from public.checklist_lists, generate_series(1,49) n`,
      );
      await as(supervisor);
      assert.equal((await day()).data!.length, 50);
      assert.equal((await save({ name: 'One more', items: [{ text: 'a' }] })).error, 'LIST_LIMIT');
      assert.ok((await act('archive', id, 4)).data);
      assert.ok((await save({ name: 'One more', items: [{ text: 'a' }] })).data);
      assert.equal((await act('restore', id, 5)).error, 'LIST_LIMIT');
    });
  } finally {
    await db.close();
  }
});

test('Daily Checklist days record who did what and never change afterwards', async (t) => {
  const { db, as, day, save, act, set, direct, rpc, today, yesterday, older, tomorrow } =
    await setup();
  try {
    await as(supervisor);
    const id = String(
      (
        await save({
          name: 'Morning',
          items: [{ text: 'Lobby' }, { text: 'Toilets' }, { text: 'Lifts' }],
        })
      ).data!.id,
    );
    const items = async (date: string | null = null) =>
      ((await day(date)).data!.find((row) => row.id === id)?.items ?? []) as Row[];
    const [lobby, toilets, lifts] = (await items()).map((item) => String(item.id));

    await t.test('staff tick; viewers and other departments cannot', async () => {
      for (const user of [viewer, outsider]) {
        await as(user);
        assert.equal((await set(id, today, lobby, 'done', '', 0)).error, 'ACCESS_DENIED');
      }
      assert.equal((await direct('select 1 from public.checklist_runs')).length, 0);
      await as(staffA);
      const ticked = (await set(id, today, lobby, 'done', null, 0)).data!;
      assert.equal(ticked.state, 'done');
      assert.equal(ticked.version, 1);
      assert.deepEqual([ticked.by_name, ticked.mine], ['user1', true]);
      assert.ok(ticked.at);
      assert.equal((await day()).data![0].started, true);
      assert.equal((await set(unknown, today, lobby, 'done', '', 0)).error, 'ACCESS_DENIED');
    });

    await t.test('a colleague ticking the same item keeps the first name', async () => {
      await as(staffB);
      const same = (await set(id, today, lobby, 'done', '', 0)).data!;
      assert.equal(same.by_name, 'user1');
      assert.equal(same.version, 1);
      // Each person sees only their own ticks as theirs, also with the same name.
      assert.equal(same.mine, false);
      assert.deepEqual(
        (await items()).map((item) => item.mine),
        [false, false, false],
      );
      await as(staffA);
      assert.deepEqual(
        (await items()).map((item) => item.mine),
        [true, false, false],
      );
      await as(staffB);
      assert.equal((await set(id, today, lobby, 'open', '', 0)).error, 'VERSION_CONFLICT');
    });

    await t.test('a problem may have a note, and a tick can be taken back', async () => {
      assert.equal((await set(id, today, toilets, 'issue', '', 0)).data!.state, 'issue');
      const noted = (await set(id, today, toilets, 'issue', ' Tap leaks ', 1)).data!;
      assert.equal(noted.note, 'Tap leaks');
      assert.equal((await set(id, today, toilets, 'done', 'Tap leaks', 2)).data!.note, 'Tap leaks');
      await as(staffA);
      const open = (await set(id, today, lobby, 'open', '', 1)).data!;
      assert.deepEqual(
        [open.state, open.by_name, open.mine, open.at, open.version],
        ['open', '', false, null, 2],
      );
      await set(id, today, lobby, 'done', '', 2);
    });

    await t.test('wrong input is refused', async () => {
      for (const args of [
        [today, lobby, 'finished', '', 3],
        [today, lobby, null, '', 3],
        [today, lobby, 'open', 'note', 3],
        [today, lobby, 'issue', 'a'.repeat(501), 3],
        [today, null, 'done', '', 3],
        [null, lobby, 'done', '', 3],
        [today, lobby, 'done', '', null],
      ])
        assert.equal(
          (await rpc('checklist_set_item', [hotel, id, ...args])).error,
          'INVALID_INPUT',
          JSON.stringify(args),
        );
      assert.equal((await set(id, today, unknown, 'done', '', 0)).error, 'VERSION_CONFLICT');
      assert.equal((await day(tomorrow)).error, 'INVALID_INPUT');
      assert.equal((await set(id, tomorrow, lobby, 'done', '', 0)).error, 'DAY_CLOSED');
    });

    await t.test('a changed list changes today but keeps what was done', async () => {
      await as(supervisor);
      // Lobby (done) and Lifts (not filled in) leave the list.
      const saved = await save(
        { name: 'Morning round', items: [{ text: 'Garden' }, { id: toilets, text: 'Toilets' }] },
        id,
        1,
      );
      assert.ok(saved.data);
      const list = (await day()).data![0];
      assert.equal(list.name, 'Morning round');
      assert.deepEqual(
        (list.items as Row[]).map((item) => [item.text, item.state, item.listed]),
        [
          ['Garden', 'open', true],
          ['Toilets', 'done', true],
          ['Lobby', 'done', false],
        ],
      );
      await as(staffA);
      assert.equal((await set(id, today, lifts, 'done', '', 0)).error, 'VERSION_CONFLICT');
    });

    await t.test('yesterday can still be filled in, older days cannot', async () => {
      await as(staffA);
      // The list did not exist yesterday.
      assert.equal((await items(yesterday)).length, 0);
      await direct("update public.checklist_lists set created_at=created_at - interval '5 days'");
      await as(staffA);
      const late = await items(yesterday);
      assert.deepEqual(
        late.map((item) => item.text),
        ['Garden', 'Toilets'],
      );
      // An item that is no longer in the list is refused and does not start the day.
      assert.equal((await set(id, yesterday, lifts, 'done', '', 0)).error, 'VERSION_CONFLICT');
      assert.equal((await day(yesterday)).data![0].started, false);
      assert.equal((await set(id, yesterday, late[0].id, 'done', '', 0)).data!.state, 'done');
      assert.equal((await set(id, older, late[0].id, 'done', '', 0)).error, 'DAY_CLOSED');
      const empty = (await day(older)).data![0];
      assert.equal(empty.started, false);
      assert.deepEqual(empty.items, []);
      assert.equal((await items(today))[0].state, 'open');
    });

    await t.test('later changes of the list leave earlier days alone', async () => {
      const before = (await day(yesterday)).data;
      await as(supervisor);
      assert.ok((await save({ name: 'Evening', items: [{ text: 'Pool' }] }, id, 2)).data);
      const after = (await day(yesterday)).data!;
      assert.equal(after[0].name, 'Morning round');
      assert.deepEqual(
        (after[0].items as Row[]).map((item) => [item.text, item.state]),
        (before![0].items as Row[]).map((item) => [item.text, item.state]),
      );
      assert.ok((await act('archive', id, 3)).data);
      assert.equal((await day(yesterday)).data!.length, 1);
      assert.equal((await day(older)).data!.length, 0);
      await as(staffA);
      assert.equal((await set(id, yesterday, toilets, 'done', '', 0)).error, 'LIST_ARCHIVED');
    });

    await t.test('the audit log names every outcome without the notes', async () => {
      const rows = await direct<{ action: string; outcome: string }>(
        "select distinct action,outcome from workstel_private.audit_events where action like 'checklist.%' order by 1,2",
      );
      assert.deepEqual(
        rows.map((row) => row.action + ' ' + row.outcome),
        [
          'checklist.day.read success',
          'checklist.item.done success',
          'checklist.item.issue success',
          'checklist.item.open success',
          'checklist.item.write denied',
          'checklist.list.archive success',
          'checklist.list.save success',
        ],
      );
    });
  } finally {
    await db.close();
  }
});

test('a problem stays open until somebody marks it as solved', async (t) => {
  const { db, as, day, save, act, set, solve, direct, rpc, today, yesterday, older } =
    await setup();
  try {
    await as(supervisor);
    const id = String(
      (await save({ name: 'Morning', items: [{ text: 'Lobby' }, { text: 'Lifts' }] })).data!.id,
    );
    await direct("update public.checklist_lists set created_at=created_at - interval '9 days'");
    await as(staffA);
    const [lobby, lifts] = ((await day()).data![0].items as Row[]).map((item) => String(item.id));
    const problems = async () => (await day()).meta!.problems as Row[];
    const item = async (date: string, which: string) =>
      ((await day(date)).data!.find((row) => row.id === id)!.items as Row[]).find(
        (row) => row.id === which,
      )!;

    await t.test('today shows the problems of earlier days, and not its own', async () => {
      await set(id, yesterday, lobby, 'issue', ' Lamp is off ', 0);
      await set(id, yesterday, lifts, 'done', 'Lamp was off', 0);
      await set(id, today, lifts, 'issue', 'Mirror', 0);
      const result = await day();
      assert.equal(result.meta!.problem_count, 1);
      const [{ at, ...open }] = result.meta!.problems as Row[];
      assert.ok(at);
      assert.deepEqual(open, {
        id: lobby,
        list_id: id,
        list_name: 'Morning',
        department_id: housekeeping,
        department_name: 'Housekeeping',
        day: yesterday,
        text: 'Lobby',
        note: 'Lamp is off',
        version: 1,
        by_name: 'user1',
      });
      assert.deepEqual((await day(yesterday)).meta!.problems, []);
      // It can be older than the days that are still filled in.
      await direct('update public.checklist_runs set work_date=$1 where work_date=$2', [
        older,
        yesterday,
      ]);
      await as(viewer);
      assert.equal((await problems())[0].day, older);
      await as(outsider);
      assert.deepEqual(await problems(), []);
    });

    await t.test('staff mark it as solved; viewers and other departments cannot', async () => {
      for (const user of [viewer, outsider]) {
        await as(user);
        assert.equal((await solve(id, older, lobby, true, 1)).error, 'ACCESS_DENIED');
      }
      await as(staffB);
      assert.equal((await solve(unknown, older, lobby, true, 1)).error, 'ACCESS_DENIED');
      assert.equal((await solve(id, older, lobby, true, 9)).error, 'VERSION_CONFLICT');
      const solved = (await solve(id, older, lobby, true, 1)).data!;
      // The report stays as it was.
      assert.deepEqual(
        [solved.state, solved.note, solved.by_name, solved.solved_by_name, solved.version],
        ['issue', 'Lamp is off', 'user1', 'user2', 2],
      );
      assert.ok(solved.solved_at);
      assert.deepEqual(await problems(), []);
      assert.equal((await item(older, lobby)).solved_by_name, 'user2');
    });

    await t.test('repeating changes nothing, and it can be opened again', async () => {
      await as(staffA);
      const same = (await solve(id, older, lobby, true, 1)).data!;
      assert.deepEqual([same.solved_by_name, same.version], ['user2', 2]);
      assert.equal((await solve(id, older, lobby, false, 1)).error, 'VERSION_CONFLICT');
      const open = (await solve(id, older, lobby, false, 2)).data!;
      assert.deepEqual([open.solved_by_name, open.solved_at, open.version], ['', null, 3]);
      assert.equal((await problems()).length, 1);
    });

    await t.test('only a problem can be solved, and wrong input is refused', async () => {
      for (const args of [
        [older, lifts, true, 1],
        [older, unknown, true, 0],
        ['2020-01-01', lobby, true, 0],
      ])
        assert.equal(
          (await rpc('checklist_solve_problem', [hotel, id, ...args])).error,
          'VERSION_CONFLICT',
          JSON.stringify(args),
        );
      assert.equal((await solve(id, null, lobby, true, 3)).error, 'INVALID_INPUT');
      assert.equal((await solve(id, older, null, true, 3)).error, 'INVALID_INPUT');
      assert.equal((await solve(id, older, lobby, null, 3)).error, 'INVALID_INPUT');
      assert.equal((await solve(id, older, lobby, true, null)).error, 'INVALID_INPUT');
    });

    await t.test('reporting it again or ticking it replaces the solution', async () => {
      assert.ok((await solve(id, today, lifts, true, 1)).data!.solved_at);
      // Repeating the report keeps the solution; another note is a new report.
      assert.ok((await set(id, today, lifts, 'issue', 'Mirror', 2)).data!.solved_at);
      const again = (await set(id, today, lifts, 'issue', 'Mirror fell', 2)).data!;
      assert.deepEqual([again.solved_at, again.version], [null, 3]);
      assert.ok((await solve(id, today, lifts, true, 3)).data!.solved_at);
      assert.equal((await set(id, today, lifts, 'done', '', 4)).data!.solved_at, null);
    });

    await t.test('problems of an archived list stay, oldest first and at most 100', async () => {
      await as(supervisor);
      assert.ok((await act('archive', id, 1)).data);
      assert.equal((await problems()).length, 1);
      await direct(
        `with run as (
           insert into public.checklist_runs(list_id,hotel_id,department_id,work_date,name,items)
           select id,hotel_id,department_id,$1::date-n,name,items from public.checklist_lists, generate_series(1,100) n returning id)
         insert into public.checklist_entries(run_id,item_id,state,updated_by) select id,$2,'issue',$3 from run`,
        [older, lobby, staffA],
      );
      await as(staffA);
      const result = await day();
      const shown = result.meta!.problems as Row[];
      assert.equal(result.meta!.problem_count, 101);
      assert.equal(shown.length, 100);
      const days = shown.map((row) => String(row.day));
      assert.deepEqual(days, [...days].sort());
      assert.ok(!days.includes(older), 'the newest is left out');
      assert.ok((await solve(id, older, lobby, true, 3)).data, 'also in an archived list');
    });

    await t.test('the audit log names the outcomes', async () => {
      const rows = await direct<{ action: string; outcome: string }>(
        "select distinct action,outcome from workstel_private.audit_events where action like 'checklist.problem.%' order by 1,2",
      );
      assert.deepEqual(
        rows.map((row) => row.action + ' ' + row.outcome),
        [
          'checklist.problem.reopened success',
          'checklist.problem.solved success',
          'checklist.problem.write denied',
        ],
      );
    });
  } finally {
    await db.close();
  }
});

test('a tick stays, is checked by a colleague, and every change is in the history', async (t) => {
  const { db, as, day, save, act, set, solve, check, history, direct, rpc, today, yesterday } =
    await setup();
  try {
    await as(supervisor);
    const id = String(
      (
        await save({
          name: 'Morning',
          items: [{ text: 'Lobby' }, { text: 'Lifts' }, { text: 'Garden' }],
        })
      ).data!.id,
    );
    await direct("update public.checklist_lists set created_at=created_at - interval '9 days'");
    await as(staffA);
    const [lobby, lifts, garden] = ((await day()).data![0].items as Row[]).map((row) =>
      String(row.id),
    );
    const item = async (which: string) =>
      ((await day()).data!.find((row) => row.id === id)!.items as Row[]).find(
        (row) => row.id === which,
      )!;

    await t.test('a colleague cannot take back a tick', async () => {
      const mine = (await set(id, today, lobby, 'done', '', 0)).data!;
      for (const user of [staffB, supervisor]) {
        await as(user);
        assert.equal((await set(id, today, lobby, 'open', '', 1)).error, 'ITEM_LOCKED');
        // Ticking it too changes nothing, also with another note.
        const same = (await set(id, today, lobby, 'done', 'me too', 1)).data!;
        assert.deepEqual(
          [same.by_name, same.at, same.note, same.version],
          ['user1', mine.at, '', 1],
        );
      }
      assert.deepEqual(await history(id, today, lobby), ['done user1']);
    });

    await t.test('the person who did the work cannot check it', async () => {
      await as(staffA);
      assert.equal((await check(id, today, lobby, 'checked', '', 1)).error, 'ITEM_LOCKED');
      assert.equal((await check(id, today, lobby, 'redo', '', 1)).error, 'ITEM_LOCKED');
      for (const user of [viewer, outsider]) {
        await as(user);
        assert.equal((await check(id, today, lobby, 'checked', '', 1)).error, 'ACCESS_DENIED');
      }
    });

    await t.test('the first check stays, and the tick keeps its name and time', async () => {
      await as(staffB);
      const before = await item(lobby);
      assert.equal((await check(id, today, lobby, 'checked', '', 0)).error, 'VERSION_CONFLICT');
      const checked = (await check(id, today, lobby, 'checked', '', 1)).data!;
      assert.deepEqual(
        [checked.state, checked.by_name, checked.at, checked.checked_by_name],
        ['done', 'user1', before.at, 'user2'],
      );
      assert.ok(checked.checked_at);
      assert.deepEqual([checked.checked_by_me, checked.mine, checked.version], [true, false, 2]);
      await as(supervisor);
      const again = (await check(id, today, lobby, 'checked', '', 1)).data!;
      assert.deepEqual(
        [again.checked_by_name, again.checked_by_me, again.version],
        ['user2', false, 2],
      );
      // Nobody else takes the check back, and the work itself is fixed now.
      assert.equal((await check(id, today, lobby, 'unchecked', '', 2)).error, 'ITEM_LOCKED');
      await as(staffA);
      assert.equal((await set(id, today, lobby, 'open', '', 2)).error, 'ITEM_LOCKED');
      await as(staffB);
      const back = (await check(id, today, lobby, 'unchecked', '', 2)).data!;
      assert.deepEqual(
        [back.state, back.by_name, back.checked_by_name, back.checked_at, back.version],
        ['done', 'user1', '', null, 3],
      );
      assert.equal((await check(id, today, lobby, 'unchecked', '', 2)).data!.version, 3);
      assert.deepEqual(await history(id, today, lobby), [
        'done user1',
        'checked user2',
        'unchecked user2',
      ]);
    });

    await t.test('work to do again is open, with who asked for it and why', async () => {
      await check(id, today, lobby, 'checked', '', 3);
      const redo = (await check(id, today, lobby, 'redo', ' Still dusty ', 4)).data!;
      assert.deepEqual(
        [redo.state, redo.by_name, redo.at, redo.checked_by_name, redo.checked_at],
        ['open', '', null, '', null],
      );
      assert.deepEqual([redo.redo_by_name, redo.redo_note], ['user2', 'Still dusty']);
      assert.ok(redo.redo_at);
      assert.equal((await check(id, today, lobby, 'redo', '', 4)).error, 'VERSION_CONFLICT');
      await as(staffA);
      const done = (await set(id, today, lobby, 'done', '', 5)).data!;
      assert.deepEqual(
        [done.by_name, done.redo_by_name, done.redo_at, done.redo_note],
        ['user1', '', null, ''],
      );
      // A tick by mistake does not lose the request.
      const open = (await set(id, today, lobby, 'open', '', 6)).data!;
      assert.deepEqual([open.state, open.redo_note], ['open', 'Still dusty']);
      await set(id, today, lobby, 'done', '', 7);
      assert.deepEqual((await history(id, today, lobby)).slice(3), [
        'checked user2',
        'redo user2: Still dusty',
        'done user1',
        'undone user1',
        'done user1',
      ]);
    });

    await t.test('a problem does not remove the tick from before it', async () => {
      const done = await item(lobby);
      await as(staffB);
      await check(id, today, lobby, 'checked', '', 8);
      const issue = (await set(id, today, lobby, 'issue', 'Lamp', 9)).data!;
      assert.deepEqual([issue.state, issue.by_name, issue.checked_by_name], ['issue', 'user2', '']);
      await solve(id, today, lobby, true, 10);
      const back = (await set(id, today, lobby, 'open', '', 11)).data!;
      assert.deepEqual(
        [back.state, back.by_name, back.at, back.note, back.solved_at, back.version],
        ['done', 'user1', done.at, '', null, 12],
      );
      // Sent twice, it does not go on to take the tick back.
      assert.equal((await set(id, today, lobby, 'open', '', 11)).error, 'VERSION_CONFLICT');
      assert.deepEqual((await history(id, today, lobby)).slice(8), [
        'checked user2',
        'issue user2: Lamp',
        'solved user2',
        'issue_removed user2',
      ]);
    });

    await t.test('a tick on a problem goes back to the problem', async () => {
      await as(staffB);
      await set(id, today, lifts, 'issue', 'Mirror', 0);
      await as(staffA);
      assert.equal((await set(id, today, lifts, 'done', 'Mirror', 1)).data!.by_name, 'user1');
      const back = (await set(id, today, lifts, 'open', '', 2)).data!;
      assert.deepEqual([back.state, back.note], ['issue', 'Mirror']);
      // That tick is gone, so removing the problem leaves the item open.
      assert.equal((await set(id, today, lifts, 'open', '', 3)).data!.state, 'open');
      assert.deepEqual(await history(id, today, lifts), [
        'issue user2: Mirror',
        'done user1',
        'undone user1',
        'issue_removed user1',
      ]);
    });

    await t.test(
      'wrong input, other states, older days and archived lists are refused',
      async () => {
        await as(staffB);
        for (const args of [
          [today, lobby, 'done', '', 12],
          [today, lobby, null, '', 12],
          [today, lobby, 'checked', 'note', 12],
          [today, lobby, 'redo', 'a'.repeat(501), 12],
          [today, null, 'checked', '', 12],
          [null, lobby, 'checked', '', 12],
          [today, lobby, 'checked', '', null],
        ])
          assert.equal(
            (await rpc('checklist_check_item', [hotel, id, ...args])).error,
            'INVALID_INPUT',
            JSON.stringify(args),
          );
        for (const which of [lifts, garden, unknown])
          assert.equal((await check(id, today, which, 'checked', '', 4)).error, 'VERSION_CONFLICT');
        assert.equal((await check(id, yesterday, lobby, 'redo', '', 0)).error, 'VERSION_CONFLICT');
        assert.equal((await check(id, '2020-01-01', lobby, 'checked', '', 1)).error, 'DAY_CLOSED');
        assert.equal((await check(unknown, today, lobby, 'checked', '', 1)).error, 'ACCESS_DENIED');
        await as(supervisor);
        await act('archive', id, 1);
        assert.equal((await check(id, today, lobby, 'checked', '', 12)).error, 'LIST_ARCHIVED');
      },
    );

    await t.test('everyone who may read the list reads its history', async () => {
      await as(viewer);
      assert.equal((await history(id, today, lobby)).length, 12);
      assert.deepEqual(await history(id, yesterday, lobby), []);
      assert.deepEqual(await history(id, today, unknown), []);
      await direct(
        `insert into public.checklist_events(run_id,item_id,action,actor)
         select id,$1,'done',$2 from public.checklist_runs, generate_series(1,150)`,
        [garden, staffA],
      );
      await as(viewer);
      assert.equal((await history(id, today, garden)).length, 100);
      const read = (...args: unknown[]) => rpc('checklist_item_history', [hotel, ...args]);
      assert.equal((await read(id, null, lobby)).error, 'INVALID_INPUT');
      assert.equal((await read(id, today, null)).error, 'INVALID_INPUT');
      assert.equal((await read(unknown, today, lobby)).error, 'ACCESS_DENIED');
      await as(outsider);
      assert.equal((await read(id, today, lobby)).error, 'ACCESS_DENIED');
      for (const sql of [
        'select 1 from public.checklist_events',
        'delete from public.checklist_events',
      ])
        await assert.rejects(db.query(sql), /permission denied/);
    });

    await t.test('the audit log names the outcomes', async () => {
      const rows = await direct<{ action: string; outcome: string }>(
        "select distinct action,outcome from workstel_private.audit_events where action ~ '^checklist.(history|item.(checked|unchecked|redo))' order by 1,2",
      );
      assert.deepEqual(
        rows.map((row) => row.action + ' ' + row.outcome),
        [
          'checklist.history.read denied',
          'checklist.history.read success',
          'checklist.item.checked success',
          'checklist.item.redo success',
          'checklist.item.unchecked success',
        ],
      );
    });
  } finally {
    await db.close();
  }
});

const functionsOf = async (db: PGlite) =>
  (
    await db.query(
      "select p.oid::regprocedure::text as name,prosrc as body from pg_proc p where proname like 'checklist\\_%' order by 1",
    )
  ).rows;

// The functions of a database that stopped before a migration.
async function functionsBefore(version: string) {
  const db = new PGlite();
  try {
    await db.exec(
      `create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key,email text unique,raw_app_meta_data jsonb not null default '{}',raw_user_meta_data jsonb not null default '{}');create function auth.uid() returns uuid language sql stable as $$select null::uuid$$;`,
    );
    for (const file of (await readdir('supabase/migrations')).sort())
      if (file < version) await db.exec(await readFile('supabase/migrations/' + file, 'utf8'));
    return await functionsOf(db);
  } finally {
    await db.close();
  }
}

test('the rollback of checks goes back, and the migration keeps what was recorded', async () => {
  const { db, as, save, day, set, solve, check, history, direct, today } = await setup();
  try {
    const rollback = await readFile('infra/rollback-checklist-checks.sql', 'utf8');
    await as(supervisor);
    const input = {
      name: 'Morning',
      items: ['Lobby', 'Lifts', 'Garden'].map((text) => ({ text })),
    };
    const id = String((await save(input)).data!.id);
    const [lobby, lifts, garden] = ((await day()).data![0].items as Row[]).map((row) => row.id);
    await as(staffA);
    await set(id, today, lobby, 'done', '', 0);
    await as(staffB);
    await set(id, today, lifts, 'issue', 'Mirror', 0);
    await check(id, today, lobby, 'checked', '', 1);
    await db.exec('reset role');
    await assert.rejects(db.exec(rollback), /checked work/);
    await db.exec('rollback');
    await direct("delete from public.checklist_events where action='checked'");
    const newest = await functionsOf(db);
    await db.exec(rollback);
    assert.deepEqual(await functionsOf(db), await functionsBefore('202701020006'));
    const columns = await direct(
      "select column_name from information_schema.columns where table_name='checklist_entries' and column_name ~ '^(done|checked|redo)'",
    );
    assert.deepEqual(columns, []);

    // Recorded with the older functions, as in the database that the migration runs on.
    await as(supervisor);
    await solve(id, today, lifts, true, 1);
    await set(id, today, garden, 'done', '', 0);
    await set(id, today, garden, 'open', '', 1);
    const before = (await day()).data![0].items as Row[];
    await db.exec('reset role');
    await db.exec(await readFile('supabase/migrations/202701020006_checklist_checks.sql', 'utf8'));
    assert.deepEqual(await functionsOf(db), newest);
    await as(supervisor);
    const after = (await day()).data![0].items as Row[];
    for (const [index, row] of before.entries())
      for (const [key, value] of Object.entries(row)) assert.deepEqual(after[index][key], value);
    assert.deepEqual(await history(id, today, lobby), ['done user1']);
    assert.deepEqual(await history(id, today, lifts), ['issue user2: Mirror', 'solved user0']);
    assert.deepEqual(await history(id, today, garden), []);
    // Earlier ticks follow the new rules.
    assert.equal((await set(id, today, lobby, 'open', '', 2)).error, 'ITEM_LOCKED');
  } finally {
    await db.close();
  }
});

test('the rollback of open problems goes back to the functions before it', async () => {
  const { db, as, save, day, set, solve, direct, yesterday } = await setup();
  const columns = () =>
    direct(
      "select column_name from information_schema.columns where table_name='checklist_entries'",
    );
  try {
    const rollback = await readFile('infra/rollback-checklist-problems.sql', 'utf8');
    await as(supervisor);
    const id = String((await save({ name: 'Morning', items: [{ text: 'Lobby' }] })).data!.id);
    await direct("update public.checklist_lists set created_at=created_at - interval '9 days'");
    await as(staffA);
    const [item] = (await day()).data![0].items as Row[];
    await set(id, yesterday, item.id, 'issue', 'Lamp', 0);
    await solve(id, yesterday, item.id, true, 1);
    await db.exec('reset role');
    // The newer migration goes first.
    await assert.rejects(db.exec(rollback), /rollback-checklist-checks/);
    await db.exec('rollback');
    const newest = await functionsOf(db);
    await db.exec(await readFile('infra/rollback-checklist-checks.sql', 'utf8'));
    await assert.rejects(db.exec(rollback), /solved/);
    await db.exec('rollback');
    await as(staffA);
    await solve(id, yesterday, item.id, false, 2);
    await db.exec('reset role');
    await db.exec(rollback);

    assert.deepEqual(await functionsOf(db), await functionsBefore('202701020004'));
    assert.ok(!(await columns()).some((row) => String(row.column_name).startsWith('solved')));
    // The report itself is still there, and the migration can be applied again.
    await as(staffA);
    assert.equal(((await day(yesterday)).data![0].items as Row[])[0].note, 'Lamp');
    await db.exec('reset role');
    for (const file of [
      '202701020004_checklist_open_problems',
      '202701020005_checklist_own_ticks',
      '202701020006_checklist_checks',
    ])
      await db.exec(await readFile('supabase/migrations/' + file + '.sql', 'utf8'));
    assert.deepEqual(await functionsOf(db), newest);
  } finally {
    await db.close();
  }
});

test('the rollback removes Daily Checklist and leaves the other modules', async () => {
  const { db, as, save, direct } = await setup();
  try {
    await as(supervisor);
    await save({ name: 'Morning', items: [{ text: 'Lobby' }] });
    await db.exec('reset role');
    const rollback = await readFile('infra/rollback-daily-checklist.sql', 'utf8');
    // The newer migration goes first.
    await assert.rejects(db.exec(rollback), /rollback-checklist-problems/);
    await db.exec('rollback');
    await db.exec(await readFile('infra/rollback-checklist-checks.sql', 'utf8'));
    await db.exec(await readFile('infra/rollback-checklist-problems.sql', 'utf8'));
    // Lists that hold work are only dropped on purpose.
    await assert.rejects(db.exec(rollback), /checklist/i);
    await db.exec('rollback');
    await direct('delete from public.checklist_lists');
    await db.exec(rollback);
    const modules = await direct<{ module_id: string }>(
      'select module_id from workstel_private.installed_modules order by 1',
    );
    assert.ok(modules.length === 7 && !modules.some((row) => row.module_id === 'checklist'));
    assert.equal(
      (
        await direct<{ n: number }>(
          "select count(*)::int as n from pg_proc where proname like 'checklist\\_%'",
        )
      )[0].n,
      0,
    );
    // The migrations can be applied again afterwards.
    for (const file of [
      '202701020003_daily_checklist',
      '202701020004_checklist_open_problems',
      '202701020005_checklist_own_ticks',
      '202701020006_checklist_checks',
    ])
      await db.exec(await readFile('supabase/migrations/' + file + '.sql', 'utf8'));
  } finally {
    await db.close();
  }
});
