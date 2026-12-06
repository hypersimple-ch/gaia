import assert from 'node:assert/strict';
import { execFileSync, fork } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

// Read-only acceptance against the real provider with a disposable SQLite inventory.
// No operation against a tenant or existing provider inventory is performed.
const root = fileURLToPath(new URL('..', import.meta.url));
const directory = mkdtempSync(join(tmpdir(), 'gaia-inventory-recipe-'));
const listener = createServer();
listener.listen(0, '127.0.0.1');
await once(listener, 'listening');
const port = listener.address().port;
await new Promise(resolve => listener.close(resolve));
const origin = `http://127.0.0.1:${port}`;
const email = 'inventory-recipe@example.invalid';
const password = randomBytes(24).toString('hex');
const env = {
  ...process.env,
  NODE_ENV: 'production',
  PORT: String(port),
  GAIA_PROVIDER_HOST: '127.0.0.1',
  GAIA_PROVIDER_ORIGIN: origin,
  GAIA_PROVIDER_STATE_DIR: directory,
  GAIA_PROVIDER_STATE_KEY: randomBytes(32).toString('hex'),
  GAIA_PROVIDER_EMAIL: email,
  GAIA_PROVIDER_PASSWORD: password,
  GAIA_TENANT_ORIGIN_SUFFIX: 'localhost',
  GAIA_PROVISION_COMMAND: '/usr/bin/false', // Fail closed if an operation is attempted.
};
let provider, browser;
try {
  // A blocked space retains its encrypted initial request for display and recovery.
  execFileSync(process.execPath, ['--input-type=module', '-e', `
    import { openWorkspaces } from './apps/provider/src/workspaces.ts';
    openWorkspaces().create(new URLSearchParams({
      slug: 'fixture-jura', name: 'Jura', email: 'accueil@example.invalid', logoUrl: '', color: '#263e6c',
    }));
  `], { cwd: root, env });
  const db = new DatabaseSync(join(directory, 'provider.sqlite'));
  try {
    const insert = db.prepare('INSERT INTO workspace (slug, name, origin, status, handoff_until) VALUES (?, ?, ?, ?, ?)');
    insert.run('fixture-a-leman', 'Léman Services', 'https://lac.localhost', 'complete', null);
    insert.run('fixture-alpes', 'Alpes', 'https://alpes.localhost', 'ready', Date.now() + 3600_000);
  } finally {
    db.close();
  }
  provider = fork(join(root, 'apps/provider/server.mjs'), [], { cwd: root, env, stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
  await Promise.race([
    once(provider, 'message').then(([message]) => assert.equal(message.type, 'gaia-provider-ready')),
    once(provider, 'exit').then(([code]) => { throw Error(`Console arrêtée avant la recette (${code})`); }),
  ]);
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  await page.goto(origin);
  await page.getByLabel('Adresse e-mail', { exact: true }).fill(email);
  await page.getByRole('button', { name: 'Continuer', exact: true }).click();
  await page.getByLabel('Mot de passe', { exact: true }).fill(password);
  await page.getByLabel('Mot de passe', { exact: true }).press('Enter');
  await page.waitForURL(`${origin}/`);
  await page.waitForLoadState('networkidle');
  const search = page.getByRole('searchbox', { name: 'Rechercher un espace' });
  const filter = page.getByLabel('État', { exact: true });
  const companies = page.getByRole('row').filter({ hasText: /fixture-/ });
  async function expectRows(...names) {
    await page.waitForFunction(({ expected }) => {
      const rows = [...document.querySelectorAll('[role="row"], tr')].filter(row => row.textContent.includes('fixture-'));
      return rows.length === expected.length && rows.every((row, i) => row.textContent.includes(expected[i]));
    }, { expected: names });
  }
  async function searchFor(query) {
    await search.fill(query);
    await page.waitForURL(url => (url.searchParams.get('q') ?? '') === query);
  }
  await expectRows('Alpes', 'Jura', 'Léman');
  assert.match(await companies.filter({ hasText: 'Alpes' }).innerText(), /Invitation prête/);
  assert.match(await companies.filter({ hasText: 'Jura' }).innerText(), /Déploiement non confirmé/);
  assert.match(await companies.filter({ hasText: 'Léman' }).innerText(), /Transmission confirmée/);
  assert.equal(await companies.filter({ hasText: 'Alpes' }).getByRole('link', { name: 'https://alpes.localhost' }).getAttribute('href'), 'https://alpes.localhost');
  assert.equal(await companies.filter({ hasText: 'Jura' }).getByRole('link', { name: /non confirmée/i }).count(), 0);
  assert.match(await companies.filter({ hasText: 'Jura' }).innerText(), /Non confirmée/);
  for (const query of ['lEMAN SERVICES', 'fixture-a-leman', 'lac.localhost']) {
    await searchFor(query);
    await expectRows('Léman');
  }
  await searchFor('');
  for (const [label, names] of [['À traiter', ['Alpes', 'Jura']], ['Invitation prête', ['Alpes']], ['Déploiement bloqué', ['Jura']], ['Tous les états', ['Alpes', 'Jura', 'Léman']]]) {
    await filter.selectOption({ label });
    await expectRows(...names);
    await searchFor('Alpes');
    await expectRows(...(names.includes('Alpes') ? ['Alpes'] : []));
    await searchFor('Jura');
    await expectRows(...(names.includes('Jura') ? ['Jura'] : []));
    await searchFor('');
  }
  await filter.selectOption({ label: 'Déploiement bloqué' });
  await searchFor('aucun résultat');
  await expectRows();
  await page.getByRole('button', { name: 'Réinitialiser la recherche et les filtres' }).click();
  await expectRows('Alpes', 'Jura', 'Léman');
  assert.equal(await search.inputValue(), '');
  assert.equal(await filter.inputValue(), 'tous');
  await page.setViewportSize({ width: 390, height: 844 });
  await searchFor('jura');
  await expectRows('Jura');
  console.log('OK : tableau priorisé, origine, trois repères, quatre filtres combinés, résultat vide, remise à zéro et recherche sur écran étroit.');
  await filter.selectOption('deploiement-bloque');
  await companies.getByRole('link', { name: 'Jura', exact: true }).click();
  const writes = [];
  page.on('request', request => { if (request.method() === 'POST') writes.push(new URL(request.url()).pathname); });
  const settings = page.getByRole('navigation', { name: 'Réglages de l’espace' });
  for (const name of ['Accès', 'Capacités', 'Routes IA', 'Crédits IA', 'Apparence']) {
    await settings.getByRole('link', { name, exact: true }).click();
    await page.getByRole('heading', { name, exact: true }).waitFor();
    await page.getByRole('heading', { name: 'Jura', exact: true }).waitFor();
    await page.getByText('Déploiement non confirmé', { exact: true }).first().waitFor();
  }
  await page.getByRole('link', { name: 'Assistance', exact: true }).click();
  await page.getByRole('heading', { name: 'Assistance' }).waitFor();
  assert.equal(new URL(page.url()).origin, origin);
  await page.getByText('Console fournisseur', { exact: true }).waitFor();
  await page.getByRole('link', { name: 'Retour aux espaces' }).click();
  await expectRows('Jura');
  assert.equal(await search.inputValue(), 'jura');
  assert.equal(await filter.inputValue(), 'deploiement-bloque');
  assert.deepEqual(writes, [], 'Consulter les réglages et Assistance ne déclenche aucune opération.');
  console.log('OK : cinq sections, Assistance sous identité fournisseur et retour aux mêmes critères.');
} finally {
  await browser?.close();
  if (provider && provider.exitCode === null && provider.signalCode === null) {
    provider.kill();
    await once(provider, 'exit');
  }
  rmSync(directory, { recursive: true, force: true });
}
