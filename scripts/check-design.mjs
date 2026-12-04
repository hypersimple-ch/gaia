// Design check: reports interface code that drifts from DESIGN.md.
// Usage: pnpm check:design [--strict] [root]
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// Interface source the check reads, relative to the inspected root.
const sources = [
  { directory: 'packages/ui', shared: true },
  { directory: 'apps/web', shared: false },
  { directory: 'apps/provider', shared: false },
];

// Dependencies, build output and tests are not shipped interface code.
const skippedDirectories = new Set(['node_modules', '.next', 'dist', 'build', 'out', 'coverage', 'test', 'tests', '__tests__']);
const isInterfaceFile = (name) => /\.(css|tsx)$/.test(name) && !/\.(test|spec)\.[^.]+$/.test(name);

function* interfaceFiles(root, directory) {
  let entries;
  try { entries = readdirSync(join(root, directory), { withFileTypes: true }); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) { if (!skippedDirectories.has(entry.name)) yield* interfaceFiles(root, path); }
    else if (entry.isFile() && isInterfaceFile(entry.name)) yield path;
  }
}

const lineAt = (text, index) => text.slice(0, index).split('\n').length;

// Every component goes through @gaia/ui: only the shared UI package may use React Aria directly.
function importRule({ text, shared }) {
  if (shared) return [];
  const findings = [];
  const pattern = /\b(?:import|export)\b[^'";]*?['"](react-aria-components(?:\/[^'"]*)?)['"]/g;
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

function check(root) {
  const findings = [];
  for (const { directory, shared } of sources) {
    for (const path of interfaceFiles(root, directory)) {
      const text = readFileSync(join(root, path), 'utf8');
      const file = path.split(sep).join('/');
      for (const rule of rules) {
        for (const finding of rule({ file, text, shared })) findings.push({ file, ...finding });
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

const findings = check(root);
for (const { file, line, rule, message } of findings) console.log(`${file}:${line} [${rule}] ${message}`);

if (findings.length === 0) {
  console.log('Vérification du design : aucun écart.');
} else {
  const counts = Map.groupBy(findings, (finding) => finding.rule);
  console.log(`\nVérification du design : ${findings.length} écart${findings.length > 1 ? 's' : ''}.`);
  for (const [rule, list] of counts) console.log(`  ${rule} : ${list.length}`);
}
if (strict && findings.length) process.exitCode = 1;
