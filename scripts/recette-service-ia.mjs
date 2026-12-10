import assert from 'node:assert/strict';
import { execFileSync, fork } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { createServer as createNetServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

// Browser acceptance against the compiled provider console with an isolated SQLite directory,
// a synthetic HTTP Orion service, and synthetic HTTPS tenant instances for Alpes and Jura.
const root = fileURLToPath(new URL('..', import.meta.url));
const directory = mkdtempSync(join(tmpdir(), 'gaia-service-ia-recipe-'));

async function freePort() {
  const probe = createNetServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise(resolve => probe.close(resolve));
  return port;
}

const prodKey = 'orion-prod-key-0123456789abcdef';
const prodRotatedKey = 'orion-prod-rotated-0123456789abc';
const essaisKey = 'orion-essais-key-0123456789ab';
const provisionSecret = 'service-ia-recipe-tenant-secret';
const email = 'service-ia-recipe@example.invalid';
const password = randomBytes(24).toString('hex');

const spaces = [
  { slug: 'alpes', name: 'Alpes' },
  { slug: 'jura', name: 'Jura' },
];

let orionServer, tenantServer, provider, browser;
try {
  // 1. Synthetic HTTP Orion OpenAI-compatible /v1/models endpoint.
  orionServer = createHttpServer((request, response) => {
    request.resume();
    request.on('end', () => {
      if (request.method !== 'GET' || request.url !== '/v1/models') {
        response.writeHead(404, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ error: 'not_found' }));
        return;
      }
      const auth = request.headers.authorization;
      if (auth === `Bearer ${prodKey}` || auth === `Bearer ${prodRotatedKey}`) {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({
          object: 'list',
          data: [
            {
              id: 'atlas-v2',
              owned_by: 'orion',
              capabilities: ['chat', 'tools'],
              context_window: 128_000,
              max_output_tokens: 4_096,
              pricing: { input: '1.50', output: '6', currency: 'CHF', unit: 'per_million_tokens' },
            },
            {
              id: 'orion-mini',
              owned_by: 'orion',
              capabilities: ['chat'],
              context_window: 32_768,
            },
          ],
        }));
        return;
      }
      if (auth === `Bearer ${essaisKey}`) {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({
          object: 'list',
          data: [
            {
              id: 'atlas-v2',
              owned_by: 'orion',
              capabilities: ['chat'],
              context_window: 64_000,
            },
          ],
        }));
        return;
      }
      response.writeHead(401, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ error: 'unauthorized' }));
    });
  });
  orionServer.listen(0, '127.0.0.1');
  await once(orionServer, 'listening');
  const orionOrigin = `http://127.0.0.1:${orionServer.address().port}`;

  // 2. Synthetic HTTPS tenant instances for Alpes and Jura (self-signed cert + localhost lookup hook).
  const keyFile = join(directory, 'tenants.key');
  const certFile = join(directory, 'tenants.crt');
  execFileSync('openssl', [
    'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
    '-subj', '/CN=tenants.localhost',
    '-addext', 'subjectAltName=DNS:alpes.localhost,DNS:jura.localhost',
    '-keyout', keyFile, '-out', certFile,
  ]);

  const tenantState = Object.fromEntries(spaces.map(({ slug }) => [slug, { routes: [], connections: {}, chat: { descriptions: {}, fallbackOrder: [] } }]));
  tenantServer = createHttpsServer({ key: readFileSync(keyFile), cert: readFileSync(certFile) }, (request, response) => {
    const slug = (request.headers.host ?? '').split('.')[0];
    const store = tenantState[slug];
    if (!store || request.headers.authorization !== `Bearer ${provisionSecret}`) {
      response.writeHead(store ? 401 : 404, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ error: 'unauthorized' }));
      return;
    }
    let body = '';
    request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      const { pathname } = new URL(request.url, 'https://tenant.invalid');
      const send = (status, payload) => {
        response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        response.end(JSON.stringify(payload));
      };
      if (request.method === 'GET' && pathname === '/api/inference/routes') return send(200, { routes: store.routes });
      if (request.method === 'GET' && pathname === '/api/inference/chat-catalogue') return send(200, store.chat);
      const connMatch = /^\/api\/inference\/connections\/([^/]+)$/.exec(pathname);
      if (request.method === 'PUT' && connMatch) {
        const parsed = JSON.parse(body);
        store.connections[connMatch[1]] = parsed;
        return send(200, { id: connMatch[1], label: parsed.label, endpoint: parsed.endpoint });
      }
      const routeMatch = /^\/api\/inference\/routes\/([^/]+)$/.exec(pathname);
      if (request.method === 'PUT' && routeMatch) {
        const parsed = JSON.parse(body);
        const applied = { id: routeMatch[1], ...parsed, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
        store.routes = [...store.routes.filter(route => route.id !== applied.id), applied];
        return send(200, applied);
      }
      return send(404, { error: 'not_found' });
    });
  });
  tenantServer.listen(0, '127.0.0.1');
  await once(tenantServer, 'listening');
  const tenantPort = tenantServer.address().port;

  const localhostHook = join(directory, 'localhost.mjs');
  writeFileSync(localhostHook, `import dns from 'node:dns';
const lookup = dns.lookup;
dns.lookup = function (hostname, options, callback) {
  if (typeof options === 'function') [callback, options] = [options, {}];
  if (typeof hostname !== 'string' || !hostname.endsWith('.localhost')) return lookup.call(this, hostname, options, callback);
  const address = { address: '127.0.0.1', family: 4 };
  const all = typeof options === 'object' && options?.all;
  process.nextTick(() => (all ? callback(null, [address]) : callback(null, address.address, address.family)));
};
`);

  const inspectCommand = join(directory, 'inspect.mjs');
  writeFileSync(inspectCommand, `#!/usr/bin/env node
const slug = process.argv[3];
console.log(JSON.stringify({ origin: 'https://' + slug + '.localhost:${tenantPort}', provisionSecret: ${JSON.stringify(provisionSecret)} }));
`, { mode: 0o700 });

  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const env = {
    ...process.env,
    NODE_ENV: 'test',
    NEXT_TELEMETRY_DISABLED: '1',
    PORT: String(port),
    GAIA_PROVIDER_HOST: '127.0.0.1',
    GAIA_PROVIDER_ORIGIN: origin,
    GAIA_PROVIDER_STATE_DIR: directory,
    GAIA_PROVIDER_STATE_KEY: randomBytes(32).toString('hex'),
    GAIA_PROVIDER_EMAIL: email,
    GAIA_PROVIDER_PASSWORD: password,
    GAIA_TENANT_ORIGIN_SUFFIX: 'localhost',
    GAIA_PROVISION_COMMAND: inspectCommand,
    GAIA_AI_SERVICE_TEST_ORIGINS: orionOrigin,
    NODE_EXTRA_CA_CERTS: certFile,
  };

  // Seed ready Alpes & Jura workspaces in the isolated SQLite database.
  execFileSync(process.execPath, ['--input-type=module', '-e', `
    import { openWorkspaces } from './apps/provider/src/workspaces.ts';
    openWorkspaces();
  `], { cwd: root, env });
  const db = new DatabaseSync(join(directory, 'provider.sqlite'));
  try {
    const insert = db.prepare("INSERT INTO workspace (slug, name, origin, status) VALUES (?, ?, ?, 'ready')");
    for (const { slug, name } of spaces) {
      insert.run(slug, name, `https://${slug}.localhost:${tenantPort}`);
    }
  } finally {
    db.close();
  }

  // 3. Start compiled provider console with NODE_ENV=test.
  provider = fork(join(root, 'apps/provider/server.mjs'), [], {
    cwd: root,
    env,
    execArgv: ['--import', localhostHook],
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
  });
  await Promise.race([
    once(provider, 'message').then(([message]) => assert.equal(message.type, 'gaia-provider-ready')),
    once(provider, 'exit').then(([code]) => { throw Error(`Console arrêtée avant la recette (${code})`); }),
  ]);

  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });

  // Sign in.
  await page.goto(origin);
  await page.getByLabel('Adresse e-mail', { exact: true }).fill(email);
  await page.getByRole('button', { name: 'Continuer', exact: true }).click();
  await page.getByLabel('Mot de passe', { exact: true }).fill(password);
  await page.getByLabel('Mot de passe', { exact: true }).press('Enter');
  await page.waitForURL(`${origin}/`);

  // Verify global navigation has only Espaces and Service IA, and persistent Console fournisseur brand.
  await page.getByRole('link', { name: 'Gaia — Console fournisseur' }).getByText('Console fournisseur', { exact: true }).waitFor();
  const navLinks = page.getByRole('navigation', { name: 'Console fournisseur' }).getByRole('link');
  assert.deepEqual(
    (await navLinks.allInnerTexts()).map(text => text.trim()),
    ['Espaces', 'Service IA'],
  );

  // Legacy /modeles redirects to /service-ia.
  await page.goto(`${origin}/modeles`);
  await page.waitForURL(`${origin}/service-ia`);
  await page.getByRole('heading', { name: 'Service IA', level: 1 }).waitFor();

  // Declare Orion service.
  await page.getByLabel('Nom du service').fill('Orion');
  await page.getByLabel('Endpoint HTTPS public').fill(`${orionOrigin}/v1`);
  await page.getByRole('button', { name: 'Déclarer le service' }).click();
  await page.getByRole('heading', { name: 'Orion', level: 2 }).waitFor();

  const orionSection = page.locator('section', { has: page.getByRole('heading', { name: 'Orion', level: 2 }) });

  // Register Production and Essais connections.
  await orionSection.getByLabel('Nom de la connexion').fill('Production');
  await orionSection.getByLabel('Clé').fill(prodKey);
  await orionSection.getByRole('button', { name: 'Enregistrer la connexion' }).click();
  await orionSection.getByText('Production · aucun espace concerné').waitFor();

  await orionSection.getByLabel('Nom de la connexion').fill('Essais');
  await orionSection.getByLabel('Clé').fill(essaisKey);
  await orionSection.getByRole('button', { name: 'Enregistrer la connexion' }).click();
  await orionSection.getByText('Essais · aucun espace concerné').waitFor();

  const prodDetails = orionSection.locator('details.service-ia-connection', { hasText: 'Production ·' });
  const essaisDetails = orionSection.locator('details.service-ia-connection', { hasText: 'Essais ·' });
  const prodId = (await prodDetails.getAttribute('id')).replace(/^connexion-/, '');
  const essaisId = (await essaisDetails.getAttribute('id')).replace(/^connexion-/, '');

  // Discover, filter, and pre-register atlas-v2 on Production (known published price).
  await prodDetails.getByRole('button', { name: 'Découvrir les modèles de « Production »' }).click();
  await prodDetails.getByRole('button', { name: 'Préenregistrer orion-mini' }).waitFor();
  await prodDetails.getByRole('searchbox', { name: 'Filtrer les modèles découverts de « Production »' }).fill('atlas');
  await prodDetails.getByRole('button', { name: 'Préenregistrer orion-mini' }).waitFor({ state: 'detached' });
  await prodDetails.getByRole('button', { name: 'Préenregistrer atlas-v2' }).click();
  await prodDetails.getByText('atlas-v2 préenregistré pour cette connexion.').waitFor();

  // Discover and pre-register atlas-v2 on Essais (missing published price: « non communiqué »).
  await essaisDetails.getByRole('button', { name: 'Découvrir les modèles de « Essais »' }).click();
  await essaisDetails.getByRole('button', { name: 'Préenregistrer atlas-v2' }).click();
  await essaisDetails.getByText('atlas-v2 préenregistré pour cette connexion.').waitFor();

  // Assign Orion / Production / atlas-v2 to Alpes and Jura via the real workspace assignment UI.
  for (const [slug, name, inputTariff, outputTariff] of [
    ['alpes', 'Rapide', '500', '800'],
    ['jura', 'Courant', '600', '900'],
  ]) {
    await page.goto(`${origin}/workspaces/${slug}/assignments`);
    const form = page.getByRole('form', { name: 'Affecter un modèle préenregistré à un usage' });
    await form.getByRole('button', { name: /Modèle préenregistré/ }).click();
    const options = page.getByRole('option');
    assert.equal(await options.filter({ hasText: 'Orion/Production / atlas-v2' }).count(), 1);
    assert.equal(await options.filter({ hasText: 'Orion/Essais / atlas-v2' }).count(), 1);
    await options.filter({ hasText: 'Orion/Production / atlas-v2' }).click();
    await form.getByLabel('Nom de modèle affiché').fill(name);
    await form.getByLabel('Tarif d’entrée (crédits IA par million de tokens)').fill(inputTariff);
    await form.getByLabel('Tarif de sortie (crédits IA par million de tokens)').fill(outputTariff);
    await form.getByRole('button', { name: 'Affecter et pousser vers l’espace' }).click();
    await page.getByText('Affectation poussée vers l’espace.').waitFor();
  }

  // Reopen /service-ia and verify Variante A hierarchy, prices, spaces concerned, and zero Gaia tariffs.
  await page.goto(`${origin}/service-ia`);
  await page.getByRole('heading', { name: 'Service IA', level: 1 }).waitFor();
  assert.equal(await prodDetails.getAttribute('open'), '');
  assert.equal(await essaisDetails.getAttribute('open'), null);
  await prodDetails.locator('summary', { hasText: 'Production · 2 espaces concernés' }).waitFor();
  await essaisDetails.locator('summary', { hasText: 'Essais · aucun espace concerné' }).waitFor();

  // Production shows Orion / Production, <code>atlas-v2</code>, published price with currency & unit, and Alpes + Jura.
  await prodDetails.getByText('Orion / Production', { exact: true }).waitFor();
  await prodDetails.locator('code', { hasText: 'atlas-v2' }).waitFor();
  await prodDetails.getByText('Prix publié : 1.50 CHF par million de tokens (entrée) · 6 CHF par million de tokens (sortie)').waitFor();
  const prodRegistered = prodDetails.locator('.service-ia-registered');
  await prodRegistered.getByRole('link', { name: 'Alpes' }).waitFor();
  await prodRegistered.getByRole('link', { name: 'Jura' }).waitFor();
  assert.equal(/500|800|600|900|barème/i.test(await prodDetails.innerText()), false, 'Aucun tarif Gaia dans le registre');

  // Expand Essais by clicking its <summary> and verify non communiqué + unused message.
  await essaisDetails.locator('summary').click();
  assert.equal(await essaisDetails.getAttribute('open'), '');
  await essaisDetails.getByText('Orion / Essais', { exact: true }).waitFor();
  await essaisDetails.locator('code', { hasText: 'atlas-v2' }).waitFor();
  await essaisDetails.getByText('Prix publié : non communiqué').waitFor();
  await essaisDetails.getByText('Aucun espace concerné : aucune affectation ne l’utilise.').first().waitFor();

  // Test ?connexion=<essaisId> focus: structural breadcrumb + Voir tout le registre + open & data-selected.
  await page.goto(`${origin}/service-ia?connexion=${encodeURIComponent(essaisId)}`);
  const breadcrumb = page.getByRole('navigation', { name: 'Fil d’Ariane' });
  await breadcrumb.getByRole('link', { name: 'Service IA' }).waitFor();
  await breadcrumb.getByText('Orion', { exact: true }).waitFor();
  await breadcrumb.getByRole('link', { name: 'Essais' }).waitFor();
  assert.equal(await page.locator(`#connexion-${essaisId}`).getAttribute('open'), '');
  assert.equal(await page.locator(`#connexion-${essaisId}`).getAttribute('data-selected'), 'true');
  assert.equal(await page.locator(`#connexion-${prodId}`).getAttribute('open'), null);
  assert.equal(await page.locator(`#connexion-${prodId}`).getAttribute('data-selected'), null);

  // Return to full registry via Voir tout le registre.
  await page.getByRole('link', { name: 'Voir tout le registre' }).click();
  await page.waitForURL(`${origin}/service-ia`);
  assert.equal(await page.locator(`#connexion-${prodId}`).getAttribute('open'), '');
  assert.equal(await page.locator(`#connexion-${essaisId}`).getAttribute('data-selected'), null);

  // Verify 409 deletion refusal on still-assigned Production atlas-v2 names Alpes and Jura.
  await prodDetails.getByRole('button', { name: 'Supprimer atlas-v2', exact: true }).click();
  const deleteDialog = page.getByRole('dialog');
  await deleteDialog.getByRole('button', { name: 'Supprimer', exact: true }).click();
  await deleteDialog.getByText(/Alpes.*Jura/).waitFor();
  await deleteDialog.getByRole('button', { name: 'Annuler', exact: true }).click();

  // Verify key rotation on Production pushes to both Alpes and Jura.
  await prodDetails.getByRole('button', { name: 'Remplacer la clé', exact: true }).click();
  const rotateDialog = page.getByRole('dialog');
  await rotateDialog.getByRole('heading', { name: 'Remplacer la clé de connexion', exact: true }).waitFor();
  await rotateDialog.getByText('Portée inter-espaces — connexion Orion / Production : cette action remplace la clé pour les espaces Alpes, Jura.', { exact: true }).waitFor();
  await rotateDialog.getByLabel('Nouvelle clé').fill(prodRotatedKey);
  await rotateDialog.getByRole('button', { name: 'Confirmer la rotation', exact: true }).click();
  await page.getByText('Rotation confirmée et acquittée par 2 instances.').waitFor();
  assert.equal(tenantState.alpes.connections[prodId].key, prodRotatedKey);
  assert.equal(tenantState.jura.connections[prodId].key, prodRotatedKey);

  // Verify deleting unused Essais succeeds.
  await essaisDetails.locator('summary').click();
  await essaisDetails.getByRole('button', { name: 'Supprimer la connexion « Essais »', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
  await page.getByText('Connexion d’inférence supprimée.').waitFor();
  await essaisDetails.waitFor({ state: 'detached' });

  console.log('OK : Service IA variante A, navigation globale, ?connexion=, Orion/Production & Orion/Essais, atlas-v2, prix publié vs non communiqué, Alpes/Jura et opérations #178.');
} finally {
  await browser?.close();
  if (provider && provider.exitCode === null && provider.signalCode === null) {
    provider.kill();
    await once(provider, 'exit');
  }
  if (orionServer) await new Promise(resolve => { orionServer.closeAllConnections(); orionServer.close(resolve); });
  if (tenantServer) await new Promise(resolve => { tenantServer.closeAllConnections(); tenantServer.close(resolve); });
  rmSync(directory, { recursive: true, force: true });
}
