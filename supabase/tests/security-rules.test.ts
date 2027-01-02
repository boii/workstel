import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile, readdir } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

// Guards the access and audit rules in docs/rules/security.md across every migration at once.
// Module tests prove each module's own flow; this file fails when a new table or function
// forgets a rule. A new function that signed-in users may run must be added to `validCalls` below,
// one that saves records also to `saveInputs`, and one for the backend to `backendOnly`.

type Row = Record<string, unknown>;
type RpcResult = { data?: Row & Row[]; error?: string };
type Call = { name: string; args: unknown[]; action?: string; first?: unknown[] };
type Ids = Record<string, string>;
type AuditRow = {
  action: string;
  outcome: string;
  actor_id: string | null;
  hotel_id: string | null;
};

const hotel = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  otherHotel = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  department = 'aaaaaaaa-1111-4111-8111-111111111111',
  otherDepartment = 'aaaaaaaa-2222-4222-8222-222222222222',
  foreignDepartment = 'bbbbbbbb-1111-4111-8111-111111111111';
const users = {
  /** Holds every grant in `department` and is a platform developer. */
  manager: '11111111-1111-4111-8111-111111111111',
  /** Second member of `department`, so shares and transfers have a valid recipient. */
  deputy: '22222222-2222-4222-8222-222222222222',
  /** Holds every grant, but only in another department of the same hotel. */
  colleague: '33333333-3333-4333-8333-333333333333',
  /** Holds every grant, but only at another hotel. */
  outsider: '44444444-4444-4444-8444-444444444444',
  /** Signed in without any grant. */
  stranger: '55555555-5555-4555-8555-555555555555',
  /** Holds every grant in `department`, but the staff membership is switched off. */
  suspended: '66666666-6666-4666-8666-666666666666',
  /** Active in `department`, but every module grant is switched off. */
  paused: '77777777-7777-4777-8777-777777777777',
};
const roles = ['anon', 'authenticated', 'service_role'];

/** Functions that only ever answer about the caller, so a signed-in account may run them. */
const callerOnly = [
  'casual_attendance_self_status',
  'workstel_module_access',
  'workstel_profile_get',
  'workstel_profile_save',
  'workstel_session',
];

/** Reads without hotel records of their own: settings, the module list and the own profile. */
const readsWithoutAudit = [
  'casual_attendance_self_status',
  'casual_attendance_settings',
  'workstel_list_modules',
  'workstel_module_access',
  'workstel_profile_get',
];

/** Refused even with every grant in the department: Vault ownership and the developer role. */
const ownerOrDeveloperOnly =
  /^(vault_(admin|list_shares|set|transfer|write)|workstel_(admin|list_modules|set))/;

/**
 * Functions only the backend may run. They trust the account it names, so it must take that
 * account from the verified session. Review the access check and the audit before adding one.
 */
const backendOnly = [
  'vault_secret_commit',
  'vault_secret_failed',
  'vault_secret_finish_reveal',
  'vault_secret_prepare',
  'vault_secret_service_status',
  'workstel_user_admin_flag',
  'workstel_user_admin_record',
];

/** Refused for everyone here: they need a one-time code or a linked person, which nobody has. */
const needsLink = ['casual_attendance_redeem_link_code', 'casual_attendance_self_mark'];

const deal = (accountId: string) => ({
  accountId,
  title: 'Annual meeting',
  segment: 'mice',
  stage: 'lead',
  value: 1000000,
});
const person = (name: string, today: string) => ({
  name,
  type: 'casual',
  origin: '',
  startDate: today,
  endDate: null,
  shift: 'morning',
  notes: '',
});
const documentLink = (title: string) => ({
  title,
  category: 'sop',
  url: 'https://docs.example.com/sop',
  description: '',
});
const inspection = {
  odometerKm: 1200,
  fuelLevel: 'half',
  items: Object.fromEntries(
    [
      'exterior',
      'tires',
      'lights',
      'brakes',
      'wipers',
      'horn',
      'interior',
      'air-conditioning',
      'documents',
      'safety-kit',
    ].map((item) => [item, 'ok']),
  ),
  notes: '',
};

/** One valid call per function: the manager succeeds with it, everyone else must be refused. */
function validCalls(ids: Ids, today: string): Record<string, unknown[]> {
  const key = '99999999-9999-4999-8999-999999999999';
  return {
    ac_care_area_member_set: [hotel, department, 'Floor 1', users.deputy, 'add', false],
    ac_care_areas_list: [hotel, department],
    ac_care_complaint_record: [hotel, ids.acUnit, 'leak', 'Dripping', key],
    ac_care_service_record: [
      hotel,
      ids.acUnit,
      {
        serviceType: 'filter',
        items: { filter: 'ok' },
        returnTemp: null,
        supplyTemp: null,
        pressurePsi: null,
        currentAmp: null,
        refrigerantAdded: false,
        notes: '',
      },
      key,
    ],
    ac_care_unit_history: [hotel, ids.acUnit, null, null, 10],
    ac_care_unit_save: [hotel, department, null, ids.acUnit, 1, 'archive'],
    ac_care_units_import: [hotel, department, [{ code: 'AC-2', location: 'Room 2' }]],
    ac_care_units_list: [hotel, department, true],
    ac_care_work_set: [hotel, ids.acUnit, 'filter', 'claim', '', null],
    bin_card_list_entries: [hotel, ids.item, null, 10],
    bin_card_list_items: [hotel, department, 'all', '', false, null, 10],
    bin_card_record_entry: [
      hotel,
      ids.item,
      { type: 'receipt', quantity: 5, reference: '', notes: '' },
      key,
    ],
    bin_card_save_item: [hotel, department, null, ids.item, 1, 'archive'],
    casual_attendance_correct: [hotel, ids.person, today, '00:00', null, 'Forgot', 1],
    casual_attendance_day: [hotel, department, today],
    casual_attendance_list_people: [hotel, department, null, 'all', '', null, 10],
    casual_attendance_mark: [hotel, ids.newPerson, today, 'sick', null, ''],
    casual_attendance_person_link: [hotel, ids.person, 'code'],
    casual_attendance_recap: [hotel, department, null, today, today, 'export'],
    casual_attendance_redeem_link_code: ['WRNGCD'],
    casual_attendance_save_person: [hotel, department, null, ids.person, 1, 'archive'],
    casual_attendance_save_settings: [
      hotel,
      department,
      { selfEnabled: true, confirmation: 'always' },
      0,
    ],
    casual_attendance_self_mark: ['check_in', null],
    casual_attendance_self_status: [],
    casual_attendance_settings: [hotel, department],
    checklist_check_item: [hotel, ids.checklist, today, ids.checklistDone, 'checked', '', 1],
    checklist_get_day: [hotel, department, today, false],
    checklist_item_history: [hotel, ids.checklist, today, ids.checklistDone],
    checklist_save_list: [hotel, department, null, ids.checklist, 1, 'archive'],
    checklist_set_item: [hotel, ids.checklist, today, ids.checklistItem, 'done', '', 0],
    checklist_solve_problem: [hotel, ids.checklist, today, ids.checklistProblem, true, 1],
    documents_list: [hotel, department, 'all', null, '', null, 10],
    documents_save: [hotel, department, null, ids.document, 1, 'archive'],
    room_turnaround_room_save: [hotel, department, null, ids.room, 1, 'archive'],
    room_turnaround_rooms_import: [
      hotel,
      department,
      [{ roomNumber: '103', floor: '1', roomType: 'Deluxe' }],
    ],
    room_turnaround_rooms_list: [hotel, department, true],
    room_turnaround_summary: [hotel, department, today],
    room_turnaround_task_start: [hotel, ids.room, 'departure'],
    room_turnaround_task_update: [hotel, ids.task, 'pause'],
    room_turnaround_tasks_list: [hotel, department, today, null, null, 10],
    sales_account_save: [hotel, department, null, ids.salesAccount, 1, 'archive'],
    sales_accounts_list: [hotel, department, 'all', null, '', null, 10],
    sales_activities_list: [hotel, ids.salesAccount, null, null, 10],
    sales_activity_log: [
      hotel,
      ids.salesAccount,
      null,
      { type: 'call', occurredOn: today, summary: 'Called' },
      key,
    ],
    sales_deal_save: [hotel, deal(ids.salesAccount), ids.deal, 1],
    sales_deals_list: [hotel, department, 'all', null, 'any', '', null, 10],
    sales_entry_report: [hotel, department, today.slice(0, 8) + '01'],
    sales_summary: [hotel, department],
    vault_admin_owned_accounts: [users.manager],
    vault_admin_transfer_accounts: [users.manager, users.deputy],
    vault_list_accounts: [hotel, department, 'all', '', null, 10],
    vault_list_audit: [hotel, department, 10],
    vault_list_shares: [hotel, ids.vaultAccount],
    vault_set_department_share: [hotel, ids.vaultAccount, otherDepartment, 1, 'grant'],
    vault_set_share: [hotel, ids.vaultAccount, 'deputy@example.com', 1, 'grant'],
    vault_transfer_owner: [hotel, ids.vaultAccount, 'deputy@example.com', 1, false],
    vault_write_metadata: [hotel, department, null, ids.vaultAccount, 1, 'archive'],
    vehicle_list_inspections: [hotel, ids.vehicle, null, 10],
    vehicle_list_units: [hotel, department, 'all', '', null, 10],
    vehicle_record_inspection: [hotel, ids.vehicle, inspection, key],
    vehicle_save_unit: [hotel, department, null, ids.vehicle, 1, 'archive'],
    workstel_admin_list_audit: [10],
    workstel_admin_list_users: [],
    workstel_admin_set_department_access: [
      users.deputy,
      otherDepartment,
      { enabled: true, canRead: true, canWrite: false, canArchive: false, canAudit: false },
      { documents: 'read' },
    ],
    workstel_admin_set_developer: [users.deputy, true],
    workstel_admin_set_membership: [
      users.deputy,
      otherDepartment,
      { enabled: true, canRead: true, canWrite: false, canArchive: false, canAudit: false },
    ],
    workstel_admin_set_module_level: [users.deputy, department, 'documents', 'read'],
    workstel_list_modules: [],
    workstel_module_access: [],
    workstel_profile_get: [],
    workstel_profile_save: [{ displayName: 'Name', jobTitle: '', extension: '', locale: null }],
    workstel_session: [],
    workstel_set_module_enabled: ['documents', false],
  };
}

/** The record and valid new values for every function that saves, archives and restores. */
function saveInputs(ids: Ids, today: string): Record<string, [string, Row]> {
  return {
    ac_care_unit_save: [ids.acUnit, { code: 'AC-9', location: 'Room 9', area: 'Floor 1' }],
    bin_card_save_item: [
      ids.item,
      { code: 'TOWEL', name: 'Towel', unit: 'pcs', location: '', minQuantity: 0 },
    ],
    casual_attendance_save_person: [ids.person, person('Sari', today)],
    checklist_save_list: [ids.checklist, { name: 'Night', items: [{ text: 'Lock the store' }] }],
    documents_save: [ids.document, documentLink('Checklist')],
    room_turnaround_room_save: [ids.room, { roomNumber: '109', floor: '1', roomType: 'Suite' }],
    sales_account_save: [ids.salesAccount, { name: 'PT Baru', type: 'corporate' }],
    vault_write_metadata: [ids.vaultAccount, { name: 'Supplier', username: 'purchasing' }],
    vehicle_save_unit: [ids.vehicle, { name: 'Van', plateNumber: 'B 9 XY' }],
  };
}

/** The scopes an account may send for its own department, mixed with IDs of another one. */
const ownScopes: [string, Record<string, string | null>][] = [
  [users.outsider, { [hotel]: otherHotel }],
  [users.outsider, { [department]: foreignDepartment }],
  [users.outsider, { [hotel]: otherHotel, [department]: foreignDepartment }],
  [users.colleague, { [department]: otherDepartment }],
  // No department means every department the caller may read.
  [users.outsider, { [hotel]: otherHotel, [department]: null }],
  [users.colleague, { [department]: null }],
];
const inScope = (args: unknown[], swaps: Record<string, string | null>) =>
  args.map((arg) => (String(arg) in swaps ? swaps[String(arg)] : arg));

test('every table and server function follows the access and audit rules', async (t) => {
  const db = new PGlite();
  const all = async <T>(sql: string, args: unknown[] = []) => (await db.query<T>(sql, args)).rows;
  try {
    await db.exec(
      `create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key,email text unique,raw_app_meta_data jsonb not null default '{}',raw_user_meta_data jsonb not null default '{}',created_at timestamptz default now(),last_sign_in_at timestamptz,banned_until timestamptz);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to anon,authenticated;
       -- Supabase opens every new table and function in public; a migration has to close it again.
       alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
       alter default privileges in schema public grant all on functions to anon,authenticated,service_role;
       alter default privileges in schema public grant all on sequences to anon,authenticated,service_role;`,
    );
    for (const file of (await readdir('supabase/migrations')).sort())
      await db.exec(await readFile('supabase/migrations/' + file, 'utf8'));

    /** Runs as a browser session: the authenticated role with this account ('' is no account). The
     *  sign-in is recent unless a time is given. */
    const as = async (user: string, signedInAt = Math.floor(Date.now() / 1000)) => {
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [user]);
      await db.query("select set_config('request.jwt.claims',$1,false)", [
        JSON.stringify({ amr: [{ method: 'password', timestamp: signedInAt }] }),
      ]);
      await db.exec('set role authenticated');
    };
    const rpc = async (name: string, args: unknown[]) =>
      (
        await all<{ r: RpcResult }>(
          `select public.${name}(${args.map((_, i) => '$' + (i + 1)).join(',')}) as r`,
          args,
        )
      )[0].r;

    await t.test('SEC-05: anonymous visitors can run no function', async () => {
      const open = await all<{ f: string }>(
        `select p.oid::regprocedure::text as f from pg_proc p
         where p.pronamespace='public'::regnamespace and has_function_privilege('anon',p.oid,'execute')`,
      );
      assert.deepEqual(open, []);
    });

    await t.test('SEC-02: only the reviewed functions are left to the backend', async () => {
      const closed = await all<{ f: string }>(
        `select p.proname as f from pg_proc p where p.pronamespace='public'::regnamespace
          and not has_function_privilege('authenticated',p.oid,'execute') order by p.proname`,
      );
      assert.deepEqual(
        closed.map((row) => row.f),
        backendOnly,
      );
    });

    // Supabase gives the backend's service_role every table in public, so that is not checked.
    await t.test('SEC-02: clients reach data through functions only', async () => {
      const grants = await all(
        `select r.role, c.oid::regclass::text as relation, p.privilege
         from pg_class c, unnest($1::text[]) r(role),
          unnest(array['select','insert','update','delete','truncate']) p(privilege)
         where c.relnamespace in ('public'::regnamespace,'workstel_private'::regnamespace)
          and c.relkind in ('r','p','v','m','f') and has_table_privilege(r.role,c.oid,p.privilege)
          and (r.role<>'service_role' or c.relnamespace<>'public'::regnamespace)`,
        [roles],
      );
      assert.deepEqual(grants, [], 'no direct table access');
      const columnGrants = await all(
        `select grantee, table_name, column_name from information_schema.column_privileges
         where table_schema in ('public','workstel_private') and grantee in ('anon','authenticated','service_role','PUBLIC')
          and (grantee<>'service_role' or table_schema<>'public')`,
      );
      assert.deepEqual(columnGrants, [], 'no direct column access');
      const withoutRls = await all<{ relation: string }>(
        `select c.oid::regclass::text as relation from pg_class c
         where c.relnamespace in ('public'::regnamespace,'workstel_private'::regnamespace)
          and c.relkind in ('r','p') and not c.relrowsecurity`,
      );
      // The migration list holds no hotel data and no client role can reach its schema.
      assert.deepEqual(
        withoutRls.map((row) => row.relation),
        ['workstel_private.schema_migrations'],
      );
      const privateSchema = await all(
        "select r.role from unnest($1::text[]) r(role) where has_schema_privilege(r.role,'workstel_private','usage,create')",
        [roles],
      );
      assert.deepEqual(privateSchema, [], 'the private schema stays closed');
    });

    await t.test('SEC-02: server functions run with a fixed, empty search path', async () => {
      const unsafe = await all(
        `select p.oid::regprocedure::text as f from pg_proc p
         where p.pronamespace in ('public'::regnamespace,'workstel_private'::regnamespace)
          and (p.prosecdef or p.pronamespace='public'::regnamespace)
          and not (p.prosecdef and coalesce(p.proconfig,'{}') @> array['search_path=""'])`,
      );
      assert.deepEqual(unsafe, []);
    });

    await t.test('SEC-03: signed-in users cannot name the acting account', async () => {
      const forged = await all(
        `select p.oid::regprocedure::text as f, a.name from pg_proc p, unnest(p.proargnames) a(name)
         where p.pronamespace='public'::regnamespace and has_function_privilege('authenticated',p.oid,'execute')
          and a.name ~* 'actor|caller|created_by|updated_by|on_behalf'`,
      );
      assert.deepEqual(forged, []);
    });

    await t.test('SEC-08: server functions never return database error text', async () => {
      const leaking = await all(
        `select p.oid::regprocedure::text as f from pg_proc p
         where p.pronamespace in ('public'::regnamespace,'workstel_private'::regnamespace)
          and p.prosrc ~* 'sqlerrm|stacked[[:space:]]+diagnostics|message_text|pg_exception'`,
      );
      assert.deepEqual(leaking, []);
    });

    await t.test('SEC-10: an audit event has every required field and no free text', async () => {
      const columns = await all<{ name: string; nullable: string; fallback: string | null }>(
        `select column_name as name, is_nullable as nullable, column_default as fallback
         from information_schema.columns
         where table_schema='workstel_private' and table_name='audit_events' order by column_name`,
      );
      // A new column needs a review: details and messages are where secrets leak into an audit.
      assert.deepEqual(
        columns.map((column) => column.name),
        [
          'action',
          'actor_database_role',
          'actor_id',
          'correlation_id',
          'department_id',
          'hotel_id',
          'id',
          'occurred_at',
          'outcome',
          'resource_id',
          'target_user_id',
        ],
      );
      const required = columns.filter((column) => column.nullable === 'NO').map((c) => c.name);
      for (const name of ['action', 'outcome', 'occurred_at', 'correlation_id'])
        assert.ok(required.includes(name), name + ' is required');
      for (const name of ['occurred_at', 'correlation_id'])
        assert.ok(columns.find((c) => c.name === name)!.fallback, name + ' is set by the server');
    });

    await t.test('SEC-11: only the known readers use the audit table', async () => {
      const readers = await all<{ f: string }>(
        `select p.proname as f from pg_proc p
         where p.pronamespace in ('public'::regnamespace,'workstel_private'::regnamespace)
          and p.prosrc ~* '(from|join|using|,)[[:space:]]*workstel_private[.]audit_events' order by 1`,
      );
      // vault_secret_prepare only counts requests for its rate limit.
      assert.deepEqual(
        readers.map((row) => row.f),
        ['vault_list_audit', 'vault_secret_prepare', 'workstel_admin_list_audit'],
      );
    });

    // Two hotels. Every account below holds full rights, but only where its comment says.
    await db.query(
      `insert into auth.users(id,email) select id::uuid, name||'@example.com' from unnest($1::text[],$2::text[]) u(name,id)`,
      [Object.keys(users), Object.values(users)],
    );
    await db.query("insert into public.workstel_hotels values ($1,'Hotel A'),($2,'Hotel B')", [
      hotel,
      otherHotel,
    ]);
    await db.query(
      `insert into public.workstel_departments(id,hotel_id,code,name)
       values ($1,$4,'front-office','Front Office'),($2,$4,'sales','Sales'),($3,$5,'front-office','Front Office')`,
      [department, otherDepartment, foreignDepartment, hotel, otherHotel],
    );
    await db.exec('update workstel_private.installed_modules set enabled=true');
    for (const [user, hotelId, departmentId] of [
      [users.manager, hotel, department],
      [users.deputy, hotel, department],
      [users.colleague, hotel, otherDepartment],
      [users.outsider, otherHotel, foreignDepartment],
      [users.suspended, hotel, department],
      [users.paused, hotel, department],
    ]) {
      await db.query(
        'insert into workstel_private.staff_access(user_id,hotel_id,department_id,can_read,can_write,can_archive,can_audit) values ($1,$2,$3,true,true,true,true)',
        [user, hotelId, departmentId],
      );
      await db.query(
        'insert into workstel_private.module_access(user_id,hotel_id,department_id,module_id,can_read,can_write,can_manage) select $1,$2,$3,module_id,true,true,true from workstel_private.installed_modules',
        [user, hotelId, departmentId],
      );
    }
    await db.query('update workstel_private.staff_access set enabled=false where user_id=$1', [
      users.suspended,
    ]);
    await db.query('update workstel_private.module_access set enabled=false where user_id=$1', [
      users.paused,
    ]);
    await db.query('insert into workstel_private.platform_admins(user_id) values ($1)', [
      users.manager,
    ]);

    const today = (
      await all<{ d: string }>(
        "select to_char((now() at time zone 'Asia/Jakarta')::date,'YYYY-MM-DD') as d",
      )
    )[0].d;
    const create = async (name: string, args: unknown[]) => {
      const result = await rpc(name, args);
      assert.equal(result.error, undefined, name + ' creates test data');
      return String(result.data!.id);
    };

    /** Answers to every call without a record ID; the change each call makes is undone. */
    const overviewCalls = Object.entries(
      validCalls(new Proxy({}, { get: () => 'RECORD' }) as Ids, today),
    ).filter(([, args]) => !JSON.stringify(args).includes('RECORD'));
    const overviews = async (user: string, swaps: Record<string, string | null> = {}) => {
      const answers: Row = {};
      for (const [name, args] of overviewCalls) {
        await db.exec('reset role;begin');
        await as(user);
        const { data, error } = await rpc(name, inScope(args, swaps));
        answers[name] = data ?? error;
        await db.exec('rollback');
      }
      return answers;
    };
    // Taken while `department` is still empty, and compared once it holds records.
    const emptyForManager = await overviews(users.manager);
    const emptyForOthers: Row[] = [];
    for (const [user, swaps] of ownScopes) emptyForOthers.push(await overviews(user, swaps));

    await as(users.manager);
    const scope = [hotel, department];
    const ids: Ids = {
      acUnit: await create('ac_care_unit_save', [
        ...scope,
        { code: 'AC-1', location: 'Lobby', area: 'Floor 1' },
        null,
        null,
        'save',
      ]),
      item: await create('bin_card_save_item', [
        ...scope,
        { code: 'SOAP', name: 'Soap', unit: 'pcs', location: '', minQuantity: 0 },
      ]),
      person: await create('casual_attendance_save_person', [...scope, person('Rina', today)]),
      newPerson: await create('casual_attendance_save_person', [...scope, person('Budi', today)]),
      checklist: await create('checklist_save_list', [
        ...scope,
        { name: 'Morning', items: [{ text: 'Sweep' }, { text: 'Wipe' }, { text: 'Water' }] },
      ]),
      document: await create('documents_save', [...scope, documentLink('SOP')]),
      room: await create('room_turnaround_room_save', [
        ...scope,
        { roomNumber: '101', floor: '1', roomType: 'Deluxe' },
      ]),
      busyRoom: await create('room_turnaround_room_save', [
        ...scope,
        { roomNumber: '102', floor: '1', roomType: 'Deluxe' },
      ]),
      salesAccount: await create('sales_account_save', [
        ...scope,
        { name: 'PT Maju Jaya', type: 'corporate' },
      ]),
      vaultAccount: await create('vault_write_metadata', [
        ...scope,
        { name: 'Extranet', username: 'front-office' },
      ]),
      vehicle: await create('vehicle_save_unit', [
        ...scope,
        { name: 'Shuttle', plateNumber: 'B 1234 XY' },
      ]),
    };
    const lists = (await rpc('checklist_get_day', scope)).data as { items: { id: string }[] }[];
    [ids.checklistItem, ids.checklistProblem, ids.checklistDone] = lists[0].items.map(
      (item) => item.id,
    );
    await rpc('checklist_set_item', [
      hotel,
      ids.checklist,
      today,
      ids.checklistProblem,
      'issue',
      'The mirror is broken',
      0,
    ]);
    await rpc('checklist_set_item', [
      hotel,
      ids.checklist,
      today,
      ids.checklistDone,
      'done',
      '',
      0,
    ]);
    // Done by a third person, because nobody checks their own work.
    await db.exec('reset role');
    await db.query(
      'update public.checklist_entries set done_by=$1,updated_by=$1 where item_id=$2',
      [users.paused, ids.checklistDone],
    );
    await as(users.manager);
    ids.deal = await create('sales_deal_save', [hotel, deal(ids.salesAccount)]);
    await create('sales_activity_log', [
      hotel,
      ids.salesAccount,
      null,
      { type: 'call', occurredOn: today, summary: 'First call' },
      '88888888-8888-4888-8888-888888888888',
    ]);
    await create('casual_attendance_mark', [hotel, ids.person, today, 'leave', null, '']);
    // The manager starts a task below, and an attendant has one open task at a time.
    await as(users.deputy);
    ids.doneTask = await create('room_turnaround_task_start', [hotel, ids.room, 'make-up']);
    await create('room_turnaround_task_update', [hotel, ids.doneTask, 'finish']);
    ids.task = await create('room_turnaround_task_start', [hotel, ids.busyRoom, 'departure']);

    await t.test('SEC-03: totals and reports count no record of another scope', async () => {
      // The manager's answers change, so there is something to count. These ones cannot: they
      // change a setting, or answer about accounts and settings instead of hotel records.
      const forManager = await overviews(users.manager);
      const unchanged = Object.keys(forManager).filter(
        (name) => JSON.stringify(forManager[name]) === JSON.stringify(emptyForManager[name]),
      );
      assert.deepEqual(unchanged, [
        'ac_care_area_member_set',
        'ac_care_units_import',
        'casual_attendance_redeem_link_code',
        'casual_attendance_save_settings',
        'casual_attendance_self_mark',
        'casual_attendance_self_status',
        'casual_attendance_settings',
        'room_turnaround_rooms_import',
        'workstel_admin_list_audit',
        'workstel_admin_list_users',
        'workstel_admin_set_department_access',
        'workstel_admin_set_developer',
        'workstel_admin_set_membership',
        'workstel_admin_set_module_level',
        'workstel_list_modules',
        'workstel_module_access',
        'workstel_profile_get',
        'workstel_profile_save',
        'workstel_session',
        'workstel_set_module_enabled',
      ]);
      for (const [index, [user, swaps]] of ownScopes.entries())
        assert.deepEqual(await overviews(user, swaps), emptyForOthers[index]);
    });

    const calls = validCalls(ids, today);
    const inputs = saveInputs(ids, today);
    const cases: Call[] = [
      ...Object.entries(calls).map(([name, args]) => ({
        name,
        args,
        action: args.at(-1) === 'archive' ? 'archive' : undefined,
      })),
      { name: 'sales_deal_save', args: [hotel, deal(ids.salesAccount)], action: 'create' },
      // The archive call of each of these is in validCalls.
      ...Object.entries(inputs).flatMap(([name, [id, input]]) => [
        { name, args: [...scope, input], action: 'create' },
        { name, args: [...scope, input, id, 1, 'save'], action: 'update' },
        { name, args: [...scope, null, id, 2, 'restore'], action: 'restore', first: calls[name] },
      ]),
    ];
    const auditSince = (count: number) =>
      all<AuditRow>(
        'select action,outcome,actor_id,hotel_id from workstel_private.audit_events order by occurred_at,id offset $1',
        [count],
      );
    const auditCount = async () =>
      (await all<{ n: number }>('select count(*)::int as n from workstel_private.audit_events'))[0]
        .n;

    await t.test('every function for signed-in users is covered by this file', async () => {
      await db.exec('reset role');
      const callable = await all<{ f: string }>(
        `select p.proname as f from pg_proc p where p.pronamespace='public'::regnamespace
          and has_function_privilege('authenticated',p.oid,'execute') order by p.proname`,
      );
      assert.deepEqual(
        callable.map((row) => row.f).sort(),
        Object.keys(calls).sort(),
        'add a new function to validCalls, or remove the old one',
      );
      assert.deepEqual(
        Object.keys(calls).filter((name) => calls[name].at(-1) === 'archive'),
        Object.keys(inputs),
        'add a function that archives records to saveInputs',
      );
    });

    /** Everything stored except the audit itself and the counter of wrong link codes. */
    const storedData = async () => {
      await db.exec('reset role');
      const tables = await all<{ t: string }>(
        `select c.oid::regclass::text as t from pg_class c
         where c.relnamespace in ('public'::regnamespace,'workstel_private'::regnamespace) and c.relkind='r'
          and c.relname not in ('audit_events','casual_attendance_link_attempts') order by 1`,
      );
      const content: Record<string, string> = {};
      for (const { t: table } of tables)
        content[table] = (
          await all<{ rows: string }>(
            `select coalesce(string_agg(x::text,E'\\n' order by x::text),'') as rows from ${table} x`,
          )
        )[0].rows;
      return content;
    };
    const refuses = async (user: string, refused: Call[]) => {
      const before = await storedData();
      for (const { name, args } of refused) {
        await db.exec('reset role');
        const count = await auditCount();
        await as(user);
        const result = await rpc(name, args);
        assert.ok(result.error, name + ' must refuse');
        assert.equal(result.data, undefined, name + ' returns nothing with a refusal');
        if (!needsLink.includes(name) && !callerOnly.includes(name))
          assert.equal(result.error, 'ACCESS_DENIED', name);
        await db.exec('reset role');
        const events = await auditSince(count);
        // Without an account there is no actor to record for the caller's own data.
        if (!user && (callerOnly.includes(name) || needsLink.includes(name))) continue;
        assert.equal(events.length, 1, name + ' records the refusal');
        assert.equal(events[0].outcome, 'denied', name);
        assert.equal(events[0].actor_id, user || null, name + ' records the real caller');
        if (args[0] === hotel) assert.equal(events[0].hotel_id, hotel, name);
      }
      assert.deepEqual(await storedData(), before, 'refused calls change nothing');
    };
    const guarded = cases.filter(({ name }) => !callerOnly.includes(name));

    for (const [who, user] of [
      ['without any grant', users.stranger],
      ['with every grant at another hotel', users.outsider],
      ['with every grant in another department', users.colleague],
      ['with a membership that is switched off', users.suspended],
    ])
      await t.test(`SEC-02, SEC-09: an account ${who} is refused and audited`, () =>
        refuses(user, guarded),
      );

    await t.test('SEC-02, SEC-09: module grants that are switched off open no module', () =>
      refuses(
        users.paused,
        guarded.filter(({ name }) => !/^(vault|workstel)_/.test(name)),
      ),
    );

    await t.test('SEC-02, SEC-09: owner and developer functions refuse a department member', () =>
      refuses(
        users.deputy,
        // Every member may create a Vault account of their own.
        guarded.filter(
          ({ name, action }) => ownerOrDeveloperOnly.test(name) && action !== 'create',
        ),
      ),
    );

    await t.test('SEC-02: read rights change nothing, write rights manage nothing', async () => {
      /** The calls that change stored data when the deputy has only these rights. */
      const changes = async (canWrite: boolean) => {
        await db.exec('reset role;begin');
        await db.query(
          'update workstel_private.module_access set can_write=$2,can_manage=false where user_id=$1',
          [users.deputy, canWrite],
        );
        await db.query(
          'update workstel_private.staff_access set can_write=$2,can_archive=false where user_id=$1',
          [users.deputy, canWrite],
        );
        const changed: string[] = [];
        for (const { name, args, action, first } of guarded) {
          await db.exec('reset role;savepoint before_call');
          await as(users.manager);
          if (first) assert.equal((await rpc(name, first)).error, undefined, name);
          const before = JSON.stringify(await storedData());
          await as(users.deputy);
          await rpc(name, args);
          if (JSON.stringify(await storedData()) !== before)
            changed.push(action ? name + ' ' + action : name);
          await db.exec('reset role;rollback to before_call');
        }
        await db.exec('rollback');
        return changed.sort();
      };
      assert.deepEqual(await changes(false), []);
      // Daily work. room_turnaround_task_start is also allowed, but the deputy has an open task.
      assert.deepEqual(await changes(true), [
        'ac_care_complaint_record',
        'ac_care_service_record',
        'ac_care_work_set',
        'bin_card_record_entry',
        'casual_attendance_mark',
        'checklist_check_item',
        'checklist_set_item',
        'checklist_solve_problem',
        'documents_save create',
        'documents_save update',
        'room_turnaround_task_update',
        'sales_account_save create',
        'sales_account_save update',
        'sales_activity_log',
        'sales_deal_save',
        'sales_deal_save create',
        'vault_write_metadata create',
        'vehicle_record_inspection',
      ]);
    });

    await t.test('SEC-05: a request without an account is refused everywhere', () =>
      refuses('', cases),
    );

    await t.test('SEC-03: functions about the caller never show another scope', async () => {
      const foreign = [department, ...Object.values(ids), users.manager, 'manager@example.com'];
      for (const user of [users.stranger, users.outsider, users.colleague, users.suspended])
        for (const name of callerOnly) {
          await db.exec('begin');
          await as(user);
          const answer = JSON.stringify(await rpc(name, calls[name]));
          await db.exec('rollback');
          for (const value of foreign) assert.ok(!answer.includes(value), name);
        }
      await as(users.paused);
      assert.deepEqual((await rpc('workstel_module_access', [])).data, []);
    });

    const allowed = cases.filter(({ name }) => !needsLink.includes(name));
    // Also proves the refusals above come from missing access and not from a bad argument.
    await t.test(
      'SEC-09, SEC-10: the same calls succeed for the manager and are audited',
      async () => {
        for (const { name, args, first } of allowed) {
          await db.exec('reset role;begin');
          await as(users.manager);
          if (first) assert.equal((await rpc(name, first)).error, undefined, name);
          await db.exec('reset role');
          const count = await auditCount();
          await as(users.manager);
          const result = await rpc(name, args);
          assert.equal(result.error, undefined, name);
          await db.exec('reset role');
          const events = await auditSince(count);
          await db.exec('rollback');
          if (readsWithoutAudit.includes(name)) continue;
          assert.ok(events.length > 0, name + ' records its success');
          for (const event of events) {
            assert.equal(event.outcome, 'success', name);
            assert.equal(event.actor_id, users.manager, name);
            if (args[0] === hotel) assert.equal(event.hotel_id, hotel, name);
          }
        }
      },
    );

    await t.test('SEC-23: an old sign-in cannot give access', async () => {
      const hourAgo = Math.floor(Date.now() / 1000) - 3600;
      const asked: string[] = [];
      for (const { name, args, first } of allowed) {
        await db.exec('reset role;begin');
        await as(users.manager);
        if (first) assert.equal((await rpc(name, first)).error, undefined, name);
        const before = await storedData();
        await as(users.manager, hourAgo);
        const { error } = await rpc(name, args);
        if (error) {
          assert.equal(error, 'REAUTH_REQUIRED', name);
          assert.deepEqual(await storedData(), before, name + ' changes nothing');
          asked.push(name);
        }
        await db.exec('reset role;rollback');
      }
      // A new function that gives access belongs in this list.
      assert.deepEqual([...new Set(asked)].sort(), [
        'vault_admin_transfer_accounts',
        'vault_set_department_share',
        'vault_set_share',
        'vault_transfer_owner',
        'workstel_admin_set_department_access',
        'workstel_admin_set_developer',
        'workstel_admin_set_membership',
        'workstel_admin_set_module_level',
      ]);
    });

    await t.test('SEC-16: newer module events never push platform events out', async () => {
      await db.exec('reset role;begin');
      await db.query(
        `insert into workstel_private.audit_events(actor_id,hotel_id,department_id,action,outcome,occurred_at)
         select $1,$2,$3,a.action,'success',now()+n*interval '1 second' from unnest(array['vault.list','platformish.read','session.access','staff.accessory.read']) a(action), generate_series(1,110) n`,
        [users.manager, hotel, department],
      );
      await as(users.manager);
      const events = (await rpc('workstel_admin_list_audit', [100])).data!;
      await db.exec('rollback');
      assert.ok(events.length > 0);
      assert.ok(
        events.every((event) =>
          /^(?:platform|staff\.access|staff\.module-access)\./.test(String(event.action)),
        ),
      );
    });

    await t.test(
      'SEC-18: a password opens only for active staff, and only its owner saves it',
      async () => {
        const now = Math.floor(Date.now() / 1000);
        const secret = async (name: string, args: unknown[]) => {
          await db.exec('reset role;set role service_role');
          return rpc(name, args);
        };
        const access = async (user: string) => {
          const { error } = await secret('vault_secret_prepare', [
            user,
            ids.vaultAccount,
            'reveal',
            now,
          ]);
          const release = await secret('vault_secret_finish_reveal', [
            user,
            ids.vaultAccount,
            2,
            1,
            now,
          ]);
          assert.equal(release.error, error, 'both steps of a reveal agree');
          return error ?? 'open';
        };
        /** Both steps of saving a password; what they store is undone. */
        const save = async (user: string, authTime = now) => {
          await db.exec('reset role;savepoint before_save');
          const { error } = await secret('vault_secret_prepare', [
            user,
            ids.vaultAccount,
            'write',
            authTime,
          ]);
          await db.exec('reset role');
          const count = await auditCount();
          const commit = await secret('vault_secret_commit', [
            user,
            ids.vaultAccount,
            2,
            1,
            crypto.randomUUID(),
            'workstel:aesgcm:v1:k1:YWJj',
            authTime,
          ]);
          assert.equal(commit.error, error, 'both steps of a save agree');
          await db.exec('reset role');
          const events = await auditSince(count);
          await db.exec('rollback to before_save');
          if (error !== 'REAUTH_REQUIRED')
            assert.deepEqual(
              events.map((event) => [event.action, event.outcome, event.actor_id]),
              [['vault.secret.write', error ? 'denied' : 'success', user]],
            );
          return error ?? 'saved';
        };
        const staff = (change: string, user: string) =>
          db.query('update workstel_private.staff_access set ' + change + ' where user_id=$1', [
            user,
          ]);

        await db.exec('reset role;begin');
        const stored = await secret('vault_secret_commit', [
          users.manager,
          ids.vaultAccount,
          1,
          0,
          crypto.randomUUID(),
          'workstel:aesgcm:v1:k1:YWJj',
          now,
        ]);
        assert.equal(stored.error, undefined);
        await db.exec('reset role');
        // Shared with the deputy by name, and with the whole department of the colleague. A share
        // with someone at another hotel cannot be made; it stands for staff who moved there.
        await db.query(
          'insert into workstel_private.vault_shares(account_id,recipient_id,granted_by) values ($1,$2,$4),($1,$3,$4)',
          [ids.vaultAccount, users.deputy, users.outsider, users.manager],
        );
        await db.query(
          'insert into workstel_private.vault_department_shares(account_id,department_id,granted_by) values ($1,$2,$3)',
          [ids.vaultAccount, otherDepartment, users.manager],
        );
        assert.equal(await access(users.manager), 'open');
        assert.equal(await access(users.deputy), 'open');
        assert.equal(await access(users.colleague), 'open');
        assert.equal(await access(users.outsider), 'ACCESS_DENIED');
        assert.equal(await access(users.suspended), 'ACCESS_DENIED');

        assert.equal(await save(users.manager), 'saved');
        assert.equal(await save(users.manager, now - 3600), 'REAUTH_REQUIRED');
        for (const user of [users.deputy, users.colleague, users.outsider, users.suspended])
          assert.equal(await save(user), 'ACCESS_DENIED');
        for (const change of ['enabled=false', 'can_write=false']) {
          await db.exec('reset role;savepoint before_change');
          await staff(change, users.manager);
          assert.equal(await save(users.manager), 'ACCESS_DENIED', change);
          await db.exec('reset role;rollback to before_change');
        }

        for (const user of [users.manager, users.deputy, users.colleague])
          for (const change of ['enabled=false', 'can_read=false']) {
            await db.exec('reset role;savepoint before_change');
            await staff(change, user);
            assert.equal(await access(user), 'ACCESS_DENIED', change);
            await db.exec('reset role;rollback to before_change');
          }
        // A share with a department ends with the membership of that department.
        await db.query(
          'insert into workstel_private.staff_access(user_id,hotel_id,department_id,can_read) values ($1,$2,$3,true)',
          [users.colleague, hotel, department],
        );
        assert.equal(await access(users.colleague), 'open');
        await db.exec('reset role');
        await db.query(
          'update workstel_private.staff_access set enabled=false where user_id=$1 and department_id=$2',
          [users.colleague, otherDepartment],
        );
        assert.equal(await access(users.colleague), 'ACCESS_DENIED');
        await db.exec('reset role');
        // An owner who moved to another hotel keeps nothing here, not even the right to write.
        await db.query('delete from workstel_private.module_access where user_id=$1', [
          users.manager,
        ]);
        await db.query(
          'update workstel_private.staff_access set hotel_id=$2,department_id=$3 where user_id=$1',
          [users.manager, otherHotel, foreignDepartment],
        );
        assert.equal(await access(users.manager), 'ACCESS_DENIED');
        assert.equal(await save(users.manager), 'ACCESS_DENIED');
        await db.exec('rollback');
      },
    );

    await t.test('SEC-19: audit permission and the developer role open no account', async () => {
      await db.exec('reset role;begin');
      await db.query('insert into workstel_private.platform_admins(user_id) values ($1)', [
        users.deputy,
      ]);
      const reveal = async (user: string) => {
        await db.exec('reset role;set role service_role');
        return rpc('vault_secret_prepare', [
          user,
          ids.vaultAccount,
          'reveal',
          Math.floor(Date.now() / 1000),
        ]);
      };
      await as(users.deputy);
      assert.equal((await rpc('vault_list_audit', [hotel, department, 10])).error, undefined);
      assert.equal((await rpc('workstel_admin_list_audit', [10])).error, undefined);
      assert.deepEqual((await rpc('vault_list_accounts', calls.vault_list_accounts)).data, []);
      assert.equal((await reveal(users.deputy)).error, 'ACCESS_DENIED');
      // The owner passes the access check; this account simply has no stored password yet.
      assert.notEqual((await reveal(users.manager)).error, 'ACCESS_DENIED');
      await db.exec('rollback');
    });

    await t.test(
      'SEC-12: nothing succeeds or is saved when the audit cannot be stored',
      async () => {
        await db.exec(
          `reset role;create function workstel_private.simulate_audit_failure() returns trigger language plpgsql as $$begin raise exception 'Audit unavailable';end$$;
         create trigger test_fail_audit before insert on workstel_private.audit_events for each row execute function workstel_private.simulate_audit_failure();`,
        );
        const before = await storedData();
        for (const { name, args, first } of allowed) {
          // A restore needs an archived record, and archiving is what fails here.
          if (first || readsWithoutAudit.includes(name)) continue;
          await as(users.manager);
          await assert.rejects(() => rpc(name, args), /Audit unavailable/, name);
        }
        assert.deepEqual(await storedData(), before);
        await db.exec('drop trigger test_fail_audit on workstel_private.audit_events');
      },
    );

    // Runs last: these callers may add records to their own department along the way.
    await t.test('SEC-03: an own scope opens no record of another one', async () => {
      const before = await storedData();
      const records = [department, ...Object.values(ids)];
      for (const [user, swaps] of ownScopes)
        for (const { name, args } of guarded) {
          await as(user);
          const result = await rpc(name, inScope(args, swaps));
          // An audit reader shows callers their own refused attempts, with the ID they sent.
          const shown = Array.isArray(result.data)
            ? result.data.map((row) =>
                row.actor_id === user && row.outcome === 'denied'
                  ? { ...row, resource_id: undefined }
                  : row,
              )
            : (result.data ?? null);
          const answer = JSON.stringify(shown);
          for (const id of records)
            assert.ok(!answer.includes(id), name + ' shows a foreign record');
        }
      const after = await storedData();
      for (const [table, rows] of Object.entries(before)) {
        const old = rows.split('\n'),
          current = after[table].split('\n');
        if (rows)
          for (const row of old) assert.ok(current.includes(row), table + ' keeps its rows');
        for (const row of current.filter((entry) => !old.includes(entry)))
          for (const id of records) assert.ok(!row.includes(id), table + ' gets no foreign link');
      }
    });

    await t.test('SEC-11: stored audit events cannot be changed or removed', async () => {
      await db.exec('reset role');
      for (const sql of [
        "update workstel_private.audit_events set outcome='success'",
        'delete from workstel_private.audit_events',
        'truncate workstel_private.audit_events',
      ])
        await assert.rejects(() => db.query(sql), /append-only/, sql);
    });
  } finally {
    await db.close();
  }
});
