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

// Browser acceptance for ticket #203 against the compiled provider console with an isolated SQLite
// directory, a synthetic HTTP Orion service (Production & Essais), and synthetic HTTPS tenant instances
// for Alpes and Jura, plus one blocked space (Rhône).
const root = fileURLToPath(new URL('..', import.meta.url));
const directory = mkdtempSync(join(tmpdir(), 'gaia-routes-ia-recipe-'));

async function freePort() {
  const probe = createNetServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise(resolve => probe.close(resolve));
  return port;
}

const prodKey = 'orion-prod-key-0123456789abcdef';
const essaisKey = 'orion-essais-key-0123456789ab';
const provisionSecret = 'routes-ia-recipe-tenant-secret';
const email = 'routes-ia-recipe@example.invalid';
const password = randomBytes(24).toString('hex');

const activeSpaces = [
  { slug: 'alpes', name: 'Alpes' },
  { slug: 'jura', name: 'Jura' },
];
const blockedSpace = { slug: 'rhone', name: 'Rhône' };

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
      if (auth === `Bearer ${prodKey}`) {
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

  // 2. Synthetic HTTPS tenant instances for Alpes and Jura.
  const keyFile = join(directory, 'tenants.key');
  const certFile = join(directory, 'tenants.crt');
  execFileSync('openssl', [
    'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
    '-subj', '/CN=tenants.localhost',
    '-addext', 'subjectAltName=DNS:alpes.localhost,DNS:jura.localhost',
    '-keyout', keyFile, '-out', certFile,
  ]);

  const tenantState = Object.fromEntries(activeSpaces.map(({ slug }) => [
    slug,
    { routes: [], connections: {}, chat: { descriptions: {}, fallbackOrder: [] }, revisionCount: 0 },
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
      const connMatch = /^\/api\/inference\/connections\/([^/]+)$/.exec(pathname);
      if (request.method === 'PUT' && connMatch) {
        const parsed = JSON.parse(body);
        store.connections[connMatch[1]] = parsed;
        return send(200, { id: connMatch[1], label: parsed.label, endpoint: parsed.endpoint });
      }
      const routeMatch = /^\/api\/inference\/routes\/([^/]+)$/.exec(pathname);
      if (request.method === 'PUT' && routeMatch) {
        const parsed = JSON.parse(body);
        const existing = store.routes.find(route => route.id === routeMatch[1]);
        if (parsed.expectedRevision !== undefined && (!existing || existing.revision !== parsed.expectedRevision)) {
          return send(409, { error: 'revision_conflict' });
        }
        store.revisionCount += 1;
        const applied = {
          id: routeMatch[1],
          connectionId: parsed.connectionId,
          model: parsed.model,
          usage: parsed.usage,
          name: parsed.name,
          inputCreditsPerMillion: parsed.inputCreditsPerMillion,
          outputCreditsPerMillion: parsed.outputCreditsPerMillion,
          revision: `rev-${store.revisionCount}`,
          ...(parsed.approve && parsed.approvedBy ? { approvedBy: parsed.approvedBy, approvedAt: new Date().toISOString() } : {}),
          createdAt: existing?.createdAt ?? new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        store.routes = [...store.routes.filter(route => route.id !== applied.id), applied];
        return send(200, applied);
      }
      if (request.method === 'PUT' && pathname === '/api/inference/chat-catalogue') {
        store.chat = JSON.parse(body);
        return send(200, store.chat);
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

  // Seed ready Alpes & Jura workspaces plus blocked Rhône workspace in the isolated SQLite database.
  execFileSync(process.execPath, ['--input-type=module', '-e', `
    import { openWorkspaces } from './apps/provider/src/workspaces.ts';
    openWorkspaces();
  `], { cwd: root, env });
  const db = new DatabaseSync(join(directory, 'provider.sqlite'));
  try {
    const insert = db.prepare('INSERT INTO workspace (slug, name, origin, status) VALUES (?, ?, ?, ?)');
    for (const { slug, name } of activeSpaces) {
      insert.run(slug, name, `https://${slug}.localhost:${tenantPort}`, 'ready');
    }
    insert.run(blockedSpace.slug, blockedSpace.name, null, 'provision_failed');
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

  // Prepare Orion / Production & Orion / Essais with atlas-v2 on both via /service-ia.
  await page.goto(`${origin}/service-ia`);
  await page.getByLabel('Nom du service').fill('Orion');
  await page.getByLabel('Endpoint HTTPS public').fill(`${orionOrigin}/v1`);
  await page.getByRole('button', { name: 'Déclarer le service' }).click();
  await page.getByRole('heading', { name: 'Orion', level: 2 }).waitFor();

  const orionSection = page.locator('section', { has: page.getByRole('heading', { name: 'Orion', level: 2 }) });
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

  await prodDetails.getByRole('button', { name: 'Découvrir les modèles de « Production »' }).click();
  await prodDetails.getByRole('button', { name: 'Préenregistrer atlas-v2' }).click();
  await prodDetails.getByText('atlas-v2 préenregistré pour cette connexion.').waitFor();

  await essaisDetails.getByRole('button', { name: 'Découvrir les modèles de « Essais »' }).click();
  await essaisDetails.getByRole('button', { name: 'Préenregistrer atlas-v2' }).click();
  await essaisDetails.getByText('atlas-v2 préenregistré pour cette connexion.').waitFor();

  // Verify legacy /workspaces/alpes/assignments redirects to /workspaces/alpes/catalogue preserving query params.
  await page.goto(`${origin}/workspaces/alpes/assignments?vue=invitation-prete&q=alpes`);
  await page.waitForURL(`${origin}/workspaces/alpes/catalogue?vue=invitation-prete&q=alpes`);

  // Verify Alpes › Routes IA unified inside WorkspaceSheet: selector disambiguates Production vs Essais,
  // form announces "Portée : Alpes uniquement" before saving, zero Connexions section & zero keys.
  const assignForm = page.getByRole('form', { name: 'Affecter un modèle préenregistré à un usage' });
  await assignForm.getByText('Portée : Alpes uniquement').waitFor();
  await assignForm.getByRole('button', { name: /Modèle préenregistré/ }).click();
  const options = page.getByRole('option');
  assert.equal(await options.filter({ hasText: 'Orion/Production / atlas-v2' }).count(), 1);
  assert.equal(await options.filter({ hasText: 'Orion/Essais / atlas-v2' }).count(), 1);
  await options.filter({ hasText: 'Orion/Production / atlas-v2' }).click();
  await assignForm.getByLabel('Nom de modèle affiché').fill('Rapide');
  await assignForm.getByLabel('Tarif d’entrée (crédits IA par million de tokens)').fill('500');
  await assignForm.getByLabel('Tarif de sortie (crédits IA par million de tokens)').fill('800');
  await assignForm.getByRole('button', { name: 'Affecter et pousser vers l’espace' }).click();
  await page.getByText('Affectation poussée vers l’espace.').waitFor();
  const routesSection = page.locator('.assignments-routes');
  await routesSection.locator('.assignments-route-row:not(.assignments-route-unassigned)', { hasText: 'Rapide' }).waitFor();

  // Assign Condensation on Orion / Production too (two routes sharing the same connection), leave Memory unassigned.
  const condensationRadio = assignForm.getByRole('radio', { name: 'Condensation du contexte' });
  await assignForm.locator('label.react-aria-Radio', { hasText: 'Condensation du contexte' }).click();
  assert.equal(await condensationRadio.isChecked(), true);
  await assignForm.getByRole('button', { name: /Modèle préenregistré/ }).click();
  await page.getByRole('option', { name: 'Orion/Production / atlas-v2' }).click();
  await assignForm.getByLabel('Nom de modèle affiché').fill('Condensation');
  await assignForm.getByLabel('Tarif d’entrée (crédits IA par million de tokens)').fill('200');
  await assignForm.getByLabel('Tarif de sortie (crédits IA par million de tokens)').fill('600');
  await assignForm.getByRole('button', { name: 'Affecter et pousser vers l’espace' }).click();

  // Verify route rows: 2 routes on Orion / Production (repeated clickable link) + 1 Non affectée route.
  await routesSection.locator('.assignments-route-row:not(.assignments-route-unassigned)', { hasText: 'Rapide' }).waitFor();
  await routesSection.locator('.assignments-route-row:not(.assignments-route-unassigned)', { hasText: 'Condensation' }).getByText('Condensation du contexte', { exact: true }).waitFor();
  const prodLinks = routesSection.getByRole('link', { name: 'Orion / Production', exact: true });
  assert.equal(await prodLinks.count(), 2, 'La connexion Orion / Production est répétée et cliquable sur les deux routes');
  for (let i = 0; i < 2; i += 1) {
    assert.equal(await prodLinks.nth(i).getAttribute('href'), `/service-ia?connexion=${prodId}#connexion-${prodId}`);
  }
  await routesSection.locator('.assignments-route-unassigned', { hasText: 'Mémoire persistante' }).getByText('Non affectée').waitFor();

  // Zero local Connexions section, zero password/key inputs, zero secret keys in page HTML/text.
  assert.equal(await page.getByRole('heading', { name: /Connexions/i }).count(), 0);
  assert.equal(await page.locator('input[type="password"]').count(), 0);
  assert.equal(await page.locator('input[name="key"]').count(), 0);
  const bodyContent = await page.content();
  assert.equal(bodyContent.includes(prodKey), false);
  assert.equal(bodyContent.includes(essaisKey), false);

  // Assign Orion / Production / atlas-v2 to Jura as well (with its own tariffs 600 / 900).
  await page.goto(`${origin}/workspaces/jura/catalogue`);
  const juraForm = page.getByRole('form', { name: 'Affecter un modèle préenregistré à un usage' });
  await juraForm.getByText('Portée : Jura uniquement').waitFor();
  await juraForm.getByRole('button', { name: /Modèle préenregistré/ }).click();
  await page.getByRole('option', { name: 'Orion/Production / atlas-v2' }).click();
  await juraForm.getByLabel('Nom de modèle affiché').fill('Courant');
  await juraForm.getByLabel('Tarif d’entrée (crédits IA par million de tokens)').fill('600');
  await juraForm.getByLabel('Tarif de sortie (crédits IA par million de tokens)').fill('900');
  await juraForm.getByRole('button', { name: 'Affecter et pousser vers l’espace' }).click();
  await page.getByText('Affectation poussée vers l’espace.').waitFor();

  // Edit Alpes chat route (Rapide) and condensation route (Condensation): verify "Alpes uniquement" before
  // validation, persistence on reload, and Jura tariffs unchanged.
  await page.goto(`${origin}/workspaces/alpes/catalogue`);
  await page.locator('.assignments-route-row', { hasText: 'Rapide' }).getByRole('button', { name: 'Modifier', exact: true }).click();
  let dlg = page.getByRole('dialog');
  await dlg.getByText('Portée : Alpes uniquement').waitFor();
  await dlg.getByLabel('Tarif d’entrée (crédits IA par million de tokens)').fill('750');
  await dlg.getByLabel('Tarif de sortie (crédits IA par million de tokens)').fill('1200');
  await dlg.getByRole('button', { name: 'Prévisualiser le changement' }).click();
  await dlg.getByText('Portée : Alpes uniquement').waitFor();
  await dlg.getByRole('checkbox', { name: /^J’approuve explicitement/ }).press('Space');
  await dlg.getByRole('button', { name: 'Approuver et pousser' }).click();
  await dlg.waitFor({ state: 'detached' });
  await page.getByText('Affectation poussée vers l’espace.').waitFor();
  await page.locator('.assignments-route-row', { hasText: 'Rapide' }).getByText('750 / 1200 crédits IA par million de tokens (entrée / sortie)').waitFor();

  // Edit Condensation singleton route via Modifier button as well.
  await page.locator('.assignments-route-row:not(.assignments-route-unassigned)', { hasText: 'Condensation' }).getByRole('button', { name: 'Modifier', exact: true }).click();
  dlg = page.getByRole('dialog');
  await dlg.getByRole('heading', { name: 'Modifier l’affectation — Condensation du contexte' }).waitFor();
  await dlg.getByText('Portée : Alpes uniquement').waitFor();
  await dlg.getByLabel('Tarif d’entrée (crédits IA par million de tokens)').fill('250');
  await dlg.getByRole('button', { name: 'Prévisualiser le changement' }).click();
  await dlg.getByText('Portée : Alpes uniquement').waitFor();
  await dlg.getByRole('checkbox', { name: /^J’approuve explicitement/ }).press('Space');
  await dlg.getByRole('button', { name: 'Approuver et pousser' }).click();
  await dlg.waitFor({ state: 'detached' });
  await page.locator('.assignments-route-row:not(.assignments-route-unassigned)', { hasText: 'Condensation' }).getByText('250 / 600 crédits IA par million de tokens (entrée / sortie)').waitFor();

  // Reload Alpes and confirm persisted tariffs, then check Jura tariffs remained 600 / 900.
  await page.reload();
  await page.locator('.assignments-route-row', { hasText: 'Rapide' }).getByText('750 / 1200 crédits IA par million de tokens (entrée / sortie)').waitFor();
  await page.locator('.assignments-route-row:not(.assignments-route-unassigned)', { hasText: 'Condensation' }).getByText('250 / 600 crédits IA par million de tokens (entrée / sortie)').waitFor();

  await page.goto(`${origin}/workspaces/jura/catalogue`);
  await page.locator('.assignments-route-row', { hasText: 'Courant' }).getByText('600 / 900 crédits IA par million de tokens (entrée / sortie)').waitFor();

  // Round-trip: Alpes › Routes IA -> click Orion / Production -> /service-ia?connexion=... under Console fournisseur
  // -> click Alpes -> Espaces › Alpes › Routes IA breadcrumb + Retour à Orion / Production -> click back to Orion / Production.
  await page.goto(`${origin}/workspaces/alpes/catalogue`);
  await page.locator('.assignments-routes').getByRole('link', { name: 'Orion / Production', exact: true }).first().click();
  await page.waitForURL(`${origin}/service-ia?connexion=${prodId}#connexion-${prodId}`);
  await page.getByRole('link', { name: 'Gaia — Console fournisseur' }).getByText('Console fournisseur', { exact: true }).waitFor();
  await page.locator(`#connexion-${prodId}[open][data-selected="true"]`).waitFor();

  await page.locator(`#connexion-${prodId} .service-ia-spaces`).first().getByRole('link', { name: 'Alpes', exact: true }).click();
  await page.waitForURL(`${origin}/workspaces/alpes/catalogue?depuis=connexion&connexion=${prodId}`);
  await page.getByRole('link', { name: 'Gaia — Console fournisseur' }).getByText('Console fournisseur', { exact: true }).waitFor();
  const sheetBreadcrumb = page.getByRole('navigation', { name: 'Fil d’Ariane' });
  await sheetBreadcrumb.getByRole('link', { name: 'Espaces', exact: true }).waitFor();
  await sheetBreadcrumb.getByRole('link', { name: 'Alpes', exact: true }).waitFor();
  await sheetBreadcrumb.getByRole('link', { name: 'Routes IA', exact: true }).waitFor();
  const backToConn = page.getByRole('link', { name: 'Retour à Orion / Production', exact: true });
  await backToConn.click();
  await page.waitForURL(`${origin}/service-ia?connexion=${prodId}#connexion-${prodId}`);
  await page.locator(`#connexion-${prodId}[open][data-selected="true"]`).waitFor();

  // Filtered Espaces (/?vue=...&q=...) -> Alpes -> Routes IA -> Retour aux espaces restores search & filter.
  await page.goto(`${origin}/?vue=invitation-prete&q=alpes`);
  await page.getByRole('row').filter({ hasText: 'Alpes' }).getByRole('link', { name: 'Alpes', exact: true }).click();
  await page.waitForURL(`${origin}/workspaces/alpes/branding?vue=invitation-prete&q=alpes`);
  await page.getByRole('navigation', { name: 'Réglages de l’espace' }).getByRole('link', { name: 'Routes IA', exact: true }).click();
  await page.waitForURL(`${origin}/workspaces/alpes/catalogue?vue=invitation-prete&q=alpes`);
  await page.getByRole('link', { name: 'Retour aux espaces', exact: true }).click();
  await page.waitForURL(url => url.pathname === '/' && url.searchParams.get('vue') === 'invitation-prete' && url.searchParams.get('q') === 'alpes');
  assert.equal(await page.getByRole('searchbox', { name: 'Rechercher un espace' }).inputValue(), 'alpes');
  assert.match(await page.getByRole('button', { name: /État/i }).innerText(), /Invitation prête/);

  // Blocked space (Rhône): motivated unavailability, zero Connexions section, zero key input/value.
  await page.goto(`${origin}/workspaces/${blockedSpace.slug}/catalogue`);
  await page.getByRole('heading', { name: 'Rhône', level: 1 }).waitFor();
  await page.getByRole('heading', { name: 'Routes IA', exact: true }).waitFor();
  await page.getByText('Échec du déploiement', { exact: true }).waitFor();
  await page.getByText('Confirmez le provisionnement de l’espace avant de configurer ses routes IA.').waitFor();
  assert.equal(await page.getByRole('heading', { name: /Connexions/i }).count(), 0);
  assert.equal(await page.locator('.sheet-content input[type="password"]').count(), 0);
  assert.equal(await page.locator('input[name="key"]').count(), 0);
  const blockedContent = await page.content();
  assert.equal(blockedContent.includes(prodKey), false);
  assert.equal(blockedContent.includes(essaisKey), false);

  console.log('OK : Routes IA (#203) — redirection /assignments, lignes par route & Non affectée, Orion/Production vs Essais, portée Alpes uniquement, aller-retour Service IA, retour Espaces filtré et espace bloqué.');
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
