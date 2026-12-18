// What Gaia says under the couleur des actions when the screens paint another colour (#235): the examples are
// those of the screen sheet of the page Apparence.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { primaryCorrection } from '../src/appearance.js';

test('a colour white sets off, and a dark grey, are painted as written', () => {
  for (const colour of ['#263E6C', '#263e6c', '#D00013', '#404040', '#000000']) assert.equal(primaryCorrection(colour), null);
});

test('a colour too pale for white is painted darker, and says in which colour', () => {
  assert.deepEqual(primaryCorrection('#FDF1B8'), { reason: 'pale', shown: '#FBE169' });
  assert.deepEqual(primaryCorrection('#fdf1b8'), { reason: 'pale', shown: '#FBE169' });
});

test('a grey would look disabled: it is painted dark, and says in which colour', () => {
  assert.deepEqual(primaryCorrection('#8A8A8A'), { reason: 'grey', shown: '#404040' });
  assert.deepEqual(primaryCorrection('#FFFFFF'), { reason: 'grey', shown: '#404040' });
});
