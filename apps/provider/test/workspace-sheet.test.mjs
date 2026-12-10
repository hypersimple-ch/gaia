import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  workspaceRecoveryHref,
  workspaceSheetBack,
  workspaceSheetHref,
  workspaceSheetProvenance,
} from '../src/workspace-sheet.ts';

const services = [
  {
    id: 'srv-orion',
    label: 'Orion',
    connections: [
      { id: 'conn-prod', label: 'Production' },
      { id: 'conn-essais', label: 'Essais' },
    ],
  },
];

test('workspaceSheetProvenance returns Retour à <service> / <connexion> when coming from a known connection', () => {
  assert.deepEqual(
    workspaceSheetProvenance({ depuis: 'connexion', connexion: 'conn-prod' }, 'alpes', services),
    {
      kind: 'connection',
      label: 'Retour à Orion / Production',
      href: '/service-ia?connexion=conn-prod#connexion-conn-prod',
    },
  );
  assert.deepEqual(
    workspaceSheetProvenance({ depuis: 'connexion', connexion: ['conn-essais', 'conn-prod'] }, 'alpes', services),
    {
      kind: 'connection',
      label: 'Retour à Orion / Essais',
      href: '/service-ia?connexion=conn-essais#connexion-conn-essais',
    },
  );
});

test('workspaceSheetProvenance falls back to Retour aux espaces preserving vue and q when not from a known connection', () => {
  assert.deepEqual(
    workspaceSheetProvenance({ vue: 'a-traiter', q: 'alpes' }, 'alpes', services),
    {
      kind: 'spaces',
      label: 'Retour aux espaces',
      href: '/?vue=a-traiter&q=alpes#espace-alpes',
    },
  );
  assert.deepEqual(
    workspaceSheetProvenance({ depuis: 'connexion', connexion: 'inconnue', vue: 'deploiement-bloque', q: 'jura' }, 'jura', services),
    {
      kind: 'spaces',
      label: 'Retour aux espaces',
      href: '/?vue=deploiement-bloque&q=jura#espace-jura',
    },
  );
});

test('workspaceSheetBack preserves vue and q for the structural Espaces breadcrumb link', () => {
  assert.equal(workspaceSheetBack({ depuis: 'connexion', connexion: 'conn-prod' }, 'alpes'), '/#espace-alpes');
  assert.equal(workspaceSheetBack({ vue: 'invitation-prete', q: 'alpes' }, 'alpes'), '/?vue=invitation-prete&q=alpes#espace-alpes');
});

test('workspaceSheetHref preserves vue/q and connection provenance across section links', () => {
  assert.equal(
    workspaceSheetHref('alpes', 'catalogue', { vue: 'a-traiter', q: 'alpes' }),
    '/workspaces/alpes/catalogue?vue=a-traiter&q=alpes',
  );
  assert.equal(
    workspaceSheetHref('alpes', 'branding', { depuis: 'connexion', connexion: 'conn-prod' }),
    '/workspaces/alpes/branding?depuis=connexion&connexion=conn-prod',
  );
  assert.equal(
    workspaceRecoveryHref('jura', { vue: 'deploiement-bloque', q: 'jura' }, 'secret'),
    '/workspaces/jura/branding?vue=deploiement-bloque&q=jura&reprise=secret#reprise',
  );
});
