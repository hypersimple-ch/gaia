import assert from 'node:assert/strict';
import { startProviderRecetteHarness } from './recette-provider-harness.mjs';
import { assertNoTouchZone, assertTouchZones, withTouchPage } from './recette-touch-zone.mjs';

// Browser acceptance against the compiled provider console with an isolated SQLite directory,
// a synthetic HTTP Orion service, and synthetic HTTPS tenant instances for Alpes and Jura.
const prodKey = 'orion-prod-key-0123456789abcdef';
const prodRotatedKey = 'orion-prod-rotated-0123456789abc';
const essaisKey = 'orion-essais-key-0123456789ab';

// Each row of a table of models reads at once (#231): the first lines of its cells on the same line, and
// every action, « Supprimer » or « Préenregistrer », ending at the edge of its column.
async function assertModelRowsReadAtOnce(table) {
  const rows = await table.locator('tbody tr').evaluateAll(rows => rows.filter(row => row.querySelector('.gaia-table-action')).map(row => {
    const firstLine = (element) => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT, { acceptNode: node => node.textContent.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT });
      const text = walker.nextNode();
      if (!text) return null;
      const range = document.createRange();
      range.selectNodeContents(text);
      const [rect] = range.getClientRects();
      return rect;
    };
    const cells = [...row.cells];
    const label = cells.at(-1).querySelector('.gaia-action-label:not([aria-hidden="true"])') ?? cells.at(-1).querySelector('.gaia-table-action');
    const lines = [...cells.slice(0, -1).map(firstLine), firstLine(label)].filter(Boolean);
    const actionCell = cells.at(-1);
    return {
      name: cells[0].innerText.trim(),
      middles: lines.map(rect => rect.top + rect.height / 2),
      end: firstLine(label).right - (actionCell.getBoundingClientRect().right - parseFloat(getComputedStyle(actionCell).paddingInlineEnd)),
    };
  }));
  assert.ok(rows.length > 1);
  for (const { name, middles, end } of rows) {
    assert.ok(Math.max(...middles) - Math.min(...middles) <= 1.5, `premières lignes de « ${name} » sur la même ligne : ${middles.map(value => value.toFixed(1)).join(', ')}`);
    assert.ok(Math.abs(end) <= 0.5, `action de « ${name} » au bord de sa colonne (${end.toFixed(1)} px)`);
  }
}

// The synthetic Orion answers its list of models at once, unless the recipe holds it (« Découverte… ») or
// takes it down (the discovery fails and what was discovered stays).
let orionHeld = Promise.resolve();
let orionDown = false;
// Seven more models for Production: with atlas-v2 and orion-mini, nine are discovered, beyond the eight
// above which a field filters them.
const moreProductionModels = ['nova-1', 'nova-2', 'nova-3', 'vega-1', 'vega-2', 'lyra-1', 'lyra-2']
  .map(id => ({ id, owned_by: 'orion', capabilities: ['chat'] }));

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
    request.on('end', async () => {
      await orionHeld;
      if (orionDown) {
        response.writeHead(503, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ error: 'unavailable' }));
        return;
      }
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
            ...moreProductionModels,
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

  // Verify global navigation has only Espaces, Service IA and Avis, and persistent Console fournisseur brand.
  await page.getByRole('link', { name: 'Gaia — Console fournisseur' }).getByText('Console fournisseur', { exact: true }).waitFor();
  const navLinks = page.getByRole('navigation', { name: 'Console fournisseur' }).getByRole('link');
  assert.deepEqual(
    (await navLinks.allInnerTexts()).map(text => text.trim()),
    ['Espaces', 'Service IA', 'Avis'],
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
  await page.getByRole('heading', { name: 'Orion', level: 3 }).waitFor();

  const orionSection = page.locator('section', { has: page.getByRole('heading', { name: 'Orion', level: 3 }) });

  // Register Production and Essais connections.
  await orionSection.getByRole('button', { name: 'Ajouter une connexion' }).click();
  await page.getByLabel('Nom de la connexion').fill('Production');
  await page.getByLabel('Clé', { exact: true }).fill(prodKey);
  await page.getByRole('button', { name: 'Enregistrer la connexion' }).click();
  await orionSection.getByRole('heading', { name: 'Production · aucun espace', level: 4, exact: true }).waitFor();

  await orionSection.getByRole('button', { name: 'Ajouter une connexion' }).click();
  await page.getByLabel('Nom de la connexion').fill('Essais');
  await page.getByLabel('Clé', { exact: true }).fill(essaisKey);
  await page.getByRole('button', { name: 'Enregistrer la connexion' }).click();
  await orionSection.getByRole('heading', { name: 'Essais · aucun espace', level: 4, exact: true }).waitFor();

  const prodConnection = orionSection.locator('.service-ia-connection').filter({ has: page.getByRole('heading', { name: /^Production · /, level: 4 }) });
  const essaisConnection = orionSection.locator('.service-ia-connection').filter({ has: page.getByRole('heading', { name: /^Essais · /, level: 4 }) });
  const prodId = (await prodConnection.getAttribute('id')).replace(/^connexion-/, '');
  const essaisId = (await essaisConnection.getAttribute('id')).replace(/^connexion-/, '');

  // Connections are always open: each has its title line, and « Découvrir les modèles » under its table,
  // or under « Aucun modèle préenregistré. » while it holds none.
  await prodConnection.getByText('Aucun modèle préenregistré.', { exact: true }).waitFor();
  assert.equal(await page.locator('details.service-ia-connection, .service-ia-connection summary').count(), 0, 'Aucune connexion repliable');

  // Discover on Production: « Découverte… » while Orion answers; nine models, the filter beyond eight.
  let releaseOrion;
  orionHeld = new Promise(resolve => { releaseOrion = resolve; });
  await prodConnection.getByRole('button', { name: 'Découvrir les modèles de « Production »' }).click();
  await prodConnection.getByRole('button', { name: 'Découverte…' }).waitFor();
  releaseOrion();
  orionHeld = Promise.resolve();
  await prodConnection.getByText('Découverts, pas encore préenregistrés (9)', { exact: true }).waitFor();
  await prodConnection.getByRole('button', { name: 'Préenregistrer orion-mini' }).waitFor();
  const prodFilter = prodConnection.getByRole('searchbox', { name: 'Filtrer les modèles découverts de « Production »' });
  await prodFilter.fill('atlas');
  await prodConnection.getByRole('button', { name: 'Préenregistrer orion-mini' }).waitFor({ state: 'detached' });
  await prodFilter.fill('aucun-modele');
  await prodConnection.getByText('Aucun modèle découvert ne correspond à ce filtre.', { exact: true }).waitFor();
  await prodFilter.fill('atlas');

  // Pre-register atlas-v2 on Production (known published price): eight models left, so no filter any more.
  await prodConnection.getByRole('button', { name: 'Préenregistrer atlas-v2' }).click();
  await prodConnection.getByText('atlas-v2 préenregistré pour cette connexion.').waitFor();
  await prodConnection.getByText('Découverts, pas encore préenregistrés (8)', { exact: true }).waitFor();
  assert.equal(await prodFilter.count(), 0, 'Pas de filtre pour huit modèles découverts');

  // A discovery that fails says so just under its link, and erases nothing of what was discovered.
  orionDown = true;
  await prodConnection.getByRole('button', { name: 'Découvrir les modèles de « Production »' }).click();
  await prodConnection.getByText(/^Découverte impossible : .* Ce qui était découvert reste affiché\.$/).waitFor();
  await prodConnection.getByRole('button', { name: 'Préenregistrer orion-mini' }).waitFor();
  orionDown = false;

  // Discover and pre-register atlas-v2 on Essais (missing published price: « — »), with no filter for one model.
  await essaisConnection.getByRole('button', { name: 'Découvrir les modèles de « Essais »' }).click();
  await essaisConnection.getByText('Découverts, pas encore préenregistrés (1)', { exact: true }).waitFor();
  assert.equal(await essaisConnection.getByRole('searchbox').count(), 0);
  await essaisConnection.getByRole('button', { name: 'Préenregistrer atlas-v2' }).click();
  await essaisConnection.getByText('atlas-v2 préenregistré pour cette connexion.').waitFor();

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

  // Reopen /service-ia: one card per service, one table per connection, both open, the legend once.
  await page.goto(`${origin}/service-ia`);
  await page.getByRole('heading', { name: 'Service IA', level: 1 }).waitFor();
  assert.equal(await page.getByText('« — » : information que le service ne communique pas.', { exact: true }).count(), 1);
  await prodConnection.getByRole('heading', { name: 'Production · 2 espaces', level: 4, exact: true }).waitFor();
  await essaisConnection.getByRole('heading', { name: 'Essais · aucun espace', level: 4, exact: true }).waitFor();

  // Production: atlas-v2 with its published price per million tokens, its capabilities, its context and
  // output, and Alpes + Jura as links to their fiches; never a Gaia tariff.
  const prodTable = page.getByRole('grid', { name: 'Orion Production', exact: true });
  const cellsOf = (row) => row.getByRole('gridcell').allInnerTexts();
  const atlasRow = (table) => table.getByRole('row').filter({ has: page.locator('code', { hasText: /^atlas-v2$/ }) });
  const prodAtlas = atlasRow(prodTable);
  await prodAtlas.waitFor();
  assert.deepEqual((await cellsOf(prodAtlas)).map(text => text.trim()).slice(0, 5),
    ['1.50 CHF en entrée\n6 CHF en sortie', 'chat, tools', '128\u202f000 tokens', '4\u202f096 tokens', 'Alpes\nJura']);
  await prodAtlas.getByRole('link', { name: 'Alpes' }).waitFor();
  await prodAtlas.getByRole('link', { name: 'Jura' }).waitFor();
  await assertModelRowsReadAtOnce(prodTable);
  assert.equal(/500|800|600|900|barème/i.test(await prodConnection.innerText()), false, 'Aucun tarif Gaia dans le registre');

  // Essais: what Orion does not publish is « — », read « non communiqué » by a screen reader; no espace.
  const essaisAtlas = atlasRow(page.getByRole('grid', { name: 'Orion Essais', exact: true }));
  await essaisAtlas.waitFor();
  const essaisPrice = essaisAtlas.getByRole('gridcell').first();
  assert.equal(await essaisPrice.locator('[aria-hidden="true"]').innerText(), '—');
  assert.equal(await essaisPrice.locator('.sr-only').innerText(), 'non communiqué');
  assert.match(await essaisAtlas.innerText(), /Aucun/);

  // Test ?connexion=<essaisId> focus: structural breadcrumb + Voir tout le registre + data-selected.
  await page.goto(`${origin}/service-ia?connexion=${encodeURIComponent(essaisId)}`);
  const breadcrumb = page.getByRole('navigation', { name: 'Fil d’Ariane' });
  await breadcrumb.getByRole('link', { name: 'Service IA' }).waitFor();
  await breadcrumb.getByText('Orion', { exact: true }).waitFor();
  await breadcrumb.getByRole('link', { name: 'Essais' }).waitFor();
  assert.equal(await page.locator(`#connexion-${essaisId}`).getAttribute('data-selected'), 'true');
  assert.equal(await page.locator(`#connexion-${prodId}`).getAttribute('data-selected'), null);
  // The targeted connection is told by a 3 px rule in the main colour at its left, along its content.
  const rule = await page.locator(`#connexion-${essaisId}`).evaluate((section) => {
    const css = getComputedStyle(section, '::before');
    const box = section.getBoundingClientRect();
    const name = section.querySelector('h4 span').getBoundingClientRect();
    return { colour: css.backgroundColor, accent: getComputedStyle(section.querySelector('h4 span')).color,
      width: css.width, left: Number.parseFloat(css.left), nameLeft: name.left - box.left };
  });
  assert.equal(rule.width, '3px', 'Filet de la connexion ciblée');
  assert.equal(rule.colour, rule.accent, 'Filet et nom de la connexion ciblée dans la couleur principale');
  assert.ok(rule.left < 0 && rule.left + 3 < rule.nameLeft, `Filet à gauche du contenu : ${JSON.stringify(rule)}`);

  // Return to full registry via Voir tout le registre.
  await page.getByRole('link', { name: 'Voir tout le registre' }).click();
  await page.waitForURL(`${origin}/service-ia`);
  assert.equal(await page.locator(`#connexion-${essaisId}`).getAttribute('data-selected'), null);

  // Verify 409 deletion refusal on still-assigned Production atlas-v2 names Alpes and Jura.
  await prodConnection.getByRole('button', { name: 'Supprimer atlas-v2', exact: true }).click();
  const deleteDialog = page.getByRole('dialog');
  await deleteDialog.getByRole('button', { name: 'Supprimer', exact: true }).click();
  await deleteDialog.getByText(/Alpes.*Jura/).waitFor();
  await deleteDialog.getByRole('button', { name: 'Annuler', exact: true }).click();

  // Verify key rotation on Production pushes to both Alpes and Jura.
  await prodConnection.getByRole('button', { name: 'Remplacer la clé', exact: true }).click();
  const rotateDialog = page.getByRole('dialog');
  await rotateDialog.getByRole('heading', { name: 'Remplacer la clé de connexion', exact: true }).waitFor();
  await rotateDialog.getByText('Portée inter-espaces — connexion Orion / Production : cette action remplace la clé pour les espaces Alpes, Jura.', { exact: true }).waitFor();
  await rotateDialog.getByLabel('Nouvelle clé', { exact: true }).fill(prodRotatedKey);
  await rotateDialog.getByRole('button', { name: 'Confirmer la rotation', exact: true }).click();
  await page.getByText('Rotation confirmée et acquittée par 2 instances.').waitFor();
  assert.equal(tenantState.alpes.connections[prodId].key, prodRotatedKey);
  assert.equal(tenantState.jura.connections[prodId].key, prodRotatedKey);

  // The entries of a menu that delete or cut off come last, in the order of the others, and are reached by
  // the keyboard like them: down opens the menu on the first entry.
  const prodMenu = prodConnection.getByRole('button', { name: 'Actions de la connexion « Production »', exact: true });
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

  // On a touch screen, a touch just above or below a button of the console still reaches it, icon-only
  // buttons included; with a mouse, there is no zone. On a phone, a text button is 40 px (#249).
  await withTouchPage(page, `${origin}/service-ia`, async (touchPage) => {
    const touchProd = touchPage.locator(`#connexion-${prodId}`);
    const touchMenu = touchProd.getByRole('button', { name: 'Actions de la connexion « Production »', exact: true });
    await assertTouchZones([
      [touchPage.getByRole('button', { name: 'Menu', exact: true }), 40],
      [touchPage.getByRole('button', { name: 'Déclarer un service IA', exact: true }), 40],
      [touchProd.getByRole('button', { name: 'Remplacer la clé', exact: true }), 40],
      [touchPage.getByRole('button', { name: 'Informations sur Service IA', exact: true }), 32],
      [touchMenu, 32],
    ]);
    // A real touch just above the « … » of a connection opens its menu.
    const box = await touchMenu.boundingBox();
    await touchPage.touchscreen.tap(box.x + box.width / 2, box.y - 4);
    await touchPage.getByRole('menuitem', { name: 'Désactiver en urgence', exact: true }).waitFor();
    await touchPage.keyboard.press('Escape');
  });
  await assertNoTouchZone(prodConnection.getByRole('button', { name: 'Remplacer la clé', exact: true }));
  await assertNoTouchZone(prodConnection.getByRole('button', { name: 'Actions de la connexion « Production »', exact: true }));

  // Deleting the unused atlas-v2 of Essais offers it again among the models discovered, in the table; then
  // deleting unused Essais succeeds.
  await essaisConnection.getByRole('button', { name: 'Supprimer atlas-v2', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
  await page.getByText('Modèle préenregistré supprimé.').waitFor();
  await essaisConnection.getByText('Découverts, pas encore préenregistrés (1)', { exact: true }).waitFor();
  await essaisConnection.getByRole('button', { name: 'Préenregistrer atlas-v2' }).waitFor();
  assert.equal(await essaisConnection.getByText('Aucun modèle préenregistré.', { exact: true }).count(), 0, 'Le tableau dit déjà qu’aucun modèle n’est préenregistré');
  await essaisConnection.getByRole('button', { name: 'Actions de la connexion « Essais »', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Supprimer la connexion « Essais »', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
  await page.getByText('Connexion d’inférence supprimée.').waitFor();
  await essaisConnection.waitFor({ state: 'detached' });

  console.log('OK : Service IA, une carte par service et un tableau par connexion, navigation globale, ?connexion=, découverte (attente, échec), filtre au-delà de 8, préenregistrement, suppression, prix publié vs « — », Alpes/Jura et opérations #178.');
} finally {
  await harness.close();
}
