import assert from 'node:assert/strict';
import { startProviderRecetteHarness } from './recette-provider-harness.mjs';

// Browser acceptance against the compiled provider console with an isolated SQLite directory,
// a synthetic HTTP Orion service, and synthetic HTTPS tenant instances for Alpes and Jura.
const prodKey = 'orion-prod-key-0123456789abcdef';
const prodRotatedKey = 'orion-prod-rotated-0123456789abc';
const essaisKey = 'orion-essais-key-0123456789ab';

const harness = await startProviderRecetteHarness({
  prefix: 'gaia-service-ia-recipe-',
  email: 'service-ia-recipe@example.invalid',
  provisionSecret: 'service-ia-recipe-tenant-secret',
  spaces: [
    { slug: 'alpes', name: 'Alpes' },
    { slug: 'jura', name: 'Jura' },
  ],
  createStore: () => ({ routes: [], connections: {}, chat: { descriptions: {}, fallbackOrder: [] } }),
  handleOrion(request, response) {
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
  },
  handleTenant({ store, method, pathname, body, send }) {
    if (method === 'GET' && pathname === '/api/inference/routes') return send(200, { routes: store.routes });
    if (method === 'GET' && pathname === '/api/inference/chat-catalogue') return send(200, store.chat);
    const connMatch = /^\/api\/inference\/connections\/([^/]+)$/.exec(pathname);
    if (method === 'PUT' && connMatch) {
      const parsed = JSON.parse(body);
      store.connections[connMatch[1]] = parsed;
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
  await page.getByRole('button', { name: 'Déclarer un service IA' }).click();
  await page.getByLabel('Nom du service').fill('Orion');
  await page.getByLabel('Endpoint HTTPS public').fill(`${orionOrigin}/v1`);
  await page.getByRole('button', { name: 'Déclarer le service' }).click();
  await page.getByRole('heading', { name: 'Orion', level: 2 }).waitFor();

  const orionSection = page.locator('section', { has: page.getByRole('heading', { name: 'Orion', level: 2 }) });

  // Register Production and Essais connections.
  await orionSection.getByRole('button', { name: 'Ajouter une connexion' }).click();
  await page.getByLabel('Nom de la connexion').fill('Production');
  await page.getByLabel('Clé').fill(prodKey);
  await page.getByRole('button', { name: 'Enregistrer la connexion' }).click();
  await orionSection.getByText('Production · aucun espace concerné').waitFor();

  await orionSection.getByRole('button', { name: 'Ajouter une connexion' }).click();
  await page.getByLabel('Nom de la connexion').fill('Essais');
  await page.getByLabel('Clé').fill(essaisKey);
  await page.getByRole('button', { name: 'Enregistrer la connexion' }).click();
  await orionSection.getByText('Essais · aucun espace concerné').waitFor();

  const prodDetails = orionSection.locator('details.service-ia-connection', { hasText: 'Production ·' });
  const essaisDetails = orionSection.locator('details.service-ia-connection', { hasText: 'Essais ·' });
  const prodId = (await prodDetails.getAttribute('id')).replace(/^connexion-/, '');
  const essaisId = (await essaisDetails.getAttribute('id')).replace(/^connexion-/, '');

  // Verify GaiaDisclosure accordion height transition and reduced-motion override.
  const disclosureAnimation = await prodDetails.evaluate((element) => {
    const style = getComputedStyle(element);
    const contentStyle = getComputedStyle(element, '::details-content');
    return {
      hasClass: element.classList.contains('gaia-disclosure'),
      interpolateSize: style.interpolateSize,
      transitionProperty: contentStyle.transitionProperty,
    };
  });
  assert.equal(disclosureAnimation.hasClass, true);
  assert.equal(disclosureAnimation.interpolateSize, 'allow-keywords');
  assert.match(disclosureAnimation.transitionProperty, /block-size/);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  const reducedTransition = await prodDetails.evaluate((element) => getComputedStyle(element, '::details-content').transitionProperty);
  assert.equal(reducedTransition, 'none');
  await page.emulateMedia({ reducedMotion: 'no-preference' });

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
    await page.getByRole('button', { name: 'Affecter un modèle' }).click();
    const form = page.getByRole('form', { name: 'Affecter un modèle préenregistré à un usage' });
    await form.getByRole('button', { name: /Modèle préenregistré/ }).click();
    const options = page.getByRole('option');
    assert.equal(await options.filter({ hasText: 'Orion/Production / atlas-v2' }).count(), 1);
    assert.equal(await options.filter({ hasText: 'Orion/Essais / atlas-v2' }).count(), 1);
    await options.filter({ hasText: 'Orion/Production / atlas-v2' }).click();
    await form.getByLabel('Nom de modèle affiché').fill(name);
    await form.getByLabel('Tarif d’entrée (crédits IA par million de tokens)').fill(inputTariff);
    await form.getByLabel('Tarif de sortie (crédits IA par million de tokens)').fill(outputTariff);
    await page.getByRole('button', { name: 'Affecter et pousser vers l’espace' }).click();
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

  // The entries of a menu that delete or cut off come last, in the order of the others, and are reached by
  // the keyboard like them: down opens the menu on the first entry.
  const prodMenu = prodDetails.getByRole('button', { name: 'Actions de la connexion « Production »', exact: true });
  await prodMenu.focus();
  await prodMenu.press('ArrowDown');
  const prodEntries = page.getByRole('menu').getByRole('menuitem');
  assert.deepEqual((await prodEntries.allInnerTexts()).map(text => text.trim()),
    ['Désactiver en urgence', 'Supprimer la connexion « Production »']);
  const dangerous = await prodEntries.evaluateAll(entries => entries.map(entry => entry.hasAttribute('data-destructive')));
  assert.deepEqual(dangerous, [...dangerous].sort(), 'Une entrée dangereuse précède une entrée ordinaire');
  assert.equal(dangerous.at(-1), true);
  assert.equal(await prodEntries.first().evaluate(entry => entry === document.activeElement), true);
  await page.keyboard.press('ArrowDown');
  assert.equal(await prodEntries.last().evaluate(entry => entry === document.activeElement), true);
  await page.keyboard.press('Escape');
  await page.getByRole('menu').waitFor({ state: 'detached' });

  // On a touch screen, an invisible zone of 44 px surrounds each button of the console, which keeps its look:
  // a touch just above or below it still reaches it, icon-only buttons included; a touch a pixel past the zone
  // does not. With a mouse, there is no zone.
  async function reach(button) {
    await button.scrollIntoViewIfNeeded();
    return button.evaluate((element) => {
      const { top, bottom, left, width, height } = element.getBoundingClientRect();
      const x = left + width / 2;
      const zone = Math.max(0, (44 - height) / 2);
      const at = (y) => element.contains(document.elementFromPoint(x, y));
      return { height, zone, inside: [at(top - zone + 1), at(bottom + zone - 1)], past: [at(top - zone - 1), at(bottom + zone + 1)] };
    });
  }
  const touchContext = await page.context().browser().newContext({
    hasTouch: true, viewport: { width: 390, height: 844 }, storageState: await page.context().storageState(),
  });
  try {
    const touchPage = await touchContext.newPage();
    await touchPage.goto(`${origin}/service-ia`);
    assert.equal(await touchPage.evaluate(() => matchMedia('(pointer: coarse)').matches), true, 'Pointeur tactile attendu');
    const touchProd = touchPage.locator(`#connexion-${prodId}`);
    const touched = [
      [touchPage.getByRole('button', { name: 'Menu', exact: true }), 36],
      [touchPage.getByRole('button', { name: 'Déclarer un service IA', exact: true }), 36],
      [touchProd.getByRole('button', { name: 'Remplacer la clé', exact: true }), 36],
      [touchPage.getByRole('button', { name: 'Informations sur Service IA', exact: true }), 32],
      [touchProd.getByRole('button', { name: 'Actions de la connexion « Production »', exact: true }), 32],
    ];
    for (const [button, height] of touched) {
      const measured = await reach(button);
      const name = await button.getAttribute('aria-label') ?? await button.innerText();
      assert.equal(Math.round(measured.height), height, `${name} : hauteur sur écran tactile`);
      assert.deepEqual(measured.inside, [true, true], `${name} : un toucher juste au-dessus ou au-dessous l’atteint`);
      assert.deepEqual(measured.past, [false, false], `${name} : un toucher au-delà de la zone de 44 px ne l’atteint pas`);
    }
    // A real touch just above the « … » of a connection opens its menu.
    const touchMenu = touchProd.getByRole('button', { name: 'Actions de la connexion « Production »', exact: true });
    const box = await touchMenu.boundingBox();
    await touchPage.touchscreen.tap(box.x + box.width / 2, box.y - 4);
    await touchPage.getByRole('menuitem', { name: 'Désactiver en urgence', exact: true }).waitFor();
    await touchPage.keyboard.press('Escape');
  } finally {
    await touchContext.close();
  }
  for (const button of [
    prodDetails.getByRole('button', { name: 'Remplacer la clé', exact: true }),
    prodDetails.getByRole('button', { name: 'Actions de la connexion « Production »', exact: true }),
  ]) {
    const { inside } = await reach(button);
    assert.deepEqual(inside, [false, false], 'Pas de zone de toucher avec une souris');
  }

  // Verify deleting unused Essais succeeds.
  await essaisDetails.locator('summary').click();
  await essaisDetails.getByRole('button', { name: 'Actions de la connexion « Essais »', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Supprimer la connexion « Essais »', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
  await page.getByText('Connexion d’inférence supprimée.').waitFor();
  await essaisDetails.waitFor({ state: 'detached' });

  console.log('OK : Service IA variante A, navigation globale, ?connexion=, Orion/Production & Orion/Essais, atlas-v2, prix publié vs non communiqué, Alpes/Jura et opérations #178.');
} finally {
  await harness.close();
}
