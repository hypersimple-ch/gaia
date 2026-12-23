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

// Each row of the inventory reads at once (#230): the cells are aligned at the top, the first line of each
// cell (name, origin, status, action, « … ») on the same line, and every action starts at the same edge of its
// column with the same size, whether it is a link or a button. On a phone, where the cells of a row stack,
// the actions keep their edge and their size.
async function assertRowsReadAtOnce(page, { stacked = false } = {}) {
  const rows = await page.locator('.inventory-table tbody tr').evaluateAll(rows => rows.map(row => {
    const firstLine = (element) => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT, { acceptNode: node => node.textContent.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT });
      const text = walker.nextNode();
      if (!text) return null;
      const range = document.createRange();
      range.selectNodeContents(text);
      const [rect] = range.getClientRects();
      return { middle: rect.top + rect.height / 2, left: rect.left };
    };
    const cells = [...row.cells].map(cell => ({ verticalAlign: getComputedStyle(cell).verticalAlign, line: firstLine(cell) }));
    const action = row.querySelector('.gaia-table-action');
    const more = row.querySelector('.inventory-more')?.getBoundingClientRect();
    const actionCell = row.cells[3].getBoundingClientRect();
    return {
      name: row.cells[0].innerText.split('\n')[0],
      cells,
      more: more && more.top + more.height / 2,
      action: action && {
        tag: action.tagName,
        left: firstLine(action).left - actionCell.left - parseFloat(getComputedStyle(row.cells[3]).paddingInlineStart),
        style: ['minBlockSize', 'fontSize', 'fontWeight', 'lineHeight'].map(property => getComputedStyle(action)[property]).join(' '),
      },
    };
  }));
  for (const { name, cells, more } of stacked ? [] : rows) {
    assert.deepEqual(cells.map(cell => cell.verticalAlign), ['top', 'top', 'top', 'top'], `cellules de « ${name} » alignées en haut`);
    const middles = [...cells.map(cell => cell.line?.middle), more].filter(value => value !== undefined && value !== null);
    assert.ok(Math.max(...middles) - Math.min(...middles) <= 1.5, `premières lignes de « ${name} » sur la même ligne : ${middles.map(value => value.toFixed(1)).join(', ')}`);
  }
  const actions = rows.filter(row => row.action).map(row => row.action);
  assert.deepEqual(new Set(actions.map(action => action.tag)), new Set(['A', 'BUTTON']), 'un lien et un bouton parmi les actions');
  for (const action of actions) assert.ok(Math.abs(action.left) <= 0.5, `action au bord de sa colonne (${action.tag}, ${action.left.toFixed(1)} px)`);
  assert.equal(new Set(actions.map(action => action.style)).size, 1, `actions de même taille : ${actions.map(action => action.style).join(' ; ')}`);
}

// The explanation of a status is behind the ⓘ that follows it (#363): none shows at rest, each ⓘ names its
// espace, and sits on the first line of its status, right after it. « Dernière modification de l’apparence non
// confirmée. » is a status, not an explanation: it stays in the open, under the status.
const explanations = {
  Alpes: 'Transmettez le lien en privé au premier administrateur.',
  Jura: 'Vérifiez son état dans l’outil d’exploitation avant de reprendre.',
  'Léman Services': 'Le lien n’est plus conservé dans la console.',
};
const explanationButton = (page, name) => page.getByRole('button', { name: `Explication de l’état de ${name}`, exact: true });
const explanationOf = (page, name) => page.getByRole('note').filter({ hasText: explanations[name] });

async function assertStatusesExplainedOnDemand(page) {
  const table = await page.locator('.inventory-table').innerText();
  for (const [name, explanation] of Object.entries(explanations)) {
    assert.ok(!table.includes(explanation), `explication de l’état de « ${name} » absente au repos`);
    assert.equal(await explanationOf(page, name).count(), 0, `explication de l’état de « ${name} » fermée au repos`);
    assert.equal(await explanationButton(page, name).count(), 1, `un bouton ⓘ nomme « ${name} »`);
  }
  assert.match(table, /Invitation prête\s+Dernière modification de l’apparence non confirmée\./, 'l’apparence non confirmée reste en clair sous l’état');
  const rows = await page.locator('.inventory-table tbody tr').evaluateAll(rows => rows.map(row => {
    const walker = document.createTreeWalker(row.cells[2], NodeFilter.SHOW_TEXT, { acceptNode: node => node.textContent.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT });
    const range = document.createRange();
    range.selectNodeContents(walker.nextNode());
    const [line] = range.getClientRects();
    const info = row.querySelector('button[aria-label^="Explication de l’état de "]').getBoundingClientRect();
    return {
      name: row.cells[0].innerText.split('\n')[0],
      offset: info.top + info.height / 2 - (line.top + line.height / 2),
      after: info.left - line.right,
    };
  }));
  for (const { name, offset, after } of rows) {
    assert.ok(Math.abs(offset) <= 1.5, `ⓘ de « ${name} » sur la première ligne de son état (${offset.toFixed(1)} px)`);
    assert.ok(after >= 0 && after <= 12, `ⓘ de « ${name} » juste après son état (${after.toFixed(1)} px)`);
  }
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0, 'la page ne défile pas horizontalement');
}

// Which controls of each row are underlined, by what a person reads of them.
const underlinedByRow = (page) => page.locator('.inventory-table tbody tr').evaluateAll(rows => Object.fromEntries(rows.map(row => [
  row.cells[0].innerText.split('\n')[0],
  [...row.querySelectorAll('a, button')].filter(control => getComputedStyle(control).textDecorationLine.includes('underline'))
    .map(control => control.innerText.trim()),
])));

// In the page: React hands the work it puts off to a MessageChannel. `holdDeferredWork()` keeps that work
// waiting, `releaseDeferredWork()` gives it back, in order.
function deferredWorkHeldOnDemand() {
  let held;
  window.holdDeferredWork = () => { held = []; };
  window.releaseDeferredWork = () => {
    const waiting = held ?? [];
    held = undefined;
    for (const deliver of waiting) deliver();
  };
  const Channel = window.MessageChannel;
  window.MessageChannel = class extends Channel {
    constructor() {
      super();
      const port = this.port1;
      let listener;
      Object.defineProperty(port, 'onmessage', {
        get: () => listener,
        set(next) {
          listener = next;
          port.addEventListener('message', event => {
            if (held) held.push(() => next.call(port, event));
            else next.call(port, event);
          });
          port.start();
        },
      });
    }
  };
}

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
      slug: 'fixture-jura', name: 'Jura', email: 'accueil@example.invalid', color: '#263e6c',
    }));
  `], { cwd: root, env });
  const db = new DatabaseSync(join(directory, 'provider.sqlite'));
  try {
    const insert = db.prepare('INSERT INTO workspace (slug, name, origin, status, handoff_until) VALUES (?, ?, ?, ?, ?)');
    insert.run('fixture-a-leman', 'Léman Services', 'https://lac.localhost', 'complete', null);
    insert.run('fixture-alpes', 'Alpes', 'https://alpes.localhost', 'ready', Date.now() + 3600_000);
    // The last change of the apparence of Alpes is not confirmed: its row says so under its status.
    db.prepare('INSERT INTO branding_intent (slug, requested) VALUES (?, ?)').run('fixture-alpes', JSON.stringify({ name: 'Alpes', color: '#263e6c' }));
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
  const filter = page.getByRole('button', { name: /État/ });
  async function selectFilter(label) {
    await filter.click();
    await page.getByRole('option', { name: label, exact: true }).click();
  }
  // A row of the inventory is told by the link to the fiche of its espace: its identifier is no longer shown
  // under its name (#230).
  const sheetLink = 'a[href^="/workspaces/fixture-"]';
  const companies = page.getByRole('row').filter({ has: page.locator(sheetLink) });
  async function expectRowsOn(inventoryPage, ...names) {
    await inventoryPage.waitForFunction(({ expected, sheetLink }) => {
      const rows = [...document.querySelectorAll('[role="row"], tr')].filter(row => row.querySelector(sheetLink));
      return rows.length === expected.length && rows.every((row, i) => row.textContent.includes(expected[i]));
    }, { expected: names, sheetLink });
  }
  const expectRows = (...names) => expectRowsOn(page, ...names);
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
  // The identifier is no longer under the name, but the search still finds an espace by it (#230).
  assert.doesNotMatch(await page.locator('.inventory-table').innerText(), /fixture-/);
  await assertRowsReadAtOnce(page);
  console.log('OK : plus d’identifiant sous le nom ; premières lignes des cellules alignées en haut, actions au même bord et à la même taille.');
  await assertStatusesExplainedOnDemand(page);
  // With a mouse, the explanation opens under the pointer and leaves with it.
  await explanationButton(page, 'Jura').hover();
  await explanationOf(page, 'Jura').waitFor();
  await page.mouse.move(0, 0);
  await explanationOf(page, 'Jura').waitFor({ state: 'detached' });
  // With the keyboard, the arrows go through a row: its name, its address, then one more stop, the ⓘ, whose
  // explanation opens at the focus; Escape closes it and leaves the focus on the ⓘ; then the action.
  const focused = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.innerText.trim());
  const alpes = companies.filter({ hasText: 'Alpes' });
  async function arrowTo(expected) {
    await page.keyboard.press('ArrowRight');
    assert.equal(await focused(), expected);
  }
  await page.getByRole('link', { name: 'Créer un espace', exact: true }).focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await alpes.and(page.locator(':focus')).waitFor();
  await arrowTo('Alpes');
  assert.deepEqual((await underlinedByRow(page)).Alpes, ['Alpes', 'Afficher le lien'], 'nom souligné au focus du clavier');
  await arrowTo('https://alpes.localhost');
  assert.deepEqual((await underlinedByRow(page)).Alpes, ['https://alpes.localhost', 'Afficher le lien'], 'adresse soulignée au focus du clavier');
  await arrowTo('Explication de l’état de Alpes');
  await explanationOf(page, 'Alpes').waitFor();
  await page.keyboard.press('Escape');
  await explanationOf(page, 'Alpes').waitFor({ state: 'detached' });
  assert.equal(await focused(), 'Explication de l’état de Alpes');
  await arrowTo('Afficher le lien');
  await arrowTo('Plus d’actions pour Alpes');
  await page.locator(':focus').blur();
  console.log('OK : explication d’un état derrière son ⓘ, sur la première ligne de l’état ; elle s’ouvre à la souris et au clavier, et Échap la ferme.');
  // Only the action to take is underlined at rest (#363); the name and the address are under the mouse, as at
  // the focus of the keyboard above.
  await page.mouse.move(0, 0);
  assert.deepEqual(await underlinedByRow(page), { Alpes: ['Afficher le lien'], Jura: ['Renseigner le déploiement vérifié'], 'Léman Services': [] });
  await alpes.getByRole('link', { name: 'Alpes', exact: true }).hover();
  assert.deepEqual((await underlinedByRow(page)).Alpes, ['Alpes', 'Afficher le lien']);
  await alpes.getByRole('link', { name: 'https://alpes.localhost' }).hover();
  assert.deepEqual((await underlinedByRow(page)).Alpes, ['https://alpes.localhost', 'Afficher le lien']);
  await page.mouse.move(0, 0);
  console.log('OK : seule l’action à faire est soulignée au repos ; le nom et l’adresse le sont au survol et au focus du clavier.');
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
  await assertRowsReadAtOnce(page, { stacked: true });
  await assertStatusesExplainedOnDemand(page);
  await searchFor('jura');
  await expectRows('Jura');
  console.log('OK : tableau priorisé, origine, trois repères, quatre filtres combinés, résultat vide, remise à zéro, actions au même bord et recherche sur écran étroit.');
  // « Précédent » pressed before Next.js has given the filtered address to the page (#374): the filter, the
  // search and the list say what the address says all the same, and after « Suivant » too. In a page of its
  // own, where what React puts off (there Next.js gives a new address to the page) waits from the filter
  // chosen until the history has moved back.
  const earlyContext = await browser.newContext({ viewport: { width: 1366, height: 900 }, storageState: await page.context().storageState() });
  try {
    const early = await earlyContext.newPage();
    await early.addInitScript(deferredWorkHeldOnDemand);
    await early.goto(origin);
    await early.waitForLoadState('networkidle');
    const earlySearch = early.getByRole('searchbox', { name: 'Rechercher un espace' });
    const earlyFilter = early.getByRole('button', { name: /État/ });
    async function expectCriteria(address, state, query, ...names) {
      await early.waitForURL(`${origin}/${address}`);
      await earlyFilter.filter({ hasText: state }).waitFor();
      await expectRowsOn(early, ...names);
      assert.equal(await earlySearch.inputValue(), query);
    }
    await earlyFilter.click();
    const pending = early.getByRole('option', { name: 'À traiter', exact: true });
    await pending.waitFor();
    await early.evaluate(() => {
      const push = window.history.pushState;
      window.history.pushState = function (...entry) {
        window.history.pushState = push;
        push.apply(this, entry);
        window.holdDeferredWork();
        window.addEventListener('popstate', () => setTimeout(window.releaseDeferredWork), { once: true });
      };
    });
    await pending.click();
    await expectCriteria('?vue=a-traiter', 'À traiter', '', 'Alpes', 'Jura');
    await early.goBack({ waitUntil: 'commit' });
    await expectCriteria('', 'Tous les états', '', 'Alpes', 'Jura', 'Léman');
    await early.goForward({ waitUntil: 'commit' });
    await expectCriteria('?vue=a-traiter', 'À traiter', '', 'Alpes', 'Jura');
    // Typed fast, a search joins the filter in the same entry of the history.
    await earlySearch.pressSequentially('jura', { delay: 5 });
    await expectCriteria('?vue=a-traiter&q=jura', 'À traiter', 'jura', 'Jura');
    await early.goBack({ waitUntil: 'commit' });
    await expectCriteria('', 'Tous les états', '', 'Alpes', 'Jura', 'Léman');
    await early.goForward({ waitUntil: 'commit' });
    await expectCriteria('?vue=a-traiter&q=jura', 'À traiter', 'jura', 'Jura');
  } finally {
    await earlyContext.close();
  }
  console.log('OK : « Précédent » avant que la page ait reçu l’adresse filtrée, puis « Suivant » : filtre, recherche et liste suivent l’adresse.');
  // On a touch screen, a touch just above or below a button of the console still reaches it, icon-only
  // buttons included; with a mouse, there is no zone (#228). On a phone, a text button is 40 px (#249).
  await withTouchPage(page, `${origin}/`, async touchPage => {
    const more = touchPage.getByRole('button', { name: /^Plus d’actions pour / }).first();
    await assertTouchZones([
      // « Menu » is 44 px itself (#348).
      [touchPage.getByRole('button', { name: 'Menu', exact: true }), 44],
      [touchPage.getByRole('link', { name: 'Créer un espace', exact: true }), 40],
      [more, 32],
      // An icon-only button is 32 px on a touch screen too, in its zone of 44 px (DESIGN.md, button-icon, #249).
      [touchPage.getByRole('button', { name: 'Actualiser le suivi', exact: true }), 32],
    ]);
    const moreBox = await more.boundingBox();
    await touchPage.touchscreen.tap(moreBox.x + moreBox.width / 2, moreBox.y - 4);
    await touchPage.getByRole('menu').waitFor();
    await touchPage.keyboard.press('Escape');
    await touchPage.getByRole('menu').waitFor({ state: 'detached' });
    // The button that clears a search, in its field of 36 px: 32 px as any icon-only button, in its zone (#355).
    await touchPage.getByRole('searchbox', { name: 'Rechercher un espace' }).fill('jura');
    await assertTouchZones([[touchPage.getByRole('button', { name: 'Effacer la recherche', exact: true }), 32]]);
    // The ⓘ of a status, 32 px in its zone: a touch opens its explanation (#363).
    const info = explanationButton(touchPage, 'Jura');
    await assertTouchZones([[info, 32]]);
    await info.tap();
    await explanationOf(touchPage, 'Jura').waitFor();
  });
  await assertNoTouchZone(page.getByRole('button', { name: /^Plus d’actions pour / }).first());
  console.log('OK : zone de toucher de 44 px autour des boutons de la page Espaces sur écran tactile, « … » et « Effacer la recherche » (32 px, #355) compris ; aucune avec une souris.');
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
  // The provisioning of Jura is not confirmed (#365): under its tabs, its fiche says so once, in an encadré, and
  // shows nothing else, neither a heading, nor a sentence that repeats the encadré, nor a button. The name of
  // the tab is still announced, by a heading no one sees. « Apparence » adds what was asked at the creation.
  const remoteSettings = 'Les réglages distants sont indisponibles tant que le provisionnement n’est pas confirmé.';
  const afterTabs = settings.locator('xpath=following-sibling::*');
  const underTabs = () => settings.evaluate(nav => {
    const lines = [];
    for (let next = nav.nextElementSibling; next; next = next.nextElementSibling) lines.push(...next.innerText.split('\n').map(line => line.trim()).filter(Boolean));
    return lines;
  });
  for (const name of ['Accès', 'Capacités', 'Routes IA', 'Crédits IA', 'Apparence']) {
    await settings.getByRole('link', { name, exact: true }).click();
    await page.getByRole('heading', { name, exact: true }).waitFor();
    await page.getByRole('heading', { name: 'Jura', exact: true }).waitFor();
    // The banner of the fiche: « Déploiement non confirmé. <instruction> ».
    await page.getByText('Déploiement non confirmé.', { exact: true }).waitFor();
    assert.deepEqual(await afterTabs.getByRole('heading').allInnerTexts(), [name], `seul titre sous les onglets : le nom de l’onglet « ${name} », annoncé`);
    if (name === 'Apparence') break;
    assert.deepEqual(await underTabs(), [remoteSettings, name], `l’encadré seul sous les onglets de « ${name} »`);
    assert.equal(await afterTabs.getByRole('button').count(), 0, `aucun bouton sous les onglets de « ${name} »`);
  }
  // « Apparence »: the encadré, then the name and the colour asked at the creation; what they are is behind ⓘ,
  // the stop of the keyboard that follows the tabs.
  assert.deepEqual(await underTabs(), [remoteSettings, 'Apparence', 'Apparence initiale non confirmée par l’instance', 'Nom affiché', 'Jura', 'Couleur des actions', '#263e6c']);
  const aboutInitial = page.getByRole('button', { name: 'Informations sur l’apparence initiale', exact: true });
  const initialExplained = page.getByText('Ces valeurs sont celles demandées lors de la création, pas les réglages effectifs de l’espace.', { exact: true });
  assert.equal(await afterTabs.getByRole('button').count(), 1);
  assert.equal(await initialExplained.count(), 0, 'explication de l’apparence initiale fermée au repos');
  await settings.getByRole('link', { name: 'Crédits IA', exact: true }).focus();
  await page.keyboard.press('Tab');
  assert.equal(await aboutInitial.evaluate(button => button === document.activeElement), true, 'le ⓘ suit les onglets au clavier');
  await initialExplained.waitFor();
  await page.keyboard.press('Escape');
  await initialExplained.waitFor({ state: 'detached' });
  await aboutInitial.click();
  await initialExplained.waitFor();
  await page.keyboard.press('Escape');
  await initialExplained.waitFor({ state: 'detached' });
  console.log('OK : espace pas encore confirmé, l’encadré seul sous les onglets ; « Apparence » y ajoute les valeurs demandées, leur explication derrière ⓘ (#365).');
  // Assistance is hidden until it exists (#56, #205).
  assert.equal(await settings.getByRole('link', { name: 'Assistance' }).count(), 0);
  assert.equal(new URL(page.url()).origin, origin);
  // Still the console's header: at 390 px, its name sits in the drawer behind « Menu », closed.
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
