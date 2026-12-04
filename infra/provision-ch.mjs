#!/usr/bin/env node
import { resolve4 } from 'node:dns/promises';
import { rmSync } from 'node:fs';
import { isIPv4 } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { command, credentials, googleLoginBrokerOrigin, printConnection, readState, run, saveState, secret, template,
  tenantEnv, waitForTenant, writePrivate } from './provision-common.mjs';

const identity = 'https://api.pub1.infomaniak.cloud/identity/v3';
const floatingNetwork = 'ext-floating1';
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const label = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';
const dnsName = new RegExp(`^(?:${label}\\.)+${label}$`);
const tenantImage = /^[a-z0-9][a-z0-9._:/-]*@sha256:[a-f0-9]{64}$/;
const resourceName = /^gaia-[a-f0-9]{24}$/;
const recordTtl = 60;
const maxTimerSeconds = Math.floor(2_147_483_647 / 1000);

function settings() {
  const region = process.env.GAIA_CH_REGION || 'dc3-a';
  if (!['dc3-a', 'dc4-a'].includes(region)) throw new Error('Région Infomaniak suisse attendue : dc3-a ou dc4-a.');
  const project = process.env.GAIA_CH_PROJECT_ID;
  if (!/^[a-f0-9]{32}$/i.test(project || '')) throw new Error('GAIA_CH_PROJECT_ID doit être l’identifiant du projet Infomaniak.');
  return { region, project };
}

function provisionZone() {
  const zone = process.env.GAIA_CH_ZONE;
  if (!dnsName.test(zone || '') || zone.length > 189) throw new Error('GAIA_CH_ZONE doit être un nom DNS public (sans point final).');
  if (zone !== process.env.GAIA_TENANT_ORIGIN_SUFFIX) {
    throw new Error('GAIA_CH_ZONE et GAIA_TENANT_ORIGIN_SUFFIX doivent désigner la même zone DNS.');
  }
  return zone;
}

function creationSettings(zone) {
  const zoneId = process.env.GAIA_CH_ZONE_ID;
  const network = process.env.GAIA_CH_NETWORK_ID;
  const securityGroup = process.env.GAIA_CH_SECURITY_GROUP_ID;
  const bootImage = process.env.GAIA_CH_UBUNTU_IMAGE_ID;
  const flavor = process.env.GAIA_CH_FLAVOR_ID;
  const image = process.env.GAIA_CH_TENANT_IMAGE;
  if (![network, bootImage, securityGroup, zoneId].every((value) => uuid.test(value || ''))) {
    throw new Error('Configurer GAIA_CH_NETWORK_ID, GAIA_CH_SECURITY_GROUP_ID, GAIA_CH_UBUNTU_IMAGE_ID et GAIA_CH_ZONE_ID (UUID).');
  }
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(flavor || '')) throw new Error('GAIA_CH_FLAVOR_ID requis.');
  if (!tenantImage.test(image || '')) throw new Error('GAIA_CH_TENANT_IMAGE doit être une référence d’image OCI par digest sha256.');
  return { zone, zoneId, network, securityGroup, bootImage, flavor, image };
}

function openstack({ region, project }) {
  const env = { ...process.env };
  delete env.ALL_PROJECTS;
  const runCli = (...args) => command('openstack', ['--os-auth-url', identity, '--os-region-name', region,
    '--os-project-id', project, ...args], { env, privateOutput: true, timeout: 45_000 }).catch((error) => {
    throw new Error(`OpenStack ${args.slice(0, args[0] === 'floating' ? 3 : 2).join(' ')} : ${error.message}`);
  });
  return { runCli, json: async (...args) => JSON.parse(await runCli(...args, '-f', 'json')) };
}

function single(items, kind) {
  if (items.length > 1) throw new Error(`Ressources OpenStack en double (${kind}) ; intervention manuelle requise.`);
  return items[0];
}

function checkList(rows, valid, kind) {
  if (!Array.isArray(rows) || rows.some((row) => !row || !valid(row))) {
    throw new Error(`Inventaire OpenStack invalide (${kind}) ; intervention manuelle requise.`);
  }
  return rows;
}

async function servers(os, ...filters) {
  return checkList(await os.json('server', 'list', '--no-name-lookup', ...filters, '-c', 'ID', '-c', 'Name'),
    (row) => uuid.test(row.ID) && typeof row.Name === 'string', 'instances');
}

async function recoverServerId(os, state, slug) {
  if (!resourceName.test(state.resource)) throw new Error('Nom de l’instance absent ou invalide dans l’état.');
  const row = single((await servers(os, '--name', `^${state.resource}$`))
    .filter((server) => server.Name === state.resource), 'instance');
  if (!row) return undefined;
  const { properties } = await os.json('server', 'show', row.ID, '-c', 'properties');
  if (properties?.gaia_slug !== slug) throw new Error('L’instance retrouvée ne porte pas le slug de cet espace.');
  return row.ID;
}

async function floatingIpRows(os) {
  return checkList(await os.json('floating', 'ip', 'list', '--network', floatingNetwork, '--long', '-c', 'ID', '-c', 'Description'),
    (row) => uuid.test(row.ID), 'IP flottantes');
}

async function floatingIpId(os, state) {
  if (!state.fip && !resourceName.test(state.resource)) throw new Error('Nom de l’IP flottante absent ou invalide dans l’état.');
  return single((await floatingIpRows(os)).filter((row) => state.fip
    ? row.ID.toLowerCase() === state.fip.toLowerCase()
    : row.Description === state.resource), 'IP flottante')?.ID;
}

function savedId(id, kind) {
  if (id !== undefined && !uuid.test(id)) throw new Error(`Identifiant ${kind} invalide dans l’état.`);
  return id;
}

async function ownedRecord(os, state) {
  const host = `${new URL(state.origin).hostname}.`;
  const rows = checkList(await os.json('recordset', 'list', state.zoneId, '--long', '--name', host),
    (row) => uuid.test(row.id) && row.name === host && typeof row.action === 'string' && typeof row.status === 'string', 'DNS');
  const row = single(rows, 'DNS');
  if (row && (row.description !== state.resource || row.type !== 'A')) {
    throw new Error('Enregistrement DNS existant hors de cet état ; aucune modification effectuée sur ce nom.');
  }
  return row;
}

function checkTtl(ttl) {
  if (!Number.isInteger(ttl) || ttl < 0 || ttl > maxTimerSeconds) {
    throw new Error('TTL DNS absent, invalide ou trop long ; intervention manuelle requise.');
  }
  return ttl;
}

async function dnsZone(os, state) {
  const zone = await os.json('zone', 'show', state.zoneId);
  if (zone.name !== `${state.zone}.` || zone.project_id !== state.project ||
    !['ACTIVE', 'PENDING'].includes(zone.status) || !['NONE', 'UPDATE'].includes(zone.action)) {
    throw new Error('État de la zone DNS inattendu ; vérifier la propagation dans Designate.');
  }
  return zone;
}

async function removeDns(os, file, state) {
  const row = await ownedRecord(os, state);
  // Retain the greatest observed TTL across retries, including an interrupted DELETE.
  state.dnsTtl = Math.max(checkTtl(state.dnsTtl ?? recordTtl), row
    ? checkTtl(row.ttl === null ? (await dnsZone(os, state)).ttl : row.ttl)
    : recordTtl);
  saveState(file, state);
  if (row && row.action !== 'DELETE') await os.runCli('recordset', 'delete', state.zoneId, row.id);
  const deadline = Date.now() + 120_000;
  do {
    const remaining = await ownedRecord(os, state);
    // Designate can hide the row before its zone update has propagated.
    if (!remaining) {
      const zone = await dnsZone(os, state);
      if (zone.status === 'ACTIVE' && zone.action === 'NONE') return;
    } else if (remaining.id !== row?.id || remaining.status === 'ERROR') {
      throw new Error('Suppression DNS non confirmée ; vérifier l’enregistrement dans Designate.');
    }
    await sleep(3000);
  } while (Date.now() < deadline);
  throw new Error('Attente de la suppression DNS dépassée ; relancer reset après vérification.');
}

const cloudPorts = `services:
  gateway:
    ports:
      - "80:80"
      - "443:443"
`;

function cloudConfig(state) {
  const files = {
    'compose.yaml': template('tenant.compose.yaml'),
    'public.yaml': cloudPorts,
    Caddyfile: template('Caddyfile'),
    'tls/site.caddy': 'tls {\n\tissuer acme\n}\n',
    '.env': tenantEnv(state),
  };
  const directory = '/opt/gaia';
  const writeFiles = Object.entries(files).map(([name, content]) => `  - path: ${directory}/${name}\n    permissions: '0600'\n    encoding: b64\n    content: ${Buffer.from(content).toString('base64')}`).join('\n');
  // Ubuntu 24.04 LTS cloud image; do not pass cloud or registry credentials to the VM.
  return `#cloud-config
ssh_pwauth: false
disable_root: true
package_update: true
packages:
  - docker.io
  - docker-compose-v2
write_files:
${writeFiles}
runcmd:
  - [ systemctl, enable, --now, docker ]
  - [ docker, compose, --project-name, gaia, --project-directory, /opt/gaia, --env-file, /opt/gaia/.env, -f, /opt/gaia/compose.yaml, -f, /opt/gaia/public.yaml, up, --detach ]
`;
}

function verifyScope(state, config) {
  if (state.region !== config.region || state.project !== config.project) {
    throw new Error('Le projet ou la région OpenStack ne correspond pas à l’état de cet espace.');
  }
}

function requireSpend() {
  if (process.env.GAIA_CH_ALLOW_SPEND !== 'yes') {
    throw new Error('Allocation cloud bloquée : un opérateur doit autoriser la dépense (GAIA_CH_ALLOW_SPEND=yes).');
  }
}

async function waitForDns(host, ip) {
  const deadline = Date.now() + 120_000;
  do {
    const addresses = await resolve4(host).catch(() => []);
    if (addresses.length === 1 && addresses[0] === ip) return;
    await sleep(3000);
  } while (Date.now() < deadline);
  throw new Error(`Attente DNS dépassée : ${host} doit pointer sur ${ip}.`);
}

const stateFile = (root, slug) => join(root, `${slug}.json`);
const userDataFile = (root, slug) => join(root, `${slug}.cloud-init.yaml`);

await run(import.meta.url, process.env.GAIA_CH_STATE_DIR || join(homedir(), '.local', 'state', 'gaia-ch'), {
  async provision(root, slug) {
    const brokerOrigin = googleLoginBrokerOrigin();
    if (brokerOrigin && !brokerOrigin.startsWith('https://')) throw new Error('Le retour Google commun doit être accessible en HTTPS.');
    requireSpend();
    const config = settings();
    const zoneName = provisionZone();
    const os = openstack(config);
    const file = stateFile(root, slug);
    let state = readState(file);
    if (!state) {
      const creation = creationSettings(zoneName);
      const zone = await os.json('zone', 'show', creation.zoneId);
      const network = await os.json('network', 'show', creation.network);
      const group = await os.json('security', 'group', 'show', creation.securityGroup);
      if (zone.name !== `${creation.zone}.` || zone.project_id !== config.project || zone.status !== 'ACTIVE'
        || network.project_id !== config.project || group.project_id !== config.project) {
        throw new Error('La zone DNS active, le réseau privé et le groupe de sécurité doivent appartenir au projet Infomaniak configuré.');
      }
      state = { ...creation, ...config, origin: `https://${slug}.${creation.zone}`,
        resource: `gaia-${secret(12)}`, ...credentials(),
        ...(brokerOrigin ? { googleLoginBrokerOrigin: brokerOrigin } : {}) };
      await ownedRecord(os, state);
      saveState(file, state);
    }
    verifyScope(state, config);
    if (state.deleting) throw new Error('Suppression déjà entamée : relancer reset avant de reprovisionner.');
    if (state.origin !== `https://${slug}.${zoneName}`) throw new Error('L’origine enregistrée ne correspond pas à GAIA_CH_ZONE.');
    const record = await ownedRecord(os, state);
    let server = savedId(state.server, 'de l’instance') ?? await recoverServerId(os, state, slug);
    if (!server) {
      const userData = userDataFile(root, slug);
      writePrivate(userData, cloudConfig(state));
      try {
        const created = await os.json('server', 'create', '--image', state.bootImage, '--flavor', state.flavor,
          '--network', state.network, '--security-group', state.securityGroup, '--user-data', userData,
          '--property', `gaia_slug=${slug}`, state.resource);
        server = created.id;
        if (!uuid.test(server || '')) throw new Error('OpenStack n’a pas renvoyé l’identifiant de l’instance.');
      } finally {
        rmSync(userData, { force: true });
      }
    }
    state.server = server;
    saveState(file, state);
    const deadline = Date.now() + 180_000;
    let port;
    do {
      const details = await os.json('server', 'show', server, '-c', 'status');
      if (details.status === 'ERROR') throw new Error(`Instance OpenStack ${server} en erreur.`);
      if (details.status === 'ACTIVE') {
        port = single(await os.json('port', 'list', '--server', server, '--network', state.network, '-c', 'ID'), 'port')?.ID;
      }
      if (!port) await sleep(3000);
    } while (!port && Date.now() < deadline);
    if (!port) throw new Error(`Instance ${server} non active ou sans port Neutron.`);
    savedId(state.fip, 'de l’IP flottante');
    const ipId = await floatingIpId(os, state);
    if (state.fip && !ipId) throw new Error(`IP flottante ${state.fip} introuvable ; intervention manuelle requise.`);
    const fip = ipId ? await os.json('floating', 'ip', 'show', ipId)
      : await os.json('floating', 'ip', 'create', '--description', state.resource, '--port', port, floatingNetwork);
    if (!uuid.test(fip.id || '') || fip.port_id !== port || !isIPv4(fip.floating_ip_address)) {
      throw new Error('IP flottante Neutron invalide ou rattachée à un autre port.');
    }
    state.fip = fip.id;
    saveState(file, state);
    const host = new URL(state.origin).hostname;
    const ip = fip.floating_ip_address;
    if (record && record.records !== ip) throw new Error('Le DNS enregistré ne correspond pas à l’IP flottante allouée.');
    if (!record) {
      await os.json('recordset', 'create', '--type', 'A', '--record', ip, '--ttl', String(recordTtl),
        '--description', state.resource, state.zoneId, `${host}.`);
    }
    await waitForDns(host, ip);
    await waitForTenant(state.origin, 720_000);
    state.ready = true;
    saveState(file, state);
    printConnection(state);
  },
  inspect(root, slug) {
    const state = readState(stateFile(root, slug));
    if (state?.deleting) throw new Error('Suppression entamée pour cet espace.');
    printConnection(state);
  },
  async reset(root, slug) {
    const file = stateFile(root, slug);
    const state = readState(file);
    if (!state) return;
    const config = settings();
    verifyScope(state, config);
    const os = openstack(config);
    const savedServer = savedId(state.server, 'de l’instance');
    savedId(state.fip, 'de l’IP flottante');
    state.deleting = true;
    saveState(file, state);
    await removeDns(os, file, state);
    const server = savedServer ?? await recoverServerId(os, state, slug);
    if (server) {
      state.server = server;
      saveState(file, state);
      const exists = async () => (await servers(os)).some((row) => row.ID.toLowerCase() === server.toLowerCase());
      if (await exists()) {
        await os.runCli('server', 'delete', '--wait', server);
        if (await exists()) throw new Error(`Suppression de l’instance ${server} non confirmée.`);
      }
    }
    const fip = await floatingIpId(os, state);
    if (fip) {
      state.fip = fip;
      saveState(file, state);
      // Recursive resolvers may still hold the old A answer after propagation.
      await sleep(state.dnsTtl * 1000);
      if (await ownedRecord(os, state)) throw new Error('Enregistrement DNS réapparu ; IP flottante conservée.');
      const zone = await dnsZone(os, state);
      if (zone.status !== 'ACTIVE' || zone.action !== 'NONE') throw new Error('Zone DNS non synchronisée ; IP flottante conservée.');
      await os.runCli('floating', 'ip', 'delete', fip);
      if (await floatingIpId(os, state)) throw new Error(`Suppression de l’IP flottante ${fip} non confirmée.`);
    }
    rmSync(userDataFile(root, slug), { force: true });
    rmSync(file);
  },
}, { perSlug: true });
