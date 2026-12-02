#!/usr/bin/env node
// Run only against a disposable engine, from its network namespace. The replay
// itself is intentionally separate so its normal EXIT trap remains under test.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = process.env.GAIA_QUALIFICATION_DIR;
assert(root && root.startsWith('/'), 'GAIA_QUALIFICATION_DIR absolu requis');
assert(/^unix:\/\//.test(process.env.DOCKER_HOST || '') && process.env.DOCKER_HOST !== 'unix:///var/run/docker.sock',
  'DOCKER_HOST doit désigner le socket du moteur jetable');
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const info = JSON.parse(docker('info', '--format', '{{json .}}'));
assert(info.DockerRootDir !== '/var/lib/docker' && info.DefaultAddressPools?.length === 1
  && info.DefaultAddressPools[0].Size - Number(info.DefaultAddressPools[0].Base.split('/')[1]) === 3,
  'Moteur jetable avec exactement huit sous-réseaux requis');
mkdirSync(root, { recursive: true, mode: 0o700 });
const localRoot = join(root, 'tenants');
const provisioner = fileURLToPath(new URL('../infra/provision-local.mjs', import.meta.url));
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
function same(expected, actual = inventory()) {
  assert.deepEqual(actual, expected, 'Inventaire réseau différent (identifiants, noms, propriété, sous-réseaux)');
}
const state = (slug) => JSON.parse(readFileSync(join(localRoot, slug, 'state.json'), 'utf8'));
function provision(operation, slug, { expectFailure = false } = {}) {
  const result = spawnSync(provisioner, operation === 'provision' ? [] : [operation, slug], {
    input: operation === 'provision' ? JSON.stringify({ slug }) : undefined,
    env: { ...process.env, GAIA_LOCAL_STATE_DIR: localRoot }, encoding: 'utf8', timeout: 300_000,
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
  case 'fill': {
    same(read('controls.json'));
    const id = docker('network', 'create', pressure);
    save('pressure.json', { id, inventory: inventory() });
    console.log(`Témoin de pression : ${id}; trois sous-réseaux restent disponibles.`);
    break;
  }
  case 'assert-complete':
    same(read('controls.json'));
    save('complete-after.json', inventory());
    console.log('Replay complet : aucun réseau résiduel, témoins inchangés.');
    break;
  case 'assert-partial':
    same(read('pressure.json').inventory);
    save('partial-after.json', inventory());
    console.log('Replay partiel : aucun réseau résiduel, témoins inchangés.');
    break;
  case 'release': {
    const fixture = read('pressure.json');
    same(fixture.inventory);
    docker('network', 'rm', fixture.id);
    same(read('controls.json'));
    console.log('Seul le réseau témoin de pression a été libéré.');
    break;
  }
  default:
    throw new Error('Usage : prepare | explicit | ambiguous | blocked | assert-complete | fill | assert-partial | release');
}
