import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildRouteRows, partitionAssignmentError, partitionChatSettingsError } from '../src/inference-control-plane.ts';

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

function makeAssignment(overrides) {
  return {
    id: 'route-1',
    connectionId: 'conn-prod',
    model: 'atlas-v2',
    modelId: 'atlas-v2',
    modelRegistryId: 'reg-1',
    serviceId: 'srv-orion',
    serviceLabel: 'Orion',
    connectionName: 'Production',
    connectionLabel: 'Orion/Production',
    usage: 'chat',
    name: 'Rapide',
    inputCreditsPerMillion: 500,
    outputCreditsPerMillion: 800,
    available: true,
    capabilities: ['chat'],
    contextWindow: 128_000,
    maxOutputTokens: 4_096,
    priceLabel: 'non communiqué',
    ...overrides,
  };
}

test('buildRouteRows shows repeated clickable service/connection per route sharing a connection and Non affectée for unassigned usages', () => {
  const chatRoute = makeAssignment({
    id: 'route-rapide',
    name: 'Rapide',
    usage: 'chat',
    model: 'atlas-v2',
    modelId: 'atlas-v2',
    inputCreditsPerMillion: 500,
    outputCreditsPerMillion: 800,
  });
  const condensationRoute = makeAssignment({
    id: 'route-condense',
    name: 'Condensation',
    usage: 'condensation',
    model: 'orion-mini',
    modelId: 'orion-mini',
    inputCreditsPerMillion: 120,
    outputCreditsPerMillion: 360,
  });

  const rows = buildRouteRows([chatRoute, condensationRoute], services);

  assert.equal(rows.length, 3);

  assert.deepEqual(rows[0], {
    kind: 'assigned',
    id: 'route-rapide',
    name: 'Rapide',
    usage: 'chat',
    usageLabel: 'Chat',
    serviceLabel: 'Orion',
    connectionName: 'Production',
    connectionHref: '/service-ia?connexion=conn-prod#connexion-conn-prod',
    modelId: 'atlas-v2',
    inputCreditsPerMillion: 500,
    outputCreditsPerMillion: 800,
    available: true,
    approvedBy: undefined,
    approvedAt: undefined,
    assignment: chatRoute,
  });

  assert.deepEqual(rows[1], {
    kind: 'assigned',
    id: 'route-condense',
    name: 'Condensation',
    usage: 'condensation',
    usageLabel: 'Condensation du contexte',
    serviceLabel: 'Orion',
    connectionName: 'Production',
    connectionHref: '/service-ia?connexion=conn-prod#connexion-conn-prod',
    modelId: 'orion-mini',
    inputCreditsPerMillion: 120,
    outputCreditsPerMillion: 360,
    available: true,
    approvedBy: undefined,
    approvedAt: undefined,
    assignment: condensationRoute,
  });

  assert.deepEqual(rows[2], {
    kind: 'unassigned',
    usage: 'memory',
    usageLabel: 'Mémoire persistante',
    statusLabel: 'Non affectée',
  });
});

test('buildRouteRows lists all three usages as Non affectée when no route is assigned', () => {
  assert.deepEqual(buildRouteRows([], services), [
    { kind: 'unassigned', usage: 'chat', usageLabel: 'Chat', statusLabel: 'Non affectée' },
    { kind: 'unassigned', usage: 'condensation', usageLabel: 'Condensation du contexte', statusLabel: 'Non affectée' },
    { kind: 'unassigned', usage: 'memory', usageLabel: 'Mémoire persistante', statusLabel: 'Non affectée' },
  ]);
});

test('buildRouteRows uses structured connectionName directly without slicing connectionLabel when registry lookup misses', () => {
  const missingConnectionRoute = makeAssignment({
    id: 'route-disparue',
    connectionId: 'conn-supprimee',
    serviceLabel: 'Orion',
    connectionName: 'Clé dédiée',
    connectionLabel: 'unrelated-string-that-must-not-be-sliced',
  });
  const [row] = buildRouteRows([missingConnectionRoute], []);
  assert.equal(row.kind, 'assigned');
  assert.equal(row.serviceLabel, 'Orion');
  assert.equal(row.connectionName, 'Clé dédiée');
});

test('partitionAssignmentError routes inline input fields to fieldError and non-input 400/409 fields to bannerError', () => {
  for (const field of ['model', 'name', 'inputCreditsPerMillion', 'outputCreditsPerMillion']) {
    assert.deepEqual(
      partitionAssignmentError({ error: 'Erreur champ', field }, { showDescription: false }),
      { fieldError: { field, error: 'Erreur champ' } },
    );
  }
  assert.deepEqual(
    partitionAssignmentError({ error: 'Description invalide', field: 'description' }, { showDescription: true }),
    { fieldError: { field: 'description', error: 'Description invalide' } },
  );
  // Non-chat usages do not render the description field, so a description error must not be swallowed.
  assert.deepEqual(
    partitionAssignmentError({ error: 'Description invalide', field: 'description' }, { showDescription: false }),
    { bannerError: 'Description invalide' },
  );
  for (const field of ['expectedRevision', 'approve', 'routeId', 'usage', undefined]) {
    assert.deepEqual(
      partitionAssignmentError({ error: 'Conflit ou refus global', field }, { showDescription: true }),
      { bannerError: 'Conflit ou refus global' },
    );
  }
});

test('partitionChatSettingsError keeps known inline fields and surfaces missing or unknown fields as bannerError', () => {
  for (const field of ['descriptions', 'defaultRouteId', 'fallbackOrder']) {
    assert.deepEqual(
      partitionChatSettingsError({ error: 'Erreur réglage', field }),
      { fieldError: { field, error: 'Erreur réglage' } },
    );
  }
  for (const field of ['settings', undefined]) {
    assert.deepEqual(
      partitionChatSettingsError({ error: 'Réglages invalides', field }),
      { bannerError: 'Réglages invalides' },
    );
  }
});
