import assert from 'node:assert/strict';
import { test } from 'node:test';
import { consoleTabTitle, workspaceSheetTabTitle } from '../src/page-title.ts';

test('the tab of a console page names the page, then Console Gaia', () => {
  assert.equal(consoleTabTitle('Espaces'), 'Espaces · Console Gaia');
  assert.equal(consoleTabTitle('Page introuvable'), 'Page introuvable · Console Gaia');
});

test('the tab of a fiche d’espace names the espace, then its tab', () => {
  assert.equal(workspaceSheetTabTitle('Cabinet des Alpes', 'access'), 'Cabinet des Alpes · Accès · Console Gaia');
  assert.equal(workspaceSheetTabTitle('Cabinet des Alpes', 'branding'), 'Cabinet des Alpes · Apparence · Console Gaia');
  assert.equal(workspaceSheetTabTitle('Cabinet des Alpes', 'capabilities'), 'Cabinet des Alpes · Capacités · Console Gaia');
  assert.equal(workspaceSheetTabTitle('Cabinet des Alpes', 'catalogue'), 'Cabinet des Alpes · Routes IA · Console Gaia');
  assert.equal(workspaceSheetTabTitle('Cabinet des Alpes', 'credits'), 'Cabinet des Alpes · Crédits IA · Console Gaia');
});
