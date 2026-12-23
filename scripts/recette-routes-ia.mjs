import assert from 'node:assert/strict';
import { startProviderRecetteHarness } from './recette-provider-harness.mjs';
import { closesOn, keepsUnsavedText } from './recette-unsaved-text.mjs';

// Browser acceptance for ticket #203 against the compiled provider console with an isolated SQLite
// directory, a synthetic HTTP Orion service (Production & Essais), and synthetic HTTPS tenant instances
// for Alpes and Jura, plus one blocked space (Rhône).
const prodKey = 'orion-prod-key-0123456789abcdef';
const essaisKey = 'orion-essais-key-0123456789ab';
const activeSpaces = [
  { slug: 'alpes', name: 'Alpes' },
  { slug: 'jura', name: 'Jura' },
];
const blockedSpace = { slug: 'rhone', name: 'Rhône', status: 'provision_failed' };
// The credit cycle each espace answers with (#352): amounts in the thousands, and a first of the month.
const credits = {
  cycle: { id: '6c1d8e2a-3f4b-4a7c-9e05-2b8d7f1a4c63', startsOn: '2026-12-01', endsOn: '2027-01-01', envelope: 13_500 },
  recurring: 12_000, supplement: 1_500,
  next: { startsOn: '2027-01-01', endsOn: '2027-02-01', envelope: 12_000 },
};

const harness = await startProviderRecetteHarness({
  prefix: 'gaia-routes-ia-recipe-',
  email: 'routes-ia-recipe@example.invalid',
  provisionSecret: 'routes-ia-recipe-tenant-secret',
  spaces: [...activeSpaces, blockedSpace],
  // `google` is the Google login the espace holds (#354); `gate`, a promise that holds its answers about it while it
  // is pending; `unread` fails its reads, and `unconfirmed` its next change.
  createStore: () => ({
    routes: [], connections: {}, chat: { descriptions: {}, fallbackOrder: [] }, revisionCount: 0,
    google: { google: true, revision: 3 }, gate: undefined, unread: false, unconfirmed: false,
  }),
  handleOrion(request, response) {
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
  },
  handleTenant({ store, method, pathname, body, send }) {
    if (method === 'GET' && pathname === '/api/inference/routes') return send(200, { routes: store.routes });
    if (method === 'GET' && pathname === '/api/inference/chat-catalogue') return send(200, store.chat);
    if (method === 'GET' && pathname === '/api/credits/provider') return send(200, credits);
    // The espace refuses to renew its first invitation, already used (#354).
    if (method === 'POST' && pathname === '/api/invitations/first/reissue') return send(409, { error: 'invitation_closed' });
    if (pathname === '/api/auth/google/setting') {
      return void Promise.resolve(store.gate).then(() => {
        if (method === 'GET') return store.unread ? send(503, { error: 'unavailable' }) : send(200, store.google);
        if (store.unconfirmed) { store.unconfirmed = false; return send(503, { error: 'unavailable' }); }
        const change = JSON.parse(body);
        store.google = { google: change.google, revision: change.revision + 1 };
        return send(200, store.google);
      });
    }
    const connMatch = /^\/api\/inference\/connections\/([^/]+)$/.exec(pathname);
    if (method === 'PUT' && connMatch) {
      const parsed = JSON.parse(body);
      store.connections[connMatch[1]] = parsed;
      return send(200, { id: connMatch[1], label: parsed.label, endpoint: parsed.endpoint });
    }
    const routeMatch = /^\/api\/inference\/routes\/([^/]+)$/.exec(pathname);
    if (method === 'PUT' && routeMatch) {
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
        ...(parsed.contextWindow !== undefined ? { contextWindow: parsed.contextWindow } : {}),
        ...(parsed.maxOutputTokens !== undefined ? { maxOutputTokens: parsed.maxOutputTokens } : {}),
        revision: `rev-${store.revisionCount}`,
        ...(parsed.approve && parsed.approvedBy ? { approvedBy: parsed.approvedBy, approvedAt: new Date().toISOString() } : {}),
        createdAt: existing?.createdAt ?? new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      store.routes = [...store.routes.filter(route => route.id !== applied.id), applied];
      return send(200, applied);
    }
    if (method === 'PUT' && pathname === '/api/inference/chat-catalogue') {
      store.chat = JSON.parse(body);
      return send(200, store.chat);
    }
    return send(404, { error: 'not_found' });
  },
});

try {
  const { origin, orionOrigin, tenantState, page } = harness;
  const hydrated = async locator => page.waitForFunction(element => Object.keys(element).some(key => key.startsWith('__reactProps$')), await locator.elementHandle());
  const focusOn = async locator => page.waitForFunction(element => element === document.activeElement, await locator.elementHandle());
  const background = locator => locator.evaluate(element => getComputedStyle(element).backgroundColor);
  // The buttons that read a page again, by their names.
  const refreshButtons = () => page.getByRole('button', { name: /^Actualiser/ }).evaluateAll(buttons => buttons.map(button => button.getAttribute('aria-label') ?? button.textContent));

  // Accès (#354): one ⟳, at the top right, reads the whole tab again, the first invitation and the Google login.
  // On Jura, whose first invitation this step closes: the rest of the recipe needs the one of Alpes ready.
  const jura = tenantState.jura;
  const access = `${origin}/workspaces/jura/access`;
  await page.goto(access);
  const google = page.getByRole('region', { name: 'Réglage de la connexion Google' });
  const refreshAccess = page.getByRole('button', { name: 'Actualiser les accès', exact: true });
  const disableGoogle = google.getByRole('button', { name: 'Désactiver la connexion Google', exact: true });
  const retryGoogle = google.getByRole('button', { name: 'Réessayer', exact: true });
  const showLink = page.getByRole('button', { name: 'Afficher le lien', exact: true });
  await disableGoogle.waitFor();
  await hydrated(refreshAccess);
  assert.deepEqual(await refreshButtons(), ['Actualiser les accès'], 'Accès : un seul bouton ⟳');
  // On a phone too, it stays on the right of the title of its section.
  const desktop = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 844 });
  const [title, refresh] = [await page.getByRole('heading', { name: 'Première invitation', exact: true }).boundingBox(), await refreshAccess.boundingBox()];
  assert.ok(refresh.x >= title.x + title.width && refresh.y < title.y + title.height && refresh.y + refresh.height > title.y,
    `390 px : le ⟳ reste à droite du titre « Première invitation » (${JSON.stringify({ title, refresh })})`);
  await page.setViewportSize(desktop);
  // « Désactiver la connexion Google » is a secondary button, as « Corriger l’adresse e-mail »: the action of the
  // page stays the invitation.
  assert.equal(await background(disableGoogle), await background(page.getByRole('button', { name: 'Corriger l’adresse e-mail', exact: true })),
    '« Désactiver la connexion Google » : bouton secondaire');
  assert.notEqual(await background(disableGoogle), await background(showLink), '« Afficher le lien » reste le seul bouton principal');

  // The invitation and the Google login change behind the page: in another tab, the espace refuses to renew the
  // invitation; in the espace, the Google login is disabled. The one ⟳ reads both again.
  const refusal = 'L’instance refuse le renouvellement\u00a0: la première invitation a déjà été utilisée ou n’existe pas.';
  const other = await page.context().newPage();
  await other.goto(access);
  await other.getByRole('button', { name: 'Renouveler le lien', exact: true }).click();
  await other.getByRole('dialog', { name: 'Renouveler la première invitation\u00a0?', exact: true }).getByRole('button', { name: 'Renouveler le lien' }).click();
  await other.getByRole('dialog').waitFor({ state: 'hidden' });
  for (const deadline = Date.now() + 30_000; !await other.getByText(refusal, { exact: true }).isVisible();) {
    assert.ok(Date.now() < deadline, 'Renouvellement refusé non confirmé');
    await other.waitForTimeout(300);
    await other.reload();
  }
  await other.close();
  jura.google = { google: false, revision: 4 };
  await showLink.waitFor();
  await disableGoogle.waitFor();
  await refreshAccess.click();
  await page.getByText(refusal, { exact: true }).waitFor();
  await google.getByText('Désactivée', { exact: true }).waitFor();
  assert.equal(await showLink.count(), 0, 'Invitation relue : le lien n’est plus proposé');
  jura.google = { google: true, revision: 5 };
  await refreshAccess.click();
  await disableGoogle.waitFor();

  // While the page is read again, the Google login cannot be changed.
  const reading = Promise.withResolvers();
  jura.gate = reading.promise;
  await refreshAccess.click();
  await page.waitForFunction(button => button.disabled, await disableGoogle.elementHandle());
  jura.gate = undefined;
  reading.resolve();
  await page.waitForFunction(button => !button.disabled, await disableGoogle.elementHandle());

  // While it is being changed, the page cannot be read again. The dialog keeps its red button.
  const changing = Promise.withResolvers();
  jura.gate = changing.promise;
  await disableGoogle.click();
  const confirmDisable = page.getByRole('dialog', { name: 'Désactiver la connexion Google\u00a0?' });
  const [red, green, blue] = (await confirmDisable.getByRole('button', { name: 'Désactiver', exact: true })
    .evaluate(element => getComputedStyle(element).color)).match(/\d+/g).map(Number);
  assert.ok(red > 2 * green && red > 2 * blue, `Bouton rouge du dialogue : texte rgb(${red}, ${green}, ${blue})`);
  await confirmDisable.getByRole('button', { name: 'Désactiver', exact: true }).click();
  await confirmDisable.getByRole('button', { name: 'Désactivation…' }).waitFor();
  assert.equal(await page.locator('button[aria-label="Actualiser les accès"]').isDisabled(), true, '⟳ indisponible pendant la modification');
  // The espace does not confirm the change: its state is unknown, and « Réessayer », with its label, takes the
  // place and the focus of the button; the tab keeps its one ⟳.
  jura.unconfirmed = true;
  jura.gate = undefined;
  changing.resolve();
  await google.getByText('État indisponible', { exact: true }).waitFor();
  await page.getByText('Impossible de confirmer la modification. Actualisez la page avant de réessayer.', { exact: true }).waitFor();
  await confirmDisable.waitFor({ state: 'hidden' });
  assert.equal((await retryGoogle.innerText()).trim(), 'Réessayer', '« Réessayer » porte son libellé');
  await focusOn(retryGoogle);
  assert.deepEqual(await refreshButtons(), ['Actualiser les accès']);
  // « Réessayer » reads the page again: the state of the espace comes back, and the focus goes to its button.
  await retryGoogle.press('Enter');
  await disableGoogle.waitFor();
  await focusOn(disableGoogle);
  assert.equal(await retryGoogle.count(), 0);
  assert.deepEqual(jura.google, { google: true, revision: 5 }, 'Modification non confirmée : rien de changé dans l’espace');

  // A read that fails shows « Réessayer » too, with its label; a read that fails again leaves it in place.
  jura.unread = true;
  await page.reload();
  await google.getByText('État indisponible', { exact: true }).waitFor();
  assert.equal((await retryGoogle.innerText()).trim(), 'Réessayer');
  await hydrated(retryGoogle);
  const failing = Promise.withResolvers();
  jura.gate = failing.promise;
  await retryGoogle.press('Enter');
  await retryGoogle.and(page.locator('[data-pending]')).waitFor();
  jura.gate = undefined;
  failing.resolve();
  await retryGoogle.and(page.locator(':not([data-pending])')).waitFor();
  // The page then read from the ⟳, the button comes back and the focus stays on the ⟳ that was pressed: only
  // « Réessayer » hands its focus over. The change is then confirmed.
  jura.unread = false;
  await refreshAccess.press('Enter');
  await disableGoogle.and(page.locator(':enabled')).waitFor();
  assert.equal(await refreshAccess.evaluate(element => element === document.activeElement), true,
    'Lecture demandée par le ⟳ après un « Réessayer » en échec : le focus reste sur le ⟳');
  await disableGoogle.click();
  await confirmDisable.getByRole('button', { name: 'Désactiver', exact: true }).click();
  await google.getByText('Désactivée', { exact: true }).waitFor();
  assert.deepEqual(jura.google, { google: false, revision: 6 });

  // Prepare Orion / Production & Orion / Essais with atlas-v2 on both via /service-ia.
  await page.goto(`${origin}/service-ia`);
  await page.getByRole('button', { name: 'Déclarer un service IA' }).click();
  await page.getByLabel('Nom du service').fill('Orion');
  await page.getByLabel('Endpoint HTTPS public').fill(`${orionOrigin}/v1`);
  await page.getByRole('button', { name: 'Déclarer le service' }).click();
  await page.getByRole('heading', { name: 'Orion', level: 3 }).waitFor();

  const orionSection = page.locator('section', { has: page.getByRole('heading', { name: 'Orion', level: 3 }) });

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

  await prodConnection.getByRole('button', { name: 'Découvrir les modèles de «\u00a0Production\u00a0»' }).click();
  await prodConnection.getByRole('button', { name: 'Préenregistrer atlas-v2' }).click();
  await prodConnection.getByText('atlas-v2 préenregistré pour cette connexion.').waitFor();

  await essaisConnection.getByRole('button', { name: 'Découvrir les modèles de «\u00a0Essais\u00a0»' }).click();
  await essaisConnection.getByRole('button', { name: 'Préenregistrer atlas-v2' }).click();
  await essaisConnection.getByText('atlas-v2 préenregistré pour cette connexion.').waitFor();

  // Verify legacy /workspaces/alpes/assignments redirects to /workspaces/alpes/catalogue preserving query params.
  await page.goto(`${origin}/workspaces/alpes/assignments?vue=invitation-prete&q=alpes`);
  await page.waitForURL(`${origin}/workspaces/alpes/catalogue?vue=invitation-prete&q=alpes`);

  // Verify Alpes › Routes IA unified inside WorkspaceSheet: selector disambiguates Production vs Essais,
  // modal announces "Portée : Alpes uniquement" before saving, zero Connexions section & zero keys.
  await page.getByRole('button', { name: 'Affecter un modèle' }).click();
  let assignForm = page.getByRole('form', { name: 'Affecter un modèle préenregistré à un usage' });
  await assignForm.getByText('Portée\u00a0: Alpes uniquement').waitFor();
  await assignForm.getByRole('button', { name: /Modèle préenregistré/ }).click();
  const options = page.getByRole('option');
  assert.equal(await options.filter({ hasText: 'Orion/Production / atlas-v2' }).count(), 1);
  assert.equal(await options.filter({ hasText: 'Orion/Essais / atlas-v2' }).count(), 1);
  await options.filter({ hasText: 'Orion/Production / atlas-v2' }).click();
  await assignForm.getByLabel('Nom de modèle affiché').fill('Rapide');
  await assignForm.getByLabel('Description').fill('Pour les questions simples.');
  await assignForm.getByLabel('Tarif d’entrée (crédits IA par million de tokens)').fill('500');
  await assignForm.getByLabel('Tarif de sortie (crédits IA par million de tokens)').fill('800');
  await page.getByRole('button', { name: 'Affecter et pousser vers l’espace' }).click();
  await page.getByText('Affectation poussée vers l’espace.').waitFor();
  const routesSection = page.locator('.assignments-routes');
  await routesSection.locator('.assignments-route-row:not(.assignments-route-unassigned)', { hasText: 'Rapide' }).waitFor();

  // Assign Condensation on Orion / Production too (two routes sharing the same connection), leave Memory unassigned.
  await page.getByRole('button', { name: 'Affecter un modèle' }).click();
  assignForm = page.getByRole('form', { name: 'Affecter un modèle préenregistré à un usage' });
  const condensationRadio = assignForm.getByRole('radio', { name: 'Condensation du contexte' });
  await assignForm.locator('label.react-aria-Radio', { hasText: 'Condensation du contexte' }).click();
  assert.equal(await condensationRadio.isChecked(), true);
  await assignForm.getByRole('button', { name: /Modèle préenregistré/ }).click();
  await page.getByRole('option', { name: /Orion\/Production \/ atlas-v2/ }).click();
  await assignForm.getByLabel('Nom de modèle affiché').fill('Condensation');
  await assignForm.getByLabel('Tarif d’entrée (crédits IA par million de tokens)').fill('200');
  await assignForm.getByLabel('Tarif de sortie (crédits IA par million de tokens)').fill('600');
  await page.getByRole('button', { name: 'Affecter et pousser vers l’espace' }).click();

  // Verify route rows: 2 routes on Service IA : Orion + Connexion : Production (repeated clickable link) + 1 Non affectée route.
  await routesSection.locator('.assignments-route-row:not(.assignments-route-unassigned)', { hasText: 'Rapide' }).waitFor();
  await routesSection.locator('.assignments-route-row:not(.assignments-route-unassigned)', { hasText: 'Condensation' }).getByText('Condensation du contexte', { exact: true }).waitFor();
  assert.equal(await routesSection.getByText('Service IA\u00a0: Orion', { exact: true }).count(), 2);
  const prodLinks = routesSection.getByRole('link', { name: 'Production', exact: true });
  assert.equal(await prodLinks.count(), 2, 'La connexion Production est répétée et cliquable sur les deux routes');
  for (let i = 0; i < 2; i += 1) {
    assert.equal(await prodLinks.nth(i).getAttribute('href'), `/service-ia?connexion=${prodId}#connexion-${prodId}`);
  }
  await routesSection.locator('.assignments-route-unassigned', { hasText: 'Mémoire persistante' }).getByText('Non affectée').waitFor();

  // A text typed in « Affecter un modèle préenregistré à un usage » holds the dialog, which only « Annuler » closes
  // (#344); a model and a usage chosen do not.
  const assign = page.getByRole('button', { name: 'Affecter un modèle' });
  const assignDialog = page.getByRole('dialog', { name: 'Affecter un modèle préenregistré à un usage', exact: true });
  const textLabels = ['Nom de modèle affiché', 'Description', 'Tarif d’entrée (crédits IA par million de tokens)', 'Tarif de sortie (crédits IA par million de tokens)'];
  const fieldsOf = (dialog, labels) => labels.map(label => dialog.getByLabel(label, { exact: true }));
  const chooseModel = async (dialog, connection) => {
    const list = dialog.getByRole('button', { name: /Modèle préenregistré/ });
    await list.click();
    await page.getByRole('option').filter({ hasText: `Orion/${connection} / atlas-v2` }).click();
    // The list gives the focus back just after it has left: an Escape before that reaches no dialog.
    await page.waitForFunction(element => element === document.activeElement, await list.elementHandle());
  };
  const chooseCondensation = () => assignDialog.locator('label.react-aria-Radio', { hasText: 'Condensation du contexte' }).click();
  await assign.click();
  await chooseCondensation();
  await chooseModel(assignDialog, 'Essais');
  await closesOn('Échap', assignDialog, assign, 'Modèle et usage choisis, aucun texte');
  await assign.click();
  for (const [index, field] of fieldsOf(assignDialog, textLabels).entries()) {
    await field.fill('700');
    await keepsUnsavedText(assignDialog, fieldsOf(assignDialog, textLabels), `« ${textLabels[index]} » seul`);
    await field.fill('');
  }
  await closesOn('Clic à côté', assignDialog, assign, 'Textes effacés');

  // At the preview of a replacement the fields are no longer shown, but their texts are still to be saved.
  await assign.click();
  await chooseCondensation();
  await chooseModel(assignDialog, 'Essais');
  const labelsWithoutDescription = [textLabels[0], ...textLabels.slice(2)];
  for (const [index, text] of ['Condensation 2', '300', '700'].entries()) await fieldsOf(assignDialog, labelsWithoutDescription)[index].fill(text);
  await assignDialog.getByRole('button', { name: 'Prévisualiser le remplacement' }).click();
  const replacementPreview = page.getByRole('dialog', { name: 'Prévisualiser et approuver le remplacement', exact: true });
  await replacementPreview.waitFor();
  await keepsUnsavedText(replacementPreview, [], 'Aperçu d’un remplacement');
  await replacementPreview.getByRole('button', { name: 'Retour', exact: true }).click();
  assert.deepEqual(await Promise.all(fieldsOf(assignDialog, labelsWithoutDescription).map(field => field.inputValue())), ['Condensation 2', '300', '700']);
  await closesOn('Annuler', assignDialog, assign, 'Retour de l’aperçu d’un remplacement');

  // Zero local Connexions section, zero password/key inputs, zero secret keys in page HTML/text.
  assert.equal(await page.getByRole('heading', { name: /Connexions/i }).count(), 0);
  assert.equal(await page.locator('input[type="password"]').count(), 0);
  assert.equal(await page.locator('input[name="key"]').count(), 0);
  const bodyContent = await page.content();
  assert.equal(bodyContent.includes(prodKey), false);
  assert.equal(bodyContent.includes(essaisKey), false);

  // Assign Orion / Production / atlas-v2 to Jura as well (with its own tariffs 600 / 900).
  await page.goto(`${origin}/workspaces/jura/catalogue`);
  await page.getByRole('button', { name: 'Affecter un modèle' }).click();
  const juraForm = page.getByRole('form', { name: 'Affecter un modèle préenregistré à un usage' });
  await juraForm.getByText('Portée\u00a0: Jura uniquement').waitFor();
  await juraForm.getByRole('button', { name: /Modèle préenregistré/ }).click();
  await page.getByRole('option', { name: /Orion\/Production \/ atlas-v2/ }).click();
  await juraForm.getByLabel('Nom de modèle affiché').fill('Courant');
  await juraForm.getByLabel('Tarif d’entrée (crédits IA par million de tokens)').fill('600');
  await juraForm.getByLabel('Tarif de sortie (crédits IA par million de tokens)').fill('900');
  await page.getByRole('button', { name: 'Affecter et pousser vers l’espace' }).click();
  await page.getByText('Affectation poussée vers l’espace.').waitFor();

  // Edit Alpes chat route (Rapide) and condensation route (Condensation): verify "Alpes uniquement" before
  // validation, persistence on reload, and Jura tariffs unchanged.
  await page.goto(`${origin}/workspaces/alpes/catalogue`);

  // « Modifier l’affectation » opens filled (#344): a text changed, even emptied, holds it, at the preview too. While
  // each text is that of the opening, spaces around it aside, it closes, even with another model chosen.
  const editPreview = page.getByRole('dialog', { name: 'Prévisualiser et approuver le changement', exact: true });
  const editing = (name, title) => [
    page.locator('.assignments-route-row:not(.assignments-route-unassigned)', { hasText: name }).getByRole('button', { name: 'Modifier', exact: true }),
    page.getByRole('dialog', { name: title, exact: true }),
  ];
  for (const { name, title, labels, change } of [
    { name: 'Rapide', title: 'Modifier l’affectation de chat', labels: textLabels, change: text => `${text}1` },
    { name: 'Condensation', title: 'Modifier l’affectation — Condensation du contexte', labels: labelsWithoutDescription, change: () => '' },
  ]) {
    const [edit, editDialog] = editing(name, title);
    const fields = fieldsOf(editDialog, labels);
    await edit.click();
    await closesOn('Échap', editDialog, edit, `${title}, rien de changé`);
    await edit.click();
    for (const [index, field] of fields.entries()) {
      const opening = await field.inputValue();
      assert.notEqual(opening, '', `« ${labels[index]} » déjà rempli`);
      await field.fill(change(opening));
      await keepsUnsavedText(editDialog, fields, `${title}, « ${labels[index]} » changé`);
      await field.fill(` ${opening} `);
    }
    await closesOn('Clic à côté', editDialog, edit, `${title}, textes remis comme à l’ouverture`);
    await edit.click();
    await chooseModel(editDialog, 'Essais');
    await editDialog.getByRole('button', { name: 'Prévisualiser le changement' }).click();
    await editPreview.waitFor();
    await closesOn('Échap', editPreview, edit, `${title}, aperçu d’un modèle changé seul`);
    await edit.click();
    await fields.at(-1).fill('950');
    await editDialog.getByRole('button', { name: 'Prévisualiser le changement' }).click();
    await editPreview.waitFor();
    await keepsUnsavedText(editPreview, [], `${title}, aperçu d’un texte changé`);
    await editPreview.getByRole('button', { name: 'Retour', exact: true }).click();
    assert.equal(await fields.at(-1).inputValue(), '950');
    await closesOn('Annuler', editDialog, edit, `${title}, retour de l’aperçu`);
  }

  await page.locator('.assignments-route-row', { hasText: 'Rapide' }).getByRole('button', { name: 'Modifier', exact: true }).click();
  let dlg = page.getByRole('dialog');
  await dlg.getByText('Portée\u00a0: Alpes uniquement').waitFor();
  await dlg.getByLabel('Tarif d’entrée (crédits IA par million de tokens)').fill('750');
  await dlg.getByLabel('Tarif de sortie (crédits IA par million de tokens)').fill('1200');
  await dlg.getByRole('button', { name: 'Prévisualiser le changement' }).click();
  await dlg.getByText('Portée\u00a0: Alpes uniquement').waitFor();
  await dlg.getByRole('checkbox', { name: /^J’approuve explicitement/ }).press('Space');
  await dlg.getByRole('button', { name: 'Approuver et pousser' }).click();
  await dlg.waitFor({ state: 'detached' });
  await page.getByText('Affectation poussée vers l’espace.').waitFor();
  await page.locator('.assignments-route-row', { hasText: 'Rapide' }).getByText('750 / 1\u2019200 crédits IA par million de tokens (entrée / sortie)').waitFor();

  // Verify 409 expectedRevision conflict displays visibly in <Notice error> inside AssignmentEditModal (never swallowed).
  await page.locator('.assignments-route-row', { hasText: 'Rapide' }).getByRole('button', { name: 'Modifier', exact: true }).click();
  dlg = page.getByRole('dialog');
  await dlg.getByLabel('Tarif d’entrée (crédits IA par million de tokens)').fill('760');
  await dlg.getByRole('button', { name: 'Prévisualiser le changement' }).click();
  const rapideRoute = tenantState.alpes.routes.find(route => route.name === 'Rapide');
  const savedRevision = rapideRoute.revision;
  rapideRoute.revision = 'rev-concurrent-change';
  await dlg.getByRole('checkbox', { name: /^J’approuve explicitement/ }).press('Space');
  await dlg.getByRole('button', { name: 'Approuver et pousser' }).click();
  await dlg.getByRole('alert').getByText('Cette affectation a été modifiée entre-temps. Prévisualisez à nouveau avant d’approuver.').waitFor();
  // Refused, the text changed is still to be saved: it holds the dialog (#344).
  assert.equal(await dlg.getByLabel(textLabels[2], { exact: true }).inputValue(), '760');
  await keepsUnsavedText(dlg, fieldsOf(dlg, textLabels), 'Modification refusée par l’espace');
  rapideRoute.revision = savedRevision;
  await dlg.getByRole('button', { name: 'Annuler', exact: true }).click();
  await dlg.waitFor({ state: 'detached' });

  // Edit Condensation singleton route via Modifier button as well.
  await page.locator('.assignments-route-row:not(.assignments-route-unassigned)', { hasText: 'Condensation' }).getByRole('button', { name: 'Modifier', exact: true }).click();
  dlg = page.getByRole('dialog');
  await dlg.getByRole('heading', { name: 'Modifier l’affectation — Condensation du contexte' }).waitFor();
  await dlg.getByText('Portée\u00a0: Alpes uniquement').waitFor();
  await dlg.getByLabel('Tarif d’entrée (crédits IA par million de tokens)').fill('250');
  await dlg.getByRole('button', { name: 'Prévisualiser le changement' }).click();
  await dlg.getByText('Portée\u00a0: Alpes uniquement').waitFor();
  await dlg.getByRole('checkbox', { name: /^J’approuve explicitement/ }).press('Space');
  await dlg.getByRole('button', { name: 'Approuver et pousser' }).click();
  await dlg.waitFor({ state: 'detached' });
  await page.locator('.assignments-route-row:not(.assignments-route-unassigned)', { hasText: 'Condensation' }).getByText('250 / 600 crédits IA par million de tokens (entrée / sortie)').waitFor();

  // Reload Alpes and confirm persisted tariffs, then check Jura tariffs remained 600 / 900.
  await page.reload();
  await page.locator('.assignments-route-row', { hasText: 'Rapide' }).getByText('750 / 1\u2019200 crédits IA par million de tokens (entrée / sortie)').waitFor();
  await page.locator('.assignments-route-row:not(.assignments-route-unassigned)', { hasText: 'Condensation' }).getByText('250 / 600 crédits IA par million de tokens (entrée / sortie)').waitFor();

  await page.goto(`${origin}/workspaces/jura/catalogue`);
  await page.locator('.assignments-route-row', { hasText: 'Courant' }).getByText('600 / 900 crédits IA par million de tokens (entrée / sortie)').waitFor();

  // Crédits IA (#352): the amounts and the days of the cycle come from the code, the same on the server and in
  // the browser. Written by `Intl`, the thousands differed (« 12'000 » on the server, « 12 000 » in Chromium)
  // and React refused the page it hydrated (error #418) at each opening. The browser now reports nothing.
  const reported = [];
  const pageError = error => reported.push(String(error?.message ?? error));
  const consoleError = message => { if (message.type() === 'error') reported.push(message.text()); };
  page.on('pageerror', pageError);
  page.on('console', consoleError);
  await page.goto(`${origin}/workspaces/alpes/credits`);
  const totals = page.locator('.provider-credit-totals').first();
  await totals.getByText('Cycle actuel (1er décembre 2026 – 1er janvier 2027)', { exact: true }).waitFor();
  const adjust = page.getByRole('button', { name: 'Appliquer l’ajustement', exact: true });
  // Hydrated: an error of hydration is reported by then.
  await page.waitForFunction(button => Object.keys(button).some(key => key.startsWith('__reactProps$')), await adjust.elementHandle());
  assert.deepEqual(await totals.locator('dt').allInnerTexts(), ['Cycle actuel (1er décembre 2026 – 1er janvier 2027)',
    'Niveau récurrent actuel', 'Supplément expirant au renouvellement', 'Prochain cycle dès le 1er janvier 2027']);
  assert.deepEqual(await totals.locator('dd').allInnerTexts(), ['13\u2019500 crédits', '12\u2019000 crédits', '1\u2019500 crédits', '12\u2019000 crédits']);
  assert.deepEqual(await page.locator('.provider-credit-totals').last().locator('dd').allInnerTexts(), ['13\u2019500 crédits', '12\u2019000 crédits']);
  assert.deepEqual(reported, [], 'Crédits IA s’ouvre sans erreur dans la console du navigateur');
  page.off('pageerror', pageError);
  page.off('console', consoleError);

  // Réglages du chat de l’espace (#315): the console refuses one of the three settings; its sentence shows under
  // the group, each control of the group points to it as its error, and the focus goes to the first one. The form
  // cannot send what the console refuses: the settings are changed on their way, so the refusal is the console's.
  const chatSettings = page.getByRole('form', { name: 'Réglages du chat de l’espace' });
  const saveChatSettings = chatSettings.getByRole('button', { name: 'Enregistrer les réglages du chat' });
  async function chatSettingsShown() {
    await page.goto(`${origin}/workspaces/alpes/catalogue`);
    await saveChatSettings.waitFor();
    // Hydrated: before that, a press would send the form without the console's script.
    await page.waitForFunction(button => Object.keys(button).some(key => key.startsWith('__reactProps$')), await saveChatSettings.elementHandle());
  }
  // Each element of the form announced invalid, as « name → the text its aria-errormessage points to », when that
  // text shows under every element announced invalid; « name → aucun message » otherwise.
  const announcedErrors = () => chatSettings.evaluate(form => {
    const nameOf = element => element.getAttribute('aria-label')
      ?? ((element.getAttribute('aria-labelledby') ?? '').split(/\s+/).map(id => document.getElementById(id)?.textContent.trim()).filter(Boolean).join(' ')
      || element.labels?.[0]?.textContent.trim() || element.tagName);
    const invalid = [...form.querySelectorAll('[aria-invalid="true"]')];
    const bottom = Math.max(...invalid.map(element => (element.closest('label') ?? element).getBoundingClientRect().bottom));
    return invalid.map(element => {
      const message = document.getElementById(element.getAttribute('aria-errormessage') ?? '');
      const under = message?.checkVisibility() && message.getBoundingClientRect().top >= bottom - 1;
      return `${nameOf(element)} → ${under ? message.textContent.trim() : 'aucun message'}`;
    });
  });
  for (const { field, change, sentence, invalid, focused, modify } of [
    {
      field: 'descriptions',
      change: settings => ({ ...settings, descriptions: { [settings.defaultRouteId]: 'x'.repeat(301) } }),
      sentence: 'Chaque description compte au plus 300 caractères et nomme une affectation de chat.',
      invalid: ['Description de Rapide'],
      focused: chatSettings.getByRole('textbox', { name: 'Description de Rapide', exact: true }),
      modify: control => control.fill('Réponses courtes.'),
    },
    {
      field: 'defaultRouteId',
      change: settings => ({ ...settings, defaultRouteId: 'inconnu!' }),
      sentence: 'Le modèle par défaut nomme une affectation de chat.',
      invalid: ['Modèle de chat par défaut'],
      focused: chatSettings.getByRole('radio', { name: 'Rapide', exact: true }),
    },
    {
      field: 'fallbackOrder',
      change: settings => ({ ...settings, fallbackOrder: [settings.defaultRouteId, settings.defaultRouteId] }),
      sentence: 'L’ordre des secours nomme des affectations de chat distinctes.',
      invalid: ['Rapide'],
      focused: chatSettings.getByRole('checkbox', { name: 'Rapide', exact: true }),
      modify: control => control.press('Space'),
    },
  ]) {
    await chatSettingsShown();
    await page.route(`${origin}/api/workspaces/alpes/assignments/chat`, route => {
      const form = new URLSearchParams(route.request().postData() ?? '');
      form.set('settings', JSON.stringify(change(JSON.parse(form.get('settings')))));
      return route.continue({ postData: form.toString() });
    }, { times: 2 });
    const [refusal] = await Promise.all([
      page.waitForResponse(response => response.url() === `${origin}/api/workspaces/alpes/assignments/chat`),
      saveChatSettings.click(),
    ]);
    assert.equal(refusal.status(), 400, `Refus de la console : ${field}`);
    assert.equal((await refusal.json()).field, field, `Réglage refusé par la console : ${field}`);
    await chatSettings.getByText(sentence, { exact: true }).waitFor();
    assert.deepEqual(await announcedErrors(), invalid.map(name => `${name} → ${sentence}`), `Erreur de ${field} sous son groupe`);
    assert.ok(await focused.evaluate(element => element === document.activeElement), `Focus sur le premier réglage en erreur : ${field}`);
    // The sentence says what the console refused, not what the browser checks: sent again, unchanged, the same
    // settings reach the console again.
    const [again] = await Promise.all([
      page.waitForResponse(response => response.url() === `${origin}/api/workspaces/alpes/assignments/chat`, { timeout: 5_000 }),
      saveChatSettings.click(),
    ]);
    assert.equal(again.status(), 400, `Nouveau refus de la console : ${field}`);
    await chatSettings.getByText(sentence, { exact: true }).waitFor();
    if (modify) {
      await modify(focused);
      await chatSettings.getByText(sentence, { exact: true }).waitFor({ state: 'detached' });
      assert.deepEqual(await announcedErrors(), [], `Erreur de ${field} effacée après modification`);
    }
  }

  // A save of the chat settings that is not confirmed (#354): « Réessayer », with its label, comes beside
  // « Enregistrer les réglages du chat » and takes the focus. It reads the page again, as the one ⟳ of the tab.
  await chatSettingsShown();
  const retryChat = chatSettings.getByRole('button', { name: 'Réessayer', exact: true });
  assert.deepEqual(await refreshButtons(), ['Actualiser les affectations'], 'Routes IA : un seul bouton ⟳');
  assert.equal(await retryChat.count(), 0, 'Routes IA au repos : pas de « Réessayer »');
  await page.route(`${origin}/api/workspaces/alpes/assignments/chat`, route => route.abort(), { times: 1 });
  await saveChatSettings.click();
  await chatSettings.getByText('Réglages du chat non confirmés. Actualisez avant de réessayer.', { exact: true }).waitFor();
  assert.equal((await retryChat.innerText()).trim(), 'Réessayer', '« Réessayer » porte son libellé');
  await focusOn(retryChat);
  const [save, retry] = [await saveChatSettings.boundingBox(), await retryChat.boundingBox()];
  assert.ok(retry.x >= save.x + save.width && retry.y < save.y + save.height && retry.y + retry.height > save.y,
    `« Réessayer » à côté d’« Enregistrer les réglages du chat » (${JSON.stringify({ save, retry })})`);
  assert.deepEqual(await refreshButtons(), ['Actualiser les affectations']);
  await retryChat.press('Enter');
  await retryChat.waitFor({ state: 'detached' });
  await page.waitForFunction(button => button === document.activeElement && !button.disabled, await saveChatSettings.elementHandle());

  // The chat settings answer while « Modifier l’affectation » is open: the page refreshes the description underneath.
  // The dialog still tells its texts from those of its opening (#344): nothing typed, it closes.
  await chatSettingsShown();
  const settingsAnswer = Promise.withResolvers();
  await page.route(`${origin}/api/workspaces/alpes/assignments/chat`, async route => {
    await settingsAnswer.promise;
    await route.continue();
  }, { times: 1 });
  await chatSettings.getByRole('textbox', { name: 'Description de Rapide', exact: true }).fill('Pour les questions courtes.');
  await saveChatSettings.click();
  const [editRapide, rapideDialog] = editing('Rapide', 'Modifier l’affectation de chat');
  const rapideDescription = rapideDialog.getByLabel('Description', { exact: true });
  await editRapide.click();
  assert.equal(await rapideDescription.inputValue(), 'Pour les questions simples.');
  settingsAnswer.resolve();
  await page.getByText('Réglages du chat poussés vers l’espace.').waitFor();
  // The fields of the dialog come back once the page is refreshed.
  await page.waitForFunction(field => !field.disabled, await rapideDescription.elementHandle());
  await closesOn('Échap', rapideDialog, editRapide, 'Page actualisée sous le dialogue, rien de changé');
  await editRapide.click();
  assert.equal(await rapideDescription.inputValue(), 'Pour les questions courtes.');
  await closesOn('Échap', rapideDialog, editRapide, 'Description actualisée, rien de changé');

  // Round-trip: Alpes › Routes IA -> click Production -> /service-ia?connexion=... under Console fournisseur
  // -> click Alpes -> GaiaBreadcrumb (Espaces › Alpes › Routes IA) + Retour à Orion / Production -> click back.
  await page.goto(`${origin}/workspaces/alpes/catalogue`);
  await page.locator('.assignments-routes').getByRole('link', { name: 'Production', exact: true }).first().click();
  await page.waitForURL(`${origin}/service-ia?connexion=${prodId}#connexion-${prodId}`);
  await page.getByRole('link', { name: 'Gaia — Console fournisseur' }).getByText('Console fournisseur', { exact: true }).waitFor();
  await page.locator(`#connexion-${prodId}[data-selected="true"]`).waitFor();

  await page.locator(`#connexion-${prodId} .service-ia-spaces-cell`).first().getByRole('link', { name: 'Alpes', exact: true }).click();
  await page.waitForURL(`${origin}/workspaces/alpes/catalogue?depuis=connexion&connexion=${prodId}`);
  await page.getByRole('link', { name: 'Gaia — Console fournisseur' }).getByText('Console fournisseur', { exact: true }).waitFor();
  const sheetBreadcrumb = page.locator('nav.gaia-breadcrumb[aria-label="Fil d’Ariane"]');
  await sheetBreadcrumb.getByRole('link', { name: 'Espaces', exact: true }).waitFor();
  const currentBreadcrumb = sheetBreadcrumb.getByText('Alpes', { exact: true });
  await currentBreadcrumb.waitFor();
  assert.equal(await currentBreadcrumb.getAttribute('aria-current'), 'page');
  const backToConn = page.getByRole('link', { name: 'Retour à Orion / Production', exact: true });
  await backToConn.click();
  await page.waitForURL(`${origin}/service-ia?connexion=${prodId}#connexion-${prodId}`);
  await page.locator(`#connexion-${prodId}[data-selected="true"]`).waitFor();

  // Filtered Espaces (/?vue=...&q=...) -> Alpes -> Routes IA -> breadcrumb Espaces restores search & filter.
  await page.goto(`${origin}/?vue=invitation-prete&q=alpes`);
  await page.getByRole('row').filter({ hasText: 'Alpes' }).getByRole('link', { name: 'Alpes', exact: true }).click();
  await page.waitForURL(`${origin}/workspaces/alpes/branding?vue=invitation-prete&q=alpes`);
  await page.getByRole('navigation', { name: 'Réglages de l’espace' }).getByRole('link', { name: 'Routes IA', exact: true }).click();
  await page.waitForURL(`${origin}/workspaces/alpes/catalogue?vue=invitation-prete&q=alpes`);
  await page.getByRole('navigation', { name: 'Fil d’Ariane' }).getByRole('link', { name: 'Espaces', exact: true }).click();
  await page.waitForURL(url => url.pathname === '/' && url.searchParams.get('vue') === 'invitation-prete' && url.searchParams.get('q') === 'alpes');
  assert.equal(await page.getByRole('searchbox', { name: 'Rechercher un espace' }).inputValue(), 'alpes');
  assert.match(await page.getByRole('button', { name: /État/ }).innerText(), /Invitation prête/);

  // Blocked space (Rhône): motivated unavailability, zero Connexions section, zero key input/value.
  await page.goto(`${origin}/workspaces/${blockedSpace.slug}/catalogue`);
  await page.getByRole('heading', { name: 'Rhône', level: 1 }).waitFor();
  await page.getByRole('heading', { name: 'Routes IA', exact: true }).waitFor();
  await page.getByText('Échec du déploiement.', { exact: true }).waitFor();
  // Under the tabs, the encadré of an espace not confirmed, alone (#365).
  await page.getByText('Les réglages distants sont indisponibles tant que le provisionnement n’est pas confirmé.', { exact: true }).waitFor();
  assert.deepEqual(await page.locator('.sheet-content').getByRole('heading').allInnerTexts(), ['Routes IA']);
  assert.equal(await page.getByRole('heading', { name: /Connexions/i }).count(), 0);
  assert.equal(await page.locator('.sheet-content input[type="password"]').count(), 0);
  assert.equal(await page.locator('input[name="key"]').count(), 0);
  const blockedContent = await page.content();
  assert.equal(blockedContent.includes(prodKey), false);
  assert.equal(blockedContent.includes(essaisKey), false);

  console.log('OK : Routes IA (#203) — Accès relu par un seul ⟳ et « Réessayer » après une modification non confirmée (#354), redirection /assignments, Crédits IA sans erreur du navigateur (#352), lignes par route & Non affectée, Orion/Production vs Essais, portée Alpes uniquement, erreur 409 visible, textes tapés gardés dans les deux dialogues d’affectation et leur aperçu (#344), refus des réglages du chat sous leur groupe (#315), « Réessayer » après un enregistrement non confirmé (#354), aller-retour Service IA, retour Espaces filtré et espace bloqué.');
} finally {
  await harness.close();
}
