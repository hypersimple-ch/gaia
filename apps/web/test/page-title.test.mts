import assert from 'node:assert/strict';
import test from 'node:test';
import { administrationTabTitle, chatTabTitle, tabTitle } from '../lib/page-title.ts';

test('the tab of a page names the page, then Gaia', () => {
  assert.equal(tabTitle('Connexion'), 'Connexion · Gaia');
  assert.equal(tabTitle('Page introuvable'), 'Page introuvable · Gaia');
});

test('the tab of the chat names the conversation shown, or the new one without it', () => {
  assert.equal(chatTabTitle('Courrier au bailleur'), 'Courrier au bailleur · Gaia');
  assert.equal(chatTabTitle(undefined), 'Nouvelle conversation · Gaia');
  assert.equal(chatTabTitle(''), 'Nouvelle conversation · Gaia');
  assert.equal(chatTabTitle('   '), 'Nouvelle conversation · Gaia');
});

test('the tab of the administration names its tab first', () => {
  assert.equal(administrationTabTitle('Utilisateurs'), 'Utilisateurs · Administration · Gaia');
  assert.equal(administrationTabTitle('Journal'), 'Journal · Administration · Gaia');
});
