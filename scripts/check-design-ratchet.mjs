// CLI adapter for the design ratchet (scripts/check-design/ratchet.mjs).
// Usage: pnpm check:design:ratchet [--code=<file>] [--screen=<file>] [--shard=n/m] [--ecran=<name>] [--base=<folder>] [--prune] [--inherit] [root]
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { consoleScreens } from './check-design/console-screens.mjs';
import { runRatchet } from './check-design/ratchet.mjs';
import { readOptions, stop } from './check-design/report.mjs';
import { screens } from './check-design/screens.mjs';

const name = 'Cliquet du design';
const usage = 'pnpm check:design:ratchet [--code=<fichier>] [--screen=<fichier>] [--shard=n/m] [--ecran=<nom>] [--base=<dossier>] [--prune] [--inherit] [racine]';
const { values, given: { prune, inherit }, repeated, operands: roots } = readOptions(
  name, usage, process.argv.slice(2), ['code', 'screen', 'shard', 'base'], ['prune', 'inherit'], ['ecran'],
);
if (roots.length > 1) stop(name, `une seule racine, reçu ${roots.join(', ')}.`);
const root = roots[0] ?? fileURLToPath(new URL('../', import.meta.url));
const result = runRatchet({
  root, codeFile: values.code, screenFile: values.screen, shard: values.shard, ecran: repeated.ecran,
  base: values.base, prune, inherit, screens, consoleScreens, title: name, usage,
});
if (result.error) stop(name, result.error);
console.log(result.summary);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, result.summary);
if (result.annotation && process.env.GITHUB_ACTIONS === 'true') console.log(result.annotation);
if (result.exitCode !== 0) process.exitCode = result.exitCode;
