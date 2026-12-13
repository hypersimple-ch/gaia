import assert from 'node:assert/strict';
import { test } from 'node:test';
import { orderMenuEntries } from '../src/menu-order.ts';

const read = entries => entries.map(({ item, lineBefore }) => `${lineBefore ? '— ' : ''}${item.label}`);

test('the entries of a menu that delete or cut off come last, in their order, after a line', () => {
  const items = [
    { label: 'Supprimer la connexion', destructive: true },
    { label: 'Modifier l’apparence' },
    { label: 'Désactiver en urgence', destructive: true },
    { label: 'Renouveler le lien' },
  ];
  assert.deepEqual(read(orderMenuEntries(items)),
    ['Modifier l’apparence', 'Renouveler le lien', '— Supprimer la connexion', 'Désactiver en urgence']);
});

test('a menu of dangerous entries only, or of ordinary entries only, keeps its order and draws no line', () => {
  assert.deepEqual(read(orderMenuEntries([{ label: 'Désactiver en urgence', destructive: true }, { label: 'Supprimer', destructive: true }])),
    ['Désactiver en urgence', 'Supprimer']);
  assert.deepEqual(read(orderMenuEntries([{ label: 'Renommer' }, { label: 'Exporter', destructive: false }])),
    ['Renommer', 'Exporter']);
});
