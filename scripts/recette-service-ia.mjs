import assert from 'node:assert/strict';
import { startProviderRecetteHarness } from './recette-provider-harness.mjs';
import { assertNoTouchZone, assertTouchZones, withTouchPage } from './recette-touch-zone.mjs';
import { closesOn, keepsUnsavedText } from './recette-unsaved-text.mjs';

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

const email = 'service-ia-recipe@example.invalid';

// The sidebar of the console and what it exposes (#334): the bar, or the rail it folds into on a computer.
const sidebar = (page) => page.getByRole('complementary', { name: 'Navigation principale' });
const sidebarCommands = (page) => sidebar(page).getByRole('button').or(sidebar(page).getByRole('link'))
  .evaluateAll(commands => commands.map(command => command.getAttribute('aria-label') ?? command.innerText.trim()));
const railCommands = ['Afficher la barre latérale', 'Espaces', 'Service IA', 'Avis', `Compte\u00a0: ${email}`];
// Once the bar is at its width and what the last press started is over.
const sidebarWidth = async (page, width) => {
  await page.waitForFunction((width) => {
    const bar = document.querySelector('aside[aria-label="Navigation principale"]');
    return bar.getBoundingClientRect().width === width && bar.getAnimations({ subtree: true }).every(animation => animation.playState !== 'running');
  }, width);
};
// Once nothing moves any more: a menu arrived where it opens, a drawer in.
const atRest = (page) => page.waitForFunction(() => document.getAnimations().every(animation => animation.playState !== 'running'));
const focusedName = (page) => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent.trim());

const harness = await startProviderRecetteHarness({
  prefix: 'gaia-service-ia-recipe-',
  email,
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

  // The sidebar folds into a rail (#334), within the content policy of the console: nothing it shows or keeps
  // is refused by the browser.
  const refused = [];
  const recordRefusal = (message) => { if (message.text().includes('Content Security Policy')) refused.push(message.text()); };
  page.on('console', recordRefusal);

  // First visit: the bar is open, its button right of « Console fournisseur », 32 px, its middle 40 px from the
  // top; the middle of the logo is at that height too (#346). The foot of the bar is the line of the account.
  assert.deepEqual(await sidebarCommands(page), ['Replier la barre latérale', 'Gaia — Console fournisseur', 'Espaces', 'Service IA', 'Avis', `Compte\u00a0: ${email}`]);
  const fold = page.getByRole('button', { name: 'Replier la barre latérale' });
  const show = page.getByRole('button', { name: 'Afficher la barre latérale' });
  const brand = await page.getByRole('link', { name: 'Gaia — Console fournisseur' }).boundingBox();
  const logo = await page.getByRole('link', { name: 'Gaia — Console fournisseur' }).locator('img').boundingBox();
  const open = await fold.boundingBox();
  assert.deepEqual([open.width, open.height], [32, 32]);
  assert.ok(open.x >= brand.x + brand.width, `bouton de la barre ${JSON.stringify(open)}, marque ${JSON.stringify(brand)}`);
  assert.equal(open.y + open.height / 2, 40);
  assert.ok(Math.abs(logo.y + logo.height / 2 - 40) <= 0.5, `milieu du logo à ${logo.y + logo.height / 2}`);
  assert.equal((await page.getByRole('main').boundingBox()).x, 280);

  // The line of the account (#346): the initials, the address and « Super administrateur ». Nothing signs out
  // until its menu is open. Enter opens the menu above the line, as wide as it, 8 px above the line of the foot,
  // the focus on its only entry; Escape closes it and gives the focus back to the line.
  const accountLine = sidebar(page).getByRole('button', { name: `Compte\u00a0: ${email}`, exact: true });
  const accountMenu = page.getByRole('menu', { name: 'Compte' });
  assert.deepEqual((await accountLine.innerText()).split('\n').map(text => text.trim()).filter(Boolean), ['SR', email, 'Super administrateur']);
  assert.equal(await page.getByText('Se déconnecter').count(), 0);
  await accountLine.press('Enter');
  await accountMenu.getByText(email, { exact: true }).waitFor();
  await accountMenu.getByText('Super administrateur', { exact: true }).waitFor();
  assert.deepEqual(await accountMenu.getByRole('menuitem').allInnerTexts(), ['Se déconnecter']);
  assert.equal(await page.getByRole('button', { name: 'Se déconnecter' }).count(), 0);
  await page.waitForFunction(() => document.activeElement?.textContent.trim() === 'Se déconnecter');
  await atRest(page);
  const [lineBox, surface, footLine] = [await accountLine.boundingBox(), await page.locator('.gaia-dropdown').boundingBox(),
    await page.locator('.provider-sidebar-footer').boundingBox()];
  assert.deepEqual([surface.x, surface.width], [lineBox.x, lineBox.width]);
  assert.equal(surface.y + surface.height, footLine.y - 8);
  assert.equal(lineBox.y - (surface.y + surface.height), 17);
  await page.keyboard.press('Escape');
  await accountMenu.waitFor({ state: 'detached' });
  await page.waitForFunction((name) => document.activeElement?.getAttribute('aria-label') === name, `Compte\u00a0: ${email}`);

  // Folded: the same button at the same height, the three pages and the initials, 40 px each; the bar is no
  // longer reached, and the work area starts after the rail.
  await fold.click();
  await show.waitFor();
  await sidebarWidth(page, 64);
  assert.equal(await focusedName(page), 'Afficher la barre latérale');
  assert.deepEqual(await sidebarCommands(page), railCommands);
  assert.equal(await page.getByRole('navigation', { name: 'Console fournisseur' }).count(), 0);
  const folded = await show.boundingBox();
  assert.deepEqual([folded.width, folded.height], [40, 40]);
  assert.equal(folded.y + folded.height / 2, open.y + open.height / 2);
  assert.equal((await page.getByRole('main').boundingBox()).x, 64);
  const currentCommands = () => sidebar(page).locator('[aria-current]').evaluateAll(commands => commands.filter(command => command.checkVisibility({ visibilityProperty: true }))
    .map(command => `${command.getAttribute('aria-label')} : ${command.getAttribute('aria-current')}`));
  assert.deepEqual(await currentCommands(), ['Espaces : page']);

  // Each page opens from the rail, the bar still folded, its own command in relief.
  for (const [name, path] of [['Service IA', '/service-ia'], ['Avis', '/avis'], ['Espaces', '/']]) {
    await sidebar(page).getByRole('link', { name, exact: true }).click();
    await page.waitForURL(`${origin}${path}`);
    await page.getByRole('heading', { name, level: 1 }).waitFor();
    assert.deepEqual(await sidebarCommands(page), railCommands, name);
    assert.equal((await sidebar(page).boundingBox()).width, 64, name);
    assert.deepEqual(await currentCommands(), [`${name} : page`]);
  }
  // On the fiche of an espace « Espaces » stays in relief, without being the page; on an address that leads
  // nowhere, nothing is.
  await page.goto(`${origin}/workspaces/alpes/access`);
  await page.getByRole('heading', { name: 'Alpes', level: 1 }).waitFor();
  assert.deepEqual(await currentCommands(), ['Espaces : true']);
  await page.goto(`${origin}/adresse-inconnue`);
  await page.getByRole('heading', { name: 'Page introuvable', level: 1 }).waitFor();
  assert.deepEqual(await sidebarCommands(page), railCommands);
  assert.deepEqual(await currentCommands(), []);

  // The console keeps the bar folded in a cookie of its own, which its server reads: after a reload the page
  // arrives folded, and a browser without JavaScript gets it folded too. The cookie of the application is not written.
  await page.goto(origin);
  await page.reload();
  await show.waitFor();
  assert.deepEqual(await sidebarCommands(page), railCommands);
  assert.deepEqual((await page.context().cookies()).filter(({ name }) => name.includes('sidebar')).map(({ name, value }) => `${name}=${value}`), ['gaia_provider_sidebar=collapsed']);
  const served = await page.context().browser().newContext({ javaScriptEnabled: false, storageState: await page.context().storageState(), viewport: { width: 1366, height: 900 } });
  try {
    const arrived = await served.newPage();
    await arrived.goto(origin);
    await arrived.getByRole('button', { name: 'Afficher la barre latérale' }).waitFor();
    assert.equal((await sidebar(arrived).boundingBox()).width, 64);
    assert.equal((await arrived.getByRole('main').boundingBox()).x, 64);
  } finally {
    await served.close();
  }

  // A tooltip right of the rail names a page under the mouse and with the keyboard focus; the initials show the address.
  await page.mouse.move(700, 400);
  for (const [role, name, text] of [['link', 'Service IA', 'Service IA'], ['button', `Compte\u00a0: ${email}`, email]]) {
    const command = sidebar(page).getByRole(role, { name, exact: true });
    await command.hover();
    const tooltip = page.getByRole('tooltip');
    await tooltip.waitFor();
    assert.equal(await tooltip.textContent(), text);
    const [shown, target] = [await tooltip.boundingBox(), await command.boundingBox()];
    assert.ok(Math.abs(shown.x - (target.x + target.width + 8)) <= 0.5, `infobulle de « ${name} » à ${shown.x}`);
    await page.mouse.move(700, 400);
    await tooltip.waitFor({ state: 'detached' });
  }
  // Tab goes through the button, the three pages, the initials, then the page.
  await page.getByRole('link', { name: 'Aller au contenu' }).focus();
  const stops = [];
  for (let stop = 0; stop < railCommands.length; stop += 1) {
    await page.keyboard.press('Tab');
    stops.push(await focusedName(page));
  }
  assert.deepEqual(stops, railCommands);
  await page.keyboard.press('Tab');
  assert.equal(await page.getByRole('main').evaluate(main => main.contains(document.activeElement)), true);
  await sidebar(page).getByRole('link', { name: 'Avis', exact: true }).focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  assert.equal(await page.getByRole('tooltip').textContent(), 'Avis');

  // The initials open the same menu of the account right of the rail: the address, « Super administrateur » and
  // the only « Se déconnecter » of the page, a line of menu. Escape closes it and gives the focus back to the initials.
  const initials = page.getByRole('button', { name: `Compte\u00a0: ${email}`, exact: true });
  assert.equal(await initials.textContent(), 'SR');
  await initials.click();
  await accountMenu.getByText(email, { exact: true }).waitFor();
  await accountMenu.getByText('Super administrateur', { exact: true }).waitFor();
  assert.deepEqual(await accountMenu.getByRole('menuitem').allInnerTexts(), ['Se déconnecter']);
  assert.equal(await page.getByText('Se déconnecter').count(), 1);
  await atRest(page);
  assert.equal((await page.locator('.gaia-dropdown').boundingBox()).x, 72);
  await page.keyboard.press('Escape');
  await accountMenu.waitFor({ state: 'detached' });
  await page.waitForFunction((name) => document.activeElement?.getAttribute('aria-label') === name, `Compte\u00a0: ${email}`);
  assert.equal((await sidebar(page).boundingBox()).width, 64);

  // Under 60rem the bar is a drawer behind « Menu » (#348), even for a browser that kept the bar folded: no rail,
  // no button of the bar. « Menu », its pictogram alone in a button of 44 px, is left of the logo.
  await page.setViewportSize({ width: 900, height: 900 });
  const menuButton = page.getByRole('button', { name: 'Menu', exact: true });
  const drawer = page.getByRole('dialog', { name: 'Navigation', exact: true });
  const drawerLine = drawer.getByRole('button', { name: `Compte\u00a0: ${email}`, exact: true });
  const openDrawer = async () => {
    await menuButton.click();
    await drawer.waitFor();
    await atRest(page);
  };
  await menuButton.waitFor();
  assert.equal(await page.getByRole('button', { name: /barre latérale/ }).count(), 0);
  assert.equal(await page.getByRole('button', { name: `Compte\u00a0: ${email}` }).count(), 0);
  const [menuBox, logoBox] = [await menuButton.boundingBox(), await sidebar(page).getByRole('link', { name: 'Gaia — Console fournisseur' }).boundingBox()];
  assert.deepEqual([menuBox.width, menuBox.height, await menuButton.innerText()], [44, 44, '']);
  assert.ok(logoBox.x >= menuBox.x + menuBox.width, `logo à gauche de « Menu » : ${JSON.stringify({ menuBox, logoBox })}`);
  // In the band the logo is 96 px wide; at the head of the drawer, as of the bar, 132 px.
  const logoWidth = (within) => within.getByRole('link', { name: 'Gaia — Console fournisseur' }).locator('img').evaluate(image => image.getBoundingClientRect().width);
  assert.equal(await logoWidth(sidebar(page)), 96);
  assert.equal(await navLinks.count(), 0);
  // The drawer: 360 px at this width, the whole height; the logo and « Console fournisseur », the pages, the
  // line of the account at its foot. The page is pushed beside it.
  await openDrawer();
  assert.deepEqual(await drawer.boundingBox(), { x: 0, y: 0, width: 360, height: 900 });
  await drawer.getByRole('link', { name: 'Gaia — Console fournisseur' }).getByText('Console fournisseur', { exact: true }).waitFor();
  assert.deepEqual((await navLinks.allInnerTexts()).map(text => text.trim()), ['Espaces', 'Service IA', 'Avis']);
  assert.equal(await logoWidth(drawer), 132);
  // In the drawer a line is 44 px high, at this width too (#345).
  assert.deepEqual(await navLinks.evaluateAll(links => links.map(link => link.getBoundingClientRect().height)), [44, 44, 44]);
  assert.equal(await page.locator('main').evaluate(main => main.getBoundingClientRect().x >= 360), true);
  // The line of the account is under the pages; its menu opens above it. Escape closes the menu first, the
  // focus back on the line, then the drawer, the focus back on « Menu ».
  assert.equal(await page.getByText('Se déconnecter').count(), 0);
  await drawerLine.click();
  await accountMenu.getByRole('menuitem', { name: 'Se déconnecter' }).waitFor();
  await atRest(page);
  const [lineUnderMenu, surfaceOnTop] = [await drawerLine.boundingBox(), await page.locator('.gaia-dropdown').boundingBox()];
  assert.deepEqual([surfaceOnTop.x, surfaceOnTop.width], [lineUnderMenu.x, lineUnderMenu.width]);
  const above = lineUnderMenu.y - (surfaceOnTop.y + surfaceOnTop.height);
  assert.ok(above > 16 && above <= 17, `menu ${above} px au-dessus de la ligne du compte`);
  await page.keyboard.press('Escape');
  await accountMenu.waitFor({ state: 'detached' });
  await page.waitForFunction((name) => document.activeElement?.getAttribute('aria-label') === name, `Compte\u00a0: ${email}`);
  assert.equal(await drawer.count(), 1);
  await page.keyboard.press('Escape');
  await drawer.waitFor({ state: 'detached' });
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Menu');
  // A press on what is left of the page closes it too.
  await openDrawer();
  await page.getByRole('button', { name: 'Fermer la navigation', exact: true }).click();
  await drawer.waitFor({ state: 'detached' });
  await page.setViewportSize({ width: 1366, height: 900 });

  // Only its button shows the bar again, and the focus follows it; Escape never folds the bar. Open again, the
  // console stays so after a reload, whatever the application kept for its own bar.
  await show.click();
  await fold.waitFor();
  await sidebarWidth(page, 280);
  assert.equal(await focusedName(page), 'Replier la barre latérale');
  assert.deepEqual((await navLinks.allInnerTexts()).map(text => text.trim()), ['Espaces', 'Service IA', 'Avis']);
  await page.keyboard.press('Escape');
  assert.equal(await fold.count(), 1);
  await page.context().addCookies([{ name: 'gaia_app_sidebar', value: 'collapsed', url: origin }]);
  await page.reload();
  await fold.waitFor();
  assert.equal((await sidebar(page).boundingBox()).width, 280);

  // Where one was (#335): a second press on the command of the page shown leads back to the page before, the
  // focus on its title, without a ring; Escape leaves no page. Bar open, then folded into its rail.
  const title = (name) => page.getByRole('heading', { name, level: 1 });
  const command = (name) => sidebar(page).getByRole('link', { name, exact: true });
  const shows = async (path, name) => {
    await page.waitForURL(`${origin}${path}`);
    await title(name).waitFor();
  };
  // Back on a page: its title has the focus, without a ring.
  const backOn = async (path, name) => {
    await shows(path, name);
    await page.waitForFunction(() => document.activeElement === document.querySelector('h1'));
    assert.equal(await title(name).evaluate(heading => getComputedStyle(heading).outlineStyle), 'none', `anneau sur le titre « ${name} »`);
  };
  // A press that leads nowhere leaves the page as it is: not even loaded again.
  const staysOn = async (path, press) => {
    await page.evaluate(() => { window.gaiaSamePage = true; });
    await press();
    await page.waitForTimeout(400);
    assert.equal(page.url(), `${origin}${path}`);
    assert.equal(await page.evaluate(() => window.gaiaSamePage), true, `la page ${path} a été quittée`);
  };
  const fiche = '/workspaces/alpes/access';
  for (const [state, width] of [['ouverte', 280], ['repliée', 64]]) {
    if (state === 'repliée') {
      await fold.click();
      await show.waitFor();
      await sidebarWidth(page, 64);
    }
    // From the fiche of an espace, « Service IA »; Escape leaves no page and never folds the bar.
    await page.goto(`${origin}${fiche}`);
    await title('Alpes').waitFor();
    await command('Service IA').click();
    await shows('/service-ia', 'Service IA');
    await staysOn('/service-ia', async () => {
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
    });
    assert.equal((await sidebar(page).boundingBox()).width, width, state);
    // Its command pressed again, here by Enter: back on the fiche.
    await command('Service IA').focus();
    await page.keyboard.press('Enter');
    await backOn(fiche, 'Alpes');
    // On a fiche, « Espaces » opens the list, as before, here by Space: it follows a page of the bar as a
    // press does. The brand is not its command: it opens the list again. « Espaces » pressed again leads
    // back to the fiche.
    await command('Espaces').focus();
    await page.keyboard.press('Space');
    await shows('/', 'Espaces');
    if (state === 'ouverte') {
      await page.evaluate(() => { window.gaiaSamePage = true; });
      await page.getByRole('link', { name: 'Gaia — Console fournisseur' }).click();
      await page.waitForFunction(() => window.gaiaSamePage === undefined);
      await shows('/', 'Espaces');
    }
    await command('Espaces').click();
    await backOn(fiche, 'Alpes');
    // Pages entered one from the other are left one by one.
    await page.goto(origin);
    await command('Service IA').click();
    await shows('/service-ia', 'Service IA');
    await command('Avis').click();
    await shows('/avis', 'Avis');
    await command('Avis').click();
    await backOn('/service-ia', 'Service IA');
    // The second press, by Space.
    await command('Service IA').focus();
    await page.keyboard.press('Space');
    await backOn('/', 'Espaces');
    // Reached directly (a link, a bookmark), « Avis » and « Service IA » lead back to « Espaces »; on
    // « Espaces » nothing happens.
    await staysOn('/', () => command('Espaces').click());
    for (const [name, path] of [['Avis', '/avis'], ['Service IA', '/service-ia']]) {
      await page.goto(`${origin}${path}`);
      await title(name).waitFor();
      await command(name).click();
      await backOn('/', 'Espaces');
    }
    assert.equal((await sidebar(page).boundingBox()).width, width, state);
  }
  await show.click();
  await fold.waitFor();
  await sidebarWidth(page, 280);
  // Under 60rem, the same rule for the pages of the drawer behind « Menu »: a page chosen closes it.
  await page.setViewportSize({ width: 900, height: 900 });
  for (const [path, name] of [['/service-ia', 'Service IA'], ['/', 'Espaces']]) {
    await openDrawer();
    await navLinks.filter({ hasText: 'Service IA' }).click();
    await (path === '/' ? backOn : shows)(path, name);
    assert.equal(await drawer.count(), 0);
  }
  await page.setViewportSize({ width: 1366, height: 900 });
  page.off('console', recordRefusal);
  assert.deepEqual(refused, []);

  // Legacy /modeles redirects to /service-ia.
  await page.goto(`${origin}/modeles`);
  await page.waitForURL(`${origin}/service-ia`);
  await page.getByRole('heading', { name: 'Service IA', level: 1 }).waitFor();

  // A dialog that opens empty (#344): a text in either of its fields holds it, and only « Annuler » closes it;
  // nothing typed, a text erased or given up, it closes as before.
  async function holdsEachText(opener, dialog, fields) {
    const inputs = fields.map(([label]) => dialog.getByLabel(label, { exact: true }));
    await opener.click();
    await closesOn('Échap', dialog, opener, 'Champs vides');
    await opener.click();
    for (const [index, [label, text]] of fields.entries()) {
      await inputs[index].fill(text);
      await keepsUnsavedText(dialog, inputs, `« ${label} » seul`);
      await inputs[index].fill('');
    }
    await closesOn('Clic à côté', dialog, opener, 'Textes effacés');
    await opener.click();
    for (const [index, [, text]] of fields.entries()) await inputs[index].fill(text);
    await closesOn('Annuler', dialog, opener, 'Textes tapés');
    await opener.click();
    for (const input of inputs) assert.ok(await input.inputValue() === '', 'Texte abandonné encore là à la réouverture');
    await closesOn('Échap', dialog, opener, 'Textes abandonnés');
  }

  // Declare Orion service.
  const declare = page.getByRole('button', { name: 'Déclarer un service IA' });
  await holdsEachText(declare, page.getByRole('dialog', { name: 'Déclarer un service IA', exact: true }),
    [['Nom du service', 'Orion'], ['Endpoint HTTPS public', `${orionOrigin}/v1`]]);
  await declare.click();
  await page.getByLabel('Nom du service').fill('Orion');
  await page.getByLabel('Endpoint HTTPS public').fill(`${orionOrigin}/v1`);
  await page.getByRole('button', { name: 'Déclarer le service' }).click();
  await page.getByRole('heading', { name: 'Orion', level: 3 }).waitFor();

  // The notification centres on the work area, which starts after the rail once the bar is folded (#334).
  const notice = page.getByRole('alertdialog', { name: 'Service IA déclaré.' });
  await notice.waitFor();
  const noticeCentre = async () => {
    const { x, width } = await notice.boundingBox();
    return x + width / 2;
  };
  assert.ok(Math.abs(await noticeCentre() - (280 + (1366 - 280) / 2)) <= 0.5, `notification centrée à ${await noticeCentre()}, barre ouverte`);
  await fold.click();
  await sidebarWidth(page, 64);
  assert.ok(Math.abs(await noticeCentre() - (64 + (1366 - 64) / 2)) <= 0.5, `notification centrée à ${await noticeCentre()}, barre repliée`);
  await show.click();
  await sidebarWidth(page, 280);

  const orionSection = page.locator('section', { has: page.getByRole('heading', { name: 'Orion', level: 3 }) });

  // Register Production and Essais connections. A key refused is still to be saved: it holds the dialog (#344);
  // once the connection is registered, nothing does.
  const addConnection = orionSection.getByRole('button', { name: 'Ajouter une connexion' });
  const connectionDialog = page.getByRole('dialog', { name: 'Enregistrer une connexion d’inférence', exact: true });
  await holdsEachText(addConnection, connectionDialog, [['Nom de la connexion', 'Production'], ['Clé', prodKey]]);
  await addConnection.click();
  await page.getByLabel('Nom de la connexion').fill('Production');
  await page.getByLabel('Clé', { exact: true }).fill('trop-court');
  await page.getByRole('button', { name: 'Enregistrer la connexion' }).click();
  await connectionDialog.getByText('La clé doit compter de 16 à 512 caractères imprimables, sans espace.').waitFor();
  await keepsUnsavedText(connectionDialog, [page.getByLabel('Nom de la connexion'), page.getByLabel('Clé', { exact: true })], 'Clé refusée');
  await page.getByLabel('Clé', { exact: true }).fill(prodKey);
  await page.getByRole('button', { name: 'Enregistrer la connexion' }).click();
  await orionSection.getByRole('heading', { name: 'Production · aucun espace', level: 4, exact: true }).waitFor();
  await connectionDialog.waitFor({ state: 'detached' });

  await addConnection.click();
  await closesOn('Échap', connectionDialog, addConnection, 'Après une connexion enregistrée');
  await addConnection.click();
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
  await prodConnection.getByRole('button', { name: 'Découvrir les modèles de «\u00a0Production\u00a0»' }).click();
  await prodConnection.getByRole('button', { name: 'Découverte…' }).waitFor();
  releaseOrion();
  orionHeld = Promise.resolve();
  await prodConnection.getByText('Découverts, pas encore préenregistrés (9)', { exact: true }).waitFor();
  await prodConnection.getByRole('button', { name: 'Préenregistrer orion-mini' }).waitFor();
  const prodFilter = prodConnection.getByRole('searchbox', { name: 'Filtrer les modèles découverts de «\u00a0Production\u00a0»' });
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
  await prodConnection.getByRole('button', { name: 'Découvrir les modèles de «\u00a0Production\u00a0»' }).click();
  await prodConnection.getByText(/^Découverte impossible\s: .* Ce qui était découvert reste affiché\.$/).waitFor();
  await prodConnection.getByRole('button', { name: 'Préenregistrer orion-mini' }).waitFor();
  orionDown = false;

  // Discover and pre-register atlas-v2 on Essais (missing published price: « — »), with no filter for one model.
  await essaisConnection.getByRole('button', { name: 'Découvrir les modèles de «\u00a0Essais\u00a0»' }).click();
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
  assert.equal(await page.getByText('«\u00a0—\u00a0»\u00a0: information que le service ne communique pas.', { exact: true }).count(), 1);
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
    ['1.50 CHF en entrée\n6 CHF en sortie', 'chat, tools', '128\u2019000 tokens', '4\u2019096 tokens', 'Alpes\nJura']);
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
  await rotateDialog.getByText('Portée inter-espaces — connexion Orion / Production\u00a0: cette action remplace la clé pour les espaces Alpes, Jura.', { exact: true }).waitFor();
  await rotateDialog.getByLabel('Nouvelle clé', { exact: true }).fill(prodRotatedKey);
  await rotateDialog.getByRole('button', { name: 'Confirmer la rotation', exact: true }).click();
  await page.getByText('Rotation confirmée et acquittée par 2 instances.').waitFor();
  assert.equal(tenantState.alpes.connections[prodId].key, prodRotatedKey);
  assert.equal(tenantState.jura.connections[prodId].key, prodRotatedKey);

  // The entries of a menu that delete or cut off come last, in the order of the others, and are reached by
  // the keyboard like them: down opens the menu on the first entry.
  const prodMenu = prodConnection.getByRole('button', { name: 'Actions de la connexion «\u00a0Production\u00a0»', exact: true });
  await prodMenu.focus();
  await prodMenu.press('ArrowDown');
  const prodEntries = page.getByRole('menu').getByRole('menuitem');
  assert.deepEqual((await prodEntries.allInnerTexts()).map(text => text.trim()),
    ['Désactiver en urgence', 'Supprimer la connexion «\u00a0Production\u00a0»']);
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
    const touchMenu = touchProd.getByRole('button', { name: 'Actions de la connexion «\u00a0Production\u00a0»', exact: true });
    await assertTouchZones([
      // « Menu » is 44 px itself (#348).
      [touchPage.getByRole('button', { name: 'Menu', exact: true }), 44],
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
    // A touch beside a dialog does not lose the text typed in it either (#344).
    await touchPage.getByRole('button', { name: 'Déclarer un service IA', exact: true }).tap();
    const touchDialog = touchPage.getByRole('dialog', { name: 'Déclarer un service IA', exact: true });
    await touchDialog.getByLabel('Nom du service').fill('Vega');
    await touchPage.touchscreen.tap(2, 2);
    // Longer than the exit of a dialog.
    await touchPage.waitForTimeout(600);
    assert.ok(await touchDialog.isVisible(), 'Un toucher à côté ferme « Déclarer un service IA »');
    assert.equal(await touchDialog.getByLabel('Nom du service').inputValue(), 'Vega');
    await touchDialog.getByRole('button', { name: 'Annuler', exact: true }).tap();
    await touchDialog.waitFor({ state: 'detached' });
  });
  await assertNoTouchZone(prodConnection.getByRole('button', { name: 'Remplacer la clé', exact: true }));
  await assertNoTouchZone(prodConnection.getByRole('button', { name: 'Actions de la connexion «\u00a0Production\u00a0»', exact: true }));

  // Deleting the unused atlas-v2 of Essais offers it again among the models discovered, in the table; then
  // deleting unused Essais succeeds.
  await essaisConnection.getByRole('button', { name: 'Supprimer atlas-v2', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
  await page.getByText('Modèle préenregistré supprimé.').waitFor();
  await essaisConnection.getByText('Découverts, pas encore préenregistrés (1)', { exact: true }).waitFor();
  await essaisConnection.getByRole('button', { name: 'Préenregistrer atlas-v2' }).waitFor();
  assert.equal(await essaisConnection.getByText('Aucun modèle préenregistré.', { exact: true }).count(), 0, 'Le tableau dit déjà qu’aucun modèle n’est préenregistré');
  await essaisConnection.getByRole('button', { name: 'Actions de la connexion «\u00a0Essais\u00a0»', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Supprimer la connexion «\u00a0Essais\u00a0»', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
  await page.getByText('Connexion d’inférence supprimée.').waitFor();
  await essaisConnection.waitFor({ state: 'detached' });

  // The session ends while a page of the console is open (#366). Here another window of the same browser ends
  // it: this one keeps its cookie, as when a session passes its 8 hours. The action the console then refuses
  // leads to the connexion screen, which says that the session expired, at both its steps; so does a page asked.
  const sessionExpired = `${origin}/connexion?session=expiree`;
  // An encadré of information, not an error.
  const expiredNotice = page.getByRole('status').filter({ hasText: 'Votre session a expiré. Reconnectez-vous pour continuer.' });
  const elsewhere = await page.context().browser().newContext({ storageState: await page.context().storageState(), viewport: { width: 1366, height: 900 } });
  try {
    const other = await elsewhere.newPage();
    await other.goto(`${origin}/service-ia`);
    await sidebar(other).getByRole('button', { name: `Compte\u00a0: ${email}`, exact: true }).click();
    await other.getByRole('menu', { name: 'Compte' }).getByRole('menuitem', { name: 'Se déconnecter' }).click();
    await other.waitForURL(`${origin}/connexion`);
  } finally {
    await elsewhere.close();
  }
  await declare.click();
  await page.getByLabel('Nom du service').fill('Vega');
  await page.getByLabel('Endpoint HTTPS public').fill(`${orionOrigin}/v2`);
  await page.getByRole('button', { name: 'Déclarer le service' }).click();
  await page.waitForURL(sessionExpired);
  await expiredNotice.waitFor();
  await page.goto(`${origin}/service-ia`);
  await page.waitForURL(sessionExpired);
  await expiredNotice.waitFor();
  await page.getByLabel('Adresse e-mail', { exact: true }).fill(email);
  await page.getByRole('button', { name: 'Continuer', exact: true }).click();
  await page.getByLabel('Mot de passe', { exact: true }).waitFor();
  assert.equal(await expiredNotice.isVisible(), true, 'l’encadré reste à l’étape du mot de passe');
  // Signed in again, the fournisseur is back in the console: nothing of the service refused was kept.
  await harness.signIn();
  await page.goto(`${origin}/service-ia`);
  await page.getByRole('heading', { name: 'Service IA', level: 1 }).waitFor();
  assert.equal(await page.getByText('Vega', { exact: true }).count(), 0);
  console.log('OK : session finie (#366), l’action refusée et la page demandée mènent à la connexion qui l’annonce, à ses deux étapes.');

  // « Se déconnecter », from the menu of the account: from the line of the account of the open bar (#346),
  // then, signed in again, from the initials of the rail (#334); last, from the drawer of a narrow window (#348).
  // `open` opens the menu of the account from there.
  // While the console answers, the menu stays open and its entry says « Déconnexion… » (DESIGN.md, « Menu du
  // compte »), until the page leaves: it answers no more, and one request only is sent. The answer is kept as the
  // robot of the design keeps one (check-design/answers.mjs, `kept`): 204, which ends the navigation without
  // leaving the page. Left pending, a native navigation would keep Playwright from reading the page.
  const signsOut = async (from, open, meanwhile = async () => {}) => {
    const sent = [];
    await page.route(`${origin}/api/logout`, async route => {
      sent.push(route.request().method());
      await route.fulfill({ status: 204 });
    });
    await open();
    await accountMenu.getByRole('menuitem', { name: 'Se déconnecter' }).click();
    const waiting = accountMenu.getByRole('menuitem', { name: 'Déconnexion…', exact: true });
    await waiting.waitFor();
    assert.equal(await accountMenu.getByRole('menuitem').count(), 1, from);
    await waiting.locator('.gaia-spinner').waitFor();
    await waiting.click({ force: true });
    await page.waitForTimeout(300);
    assert.equal(await accountMenu.isVisible(), true, from);
    assert.deepEqual(sent, ['POST'], from);
    await meanwhile();
    await page.unroute(`${origin}/api/logout`);
    // Answered by the console, the same request ends the session, its token included.
    await page.reload();
    await open();
    const [request] = await Promise.all([
      page.waitForRequest(sent => sent.url() === `${origin}/api/logout`),
      accountMenu.getByRole('menuitem', { name: 'Se déconnecter' }).click(),
    ]);
    assert.equal(request.method(), 'POST', from);
    assert.match(request.postData(), /^csrf=[^&]+$/, from);
    // A déconnexion erases the cookie: the connexion screen says nothing of a session expired (#366), neither
    // now nor when the console is opened again.
    await page.waitForURL(`${origin}/connexion`);
    await page.getByLabel('Adresse e-mail', { exact: true }).waitFor();
    assert.equal(await expiredNotice.count(), 0, from);
    await page.goto(origin);
    await page.waitForURL(`${origin}/connexion`);
    await page.getByLabel('Adresse e-mail', { exact: true }).waitFor();
    assert.equal(await expiredNotice.count(), 0, from);
  };
  await signsOut('depuis la ligne du compte', () => accountLine.click());
  await harness.signIn();
  await fold.click();
  await sidebarWidth(page, 64);
  await signsOut('depuis les initiales de la bande', () => page.getByRole('button', { name: `Compte\u00a0: ${email}`, exact: true }).click());
  // Under 60rem, from the drawer behind « Menu » (#348): the drawer stays open under the menu while the console
  // answers; then the session ends.
  await harness.signIn();
  await page.setViewportSize({ width: 900, height: 900 });
  const fromDrawer = async () => { await openDrawer(); await drawerLine.click(); };
  await signsOut('depuis le tiroir', fromDrawer, async () => assert.equal(await drawer.count(), 1));

  console.log('OK : Service IA, une carte par service et un tableau par connexion, navigation globale, barre repliée en bande (#334), ligne et menu du compte (#346), tiroir « Menu » sous 60rem (#348), second appui qui ramène là où l’on était (#335), ?connexion=, découverte (attente, échec), filtre au-delà de 8, préenregistrement, suppression, textes tapés gardés (#344), prix publié vs « — », Alpes/Jura et opérations #178.');
} finally {
  await harness.close();
}
