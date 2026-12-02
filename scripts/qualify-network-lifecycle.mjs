#!/usr/bin/env node
// Run only against a disposable engine, from its network namespace. The replay
// itself is intentionally separate so its normal EXIT trap remains under test.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = process.env.GAIA_QUALIFICATION_DIR;
assert(root && root.startsWith('/'), 'GAIA_QUALIFICATION_DIR absolu requis');
assert(/^unix:\/\//.test(process.env.DOCKER_HOST || '') && process.env.DOCKER_HOST !== 'unix:///var/run/docker.sock',
  'DOCKER_HOST doit désigner le socket du moteur jetable');
assert(!process.env.DOCKER_CONTEXT, 'DOCKER_CONTEXT doit être vide pour cibler le moteur jetable');
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const info = JSON.parse(docker('info', '--format', '{{json .}}'));
assert(info.DockerRootDir !== '/var/lib/docker' && info.DefaultAddressPools?.length === 1
  && info.DefaultAddressPools[0].Size - Number(info.DefaultAddressPools[0].Base.split('/')[1]) === 3,
  'Moteur jetable avec exactement huit sous-réseaux requis');
mkdirSync(root, { recursive: true, mode: 0o700 });
const localRoot = join(root, 'tenants');
const provisioner = fileURLToPath(new URL('../infra/provision-local.mjs', import.meta.url));
const checkout = dirname(dirname(provisioner));
const read = (name) => JSON.parse(readFileSync(join(root, name), 'utf8'));
const save = (name, value) => writeFileSync(join(root, name), JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
const inventory = () => {
  const ids = docker('network', 'ls', '--quiet', '--no-trunc').split('\n');
  return JSON.parse(docker('network', 'inspect', ...ids)).map((network) => ({
    id: network.Id, name: network.Name, driver: network.Driver,
    project: network.Labels?.['com.docker.compose.project'] ?? null,
    role: network.Labels?.['com.docker.compose.network'] ?? null,
    subnet: (network.IPAM.Config ?? []).map((entry) => entry.Subnet).sort(),
  })).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
};
function freePoolSlots(networks) {
  function range(cidr) {
    const [address, prefix] = cidr.split('/');
    if (!/^\d+\.\d+\.\d+\.\d+$/.test(address)) return null;
    const start = address.split('.').reduce((value, octet) => value * 256 + Number(octet), 0);
    const size = 2 ** (32 - Number(prefix));
    return [Math.floor(start / size) * size, Math.floor(start / size) * size + size];
  }
  const pool = info.DefaultAddressPools[0];
  const bounds = range(pool.Base);
  assert(bounds, 'Pool IPv4 requis');
  const size = 2 ** (32 - pool.Size);
  const occupied = networks.flatMap(network => network.subnet.map(range).filter(Boolean));
  let free = 0;
  for (let start = bounds[0]; start < bounds[1]; start += size) {
    if (!occupied.some(([low, high]) => low < start + size && high > start)) free++;
  }
  return free;
}
function same(expected, actual = inventory()) {
  assert.deepEqual(actual, expected, 'Inventaire réseau différent (identifiants, noms, propriété, sous-réseaux)');
}
const state = (slug) => JSON.parse(readFileSync(join(localRoot, slug, 'state.json'), 'utf8'));
function provision(operation, slug, { expectFailure = false, tenantRoot = localRoot } = {}) {
  const result = spawnSync(provisioner, operation === 'provision' ? [] : [operation, slug], {
    input: operation === 'provision' ? JSON.stringify({ slug }) : undefined,
    env: { ...process.env, GAIA_LOCAL_STATE_DIR: tenantRoot }, encoding: 'utf8', timeout: 300_000,
  });
  assert(!result.error, `${operation} ${slug} : impossible de lancer le provisionneur`);
  if (expectFailure) {
    assert.notEqual(result.status, 0, `${operation} ${slug} a réussi malgré une propriété ambiguë`);
    return result.stderr;
  }
  assert.equal(result.status, 0, `${operation} ${slug} a échoué`);
}
function checkDiagnostic(diagnostic, slug, network) {
  assert(diagnostic.includes(network.name) && diagnostic.includes(network.id), 'Le diagnostic ne désigne pas le réseau');
  for (const key of ['databasePassword', 'authSecret', 'provisionSecret']) {
    assert(!diagnostic.includes(state(slug)[key]), 'Secret publié');
  }
}
function owned(slug) {
  const project = state(slug).project;
  const networks = inventory().filter((network) => network.project === project);
  assert.deepEqual(networks.map((network) => network.role).sort(), ['application', 'database']);
  return networks;
}
function compose(slug, ...args) {
  const path = join(localRoot, slug);
  docker('compose', '--project-name', state(slug).project, '--project-directory', path,
    '--env-file', join(path, '.env'), '-f', join(path, 'compose.yaml'), '-f', join(path, 'local.yaml'), ...args);
}
const stopped = 'qualification-arrete';
const target = 'qualification-suppression';
const foreign = 'qualification-etranger';
const pressure = 'qualification-pression';
function explicitReset(baseline) {
  provision('provision', target);
  const targetNetworks = owned(target);
  save('explicit-before.json', inventory());
  provision('reset', target);
  assert(!existsSync(join(localRoot, target)), 'État supprimé encore présent');
  same(baseline);
  save('explicit-after.json', inventory());
  console.log(`Suppression explicite : ${targetNetworks.map((entry) => entry.name).join(', ')} libérés ; témoins intacts.`);
}
const mode = process.argv[2];
switch (mode) {
  case 'prepare': {
    assert(!existsSync(join(root, 'controls.json')), 'Qualification déjà préparée');
    assert.deepEqual(inventory().map((network) => network.name), ['bridge', 'host', 'none'], 'Moteur non vierge');
    docker('network', 'create', foreign);
    provision('provision', stopped);
    const stoppedNetworks = owned(stopped);
    compose(stopped, 'stop');
    assert.equal(docker('ps', '--quiet', '--filter', `label=com.docker.compose.project=${state(stopped).project}`), '');
    const baseline = inventory();
    assert(stoppedNetworks.every((network) => baseline.some((entry) => entry.id === network.id)));
    explicitReset(baseline);
    save('controls.json', baseline);
    break;
  }
  case 'explicit':
    same(read('controls.json'));
    explicitReset(read('controls.json'));
    break;
  case 'ambiguous': {
    same(read('controls.json'));
    provision('provision', target);
    const project = state(target).project;
    // Retain the real provisioned state, but replace one canonical network
    // with a foreign one. The name alone cannot establish ownership.
    compose(target, 'down', '--volumes', '--remove-orphans');
    const name = `${project}_application`;
    const id = docker('network', 'create', '--label', 'com.docker.compose.project=qualification-foreign', name);
    const before = inventory();
    save('ambiguous-before.json', before);
    const diagnostic = provision('reset', target, { expectFailure: true });
    checkDiagnostic(diagnostic, target, { name, id });
    assert(existsSync(join(localRoot, target, 'state.json')), 'État perdu malgré le refus');
    same(before);
    save('ambiguous-after.json', inventory());
    // Only the qualification harness owns the deliberately created foreign ID.
    docker('network', 'rm', id);
    provision('reset', target);
    same(read('controls.json'));
    console.log(`Propriété ambiguë : ${name} préservé, diagnostic nominatif.`);
    break;
  }
  case 'blocked': {
    same(read('controls.json'));
    provision('provision', target);
    const network = owned(target).find((entry) => entry.role === 'application');
    // An independently created container prevents Compose from removing
    // the network. Cleanup must report the residue, not lose the state.
    const container = docker('run', '-d', '--network', network.id, 'postgres:17-alpine', 'sleep', '300');
    try {
      const diagnostic = provision('reset', target, { expectFailure: true });
      checkDiagnostic(diagnostic, target, network);
      assert(existsSync(join(localRoot, target, 'state.json')), 'État perdu malgré le nettoyage incomplet');
      assert(inventory().some((entry) => entry.id === network.id), 'Réseau actif supprimé');
      assert(docker('inspect', '--format', '{{.State.Running}}', container) === 'true', 'Conteneur étranger arrêté');
    } finally {
      docker('rm', '-f', container);
    }
    provision('reset', target);
    same(read('controls.json'));
    console.log(`Nettoyage bloqué : ${network.name} signalé, puis libéré après retrait du témoin.`);
    break;
  }
  case 'ownership': {
    same(read('controls.json'));
    provision('provision', target);
    const path = join(localRoot, target);
    const before = inventory();
    const original = state(target);
    const copiedRoot = join(root, 'copied-tenants');
    mkdirSync(copiedRoot, { mode: 0o700 });
    cpSync(path, join(copiedRoot, target), { recursive: true });
    const copiedState = join(copiedRoot, target, 'state.json');
    const rejectCopy = () => {
      const diagnostic = provision('reset', target, { expectFailure: true, tenantRoot: copiedRoot });
      assert(diagnostic.includes(target) && diagnostic.includes(original.project));
      assert(existsSync(copiedState));
      same(before);
    };
    rejectCopy();
    // A legacy copy lacks the stored path but its running containers establish
    // the true owner. The original legacy directory remains resettable.
    const { directory, ...legacy } = original;
    writeFileSync(copiedState, JSON.stringify(legacy));
    rejectCopy();
    rmSync(copiedRoot, { recursive: true });
    for (const name of ['.env', 'state.json']) {
      const file = join(path, name);
      const backup = `${file}.qualification`;
      renameSync(file, backup);
      try {
        const diagnostic = provision('reset', target, { expectFailure: true });
        assert(diagnostic.includes(target));
        assert(existsSync(backup));
        same(before);
      } finally {
        renameSync(backup, file);
      }
    }
    writeFileSync(join(path, 'state.json'), JSON.stringify(legacy));
    provision('reset', target);
    same(read('controls.json'));
    provision('reset', target); // Idempotent absent tenant.
    // Model the state saved before Compose starts: no resource exists and
    // only the recorded directory may remove this incomplete state.
    mkdirSync(path, { mode: 0o700 });
    writeFileSync(join(path, 'state.json'), JSON.stringify({ ...original, ready: false }), { mode: 0o600 });
    mkdirSync(copiedRoot, { mode: 0o700 });
    cpSync(path, join(copiedRoot, target), { recursive: true });
    assert(provision('reset', target, { expectFailure: true, tenantRoot: copiedRoot }).includes(original.project));
    assert(existsSync(copiedState));
    rmSync(copiedRoot, { recursive: true });
    provision('reset', target);
    assert(!existsSync(path));
    same(read('controls.json'));
    console.log('Inventaires incomplets et copies conservés ; état historique vérifié et état partiel propriétaire nettoyés.');
    break;
  }
  case 'fill': {
    same(read('controls.json'));
    const ids = [];
    const count = freePoolSlots(inventory()) - 3;
    assert(count >= 0, 'Capacité insuffisante avant réservation');
    for (let i = 0; i < count; i++) ids.push(docker('network', 'create', `${pressure}-${i + 1}`));
    const current = inventory();
    assert.equal(freePoolSlots(current), 3, 'Trois sous-réseaux libres requis');
    save('pressure.json', { ids, inventory: current });
    rmSync(join(root, 'partial-replay.json'), { force: true });
    console.log(`Témoins de pression : ${ids.join(', ')} ; trois sous-réseaux restent disponibles.`);
    break;
  }
  case 'assert-complete':
    same(read('controls.json'));
    save('complete-after.json', inventory());
    console.log('Replay complet : aucun réseau résiduel, témoins inchangés.');
    break;
  case 'run-partial': {
    const fixture = read('pressure.json');
    same(fixture.inventory);
    rmSync(join(root, 'partial-replay.json'), { force: true });
    const replay = process.argv[3] === '--cli' ? 'replay:cli' : 'replay';
    const result = spawnSync('pnpm', [replay], { cwd: checkout, encoding: 'utf8', timeout: 60 * 60_000 });
    assert(!result.error && typeof result.status === 'number' && result.status !== 0, 'La recette doit échouer normalement');
    const [, second] = JSON.parse(readFileSync(join(checkout, 'scripts', 'recette-tenants.json'), 'utf8'));
    const diagnostic = `Provisionnement refusé : ${second.slug} — Sous-réseaux Docker épuisés. Premier espace accessible en HTTPS après le refus :`;
    assert((result.stderr + result.stdout).includes(diagnostic), 'Refus Docker du second espace et accessibilité HTTPS du premier non démontrés');
    assert(!(result.stderr + result.stdout).includes('Nettoyage incomplet'), 'Nettoyage de la recette incomplet');
    same(fixture.inventory);
    save('partial-replay.json', { status: result.status, diagnostic, ids: fixture.ids, replay });
    console.log(diagnostic, '(confirmé)');
    break;
  }
  case 'assert-partial': {
    const fixture = read('pressure.json');
    const evidence = read('partial-replay.json');
    const [, second] = JSON.parse(readFileSync(join(checkout, 'scripts', 'recette-tenants.json'), 'utf8'));
    assert(Number.isInteger(evidence.status) && evidence.status !== 0
      && evidence.diagnostic === `Provisionnement refusé : ${second.slug} — Sous-réseaux Docker épuisés. Premier espace accessible en HTTPS après le refus :`,
    'Preuve de refus Docker absente');
    assert.deepEqual(evidence.ids, fixture.ids);
    same(fixture.inventory);
    save('partial-after.json', inventory());
    console.log('Replay partiel : refus Docker confirmé, aucun réseau résiduel, témoins inchangés.');
    break;
  }
  case 'release': {
    const fixture = read('pressure.json');
    same(fixture.inventory);
    if (fixture.ids.length) docker('network', 'rm', ...fixture.ids);
    same(read('controls.json'));
    console.log('Seuls les réseaux témoins de pression ont été libérés.');
    break;
  }
  default:
    throw new Error('Usage : prepare | explicit | ambiguous | blocked | ownership | assert-complete | fill | run-partial [--cli] | assert-partial | release');
}
