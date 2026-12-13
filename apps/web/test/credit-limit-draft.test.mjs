import assert from 'node:assert/strict';
import test from 'node:test';
import { creditLimitChanges, parseCreditLimit } from '../app/(tenant)/administration/credit-limit-draft.ts';

test('parseCreditLimit treats blank as null, accepts non-negative 32-bit integers, and rejects invalid inputs', () => {
  assert.equal(parseCreditLimit(''), null);
  assert.equal(parseCreditLimit('   '), null);
  assert.equal(parseCreditLimit('0'), 0);
  assert.equal(parseCreditLimit('400'), 400);
  assert.equal(parseCreditLimit('2147483647'), 2_147_483_647);

  assert.equal(parseCreditLimit('-1'), undefined);
  assert.equal(parseCreditLimit('1.5'), undefined);
  assert.equal(parseCreditLimit('abc'), undefined);
  assert.equal(parseCreditLimit('2147483648'), undefined);
});

test('creditLimitChanges detects setting, updating, and clearing limits while ignoring unchanged entries', () => {
  assert.deepEqual(creditLimitChanges(null), []);

  assert.deepEqual(creditLimitChanges({
    cycleId: 'cycle-1',
    previousLimits: { a: null, b: 100, c: 0 },
    values: { a: '  ', b: '100', c: '0' },
    pending: false,
    error: '',
  }), []);

  assert.deepEqual(creditLimitChanges({
    cycleId: 'cycle-1',
    previousLimits: { a: null, b: 100, c: null },
    values: { a: '250', b: '', c: '0' },
    pending: false,
    error: '',
  }), [
    { memberId: 'a', previousLimit: null, limit: 250 },
    { memberId: 'b', previousLimit: 100, limit: null },
    { memberId: 'c', previousLimit: null, limit: 0 },
  ]);
});
