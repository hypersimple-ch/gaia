// CLI adapter for the rendered design check (scripts/check-design/plan.mjs).
// Usage: pnpm check:design:screen [--strict] [--shard=n/m] [--concurrency=<n>] [--json=<file>] [--console] [--ecran=<name>] [--captures=<dir> | --no-captures]
import { readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { answerRequests } from './check-design/answers.mjs';
import { apparenceFailure, apparences, consoleFailure } from './check-design/apparences.mjs';
import { consoleReaders, consoleScreens, consoleSessions } from './check-design/console-screens.mjs';
import { DesignError, loadDesign } from './check-design/design.mjs';
import { googleLoginBrokerOrigin, isolatedContext, prepareEspace, readers, setApparence } from './check-design/espace.mjs';
import { recordMotion } from './check-design/motion.mjs';
import { inspectRenderedPage, screenCheck } from './check-design/page.mjs';
import { buildRunPlan, coverageOf, notReached, RunnerOptionError, runPlan, ScreenListError } from './check-design/plan.mjs';
import { readOptions, report, stop } from './check-design/report.mjs';
import { captureName, passLabel, stateLabel } from './check-design/screen-meta.mjs';
import { screens } from './check-design/screens.mjs';
import { startDisposableConsoles, withDisposableRun } from './disposable-console.mjs';
import { withDisposableTenant } from './disposable-tenant.mjs';
import { launchPreviewBrowser } from './preview-browser.mjs';

const name = 'Vérification du design à l’écran';
const defaultCaptures = fileURLToPath(new URL('../captures/design-ecran/', import.meta.url));
const deviceScaleFactor = 2;
const contextOptions = { permissions: ['clipboard-read', 'clipboard-write'] };

const captureOf = (capturesDir, render, pass, viewport) =>
  join(capturesDir, captureName(render, { apparence: pass.apparence.nom, couleursForcees: pass.forcedColours }, viewport.width));

async function inspectScreen(browser, site, check, render, pass, viewport, { signal, captures } = {}) {
  signal?.throwIfAborted();
  const { origin, donnees } = site;
  const { apparence, forcedColours } = pass;
  const { context, escaped, writes } = await isolatedContext(browser, site,
    { viewport, deviceScaleFactor, storageState: render.session ? site.sessions[render.session] : undefined, ...site.contextOptions },
    { readOnly: true, readers: site.readers });
  const closeOnAbort = () => { void context.close().catch(() => {}); };
  signal?.addEventListener('abort', closeOnAbort, { once: true });
  try {
    signal?.throwIfAborted();
    site.espacesFictifs?.answer(render.espaceFictif);
    const page = await context.newPage();
    page.setDefaultTimeout(30_000);
    if (forcedColours) {
      await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
      await page.addInitScript(recordMotion);
    }
    const answers = await answerRequests(page, render.reponses, donnees);
    const path = typeof render.path === 'function' ? render.path(donnees) : render.path;
    const response = await page.goto(`${origin}${path}`);
    if (render.statut === undefined ? !response?.ok() : response?.status() !== render.statut) {
      throw Error(`l’écran ne répond pas${render.statut === undefined ? '' : ` par ${render.statut}`} (HTTP ${response?.status() ?? 'inconnu'}).`);
    }
    const capturePath = captures?.enabled ? captureOf(captures.dir, render, pass, viewport) : null;
    const nothingLeft = () => {
      if (escaped.length) throw Error(`l’écran a demandé des adresses hors de la machine, refusées : ${[...new Set(escaped)].join(', ')}.`);
      if (writes.length) throw Error(`l’écran a voulu modifier l’espace, refusé : ${[...new Set(writes)].join(', ')}.`);
    };
    const findings = await inspectRenderedPage(page, check, {
      apparence, forcedColours, survol: render.survol, capturePath, signal,
      reached: async () => {
        await render.reached(page);
        const notMade = await answers.notMade();
        if (notMade.length) throw Error(`la page n’a pas fait la requête ${notMade.join(', ')}.`);
      },
      notReachedError: (error) => notReached(render, error, site.screensFile),
      failure: site.failure,
      nothingLeft,
    });
    return findings.map(({ component, element, rule, message, selector, property, found, expected, box }) => ({
      where: `${render.ecran} (${stateLabel(render)}, ${passLabel(pass)}, ${viewport.width} px) ${component ?? 'sans fiche'}`, rule, message,
      ecran: render.ecran, etat: render.etat, variante: render.variante ?? null, apparence: apparence.nom, couleursForcees: forcedColours,
      largeur: viewport.width, component: component ?? null, element: element ?? null, selector, property, found, expected, box,
    }));
  } finally {
    signal?.removeEventListener('abort', closeOnAbort);
    site.espacesFictifs?.answer();
    await context.close().catch((error) => { if (!signal?.aborted) throw error; });
  }
}

const usage = 'pnpm check:design:screen [--strict] [--shard=n/m] [--concurrency=<n>] [--json=<fichier>] [--console] [--ecran=<nom>] [--captures=<dossier> | --no-captures]';
const { strict, given, values, repeated, operands } = readOptions(
  name, usage, process.argv.slice(2), ['shard', 'concurrency', 'json', 'captures'], ['strict', 'console', 'no-captures'], ['ecran'],
);
if (operands.length) stop(name, `argument inattendu ${operands.join(', ')}. Usage : ${usage}`);
if (values.json === '') stop(name, `--json sans fichier. Usage : ${usage}`);

const record = ({ rule, ecran = null, etat = null, variante = null, apparence = null, couleursForcees = null, largeur = null,
  component = null, element = null, selector = null, property = null, found = null, expected = null, box = null, file = null, line = null, message }) =>
  ({ rule, ecran, etat, variante, apparence, couleursForcees, largeur, component, element, selector, property, found, expected, box, file, line, message });

let check, plan;
try {
  check = screenCheck(loadDesign(fileURLToPath(new URL('../', import.meta.url))));
  plan = buildRunPlan({
    screens, consoleScreens, consoleSessions, ecran: repeated.ecran, consoleOnly: given.console,
    shard: values.shard, concurrency: values.concurrency, captures: values.captures, noCaptures: given['no-captures'],
    defaultCapturesDir: defaultCaptures,
  });
} catch (error) {
  if (error instanceof DesignError || error instanceof ScreenListError || error instanceof RunnerOptionError) stop(name, error.message);
  throw error;
}

async function startConsoles(run) {
  const started = await startDisposableConsoles(run);
  const consoleSite = ({ origin, session }) => ({
    origin, sessions: { fournisseur: session }, donnees: {}, readers: consoleReaders, failure: consoleFailure,
    screensFile: 'scripts/check-design/console-screens.mjs', espacesFictifs: started.espaces, contextOptions,
  });
  return { remplie: consoleSite(started.remplie), vide: consoleSite(started.vide) };
}

let result;
try {
  result = await runPlan(plan, {
    withTenant: (fn) => withDisposableTenant(fn, { googleLoginBrokerOrigin }),
    withRun: withDisposableRun,
    launchBrowser: (run) => launchPreviewBrowser({ args: run.browserArgs, signal: run.signal }),
    prepareEspace: async (browser, tenant) => {
      const prepared = await prepareEspace(browser, tenant);
      return { ...prepared, site: { origin: tenant.origin, sessions: prepared.espace.sessions, donnees: prepared.espace, readers, failure: apparenceFailure, screensFile: 'scripts/check-design/screens.mjs', contextOptions } };
    },
    startConsoles,
    setApparence,
    inspectScreen,
    check,
    apparenceOrder: apparences,
  });
} catch (error) {
  if (plan.selection.needsTenant) {
    console.error(`${name} impossible : l’espace jetable n’a pas pu démarrer (${error.message}). Docker est nécessaire, comme pour les aperçus isolés.`);
    process.exitCode = 1;
  } else throw error;
}

if (result) {
  const { selection, shard } = plan;
  const unseen = result.coverage.map((finding) => ({ where: `${finding.file}:${finding.line}`, ...finding }));
  const scopeLabel = selection.filtered ? `${shard.label} (${selection.filterSummary})` : shard.label;
  report(`${name}${scopeLabel}`, [...result.findings, ...unseen], { strict, title: 'Design à l’écran' });
  if (values.json) writeFileSync(values.json, `${JSON.stringify([...result.findings, ...unseen].map(record), null, 2)}\n`);
  if (selection.filtered) console.log(`Filtre actif : ${selection.filterSummary} (couverture globale de DESIGN.md désactivée).`);
  if (result.planned.length) console.log(`Fiches prévues, sur aucun écran (pour information) : ${result.planned.join(', ')}.`);
  if (selection.appScreens.length && selection.appPasses.length) {
    console.log(`\nÉcrans et états vérifiés${shard.label}, sous ${selection.appPasses.map(passLabel).join(' ; ')} :\n${coverageOf(selection.appScreens).join('\n')}`);
  }
  if (selection.consoleScreens.length && selection.consolePasses.length) {
    console.log(`\nÉcrans de la console fournisseur vérifiés${shard.label}, sous ${selection.consolePasses.map(passLabel).join(' ; ')} :\n${coverageOf(selection.consoleScreens).join('\n')}`);
  }
}
if (plan.captures.enabled) {
  const saved = readdirSync(plan.captures.dir).filter((file) => file.endsWith('.png')).length;
  if (saved) console.log(`Captures d’écran (${saved}) : ${plan.captures.dir}`);
}
