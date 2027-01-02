import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ModuleRequestError } from '../core/module-rpc';
import { departmentModules, moduleLevel, usesModule } from './access-roles';
import { createDemoUsersApi } from './demo-users-api';
import { parseDirectory } from './users-api';

const list = { vehicle: ['front-office', 'engineering'], 'sales-crm': ['sales'] };
const department = (code: string) => ({
  id: code,
  hotelId: 'h',
  hotelName: 'Hotel',
  code,
  name: code,
});
const use = { modules: ['bin-card', 'sales-crm', 'vehicle'], moduleDepartments: list };

test('MOD-33: a module without a list is used by every department', () => {
  assert.equal(usesModule(use, 'bin-card', 'accounting'), true);
  assert.equal(usesModule(use, 'vehicle', 'engineering'), true);
  assert.equal(usesModule(use, 'vehicle', 'accounting'), false);
  assert.equal(usesModule({ moduleDepartments: {} }, 'vehicle', 'accounting'), true);
});

test('MOD-33: a department shows its own modules and access that already exists', async () => {
  const modules = (code: string) => departmentModules(null, department(code), use);
  assert.deepEqual(modules('sales'), ['vault', 'bin-card', 'sales-crm']);
  assert.deepEqual(modules('front-office'), ['vault', 'bin-card', 'vehicle']);
  assert.deepEqual(modules('accounting'), ['vault', 'bin-card']);
  const [user] = (await createDemoUsersApi().list()).users;
  const granted = (level: 'read' | 'none') => ({
    ...user,
    moduleGrants: [{ moduleId: 'sales-crm', departmentId: 'accounting', level }],
  });
  assert.deepEqual(departmentModules(granted('read'), department('accounting'), use), [
    'vault',
    'bin-card',
    'sales-crm',
  ]);
  assert.deepEqual(
    departmentModules(granted('none'), department('accounting'), use),
    modules('accounting'),
  );
});

test('the directory accepts a server without the list and refuses a malformed one', () => {
  const parse = (meta: object) =>
    parseDirectory({ data: [], meta: { departments: [], modules: ['vehicle'], ...meta } })
      .moduleDepartments;
  assert.deepEqual(parse({}), {});
  assert.deepEqual(parse({ moduleDepartments: list }), list);
  for (const moduleDepartments of [[], 'vehicle', 1, { vehicle: 'sales' }, { vehicle: [1] }])
    assert.throws(
      () => parse({ moduleDepartments }),
      (error) => error instanceof ModuleRequestError && error.code === 'INVALID_RESPONSE',
      JSON.stringify(moduleDepartments),
    );
});

test('the demo refuses what the server refuses', async () => {
  const api = createDemoUsersApi();
  const { users, departments } = await api.list();
  const id = (code: string) => departments.find((d) => d.code === code)!.id;
  const level = async (code: string, moduleId: string) =>
    moduleLevel((await api.list()).users[2], id(code), moduleId);
  await assert.rejects(
    api.setModuleLevel(users[2].id, id('accounting'), 'sales-crm', 'read'),
    (error) => error instanceof ModuleRequestError && error.code === 'MODULE_NOT_IN_DEPARTMENT',
  );
  assert.equal(await level('accounting', 'sales-crm'), 'none');
  await api.setModuleLevel(users[2].id, id('accounting'), 'sales-crm', 'none');
  await api.setModuleLevel(users[2].id, id('sales'), 'sales-crm', 'write');
  assert.equal(await level('sales', 'sales-crm'), 'write');
});

test('the demo saves department access as a whole, like the server', async () => {
  const api = createDemoUsersApi();
  const { users, departments } = await api.list();
  const sales = departments.find((d) => d.code === 'sales')!.id;
  const person = async () => (await api.list()).users[2];
  const before = await person();
  const input = {
    enabled: true,
    canRead: false,
    canWrite: false,
    canArchive: false,
    canAudit: false,
  };
  await assert.rejects(
    api.setDepartmentAccess(users[2].id, sales, input, { 'sales-crm': 'read', vehicle: 'read' }),
    (error) => error instanceof ModuleRequestError && error.code === 'MODULE_NOT_IN_DEPARTMENT',
  );
  assert.deepEqual(await person(), before);
  await api.setDepartmentAccess(users[2].id, sales, input, { 'sales-crm': 'read' });
  assert.equal(moduleLevel(await person(), sales, 'sales-crm'), 'read');
  assert.equal((await person()).memberships.find((m) => m.departmentId === sales)?.enabled, true);
});
