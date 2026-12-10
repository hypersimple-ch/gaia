import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  connectionChoiceLabel,
  connectionSummaryText,
  initialOpenConnections,
  keyReplacementScopeText,
  selectedConnection,
  serviceIaHref,
} from '../src/service-ia.ts';

const services = [
  {
    id: 'srv-orion',
    label: 'Orion',
    connections: [
      { id: 'conn-prod', label: 'Production', spaces: [{ slug: 'alpes', name: 'Alpes' }, { slug: 'jura', name: 'Jura' }] },
      { id: 'conn-essais', label: 'Essais', spaces: [] },
    ],
  },
  {
    id: 'srv-autre',
    label: 'Autre',
    connections: [
      { id: 'conn-unique', label: 'Unique', spaces: [{ slug: 'leman', name: 'Léman' }] },
    ],
  },
];

test('serviceIaHref builds the registry URL with optional connexion query parameter', () => {
  assert.equal(serviceIaHref(), '/service-ia');
  assert.equal(serviceIaHref(''), '/service-ia');
  assert.equal(serviceIaHref('conn-prod'), '/service-ia?connexion=conn-prod');
  assert.equal(serviceIaHref('a b/c'), '/service-ia?connexion=a%20b%2Fc');
});

test('selectedConnection resolves a matching service and connection or returns undefined', () => {
  assert.equal(selectedConnection(services, undefined), undefined);
  assert.equal(selectedConnection(services, ''), undefined);
  assert.equal(selectedConnection(services, 'inconnu'), undefined);
  assert.deepEqual(
    selectedConnection(services, 'conn-prod'),
    { service: services[0], connection: services[0].connections[0] },
  );
  assert.deepEqual(
    selectedConnection(services, ['conn-essais', 'conn-prod']),
    { service: services[0], connection: services[0].connections[1] },
  );
});

test('connectionSummaryText formats the connection label with exact singular, plural, or zero space count', () => {
  assert.equal(connectionSummaryText('Essais', 0), 'Essais · aucun espace concerné');
  assert.equal(connectionSummaryText('Unique', 1), 'Unique · 1 espace concerné');
  assert.equal(connectionSummaryText('Production', 2), 'Production · 2 espaces concernés');
});

test('initialOpenConnections opens only the selected connection when targeted, otherwise connections in use', () => {
  assert.deepEqual([...initialOpenConnections(services)], ['conn-prod', 'conn-unique']);
  assert.deepEqual([...initialOpenConnections(services, 'conn-essais')], ['conn-essais']);
  assert.deepEqual([...initialOpenConnections(services, 'inconnu')], ['conn-prod', 'conn-unique']);
});

test('connectionChoiceLabel clearly distinguishes service and named connection', () => {
  assert.equal(connectionChoiceLabel('Orion', 'Production'), 'Orion / Production');
  assert.equal(connectionChoiceLabel('Orion', 'Essais'), 'Orion / Essais');
});

test('keyReplacementScopeText explicitly names the connection and its inter-space scope or unused state', () => {
  assert.equal(
    keyReplacementScopeText('Orion / Production', [{ name: 'Alpes' }, { name: 'Jura' }]),
    'Portée inter-espaces — connexion Orion / Production : cette action remplace la clé pour les espaces Alpes, Jura.',
  );
  assert.equal(
    keyReplacementScopeText('Orion / Production', [{ name: 'Alpes' }]),
    'Portée inter-espaces — connexion Orion / Production : cette action remplace la clé pour l’espace Alpes.',
  );
  assert.equal(
    keyReplacementScopeText('Orion / Essais', []),
    'Connexion Orion / Essais : aucun espace n’utilise actuellement cette connexion.',
  );
});
