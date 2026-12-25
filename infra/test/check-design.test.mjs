import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadDesign } from '../../scripts/check-design/design.mjs';
import { readOptions } from '../../scripts/check-design/report.mjs';

const command = fileURLToPath(new URL('../../scripts/check-design.mjs', import.meta.url));

const design = `---
name: Gaia — essai
colors:
  obsidienne: "#0F1115"
  blanc: "#FFFFFF"
  nuit: "#263E6C"
  gris-filet: "#E2E7ED"
rounded:
  controle: "999px"
  surface: "26px"
  surface-repli: "1rem"
typography:
  title:
    fontSize: "1.25rem"
    fontWeight: 600
  body:
    fontSize: "0.9375rem"
---

# Gaia — essai
`;

// Builds a disposable checkout holding only the files the test names.
function fixture(t, files) {
  const root = mkdtempSync(join(tmpdir(), 'gaia check-design-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [path, content] of Object.entries({ 'DESIGN.md': design, ...files })) {
    if (content === undefined) continue;
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return root;
}

// The findings of the rule of unknown variables, which has tests of its own, are left out unless `variables`
// is set: the fixtures of the other rules read custom properties they do not define.
function check(root, { strict = false, json, env = {}, variables = false } = {}) {
  const { GITHUB_ACTIONS: _, ...base } = process.env;
  const result = spawnSync(process.execPath, [command, ...(strict ? ['--strict'] : []), ...(json === undefined ? [] : [`--json=${json}`]), root],
    { encoding: 'utf8', env: { ...base, ...env } });
  // A finding starts with « file:line [rule] »; everything else is prose.
  const findings = result.stdout.split('\n').flatMap((line) => {
    const match = /^(\S+):(\d+) \[([a-z-]+)\]/.exec(line);
    return match && (variables || match[3] !== 'variable-inconnue') ? [{ file: match[1], line: Number(match[2]), rule: match[3] }] : [];
  });
  return { status: result.status, findings, stdout: result.stdout, stderr: result.stderr };
}

const sorted = (findings) => [...findings].sort((a, b) =>
  a.file.localeCompare(b.file) || a.line - b.line || a.rule.localeCompare(b.rule));

test('reports a direct React Aria import in the application and the console fournisseur', (t) => {
  const root = fixture(t, {
    'apps/web/app/page.tsx': "import { useState } from 'react';\nimport { Input } from \"react-aria-components\";\n",
    'apps/provider/app/form.tsx': "\n\nimport { Label, TextField } from 'react-aria-components';\n",
  });

  const result = check(root);

  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(sorted(result.findings), [
    { file: 'apps/provider/app/form.tsx', line: 3, rule: 'import' },
    { file: 'apps/web/app/page.tsx', line: 2, rule: 'import' },
  ]);
});

test('reports type-only, subpath, multi-line and dynamic React Aria imports', (t) => {
  const root = fixture(t, {
    'apps/web/app/types.tsx': "import type { CheckboxProps } from 'react-aria-components';\n",
    'apps/web/app/subpath.tsx': "import { Button } from 'react-aria-components/Button';\n",
    'apps/web/app/lazy.tsx': "const aria = await import('react-aria-components');\nconst old = require(\"react-aria-components\");\n",
    'apps/provider/app/multi.tsx': [
      "import { Card } from '@gaia/ui';",
      'import {',
      '  Cell,',
      '  Row,',
      "} from 'react-aria-components';",
      "export { Column } from 'react-aria-components';",
      '',
    ].join('\n'),
  });

  const result = check(root);

  assert.deepEqual(sorted(result.findings), [
    { file: 'apps/provider/app/multi.tsx', line: 2, rule: 'import' },
    { file: 'apps/provider/app/multi.tsx', line: 6, rule: 'import' },
    { file: 'apps/web/app/lazy.tsx', line: 1, rule: 'import' },
    { file: 'apps/web/app/lazy.tsx', line: 2, rule: 'import' },
    { file: 'apps/web/app/subpath.tsx', line: 1, rule: 'import' },
    { file: 'apps/web/app/types.tsx', line: 1, rule: 'import' },
  ]);
});

test('lets the shared UI package import React Aria', (t) => {
  const root = fixture(t, {
    'packages/ui/src/controls.tsx': "import { Button } from 'react-aria-components';\n",
  });

  assert.deepEqual(check(root).findings, []);
});

test('does not read tests, build output, dependencies, design handoffs or the backend', (t) => {
  const direct = "import { Input } from 'react-aria-components';\n";
  const root = fixture(t, {
    'apps/web/app/page.test.tsx': direct,
    'apps/web/app/page.spec.tsx': direct,
    'apps/web/test/helpers.tsx': direct,
    'apps/provider/app/__tests__/form.tsx': direct,
    'apps/web/.next/server/app/page.tsx': direct,
    'apps/provider/dist/form.tsx': direct,
    'apps/web/node_modules/some-package/index.tsx': direct,
    'apps/backend/src/view.tsx': direct,
    'docs/design/gaia-2026-11-24/screen.tsx': direct,
    // Only the test folder at the root of an application holds tests; deeper ones are routes.
    'apps/web/app/test/page.tsx': direct,
    'apps/provider/app/out/page.tsx': direct,
  });

  assert.deepEqual(sorted(check(root).findings), [
    { file: 'apps/provider/app/out/page.tsx', line: 1, rule: 'import' },
    { file: 'apps/web/app/test/page.tsx', line: 1, rule: 'import' },
  ]);
});

test('--strict fails when any finding exists and passes on clean code', (t) => {
  const drift = fixture(t, { 'apps/web/app/page.tsx': "import { Input } from 'react-aria-components';\n" });
  const clean = fixture(t, { 'apps/web/app/page.tsx': "import { TextInput } from '@gaia/ui';\n" });

  assert.equal(check(drift).status, 0);
  assert.notEqual(check(drift, { strict: true }).status, 0);
  assert.equal(check(clean, { strict: true }).status, 0);
});

test('fails in every mode when the DESIGN.md front matter is missing or unparsable', (t) => {
  const page = { 'apps/web/app/page.tsx': "import { TextInput } from '@gaia/ui';\n" };
  const broken = {
    missing: fixture(t, { ...page, 'DESIGN.md': undefined }),
    'without front matter': fixture(t, { ...page, 'DESIGN.md': '# Gaia\n\ncolors:\n  nuit: "#263E6C"\n' }),
    unclosed: fixture(t, { ...page, 'DESIGN.md': '---\ncolors:\n  nuit: "#263E6C"\n' }),
    unparsable: fixture(t, { ...page, 'DESIGN.md': '---\ncolors: [nuit\n  rouge: "#D4574E"\n---\n' }),
    'not a mapping': fixture(t, { ...page, 'DESIGN.md': '---\n- nuit\n---\n' }),
  };

  for (const [name, root] of Object.entries(broken)) {
    for (const strict of [false, true]) {
      const result = check(root, { strict });
      assert.notEqual(result.status, 0, `${name}, strict: ${strict}`);
      assert.notEqual(result.stderr.trim(), '', `${name}, strict: ${strict}`);
    }
  }
});

test('emits a GitHub Actions warning annotation for each finding', (t) => {
  const root = fixture(t, {
    'apps/web/app/(tenant)/page.tsx': "\nimport { Input } from 'react-aria-components';\n",
  });

  const annotations = (env) => check(root, { env }).stdout.split('\n').filter((line) => line.startsWith('::warning '));

  assert.deepEqual(annotations({}), []);
  const [annotation, ...others] = annotations({ GITHUB_ACTIONS: 'true' });
  assert.deepEqual(others, []);
  const properties = Object.fromEntries(/^::warning (.*?)::/.exec(annotation)[1].split(',')
    .map((property) => property.split('=')));
  assert.equal(properties.file, 'apps/web/app/(tenant)/page.tsx');
  assert.equal(properties.line, '2');
  assert.match(properties.title, /import/);
});

test('with --strict, which fails on it, each finding is an error annotation in GitHub Actions', (t) => {
  const root = fixture(t, {
    'apps/web/app/(tenant)/page.tsx': "\nimport { Input } from 'react-aria-components';\n",
  });

  const result = check(root, { strict: true, env: { GITHUB_ACTIONS: 'true' } });
  assert.equal(result.status, 1);
  const lines = result.stdout.split('\n');
  assert.deepEqual(lines.filter((line) => line.startsWith('::warning ')), []);
  const [annotation, ...others] = lines.filter((line) => line.startsWith('::error '));
  assert.deepEqual(others, []);
  assert.match(annotation, /^::error file=apps\/web\/app\/\(tenant\)\/page\.tsx,line=2,title=Design %3A import::import direct/);
});

test('does not mistake a string or a comment naming React Aria for an import', (t) => {
  const root = fixture(t, {
    'apps/web/app/help.tsx': [
      "export const library = 'react-aria-components';",
      '// export from react-aria-components "x"',
      "import { Card } from '@gaia/ui';",
      '',
    ].join('\n'),
  });

  assert.deepEqual(check(root).findings, []);
});

test('reports an off-palette colour in a CSS declaration and a custom-property definition', (t) => {
  const root = fixture(t, {
    'packages/ui/src/styles.css': [
      ':root {',
      '  --surface: #fff;',
      '  --danger: #bd493f;',
      '}',
      '.card { color: #0f1115; background: #F7F9FB; }',
      '',
    ].join('\n'),
  });

  const result = check(root);

  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(sorted(result.findings), [
    { file: 'packages/ui/src/styles.css', line: 3, rule: 'couleur' },
    { file: 'packages/ui/src/styles.css', line: 5, rule: 'couleur' },
  ]);
});

test('reports an off-palette colour in a var() fallback and inside a colour function', (t) => {
  const root = fixture(t, {
    'packages/ui/src/styles.css': [
      '.screen {',
      '  --accent: var(--gaia-accent, #315c49);',
      '  --focus: color-mix(in srgb, var(--accent), black 48%);',
      '  border-color: rgb(49 92 73 / 50%);',
      '  outline-color: hsl(150deg 30% 28%);',
      '  background: linear-gradient(var(--gaia-gradient-top, #e2e7ed), tomato 65%);',
      '}',
      '',
    ].join('\n'),
  });

  assert.deepEqual(sorted(check(root).findings), [
    { file: 'packages/ui/src/styles.css', line: 2, rule: 'couleur' },
    { file: 'packages/ui/src/styles.css', line: 3, rule: 'couleur' },
    { file: 'packages/ui/src/styles.css', line: 4, rule: 'couleur' },
    { file: 'packages/ui/src/styles.css', line: 5, rule: 'couleur' },
    { file: 'packages/ui/src/styles.css', line: 6, rule: 'couleur' },
  ]);
});

test('accepts a palette colour in any notation and with any alpha', (t) => {
  const root = fixture(t, {
    'packages/ui/src/styles.css': [
      '.notations {',
      '  color: #E2E7ED;',
      '  color: #e2e7ed80;',
      '  color: #FFF;',
      '  color: #fff8;',
      '  color: White;',
      '  color: rgb(226, 231, 237);',
      '  color: rgba(226 231 237 / 0.4);',
      '  color: rgb(100% 100% 100% / 50%);',
      '  box-shadow: 0 18px 40px rgb(15 17 21 / 11%), 0 2px 6px rgb(15 17 21 / 5%);',
      '  color: hsl(212.7 23.4% 90.8%);',
      '  color: hsla(0, 0%, 100%, 0.2);',
      '  color: hwb(0 100% 0%);',
      '  color: oklch(100% 0 0);',
      '  color: color(srgb 1 1 1 / 0.5);',
      '}',
      '',
    ].join('\n'),
  });

  assert.deepEqual(check(root).findings, []);
});

test('accepts keywords, system colours, theme references and values it cannot resolve', (t) => {
  const root = fixture(t, {
    'apps/web/app/page.css': [
      '.page {',
      '  color: currentColor;',
      '  background: transparent;',
      '  border-color: inherit;',
      '  outline-color: revert-layer;',
      '  color: var(--gaia-accent);',
      '  color: var(--auth-modifier-text, var(--accent));',
      '  background: rgb(var(--shade) / 40%);',
      '  border-color: color-mix(in srgb, var(--border), var(--gaia-accent));',
      '  font-family: Tan, Linen, sans-serif;',
      '  animation-name: gold;',
      '  background-image: url(#tomato), url("data:image/svg+xml;fill=%23315c49");',
      '  /* color: #315c49; */',
      '  content: "#315c49 red";',
      '}',
      '@media (forced-colors: active) {',
      '  .page { color: CanvasText; border-color: ButtonBorder; outline-color: Highlight; }',
      '  .page a[aria-current="page"] { border-block-end-color: LinkText; }',
      '}',
      '',
    ].join('\n'),
  });

  assert.deepEqual(check(root).findings, []);
});

test('fails in every mode when a DESIGN.md colour is not a hexadecimal colour', (t) => {
  const root = fixture(t, {
    'DESIGN.md': '---\ncolors:\n  nuit: "bleu nuit"\n---\n',
    'packages/ui/src/styles.css': '.a { color: #fff; }\n',
  });

  for (const strict of [false, true]) {
    const result = check(root, { strict });
    assert.notEqual(result.status, 0, `strict: ${strict}`);
    assert.match(result.stderr, /nuit/);
  }
});

test('reads a negative hue as CSS does', (t) => {
  const root = fixture(t, {
    // -147.3deg is 212.7deg: gris-filet.
    'packages/ui/src/styles.css': '.a { color: hsl(-147.3deg 23.4% 90.8%); }\n',
  });

  assert.deepEqual(check(root).findings, []);
});

test('does not mistake a font or a name for a named colour', (t) => {
  const root = fixture(t, {
    'packages/ui/src/styles.css': [
      '@font-face { font-family: Gaia; src: local(Tan), url(gaia.woff2); }',
      ':root { --font-display: Outfit, Plum, sans-serif; }',
      '.a { --tone: tomato; --focus: color-mix(in srgb, var(--accent), black 48%); }',
      '',
    ].join('\n'),
  });

  assert.deepEqual(check(root).findings.map(({ line }) => line), [3, 3]);
});

test('reports a literal nuit outside the accent fallback', (t) => {
  const root = fixture(t, {
    'packages/ui/src/styles.css': [
      '.screen {',
      '  --accent: var(--gaia-accent, #263E6C);',
      '  --accent: var( --gaia-accent , rgb(38 62 108) );',
      '  --link: #263e6c;',
      '  border-color: rgb(38 62 108 / 30%);',
      '  background: var(--gaia-panel, hsl(219.5 47.9% 28.6%));',
      '  outline-color: var(--gaia-accent, #315c49);',
      '  --gaia-accent: #263E6C;',
      '  --mixed: var(--gaia-accent, color-mix(in srgb, #263E6C 50%, white));',
      '}',
      '',
    ].join('\n'),
  });

  assert.deepEqual(sorted(check(root).findings), [
    { file: 'packages/ui/src/styles.css', line: 4, rule: 'accent' },
    { file: 'packages/ui/src/styles.css', line: 5, rule: 'accent' },
    { file: 'packages/ui/src/styles.css', line: 6, rule: 'accent' },
    { file: 'packages/ui/src/styles.css', line: 7, rule: 'couleur' },
    // Only the direct fallback of the accent property may be nuit.
    { file: 'packages/ui/src/styles.css', line: 8, rule: 'accent' },
    { file: 'packages/ui/src/styles.css', line: 9, rule: 'accent' },
  ]);
});

test('lets the shared UI package name nuit as --nuit, for the accent fallback only', (t) => {
  const root = fixture(t, {
    'packages/ui/src/styles.css': [
      ':root {',
      '  --nuit: #263E6C;',
      '}',
      '.screen {',
      '  --accent: var(--gaia-accent, var(--nuit));',
      '  --accent: var( --gaia-accent , var( --nuit ) );',
      '  --link: var(--nuit);',
      '  outline-color: var(--gaia-accent, color-mix(in srgb, var(--nuit) 50%, white));',
      '  --nuit: #315c49;',
      '}',
      '',
    ].join('\n'),
    'apps/web/app/page.css': ':root { --nuit: #263e6c; }\n.a { color: var(--gaia-accent, var(--nuit)); }\n',
    'apps/web/app/mark.tsx': [
      'export const Mark = () => <svg><path fill="var(--nuit)" d="M0 0" /></svg>;',
      'export const Dot = () => <b className="bg-[var(--nuit)] text-[var(--gaia-accent,var(--nuit))]" />;',
      '',
    ].join('\n'),
  });

  assert.deepEqual(sorted(check(root).findings), [
    { file: 'apps/web/app/mark.tsx', line: 1, rule: 'accent' },
    { file: 'apps/web/app/mark.tsx', line: 2, rule: 'accent' },
    // Only the shared UI package defines --nuit.
    { file: 'apps/web/app/page.css', line: 1, rule: 'accent' },
    { file: 'packages/ui/src/styles.css', line: 7, rule: 'accent' },
    { file: 'packages/ui/src/styles.css', line: 8, rule: 'accent' },
    { file: 'packages/ui/src/styles.css', line: 9, rule: 'couleur' },
  ]);
});

test('reports an off-palette colour in an SVG paint attribute or a style value of a TSX component', (t) => {
  const root = fixture(t, {
    'apps/web/app/logo.tsx': [
      'export function Logo() {',
      '  return (',
      '    <svg viewBox="0 0 48 48">',
      '      <path fill="#4285F4" stroke={"tomato"} d="M0 0h48v48H0z" />',
      '      <stop stopColor=\'rgb(1 2 3)\' />',
      '      <path fill="#FFF" stroke="currentColor" d="M0 0" />',
      '      <rect fill="url(#gradient)" stroke="var(--gaia-accent)" />',
      '    </svg>',
      '  );',
      '}',
      '',
    ].join('\n'),
    'apps/provider/app/card.tsx': [
      'export const Card = ({ width }) => (',
      "  <div style={{ width, borderColor: 'rgb(15 17 21 / 40%)',",
      '    background: `linear-gradient(#e2e7ed, ${tone}, #abcdef)`, color: "hsl(0 0% 100% / 0.5)" }} />',
      ');',
      '',
    ].join('\n'),
  });

  const colours = check(root).findings.filter(({ rule }) => rule === 'couleur');

  assert.deepEqual(sorted(colours), [
    { file: 'apps/provider/app/card.tsx', line: 3, rule: 'couleur' },
    { file: 'apps/web/app/logo.tsx', line: 4, rule: 'couleur' },
    { file: 'apps/web/app/logo.tsx', line: 4, rule: 'couleur' },
    { file: 'apps/web/app/logo.tsx', line: 5, rule: 'couleur' },
  ]);
});

test('reports a literal style object and accepts the apparence de l’espace theme', (t) => {
  const root = fixture(t, {
    'apps/provider/app/branding.tsx': [
      'export function Branding({ theme, branding }) {',
      '  return (',
      '    <>',
      '      <main style={theme} />',
      '      <div style={brandingTheme(branding.color)} />',
      "      <div style={{ ...theme, '--gaia-accent': branding.color }} />",
      '      <div style={{ width: 120 }} />',
      '      <div',
      "        style={{ '--gaia-accent': branding.color, marginTop: 4 }}",
      '      />',
      '    </>',
      '  );',
      '}',
      '',
    ].join('\n'),
  });

  assert.deepEqual(sorted(check(root).findings), [
    { file: 'apps/provider/app/branding.tsx', line: 7, rule: 'style' },
    { file: 'apps/provider/app/branding.tsx', line: 9, rule: 'style' },
  ]);
});

test('ignores colours that only appear in displayed text of a component', (t) => {
  const root = fixture(t, {
    'apps/provider/app/form.tsx': [
      'export const Help = () => (',
      '  <>',
      '    <FieldFeedback description="Au format #RRGGBB, par exemple #263E6C ou #315c49." />',
      '    <p>Le vert #315c49 et le rouge (red) ne sont plus utilisés. fill="#315c49"</p>',
      "    {/* <path fill=\"#315c49\" /> */}",
      "    <a href=\"https://gaia.example/#abcdef\" title='tomato' />",
      '  </>',
      ');',
      '',
    ].join('\n'),
  });

  assert.deepEqual(check(root).findings, []);
});

test('reports a literal nuit in a component as in a stylesheet', (t) => {
  const root = fixture(t, {
    'packages/ui/src/mark.tsx': [
      'export const Mark = () => (',
      '  <svg><path fill="#263E6C" stroke="var(--gaia-accent, #263E6C)" d="M0 0" /></svg>',
      ');',
      '',
    ].join('\n'),
  });

  assert.deepEqual(check(root).findings, [{ file: 'packages/ui/src/mark.tsx', line: 2, rule: 'accent' }]);
});

test('reports a radius outside rounded, including through a custom property and in each part of a multi-value radius', (t) => {
  const root = fixture(t, {
    'packages/ui/src/styles.css': [
      '.button { border-radius: 1.5rem; }',
      '.toast { --toast-radius: 1.5rem; border-radius: var(--toast-radius); }',
      '.bubble { border-radius: 26px 26px 6px 26px; }',
      '.corner { border-start-end-radius: 12px; border-radius: 26px / 999px; }',
      '.fallback { border-radius: var(--field-radius, 13px); }',
      '.prefixed { -webkit-border-radius: 13px; border-radius: 25%; }',
      '',
    ].join('\n'),
  });

  assert.deepEqual(sorted(check(root).findings), [
    { file: 'packages/ui/src/styles.css', line: 1, rule: 'rayon' },
    { file: 'packages/ui/src/styles.css', line: 2, rule: 'rayon' },
    { file: 'packages/ui/src/styles.css', line: 3, rule: 'rayon' },
    { file: 'packages/ui/src/styles.css', line: 4, rule: 'rayon' },
    { file: 'packages/ui/src/styles.css', line: 5, rule: 'rayon' },
    { file: 'packages/ui/src/styles.css', line: 6, rule: 'rayon' },
    { file: 'packages/ui/src/styles.css', line: 6, rule: 'rayon' },
  ]);
});

test('accepts rounded tokens, their fallbacks, 0, 50%, keywords, references and values it cannot resolve', (t) => {
  const root = fixture(t, {
    'apps/web/app/page.css': [
      '.page {',
      '  border-radius: 999px;',
      '  border-radius: 26px 1rem;',
      '  border-radius: 16px / 1rem;',
      '  --field-radius: 16px;',
      '  border-radius: 0;',
      '  border-radius: 50%;',
      '  border-radius: inherit;',
      '  border-radius: var(--radius);',
      '  border-radius: var(--field-radius, 26px);',
      '  border-radius: calc(var(--radius) - 4px);',
      '  border-radius: 2em;',
      '  padding: 12px;',
      '}',
      '',
    ].join('\n'),
  });

  assert.deepEqual(check(root).findings, []);
});

test('fails in every mode when a DESIGN.md radius is not a length', (t) => {
  const root = fixture(t, { 'DESIGN.md': '---\nrounded:\n  controle: "rond"\n---\n' });

  for (const strict of [false, true]) {
    const result = check(root, { strict });
    assert.notEqual(result.status, 0, `strict: ${strict}`);
    assert.match(result.stderr, /rounded\.controle/);
  }
});

test('reads paint attributes after a > in the same tag, in conditional values and after a URL in text', (t) => {
  const root = fixture(t, {
    'apps/web/app/icon.tsx': [
      'export const Icon = ({ a, b, ok, tone }) => (',
      '  <svg>',
      '    <path d={a > b ? "M0" : "M1"} fill="#aa0001" />',
      '    <path title="a > b" fill="#aa0002" />',
      '    <path fill={ok ? "currentColor" : "#aa0003"} />',
      "    <p>Voir l'aide sur http://gaia.example/aide</p><path fill=\"#aa0004\" />",
      "    <div style={{ color: tone === 'red' ? 'var(--x)' : 'var(--y)' }} className=\"a\" />",
      '  </svg>',
      ');',
      '',
    ].join('\n'),
  });

  assert.deepEqual(sorted(check(root).findings), [
    { file: 'apps/web/app/icon.tsx', line: 3, rule: 'couleur' },
    { file: 'apps/web/app/icon.tsx', line: 4, rule: 'couleur' },
    { file: 'apps/web/app/icon.tsx', line: 5, rule: 'couleur' },
    { file: 'apps/web/app/icon.tsx', line: 6, rule: 'couleur' },
    { file: 'apps/web/app/icon.tsx', line: 7, rule: 'style' },
  ]);
});

test('reports a font size outside the typography ramp, including in the font shorthand', (t) => {
  const root = fixture(t, {
    'apps/web/app/page.css': [
      '.card-title { font: 600 1.5rem/1.2 var(--font-display); }',
      '.control { font-size: 1rem; }',
      '.note { font: italic 400 13px var(--font-sans); }',
      '.title { font: 600 1.25rem/1.2 var(--font-display); font-size: 20px; }',
      '.body { font-size: 0.9375rem; font-size-adjust: 0.53; line-height: 1.55; }',
      '.inherit { font-size: inherit; font: inherit; font-size: var(--size); font-size: 1.2em; font-size: 90%; }',
      '.computed { font-size: max(1rem, 1em); font: 600 calc(1rem + 2px) var(--font-sans); font-weight: 600; }',
      '.system { font: menu; font: 600 var(--size)/1.2 var(--font-sans); }',
      '.oblique { font: oblique 10deg 12px var(--font-sans); }',
      '.fallback { font-size: var(--size, 12px); }',
      '',
    ].join('\n'),
  });

  assert.deepEqual(sorted(check(root).findings), [
    { file: 'apps/web/app/page.css', line: 1, rule: 'taille' },
    { file: 'apps/web/app/page.css', line: 2, rule: 'taille' },
    { file: 'apps/web/app/page.css', line: 3, rule: 'taille' },
    { file: 'apps/web/app/page.css', line: 9, rule: 'taille' },
    // A var() fallback is a literal, checked like the others.
    { file: 'apps/web/app/page.css', line: 10, rule: 'taille' },
  ]);
});

test('fails in every mode when a DESIGN.md font size is not a length', (t) => {
  const root = fixture(t, { 'DESIGN.md': '---\ntypography:\n  body:\n    fontSize: "moyen"\n---\n' });

  for (const strict of [false, true]) {
    const result = check(root, { strict });
    assert.notEqual(result.status, 0, `strict: ${strict}`);
    assert.match(result.stderr, /typography\.body/);
  }
});

test('reports a shadow outside the shared UI package and accepts none', (t) => {
  const root = fixture(t, {
    'apps/provider/app/branding.css': [
      '.sample { box-shadow: 0 0.75rem 2rem var(--gaia-panel-shadow); }',
      '.title { text-shadow: 0 1px 0 #fff; }',
      '.logo { filter: grayscale(1) drop-shadow(0 2px 4px rgb(15 17 21 / 20%)); }',
      '.flat { box-shadow: none; text-shadow: none; filter: none; --gaia-panel-shadow: #0f1115; }',
      '.important { box-shadow: NONE !important; filter: DROP-SHADOW(0 1px 2px #fff); }',
      '',
    ].join('\n'),
    'apps/web/app/page.css': '.panel { box-shadow: inherit; }\n.card {\n  box-shadow: 0 1px 2px #0f1115;\n}\n',
    'packages/ui/src/styles.css': '.menu { box-shadow: 0 14px 34px rgb(15 17 21 / 11%), 0 2px 6px #abcdef; }\n',
  });

  assert.deepEqual(sorted(check(root).findings), [
    { file: 'apps/provider/app/branding.css', line: 1, rule: 'ombre' },
    { file: 'apps/provider/app/branding.css', line: 2, rule: 'ombre' },
    { file: 'apps/provider/app/branding.css', line: 3, rule: 'ombre' },
    { file: 'apps/provider/app/branding.css', line: 5, rule: 'ombre' },
    { file: 'apps/web/app/page.css', line: 3, rule: 'ombre' },
    // The shared UI package may define shadows; their colours are still checked.
    { file: 'packages/ui/src/styles.css', line: 1, rule: 'couleur' },
  ]);
});

test('checks Tailwind arbitrary values like any other value', (t) => {
  const root = fixture(t, {
    'apps/web/app/page.tsx': [
      'export const Page = () => (',
      '  <>',
      '    <div className="bg-[#abcdef] bg-[#0f1115]/50 hover:bg-[rgb(15_17_21)]" />',
      "    <p className={clsx('text-[#123456]', 'text-[13px]', 'text-[0.9375rem] text-[color:#fff]')} />",
      '    <span className="border-[#ff0000] border-[2px] border-t-[#E2E7ED] rounded-[13px] rounded-tl-[26px]" />',
      '    <i className="shadow-[0_1px_2px_#0f1115] shadow-none" />',
      '    <b className="rounded-[50%] text-[length:var(--size)] bg-[var(--gaia-accent)] bg-[theme(colors.red.500)]" />',
      '  </>',
      ');',
      '',
    ].join('\n'),
    'packages/ui/src/menu.tsx': 'export const Menu = () => <div className="shadow-[0_2px_6px_#0f1115]" />;\n',
    'apps/provider/app/console.css': '.row { @apply rounded-[3px] bg-[#e2e7ed]; }\n',
  });

  assert.deepEqual(sorted(check(root).findings), [
    { file: 'apps/provider/app/console.css', line: 1, rule: 'rayon' },
    { file: 'apps/web/app/page.tsx', line: 3, rule: 'couleur' },
    { file: 'apps/web/app/page.tsx', line: 4, rule: 'couleur' },
    { file: 'apps/web/app/page.tsx', line: 4, rule: 'taille' },
    { file: 'apps/web/app/page.tsx', line: 5, rule: 'couleur' },
    { file: 'apps/web/app/page.tsx', line: 5, rule: 'rayon' },
    { file: 'apps/web/app/page.tsx', line: 6, rule: 'ombre' },
  ]);
});

const designWithExceptions = (exceptions) => design.replace('rounded:', `exceptions:\n${exceptions}\nrounded:`);

test('an exception in DESIGN.md exempts its values in its file from every rule', (t) => {
  const root = fixture(t, {
    'DESIGN.md': designWithExceptions([
      '  - fichier: "apps/web/app/(tenant)/google-login-button.tsx"',
      '    valeurs: ["#4285F4", "#34a853"]',
      '    raison: "Couleurs de marque du logo Google."',
      '  - fichier: ./apps/provider/app/table.tsx',
      '    valeurs: [react-aria-components, 13px]',
      '    raison: Le tableau attend son composant de @gaia/ui.',
    ].join('\n')),
    'apps/web/app/(tenant)/google-login-button.tsx': [
      'export const Logo = () => (',
      '  <svg>',
      '    <path fill="#4285F4" d="M0" />',
      '    <path fill="#34A853" d="M0" />',
      '    <path fill="#FBBC05" d="M0" />',
      '  </svg>',
      ');',
      '',
    ].join('\n'),
    'apps/web/app/other.tsx': 'export const Other = () => <path fill="#4285F4" />;\n',
    'apps/provider/app/table.tsx': "import { Cell } from 'react-aria-components';\nexport const Table = () => <div className=\"rounded-[13px]\" />;\n",
    'apps/provider/app/table.css': '.table { border-radius: 13px; }\n',
  });

  const result = check(root);

  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(sorted(result.findings), [
    // An exception covers its own file only.
    { file: 'apps/provider/app/table.css', line: 1, rule: 'rayon' },
    { file: 'apps/web/app/(tenant)/google-login-button.tsx', line: 5, rule: 'couleur' },
    { file: 'apps/web/app/other.tsx', line: 1, rule: 'couleur' },
  ]);
});

test('reports an exception that no longer matches anything, and no comment silences a finding', (t) => {
  const root = fixture(t, {
    'DESIGN.md': designWithExceptions([
      '  - fichier: apps/web/app/logo.tsx',
      '    valeurs: ["#4285F4", "#EA4335"]',
      '    raison: Couleurs de marque du logo Google.',
    ].join('\n')),
    'apps/web/app/logo.tsx': [
      '// check:design ignore',
      '// eslint-disable-next-line',
      'export const Logo = () => <path fill="#4285F4" stroke="#123456" />; // check-design-ignore',
      '',
    ].join('\n'),
  });

  const result = check(root, { strict: true });

  assert.notEqual(result.status, 0);
  assert.deepEqual(sorted(result.findings), [
    { file: 'apps/web/app/logo.tsx', line: 3, rule: 'couleur' },
    { file: 'DESIGN.md', line: 10, rule: 'exception' },
  ]);
});

test('ignores a selector exception, which belongs to the rendered check, and keeps file exceptions working', (t) => {
  const root = fixture(t, {
    'DESIGN.md': designWithExceptions([
      '  - selecteur: ".google-login-button"',
      '    raison: Bouton de connexion Google.',
      '  - fichier: apps/web/app/logo.tsx',
      '    valeurs: ["#4285F4"]',
      '    raison: Couleurs de marque du logo Google.',
    ].join('\n')),
    'apps/web/app/logo.tsx': 'export const Logo = () => <path fill="#4285F4" stroke="#123456" />;\n',
  });

  const result = check(root, { strict: true });

  assert.equal(result.status, 1, result.stderr);
  assert.deepEqual(sorted(result.findings), [{ file: 'apps/web/app/logo.tsx', line: 1, rule: 'couleur' }]);
});

test('fails in every mode on a malformed exception', (t) => {
  const page = { 'apps/web/app/page.tsx': "import { Card } from '@gaia/ui';\n" };
  const broken = {
    'not a list': '  fichier: apps/web/app/page.tsx',
    'missing fichier': '  - valeurs: ["#fff"]\n    raison: Essai.',
    'missing valeurs': '  - fichier: apps/web/app/page.tsx\n    raison: Essai.',
    'missing raison': '  - fichier: apps/web/app/page.tsx\n    valeurs: ["#fff"]',
    'valeurs not a list': '  - fichier: apps/web/app/page.tsx\n    valeurs: "#fff"\n    raison: Essai.',
    'empty valeurs': '  - fichier: apps/web/app/page.tsx\n    valeurs: []\n    raison: Essai.',
    'fichier not a string': '  - fichier: [apps/web/app/page.tsx]\n    valeurs: ["#fff"]\n    raison: Essai.',
    'both fichier and selecteur': '  - fichier: apps/web/app/page.tsx\n    selecteur: .google\n    valeurs: ["#fff"]\n    raison: Essai.',
    'selecteur without raison': '  - selecteur: .google',
    'empty selecteur': '  - selecteur: ""\n    raison: Essai.',
    'selecteur with valeurs': '  - selecteur: .google\n    valeurs: ["#fff"]\n    raison: Essai.',
    'regle with fichier': '  - fichier: apps/web/app/page.tsx\n    valeurs: ["#fff"]\n    regle: texte\n    raison: Essai.',
    'unknown regle': '  - selecteur: .google\n    regle: couleur-du-texte\n    raison: Essai.',
    'several regles': '  - selecteur: .google\n    regle: [texte, fond]\n    raison: Essai.',
  };

  for (const [name, exceptions] of Object.entries(broken)) {
    const root = fixture(t, { ...page, 'DESIGN.md': designWithExceptions(exceptions) });
    for (const strict of [false, true]) {
      const result = check(root, { strict });
      assert.notEqual(result.status, 0, `${name}, strict: ${strict}`);
      assert.match(result.stderr, /exception/, `${name}, strict: ${strict}`);
    }
  }
});

test('reads a conditional style object, accepts a computed theme key and leaves image URLs and a zero font size alone', (t) => {
  const root = fixture(t, {
    'apps/web/app/panel.tsx': [
      'export const Panel = ({ open, color }) => (',
      '  <>',
      "    <div style={open ? { color: '#ff0000' } : undefined} />",
      "    <div style={{ ['--gaia-accent']: color }} />",
      '    <div className="bg-[url(/img/red.png)] bg-[url(/hero/tan.jpg)]" />',
      '  </>',
      ');',
      '',
    ].join('\n'),
    'apps/web/app/panel.css': '.hidden-label { font-size: 0; }\n',
  });

  assert.deepEqual(sorted(check(root).findings), [
    { file: 'apps/web/app/panel.tsx', line: 3, rule: 'couleur' },
    { file: 'apps/web/app/panel.tsx', line: 3, rule: 'style' },
  ]);
});

test('--json also writes the findings to a file, one object each, for a program to read', (t) => {
  const root = fixture(t, {
    'DESIGN.md': designWithExceptions([
      '  - fichier: apps/web/app/logo.tsx',
      '    valeurs: ["#EA4335"]',
      '    raison: Couleurs de marque du logo Google.',
    ].join('\n')),
    'apps/web/app/logo.tsx': "\nimport { Input } from 'react-aria-components';\nexport const Logo = () => <path stroke=\"#123456\" />;\n",
  });
  const file = join(root, 'ecarts.json');

  const result = check(root, { json: file });

  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.findings.length, 3, result.stdout);
  const written = JSON.parse(readFileSync(file, 'utf8'));
  assert.deepEqual(written.map(({ message, ...finding }) => finding), [
    { rule: 'import', file: 'apps/web/app/logo.tsx', line: 2, value: 'react-aria-components' },
    { rule: 'couleur', file: 'apps/web/app/logo.tsx', line: 3, value: '#123456' },
    { rule: 'exception', file: 'DESIGN.md', line: 10, value: '#EA4335' },
  ]);
  for (const { message } of written) assert.equal(typeof message, 'string');
});

test('--json writes an empty list when nothing drifts, and stops without a file to write', (t) => {
  const root = fixture(t, { 'apps/web/app/page.tsx': "import { Card } from '@gaia/ui';\n" });
  const file = join(root, 'ecarts.json');

  assert.equal(check(root, { json: file }).status, 0);
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), []);

  const missing = check(root, { json: '' });
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /--json sans fichier/);
});

const designWithMotion = (motion) => design.replace('rounded:', `motion:\n${motion}\nrounded:`);

test('reads a motion list in the DESIGN.md header, as @google/design.md 0.5.0 writes it', (t) => {
  const root = fixture(t, {
    'DESIGN.md': designWithMotion([
      '  changement-d-etat:',
      '    duration: 100ms',
      '    delay: 0ms',
      '    timingFunction: ease-out',
      '  entree-de-surface:',
      '    duration: 250ms',
      '    timingFunction: "cubic-bezier(0.2, 0, 0, 1)"',
      '  pas-a-pas:',
      '    duration: 1200.5ms',
      '    delay: 50ms',
      '    timingFunction: steps(4, end)',
    ].join('\n')),
    'apps/web/app/page.tsx': "import { Card } from '@gaia/ui';\n",
  });

  const result = check(root, { strict: true });

  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.findings, []);
  // Each movement as the check reads it: durations in milliseconds, 0 without a delay.
  assert.deepEqual(loadDesign(root).motion, [
    { name: 'changement-d-etat', duration: 100, delay: 0, timingFunction: 'ease-out' },
    { name: 'entree-de-surface', duration: 250, delay: 0, timingFunction: 'cubic-bezier(0.2, 0, 0, 1)' },
    { name: 'pas-a-pas', duration: 1200.5, delay: 50, timingFunction: 'steps(4, end)' },
  ]);
});

test('fails in every mode on a malformed motion list, naming the entry', (t) => {
  const page = { 'apps/web/app/page.tsx': "import { Card } from '@gaia/ui';\n" };
  const broken = {
    'not a table': ['  - duration: 100ms', /motion/],
    'entry not a table': ['  rapide: 100ms', /motion\.rapide/],
    'duration in seconds': ['  rapide:\n    duration: 0.1s\n    timingFunction: ease', /motion\.rapide\.duration/],
    'duration without unit': ['  rapide:\n    duration: 100\n    timingFunction: ease', /motion\.rapide\.duration/],
    'negative delay': ['  rapide:\n    duration: 100ms\n    delay: -10ms\n    timingFunction: ease', /motion\.rapide\.delay/],
    'unknown easing': ['  rapide:\n    duration: 100ms\n    timingFunction: bounce', /motion\.rapide\.timingFunction/],
    'missing duration': ['  rapide:\n    timingFunction: ease', /motion\.rapide\.duration/],
    'missing timingFunction': ['  rapide:\n    duration: 100ms', /motion\.rapide\.timingFunction/],
    'unknown property': ['  rapide:\n    duration: 100ms\n    timingFunction: ease\n    durée: 100ms', /motion\.rapide\.durée/],
  };

  for (const [name, [motion, message]] of Object.entries(broken)) {
    const root = fixture(t, { ...page, 'DESIGN.md': designWithMotion(motion) });
    for (const strict of [false, true]) {
      const result = check(root, { strict });
      assert.notEqual(result.status, 0, `${name}, strict: ${strict}`);
      assert.match(result.stderr, message, `${name}, strict: ${strict}`);
    }
  }
});

// The movements of the motion tests: a quick change, a ring that turns, a slow pulse and a spring.
const motionList = [
  '  changement:',
  '    duration: 150ms',
  '    timingFunction: ease',
  '  anneau:',
  '    duration: 700ms',
  '    timingFunction: linear',
  '  pulsation:',
  '    duration: 1500ms',
  '    timingFunction: ease-in-out',
  '  entree:',
  '    duration: 500ms',
  '    timingFunction: "cubic-bezier(0.29, 0.52, 0.06, 1)"',
  '  attente:',
  '    duration: 300ms',
  '    delay: 100ms',
  '    timingFunction: ease-out',
].join('\n');

test('a duration and a curve named in the motion list are silent, however the code writes them', (t) => {
  const root = fixture(t, {
    'DESIGN.md': designWithMotion(motionList),
    'packages/ui/src/styles.css': [
      '.a { transition: color 150ms ease, background-color 150ms; }',
      '.b { animation: tourne 700ms linear infinite; }',
      '.c { animation: palit 1.5s ease-in-out infinite; }',
      '.d { animation: entre 500ms cubic-bezier(0.29,0.52,0.06,1) both; }',
      '.e { transition: opacity .15s ease 0s; transition-duration: 1500ms; }',
      '.f { transition: opacity 300ms ease-out 100ms; }',
      '.g { transition: none; animation: none; transition-property: opacity; animation-name: tourne; }',
      '.h { transition-timing-function: linear; animation-duration: 0.7s; }',
      '',
    ].join('\n'),
  });

  const result = check(root, { strict: true });

  assert.equal(result.status, 0, result.stdout);
  assert.deepEqual(result.findings, []);
});

test('a duration, a curve or a delay the motion list does not name is reported on its line, with the value', (t) => {
  const root = fixture(t, {
    'DESIGN.md': designWithMotion(motionList),
    'apps/web/app/page.css': [
      '.a { transition: opacity 250ms ease; }',
      '.b { transition: color 150ms ease, transform 150ms ease-out; }',
      '.c { animation: tourne 0.9s linear infinite; }',
      '.d { transition: opacity 150ms ease 50ms; }',
      '.e { transition-duration: 220ms; }',
      '.f { animation-timing-function: steps(2); }',
      '',
    ].join('\n'),
  });

  const result = check(root);
  const values = result.stdout.split('\n').filter((line) => line.includes('[mouvement]'));

  assert.deepEqual(sorted(result.findings), [
    { file: 'apps/web/app/page.css', line: 1, rule: 'mouvement' },
    { file: 'apps/web/app/page.css', line: 2, rule: 'mouvement' },
    { file: 'apps/web/app/page.css', line: 3, rule: 'mouvement' },
    { file: 'apps/web/app/page.css', line: 4, rule: 'mouvement' },
    { file: 'apps/web/app/page.css', line: 5, rule: 'mouvement' },
    { file: 'apps/web/app/page.css', line: 6, rule: 'mouvement' },
  ]);
  assert.match(values[0], /250ms ease/);
  assert.match(values[1], /150ms ease-out/);
  assert.match(values[2], /0\.9s linear/);
  assert.match(values[3], /délai 50ms/);
  assert.match(values[4], /220ms/);
  assert.match(values[5], /steps\(2\)/);
  // The message names what the list allows.
  assert.match(values[0], /motion/);
});

test('without a motion list, every movement of the code is reported', (t) => {
  const root = fixture(t, { 'packages/ui/src/styles.css': '.a { transition: opacity 150ms ease; }\n' });

  assert.deepEqual(check(root).findings, [{ file: 'packages/ui/src/styles.css', line: 1, rule: 'mouvement' }]);
});

test('a movement written in a component, with element.animate(), is reported: only the stylesheet is checked against the list', (t) => {
  const root = fixture(t, {
    'DESIGN.md': designWithMotion(motionList),
    'packages/ui/src/toast.tsx': [
      'export function hide(element: HTMLElement) {',
      '  return element.animate([{ opacity: 1 }, { opacity: 0 }], 150);',
      '}',
      '',
    ].join('\n'),
  });

  assert.deepEqual(check(root).findings, [{ file: 'packages/ui/src/toast.tsx', line: 2, rule: 'mouvement' }]);
});

test('variable-inconnue: a var() of a stylesheet that nothing in the repository defines is reported, with or without a fallback', (t) => {
  const root = fixture(t, {
    'apps/web/app/sidebar.css': [
      '.lien:hover { background: var(--accent-soft); }',
      '.lien:focus { outline-color: var(--anneau, #0F1115); }',
      '.lien { color: var(--gaia-accent, var(--nuit-perdue)); }',
      '',
    ].join('\n'),
  });

  const result = check(root, { json: join(root, 'ecarts.json'), variables: true });

  assert.deepEqual(sorted(result.findings), [
    { file: 'apps/web/app/sidebar.css', line: 1, rule: 'variable-inconnue' },
    { file: 'apps/web/app/sidebar.css', line: 2, rule: 'variable-inconnue' },
    { file: 'apps/web/app/sidebar.css', line: 3, rule: 'variable-inconnue' },
    { file: 'apps/web/app/sidebar.css', line: 3, rule: 'variable-inconnue' },
  ]);
  const written = JSON.parse(readFileSync(join(root, 'ecarts.json'), 'utf8'));
  assert.deepEqual(written.map(({ value }) => value), ['--accent-soft', '--anneau', '--gaia-accent', '--nuit-perdue']);
});

test('variable-inconnue: a variable a stylesheet, the theme of the espace, a component or React Aria defines is silent', (t) => {
  const root = fixture(t, {
    'packages/ui/src/styles.css': ':root { --surface: #FFFFFF; }\n@property --anneau { syntax: "<color>"; inherits: true; initial-value: #0F1115; }\n',
    'packages/ui/src/theme.ts': 'export const theme = (accent: string) => ({ "--gaia-accent": accent, \'--gaia-accent-soft\': accent });\n',
    'apps/web/app/brand.tsx': "export const Brand = () => <header ref={(node) => node?.style.setProperty('--brand-height', '40px')} />;\n",
    'packages/ui/package.json': '{ "name": "@gaia/ui" }\n',
    'packages/ui/node_modules/react-aria-components/package.json': '{ "name": "react-aria-components" }\n',
    'packages/ui/node_modules/react-aria-components/dist/Popover.mjs': "const style = { '--trigger-width': width };\n",
    'apps/provider/app/console.css': [
      '.carte { background: var(--surface); outline-color: var(--anneau); }',
      '.lien { color: var(--gaia-accent); background: var(--gaia-accent-soft, #E2E7ED); }',
      '.marque { height: var(--brand-height); }',
      '.menu { inline-size: var(--trigger-width); }',
      '',
    ].join('\n'),
  });

  assert.deepEqual(check(root, { variables: true }).findings, []);
});

test('espace-insecable: an ordinary space before « ? », « ! », « : », « ; » or « » », or after « « », is reported in a string, a text, an attribute, a sentence composed around a value and a stylesheet', (t) => {
  const root = fixture(t, {
    'apps/web/app/dialog.tsx': [
      'export function Dialog({ name, count }: { name: string; count: number }) {',
      "  const title = 'Supprimer cette conversation ?';",
      '  const announced = `Supprimer ${name} ? Elle ne revient pas.`;',
      '  return (',
      '    <section title="Que voulez-vous faire ?" aria-label={`Compte : ${name}`}>',
      '      <h1>{title}</h1>',
      '      <p>Attention ! Votre brouillon est gardé ; rien ne part.</p>',
      '      <p>« {name} » compte {count} messages.</p>',
      '      <p>',
      '        Fin du cycle',
      '        : {announced}',
      '      </p>',
      '    </section>',
      '  );',
      '}',
      '',
    ].join('\n'),
    'apps/provider/src/messages.ts': "export const refused = 'Identifiant invalide : utilisez 1 à 30 lettres.';\n",
    'packages/ui/src/styles.css': '.gaia-table td::before { content: attr(data-label) " : "; }\n',
    // The code both applications share writes texts they show, and draws nothing: no other rule reads it.
    'packages/provisioning/src/format.js': "export const sizeMessage = (size) => `Le fichier dépasse ${size} ! Couleur de secours : #123456.`;\n",
  });

  const result = check(root, { json: join(root, 'ecarts.json') });

  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(sorted(result.findings), [
    { file: 'apps/provider/src/messages.ts', line: 1, rule: 'espace-insecable' },
    { file: 'apps/web/app/dialog.tsx', line: 2, rule: 'espace-insecable' },
    { file: 'apps/web/app/dialog.tsx', line: 3, rule: 'espace-insecable' },
    { file: 'apps/web/app/dialog.tsx', line: 5, rule: 'espace-insecable' },
    { file: 'apps/web/app/dialog.tsx', line: 5, rule: 'espace-insecable' },
    { file: 'apps/web/app/dialog.tsx', line: 7, rule: 'espace-insecable' },
    { file: 'apps/web/app/dialog.tsx', line: 7, rule: 'espace-insecable' },
    { file: 'apps/web/app/dialog.tsx', line: 8, rule: 'espace-insecable' },
    { file: 'apps/web/app/dialog.tsx', line: 8, rule: 'espace-insecable' },
    { file: 'apps/web/app/dialog.tsx', line: 10, rule: 'espace-insecable' },
    { file: 'packages/provisioning/src/format.js', line: 1, rule: 'espace-insecable' },
    { file: 'packages/provisioning/src/format.js', line: 1, rule: 'espace-insecable' },
    { file: 'packages/ui/src/styles.css', line: 1, rule: 'espace-insecable' },
  ]);
  // Each finding gives the text it stands in and how the space is written where that text is.
  const written = JSON.parse(readFileSync(join(root, 'ecarts.json'), 'utf8'));
  assert.deepEqual(written.filter(({ file }) => /styles\.css|messages\.ts/.test(file)).map(({ file, value }) => [file, value]), [
    ['packages/ui/src/styles.css', '.gaia-table td::before { content: attr(data-label) " : "; }'],
    ['apps/provider/src/messages.ts', 'Identifiant invalide : utilisez 1 à 30 lettres.'],
  ]);
  assert.match(result.stdout, /apps\/provider\/src\/messages\.ts:1 \[espace-insecable\].*devant « : ».*\\u00a0/);
  assert.match(result.stdout, /apps\/web\/app\/dialog\.tsx:7 \[espace-insecable\].*devant « ! ».*&nbsp;/);
  assert.match(result.stdout, /apps\/web\/app\/dialog\.tsx:8 \[espace-insecable\].*après « « ».*&nbsp;/);
  assert.match(result.stdout, /packages\/ui\/src\/styles\.css:1 \[espace-insecable\].*devant « : ».*\\a0/);
});

test('espace-insecable: a non-breaking space written visibly is silent, and so are a comment, a request to a database, code and a test', (t) => {
  const root = fixture(t, {
    'apps/web/app/dialog.tsx': [
      '// Faut-il supprimer ? Non : on garde « tout ».',
      '/* Attention ! */',
      'export function Dialog({ name, open }: { name: string; open?: boolean }) {',
      "  const title = open ? 'Supprimer cette conversation\\u00a0?' : `Compte\\u00a0: ${name}`;",
      '  return (',
      '    <section title="Que voulez-vous faire&nbsp;?" className={open ? "ouvert" : undefined}>',
      '      {/* Attention ! Rien ne part ; « tout » reste. */}',
      '      <h1>{title}</h1>',
      '      <p>«&nbsp;{name}&nbsp;» compte&nbsp;: {name.length > 3 ? name : null}</p>',
      '    </section>',
      '  );',
      '}',
      '',
    ].join('\n'),
    'apps/provider/src/workspaces.ts': [
      "export const read = (database: Database, slug: string) => database.prepare('SELECT name FROM workspace WHERE slug = ?').get(slug);",
      "export const rows = (database: Database, origin: string) => database.prepare(`SELECT ${columns} FROM workspace WHERE origin = ? AND state = ?`).all(origin, 'ready');",
      "export const cells = '.gaia-table :is(th, td)';",
      'export const page = (address: string, next?: number) => (next ? `${address} ?page=${next}` : address);',
      'export const marks = / [?!:;] /;',
      '',
    ].join('\n'),
    'packages/ui/src/styles.css': [
      '/* The label of a cell of a stacked table: « État : ». */',
      '.gaia-table td::before { content: attr(data-label) "\\a0: "; }',
      '.gaia-table :is(th, td) { display: none !important; }',
      '',
    ].join('\n'),
    'apps/web/test/dialog.test.mjs': "export const expected = 'Supprimer cette conversation ?';\n",
    'apps/web/app/dialog.test.tsx': "export const expected = 'Supprimer cette conversation ?';\n",
  });

  const result = check(root);

  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.findings, []);
});

test('readOptions collects repeatable --key=val options while preserving existing fields and rejecting bare or unknown flags', () => {
  const usage = 'check [--strict] [--console] [--shard=n/m] [--ecran=<nom>] [racine]';
  const parsed = readOptions(
    'Essai',
    usage,
    ['--strict', '--console', '--shard=1/3', '--ecran=connexion', '--ecran=chat privé', '--ecran=', 'racine'],
    ['shard'],
    ['strict', 'console'],
    ['ecran'],
  );
  assert.deepEqual(parsed, {
    strict: true,
    given: { strict: true, console: true },
    values: { shard: '1/3' },
    repeated: { ecran: ['connexion', 'chat privé', ''] },
    operands: ['racine'],
  });

  const omitted = readOptions('Essai', usage, [], ['shard'], ['strict', 'console'], ['ecran']);
  assert.deepEqual(omitted, {
    strict: false,
    given: { strict: false, console: false },
    values: {},
    repeated: { ecran: [] },
    operands: [],
  });

  const reportUrl = new URL('../../scripts/check-design/report.mjs', import.meta.url).href;
  for (const badArg of ['--ecran', '--inconnu']) {
    const res = spawnSync(
      process.execPath,
      ['--input-type=module', '-e', `import { readOptions } from ${JSON.stringify(reportUrl)}; readOptions('Essai', 'u', [${JSON.stringify(badArg)}], ['shard'], ['strict', 'console'], ['ecran']);`],
      { encoding: 'utf8' },
    );
    assert.equal(res.status, 2, badArg);
    assert.match(res.stderr, new RegExp(`option inconnue ${badArg}`), badArg);
  }
});
