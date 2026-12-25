// Unified rendered design check planner and bounded parallel runner: merges runner.mjs, the
// planning/selection/sharding/route-coverage logic from screens.mjs, and the preflight/loop
// orchestration from check-design-screen.mjs behind buildRunPlan + runPlan with injected adapters.
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { resolve, sep } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { apparences, gaiaParDefaut } from './apparences.mjs';
import { grandEcran, passLabel, passes, sessions, stateLabel, states, viewports, viewportsOf } from './screen-meta.mjs';

// An invalid runner option (--concurrency, --captures, --no-captures): stops the check before anything is started.
export class RunnerOptionError extends Error {}

// A list of screens that cannot be followed: the check stops in every mode rather than leave a gap.
export class ScreenListError extends Error {}

const invalidConcurrency = (value) => new RunnerOptionError(`concurrence « ${value} » : attendu un entier positif (au moins 1).`);

// Default bounded worker count for concurrent screen inspection.
export function defaultConcurrency() {
  return Math.min(4, Math.max(1, availableParallelism()));
}

// Parses and validates `--concurrency`, returning a positive integer >= 1.
export function concurrencyOf(value) {
  if (value === undefined) return defaultConcurrency();
  if (typeof value !== 'string' || !/^\d+$/.test(value) || Number(value) < 1) {
    throw invalidConcurrency(value);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw invalidConcurrency(value);
  }
  return parsed;
}

// Resolves and validates screenshot capture options (`--captures=<dossier>` and `--no-captures`),
// rejecting empty `--captures=` and contradictory combinations.
export function capturesConfig({ captures, noCaptures = false, defaultDir }) {
  if (noCaptures && captures !== undefined) {
    throw new RunnerOptionError('--no-captures ne peut pas être combiné avec --captures.');
  }
  if (noCaptures) {
    return { enabled: false, dir: null };
  }
  if (captures !== undefined) {
    if (typeof captures !== 'string' || !captures.trim()) {
      throw new RunnerOptionError('--captures sans dossier.');
    }
    return { enabled: true, dir: resolve(captures) };
  }
  return { enabled: true, dir: resolve(defaultDir) };
}

// Prepares the captures directory by removing previous screenshots and recreating it.
// Does nothing when captures are disabled (`--no-captures`), preserving any existing directory.
export function prepareCapturesDir(config) {
  if (!config.enabled) return;
  // Screenshots of an earlier run would pass for this one's.
  rmSync(config.dir, { recursive: true, force: true });
  mkdirSync(config.dir, { recursive: true });
}

function failureError({ task, error }) {
  const underlying = error instanceof Error ? error : new Error(String(error));
  if (!task?.label) return underlying;
  return new Error(`${task.label} : ${underlying.message}`, { cause: underlying });
}

// Runs `tasks` through `execute(task, signal)` while preserving exact input order (`results.flat()`).
// Independent tasks (`!task.serial`) run first in a bounded pool of `concurrency` workers; once all
// settle, serial tasks (`task.serial`) run strictly one at a time. On the first fatal task error,
// remaining tasks are aborted via an internal `AbortController`, in-flight workers settle, and an
// Error naming `task.label` and the underlying error message is thrown.
export async function runTasks(tasks, execute, { concurrency = defaultConcurrency(), signal } = {}) {
  if (!Number.isSafeInteger(concurrency) || concurrency < 1) {
    throw invalidConcurrency(concurrency);
  }
  signal?.throwIfAborted();
  if (tasks.length === 0) return [];

  const results = new Array(tasks.length);
  const indexed = tasks.map((task, index) => ({ task, index }));
  const independent = indexed.filter(({ task }) => !task.serial);
  const serial = indexed.filter(({ task }) => Boolean(task.serial));

  const batch = new AbortController();
  const combinedSignal = signal ? AbortSignal.any([signal, batch.signal]) : batch.signal;

  let firstFailure;
  if (independent.length > 0) {
    let next = 0;
    const workerCount = Math.min(concurrency, independent.length);
    const worker = async () => {
      while (!combinedSignal.aborted && next < independent.length) {
        const { task, index } = independent[next++];
        try {
          results[index] = await execute(task, combinedSignal);
        } catch (error) {
          if (!firstFailure && !signal?.aborted) {
            firstFailure = { task, error };
            batch.abort(error);
          }
          break;
        }
      }
    };
    await Promise.allSettled(Array.from({ length: workerCount }, worker));
    if (firstFailure) throw failureError(firstFailure);
    signal?.throwIfAborted();
  }

  for (const { task, index } of serial) {
    signal?.throwIfAborted();
    try {
      results[index] = await execute(task, combinedSignal);
    } catch (error) {
      if (signal?.aborted) signal.throwIfAborted();
      batch.abort(error);
      throw failureError({ task, error });
    }
  }

  return results.flat();
}

// Why a state was not reached, on one line, from what its gestures threw: the first line of the error, the
// text a gesture looked for, as Playwright's call log names it (« waiting for getByText('…') »), and the list
// of screens to update, should the screen have changed (`screensFile`, from the root of the repository).
export function notReached(render, error, screensFile) {
  const [first, ...rest] = stripVTControlCharacters(String(error?.message ?? error)).split('\n');
  const sought = [...new Set(rest.map((line) => /^\s*- waiting for ((?:getBy|locator\(|frameLocator\(|internal:).+?)(?: to be (?:visible|hidden|attached|detached))?\s*$/.exec(line)?.[1])
    .filter(Boolean))];
  return Error([`l’état « ${stateLabel(render)} » n’a pas été atteint : ${first.trim().replace(/[.:]$/, '')}`,
    ...(sought.length ? [`texte cherché : ${sought.join(', ')}`] : []),
    `si l’écran a changé, mettre à jour cet état dans ${screensFile}.`].join(' ; '));
}

// The passes of one part of the check (« 2/3 », as --shard gives it), so that CI runs the parts side by side
// within its time limit; without a part, every pass. Pass i goes to part i modulo the number of parts. The
// first part holds Gaia par défaut and sees every screen: it alone says what no screen showed.
export function shardOf(text) {
  if (text === undefined) return { passes, first: true, label: '' };
  const [, number, count] = /^(\d+)\/(\d+)$/.exec(text) ?? [];
  if (!(Number(number) >= 1 && Number(number) <= Number(count) && Number(count) <= passes.length)) {
    throw new ScreenListError(`partie « ${text} » : attendu n/m, de 1/1 à ${passes.length}/${passes.length}.`);
  }
  return {
    passes: passes.filter((_, index) => index % Number(count) === Number(number) - 1),
    first: Number(number) === 1,
    label: ` (partie ${number}/${count})`,
  };
}

// Selects the application and console screens and passes matching --ecran, --console and --shard, deriving
// whether the disposable espace d'entreprise and console fournisseur need to start.
export function selectScreens({ screens: appList, consoleScreens: consoleList, ecran = [], consoleOnly = false, shard = shardOf(undefined) }) {
  const appNames = new Set(appList.map(({ nom }) => nom));
  const consoleNames = new Set(consoleList.map(({ nom }) => nom));
  const requested = [];
  const wanted = new Set();
  for (const name of ecran) {
    if (typeof name !== 'string' || !name.trim()) throw new ScreenListError('--ecran sans nom d’écran.');
    if (!appNames.has(name) && !consoleNames.has(name)) {
      const known = [...appList, ...consoleList].map(({ nom }) => nom).join(', ');
      throw new ScreenListError(`écran « ${name} » inconnu. Connus : ${known}.`);
    }
    if (consoleOnly && appNames.has(name)) {
      throw new ScreenListError(`--console ne peut pas être combiné avec un écran de l’espace d’entreprise (« ${name} »).`);
    }
    if (!wanted.has(name)) {
      wanted.add(name);
      requested.push(name);
    }
  }
  const appScreens = consoleOnly ? [] : (wanted.size ? appList.filter(({ nom }) => wanted.has(nom)) : appList);
  const selectedConsoleScreens = wanted.size ? consoleList.filter(({ nom }) => wanted.has(nom)) : consoleList;
  const appPasses = appScreens.length ? shard.passes : [];
  const consolePasses = selectedConsoleScreens.length ? shard.passes.filter((pass) => pass.apparence === gaiaParDefaut) : [];
  const needsTenant = appScreens.length > 0 && appPasses.length > 0;
  const needsConsole = selectedConsoleScreens.length > 0 && consolePasses.length > 0;
  const filtered = consoleOnly || requested.length > 0;
  const filterSummary = [
    ...(consoleOnly ? ['--console'] : []),
    ...requested.map((name) => `--ecran=${name}`),
  ].join(' ');
  if (!needsTenant && !needsConsole) {
    throw new ScreenListError(`aucun rendu sélectionné${filterSummary ? ` (${filterSummary})` : ''}${shard.label}.`);
  }
  return {
    appScreens,
    consoleScreens: selectedConsoleScreens,
    appPasses,
    consolePasses,
    needsTenant,
    needsConsole,
    filtered,
    filterSummary,
  };
}

// The renders of a list of screens, one per state and variant.
export function planOf(list, { sessions: allowed = sessions } = {}) {
  const fail = (message) => { throw new ScreenListError(`liste des écrans : ${message}`); };
  const names = new Set();
  const known = (session) => session === undefined || allowed.includes(session);
  return list.flatMap(({ nom, path, session, serie = false, grandEcran: large = false, statut, etats, exclus }) => {
    if (typeof nom !== 'string' || !nom) fail('un écran n’a pas de nom.');
    if (names.has(nom)) fail(`l’écran « ${nom} » figure deux fois.`);
    names.add(nom);
    if (typeof path !== 'string' && typeof path !== 'function') fail(`l’écran « ${nom} » n’a pas d’adresse.`);
    if (!known(session)) fail(`l’écran « ${nom} » est montré à une session inconnue « ${session} ».`);
    if (typeof serie !== 'boolean') fail(`l’écran « ${nom} » donne à serie une valeur qui n’est ni true ni false.`);
    if (typeof large !== 'boolean') fail(`l’écran « ${nom} » donne à grandEcran une valeur qui n’est ni true ni false.`);
    const shown = new Set();
    const widths = viewports.map(({ width }) => width);
    const renders = etats.map(({ etat, variante, path: own, session: whose = session, reached, survol = false, serie: serial = serie, statut: status = statut, reponses = {}, espaceFictif = {}, inventaire, largeurs = widths }) => {
      const label = `« ${stateLabel({ etat, variante })} »`;
      if (!states.includes(etat)) fail(`l’écran « ${nom} » a un état inconnu ${label}.`);
      if (shown.has(label)) fail(`l’écran « ${nom} » a deux fois l’état ${label}.`);
      if (typeof reached !== 'function') fail(`l’écran « ${nom} » ne dit pas comment atteindre l’état ${label}.`);
      if (!known(whose)) fail(`l’écran « ${nom} » montre l’état ${label} à une session inconnue « ${whose} ».`);
      if (typeof survol !== 'boolean') fail(`l’écran « ${nom} » donne à l’état ${label} un survol qui n’est ni true ni false.`);
      if (typeof serial !== 'boolean') fail(`l’écran « ${nom} » donne à l’état ${label} une valeur de serie qui n’est ni true ni false.`);
      if (status !== undefined && !(Number.isInteger(status) && status >= 100 && status < 600)) {
        fail(`l’écran « ${nom} » attend pour l’état ${label} un statut HTTP inconnu « ${status} ».`);
      }
      if (!Array.isArray(largeurs) || !largeurs.length || largeurs.some((width) => !widths.includes(width))) {
        fail(`l’écran « ${nom} » montre l’état ${label} à des largeurs inconnues ; connues : ${widths.join(' et ')} px.`);
      }
      shown.add(label);
      return { ecran: nom, path: own ?? path, session: whose, etat, variante, reached, survol, serie: serial, statut: status, reponses, espaceFictif, inventaire, largeurs, grandEcran: large };
    });
    const covered = new Set(etats.map(({ etat }) => etat));
    for (const [etat, raison] of Object.entries(exclus)) {
      if (!states.includes(etat)) fail(`l’écran « ${nom} » laisse de côté un état inconnu « ${etat} ».`);
      if (covered.has(etat)) fail(`l’écran « ${nom} » est montré dans l’état « ${etat} » et le laisse de côté.`);
      if (typeof raison !== 'string' || !raison.trim()) fail(`l’écran « ${nom} » laisse de côté l’état « ${etat} » sans dire pourquoi.`);
    }
    const missing = states.filter((etat) => !covered.has(etat) && !(etat in exclus));
    if (missing.length) fail(`l’écran « ${nom} » ne dit rien des états ${missing.map((etat) => `« ${etat} »`).join(', ')}.`);
    return renders;
  });
}

// The lines that say, per screen, whether it is also shown on a large screen, the states shown and those left out.
export function coverageOf(list) {
  const only = ({ largeurs }) => (largeurs && largeurs.length < viewports.length ? ` (${largeurs.join(' et ')} px seulement)` : '');
  const large = ({ grandEcran: shown }) => (shown ? ` (aussi à ${grandEcran.width} px, sous ${gaiaParDefaut.nom})` : '');
  return list.flatMap(({ nom, etats, exclus, ...screen }) => [
    `${nom}${large(screen)} : ${etats.map((etat) => `${stateLabel(etat)}${only(etat)}`).join(' ; ')}.`,
    ...Object.entries(exclus).map(([etat, raison]) => `  sans « ${etat} » : ${raison}`),
  ]);
}

// The pages the check does not open, by application, each with why.
export const pagesLeftOut = {
  web: {},
  console: {
    '/modeles': 'Redirige vers /service-ia.',
    '/workspaces/[slug]/assignments': 'Redirige vers /workspaces/[slug]/catalogue.',
  },
};

// The addresses of an application (a Next.js `app` folder) that no screen of `list` opens.
export function unopenedPages(appDir, list, leftOut = {}) {
  const routes = routesOf(appDir);
  for (const [route, raison] of Object.entries(leftOut)) {
    if (typeof raison !== 'string' || !raison.trim()) throw new ScreenListError(`liste des écrans : la page « ${route} » est laissée de côté sans dire pourquoi.`);
    if (!routes.includes(route)) throw new ScreenListError(`liste des écrans : la page « ${route} » est laissée de côté, mais elle n’existe plus.`);
  }
  const patterns = routes.map((route) => ({ route, pattern: patternOf(route) }));
  const opened = new Set(list.flatMap(({ path, etats }) => [path, ...etats.map(({ path: statePath }) => statePath)])
    .filter((path) => typeof path === 'string')
    .map((path) => decodeURIComponent(new URL(path, 'https://ecran.invalid').pathname))
    .map((path) => patterns.filter(({ pattern }) => pattern.test(path)).map(({ route }) => route).sort(byPrecedence)[0]));
  return routes.filter((route) => !opened.has(route) && !(route in leftOut)).sort();
}

function routesOf(appDir) {
  const pages = readdirSync(appDir, { recursive: true }).map((file) => file.split(sep))
    .filter((segments) => /^page\.(tsx|ts|jsx|js)$/.test(segments.at(-1)))
    .map((segments) => segments.slice(0, -1))
    .filter((folders) => !folders.some((folder) => folder.startsWith('_') || /^\(\.{1,3}\)/.test(folder)));
  return [...new Set(pages.map((folders) => `/${folders.filter((folder) => !/^\(.*\)$/.test(folder) && !folder.startsWith('@')).join('/')}`))];
}

function patternOf(route) {
  const body = route.split('/').filter(Boolean).map((segment) => {
    if (/^\[\[\.\.\..+\]\]$/.test(segment)) return '(?:/.+)?';
    if (/^\[\.\.\..+\]$/.test(segment)) return '/.+';
    if (/^\[.+\]$/.test(segment)) return '/[^/]+';
    return `/${segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`;
  }).join('');
  return new RegExp(`^${body}/?$`);
}

function byPrecedence(a, b) {
  const kind = (segment = '') => (/^\[\[\.\.\./.test(segment) ? 3 : /^\[\.\.\./.test(segment) ? 2 : /^\[/.test(segment) ? 1 : 0);
  const [left, right] = [a, b].map((route) => route.split('/').filter(Boolean));
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    if (kind(left[index]) !== kind(right[index])) return kind(left[index]) - kind(right[index]);
  }
  return 0;
}

// Validates all options and screen lists and returns the full execution plan before starting Docker or a browser.
export function buildRunPlan({
  screens,
  consoleScreens,
  consoleSessions,
  ecran = [],
  consoleOnly = false,
  shard: shardText,
  concurrency: concurrencyText,
  captures: capturesText,
  noCaptures = false,
  defaultCapturesDir,
}) {
  const concurrency = concurrencyOf(concurrencyText);
  const captures = capturesConfig({
    captures: capturesText,
    noCaptures,
    defaultDir: defaultCapturesDir,
  });
  const fullAppPlan = planOf(screens);
  const fullConsolePlan = planOf(consoleScreens, { sessions: consoleSessions });
  const shard = shardOf(shardText);
  const selection = selectScreens({
    screens,
    consoleScreens,
    ecran,
    consoleOnly,
    shard,
  });
  const selectedAppNames = new Set(selection.appScreens.map(({ nom }) => nom));
  const selectedConsoleNames = new Set(selection.consoleScreens.map(({ nom }) => nom));
  return {
    concurrency,
    captures,
    shard,
    selection,
    appPlan: fullAppPlan.filter(({ ecran: screenName }) => selectedAppNames.has(screenName)),
    consolePlan: fullConsolePlan.filter(({ ecran: screenName }) => selectedConsoleNames.has(screenName)),
  };
}

// Builds the task list for one render plan and pass, ready for runTasks.
function tasksForPass(list, pass) {
  return list.flatMap((render) => viewportsOf(render, pass).map((viewport) => ({
    render,
    viewport,
    serial: render.serie || Object.keys(render.espaceFictif ?? {}).length > 0,
    label: `écran ${render.ecran}, ${stateLabel(render)}, ${passLabel(pass)}, ${viewport.width} px`,
  })));
}

// Executes a validated run plan using injected adapters for tenant/run lifecycle, browser launch,
// console startup, apparence switching, and single-screen inspection.
export async function runPlan(plan, {
  withTenant,
  withRun,
  launchBrowser,
  prepareEspace,
  startConsoles,
  setApparence,
  inspectScreen,
  check,
  prepareDir = prepareCapturesDir,
  apparenceOrder = apparences,
}) {
  prepareDir(plan.captures);
  const { selection, shard, concurrency, appPlan, consolePlan, captures } = plan;

  const inspectPass = (browser, run, list, siteOf, pass) => {
    run.stage(passLabel(pass));
    return runTasks(
      tasksForPass(list, pass),
      (task, signal) => inspectScreen(browser, siteOf(task.render), check, task.render, pass, task.viewport, { signal, captures }),
      { concurrency, signal: run.signal },
    );
  };

  let findings;
  if (selection.needsTenant) {
    findings = await withTenant(async (tenant) => {
      tenant.stage('navigateur');
      const browser = await launchBrowser(tenant);
      tenant.onCleanup('navigateur', () => browser.close());
      const { admin, espace, site } = await prepareEspace(browser, tenant);
      const consoles = selection.needsConsole ? await startConsoles(tenant) : undefined;
      const found = [];
      const appPasses = new Set(selection.appPasses);
      const consolePasses = new Set(selection.consolePasses);
      for (const apparence of apparenceOrder) {
        const own = shard.passes.filter((pass) => pass.apparence === apparence && (appPasses.has(pass) || consolePasses.has(pass)));
        if (!own.length) continue;
        tenant.signal.throwIfAborted();
        tenant.stage(`apparence ${apparence.nom}`);
        await setApparence(admin, tenant, apparence);
        for (const pass of own) {
          if (appPasses.has(pass)) found.push(...await inspectPass(browser, tenant, appPlan, () => site, pass));
          if (consolePasses.has(pass)) found.push(...await inspectPass(browser, tenant, consolePlan, (render) => consoles[render.inventaire ?? 'remplie'], pass));
        }
      }
      return found;
    });
  } else {
    findings = await withRun(async (run) => {
      run.stage('navigateur');
      const browser = await launchBrowser(run);
      run.onCleanup('navigateur', () => browser.close());
      const consoles = await startConsoles(run);
      const found = [];
      for (const pass of selection.consolePasses) {
        found.push(...await inspectPass(browser, run, consolePlan, (render) => consoles[render.inventaire ?? 'remplie'], pass));
      }
      return found;
    });
  }

  if (!findings) return undefined;

  const { findings: coverage, planned } = shard.first && !selection.filtered && check
    ? check.finish()
    : { findings: [], planned: [] };

  return { findings, coverage, planned };
}
