// Design check: reports interface code that drifts from DESIGN.md.
// Usage: pnpm check:design [--strict] [root]
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyExceptions, DesignError, readDesign } from './check-design/design.mjs';
import { rules } from './check-design/rules.mjs';
import { componentStyle } from './check-design/tsx.mjs';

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

function check(root, design) {
  const findings = [];
  for (const { directory, shared } of sources) {
    for (const path of interfaceFiles(root, directory)) {
      const text = readFileSync(join(root, path), 'utf8');
      const file = path.split(sep).join('/');
      // A component's style contexts, read once for every rule.
      const component = file.endsWith('.tsx') ? componentStyle(text) : null;
      for (const rule of rules) {
        for (const finding of rule({ text, path: file, component, shared, design })) findings.push({ file, ...finding });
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

let design;
try { design = readDesign(root); }
catch (error) { if (error instanceof DesignError) fail(error.message); throw error; }
const findings = applyExceptions(check(root, design), design.exceptions);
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
