import assert from 'node:assert/strict';
import { startProviderRecetteHarness } from './recette-provider-harness.mjs';

// Browser acceptance for ticket #204: key replacement in Service IA with explicit inter-space scope,
// safe cancellation, validation controls, real push to Alpes & Jura, unused connection Essais, and
// write-only secret guarantees across DOM, SSR HTML, and workspace routes.
const prodInitialKey = 'orion-prod-old-key-0123456789abc';
const prodCandidateKey = 'orion-prod-cancelled-key-0123456';
const prodNewKey = 'orion-prod-new-key-0123456789abc';
const essaisInitialKey = 'orion-essais-old-key-0123456789a';
const essaisNewKey = 'orion-essais-new-key-0123456789a';
const allKeys = [prodInitialKey, prodCandidateKey, prodNewKey, essaisInitialKey, essaisNewKey];

function assertNoKeyLeak(text, where) {
  for (const key of allKeys) {
    assert.equal(text.includes(key), false, `Secret leaked in ${where}`);
  }
}

const orionAuthLog = [];
const harness = await startProviderRecetteHarness({
  prefix: 'gaia-key-rotation-recipe-',
  email: 'key-rotation-recipe@example.invalid',
  provisionSecret: 'key-rotation-recipe-tenant-secret',
  spaces: [
    { slug: 'alpes', name: 'Alpes' },
    { slug: 'jura', name: 'Jura' },
  ],
  createStore: () => ({ routes: [], connections: {}, pushedKeys: {}, chat: { descriptions: {}, fallbackOrder: [] } }),
  handleOrion(request, response) {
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
  },
  handleTenant({ store, method, pathname, body, send }) {
    if (method === 'GET' && pathname === '/api/inference/routes') return send(200, { routes: store.routes });
    if (method === 'GET' && pathname === '/api/inference/chat-catalogue') return send(200, store.chat);
    if (method === 'GET' && pathname === '/api/models/catalogue') {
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
    if (method === 'PUT' && connMatch) {
      const parsed = JSON.parse(body);
      store.connections[connMatch[1]] = parsed;
      (store.pushedKeys[connMatch[1]] ??= []).push(parsed.key);
      return send(200, { id: connMatch[1], label: parsed.label, endpoint: parsed.endpoint });
    }
    const routeMatch = /^\/api\/inference\/routes\/([^/]+)$/.exec(pathname);
    if (method === 'PUT' && routeMatch) {
      const parsed = JSON.parse(body);
      const applied = { id: routeMatch[1], ...parsed, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
      store.routes = [...store.routes.filter(route => route.id !== applied.id), applied];
      return send(200, applied);
    }
    return send(404, { error: 'not_found' });
  },
});

try {
  const { origin, orionOrigin, tenantState, page } = harness;

  // Track any POST to /api/ai-services/connections/rotate.
  let rotateRequests = 0;
  page.on('request', (req) => {
    if (req.method() === 'POST' && new URL(req.url()).pathname === '/api/ai-services/connections/rotate') {
      rotateRequests += 1;
    }
  });

  await page.goto(`${origin}/service-ia`);
  await page.getByRole('button', { name: 'Déclarer un service IA' }).click();
  await page.getByLabel('Nom du service').fill('Orion');
  await page.getByLabel('Endpoint HTTPS public').fill(`${orionOrigin}/v1`);
  await page.getByRole('button', { name: 'Déclarer le service' }).click();
  await page.getByRole('heading', { name: 'Orion', level: 3 }).waitFor();

  const orionSection = page.locator('section', { has: page.getByRole('heading', { name: 'Orion', level: 3 }) });

  await orionSection.getByRole('button', { name: 'Ajouter une connexion' }).click();
  await page.getByLabel('Nom de la connexion').fill('Production');
  await page.getByLabel('Clé', { exact: true }).fill(prodInitialKey);
  await page.getByRole('button', { name: 'Enregistrer la connexion' }).click();
  await orionSection.getByRole('heading', { name: 'Production · aucun espace', level: 4, exact: true }).waitFor();

  await orionSection.getByRole('button', { name: 'Ajouter une connexion' }).click();
  await page.getByLabel('Nom de la connexion').fill('Essais');
  await page.getByLabel('Clé', { exact: true }).fill(essaisInitialKey);
  await page.getByRole('button', { name: 'Enregistrer la connexion' }).click();
  await orionSection.getByRole('heading', { name: 'Essais · aucun espace', level: 4, exact: true }).waitFor();

  const prodConnection = orionSection.locator('.service-ia-connection').filter({ has: page.getByRole('heading', { name: /^Production · /, level: 4 }) });
  const essaisConnection = orionSection.locator('.service-ia-connection').filter({ has: page.getByRole('heading', { name: /^Essais · /, level: 4 }) });
  const prodId = (await prodConnection.getAttribute('id')).replace(/^connexion-/, '');

  await prodConnection.getByRole('button', { name: 'Découvrir les modèles de « Production »' }).click();
  await prodConnection.getByRole('button', { name: 'Préenregistrer atlas-v2' }).click();
  await prodConnection.getByText('atlas-v2 préenregistré pour cette connexion.').waitFor();

  for (const [slug, name, inputTariff, outputTariff] of [
    ['alpes', 'Rapide', '500', '800'],
    ['jura', 'Courant', '600', '900'],
  ]) {
    await page.goto(`${origin}/workspaces/${slug}/assignments`);
    await page.getByRole('button', { name: 'Affecter un modèle' }).click();
    const form = page.getByRole('form', { name: 'Affecter un modèle préenregistré à un usage' });
    await form.getByRole('button', { name: /Modèle préenregistré/ }).click();
    await page.getByRole('option', { name: /Orion\/Production \/ atlas-v2/ }).click();
    await form.getByLabel('Nom de modèle affiché').fill(name);
    await form.getByLabel('Tarif d’entrée (crédits IA par million de tokens)').fill(inputTariff);
    await form.getByLabel('Tarif de sortie (crédits IA par million de tokens)').fill(outputTariff);
    await page.getByRole('button', { name: 'Affecter et pousser vers l’espace' }).click();
    await page.getByText('Affectation poussée vers l’espace.').waitFor();
  }

  await page.goto(`${origin}/service-ia`);
  await prodConnection.getByRole('heading', { name: 'Production · 2 espaces', level: 4, exact: true }).waitFor();

  // A. Remplacer la clé on Orion / Production names Orion / Production, Alpes, and Jura before validation.
  await prodConnection.getByRole('button', { name: 'Remplacer la clé', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('heading', { name: 'Remplacer la clé de connexion', exact: true }).waitFor();
  await dialog.getByText('Orion / Production', { exact: true }).waitFor();
  await dialog.getByText('Portée inter-espaces — connexion Orion / Production : cette action remplace la clé pour les espaces Alpes, Jura.', { exact: true }).waitFor();
  await dialog.getByText(/Alpes \(alpes\) — chat : atlas-v2/).waitFor();
  await dialog.getByText(/Jura \(jura\) — chat : atlas-v2/).waitFor();

  const keyInput = dialog.getByLabel('Nouvelle clé', { exact: true });
  assert.equal(await keyInput.getAttribute('type'), 'password');
  assert.equal(await keyInput.getAttribute('autocomplete'), 'new-password');

  // B. Enter candidate key + click Annuler: zero POST to /rotate and subsequent discovery still sends OLD key.
  await keyInput.fill(prodCandidateKey);
  await dialog.getByRole('button', { name: 'Annuler', exact: true }).click();
  await dialog.waitFor({ state: 'detached' });
  assert.equal(rotateRequests, 0, 'Cancelling key replacement must send zero rotate requests');

  orionAuthLog.length = 0;
  await prodConnection.getByRole('button', { name: 'Découvrir les modèles de « Production »' }).click();
  await prodConnection.getByText('1 modèle découvert pour cette clé.').waitFor();
  assert.deepEqual(orionAuthLog, [`Bearer ${prodInitialKey}`]);
  assert.equal(tenantState.alpes.connections[prodId].key, prodInitialKey);
  assert.equal(tenantState.jura.connections[prodId].key, prodInitialKey);

  // Reopening verifies rotationKey was cleared on cancel.
  await prodConnection.getByRole('button', { name: 'Remplacer la clé', exact: true }).click();
  assert.equal(await keyInput.inputValue(), '');
  await dialog.getByRole('button', { name: 'Annuler', exact: true }).click();
  await dialog.waitFor({ state: 'detached' });

  // C. Remplacer la clé on Orion / Essais names Orion / Essais and states no space uses it.
  await essaisConnection.getByRole('button', { name: 'Remplacer la clé', exact: true }).click();
  await dialog.getByRole('heading', { name: 'Remplacer la clé de connexion', exact: true }).waitFor();
  await dialog.getByText('Orion / Essais', { exact: true }).waitFor();
  await dialog.getByText('Connexion Orion / Essais : aucun espace n’utilise actuellement cette connexion.', { exact: true }).waitFor();
  await dialog.getByRole('button', { name: 'Annuler', exact: true }).click();
  await dialog.waitFor({ state: 'detached' });

  // D. Short invalid key ('trop-court'): 422 error under field, key unchanged.
  await prodConnection.getByRole('button', { name: 'Remplacer la clé', exact: true }).click();
  await keyInput.fill('trop-court');
  await dialog.getByRole('button', { name: 'Confirmer la rotation', exact: true }).click();
  await dialog.getByText('La clé doit compter de 16 à 512 caractères imprimables, sans espace.').waitFor();
  assert.equal(tenantState.alpes.connections[prodId].key, prodInitialKey);
  assert.equal(tenantState.jura.connections[prodId].key, prodInitialKey);

  // E. Real replacement on Orion / Production (both Alpes & Jura ack): confirmation toast, both instances
  // received new key, subsequent discovery sends NEW Bearer token.
  await keyInput.fill(prodNewKey);
  await dialog.getByRole('button', { name: 'Confirmer la rotation', exact: true }).click();
  await dialog.waitFor({ state: 'detached' });
  await page.getByText('Rotation confirmée et acquittée par 2 instances.').waitFor();
  assert.equal(tenantState.alpes.connections[prodId].key, prodNewKey);
  assert.equal(tenantState.jura.connections[prodId].key, prodNewKey);
  assert.equal(tenantState.alpes.pushedKeys[prodId].at(-1), prodNewKey);
  assert.equal(tenantState.jura.pushedKeys[prodId].at(-1), prodNewKey);

  orionAuthLog.length = 0;
  await prodConnection.getByRole('button', { name: 'Découvrir les modèles de « Production »' }).click();
  await prodConnection.getByText('1 modèle découvert pour cette clé.').waitFor();
  assert.deepEqual(orionAuthLog, [`Bearer ${prodNewKey}`]);

  // F. Real replacement on Orion / Essais (0 spaces): confirmation message and new key sent on discovery.
  await essaisConnection.getByRole('button', { name: 'Remplacer la clé', exact: true }).click();
  await keyInput.fill(essaisNewKey);
  await dialog.getByRole('button', { name: 'Confirmer la rotation', exact: true }).click();
  await dialog.waitFor({ state: 'detached' });
  await page.getByText('Clé remplacée dans le registre (aucun espace concerné).').waitFor();

  orionAuthLog.length = 0;
  await essaisConnection.getByRole('button', { name: 'Découvrir les modèles de « Essais »' }).click();
  await essaisConnection.getByText('1 modèle découvert pour cette clé.').waitFor();
  assert.deepEqual(orionAuthLog, [`Bearer ${essaisNewKey}`]);

  // G. Write-only verification: neither old nor new keys appear in DOM or SSR HTML of /service-ia or /workspaces/alpes/catalogue.
  assertNoKeyLeak(await page.evaluate(() => document.documentElement.outerHTML), 'DOM /service-ia');
  const serviceIaSsr = await (await page.request.get(`${origin}/service-ia`)).text();
  assertNoKeyLeak(serviceIaSsr, 'SSR /service-ia');

  await page.goto(`${origin}/workspaces/alpes/catalogue`);
  await page.getByRole('heading', { name: 'Routes IA', exact: true }).waitFor();
  assertNoKeyLeak(await page.evaluate(() => document.documentElement.outerHTML), 'DOM /workspaces/alpes/catalogue');
  const catalogueSsr = await (await page.request.get(`${origin}/workspaces/alpes/catalogue`)).text();
  assertNoKeyLeak(catalogueSsr, 'SSR /workspaces/alpes/catalogue');

  console.log('OK : recette #204 remplacement de clé (portée inter-espaces Alpes/Jura, Essais sans espace, annulation sans effet, 422, push réel, découverte avec nouvelle clé, écriture seule).');
} finally {
  await harness.close();
}
