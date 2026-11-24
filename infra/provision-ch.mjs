#!/usr/bin/env node
import { resolve4 } from 'node:dns/promises';
import { rmSync } from 'node:fs';
import { isIPv4 } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { command, credentials, printConnection, readState, run, saveState, secret, template,
  tenantEnv, waitForTenant, writePrivate } from './provision-common.mjs';

const identity = 'https://api.pub1.infomaniak.cloud/identity/v3';
const floatingNetwork = 'ext-floating1';
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const label = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';
const dnsName = new RegExp(`^(?:${label}\\.)+${label}$`);
const tenantImage = /^[a-z0-9][a-z0-9._:/-]*@sha256:[a-f0-9]{64}$/;

function settings() {
  const region = process.env.GAIA_CH_REGION || 'dc3-a';
  if (!['dc3-a', 'dc4-a'].includes(region)) throw new Error('Région Infomaniak suisse attendue : dc3-a ou dc4-a.');
  const project = process.env.GAIA_CH_PROJECT_ID;
  if (!/^[a-f0-9]{32}$/i.test(project || '')) throw new Error('GAIA_CH_PROJECT_ID doit être l’identifiant du projet Infomaniak.');
  return { region, project };
}

function creationSettings() {
  const zoneId = process.env.GAIA_CH_ZONE_ID;
  const zone = process.env.GAIA_CH_ZONE;
  const network = process.env.GAIA_CH_NETWORK_ID;
  const securityGroup = process.env.GAIA_CH_SECURITY_GROUP_ID;
  const bootImage = process.env.GAIA_CH_UBUNTU_IMAGE_ID;
  const flavor = process.env.GAIA_CH_FLAVOR_ID;
  const image = process.env.GAIA_CH_TENANT_IMAGE;
  if (![network, bootImage, securityGroup, zoneId].every((value) => uuid.test(value || ''))) {
    throw new Error('Configurer GAIA_CH_NETWORK_ID, GAIA_CH_SECURITY_GROUP_ID, GAIA_CH_UBUNTU_IMAGE_ID et GAIA_CH_ZONE_ID (UUID).');
  }
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(flavor || '')) throw new Error('GAIA_CH_FLAVOR_ID requis.');
  if (!dnsName.test(zone || '') || zone.length > 189) throw new Error('GAIA_CH_ZONE doit être un nom DNS public (sans point final).');
  if (!tenantImage.test(image || '')) throw new Error('GAIA_CH_TENANT_IMAGE doit être une référence d’image OCI par digest sha256.');
  return { zone, zoneId, network, securityGroup, bootImage, flavor, image };
}

function openstack({ region, project }) {
  const runCli = (...args) => command('openstack', ['--os-auth-url', identity, '--os-region-name', region,
    '--os-project-id', project, ...args], { privateOutput: true, timeout: 45_000 }).catch((error) => {
    throw new Error(`OpenStack ${args.slice(0, args[0] === 'floating' ? 3 : 2).join(' ')} : ${error.message}`);
  });
  return { runCli, json: async (...args) => JSON.parse(await runCli(...args, '-f', 'json')) };
}

function single(items, kind) {
  if (items.length > 1) throw new Error(`Ressources OpenStack en double (${kind}) ; intervention manuelle requise.`);
  return items[0];
}

async function serverId(os, s) {
  const list = await os.json('server', 'list', '--name', `^${s.resource}$`, '-c', 'ID', '-c', 'Name');
  return single(list.filter((server) => server.Name === s.resource), 'instance')?.ID;
}

async function floatingIp(os, s) {
  const list = await os.json('floating', 'ip', 'list', '--network', floatingNetwork, '--long', '-c', 'ID', '-c', 'Description');
  const id = single(list.filter((item) => item.Description === s.resource), 'IP flottante')?.ID;
  if (!id) return null;
  return os.json('floating', 'ip', 'show', id);
}

function records(os, state) {
  return os.json('recordset', 'list', state.zoneId, '--long', '--name', `${new URL(state.origin).hostname}.`);
}

function checkExistingRecord(rows, state) {
  const row = single(rows, 'DNS');
  if (row && (row.description !== state.resource || row.type !== 'A')) {
    throw new Error('Enregistrement DNS existant hors de cet état ; aucune modification effectuée sur ce nom.');
  }
  return row;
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
    requireSpend();
    const config = settings();
    const os = openstack(config);
    const file = stateFile(root, slug);
    let state = readState(file);
    if (!state) {
      const creation = creationSettings();
      const zone = await os.json('zone', 'show', creation.zoneId);
      const network = await os.json('network', 'show', creation.network);
      const group = await os.json('security', 'group', 'show', creation.securityGroup);
      if (zone.name !== `${creation.zone}.` || zone.project_id !== config.project || zone.status !== 'ACTIVE'
        || network.project_id !== config.project || group.project_id !== config.project) {
        throw new Error('La zone DNS active, le réseau privé et le groupe de sécurité doivent appartenir au projet Infomaniak configuré.');
      }
      state = { ...creation, ...config, origin: `https://${slug}.${creation.zone}`,
        resource: `gaia-${secret(12)}`, ...credentials() };
      checkExistingRecord(await records(os, state), state);
      saveState(file, state);
    }
    verifyScope(state, config);
    if (state.deleting) throw new Error('Suppression déjà entamée : relancer reset avant de reprovisionner.');
    const record = checkExistingRecord(await records(os, state), state);
    let server = await serverId(os, state);
    if (!server) {
      if (state.server) throw new Error(`Instance ${state.server} introuvable ; ne pas recréer un espace en perdant ses données.`);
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
    let fip = await floatingIp(os, state);
    if (!fip) {
      if (state.fip) throw new Error(`IP flottante ${state.fip} introuvable ; intervention manuelle requise.`);
      fip = await os.json('floating', 'ip', 'create', '--description', state.resource, '--port', port, floatingNetwork);
    }
    if (!uuid.test(fip.id || '') || fip.port_id !== port || !isIPv4(fip.floating_ip_address)) {
      throw new Error('IP flottante Neutron invalide ou rattachée à un autre port.');
    }
    state.fip = fip.id;
    saveState(file, state);
    const host = new URL(state.origin).hostname;
    const ip = fip.floating_ip_address;
    if (record && record.records !== ip) throw new Error('Le DNS enregistré ne correspond pas à l’IP flottante allouée.');
    if (!record) {
      await os.json('recordset', 'create', '--type', 'A', '--record', ip, '--ttl', '60',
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
    const row = single((await records(os, state))
      .filter((item) => item.description === state.resource && item.type === 'A'), 'DNS');
    state.deleting = true;
    saveState(file, state);
    if (row && row.action !== 'DELETE') await os.runCli('recordset', 'delete', state.zoneId, row.id);
    const server = await serverId(os, state);
    if (server) await os.runCli('server', 'delete', '--wait', server);
    const fip = await floatingIp(os, state);
    if (fip) await os.runCli('floating', 'ip', 'delete', fip.id);
    rmSync(userDataFile(root, slug), { force: true });
    rmSync(file);
  },
}, { perSlug: true });
