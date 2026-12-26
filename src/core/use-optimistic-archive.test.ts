import assert from 'node:assert/strict';
import test from 'node:test';
import { ref } from 'vue';
import { useOptimisticArchive } from './use-optimistic-archive';
import type { ArchivableRecord } from './use-optimistic-archive';

type Row = ArchivableRecord & { name: string };
const row = (id: string, name: string): Row => ({ id, name, status: 'active', version: 1 });

/** A list page with a small server behind it: `rows` is what the page shows. */
function page() {
  let store = [row('a', 'Towels'), row('b', 'Soap'), row('c', 'Towel rack')];
  const search = ref('');
  const status = ref<'active' | 'archived' | 'all'>('active');
  const query = () =>
    store.filter(
      (entry) =>
        (status.value === 'all' || entry.status === status.value) &&
        entry.name.toLowerCase().includes(search.value),
    );
  const rows = ref<Row[]>(query());
  const state = { message: '', undo: null as (() => void) | null, reloads: 0, reject: false };
  let beforeCommit = () => {};
  const { toggle } = useOptimisticArchive<Row>({
    rows,
    statusFilter: () => status.value,
    filters: () => [status.value, search.value],
    commit: async (record, archived) => {
      beforeCommit();
      await Promise.resolve();
      const current = store.find((entry) => entry.id === record.id)!;
      if (state.reject || current.version !== record.version) throw Error('VERSION_CONFLICT');
      store = store.map((entry) =>
        entry.id === record.id
          ? { ...entry, status: archived ? 'archived' : 'active', version: entry.version + 1 }
          : entry,
      );
    },
    show: (message, undo = null) => Object.assign(state, { message, undo }),
    messages: () => ({ archived: 'archived', restored: 'restored' }),
    errorMessage: () => 'failed',
    reload: () => {
      state.reloads++;
      rows.value = query();
    },
  });
  return {
    rows,
    state,
    toggle,
    ids: () => rows.value.map((entry) => entry.id).join(''),
    /** Typing only; the results arrive later through `load`. */
    type: (text: string) => (search.value = text),
    load: () => (rows.value = query()),
    /** A new search, loaded by the page as usual. */
    find: (text: string) => {
      search.value = text;
      rows.value = query();
    },
    loadMore: (entry: Row) => {
      store = [...store, entry];
      rows.value = [...rows.value, entry];
    },
    showStatus: (value: 'active' | 'archived' | 'all') => {
      status.value = value;
      rows.value = query();
    },
    duringCommit: (run: () => void) => (beforeCommit = run),
    undo: async () => {
      state.undo!();
      await new Promise((resolve) => setTimeout(resolve));
    },
  };
}

test('archive leaves the list at once and Undo puts the row back in place', async () => {
  const list = page();
  const saving = list.toggle(list.rows.value[1]);
  assert.equal(list.ids(), 'ac');
  await saving;
  await list.undo();
  assert.equal(list.ids(), 'abc');
  assert.equal(list.rows.value[1].version, 3);
  assert.equal(list.state.message, 'restored');
  assert.equal(list.state.reloads, 0);
});

test('Undo after a new search does not add a row that does not match', async () => {
  const list = page();
  await list.toggle(list.rows.value[1]);
  list.find('towel');
  await list.undo();
  assert.equal(list.ids(), 'ac');
  assert.equal(list.state.message, 'restored');
  list.find('');
  assert.equal(list.ids(), 'abc');
});

test('Undo after a new search shows the row again when it does match', async () => {
  const list = page();
  await list.toggle(list.rows.value[0]);
  list.find('towel');
  assert.equal(list.ids(), 'c');
  await list.undo();
  assert.equal(list.ids(), 'ac');
});

test('a search typed while the archive is being saved ends with fresh results', async () => {
  const list = page();
  list.duringCommit(() => list.find('towel'));
  await list.toggle(list.rows.value[0]);
  assert.equal(list.ids(), 'c');
  assert.equal(list.state.reloads, 1);
});

test('a rejected archive puts the row back, but not into other results', async () => {
  const same = page();
  same.state.reject = true;
  await same.toggle(same.rows.value[1]);
  assert.equal(same.ids(), 'abc');
  assert.equal(same.state.message, 'failed');

  const moved = page();
  moved.state.reject = true;
  moved.duringCommit(() => moved.find('towel'));
  await moved.toggle(moved.rows.value[1]);
  assert.equal(moved.ids(), 'ac');
});

test('results that arrive after the archive count as a new list', async () => {
  const list = page();
  list.type('towel');
  await list.toggle(list.rows.value[1]);
  assert.equal(list.ids(), 'ac');
  list.load();
  await list.undo();
  assert.equal(list.ids(), 'ac');
  assert.equal(list.state.reloads, 1);
});

test('results that arrive in a list emptied by the archive count as a new list', async () => {
  const list = page();
  list.find('soap');
  list.type('towel');
  await list.toggle(list.rows.value[0]);
  assert.equal(list.ids(), '');
  list.load();
  await list.undo();
  assert.equal(list.ids(), 'ac');
});

test('a rejected archive comes back when a filter changed and changed back', async () => {
  const list = page();
  list.state.reject = true;
  list.duringCommit(() => {
    list.type('t');
    list.type('');
  });
  await list.toggle(list.rows.value[1]);
  assert.equal(list.ids(), 'abc');
  assert.equal(list.state.message, 'failed');
  assert.equal(list.state.reloads, 1);
});

test('Undo never shows a row of the old list while it is being saved', async () => {
  const list = page();
  await list.toggle(list.rows.value[1]);
  list.find('towel');
  const seen: string[] = [];
  list.duringCommit(() => seen.push(list.ids()));
  await list.undo();
  assert.deepEqual(seen, ['ac']);
});

test('loading more rows keeps the place for Undo', async () => {
  const list = page();
  await list.toggle(list.rows.value[1]);
  list.loadMore(row('d', 'Sheets'));
  await list.undo();
  assert.equal(list.ids(), 'abcd');
  assert.equal(list.state.reloads, 0);
});

test('a rejected Undo reloads the list once', async () => {
  const list = page();
  await list.toggle(list.rows.value[1]);
  list.state.reject = true;
  await list.undo();
  assert.equal(list.ids(), 'ac');
  assert.equal(list.state.message, 'failed');
  assert.equal(list.state.reloads, 1);
});

test('with every status shown, the row stays and Undo follows a status change', async () => {
  const list = page();
  list.showStatus('all');
  await list.toggle(list.rows.value[1]);
  assert.equal(list.ids(), 'abc');
  assert.equal(list.rows.value[1].status, 'archived');
  list.showStatus('archived');
  assert.equal(list.ids(), 'b');
  await list.undo();
  assert.equal(list.ids(), '');
});
