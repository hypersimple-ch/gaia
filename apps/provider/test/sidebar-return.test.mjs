import assert from 'node:assert/strict';
import { test } from 'node:test';
import { consolePageOf, directReturnOf } from '../src/sidebar-return.ts';

test('the three pages of the sidebar are the pages a second press on their command leaves', () => {
  assert.equal(consolePageOf('/'), 'espaces');
  assert.equal(consolePageOf('/service-ia'), 'service-ia');
  assert.equal(consolePageOf('/avis'), 'avis');
});

test('a fiche d’espace, a page under another and an address that leads nowhere are left by no second press', () => {
  for (const pathname of ['/workspaces/alpes/access', '/workspaces/new', '/service-ia/autre', '/adresse-inconnue', '/connexion']) {
    assert.equal(consolePageOf(pathname), undefined, pathname);
  }
});

test('reached directly, « Service IA » and « Avis » lead back to « Espaces »; « Espaces » leads nowhere', () => {
  assert.equal(directReturnOf('service-ia'), '/');
  assert.equal(directReturnOf('avis'), '/');
  assert.equal(directReturnOf('espaces'), undefined);
});
