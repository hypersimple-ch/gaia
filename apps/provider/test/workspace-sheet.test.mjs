import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  workspaceRecoveryHref,
  workspaceSheetBack,
  workspaceSheetHref,
  workspaceSheetProvenance,
} from '../src/workspace-sheet.ts';
import { workspaceActionLabel, workspaceActions, workspaceSheetStatus, workspaceStatuses } from '../src/inventory.ts';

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

// What the fiche says of an espace's status (#227): the same labels, instructions and families as the list.
const until = Date.parse('2026-12-26T10:00:00Z');

test('the fiche shows the status and its instruction in a banner when something is to do, in progress or a problem', () => {
  assert.deepEqual(workspaceSheetStatus({ status: 'ready', handoffUntil: until }, until - 60_000), {
    kind: 'banner', label: 'Invitation prête', detail: 'Transmettez le lien en privé au premier administrateur.', problem: false,
  });
  assert.deepEqual(workspaceSheetStatus({ status: 'deploying', handoffUntil: null }, until), {
    kind: 'banner', label: 'Déploiement en cours', detail: 'Cette étape peut prendre plusieurs minutes.', problem: false,
  });
  assert.deepEqual(workspaceSheetStatus({ status: 'invitation_pending', handoffUntil: null }, until), {
    kind: 'banner', label: 'Invitation non confirmée', detail: 'Reprenez cette étape sans redéployer l’espace.', problem: true,
  });
});

test('only a problem shows its banner as an error: something to do or in progress stays information', () => {
  const problems = ['deployment_uncertain', 'subnet_exhausted', 'provision_failed', 'invitation_pending', 'invitation_blocked', 'expired', 'reissue_uncertain'];
  const others = ['deploying', 'issuing', 'ready', 'reissuing'];
  for (const status of problems) assert.equal(workspaceSheetStatus({ status, handoffUntil: null }, until).problem, true, status);
  for (const status of others) assert.equal(workspaceSheetStatus({ status, handoffUntil: null }, until).problem, false, status);
});

test('once the link is handed off, the fiche says « Invitation transmise » beside the identifier, without a banner, until the link expires', () => {
  assert.deepEqual(workspaceSheetStatus({ status: 'complete', handoffUntil: until }, until - 1), { kind: 'handed-off', label: 'Invitation transmise' });
  assert.deepEqual(workspaceSheetStatus({ status: 'complete', handoffUntil: until }, until), { kind: 'identifier' });
  assert.deepEqual(workspaceSheetStatus({ status: 'complete', handoffUntil: until }, until + 1), { kind: 'identifier' });
  // A transmission whose expiry the console did not keep.
  assert.deepEqual(workspaceSheetStatus({ status: 'complete', handoffUntil: null }, until), { kind: 'identifier' });
});

test('a refused renewal is information: the fiche shows the identifier alone, without a banner, the Accès tab keeping the explanation', () => {
  assert.deepEqual(workspaceSheetStatus({ status: 'invitation_closed', handoffUntil: null }, until), { kind: 'identifier' });
});

test('a command never ends with « … », which only says that an action is in progress', () => {
  const expired = { slug: 'alpes', name: 'Alpes', origin: 'https://alpes.example', status: 'expired', brandingUnconfirmed: 0, handoffUntil: null };
  assert.deepEqual(workspaceActions(expired).map(action => workspaceActionLabel(action, expired)),
    ['Renouveler le lien', 'Modifier l’apparence', 'Corriger l’adresse e-mail']);
  const pending = { ...expired, status: 'invitation_pending' };
  assert.deepEqual(workspaceActions(pending).map(action => workspaceActionLabel(action, pending)),
    ['Reprendre l’invitation', 'Corriger le secret de provisionnement']);
  const uncertain = { ...expired, origin: null, status: 'deployment_uncertain' };
  assert.deepEqual(workspaceActions(uncertain).map(action => workspaceActionLabel(action, uncertain)), ['Renseigner le déploiement vérifié']);
  for (const status of Object.keys(workspaceStatuses)) {
    for (const brandingUnconfirmed of [0, 1]) {
      const workspace = { ...expired, status, brandingUnconfirmed };
      for (const action of workspaceActions(workspace)) {
        assert.doesNotMatch(workspaceActionLabel(action, workspace), /…$/, `${status} : ${action}`);
      }
    }
  }
});
