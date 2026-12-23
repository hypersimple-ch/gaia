import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cycleDay, dateInList, dateInSentence, dayInList, dayInSentence, timeOfDay, writtenNumber, writtenPercent } from '../src/format.js';

// A no-break space (U+00A0): a number is never cut between two lines.
test('thousands are separated by a no-break space (U+00A0), whatever the size of the number', () => {
  assert.equal(writtenNumber(0), '0');
  assert.equal(writtenNumber(999), '999');
  assert.equal(writtenNumber(1000), '1\u00a0000');
  assert.equal(writtenNumber(12000), '12\u00a0000');
  assert.equal(writtenNumber(131072), '131\u00a0072');
  assert.equal(writtenNumber(1000000), '1\u00a0000\u00a0000');
  assert.equal(writtenNumber(2147483647), '2\u00a0147\u00a0483\u00a0647');
});

test('decimals keep their comma, up to the six of a microcredit, without trailing zeros', () => {
  assert.equal(writtenNumber(12.5), '12,5');
  assert.equal(writtenNumber(1234.25), '1\u00a0234,25');
  assert.equal(writtenNumber(0.000001), '0,000001');
  assert.equal(writtenNumber(41.6666667), '41,666667');
  assert.equal(writtenNumber(999.9999999), '1\u00a0000');
  assert.equal(writtenNumber(-1500.5), '-1\u00a0500,5');
  assert.equal(writtenNumber(-0.0000001), '0');
});

test('a percentage reads « 42 % »: its sign after a no-break space (U+00A0), which keeps it on the line of its number', () => {
  assert.equal(writtenPercent(0), '0\u00a0%');
  assert.equal(writtenPercent(42), '42\u00a0%');
  assert.equal(writtenPercent(100), '100\u00a0%');
});

// 21 December 2026, 14:05 in Zurich (13:05 UTC, winter time).
const now = new Date('2026-12-21T13:05:00Z');

test('in a sentence, a date and its time read « 21 décembre à 14:05 », always with the date, even the same day', () => {
  assert.equal(dateInSentence('2026-12-21T13:05:00Z', now), '21 décembre à 14:05');
  assert.equal(dateInSentence('2026-12-20T08:30:00Z', now), '20 décembre à 09:30');
  assert.equal(dateInSentence(new Date('2026-12-21T07:00:00Z'), now), '21 décembre à 08:00');
});

test('the year is added when it is not the current one, in Zurich', () => {
  assert.equal(dateInSentence('2025-12-31T22:59:00Z', now), '31 décembre 2025 à 23:59');
  assert.equal(dateInSentence('2027-02-03T09:00:00Z', now), '3 février 2027 à 10:00');
  // 23:30 UTC on 31 December 2025 is already 2026 in Zurich.
  assert.equal(dateInSentence('2025-12-31T23:30:00Z', now), '1er janvier à 00:30');
});

test('in a list, a date and its time read « 21 décembre, 14:05 », and « Aujourd’hui, 14:05 » the same day in Zurich', () => {
  assert.equal(dateInList('2026-12-21T13:05:00Z', now), 'Aujourd\u2019hui, 14:05');
  // Just after midnight in Zurich, still the day before in UTC.
  assert.equal(dateInList('2026-12-20T23:30:00Z', now), 'Aujourd\u2019hui, 00:30');
  // The day before, one minute before midnight in Zurich.
  assert.equal(dateInList('2026-12-20T22:59:00Z', now), '20 décembre, 23:59');
  assert.equal(dateInList('2026-07-01T07:05:00Z', now), '1er juillet, 09:05');
  assert.equal(dateInList('2025-12-31T22:59:00Z', now), '31 décembre 2025, 23:59');
});

test('a day alone follows the same rules: « 21 décembre », « Aujourd’hui » in a list only, the year when it is another one', () => {
  assert.equal(dayInList('2026-12-21T13:05:00Z', now), 'Aujourd\u2019hui');
  assert.equal(dayInList('2026-12-20T22:59:00Z', now), '20 décembre');
  assert.equal(dayInList('2025-12-21T13:05:00Z', now), '21 décembre 2025');
  assert.equal(dayInSentence('2026-12-21T13:05:00Z', now), '21 décembre');
  assert.equal(dayInSentence('2026-12-01T13:05:00Z', now), '1er décembre');
  assert.equal(dayInSentence('2027-01-20T13:05:00Z', now), '20 janvier 2027');
});

test('a time reads « 14:05 » in Zurich, in winter as in summer, and « 00:00 » at midnight', () => {
  assert.equal(timeOfDay('2026-12-21T20:14:00Z'), '21:14');
  // Summer time: Zurich is two hours ahead of UTC.
  assert.equal(timeOfDay('2026-07-01T12:05:00Z'), '14:05');
  assert.equal(dateInSentence('2026-07-01T22:30:00Z', now), '2 juillet à 00:30');
  // Midnight in Zurich, in winter then in summer.
  assert.equal(timeOfDay('2026-12-20T23:00:00Z'), '00:00');
  assert.equal(timeOfDay('2026-06-30T22:00:00Z'), '00:00');
  assert.equal(dateInList('2026-06-30T22:00:00Z', now), '1er juillet, 00:00');
  // The hour the clocks skip, the last Sunday of March: 01:30 UTC is 03:30 in Zurich.
  assert.equal(timeOfDay('2026-03-29T01:30:00Z'), '03:30');
});

test('a day of a credit cycle is a calendar date, always with its year and without any time zone', () => {
  assert.equal(cycleDay('2026-12-01'), '1er décembre 2026');
  assert.equal(cycleDay('2027-01-01'), '1er janvier 2027');
  assert.equal(cycleDay('2026-12-15'), '15 décembre 2026');
  assert.equal(cycleDay('2026-02-28'), '28 février 2026');
});

test('a value that is not a date is written as it was given, rather than breaking the page that shows it', () => {
  assert.equal(dateInSentence('bientôt', now), 'bientôt');
  assert.equal(dateInList('', now), '');
  assert.equal(dayInSentence('2026-13-45T00:00:00Z', now), '2026-13-45T00:00:00Z');
  assert.equal(dayInList('hier', now), 'hier');
  assert.equal(timeOfDay('midi'), 'midi');
  assert.equal(cycleDay('prochain cycle'), 'prochain cycle');
  assert.equal(cycleDay('2026-12-01T00:00:00.000Z'), '1er décembre 2026');
});

test('a value that is not a number is written as it was given, rather than breaking the page that shows it', () => {
  assert.equal(writtenNumber(Number.NaN), 'NaN');
  assert.equal(writtenNumber(Infinity), 'Infinity');
  assert.equal(writtenNumber(undefined), 'undefined');
  assert.equal(writtenNumber(null), 'null');
  // A number given as a text is still a number.
  assert.equal(writtenNumber('12000'), '12\u00a0000');
});
