import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile, readdir } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

type RpcResult = { data?: unknown; error?: string; meta?: Record<string, unknown> };
const migration = '202701020001_module_departments.sql';

test('MOD-33: a module is given only in departments that use it', async (t) => {
  const db = new PGlite();
  const developer = '11111111-1111-4111-8111-111111111111',
    colleague = '22222222-2222-4222-8222-222222222222';
  const hotel = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const departments: Record<string, string> = {
    'front-office': 'aaaaaaaa-1111-4111-8111-111111111111',
    engineering: 'aaaaaaaa-2222-4222-8222-222222222222',
    housekeeping: 'aaaaaaaa-3333-4333-8333-333333333333',
    sales: 'aaaaaaaa-4444-4444-8444-444444444444',
    accounting: 'aaaaaaaa-5555-4555-8555-555555555555',
  };
  const list = {
    'ac-care': ['engineering'],
    'room-turnaround': ['housekeeping'],
    'sales-crm': ['sales'],
    vehicle: ['front-office', 'engineering'],
  };
  const as = async (user: string, secondsAgo = 0) => {
    await db.exec('reset role');
    await db.query(
      "select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",
      [
        user,
        JSON.stringify({
          amr: [{ method: 'password', timestamp: Math.floor(Date.now() / 1000) - secondsAgo }],
        }),
      ],
    );
    await db.exec('set role authenticated');
  };
  const setLevel = async (code: string, moduleId: string, level: string, user = colleague) =>
    (
      await db.query<{ r: RpcResult }>(
        'select public.workstel_admin_set_module_level($1,$2,$3,$4) as r',
        [user, departments[code], moduleId, level],
      )
    ).rows[0].r.error ?? 'done';
  const directory = async () =>
    (await db.query<{ r: RpcResult }>('select public.workstel_admin_list_users() as r')).rows[0].r;
  /** What the colleague has, read as the database owner. */
  const grants = async () => {
    await db.exec('reset role');
    return (
      await db.query<{ grant: string }>(
        `select d.code||' '||m.module_id||' '||case when m.can_manage then 'manage' when m.can_write then 'write' else 'read' end as grant
         from workstel_private.module_access m join public.workstel_departments d on d.id=m.department_id
         where m.user_id=$1 and m.enabled and m.can_read order by 1`,
        [colleague],
      )
    ).rows.map((row) => row.grant);
  };
  const functions = async () => {
    await db.exec('reset role');
    return (
      await db.query(
        `select p.oid::regprocedure::text as name,pg_get_functiondef(p.oid) as body,p.proowner::text as owner,p.proacl::text as rights
         from pg_proc p where p.pronamespace='public'::regnamespace
          and p.proname in ('workstel_admin_list_users','workstel_admin_set_module_level') order by 1`,
      )
    ).rows as { name: string; body: string; owner: string; rights: string }[];
  };
  const check = async () => {
    await db.exec('reset role');
    const results = await db.exec(await readFile('infra/check-module-departments.sql', 'utf8'));
    return results.flatMap((result) => result.rows) as {
      kind: string;
      hotel: string;
      module: string;
      department: string;
      total: number;
    }[];
  };
  try {
    await db.exec(
      `create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key,email text unique,raw_app_meta_data jsonb not null default '{}',raw_user_meta_data jsonb not null default '{}',created_at timestamptz default now(),last_sign_in_at timestamptz,banned_until timestamptz);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to anon,authenticated;`,
    );
    const files = (await readdir('supabase/migrations')).sort();
    const apply = (file: string) =>
      readFile('supabase/migrations/' + file, 'utf8').then((sql) => db.exec(sql));
    for (const file of files.slice(0, files.indexOf(migration))) await apply(file);
    await db.query(
      "insert into auth.users(id,email) values ($1,'dev@example.com'),($2,'colleague@example.com')",
      [developer, colleague],
    );
    await db.query("insert into public.workstel_hotels values ($1,'Hotel')", [hotel]);
    for (const [code, id] of Object.entries(departments)) {
      await db.query(
        'insert into public.workstel_departments(id,hotel_id,code,name) values ($1,$2,$3,$3)',
        [id, hotel, code],
      );
      await db.query(
        'insert into workstel_private.staff_access(user_id,hotel_id,department_id,can_read) values ($1,$2,$3,true)',
        [colleague, hotel, id],
      );
    }
    await db.query('insert into workstel_private.platform_admins(user_id) values ($1)', [
      developer,
    ]);

    await t.test('the check before release finds nothing in a clean hotel', async () => {
      assert.deepEqual(await check(), []);
    });
    // Access and a record from before the list existed, outside it.
    await as(developer);
    assert.equal(await setLevel('front-office', 'room-turnaround', 'read'), 'done');
    assert.equal(await setLevel('accounting', 'sales-crm', 'write'), 'done');
    assert.equal(await setLevel('housekeeping', 'room-turnaround', 'manage'), 'done');
    await db.exec('reset role');
    await db.query(
      "insert into public.vehicle_units(hotel_id,department_id,name,plate_number,created_by,updated_by) values ($1,$2,'Van','B 1 TST',$3,$3)",
      [hotel, departments.sales, developer],
    );
    await t.test(
      'the check before release counts access and records outside the list',
      async () => {
        const row = (kind: string, module: string, department: string) => ({
          kind,
          hotel: 'Hotel',
          module,
          department,
          total: 1,
        });
        assert.deepEqual(await check(), [
          row('access', 'room-turnaround', 'front-office'),
          row('access', 'sales-crm', 'accounting'),
          row('records', 'vehicle', 'sales'),
        ]);
        await db.query("insert into public.workstel_hotels values ($1,'Small hotel')", [developer]);
        const missing = (await check()).filter((found) => found.kind === 'missing department');
        assert.deepEqual(
          missing.map((found) => found.module + ' ' + found.department),
          [
            'ac-care engineering',
            'room-turnaround housekeeping',
            'sales-crm sales',
            'vehicle engineering',
            'vehicle front-office',
          ],
        );
        await db.query('delete from public.workstel_hotels where id=$1', [developer]);
      },
    );

    const before = await functions();
    const grantsBefore = await grants();
    await apply(migration);
    const after = await functions();
    await t.test('the migration keeps owner, rights and existing access', async () => {
      const rights = (rows: typeof before) =>
        rows.map(({ name, owner, rights }) => [name, owner, rights]);
      assert.equal(before.length, 2);
      assert.deepEqual(rights(after), rights(before));
      assert.deepEqual(await grants(), grantsBefore);
      assert.match(after[1].body, /signed_in_recently/);
    });

    await t.test('the directory carries the list and everything it had before', async () => {
      await as(developer);
      const { data, meta } = await directory();
      assert.deepEqual(meta?.moduleDepartments, list);
      assert.equal((data as unknown[]).length, 2);
      assert.equal((meta?.departments as unknown[]).length, 5);
      assert.deepEqual(meta?.modules, [
        'ac-care',
        'bin-card',
        'casual-attendance',
        'documents',
        'room-turnaround',
        'sales-crm',
        'vehicle',
      ]);
    });

    await t.test('every department gets exactly the modules it uses', async () => {
      await db.exec('reset role');
      await db.exec('begin;delete from workstel_private.module_access');
      await as(developer);
      for (const moduleId of Object.keys(list).concat('bin-card', 'documents', 'casual-attendance'))
        for (const code of Object.keys(departments)) {
          const used = (list as Record<string, string[]>)[moduleId]?.includes(code) ?? true;
          for (const level of ['read', 'write', 'manage'])
            assert.equal(
              await setLevel(code, moduleId, level),
              used ? 'done' : 'MODULE_NOT_IN_DEPARTMENT',
              [code, moduleId, level].join(' '),
            );
          assert.equal(await setLevel(code, moduleId, 'none'), 'done');
        }
      assert.deepEqual(await grants(), []);
      await db.exec('rollback');
    });

    await t.test('earlier access can change and end, but is not given again', async () => {
      await as(developer);
      assert.equal(await setLevel('front-office', 'room-turnaround', 'write'), 'done');
      assert.ok((await grants()).includes('front-office room-turnaround write'));
      await as(developer);
      // It opens nothing else: not for someone else, in another department or for another module.
      for (const [code, moduleId, user] of [
        ['front-office', 'room-turnaround', developer],
        ['engineering', 'room-turnaround', colleague],
        ['front-office', 'ac-care', colleague],
      ])
        assert.equal(
          await setLevel(code, moduleId, 'read', user),
          'MODULE_NOT_IN_DEPARTMENT',
          [code, moduleId].join(' '),
        );
      assert.equal(await setLevel('front-office', 'room-turnaround', 'none'), 'done');
      assert.equal(
        await setLevel('front-office', 'room-turnaround', 'read'),
        'MODULE_NOT_IN_DEPARTMENT',
      );
      assert.deepEqual(await grants(), [
        'accounting sales-crm write',
        'housekeeping room-turnaround manage',
      ]);
      // A grant that was turned off is not access any more, so it is not a way back in.
      await db.exec(
        "update workstel_private.module_access set enabled=false where module_id='sales-crm'",
      );
      await as(developer);
      assert.equal(await setLevel('accounting', 'sales-crm', 'write'), 'MODULE_NOT_IN_DEPARTMENT');
      await db.exec(
        "reset role;update workstel_private.module_access set enabled=true where module_id='sales-crm'",
      );
    });

    await t.test('the earlier checks still come first', async () => {
      await as(colleague);
      assert.equal(await setLevel('accounting', 'vehicle', 'read'), 'ACCESS_DENIED');
      assert.equal((await directory()).error, 'ACCESS_DENIED');
      await as(developer, 3600);
      assert.equal(await setLevel('accounting', 'vehicle', 'read'), 'REAUTH_REQUIRED');
      await as(developer);
      assert.equal(await setLevel('accounting', 'vehicle', 'owner'), 'INVALID_INPUT');
      assert.equal(await setLevel('accounting', 'unknown', 'read'), 'NOT_FOUND');
    });

    await t.test('the operator script follows the list', async () => {
      await db.exec('reset role');
      const source = await readFile('infra/grant-module-access.sql', 'utf8');
      const grant = (department: string, module: string, write: string) =>
        db.exec(
          Object.entries({
            email: 'colleague@example.com',
            department,
            module,
            can_write: write,
            can_manage: 'false',
          }).reduce((sql, [name, value]) => sql.replaceAll(`:'${name}'`, `'${value}'`), source),
        );
      const start = await grants();
      await grant('accounting', 'vehicle', 'true');
      assert.deepEqual(await grants(), start);
      await grant('accounting', 'sales-crm', 'false');
      await grant('accounting', 'bin-card', 'true');
      await grant('engineering', 'ac-care', 'true');
      assert.deepEqual(await grants(), [
        'accounting bin-card write',
        'accounting sales-crm read',
        'engineering ac-care write',
        'housekeeping room-turnaround manage',
      ]);
    });

    await t.test('an empty list is refused, so a module cannot be closed by accident', async () => {
      await assert.rejects(
        db.exec("update workstel_private.installed_modules set department_codes='{}'"),
        /check constraint/,
      );
    });

    await t.test('the rollback restores both functions and can be undone', async () => {
      const kept = await grants();
      await db.exec(await readFile('infra/rollback-module-departments.sql', 'utf8'));
      assert.deepEqual(await functions(), before);
      assert.deepEqual(await grants(), kept);
      const ledger = async () =>
        (
          await db.query(
            "select 1 from workstel_private.schema_migrations where version='202701020001'",
          )
        ).rows.length;
      assert.equal(await ledger(), 0);
      await as(developer);
      assert.equal((await directory()).meta?.moduleDepartments, undefined);
      assert.equal(await setLevel('accounting', 'vehicle', 'read'), 'done');
      assert.equal(await setLevel('accounting', 'vehicle', 'none'), 'done');
      await db.exec('reset role');
      await apply(migration);
      assert.deepEqual(await functions(), after);
      assert.equal(await ledger(), 1);
    });
  } finally {
    await db.close();
  }
});
