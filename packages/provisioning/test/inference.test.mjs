import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  chatCatalogueInput,
  declaredEndpoint,
  descriptionInput,
  descriptionRE,
  idInput,
  idRE,
  inferenceConnectionInput,
  inferenceIdInput,
  inferenceRouteInput,
  inferenceUsageInput,
  inferenceUsages,
  keyInput,
  keyRE,
  labelInput,
  labelRE,
  matchesAppliedChatSettings,
  matchesAppliedRoute,
  modelIdRE,
  modelInput,
  nameInput,
  nameRE,
  privateSuffixes,
  singletonUsages,
  tariffInput,
  tokenLimitInput,
  usageLabels,
  validateDeclaredEndpoint,
  withinEndpoint,
} from '../src/inference.js';

test('canonical inference usages, singletons, and labels', () => {
  assert.deepEqual(inferenceUsages, ['chat', 'condensation', 'memory']);
  assert.deepEqual(singletonUsages, ['condensation', 'memory']);
  assert.equal(usageLabels.chat, 'Chat');
  assert.equal(usageLabels.condensation, 'Condensation du contexte');
  assert.equal(usageLabels.memory, 'Mémoire persistante');
  assert.equal(inferenceUsageInput.parse('chat'), 'chat');
  assert.equal(inferenceUsageInput.parse('condensation'), 'condensation');
  assert.equal(inferenceUsageInput.parse('memory'), 'memory');
  assert.equal(inferenceUsageInput.safeParse('embedding').success, false);
});

test('declaredEndpoint accepts public HTTPS endpoints and normalizes trailing slashes', () => {
  assert.equal(declaredEndpoint('https://api.openai.com/v1'), 'https://api.openai.com/v1');
  assert.equal(declaredEndpoint('https://api.openai.com/v1///'), 'https://api.openai.com/v1');
  assert.equal(declaredEndpoint('https://api.openai.com/'), 'https://api.openai.com');
  assert.equal(declaredEndpoint('https://api.openai.com:443/v1/'), 'https://api.openai.com/v1');
  assert.deepEqual(validateDeclaredEndpoint('https://openrouter.ai/api/v1/'), {
    ok: true,
    endpoint: 'https://openrouter.ai/api/v1',
  });
});

test('declaredEndpoint rejects non-public, non-HTTPS, non-443, credentialed, and query/hash endpoints', () => {
  assert.deepEqual(privateSuffixes, ['localhost', 'local', 'internal', 'home.arpa']);

  const cases = [
    ['not a url', 'invalid_url'],
    ['', 'invalid_url'],
    ['https://user:pass@api.openai.com/v1', 'credentials'],
    ['https://user@api.openai.com/v1', 'credentials'],
    ['https://api.openai.com/v1?key=secret', 'query_or_hash'],
    ['https://api.openai.com/v1#frag', 'query_or_hash'],
    ['http://api.openai.com/v1', 'protocol'],
    ['ftp://api.openai.com/v1', 'protocol'],
    ['https://api.openai.com:8443/v1', 'port'],
    ['https://127.0.0.1/v1', 'non_public_host'],
    ['https://10.0.0.1/v1', 'non_public_host'],
    ['https://[::1]/v1', 'non_public_host'],
    ['https://service/v1', 'non_public_host'],
    ['https://api.localhost/v1', 'non_public_host'],
    ['https://printer.local/v1', 'non_public_host'],
    ['https://llm.internal/v1', 'non_public_host'],
    ['https://router.home.arpa/v1', 'non_public_host'],
    ['https://example.com./v1', 'non_public_host'],
  ];

  for (const [input, reason] of cases) {
    assert.equal(declaredEndpoint(input), null, `expected null for ${input}`);
    assert.deepEqual(validateDeclaredEndpoint(input), { ok: false, reason }, `unexpected reason for ${input}`);
  }
});

test('declaredEndpoint honors explicit allowedOrigins while still rejecting credentials, query, and hash', () => {
  const options = { allowedOrigins: ['http://127.0.0.1:4100', 'http://mock.internal:9000'] };
  assert.equal(declaredEndpoint('http://127.0.0.1:4100/v1/', options), 'http://127.0.0.1:4100/v1');
  assert.equal(declaredEndpoint('http://mock.internal:9000/', options), 'http://mock.internal:9000');
  assert.equal(declaredEndpoint('http://127.0.0.1:4101/v1', options), null);
  assert.equal(declaredEndpoint('http://127.0.0.1:4100/v1?x=1', options), null);
  assert.equal(declaredEndpoint('http://127.0.0.1:4100/v1#h', options), null);
  assert.equal(declaredEndpoint('http://user:pass@127.0.0.1:4100/v1', options), null);
  // Without allowedOrigins, the same loopback origin is refused.
  assert.equal(declaredEndpoint('http://127.0.0.1:4100/v1'), null);
});

test('withinEndpoint allows the declared endpoint and subpaths and rejects escapes', () => {
  assert.equal(withinEndpoint('https://api.openai.com/v1', 'https://api.openai.com/v1'), true);
  assert.equal(withinEndpoint('https://api.openai.com/v1', 'https://api.openai.com/v1/chat/completions'), true);
  assert.equal(withinEndpoint('https://api.openai.com', 'https://api.openai.com/models'), true);

  assert.equal(withinEndpoint('https://api.openai.com/v1', 'https://api.openai.com/v10/models'), false);
  assert.equal(withinEndpoint('https://api.openai.com/v1', 'https://api.openai.com/v1/../admin'), false);
  assert.equal(withinEndpoint('https://api.openai.com/v1', 'https://evil.example.com/v1/models'), false);
  assert.equal(withinEndpoint('https://api.openai.com/v1', 'https://user:pass@api.openai.com/v1/models'), false);
  assert.equal(withinEndpoint('https://api.openai.com/v1', 'http://api.openai.com/v1/models'), false);
  assert.equal(withinEndpoint('https://api.openai.com/v1', 'not a url'), false);
  assert.equal(withinEndpoint('not a url', 'https://api.openai.com/v1'), false);
});

test('shared regexes and field schemas enforce consistent constraints', () => {
  assert.equal(keyRE.test('sk-1234567890abcdef'), true);
  assert.equal(keyRE.test('short'), false);
  assert.equal(keyRE.test('sk-1234567890 abcdef'), false);
  assert.equal(keyInput.safeParse('sk-1234567890abcdef').success, true);
  assert.equal(keyInput.safeParse('too-short').success, false);

  assert.equal(labelRE.test('OpenAI Prod'), true);
  assert.equal(labelRE.test('line\nbreak'), false);
  assert.equal(labelInput.parse('  OpenAI Prod  '), 'OpenAI Prod');
  assert.equal(labelInput.safeParse('   ').success, false);

  assert.equal(idRE.test('route_01-abc'), true);
  assert.equal(idRE.test('short'), false);
  assert.equal(idInput, inferenceIdInput);
  assert.equal(idInput.safeParse('route_01-abc').success, true);
  assert.equal(idInput.safeParse('bad id!').success, false);

  assert.equal(modelIdRE.test('openai/gpt-4.1-mini'), true);
  assert.equal(modelIdRE.test('gpt 4 with spaces'), false);
  assert.equal(modelInput.parse('  anthropic/claude-sonnet-4  '), 'anthropic/claude-sonnet-4');
  assert.equal(modelInput.safeParse('gpt 4 with spaces').success, false);
  assert.equal(modelInput.safeParse('a'.repeat(201)).success, false);

  assert.equal(nameRE.test('Modèle rapide (chat)'), true);
  assert.equal(nameInput.parse('  Modèle rapide  '), 'Modèle rapide');
  assert.equal(nameInput.safeParse('x'.repeat(121)).success, false);

  assert.equal(descriptionRE.test(''), true);
  assert.equal(descriptionInput.parse('  Idéal au quotidien  '), 'Idéal au quotidien');
  assert.equal(descriptionInput.safeParse('bad\u0000desc').success, false);
  assert.equal(descriptionInput.safeParse('x'.repeat(301)).success, false);

  assert.equal(tariffInput.parse(0), 0);
  assert.equal(tariffInput.parse(2_147_483_647), 2_147_483_647);
  assert.equal(tariffInput.safeParse(-1).success, false);
  assert.equal(tariffInput.safeParse(1.5).success, false);
  assert.equal(tariffInput.safeParse(2_147_483_648).success, false);

  assert.equal(tokenLimitInput.parse(1), 1);
  assert.equal(tokenLimitInput.safeParse(0).success, false);
});

test('connection, route, and chat catalogue schemas are strict and complete', () => {
  const connection = inferenceConnectionInput.parse({
    label: 'OpenAI',
    endpoint: 'https://api.openai.com/v1',
    key: 'sk-1234567890abcdef',
  });
  assert.equal(connection.label, 'OpenAI');
  assert.equal(inferenceConnectionInput.safeParse({ ...connection, extra: true }).success, false);

  const route = inferenceRouteInput.parse({
    connectionId: 'conn_123456',
    model: 'openai/gpt-4.1',
    usage: 'chat',
    name: 'Principal',
    inputCreditsPerMillion: 100,
    outputCreditsPerMillion: 300,
    contextWindow: 128000,
    maxOutputTokens: 4096,
    approve: true,
    approvedBy: 'ops@example.com',
    expectedRevision: 'rev-1',
  });
  assert.equal(route.usage, 'chat');
  assert.equal(inferenceRouteInput.safeParse({ ...route, extra: true }).success, false);
  assert.equal(inferenceRouteInput.safeParse({ ...route, model: 'bad model' }).success, false);

  const catalogue = chatCatalogueInput.parse({
    descriptions: { route_aaaa: 'Rapide', route_bbbb: 'Précis' },
    defaultRouteId: 'route_aaaa',
    fallbackOrder: ['route_bbbb'],
  });
  assert.deepEqual(catalogue.fallbackOrder, ['route_bbbb']);
  assert.equal(chatCatalogueInput.safeParse({
    fallbackOrder: ['route_aaaa', 'route_aaaa'],
  }).success, false);
  assert.equal(chatCatalogueInput.safeParse({
    descriptions: {},
    extra: 1,
  }).success, false);
});

test('matchesAppliedRoute verifies every pushed field exactly', () => {
  const expected = {
    connectionId: 'conn_123456',
    model: 'openai/gpt-4.1',
    usage: 'chat',
    name: 'Principal',
    inputCreditsPerMillion: 100,
    outputCreditsPerMillion: 300,
    contextWindow: 128000,
    maxOutputTokens: 4096,
  };
  const applied = { id: 'route_0001', ...expected, revision: 'rev-1' };

  assert.equal(matchesAppliedRoute(applied, 'route_0001', expected), true);
  assert.equal(matchesAppliedRoute(null, 'route_0001', expected), false);
  assert.equal(matchesAppliedRoute(applied, 'route_0002', expected), false);
  assert.equal(matchesAppliedRoute({ ...applied, model: 'other' }, 'route_0001', expected), false);
  assert.equal(matchesAppliedRoute({ ...applied, inputCreditsPerMillion: 99 }, 'route_0001', expected), false);
  assert.equal(matchesAppliedRoute({ ...applied, contextWindow: undefined }, 'route_0001', expected), false);
});

test('matchesAppliedChatSettings checks descriptions regardless of key order and fallbackOrder strictly', () => {
  const expected = {
    descriptions: { route_aaaa: 'Rapide', route_bbbb: 'Précis' },
    defaultRouteId: 'route_aaaa',
    fallbackOrder: ['route_bbbb', 'route_cccc'],
  };
  assert.equal(
    matchesAppliedChatSettings(
      {
        descriptions: { route_bbbb: 'Précis', route_aaaa: 'Rapide' },
        defaultRouteId: 'route_aaaa',
        fallbackOrder: ['route_bbbb', 'route_cccc'],
      },
      expected,
    ),
    true,
  );
  assert.equal(
    matchesAppliedChatSettings(
      { ...expected, fallbackOrder: ['route_cccc', 'route_bbbb'] },
      expected,
    ),
    false,
  );
  assert.equal(
    matchesAppliedChatSettings(
      { ...expected, descriptions: { route_aaaa: 'Autre', route_bbbb: 'Précis' } },
      expected,
    ),
    false,
  );
  assert.equal(
    matchesAppliedChatSettings(
      { ...expected, defaultRouteId: undefined },
      expected,
    ),
    false,
  );
  assert.equal(
    matchesAppliedChatSettings(
      {},
      { descriptions: {}, fallbackOrder: [] },
    ),
    true,
  );
  assert.equal(matchesAppliedChatSettings(null, expected), false);
});
