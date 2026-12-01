import assert from 'node:assert/strict';
import { test } from 'node:test';
import { containerLabel, observeContainers, statusSnapshot } from '../dev-dashboard-state.mjs';

const id = 'a'.repeat(64);
const project = 'gaia-local-0123456789abcdef-recette-alpe';
const tenants = new Map([['recette-alpe', project]]);

test('a missing service and an unreachable Docker daemon have different states', () => {
  const observed = observeContainers(tenants, JSON.stringify([project, 'web', id, 'exited', 'Exited (1)']));
  const available = statusSnapshot('watch', tenants, observed);
  const unavailable = statusSnapshot('watch', tenants, null);
  assert.equal(containerLabel(available.dockerAvailable, available.tenants[0].services.web), 'Arrêté');
  assert.equal(containerLabel(available.dockerAvailable, available.tenants[0].services.backend), 'Absent');
  for (const container of Object.values(unavailable.tenants[0].services)) {
    assert.equal(containerLabel(unavailable.dockerAvailable, container), 'État inconnu — Docker indisponible');
  }
});

test('only observed health checks qualify a running container', () => {
  for (const [status, expected] of [
    ['Up 2 minutes', 'Actif'],
    ['Up 1 minute (healthy)', 'Actif · sain'],
    ['Up 1 minute (unhealthy)', 'Actif · non sain'],
    ['Up 5 seconds (health: starting)', 'Actif · contrôle en cours'],
    ['Up 3 seconds (health: unknown)', 'Actif · santé inconnue'],
  ]) assert.equal(containerLabel(true, { state: 'running', status }), expected);
});

test('an unrelated project with the same slug cannot populate a local tenant status', () => {
  const rows = [
    ['gaia-local-0123456789abcdea-recette-alpe', 'backend', id, 'running', 'Up 1 minute'],
    [project, 'postgres', id, 'paused', 'Up 1 minute (Paused)'],
    [project, 'gateway', id, 'restarting', 'Restarting (1) 2 seconds ago'],
    [project, 'web', id, 'created', 'Created'],
  ].map((row) => JSON.stringify(row)).join('\n');
  const snapshot = statusSnapshot('watch', tenants, observeContainers(tenants, rows));
  const labels = Object.values(snapshot.tenants[0].services).map((value) => containerLabel(snapshot.dockerAvailable, value));
  assert.deepEqual(labels, ['Absent', 'Créé', 'En pause', 'Redémarre']);
});
