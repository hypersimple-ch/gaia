import assert from 'node:assert/strict';
import test from 'node:test';
import { consumedShare, creditNoticeMessage, formatCreditLabel, modelShare } from '../lib/credit-display.ts';

test('formatCreditLabel omits the label when no individual limit is set', () => {
  assert.equal(formatCreditLabel(null), undefined);
});

test('formatCreditLabel formats individual usage percentage and caps it at 100 %, « % » kept with its number by a no-break space', () => {
  assert.equal(formatCreditLabel(0), '0\u00a0% de crédits consommés');
  assert.equal(formatCreditLabel(42), '42\u00a0% de crédits consommés');
  assert.equal(formatCreditLabel(100), '100\u00a0% de crédits consommés');
  assert.equal(formatCreditLabel(135), '100\u00a0% de crédits consommés');
});

// Administration › Crédits, the envelope and the limit of a member: 0 %, a share on the way, 100 %.
test('consumedShare writes the share of an envelope or of a limit that is consumed, rounded down and never above 100 %', () => {
  assert.equal(consumedShare(0, 120), '0\u00a0%');
  assert.equal(consumedShare(50.4, 120), '42\u00a0%');
  // Rounded down: « 100 % » is not written before the last credit is gone.
  assert.equal(consumedShare(119.9, 120), '99\u00a0%');
  assert.equal(consumedShare(120, 120), '100\u00a0%');
  assert.equal(consumedShare(162, 120), '100\u00a0%');
});

// Administration › Crédits, « Consommation par modèle ».
test('modelShare writes the share of a model in what the cycle has consumed, rounded to the nearest, and 0 % when nothing is consumed', () => {
  assert.equal(modelShare(0, 0), '0\u00a0%');
  assert.equal(modelShare(0, 80), '0\u00a0%');
  assert.equal(modelShare(33.2, 80), '42\u00a0%');
  assert.equal(modelShare(2, 3), '67\u00a0%');
  assert.equal(modelShare(1, 3), '33\u00a0%');
  assert.equal(modelShare(80, 80), '100\u00a0%');
});

test('creditNoticeMessage returns the 80 % alert text for individual and company scopes', () => {
  assert.equal(creditNoticeMessage('individual'), 'Vous avez atteint 80\u00a0% de votre limite de crédits IA.');
  assert.equal(creditNoticeMessage('company'), 'L’entreprise a atteint 80\u00a0% de son enveloppe de crédits IA.');
});
