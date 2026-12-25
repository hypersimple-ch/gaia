// The page inspection of the rendered design check, and the requests it answers in the browser, on small
// static pages loaded in Chromium with a minimal DESIGN.md: no backend, no Docker.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { stringify } from 'yaml';
import { answered, answerRequests, held, kept, streamed } from '../../scripts/check-design/answers.mjs';
import { apparenceFailure, apparences, consoleFailure, gaiaParDefaut, logoOrigin, logoResponse, shownApparence, shownLogo } from '../../scripts/check-design/apparences.mjs';
import { DesignError, loadDesign } from '../../scripts/check-design/design.mjs';
import { atRest, capturePage, inspectRenderedPage, screenCheck } from '../../scripts/check-design/page.mjs';
import { holdTimers } from '../../scripts/check-design/gestures.mjs';
import { capturesConfig, notReached, prepareCapturesDir, runPlan, runTasks } from '../../scripts/check-design/plan.mjs';
import { recordMotion } from '../../scripts/check-design/motion.mjs';
import { captureName } from '../../scripts/check-design/screen-meta.mjs';
import { launchPreviewBrowser } from '../../scripts/preview-browser.mjs';

const tokens = {
  name: 'Gaia — essai',
  colors: { obsidienne: '#0F1115', blanc: '#FFFFFF', nuit: '#263E6C', 'nuit-doux': '#E5E8ED' },
  typography: {
    headline: { fontFamily: 'Outfit, system-ui, sans-serif', fontSize: '1.625rem', fontWeight: 600, lineHeight: 1.15, letterSpacing: '-0.02em' },
    body: { fontFamily: 'Geist, system-ui, sans-serif', fontSize: '0.9375rem', fontWeight: 400, lineHeight: 1.55 },
  },
  rounded: { controle: '999px', cercle: '999px', surface: '26px', coin: '6px' },
};

let browser;
before(async () => { browser = await launchPreviewBrowser(); });
after(() => browser?.close());

// A disposable checkout holding only a DESIGN.md with the given header, written as YAML or as raw text.
function designRoot(t, header) {
  const root = mkdtempSync(join(tmpdir(), 'gaia check-design-screen-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const text = typeof header === 'string' ? header : `---\n${stringify({ ...tokens, ...header })}---\n\n# Gaia — essai\n`;
  writeFileSync(join(root, 'DESIGN.md'), text);
  return root;
}

// One run of the check over static pages, one after the other, given the component entries, the selectors
// and the exceptions of a minimal DESIGN.md (with other keys of its header, such as `colors` and `nuances`,
// if given): the findings of the pages, then those of the whole run. The pages are 1366 px wide unless
// `width` is given, and rendered under forced-colours and reduced-motion emulation with `forcedColours`, in the dark theme of
// the system with `colorScheme: 'dark'`. The findings of the rules that have tests of their own (contrast,
// distinction, errors, overflow, forced colours, pictograms, logo) are left out, unless `all` is set.
async function run(t, { components, selecteurs, exceptions, pages, apparence = gaiaParDefaut, all = false, width = 1366, forcedColours = false, colorScheme = 'light', ...header }) {
  const root = designRoot(t, { components, selecteurs, exceptions, ...header });
  const check = screenCheck(loadDesign(root));
  const found = [];
  for (const body of pages) {
    const page = await browser.newPage({ viewport: { width, height: 768 } });
    t.after(() => page.close());
    if (forcedColours) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce', colorScheme });
    // The logo of the apparence is served at its fictitious address, as the command serves it.
    await page.route(`${logoOrigin}/**`, (route) => route.fulfill(logoResponse(route.request().url(), [apparence])));
    await page.setContent(`<!doctype html><style>* { box-sizing: border-box; margin: 0; }</style>${body}`);
    found.push(...await check.inspect(page, apparence, { forcedColours }));
  }
  const { findings: coverage, planned } = check.finish();
  const findings = all ? found : found.filter((finding) => ![...legibilityRules, ...ringRules, ...screenRules, ...logoRules].includes(finding.rule));
  return { findings, coverage, planned, root };
}

// The findings for one static page.
const inspect = async (t, { body, ...design }) => (await run(t, { ...design, pages: [body] })).findings;

// One component entry, « piece », carried by the elements of class « piece ».
const piece = (t, entry, ...styles) => inspect(t, {
  components: { piece: entry },
  selecteurs: { piece: ['.piece'] },
  body: styles.map((style) => `<div class="piece" style="${style}">Texte</div>`).join(''),
});

// For one property of a component entry: a clear violation and a value just past the token are reported;
// a clear pass and a value exactly on the token, written another way, are silent.
function compares(property, { entry, rule, base = '', violation, pass, exact, past }) {
  test(`${property}: reports a violation and a value just past the token, and accepts the token however it is written`, async (t) => {
    for (const [label, style, expected] of [['violation', violation, [rule]], ['pass', pass, []], ['exact', exact, []], ['past', past, [rule]]]) {
      const findings = await piece(t, entry, `${base}; ${style}`);
      assert.deepEqual(findings.map((finding) => finding.rule), expected, `${label} (${style}) : ${JSON.stringify(findings)}`);
      for (const finding of findings) {
        assert.equal(finding.component, 'piece');
        assert.equal(finding.apparence, 'Gaia par défaut');
      }
    }
  });
}

compares('backgroundColor', {
  entry: { backgroundColor: '{colors.blanc}' }, rule: 'fond',
  violation: 'background: #D4574E', pass: 'background: #FFFFFF', exact: 'background: hsl(0 0% 100%)', past: 'background: #FEFFFF',
});

compares('textColor', {
  entry: { textColor: '{colors.obsidienne}' }, rule: 'texte',
  violation: 'color: #D4574E', pass: 'color: #0F1115', exact: 'color: rgb(15 17 21)', past: 'color: #0F1116',
});

compares('rounded', {
  entry: { rounded: '{rounded.surface}' }, rule: 'rayon', base: 'width: 300px; height: 200px; corner-shape: squircle',
  violation: 'border-radius: 4px', pass: 'border-radius: 26px', exact: 'border-radius: 1.625rem', past: 'border-radius: 27px',
});

// One radius for each corner, as CSS writes them: top left, top right, bottom right, bottom left (#257).
compares('rounded, corner by corner', {
  entry: { rounded: '{rounded.surface} {rounded.surface} {rounded.coin} {rounded.surface}' }, rule: 'rayon', base: 'width: 300px; height: 200px; corner-shape: squircle',
  violation: 'border-radius: 26px', pass: 'border-radius: 26px 26px 6px 26px', exact: 'border-radius: 1.625rem 1.625rem 0.375rem', past: 'border-radius: 26px 26px 7px 26px',
});

// The 999px token draws half the height of a control: any radius that draws the same is the token.
compares('rounded, on a control', {
  entry: { rounded: '{rounded.controle}' }, rule: 'rayon', base: 'width: 200px; height: 40px; corner-shape: squircle',
  violation: 'border-radius: 4px', pass: 'border-radius: 999px', exact: 'border-radius: 20px', past: 'border-radius: 19px',
});

const body = 'font: 400 15px/1.55 Geist, system-ui, sans-serif';
const headline = 'font: 600 26px/1.15 Outfit, system-ui, sans-serif; letter-spacing: -0.02em';

compares('typography, font family', {
  entry: { typography: '{typography.body}' }, rule: 'typographie', base: body,
  violation: 'font-family: Georgia, serif', pass: 'font-family: Geist, system-ui, sans-serif',
  exact: "font-family: 'geist', sans-serif", past: 'font-family: Geist Mono, Geist, sans-serif',
});

compares('typography, font size', {
  entry: { typography: '{typography.body}' }, rule: 'typographie', base: body,
  violation: 'font-size: 20px; line-height: 23.25px', pass: 'font-size: 15px',
  exact: 'font-size: 0.9375rem', past: 'font-size: 16px; line-height: 23.25px',
});

compares('typography, font weight', {
  entry: { typography: '{typography.body}' }, rule: 'typographie', base: body,
  violation: 'font-weight: 700', pass: 'font-weight: 400', exact: 'font-weight: normal', past: 'font-weight: 500',
});

compares('typography, line height', {
  entry: { typography: '{typography.body}' }, rule: 'typographie', base: body,
  violation: 'line-height: 1', pass: 'line-height: 1.55', exact: 'line-height: 23.25px', past: 'line-height: 24.25px',
});

compares('typography, letter spacing', {
  entry: { typography: '{typography.headline}' }, rule: 'typographie', base: headline,
  violation: 'letter-spacing: 0.1em', pass: 'letter-spacing: -0.02em', exact: 'letter-spacing: -0.52px', past: 'letter-spacing: 0.48px',
});

compares('height', {
  entry: { height: '44px' }, rule: 'hauteur',
  violation: 'height: 30px', pass: 'height: 44px', exact: 'padding: 0.75rem 0; height: 2.75rem', past: 'height: 45px',
});

compares('minHeight', {
  entry: { minHeight: '40px' }, rule: 'hauteur-min',
  violation: 'height: 40px', pass: 'min-height: 40px', exact: 'min-height: 2.5rem', past: 'min-height: 41px',
});

compares('size', {
  entry: { size: '32px' }, rule: 'dimensions',
  violation: 'width: 40px; height: 40px', pass: 'width: 32px; height: 32px',
  exact: 'width: 2rem; height: 2rem; padding: 4px', past: 'width: 32px; height: 33px',
});

compares('width', {
  entry: { width: '420px' }, rule: 'largeur',
  violation: 'width: 300px', pass: 'width: 420px', exact: 'width: 26.25rem; padding: 0 32px', past: 'width: 421px',
});

compares('padding', {
  entry: { padding: '32px 32px 28px' }, rule: 'marge-interne',
  violation: 'padding: 8px', pass: 'padding: 32px 32px 28px', exact: 'padding: 2rem 2rem 1.75rem 2rem', past: 'padding: 32px 32px 29px',
});

compares('borderColor', {
  entry: { borderColor: '{colors.obsidienne}' }, rule: 'contour', base: 'border: 1px solid #0F1115',
  violation: 'border-color: #D4574E', pass: 'border-color: #0F1115', exact: 'border-color: rgb(15 17 21)', past: 'border-color: #0F1116',
});

compares('borderWidth', {
  entry: { borderWidth: '1px' }, rule: 'contour-epaisseur', base: 'border: 0 solid #0F1115',
  violation: 'border-width: 3px', pass: 'border-width: 1px', exact: 'border-width: 0.0625rem', past: 'border-width: 2px',
});

test('borders: each side that paints has the colour of the entry, and each side the width it gives, one to four as CSS writes them', async (t) => {
  const findings = async (entry, style, apparence = gaiaParDefaut) => (await run(t, {
    components: { piece: entry }, selecteurs: { piece: ['.piece'] }, apparence,
    pages: [`<div class="piece" style="${style}">Texte</div>`],
  })).findings.filter((finding) => finding.component === 'piece').map(({ rule, found }) => `${rule} ${found}`);
  const obsidienne = { borderColor: '{colors.obsidienne}' };

  // One side of another colour, a translucent border, and no border at all.
  assert.deepEqual(await findings(obsidienne, 'border: 1px solid #0F1115; border-left-color: #D4574E'),
    ['contour #0F1115 #0F1115 #0F1115 #D4574E']);
  assert.deepEqual(await findings(obsidienne, 'border: 1px solid rgb(15 17 21 / 50%)'), ['contour rgba(15, 17, 21, 0.5)']);
  assert.deepEqual(await findings(obsidienne, 'border: none'), ['contour aucun contour']);
  // Only the sides that paint are compared; a finding says which side paints what.
  assert.deepEqual(await findings(obsidienne, 'border-bottom: 1px solid #0F1115'), []);
  assert.deepEqual(await findings(obsidienne, 'border-bottom: 1px solid #D4574E'), ['contour aucun aucun #D4574E aucun']);
  // A border on one side, written as four widths, top, right, bottom, left.
  assert.deepEqual(await findings({ borderWidth: '0 1px 0 0' }, 'border-right: 1px solid #0F1115'), []);
  assert.deepEqual(await findings({ borderWidth: '1px' }, 'border-right: 1px solid #0F1115'), ['contour-epaisseur 0px 1px 0px 0px']);
  // A side without a style draws no border, whatever its width.
  assert.deepEqual(await findings({ borderWidth: '1px' }, 'border-width: 1px; border-style: none'), ['contour-epaisseur 0px']);
  assert.deepEqual(await findings({ borderWidth: '0' }, 'border: none'), []);
  // nuit is the couleur primaire of the espace displayed.
  const rouge = apparences.find((apparence) => apparence.nom === 'Rouge');
  assert.deepEqual(await findings({ borderColor: '{colors.nuit}' }, 'border: 1px solid #D0453B', rouge), []);
  assert.deepEqual(await findings({ borderColor: '{colors.nuit}' }, 'border: 1px solid #263E6C', rouge), ['contour #263E6C']);
});

// The five apparences: the colour the screens paint for their couleur primaire (the couleur primaire corrigée)
// and the pale shade the apparence module derives from the couleur primaire for nuit-doux, as it derived them
// once, written here by hand. Only Gris is corrected: a grey, it is painted at the lightness of #404040.
const shades = {
  'Gaia par défaut': { nuit: '#263E6C', 'nuit-doux': '#E5E8ED', next: '#263E6D' },
  Jaune: { nuit: '#F2C94C', 'nuit-doux': '#F2EDE0', next: '#F2C94D' },
  'Presque noir': { nuit: '#111111', 'nuit-doux': '#E9E9E9', next: '#111112' },
  Rouge: { nuit: '#D0453B', 'nuit-doux': '#F2E1E0', next: '#D0453C' },
  Gris: { primaire: '#8A8A8A', nuit: '#404040', 'nuit-doux': '#E9E9E9', next: '#404041' },
};

test('the five apparences are Gaia par défaut, Jaune, Presque noir, Rouge and Gris, with their couleurs primaires', () => {
  assert.deepEqual(apparences.map(({ nom, couleurPrimaire }) => [nom, couleurPrimaire]),
    Object.entries(shades).map(([nom, { primaire, nuit }]) => [nom, primaire ?? nuit]));
});

// Under each apparence, {colors.nuit} is its couleur primaire corrigée and {colors.nuit-doux} its pale shade;
// other palette colours stay literal.
for (const apparence of apparences) {
  const { nuit, 'nuit-doux': pale, next } = shades[apparence.nom];
  const gaia = apparence === gaiaParDefaut;

  test(`under ${apparence.nom}, nuit and nuit-doux in an entry are the espace's couleur primaire and its pale shade`, async (t) => {
    const cases = [
      [{ backgroundColor: '{colors.nuit}' }, `background: ${nuit}`, []],
      [{ backgroundColor: '{colors.nuit}' }, `background: ${next}`, ['fond']],
      [{ backgroundColor: '{colors.nuit}' }, 'background: #263E6C', gaia ? [] : ['fond']],
      [{ backgroundColor: '{colors.nuit}' }, 'background: #D4574E', ['fond']],
      [{ textColor: '{colors.nuit}' }, `color: ${nuit}`, []],
      [{ textColor: '{colors.nuit}' }, 'color: #263E6C', gaia ? [] : ['texte']],
      [{ backgroundColor: '{colors.nuit-doux}' }, `background: ${pale}`, []],
      [{ backgroundColor: '{colors.nuit-doux}' }, 'background: #E5E8ED', gaia ? [] : ['fond']],
      [{ backgroundColor: '{colors.blanc}' }, 'background: #FFFFFF', []],
      [{ backgroundColor: '{colors.blanc}' }, `background: ${nuit}`, ['fond']],
    ];
    for (const [entry, style, expected] of cases) {
      const findings = (await run(t, {
        components: { piece: entry }, selecteurs: { piece: ['.piece'] }, apparence,
        pages: [`<div class="piece" style="${style}; color: ${entry.textColor ? '' : '#0F1115'}">Texte</div>`],
      })).findings.filter((finding) => finding.component === 'piece');
      assert.deepEqual(findings.map((finding) => finding.rule), expected, `${JSON.stringify(entry)} (${style}) : ${JSON.stringify(findings)}`);
      for (const finding of findings) assert.equal(finding.apparence, apparence.nom);
    }
  });
}

// The nuances de marque: the palette colours DESIGN.md says follow the hue of the couleur primaire. Under
// Rouge, the shades the apparence module derived once for #DDE4EC and #757D89, written here by hand; under
// Presque noir, a colour without a hue, greys of the same lightness.
test('a palette colour DESIGN.md lists in nuances follows the hue of the couleur primaire, at its own lightness; the others stay literal', async (t) => {
  const byName = Object.fromEntries(apparences.map((apparence) => [apparence.nom, apparence]));
  const colors = { ...tokens.colors, 'bulle-utilisateur': '#DDE4EC', 'gris-champ': '#757D89', 'gris-filet': '#E2E7ED' };
  const bubble = { backgroundColor: '{colors.bulle-utilisateur}' };
  const field = { borderColor: '{colors.gris-champ}' };
  const listed = { colors, nuances: ['bulle-utilisateur', 'gris-champ'] };
  const cases = [
    ['Rouge', listed, bubble, 'background: #F4D5D6', []],
    ['Rouge', listed, bubble, 'background: #DDE4EC', ['fond']],
    ['Rouge', listed, bubble, 'background: #F4D5D7', ['fond']],
    ['Rouge', listed, field, 'border: 1px solid #946A6A', []],
    ['Rouge', listed, field, 'border: 1px solid #757D89', ['contour']],
    ['Presque noir', listed, bubble, 'background: #E5E5E5', []],
    ['Presque noir', listed, field, 'border: 1px solid #7F7F7F', []],
    ['Gaia par défaut', listed, bubble, 'background: #DDE4EC', []],
    ['Gaia par défaut', listed, field, 'border: 1px solid #757D89', []],
    // A palette colour that is not listed stays literal, whatever the apparence.
    ['Rouge', listed, { borderColor: '{colors.gris-filet}' }, 'border: 1px solid #E2E7ED', []],
    ['Rouge', { colors }, bubble, 'background: #DDE4EC', []],
    ['Rouge', { colors }, bubble, 'background: #F4D5D6', ['fond']],
    // nuit-doux is one, listed or not.
    ['Rouge', listed, { backgroundColor: '{colors.nuit-doux}' }, 'background: #F2E1E0', []],
    ['Rouge', { colors, nuances: ['nuit-doux', 'bulle-utilisateur'] }, { backgroundColor: '{colors.nuit-doux}' }, 'background: #F2E1E0', []],
  ];
  for (const [nom, design, entry, style, expected] of cases) {
    const findings = (await run(t, {
      ...design, components: { piece: entry }, selecteurs: { piece: ['.piece'] }, apparence: byName[nom],
      pages: [`<div class="piece" style="${style}; color: #0F1115">Texte</div>`],
    })).findings.filter((finding) => finding.component === 'piece');
    assert.deepEqual(findings.map((finding) => finding.rule), expected, `${nom}, ${JSON.stringify(design.nuances)}, ${JSON.stringify(entry)} (${style}) : ${JSON.stringify(findings)}`);
  }
  const { findings } = await run(t, {
    ...listed, components: { piece: field }, selecteurs: { piece: ['.piece'] }, apparence: byName.Rouge,
    pages: ['<div class="piece" style="border: 1px solid #757D89; color: #0F1115">Texte</div>'],
  });
  assert.deepEqual(findings.map(({ rule, found, expected }) => [rule, found, expected]),
    [['contour', '#757D89', 'nuance de la couleur primaire #946A6A (gris-champ)']]);
});

test('nuances that is not a list of palette colours stops the inspection', async (t) => {
  // nuit is the couleur primaire itself, not a shade drawn from it.
  for (const nuances of ['nuit-doux', ['absente'], [4], { 'nuit-doux': true }, ['nuit-doux', 'nuit']]) {
    await unreadable(t, { components: { piece: { height: '44px' } }, selecteurs: { piece: ['.piece'] }, nuances });
  }
});

test('a finding under another apparence names the couleur primaire it expects', async (t) => {
  const jaune = apparences.find((apparence) => apparence.nom === 'Jaune');
  const { findings } = await run(t, {
    components: { piece: { backgroundColor: '{colors.nuit}' } }, selecteurs: { piece: ['.piece'] }, apparence: jaune,
    pages: ['<div class="piece" style="background: #D4574E">Texte</div>'],
  });
  assert.deepEqual(findings.map(({ rule, found, apparence }) => [rule, found, apparence]), [['fond', '#D4574E', 'Jaune']]);
  assert.match(findings[0].expected, /#F2C94C/);
});

// The rule « apparence » over one static page with no component entry, under the given apparence: what stays
// nuit or nuit-doux, as « property element ».
const jaune = apparences.find((apparence) => apparence.nom === 'Jaune');
async function stayingNuit(t, body, { apparence = jaune, ...design } = {}) {
  const { findings } = await run(t, { components: {}, selecteurs: {}, ...design, apparence, pages: [body] });
  return findings.filter((finding) => finding.rule === 'apparence').map((finding) => `${finding.property} ${finding.element}`);
}

test('under another apparence, a colour exactly nuit or nuit-doux is reported with its element and property', async (t) => {
  assert.deepEqual(await stayingNuit(t, `
    <div style="background: #263E6C">Fond nuit</div>
    <p style="color: rgb(38 62 108)">Texte nuit</p>
    <div style="border: 2px solid #E5E8ED">Contour nuit doux</div>
    <div style="outline: 2px solid #263E6C">Contour extérieur</div>
    <p style="text-decoration: underline #263E6C">Souligné</p>
    <div style="box-shadow: 0 0 0 2px #263E6C">Ombre</div>
    <div style="background-image: linear-gradient(#FFFFFF, #263E6C)">Dégradé</div>
    <svg width="10" height="10"><rect class="forme" width="10" height="10" fill="#263E6C" stroke="#E5E8ED"/></svg>
    <span class="onglet">Onglet</span><style>.onglet::after { content: ""; display: block; height: 2px; background: #263E6C }</style>`), [
    'fond div « Fond nuit »',
    'texte p « Texte nuit »',
    'contour div « Contour nuit doux »',
    'contour extérieur div « Contour extérieur »',
    'soulignement p « Souligné »',
    'ombre div « Ombre »',
    'fond div « Dégradé »',
    'remplissage rect.forme',
    'trait rect.forme',
    'fond (::after) span.onglet « Onglet »',
  ]);
});

test('under another apparence, its own colours, a colour one step away and other colours are silent', async (t) => {
  assert.deepEqual(await stayingNuit(t, `
    <div style="background: #F2C94C; color: #0F1115">Couleur primaire</div>
    <div style="background: #F2EDE0">Teinte pâle</div>
    <div style="background: #263E6D">Un cran à côté</div>
    <p style="color: #263E6B">Un cran à côté</p>
    <div style="background: #D4574E; color: #FFFFFF">Rouge</div>`), []);
});

test('under Gaia par défaut, nuit and nuit-doux are silent', async (t) => {
  assert.deepEqual(await stayingNuit(t, `
    <div style="background: #263E6C; color: #FFFFFF">Fond nuit</div>
    <div style="background: #E5E8ED; color: #263E6C">Nuit doux</div>`, { apparence: gaiaParDefaut }), []);
});

test('a text in blanc on nuit is the text the theme of the espace sets on its couleur primaire: black on a pale one', async (t) => {
  const byName = Object.fromEntries(apparences.map((apparence) => [apparence.nom, apparence]));
  const onNuit = { backgroundColor: '{colors.nuit}', textColor: '{colors.blanc}' };
  const cases = [
    ['Gaia par défaut', onNuit, '#263E6C', '#FFFFFF', []],
    ['Gaia par défaut', onNuit, '#263E6C', '#000000', ['texte']],
    ['Presque noir', onNuit, '#111111', '#FFFFFF', []],
    ['Jaune', onNuit, '#F2C94C', '#000000', []],
    ['Jaune', onNuit, '#F2C94C', '#FFFFFF', ['texte']],
    ['Rouge', onNuit, '#D0453B', '#000000', []],
    // Gris is painted #404040: white reads on it.
    ['Gris', onNuit, '#404040', '#FFFFFF', []],
    ['Gris', onNuit, '#404040', '#000000', ['texte']],
    // Blanc on another background stays blanc, under any apparence.
    ['Jaune', { backgroundColor: '{colors.obsidienne}', textColor: '{colors.blanc}' }, '#0F1115', '#FFFFFF', []],
    ['Jaune', { backgroundColor: '{colors.obsidienne}', textColor: '{colors.blanc}' }, '#0F1115', '#000000', ['texte']],
  ];
  for (const [nom, entry, background, colour, expected] of cases) {
    const findings = (await run(t, {
      components: { piece: entry }, selecteurs: { piece: ['.piece'] }, apparence: byName[nom],
      pages: [`<div class="piece" style="background: ${background}; color: ${colour}">Texte</div>`],
    })).findings.filter((finding) => finding.component === 'piece');
    assert.deepEqual(findings.map((finding) => finding.rule), expected, `${nom}, ${JSON.stringify(entry)}, ${colour} : ${JSON.stringify(findings)}`);
  }
  const { findings } = await run(t, {
    components: { piece: onNuit }, selecteurs: { piece: ['.piece'] }, apparence: byName.Jaune,
    pages: ['<div class="piece" style="background: #F2C94C; color: #FFFFFF">Texte</div>'],
  });
  assert.match(findings.find((finding) => finding.component === 'piece').expected, /#000000/);
});

test('every other apparence reports nuit and nuit-doux', async (t) => {
  for (const apparence of apparences.filter((other) => other !== gaiaParDefaut)) {
    assert.deepEqual(await stayingNuit(t, '<div style="background: #263E6C">Nuit</div><div style="background: #E5E8ED">Nuit doux</div>', { apparence }),
      ['fond div « Nuit »', 'fond div « Nuit doux »'], apparence.nom);
  }
});

test('a translucent nuit, a hidden element, an invisible border, inherited text and an exempted element are silent', async (t) => {
  assert.deepEqual(await stayingNuit(t, `
    <div style="background: rgb(38 62 108 / 50%)">Nuit translucide</div>
    <div style="background: #263E6C80">Nuit translucide</div>
    <div style="background: #263E6C; display: none">Absent</div>
    <div style="background: #263E6C; visibility: hidden">Invisible</div>
    <div style="background: #263E6C; opacity: 0">Transparent</div>
    <div style="border: 0 solid #263E6C; outline: 0 none #263E6C">Sans contour</div>
    <section style="color: #263E6C"><p style="color: #0F1115">Texte d’une autre couleur</p></section>
    <button class="google" style="background: #263E6C">Se connecter avec Google</button>`,
  { exceptions: [{ selecteur: '.google', raison: 'Aspect imposé par Google.' }] }), []);
});

test('a text colour is reported once, on the element whose own text shows it', async (t) => {
  assert.deepEqual(await stayingNuit(t, '<section style="color: #263E6C"><div><p>Texte nuit</p></div></section>'), ['texte p « Texte nuit »']);
});

test('a finding of the rule names the apparence, the colour found and the couleur primaire', async (t) => {
  const { findings } = await run(t, { components: {}, selecteurs: {}, apparence: jaune, pages: ['<div style="background: #263E6C">Nuit</div>'] });
  assert.equal(findings.length, 1);
  const [{ message, ...finding }] = findings;
  assert.deepEqual(finding, { rule: 'apparence', element: 'div « Nuit »', property: 'fond', apparence: 'Jaune', found: 'nuit #263E6C', expected: 'couleur primaire de l’espace #F2C94C, ou une couleur hors de nuit et nuit-doux' });
  assert.match(message, /nuit #263E6C/);
  assert.match(message, /#F2C94C/);
});

test('a translucent colour is not its token', async (t) => {
  const findings = await piece(t, { backgroundColor: '{colors.blanc}' }, 'background: rgb(255 255 255 / 50%)', 'background: #FFFFFF');

  assert.deepEqual(findings.map((finding) => [finding.rule, finding.found]), [['fond', 'rgba(255, 255, 255, 0.5)']]);
});

// An element that paints no background of its own shows the surface it lies on: a composer box on a white
// page is white, whatever element paints the white.
test('an element without a background of its own shows what is behind it: silent on its token, reported on any other surface', async (t) => {
  const on = async (surface, own = 'background: transparent') => (await inspect(t, {
    components: { piece: { backgroundColor: '{colors.blanc}' } },
    selecteurs: { piece: ['.piece'] },
    body: `<div style="${surface}"><div><div class="piece" style="${own}">Texte</div></div></div>`,
  })).map((finding) => [finding.rule, finding.found]);

  // On the white canvas, on a white surface through a parent that paints nothing, and on a gradient of white.
  assert.deepEqual(await on(''), []);
  assert.deepEqual(await on('background: #FFFFFF'), []);
  assert.deepEqual(await on('background: linear-gradient(#FFFFFF, #FFFFFF 65%)'), []);
  // On another surface, named as it is seen: a colour, a translucent colour over the canvas, a gradient.
  assert.deepEqual(await on('background: #F1F4F8'), [['fond', 'transparent, sur #F1F4F8']]);
  assert.deepEqual(await on('background: rgb(0 0 0 / 20%)'), [['fond', 'transparent, sur #CCCCCC']]);
  assert.deepEqual(await on('background: linear-gradient(#EEF2F6, #FFFFFF)'), [['fond', 'transparent, sur #EEF2F6, #FFFFFF']]);
  // What an image shows cannot be told from the page: it is not the token.
  assert.deepEqual(await on('background: url(data:image/gif;base64,R0lGODlhAQABAAAAACw=)'), [['fond', 'transparent, sur une image ou trop de dégradés']]);
  // An element that paints its own background is compared by it, whatever lies behind.
  assert.deepEqual(await on('background: #F1F4F8', 'background: #FFFFFF'), []);
  assert.deepEqual(await on('background: #FFFFFF', 'background: #F1F4F8'), [['fond', '#F1F4F8']]);
});

// A state is reached with gestures: the pointer stays on the last action clicked, which then shows its
// hover fill, not the fill of its entry. The action marks itself as React Aria does: a moment after the
// pointer event, with a transition.
test('a page is brought to rest before it is inspected: the pointer leaves the action a state clicked, unless the state keeps it there', async (t) => {
  const check = screenCheck(loadDesign(designRoot(t, { components: { piece: { backgroundColor: '{colors.nuit}' } }, selecteurs: { piece: ['.piece'] } })));
  const clicked = async (options) => {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
    t.after(() => page.close());
    await page.setContent(`<!doctype html>
      <style>
        .piece { margin: 100px; background: #263E6C; transition: background-color 150ms ease; }
        .piece[data-hovered] { background: #314873; }
      </style>
      <button class="piece">Enregistrer</button>
      <script>
        const action = document.querySelector('.piece');
        action.addEventListener('pointerenter', () => setTimeout(() => action.setAttribute('data-hovered', 'true')));
        action.addEventListener('pointerleave', () => setTimeout(() => action.removeAttribute('data-hovered')));
      </script>`);
    await page.getByRole('button').click();
    await atRest(page, options);
    return (await check.inspect(page, gaiaParDefaut, options)).filter(({ rule }) => rule === 'fond')
      .map(({ found, message }) => `${message.startsWith('au survol : ') ? 'au survol ' : ''}${found}`);
  };

  // Away from the pointer, the action is inspected at rest; the pointer then goes over it, as over each control.
  assert.deepEqual(await clicked(), ['au survol #314873']);
  // Kept under the pointer, the action is inspected as it shows there, once its transition has ended, and the
  // pointer stays.
  assert.deepEqual(await clicked({ survol: true }), ['#314873']);
});

test('a finding names its component, selector, rule, value found and value DESIGN.md expects', async (t) => {
  const findings = await piece(t, { rounded: '{rounded.surface}', height: '44px' }, 'width: 300px; height: 44px; border-radius: 12px; corner-shape: squircle');

  assert.equal(findings.length, 1);
  const [{ message, element, box, ...finding }] = findings;
  assert.deepEqual(finding, { rule: 'rayon', property: 'rayon', component: 'piece', selector: '.piece', apparence: 'Gaia par défaut', found: '12px', expected: 'surface 26px' });
  assert.match(element, /^div\.piece/);
  assert.match(message, /12px/);
  assert.match(message, /surface 26px/);
});

test('a finding of a radius given corner by corner names each corner DESIGN.md expects, in the order of CSS', async (t) => {
  const findings = await piece(t, { rounded: '{rounded.surface} {rounded.surface} {rounded.coin}' }, 'width: 300px; height: 200px; border-radius: 26px; corner-shape: squircle');
  assert.deepEqual(findings.map(({ rule, found, expected }) => ({ rule, found, expected })),
    [{ rule: 'rayon', found: '26px', expected: 'surface 26px surface 26px coin 6px' }]);
});

// The page of verification of DESIGN.md (#247) shows each element where the screenshot shows it: its box,
// in pixels of the page, from the top left corner of the document, whatever the scroll.
test('a finding on an element gives its box in the page, scroll included', async (t) => {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  t.after(() => page.close());
  const check = screenCheck(loadDesign(designRoot(t, { components: { piece: { height: '44px' } }, selecteurs: { piece: ['.piece'] } })));
  await page.setContent(`<!doctype html><style>* { box-sizing: border-box; margin: 0; }</style>
    <div style="height: 2000px"></div>
    <div class="piece" style="margin-left: 40px; width: 300px; height: 30px">Texte</div>
    <button style="margin-left: 10px; width: 120px; height: 32px">Inconnu</button>`);
  await page.evaluate(() => window.scrollTo(0, 1500));
  const findings = await check.inspect(page, gaiaParDefaut);

  assert.deepEqual(findings.find(({ rule }) => rule === 'hauteur').box, { x: 40, y: 2000, width: 300, height: 30 });
  assert.deepEqual(findings.find(({ rule }) => rule === 'sans-fiche').box, { x: 10, y: 2030, width: 120, height: 32 });
});

test('every property an entry declares is compared, on every element its selectors match, once', async (t) => {
  const findings = await inspect(t, {
    components: {
      card: { backgroundColor: '{colors.blanc}', textColor: '{colors.obsidienne}', rounded: '{rounded.surface}', padding: '24px' },
      action: { backgroundColor: '{colors.nuit}', minHeight: '40px' },
    },
    selecteurs: { card: ['.card', 'section'], action: ['button[data-variant="primary"]'] },
    body: `
      <section class="card" style="background: #FFFFFF; color: #0F1115; border-radius: 26px; corner-shape: squircle; padding: 24px">
        <button data-variant="primary" style="background: #263E6C; min-height: 40px">Enregistrer</button>
        <button data-variant="primary" style="background: #315C49; min-height: 32px">Continuer</button>
        <button data-variant="secondary" style="background: #315C49">Annuler</button>
      </section>
      <section style="background: #F1F4F8; color: #5B6270; border-radius: 8px; corner-shape: squircle; padding: 12px">Autre</section>`,
  });

  const compared = findings.filter((finding) => finding.component);
  assert.deepEqual(compared.map(({ component, selector, rule }) => `${component} ${selector} ${rule}`).sort(), [
    'action button[data-variant="primary"] fond',
    'action button[data-variant="primary"] hauteur-min',
    'card section fond',
    'card section marge-interne',
    'card section rayon',
    'card section texte',
  ]);
  assert.ok(findings.filter((finding) => finding.component === 'action').every((finding) => finding.element.includes('Continuer')));
  // The secondary button is matched by no selector.
  assert.deepEqual(findings.filter((finding) => !finding.component).map(({ rule, element }) => `${rule} ${element}`), ['sans-fiche button « Annuler »']);
});

test('a hidden element is silent', async (t) => {
  const findings = await inspect(t, {
    components: { piece: { backgroundColor: '{colors.blanc}', height: '44px' } },
    selecteurs: { piece: ['.piece'] },
    body: `
      <div class="piece" style="background: #D4574E; height: 30px; display: none">Absent</div>
      <div class="piece" style="background: #D4574E; height: 30px; visibility: hidden">Invisible</div>
      <div class="piece" style="background: #D4574E; height: 30px; opacity: 0">Transparent</div>
      <div class="piece" style="background: #D4574E; height: 30px" hidden>Caché</div>
      <div style="display: none"><div class="piece" style="background: #D4574E; height: 30px">Dans un parent absent</div></div>
      <div class="piece" style="background: #D4574E; height: 0"></div>`,
  });

  assert.deepEqual(findings, []);
});

test('an entry marked prevue is silent, whatever the page shows', async (t) => {
  const findings = await inspect(t, {
    components: { 'button-destructive': { backgroundColor: '{colors.obsidienne}', height: '36px' } },
    selecteurs: { 'button-destructive': 'prevue' },
    body: '<button class="button-destructive" style="background: #D4574E; height: 20px">Retirer définitivement</button>',
  });

  // Nothing is compared; the button shown is only an interactive element no selector matches.
  assert.deepEqual(findings.map(({ rule, component }) => `${rule} ${component}`), ['sans-fiche undefined']);
});

// One component entry for every button of class « piece », whose text must be obsidienne.
const known = { components: { piece: { textColor: '{colors.obsidienne}' } }, selecteurs: { piece: ['.piece'] } };

test('an interactive element without an entry or an exception is reported with its role; other elements are silent', async (t) => {
  const findings = await inspect(t, {
    ...known,
    body: `
      <button class="piece" style="color: #0F1115">Connu</button>
      <button>Inconnu</button>
      <a href="/aide">Aide</a>
      <a>Ancre sans destination</a>
      <input type="email" aria-label="Adresse e-mail">
      <label><input type="checkbox"> Accepter</label>
      <select aria-label="Modèle"><option>Un</option></select>
      <div role="tab">Onglet</div>
      <div role="menuitem">Renommer</div>
      <div role="switch" aria-checked="false">Activer</div>
      <section><h2>Titre</h2><p>Un paragraphe sans fiche.</p><img alt="Logo" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></section>
      <button style="display: none">Caché</button>
      <button disabled>Désactivé</button>`,
  });

  assert.deepEqual(findings.map((finding) => `${finding.rule} ${finding.found}`).sort(), [
    'sans-fiche button', 'sans-fiche button', 'sans-fiche checkbox', 'sans-fiche combobox', 'sans-fiche link',
    'sans-fiche menuitem', 'sans-fiche switch', 'sans-fiche tab', 'sans-fiche textbox',
  ]);
  const named = findings.map((finding) => finding.element).join(' | ');
  for (const text of ['Inconnu', 'Aide', 'Désactivé', 'Onglet', 'Renommer', 'Activer']) assert.match(named, new RegExp(text));
  assert.doesNotMatch(named, /Connu »|Caché|Ancre|Titre|paragraphe/);
  assert.ok(findings.every((finding) => finding.apparence === 'Gaia par défaut' && finding.component === undefined));
});

test('a visually hidden control is described by the entry of what draws it inside its label', async (t) => {
  const tucked = 'position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0)';
  const drawn = (track, text) => `<label><span style="${tucked}"><input type="checkbox" role="switch"></span>`
    + `<span ${track} style="display: inline-block; width: 28px; height: 16px; background: #263E6C"></span> ${text}</label>`;
  const findings = await inspect(t, {
    components: { piste: { backgroundColor: '{colors.nuit}' } },
    selecteurs: { piste: ['.piste'] },
    body: `${drawn('class="piste"', 'Décrit')}${drawn('', 'Sans fiche')}
      <span class="piste" style="background: #263E6C">Ailleurs</span><input type="checkbox" role="switch" aria-label="Visible">`,
  });

  // The first is drawn by a described track. The second has no entry; the third is shown itself, and the
  // entry of a box beside it does not describe it.
  assert.deepEqual(findings.map(({ rule, found, element }) => `${rule} ${found} ${element}`).sort(),
    ['sans-fiche switch input', 'sans-fiche switch input « Visible »']);
});

test('a selector exception exempts the elements it matches from every rule, and only them', async (t) => {
  const { findings, coverage } = await run(t, {
    ...known,
    exceptions: [{ selecteur: '.google', raison: 'Aspect imposé par Google.' }],
    pages: [`
      <button class="piece google" style="color: #D4574E">Se connecter avec Google</button>
      <a class="google" href="/google">Google</a>
      <button class="piece" style="color: #D4574E">Continuer</button>
      <div class="google"><button>Dans une zone exemptée</button></div>`],
  });

  assert.deepEqual(findings.map(({ rule, element }) => `${rule} ${element}`).sort(), [
    'sans-fiche button « Dans une zone exemptée »',
    'texte button.piece « Continuer »',
  ]);
  assert.deepEqual(coverage, []);
});

test('a selector exception that names one rule silences only that rule, on the elements it matches', async (t) => {
  const { findings, coverage } = await run(t, {
    components: { piece: { textColor: '{colors.obsidienne}', height: '44px' } },
    selecteurs: { piece: ['.piece'] },
    exceptions: [
      { selecteur: '.a-part', regle: 'texte', raison: 'Couleur de texte admise.' },
      { selecteur: '.libre', regle: 'sans-fiche', raison: 'Sans fiche, admis.' },
      { selecteur: '.pale', regle: 'contraste-texte', raison: 'Texte pâle admis.' },
    ],
    all: true,
    pages: [`
      <button class="piece a-part" style="color: #263E6C; height: 30px">Exempté du texte</button>
      <button class="piece" style="color: #263E6C; height: 44px">Pas exempté</button>
      <button class="libre" style="color: #0F1115">Libre</button>
      <p class="pale" style="color: #DDDDDD">Pâle admis</p>
      <p style="color: #DDDDDD">Pâle signalé</p>`],
  });

  // The exempted button keeps its other rule; the text colour of the other button, a control without an
  // entry and a pale text that no exception names are still reported.
  const named = ['texte', 'hauteur', 'sans-fiche', 'contraste-texte'];
  assert.deepEqual(findings.filter(({ rule }) => named.includes(rule)).map(({ rule, element }) => `${rule} ${element}`).sort(), [
    'contraste-texte p « Pâle signalé »',
    'hauteur button.piece.a-part « Exempté du texte »',
    'texte button.piece « Pas exempté »',
  ]);
  assert.deepEqual(coverage, []);
});

test('an exception that names one rule leaves the other elements of that rule measured as the page first shows them', async (t) => {
  // As a menu that closes, or an option that loses the focus, once the focus moves: the option chosen loses
  // its clear mark, and the pale field gets a clear border. Measuring the focus moves it.
  const body = `
    <div role="option" aria-selected="true" class="choisi" style="padding: 8px; background: #263E6C; color: #FFFFFF">Tous les états</div>
    <input class="champ" aria-label="Recherche" style="height: 40px; border: 1px solid #F1F4F8">
    <a class="ligne" aria-current="page" href="#ici" style="display: block; padding: 8px; border: 1px solid #C3CCD7; background: #FFFFFF; color: #0F1115">Espaces</a>
    <input class="admis" aria-label="Admis" style="height: 40px; border: 1px solid #F1F4F8">
    <script>
      document.addEventListener('focusin', () => {
        document.querySelector('.choisi').style.background = '#F1F4F8';
        document.querySelector('.champ').style.borderColor = '#0F1115';
      });
    </script>`;
  const exceptions = [
    { selecteur: '.ligne', regle: 'contraste-selection', raison: 'Pastille en relief admise.' },
    { selecteur: '.admis', regle: 'contraste-controle', raison: 'Champ pâle admis.' },
  ];
  const rules = ['contraste-controle', 'contraste-selection'];

  // Without the exceptions, the pale field, the pale field to admit and the pale row in progress are reported.
  assert.deepEqual((await legibility(t, body, { rules })).sort(), [
    'contraste-controle input.admis « Admis »',
    'contraste-controle input.champ « Recherche »',
    'contraste-selection a.ligne « Espaces »',
  ]);
  // With them, only what they name is silent: the option chosen is not reported for the mark it lost when the
  // focus was measured, and the pale field still is.
  assert.deepEqual(await legibility(t, body, { rules, exceptions }), ['contraste-controle input.champ « Recherche »']);
});

test('an exception that names one rule does not read the page again a moment later', async (t) => {
  // As a pictogram button whose colour settles a moment after the page is read: the page changes once, on
  // the first task that follows its first reading. Every rule must see it as it was at that reading.
  const body = `
    <input class="champ" aria-label="Recherche" style="height: 40px; border: 1px solid #F1F4F8">
    <a class="ligne" aria-current="page" href="#ici" style="display: block; padding: 8px; border: 1px solid #F1F4F8; background: #FFFFFF; color: #0F1115">Espaces</a>
    <a class="admise" aria-current="page" href="#la" style="display: block; padding: 8px; border: 1px solid #F1F4F8; background: #FFFFFF; color: #0F1115">Avis</a>
    <script>
      let changed = false;
      new MutationObserver(() => {
        if (changed) return;
        changed = true;
        setTimeout(() => {
          document.querySelector('.champ').style.borderColor = '#0F1115';
          document.querySelector('.ligne').style.borderColor = '#0F1115';
        }, 0);
      }).observe(document.head, { childList: true });
    </script>`;
  const exceptions = [{ selecteur: '.admise', regle: 'contraste-selection', raison: 'Pastille en relief admise.' }];
  const rules = ['contraste-controle', 'contraste-selection'];

  // The pale field and the pale row in progress, both as the page first shows them.
  assert.deepEqual((await legibility(t, body, { rules, exceptions })).sort(), [
    'contraste-controle input.champ « Recherche »',
    'contraste-selection a.ligne « Espaces »',
  ]);
});

test('an exception naming one rule that matches nothing is reported; an unknown rule, or a rule with fichier, stops the inspection', async (t) => {
  const { coverage } = await run(t, {
    ...known,
    exceptions: [{ selecteur: '.jamais', regle: 'texte', raison: 'Sur aucune page.' }],
    pages: ['<p class="piece" style="color: #0F1115">Texte</p>'],
  });
  assert.deepEqual(coverage.map(({ rule, selector }) => [rule, selector]), [['exception', '.jamais']]);

  for (const exception of [
    { selecteur: '.piece', regle: 'couleur-du-texte', raison: 'Règle inconnue.' },
    { selecteur: '.piece', regle: 'non-affichee', raison: 'Pas une règle d’un écran.' },
    { selecteur: '.piece', regle: ['texte', 'fond'], raison: 'Plusieurs règles.' },
    { fichier: 'apps/web/app/page.tsx', valeurs: ['#fff'], regle: 'texte', raison: 'Avec fichier.' },
  ]) {
    await unreadable(t, { ...known, exceptions: [exception] });
  }
});

test('at 390 px, an entry <name>-telephone replaces <name> on the elements of its selectors; at 1366 px, <name> applies', async (t) => {
  const design = { components: { carte: { width: '420px' }, 'carte-telephone': { width: '358px' } }, selecteurs: { carte: ['.carte'] } };
  const found = async (width, size) => (await run(t, { ...design, width, pages: [`<div class="carte" style="width: ${size}">Carte</div>`] }))
    .findings.map(({ rule, component, found: value }) => `${rule} ${component} ${value}`);

  assert.deepEqual(await found(390, '358px'), []);
  assert.deepEqual(await found(390, '420px'), ['largeur carte-telephone 420px']);
  assert.deepEqual(await found(1366, '420px'), []);
  assert.deepEqual(await found(1366, '358px'), ['largeur carte 358px']);
});

test('a state variant has selectors of its own, and its own -telephone variant', async (t) => {
  const design = {
    components: {
      'button-primary': { backgroundColor: '{colors.nuit}' },
      'button-primary-disabled': { backgroundColor: '{colors.nuit-doux}' },
      'button-primary-disabled-telephone': { backgroundColor: '{colors.blanc}' },
    },
    selecteurs: { 'button-primary': ['.primaire:not(:disabled)'], 'button-primary-disabled': ['.primaire:disabled'] },
  };
  const found = async (width, disabled) => (await run(t, {
    ...design, width,
    pages: [`<button class="primaire" style="background: #263E6C; color: #FFFFFF">Envoyer</button>
      <button class="primaire" disabled style="background: ${disabled}; color: #0F1115">Envoyer</button>`],
  })).findings.map(({ rule, component, found: value }) => `${rule} ${component} ${value}`);

  assert.deepEqual(await found(1366, '#E5E8ED'), []);
  assert.deepEqual(await found(1366, '#263E6C'), ['fond button-primary-disabled #263E6C']);
  assert.deepEqual(await found(390, '#FFFFFF'), []);
  assert.deepEqual(await found(390, '#E5E8ED'), ['fond button-primary-disabled-telephone #E5E8ED']);
});

test('a -telephone entry that no page shows at 390 px is reported on its DESIGN.md line; one of a prevue entry is prevue', async (t) => {
  const { coverage, planned, root } = await run(t, {
    components: {
      carte: { width: '420px' }, 'carte-telephone': { width: '358px' },
      future: { width: '10px' }, 'future-telephone': { width: '10px' },
    },
    selecteurs: { carte: ['.carte'], future: 'prevue' },
    pages: ['<div class="carte" style="width: 420px">Carte</div>'],
  });

  const lines = readFileSync(join(root, 'DESIGN.md'), 'utf8').split('\n');
  assert.deepEqual(coverage.map(({ rule, component, line }) => [rule, component, lines[line - 1].trim()]),
    [['non-affichee', 'carte-telephone', 'carte-telephone:']]);
  assert.deepEqual(planned, ['future', 'future-telephone']);
});

test('a -telephone entry in selecteurs, or without the entry it varies, stops the inspection', async (t) => {
  await unreadable(t, { components: { carte: { width: '1px' }, 'carte-telephone': { width: '1px' } }, selecteurs: { carte: ['.carte'], 'carte-telephone': ['.carte'] } });
  await unreadable(t, { components: { 'carte-telephone': { width: '1px' } }, selecteurs: {} });
});

test('over a run, an entry and a selector exception shown on no page are reported on their DESIGN.md line; prevue entries are listed', async (t) => {
  const { findings, coverage, planned, root } = await run(t, {
    components: {
      premiere: { textColor: '{colors.obsidienne}' },
      seconde: { textColor: '{colors.obsidienne}' },
      absente: { textColor: '{colors.obsidienne}' },
      cachee: { textColor: '{colors.obsidienne}' },
      future: { textColor: '{colors.obsidienne}' },
    },
    selecteurs: { premiere: ['.premiere'], seconde: ['.seconde'], absente: ['.absente'], cachee: ['.cachee'], future: 'prevue' },
    exceptions: [
      { selecteur: '.plus-tard', raison: 'Sur la seconde page.' },
      { selecteur: '.jamais', raison: 'Sur aucune page.' },
      { selecteur: '.invisible', raison: 'Caché.' },
    ],
    pages: [
      '<p class="premiere" style="color: #0F1115">Première</p><p class="cachee" style="display: none">Cachée</p><p class="invisible" hidden>Caché</p>',
      '<p class="seconde" style="color: #0F1115">Seconde</p><p class="plus-tard">Plus tard</p>',
    ],
  });

  assert.deepEqual(findings, []);
  // Each is reported on the DESIGN.md line that names it.
  const lines = readFileSync(join(root, 'DESIGN.md'), 'utf8').split('\n');
  assert.deepEqual(coverage.map(({ rule, component, file, line }) => [rule, component, file, lines[line - 1].trim()]), [
    ['non-affichee', 'absente', 'DESIGN.md', 'absente:'],
    ['non-affichee', 'cachee', 'DESIGN.md', 'cachee:'],
    ['exception', undefined, 'DESIGN.md', '- selecteur: .jamais'],
    ['exception', undefined, 'DESIGN.md', '- selecteur: .invisible'],
  ]);
  // An exception is told by its selector, whatever its line: the ratchet knows it by it.
  assert.deepEqual(coverage.map(({ selector }) => selector), [undefined, undefined, '.jamais', '.invisible']);
  assert.deepEqual(planned, ['future']);
});

test('a malformed exception and an exception selector Chromium cannot read stop the inspection', async (t) => {
  for (const exceptions of [
    [{ selecteur: '.google' }],
    [{ selecteur: '.google', fichier: 'apps/web/app/page.tsx', raison: 'Les deux.' }],
    [{ raison: 'Ni l’un ni l’autre.' }],
    [{ selecteur: '', raison: 'Vide.' }],
    [{ selecteur: '.google', valeurs: ['#fff'], raison: 'Valeurs.' }],
    [{ fichier: 'apps/web/app/page.tsx', raison: 'Sans valeurs.' }],
    [{ selecteur: '.google[', raison: 'Illisible.' }],
  ]) {
    await unreadable(t, { ...known, exceptions });
  }
});

const unreadable = (t, header) => assert.rejects(async () => {
  const check = screenCheck(loadDesign(designRoot(t, header)));
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.setContent('<div class="piece">Texte</div>');
  return check.inspect(page, gaiaParDefaut);
}, DesignError);

test('an unreadable DESIGN.md header stops the inspection', async (t) => {
  await unreadable(t, '# Gaia — essai\n\nSans en-tête.\n');
  await unreadable(t, '---\ncolors: [\n---\n');
});

test('a selecteurs key naming an unknown component entry stops the inspection', async (t) => {
  await unreadable(t, { components: { piece: { height: '44px' } }, selecteurs: { piece: ['.piece'], pice: ['.piece'] } });
});

test('a selecteurs value that is neither a list of selectors nor prevue stops the inspection', async (t) => {
  for (const value of ['.piece', 'prévue', [], [''], [4], { classe: '.piece' }, null]) {
    await unreadable(t, { components: { piece: { height: '44px' } }, selecteurs: { piece: value } });
  }
  await unreadable(t, { components: { piece: { height: '44px' } }, selecteurs: ['.piece'] });
});

test('a component entry without selecteurs, a selector Chromium cannot read and a broken token reference stop the inspection', async (t) => {
  await unreadable(t, { components: { piece: { height: '44px' }, autre: { height: '44px' } }, selecteurs: { piece: ['.piece'] } });
  await unreadable(t, { components: { piece: { height: '44px' } }, selecteurs: { piece: ['.piece['] } });
  await unreadable(t, { components: { piece: { rounded: '{rounded.absent}' } }, selecteurs: { piece: ['.piece'] } });
  await unreadable(t, { components: { piece: { rounded: '{rounded.surface} {rounded.absent}' } }, selecteurs: { piece: ['.piece'] } });
  await unreadable(t, { components: { piece: { rounded: '{rounded.surface} {rounded.surface} {rounded.surface} {rounded.surface} {rounded.surface}' } }, selecteurs: { piece: ['.piece'] } });
});

test('a border colour or width DESIGN.md cannot read stops the inspection', async (t) => {
  for (const entry of [{ borderColor: '{colors.absente}' }, { borderColor: 'rouge' }, { borderWidth: 'fin' }, { borderWidth: '1px 1px 1px 1px 1px' }]) {
    await unreadable(t, { components: { piece: entry }, selecteurs: { piece: ['.piece'] } });
  }
});

test('the browser holds or answers the requests a state names, lets the others through, and says which were not made', async (t) => {
  const page = await browser.newPage();
  t.after(() => page.close());
  // A fictitious espace: its page, and an interface that answers « espace ».
  await page.route('https://espace.invalid/**', (route) => (new URL(route.request().url()).pathname === '/'
    ? route.fulfill({ contentType: 'text/html', body: '<!doctype html><p>Page</p>' })
    : route.fulfill({ json: { from: 'espace' } })));
  const answers = await answerRequests(page, {
    'GET /api/held': held,
    'POST /api/answered': answered(201, (espace) => ({ from: espace.name })),
    'GET /api/never': held,
  }, { name: 'préparé' });
  await page.goto('https://espace.invalid/');

  const results = await page.evaluate(async () => {
    const held = fetch('/api/held').then(() => 'answered', () => 'failed');
    const outcome = await Promise.race([held, new Promise((resolve) => { setTimeout(() => resolve('waiting'), 500); })]);
    const answered = await fetch('/api/answered?x=1', { method: 'POST' });
    const through = await fetch('/api/answered', { method: 'GET' });
    return { outcome, answered: [answered.status, await answered.json()], through: await through.json() };
  });
  assert.deepEqual(results, { outcome: 'waiting', answered: [201, { from: 'préparé' }], through: { from: 'espace' } });
  assert.deepEqual(await answers.notMade({ timeout: 200 }), ['GET /api/never']);
});

test('an answer made by a function reads the request it answers: its method, its address and the JSON or the form it sends', async (t) => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.route('https://espace.invalid/**', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><p>Page</p>' }));
  await answerRequests(page, {
    'POST /api/echo': answered(202, (espace, { method, url, body }) => ({ from: espace.name, method, query: url.searchParams.get('x'), body })),
    'GET /api/echo': answered(200, (espace, { body }) => ({ body })),
  }, { name: 'préparé' });
  await page.goto('https://espace.invalid/');
  const results = await page.evaluate(async () => Promise.all([
    fetch('/api/echo?x=1', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: 'Bonjour' }) }),
    fetch('/api/echo'),
    fetch('/api/echo', { method: 'POST', body: new URLSearchParams({ csrf: 'jeton', connectionId: 'c2' }) }),
  ].map(async (response) => { const answer = await response; return [answer.status, await answer.json()]; })));
  // A form sent is read field by field.
  assert.deepEqual(results, [
    [202, { from: 'préparé', method: 'POST', query: '1', body: { message: 'Bonjour' } }],
    [200, { body: null }],
    [202, { from: 'préparé', method: 'POST', query: null, body: { csrf: 'jeton', connectionId: 'c2' } }],
  ]);
});

test('a * in the path of a request named stands for any one segment; a request named in full is answered first', async (t) => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.route('https://espace.invalid/**', (route) => (new URL(route.request().url()).pathname === '/'
    ? route.fulfill({ contentType: 'text/html', body: '<!doctype html><p>Page</p>' })
    : route.fulfill({ json: ['serveur'] })));
  await answerRequests(page, {
    'GET /api/threads/*/events': answered(200, (espace, { params }) => params),
    'POST /api/threads/*/variants/*': answered(200, (espace, { params }) => params),
    'GET /api/threads/fixe/events': answered(200, ['nommée']),
  }, {});
  await page.goto('https://espace.invalid/');
  const results = await page.evaluate(() => Promise.all(['/api/threads/abc/events', '/api/threads/fixe/events', '/api/threads/abc',
    '/api/threads/a/b/events', '/api/threads//events'].map(async (path) => (await fetch(path)).json())));
  // What each * stands for is given to the answer, in order.
  assert.deepEqual(results, [['abc'], ['nommée'], ['serveur'], ['serveur'], ['serveur']]);
  assert.deepEqual(await page.evaluate(async () => (await fetch('/api/threads/abc/variants/v2', { method: 'POST' })).json()), ['abc', 'v2']);
});

test('a request answered with a text is answered as text, as a server answers an unexpected error', async (t) => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.route('https://espace.invalid/**', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><p>Page</p>' }));
  await answerRequests(page, { 'GET /api/broken': answered(500, 'Internal Server Error') }, {});
  await page.goto('https://espace.invalid/');
  const result = await page.evaluate(async () => {
    const response = await fetch('/api/broken');
    return [response.status, response.headers.get('content-type'), await response.text()];
  });
  assert.deepEqual(result, [500, 'text/plain; charset=UTF-8', 'Internal Server Error']);
});

test('the requests a state names are awaited a while: a page may ask once it already shows the state', async (t) => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.route('https://espace.invalid/**', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><p>Page</p>' }));
  const answers = await answerRequests(page, { 'GET /api/late': held, 'GET /api/never': held }, {});
  await page.goto('https://espace.invalid/');
  // As React fetches in an effect, after the skeleton it shows is painted.
  await page.evaluate(() => { setTimeout(() => { fetch('/api/late'); }, 300); });
  assert.deepEqual(await answers.notMade({ timeout: 1500 }), ['GET /api/never']);
});

test('a request named with its query is answered for that query only; named without, for any query', async (t) => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.route('https://espace.invalid/**', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><p>Page</p>' }));
  const answers = await answerRequests(page, {
    'GET /api/list?q=budget': answered(200, ['recherche']),
    'GET /api/list': answered(200, ['liste']),
  }, {});
  await page.goto('https://espace.invalid/');
  const results = await page.evaluate(() => Promise.all(['/api/list?q=budget', '/api/list?q=autre', '/api/list']
    .map(async (path) => (await fetch(path)).json())));
  assert.deepEqual(results, [['recherche'], ['liste'], ['liste']]);
  assert.deepEqual(await answers.notMade({ timeout: 200 }), []);
});

test('a form submitted natively and kept stays on its page, as it shows itself once submitted, without navigating', async (t) => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.route('https://espace.invalid/**', (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html>
    <form method="post" action="/api/reprise" onsubmit="this.querySelector('button').textContent = 'Reprise en cours…'">
      <button>Reprendre</button></form>` }));
  const answers = await answerRequests(page, { 'POST /api/reprise': kept }, {});
  await page.goto('https://espace.invalid/');
  await page.getByRole('button', { name: 'Reprendre' }).click();
  await page.getByRole('button', { name: 'Reprise en cours…' }).waitFor();
  assert.deepEqual(await answers.notMade({ timeout: 200 }), []);
  // The page is the one submitted, still reachable, and can be captured.
  await page.waitForTimeout(300);
  assert.equal(page.url(), 'https://espace.invalid/');
  assert.equal(await page.getByRole('button', { name: 'Reprise en cours…' }).count(), 1);
  assert.ok((await page.screenshot()).length > 0);
});

test('a request named with a query parameter alone is answered whatever its value, and only when the query has it', async (t) => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.route('https://espace.invalid/**', (route) => (new URL(route.request().url()).pathname === '/'
    ? route.fulfill({ contentType: 'text/html', body: '<!doctype html><p>Page</p>' })
    : route.fulfill({ json: ['serveur'] })));
  // As Next.js refreshes a page: the same address, with a parameter whose value changes.
  const answers = await answerRequests(page, { 'GET /api/page?_rsc': answered(200, ['actualisée']) }, {});
  await page.goto('https://espace.invalid/');
  const results = await page.evaluate(() => Promise.all(['/api/page?_rsc=1a2b', '/api/page?vue=tous&_rsc=3c4d', '/api/page', '/api/page?vue=tous']
    .map(async (path) => (await fetch(path)).json())));
  assert.deepEqual(results, [['actualisée'], ['actualisée'], ['serveur'], ['serveur']]);
  assert.deepEqual(await answers.notMade({ timeout: 200 }), []);
});

test('an event stream is answered with its events and stays open, as a server that has not finished', async (t) => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.route('https://espace.invalid/**', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><p>Page</p>' }));
  const answers = await answerRequests(page, {
    'GET /api/events': streamed((espace) => [['snapshot', { status: 'running', from: espace.name }]]),
    'GET /api/never': streamed([]),
  }, { name: 'préparé' });
  await page.goto('https://espace.invalid/');
  const seen = await page.evaluate(() => new Promise((resolve) => {
    const source = new EventSource('/api/events');
    const seen = { events: [], errors: 0, opened: 0 };
    source.onopen = () => { seen.opened += 1; };
    source.onerror = () => { seen.errors += 1; };
    source.addEventListener('snapshot', (event) => seen.events.push(JSON.parse(event.data)));
    setTimeout(() => resolve({ ...seen, state: source.readyState }), 800);
  }));
  assert.deepEqual(seen, { events: [{ status: 'running', from: 'préparé' }], errors: 0, opened: 1, state: EventSourceOpen });
  assert.deepEqual(await answers.notMade({ timeout: 200 }), ['GET /api/never']);
});
const EventSourceOpen = 1;

test('an event stream made when it opens gives its events at their own pace, and stops being read once closed', async (t) => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.route('https://espace.invalid/**', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><p>Page</p>' }));
  const opened = [];
  const stopped = [];
  await answerRequests(page, {
    'GET /api/threads/*/events': streamed((espace, { url, signal }) => {
      const id = url.pathname.split('/')[3];
      opened.push(id);
      return (async function* events() {
        try {
          yield ['snapshot', { id, from: espace.name }];
          await delay(400, undefined, { signal });
          yield ['delta', { id, text: 'suite' }];
          await delay(5000, undefined, { signal });
          yield ['delta', { id, text: 'jamais lue' }];
        } finally { stopped.push(id); }
      })();
    }),
  }, { name: 'préparé' });
  await page.goto('https://espace.invalid/');
  const seen = await page.evaluate(() => new Promise((resolve) => {
    const seen = { early: [], late: [] };
    const sources = ['un', 'deux'].map((id) => {
      const source = new EventSource(`/api/threads/${id}/events`);
      for (const type of ['snapshot', 'delta']) source.addEventListener(type, (event) => seen.late.push([type, JSON.parse(event.data)]));
      return source;
    });
    setTimeout(() => { seen.early = [...seen.late]; }, 200);
    setTimeout(() => { sources.forEach((source) => source.close()); resolve(seen); }, 1000);
  }));
  const sorted = (events) => events.toSorted((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  assert.deepEqual(sorted(seen.early), sorted([['snapshot', { id: 'un', from: 'préparé' }], ['snapshot', { id: 'deux', from: 'préparé' }]]));
  assert.deepEqual(sorted(seen.late), sorted([...seen.early, ['delta', { id: 'un', text: 'suite' }], ['delta', { id: 'deux', text: 'suite' }]]));
  assert.deepEqual(opened.toSorted(), ['deux', 'un']);
  // Closed in the page, the stream is no longer read: its last event never comes.
  await new Promise((resolve) => { setTimeout(resolve, 300); });
  assert.deepEqual(stopped.toSorted(), ['deux', 'un']);
});

test('a stream closed between two events, or left by a page that reloads, stops being read at once', async (t) => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.route('https://espace.invalid/**', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><p>Page</p>' }));
  const stopped = [];
  await answerRequests(page, {
    // Its events come at once, with no pause the closing could abort: the stream waits at its next event.
    'GET /api/threads/*/events': streamed((espace, { url }) => (async function* events() {
      try {
        for (let n = 1; ; n += 1) yield ['delta', { n }];
      } finally { stopped.push(url.pathname.split('/')[3]); }
    })()),
  }, {});
  await page.goto('https://espace.invalid/');
  await page.evaluate(() => new Promise((resolve) => {
    const source = new EventSource('/api/threads/ferme/events');
    source.addEventListener('delta', () => { source.close(); resolve(); });
  }));
  await page.evaluate(() => new Promise((resolve) => {
    const source = new EventSource('/api/threads/recharge/events');
    source.addEventListener('delta', () => resolve(), { once: true });
  }));
  await page.reload();
  // The page of the new document opens its own stream: those of the old one are no longer read.
  await page.evaluate(() => new Promise((resolve) => {
    new EventSource('/api/threads/nouvelle/events').addEventListener('delta', () => resolve(), { once: true });
  }));
  await new Promise((resolve) => { setTimeout(resolve, 200); });
  assert.deepEqual(stopped.toSorted(), ['ferme', 'recharge']);
});

test('once its timers are held, a page never fires those of a second or more it starts, but still fires shorter ones', async (t) => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.setContent('<!doctype html><p>Page</p>');
  await page.evaluate(() => { window.fired = []; setTimeout(() => window.fired.push('avant'), 1000); });
  await holdTimers(page);
  await page.evaluate(() => {
    setTimeout(() => window.fired.push('court'), 50);
    // As the tick of a copy leaves the chat.
    clearTimeout(setTimeout(() => window.fired.push('long'), 2000));
    setTimeout(() => window.fired.push('long'), 1000);
  });
  await new Promise((resolve) => { setTimeout(resolve, 2500); });
  assert.deepEqual(await page.evaluate(() => window.fired), ['court', 'avant']);
});

test('a state not reached says what its gesture looked for and the list of screens to update, on one line', async (t) => {
  const page = await browser.newPage();
  t.after(() => page.close());
  page.setDefaultTimeout(200);
  await page.setContent('<!doctype html><h1>Connexion</h1><button>Continuer</button><button>Continuer</button>');
  const render = { ecran: 'connexion', etat: 'erreur sous un champ', variante: 'adresse' };
  const failure = async (gesture, screensFile = 'scripts/check-design/screens.mjs') => {
    const error = await gesture().then(() => assert.fail('le geste a réussi'), (thrown) => thrown);
    return notReached(render, error, screensFile).message;
  };
  const start = 'l’état « erreur sous un champ, adresse » n’a pas été atteint : ';
  const end = ' ; si l’écran a changé, mettre à jour cet état dans scripts/check-design/screens.mjs.';

  assert.equal(await failure(() => page.getByText('Saisissez une adresse e-mail valide.').waitFor()),
    `${start}locator.waitFor: Timeout 200ms exceeded ; texte cherché : getByText('Saisissez une adresse e-mail valide.')${end}`);
  assert.equal(await failure(() => page.getByRole('region', { name: 'Budgets', exact: true }).getByRole('button', { name: 'Modifier' }).click()),
    `${start}locator.click: Timeout 200ms exceeded ; texte cherché : getByRole('region', { name: 'Budgets', exact: true }).getByRole('button', { name: 'Modifier' })${end}`);
  // Two elements where one was expected: Playwright names the text in its first line.
  assert.match(await failure(() => page.getByRole('button', { name: 'Continuer' }).click()),
    /^l’état « erreur sous un champ, adresse » n’a pas été atteint : locator\.click: Error: strict mode violation: .* ; texte cherché : getByRole\('button', \{ name: 'Continuer' \}\) ; si l’écran a changé, mettre à jour cet état dans scripts\/check-design\/screens\.mjs\.$/);
  // An error of the check itself, which has no text to look for.
  assert.equal(await failure(async () => { throw Error('la page n’a pas fait la requête GET /api/admin/users.'); }, 'scripts/check-design/console-screens.mjs'),
    `${start}la page n’a pas fait la requête GET /api/admin/users ; si l’écran a changé, mettre à jour cet état dans scripts/check-design/console-screens.mjs.`);
});

// A screen as GaiaScreen draws it (packages/ui/src/surfaces.tsx): the theme passes the couleur primaire to the
// page as the accent property, and the bar shows the logo, if any, and the company name.
const brandedScreen = ({ name, logo, accent, withName }) => `<!doctype html><main class="gaia-screen" style="--gaia-accent: ${accent}">
  <header class="gaia-brand"${withName ? ' data-with-name' : ''}>${logo ? `<img src="${logo}" alt="">` : ''}<span class="gaia-brand-name">${name}</span></header></main>`;

test('a screen that does not show the apparence of its pass fails, saying what it shows in its place', async (t) => {
  // A page on which the logos are served as the command serves them, or, with `failing`, all fail: a logo
  // the browser has loaded once stays loaded on its page.
  const pageOf = async ({ failing = false } = {}) => {
    const page = await browser.newPage();
    t.after(() => page.close());
    await page.route(`${logoOrigin}/**`, (route) => route.fulfill(logoResponse(route.request().url(), failing ? [] : apparences)));
    return page;
  };
  const [served, failing] = [await pageOf(), await pageOf({ failing: true })];
  const shown = async (screen, page = served) => {
    await page.setContent(brandedScreen(screen));
    return shownApparence(page);
  };
  const [gaia, presqueNoir, gris] = ['Gaia par défaut', 'Presque noir', 'Gris'].map((nom) => apparences.find((apparence) => apparence.nom === nom));
  // A screen shows the couleur primaire corrigée of its espace: for Gris, #404040.
  const as = (apparence) => ({ name: apparence.entreprise, logo: shownLogo(apparence)?.url, accent: shades[apparence.nom].nuit, withName: apparence.nomSousLogo });

  // Each apparence shown as it is, the failing logo of Gris included, passes.
  for (const apparence of apparences) assert.equal(apparenceFailure(await shown(as(apparence)), apparence), null, apparence.nom);
  // A logo that fails may be taken out of the page, so that it leaves no room (#252); one that loads may not.
  assert.equal(apparenceFailure(await shown({ ...as(gris), logo: null }), gris), null);
  // A screen that paints a grey couleur primaire as the entreprise wrote it has not corrected it.
  assert.equal(apparenceFailure(await shown({ ...as(gris), accent: '#8A8A8A' }), gris),
    'l’écran n’affiche pas l’apparence « Gris » : couleur primaire « #8A8A8A », attendu « #404040 », la couleur corrigée de « #8A8A8A ».');
  assert.equal(apparenceFailure(await shown(as(gaia)), jaune),
    'l’écran n’affiche pas l’apparence « Jaune » : nom « Gaia », attendu « Boulangerie du Soleil », logo « absent », attendu « https://logos.invalid/banniere-large.svg », couleur primaire « #263E6C », attendu « #F2C94C ».');
  assert.equal(apparenceFailure(await shown({ ...as(gaia), logo: shownLogo(presqueNoir).url }), gaia),
    'l’écran n’affiche pas l’apparence « Gaia par défaut » : logo « https://logos.invalid/carre.svg », attendu aucun.');
  assert.equal(apparenceFailure(await shown({ ...as(gris), logo: shownLogo(presqueNoir).url }), gris),
    'l’écran n’affiche pas l’apparence « Gris » : logo « https://logos.invalid/carre.svg », attendu « https://logos.invalid/introuvable.png ».');
  // The logo of Presque noir is too clear: its screens show its logo for a light background in its place (#353).
  assert.deepEqual([presqueNoir.logo.name, shownLogo(presqueNoir).name], ['pastel.svg', 'carre.svg']);
  assert.equal(apparenceFailure(await shown({ ...as(presqueNoir), logo: presqueNoir.logo.url }), presqueNoir),
    'l’écran n’affiche pas l’apparence « Presque noir » : logo « https://logos.invalid/pastel.svg », attendu « https://logos.invalid/carre.svg ».');
  // The logo of Jaune, too clear without one, is its own, which the application sets on its plate.
  assert.equal(shownLogo(jaune), jaune.logo);
  assert.equal(apparenceFailure(await shown(as(jaune), failing), jaune), 'l’écran n’affiche pas l’apparence « Jaune » : logo non chargé, attendu chargé.');
  // The name of Presque noir shows under its logo (#235); the logo of Jaune shows alone.
  assert.equal(apparenceFailure(await shown({ ...as(presqueNoir), withName: false }), presqueNoir),
    'l’écran n’affiche pas l’apparence « Presque noir » : nom absent sous le logo.');
  assert.equal(apparenceFailure(await shown({ ...as(jaune), withName: true }), jaune),
    'l’écran n’affiche pas l’apparence « Jaune » : nom sous le logo, attendu le logo seul.');
  assert.equal(apparenceFailure(await shown({ ...as(jaune), name: 'Gaia', accent: '' }, failing), jaune),
    'l’écran n’affiche pas l’apparence « Jaune » : nom « Gaia », attendu « Boulangerie du Soleil », logo non chargé, attendu chargé, couleur primaire « absente », attendu « #F2C94C ».');

  // The console fournisseur shows Gaia's theme, whatever the pass.
  assert.equal(consoleFailure(await shown(as(gaia))), null);
  assert.equal(consoleFailure(await shown(as(jaune))), 'l’écran n’affiche pas le thème de Gaia : couleur primaire « #F2C94C », attendu « #263E6C ».');
});

// The rules of contrast and distinction, tested on their own; the tests above leave them out.
const legibilityRules = ['contraste-texte', 'contraste-controle', 'contraste-selection', 'contraste-focus',
  'distinction-destructive', 'distinction-desactive'];

// The findings of the rules of contrast and distinction for one static page, as « rule element »; only those
// of `rules`, if given.
async function legibility(t, body, { apparence = gaiaParDefaut, rules = legibilityRules, ...design } = {}) {
  const { findings } = await run(t, { components: {}, selecteurs: {}, ...design, apparence, pages: [body], all: true });
  return findings.filter((finding) => rules.includes(finding.rule)).map((finding) => `${finding.rule} ${finding.element}`);
}

// Colours one step on either side of each threshold, on white or obsidienne: at the threshold or just past it.
// #158484 on white is 4.501:1, #168484 4.499:1; #23A5A5 on white 3.001:1, #00A6A6 2.998:1; #013A3A against
// obsidienne 1.5006:1, #003A3A 1.4994:1.
const steps = {
  texte: { violation: '#D4574E', pass: '#0F1115', exact: '#158484', past: '#168484' },
  marque: { violation: '#F2C94C', pass: '#263E6C', exact: '#23A5A5', past: '#00A6A6' },
  distinction: { violation: '#111111', pass: '#263E6C', exact: '#013A3A', past: '#003A3A' },
};

// Four cases of one rule: a clear violation and a value just past the threshold are reported; a clear pass
// and a value exactly at the threshold are silent. Only that rule is looked at.
async function fourCases(t, rule, page, colours, design = {}) {
  for (const [label, expected] of [['violation', [rule]], ['pass', []], ['exact', []], ['past', [rule]]]) {
    const found = (await legibility(t, page(colours[label]), design)).map((finding) => finding.split(' ')[0])
      .filter((found) => found === rule);
    assert.deepEqual(found, expected, `${label} (${colours[label]})`);
  }
}

test('contraste-texte: a text below 4.5:1 against its background is reported, one at 4.5:1 is silent', async (t) => {
  await fourCases(t, 'contraste-texte', (colour) => `<p style="color: ${colour}">Texte</p>`, steps.texte);
});

test('contraste-texte: the background is the nearest painted ancestor, with alpha and opacity composited', async (t) => {
  assert.deepEqual(await legibility(t, `
    <section style="background: #0F1115"><div><p style="color: #FFFFFF">Blanc sur obsidienne</p></div></section>
    <section style="background: #0F1115"><div><p style="color: #5B6270">Gris sur obsidienne</p></div></section>
    <div style="background: #FFFFFF"><p style="color: rgb(15 17 21 / 60%)">Obsidienne à 60 %</p></div>
    <div style="background: #FFFFFF"><p style="color: rgb(15 17 21 / 50%)">Obsidienne à 50 %</p></div>
    <section style="background: #0F1115"><div style="background: rgb(255 255 255 / 90%)"><p style="color: #5B6270">Voile blanc</p></div></section>
    <section style="background: #0F1115"><div style="background: rgb(255 255 255 / 20%)"><p style="color: #5B6270">Voile léger</p></div></section>
    <div style="opacity: 0.4"><p style="color: #0F1115">Groupe estompé</p></div>
    <div style="background: linear-gradient(#FFFFFF, #0F1115)"><p style="color: #5B6270">Sur un dégradé</p></div>
    <div style="background: url(data:image/gif;base64,R0lGODlhAQABAAAAACw=) #0F1115"><p style="color: #5B6270">Sur une image</p></div>`), [
    'contraste-texte p « Gris sur obsidienne »',
    'contraste-texte p « Obsidienne à 50 % »',
    'contraste-texte p « Voile léger »',
    'contraste-texte p « Groupe estompé »',
    'contraste-texte p « Sur un dégradé »',
  ]);
});

test('contraste-texte: a field\'s value and placeholder are texts', async (t) => {
  assert.deepEqual(await legibility(t, `
    <input aria-label="Valeur" value="Valeur pâle" style="color: #C3CCD7; border: 1px solid #0F1115">
    <input aria-label="Indication" placeholder="Indication pâle" class="pale" style="border: 1px solid #0F1115">
    <input aria-label="Lisible" placeholder="Indication lisible" style="border: 1px solid #0F1115">
    <style>.pale::placeholder { color: #C3CCD7 }</style>`), [
    'contraste-texte input « Valeur »',
    'contraste-texte input.pale « Indication »',
  ]);
});

test('contraste-texte: a hidden text, a disabled control, an exempted element and what lies under a modal dialog are silent', async (t) => {
  assert.deepEqual(await legibility(t, `
    <p style="color: #E2E7ED; display: none">Absent</p>
    <p style="color: #E2E7ED; visibility: hidden">Invisible</p>
    <p style="color: #E2E7ED; opacity: 0">Transparent</p>
    <span style="position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0)">Pour les lecteurs d’écran</span>
    <button disabled style="color: #E2E7ED; background: #FFFFFF; border: 1px solid #0F1115">Désactivé</button>
    <button aria-disabled="true" style="color: #E2E7ED; background: #FFFFFF; border: 1px solid #0F1115"><span>Indisponible</span></button>
    <fieldset disabled style="border: 0"><label style="color: #E2E7ED">Champ désactivé</label></fieldset>
    <button class="google" style="color: #E2E7ED; background: #FFFFFF"><span>Google</span></button>
    <div aria-hidden="true"><p style="color: #E2E7ED">Sous la fenêtre</p></div>`,
  { rules: ['contraste-texte'], exceptions: [{ selecteur: '.google', raison: 'Aspect imposé par Google.' }] }), []);
});

test('contraste-texte: a finding names the two colours, the ratio found and the ratio expected', async (t) => {
  const { findings } = await run(t, { components: {}, selecteurs: {}, all: true, pages: ['<p style="color: #168484">Texte</p>'] });
  assert.deepEqual(findings.map(({ message, ...finding }) => finding), [{
    rule: 'contraste-texte', element: 'p « Texte »', apparence: 'Gaia par défaut', found: '#168484 sur #FFFFFF (4,49:1)', expected: '4,5:1',
  }]);
  assert.match(findings[0].message, /#168484 sur #FFFFFF \(4,49:1\).*4,5:1/);
});

// The colour the screens paint for the couleur primaire of an apparence: the couleur primaire corrigée.
const painted = (apparence) => shades[apparence.nom].nuit;
// A screen as GaiaScreen draws it (packages/ui/src/surfaces.tsx): its theme passes the couleur primaire it
// paints down to all it shows, as the accent property.
const themed = (primary, body) => `<main class="gaia-screen" style="--gaia-accent: ${primary}">${body}</main>`;

// The contrast of each couleur primaire, as the screens paint it, against white, as computed once: Gaia par
// défaut 10.56:1, Jaune 1.59:1, Presque noir 18.88:1, Rouge 4.57:1, Gris (#404040) 10.37:1; against
// obsidienne: Gaia par défaut 1.79:1, Presque noir 1.00:1, Gris 1.82:1, the others above 4:1.
const below = {
  texte: ['Jaune'],
  marque: ['Jaune'],
  destructive: ['Presque noir'],
};

test('contraste-texte: under each apparence, a text in the couleur primaire on white is reported below 4.5:1', async (t) => {
  for (const apparence of apparences) {
    const found = await legibility(t, `<p style="color: ${painted(apparence)}">Couleur primaire</p>`, { apparence });
    assert.deepEqual(found, below.texte.includes(apparence.nom) ? ['contraste-texte p « Couleur primaire »'] : [], apparence.nom);
  }
});

// A control drawn with the given style, its label in obsidienne or white, whichever reads.
const control = (style, text = 'Action') => `<button style="border: 0; color: #0F1115; ${style}">${text}</button>`;
// A button that shows an icon only, named by its aria-label, drawn with the given style: only what draws its
// boundary shows that it is a control.
const iconControl = (style, name = 'Action', attributes = '') => `<button aria-label="${name}" ${attributes} style="border: 0; color: #0F1115; ${style}">`
  + '<svg width="16" height="16" aria-hidden="true"><rect width="16" height="16" fill="currentColor"/></svg></button>';
// A checkbox drawn as Gaia's: a visually hidden field, and a box drawn by the given border.
const box = (border, text) => `<label><span style="position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0)"><input type="checkbox"></span>`
  + `<span class="case" style="display: inline-block; width: 18px; height: 18px; border: 1px solid ${border}"></span> ${text}</label>`;

test('contraste-controle: a control told only by its boundary, whose fill or border stays below 3:1 against the surface, is reported', async (t) => {
  await fourCases(t, 'contraste-controle', (colour) => iconControl(`background: ${colour}`), steps.marque);
  await fourCases(t, 'contraste-controle', (colour) => iconControl(`background: #FFFFFF; border: 1px solid ${colour}`), steps.marque);
});

test('contraste-controle: a boundary below 3:1 is reported where it is the only cue of the control, not on a button or a link that shows a text; a drop-down list shows its value, not its name', async (t) => {
  assert.deepEqual(await legibility(t, `
    ${iconControl('background: #FFFFFF; border: 1px solid #C3CCD7', 'Icône au contour pâle')}
    ${control('background: #FFFFFF; border: 1px solid #C3CCD7', 'Texte au contour pâle')}
    ${iconControl('background: #F1F4F8', 'Icône au fond pâle')}
    ${control('background: #F1F4F8', 'Texte au fond pâle')}
    <a href="/aide" style="display: inline-block; padding: 4px; border: 1px solid #C3CCD7; color: #0F1115">Lien au contour pâle</a>
    <input aria-label="Champ au contour pâle" value="Valeur" style="border: 1px solid #C3CCD7; background: #FFFFFF; color: #0F1115">
    ${box('#C3CCD7', 'Case au contour pâle')}
    <button aria-haspopup="listbox" style="border: 1px solid #C3CCD7; background: #FFFFFF; color: #0F1115">Liste au contour pâle</button>
    <button aria-haspopup="listbox" style="border: 1px solid #8A92A0; background: #FFFFFF; color: #0F1115">Liste au contour lisible</button>`, { rules: ['contraste-controle'] }), [
    'contraste-controle button « Icône au contour pâle »',
    'contraste-controle button « Icône au fond pâle »',
    'contraste-controle button « Liste au contour pâle »',
    'contraste-controle input « Champ au contour pâle »',
    'contraste-controle label « Case au contour pâle »',
  ]);
});

test('contraste-controle: the clearer of fill, border and ring counts; a control that paints none is told by what it shows, even with a shadow', async (t) => {
  assert.deepEqual(await legibility(t, `
    ${iconControl('background: #FFFFFF; border: 1px solid #8A92A0', 'Contour lisible')}
    ${iconControl('background: #263E6C; color: #FFFFFF; border: 1px solid #E2E7ED', 'Fond lisible')}
    ${iconControl('background: #F1F4F8', 'Fond pâle')}
    ${iconControl('background: #FFFFFF; border: 1px solid #C3CCD7', 'Contour pâle')}
    ${iconControl('background: transparent', 'Sans fond')}
    <section style="background: #0F1115; padding: 8px">${iconControl('background: #263E6C; color: #FFFFFF', 'Sur obsidienne')}</section>
    <section style="background: #0F1115; padding: 8px">${iconControl('background: #FFFFFF', 'Blanc sur obsidienne')}</section>
    ${iconControl('background: #FFFFFF; box-shadow: 0 0 0 1px #8A92A0', 'Anneau lisible')}
    ${iconControl('background: #FFFFFF; box-shadow: 0 4px 12px #0F1115', 'Ombre portée')}`, { rules: ['contraste-controle'] }), [
    'contraste-controle button « Fond pâle »',
    'contraste-controle button « Contour pâle »',
    'contraste-controle button « Sur obsidienne »',
  ]);
});

test('contraste-controle: a visually hidden control is drawn by its label', async (t) => {
  assert.deepEqual(await legibility(t, box('#8A92A0', 'Lisible') + box('#C3CCD7', 'Pâle'), { rules: ['contraste-controle'] }),
    ['contraste-controle label « Pâle »']);
});

test('contraste-controle: a hidden, disabled, exempted or selected control is silent', async (t) => {
  assert.deepEqual(await legibility(t, `
    ${iconControl('background: #F1F4F8; display: none', 'Absent')}
    ${iconControl('background: #F1F4F8; visibility: hidden', 'Invisible')}
    ${iconControl('background: #F1F4F8', 'Désactivé', 'disabled')}
    ${iconControl('background: #F1F4F8', 'Indisponible', 'aria-disabled="true"')}
    ${iconControl('background: #F1F4F8', 'Google', 'class="google"')}
    ${iconControl('background: #F2C94C', 'Activé', 'aria-pressed="true"')}`,
  { rules: ['contraste-controle'], exceptions: [{ selecteur: '.google', raison: 'Aspect imposé par Google.' }] }), []);
});

test('contraste-controle, contraste-focus: a read-only field the keyboard reaches is a control; one out of its reach is not', async (t) => {
  const readOnly = (name, attributes = '') => `<input aria-label="${name}" value="ada@example.test" readonly ${attributes} style="border: 0; background: #F1F4F8; color: #0F1115">`;
  assert.deepEqual(await legibility(t, `<style>input:focus { outline: none }</style>
    ${readOnly('Lecture seule au clavier')}
    ${readOnly('Lecture seule hors du clavier', 'tabindex="-1"')}`, { rules: ['contraste-controle', 'contraste-focus'] }), [
    'contraste-controle input « Lecture seule au clavier »',
    'contraste-focus input « Lecture seule au clavier »',
  ]);
});

// Colours one step on either side of 1.3:1 on white, the least the couleur primaire of a screen shows:
// #FFE222 is 1.30002:1, #FFE223 1.29992:1. #FFF3B0 is 1.12:1 and Jaune, #F2C94C, 1.58:1.
const primarySteps = { violation: '#FFF3B0', pass: '#F2C94C', exact: '#FFE222', past: '#FFE223' };

test('contraste-controle: a boundary in the couleur primaire of its screen reaches 1.3:1 on white, in place of 3:1 against the surface', async (t) => {
  await fourCases(t, 'contraste-controle', (colour) => themed(colour, iconControl(`background: ${colour}`)), primarySteps);
  await fourCases(t, 'contraste-controle', (colour) => themed(colour, iconControl(`background: #FFFFFF; border: 1px solid ${colour}`)), primarySteps);
});

test('contraste-controle: under each apparence, a control filled with the couleur primaire its screen paints is silent; with that colour on a screen that paints another, it is reported below 3:1', async (t) => {
  for (const apparence of apparences) {
    const button = iconControl(`background: ${painted(apparence)}`);
    assert.deepEqual(await legibility(t, themed(painted(apparence), button), { apparence, rules: ['contraste-controle'] }), [], apparence.nom);
    for (const page of [button, themed('#0F1115', button)]) {
      assert.deepEqual(await legibility(t, page, { apparence, rules: ['contraste-controle'] }),
        below.marque.includes(apparence.nom) ? ['contraste-controle button « Action »'] : [], apparence.nom);
    }
  }
});

// A navigation whose selected tab is underlined in the given colour, by its own border or, as Gaia's tab
// navigation does, by a line the navigation draws under it.
const underlinedTab = (colour) => `<nav><a href="/apparence" aria-current="page" style="border-bottom: 2px solid ${colour}">Apparence</a> <a href="/catalogue">Catalogue</a></nav>`;
const slidingTab = (colour) => `<style>.onglets { position: relative } .onglets::after { content: ""; position: absolute; left: 0; width: 80px; bottom: 0; border-bottom: 2px solid ${colour} }</style>
  <nav class="onglets"><a href="/apparence" aria-current="page">Apparence</a> <a href="/catalogue">Catalogue</a></nav>`;
// A checkbox drawn as Gaia's: a visually hidden field, and a box filled with the given colour, checked by a
// mark in the colour of its text.
const checkedBox = (colour, attributes = 'data-selected') => `<label ${attributes}>
  <span style="position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0)"><input type="checkbox" checked></span>
  <span style="display: inline-grid; width: 18px; height: 18px; border: 1px solid ${colour}; background: ${colour}; color: #000000"><svg viewBox="0 0 14 14" width="14" height="14"><path d="M2 7l3 3 7-7" fill="none" stroke="currentColor" stroke-width="2"/></svg></span>
  Accepter</label>`;

test('contraste-selection: a selection indicator below 3:1 against what is behind it is reported', async (t) => {
  await fourCases(t, 'contraste-selection', underlinedTab, steps.marque);
  await fourCases(t, 'contraste-selection', slidingTab, steps.marque);
  await fourCases(t, 'contraste-selection', checkedBox, steps.marque);
});

test('contraste-selection: an indicator in the couleur primaire of its screen reaches 1.3:1 on white, in place of 3:1 against what is behind it', async (t) => {
  for (const indicator of [underlinedTab, slidingTab, checkedBox]) {
    await fourCases(t, 'contraste-selection', (colour) => themed(colour, indicator(colour)), primarySteps);
  }
});

test('contraste-selection: under Jaune, a selection indicator in the couleur primaire (about 1.6:1 on white) is silent; in a pale colour that is not the couleur primaire, it is reported', async (t) => {
  const indicators = (colour) => `${slidingTab(colour)}${checkedBox(colour)}`;
  assert.deepEqual(await legibility(t, themed('#F2C94C', indicators('#F2C94C')), { apparence: jaune, rules: ['contraste-selection'] }), []);
  // One step away from the couleur primaire, or on a screen that passes no couleur primaire: 3:1 holds.
  for (const page of [themed('#F2C94C', indicators('#F2C94D')), indicators('#F2C94C')]) {
    assert.deepEqual(await legibility(t, page, { apparence: jaune, rules: ['contraste-selection'] }), [
      'contraste-selection a « Apparence »',
      'contraste-selection label « Accepter »',
    ]);
  }
});

test('contraste-selection: under each apparence, a tab underlined in the couleur primaire its screen paints is silent; with that colour on a screen that paints another, it is reported below 3:1', async (t) => {
  for (const apparence of apparences) {
    const tab = underlinedTab(painted(apparence));
    assert.deepEqual(await legibility(t, themed(painted(apparence), tab), { apparence }), [], apparence.nom);
    for (const page of [tab, themed('#0F1115', tab)]) {
      assert.deepEqual(await legibility(t, page, { apparence }),
        below.marque.includes(apparence.nom) ? ['contraste-selection a « Apparence »'] : [], apparence.nom);
    }
  }
});

test('contraste-selection: the couleur primaire is the one in force where the indicator is drawn, seen on white as it is painted', async (t) => {
  const tab = (name, colour, style = '') => `<nav><a href="/${name}" aria-current="page" style="border-bottom: 2px solid ${colour}; ${style}">${name}</a></nav>`;
  assert.deepEqual(await legibility(t, themed('#263E6C', `
    <div style="--gaia-accent: #F2C94C">${tab('Aperçu d’un espace', '#F2C94C')}</div>
    ${tab('Hors de l’aperçu', '#F2C94C')}
    <div style="background: #EEF2F6">${tab('Sur une teinte pâle', '#263E6C')}</div>
    <div style="--gaia-accent: #F2C94C; background: #EEF2F6">${tab('Jaune sur une teinte pâle', '#F2C94C')}</div>
    <div style="--gaia-accent: #F2C94C; opacity: 0.5">${tab('Jaune estompé', '#F2C94C')}</div>
    <div style="--gaia-accent: #F2C94C">${tab('Jaune translucide', 'rgb(242 201 76 / 50%)')}</div>
    <div style="--gaia-accent: #F2C94C">${tab('Deux marques', '#F2C94C', 'outline: 1px solid #F1F4F8')}</div>
    <div style="--gaia-accent: #FFF3B0">${tab('Pâle avec un contour net', '#FFF3B0', 'outline: 1px solid #8A92A0')}</div>`),
  { rules: ['contraste-selection'] }), [
    'contraste-selection a « Hors de l’aperçu »',
    // Jaune at half opacity on white is 1.26:1.
    'contraste-selection a « Jaune estompé »',
    'contraste-selection a « Jaune translucide »',
  ]);
});

test('contraste-selection, contraste-controle: a finding on the couleur primaire names the colour on white, the ratio found and 1.3:1', async (t) => {
  const { findings } = await run(t, { components: {}, selecteurs: {}, all: true,
    pages: [themed('#FFE223', `${underlinedTab('#FFE223')}${iconControl('background: #FFE223')}`)] });
  const found = findings.filter(({ rule }) => ['contraste-selection', 'contraste-controle'].includes(rule));
  assert.deepEqual(found.map(({ message, ...finding }) => finding), [
    { rule: 'contraste-controle', element: 'button « Action »', apparence: 'Gaia par défaut', found: 'fond #FFE223 sur #FFFFFF (1,29:1)', expected: '1,3:1 sur blanc' },
    { rule: 'contraste-selection', element: 'a « Apparence »', apparence: 'Gaia par défaut', found: 'contour #FFE223 sur #FFFFFF (1,29:1)', expected: '1,3:1 sur blanc' },
  ]);
  assert.match(found[0].message, /contour du contrôle, à la couleur primaire : fond #FFE223 sur #FFFFFF \(1,29:1\), attendu 1,3:1 au moins sur blanc/);
  assert.match(found[1].message, /indicateur de sélection, à la couleur primaire : contour #FFE223 sur #FFFFFF \(1,29:1\), attendu 1,3:1 au moins sur blanc/);
});

test('contraste-selection: an icon in the colour of the text is not an indicator; a selection told by its text alone is silent', async (t) => {
  assert.deepEqual(await legibility(t, `
    <nav><a href="/a" aria-current="page" style="border-bottom: 2px solid #F2C94C; color: #0F1115"><svg width="12" height="12"><rect width="12" height="12" fill="currentColor"/></svg> Avec icône</a></nav>
    <nav><a href="/b" aria-current="page" style="font-weight: 700">En gras</a></nav>
    <ul><li aria-selected="true" style="background: #263E6C; color: #FFFFFF"><span style="border-bottom: 2px solid #F2C94C">Imbriqué</span></li></ul>`), [
    'contraste-selection a « Avec icône »',
  ]);
});

test('contraste-selection: a hidden, disabled, exempted or out-of-reach selection is silent', async (t) => {
  assert.deepEqual(await legibility(t, `
    <nav style="display: none">${underlinedTab('#F2C94C')}</nav>
    ${checkedBox('#F2C94C', 'data-selected data-disabled')}
    <nav class="google">${underlinedTab('#F2C94C')}</nav>
    <div aria-hidden="true">${underlinedTab('#F2C94C')}</div>`,
  { rules: ['contraste-selection'], exceptions: [{ selecteur: '.google', raison: 'Aspect imposé par Google.' }] }), []);
});

// A DESIGN.md with a primary action carried by « primaire », and the destructive action, still prevue, in
// obsidienne.
const actions = {
  components: { 'button-primary': {}, 'button-destructive': { backgroundColor: '{colors.obsidienne}' } },
  selecteurs: { 'button-primary': ['.primaire'], 'button-destructive': 'prevue' },
};
const primary = (fill, attributes = '') => `<button class="primaire" ${attributes} style="border: 0; color: #FFFFFF; background: ${fill}">Confirmer</button>`;

test('distinction-destructive: a primary action whose fill differs from the destructive action by less than 1.5:1 is reported', async (t) => {
  await fourCases(t, 'distinction-destructive', (colour) => primary(colour), steps.distinction, actions);
});

test('distinction-destructive: under each apparence, a primary action in the couleur primaire is reported only for Presque noir, not for Gaia', async (t) => {
  for (const apparence of apparences) {
    const found = await legibility(t, primary(painted(apparence)), { apparence, ...actions });
    assert.deepEqual(found.filter((finding) => finding.startsWith('distinction')),
      below.destructive.includes(apparence.nom) ? ['distinction-destructive button.primaire « Confirmer »'] : [], apparence.nom);
  }
});

// The destructive action as DESIGN.md draws it: rouge-bouton-fond, a pale red. A primary action can stay apart
// from it by its hue, in normal vision and with a deuteranopia and a protanopia: by as large a colour difference
// (OKLab) as 1.5:1 makes in lightness there, 0.128 (#257). #F2C983 is 0.1283 from it under the three visions,
// #F2C984 0.1275 with a deuteranopia, both below 1.5:1.
const pale = {
  colors: { ...tokens.colors, 'rouge-bouton-fond': '#FAEBEA' },
  components: { 'button-primary': {}, 'button-destructive': { backgroundColor: '{colors.rouge-bouton-fond}' } },
  selecteurs: { 'button-primary': ['.primaire'], 'button-destructive': 'prevue' },
};

test('distinction-destructive: below 1.5:1, a primary action told apart by its hue under the three visions is silent', async (t) => {
  await fourCases(t, 'distinction-destructive', (colour) => primary(colour), { violation: '#F0C0C0', pass: '#F2C94C', exact: '#F2C983', past: '#F2C984' }, pale);
  // A pale mauve a deuteranope cannot tell from it, a pale cyan a protanope cannot, though normal vision can.
  for (const colour of ['#F4B4E8', '#80D8E8']) {
    assert.deepEqual(await legibility(t, primary(colour), { ...pale, rules: ['distinction-destructive'] }), ['distinction-destructive button.primaire « Confirmer »'], colour);
  }
});

test('distinction-destructive: under each apparence, against rouge-bouton-fond, no primary action in the couleur primaire is reported: Jaune is told apart by its hue', async (t) => {
  for (const apparence of apparences) {
    const found = await legibility(t, primary(painted(apparence)), { apparence, ...pale });
    assert.deepEqual(found.filter((finding) => finding.startsWith('distinction')), [], apparence.nom);
  }
});

test('distinction-destructive: a translucent fill is composited; a hidden, disabled or exempted primary action, or no destructive colour, is silent', async (t) => {
  const found = await legibility(t, `
    ${primary('rgb(17 17 17 / 90%)')}
    ${primary('#111111', 'hidden')}
    ${primary('#111111', 'disabled')}
    ${primary('#111111', 'data-exempt')}`, { ...actions, exceptions: [{ selecteur: '[data-exempt]', raison: 'Essai.' }] });
  assert.deepEqual(found.filter((finding) => finding.startsWith('distinction-destructive')), ['distinction-destructive button.primaire « Confirmer »']);
  const { components, selecteurs } = actions;
  for (const destructive of [undefined, { height: '36px' }]) {
    const design = { components: { ...components, 'button-destructive': destructive }, selecteurs: { ...selecteurs, 'button-destructive': destructive && 'prevue' } };
    if (!destructive) { delete design.components['button-destructive']; delete design.selecteurs['button-destructive']; }
    assert.deepEqual((await legibility(t, primary('#111111'), design)).filter((finding) => finding.startsWith('distinction')), []);
  }
});

test('distinction-destructive: a finding names the two colours, the ratio and the colour difference found, and those expected', async (t) => {
  const { findings } = await run(t, { ...actions, all: true, pages: [primary('#003A3A')] });
  const [{ message, ...finding }] = findings.filter(({ rule }) => rule === 'distinction-destructive');
  assert.deepEqual(finding, {
    rule: 'distinction-destructive', element: 'button.primaire « Confirmer »', apparence: 'Gaia par défaut',
    found: '#003A3A contre obsidienne #0F1115 (1,49:1, écart de couleur 0,136 en deutéranopie)', expected: '1,5:1 ou écart de couleur 0,145',
  });
  assert.match(message, /#003A3A.*#0F1115.*1,49:1.*0,136 en deutéranopie.*1,5:1.*0,145/);
});

// A button disabled by `attribute`, whose fill is obsidienne when enabled and `colour` when disabled.
const disabledFill = (colour, attribute = 'disabled') => `<style>
  .envoyer { border: 0; color: #FFFFFF; background: #0F1115; transition: background 1s }
  .envoyer:is(:disabled, [aria-disabled="true"], [data-disabled]) { background: ${colour} }
</style><button class="envoyer" ${attribute}>Envoyer</button>`;

test('distinction-desactive: a disabled control that differs from the same control enabled by less than 1.5:1 is reported', async (t) => {
  await fourCases(t, 'distinction-desactive', disabledFill, steps.distinction);
  for (const attribute of ['aria-disabled="true"', 'data-disabled']) {
    assert.deepEqual(await legibility(t, disabledFill('#111111', attribute)), ['distinction-desactive button.envoyer « Envoyer »'], attribute);
  }
});

// The contrast between a couleur primaire, as the screens paint it, and the same at half opacity on white, as
// computed once: Gaia par défaut 3.96:1, Jaune 1.26:1, Presque noir 5.33:1, Rouge 2.19:1, Gris (#404040) 3.94:1.
test('distinction-desactive: under each apparence, a primary action at half opacity when disabled is reported only for Jaune', async (t) => {
  for (const apparence of apparences) {
    const page = `<style>.primaire:disabled { opacity: 0.5 }</style>${primary(painted(apparence), 'disabled')}`;
    const found = await legibility(t, page, { apparence });
    assert.deepEqual(found.filter((finding) => finding.startsWith('distinction')),
      apparence.nom === 'Jaune' ? ['distinction-desactive button.primaire « Confirmer »'] : [], apparence.nom);
  }
});

test('distinction-desactive: the clearest change counts, a disabled checkbox is drawn by its label, and the page is left as it was', async (t) => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.setContent(`<!doctype html><style>
    .case[data-disabled] .boite { opacity: 0.55 }
    .texte { border: 1px solid #0F1115; background: #FFFFFF; color: #0F1115 } .texte:disabled { color: #8A92A0 }
  </style>
  <button class="texte" disabled>Texte grisé</button>
  <label class="case" data-disabled><span style="position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0)"><input type="checkbox" disabled></span>
    <span class="boite" style="display: inline-block; width: 18px; height: 18px; border: 1px solid #8A92A0"></span> Option</label>
  <label class="case" data-disabled><span style="position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0)"><input type="checkbox" disabled></span>
    <span class="boite" style="display: inline-block; width: 18px; height: 18px; border: 1px solid #E2E7ED"></span> Pâle</label>`);
  const before = await page.content();
  const check = screenCheck(loadDesign(designRoot(t, {})));
  const findings = (await check.inspect(page, gaiaParDefaut)).filter(({ rule }) => rule === 'distinction-desactive');
  assert.deepEqual(findings.map(({ element }) => element), ['label.case « Pâle »']);
  assert.equal(await page.content(), before);
});

// A button without text, in the fill of Jaune, disabled at 50 % opacity as « Envoyer » is: its fill then shows
// as #F9E4A6 on white, 1.26:1 from #F2C94C. Its arrow is drawn in the colour of its text, `colour`: by its own
// shape, or by the shape of a sprite (`use`), as the pictograms of @gaia/ui are.
const arrows = {
  shape: '<path fill="none" stroke="currentColor" stroke-width="2" d="M12 19V5M5 12l7-7 7 7"/>',
  sprite: '<use href="#haut"/>',
};
const disabledArrow = (colour, arrow) => `<style>
  .fleche { width: 36px; height: 36px; border: 0; background: #F2C94C; color: ${colour} }
  .fleche[data-disabled] { opacity: .5 }
</style>
<svg width="0" height="0" style="position: absolute"><symbol id="haut" viewBox="0 0 24 24">${arrows.shape}</symbol></svg>
<button class="fleche" aria-label="Envoyer" data-disabled><svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">${arrow}</svg></button>`;

test('distinction-desactive: the drawing of a pictogram, in the colour of the text, counts among the changes of a control', async (t) => {
  for (const [name, arrow] of Object.entries(arrows)) {
    // An obsidienne arrow shows as #87888A at 50 % on white: 5.3:1 from the arrow of the control enabled.
    assert.deepEqual(await legibility(t, disabledArrow('#0F1115', arrow), { rules: ['distinction-desactive'] }), [], name);
    // A white arrow stays white on white: the fill is the clearest change, below 1.5:1.
    assert.deepEqual(await legibility(t, disabledArrow('#FFFFFF', arrow), { rules: ['distinction-desactive'] }),
      ['distinction-desactive button.fleche « Envoyer »'], name);
  }
});

// A button on white whose keyboard focus draws an outline in the given colour.
const focusRing = (colour) => `<style>.anneau:focus-visible { outline: 2px solid ${colour}; outline-offset: 2px }</style>
  <button class="anneau" style="border: 1px solid #0F1115; background: #FFFFFF; color: #0F1115">Action</button>`;

test('contraste-focus: a focus indicator below 3:1 against what is behind it is reported, with keyboard focus on the element', async (t) => {
  await fourCases(t, 'contraste-focus', focusRing, steps.marque);
});

test('contraste-focus: under each apparence, a focus outline in the couleur primaire on white is reported below 3:1', async (t) => {
  for (const apparence of apparences) {
    assert.deepEqual(await legibility(t, focusRing(painted(apparence)), { apparence, rules: ['contraste-focus'] }),
      below.marque.includes(apparence.nom) ? ['contraste-focus button.anneau « Action »'] : [], apparence.nom);
  }
});

test('contraste-focus: the indicator may be drawn late, by a parent, around a visually hidden field or with a transition', async (t) => {
  assert.deepEqual(await legibility(t, `<style>
      :is(button, input):focus-visible { outline: none }
      .tardif[data-focus-visible] { outline: 2px solid #263E6C }
      .boite:focus-within { box-shadow: 0 0 0 2px #263E6C }
      .case:has(input:focus-visible) .carre { outline: 2px solid #263E6C }
      .lent { transition: outline-color 2s } .lent:focus-visible { outline: 2px solid #263E6C }
      .pale:focus-visible { outline: 2px solid #C3CCD7 }
      .fond:focus-visible { background: #F1F4F8; outline: 2px solid #263E6C; outline-offset: -2px }
      .terne:focus-visible { background: #F1F4F8 }
      .rien:focus { outline: none }
    </style>
    <button class="tardif" style="border: 0; background: none">Tardif</button>
    <div class="boite"><textarea aria-label="Message" style="border: 0; outline: none"></textarea></div>
    <label class="case"><span style="position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0)"><input type="checkbox"></span><span class="carre" style="display: inline-block; width: 18px; height: 18px; border: 1px solid #8A92A0"></span> Option</label>
    <button class="lent" style="border: 0; background: none">Lent</button>
    <button class="pale" style="border: 0; background: none">Pâle</button>
    <button class="fond" style="border: 0; background: none">Fond et contour</button>
    <button class="terne" style="border: 0; background: none">Fond seul</button>
    <button class="rien" style="border: 0; background: none">Rien</button>
    <script>
      const tardif = document.querySelector('.tardif');
      tardif.addEventListener('focus', () => queueMicrotask(() => { tardif.dataset.focusVisible = ''; }));
      tardif.addEventListener('blur', () => queueMicrotask(() => { delete tardif.dataset.focusVisible; }));
    </script>`, { rules: ['contraste-focus'] }), [
    'contraste-focus button.pale « Pâle »',
    'contraste-focus button.terne « Fond seul »',
    'contraste-focus button.rien « Rien »',
  ]);
});

test('contraste-focus: a control that takes no focus, a hidden, disabled or exempted one is silent; the focus is put back', async (t) => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.setContent(`<!doctype html><style>button:focus { outline: none }</style>
    <div role="tab">Onglet</div>
    <button style="display: none">Absent</button>
    <button aria-disabled="true">Indisponible</button>
    <button class="google">Google</button>
    <input aria-label="Nom" autofocus>`);
  await page.click('input');
  const check = screenCheck(loadDesign(designRoot(t, { exceptions: [{ selecteur: '.google', raison: 'Aspect imposé par Google.' }] })));
  const findings = (await check.inspect(page, gaiaParDefaut)).filter(({ rule }) => rule === 'contraste-focus');
  assert.deepEqual(findings, []);
  assert.equal(await page.evaluate(() => document.activeElement.localName), 'input');
  assert.equal(await page.evaluate(() => document.querySelectorAll('style').length), 1);
});

test('contraste-focus: a finding names the two colours, the ratio found and the ratio expected, or that nothing shows', async (t) => {
  const { findings } = await run(t, { components: {}, selecteurs: {}, all: true, pages: [`${focusRing('#00A6A6')}<a href="/aide" style="outline: none">Aide</a>`] });
  assert.deepEqual(findings.filter(({ rule }) => rule === 'contraste-focus').map(({ message, ...finding }) => finding), [
    { rule: 'contraste-focus', element: 'button.anneau « Action »', apparence: 'Gaia par défaut', found: 'contour extérieur #00A6A6 sur #FFFFFF (2,99:1)', expected: '3:1' },
    { rule: 'contraste-focus', element: 'a « Aide »', apparence: 'Gaia par défaut', found: 'aucune marque visible', expected: '3:1' },
  ]);
});

test('contraste-focus: a control that takes the focus back when it loses it is still seen at rest', async (t) => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.setContent(`<!doctype html><style>
    button { outline: none } button.anneau { outline: 2px solid #263E6C }
  </style>
  <button class="retenu">Retenu</button><button>Autre</button>
  <script>
    const retenu = document.querySelector('.retenu');
    for (const button of document.querySelectorAll('button')) {
      button.addEventListener('focus', () => button.classList.add('anneau'));
      button.addEventListener('blur', () => button.classList.remove('anneau'));
    }
    // As a modal dialog does: the focus that leaves for nowhere comes back.
    retenu.addEventListener('focusout', (event) => { if (!event.relatedTarget) queueMicrotask(() => retenu.focus()); });
    retenu.focus();
  </script>`);
  const check = screenCheck(loadDesign(designRoot(t, {})));
  assert.deepEqual((await check.inspect(page, gaiaParDefaut)).filter(({ rule }) => rule === 'contraste-focus'), []);
});

test('contraste-focus: a link a modal box moves the focus to when Tab is pressed, as it holds the focus in after a click, is seen with keyboard focus', async (t) => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.setContent(`<!doctype html><style>
    body { margin: 0; background: #FFFFFF } a, button { outline: none } :is(a, button):focus-visible { outline: 2px solid #263E6C }
  </style>
  <button class="ouvrir">Ouvrir</button><a href="#un">Un</a><a href="#deux">Deux</a><a href="#trois">Trois</a>
  <script>
    // As a box that holds the focus in: Tab moves it to the next control, by a script.
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Tab') return;
      const controls = [...document.querySelectorAll('a')];
      controls[(controls.indexOf(document.activeElement) + 1) % controls.length].focus();
    }, true);
  </script>`);
  // A click: from then on, the browser shows no ring around what a script gives the focus to.
  await page.locator('.ouvrir').click();
  const check = screenCheck(loadDesign(designRoot(t, {})));
  assert.deepEqual((await check.inspect(page, gaiaParDefaut)).filter(({ rule }) => rule === 'contraste-focus'), []);
});

test('distinction-desactive: a pending action, which shows that it waits by its label, is silent', async (t) => {
  assert.deepEqual(await legibility(t, disabledFill('#111111', 'aria-disabled="true" data-pending'), { rules: ['distinction-desactive'] }), []);
});

test('contraste-focus: an indicator a framework shows only once a key is pressed, as React Aria does after a click, is seen', async (t) => {
  assert.deepEqual(await legibility(t, `<style>
      button { border: 0; background: none } button:focus-visible { outline: none }
      button[data-focus-visible] { outline: 2px solid #263E6C }
    </style>
    <button class="ouvrir">Ouvrir</button><button class="case">Case</button>
    <script>
      // As React Aria: the last pointer or key press decides, and a focus given by a script keeps it.
      let modality = 'pointer';
      document.addEventListener('pointerdown', () => { modality = 'pointer'; }, true);
      document.addEventListener('keydown', () => { modality = 'keyboard'; }, true);
      for (const button of document.querySelectorAll('button')) {
        button.addEventListener('focus', () => { if (modality === 'keyboard') button.dataset.focusVisible = ''; });
        button.addEventListener('blur', () => { delete button.dataset.focusVisible; });
      }
    </script>`, { rules: ['contraste-focus'] }), []);
});

// The rules of the place and of the origin of the focus ring (#320), tested on their own; the tests above
// leave them out.
const ringRules = ['focus-coupe', 'focus-navigateur'];

test('focus-navigateur: a ring the browser draws (outline-style: auto) is reported; the ring of the application is silent', async (t) => {
  assert.deepEqual(await legibility(t, `<style>
      button { border: 1px solid #0F1115; background: #FFFFFF; color: #0F1115 }
      .appli:focus-visible { outline: 2px solid #263E6C; outline-offset: 2px }
      .auto:focus-visible { outline: auto 2px #263E6C }
    </style>
    <button class="navigateur">Navigateur</button>
    <button class="appli">Application</button>
    <button class="auto">Auto</button>`, { rules: ['focus-navigateur'] }), [
    'focus-navigateur button.navigateur « Navigateur »',
    'focus-navigateur button.auto « Auto »',
  ]);
});

// A list that scrolls, with `room` pixels of padding, holding a control whose focus ring, 2px wide and 2px
// away from it, reaches 4px past it: it fits with 4px of room, and is cut by 1px with 3px.
const scrolling = (room, control = '<button class="anneau">Nouvelle conversation</button>') => `<style>
    button { display: block; width: 100%; border: 0; background: none; color: #0F1115 }
    button:focus-visible { outline: none }
    .anneau:focus-visible { outline: 2px solid #263E6C; outline-offset: 2px }
  </style>
  <nav class="liste" style="overflow-y: auto; width: 240px; height: 200px; padding: ${room}px">${control}</nav>`;

test('focus-coupe: a ring that a box which scrolls cuts by 1px is reported; one that just fits is silent', async (t) => {
  assert.deepEqual(await legibility(t, scrolling(3), { rules: ['focus-coupe'] }), ['focus-coupe button.anneau « Nouvelle conversation »']);
  assert.deepEqual(await legibility(t, scrolling(4), { rules: ['focus-coupe'] }), []);
});

test('focus-coupe: a box around a list that scrolls sees only what shows through the list; the list cuts what it leaves no room for', async (t) => {
  // A history that scrolls, 50px high, in a bar that scrolls too: its second row reaches past what the history
  // shows, and the bar ends with the history.
  const nested = (room) => `<style>
      button { display: block; width: 100%; height: 30px; border: 0; background: none; color: #0F1115 }
      button:focus-visible { outline: none }
      .anneau:focus-visible { outline: 2px solid #263E6C; outline-offset: 2px }
    </style>
    <div class="barre" style="display: flex; flex-direction: column; overflow-y: auto; width: 260px; height: 58px; padding: 4px">
      <nav class="historique" style="flex: none; overflow-y: auto; height: 50px; padding: ${room}px">
        <button>Première conversation</button><button class="anneau">Deuxième conversation</button>
      </nav>
    </div>`;
  const cut = async (room) => {
    const { findings } = await run(t, { components: {}, selecteurs: {}, all: true, pages: [nested(room)] });
    return findings.filter(({ rule }) => rule === 'focus-coupe').map(({ found }) => found);
  };
  assert.deepEqual(await cut(4), []);
  assert.deepEqual(await cut(3), ['coupé à gauche (1 px), à droite (1 px), en bas (1 px) par nav.historique']);
});

test('focus-coupe: a finding names the element, the box that cuts it and the sides cut', async (t) => {
  const { findings } = await run(t, { components: {}, selecteurs: {}, all: true, pages: [scrolling(3)] });
  assert.deepEqual(findings.filter(({ rule }) => rule === 'focus-coupe').map(({ message, ...finding }) => finding), [{
    rule: 'focus-coupe', element: 'button.anneau « Nouvelle conversation »', apparence: 'Gaia par défaut',
    found: 'coupé à gauche (1 px), à droite (1 px), en haut (1 px) par nav.liste', expected: 'anneau entier',
  }]);
});

test('focus-coupe: a ring drawn inward, a ring drawn by the row around its title, and a control outside any box that cuts are silent', async (t) => {
  const row = (room) => `<style>
      .ligne { overflow: hidden; white-space: nowrap }
      .ligne:has(> button:focus-visible) { outline: 2px solid #263E6C; outline-offset: 2px }
      .ligne > button:focus-visible { outline: none }
    </style>
    ${scrolling(room, '<div class="ligne"><button>Titre de la conversation</button></div>')}`;
  assert.deepEqual(await legibility(t, `${scrolling(0, '<button class="dedans">Dedans</button>')}
    <style>.dedans:focus-visible { outline: 2px solid #263E6C; outline-offset: -2px }</style>`, { rules: ['focus-coupe'] }), []);
  // The row clips its title, not the ring it draws itself; the list around it cuts it when it leaves no room.
  assert.deepEqual(await legibility(t, row(4), { rules: ['focus-coupe'] }), []);
  assert.deepEqual(await legibility(t, row(3), { rules: ['focus-coupe'] }), ['focus-coupe button « Titre de la conversation »']);
  assert.deepEqual(await legibility(t, `<style>.libre:focus-visible { outline: 2px solid #263E6C; outline-offset: 2px }</style>
    <button class="libre" style="border: 0">Libre</button>
    <div style="overflow: hidden; width: 100px; height: 40px">
      <button class="libre" style="position: fixed; left: 0; bottom: 0; border: 0">Fixé</button>
    </div>`, { rules: ['focus-coupe'] }), []);
});

test('focus-coupe, focus-navigateur: an exception that names one of them silences it alone, on the elements it matches', async (t) => {
  const body = `${scrolling(3, '<button class="anneau admis">Admis</button><button class="anneau">Signalé</button>')}
    <button class="navigateur" style="border: 1px solid #0F1115">Navigateur</button>`;
  const exceptions = [
    { selecteur: '.admis', regle: 'focus-coupe', raison: 'Anneau coupé admis.' },
    { selecteur: '.navigateur', regle: 'focus-navigateur', raison: 'Anneau du navigateur admis.' },
  ];
  const { findings, coverage } = await run(t, { components: {}, selecteurs: {}, exceptions, all: true, pages: [body] });
  assert.deepEqual(findings.filter(({ rule }) => ringRules.includes(rule)).map(({ rule, element }) => `${rule} ${element}`), [
    'focus-coupe button.anneau « Signalé »',
  ]);
  assert.deepEqual(coverage, []);
});

test('focus-coupe: a ring drawn by a shadow without blur reaches as far as its spread', async (t) => {
  const ring = (room) => `${scrolling(room, '<button class="ombre">Ombre</button>')}
    <style>.ombre:focus-visible { box-shadow: 0 0 0 3px #263E6C }</style>`;
  assert.deepEqual(await legibility(t, ring(2), { rules: ['focus-coupe'] }), ['focus-coupe button.ombre « Ombre »']);
  assert.deepEqual(await legibility(t, ring(3), { rules: ['focus-coupe'] }), []);
});

// The findings of contenu-etire on pages `width` px wide (by default, the grand écran's 1920), in a page of the
// console: a sidebar and a main column. An encadré is an element whose entry takes the radius `encadre`.
async function stretched(t, body, { width = 1920, exceptions } = {}) {
  const { findings } = await run(t, {
    rounded: { ...tokens.rounded, encadre: '19px' },
    components: { 'alert-info': { rounded: '{rounded.encadre}' } },
    selecteurs: { 'alert-info': ['.notice'] },
    exceptions, all: true, width,
    pages: [`<style>
        body { display: grid; grid-template-columns: 280px 1fr }
        main { padding: 24px; display: grid; gap: 16px; align-content: start }
        .notice { display: flex; gap: 8px; border: 1px solid #757D89; border-radius: 19px; padding: 10px 14px; font: 14px/1.5 sans-serif }
        .notice svg { flex: none; width: 18px; height: 18px }
      </style>
      <nav>Barre</nav>
      <main>${body}</main>`],
  });
  return findings.filter(({ rule }) => rule === 'contenu-etire');
}

const notice = (style = '') => `<p class="notice" role="alert" style="${style}"><svg viewBox="0 0 18 18"><circle cx="9" cy="9" r="8"/></svg><span>Connexion désactivée en urgence.</span></p>`;

test('contenu-etire: at 1920 px, an encadré set in the page and wider than its text is reported; one at the width of its text is silent', async (t) => {
  assert.deepEqual((await stretched(t, `<section>${notice()}</section>`)).map(({ element }) => element), ['p.notice « Connexion désactivée en urgence. »']);
  assert.deepEqual(await stretched(t, `<section>${notice('inline-size: fit-content')}</section>`), []);
  // A text that fills its line does not stretch its encadré, however wide.
  assert.deepEqual(await stretched(t, notice().replace('Connexion désactivée en urgence.', 'Connexion désactivée en urgence. '.repeat(80))), []);
});

test('contenu-etire: an encadré whose title sits above its sentence, each on one line, is measured as one that holds a single line', async (t) => {
  const stacked = (style = '') => `<div class="notice" role="alert" style="${style}"><svg viewBox="0 0 18 18"><circle cx="9" cy="9" r="8"/></svg>
    <div><strong style="display: block">Connexion désactivée en urgence</strong><span>Les espaces qui l’utilisent n’ont plus de modèle.</span></div></div>`;
  assert.deepEqual((await stretched(t, stacked())).map(({ element }) => element), ['div.notice « Connexion désactivée en urgence Les espa… »']);
  assert.deepEqual(await stretched(t, stacked('inline-size: fit-content')), []);
});

test('contenu-etire: an encadré in a form of 38 rem, a table and a rule going to the edge, and an encadré that floats above the page are silent', async (t) => {
  assert.deepEqual(await stretched(t, `<form style="display: grid; gap: 12px; max-inline-size: 38rem">${notice()}<input aria-label="Nom"></form>
    <table style="inline-size: 100%"><tr><td>Cabinet des Alpes</td><td>Actif</td></tr></table>
    <hr style="inline-size: 100%">
    <div style="position: fixed; inset-inline: 0; top: 0">${notice()}</div>
    <div role="dialog" style="position: fixed; inset: 10%">${notice()}</div>`), []);
});

test('contenu-etire: a finding gives the width of the encadré and that of its text', async (t) => {
  const [finding] = await stretched(t, notice());
  // The main column: 1920 − 280 px of sidebar − 2 × 24 px of padding.
  assert.equal(finding.found.match(/^(\d+) px de large/)?.[1], '1592');
  assert.match(finding.found, /^1592 px de large pour un texte de \d+ px$/);
  assert.equal(finding.expected, 'la largeur de son texte');
  assert.match(finding.message, /encadré p\.notice .* étiré à 1920 px/);
});

test('contenu-etire: a search wider than 28 rem is reported, one of 28 rem is silent', async (t) => {
  const search = (width) => `<div style="display: flex; gap: 8px"><input type="search" aria-label="Rechercher un espace" style="inline-size: ${width}"></div>`;
  assert.deepEqual((await stretched(t, search('calc(28rem + 1px)'))).map(({ element, found, expected }) => [element, found, expected]),
    [['input « Rechercher un espace »', '449 px (28,1 rem)', '28 rem au plus']]);
  assert.deepEqual(await stretched(t, search('28rem')), []);
});

test('contenu-etire: at 1366 px, nothing is measured', async (t) => {
  assert.deepEqual(await stretched(t, `${notice()}<input type="search" aria-label="Rechercher un espace" style="inline-size: 40rem">`, { width: 1366 }), []);
});

test('contenu-etire: an exception that names it silences it on the elements it matches', async (t) => {
  const exceptions = [{ selecteur: '.admis', regle: 'contenu-etire', raison: 'Encadré étiré admis.' }];
  assert.deepEqual((await stretched(t, `${notice().replace('class="notice"', 'class="notice admis"')}${notice()}`, { exceptions }))
    .map(({ element }) => element), ['p.notice « Connexion désactivée en urgence. »']);
});

// Two buttons, black on white at rest, white on a fill when the pointer is over them: #158484 holds 4.501:1
// under white, #168484 4.499:1.
const hovered = (extra = '') => `<style>
    button { border: 1px solid #0F1115; background: #FFFFFF; color: #0F1115; padding: 8px 12px }
    .juste:hover { background: #158484; color: #FFFFFF }
    .sous:hover { background: #168484; color: #FFFFFF }
    ${extra}
  </style>
  <button class="juste">Juste</button>
  <button class="sous">Sous</button>`;

test('survol: at 1366 px, a text just under 4.5:1 on the fill of its hovered button is reported, one just at 4.5:1 is silent', async (t) => {
  assert.deepEqual(await legibility(t, hovered(), { rules: ['contraste-texte'] }), ['contraste-texte button.sous « Sous »']);
  const { findings } = await run(t, { components: {}, selecteurs: {}, all: true, pages: [hovered()] });
  assert.match(findings.find(({ rule }) => rule === 'contraste-texte').message, /^au survol : /);
});

test('survol: at 390 px, nothing is hovered', async (t) => {
  const { findings } = await run(t, { components: {}, selecteurs: {}, all: true, width: 390, pages: [hovered()] });
  assert.deepEqual(findings.filter(({ rule }) => rule === 'contraste-texte'), []);
});

test('survol: what is already reported at rest is not reported again on hover', async (t) => {
  // #168484 under white at rest and on hover: one finding, at rest.
  const body = `<style>button { border: 1px solid #0F1115; background: #168484; color: #FFFFFF } button:hover { border-color: #263E6C }</style>
    <button>Toujours sous</button>`;
  const { findings } = await run(t, { components: {}, selecteurs: {}, all: true, pages: [body] });
  assert.deepEqual(findings.filter(({ rule }) => rule === 'contraste-texte').map(({ message }) => message.startsWith('au survol')), [false]);
});

test('survol: the entry whose selectors match the hovered control applies, and counts as shown', async (t) => {
  const design = {
    components: { bouton: { backgroundColor: '{colors.blanc}' }, 'bouton-actif': { backgroundColor: '{colors.nuit}' } },
    selecteurs: { bouton: ['button:not(:hover)'], 'bouton-actif': ['button:hover'] },
  };
  const page = (fill) => `<style>button { border: 1px solid #0F1115; background: #FFFFFF; color: #0F1115 } button:hover { background: ${fill}; color: #FFFFFF }</style>
    <button>Bouton</button>`;
  const silent = await run(t, { ...design, all: true, pages: [page('#263E6C')] });
  assert.deepEqual(silent.findings.filter(({ rule }) => rule === 'fond'), []);
  assert.deepEqual(silent.coverage, []);
  const off = await run(t, { ...design, all: true, pages: [page('#0F1115')] });
  assert.deepEqual(off.findings.filter(({ rule }) => rule === 'fond').map(({ component, found }) => [component, found]), [['bouton-actif', '#0F1115']]);
});

// A button, white at rest, filled with `over` under the pointer: what the entry `bouton` and its variant
// `bouton-survol` (nuit) find of its fill, « au survol » marking a finding of the hover.
const fillsOf = async (t, { rest = '#FFFFFF', over, width = 1366 }) => (await run(t, {
  components: { bouton: { backgroundColor: '{colors.blanc}' }, 'bouton-survol': { backgroundColor: '{colors.nuit}' } },
  selecteurs: { bouton: ['button'] }, all: true, width,
  pages: [`<style>button { border: 1px solid #0F1115; background: ${rest}; color: #0F1115 } button:hover { background: ${over}; color: #FFFFFF }</style>
    <button>Bouton</button>`],
})).findings.filter(({ rule }) => rule === 'fond').map(({ component, found, message }) => `${message.startsWith('au survol') ? 'au survol ' : ''}${component} ${found}`);

test('survol: an entry <name>-survol replaces <name> on the control under the pointer, at 1366 px; <name> applies at rest', async (t) => {
  assert.deepEqual(await fillsOf(t, { over: '#263E6C' }), []);
  assert.deepEqual(await fillsOf(t, { over: '#0F1115' }), ['au survol bouton-survol #0F1115']);
  assert.deepEqual(await fillsOf(t, { rest: '#263E6C', over: '#263E6C' }), ['bouton #263E6C']);
  assert.deepEqual(await fillsOf(t, { over: '#0F1115', width: 390 }), []);
});

test('survol: what a -survol entry finds as its entry found it at rest is not reported again', async (t) => {
  const { findings } = await run(t, {
    components: { bouton: { rounded: '{rounded.surface}' }, 'bouton-survol': { rounded: '{rounded.surface}' } },
    selecteurs: { bouton: ['button'] }, all: true,
    pages: ['<style>button { border: 1px solid #0F1115; background: #FFFFFF; color: #0F1115; border-radius: 4px; corner-shape: squircle } button:hover { background: #F1F4F8 }</style><button>Bouton</button>'],
  });
  assert.deepEqual(findings.filter(({ rule }) => rule === 'rayon').map(({ component, message }) => `${component} ${message.startsWith('au survol')}`), ['bouton false']);
});

test('survol: a control the pointer does not change, as a field with the focus, keeps its entry', async (t) => {
  const page = `<style>input { border: 1px solid #757D89; background: #FFFFFF; color: #0F1115 } input:hover:not(:focus) { border-color: #5B6270; background: #F1F4F8 }</style>
    <input aria-label="Nom" value="Atelier" autofocus>`;
  const { findings } = await run(t, {
    components: { champ: { backgroundColor: '{colors.blanc}' }, 'champ-survol': { backgroundColor: '{colors.nuit-doux}' } },
    selecteurs: { champ: ['input'] }, all: true, pages: [page],
  });
  assert.deepEqual(findings.filter(({ rule }) => rule === 'fond'), []);
});

test('survol: a -survol entry that no control under the pointer shows is reported on its DESIGN.md line; one of a prevue entry is prevue', async (t) => {
  const { coverage, planned, root } = await run(t, {
    components: {
      carte: { width: '420px' }, 'carte-survol': { width: '420px' },
      future: { width: '10px' }, 'future-survol': { width: '10px' },
    },
    selecteurs: { carte: ['.carte'], future: 'prevue' },
    pages: ['<div class="carte" style="width: 420px">Carte</div>'],
  });

  const lines = readFileSync(join(root, 'DESIGN.md'), 'utf8').split('\n');
  assert.deepEqual(coverage.map(({ rule, component, line }) => [rule, component, lines[line - 1].trim()]),
    [['non-affichee', 'carte-survol', 'carte-survol:']]);
  assert.deepEqual(planned, ['future', 'future-survol']);
});

test('survol: a -survol entry in selecteurs, without the entry it varies, or varying a variant, stops the inspection', async (t) => {
  const carte = { width: '1px' };
  await unreadable(t, { components: { carte, 'carte-survol': carte }, selecteurs: { carte: ['.carte'], 'carte-survol': ['.carte:hover'] } });
  await unreadable(t, { components: { 'carte-survol': carte }, selecteurs: {} });
  await unreadable(t, { components: { carte, 'carte-telephone': carte, 'carte-telephone-survol': carte }, selecteurs: { carte: ['.carte'] } });
  await unreadable(t, { components: { carte, 'carte-survol': carte, 'carte-survol-telephone': carte }, selecteurs: { carte: ['.carte'] } });
});

// A page whose control is held under the pointer, as a state that keeps it there (`survol`), inspected.
async function heldUnder(t, header, body, selector) {
  const check = screenCheck(loadDesign(designRoot(t, header)));
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  t.after(() => page.close());
  await page.setContent(`<!doctype html><style>* { box-sizing: border-box; margin: 0; }</style>${body}`);
  await page.hover(selector);
  return check.inspect(page, gaiaParDefaut, { survol: true });
}

test('survol: in a state the pointer holds, the control under it takes its -survol entry', async (t) => {
  const header = { components: { bouton: { backgroundColor: '{colors.blanc}' }, 'bouton-survol': { backgroundColor: '{colors.nuit}' } }, selecteurs: { bouton: ['button'] } };
  const page = (over) => `<style>button { border: 1px solid #0F1115; background: #FFFFFF; color: #0F1115 } .tenu:hover { background: ${over}; color: #FFFFFF }</style>
    <button class="tenu">Tenu</button> <button>Libre</button>`;
  const fills = async (over) => (await heldUnder(t, header, page(over), '.tenu')).filter(({ rule }) => rule === 'fond').map(({ component, found }) => `${component} ${found}`);
  assert.deepEqual(await fills('#263E6C'), []);
  assert.deepEqual(await fills('#0F1115'), ['bouton-survol #0F1115']);
});

// Two pictogram buttons, which show nothing but their pictogram at rest, and two whose readable border draws
// them; under the pointer, each takes a pale fill (#F1F4F8, 1.1:1 on white), or its border goes pale (#C3CCD7).
const square = '<svg width="16" height="16" aria-hidden="true"><rect width="16" height="16" fill="currentColor"/></svg>';
const paleOnHover = `<style>
    button { border: 0; background: transparent; color: #0F1115; padding: 8px }
    .bord { border: 1px solid #8A92A0; background: #FFFFFF }
    .fond:hover { background: #F1F4F8 }
    .bord.fond:hover { border-color: #8A92A0 }
    .pale:hover { border-color: #C3CCD7 }
  </style>
  <button class="fond" aria-label="Pictogramme au fond pâle">${square}</button>
  <button class="fond pale" aria-label="Pictogramme seul">${square}</button>
  <button class="bord fond" aria-label="Contour gardé">${square}</button>
  <button class="bord pale" aria-label="Contour pâli">${square}</button>`;

test('survol: the pale fill a control takes only under the pointer is a sign of hover, not its boundary; a boundary it has at rest is still measured', async (t) => {
  assert.deepEqual(await legibility(t, paleOnHover, { rules: ['contraste-controle'] }), ['contraste-controle button.bord.pale « Contour pâli »']);
});

test('survol: in a state the pointer holds, the pale fill of the control under it is not its boundary either', async (t) => {
  const controls = async (selector) => (await heldUnder(t, { components: {}, selecteurs: {} }, paleOnHover, selector))
    .filter(({ rule }) => rule === 'contraste-controle').map(({ element }) => element);
  assert.deepEqual(await controls('[aria-label="Pictogramme au fond pâle"]'), []);
  assert.deepEqual(await controls('[aria-label="Contour pâli"]'), ['button.bord.pale « Contour pâli »']);
});

// survol-principal, the hover of a primary button, under each apparence: the couleur primaire corrigée mixed 15 %
// towards the colour of its text, as the theme of the espace does (packages/provisioning/src/appearance.js),
// written here by hand; the text on it is the one the theme sets on the couleur primaire.
test('survol: a control the hover of the couleur primaire of its screen fills under the pointer is held to 1.3:1 on white, as that colour is', async (t) => {
  // Under Jaune: the couleur primaire, #F2C94C, and its hover, #CEAB41 (2.2:1 on white), as the theme passes them.
  const page = (hover) => `<style>button { border: 0; padding: 8px; color: #000000; background: var(--gaia-accent) } button:hover { background: ${hover} }</style>
    <main class="gaia-screen" style="--gaia-accent: #F2C94C; --gaia-primary-hover: #CEAB41"><button aria-label="Envoyer">${square}</button></main>`;
  assert.deepEqual(await legibility(t, page('var(--gaia-primary-hover)'), { rules: ['contraste-controle'] }), []);
  assert.deepEqual(await legibility(t, page('#CEAB42'), { rules: ['contraste-controle'] }), ['contraste-controle button « Envoyer »']);
});

test('survol-principal stands for the hover of the primary button of the displayed espace, with its text', async (t) => {
  const byName = Object.fromEntries(apparences.map((apparence) => [apparence.nom, apparence]));
  const entry = { backgroundColor: '{colors.survol-principal}', textColor: '{colors.blanc}' };
  const colors = { ...tokens.colors, 'survol-principal': '#475B82' };
  for (const [nom, fill, text] of [
    ['Gaia par défaut', '#475B82', '#FFFFFF'], ['Jaune', '#CEAB41', '#000000'], ['Presque noir', '#353535', '#FFFFFF'],
    ['Rouge', '#D76158', '#000000'], ['Gris', '#5D5D5D', '#FFFFFF'],
  ]) {
    const findings = async (background, colour) => (await run(t, {
      colors, components: { piece: entry }, selecteurs: { piece: ['.piece'] }, apparence: byName[nom],
      pages: [`<div class="piece" style="background: ${background}; color: ${colour}">Texte</div>`],
    })).findings.filter((finding) => finding.component === 'piece').map((finding) => finding.rule);
    assert.deepEqual(await findings(fill, text), [], nom);
    if (nom !== 'Gaia par défaut') assert.deepEqual(await findings('#475B82', text), ['fond'], nom);
    assert.deepEqual(await findings(fill, text === '#FFFFFF' ? '#000000' : '#FFFFFF'), ['texte'], nom);
  }
});

test('survol: an exception of DESIGN.md that names a hover silences its rule on hover', async (t) => {
  const exceptions = [{ selecteur: '.sous:hover', regle: 'contraste-texte', raison: 'Survol pâle admis.' }];
  const { findings, coverage } = await run(t, { components: {}, selecteurs: {}, exceptions, all: true, pages: [hovered()] });
  assert.deepEqual(findings.filter(({ rule }) => rule === 'contraste-texte'), []);
  assert.deepEqual(coverage, []);
});

test('survol: a state the pointer holds is not hovered, nor is a control something covers', async (t) => {
  const root = designRoot(t, { components: {}, selecteurs: {} });
  const check = screenCheck(loadDesign(root));
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  t.after(() => page.close());
  await page.setContent(`<!doctype html><style>* { box-sizing: border-box; margin: 0; }</style>${hovered()}`);
  const held = await check.inspect(page, gaiaParDefaut, { survol: true });
  assert.deepEqual(held.filter(({ rule }) => rule === 'contraste-texte'), []);
  await page.setContent(`<!doctype html><style>* { box-sizing: border-box; margin: 0; }</style>${hovered()}
    <div style="position: fixed; inset: 0; background: rgb(255 255 255 / 0%)"></div>`);
  const covered = await check.inspect(page, gaiaParDefaut);
  assert.deepEqual(covered.filter(({ rule }) => rule === 'contraste-texte'), []);
});

// A continuous corner (G2) is drawn by corner-shape: squircle, on every corner the radius rounds (#256).
test('angle-continu: an element whose entry gives a radius is reported without a continuous corner, silent with one', async (t) => {
  const box = 'width: 300px; height: 200px; border-radius: 26px';
  assert.deepEqual((await piece(t, { rounded: '{rounded.surface}' }, box)).map((finding) => finding.rule), ['angle-continu']);
  assert.deepEqual(await piece(t, { rounded: '{rounded.surface}' }, `${box}; corner-shape: squircle`), []);
  // Only the corners the radius rounds count: a square corner has no shape to draw.
  const continuous = async (...styles) => (await piece(t, { rounded: '{rounded.surface}' }, ...styles)).filter((finding) => finding.rule === 'angle-continu');
  assert.deepEqual(await continuous(`${box}; border-radius: 26px 26px 0 26px; corner-shape: squircle squircle round squircle`), []);
  assert.deepEqual((await piece(t, { rounded: '{rounded.surface}' }, `${box}; corner-shape: squircle squircle squircle round`))
    .map((finding) => finding.rule), ['angle-continu']);
  // Without a radius, the rule of the radius speaks, not this one.
  assert.deepEqual((await piece(t, { rounded: '{rounded.surface}' }, 'width: 300px; height: 200px')).map((finding) => finding.rule), ['rayon']);
});

test('angle-continu: a circle that is not a button keeps its arc; a button drawn as a circle does not', async (t) => {
  const circle = (tag, attributes = '') => inspect(t, {
    components: { pastille: { rounded: '{rounded.cercle}' } },
    selecteurs: { pastille: ['.pastille'] },
    body: `<${tag} class="pastille" ${attributes} style="display: block; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 999px">AB</${tag}>`,
  });
  assert.deepEqual(await circle('span'), []);
  assert.deepEqual(await circle('span', 'role="switch" aria-checked="false"'), []);
  assert.deepEqual((await circle('button')).map((finding) => finding.rule), ['angle-continu']);
  assert.deepEqual((await circle('span', 'role="button" tabindex="0"')).map((finding) => finding.rule), ['angle-continu']);
});

test('angle-continu: a finding names the corners drawn as arcs and the continuous corner expected', async (t) => {
  const [finding] = await piece(t, { rounded: '{rounded.surface}' }, 'width: 300px; height: 200px; border-radius: 26px');
  assert.deepEqual({ rule: finding.rule, property: finding.property, found: finding.found, expected: finding.expected },
    { rule: 'angle-continu', property: 'angle', found: 'arc de cercle', expected: 'angle continu (corner-shape: squircle)' });
});

// The rules of errors, overflow, forced colours and pictograms, tested on their own; the tests above leave them out.
const screenRules = ['erreur-sans-phrase', 'debordement', 'texte-coupe', 'contenu-etire', 'couleurs-forcees', 'pictogramme-ligne', 'pictogramme-taille', 'mouvement-reduit'];

// The findings of one of these rules for one static page, as « rule element ».
async function screenRule(t, rule, body, { width = 390, ...options } = {}) {
  const { findings } = await run(t, { components: {}, selecteurs: {}, ...options, width, pages: [body], all: true });
  return findings.filter((finding) => finding.rule === rule).map((finding) => `${finding.rule} ${finding.element}`);
}

// Four cases of one of these rules, each a page: a clear violation and a value just past the limit are
// reported; a clear pass and a value exactly at the limit are silent.
async function fourLimits(t, rule, pages, options) {
  for (const [label, reported] of [['violation', true], ['pass', false], ['exact', false], ['past', true]]) {
    const found = await screenRule(t, rule, pages[label], options);
    assert.equal(found.length, reported ? 1 : 0, `${label} : ${JSON.stringify(found)}`);
  }
}

// A field marked invalid, labelled « Adresse e-mail », whose error message is the given sentence.
const invalidField = (sentences = '', attributes = 'aria-errormessage="erreur"') => `<label for="champ">Adresse e-mail</label>
  <input id="champ" aria-invalid="true" ${attributes}>${sentences}`;

test('erreur-sans-phrase: a field marked invalid without a non-empty error sentence associated with it is reported', async (t) => {
  await fourLimits(t, 'erreur-sans-phrase', {
    violation: invalidField('', ''),
    pass: invalidField('<p id="erreur">Saisissez une adresse e-mail valide.</p>'),
    exact: invalidField('<p id="erreur">!</p>'),
    past: invalidField('<p id="erreur">  </p>'),
  });
});

test('erreur-sans-phrase: a sentence linked by aria-describedby only does not explain an error; by aria-errormessage, it does', async (t) => {
  const sentence = '<p id="erreur">Saisissez une adresse e-mail valide.</p>';
  assert.deepEqual(await screenRule(t, 'erreur-sans-phrase', invalidField(sentence, 'aria-describedby="erreur"')),
    ['erreur-sans-phrase input#champ « Adresse e-mail »']);
  assert.deepEqual(await screenRule(t, 'erreur-sans-phrase', invalidField(sentence, 'aria-errormessage="erreur"')), []);
  assert.deepEqual(await screenRule(t, 'erreur-sans-phrase',
    invalidField(`${sentence}<p id="aide">Celle de votre entreprise.</p>`, 'aria-describedby="aide erreur" aria-errormessage="erreur"')), []);
});

test('erreur-sans-phrase: a hidden, disabled or exempted field is silent; a sentence hidden or missing does not explain an error', async (t) => {
  const tucked = 'position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0)';
  assert.deepEqual(await screenRule(t, 'erreur-sans-phrase', `
    <input aria-label="Absent" aria-invalid="true" style="display: none">
    <input aria-label="Désactivé" aria-invalid="true" disabled>
    <input aria-label="Google" class="google" aria-invalid="true">
    <input aria-label="Valide" aria-invalid="false">
    <input aria-label="Message d’erreur" aria-invalid="true" aria-errormessage="message"><p id="message">Trop court.</p>
    <input aria-label="Phrase masquée" aria-invalid="true" aria-errormessage="masquee"><p id="masquee" style="display: none">Trop court.</p>
    <input aria-label="Phrase pour lecteur d’écran" aria-invalid="true" aria-errormessage="lecteur"><p id="lecteur" style="${tucked}">Trop court.</p>
    <input aria-label="Phrase introuvable" aria-invalid="true" aria-errormessage="introuvable">
    <label><span style="${tucked}"><input type="checkbox" aria-invalid="true"></span> Accepter les conditions</label>`,
  { exceptions: [{ selecteur: '.google', raison: 'Aspect imposé par Google.' }] }), [
    'erreur-sans-phrase input « Phrase masquée »',
    'erreur-sans-phrase input « Phrase pour lecteur d’écran »',
    'erreur-sans-phrase input « Phrase introuvable »',
    'erreur-sans-phrase input « Accepter les conditions »',
  ]);
});

test('debordement: at 390 px, a document that scrolls horizontally, even by 1 px, is reported, naming what sticks out', async (t) => {
  const wide = (width) => `<main><h1>Titre</h1><div class="bandeau" style="width: ${width}; height: 20px">Bandeau</div></main>`;
  await fourLimits(t, 'debordement', { violation: wide('600px'), pass: wide('100%'), exact: wide('390px'), past: wide('391px') });
  assert.deepEqual(await screenRule(t, 'debordement', wide('600px')), ['debordement div.bandeau « Bandeau »']);
  assert.deepEqual(await screenRule(t, 'debordement', wide('2000px'), { width: 1366 }), [], 'à 1366 px');
});

test('debordement: a region that scrolls on its own, a hidden element and an exempted one are not an overflow of the document', async (t) => {
  assert.deepEqual(await screenRule(t, 'debordement', `
    <div style="overflow-x: auto"><table style="width: 900px"><tr><td>Tableau large</td></tr></table></div>
    <div style="display: none; width: 900px">Absent</div>
    <p style="position: absolute; left: -10000px; width: 900px">Pour lecteur d’écran</p>
    <div class="carte" style="width: 900px">Carte</div>`,
  { exceptions: [{ selecteur: '.carte', raison: 'Carte qui se parcourt à la main.' }] }), []);
  // A page held still across, as an open dialog may hold it, does not scroll: its texts are clipped instead.
  for (const box of ['html', 'body']) {
    assert.deepEqual(await screenRule(t, 'debordement', `<style>${box} { overflow: hidden }</style><div style="width: 900px">Large</div>`), [], box);
  }
});

// A box that clips its text by `delta` pixels, measured once the page is laid out: across, its width is that
// of the text plus `delta`; down, its height leaves out a quarter of the last line's height (the room the font
// keeps below its letters), plus `-delta`.
const clipped = (delta, { axis = 'width' } = {}) => (axis === 'width'
  ? `<div class="nom" style="overflow: hidden; white-space: nowrap; font: 16px/1.5 sans-serif"><span style="display: inline-block">Fiduciaire et Gérance du Léman SA</span></div>
    <script>
      const box = document.querySelector('.nom');
      box.style.width = \`\${box.firstElementChild.getBoundingClientRect().width + ${delta}}px\`;
    </script>`
  : `<div class="nom" style="overflow: hidden; width: 200px; font: 16px/24px sans-serif">Fiduciaire et Gérance<br>du Léman SA</div>
    <script>
      const box = document.querySelector('.nom');
      const range = document.createRange();
      range.selectNodeContents(box.lastChild);
      const line = range.getBoundingClientRect();
      box.style.height = \`\${line.bottom - box.getBoundingClientRect().top - line.height / 4 + ${delta}}px\`;
    </script>`);

test('texte-coupe: at 390 and 1366 px, a text that a box clips across by 1 px, or down by 1 px past a quarter of its line, is reported', async (t) => {
  for (const width of [390, 1366]) {
    for (const axis of ['width', 'height']) {
      await fourLimits(t, 'texte-coupe', { violation: clipped(-20, { axis }), pass: clipped(40, { axis }), exact: clipped(0, { axis }), past: clipped(-1, { axis }) }, { width });
    }
    assert.deepEqual(await screenRule(t, 'texte-coupe', clipped(-80), { width }), ['texte-coupe span « Fiduciaire et Gérance du Léman SA »'], `à ${width} px`);
  }
  const [finding] = (await run(t, { components: {}, selecteurs: {}, width: 1366, pages: [clipped(-80)], all: true })).findings
    .filter(({ rule }) => rule === 'texte-coupe');
  assert.match(finding.message, /^texte coupé à 1366 px de large : /);
});

// The name of the company in the brand of a screen (.gaia-brand), under an apparence: in a box of the given
// width that clips it on `lines` lines with an ellipsis (one line: without wrapping), after its logo if `logo`.
const brandName = (apparence, { width, lines, logo = false }) => `<header class="gaia-brand" style="width: ${width}px; font: 600 20px/1.2 sans-serif">
  ${logo ? `<img src="${shownLogo(apparence).url}" alt="" style="height: 44px">` : ''}
  <span style="display: block; overflow: hidden; ${lines === 1
    ? 'white-space: nowrap; text-overflow: ellipsis'
    : `display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: ${lines}; overflow-wrap: break-word`}">${apparence.entreprise}</span></header>`;
const gris = apparences.find((apparence) => apparence.nom === 'Gris');

test('texte-coupe: the name of the company may end in « … » only when it needs to, on two full lines on a computer, on one line without a logo on a phone', async (t) => {
  const brand = (apparence, width, layout, options) => screenRule(t, 'texte-coupe', brandName(apparence, layout), { apparence, width, ...options });
  const name = (apparence) => [`texte-coupe span « ${apparence.entreprise} »`];
  // On a computer: two full lines, then « … », is silent; one line while a second had room, reported.
  assert.deepEqual(await brand(gris, 1366, { width: 150, lines: 2 }), [], 'deux lignes pleines');
  assert.deepEqual(await brand(gris, 1366, { width: 150, lines: 1 }), name(gris), 'une ligne sur ordinateur');
  assert.deepEqual(await brand(gris, 1366, { width: 150, lines: 3 }), [], 'rien de coupé');
  // On a phone: one full line without a logo is silent; with the logo beside it, or on two lines, reported.
  assert.deepEqual(await brand(gris, 390, { width: 150, lines: 1 }), [], 'une ligne sur téléphone');
  assert.deepEqual(await brand(gris, 390, { width: 150, lines: 2 }), name(gris), 'deux lignes sur téléphone');
  assert.deepEqual(await brand(jaune, 390, { width: 120, lines: 1, logo: true }), name(jaune), 'avec le logo sur téléphone');
  // Elsewhere, the same name clipped the same way stays a clipped text.
  assert.deepEqual(await screenRule(t, 'texte-coupe', brandName(gris, { width: 150, lines: 2 }).replace('gaia-brand', 'carte'),
    { apparence: gris, width: 1366 }), name(gris), 'hors de la marque');
});

test('texte-coupe: an ellipsis, a disabled control and the edge of the screen clip a text; a region that scrolls, a tight line, a hidden or exempted text do not', async (t) => {
  const tucked = 'position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap';
  assert.deepEqual(await screenRule(t, 'texte-coupe', `
    <style>body { overflow-x: hidden }</style>
    <p style="width: 100px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis">Points de suspension au bout</p>
    <button disabled style="width: 60px; overflow: hidden; white-space: nowrap">Bouton désactivé</button>
    <p style="margin-left: 300px; white-space: nowrap">Coupé par le bord de l’écran, qui ne défile pas</p>
    <div style="width: 100px; overflow-x: auto; white-space: nowrap">Une région qui défile d’elle-même</div>
    <button style="height: 16px; overflow: hidden; font: 16px/1 sans-serif; padding: 0; border: 0">Interligne serré</button>
    <p style="width: 100px; overflow: hidden; white-space: nowrap; visibility: hidden">Invisible et coupé</p>
    <p style="${tucked}">Pour lecteur d’écran</p>
    <p class="carte" style="width: 100px; overflow: hidden; white-space: nowrap">Exempté et coupé</p>`,
  { exceptions: [{ selecteur: '.carte', raison: 'Aspect imposé.' }] }), [
    'texte-coupe p « Points de suspension au bout »',
    'texte-coupe button « Bouton désactivé »',
    'texte-coupe p « Coupé par le bord de l’écran, qui ne déf… »',
  ]);
});

// A page pushed aside, past the edge of the screen: one text the edge cuts, one its own box cuts. `reach` says
// how the page is out of reach (inert, hidden from assistive technologies) and `box` is what lies above it.
const pushedPage = (reach, box = '') => `
  <style>body { overflow-x: clip }</style>
  ${box}
  <div ${reach} style="translate: 326px 0">
    <p style="white-space: nowrap">Une page poussée de côté par un tiroir</p>
    <p style="width: 100px; overflow: hidden; white-space: nowrap">Coupé par sa boîte sous le tiroir</p>
  </div>`;
const drawerBox = (attributes) => `<div ${attributes} aria-label="Navigation" style="position: fixed; inset: 0 64px 0 0; background: #FFFFFF"></div>`;
const cutByItsBox = ['texte-coupe p « Coupé par sa boîte sous le tiroir »'];
const cutByBoth = ['texte-coupe p « Une page poussée de côté par un tiroir »', ...cutByItsBox];

test('texte-coupe: the edge of the screen does not clip the text of a page pushed aside under an open modal box, out of reach; a box of that page still does', async (t) => {
  for (const reach of ['inert', 'aria-hidden="true"']) {
    for (const box of ['role="dialog"', 'role="alertdialog"', 'role="dialog" aria-modal="true"']) {
      assert.deepEqual(await screenRule(t, 'texte-coupe', pushedPage(reach, drawerBox(box))), cutByItsBox, `${reach}, ${box}`);
    }
  }
  // Within reach, the same page is cut by the edge of the screen, under a box or not.
  assert.deepEqual(await screenRule(t, 'texte-coupe', pushedPage('')), cutByBoth);
  assert.deepEqual(await screenRule(t, 'texte-coupe', pushedPage('', drawerBox('role="dialog"'))), cutByBoth);
});

test('texte-coupe: without a modal box open above it, a text that is inert or only hidden from assistive technologies is clipped by the edge of the screen as any other', async (t) => {
  for (const reach of ['aria-hidden="true"', 'inert']) {
    // No box at all: a text one sees, hidden from a screen reader (initials, a decoration), is cut as it looks.
    assert.deepEqual(await screenRule(t, 'texte-coupe', pushedPage(reach)), cutByBoth, `${reach}, sans boîte`);
    // A box that is not open, or is itself out of reach, holds nothing under it.
    assert.deepEqual(await screenRule(t, 'texte-coupe', pushedPage(reach, drawerBox('role="dialog" hidden'))), cutByBoth, `${reach}, boîte fermée`);
    assert.deepEqual(await screenRule(t, 'texte-coupe', pushedPage(reach, drawerBox('role="dialog" inert'))), cutByBoth, `${reach}, boîte hors d’atteinte`);
    // Nor does a box that is not a modal one: a region, a menu.
    assert.deepEqual(await screenRule(t, 'texte-coupe', pushedPage(reach, drawerBox('role="region"'))), cutByBoth, `${reach}, une région`);
  }
  // A text hidden from assistive technologies inside the open box itself is not under it.
  assert.deepEqual(await screenRule(t, 'texte-coupe', `
    <style>body { overflow-x: clip }</style>
    <div role="dialog" aria-label="Navigation"><p aria-hidden="true" style="margin-left: 300px; white-space: nowrap">Coupé dans la boîte elle-même</p></div>`),
  ['texte-coupe p « Coupé dans la boîte elle-même »']);
});

// A button on white under forced colours, drawn with the given style.
const forcedButton = (style) => `<button style="background: #FFFFFF; color: #0F1115; ${style}">Envoyer</button>`;

test('couleurs-forcees: under forced colours, a button or field without a visible border is reported', async (t) => {
  const kept = 'forced-color-adjust: none; border: 1px solid';
  await fourLimits(t, 'couleurs-forcees', {
    violation: forcedButton('border: 0'),
    pass: forcedButton('border: 1px solid #263E6C'),
    exact: forcedButton(`${kept} ${steps.marque.exact}`),
    past: forcedButton(`${kept} ${steps.marque.past}`),
  }, { forcedColours: true });
  const tucked = 'position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0)';
  assert.deepEqual(await screenRule(t, 'couleurs-forcees', `
    ${forcedButton('border: 0; box-shadow: 0 0 0 1px #8A92A0')}
    <button style="border: 1px solid transparent">Contour transparent</button>
    <input aria-label="Nom" style="border: 0; background: #F1F4F8">
    <input aria-label="Courriel" style="border: 0; border-bottom: 1px solid #C3CCD7">
    <label><span style="${tucked}"><input type="checkbox"></span><span style="display: inline-block; width: 18px; height: 18px; border: 1px solid #C3CCD7"></span> Case dessinée</label>
    <label><span style="${tucked}"><input type="checkbox"></span><span style="display: inline-block; width: 18px; height: 18px; background: #C3CCD7"></span> Case sans contour</label>
    <a href="/aide">Lien sans contour</a>
    <div style="display: flex; border: 1px solid #C3CCD7"><input aria-label="Adresse e-mail" style="border: 0"><button style="border: 1px solid #C3CCD7">Modifier</button></div>
    <div style="border: 1px solid #C3CCD7; padding: 40px"><input aria-label="Dans une carte" style="border: 0"></div>`, { forcedColours: true }), [
    'couleurs-forcees button « Envoyer »',
    'couleurs-forcees input « Nom »',
    'couleurs-forcees input « Dans une carte »',
    'couleurs-forcees label « Case sans contour »',
  ]);
});

test('couleurs-forcees: a hidden, disabled or exempted control is silent', async (t) => {
  assert.deepEqual(await screenRule(t, 'couleurs-forcees', `
    <button style="border: 0; display: none">Absent</button>
    <button style="border: 0; visibility: hidden">Invisible</button>
    <button style="border: 0" disabled>Désactivé</button>
    <button class="google" style="border: 0">Google</button>`,
  { forcedColours: true, exceptions: [{ selecteur: '.google', raison: 'Aspect imposé par Google.' }] }), []);
});

test('couleurs-forcees: a read-only field the keyboard reaches is a control; one out of its reach is not', async (t) => {
  const readOnly = (name, attributes = '') => `<input aria-label="${name}" value="ada@example.test" readonly ${attributes} style="border: 0; background: #F1F4F8">`;
  assert.deepEqual(await screenRule(t, 'couleurs-forcees', `
    ${readOnly('Lecture seule au clavier')}
    ${readOnly('Lecture seule hors du clavier', 'tabindex="-1"')}`, { forcedColours: true }), [
    'couleurs-forcees input « Lecture seule au clavier »',
  ]);
});

// A pictogram of 18 px, drawn in the colour of its text as those of @gaia/ui are, with the given class and style.
const pictogram = (name, style = '', shape = 'fill="none" stroke="currentColor"') => `<svg class="${name}" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" style="${style}">
  <path d="M5 12.5l4.5 4.5L19 7.5" ${shape} stroke-width="1.5"/></svg>`;

test('couleurs-forcees: a pictogram in a colour of its own is reported; in the colour of the text beside it, in Highlight or under forced-color-adjust: none, it is silent', async (t) => {
  const page = `<div style="color: #0F1115">
    <p>${pictogram('rouge', 'color: #D4574E')} Erreur</p>
    <p>${pictogram('trait-nuit', '', 'fill="#263E6C" stroke="#263E6C"')} Invitation prête</p>
    <p>${pictogram('texte')} Information</p>
    <p>${pictogram('herite', 'color: inherit')} Information</p>
    <a href="/espaces" style="color: #263E6C">${pictogram('lien')} Espaces</a>
    <button style="border: 1px solid; color: #5B6270">${pictogram('bouton')} Actualiser</button>
    <p>${pictogram('selection', 'color: Highlight')} Modèle choisi</p>
    <p style="forced-color-adjust: none">${pictogram('garde', 'color: #D4574E')} Aperçu de couleur</p>
    <p>${pictogram('garde-lui-meme', 'color: #D4574E; forced-color-adjust: none')} Logo</p>
    <p>${pictogram('absent', 'color: #D4574E; display: none')} Absent</p>
    <p class="google">${pictogram('exempte', 'color: #D4574E')} Google</p>
  </div>`;
  const exceptions = [{ selecteur: '.google', raison: 'Aspect imposé par Google.' }];
  assert.deepEqual(await screenRule(t, 'couleurs-forcees', page, { forcedColours: true, exceptions }),
    ['couleurs-forcees svg.rouge', 'couleurs-forcees svg.trait-nuit']);
  // In the dark theme of the system, the text is white on black. The borders are measured against a white
  // page, as the command renders it: only the pictograms are compared here.
  const dark = await screenRule(t, 'couleurs-forcees', page, { forcedColours: true, colorScheme: 'dark', exceptions });
  assert.deepEqual(dark.filter((finding) => finding.includes(' svg.')), ['couleurs-forcees svg.rouge', 'couleurs-forcees svg.trait-nuit']);
  assert.deepEqual(await screenRule(t, 'couleurs-forcees', page, { exceptions }), [], 'hors couleurs forcées');
});

test('couleurs-forcees: a finding on a pictogram names the colour found and the colour of the text beside it', async (t) => {
  const { findings } = await run(t, {
    components: {}, selecteurs: {}, all: true, forcedColours: true,
    pages: [`<p style="color: #0F1115">${pictogram('rouge', 'color: #D4574E')} Erreur</p>`],
  });
  assert.equal(findings.length, 1, JSON.stringify(findings));
  const [{ rule, element, found, expected, message, box }] = findings;
  assert.deepEqual({ rule, element, found, expected }, { rule: 'couleurs-forcees', element: 'svg.rouge', found: '#D4574E', expected: '#000000' });
  assert.deepEqual({ width: box.width, height: box.height }, { width: 18, height: 18 });
  assert.match(message, /pictogramme en #D4574E.*couleur du texte à côté \(#000000\).*Highlight/);
});

test('couleurs-forcees: under forced colours only this rule applies; otherwise it does not', async (t) => {
  const page = `<div style="width: 600px"><p style="color: #C3CCD7">Pâle</p>
    <input aria-label="Adresse" aria-invalid="true"><button class="piece" style="border: 0; background: #F1F4F8">Envoyer</button></div>`;
  const design = { components: { piece: { backgroundColor: '{colors.blanc}' } }, selecteurs: { piece: ['.piece'] }, width: 390, pages: [page], all: true };
  const forced = (await run(t, { ...design, forcedColours: true })).findings.map((finding) => finding.rule);
  assert.deepEqual([...new Set(forced)], ['couleurs-forcees']);
  const usual = (await run(t, design)).findings.map((finding) => finding.rule);
  assert.ok(!usual.includes('couleurs-forcees'), JSON.stringify(usual));
  for (const rule of ['fond', 'sans-fiche', 'contraste-texte', 'erreur-sans-phrase', 'debordement']) assert.ok(usual.includes(rule), rule);
});

// A text of one to three lines.
const linesOf = (count) => ['Impossible d’actualiser.', 'Les dernières données', 'sont affichées.'].slice(0, count).join('<br>');

// An encadré as @gaia/ui draws it: a pictogram of 18 px, then its text of `lines` lines. With `delta`, the
// middle of the pictogram is put `delta` px below the middle of the first line of the text, as the page
// itself measures it, whatever the font of the machine; without, the encadré lays it out with `align`.
const encadre = ({ delta, lines = 3, align = 'flex-start', icon = 'flex: none', text = linesOf(lines) } = {}) => `
  <p class="encadre" style="display: flex; align-items: ${align}; gap: 8px; width: 300px; padding: 10px 14px; font: 14px/1.5 sans-serif">
    ${pictogram('alerte', icon)}<span>${text}</span></p>
  ${delta === undefined ? '' : `<script>
    const range = document.createRange();
    const text = document.querySelector('.encadre span').firstChild;
    range.setStart(text, 0);
    range.setEnd(text, 1);
    const line = range.getClientRects()[0];
    const icon = document.querySelector('.encadre svg');
    const box = icon.getBoundingClientRect();
    icon.style.marginTop = \`\${line.top + line.height / 2 - (box.top + box.height / 2) + ${delta}}px\`;
  </script>`}`;

test('pictogramme-ligne: a pictogram before a text whose middle is more than 1 px from the middle of the first line is reported', async (t) => {
  for (const sign of [1, -1]) {
    await fourLimits(t, 'pictogramme-ligne', {
      violation: encadre({ delta: 4 * sign }), pass: encadre({ delta: 0 }), exact: encadre({ delta: sign }), past: encadre({ delta: 1.25 * sign }),
    });
  }
  // Centred on its three lines, it is one line too low; on one line, the middle of the text is that of its first line.
  assert.deepEqual(await screenRule(t, 'pictogramme-ligne', encadre({ align: 'center' })), ['pictogramme-ligne svg.alerte']);
  assert.deepEqual(await screenRule(t, 'pictogramme-ligne', encadre({ align: 'center', lines: 1 })), []);
  for (const lines of [1, 3]) assert.deepEqual(await screenRule(t, 'pictogramme-ligne', encadre({ delta: 0, lines }), { width: 1366 }), [], `${lines} ligne(s), à 1366 px`);
});

test('pictogramme-taille: a pictogram before a text that its box shrinks is reported; one that keeps its size is silent', async (t) => {
  // Without `flex: none`, a text too long for its line takes the width of the pictogram.
  const long = 'Impossible d’actualiser les crédits. Les dernières données disponibles sont affichées.';
  const shrunk = encadre({ icon: '', text: long });
  assert.deepEqual(await screenRule(t, 'pictogramme-taille', shrunk), ['pictogramme-taille svg.alerte']);
  assert.deepEqual(await screenRule(t, 'pictogramme-taille', encadre({ icon: 'flex: none', text: long })), []);
  assert.deepEqual(await screenRule(t, 'pictogramme-taille', encadre({ icon: '', lines: 1 })), [], 'un texte court ne rétrécit rien');
  const { findings } = await run(t, { components: {}, selecteurs: {}, all: true, width: 390, pages: [shrunk] });
  const [{ found, expected, message }] = findings.filter((finding) => finding.rule === 'pictogramme-taille');
  assert.equal(expected, '18px × 18px');
  assert.match(found, /^[\d.]+px × 18px$/);
  assert.ok(Number.parseFloat(found) < 18, found);
  assert.match(message, /pictogramme rétréci devant le texte « Impossible d’actualiser les crédits\. Les… »/);
});

test('pictogramme-taille: the page is left as it was', async (t) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 768 } });
  t.after(() => page.close());
  await page.setContent(`<!doctype html>${encadre({ icon: 'color: #D4574E', text: 'Impossible d’actualiser les crédits. Les dernières données disponibles sont affichées.' })}${encadre({ icon: '' })}`);
  const before = await page.content();
  await screenCheck(loadDesign(designRoot(t, { components: {}, selecteurs: {} }))).inspect(page, gaiaParDefaut);
  assert.equal(await page.content(), before);
});

// A heading of `lines` lines followed by the ⓘ button of @gaia/ui, 32 px high, laid out with `align`.
const headingInfo = ({ align, lines = 1, margin = '0' }) => `<div style="display: flex; align-items: ${align}; gap: 6px; width: 300px">
  <h3 style="font: 600 19px/1.3 sans-serif">${linesOf(lines)}</h3>
  <button class="gaia-info-button" aria-label="Informations" style="flex: none; width: 32px; height: 32px; padding: 0; border: 0; margin-top: ${margin}">${pictogram('info')}</button></div>`;

test('pictogramme-ligne: the ⓘ button that follows a heading is measured against the first line of the heading', async (t) => {
  // 19 px at 1.3 is a line of 24.7 px: a button of 32 px sits 3.65 px above it to share its middle.
  assert.deepEqual(await screenRule(t, 'pictogramme-ligne', headingInfo({ align: 'flex-start', margin: '-3.65px' })), []);
  assert.deepEqual(await screenRule(t, 'pictogramme-ligne', headingInfo({ align: 'flex-start', margin: '-3.65px', lines: 2 })), []);
  assert.deepEqual(await screenRule(t, 'pictogramme-ligne', headingInfo({ align: 'center' })), []);
  assert.deepEqual(await screenRule(t, 'pictogramme-ligne', headingInfo({ align: 'center', lines: 2 })), ['pictogramme-ligne button.gaia-info-button « Informations »']);
  assert.deepEqual(await screenRule(t, 'pictogramme-ligne', headingInfo({ align: 'flex-start' })), ['pictogramme-ligne button.gaia-info-button « Informations »']);
});

test('pictogramme-ligne: a pictogram inside a control, hidden, exempted, or whose text does not start beside it is silent', async (t) => {
  const off = 'display: flex; align-items: flex-start; gap: 8px; width: 300px; font: 14px/1.5 sans-serif';
  const high = pictogram('alerte', 'flex: none; margin-top: -6px');
  assert.deepEqual(await screenRule(t, 'pictogramme-ligne', `
    <p class="temoin" style="${off}">${high}<span>Témoin</span></p>
    <button style="${off}; border: 1px solid">${high}<span>Actualiser</span></button>
    <a href="/espaces" style="${off}">${high}<span>Espaces</span></a>
    <p style="${off}; display: none">${high}<span>Absent</span></p>
    <p class="google" style="${off}">${high}<span>Google</span></p>
    <div style="display: grid; justify-items: center; width: 300px; font: 14px/1.5 sans-serif">${high}<p>Aucun espace : le texte est sous le pictogramme.</p></div>
    <p style="${off}"><span>Limite atteinte</span>${high}</p>`,
  { exceptions: [{ selecteur: '.google', raison: 'Aspect imposé par Google.' }] }), ['pictogramme-ligne svg.alerte']);
});

// A page `height` px tall, on nuit, with a button at the bottom that shows a border under forced colours only:
// a transparent one, which they draw. Open on a phone, as the command opens it, under forced colours or not.
async function nuitPage(t, height, { forcedColours = true } = {}) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  t.after(() => page.close());
  if (forcedColours) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  await page.setContent(`<!doctype html><style>* { box-sizing: border-box; margin: 0; }</style>
    <div style="display: flex; align-items: end; height: ${height}px; padding: 24px; background: #263E6C">${forcedButton('border: 1px solid transparent')}</div>`);
  return page;
}

// The size of a capture, and how many of its pixels are exactly the given colour, from the given row of the
// image on, read in Chromium.
async function pixelsOf(t, file, hex, { from = 0 } = {}) {
  const page = await browser.newPage();
  t.after(() => page.close());
  return page.evaluate(async ({ data, rgb, from }) => {
    const bitmap = await createImageBitmap(new Blob([Uint8Array.fromBase64(data)], { type: 'image/png' }));
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
    context.drawImage(bitmap, 0, 0);
    const pixels = context.getImageData(0, from, bitmap.width, bitmap.height - from).data;
    let count = 0;
    for (let index = 0; index < pixels.length; index += 4) {
      if (pixels[index] === rgb[0] && pixels[index + 1] === rgb[1] && pixels[index + 2] === rgb[2]) count += 1;
    }
    return { width: bitmap.width, height: bitmap.height, count };
  }, { data: readFileSync(file).toString('base64'), rgb: [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16)), from });
}

// A screen 844 px tall at 390 px, captured at two image pixels per page pixel: a page exactly as tall fits it.
test('couleurs-forcees: a page taller than the screen is captured and inspected under forced colours, before and after its capture, as one that fits', async (t) => {
  const check = screenCheck(loadDesign(designRoot(t, { components: {}, selecteurs: {} })));
  const folder = mkdtempSync(join(tmpdir(), 'gaia check-design-screen-capture-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  for (const [height, shown] of [[844, 844], [2000, 2000]]) {
    const page = await nuitPage(t, height);
    const found = async () => (await check.inspect(page, gaiaParDefaut, { forcedColours: true })).map((finding) => `${finding.rule} ${finding.element}`);
    assert.deepEqual(await found(), [], `${height} px, avant la capture`);
    const file = join(folder, `${height}.png`);
    await capturePage(page, file, { forcedColours: true });
    assert.deepEqual(await found(), [], `${height} px, après la capture`);
    assert.deepEqual(await pixelsOf(t, file, '#263E6C'), { width: 780, height: shown * 2, count: 0 }, `${height} px, capture`);
    // The button, at the bottom of the page, is drawn on the capture in the text colour of forced colours.
    assert.ok((await pixelsOf(t, file, '#000000', { from: (shown - 100) * 2 })).count > 0, `${height} px, bas de la capture`);
  }
});

test('couleurs-forcees: a page not under forced colours in their pass, or under them in another, stops the inspection', async (t) => {
  const check = screenCheck(loadDesign(designRoot(t, { components: {}, selecteurs: {} })));
  const off = await nuitPage(t, 600, { forcedColours: false });
  await assert.rejects(check.inspect(off, gaiaParDefaut, { forcedColours: true }), /^Error: la page n’est pas en couleurs forcées, alors que ce passage l’est ; /);
  const on = await nuitPage(t, 600);
  await assert.rejects(check.inspect(on, gaiaParDefaut), /^Error: la page est en couleurs forcées, alors que ce passage ne l’est pas ; /);
  // A capture beyond the screen leaves a page that still matches (forced-colors: active), but no longer
  // paints them.
  const dropped = await nuitPage(t, 2000);
  await dropped.screenshot({ fullPage: true });
  await assert.rejects(check.inspect(dropped, gaiaParDefaut, { forcedColours: true }),
    /^Error: la page n’est pas en couleurs forcées, alors que ce passage l’est : elle répond encore à \(forced-colors: active\), mais ne les applique plus ; /,
    'Chromium garde peut-être maintenant les couleurs forcées après une capture au-delà de l’écran : ce cas ne se reproduit plus ainsi');
});

// The rules of the logo, tested on their own; the tests above leave them out.
const logoRules = ['logo-contraste', 'logo-proportions', 'logo-place', 'logo-echec'];

const rouge = apparences.find((apparence) => apparence.nom === 'Rouge');

// An apparence whose logo, at a fictitious address, is the given SVG drawing, or fails to load (null).
const withLogo = (svg, apparence = rouge) => ({ ...apparence, logo: { url: `${logoOrigin}/essai.svg`, svg } });

// A logo of the given size, drawing the given shapes.
const drawing = (shapes, { width = 240, height = 96 } = {}) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${shapes}</svg>`;
// A logo all in one colour.
const filled = (colour) => drawing(`<rect width="240" height="96" fill="${colour}"/>`);

// The bar of an espace on white: its logo, drawn with the given style, and its name.
const bar = (apparence, { style = 'height: 44px', around = 'background: #FFFFFF' } = {}) =>
  `<header class="barre" style="display: flex; align-items: center; gap: 14px; padding: 12px; ${around}">${apparence.logo
    ? `<img src="${shownLogo(apparence).url}" alt="" style="${style}">` : ''}<span>${apparence.entreprise}</span></header>`;

// The findings of the rules of the logo for one static page, under `apparence`, as « rule element »; only
// those of `rule`, if given.
async function logoFindings(t, apparence, body = bar(apparence), { rule, ...design } = {}) {
  const { findings } = await run(t, { components: {}, selecteurs: {}, ...design, apparence, pages: [body], all: true });
  return findings.filter((finding) => (rule ? [rule] : logoRules).includes(finding.rule)).map((finding) => `${finding.rule} ${finding.element}`);
}

test('logo-contraste: a logo whose clearest pixels stay below 3:1 against the bar is reported', async (t) => {
  for (const [label, colour, reported] of [['violation', '#FFFFFF', true], ['pass', '#0F1115', false],
    ['exact', steps.marque.exact, false], ['past', steps.marque.past, true]]) {
    const found = await logoFindings(t, withLogo(filled(colour)), undefined, { rule: 'logo-contraste' });
    assert.equal(found.length, reported ? 1 : 0, `${label} (${colour}) : ${JSON.stringify(found)}`);
  }
});

test('logo-contraste: a finding names the logo, its clearest pixels against the bar, the ratio found and the ratio expected', async (t) => {
  const { findings } = await run(t, { components: {}, selecteurs: {}, all: true, apparence: withLogo(filled(steps.marque.past)),
    pages: [bar(withLogo(filled(steps.marque.past)))] });
  assert.deepEqual(findings.filter((finding) => finding.rule === 'logo-contraste').map(({ message, ...finding }) => finding), [{
    rule: 'logo-contraste', element: `img ${logoOrigin}/essai.svg`, apparence: 'Rouge', found: '#00A6A6 sur #FFFFFF (2,99:1)', expected: '3:1',
  }]);
});

test('logo-contraste: transparent pixels are ignored, a pale shape is not saved by a dark one too faint to see', async (t) => {
  const margins = (colour) => drawing(`<rect x="80" y="24" width="80" height="48" fill="${colour}"/>`);
  assert.deepEqual(await logoFindings(t, withLogo(margins('#0F1115')), undefined, { rule: 'logo-contraste' }), [], 'marges transparentes, forme sombre');
  assert.equal((await logoFindings(t, withLogo(margins('#FFFFFF')), undefined, { rule: 'logo-contraste' })).length, 1, 'marges transparentes, forme blanche');
  const faint = drawing('<rect width="240" height="96" fill="#FFFFFF"/><rect width="240" height="96" fill="#0F1115" fill-opacity="0.1"/>');
  assert.equal((await logoFindings(t, withLogo(faint), undefined, { rule: 'logo-contraste' })).length, 1, 'voile sombre à 10 %');
  // The bar is that behind the logo: a dark bar makes a white logo readable.
  assert.deepEqual(await logoFindings(t, withLogo(filled('#FFFFFF')), bar(withLogo(filled('#FFFFFF')), { around: 'background: #0F1115' }), { rule: 'logo-contraste' }), []);
});

test('logo: under the five apparences, the white logo of Rouge is reported for its contrast and the failing logo of Gris for its hole', async (t) => {
  const found = {};
  for (const apparence of apparences) found[apparence.nom] = (await logoFindings(t, apparence)).map((finding) => finding.split(' ')[0]);
  assert.deepEqual(found, { 'Gaia par défaut': [], Jaune: [], 'Presque noir': [], Rouge: ['logo-contraste'], Gris: ['logo-echec'] });
});

test('logo-echec: a logo that fails to load and still takes room is reported; one that takes none is silent', async (t) => {
  const failing = withLogo(null);
  const inline = (style) => `<div class="barre" style="padding: 12px"><img src="${failing.logo.url}" alt="" style="display: inline-block; ${style}"><span>Nom</span></div>`;
  for (const [label, body, reported] of [
    ['violation : place réservée', bar(failing), true],
    ['violation : icône d’image cassée', bar(failing).replace(' alt=""', ''), true],
    ['pass : masqué', bar(failing, { style: 'display: none' }), false],
    ['exact : aucune place', inline('width: 0; height: 0'), false],
    ['past : un pixel', inline('width: 1px; height: 0'), true],
    ['past : une marge d’un pixel', inline('width: 0; height: 0; margin-right: 1px'), true],
    ['past : l’écart de la barre avec le nom', bar(failing, { style: 'width: 0; height: 0' }), true],
    ['invisible, sa place réservée', bar(failing, { style: 'height: 44px; visibility: hidden' }), true],
  ]) {
    const found = await logoFindings(t, failing, body);
    assert.deepEqual(found, reported ? [`logo-echec img ${logoOrigin}/essai.svg`] : [], label);
  }
});

test('logo-echec: a finding names the logo, the room it takes and what is expected', async (t) => {
  const failing = withLogo(null);
  const { findings } = await run(t, { components: {}, selecteurs: {}, all: true, apparence: failing,
    pages: [bar(failing, { style: 'width: 40px; height: 44px' })] });
  assert.deepEqual(findings.filter((finding) => finding.rule === 'logo-echec').map(({ message, ...finding }) => finding), [{
    rule: 'logo-echec', element: `img ${logoOrigin}/essai.svg`, apparence: 'Rouge', found: '40 × 44 px, écart de 14 px avec ses voisins', expected: 'aucune place',
  }]);
  assert.match(findings.find((finding) => finding.rule === 'logo-echec').message, /ne se charge pas/);
});

// A dark logo of 240 × 96, which reads on white: only its size and place are in question.
const dark = withLogo(filled('#0F1115'));
// The logo in a bar of 300 px, with its padding of 12 px, drawn with the given style.
const narrowBar = (style) => `<div class="barre" style="width: 300px; padding: 12px; background: #FFFFFF"><img src="${dark.logo.url}" alt="" style="display: block; ${style}"></div>`;

test('logo-proportions: a logo drawn with other proportions than its own, by half a pixel past its shorter side, is reported', async (t) => {
  for (const [label, style, reported] of [['violation', 'width: 200px; height: 44px', true], ['pass', 'height: 44px', false],
    ['exact', 'width: 110px; height: 44.5px', false], ['past', 'width: 110px; height: 45px', true],
    ['contain', 'width: 200px; height: 44px; object-fit: contain', false], ['scale-down', 'width: 200px; height: 44px; object-fit: scale-down', false]]) {
    const found = await logoFindings(t, dark, bar(dark, { style }));
    assert.deepEqual(found, reported ? [`logo-proportions img ${logoOrigin}/essai.svg`] : [], `${label} (${style})`);
  }
  // A tall logo is measured on its width.
  const tall = withLogo(drawing('<rect width="96" height="240" fill="#0F1115"/>', { width: 96, height: 240 }));
  assert.deepEqual(await logoFindings(t, tall, bar(tall, { style: 'width: 40px; height: 100px' })), [], 'haut, 40 × 100');
  assert.equal((await logoFindings(t, tall, bar(tall, { style: 'width: 41px; height: 100px' }))).length, 1, 'haut, 41 × 100');
});

test('logo-place: a logo larger than its place, past the bar by more than half a pixel or cut in its own box, is reported', async (t) => {
  for (const [label, style, reported] of [['violation', 'width: 600px', true], ['pass', 'width: 200px', false],
    ['exact', 'width: 288.5px', false], ['past', 'width: 289px', true],
    ['cover', 'width: 100px; height: 100px; object-fit: cover', true], ['none', 'width: 100px; height: 44px; object-fit: none', true],
    ['décalé', 'width: 240px; height: 96px; object-fit: none; object-position: 10px 0', true]]) {
    const found = await logoFindings(t, dark, narrowBar(style));
    assert.deepEqual(found, reported ? [`logo-place img ${logoOrigin}/essai.svg`] : [], `${label} (${style})`);
  }
});

test('logo-proportions, logo-place: a finding names the size found and the size expected', async (t) => {
  const { findings } = await run(t, { components: {}, selecteurs: {}, all: true, apparence: dark,
    pages: [bar(dark, { style: 'width: 200px; height: 44px' }), narrowBar('width: 600px; height: 240px')] });
  assert.deepEqual(findings.filter((finding) => logoRules.includes(finding.rule)).map(({ message, ...finding }) => finding), [{
    rule: 'logo-proportions', element: `img ${logoOrigin}/essai.svg`, apparence: 'Rouge', found: '200 × 44 px', expected: '200 × 80 px (proportions 240 × 96)',
  }, {
    rule: 'logo-place', element: `img ${logoOrigin}/essai.svg`, apparence: 'Rouge', found: 'dépasse sa place de 312 px', expected: 'dans sa place, entier',
  }]);
});

test('logo: a hidden or exempted logo, transparent margins and a page without the logo of the espace are silent', async (t) => {
  const pale = withLogo(filled('#FFFFFF'));
  for (const [label, apparence, body, design] of [
    ['masqué', pale, bar(pale, { style: 'display: none' })],
    ['invisible', pale, bar(pale, { style: 'width: 200px; height: 44px; visibility: hidden' })],
    ['transparent', pale, bar(pale, { style: 'width: 200px; height: 44px; opacity: 0' })],
    ['exempté', pale, bar(pale, { style: 'width: 200px; height: 44px' }), { exceptions: [{ selecteur: '.barre img', raison: 'Logo fourni tel quel.' }] }],
    ['exempté en échec', withLogo(null), bar(withLogo(null)), { exceptions: [{ selecteur: '.barre', raison: 'Barre fournie telle quelle.' }] }],
    ['marges transparentes', withLogo(drawing('<rect x="100" y="0" width="40" height="96" fill="#0F1115"/>')), null],
    ['Gaia par défaut, une autre image', gaiaParDefaut, `<img src="${pale.logo.url}" alt="" style="width: 200px; height: 44px">`],
  ]) {
    assert.deepEqual(await logoFindings(t, apparence, body ?? bar(apparence), design), [], label);
  }
});

test('logo-contraste: a logo white on white gives 1:1, a transparent one shows nothing, and a bar painted with an image is not measured', async (t) => {
  const white = withLogo(filled('#FFFFFF'));
  const found = async (apparence, body) => (await run(t, { components: {}, selecteurs: {}, all: true, apparence, pages: [body] }))
    .findings.filter((finding) => finding.rule === 'logo-contraste').map((finding) => finding.found);
  assert.deepEqual(await found(white, bar(white)), ['#FFFFFF sur #FFFFFF (1:1)']);
  const empty = withLogo(drawing(''));
  assert.deepEqual(await found(empty, bar(empty)), ['aucun pixel visible']);
  // What is behind cannot be told from an image: nothing is measured, as for a text.
  assert.deepEqual(await found(white, bar(white, { around: 'background: url(data:image/gif;base64,R0lGODlhAQABAAAAACw=) #0F1115' })), []);
  // A gradient is measured on its least favourable colour.
  assert.deepEqual(await found(white, bar(white, { around: 'background: linear-gradient(#0F1115, #FFFFFF)' })), ['#FFFFFF sur #FFFFFF (1:1)']);
});

// The bar of an espace whose logo is shown through a mask (#234): the image keeps the room of the logo, hidden;
// above it, an element of the given colour shows through the logo's shape.
const maskedBar = (apparence, colour) => `<header class="barre" style="display: flex; align-items: center; gap: 14px; padding: 12px; background: #FFFFFF">
  <span style="position: relative; display: block"><img src="${apparence.logo.url}" alt="" style="height: 44px; visibility: hidden">
  <span style="position: absolute; inset: 0; background: ${colour}; mask: url(&quot;${apparence.logo.url}&quot;) center / contain no-repeat"></span></span>
  <span>${apparence.entreprise}</span></header>`;

test('logo-contraste: a logo shown through a mask is measured at the colour of the mask, not at its own', async (t) => {
  const white = withLogo(filled('#FFFFFF'));
  assert.deepEqual(await logoFindings(t, white, maskedBar(white, '#D0453B'), { rule: 'logo-contraste' }), [], 'logo blanc à la couleur primaire');
  const dark = withLogo(filled('#0F1115'));
  assert.deepEqual(await logoFindings(t, dark, maskedBar(dark, '#F2F2F2'), { rule: 'logo-contraste' }),
    [`logo-contraste img ${logoOrigin}/essai.svg`], 'logo sombre montré en gris pâle');
  // Its proportions and its place are those of the image, which keeps the room of the logo.
  assert.deepEqual(await logoFindings(t, white, maskedBar(white, '#D0453B').replace('height: 44px', 'height: 44px; width: 44px'),
    { rule: 'logo-proportions' }), [`logo-proportions img ${logoOrigin}/essai.svg`]);
});

test('logo-contraste: a logo whose pixels the browser refuses to read stops the inspection', async (t) => {
  const check = screenCheck(loadDesign(designRoot(t, { components: {}, selecteurs: {} })));
  const page = await browser.newPage();
  t.after(() => page.close());
  // Served with the right to read it given to another origin only.
  await page.route(`${logoOrigin}/**`, (route) => route.fulfill({
    status: 200, contentType: 'image/svg+xml', headers: { 'Access-Control-Allow-Origin': 'https://autre.invalid' }, body: filled('#0F1115'),
  }));
  const apparence = withLogo(filled('#0F1115'));
  await page.setContent(bar(apparence));
  await assert.rejects(check.inspect(page, apparence), /pixels du logo .* n’ont pas pu être lus/);
});

test('runTasks with concurrency > 1 produces identical findings in identical order and identical finish() coverage as concurrency = 1 in Chromium', async (t) => {
  const root = designRoot(t, {
    components: {
      carte: { backgroundColor: '{colors.blanc}' },
      'carte-telephone': { backgroundColor: '{colors.blanc}' },
      absent: { backgroundColor: '{colors.blanc}' },
      futur: { prevue: true, backgroundColor: '{colors.blanc}' },
    },
    selecteurs: {
      carte: ['.carte'],
      absent: ['.absent'],
      futur: ['.futur'],
    },
    exceptions: [
      { selecteur: '.exempt', raison: 'Essai.' },
      { selecteur: '.inutilisee', raison: 'Jamais présente.' },
    ],
  });
  const header = loadDesign(root);
  const pages = [
    { label: 'écran a, repos, Gaia par défaut, 1366 px', width: 1366, delayMs: 80, body: '<div class="carte" style="background: #D4574E">A</div><button class="exempt">Ignoré</button>' },
    { label: 'écran b, repos, Gaia par défaut, 390 px', width: 390, delayMs: 10, body: '<div class="carte" style="background: #FFFFFF">B</div><button>Sans fiche</button>' },
    { label: 'écran c, repos, Gaia par défaut, 1366 px', width: 1366, delayMs: 40, body: '<div class="carte" style="background: #0F1115">C</div>' },
    { label: 'écran d, repos, Gaia par défaut, 1366 px', width: 1366, delayMs: 0, body: '<a href="/ok">Lien sans fiche</a>' },
  ];

  async function runWith(concurrency) {
    const check = screenCheck(header);
    const findings = await runTasks(pages, async (task, signal) => {
      signal?.throwIfAborted();
      const context = await browser.newContext({ viewport: { width: task.width, height: 768 } });
      try {
        if (task.delayMs) await new Promise((resolve) => setTimeout(resolve, task.delayMs));
        const page = await context.newPage();
        await page.setContent(`<!doctype html><style>* { box-sizing: border-box; margin: 0; }</style>${task.body}`);
        const found = await check.inspect(page, gaiaParDefaut);
        return found.map((finding) => ({ task: task.label, ...finding }));
      } finally {
        await context.close();
      }
    }, { concurrency });
    return { findings, finish: check.finish() };
  }

  const sequential = await runWith(1);
  const parallel = await runWith(3);

  assert.ok(sequential.findings.length > 0);
  assert.deepEqual(parallel.findings, sequential.findings);
  assert.deepEqual(parallel.finish, sequential.finish);
});

test('runTasks runs independent tasks concurrently and serializes espaceFictif tasks strictly after them while preserving order', async () => {
  let active = 0;
  let maxIndependentActive = 0;
  let overlapDuringSerial = false;
  let espaceFictifState = null;

  const tasks = [
    { label: 'écran a, repos, Gaia par défaut, 390 px', serial: false, delayMs: 40, finding: 'a' },
    { label: 'écran console avis, vide, Gaia par défaut, 390 px', serial: true, delayMs: 25, finding: 's1', mock: 'vide' },
    { label: 'écran b, repos, Gaia par défaut, 1366 px', serial: false, delayMs: 40, finding: 'b' },
    { label: 'écran console crédits, vide, Gaia par défaut, 1366 px', serial: true, delayMs: 15, finding: 's2', mock: 'sansCycle' },
    { label: 'écran c, repos, Gaia par défaut, 390 px', serial: false, delayMs: 40, finding: 'c' },
  ];

  const results = await runTasks(tasks, async (task) => {
    active += 1;
    try {
      if (task.serial) {
        if (active > 1 || espaceFictifState !== null) overlapDuringSerial = true;
        espaceFictifState = task.mock;
        await new Promise((resolve) => setTimeout(resolve, task.delayMs));
        if (active > 1 || espaceFictifState !== task.mock) overlapDuringSerial = true;
      } else {
        maxIndependentActive = Math.max(maxIndependentActive, active);
        if (espaceFictifState !== null) overlapDuringSerial = true;
        await new Promise((resolve) => setTimeout(resolve, task.delayMs));
      }
      return [task.finding];
    } finally {
      if (task.serial) espaceFictifState = null;
      active -= 1;
    }
  }, { concurrency: 3 });

  assert.equal(maxIndependentActive > 1, true, `expected concurrent independent execution, got max ${maxIndependentActive}`);
  assert.equal(overlapDuringSerial, false, 'serial espaceFictif task overlapped with another task');
  assert.equal(espaceFictifState, null, 'espaceFictif state should be reset after serial tasks');
  assert.deepEqual(results, ['a', 's1', 'b', 's2', 'c']);
});

test('runTasks aborts remaining tasks on first fatal error, awaits in-flight cleanup, and names the failing screen, state, pass, and width', async () => {
  const started = [];
  const settled = [];
  let inFlightSawAbort = false;

  const tasks = [
    { label: 'écran connexion, repos, Gaia par défaut, 390 px', mode: 'slow-in-flight' },
    { label: 'écran invitation, attente, Gaia par défaut, 1366 px', mode: 'fail' },
    { label: 'écran chat privé, repos, Gaia par défaut, 390 px', mode: 'queued' },
    { label: 'écran console avis, vide, Gaia par défaut, 390 px', serial: true, mode: 'queued-serial' },
  ];

  await assert.rejects(
    runTasks(tasks, async (task, signal) => {
      started.push(task.label);
      if (task.mode === 'fail') {
        await new Promise((resolve) => setTimeout(resolve, 10));
        throw new Error('l’état « attente » n’a pas été atteint');
      }
      const context = await browser.newContext();
      try {
        if (signal.aborted) {
          inFlightSawAbort = true;
          return [];
        }
        await new Promise((resolve) => {
          const timer = setTimeout(resolve, 5000);
          signal.addEventListener('abort', () => {
            inFlightSawAbort = true;
            clearTimeout(timer);
            resolve();
          }, { once: true });
        });
        return [];
      } finally {
        await context.close();
        settled.push(task.label);
      }
    }, { concurrency: 2 }),
    (error) => {
      assert.match(error.message, /écran invitation, attente, Gaia par défaut, 1366 px/);
      assert.match(error.message, /l’état « attente » n’a pas été atteint/);
      return true;
    },
  );

  assert.equal(inFlightSawAbort, true, 'in-flight task should observe batch abort signal');
  assert.deepEqual(settled, ['écran connexion, repos, Gaia par défaut, 390 px'], 'in-flight task must settle before runTasks rejects');
  assert.equal(started.includes('écran chat privé, repos, Gaia par défaut, 390 px'), false, 'queued independent task must not start');
  assert.equal(started.includes('écran console avis, vide, Gaia par défaut, 390 px'), false, 'queued serial task must not start');
});

test('runTasks stops when an external AbortSignal aborts', async () => {
  const external = new AbortController();
  const started = [];
  const tasks = [
    { label: 'écran a, repos, Gaia par défaut, 390 px' },
    { label: 'écran b, repos, Gaia par défaut, 390 px' },
    { label: 'écran c, repos, Gaia par défaut, 390 px' },
  ];

  await assert.rejects(
    runTasks(tasks, async (task, signal) => {
      started.push(task.label);
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, 5000);
        signal.addEventListener('abort', () => { clearTimeout(timer); resolve(); }, { once: true });
        setTimeout(() => external.abort(new Error('interrompu')), 15);
      });
      signal.throwIfAborted();
      return [];
    }, { concurrency: 1, signal: external.signal }),
    /interrompu/,
  );
  assert.deepEqual(started, ['écran a, repos, Gaia par défaut, 390 px']);
});

test('--captures=<dir> writes PNGs only into <dir> and leaves the default captures directory untouched in Chromium', async (t) => {
  const root = designRoot(t, {
    components: { carte: { backgroundColor: '{colors.blanc}' } },
    selecteurs: { carte: ['.carte'] },
  });
  const header = loadDesign(root);
  const dirs = mkdtempSync(join(tmpdir(), 'gaia-captures-dir-'));
  t.after(() => rmSync(dirs, { recursive: true, force: true }));
  const defaultDir = join(dirs, 'default');
  const customDir = join(dirs, 'custom');
  mkdirSync(defaultDir, { recursive: true });
  mkdirSync(customDir, { recursive: true });
  writeFileSync(join(defaultDir, 'existing-default.png'), 'keep-default');
  writeFileSync(join(customDir, 'stale.png'), 'remove-stale');

  const config = capturesConfig({ captures: customDir, defaultDir });
  prepareCapturesDir(config);

  const check = screenCheck(header);
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  t.after(() => page.close());
  await page.setContent(`<!doctype html><style>:root { --gaia-accent: #263E6C; } * { box-sizing: border-box; margin: 0; }</style>
    <div class="gaia-screen"><header class="gaia-brand"><span class="gaia-brand-name">Gaia</span></header>
    <div class="carte" style="background: #D4574E">Carte</div></div>`);

  const file = join(config.dir, captureName({ ecran: 'connexion', etat: 'repos' }, { apparence: gaiaParDefaut.nom, couleursForcees: false }, 390));
  const findings = await inspectRenderedPage(page, check, {
    apparence: gaiaParDefaut,
    forcedColours: false,
    capturePath: file,
    failure: apparenceFailure,
  });

  assert.equal(findings.some((finding) => finding.rule === 'fond'), true);
  assert.deepEqual(readdirSync(defaultDir), ['existing-default.png']);
  assert.equal(readFileSync(join(defaultDir, 'existing-default.png'), 'utf8'), 'keep-default');
  assert.deepEqual(readdirSync(customDir), ['connexion_repos_gaia-par-defaut_390px.png']);
});

test('--no-captures writes no PNGs, preserves the default captures directory, and produces identical findings as captures enabled', async (t) => {
  const root = designRoot(t, {
    components: {
      carte: { backgroundColor: '{colors.blanc}' },
      absent: { backgroundColor: '{colors.blanc}' },
    },
    selecteurs: {
      carte: ['.carte'],
      absent: ['.absent'],
    },
  });
  const header = loadDesign(root);
  const dirs = mkdtempSync(join(tmpdir(), 'gaia-no-captures-'));
  t.after(() => rmSync(dirs, { recursive: true, force: true }));
  const defaultDir = join(dirs, 'default');
  const customDir = join(dirs, 'custom');
  mkdirSync(defaultDir, { recursive: true });
  writeFileSync(join(defaultDir, 'existing-default.png'), 'keep-default');

  const scenarios = [
    {
      name: 'atRest-and-apparence',
      forcedColours: false,
      height: 844,
      html: `<!doctype html><style>
        :root { --gaia-accent: #263E6C; }
        * { box-sizing: border-box; margin: 0; }
        .carte { background: #FFFFFF; transition: background-color 40ms linear; }
        .carte:hover { background: #D4574E; }
      </style>
      <div class="gaia-screen"><header class="gaia-brand"><span class="gaia-brand-name">Gaia</span></header>
      <button class="carte" type="button">Action</button><a href="/ok">Sans fiche</a></div>`,
      prepare: async (page) => {
        await page.locator('.carte').hover();
      },
    },
    {
      name: 'tall-forced-colours',
      forcedColours: true,
      height: 2000,
      html: `<!doctype html><style>:root { --gaia-accent: #263E6C; } * { box-sizing: border-box; margin: 0; }</style>
        <div class="gaia-screen" style="display: flex; flex-direction: column; justify-content: space-between; height: 2000px">
          <header class="gaia-brand"><span class="gaia-brand-name">Gaia</span></header>
          <button style="border: 0; background: #FFFFFF">Sans contour</button>
        </div>`,
    },
  ];

  async function runScenarioSet(config) {
    prepareCapturesDir(config);
    const check = screenCheck(header);
    const allFindings = [];
    for (const scenario of scenarios) {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
      t.after(() => page.close());
      if (scenario.forcedColours) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
      await page.setContent(scenario.html);
      if (scenario.prepare) await scenario.prepare(page);
      const capturePath = config.enabled
        ? join(config.dir, captureName({ ecran: scenario.name, etat: 'repos' }, { apparence: gaiaParDefaut.nom, couleursForcees: scenario.forcedColours }, 390))
        : null;
      const found = await inspectRenderedPage(page, check, {
        apparence: gaiaParDefaut,
        forcedColours: scenario.forcedColours,
        capturePath,
        failure: apparenceFailure,
      });
      allFindings.push(...found);
    }
    return { findings: allFindings, finish: check.finish() };
  }

  const withCaptures = await runScenarioSet(capturesConfig({ captures: customDir, defaultDir }));
  assert.equal(readdirSync(customDir).length, 2);

  const withoutCaptures = await runScenarioSet(capturesConfig({ noCaptures: true, defaultDir }));
  assert.deepEqual(readdirSync(defaultDir), ['existing-default.png']);
  assert.equal(readFileSync(join(defaultDir, 'existing-default.png'), 'utf8'), 'keep-default');
  assert.deepEqual(withoutCaptures.findings, withCaptures.findings);
  assert.deepEqual(withoutCaptures.finish, withCaptures.finish);
  // Ensure atRest settled hover (no fond violation from .carte:hover) and forcedColours ran on tall page.
  assert.equal(withoutCaptures.findings.some((finding) => finding.rule === 'fond'), false);
  assert.equal(withoutCaptures.findings.some((finding) => finding.rule === 'couleurs-forcees'), true);

  // Also verify apparenceFailure and reached-error behavior with capturePath: null vs set.
  const failPage = await browser.newPage({ viewport: { width: 390, height: 844 } });
  t.after(() => failPage.close());
  await failPage.setContent('<!doctype html><div class="gaia-screen"><header class="gaia-brand"><span class="gaia-brand-name">Autre</span></header></div>');
  await assert.rejects(
    inspectRenderedPage(failPage, screenCheck(header), {
      apparence: gaiaParDefaut,
      capturePath: null,
      failure: apparenceFailure,
    }),
    /n’affiche pas l’apparence/,
  );

  const reachDir = join(dirs, 'reach');
  mkdirSync(reachDir, { recursive: true });
  await assert.rejects(
    inspectRenderedPage(failPage, screenCheck(header), {
      apparence: gaiaParDefaut,
      capturePath: null,
      reached: async () => { throw new Error('introuvable'); },
      notReachedError: (error) => notReached({ ecran: 'connexion', etat: 'repos' }, error, 'scripts/check-design/screens.mjs'),
    }),
    /l’état « repos » n’a pas été atteint/,
  );
  assert.deepEqual(readdirSync(reachDir), []);

  const reachFile = join(reachDir, 'failed.png');
  await assert.rejects(
    inspectRenderedPage(failPage, screenCheck(header), {
      apparence: gaiaParDefaut,
      capturePath: reachFile,
      reached: async () => { throw new Error('introuvable'); },
      notReachedError: (error) => notReached({ ecran: 'connexion', etat: 'repos' }, error, 'scripts/check-design/screens.mjs'),
    }),
    /l’état « repos » n’a pas été atteint/,
  );
  assert.equal(existsSync(reachFile), true);
});

// Under reduced motion (the pass under forced colours), nothing moves or changes size: only fades stay.
test('under reduced motion, an element that moves or changes size is reported; a fade is silent', async (t) => {
  const style = `<style>
    @keyframes slide { to { transform: translateX(40px); } }
    @keyframes fade { to { opacity: 0.4; } }
    .slides { animation: slide 1s linear infinite; }
    .fades { animation: fade 1s linear infinite; }
  </style>`;
  const reduced = async (body) => (await run(t, { pages: [`${style}${body}`], forcedColours: true, all: true })).findings
    .filter((finding) => finding.rule === 'mouvement-reduit');
  const moving = await reduced('<p class="slides">Glisse</p>');
  assert.deepEqual(moving.map(({ element, found }) => ({ element, found })), [{ element: 'p.slides', found: 'transform' }]);
  assert.match(moving[0].message, /mouvement réduit, l’animation « slide » déplace ou redimensionne p\.slides \(transform\)/);
  assert.deepEqual(await reduced('<p class="fades">Pâlit</p>'), []);
  // Outside the pass under forced colours, movements are not judged.
  assert.deepEqual((await run(t, { pages: [`${style}<p class="slides">Glisse</p>`], all: true })).findings
    .filter((finding) => finding.rule === 'mouvement-reduit'), []);
});

test('under reduced motion, a transition the page ran since it opened is reported, even once ended', async (t) => {
  const root = designRoot(t, {});
  const check = screenCheck(loadDesign(root));
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  t.after(() => page.close());
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  await page.addInitScript(recordMotion);
  await page.goto(`data:text/html,${encodeURIComponent(`<!doctype html><style>
    .box { width: 40px; height: 20px; transition: width 50ms linear, background-color 50ms linear; }
    .box.wide { width: 80px; background-color: rgb(1, 2, 3); }
  </style><div class="box">Boîte</div>`)}`);
  await page.evaluate(() => new Promise((resolve) => {
    const box = document.querySelector('.box');
    box.addEventListener('transitionend', (event) => { if (event.propertyName === 'width') resolve(); });
    box.getBoundingClientRect();
    box.classList.add('wide');
  }));
  const findings = (await check.inspect(page, gaiaParDefaut, { forcedColours: true })).filter((finding) => finding.rule === 'mouvement-reduit');
  assert.deepEqual(findings.map(({ element, found }) => ({ element, found })), [{ element: 'div.box.wide', found: 'width' }]);
});

test('a page of the pass under forced colours that does not ask for reduced motion stops its inspection', async (t) => {
  const root = designRoot(t, {});
  const check = screenCheck(loadDesign(root));
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  t.after(() => page.close());
  await page.emulateMedia({ forcedColors: 'active' });
  await page.setContent('<!doctype html><p>Texte</p>');
  await assert.rejects(check.inspect(page, gaiaParDefaut, { forcedColours: true }), /pas en mouvement réduit/);
});

test('runPlan returns undefined without calling check.finish when the disposable run fails', async () => {
  let finished = false;
  const plan = {
    selection: { needsTenant: false, needsConsole: true, filtered: false, appPasses: [], consolePasses: [] },
    shard: { first: true, passes: [] },
    concurrency: 1,
    appPlan: [],
    consolePlan: [],
    captures: { enabled: false, dir: null },
  };
  const result = await runPlan(plan, {
    withTenant: async () => undefined,
    withRun: async () => undefined,
    launchBrowser: async () => { throw Error('should not be called'); },
    prepareEspace: async () => { throw Error('should not be called'); },
    startConsoles: async () => { throw Error('should not be called'); },
    setApparence: async () => { throw Error('should not be called'); },
    inspectScreen: async () => { throw Error('should not be called'); },
    check: { finish: () => { finished = true; return { findings: [], planned: [] }; } },
    prepareDir: () => {},
  });
  assert.equal(result, undefined);
  assert.equal(finished, false);
});
