import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile, readdir } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

type RpcResult = { data?: unknown; error?: string };
const migration = '202701020002_department_access.sql';
const flags = { enabled: true, canRead: true, canWrite: true, canArchive: true, canAudit: false };

test('one call saves a role and its modules: everything or nothing', async (t) => {
  const db = new PGlite();
  const developer = '11111111-1111-4111-8111-111111111111',
    colleague = '22222222-2222-4222-8222-222222222222',
    newcomer = '33333333-3333-4333-8333-333333333333',
    twin = '44444444-4444-4444-8444-444444444444';
  const hotel = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    frontOffice = 'aaaaaaaa-1111-4111-8111-111111111111';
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
  const rpc = async (name: string, args: unknown[]) =>
    (
      await db.query<{ r: RpcResult }>(
        `select public.${name}(${args.map((_, i) => '$' + (i + 1)).join(',')}) as r`,
        args,
      )
    ).rows[0].r;
  const save = async (
    user: string,
    levels: unknown,
    input: unknown = flags,
    department = frontOffice,
  ) =>
    (await rpc('workstel_admin_set_department_access', [user, department, input, levels])).error ??
    'done';
  const rows = async <T>(sql: string, values: unknown[] = []) => {
    await db.exec('reset role');
    return (await db.query<T>(sql, values)).rows;
  };
  const access = async (user: string) => ({
    membership: await rows(
      'select department_id,enabled,can_read,can_write,can_archive,can_audit from workstel_private.staff_access where user_id=$1',
      [user],
    ),
    modules: await rows(
      'select module_id,can_read,can_write,can_manage,enabled from workstel_private.module_access where user_id=$1 order by 1',
      [user],
    ),
  });
  const events = (user: string) =>
    rows<{ action: string; outcome: string }>(
      'select action,outcome from workstel_private.audit_events where resource_id=$1 order by action,outcome',
      [user],
    );
  const functionRows = () =>
    rows(
      `select pg_get_functiondef(p.oid) as body,p.proowner::regrole::text as owner,p.proacl::text as rights
       from pg_proc p where p.proname='workstel_admin_set_department_access'`,
    );
  const ledger = async () =>
    (await rows("select 1 from workstel_private.schema_migrations where version='202701020002'"))
      .length;
  try {
    await db.exec(
      `create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key,email text unique,raw_app_meta_data jsonb not null default '{}',raw_user_meta_data jsonb not null default '{}',created_at timestamptz default now(),last_sign_in_at timestamptz,banned_until timestamptz);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to anon,authenticated;`,
    );
    const files = (await readdir('supabase/migrations')).filter((f) => f.endsWith('.sql')).sort();
    for (const file of files.slice(0, files.indexOf(migration) + 1))
      await db.exec(await readFile('supabase/migrations/' + file, 'utf8'));
    await db.query(
      "insert into auth.users(id,email) values ($1,'dev@example.com'),($2,'colleague@example.com'),($3,'new@example.com'),($4,'twin@example.com')",
      [developer, colleague, newcomer, twin],
    );
    await db.query("insert into public.workstel_hotels values ($1,'Hotel')", [hotel]);
    await db.query(
      "insert into public.workstel_departments(id,hotel_id,code,name) values ($1,$2,'front-office','Front Office')",
      [frontOffice, hotel],
    );
    await db.query('insert into workstel_private.platform_admins(user_id) values ($1)', [
      developer,
    ]);

    await t.test('only signed-in users can call it', async () => {
      for (const [role, allowed] of [
        ['anon', false],
        ['authenticated', true],
      ] as const)
        assert.deepEqual(
          await rows(
            "select has_function_privilege($1,'public.workstel_admin_set_department_access(uuid,uuid,jsonb,jsonb)','execute') as ok",
            [role],
          ),
          [{ ok: allowed }],
          role,
        );
    });

    await t.test(
      'a new account gets the same rights and audit events as step by step',
      async () => {
        await as(developer);
        assert.equal(await save(newcomer, { vehicle: 'write', 'bin-card': 'write' }), 'done');
        await as(developer);
        for (const call of [
          rpc('workstel_admin_set_module_level', [twin, frontOffice, 'vehicle', 'write']),
          rpc('workstel_admin_set_module_level', [twin, frontOffice, 'bin-card', 'write']),
          rpc('workstel_admin_set_membership', [twin, frontOffice, flags]),
        ])
          assert.equal((await call).error, undefined);
        const given = await access(newcomer);
        assert.equal(given.membership.length, 1);
        assert.equal(given.modules.length, 2);
        assert.deepEqual(given, await access(twin));
        const recorded = await events(newcomer);
        assert.equal(recorded.length, 3);
        assert.deepEqual(recorded, await events(twin));
      },
    );

    await t.test('modules that are not named stay as they are', async () => {
      await as(developer);
      assert.equal(await save(newcomer, { vehicle: 'read' }), 'done');
      assert.deepEqual(
        (await access(newcomer)).modules.map((m) => {
          const { module_id, can_write } = m as { module_id: string; can_write: boolean };
          return [module_id, can_write];
        }),
        [
          ['bin-card', true],
          ['vehicle', false],
        ],
      );
      await as(developer);
      assert.equal(await save(newcomer, {}, { ...flags, enabled: false }), 'done');
      assert.equal((await access(newcomer)).modules.length, 2);
    });

    await t.test('one refused part undoes everything, audit events included', async () => {
      const before = await access(newcomer);
      const count = (await events(newcomer)).length;
      for (const [levels, input, error] of [
        [{ 'bin-card': 'read', 'sales-crm': 'read' }, flags, 'MODULE_NOT_IN_DEPARTMENT'],
        [{ 'bin-card': 'read', vehicle: 'owner' }, flags, 'INVALID_INPUT'],
        [{ 'bin-card': 'read', vehicle: null }, flags, 'INVALID_INPUT'],
        [{ 'bin-card': 'read', vehicle: { level: 'read' } }, flags, 'INVALID_INPUT'],
        [{ 'bin-card': 'read', vault: 'read' }, flags, 'NOT_FOUND'],
        [{ 'bin-card': 'read' }, { ...flags, developer: true }, 'INVALID_INPUT'],
        [{ 'bin-card': 'read' }, { enabled: true }, 'INVALID_INPUT'],
        [{ 'bin-card': 'read' }, null, 'INVALID_INPUT'],
      ] as const) {
        await as(developer);
        assert.equal(await save(newcomer, levels, input), error, JSON.stringify(levels));
        assert.deepEqual(await access(newcomer), before, JSON.stringify(levels));
      }
      for (const levels of [null, [], ['vehicle'], 'vehicle', 1]) {
        await as(developer);
        assert.equal(await save(newcomer, JSON.stringify(levels)), 'INVALID_INPUT');
      }
      assert.equal((await events(newcomer)).length, count);
    });

    await t.test('an unknown user or department is refused', async () => {
      const unknown = '99999999-9999-4999-8999-999999999999';
      await as(developer);
      for (const levels of [{}, { vehicle: 'read' }]) {
        assert.equal(await save(unknown, levels), 'NOT_FOUND');
        assert.equal(await save(newcomer, levels, flags, unknown), 'NOT_FOUND');
      }
    });

    await t.test('an old sign-in changes nothing', async () => {
      const before = await access(newcomer);
      await as(developer, 3600);
      assert.equal(await save(newcomer, { vehicle: 'manage' }), 'REAUTH_REQUIRED');
      assert.deepEqual(await access(newcomer), before);
    });

    await t.test('without the right it is refused and audited once', async () => {
      for (const seconds of [0, 3600]) {
        const before = await events(colleague);
        await as(colleague, seconds);
        assert.equal(
          await save(colleague, { vehicle: 'manage', 'bin-card': 'manage' }),
          'ACCESS_DENIED',
        );
        const after = await events(colleague);
        assert.equal(after.length, before.length + 1);
        assert.deepEqual(after.at(-1), { action: 'platform.user.membership', outcome: 'denied' });
      }
      assert.deepEqual(await access(colleague), { membership: [], modules: [] });
    });

    await t.test('the rollback keeps all access; the migration can run again', async () => {
      const [before, created] = [await access(newcomer), await functionRows()];
      assert.equal(created.length, 1);
      assert.equal(await ledger(), 1);
      await db.exec(await readFile('infra/rollback-department-access.sql', 'utf8'));
      assert.deepEqual(await functionRows(), []);
      assert.equal(await ledger(), 0);
      await db.exec(await readFile('supabase/migrations/' + migration, 'utf8'));
      assert.deepEqual(await functionRows(), created);
      assert.equal(await ledger(), 1);
      assert.deepEqual(await access(newcomer), before);
    });
  } finally {
    await db.close();
  }
});
