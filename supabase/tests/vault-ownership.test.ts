import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

type RpcResult = {
  data?: Record<string, unknown> & Record<string, unknown>[];
  error?: string;
  meta?: Record<string, unknown>;
};

test('Vault ownership moves without losing passwords, and department shares are scoped', async (t) => {
  const db = new PGlite();
  const owner = '11111111-1111-4111-8111-111111111111',
    colleague = '22222222-2222-4222-8222-222222222222',
    reader = '33333333-3333-4333-8333-333333333333',
    outsider = '44444444-4444-4444-8444-444444444444',
    developer = '55555555-5555-4555-8555-555555555555';
  const hotel = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    frontOffice = 'aaaaaaaa-1111-4111-8111-111111111111',
    engineering = 'aaaaaaaa-2222-4222-8222-222222222222';
  const now = () => Math.floor(Date.now() / 1000);
  try {
    await db.exec(
      `create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key,email text unique,banned_until timestamptz);create table auth.sessions(id uuid primary key default gen_random_uuid(),user_id uuid not null,not_after timestamptz);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to anon,authenticated;`,
    );
    for (const name of [
      '202611010001_vault_metadata',
      '202611010002_audit_visibility',
      '202611010003_private_vault',
      '202611010004_secret_boundary',
      '202611010005_local_encryption',
      '202611030001_module_audit_isolation',
      '202611040001_module_access',
      '202611040006_module_switch',
      '202611040007_user_admin',
      '202611040008_vault_ownership',
      '202611050002_user_profiles',
      '202612050001_password_change_gate',
      '202612050002_vault_offboarding_transfer',
    ])
      await db.exec(await readFile('supabase/migrations/' + name + '.sql', 'utf8'));
    const people: [string, string][] = [
      [owner, 'owner@example.com'],
      [colleague, 'colleague@example.com'],
      [reader, 'reader@example.com'],
      [outsider, 'outsider@example.com'],
      [developer, 'dev@example.com'],
    ];
    for (const [id, email] of people)
      await db.query('insert into auth.users values ($1,$2)', [id, email]);
    // One live Auth session per person; tokens name it in session_id.
    const sessions = new Map<string, string>();
    for (const [id] of people)
      sessions.set(
        id,
        (
          await db.query<{ id: string }>(
            'insert into auth.sessions(user_id) values ($1) returning id',
            [id],
          )
        ).rows[0].id,
      );
    await db.query("insert into public.workstel_hotels values ($1,'Hotel')", [hotel]);
    await db.query(
      "insert into public.workstel_departments(id,hotel_id,code,name) values ($1,$3,'front-office','Front Office'),($2,$3,'engineering','Engineering')",
      [frontOffice, engineering, hotel],
    );
    const membership = (user: string, department: string, write: boolean) =>
      db.query(
        'insert into workstel_private.staff_access(user_id,hotel_id,department_id,can_read,can_write,can_archive) values ($1,$2,$3,true,$4,$4)',
        [user, hotel, department, write],
      );
    await membership(owner, frontOffice, true);
    await membership(colleague, frontOffice, true);
    await membership(reader, frontOffice, false);
    await membership(outsider, engineering, true);
    await membership(developer, engineering, false);
    await db.query('insert into workstel_private.platform_admins(user_id) values ($1)', [
      developer,
    ]);
    let currentRole = 'authenticated';
    async function as(user: string, role = 'authenticated') {
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [user]);
      await db.query("select set_config('request.jwt.claims',$1,false)", [
        user
          ? JSON.stringify({ sub: user, role, iat: now() + 60, session_id: sessions.get(user) })
          : '',
      ]);
      await db.exec('set role ' + role);
      currentRole = role;
    }
    async function rpc(name: string, args: unknown[] = []): Promise<RpcResult> {
      const result = await db.query<{ r: RpcResult }>(
        'select public.' + name + '(' + args.map((_, i) => '$' + (i + 1)).join(',') + ') as r',
        args,
      );
      return result.rows[0].r;
    }
    const visible = async (user: string) => {
      await as(user);
      const listed = await rpc('vault_list_accounts', [hotel, null, 'all']);
      return ((listed.data ?? []) as Record<string, unknown>[]).map((row) => row.name);
    };
    await as(owner);
    const account = String(
      (
        await rpc('vault_write_metadata', [
          hotel,
          frontOffice,
          JSON.stringify({ name: 'Booking extranet', username: 'fo-team' }),
        ])
      ).data?.id,
    );
    await as(owner, 'service_role');
    assert.ok(
      (
        await rpc('vault_secret_commit', [
          owner,
          account,
          1,
          0,
          crypto.randomUUID(),
          'workstel:aesgcm:v1:k1:YWJj',
          now(),
        ])
      ).data,
    );
    // Reads the current row version as the superuser, then restores the caller's role.
    const version = async () => {
      await db.exec('reset role');
      const result = await db.query<{ v: number }>(
        'select version as v from public.vault_accounts where id=$1',
        [account],
      );
      await db.exec('set role ' + currentRole);
      return Number(result.rows[0].v);
    };

    await t.test('department shares give read access only to that department', async () => {
      assert.deepEqual(await visible(reader), []);
      await as(owner);
      assert.equal(
        (await rpc('vault_set_department_share', [hotel, account, frontOffice, 99])).error,
        'VERSION_CONFLICT',
      );
      assert.ok(
        (await rpc('vault_set_department_share', [hotel, account, frontOffice, await version()]))
          .data,
      );
      const shares = await rpc('vault_list_shares', [hotel, account]);
      assert.deepEqual(
        (shares.meta?.departments as Record<string, unknown>[]).map((d) => d.name),
        ['Front Office'],
      );
      assert.equal((shares.meta?.availableDepartments as unknown[]).length, 2);
      assert.deepEqual(await visible(reader), ['Booking extranet']);
      assert.deepEqual(await visible(outsider), []);
      await as(reader, 'service_role');
      assert.ok((await rpc('vault_secret_prepare', [reader, account, 'reveal', now()])).data);
      await as(reader);
      assert.equal(
        (await rpc('vault_set_department_share', [hotel, account, engineering, await version()]))
          .error,
        'ACCESS_DENIED',
      );
    });

    await t.test('owners transfer to colleagues who can write in the department', async () => {
      await as(owner);
      assert.equal(
        (
          await rpc('vault_transfer_owner', [
            hotel,
            account,
            'reader@example.com',
            await version(),
            false,
          ])
        ).error,
        'RECIPIENT_UNAVAILABLE',
      );
      assert.equal(
        (
          await rpc('vault_transfer_owner', [
            hotel,
            account,
            'outsider@example.com',
            await version(),
            false,
          ])
        ).error,
        'RECIPIENT_UNAVAILABLE',
      );
      assert.ok(
        (
          await rpc('vault_transfer_owner', [
            hotel,
            account,
            'COLLEAGUE@example.com',
            await version(),
            true,
          ])
        ).data,
      );
      await as(colleague);
      const row = (
        (await rpc('vault_list_accounts', [hotel])).data as Record<string, unknown>[]
      )[0];
      assert.equal(row.is_owner, true);
      assert.equal(row.can_edit, true);
      // The previous owner kept read-only access as requested.
      await as(owner);
      const kept = (
        (await rpc('vault_list_accounts', [hotel])).data as Record<string, unknown>[]
      )[0];
      assert.equal(kept.is_owner, false);
      assert.equal(kept.can_edit, false);
    });

    await t.test('the encryption owner stays fixed, so the password stays readable', async () => {
      await as(colleague, 'service_role');
      const prepared = await rpc('vault_secret_prepare', [colleague, account, 'reveal', now()]);
      assert.equal(prepared.data?.ownerId, owner);
      assert.equal(prepared.data?.ciphertext, 'workstel:aesgcm:v1:k1:YWJj');
      await db.exec('reset role');
      await assert.rejects(
        db.query('update public.vault_accounts set secret_owner_id=$1 where id=$2', [
          colleague,
          account,
        ]),
        /cannot change/,
      );
    });

    await t.test(
      'developers offer a leaver’s accounts; nothing moves until the recipient accepts',
      async () => {
        await as(colleague);
        const second = String(
          (
            await rpc('vault_write_metadata', [
              hotel,
              frontOffice,
              JSON.stringify({ name: 'Supplier portal', username: 'purchasing' }),
            ])
          ).data?.id,
        );
        assert.ok(second);
        await as(colleague);
        assert.equal((await rpc('vault_admin_owned_accounts', [colleague])).error, 'ACCESS_DENIED');
        assert.equal(
          (await rpc('vault_admin_offer_transfer', [colleague, owner])).error,
          'ACCESS_DENIED',
        );
        await as(developer);
        const owned = (await rpc('vault_admin_owned_accounts', [colleague])).data as Record<
          string,
          unknown
        >[];
        assert.deepEqual(
          owned.map((row) => row.name),
          ['Booking extranet', 'Supplier portal'],
        );
        const superuser = async (sql: string, args: unknown[]) => {
          await db.exec('reset role');
          await db.query(sql, args);
          await db.exec('set role ' + currentRole);
        };
        const block = (user: string, blocked: boolean) =>
          superuser(
            "update auth.users set banned_until=case when $2 then now()+interval '100 years' end where id=$1",
            [user, blocked],
          );
        const offer = (from: string, to: string) => rpc('vault_admin_offer_transfer', [from, to]);
        const decide = (id: unknown, accept: boolean, accounts: unknown[] | null = []) =>
          rpc('vault_transfer_offer_decide', [
            id,
            accept,
            accounts && '{' + accounts.join(',') + '}',
          ]);
        // Transfers are for leavers: an active owner keeps their accounts.
        assert.equal((await offer(colleague, owner)).error, 'SOURCE_ACTIVE');
        await block(colleague, true);
        // A developer who can edit in Front Office still cannot take the accounts themselves.
        await superuser(
          'insert into workstel_private.staff_access(user_id,hotel_id,department_id,can_read,can_write,can_archive) values ($1,$2,$3,true,true,true)',
          [developer, hotel, frontOffice],
        );
        assert.equal((await offer(colleague, developer)).error, 'SELF_ACTION');
        await superuser(
          'delete from workstel_private.staff_access where user_id=$1 and department_id=$2',
          [developer, frontOffice],
        );
        // A blocked recipient cannot receive them either.
        await block(owner, true);
        assert.equal((await offer(colleague, owner)).error, 'RECIPIENT_UNAVAILABLE');
        await block(owner, false);
        // The outsider cannot write in Front Office, so the offer would move nothing.
        const toOutsider = await offer(colleague, outsider);
        assert.equal(toOutsider.data?.accounts, 2);
        assert.equal(toOutsider.data?.movable, 0);
        // A new offer replaces the open one.
        const toOwner = await offer(colleague, owner);
        assert.equal(toOwner.data?.movable, 2);
        assert.equal(
          (
            (await rpc('vault_admin_owned_accounts', [colleague])).meta?.pendingOffer as {
              toEmail: string;
            }
          ).toEmail,
          'owner@example.com',
        );
        // Nothing has moved yet.
        assert.ok(!(await visible(owner)).includes('Supplier portal'));
        await as(outsider);
        assert.deepEqual((await rpc('vault_transfer_offers')).data, []);
        assert.equal((await decide(toOutsider.data?.offerId, true)).error, 'OFFER_UNAVAILABLE');
        // Only the recipient decides; the developer cannot accept on their behalf.
        await as(developer);
        assert.equal((await decide(toOwner.data?.offerId, true)).error, 'OFFER_UNAVAILABLE');
        // A recipient with a temporary password sees no offers until it is replaced.
        await as('', 'service_role');
        await rpc('workstel_user_admin_flag', [owner, true]);
        await as(owner);
        assert.equal((await rpc('vault_transfer_offers')).error, 'ACCESS_DENIED');
        await as('', 'service_role');
        await rpc('workstel_user_admin_flag', [owner, false]);
        await as(owner);
        const offers = (await rpc('vault_transfer_offers')).data as Record<string, unknown>[];
        assert.equal(offers.length, 1);
        assert.equal(offers[0].fromEmail, 'colleague@example.com');
        assert.equal(offers[0].requestedByEmail, 'dev@example.com');
        assert.deepEqual(
          (offers[0].accounts as { name: string }[]).map((a) => a.name),
          ['Booking extranet', 'Supplier portal'],
        );
        assert.equal(offers[0].notMovable, 0);
        const shown = (offers[0].accounts as { id: string }[]).map((a) => a.id);
        assert.ok(shown.includes(account));
        // Acceptance names the accounts; without them, or with another list, nothing moves.
        assert.equal((await decide(offers[0].id, true, null)).error, 'INVALID_INPUT');
        assert.equal((await decide(offers[0].id, true, [account])).error, 'OFFER_CHANGED');
        assert.equal((await decide(offers[0].id, true, [...shown, reader])).error, 'OFFER_CHANGED');
        assert.ok(!(await visible(owner)).includes('Supplier portal'));
        // A token whose Auth session ended cannot decide, even before it expires.
        await superuser('delete from auth.sessions where user_id=$1', [owner]);
        assert.equal((await decide(offers[0].id, true, shown)).error, 'SESSION_EXPIRED');
        await superuser(
          "insert into auth.sessions(id,user_id,not_after) values ($1,$2,now()-interval '1 minute')",
          [sessions.get(owner), owner],
        );
        assert.equal((await decide(offers[0].id, false)).error, 'SESSION_EXPIRED');
        await superuser('update auth.sessions set not_after=null where user_id=$1', [owner]);
        // A blocked recipient can neither see nor decide offers; Auth's block keeps sessions.
        await block(owner, true);
        assert.equal((await rpc('vault_transfer_offers')).error, 'ACCESS_DENIED');
        assert.equal((await decide(offers[0].id, true, shown)).error, 'ACCESS_DENIED');
        assert.equal((await decide(offers[0].id, false)).error, 'ACCESS_DENIED');
        await block(owner, false);
        // Declining keeps everything where it is.
        assert.equal((await decide(offers[0].id, false)).data?.accepted, false);
        assert.deepEqual((await rpc('vault_transfer_offers')).data, []);
        assert.ok(!(await visible(owner)).includes('Supplier portal'));
        // The leaver also owns an Engineering account the recipient cannot edit; it stays.
        const plantRoom = crypto.randomUUID();
        await superuser(
          "insert into public.vault_accounts(id,hotel_id,department_id,name,username,created_by,updated_by,owner_id,secret_owner_id) values ($1,$2,$3,'Plant room','eng',$4,$4,$4,$4)",
          [plantRoom, hotel, engineering, colleague],
        );
        // A new offer, accepted, moves both Front Office accounts.
        await as(developer);
        const again = await offer(colleague, owner);
        await as(owner);
        const offered = ((await rpc('vault_transfer_offers')).data as Record<string, unknown>[])[0];
        assert.equal(offered.notMovable, 1);
        const accepted = await decide(again.data?.offerId, true, [...shown].reverse());
        assert.equal(accepted.data?.transferred, 2);
        assert.equal(accepted.data?.skipped, 1);
        // Only the accounts that moved are recorded as accepted.
        await db.exec('reset role');
        const acceptedEvents = await db.query<{ resource_id: string }>(
          "select resource_id from workstel_private.audit_events where action='vault.ownership.offer.accept' and outcome='success'",
        );
        assert.deepEqual(
          acceptedEvents.rows.map((row) => row.resource_id).sort(),
          [...shown].sort(),
        );
        await as(owner);
        assert.deepEqual(await visible(developer), []);
        assert.deepEqual((await visible(owner)).sort(), ['Booking extranet', 'Supplier portal']);
        await as(owner, 'service_role');
        assert.equal(
          (await rpc('vault_secret_prepare', [owner, account, 'reveal', now()])).data?.ownerId,
          owner,
        );
        // An offer lapses when the leaver is unblocked or it expires.
        await as(developer);
        const unblocked = await offer(colleague, owner);
        await block(colleague, false);
        await as(owner);
        assert.equal((await decide(unblocked.data?.offerId, true)).error, 'OFFER_UNAVAILABLE');
        await block(colleague, true);
        await as(developer);
        const expired = await offer(colleague, owner);
        await superuser(
          "update workstel_private.vault_transfer_offers set expires_at=now()-interval '1 minute' where id=$1",
          [expired.data?.offerId],
        );
        await as(owner);
        assert.deepEqual((await rpc('vault_transfer_offers')).data, []);
        assert.equal((await decide(expired.data?.offerId, true)).error, 'OFFER_UNAVAILABLE');
        // The developer can withdraw an open offer.
        await as(developer);
        await offer(colleague, owner);
        assert.equal((await rpc('vault_admin_cancel_offer', [colleague])).data?.cancelled, true);
        assert.equal((await rpc('vault_admin_cancel_offer', [colleague])).data?.cancelled, false);
        await as(owner);
        assert.deepEqual((await rpc('vault_transfer_offers')).data, []);
      },
    );

    await t.test('the transfer rollback restores the previous developer transfer', async () => {
      const rollback = await readFile('infra/rollback-vault-offboarding-transfer.sql', 'utf8');
      const migration = await readFile(
        'supabase/migrations/202612050002_vault_offboarding_transfer.sql',
        'utf8',
      );
      // Twice, so a rollback after a re-apply also works.
      for (const round of [1, 2]) {
        await db.exec('reset role');
        // Each rollback keeps the offers it removes, in its own batch.
        await db.query(
          "insert into workstel_private.vault_transfer_offers(from_user,to_user,requested_by,status) values ($1,$2,$3,'cancelled')",
          [colleague, owner, developer],
        );
        await db.exec(rollback);
        await as(developer);
        // As before the fix, an active owner's accounts move at once again.
        assert.equal(
          (await rpc('vault_admin_transfer_accounts', [owner, colleague])).error,
          undefined,
        );
        await db.exec('reset role');
        const batches = await db.query(
          'select distinct batch from workstel_private.vault_transfer_offers_backup',
        );
        assert.equal(batches.rows.length, round);
        await db.exec(migration);
        await as(developer);
        assert.equal(
          (await rpc('vault_admin_offer_transfer', [owner, colleague])).error,
          'SOURCE_ACTIVE',
        );
      }
    });

    await t.test('ownership and sharing changes are audited in the Vault namespace', async () => {
      await db.exec('reset role');
      const events = (
        await db.query<{ action: string; outcome: string }>(
          "select action,outcome from workstel_private.audit_events where action like 'vault.ownership.%' or action like 'vault.share.department%'",
        )
      ).rows.map((row) => row.action + ':' + row.outcome);
      // Offer events carry each account's hotel and department, so Vault auditors see them.
      const scoped = await db.query(
        "select 1 from workstel_private.audit_events where action like 'vault.ownership.offer%' and hotel_id=$1 and department_id=$2 and resource_id=$3",
        [hotel, frontOffice, account],
      );
      assert.ok(scoped.rows.length >= 4);
      await db.query(
        'update workstel_private.staff_access set can_audit=true where user_id=$1 and department_id=$2',
        [reader, frontOffice],
      );
      await as(reader);
      const audit = (await rpc('vault_list_audit', [hotel, frontOffice, 100])).data as {
        action: string;
      }[];
      for (const action of [
        'vault.ownership.offer',
        'vault.ownership.offer.decline',
        'vault.ownership.offer.accept',
      ])
        assert.ok(
          audit.some((event) => event.action === action),
          action,
        );
      await db.exec('reset role');
      for (const expected of [
        'vault.share.department.grant:success',
        'vault.share.department:denied',
        'vault.ownership.transfer:denied',
        'vault.ownership.transfer:success',
        'vault.ownership.list:success',
        'vault.ownership.list:denied',
        'vault.ownership.offer:success',
        'vault.ownership.offer:denied',
        'vault.ownership.offer.decline:success',
        'vault.ownership.offer.accept:success',
        'vault.ownership.offer.accept:denied',
        'vault.ownership.offer.decide:denied',
        'vault.ownership.offer.cancel:success',
      ])
        assert.ok(events.includes(expected), expected);
    });
  } finally {
    await db.close();
  }
});
