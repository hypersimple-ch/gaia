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
import { assertNoTouchZone, assertTouchZones, withTouchPage } from './recette-touch-zone.mjs';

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
  const filter = page.getByRole('button', { name: /État/i });
  async function selectFilter(label) {
    await filter.click();
    await page.getByRole('option', { name: label, exact: true }).click();
  }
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
  assert.match(await companies.filter({ hasText: 'Léman' }).innerText(), /Invitation transmise/);
  assert.equal(await companies.filter({ hasText: 'Alpes' }).getByRole('link', { name: 'https://alpes.localhost' }).getAttribute('href'), 'https://alpes.localhost');
  assert.equal(await companies.filter({ hasText: 'Jura' }).getByRole('link', { name: /non confirmée/i }).count(), 0);
  assert.match(await companies.filter({ hasText: 'Jura' }).innerText(), /Non confirmée/);
  for (const query of ['lEMAN SERVICES', 'fixture-a-leman', 'lac.localhost']) {
    await searchFor(query);
    await expectRows('Léman');
  }
  await searchFor('');
  for (const [label, names] of [['À traiter', ['Alpes', 'Jura']], ['Invitation prête', ['Alpes']], ['Déploiement bloqué', ['Jura']], ['Tous les états', ['Alpes', 'Jura', 'Léman']]]) {
    await selectFilter(label);
    await expectRows(...names);
    await searchFor('Alpes');
    await expectRows(...(names.includes('Alpes') ? ['Alpes'] : []));
    await searchFor('Jura');
    await expectRows(...(names.includes('Jura') ? ['Jura'] : []));
    await searchFor('');
  }
  await selectFilter('Déploiement bloqué');
  await searchFor('aucun résultat');
  await expectRows();
  await page.getByRole('button', { name: 'Réinitialiser la recherche et les filtres' }).click();
  await expectRows('Alpes', 'Jura', 'Léman');
  assert.equal(await search.inputValue(), '');
  assert.match(await filter.innerText(), /Tous les états/);
  await page.setViewportSize({ width: 390, height: 844 });
  await searchFor('jura');
  await expectRows('Jura');
  console.log('OK : tableau priorisé, origine, trois repères, quatre filtres combinés, résultat vide, remise à zéro et recherche sur écran étroit.');
  // On a touch screen, a touch just above or below a button of the console still reaches it, icon-only
  // buttons included; with a mouse, there is no zone (#228).
  await withTouchPage(page, `${origin}/`, async touchPage => {
    const more = touchPage.getByRole('button', { name: /^Plus d’actions pour / }).first();
    await assertTouchZones([
      [touchPage.getByRole('button', { name: 'Menu', exact: true }), 36],
      [touchPage.getByRole('link', { name: 'Créer un espace', exact: true }), 36],
      [more, 32],
      [touchPage.getByRole('button', { name: 'Actualiser le suivi', exact: true }), 48],
    ]);
    const moreBox = await more.boundingBox();
    await touchPage.touchscreen.tap(moreBox.x + moreBox.width / 2, moreBox.y - 4);
    await touchPage.getByRole('menu').waitFor();
  });
  await assertNoTouchZone(page.getByRole('button', { name: /^Plus d’actions pour / }).first());
  console.log('OK : zone de toucher de 44 px autour des boutons de la page Espaces sur écran tactile, « … » compris ; aucune avec une souris.');
  await selectFilter('Déploiement bloqué');
  await companies.getByRole('link', { name: 'Renseigner le déploiement vérifié', exact: true }).click();
  await page.waitForURL(url => url.hash === '#reprise');
  const recovery = page.getByRole('region', {name: 'Reprise du déploiement'});
  assert.equal(await recovery.getByRole('heading').first().getAttribute('id'), 'reprise');
  const writes = [];
  page.on('request', request => { if (request.method() === 'POST') writes.push(new URL(request.url()).pathname); });
  const originField = recovery.getByLabel('Origine HTTPS confirmée');
  const secretField = recovery.getByLabel('Secret de provisionnement');
  await recovery.getByRole('button', {name:'Reprendre sur l’instance vérifiée'}).click();
  await recovery.getByText('Indiquez le secret de provisionnement.', {exact:true}).waitFor();
  assert.equal(await secretField.getAttribute('aria-invalid'), 'true');
  await originField.fill('https://fixture-jura.localhost');
  await secretField.fill('synthetic-cancelled-value');
  await recovery.getByRole('button', {name:'Annuler'}).click();
  assert.equal(await originField.inputValue(), '');
  assert.equal(await secretField.inputValue(), '');
  const refresh = recovery.getByRole('button', {name:'Actualiser le suivi'});
  await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/branding')),
    refresh.click(),
  ]);
  const settings = page.getByRole('navigation', { name: 'Réglages de l’espace' });
  await secretField.fill('synthetic-unsaved-value');
  await settings.getByRole('link', { name: 'Accès', exact: true }).click();
  await page.getByRole('heading', { name: 'Accès', exact: true }).waitFor();
  await page.goBack();
  await recovery.waitFor();
  assert.equal(await secretField.inputValue(), '');
  for (const name of ['Accès', 'Capacités', 'Routes IA', 'Crédits IA', 'Apparence']) {
    await settings.getByRole('link', { name, exact: true }).click();
    await page.getByRole('heading', { name, exact: true }).waitFor();
    await page.getByRole('heading', { name: 'Jura', exact: true }).waitFor();
    // The banner of the fiche: « Déploiement non confirmé. <instruction> ».
    await page.getByText('Déploiement non confirmé.', { exact: true }).waitFor();
  }
  // Assistance is hidden until it exists (#56, #205).
  assert.equal(await settings.getByRole('link', { name: 'Assistance' }).count(), 0);
  assert.equal(new URL(page.url()).origin, origin);
  // Still the console's header: at 390 px, its name sits in the closed « Menu » drawer.
  await page.getByRole('button', { name: 'Menu', exact: true }).waitFor();
  await page.getByRole('navigation', { name: 'Fil d’Ariane' }).getByRole('link', { name: 'Espaces', exact: true }).click();
  await expectRows('Jura');
  assert.equal(await search.inputValue(), 'jura');
  assert.match(await filter.innerText(), /Déploiement bloqué/);
  assert.deepEqual(writes, [], 'Consulter les réglages ne déclenche aucune opération.');
  console.log('OK : cinq sections, sans Assistance, et retour aux mêmes critères.');
} finally {
  await browser?.close();
  if (provider && provider.exitCode === null && provider.signalCode === null) {
    provider.kill();
    await once(provider, 'exit');
  }
  rmSync(directory, { recursive: true, force: true });
}
