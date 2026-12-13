// The avis d’utilisateur of every espace, as the page « Avis » of the console reads them (ticket #240): over
// the administration channel of each espace whose provisioning is confirmed, merged newest first with the
// name of the espace, an espace that does not answer named without losing the others. Fictitious instances
// answer; every avis here is fictitious.
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { openWorkspaces } from '../src/workspaces.ts';

const secret = 'test-provider-bearer';
const spaces = [
  { slug: 'alpes', name: 'Cabinet des Alpes', origin: 'https://alpes.localhost', status: 'complete' },
  { slug: 'jura', name: 'Fiduciaire du Jura', origin: 'https://jura.localhost', status: 'ready' },
  { slug: 'leman', name: 'Atelier Léman', origin: 'https://leman.localhost', status: 'invitation_closed' },
  // Provisioning not confirmed: the console asks these espaces nothing.
  { slug: 'valais', name: 'Étude du Valais', origin: 'https://valais.localhost', status: 'provision_failed' },
  { slug: 'vaud', name: 'Régie de Vaud', origin: null, status: 'subnet_exhausted' },
];

const avis = (id, createdAt, email, page, message) => ({ id, createdAt, email, page, message });
const alpes = [
  avis('0b1f6a52-7c1e-4f0a-9d53-1f2a3b4c5d6e', '2026-12-12T10:05:00.000Z', 'lea@alpes.example', 'chat', 'Le bouton « Copier » ne répond pas sur mon téléphone.\nJe dois sélectionner le texte à la main.'),
  avis('1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f', '2026-12-11T08:30:00.000Z', 'marc@alpes.example', 'administration-credits', 'Une idée : voir le budget restant par personne.'),
];
const jura = [avis('2d3e4f5a-6b7c-4d8e-9f0a-1b2c3d4e5f6a', '2026-12-12T09:00:00.000Z', 'ines@jura.example', 'administration-journal', 'Le journal est clair, merci.')];

// A console inventory holding the espaces above, and instances that answer what `answers` says.
async function consoleState(t, answers) {
  const directory = await mkdtemp(join(tmpdir(), 'gaia-feedback-list-'));
  const command = join(directory, 'inspect.mjs');
  const env = {
    GAIA_PROVIDER_STATE_DIR: directory, GAIA_PROVIDER_STATE_KEY: '09'.repeat(32),
    GAIA_PROVISION_COMMAND: command, GAIA_TENANT_ORIGIN_SUFFIX: 'localhost',
  };
  const previous = Object.fromEntries(Object.keys(env).map((name) => [name, process.env[name]]));
  t.after(async () => {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await rm(directory, { recursive: true, force: true });
  });
  Object.assign(process.env, env);
  await writeFile(command, `#!/usr/bin/env node\nconst slug = process.argv[3];\nconsole.log(JSON.stringify({ origin: 'https://' + slug + '.localhost', provisionSecret: ${JSON.stringify(secret)} }));\n`, { mode: 0o700 });
  const database = new DatabaseSync(join(directory, 'provider.sqlite'));
  database.exec(`CREATE TABLE workspace (slug TEXT PRIMARY KEY, name TEXT NOT NULL, origin TEXT, status TEXT NOT NULL, handoff_until INTEGER) STRICT;
    CREATE TABLE operational_state (slug TEXT PRIMARY KEY REFERENCES workspace(slug), payload BLOB NOT NULL) STRICT;
    CREATE TABLE branding_intent (slug TEXT PRIMARY KEY REFERENCES workspace(slug), requested TEXT NOT NULL) STRICT;`);
  for (const space of spaces) {
    database.prepare('INSERT INTO workspace (slug, name, origin, status) VALUES (?, ?, ?, ?)').run(space.slug, space.name, space.origin, space.status);
  }
  database.close();

  const asked = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const target = spaces.find((space) => space.origin && String(url).startsWith(space.origin));
    assert.ok(target, `unexpected fetch ${url}`);
    assert.equal(options.headers.authorization, `Bearer ${secret}`);
    assert.equal(options.method ?? 'GET', 'GET');
    const path = String(url).slice(target.origin.length);
    asked.push(`${target.slug} ${path}`);
    return answers[target.slug](path);
  });
  // Neither the text of an avis nor an address may reach a log of the console.
  const logged = [];
  for (const stream of [process.stdout, process.stderr]) {
    const write = stream.write.bind(stream);
    t.mock.method(stream, 'write', (chunk, ...rest) => { logged.push(String(chunk)); return write(chunk, ...rest); });
  }
  return { store: openWorkspaces(), asked, logged };
}

const list = (feedback) => () => Response.json({ feedback });
const named = (silent) => silent.map(({ name }) => name);

test('the console reads the avis d’utilisateur of every espace whose provisioning is confirmed, newest first, with the name of each espace', { timeout: 15_000 }, async (t) => {
  const { store, asked, logged } = await consoleState(t, { alpes: list(alpes), jura: list(jura), leman: list([]) });

  const { feedback, silent } = await store.readFeedback();
  assert.deepEqual(feedback, [
    { ...alpes[0], slug: 'alpes', workspace: 'Cabinet des Alpes' },
    { ...jura[0], slug: 'jura', workspace: 'Fiduciaire du Jura' },
    { ...alpes[1], slug: 'alpes', workspace: 'Cabinet des Alpes' },
  ]);
  // An espace that answers without any avis is not named; an espace not confirmed is not asked.
  assert.deepEqual(silent, []);
  assert.deepEqual(asked.sort(), ['alpes /api/feedback/provider', 'jura /api/feedback/provider', 'leman /api/feedback/provider']);
  for (const { email, message } of [...alpes, ...jura]) {
    assert.ok(!logged.some((line) => line.includes(email) || line.includes(message.split('\n')[0])), 'a feedback reached a log');
  }
});

test('an espace that does not answer, or whose answer is not a list of avis d’utilisateur, is named; the avis of the others stay', { timeout: 15_000 }, async (t) => {
  const answers = { alpes: list(alpes), jura: list(jura), leman: list([]) };
  const { store, logged } = await consoleState(t, answers);
  const kept = [{ ...alpes[0], slug: 'alpes', workspace: 'Cabinet des Alpes' }, { ...alpes[1], slug: 'alpes', workspace: 'Cabinet des Alpes' }];

  for (const [what, answer] of Object.entries({
    'refuses': () => new Response(null, { status: 503 }),
    'cannot be reached': () => { throw new TypeError('fetch failed'); },
    'is not JSON': () => new Response('<html>', { headers: { 'content-type': 'text/html' } }),
    'is not a list': () => Response.json({ feedback: 'aucun' }),
    'misses the list': () => Response.json({}),
    'holds a feedback without its message': () => Response.json({ feedback: [{ ...jura[0], message: undefined }] }),
    'holds a feedback with a date that is not one': () => Response.json({ feedback: [{ ...jura[0], createdAt: 'hier' }] }),
    'holds something else than a feedback': () => Response.json({ feedback: [jura[0], null] }),
  })) {
    answers.jura = answer;
    const { feedback, silent } = await store.readFeedback();
    assert.deepEqual(named(silent), ['Fiduciaire du Jura'], what);
    assert.deepEqual(feedback, kept, what);
  }

  // Several silent espaces are all named, in the order of their names.
  answers.leman = () => new Response(null, { status: 502 });
  const both = await store.readFeedback();
  assert.deepEqual(both.silent, [{ slug: 'leman', name: 'Atelier Léman' }, { slug: 'jura', name: 'Fiduciaire du Jura' }]);
  assert.deepEqual(both.feedback, kept);
  assert.ok(!logged.some((line) => line.includes(alpes[0].email) || line.includes(jura[0].email)), 'an address reached a log');
});

test('the avis d’utilisateur of an espace are read up to 2 MiB, a limit of its own: every other answer of an espace stays within 16 KiB', { timeout: 15_000 }, async (t) => {
  const long = (count) => Array.from({ length: count }, (_, index) =>
    avis(`3e4f5a6b-7c8d-4e9f-a0b1-${String(index).padStart(12, '0')}`, new Date(Date.UTC(2026, 11, 1, 0, index)).toISOString(), 'lea@alpes.example', 'chat', 'é'.repeat(4000)));
  const answers = { alpes: list(long(200)), jura: list(jura), leman: list([]) };
  const { store } = await consoleState(t, answers);

  // 200 avis of the longest size: about 1.6 MiB, far above the 16 KiB of the other readings.
  assert.ok(Buffer.byteLength(JSON.stringify({ feedback: long(200) })) > 1.5 * 1024 * 1024);
  const read = await store.readFeedback();
  assert.equal(read.feedback.length, 201);
  assert.deepEqual(read.silent, []);

  // Past 2 MiB the answer is rejected whole, and the espace named.
  assert.ok(Buffer.byteLength(JSON.stringify({ feedback: long(300) })) > 2 * 1024 * 1024);
  answers.alpes = list(long(300));
  const tooLarge = await store.readFeedback();
  assert.deepEqual(named(tooLarge.silent), ['Cabinet des Alpes']);
  assert.deepEqual(tooLarge.feedback.map(({ id }) => id), [jura[0].id]);

  // The setting of the same espace is still read within 16 KiB.
  answers.alpes = (path) => path === '/api/feedback/setting'
    ? Response.json({ enabled: true, padding: 'x'.repeat(17 * 1024) }) : list(alpes)();
  await assert.rejects(store.readFeedbackSetting('alpes'));
});

test('the page names the espaces that did not answer, the page of an avis d’utilisateur and its Swiss date', async () => {
  const { feedbackDate, feedbackPageLabel, silentSpacesSentence } = await import('../src/feedback.ts');

  assert.equal(silentSpacesSentence([]), undefined);
  assert.equal(silentSpacesSentence(['Alpes']), 'Alpes n’a pas répondu : ses avis ne sont pas affichés.');
  assert.equal(silentSpacesSentence(['Alpes', 'Jura']), 'Alpes et Jura n’ont pas répondu : leurs avis ne sont pas affichés.');
  assert.equal(silentSpacesSentence(['Alpes', 'Jura', 'Léman']), 'Alpes, Jura et Léman n’ont pas répondu : leurs avis ne sont pas affichés.');

  assert.deepEqual(['chat', 'administration-utilisateurs', 'administration-credits', 'administration-journal'].map(feedbackPageLabel),
    ['Chat', 'Administration › Utilisateurs', 'Administration › Crédits', 'Administration › Journal']);
  // A page this console does not know yet is shown as the espace names it.
  assert.equal(feedbackPageLabel('documents'), 'documents');

  // Swiss time, winter and summer, whatever the time zone of the server; the year only when it is another one.
  const now = new Date('2026-12-13T13:40:00Z');
  assert.equal(feedbackDate('2026-12-13T13:32:00Z', now), 'Aujourd’hui, 14:32');
  assert.equal(feedbackDate('2026-12-12T23:30:00Z', now), 'Aujourd’hui, 00:30');
  assert.equal(feedbackDate('2026-12-11T16:48:00Z', now), '11 décembre, 17:48');
  assert.equal(feedbackDate('2026-07-01T07:05:00Z', now), '1 juillet, 09:05');
  assert.equal(feedbackDate('2025-12-31T22:59:00Z', now), '31 décembre 2025, 23:59');
});
