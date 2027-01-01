import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hasDepartmentChoice } from './department-choice';

test('the department field shows only when another department can be chosen', () => {
  assert.equal(hasDepartmentChoice([]), false);
  assert.equal(hasDepartmentChoice(['housekeeping']), false);
  assert.equal(hasDepartmentChoice(['front-office', 'engineering']), true);
  assert.equal(hasDepartmentChoice(['housekeeping'], 'housekeeping'), false);
  // A record of a department that the user does not manage can still move to one they do.
  assert.equal(hasDepartmentChoice(['housekeeping'], 'engineering'), true);
});
