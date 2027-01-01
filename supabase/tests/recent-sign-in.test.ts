import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile, readdir } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

type RpcResult = { data?: unknown; error?: string };
const migration = '202701010002_access_recent_sign_in.sql';

test('SEC-23: giving access needs a recent sign-in', async (t) => {
  const db = new PGlite();
  const developer = '11111111-1111-4111-8111-111111111111',
    colleague = '22222222-2222-4222-8222-222222222222';
  const hotel = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    frontOffice = 'aaaaaaaa-1111-4111-8111-111111111111',
    engineering = 'aaaaaaaa-2222-4222-8222-222222222222';
  const ago = (seconds: number) => Math.floor(Date.now() / 1000) - seconds;
  const password = (seconds: number) => ({
    amr: [{ method: 'password', timestamp: ago(seconds) }],
  });
  /** Runs as a browser session whose token holds these claims; a string is sent as it is. */
  const as = async (user: string, claims: unknown) => {
    await db.exec('reset role');
    await db.query(
      "select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",
      [user, typeof claims === 'string' ? claims : JSON.stringify(claims)],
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
  const names = [
    'vault_admin_transfer_accounts',
    'vault_set_department_share',
    'vault_set_share',
    'vault_transfer_owner',
    'workstel_admin_set_developer',
    'workstel_admin_set_membership',
    'workstel_admin_set_module_level',
  ];
  /** Body, owner, settings and execute rights of the changed functions. */
  const functions = async () => {
    await db.exec('reset role');
    return (
      await db.query(
        `select p.oid::regprocedure::text as name,pg_get_functiondef(p.oid) as body,p.proowner::text as owner,p.proacl::text as rights
         from pg_proc p where p.pronamespace='public'::regnamespace and p.proname=any($1) order by 1`,
        [names],
      )
    ).rows as { name: string; body: string; owner: string; rights: string }[];
  };
  try {
    await db.exec(
      `create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key,email text unique,raw_app_meta_data jsonb not null default '{}',raw_user_meta_data jsonb not null default '{}',created_at timestamptz default now(),last_sign_in_at timestamptz,banned_until timestamptz);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to anon,authenticated;`,
    );
    const files = (await readdir('supabase/migrations')).sort();
    const own = files.indexOf(migration);
    const apply = (file: string) =>
      readFile('supabase/migrations/' + file, 'utf8').then((sql) => db.exec(sql));
    for (const file of files.slice(0, own)) await apply(file);
    const before = await functions();
    assert.equal(before.length, names.length);
    await apply(migration);
    const after = await functions();

    await db.query(
      "insert into auth.users(id,email) values ($1,'dev@example.com'),($2,'colleague@example.com')",
      [developer, colleague],
    );
    await db.query("insert into public.workstel_hotels values ($1,'Hotel')", [hotel]);
    await db.query(
      "insert into public.workstel_departments(id,hotel_id,code,name) values ($1,$3,'front-office','Front Office'),($2,$3,'engineering','Engineering')",
      [frontOffice, engineering, hotel],
    );
    for (const user of [developer, colleague])
      await db.query(
        'insert into workstel_private.staff_access(user_id,hotel_id,department_id,can_read,can_write,can_archive) values ($1,$2,$3,true,true,true)',
        [user, hotel, frontOffice],
      );
    await db.query('insert into workstel_private.platform_admins(user_id) values ($1)', [
      developer,
    ]);

    await t.test('the migration keeps the owner and the execute rights', () => {
      const rights = (list: typeof before) =>
        list.map(({ name, owner, rights }) => [name, owner, rights]);
      assert.deepEqual(rights(after), rights(before));
      after.forEach(({ name, body }, index) => {
        const added = body.split('\n').filter((line) => !before[index].body.includes(line));
        assert.equal(added.length, 1, name + ' differs in one line');
        assert.match(added[0], /signed_in_recently/);
      });
    });

    await t.test('no role of the API can run the helper', async () => {
      for (const role of ['anon', 'authenticated', 'service_role'])
        assert.equal(
          (
            await db.query<{ ok: boolean }>(
              "select has_function_privilege($1,'workstel_private.signed_in_recently()','execute') as ok",
              [role],
            )
          ).rows[0].ok,
          false,
          role,
        );
    });

    await t.test('only a password or Google sign-in of the last 10 minutes counts', async () => {
      const attempt = async (claims: unknown) => {
        await as(developer, claims);
        return (await rpc('workstel_admin_set_developer', [colleague, false])).error ?? 'done';
      };
      const entry = (method: unknown, timestamp: unknown) => ({ amr: [{ method, timestamp }] });
      for (const claims of [
        password(0),
        password(590),
        entry('oauth', ago(60)),
        // A renewed session keeps its first sign-in; a later sign-in is added to the list.
        { amr: [entry('password', ago(9000)).amr[0], entry('oauth', ago(5)).amr[0]] },
      ])
        assert.equal(await attempt(claims), 'done', JSON.stringify(claims));
      for (const claims of [
        '',
        {},
        { amr: null },
        { amr: [] },
        { amr: 'password' },
        { amr: { method: 'password', timestamp: ago(0) } },
        { amr: ['password', null, 1] },
        password(610),
        password(-3600),
        entry('token_refresh', ago(0)),
        entry('totp', ago(0)),
        entry('otp', ago(0)),
        entry(null, ago(0)),
        entry('password', null),
        entry('password', String(ago(0))),
        entry('password', 'now'),
        // Other times in the token say nothing about the sign-in.
        { iat: ago(0), auth_time: ago(0), ...password(3600) },
      ])
        assert.equal(await attempt(claims), 'REAUTH_REQUIRED', JSON.stringify(claims));
    });

    await t.test('without the right, a recent or old sign-in is refused and audited', async () => {
      const denied = async () => {
        await db.exec('reset role');
        return (
          await db.query<{ n: number }>(
            "select count(*)::int as n from workstel_private.audit_events where outcome='denied'",
          )
        ).rows[0].n;
      };
      for (const seconds of [0, 3600]) {
        const count = await denied();
        await as(colleague, password(seconds));
        const { error } = await rpc('workstel_admin_set_developer', [colleague, true]);
        assert.equal(error, 'ACCESS_DENIED');
        assert.equal(await denied(), count + 1);
      }
    });

    await t.test('a Vault share can be taken away with an old sign-in, not given', async () => {
      await as(developer, password(0));
      const created = await rpc('vault_write_metadata', [
        hotel,
        frontOffice,
        JSON.stringify({ name: 'Router', username: 'admin' }),
      ]);
      const account = (created.data as { id: string }).id;
      const version = async () => {
        await db.exec('reset role');
        return (
          await db.query<{ version: number }>(
            'select version from public.vault_accounts where id=$1',
            [account],
          )
        ).rows[0].version;
      };
      for (const [name, target] of [
        ['vault_set_share', 'colleague@example.com'],
        ['vault_set_department_share', engineering],
      ]) {
        const share = async (action: string | null, seconds: number) => {
          const current = await version();
          await as(developer, password(seconds));
          return (await rpc(name, [hotel, account, target, current, action])).error ?? 'done';
        };
        assert.equal(await share('grant', 3600), 'REAUTH_REQUIRED', name);
        assert.equal(await share(null, 3600), 'REAUTH_REQUIRED', name);
        assert.equal(await share('grant', 0), 'done', name);
        assert.equal(await share('revoke', 3600), 'done', name);
      }
    });

    await t.test('the rollback restores the functions; the migration can run again', async () => {
      await db.exec('reset role');
      await db.exec(await readFile('infra/rollback-access-recent-sign-in.sql', 'utf8'));
      assert.deepEqual(await functions(), before);
      const ledger = async () =>
        (
          await db.query<{ n: number }>(
            "select count(*)::int as n from workstel_private.schema_migrations where version='202701010002'",
          )
        ).rows[0].n;
      assert.equal(await ledger(), 0);
      await as(developer, password(3600));
      assert.equal(
        (await rpc('workstel_admin_set_developer', [colleague, false])).error,
        undefined,
      );
      await db.exec('reset role');
      await apply(migration);
      assert.deepEqual(await functions(), after);
      assert.equal(await ledger(), 1);
    });
  } finally {
    await db.close();
  }
});
