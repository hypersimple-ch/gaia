import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  connectionChoiceLabel,
  connectionTitle,
  discoveredGroup,
  firstParam,
  keyReplacementScopeText,
  missingModelWarning,
  modelColumns,
  notCommunicatedLegend,
  selectedConnection,
  serviceIaHref,
} from '../src/service-ia.ts';
import { listServicesWithConnections } from '../src/inference-control-plane.ts';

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

test('connectionTitle names the connection and how many espaces use it', () => {
  assert.deepEqual(connectionTitle('clé 2', 0), { name: 'clé 2', scope: 'aucun espace' });
  assert.deepEqual(connectionTitle('Unique', 1), { name: 'Unique', scope: '1 espace' });
  assert.deepEqual(connectionTitle('clé 1', 2), { name: 'clé 1', scope: '2 espaces' });
  // A count is a number like another: its thousands are separated.
  assert.deepEqual(connectionTitle('clé 1', 1200), { name: 'clé 1', scope: '1\u00a0200 espaces' });
});

const perMillion = (direction, amount) => ({ direction, amount, currency: 'CHF', unit: 'per_million_tokens' });

test('modelColumns gives each column of a model what its service published', () => {
  assert.deepEqual(modelColumns({
    prices: [perMillion('input', '1.50'), perMillion('output', '6')],
    capabilities: ['chat', 'tools'],
    contextWindow: 262_144,
    maxOutputTokens: 8_192,
  }), {
    price: { lines: ['1.50 CHF en entrée', '6 CHF en sortie'] },
    capabilities: { lines: ['chat, tools'] },
    contextWindow: { lines: ['262\u00a0144 tokens'] },
    maxOutputTokens: { lines: ['8\u00a0192 tokens'] },
  });
});

test('modelColumns shows « — » for each information the service does not communicate, and says it to a screen reader', () => {
  assert.equal(notCommunicatedLegend, '«\u00a0—\u00a0»\u00a0: information que le service ne communique pas.');
  assert.deepEqual(modelColumns({ prices: [], capabilities: [], contextWindow: null, maxOutputTokens: null }), {
    price: { lines: [{ shown: '—', spoken: 'non communiqué' }] },
    capabilities: { lines: [{ shown: '—', spoken: 'non communiquées' }] },
    contextWindow: { lines: [{ shown: '—', spoken: 'non communiquée' }] },
    maxOutputTokens: { lines: [{ shown: '—', spoken: 'non communiquée' }] },
  });
});

test('modelColumns gives a price per million tokens whatever the unit the service published it in', () => {
  const price = (...prices) => modelColumns({ prices, capabilities: [], contextWindow: null, maxOutputTokens: null }).price;
  assert.deepEqual(price({ direction: 'input', amount: '0.0000015', currency: 'CHF', unit: 'per_token' },
    { direction: 'output', amount: '0.006', currency: 'CHF', unit: 'per_thousand_tokens' }),
  { lines: ['1.5 CHF en entrée', '6 CHF en sortie'] });
  assert.deepEqual(price({ direction: 'input', amount: '.5', currency: 'EUR', unit: 'per_token' }), {
    lines: ['500000 EUR en entrée', { shown: '— en sortie', spoken: 'sortie non communiquée' }],
  });
  assert.deepEqual(price({ direction: 'output', amount: '3', currency: 'USD', unit: 'per_request' }), {
    lines: [{ shown: '— en entrée', spoken: 'entrée non communiquée' }, '3 USD par per_request en sortie'],
  });
});

const discovered = (count) => Array.from({ length: count }, (_, index) => ({ id: `modele-${index + 1}` }));

test('discoveredGroup gathers the discovered models not pre-registered yet, under their count', () => {
  const [alpha, beta, gamma] = [{ id: 'alpha-v2' }, { id: 'beta-v3' }, { id: 'gamma-v1' }];
  assert.deepEqual(discoveredGroup([alpha, beta, gamma], [{ modelId: 'alpha-v2' }, { modelId: 'beta-v3' }]), {
    title: 'Découverts, pas encore préenregistrés (1)',
    filterable: false,
    shown: [gamma],
  });
  assert.equal(discoveredGroup([alpha, beta], [{ modelId: 'alpha-v2' }, { modelId: 'beta-v3' }]), undefined);
  assert.equal(discoveredGroup([], []), undefined);
});

test('discoveredGroup offers a filter beyond 8 discovered models, and only then filters', () => {
  const eight = discoveredGroup(discovered(8), [], 'modele-1');
  assert.equal(eight.filterable, false);
  assert.equal(eight.shown.length, 8);

  const nine = discoveredGroup(discovered(9), [], ' MODELE-9 ');
  assert.equal(nine.filterable, true);
  assert.equal(nine.title, 'Découverts, pas encore préenregistrés (9)');
  assert.deepEqual(nine.shown, [{ id: 'modele-9' }]);
  assert.equal(discoveredGroup(discovered(9), [], '').shown.length, 9);
});

test('missingModelWarning dates the disappearance of a model in Swiss time, with the year when it is another one', () => {
  assert.equal(missingModelWarning('flash-v4', '2026-12-01T23:30:00.000Z', new Date('2026-12-21T13:05:00Z')),
    'flash-v4 a disparu du service le 2 décembre\u00a0: ses affectations restent, mais aucune nouvelle affectation ne peut le choisir.');
  assert.equal(missingModelWarning('flash-v4', '2026-11-30T23:30:00.000Z', new Date('2027-01-04T09:00:00Z')),
    'flash-v4 a disparu du service le 1er décembre 2026\u00a0: ses affectations restent, mais aucune nouvelle affectation ne peut le choisir.');
  assert.equal(missingModelWarning('flash-v4', null),
    'flash-v4 a disparu du service\u00a0: ses affectations restent, mais aucune nouvelle affectation ne peut le choisir.');
});

test('connectionChoiceLabel clearly distinguishes service and named connection', () => {
  assert.equal(connectionChoiceLabel('Orion', 'Production'), 'Orion / Production');
  assert.equal(connectionChoiceLabel('Orion', 'Essais'), 'Orion / Essais');
});

test('keyReplacementScopeText explicitly names the connection and its inter-space scope or unused state', () => {
  assert.equal(
    keyReplacementScopeText('Orion / Production', [{ name: 'Alpes' }, { name: 'Jura' }]),
    'Portée inter-espaces — connexion Orion / Production\u00a0: cette action remplace la clé pour les espaces Alpes, Jura.',
  );
  assert.equal(
    keyReplacementScopeText('Orion / Production', [{ name: 'Alpes' }]),
    'Portée inter-espaces — connexion Orion / Production\u00a0: cette action remplace la clé pour l’espace Alpes.',
  );
  assert.equal(
    keyReplacementScopeText('Orion / Essais', []),
    'Connexion Orion / Essais\u00a0: aucun espace n’utilise actuellement cette connexion.',
  );
});

test('firstParam extracts a single string or first array item', () => {
  assert.equal(firstParam(undefined), undefined);
  assert.equal(firstParam('conn-prod'), 'conn-prod');
  assert.equal(firstParam(['conn-essais', 'conn-prod']), 'conn-essais');
  assert.equal(firstParam([]), undefined);
});

test('listServicesWithConnections maps services with their connections and optional extra fields', () => {
  const registry = {
    services: () => [{ id: 'srv-1', label: 'Orion', endpoint: 'https://orion.example.test/v1' }],
    connections: (serviceId) => serviceId === 'srv-1'
      ? [{ id: 'conn-1', serviceId: 'srv-1', label: 'Production', createdAt: '2026-01-01T00:00:00Z' }]
      : [],
  };

  assert.deepEqual(listServicesWithConnections(registry), [
    {
      id: 'srv-1',
      label: 'Orion',
      endpoint: 'https://orion.example.test/v1',
      connections: [{ id: 'conn-1', serviceId: 'srv-1', label: 'Production', createdAt: '2026-01-01T00:00:00Z' }],
    },
  ]);

  assert.deepEqual(
    listServicesWithConnections(registry, (connection) => ({ ...connection, count: 2 })),
    [
      {
        id: 'srv-1',
        label: 'Orion',
        endpoint: 'https://orion.example.test/v1',
        connections: [{ id: 'conn-1', serviceId: 'srv-1', label: 'Production', createdAt: '2026-01-01T00:00:00Z', count: 2 }],
      },
    ],
  );
});
