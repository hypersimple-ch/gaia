import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:https';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync,
  rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { localEnv } from '../provision-common.mjs';

const services = ['postgres', 'gateway', 'backend', 'web'];

const fakeDocker = [
  "import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';",
  "import { setTimeout as sleep } from 'node:timers/promises';",
  "const file = process.env.GAIA_TEST_DOCKER_STATE;",
  "const args = process.argv.slice(2);",
  "let state = JSON.parse(readFileSync(file, 'utf8'));",
  "const save = () => {",
  "  const temp = `${file}.${process.pid}.tmp`;",
  "  writeFileSync(temp, JSON.stringify(state));",
  "  renameSync(temp, file);",
  "};",
  "const fail = (message) => { save(); console.error(message); process.exit(1); };",
  // First positional argument after the flags of a compose invocation.
  "let index = 1;",
  "while (index < args.length && args[index].startsWith('-')) index += 2;",
  "const project = args[0] === 'compose' ? args[2] : null;",
  "const [cmd, ...names] = args.slice(index);",
  "state.calls.push(args[0] === 'compose' ? `compose ${project} ${cmd}${names.length ? ' ' + names.join(' ') : ''}`",
  "  : [args[0], ...args.slice(1, 5)].join(' '));",
  "const matches = (container) => container.project === project && names.includes(container.service);",
  "if (args[0] === 'ps') {",
  "  if (state.failPs) fail('ps simulé en échec');",
  "  for (const container of state.containers) if (container.running) console.log(`${container.id} ${container.project} ${container.service}`);",
  "} else if (args[0] === 'inspect') {",
  "  const format = args[args.indexOf('--format') + 1];",
  "  for (const id of args.slice(args.indexOf('--format') + 2)) {",
  "    const container = state.containers.find((candidate) => candidate.id === id);",
  "    if (!container) fail('inspect sans conteneur : ' + id);",
  "    if (format.startsWith('{{json')) {",
  "      console.log(JSON.stringify({ 'com.docker.compose.project': container.project,",
  "        'com.docker.compose.service': container.service,",
  "        'com.docker.compose.project.working_dir': container.workingDir }));",
  "    } else {",
  "      console.log(JSON.stringify({ id: container.id, image: container.image ?? 'gaia-tenant:local',",
  "        session: container.session ? container.session : null, project: container.project,",
  "        directory: container.workingDir }));",
  "    }",
  "  }",
  "} else if (args[0] === 'compose' && cmd === 'ps') {",
  "  for (const container of state.containers.filter((candidate) => candidate.project === project)) {",
  "    console.log(JSON.stringify({ Service: container.service, ID: container.id,",
  "      State: container.running ? 'running' : 'exited' }));",
  "  }",
  "} else if (args[0] === 'compose' && cmd === 'stop') {",
  "  for (const container of state.containers.filter(matches)) container.running = false;",
  "} else if (args[0] === 'compose' && cmd === 'up') {",
  "  for (const container of state.containers.filter(matches)) {",
  "    container.id += '-runtime'; container.session = ''; container.running = !names.includes('--no-start');",
  "  }",
  "} else if (args[0] === 'compose' && cmd === 'start') {",
  "  if (state.waitGate && project.endsWith('-' + state.waitGate)) {",
  "    save();",
  "    while (existsSync(file + '.gate')) await sleep(50);",
  "    state = JSON.parse(readFileSync(file, 'utf8'));",
  "  }",
  "  if (state.failStart && project.endsWith('-' + state.failStart)) fail('start simulé en échec');",
  "  if (state.failService && project.endsWith('-' + state.failProject) && names.includes(state.failService)) {",
  "    for (const container of state.containers.filter((candidate) => candidate.project === project",
  "        && names.includes(candidate.service) && candidate.service !== state.failService)) container.running = true;",
  "    save(); fail('start simulé en échec : ' + state.failService);",
  "  }",
  "  for (const container of state.containers.filter(matches)) container.running = true;",
  "} else if (args[0] === 'start') {",
  "  const ids = args.slice(1);",
  "  if (ids.some((id) => !state.containers.find((candidate) => candidate.id === id))) fail('start sans conteneur');",
  "  for (const id of ids) state.containers.find((candidate) => candidate.id === id).running = true;",
  "}",
  "save();",
].join('\n');

// The lifecycle module derives its checkout from its own URL: copy the provisioner
// modules to a disposable checkout so the journal is tested checkout-locally.
async function fixture(t) {
  const checkout = mkdtempSync(join(tmpdir(), 'gaia lifecycle-'));
  const infra = join(checkout, 'infra');
  mkdirSync(infra);
  const source = fileURLToPath(new URL('../', import.meta.url));
  for (const file of readdirSync(source)) {
    if (file.endsWith('.mjs')) copyFileSync(join(source, file), join(infra, file));
  }
  const shared = join(checkout, 'packages/provisioning/src');
  mkdirSync(shared, { recursive: true });
  copyFileSync(new URL('../../packages/provisioning/src/broker-origin.js', import.meta.url), join(shared, 'broker-origin.js'));
  // A root with a space exercises the exact-path label comparisons end to end.
  const root = join(checkout, 'tenants local');
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const bin = join(checkout, 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'docker'), '#!/bin/sh\nexec "$GAIA_TEST_NODE" "$GAIA_TEST_DOCKER" "$@"\n');
  chmodSync(join(bin, 'docker'), 0o755);
  writeFileSync(join(infra, 'fake-docker.mjs'), fakeDocker);
  const stateFile = join(checkout, 'docker.json');
  const record = join(checkout, '.gaia-local', 'dev-resume.json');
  const state = { containers: [], calls: [] };
  const previousPath = process.env.PATH;
  process.env.PATH = `${bin}:${previousPath}`;
  process.env.GAIA_TEST_NODE = process.execPath;
  process.env.GAIA_TEST_DOCKER = join(infra, 'fake-docker.mjs');
  process.env.GAIA_TEST_DOCKER_STATE = stateFile;
  const save = () => writeFileSync(stateFile, JSON.stringify(state));
  const docker = () => JSON.parse(readFileSync(stateFile, 'utf8'));
  const readRecord = () => JSON.parse(readFileSync(record, 'utf8'));
  const addRecord = (entries) => {
    mkdirSync(dirname(record), { recursive: true, mode: 0o700 });
    writeFileSync(record, JSON.stringify({ version: 1, tenants: Array.isArray(entries) ? entries : [entries] }),
      { mode: 0o600 });
  };
  let offset = 0;
  const addTenant = (slug, { running = services, containers: created = services, session,
    workingDir, ...options } = {}) => {
    const path = join(root, slug);
    mkdirSync(path);
    const port = 15000 + ++offset;
    const tenantState = { ready: true, image: 'gaia-tenant:local',
      project: options.project ?? `gaia-local-0123456789abcdef-${slug}`, port,
      origin: `https://${slug}.localhost:${port}`, databasePassword: `db-${slug}`,
      authSecret: `auth-${slug}`, provisionSecret: `provision-${slug}`, ...options.state };
    writeFileSync(join(path, 'state.json'), JSON.stringify(tenantState));
    writeFileSync(join(path, '.env'), options.env ?? localEnv(tenantState));
    for (const service of created) {
      state.containers.push({ id: `id-${slug}-${service}`, project: tenantState.project, service,
        running: running.includes(service), workingDir: workingDir ?? path,
        session: service === 'backend' || service === 'web' ? (session ?? '') : '' });
    }
    return { slug, ...tenantState };
  };
  const entryOf = (tenant, overrides = {}) => ({ root: resolve(root), slug: tenant.slug,
    project: tenant.project, origin: tenant.origin, services, ...overrides });
  t.after(() => {
    process.env.PATH = previousPath;
    rmSync(checkout, { recursive: true, force: true });
  });
  const f = { checkout, root, record, state, save, docker, readRecord, addRecord, addTenant, entryOf };
  // Import the copied module so its checkout (and journal) is the disposable one.
  Object.assign(f, await import(pathToFileURL(join(infra, 'dev-tenants-lifecycle.mjs')).href));
  return f;
}

async function until(check) {
  for (let i = 0; i < 200 && !check(); i++) await sleep(20);
  assert(check(), 'délai dépassé en attendant le simulacre');
}

async function holdSessionLock(root, slug) {
  const lock = join(root, `.${slug}.dev-web.lock`);
  const holder = spawn('flock', [lock, 'sleep', '30'], { stdio: 'ignore' });
  await once(holder, 'spawn');
  await until(() => spawnSync('flock', ['-n', lock, 'true']).status !== 0);
  return holder;
}

async function httpsTenantFixture(t, f, suffix = 'localhost') {
  const ca = join(f.root, 'ca.crt');
  const key = join(f.root, 'test.key');
  const generated = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes',
    '-days', '1', '-subj', '/CN=alpha.localhost',
    '-addext', `subjectAltName=${['alpha', 'beta', 'gamma', 'neighbor', 'broken', 'mixed', 'login'].map(slug => `DNS:${slug}.${suffix}`).join(',')}`,
    '-keyout', key, '-out', ca], { stdio: 'ignore' });
  assert.equal(generated.status, 0);
  const server = createServer({ key: readFileSync(key), cert: readFileSync(ca) }, (req, res) => {
    const host = req.headers.host;
    res.writeHead(host.startsWith('broken.') && req.url === '/api/branding' ? 503
      : host.startsWith('login.') && req.url === '/connexion' ? 500 : req.url === '/' ? 302 : 200);
    res.end();
  });
  server.listen(0);
  await once(server, 'listening');
  t.after(() => new Promise((done) => server.close(done)));
  const port = server.address().port;
  return (slug, options = {}) => f.addTenant(slug, {
    ...options, state: { port, origin: `https://${slug}.${suffix}:${port}`, ...options.state },
  });
}

test('recoverTenants retrieves fully and partially stopped inventory tenants without a resume record', async (t) => {
  const f = await fixture(t);
  const add = await httpsTenantFixture(t, f);
  const alpha = add('alpha', { running: [] });
  const beta = add('beta', { running: ['postgres', 'gateway'] });
  const neighbor = add('neighbor');
  f.save();
  const { ready, failures } = await f.recoverTenants(f.root, 'localhost');
  assert.deepEqual(failures, []);
  assert.deepEqual(ready, [alpha, beta, neighbor].map(({ slug, origin }) => ({ slug, origin })));
  const docker = f.docker();
  assert(docker.containers.every(({ running }) => running));
  assert(!docker.calls.some((call) => call.includes(neighbor.project) && / (start|stop|up) /.test(call)));
  assert.deepEqual(await f.servingTenantUrls(f.root, 'localhost'), [alpha.origin, beta.origin, neighbor.origin]);
});

test('recovery replaces abandoned hot containers but leaves an active hot session and healthy infrastructure untouched', async (t) => {
  const f = await fixture(t);
  const add = await httpsTenantFixture(t, f);
  const session = 'a'.repeat(32);
  const alpha = add('alpha', { running: ['postgres', 'gateway', 'backend'], session,
    state: { image: 'gaia-local-0123456789abcdef-alpha:runtime' } });
  const beta = add('beta', { session, state: { image: 'gaia-local-0123456789abcdef-beta:runtime' } });
  const lock = await holdSessionLock(f.root, beta.slug);
  t.after(() => lock.kill());
  f.save();
  f.addRecord(f.entryOf(alpha));
  const { ready, failures } = await f.recoverTenants(f.root, 'localhost');
  assert.deepEqual(ready, [{ slug: alpha.slug, origin: alpha.origin }]);
  assert.equal(failures.length, 1);
  assert.deepEqual(f.readRecord(), { version: 1, tenants: [] });
  assert.match(failures[0].message, /beta.*dev/);
  const containers = f.docker().containers;
  for (const service of services) {
    const restored = containers.find(container => container.project === alpha.project && container.service === service);
    assert.equal(restored.running, true);
    assert.equal(restored.session, '');
    assert.equal(restored.id, `id-alpha-${service}${['backend', 'web'].includes(service) ? '-runtime' : ''}`);
    const active = containers.find(container => container.project === beta.project && container.service === service);
    assert.equal(active.id, `id-beta-${service}`);
    assert.equal(active.session, ['backend', 'web'].includes(service) ? session : '');
  }
});

test('recovery, pause and resume retain the resolved non-default suffix', async (t) => {
  const f = await fixture(t);
  const suffix = 'wt-abcdef012345.localhost';
  writeFileSync(join(f.checkout, '.env'), `GAIA_TENANT_ORIGIN_SUFFIX=${suffix}\n`);
  const add = await httpsTenantFixture(t, f, suffix);
  const alpha = add('alpha', { running: [] });
  f.save();
  assert.deepEqual(await f.recoverTenants(f.root, suffix), {
    ready: [{ slug: alpha.slug, origin: alpha.origin }], failures: [],
  });
  assert.equal((await f.pauseTenants(f.root, suffix)).paused[0].origin, alpha.origin);
  assert.deepEqual(await f.recoverTenants(f.root, suffix), {
    ready: [{ slug: alpha.slug, origin: alpha.origin }], failures: [],
  });
  assert.deepEqual(await f.servingTenantUrls(f.root, suffix), [alpha.origin]);
});

test('recoverTenants leaves a foreign composition and an active dev session untouched', async (t) => {
  const f = await fixture(t);
  const add = await httpsTenantFixture(t, f);
  const alpha = add('alpha', { running: ['gateway'] });
  const beta = add('beta', { running: [], workingDir: join(f.root, 'foreign') });
  const neighbor = add('neighbor');
  const lock = await holdSessionLock(f.root, alpha.slug);
  t.after(() => lock.kill());
  f.save();
  const { ready, failures } = await f.recoverTenants(f.root, 'localhost');
  assert.deepEqual(ready, [{ slug: neighbor.slug, origin: neighbor.origin }]);
  assert.equal(failures.length, 2);
  assert.match(failures[0].message, /alpha.*dev/);
  assert.match(failures[1].message, /beta.*composition locale attendue/);
  const containers = f.docker().containers;
  assert.deepEqual(containers.filter(({ project, running }) => project === alpha.project && running)
    .map(({ service }) => service), ['gateway']);
  assert(!containers.some(({ project, running }) => project === beta.project && running));
});

test('servingTenantUrls liste les origines des espaces validés dont la passerelle tourne ici', async (t) => {
  const f = await fixture(t);
  const add = await httpsTenantFixture(t, f);
  const alpha = add('alpha');
  add('beta', { workingDir: join(f.root, 'ailleurs') });
  add('gamma', { running: ['postgres', 'backend', 'web'] });
  add('broken');
  add('login');
  const mixed = add('mixed');
  f.state.containers.find(({ project, service }) => project === mixed.project && service === 'backend').workingDir = join(f.root, 'foreign');
  f.save();
  assert.deepEqual(await f.servingTenantUrls(f.root, 'localhost'), [alpha.origin]);
});

test('servingTenantUrls échoue vite quand Docker est indisponible', async (t) => {
  const f = await fixture(t);
  f.addTenant('alpha');
  f.state.failPs = true;
  f.save();
  await assert.rejects(() => f.servingTenantUrls(f.root, 'localhost'), /docker failed/);
});

test('pauseTenants échoue explicitement quand Docker est indisponible', async (t) => {
  const f = await fixture(t);
  f.addTenant('alpha');
  f.state.failPs = true;
  f.save();
  await assert.rejects(() => f.pauseTenants(f.root, 'localhost'), /docker failed/);
  assert.equal(existsSync(f.record), false);
});

test('pauseTenants enregistre puis arrête les espaces actifs et ignore les hors ligne', async (t) => {
  const f = await fixture(t);
  const alpha = f.addTenant('alpha');
  f.addTenant('beta', { running: [] });
  f.save();
  const result = await f.pauseTenants(f.root, 'localhost');
  assert.deepEqual(result, { paused: [{ slug: 'alpha', origin: alpha.origin, services }], offline: ['beta'] });
  const docker = f.docker();
  assert(docker.calls.includes(`compose ${alpha.project} stop ${services.join(' ')}`));
  assert(docker.containers.every((container) => container.project !== alpha.project || !container.running));
  const record = f.readRecord();
  assert.deepEqual(record, { version: 1, tenants: [f.entryOf(alpha)] });
  assert.equal(statSync(f.record).mode & 0o077, 0);
  assert(!/password|secret/i.test(JSON.stringify(record)));
  // A second pause must skip the now offline tenant and keep the pending record.
  assert.deepEqual(await f.pauseTenants(f.root, 'localhost'), { paused: [], offline: ['alpha', 'beta'] });
  assert.deepEqual(f.readRecord(), record);
});

test('pauseTenants arrête les espaces sains malgré plusieurs états illisibles', async (t) => {
  const f = await fixture(t);
  const alpha = f.addTenant('alpha');
  const beta = f.addTenant('beta');
  const gamma = f.addTenant('gamma');
  const malformed = '{"secret":"ne-pas-afficher"';
  for (const { slug } of [alpha, gamma]) writeFileSync(join(f.root, slug, 'state.json'), malformed);
  f.save();
  await assert.rejects(() => f.pauseTenants(f.root, 'localhost'), (error) => {
    assert.match(error.message, /Arrêt des espaces locaux incomplet/);
    assert(error.message.includes(join(f.root, 'alpha', 'state.json')));
    assert(error.message.includes(join(f.root, 'gamma', 'state.json')));
    assert.doesNotMatch(error.message, /ne-pas-afficher/);
    return true;
  });
  assert.deepEqual(f.readRecord(), { version: 1, tenants: [f.entryOf(beta)] });
  assert.deepEqual(f.docker().containers.filter((container) => container.running)
    .map((container) => container.id), [...services.map((service) => `id-alpha-${service}`),
    ...services.map((service) => `id-gamma-${service}`)]);
});

test('une reprise d’arrêt ne rétrécit pas le journal en attente (union des services)', async (t) => {
  const f = await fixture(t);
  const alpha = f.addTenant('alpha');
  f.save();
  await f.pauseTenants(f.root, 'localhost');
  // A failed stop left the gateway and the backend running; the retry observes a
  // smaller subset but the record must keep every pending service.
  for (const container of f.state.containers) container.running = ['gateway', 'backend'].includes(container.service);
  f.save();
  const result = await f.pauseTenants(f.root, 'localhost');
  assert.deepEqual(result.paused, [{ slug: 'alpha', origin: alpha.origin, services: ['gateway', 'backend'] }]);
  assert.deepEqual(f.readRecord(), { version: 1, tenants: [f.entryOf(alpha)] });
  assert(f.docker().containers.every((container) => container.project !== alpha.project || !container.running));
});

test('pauseTenants refuse une composition étrangère sans revendiquer de succès', async (t) => {
  const f = await fixture(t);
  f.addTenant('alpha', { workingDir: join(f.root, 'ailleurs') });
  f.save();
  await assert.rejects(() => f.pauseTenants(f.root, 'localhost'), /composition locale attendue/);
  const docker = f.docker();
  assert.equal(docker.calls.some((call) => call.includes(' stop ')), false);
  assert(docker.containers.every((container) => container.running));
  assert.equal(existsSync(f.record), false);
});

test('pauseTenants ne touche pas à un espace en cours de développement', async (t) => {
  const f = await fixture(t);
  f.addTenant('alpha');
  f.save();
  const holder = await holdSessionLock(f.root, 'alpha');
  try {
    await assert.rejects(() => f.pauseTenants(f.root, 'localhost'), /incomplet/);
    assert(f.docker().containers.every((container) => container.running));
    assert.equal(existsSync(f.record), false);
  } finally {
    holder.kill('SIGKILL');
    await once(holder, 'exit');
  }
});

test('pauseTenants signale des conteneurs de développement orphelins sans les arrêter', async (t) => {
  const f = await fixture(t);
  f.addTenant('alpha', { session: 'orphelin' });
  f.save();
  await assert.rejects(() => f.pauseTenants(f.root, 'localhost'), /incomplet/);
  assert(f.docker().containers.every((container) => container.running));
  assert.equal(existsSync(f.record), false);
});

test('pauseTenants ne touche pas à un espace arrêté manuellement même si sa base tourne', async (t) => {
  const f = await fixture(t);
  f.addTenant('alpha', { running: ['postgres'] });
  f.save();
  assert.deepEqual(await f.pauseTenants(f.root, 'localhost'), { paused: [], offline: ['alpha'] });
  assert.equal(f.docker().containers.find((container) => container.service === 'postgres').running, true);
  assert.equal(f.docker().calls.some((call) => call.includes(' stop ')), false);
  assert.equal(existsSync(f.record), false);
});

test('resumeTenants redémarre les services enregistrés et purge les entrées réussies', async (t) => {
  const f = await fixture(t);
  const alpha = f.addTenant('alpha', { running: [] });
  f.save();
  f.addRecord(f.entryOf(alpha));
  const result = await f.resumeTenants(f.root);
  assert.deepEqual(result, { resumed: [{ slug: 'alpha', origin: alpha.origin, services }],
    discarded: [], skipped: [], aborted: false });
  assert.deepEqual(f.readRecord(), { version: 1, tenants: [] });
  const docker = f.docker();
  // With postgres in the record, `compose start` orders the boot and makes the
  // backend wait for a healthy database.
  assert(docker.calls.includes(`compose ${alpha.project} start postgres backend web gateway`));
  assert(docker.containers.filter((container) => container.project === alpha.project)
    .every((container) => container.running));
});

test('resumeTenants n’amorce jamais un service depends_on hors enregistrement', async (t) => {
  const f = await fixture(t);
  const alpha = f.addTenant('alpha', { running: [], containers: ['postgres', 'backend'] });
  f.save();
  // Postgres was deliberately stopped at pause time; a `compose start backend`
  // would bring it back, starting by ID must not.
  f.addRecord(f.entryOf(alpha, { services: ['backend'] }));
  const result = await f.resumeTenants(f.root);
  assert.deepEqual(result.resumed, [{ slug: 'alpha', origin: alpha.origin, services: ['backend'] }]);
  const docker = f.docker();
  assert(docker.calls.includes('start id-alpha-backend'));
  assert.equal(docker.calls.some((call) => call.startsWith('compose ') && call.includes(' start ')), false);
  assert.equal(docker.containers.find((container) => container.service === 'postgres').running, false);
  assert.equal(docker.containers.find((container) => container.service === 'backend').running, true);
  assert.deepEqual(f.readRecord(), { version: 1, tenants: [] });
});

test('resumeTenants remet en pause les services démarrés quand la passerelle reste hors ligne', async (t) => {
  const f = await fixture(t);
  const alpha = f.addTenant('alpha', { running: [] });
  f.save();
  f.state.failService = 'gateway';
  f.state.failProject = 'alpha';
  f.save();
  f.addRecord(f.entryOf(alpha));
  await assert.rejects(() => f.resumeTenants(f.root), /incomplète/);
  // Only the recorded subset may come back: everything this resume started is
  // stopped again and the original record is retained.
  assert(f.docker().calls.includes(`compose ${alpha.project} stop postgres backend web`));
  assert(f.docker().containers.filter((container) => container.project === alpha.project)
    .every((container) => !container.running));
  assert.deepEqual(f.readRecord(), { version: 1, tenants: [f.entryOf(alpha)] });
});

test('resumeTenants conserve les entrées en échec et échoue explicitement', async (t) => {
  const f = await fixture(t);
  const alpha = f.addTenant('alpha', { running: [] });
  f.save();
  f.state.failStart = 'alpha';
  f.save();
  f.addRecord(f.entryOf(alpha));
  await assert.rejects(() => f.resumeTenants(f.root), /incomplète/);
  assert.deepEqual(f.readRecord(), { version: 1, tenants: [f.entryOf(alpha)] });
  assert(f.docker().containers.filter((container) => container.project === alpha.project)
    .every((container) => !container.running));
});

test('resumeTenants échoue quand un conteneur enregistré a disparu', async (t) => {
  const f = await fixture(t);
  const alpha = f.addTenant('alpha', { running: [], containers: ['postgres', 'gateway', 'backend'] });
  f.save();
  f.addRecord(f.entryOf(alpha));
  await assert.rejects(() => f.resumeTenants(f.root), /conteneurs absents/);
  assert.deepEqual(f.readRecord(), { version: 1, tenants: [f.entryOf(alpha)] });
});

test('resumeTenants abandonne les identités remplacées ou supprimées sans y toucher', async (t) => {
  const f = await fixture(t);
  const alpha = f.addTenant('alpha');
  const beta = f.addTenant('beta');
  rmSync(join(f.root, 'beta', 'state.json'));
  f.save();
  f.addRecord([f.entryOf(alpha), f.entryOf(beta)]);
  // alpha was replaced by another provisioning under a new project.
  writeFileSync(join(f.root, 'alpha', 'state.json'), JSON.stringify({
    ...alpha, project: 'gaia-local-fedcba0987654321-alpha' }));
  const result = await f.resumeTenants(f.root);
  assert.deepEqual(result.discarded, [{ slug: 'alpha', reason: 'replaced' }, { slug: 'beta', reason: 'deleted' }]);
  assert.deepEqual(f.readRecord(), { version: 1, tenants: [] });
  assert.equal(f.docker().calls.some((call) => call.startsWith('start ')), false);
  assert(f.docker().containers.filter((container) => container.project === alpha.project)
    .every((container) => container.running));
});

test('resumeTenants diagnostique des conteneurs de développement au lieu de réussir', async (t) => {
  const f = await fixture(t);
  const alpha = f.addTenant('alpha', { session: 'vivant' });
  f.save();
  f.addRecord(f.entryOf(alpha));
  await assert.rejects(() => f.resumeTenants(f.root), /reprise locale refusée/);
  assert.deepEqual(f.readRecord(), { version: 1, tenants: [f.entryOf(alpha)] });
  assert(f.docker().containers.filter((container) => container.project === alpha.project)
    .every((container) => container.running));
});

test('resumeTenants conserve les entrées d’un autre état local', async (t) => {
  const f = await fixture(t);
  const alpha = f.addTenant('alpha');
  f.save();
  f.addRecord(f.entryOf(alpha, { root: '/autre-etat' }));
  const result = await f.resumeTenants(f.root);
  assert.deepEqual(result, { resumed: [], discarded: [], skipped: [{ slug: 'alpha', reason: 'root' }],
    aborted: false });
  assert.equal(f.readRecord().tenants.length, 1);
  assert.deepEqual(f.docker().calls, []);
});

test('un journal hors d’un .gaia-local sûr est refusé au lieu d’être suivi', async (t) => {
  const f = await fixture(t);
  const alpha = f.addTenant('alpha', { running: [] });
  f.save();
  f.addRecord(f.entryOf(alpha));
  // Redirect the journal to another checkout: reject instead of following.
  rmSync(f.record);
  symlinkSync(join(f.checkout, 'ailleurs'), f.record);
  await assert.rejects(() => f.resumeTenants(f.root), /non sûr/);
  // A symlinked parent is rejected as well.
  rmSync(f.record);
  rmSync(join(f.checkout, '.gaia-local'), { recursive: true });
  mkdirSync(join(f.checkout, 'ailleurs'), { mode: 0o700 });
  symlinkSync(join(f.checkout, 'ailleurs'), join(f.checkout, '.gaia-local'), 'dir');
  await assert.rejects(() => f.resumeTenants(f.root), /non sûr/);
  assert.deepEqual(f.docker().calls, []);
});

test('resumeTenants annulée entre deux opérations remet en pause les espaces repris', async (t) => {
  const f = await fixture(t);
  const alpha = f.addTenant('alpha', { running: [] });
  const beta = f.addTenant('beta', { running: [] });
  f.save();
  f.addRecord([f.entryOf(alpha), f.entryOf(beta)]);
  // Hold alpha’s start behind a gate so the abort lands while its operation is in
  // flight: the operation settles, then the cancellation applies.
  f.state.waitGate = 'alpha';
  f.save();
  const gate = `${process.env.GAIA_TEST_DOCKER_STATE}.gate`;
  writeFileSync(gate, '');
  const controller = new AbortController();
  const pending = f.resumeTenants(f.root, controller.signal);
  await until(() => f.docker().calls.some((call) => call === `compose ${alpha.project} start postgres backend web gateway`));
  controller.abort();
  rmSync(gate);
  const result = await pending;
  assert.equal(result.aborted, true);
  assert.deepEqual(result.resumed.map(({ slug }) => slug), ['alpha']);
  const docker = f.docker();
  // Beta was never started; alpha was started then paused again: stopped and
  // re-recorded for the next launch.
  assert.equal(docker.calls.some((call) => call.includes(`${beta.project} start`)), false);
  assert.equal(docker.containers.find((container) => container.project === alpha.project
    && container.service === 'gateway').running, false);
  const record = f.readRecord();
  assert.deepEqual(record.tenants.map(({ slug }) => slug), ['alpha', 'beta']);
  assert.deepEqual(record.tenants[0], f.entryOf(alpha));
});

test('deux racines partageant un slug conservent, reprennent et écartent leurs entrées indépendamment', async (t) => {
  const f = await fixture(t);
  const alpha = f.addTenant('alpha');
  const otherRoot = join(f.checkout, 'autres espaces');
  const otherPath = join(otherRoot, 'alpha');
  const other = { ...alpha, project: 'gaia-local-fedcba0987654321-alpha', port: 16001,
    origin: 'https://alpha.localhost:16001' };
  const otherServices = ['gateway', 'web'];
  mkdirSync(otherPath, { recursive: true, mode: 0o700 });
  writeFileSync(join(otherPath, 'state.json'), JSON.stringify(other));
  writeFileSync(join(otherPath, '.env'), localEnv(other));
  for (const container of f.state.containers.slice()) {
    f.state.containers.push({ ...container, id: `other-${container.id}`, project: other.project,
      running: otherServices.includes(container.service), workingDir: otherPath });
  }
  f.save();
  const alphaEntry = f.entryOf(alpha);
  const otherEntry = f.entryOf(other, { root: otherRoot, services: otherServices });
  const pending = () => new Map(f.readRecord().tenants.map((entry) => [entry.root, entry]));
  const running = (tenant) => f.docker().containers.filter((container) =>
    container.project === tenant.project && container.running).map((container) => container.service);

  await f.pauseTenants(f.root, 'localhost');
  await f.pauseTenants(otherRoot, 'localhost');
  assert.deepEqual(pending(), new Map([[f.root, alphaEntry], [otherRoot, otherEntry]]));
  assert.deepEqual(running(alpha), []);
  assert.deepEqual(running(other), []);

  assert.deepEqual((await f.resumeTenants(otherRoot)).resumed,
    [{ slug: 'alpha', origin: other.origin, services: otherServices }]);
  assert.deepEqual(pending(), new Map([[f.root, alphaEntry]]));
  assert.deepEqual(running(alpha), []);
  assert.deepEqual(running(other), otherServices);

  await f.pauseTenants(otherRoot, 'localhost');
  rmSync(join(f.root, 'alpha', 'state.json'));
  assert.deepEqual((await f.resumeTenants(f.root)).discarded, [{ slug: 'alpha', reason: 'deleted' }]);
  assert.deepEqual(pending(), new Map([[otherRoot, otherEntry]]));
  assert.deepEqual(running(alpha), []);
  assert.deepEqual(running(other), []);
});
