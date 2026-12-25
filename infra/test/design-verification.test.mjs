// The page of verification of DESIGN.md (#247), produced from a sample run of the design checks: every
// finding is on it, it reads nothing outside its folder, and a verdict given on it stays after it is closed.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { parseDesign } from '../../scripts/check-design/design.mjs';
import { classify, entryStyle, imagesOf, mockupValuesOf, verificationOf } from '../../scripts/check-design/verification.mjs';
import { verificationPage } from '../../scripts/check-design/verification-page.mjs';
import { cardsOf, compactPage, recommendationsFile } from '../../scripts/check-design/verification-compact.mjs';
import { launchPreviewBrowser } from '../../scripts/preview-browser.mjs';

// A DESIGN.md header with two component entries.
const tokens = {
  colors: { nuit: '#263E6C', blanc: '#FFFFFF', obsidienne: '#0F1115' },
  rounded: { controle: '10px' },
  typography: { action: { fontFamily: 'Geist', fontSize: '14px', fontWeight: 500 } },
  components: {
    'button-primary': { backgroundColor: '{colors.nuit}', textColor: '{colors.blanc}', rounded: '{rounded.controle}', height: '36px', typography: '{typography.action}' },
    'button-primary-telephone': { backgroundColor: '{colors.nuit}', height: '44px' },
    tooltip: { backgroundColor: '{colors.obsidienne}' },
  },
  selecteurs: { 'button-primary': ['.gaia-button-primary'], tooltip: ['.gaia-tooltip'] },
};
const components = parseDesign({ tokens }).components;

const onScreen = (fields) => ({
  ecran: 'connexion', etat: 'repos', variante: null, apparence: 'Gaia par défaut', couleursForcees: false, largeur: 1366,
  component: null, element: null, selector: null, property: null, found: null, expected: null, box: null, file: null, line: null, message: 'message', ...fields,
});
const primary = 'button#(généré).gaia-button.gaia-button-primary « Continuer »';

// A sample run of pnpm check:design:screen --json: entries against the screen (under two apparences, at two
// widths, in two properties of one rule), elements without an entry, other rules, findings on lines of
// DESIGN.md, and findings on the console fournisseur's screens, which the page leaves out.
const screen = [
  onScreen({ rule: 'hauteur', component: 'button-primary', element: primary, selector: '.gaia-button-primary', property: 'hauteur', found: '40px', expected: '36px', box: { x: 100, y: 200, width: 120, height: 40 } }),
  onScreen({ rule: 'hauteur', component: 'button-primary', element: primary, selector: '.gaia-button-primary', property: 'hauteur', found: '44px', expected: '36px', largeur: 390, box: { x: 16, y: 300, width: 358, height: 44 } }),
  onScreen({ rule: 'fond', component: 'button-primary', element: primary, selector: '.gaia-button-primary', property: 'fond', found: '#314873', expected: 'couleur primaire de l’espace #F2C94C (nuit)', apparence: 'Jaune' }),
  onScreen({ rule: 'typographie', component: 'button-primary', element: primary, selector: '.gaia-button-primary', property: 'graisse', found: '600', expected: '500 (typography.action)' }),
  onScreen({ rule: 'typographie', component: 'button-primary', element: primary, selector: '.gaia-button-primary', property: 'police', found: 'Outfit, sans-serif', expected: 'Geist (typography.action)', ecran: 'invitation' }),
  onScreen({ rule: 'hauteur', component: 'button-primary-telephone', element: primary, selector: '.gaia-button-primary', property: 'hauteur', found: '40px', expected: '44px', largeur: 390 }),
  onScreen({ rule: 'sans-fiche', element: 'button#react-aria123 « Dismiss »', found: 'button', expected: 'une fiche ou une exception', box: { x: 10, y: 10, width: 60, height: 32 } }),
  onScreen({ rule: 'sans-fiche', element: 'button#react-aria456 « Dismiss »', found: 'button', expected: 'une fiche ou une exception', ecran: 'chat privé' }),
  onScreen({ rule: 'sans-fiche', element: 'input#(généré).gaia-input', found: 'textbox', expected: 'une fiche ou une exception' }),
  onScreen({ rule: 'apparence', element: 'div « Nuit »', property: 'fond', found: 'nuit #263E6C', expected: 'couleur primaire', apparence: 'Jaune' }),
  onScreen({ rule: 'contraste-selection', element: 'div.tab « Crédits »', found: '1.6:1', expected: '3:1', ecran: 'administration crédits' }),
  onScreen({ rule: 'couleurs-forcees', element: 'input#email.gaia-input', couleursForcees: true }),
  onScreen({ rule: 'texte-coupe', element: 'p.workspace-brand « Menuiserie Exemple »', largeur: 390 }),
  { rule: 'non-affichee', ecran: null, etat: null, variante: null, apparence: null, couleursForcees: null, largeur: null, component: 'tooltip', element: null, selector: null, property: null, found: null, expected: null, box: null, file: 'DESIGN.md', line: 340, message: 'fiche « tooltip » : sur aucun écran.' },
  { rule: 'exception', ecran: null, etat: null, variante: null, apparence: null, couleursForcees: null, largeur: null, component: null, element: null, selector: '.ancien', property: null, found: null, expected: null, box: null, file: 'DESIGN.md', line: 410, message: 'exception sans effet : « .ancien ».' },
  onScreen({ rule: 'hauteur', component: 'button-primary', element: primary, property: 'hauteur', found: '32px', expected: '36px', ecran: 'console espaces' }),
  onScreen({ rule: 'sans-fiche', element: 'a « Aide »', found: 'link', ecran: 'console connexion' }),
];
const consoleScreens = new Set(['console espaces', 'console connexion']);

// A sample run of pnpm check:design --json: values of the application, of @gaia/ui, a line of DESIGN.md and
// a value of the console fournisseur, which the page leaves out.
const code = [
  { rule: 'accent', file: 'apps/web/app/(tenant)/private-chat.css', line: 12, value: '#263e6c', message: 'accent en dur' },
  { rule: 'accent', file: 'apps/web/app/(tenant)/model-picker.css', line: 4, value: '#263e6c', message: 'accent en dur' },
  { rule: 'couleur', file: 'packages/ui/src/styles.css', line: 900, value: '#5a6170', message: 'couleur hors palette « #5a6170 » ; autorisé : une couleur de colors (la plus proche : gris-texte #5B6270).' },
  { rule: 'exception', file: 'DESIGN.md', line: 420, value: '12px', message: 'exception sans effet' },
  { rule: 'couleur', file: 'apps/provider/app/provider-console.css', line: 3, value: '#123456', message: 'couleur absente' },
];

const commit = (date, subject) => ({ hash: 'abc1234', date, author: 'Mateo Tiedra', subject });
const history = { fiche: () => [commit('2026-12-01', 'fiche')], code: () => [commit('2026-12-04', 'code')], value: () => [commit('2026-12-02', 'valeur')] };
// The screenshots of the run, each with its width in pixels of the page.
const captures = new Map([['connexion_repos_gaia-par-defaut_1366px.png', 1366], ['connexion_repos_gaia-par-defaut_390px.png', 390], ['chat-prive_repos_gaia-par-defaut_390px.png', 390]]);

function sample(overrides = {}) {
  return verificationOf({
    screen, code, components, consoleScreens, captures, history,
    phone: [{ ecran: 'connexion', etat: 'repos', variante: undefined }, { ecran: 'chat privé', etat: 'repos', variante: undefined }, { ecran: 'invitation', etat: 'attente', variante: undefined }],
    mockups: [{ file: 'connexion-1-adresse.html', tag: 'button', text: 'Continuer', values: { height: '44px', fontWeight: '500', background: '#263E6C' }, width: '320px', height: '44px' }],
    measures: [{ id: 'geist-500', title: 'Boutons en Geist 500', removed: ['Texte en Geist 500.'], commit: commit('2026-12-04', 'harmoniser les actions') }],
    fieldBorders: { values: [{ value: '#757D89', where: ['styles.css:13'] }, { value: '#8A92A0', where: ['styles.css:223', 'DESIGN.md gris-champ'] }], images: [] },
    generated: { date: '2026-12-13', commit: 'b3f96e0', run: 'captures/design-ecran' },
    ...overrides,
  });
}

// The indices a page names in an attribute, each as often as it names it.
const named = (html, attribute) => [...html.matchAll(new RegExp(`${attribute}="(\\d+)"`, 'g'))].map(([, index]) => Number(index));
const indices = (list, keep) => list.flatMap((finding, index) => (keep(finding) ? [index] : []));

test('every finding of a sample run is on the page once, but those of the console fournisseur, which are counted', () => {
  const html = verificationPage(sample());

  assert.deepEqual(named(html, 'data-ecart').sort((a, b) => a - b), indices(screen, ({ ecran }) => !consoleScreens.has(ecran)));
  assert.deepEqual(named(html, 'data-code').sort((a, b) => a - b), indices(code, ({ file }) => !file.startsWith('apps/provider/')));
  assert.match(html, /console fournisseur, #226\) : 2 écarts sur ses écrans, 1 écart dans son code/);
});

test('the page has its parts, the rule of decision at the top, and a verdict on each line to decide', () => {
  const model = sample();
  const html = verificationPage(model);
  const titles = [...html.matchAll(/<h2>([^<]*)<\/h2>/g)].map(([, title]) => title);

  assert.deepEqual(titles, ['Désaccords entre une fiche et l’écran', 'Éléments sans fiche', 'Valeurs du code absentes de DESIGN.md',
    'Mesures retirées par Mateo', 'Bord des champs', 'Téléphone', 'Autres écarts des écrans de l’application (pour information)']);
  assert.ok(html.indexOf('Règle de décision') < html.indexOf('<h2>'));
  // One line per entry and rule, one per line of DESIGN.md; one per kind of element without an entry (the
  // two « Dismiss » are one); one per value of the code; one per state shown at 390 px.
  const [entries, unknown, values, measures, borders, phone] = model.parts.map(({ lines }) => lines.map(({ title }) => title));
  assert.deepEqual(entries.sort(), ['button-primary · fond', 'button-primary · hauteur', 'button-primary · typographie', 'button-primary-telephone · hauteur', 'exception « .ancien » · exception', 'tooltip · non-affichee']);
  assert.deepEqual(unknown.sort(), ['button#(généré) « Dismiss »', 'input#(généré).gaia-input']);
  assert.deepEqual(values.sort(), ['#263e6c · accent', '#5a6170 · couleur', '12px · exception']);
  assert.deepEqual([measures.length, borders.length, phone.length], [1, 1, 3]);
  // The border of the fields offers to keep each value the page finds.
  assert.deepEqual(model.parts[4].lines[0].choices, [['757D89', 'Garder #757D89 partout'], ['8A92A0', 'Garder #8A92A0 partout (gris-champ)']]);
  const decided = model.parts.flatMap(({ lines }) => lines).length;
  assert.equal(html.match(/<fieldset class="verdict">/g).length, decided);
});

test('a line of disagreement shows the values of the entry, of the mockup and of the screen, its screenshot and its history', () => {
  const line = sample().parts[0].lines.find(({ title }) => title === 'button-primary · hauteur');

  assert.deepEqual(line.values.map(({ found, count }) => [found, count]), [['40px', 1], ['44px', 1]]);
  assert.ok(line.fiche.some(([property, value]) => property === 'height' && value === '36px'));
  assert.deepEqual(line.mockup.values, [{ property: 'hauteur', values: [{ value: '44px', files: ['connexion-1-adresse.html'] }] }]);
  // The screenshot under Gaia par défaut at 1366 px, where the element is.
  assert.deepEqual(line.image, { capture: 'connexion_repos_gaia-par-defaut_1366px.png', box: { x: 100, y: 200, width: 120, height: 40 }, width: 1366, place: 'connexion · repos · Gaia par défaut · 1366 px' });
  assert.equal(line.specimens.fiche.height, '36px');
  assert.equal(line.specimens.ecran.height, '40px');
  assert.match(line.classement, /À vérifier dans l’historique : le code de ses classes a changé le 2026-12-04, après la fiche \(2026-12-01\)/);
});

test('the specimen of an entry draws its radius as the entry gives it, corner by corner in the order of CSS (#257)', () => {
  const radiusOf = (name, entries = components) => entryStyle(entries.find((entry) => entry.name === name).expected)['border-radius'];
  const bubble = parseDesign({ tokens: {
    rounded: { bulle: '28px', 'bulle-coin': '6px' },
    components: { 'user-bubble': { rounded: '{rounded.bulle} {rounded.bulle} {rounded.bulle-coin} {rounded.bulle}' } },
    selecteurs: { 'user-bubble': ['.bulle'] },
  } }).components;
  assert.equal(radiusOf('user-bubble', bubble), '28px 28px 6px 28px');
  assert.equal(radiusOf('button-primary'), '10px');
});

test('the specimen of an entry draws its border colour and border width from the shared property table', () => {
  const bordered = parseDesign({ tokens: {
    colors: { contour: '#8A92A0' },
    components: { field: { borderColor: '{colors.contour}', borderWidth: '1px 2px' } },
    selecteurs: { field: ['.field'] },
  } }).components;
  const style = entryStyle(bordered[0].expected);
  assert.equal(style['border-color'], '#8A92A0');
  assert.equal(style['border-width'], '1px 2px 1px 2px');
});

test('a line of a phone variant shows the values of the variant, with the selectors of its entry', () => {
  const line = sample().parts[0].lines.find(({ title }) => title === 'button-primary-telephone · hauteur');

  assert.ok(line.fiche.some(([property, value]) => property === 'height' && value === '44px'));
  assert.deepEqual(line.selectors, ['.gaia-button-primary']);
});

test('a line is classified by where it is found and by which of the entry and the code changed last', () => {
  const at = (largeur, etat = 'repos') => ({ largeur, etat });
  const history = (fiche, code) => ({ fiche: fiche ? [{ date: fiche }] : [], code: code ? [{ date: code }] : [] });

  assert.match(classify({ rule: 'hauteur', occurrences: [at(390), at(390)], history: history() }), /^Téléphone seulement/);
  assert.match(classify({ rule: 'fond', occurrences: [at(1366, 'attente')], history: history() }), /^État « attente » seulement/);
  assert.match(classify({ rule: 'fond', occurrences: [at(1366)], history: history('2026-12-01', '2026-12-04') }), /^À vérifier dans l’historique/);
  assert.match(classify({ rule: 'fond', occurrences: [at(1366)], history: history('2026-12-04', '2026-12-01') }), /^Écran à corriger : la fiche \(2026-12-04\)/);
  assert.match(classify({ rule: 'fond', occurrences: [at(1366)], history: history() }), /^Écran à corriger : rien dans l’historique/);
});

test('an element is found in the mockups by its kind and its text, a text cut by an ellipsis by its beginning', () => {
  const mockups = [
    { file: 'a.html', tag: 'button', text: 'Préparation de l’assemblée générale de la coopérative', values: { height: '34px' } },
    { file: 'b.html', tag: 'label', text: 'Continuer', values: { height: '20px' } },
    { file: 'c.html', tag: 'a', text: 'Voir le journal', values: { height: '40px' } },
  ];
  const found = mockupValuesOf([{ element: 'button.chat-result « Préparation de l’assemblée générale de l… »', property: 'hauteur' },
    { element: 'button « Continuer »', property: 'hauteur' }], mockups);

  assert.deepEqual(found.values, [{ property: 'hauteur', values: [{ value: '34px', files: ['a.html'] }] }]);
  // A link of the mockup drawn as a button in the code is the same action.
  assert.deepEqual(mockupValuesOf([{ element: 'button.gaia-button « Voir le journal »', property: 'hauteur' }], mockups).values,
    [{ property: 'hauteur', values: [{ value: '40px', files: ['c.html'] }] }]);
  assert.deepEqual(mockupValuesOf([{ element: 'input#email.gaia-input', property: 'hauteur' }], mockups).searched, []);
});

test('the page reads nothing outside its folder: its images are in images/, its fonts and script inside it', () => {
  const html = verificationPage(sample(), { fonts: [{ family: 'Geist', weight: '100 900', data: 'AAAA' }] });
  const addresses = [...html.matchAll(/(?:src|href)="([^"]*)"|url\(['"]?([^'")]*)/g)].map(([, attribute, url]) => attribute ?? url);

  assert.ok(addresses.length > 0);
  for (const address of addresses) {
    assert.ok(address.startsWith('#') || address.startsWith('data:') || /^images\/[^/]+$/.test(address), `adresse hors du dossier : ${address}`);
  }
  assert.deepEqual(imagesOf(sample()).sort(), [...captures.keys()].sort());
});

test('a verdict given on the page stays when it is closed and opened again, and is exported with its line', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'gaia verification-design-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  writeFileSync(join(folder, 'index.html'), verificationPage(sample()));
  const browser = await launchPreviewBrowser();
  t.after(() => browser.close());
  const context = await browser.newContext({ acceptDownloads: true });
  t.after(() => context.close());
  const page = await context.newPage();
  const address = pathToFileURL(join(folder, 'index.html')).href;
  await page.goto(address);

  const line = page.locator('.line[data-id="desaccord:button-primary:hauteur"]');
  await line.getByLabel('La fiche est en retard : la mettre à jour').check();
  await line.getByLabel('Note').fill('36 px sur ordinateur, décidé le 12.12');
  await page.close();

  const again = await context.newPage();
  await again.goto(address);
  const kept = again.locator('.line[data-id="desaccord:button-primary:hauteur"]');
  assert.equal(await kept.getByLabel('La fiche est en retard : la mettre à jour').isChecked(), true);
  assert.equal(await kept.getByLabel('Note').inputValue(), '36 px sur ordinateur, décidé le 12.12');
  assert.match(await again.locator('.decided').textContent(), /^1 ligne tranchée sur \d+$/);

  const [download] = await Promise.all([again.waitForEvent('download'), again.getByRole('button', { name: 'Exporter la liste de travail (Markdown)' }).click()]);
  const text = await (await download.createReadStream()).toArray().then((chunks) => Buffer.concat(chunks).toString('utf8'));
  assert.match(text, /## Désaccords entre une fiche et l’écran\n\n- \[ \] \*\*button-primary · hauteur\*\* : La fiche est en retard : la mettre à jour\. Note : 36 px sur ordinateur, décidé le 12\.12/);
});

// --- Compact mode: the same lines, in cards, each with what the design owner needs to decide at a glance. ---

test('the compact page holds every line to decide once, in cards: by entry, kind of element, rule of the code, or screen', () => {
  const model = sample();
  const html = compactPage(model);
  const toDecide = model.parts.flatMap(({ lines }) => lines.map(({ id }) => id));
  const onPage = [...html.matchAll(/<div class="line[^"]*" data-id="([^"]*)"/g)].map(([, id]) => id);

  assert.deepEqual(onPage.sort(), toDecide.sort());
  const titles = Object.fromEntries(model.parts.map((part) => [part.id, cardsOf(part).map(({ title, lines }) => `${title} (${lines.length})`)]));
  assert.deepEqual(titles.desaccords.sort(), ['button-primary (3)', 'button-primary-telephone (1)', 'exception « .ancien » · exception (1)', 'tooltip · non-affichee (1)']);
  // The two « Dismiss » are one line already; a field is another kind of element.
  assert.deepEqual(titles['sans-fiche'].sort(), ['button (1)', 'input.gaia-input (1)']);
  assert.deepEqual(titles.code.sort(), ['Règle « accent » (1)', 'Règle « couleur » (1)', 'Règle « exception » (1)']);
  assert.deepEqual(titles.telephone.sort(), ['chat privé (1)', 'connexion (1)', 'invitation (1)']);
});

// The choice of a line as the compact page draws it: its label, and the element drawn in it.
function optionsOf(html, id) {
  const line = html.split(`data-id="${id}"`)[1].split('class="more"')[0];
  return [...line.matchAll(/<label class="option[^"]*"[^>]*>([\s\S]*?)<\/label>/g)].map(([, inner]) => ({
    text: inner.replace(/<span class="pic"[\s\S]*?<\/span><\/span>/, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(),
    style: /style="([^"]*)"/.exec(inner)?.[1].replaceAll('&#58;', ':') ?? null,
  }));
}

test('a difference the eye barely sees is said so: a length off by a pixel or two, two colours almost alike', () => {
  const on = (rule, property, found, expected) => onScreen({ rule, component: 'button-primary', element: primary, selector: '.gaia-button-primary', property, found, expected });
  const html = compactPage(sample({ screen: [on('hauteur', 'hauteur', '38px', '36px'), on('rayon', 'rayon', '16px', 'controle 10px'),
    on('fond', 'fond', '#E5E8ED', 'bulle-utilisateur #DDE4EC'), on('texte', 'couleur du texte', '#5B6270', 'obsidienne #0F1115')] }));
  const said = (id) => /à peine visible/.test(html.split(`data-id="${id}"`)[1].split('class="choices"')[0]);

  assert.equal(said('desaccord:button-primary:hauteur'), true);
  assert.equal(said('desaccord:button-primary:fond'), true);
  assert.equal(said('desaccord:button-primary:rayon'), false);
  assert.equal(said('desaccord:button-primary:texte'), false);
});

test('each choice of a line shows what the screen will be after it: as today, or as the entry or the design token draws it', () => {
  const html = compactPage(sample());

  // Keep what the screen shows: today's 40 px. Follow the entry: its 36 px.
  const [keep, follow, variant] = optionsOf(html, 'desaccord:button-primary:hauteur');
  assert.match(keep.text, /^Garder 40px \(la fiche change\)/);
  assert.match(keep.style, /height: 40px/);
  assert.match(follow.text, /^Passer à 36px \(le code change\)/);
  assert.match(follow.style, /height: 36px/);
  assert.equal(variant.style, null);
  // A value of the code: kept as it is, or replaced by the closest value of DESIGN.md.
  const [enter, replace] = optionsOf(html, 'code:couleur:#5a6170');
  assert.match(enter.style, /background: #5a6170/);
  assert.match(enter.text, /^Garder #5a6170/);
  assert.match(replace.text, /^Remplacer par gris-texte #5B6270/);
  assert.match(replace.style, /background: #5B6270/);
});

test('the compact page reads nothing outside its folder: images, the detailed page and the recommendations next to it', () => {
  const html = compactPage(sample(), { fonts: [{ family: 'Geist', weight: '100 900', data: 'AAAA' }] });
  const addresses = [...html.matchAll(/(?:src|href)="([^"]*)"|url\(['"]?([^'")]*)/g)].map(([, attribute, url]) => attribute ?? url);

  assert.ok(addresses.includes(recommendationsFile));
  assert.ok(addresses.some((address) => /^index\.html#ligne-\d+$/.test(address)));
  for (const address of addresses) {
    assert.ok(address.startsWith('#') || address.startsWith('data:') || address === recommendationsFile || /^index\.html#ligne-\d+$/.test(address) || /^images\/[^/]+$/.test(address),
      `adresse hors du dossier : ${address}`);
  }
});

test('« D’accord » on a card gives each of its lines its recommendation; the detailed page shows the same verdicts', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'gaia verification-compacte-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const model = sample();
  writeFileSync(join(folder, 'index.html'), verificationPage(model));
  writeFileSync(join(folder, 'compact.html'), compactPage(model));
  writeFileSync(join(folder, recommendationsFile), `window.gaiaRecommandations = ${JSON.stringify({
    'desaccord:button-primary:hauteur': { verdict: 'fiche', raison: 'décidé le 12.12' },
    'desaccord:button-primary:fond': { verdict: 'variante', raison: 'apparence Jaune' },
  })};\n`);
  const browser = await launchPreviewBrowser();
  t.after(() => browser.close());
  const context = await browser.newContext({ acceptDownloads: true });
  t.after(() => context.close());
  const page = await context.newPage();
  await page.goto(pathToFileURL(join(folder, 'compact.html')).href);

  const card = page.locator('.card', { has: page.locator('h3', { hasText: /^button-primary$/ }) });
  await assert.doesNotReject(card.getByText('décidé le 12.12').waitFor());
  await card.getByRole('button', { name: 'D’accord' }).click();
  const radio = (id, name) => page.locator(`.line[data-id="${id}"]`).getByRole('radio', { name });
  assert.equal(await radio('desaccord:button-primary:hauteur', 'Garder 40px').isChecked(), true);
  assert.equal(await radio('desaccord:button-primary:fond', 'Variante').isChecked(), true);
  // A line without a recommendation stays to decide.
  assert.equal(await page.locator('.line[data-id="desaccord:button-primary:typographie"] input:checked').count(), 0);
  assert.match(await page.locator('.decided').textContent(), /^2 lignes tranchées sur \d+$/);

  const detailed = await context.newPage();
  await detailed.goto(pathToFileURL(join(folder, 'index.html')).href);
  assert.equal(await detailed.locator('.line[data-id="desaccord:button-primary:hauteur"]').getByLabel('La fiche est en retard : la mettre à jour').isChecked(), true);

  // The work list names the verdict in full, as the detailed page does.
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Exporter la liste de travail (Markdown)' }).click()]);
  const text = await (await download.createReadStream()).toArray().then((chunks) => Buffer.concat(chunks).toString('utf8'));
  assert.match(text, /\*\*button-primary · hauteur\*\* : La fiche est en retard : la mettre à jour/);
});
