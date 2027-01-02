import assert from 'node:assert/strict';
import { test } from 'node:test';
import { signOutMark, signOutMarkKey } from './sign-out-mark';

test('every tab of a browser sees the mark, and it holds only a state', () => {
  const saved = new Map<string, string>();
  const storage = () =>
    ({
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => void saved.set(key, value),
      removeItem: (key: string) => void saved.delete(key),
    }) as Storage;
  const [first, second] = [signOutMark(storage), signOutMark(storage)];
  assert.equal(first.get(), null);
  first.set('started');
  assert.equal(second.get(), 'started');
  first.set('failed');
  assert.deepEqual([...saved], [[signOutMarkKey, 'failed']]);
  second.set(null);
  assert.equal(first.get(), null);
  saved.set(signOutMarkKey, 'something else');
  assert.equal(first.get(), null);
});

test('a browser that refuses storage still remembers it in the tab', () => {
  const mark = signOutMark(() => {
    throw Error('Access is denied');
  });
  mark.set('failed');
  assert.equal(mark.get(), 'failed');
  mark.set(null);
  assert.equal(mark.get(), null);
});
