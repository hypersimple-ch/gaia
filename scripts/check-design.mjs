// Design check: reports interface code that drifts from DESIGN.md.
// With --json=<file>, it also writes its findings to that file, one object per finding, for a program to
// read: see `record`.
// Usage: pnpm check:design [--strict] [--json=<file>] [root]
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyExceptions, DesignError, readDesign } from './check-design/design.mjs';
import { readOptions, report, stop } from './check-design/report.mjs';
import { rules } from './check-design/rules.mjs';
import { nonBreakingSpaceRule } from './check-design/spaces.mjs';
import { componentStyle } from './check-design/tsx.mjs';
import { definedVariables } from './check-design/variables.mjs';

// Interface source the check reads, relative to the inspected root.
const sources = [
  { directory: 'packages/ui', shared: true },
  { directory: 'apps/web', shared: false },
  { directory: 'apps/provider', shared: false },
];
// Code that draws nothing but writes texts the interface shows (a date, a refusal): read for its texts only.
const textSources = ['packages/provisioning'];

// Dependencies, build output and tests are not shipped interface code. A test folder counts only at
// the root of a package: deeper, a folder named « test » can be a Next.js route.
const skippedEverywhere = new Set(['node_modules', '.next', 'dist', '__tests__']);
const skippedAtPackageRoot = new Set(['test', 'tests']);
const shipped = (name) => !/\.(test|spec)\.[^.]+$/.test(name);
const isInterfaceFile = (name) => /\.(css|tsx)$/.test(name) && shipped(name);
// A text the interface shows is also written outside its components and its stylesheets: a message of the
// server, a sentence a script composes.
const writesTexts = (name) => /\.(css|[cm]?[jt]sx?)$/.test(name) && !name.endsWith('.d.ts') && shipped(name);
// The files that may define a custom property: stylesheets, components and their scripts, as the theme of the espace.
const definesVariables = (name) => /\.(css|ts|tsx)$/.test(name) && shipped(name);

function* sourceFiles(root, directory, wanted, atPackageRoot = true) {
  let entries;
  try { entries = readdirSync(join(root, directory), { withFileTypes: true }); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      const skipped = skippedEverywhere.has(entry.name) || (atPackageRoot && skippedAtPackageRoot.has(entry.name));
      if (!skipped) yield* sourceFiles(root, path, wanted, false);
    } else if (entry.isFile() && wanted(entry.name)) yield path;
  }
}

function check(root, design) {
  const findings = [];
  // The custom properties something defines, read once for the whole repository.
  const variables = definedVariables(root, sources.flatMap(({ directory }) => [...sourceFiles(root, directory, definesVariables)]));
  for (const { directory, shared } of sources) {
    for (const path of sourceFiles(root, directory, writesTexts)) {
      const text = readFileSync(join(root, path), 'utf8');
      const file = path.split(sep).join('/');
      // A component's style contexts, read once for every rule.
      const component = file.endsWith('.tsx') ? componentStyle(text) : null;
      // Every file that writes a text answers for its spaces; a component or a stylesheet, for every rule.
      for (const rule of isInterfaceFile(file) ? [...rules, nonBreakingSpaceRule] : [nonBreakingSpaceRule]) {
        for (const finding of rule({ text, path: file, component, shared, design, variables })) findings.push({ file, ...finding });
      }
    }
  }
  for (const directory of textSources) {
    for (const path of sourceFiles(root, directory, writesTexts)) {
      const file = path.split(sep).join('/');
      for (const finding of nonBreakingSpaceRule({ text: readFileSync(join(root, path), 'utf8'), path: file })) findings.push({ file, ...finding });
    }
  }
  return findings;
}

const name = 'Vérification du design';
const usage = 'pnpm check:design [--strict] [--json=<fichier>] [racine]';
const { strict, values, operands: roots } = readOptions(name, usage, process.argv.slice(2), ['json']);
if (roots.length > 1) stop(name, `une seule racine à inspecter, reçu ${roots.join(', ')}.`);
if (values.json === '') stop(name, `--json sans fichier. Usage : ${usage}`);
const root = resolve(roots[0] ?? fileURLToPath(new URL('../', import.meta.url)));

// A finding as --json writes it: its rule, its file (relative to the inspected root), its line, the value
// found and the message, in French.
const record = ({ rule, file, line, value, message }) => ({ rule, file, line, value, message });

let design;
try { design = readDesign(root); }
catch (error) { if (error instanceof DesignError) stop(name, error.message); throw error; }
const findings = applyExceptions(check(root, design), design.exceptions);
// File paths are relative to the inspected root, as the pull request shows them.
report(name, findings.map((finding) => ({ where: `${finding.file}:${finding.line}`, ...finding })), { strict, title: 'Design' });
if (values.json) writeFileSync(values.json, `${JSON.stringify(findings.map(record), null, 2)}\n`);
