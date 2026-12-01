// Inventory and validated pause/resume of the local dev tenants of one checkout.
//
// Public interface (all throw on failure, never print secrets):
// - servingTenantUrls(root, tenantSuffix, { signal } = {}) → string[] (origins, by slug)
//   Validated ready tenants of this root whose gateway is really running for this
//   checkout: the container’s Compose project AND working-directory labels must match.
// - pauseTenants(root, tenantSuffix) → { paused: [{ slug, origin, services }], offline: [slug] }
//   Records the running service subset of each serving tenant in the checkout-local
//   `.gaia-local/dev-resume.json` before stopping it. Tenants that cannot be paused
//   (dev worker, foreign composition, Docker failure) make it throw.
// - resumeTenants(root, tenantSuffix, signal?) → { resumed, discarded, skipped, aborted }
//   Restarts only the recorded services of each entry, removes successful entries and
//   retains failed ones; deleted or replaced identities are discarded. The signal is
//   never interrupting: each per-tenant operation settles, then cancellation pauses
//   the tenants this call started.

import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkLocalPath } from './dev-worktree.mjs';
import { command, isLocalProject, isLocalTenantState, readState, tenantEnv, withTenantLock,
  writePrivate } from './provision-common.mjs';

export const checkout = fileURLToPath(new URL('../', import.meta.url));
const provisioner = fileURLToPath(new URL('./provision-local.mjs', import.meta.url));
// Mirrors servicesOfInterest in infra/provision-local.mjs.
const tenantServices = ['postgres', 'gateway', 'backend', 'web'];
const slugPattern = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const statusTimeout = 4_000;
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
    && typeof entry.slug === 'string' && slugPattern.test(entry.slug)
    && isLocalProject(entry.slug, entry.project)
    && typeof entry.origin === 'string' && entry.origin.startsWith('https://')
    && Array.isArray(entry.services) && entry.services.length > 0
    && entry.services.every((service) => tenantServices.includes(service))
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
    if (next) writePrivate(resumeFile, JSON.stringify({ version: 1, tenants: next }) + '\n');
  });
}

export async function recordResumeEntry(entry) {
  await updateResumeEntries((entries) => {
    const previous = entries.find((record) => record.slug === entry.slug);
    // A partial stop retried must not shrink the pending record: for an unchanged
    // identity, keep the union of the recorded and the observed services.
    const services = new Set(previous && previous.project === entry.project
      && previous.origin === entry.origin ? previous.services : []);
    for (const service of entry.services) services.add(service);
    return [...entries.filter((record) => record.slug !== entry.slug),
      { ...entry, root: resolve(entry.root),
        services: tenantServices.filter((service) => services.has(service)) }]
      .sort((a, b) => a.slug.localeCompare(b.slug));
  });
}

export async function discardResumeEntry(slug) {
  if (!readResumeEntries().some((record) => record.slug === slug)) return;
  await updateResumeEntries((entries) => {
    const next = entries.filter((record) => record.slug !== slug);
    return next.length === entries.length ? null : next;
  });
}

// Same validation as the provisioner’s readyWorkspace, tolerant for inventories:
// invalid or tampered tenants are skipped rather than blocking the whole report.
function readyTenants(root, suffix, { verifyEnv = false } = {}) {
  let entries;
  try {
    entries = readdirSync(root, { withFileTypes: true });
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return new Map();
  }
  const tenants = new Map();
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const { name: slug } = entry;
    const file = join(root, slug, 'state.json');
    let state;
    try {
      if (!lstatSync(file, { throwIfNoEntry: false })?.isFile()) continue;
      state = readState(file);
    } catch {
      throw new Error(`Impossible de lire l’état local : ${file}`);
    }
    if (state?.ready !== true || !isLocalTenantState(state, slug, suffix)) continue;
    if (verifyEnv && (!existsSync(join(root, slug, '.env'))
      || readFileSync(join(root, slug, '.env'), 'utf8') !== tenantEnv(state) + `GAIA_HTTPS_PORT=${state.port}\n`)) {
      continue;
    }
    tenants.set(slug, state);
  }
  return tenants;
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
  const candidates = [...readyTenants(root, tenantSuffix, { verifyEnv: true })].sort(bySlug)
    .map(([slug, state]) => ({ state, directory: resolve(root, slug) }));
  const serving = [];
  if (!candidates.length) return serving;
  const running = await runningContainers(signal, statusTimeout);
  const gateways = new Map();
  for (const { id, project, service } of running) {
    if (service !== 'gateway' || gateways.has(project)) continue;
    if (candidates.some(({ state }) => state.project === project)) gateways.set(project, id);
  }
  if (!gateways.size) return serving;
  const output = await command('docker', ['inspect', '--type', 'container', '--format',
    '{{json .Config.Labels}}', ...gateways.values()], { signal, timeout: statusTimeout });
  const directories = new Map();
  for (const line of output.split('\n').filter(Boolean)) {
    // One JSON object of labels per line: paths with spaces stay intact.
    const labels = JSON.parse(line);
    directories.set(labels[composeProjectLabel], labels[composeDirectoryLabel]);
  }
  for (const { state, directory } of candidates) {
    const observed = directories.get(state.project);
    if (typeof observed === 'string' && resolve(observed) === directory) serving.push(state.origin);
  }
  return serving;
}

// Per-tenant work runs through the provisioner so it reuses its validation, composition
// access and locks; the child prints one JSON outcome line on stdout. The operation is
// never interrupted once started.
async function tenantOperation(operation, slug, root) {
  const stdout = await command(process.execPath, [provisioner, operation, slug], {
    timeout: operationTimeout,
    env: { ...process.env, GAIA_LOCAL_STATE_DIR: root },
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
  const tenants = readyTenants(root, tenantSuffix);
  const running = await runningContainers(undefined, discoveryTimeout);
  const candidates = [...tenants].filter(([, state]) =>
    running.some((row) => row.project === state.project && row.service === 'gateway')).sort(bySlug);
  const paused = [];
  const offline = [...tenants].filter(([slug]) => !candidates.some(([candidate]) => candidate === slug))
    .map(([slug]) => slug).sort();
  const failures = [];
  for (const [slug, state] of candidates) {
    try {
      const outcome = await tenantOperation('dev-pause', slug, root);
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

export async function resumeTenants(root, tenantSuffix, signal) {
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
      const outcome = await tenantOperation('dev-resume', entry.slug, root);
      if (outcome.status === 'resumed') {
        resumed.push({ slug: entry.slug, origin: outcome.origin, services: outcome.services });
        started.push(entry.slug);
      } else if (outcome.status === 'discarded') {
        discarded.push({ slug: entry.slug, reason: outcome.reason });
      } else if (outcome.status === 'skipped') {
        // A busy dev session or dev containers left behind: diagnose, never claim success.
        failures.push(new Error(`${entry.slug} : reprise locale refusée (${outcome.reason}).`));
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
      try { await tenantOperation('dev-pause', slug, root); }
      catch (error) { failures.push(error); }
    }
  }
  if (failures.length) {
    throw new Error(['Reprise des espaces locaux incomplète.',
      ...failures.map((error) => error.message)].join('\n'));
  }
  return { resumed, discarded, skipped, aborted };
}
