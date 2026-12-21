// The custom properties of the interface (#320): those something in the repository defines, and the rule that
// reports a var() of a stylesheet that nothing defines. Such a reference paints its fallback, or nothing, on
// every screen, without a finding of any other rule: `var(--accent-soft)`, read by a link of the sidebar while
// only --gaia-accent-soft was ever set, went unnoticed (#250).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { blank, lineAt } from './text.mjs';

// What defines a custom property: a declaration (`--name: …`) or an `@property --name` rule of a stylesheet; in
// a script, a string that is exactly its name, as the theme of the espace (`"--gaia-accent": accent`), a
// component (`style.setProperty('--x', …)`) or next/font (`variable: '--gaia-font-geist'`) write it.
const declared = /(?<![\w-])(--[\w-]+)\s*:/g;
const registered = /@property\s+(--[\w-]+)/g;
const named = /(["'`])(--[\w-]+)\1/g;

// Comments and strings of a stylesheet are not declarations; url() contents are not either.
const cssNoise = /\/\*[\s\S]*?\*\/|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|(?<=\burl\()[^)]*/gi;

// The components of React Aria, on which @gaia/ui builds its own, set custom properties of their own on what
// they render (`--trigger-width` on a popover): they are read from its built files, beside @gaia/ui.
const reactAria = 'packages/ui/node_modules/react-aria-components/dist';

function* filesUnder(root, directory, wanted) {
  let entries;
  try { entries = readdirSync(join(root, directory), { withFileTypes: true }); }
  catch (error) { if (['ENOENT', 'ENOTDIR'].includes(error.code)) return; throw error; }
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) yield* filesUnder(root, path, wanted);
    else if (wanted(entry.name)) yield path;
  }
}

// The custom properties something defines, from the stylesheets and scripts of the interface sources (`files`,
// each a path from the root) and from the components of React Aria.
export function definedVariables(root, files) {
  const defined = new Set();
  const scripts = [...files.filter((path) => /\.(ts|tsx)$/.test(path)), ...filesUnder(root, reactAria, (name) => name.endsWith('.mjs'))];
  for (const path of files.filter((file) => file.endsWith('.css'))) {
    const text = readFileSync(join(root, path), 'utf8').replace(cssNoise, blank);
    for (const pattern of [declared, registered]) for (const [, name] of text.matchAll(pattern)) defined.add(name);
  }
  for (const path of scripts) for (const [, , name] of readFileSync(join(root, path), 'utf8').matchAll(named)) defined.add(name);
  return defined;
}

// Every var() of a stylesheet names a custom property something defines, its fallbacks included: a fallback
// does not save the reference, it hides that the property is never set.
export function unknownVariableRule({ text, path, variables }) {
  if (!path.endsWith('.css')) return [];
  const findings = [];
  for (const match of text.replace(cssNoise, blank).matchAll(/var\(\s*(--[\w-]+)/g)) {
    const [, name] = match;
    if (variables.has(name)) continue;
    findings.push({
      line: lineAt(text, match.index),
      rule: 'variable-inconnue',
      value: name,
      message: `variable « ${name} » que rien ne définit dans le dépôt : ni une feuille de styles, ni le thème de l’espace, ni un composant ; elle ne donne que sa valeur de secours, ou rien.`,
    });
  }
  return findings;
}
