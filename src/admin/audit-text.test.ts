import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { test } from 'node:test';
import { parseAudit } from './audit-api';
import type { AuditEvent } from './audit-api';
import { auditAccounts, auditSentence } from './audit-text';
import { demoAuditEvents } from './demo-audit';
import en from './locales/en';
import id from './locales/id';

const sample = (changes: Partial<AuditEvent>): AuditEvent => ({
  ...demoAuditEvents()[1],
  actor_name: 'Budi',
  target_name: 'Sari',
  ...changes,
});
const title = (moduleId: string) => (moduleId === 'bin-card' ? 'Bin Card' : moduleId);
const say = (changes: Partial<AuditEvent>, messages: typeof en | typeof id = en) =>
  auditSentence(sample(changes), messages, title)
    .map((part) => part.text)
    .join('');

test('events read as plain sentences with names', () => {
  assert.equal(say({}), 'Budi changed the access of Sari');
  assert.equal(say({}, id), 'Budi mengubah akses Sari');
  assert.equal(
    say({ action: 'platform.module.bin-card.disable' }, id),
    'Budi menonaktifkan Bin Card',
  );
  assert.deepEqual(
    auditSentence(sample({}), en, title).filter((part) => part.strong),
    [
      { text: 'Budi', strong: true },
      { text: 'Sari', strong: true },
    ],
  );
  // A name is data: one that looks like a placeholder is shown as typed.
  assert.equal(say({ actor_name: '{target}' }), '{target} changed the access of Sari');
});

test('a refused action never reads as done', () => {
  const denied = { outcome: 'denied' as const };
  assert.equal(
    say({ ...denied, action: 'platform.user.membership' }, id),
    'Budi mencoba mengubah akses Sari',
  );
  for (const [messages, tried] of [
    [en, ' tried to '],
    [id, ' mencoba '],
  ] as const)
    for (const action of [
      'audit.read',
      'user.list',
      'user.create',
      'user.reset-password',
      'user.block',
      'user.unblock',
      'user.membership',
      'user.module-level',
      'user.developer',
      'module.list',
      'module.switch',
    ])
      assert.ok(say({ ...denied, action: 'platform.' + action }, messages).includes(tried), action);
  assert.equal(
    say({ ...denied, action: 'platform.module.bin-card.enable' }),
    'Budi: platform.module.bin-card.enable',
  );
});

test('missing names fall back to a short ID, the operator or the action code', () => {
  assert.equal(
    say({ actor_name: null, target_name: null }),
    '11111111… changed the access of 22222222…',
  );
  assert.equal(
    say({ actor_name: null, actor_id: null }, id),
    'Operator server mengubah akses Sari',
  );
  assert.equal(
    say({ target_name: null, resource_id: null }, id),
    'Budi mengubah akses pengguna tidak dikenal',
  );
  for (const action of ['platform.new.thing', 'toString', 'constructor'])
    assert.equal(say({ action }), 'Budi: ' + action);
});

test('the account line shows who is behind a copied or invisible name', () => {
  const accounts = (changes: Partial<AuditEvent>) => auditAccounts(sample(changes), id);
  assert.equal(
    accounts({ actor_name: 'Operator server' }),
    'demo.admin@example.com → front.desk@example.com',
  );
  const event = sample({});
  assert.equal(
    accounts({ resource_id: event.actor_id, target_email: event.actor_email }),
    'demo.admin@example.com',
  );
  assert.equal(accounts({ resource_id: null, target_email: null }), 'demo.admin@example.com');
  // A deleted account keeps its short ID; the real operator has no account.
  assert.equal(accounts({ target_email: null }), 'demo.admin@example.com → 22222222…');
  assert.equal(
    accounts({ actor_id: null, actor_email: null }),
    'Operator server → front.desk@example.com',
  );
  assert.equal(accounts({ actor_email: null, target_email: null }), '');

  for (const blank of ['\u200b', '\u202e', '\u3164', ' \u2066 '])
    assert.equal(say({ actor_name: blank }), '11111111… changed the access of Sari');
  assert.equal(say({ actor_name: '\u202eBu\u200bdi' }), 'Budi changed the access of Sari');
});

test('every action the migrations write in full has a sentence', async () => {
  const actions = new Set<string>();
  for (const file of await readdir('supabase/migrations'))
    if (file.endsWith('.sql')) {
      const sql = await readFile('supabase/migrations/' + file, 'utf8');
      for (const [, action, outcome] of sql.matchAll(
        /'(platform\.[a-z.-]+[a-z])','(success|denied)'/g,
      ))
        actions.add(action + ' ' + outcome);
    }
  assert.ok(actions.size > 5);
  for (const entry of actions) {
    const [action, outcome] = entry.split(' ');
    assert.ok(!say({ action, outcome: outcome as 'success' }).includes(action), entry);
  }
});

test('the reader accepts platform-owned events only, with or without names', () => {
  const event = sample({});
  assert.deepEqual(parseAudit([event]), [event]);
  const { actor_name, actor_email, target_name, target_email, ...older } = event;
  assert.ok(actor_name && actor_email && target_name && target_email);
  assert.equal(parseAudit([older])[0].actor_name, null);
  for (const action of ['vault.list', 'session.access', 'staff.accessory', 'vehicle.unit.list'])
    assert.throws(() => parseAudit([{ ...event, action }]), { code: 'INVALID_RESPONSE' });
  assert.throws(() => parseAudit([{ ...event, actor_name: 5 }]), { code: 'INVALID_RESPONSE' });
});
