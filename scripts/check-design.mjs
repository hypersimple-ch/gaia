// Design check: reports interface code that drifts from DESIGN.md.
// Usage: pnpm check:design [--strict] [root]
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

// Interface source the check reads, relative to the inspected root.
const sources = [
  { directory: 'packages/ui', shared: true },
  { directory: 'apps/web', shared: false },
  { directory: 'apps/provider', shared: false },
];

// Dependencies, build output and tests are not shipped interface code. A test folder counts only at
// the root of a package: deeper, a folder named « test » can be a Next.js route.
const skippedEverywhere = new Set(['node_modules', '.next', 'dist', '__tests__']);
const skippedAtPackageRoot = new Set(['test', 'tests']);
const isInterfaceFile = (name) => /\.(css|tsx)$/.test(name) && !/\.(test|spec)\.[^.]+$/.test(name);

function* interfaceFiles(root, directory, atPackageRoot = true) {
  let entries;
  try { entries = readdirSync(join(root, directory), { withFileTypes: true }); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      const skipped = skippedEverywhere.has(entry.name) || (atPackageRoot && skippedAtPackageRoot.has(entry.name));
      if (!skipped) yield* interfaceFiles(root, path, false);
    } else if (entry.isFile() && isInterfaceFile(entry.name)) yield path;
  }
}

const lineAt = (text, index) => text.slice(0, index).split('\n').length;

// Every component goes through @gaia/ui: only the shared UI package may use React Aria directly.
function importRule({ text, shared }) {
  if (shared) return [];
  const findings = [];
  // Static, type-only and re-exported (`… from '…'`), bare `import '…'`, `import('…')` and `require('…')`,
  // subpaths included. A string that merely names the package is not an import.
  const pattern = /\b(?:(?:import|export)\b[^'";]*?\bfrom|import|(?:import|require)\s*\()\s*['"](react-aria-components(?:\/[^'"]*)?)['"]/g;
  for (const match of text.matchAll(pattern)) {
    findings.push({
      line: lineAt(text, match.index),
      rule: 'import',
      message: `import direct de « ${match[1]} » ; autorisé : les composants de @gaia/ui.`,
    });
  }
  return findings;
}

const rules = [importRule];

// The DESIGN.md front matter is the only source of allowed values.
function readTokens(root) {
  let text;
  try { text = readFileSync(join(root, 'DESIGN.md'), 'utf8'); }
  catch (error) {
    if (error.code === 'ENOENT') fail(`DESIGN.md introuvable dans ${root}.`);
    throw error;
  }
  const header = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
  if (!header) fail('DESIGN.md doit commencer par un en-tête YAML entre deux lignes « --- ».');
  let tokens;
  // The leading newline stands for the opening « --- », so error lines match DESIGN.md.
  try { tokens = parse(`\n${header[1]}`); }
  catch (error) { fail(`en-tête YAML de DESIGN.md illisible : ${error.message}`); }
  if (tokens === null || typeof tokens !== 'object' || Array.isArray(tokens)) {
    fail('l’en-tête YAML de DESIGN.md doit être une table de clés (colors, rounded, typography…).');
  }
  return tokens;
}

function check(root, tokens) {
  const findings = [];
  for (const { directory, shared } of sources) {
    for (const path of interfaceFiles(root, directory)) {
      const text = readFileSync(join(root, path), 'utf8');
      const file = path.split(sep).join('/');
      for (const rule of rules) {
        for (const finding of rule({ text, shared, tokens })) findings.push({ file, ...finding });
      }
    }
  }
  return findings;
}

function fail(message) {
  console.error(`Vérification du design impossible : ${message}`);
  process.exit(2);
}

const options = process.argv.slice(2);
const strict = options.includes('--strict');
const unknown = options.filter((option) => option.startsWith('-') && option !== '--strict');
if (unknown.length) fail(`option inconnue ${unknown.join(', ')}. Usage : pnpm check:design [--strict] [racine]`);
const roots = options.filter((option) => !option.startsWith('-'));
if (roots.length > 1) fail(`une seule racine à inspecter, reçu ${roots.join(', ')}.`);
const root = resolve(roots[0] ?? fileURLToPath(new URL('../', import.meta.url)));

const tokens = readTokens(root);
const findings = check(root, tokens);
// Workflow commands escape their data and, more strictly, their properties.
const escapeData = (value) => value.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
const escapeProperty = (value) => escapeData(value).replaceAll(':', '%3A').replaceAll(',', '%2C');
const inGitHubActions = process.env.GITHUB_ACTIONS === 'true';

for (const { file, line, rule, message } of findings) {
  console.log(`${file}:${line} [${rule}] ${message}`);
  // Shown on the pull request line; file paths are relative to the inspected root.
  if (inGitHubActions) {
    console.log(`::warning file=${escapeProperty(file)},line=${line},title=${escapeProperty(`Design : ${rule}`)}::${escapeData(message)}`);
  }
}

if (findings.length === 0) {
  console.log('Vérification du design : aucun écart.');
} else {
  const counts = Map.groupBy(findings, (finding) => finding.rule);
  console.log(`\nVérification du design : ${findings.length} écart${findings.length > 1 ? 's' : ''}.`);
  for (const [rule, list] of counts) console.log(`  ${rule} : ${list.length}`);
}
if (strict && findings.length) process.exitCode = 1;
