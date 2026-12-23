import assert from 'node:assert/strict';
import test from 'node:test';
import { creditNoticeMessage, formatCreditLabel } from '../lib/credit-display.ts';

test('formatCreditLabel omits the label when no individual limit is set', () => {
  assert.equal(formatCreditLabel(null), undefined);
});

test('formatCreditLabel formats individual usage percentage and caps it at 100 %, « % » kept with its number by a no-break space', () => {
  assert.equal(formatCreditLabel(0), '0\u00a0% de crédits consommés');
  assert.equal(formatCreditLabel(42), '42\u00a0% de crédits consommés');
  assert.equal(formatCreditLabel(100), '100\u00a0% de crédits consommés');
  assert.equal(formatCreditLabel(135), '100\u00a0% de crédits consommés');
});

test('creditNoticeMessage returns the 80 % alert text for individual and company scopes', () => {
  assert.equal(creditNoticeMessage('individual'), 'Vous avez atteint 80\u00a0% de votre limite de crédits IA.');
  assert.equal(creditNoticeMessage('company'), 'L’entreprise a atteint 80\u00a0% de son enveloppe de crédits IA.');
});
