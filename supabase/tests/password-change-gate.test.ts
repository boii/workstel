import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readdir, readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

type RpcResult = {
  data?: Record<string, unknown> & Record<string, unknown>[];
  error?: string;
  meta?: Record<string, unknown>;
};

test('a pending password change closes every grant on the server until it is done', async (t) => {
  const db = new PGlite();
  const staff = '11111111-1111-4111-8111-111111111111',
    developer = '22222222-2222-4222-8222-222222222222';
  const hotel = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    frontOffice = 'aaaaaaaa-1111-4111-8111-111111111111';
  const now = () => Math.floor(Date.now() / 1000);
  try {
    await db.exec(
      `create role anon;create role authenticated;create role service_role;create schema auth;
       create table auth.users(id uuid primary key,email text unique,created_at timestamptz default now(),last_sign_in_at timestamptz,banned_until timestamptz,raw_app_meta_data jsonb not null default '{}',raw_user_meta_data jsonb not null default '{}');
       create table auth.sessions(id uuid primary key default gen_random_uuid(),user_id uuid not null,not_after timestamptz);
       create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
       grant usage on schema auth to anon,authenticated,service_role;`,
    );
    for (const file of (await readdir('supabase/migrations')).sort())
      await db.exec(await readFile('supabase/migrations/' + file, 'utf8'));
    await db.query('insert into auth.users(id,email) values ($1,$2),($3,$4)', [
      staff,
      'staff@example.com',
      developer,
      'dev@example.com',
    ]);
    await db.query("insert into public.workstel_hotels values ($1,'Hotel')", [hotel]);
    await db.query(
      "insert into public.workstel_departments(id,hotel_id,code,name) values ($1,$2,'front-office','Front Office')",
      [frontOffice, hotel],
    );
    await db.query(
      'insert into workstel_private.staff_access(user_id,hotel_id,department_id,can_read,can_write,can_archive) values ($1,$2,$3,true,true,true)',
      [staff, hotel, frontOffice],
    );
    await db.query(
      "insert into workstel_private.module_access(user_id,hotel_id,department_id,module_id,can_read,can_write) values ($1,$2,$3,'vehicle',true,true)",
      [staff, hotel, frontOffice],
    );
    await db.query('insert into workstel_private.platform_admins(user_id) values ($1)', [
      developer,
    ]);
    // Auth sessions; a token names its session in session_id.
    const sessions = new Map<string, string>();
    async function signIn(user: string) {
      await db.exec('reset role');
      const row = await db.query<{ id: string }>(
        'insert into auth.sessions(user_id) values ($1) returning id',
        [user],
      );
      sessions.set(user, row.rows[0].id);
      return row.rows[0].id;
    }
    // What Auth does when the password changes: every session of the account ends.
    async function endSessions(user: string) {
      await db.exec('reset role');
      await db.query('delete from auth.sessions where user_id=$1', [user]);
    }
    async function as(
      user: string,
      role = 'authenticated',
      path = '',
      session: string | null = sessions.get(user) ?? null,
    ) {
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [user]);
      await db.query("select set_config('request.jwt.claims',$1,false)", [
        user
          ? JSON.stringify({ sub: user, role, iat: now(), session_id: session ?? undefined })
          : '',
      ]);
      await db.query("select set_config('request.path',$1,false)", [path]);
      await db.exec('set role ' + role);
    }
    async function rpc(name: string, args: unknown[] = []): Promise<RpcResult> {
      const result = await db.query<{ r: RpcResult }>(
        'select public.' + name + '(' + args.map((_, i) => '$' + (i + 1)).join(',') + ') as r',
        args,
      );
      return result.rows[0].r;
    }
    async function saveProfile(): Promise<RpcResult> {
      return (
        await db.query<{ r: RpcResult }>('select public.workstel_profile_save($1::jsonb) as r', [
          JSON.stringify({ locale: 'id' }),
        ])
      ).rows[0].r;
    }
    async function flag(user: string, pending: boolean) {
      await as('', 'service_role');
      await rpc('workstel_user_admin_flag', [user, pending]);
    }
    async function preRequest(user: string, path: string, session?: string | null) {
      await as(user, user ? 'authenticated' : 'anon', path, session);
      await db.query('select public.workstel_pre_request()');
    }
    await signIn(staff);
    await signIn(developer);
    await as(staff);
    const account = String(
      (
        await rpc('vault_write_metadata', [
          hotel,
          frontOffice,
          JSON.stringify({ name: 'Booking extranet', username: 'fo-team' }),
        ])
      ).data?.id,
    );
    assert.ok(account);
    const inspect = async () => {
      await as('', 'service_role');
      return rpc('vault_secret_prepare', [staff, account, 'inspect', now()]);
    };
    const usable = async () => {
      await as(staff);
      assert.ok(Array.isArray((await rpc('vehicle_list_units', [hotel])).data));
      assert.equal((await inspect()).data?.id, account);
      await as(staff);
      assert.equal((await rpc('casual_attendance_self_status')).data?.linked, false);
      assert.equal((await saveProfile()).error, undefined);
      await as(developer);
      assert.ok(Array.isArray((await rpc('workstel_admin_list_users')).data));
      for (const user of [staff, developer]) await preRequest(user, '/rpc/vehicle_list_units');
    };

    await t.test('accounts without a pending change keep their access', usable);

    await t.test('a temporary password closes module, Vault and developer access', async () => {
      await flag(staff, true);
      await flag(developer, true);
      await as(staff);
      assert.equal((await rpc('vehicle_list_units', [hotel])).error, 'ACCESS_DENIED');
      assert.equal((await inspect()).error, 'ACCESS_DENIED');
      await as(staff);
      const access = await rpc('workstel_module_access');
      assert.equal(access.meta?.mustChangePassword, true);
      // Casual workers learn nothing but ACCESS_DENIED from self check-in until they change it.
      assert.equal((await rpc('casual_attendance_self_status')).error, 'ACCESS_DENIED');
      assert.equal(
        (await rpc('casual_attendance_redeem_link_code', ['ABCDEF'])).error,
        'ACCESS_DENIED',
      );
      assert.equal(
        (await rpc('casual_attendance_self_mark', ['check_in', null])).error,
        'NOT_LINKED',
      );
      assert.equal((await saveProfile()).error, 'ACCESS_DENIED');
      assert.ok((await rpc('workstel_profile_get')).data);
      await as(developer);
      assert.equal((await rpc('workstel_admin_list_users')).error, 'ACCESS_DENIED');
      // workstel-users authorizes developers through this flag, so it closes too.
      assert.equal((await rpc('workstel_module_access')).meta?.platformAdmin, false);
    });

    await t.test('PostgREST requests stop before any other RPC runs', async () => {
      for (const path of [
        '/rpc/vehicle_list_units',
        '/rpc/vault_list_accounts',
        '/vault_accounts',
        '',
      ])
        await assert.rejects(preRequest(staff, path), /PASSWORD_CHANGE_REQUIRED/, path);
      for (const path of [
        '/rpc/workstel_session',
        '/rpc/workstel_module_access',
        '/rpc/workstel_profile_get',
      ])
        await preRequest(staff, path);
      // Anonymous and service-role requests carry no user and are not affected.
      await preRequest('', '/rpc/vehicle_list_units');
      await as('', 'service_role', '/rpc/vault_secret_prepare');
      await db.query('select public.workstel_pre_request()');
    });

    await t.test('changing the password restores every grant', async () => {
      await flag(staff, false);
      await flag(developer, false);
      await usable();
    });

    await t.test('tokens of ended sessions are refused, new sign-ins work', async () => {
      // Auth ends the sessions on a password change, but their access tokens stay valid until
      // they expire, and PostgREST checks only the signature.
      const oldStaff = sessions.get(staff) ?? null,
        oldDeveloper = sessions.get(developer) ?? null;
      await endSessions(staff);
      await endSessions(developer);
      for (const path of ['/rpc/workstel_session', '/rpc/vehicle_list_units'])
        await assert.rejects(preRequest(staff, path, oldStaff), /SESSION_ENDED/, path);
      // A user token without a session counts as ended.
      await assert.rejects(preRequest(staff, '/rpc/workstel_session', null), /SESSION_ENDED/);
      await as(staff, 'authenticated', '', oldStaff);
      assert.equal((await rpc('vehicle_list_units', [hotel])).error, 'ACCESS_DENIED');
      assert.equal((await rpc('casual_attendance_self_status')).error, 'ACCESS_DENIED');
      assert.equal((await saveProfile()).error, 'ACCESS_DENIED');
      assert.equal((await inspect()).data?.id, account, 'workstel-vault asks Auth instead');
      await as(developer, 'authenticated', '', oldDeveloper);
      assert.equal((await rpc('workstel_admin_list_users')).error, 'ACCESS_DENIED');
      assert.equal((await rpc('workstel_module_access')).meta?.platformAdmin, false);
      // New sign-ins work at once, even within the same second as the change.
      await signIn(staff);
      await signIn(developer);
      await usable();
    });

    await t.test('the rollback restores the previous helpers and drops the check', async () => {
      await db.exec('reset role');
      await db.exec(await readFile('infra/rollback-password-change-gate.sql', 'utf8'));
      await flag(staff, true);
      // As before the fix: only the shell knew about the temporary password.
      await as(staff);
      assert.ok(Array.isArray((await rpc('vehicle_list_units', [hotel])).data));
      await db.exec('reset role');
      const left = await db.query(
        "select 1 from pg_proc where proname in ('workstel_pre_request','password_change_pending')",
      );
      assert.equal(left.rows.length, 0);
      // Re-applying the migration works after a rollback.
      await db.exec(
        await readFile('supabase/migrations/202612050001_password_change_gate.sql', 'utf8'),
      );
      await as(staff);
      assert.equal((await rpc('vehicle_list_units', [hotel])).error, 'ACCESS_DENIED');
      // Sessions ended before or during the rollback stay refused after the re-apply.
      await flag(staff, false);
      const old = sessions.get(staff) ?? null;
      await endSessions(staff);
      await assert.rejects(preRequest(staff, '/rpc/vehicle_list_units', old), /SESSION_ENDED/);
      await as(staff, 'authenticated', '', old);
      assert.equal((await rpc('vehicle_list_units', [hotel])).error, 'ACCESS_DENIED');
      await signIn(staff);
      await as(staff);
      assert.ok(Array.isArray((await rpc('vehicle_list_units', [hotel])).data));
    });
  } finally {
    await db.close();
  }
});
