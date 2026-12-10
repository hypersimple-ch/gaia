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

// Browser acceptance for ticket #204: key replacement in Service IA with explicit inter-space scope,
// safe cancellation, validation controls, real push to Alpes & Jura, unused connection Essais, and
// write-only secret guarantees across DOM, SSR HTML, and workspace routes.
const root = fileURLToPath(new URL('..', import.meta.url));
const directory = mkdtempSync(join(tmpdir(), 'gaia-key-rotation-recipe-'));

async function freePort() {
  const probe = createNetServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise(resolve => probe.close(resolve));
  return port;
}

const prodInitialKey = 'orion-prod-old-key-0123456789abc';
const prodCandidateKey = 'orion-prod-cancelled-key-0123456';
const prodNewKey = 'orion-prod-new-key-0123456789abc';
const essaisInitialKey = 'orion-essais-old-key-0123456789a';
const essaisNewKey = 'orion-essais-new-key-0123456789a';
const allKeys = [prodInitialKey, prodCandidateKey, prodNewKey, essaisInitialKey, essaisNewKey];

const provisionSecret = 'key-rotation-recipe-tenant-secret';
const email = 'key-rotation-recipe@example.invalid';
const password = randomBytes(24).toString('hex');

const spaces = [
  { slug: 'alpes', name: 'Alpes' },
  { slug: 'jura', name: 'Jura' },
];

function assertNoKeyLeak(text, where) {
  for (const key of allKeys) {
    assert.equal(text.includes(key), false, `Secret leaked in ${where}`);
  }
}

let orionServer, tenantServer, provider, browser;
try {
  // 1. Isolated synthetic HTTP Orion service recording Authorization Bearer headers.
  const orionAuthLog = [];
  orionServer = createHttpServer((request, response) => {
    request.resume();
    request.on('end', () => {
      if (request.method !== 'GET' || request.url !== '/v1/models') {
        response.writeHead(404, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ error: 'not_found' }));
        return;
      }
      const auth = request.headers.authorization ?? '';
      orionAuthLog.push(auth);
      if (auth === `Bearer ${prodInitialKey}` || auth === `Bearer ${prodNewKey}`) {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({
          object: 'list',
          data: [
            {
              id: 'atlas-v2',
              owned_by: 'orion',
              capabilities: ['chat'],
              context_window: 128_000,
              max_output_tokens: 4_096,
              pricing: { input: '1.50', output: '6', currency: 'CHF', unit: 'per_million_tokens' },
            },
          ],
        }));
        return;
      }
      if (auth === `Bearer ${essaisInitialKey}` || auth === `Bearer ${essaisNewKey}`) {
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

  // 2. Isolated mock HTTPS tenant instances (Alpes & Jura) tracking pushed keys.
  const keyFile = join(directory, 'tenants.key');
  const certFile = join(directory, 'tenants.crt');
  execFileSync('openssl', [
    'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
    '-subj', '/CN=tenants.localhost',
    '-addext', 'subjectAltName=DNS:alpes.localhost,DNS:jura.localhost',
    '-keyout', keyFile, '-out', certFile,
  ]);

  const tenantState = Object.fromEntries(spaces.map(({ slug }) => [
    slug,
    { routes: [], connections: {}, pushedKeys: {}, chat: { descriptions: {}, fallbackOrder: [] } },
  ]));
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
      if (request.method === 'GET' && pathname === '/api/models/catalogue') {
        return send(200, {
          revision: 'rev-1',
          defaultName: store.routes[0]?.name ?? '',
          fallbackNames: [],
          routes: store.routes.map(route => ({
            id: route.id,
            gateway: 'orion',
            provider: 'orion',
            model: route.model,
            inputCredits: route.inputCreditsPerMillion,
            outputCredits: route.outputCreditsPerMillion,
            contextBytes: 128_000,
            fingerprint: `${route.id}-fp`,
          })),
          models: store.routes.map((route, idx) => ({
            id: `cat-${idx + 1}`,
            name: route.name,
            description: '',
            routeId: route.id,
            fingerprint: `${route.id}-fp`,
          })),
        });
      }
      const connMatch = /^\/api\/inference\/connections\/([^/]+)$/.exec(pathname);
      if (request.method === 'PUT' && connMatch) {
        const parsed = JSON.parse(body);
        store.connections[connMatch[1]] = parsed;
        (store.pushedKeys[connMatch[1]] ??= []).push(parsed.key);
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

  // Track any POST to /api/ai-services/connections/rotate.
  let rotateRequests = 0;
  page.on('request', (req) => {
    if (req.method() === 'POST' && new URL(req.url()).pathname === '/api/ai-services/connections/rotate') {
      rotateRequests += 1;
    }
  });

  // Sign in and set up synthetic Orion (Production used by Alpes & Jura, Essais unused).
  await page.goto(origin);
  await page.getByLabel('Adresse e-mail', { exact: true }).fill(email);
  await page.getByRole('button', { name: 'Continuer', exact: true }).click();
  await page.getByLabel('Mot de passe', { exact: true }).fill(password);
  await page.getByLabel('Mot de passe', { exact: true }).press('Enter');
  await page.waitForURL(`${origin}/`);

  await page.goto(`${origin}/service-ia`);
  await page.getByLabel('Nom du service').fill('Orion');
  await page.getByLabel('Endpoint HTTPS public').fill(`${orionOrigin}/v1`);
  await page.getByRole('button', { name: 'Déclarer le service' }).click();
  await page.getByRole('heading', { name: 'Orion', level: 2 }).waitFor();

  const orionSection = page.locator('section', { has: page.getByRole('heading', { name: 'Orion', level: 2 }) });

  await orionSection.getByLabel('Nom de la connexion').fill('Production');
  await orionSection.getByLabel('Clé').fill(prodInitialKey);
  await orionSection.getByRole('button', { name: 'Enregistrer la connexion' }).click();
  await orionSection.getByText('Production · aucun espace concerné').waitFor();

  await orionSection.getByLabel('Nom de la connexion').fill('Essais');
  await orionSection.getByLabel('Clé').fill(essaisInitialKey);
  await orionSection.getByRole('button', { name: 'Enregistrer la connexion' }).click();
  await orionSection.getByText('Essais · aucun espace concerné').waitFor();

  const prodDetails = orionSection.locator('details.service-ia-connection', { hasText: 'Production ·' });
  const essaisDetails = orionSection.locator('details.service-ia-connection', { hasText: 'Essais ·' });
  const prodId = (await prodDetails.getAttribute('id')).replace(/^connexion-/, '');

  await prodDetails.getByRole('button', { name: 'Découvrir les modèles de « Production »' }).click();
  await prodDetails.getByRole('button', { name: 'Préenregistrer atlas-v2' }).click();
  await prodDetails.getByText('atlas-v2 préenregistré pour cette connexion.').waitFor();

  for (const [slug, name, inputTariff, outputTariff] of [
    ['alpes', 'Rapide', '500', '800'],
    ['jura', 'Courant', '600', '900'],
  ]) {
    await page.goto(`${origin}/workspaces/${slug}/assignments`);
    const form = page.getByRole('form', { name: 'Affecter un modèle préenregistré à un usage' });
    await form.getByRole('button', { name: /Modèle préenregistré/ }).click();
    await page.getByRole('option', { name: /Orion\/Production \/ atlas-v2/ }).click();
    await form.getByLabel('Nom de modèle affiché').fill(name);
    await form.getByLabel('Tarif d’entrée (crédits IA par million de tokens)').fill(inputTariff);
    await form.getByLabel('Tarif de sortie (crédits IA par million de tokens)').fill(outputTariff);
    await form.getByRole('button', { name: 'Affecter et pousser vers l’espace' }).click();
    await page.getByText('Affectation poussée vers l’espace.').waitFor();
  }

  await page.goto(`${origin}/service-ia`);
  await prodDetails.locator('summary', { hasText: 'Production · 2 espaces concernés' }).waitFor();

  // A. Remplacer la clé on Orion / Production names Orion / Production, Alpes, and Jura before validation.
  await prodDetails.getByRole('button', { name: 'Remplacer la clé', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('heading', { name: 'Remplacer la clé de connexion', exact: true }).waitFor();
  await dialog.getByText('Orion / Production', { exact: true }).waitFor();
  await dialog.getByText('Portée inter-espaces — connexion Orion / Production : cette action remplace la clé pour les espaces Alpes, Jura.', { exact: true }).waitFor();
  await dialog.getByText(/Alpes \(alpes\) — chat : atlas-v2/).waitFor();
  await dialog.getByText(/Jura \(jura\) — chat : atlas-v2/).waitFor();

  const keyInput = dialog.getByLabel('Nouvelle clé');
  assert.equal(await keyInput.getAttribute('type'), 'password');
  assert.equal(await keyInput.getAttribute('autocomplete'), 'new-password');

  // B. Enter candidate key + click Annuler: zero POST to /rotate and subsequent discovery still sends OLD key.
  await keyInput.fill(prodCandidateKey);
  await dialog.getByRole('button', { name: 'Annuler', exact: true }).click();
  await dialog.waitFor({ state: 'detached' });
  assert.equal(rotateRequests, 0, 'Cancelling key replacement must send zero rotate requests');

  orionAuthLog.length = 0;
  await prodDetails.getByRole('button', { name: 'Découvrir les modèles de « Production »' }).click();
  await prodDetails.getByText('1 modèle découvert pour cette clé.').waitFor();
  assert.deepEqual(orionAuthLog, [`Bearer ${prodInitialKey}`]);
  assert.equal(tenantState.alpes.connections[prodId].key, prodInitialKey);
  assert.equal(tenantState.jura.connections[prodId].key, prodInitialKey);

  // Reopening verifies rotationKey was cleared on cancel.
  await prodDetails.getByRole('button', { name: 'Remplacer la clé', exact: true }).click();
  assert.equal(await dialog.getByLabel('Nouvelle clé').inputValue(), '');
  await dialog.getByRole('button', { name: 'Annuler', exact: true }).click();
  await dialog.waitFor({ state: 'detached' });

  // C. Remplacer la clé on Orion / Essais names Orion / Essais and states no space uses it.
  await essaisDetails.locator('summary').click();
  await essaisDetails.getByRole('button', { name: 'Remplacer la clé', exact: true }).click();
  await dialog.getByRole('heading', { name: 'Remplacer la clé de connexion', exact: true }).waitFor();
  await dialog.getByText('Orion / Essais', { exact: true }).waitFor();
  await dialog.getByText('Connexion Orion / Essais : aucun espace n’utilise actuellement cette connexion.', { exact: true }).waitFor();
  await dialog.getByRole('button', { name: 'Annuler', exact: true }).click();
  await dialog.waitFor({ state: 'detached' });

  // D. Short invalid key ('trop-court'): 422 error under field, key unchanged.
  await prodDetails.getByRole('button', { name: 'Remplacer la clé', exact: true }).click();
  await dialog.getByLabel('Nouvelle clé').fill('trop-court');
  await dialog.getByRole('button', { name: 'Confirmer la rotation', exact: true }).click();
  await dialog.getByText('La clé doit compter de 16 à 512 caractères imprimables, sans espace.').waitFor();
  assert.equal(tenantState.alpes.connections[prodId].key, prodInitialKey);
  assert.equal(tenantState.jura.connections[prodId].key, prodInitialKey);

  // E. Real replacement on Orion / Production (both Alpes & Jura ack): confirmation toast, both instances
  // received new key, subsequent discovery sends NEW Bearer token.
  await dialog.getByLabel('Nouvelle clé').fill(prodNewKey);
  await dialog.getByRole('button', { name: 'Confirmer la rotation', exact: true }).click();
  await dialog.waitFor({ state: 'detached' });
  await page.getByText('Rotation confirmée et acquittée par 2 instances.').waitFor();
  assert.equal(tenantState.alpes.connections[prodId].key, prodNewKey);
  assert.equal(tenantState.jura.connections[prodId].key, prodNewKey);
  assert.equal(tenantState.alpes.pushedKeys[prodId].at(-1), prodNewKey);
  assert.equal(tenantState.jura.pushedKeys[prodId].at(-1), prodNewKey);

  orionAuthLog.length = 0;
  await prodDetails.getByRole('button', { name: 'Découvrir les modèles de « Production »' }).click();
  await prodDetails.getByText('1 modèle découvert pour cette clé.').waitFor();
  assert.deepEqual(orionAuthLog, [`Bearer ${prodNewKey}`]);

  // F. Real replacement on Orion / Essais (0 spaces): confirmation message and new key sent on discovery.
  await essaisDetails.getByRole('button', { name: 'Remplacer la clé', exact: true }).click();
  await dialog.getByLabel('Nouvelle clé').fill(essaisNewKey);
  await dialog.getByRole('button', { name: 'Confirmer la rotation', exact: true }).click();
  await dialog.waitFor({ state: 'detached' });
  await page.getByText('Clé remplacée dans le registre (aucun espace concerné).').waitFor();

  orionAuthLog.length = 0;
  await essaisDetails.getByRole('button', { name: 'Découvrir les modèles de « Essais »' }).click();
  await essaisDetails.getByText('1 modèle découvert pour cette clé.').waitFor();
  assert.deepEqual(orionAuthLog, [`Bearer ${essaisNewKey}`]);

  // G. Write-only verification: neither old nor new keys appear in DOM or SSR HTML of /service-ia or /workspaces/alpes/catalogue.
  assertNoKeyLeak(await page.evaluate(() => document.documentElement.outerHTML), 'DOM /service-ia');
  const serviceIaSsr = await (await page.request.get(`${origin}/service-ia`)).text();
  assertNoKeyLeak(serviceIaSsr, 'SSR /service-ia');

  await page.goto(`${origin}/workspaces/alpes/catalogue`);
  await page.getByRole('heading', { name: 'Modèles accessibles aux collaborateurs' }).waitFor();
  assertNoKeyLeak(await page.evaluate(() => document.documentElement.outerHTML), 'DOM /workspaces/alpes/catalogue');
  const catalogueSsr = await (await page.request.get(`${origin}/workspaces/alpes/catalogue`)).text();
  assertNoKeyLeak(catalogueSsr, 'SSR /workspaces/alpes/catalogue');

  console.log('OK : recette #204 remplacement de clé (portée inter-espaces Alpes/Jura, Essais sans espace, annulation sans effet, 422, push réel, découverte avec nouvelle clé, écriture seule).');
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
