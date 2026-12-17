// Rendered design check: reports the elements of the application's screens that drift from their component
// entries in DESIGN.md, the interactive elements no entry describes, what stays nuit under a client's
// apparence, what can no longer be read or told apart under it, a logo that does not fit its bar, and the
// entries and selector exceptions no screen shows. It starts the application in one
// disposable espace d'entreprise (Docker is needed), prepares it once through its normal interfaces (and its
// database, for the one thing none prepares: an unread credit alert), and opens every screen of
// check-design/screens.mjs in each of its states, under five fictitious apparences de
// l'espace, and under Gaia par défaut a second time with forced colours, where it only checks the borders of
// buttons and fields and the colours of pictograms. It also opens the console fournisseur of this checkout,
// started with a disposable state (disposable-console.mjs), on every screen of
// check-design/console-screens.mjs in each of its states, under Gaia's theme only, which is the console's:
// with and without forced colours, in the passes of Gaia par défaut. It saves a screenshot of every screen
// it renders, in captures/design-ecran/ (or the directory passed to --captures, unless --no-captures
// disables writing screenshots).
// With --shard=n/m, it renders only part n of m of the passes (see shardOf in check-design/screens.mjs).
// With --concurrency=<n>, it inspects up to n independent screens in parallel in the same browser.
// With --json=<file>, it also writes its findings to that file, one object per finding, for a program to
// read: see `record`.
// Usage: pnpm check:design:screen [--strict] [--shard=n/m] [--concurrency=<n>] [--json=<file>] [--console] [--ecran=<name>] [--captures=<dir> | --no-captures]
import { readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { answerRequests } from './check-design/answers.mjs';
import { apparenceFailure, apparences, consoleFailure } from './check-design/apparences.mjs';
import { consoleReaders, consoleScreens, consoleSessions } from './check-design/console-screens.mjs';
import { DesignError, readHeader } from './check-design/design.mjs';
import { googleLoginBrokerOrigin, isolatedContext, prepareEspace, readers, setApparence } from './check-design/espace.mjs';
import { recordMotion } from './check-design/motion.mjs';
import { inspectRenderedPage, screenCheck } from './check-design/page.mjs';
import { readOptions, report, stop } from './check-design/report.mjs';
import { capturesConfig, concurrencyOf, prepareCapturesDir, RunnerOptionError, runTasks } from './check-design/runner.mjs';
import { captureName, coverageOf, notReached, planOf, ScreenListError, screens, selectScreens, shardOf, stateLabel, viewports } from './check-design/screens.mjs';
import { startDisposableConsoles, withDisposableRun } from './disposable-console.mjs';
import { withDisposableTenant } from './disposable-tenant.mjs';
import { launchPreviewBrowser } from './preview-browser.mjs';

const name = 'Vérification du design à l’écran';

// The default directory for the screenshots of the last run, one per screen, state, apparence and width. CI uploads this directory.
const defaultCaptures = fileURLToPath(new URL('../captures/design-ecran/', import.meta.url));

// A pass over the screens, as findings and screenshots name it: an apparence, with forced colours or not.
const passLabel = ({ apparence, forcedColours }) => (forcedColours ? `${apparence.nom}, couleurs forcées` : apparence.nom);

const captureOf = (capturesDir, render, pass, viewport) =>
  join(capturesDir, captureName(render, { apparence: pass.apparence.nom, couleursForcees: pass.forcedColours }, viewport.width));

// Two image pixels per CSS pixel, as on the screens the captures are looked at: at one, they show blurred.
// The rules measure in CSS pixels, whatever the density.
const deviceScaleFactor = 2;

// Opens a screen in one state at one width, in one pass, and returns its findings. `site` is the application
// the screen belongs to: its origin, the sessions it is shown in, the data its answers are made from, its
// readers, the options of its browser contexts, what its fictitious espaces answer (the console's), why a
// screen does not show its apparence (`failure`), and the file that lists its screens (`screensFile`, which a
// state not reached names). A screen or a state that cannot be reached, a screen that does not show its apparence, that
// requests something outside the machine or that tries to change the application is an error: it must never
// pass as « no finding ».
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
    // The pass under forced colours is also the one under reduced motion, recorded from the first script on.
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
      apparence,
      forcedColours,
      survol: render.survol,
      capturePath,
      signal,
      reached: async () => {
        await render.reached(page);
        // A state the browser answers for is reached only once the page has asked.
        const notMade = await answers.notMade();
        if (notMade.length) throw Error(`la page n’a pas fait la requête ${notMade.join(', ')}.`);
      },
      notReachedError: (error) => notReached(render, error, site.screensFile),
      failure: site.failure,
      nothingLeft,
    });
    // An element without an entry is named in the message.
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
  name,
  usage,
  process.argv.slice(2),
  ['shard', 'concurrency', 'json', 'captures'],
  ['strict', 'console', 'no-captures'],
  ['ecran'],
);
if (operands.length) stop(name, `argument inattendu ${operands.join(', ')}. Usage : ${usage}`);
if (values.json === '') stop(name, `--json sans fichier. Usage : ${usage}`);

// A finding as --json writes it: its rule; on a screen, the screen, its state and variant, the apparence,
// whether colours are forced, the width, the component entry (null for an element without one) and the
// element, with, when the rule gives them, the selector of the entry, what is compared (`property`), the
// value found, the value expected and the box of the element in the screenshot, in pixels of the page (`box`:
// x, y, width, height); on a line of DESIGN.md, the file, the line and the component entry or the selector
// of the exception; and the message, in French. What does not apply is null.
const record = ({ rule, ecran = null, etat = null, variante = null, apparence = null, couleursForcees = null, largeur = null,
  component = null, element = null, selector = null, property = null, found = null, expected = null, box = null, file = null, line = null, message }) =>
  ({ rule, ecran, etat, variante, apparence, couleursForcees, largeur, component, element, selector, property, found, expected, box, file, line, message });

// An unreadable design or list of screens stops the check before anything is started.
let check, plan, consolePlan, shard, selection, concurrency, captures;
try {
  concurrency = concurrencyOf(values.concurrency);
  captures = capturesConfig({
    captures: values.captures,
    noCaptures: given['no-captures'],
    defaultDir: defaultCaptures,
  });
  check = screenCheck(readHeader(fileURLToPath(new URL('../', import.meta.url))));
  plan = planOf(screens);
  consolePlan = planOf(consoleScreens, { sessions: consoleSessions });
  shard = shardOf(values.shard);
  selection = selectScreens({
    screens,
    consoleScreens,
    ecran: repeated.ecran,
    consoleOnly: given.console,
    shard,
  });
} catch (error) {
  if (error instanceof DesignError || error instanceof ScreenListError || error instanceof RunnerOptionError) stop(name, error.message);
  throw error;
}

const selectedAppNames = new Set(selection.appScreens.map(({ nom }) => nom));
const selectedConsoleNames = new Set(selection.consoleScreens.map(({ nom }) => nom));
const appPlan = plan.filter(({ ecran }) => selectedAppNames.has(ecran));
const selectedConsolePlan = consolePlan.filter(({ ecran }) => selectedConsoleNames.has(ecran));

prepareCapturesDir(captures);

// The page writes to its clipboard, as the member copies Gaia's answer and the fournisseur an invitation link.
const contextOptions = { permissions: ['clipboard-read', 'clipboard-write'] };

async function startConsoles(run) {
  const started = await startDisposableConsoles(run);
  const consoleSite = ({ origin, session }) => ({
    origin, sessions: { fournisseur: session }, donnees: {}, readers: consoleReaders, failure: consoleFailure,
    screensFile: 'scripts/check-design/console-screens.mjs', espacesFictifs: started.espaces, contextOptions,
  });
  return { remplie: consoleSite(started.remplie), vide: consoleSite(started.vide) };
}

// Every state of a plan at each width, in one pass, each on the site `siteOf` gives for it.
async function inspectPlan(browser, run, list, siteOf, pass) {
  const tasks = list.flatMap((render) =>
    viewports
      .filter(({ width }) => render.largeurs.includes(width))
      .map((viewport) => ({
        render,
        viewport,
        serial: render.serie || Object.keys(render.espaceFictif ?? {}).length > 0,
        label: `écran ${render.ecran}, ${stateLabel(render)}, ${passLabel(pass)}, ${viewport.width} px`,
      })));
  run.stage(passLabel(pass));
  return runTasks(tasks, (task, signal) =>
    inspectScreen(browser, siteOf(task.render), check, task.render, pass, task.viewport, { signal, captures }),
  { concurrency, signal: run.signal });
}

let findings;
if (selection.needsTenant) {
  try {
    findings = await withDisposableTenant(async (tenant) => {
      tenant.stage('navigateur');
      const browser = await launchPreviewBrowser({ args: tenant.browserArgs, signal: tenant.signal });
      tenant.onCleanup('navigateur', () => browser.close());
      const { admin, espace } = await prepareEspace(browser, tenant);
      const site = {
        origin: tenant.origin, sessions: espace.sessions, donnees: espace, readers, failure: apparenceFailure,
        screensFile: 'scripts/check-design/screens.mjs', contextOptions,
      };
      // The console fournisseur, only when selected console screens run under Gaia par défaut.
      const consoles = selection.needsConsole ? await startConsoles(tenant) : undefined;
      const found = [];
      const appPasses = new Set(selection.appPasses);
      const consolePasses = new Set(selection.consolePasses);
      for (const apparence of apparences) {
        const own = shard.passes.filter((pass) => pass.apparence === apparence && (appPasses.has(pass) || consolePasses.has(pass)));
        if (!own.length) continue;
        tenant.signal.throwIfAborted();
        tenant.stage(`apparence ${apparence.nom}`);
        await setApparence(admin, tenant, apparence);
        for (const pass of own) {
          if (appPasses.has(pass)) found.push(...await inspectPlan(browser, tenant, appPlan, () => site, pass));
          if (consolePasses.has(pass)) found.push(...await inspectPlan(browser, tenant, selectedConsolePlan, (render) => consoles[render.inventaire ?? 'remplie'], pass));
        }
      }
      return found;
    }, { googleLoginBrokerOrigin });
  } catch (error) {
    // Nothing was started: Docker is missing, or is not local.
    console.error(`${name} impossible : l’espace jetable n’a pas pu démarrer (${error.message}). Docker est nécessaire, comme pour les aperçus isolés.`);
    process.exitCode = 1;
  }
} else {
  findings = await withDisposableRun(async (run) => {
    run.stage('navigateur');
    const browser = await launchPreviewBrowser({ signal: run.signal });
    run.onCleanup('navigateur', () => browser.close());
    const consoles = await startConsoles(run);
    const found = [];
    for (const pass of selection.consolePasses) {
      found.push(...await inspectPlan(browser, run, selectedConsolePlan, (render) => consoles[render.inventaire ?? 'remplie'], pass));
    }
    return found;
  });
}
// After a failure or an interruption, the exit status is already set and nothing is reported.
if (findings) {
  // What no screen showed concerns DESIGN.md, on the line that names it. Only the first part sees every
  // screen under Gaia par défaut: it alone says it, once, and never on a filtered run.
  const { findings: coverage, planned } = shard.first && !selection.filtered ? check.finish() : { findings: [], planned: [] };
  const unseen = coverage.map((finding) => ({ where: `${finding.file}:${finding.line}`, ...finding }));
  const scopeLabel = selection.filtered ? `${shard.label} (${selection.filterSummary})` : shard.label;
  report(`${name}${scopeLabel}`, [...findings, ...unseen], { strict, title: 'Design à l’écran' });
  if (values.json) writeFileSync(values.json, `${JSON.stringify([...findings, ...unseen].map(record), null, 2)}\n`);
  if (selection.filtered) console.log(`Filtre actif : ${selection.filterSummary} (couverture globale de DESIGN.md désactivée).`);
  if (planned.length) console.log(`Fiches prévues, sur aucun écran (pour information) : ${planned.join(', ')}.`);
  if (selection.appScreens.length && selection.appPasses.length) {
    console.log(`\nÉcrans et états vérifiés${shard.label}, sous ${selection.appPasses.map(passLabel).join(' ; ')} :\n${coverageOf(selection.appScreens).join('\n')}`);
  }
  if (selection.consoleScreens.length && selection.consolePasses.length) {
    console.log(`\nÉcrans de la console fournisseur vérifiés${shard.label}, sous ${selection.consolePasses.map(passLabel).join(' ; ')} :\n${coverageOf(selection.consoleScreens).join('\n')}`);
  }
}
// The findings may be written beside them, with --json.
if (captures.enabled) {
  const saved = readdirSync(captures.dir).filter((file) => file.endsWith('.png')).length;
  if (saved) console.log(`Captures d’écran (${saved}) : ${captures.dir}`);
}
