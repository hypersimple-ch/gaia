// The page inspection of the rendered design check, on small static pages loaded in Chromium with a minimal
// DESIGN.md: no backend, no Docker.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { stringify } from 'yaml';
import { DesignError, readHeader } from '../../scripts/check-design/design.mjs';
import { inspectPage } from '../../scripts/check-design/page.mjs';
import { launchPreviewBrowser } from '../../scripts/preview-browser.mjs';

const apparence = { nom: 'Gaia par défaut' };

const tokens = {
  name: 'Gaia — essai',
  colors: { obsidienne: '#0F1115', blanc: '#FFFFFF', nuit: '#263E6C' },
  typography: {
    headline: { fontFamily: 'Outfit, system-ui, sans-serif', fontSize: '1.625rem', fontWeight: 600, lineHeight: 1.15, letterSpacing: '-0.02em' },
    body: { fontFamily: 'Geist, system-ui, sans-serif', fontSize: '0.9375rem', fontWeight: 400, lineHeight: 1.55 },
  },
  rounded: { controle: '999px', surface: '26px' },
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

// The findings for a static page, given the component entries and the selectors of a minimal DESIGN.md.
async function inspect(t, { components, selecteurs, body }) {
  const header = readHeader(designRoot(t, { components, selecteurs }));
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  t.after(() => page.close());
  await page.setContent(`<!doctype html><style>* { box-sizing: border-box; margin: 0; }</style>${body}`);
  return inspectPage(page, header, apparence);
}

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
  entry: { rounded: '{rounded.surface}' }, rule: 'rayon', base: 'width: 300px; height: 200px',
  violation: 'border-radius: 4px', pass: 'border-radius: 26px', exact: 'border-radius: 1.625rem', past: 'border-radius: 27px',
});

// The 999px token draws half the height of a control: any radius that draws the same is the token.
compares('rounded, on a control', {
  entry: { rounded: '{rounded.controle}' }, rule: 'rayon', base: 'width: 200px; height: 40px',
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

test('a transparent or translucent colour is not its token', async (t) => {
  const findings = await piece(t, { backgroundColor: '{colors.blanc}' },
    'background: transparent', 'background: rgb(255 255 255 / 50%)', 'background: #FFFFFF');

  assert.deepEqual(findings.map((finding) => [finding.rule, finding.found]), [['fond', 'transparent'], ['fond', 'rgba(255, 255, 255, 0.5)']]);
});

test('a finding names its component, selector, rule, value found and value DESIGN.md expects', async (t) => {
  const findings = await piece(t, { rounded: '{rounded.surface}', height: '44px' }, 'width: 300px; height: 44px; border-radius: 12px');

  assert.equal(findings.length, 1);
  const [{ message, element, ...finding }] = findings;
  assert.deepEqual(finding, { rule: 'rayon', component: 'piece', selector: '.piece', apparence: 'Gaia par défaut', found: '12px', expected: 'surface 26px' });
  assert.match(element, /^div\.piece/);
  assert.match(message, /12px/);
  assert.match(message, /surface 26px/);
});

test('every property an entry declares is compared, on every element its selectors match, once', async (t) => {
  const findings = await inspect(t, {
    components: {
      card: { backgroundColor: '{colors.blanc}', textColor: '{colors.obsidienne}', rounded: '{rounded.surface}', padding: '24px' },
      action: { backgroundColor: '{colors.nuit}', minHeight: '40px' },
    },
    selecteurs: { card: ['.card', 'section'], action: ['button[data-variant="primary"]'] },
    body: `
      <section class="card" style="background: #FFFFFF; color: #0F1115; border-radius: 26px; padding: 24px">
        <button data-variant="primary" style="background: #263E6C; min-height: 40px">Enregistrer</button>
        <button data-variant="primary" style="background: #315C49; min-height: 32px">Continuer</button>
        <button data-variant="secondary" style="background: #315C49">Annuler</button>
      </section>
      <section style="background: #F1F4F8; color: #5B6270; border-radius: 8px; padding: 12px">Autre</section>`,
  });

  assert.deepEqual(findings.map(({ component, selector, rule }) => `${component} ${selector} ${rule}`).sort(), [
    'action button[data-variant="primary"] fond',
    'action button[data-variant="primary"] hauteur-min',
    'card section fond',
    'card section marge-interne',
    'card section rayon',
    'card section texte',
  ]);
  assert.ok(findings.filter((finding) => finding.component === 'action').every((finding) => finding.element.includes('Continuer')));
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

  assert.deepEqual(findings, []);
});

const unreadable = (t, header) => assert.rejects(async () => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.setContent('<div class="piece">Texte</div>');
  return inspectPage(page, readHeader(designRoot(t, header)), apparence);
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
});
