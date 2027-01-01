import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile, readdir } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

type AuditRow = {
  action: string;
  outcome: string;
  department_name: string | null;
  resource_id: string | null;
  actor_name: string | null;
  actor_email: string | null;
  target_name: string | null;
  target_email: string | null;
};
type RpcResult = { data?: AuditRow[]; error?: string };

test('the platform audit reader returns platform-owned events with names to developers only', async () => {
  const db = new PGlite();
  const developer = '11111111-1111-4111-8111-111111111111',
    staff = '22222222-2222-4222-8222-222222222222';
  const hotel = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    frontOffice = 'aaaaaaaa-1111-4111-8111-111111111111';
  try {
    await db.exec(
      `create role anon;create role authenticated;create role service_role;create schema auth;
       create table auth.users(id uuid primary key,email text unique,created_at timestamptz default now(),last_sign_in_at timestamptz,banned_until timestamptz,raw_app_meta_data jsonb not null default '{}',raw_user_meta_data jsonb not null default '{}');
       create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
       grant usage on schema auth to anon,authenticated,service_role;`,
    );
    const readerState = async () =>
      (
        await db.query(
          `select prosrc,prosecdef,proconfig,proacl::text,proowner from pg_proc
           where oid='public.workstel_admin_list_audit(integer)'::regprocedure`,
        )
      ).rows[0];
    const people = '202701010001_platform_audit_people.sql';
    let readerBefore: unknown;
    for (const file of (await readdir('supabase/migrations')).sort()) {
      if (file === people) readerBefore = await readerState();
      await db.exec(await readFile('supabase/migrations/' + file, 'utf8'));
    }
    await db.query('insert into auth.users(id,email) values ($1,$2),($3,$4)', [
      developer,
      'dev@example.com',
      staff,
      'staff@example.com',
    ]);
    await db.query("insert into public.workstel_hotels values ($1,'Hotel')", [hotel]);
    await db.query(
      "insert into public.workstel_departments(id,hotel_id,code,name) values ($1,$2,'front-office','Front Office')",
      [frontOffice, hotel],
    );
    await db.query('insert into workstel_private.platform_admins(user_id) values ($1)', [
      developer,
    ]);
    // A module event and a platform event; only the platform one may reach the admin reader.
    await db.query(
      `insert into workstel_private.audit_events(actor_id,hotel_id,department_id,action,outcome)
       values ($1,$2,$3,'vault.account.create','success'),($1,$2,$3,'session.access','success'),($1,$2,$3,'platform.user.membership','success')`,
      [developer, hotel, frontOffice],
    );
    async function as(user: string) {
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [user]);
      await db.query("select set_config('request.jwt.claims',$1,false)", [
        JSON.stringify({ amr: [{ method: 'password', timestamp: Math.floor(Date.now() / 1000) }] }),
      ]);
      await db.exec('set role authenticated');
    }
    async function rpc(limit: number | null = 100): Promise<RpcResult> {
      const result = await db.query<{ r: RpcResult }>(
        'select public.workstel_admin_list_audit($1) as r',
        [limit],
      );
      return result.rows[0].r;
    }

    await as(staff);
    assert.equal((await rpc()).error, 'ACCESS_DENIED');

    await as(developer);
    assert.equal((await rpc(0)).error, 'INVALID_INPUT');
    assert.equal((await rpc(101)).error, 'INVALID_INPUT');
    const events = (await rpc()).data ?? [];
    assert.ok(events.length > 0);
    assert.ok(events.every((event) => event.action.startsWith('platform.')));
    // The staff member's denied read is itself a platform event.
    assert.ok(
      events.some((event) => event.action === 'platform.audit.read' && event.outcome === 'denied'),
    );
    assert.equal(
      events.find((event) => event.action === 'platform.user.membership')?.department_name,
      'Front Office',
    );

    // Access changes name who made them and for whom, by display name or the start of the email.
    await db.exec('reset role');
    await db.query(
      "insert into workstel_private.user_profiles(user_id,display_name,job_title) values ($1,'Budi Santoso','Private title')",
      [developer],
    );
    await as(developer);
    const flags = { enabled: true, canRead: true, canWrite: false, canArchive: false };
    for (const [call, args] of [
      [
        'workstel_admin_set_membership($1,$2,$3)',
        [staff, frontOffice, { ...flags, canAudit: false }],
      ],
      ['workstel_admin_set_module_level($1,$2,$3,$4)', [staff, frontOffice, 'bin-card', 'write']],
    ] as const) {
      const { rows } = await db.query<{ r: RpcResult }>('select public.' + call + ' as r', [
        ...args,
      ]);
      assert.equal(rows[0].r.error, undefined, call);
    }
    const named = (await rpc()).data ?? [];
    for (const action of ['staff.access.insert', 'staff.module-access.insert']) {
      const event = named.find((entry) => entry.action === action);
      assert.ok(event, action);
      assert.equal(event.resource_id, staff);
      assert.equal(event.department_name, 'Front Office');
      assert.deepEqual(
        [event.actor_name, event.actor_email, event.target_name, event.target_email],
        ['Budi Santoso', 'dev@example.com', 'staff', 'staff@example.com'],
      );
    }
    assert.ok(!named.some((event) => /^(?:vault|session)\./.test(event.action)));
    assert.ok(!JSON.stringify(named).includes('Private title'));

    // The action name is the one the workstel-users function sends.
    await db.exec('reset role;set role service_role');
    await db.query("select public.workstel_user_admin_record($1,$1,'change-password','success')", [
      staff,
    ]);
    await as(staff);
    assert.equal((await rpc()).data, undefined);
    await as(developer);
    const changed = (await rpc()).data?.find(
      (event) => event.action === 'platform.user.change-password',
    );
    assert.equal(changed?.actor_name, 'staff');

    await db.exec('reset role');
    const reads = await db.query<{ outcome: string }>(
      "select outcome from workstel_private.audit_events where action='platform.audit.read' order by occurred_at",
    );
    assert.deepEqual(
      reads.rows.map((row) => row.outcome),
      ['denied', 'success', 'success', 'denied', 'success'],
    );

    // The rollback restores the previous reader and its rights; the migration can then run again.
    const readerAfter = await readerState();
    assert.notDeepEqual(readerAfter, readerBefore);
    await db.exec(await readFile('infra/rollback-platform-audit-people.sql', 'utf8'));
    assert.deepEqual(await readerState(), readerBefore);
    await as(developer);
    const older = (await rpc()).data ?? [];
    assert.ok(older.length > 0);
    assert.ok(older.every((event) => event.action.startsWith('platform.')));
    await db.exec('reset role');
    await db.exec(await readFile('supabase/migrations/' + people, 'utf8'));
    assert.deepEqual(await readerState(), readerAfter);
  } finally {
    await db.close();
  }
});
