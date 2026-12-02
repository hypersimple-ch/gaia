// Inventory and validated pause/resume of the local dev tenants of one checkout.
//
// Public interface (all throw on failure, never print secrets):
// - servingTenantUrls(root, tenantSuffix, { signal } = {}) → string[] (origins, by slug)
//   Validated ready tenants with all running services belonging to this checkout,
//   whose web and branding API respond over trusted HTTPS.
// - pauseTenants(root, tenantSuffix) → { paused: [{ slug, origin, services }], offline: [slug] }
//   Records the running service subset of each serving tenant in the checkout-local
//   `.gaia-local/dev-resume.json` before stopping it. Tenants that cannot be paused
//   (dev worker, foreign composition, Docker failure) make it throw.
// - resumeTenants(root, signal?) → { resumed, discarded, skipped, aborted }
//   Restarts only the recorded services of each entry, removes successful entries and
//   retains failed ones; deleted or replaced identities are discarded. The signal is
//   never interrupting: each per-tenant operation settles, then cancellation pauses
//   the tenants this call started.

import { mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkLocalPath } from './dev-worktree.mjs';
import { command, isLocalProject, saveState, scanReadyTenants, servicesOfInterest,
  tenantResponds, withTenantLock } from './provision-common.mjs';

export const checkout = fileURLToPath(new URL('../', import.meta.url));
const provisioner = fileURLToPath(new URL('./provision-local.mjs', import.meta.url));
const statusTimeout = 2_000;
const discoveryTimeout = 30_000;
const operationTimeout = 300_000;
const composeProjectLabel = 'com.docker.compose.project';
const composeServiceLabel = 'com.docker.compose.service';
const composeDirectoryLabel = 'com.docker.compose.project.working_dir';

// The pause record is checkout-local: each worktree resumes only its own tenants, and
// the location is not configurable. A symlinked or shared journal is rejected rather
// than followed to another checkout.
const resumeDirectory = join(checkout, '.gaia-local');
const resumeFile = join(resumeDirectory, 'dev-resume.json');

function validEntry(entry) {
  return !!entry && typeof entry === 'object'
    && typeof entry.root === 'string' && entry.root === resolve(entry.root)
    && isLocalProject(entry.slug, entry.project)
    && typeof entry.origin === 'string' && entry.origin.startsWith('https://')
    && Array.isArray(entry.services) && entry.services.length > 0
    && entry.services.every((service) => servicesOfInterest.includes(service))
    && new Set(entry.services).size === entry.services.length;
}

export function readResumeEntries() {
  checkLocalPath(resumeDirectory, { directory: true, forbidden: 0o022 });
  if (!checkLocalPath(resumeFile, { forbidden: 0o177 })) return [];
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(resumeFile, 'utf8'));
  } catch (error) {
    throw new Error(`Reprise des espaces locaux illisible : ${resumeFile}.`, { cause: error });
  }
  if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.tenants)
    || !parsed.tenants.every(validEntry)) {
    throw new Error(`Reprise des espaces locaux illisible : ${resumeFile}.`);
  }
  return parsed.tenants;
}

async function updateResumeEntries(update) {
  mkdirSync(resumeDirectory, { recursive: true, mode: 0o700 });
  checkLocalPath(resumeDirectory, { directory: true, forbidden: 0o022 });
  await withTenantLock(resumeDirectory, 'dev-resume', () => {
    const next = update(readResumeEntries());
    if (next) saveState(resumeFile, { version: 1, tenants: next });
  });
}

export async function recordResumeEntry(entry) {
  const root = resolve(entry.root);
  const matches = (record) => record.root === root && record.slug === entry.slug;
  await updateResumeEntries((entries) => {
    const previous = entries.find(matches);
    // A partial stop retried must not shrink the pending record: for an unchanged
    // identity, keep the union of the recorded and the observed services.
    const services = new Set(previous && previous.project === entry.project
      && previous.origin === entry.origin ? previous.services : []);
    for (const service of entry.services) services.add(service);
    return [...entries.filter((record) => !matches(record)),
      { ...entry, root,
        services: servicesOfInterest.filter((service) => services.has(service)) }]
      .sort((a, b) => a.slug.localeCompare(b.slug));
  });
}

export async function discardResumeEntry(root, slug) {
  root = resolve(root);
  await updateResumeEntries((entries) => {
    const next = entries.filter((record) => record.root !== root || record.slug !== slug);
    return next.length === entries.length ? null : next;
  });
}

async function runningContainers(signal, timeout) {
  const output = await command('docker', ['ps', '--filter', 'status=running',
    '--filter', `label=${composeProjectLabel}`, '--format',
    `{{.ID}} {{.Label "${composeProjectLabel}"}} {{.Label "${composeServiceLabel}"}}`],
  { signal, timeout });
  // ID, project and service names contain no spaces; directories come from inspect.
  return output.split('\n').filter(Boolean).map((line) => {
    const [id, project, service] = line.split(' ');
    return { id, project, service };
  });
}

const bySlug = ([a], [b]) => a.localeCompare(b);

export async function servingTenantUrls(root, tenantSuffix, { signal } = {}) {
  root = resolve(root);
  const { tenants, failures } = scanReadyTenants(root, tenantSuffix, { verifyEnv: true });
  if (failures.length) throw failures[0];
  const candidates = [...tenants].sort(bySlug)
    .map(([slug, state]) => ({ state, directory: resolve(root, slug) }));
  const serving = [];
  if (!candidates.length) return serving;
  const running = await runningContainers(signal, statusTimeout);
  const active = candidates.filter(({ state }) => {
    const rows = running.filter(({ project, service }) =>
      project === state.project && servicesOfInterest.includes(service));
    return rows.length === servicesOfInterest.length
      && servicesOfInterest.every((service) => rows.some((row) => row.service === service));
  });
  if (!active.length) return serving;
  const projects = new Set(active.map(({ state }) => state.project));
  const ids = running.filter(({ project, service }) =>
    projects.has(project) && servicesOfInterest.includes(service)).map(({ id }) => id);
  const output = await command('docker', ['inspect', '--type', 'container', '--format',
    '{{json .Config.Labels}}', ...ids], { signal, timeout: statusTimeout });
  const directories = new Map();
  for (const line of output.split('\n').filter(Boolean)) {
    const labels = JSON.parse(line);
    directories.set(`${labels[composeProjectLabel]} ${labels[composeServiceLabel]}`, labels[composeDirectoryLabel]);
  }
  const owned = active.filter(({ state, directory }) => servicesOfInterest.every((service) => {
    const observed = directories.get(`${state.project} ${service}`);
    return typeof observed === 'string' && resolve(observed) === directory;
  }));
  if (!owned.length) return serving;
  const ca = readFileSync(join(root, 'ca.crt'));
  const responding = await Promise.all(owned.map(({ state }) => tenantResponds(state.origin, ca)));
  return owned.filter((_, index) => responding[index]).map(({ state }) => state.origin);
}

// Per-tenant work runs through the provisioner so it reuses its validation, composition
// access and locks; the child prints one JSON outcome line on stdout. The operation is
// never interrupted once started.
async function tenantOperation(operation, slug, root, tenantSuffix) {
  const stdout = await command(process.execPath, [provisioner, operation, slug], {
    timeout: operationTimeout,
    env: { ...process.env, GAIA_LOCAL_STATE_DIR: root, GAIA_TENANT_ORIGIN_SUFFIX: tenantSuffix },
  });
  let outcome;
  try {
    outcome = JSON.parse(stdout.split('\n').filter(Boolean).pop());
  } catch { outcome = null; }
  if (!outcome || outcome.slug !== slug || typeof outcome.status !== 'string') {
    throw new Error(`Réponse inattendue du provisionneur local (${operation}, ${slug}).`);
  }
  return outcome;
}

export async function pauseTenants(root, tenantSuffix) {
  root = resolve(root);
  const { tenants, failures } = scanReadyTenants(root, tenantSuffix);
  const running = await runningContainers(undefined, discoveryTimeout);
  const candidates = [...tenants].filter(([, state]) =>
    running.some((row) => row.project === state.project && row.service === 'gateway')).sort(bySlug);
  const paused = [];
  const offline = [...tenants].filter(([slug]) => !candidates.some(([candidate]) => candidate === slug))
    .map(([slug]) => slug).sort();
  for (const [slug, state] of candidates) {
    try {
      const outcome = await tenantOperation('dev-pause', slug, root, tenantSuffix);
      if (outcome.status === 'paused') {
        paused.push({ slug, origin: outcome.origin, services: outcome.services });
      } else if (outcome.status === 'offline' || outcome.status === 'discarded') {
        offline.push(slug);
      } else {
        failures.push(new Error(`${slug} : arrêt local refusé (${outcome.status}`
          + `${outcome.reason ? ` ${outcome.reason}` : ''}).`));
      }
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length) {
    throw new Error(['Arrêt des espaces locaux incomplet.',
      ...failures.map((error) => error.message)].join('\n'));
  }
  return { paused, offline };
}

export async function resumeTenants(root, signal, tenantSuffix = 'localhost', recovering) {
  root = resolve(root);
  const entries = readResumeEntries();
  const resumed = [];
  const discarded = [];
  const skipped = [];
  const failures = [];
  const started = [];
  let aborted = false;
  for (const entry of entries) {
    if (signal?.aborted) { aborted = true; break; }
    if (entry.root !== root) {
      skipped.push({ slug: entry.slug, reason: 'root' });
      continue;
    }
    try {
      const outcome = await tenantOperation('dev-resume', entry.slug, root, tenantSuffix);
      if (outcome.status === 'resumed') {
        resumed.push({ slug: entry.slug, origin: outcome.origin, services: outcome.services });
        started.push(entry.slug);
      } else if (outcome.status === 'discarded') {
        discarded.push({ slug: entry.slug, reason: outcome.reason });
      } else if (outcome.status === 'skipped') {
        // Full startup recovery can replace verified abandoned hot containers;
        // a plain resume still refuses to claim success for them.
        if (outcome.reason === 'dev-containers' && recovering?.has(entry.slug)) {
          skipped.push({ slug: entry.slug, reason: outcome.reason });
        } else {
          failures.push(new Error(`${entry.slug} : reprise locale refusée (${outcome.reason}).`));
        }
      } else if (outcome.status === 'absent') {
        discarded.push({ slug: entry.slug, reason: 'absent' });
      } else {
        throw new Error(`Statut inattendu du provisionneur local : ${outcome.status}.`);
      }
    } catch (error) {
      failures.push(error);
    }
    // Settle every operation, then honour the signal — including after the last one.
    if (signal?.aborted) { aborted = true; break; }
  }
  // Cancellation: pause the tenants this call started so the record stays the only
  // source of what must come back.
  if (aborted) {
    for (const slug of started) {
      try { await tenantOperation('dev-pause', slug, root, tenantSuffix); }
      catch (error) { failures.push(error); }
    }
  }
  if (failures.length) {
    throw new Error(['Reprise des espaces locaux incomplète.',
      ...failures.map((error) => error.message)].join('\n'));
  }
  return { resumed, discarded, skipped, aborted };
}

// One startup pass, not a watcher. The resume journal still describes pauses,
// but the inventory also contains manually stopped (or partially stopped) spaces.
export async function recoverTenants(root, tenantSuffix, signal) {
  root = resolve(root);
  readResumeEntries(); // Fail closed before any mutation if the journal is unreadable.
  const { tenants, failures } = scanReadyTenants(root, tenantSuffix);
  try { await resumeTenants(root, signal, tenantSuffix, tenants); }
  catch (error) { failures.push(error); }
  const ready = [];
  for (const [slug] of [...tenants].sort(bySlug)) {
    if (signal?.aborted) break;
    try {
      const outcome = await tenantOperation('dev-recover', slug, root, tenantSuffix);
      if (outcome.status !== 'ready') {
        throw new Error(`${slug} : récupération locale refusée (${outcome.reason ?? outcome.status}).`);
      }
      ready.push({ slug, origin: outcome.origin });
    } catch (error) {
      failures.push(new Error(`${slug} : ${error.message}`));
    }
  }
  return { ready, failures };
}
