import { resolve4 } from 'node:dns/promises';
import { rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { command, saveState, secret, template, tenantEnv, writePrivate } from './provision-common.mjs';

export const identity = 'https://api.pub1.infomaniak.cloud/identity/v3';
export const floatingNetwork = 'ext-floating1';
export const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const label = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';
export const dnsName = new RegExp(`^(?:${label}\\.)+${label}$`);
export const tenantImage = /^[a-z0-9][a-z0-9._:/-]*@sha256:[a-f0-9]{64}$/;
export const resourceName = /^gaia-[a-f0-9]{24}$/;
export const recordTtl = 60;
export const maxTimerSeconds = Math.floor(2_147_483_647 / 1000);

const threeWordApis = new Set(['floating', 'security', 'ec2', 'console']);

export const defaultStateDir = () => process.env.GAIA_CH_STATE_DIR || join(homedir(), '.local', 'state', 'gaia-ch');
export const stateFile = (root, slug) => join(root, `${slug}.json`);
export const userDataFile = (root, slug) => join(root, `${slug}.cloud-init.yaml`);

export function settings() {
  const region = process.env.GAIA_CH_REGION || 'dc3-a';
  if (!['dc3-a', 'dc4-a'].includes(region)) throw new Error('Région Infomaniak suisse attendue : dc3-a ou dc4-a.');
  const project = process.env.GAIA_CH_PROJECT_ID;
  if (!/^[a-f0-9]{32}$/i.test(project || '')) throw new Error('GAIA_CH_PROJECT_ID doit être l’identifiant du projet Infomaniak.');
  return { region, project };
}

export function provisionZone() {
  const zone = process.env.GAIA_CH_ZONE;
  if (!dnsName.test(zone || '') || zone.length > 189) throw new Error('GAIA_CH_ZONE doit être un nom DNS public (sans point final).');
  if (zone !== process.env.GAIA_TENANT_ORIGIN_SUFFIX) {
    throw new Error('GAIA_CH_ZONE et GAIA_TENANT_ORIGIN_SUFFIX doivent désigner la même zone DNS.');
  }
  return zone;
}

export function creationSettings(zone) {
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

export function openstack({ region, project }) {
  const env = { ...process.env };
  delete env.ALL_PROJECTS;
  const runCli = (...args) => command('openstack', ['--os-auth-url', identity, '--os-region-name', region,
    '--os-project-id', project, ...args], { env, privateOutput: true, timeout: 45_000 }).catch((error) => {
    const prefixLen = threeWordApis.has(args[0]) ? 3 : 2;
    throw new Error(`OpenStack ${args.slice(0, prefixLen).join(' ')} : ${error.message}`);
  });
  return { runCli, json: async (...args) => JSON.parse(await runCli(...args, '-f', 'json')) };
}

export function single(items, kind) {
  if (items.length > 1) throw new Error(`Ressources OpenStack en double (${kind}) ; intervention manuelle requise.`);
  return items[0];
}

export function checkList(rows, valid, kind) {
  if (!Array.isArray(rows) || rows.some((row) => !row || !valid(row))) {
    throw new Error(`Inventaire OpenStack invalide (${kind}) ; intervention manuelle requise.`);
  }
  return rows;
}

export async function servers(os, ...filters) {
  return checkList(await os.json('server', 'list', '--no-name-lookup', ...filters, '-c', 'ID', '-c', 'Name'),
    (row) => uuid.test(row.ID) && typeof row.Name === 'string', 'instances');
}

export async function recoverServerId(os, state, slug) {
  if (!resourceName.test(state.resource)) throw new Error('Nom de l’instance absent ou invalide dans l’état.');
  const row = single((await servers(os, '--name', `^${state.resource}$`))
    .filter((server) => server.Name === state.resource), 'instance');
  if (!row) return undefined;
  const { properties } = await os.json('server', 'show', row.ID, '-c', 'properties');
  if (properties?.gaia_slug !== slug) throw new Error('L’instance retrouvée ne porte pas le slug de cet espace.');
  return row.ID;
}

export async function floatingIpRows(os) {
  return checkList(await os.json('floating', 'ip', 'list', '--network', floatingNetwork, '--long', '-c', 'ID', '-c', 'Description'),
    (row) => uuid.test(row.ID), 'IP flottantes');
}

export async function floatingIpId(os, state) {
  if (!state.fip && !resourceName.test(state.resource)) throw new Error('Nom de l’IP flottante absent ou invalide dans l’état.');
  return single((await floatingIpRows(os)).filter((row) => state.fip
    ? row.ID.toLowerCase() === state.fip.toLowerCase()
    : row.Description === state.resource), 'IP flottante')?.ID;
}

export function savedId(id, kind) {
  if (id !== undefined && !uuid.test(id)) throw new Error(`Identifiant ${kind} invalide dans l’état.`);
  return id;
}

export async function ownedRecord(os, state) {
  const host = `${new URL(state.origin).hostname}.`;
  const rows = checkList(await os.json('recordset', 'list', state.zoneId, '--long', '--name', host),
    (row) => uuid.test(row.id) && row.name === host && typeof row.action === 'string' && typeof row.status === 'string', 'DNS');
  const row = single(rows, 'DNS');
  if (row && (row.description !== state.resource || row.type !== 'A')) {
    throw new Error('Enregistrement DNS existant hors de cet état ; aucune modification effectuée sur ce nom.');
  }
  return row;
}

export function checkTtl(ttl) {
  if (!Number.isInteger(ttl) || ttl < 0 || ttl > maxTimerSeconds) {
    throw new Error('TTL DNS absent, invalide ou trop long ; intervention manuelle requise.');
  }
  return ttl;
}

export async function dnsZone(os, state) {
  const zone = await os.json('zone', 'show', state.zoneId);
  if (zone.name !== `${state.zone}.` || zone.project_id !== state.project ||
    !['ACTIVE', 'PENDING'].includes(zone.status) || !['NONE', 'UPDATE'].includes(zone.action)) {
    throw new Error('État de la zone DNS inattendu ; vérifier la propagation dans Designate.');
  }
  return zone;
}

export async function removeDns(os, file, state) {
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

export function verifyScope(state, config) {
  if (state.region !== config.region || state.project !== config.project) {
    throw new Error('Le projet ou la région OpenStack ne correspond pas à l’état de cet espace.');
  }
}

export function requireSpend() {
  if (process.env.GAIA_CH_ALLOW_SPEND !== 'yes') {
    throw new Error('Allocation cloud bloquée : un opérateur doit autoriser la dépense (GAIA_CH_ALLOW_SPEND=yes).');
  }
}

export async function waitForDns(os, state, host, ip) {
  const deadline = Date.now() + 120_000;
  let propagated = false;
  do {
    if (!propagated) {
      const zone = await dnsZone(os, state);
      propagated = zone.status === 'ACTIVE' && zone.action === 'NONE';
    }
    if (propagated) {
      const addresses = await resolve4(host).catch(() => []);
      if (addresses.length === 1 && addresses[0] === ip) return;
    }
    await sleep(3000);
  } while (Date.now() < deadline);
  throw new Error(`Attente DNS dépassée : ${host} doit pointer sur ${ip}.`);
}

export async function deleteServer(os, serverId) {
  const exists = async () => (await servers(os)).some((row) => row.ID.toLowerCase() === serverId.toLowerCase());
  if (!(await exists())) return;
  await os.runCli('server', 'delete', '--wait', serverId);
  for (let attempt = 0; attempt < 15; attempt += 1) {
    if (!(await exists())) return;
    await sleep(2000);
  }
  throw new Error(`Suppression de l’instance ${serverId} non confirmée.`);
}

export async function waitForServerActiveAndPort(os, serverId, networkId, timeoutMs = 180_000) {
  const deadline = Date.now() + timeoutMs;
  let port;
  do {
    const details = await os.json('server', 'show', serverId, '-c', 'status');
    if (details.status === 'ERROR') throw new Error(`Instance OpenStack ${serverId} en erreur.`);
    if (details.status === 'ACTIVE') {
      port = single(await os.json('port', 'list', '--server', serverId, '--network', networkId, '-c', 'ID'), 'port')?.ID;
    }
    if (!port) await sleep(3000);
  } while (!port && Date.now() < deadline);
  if (!port) throw new Error(`Instance ${serverId} non active ou sans port Neutron.`);
  return port;
}

export async function createNovaServer(os, { userDataPath, userDataContent, name, slug, state }) {
  writePrivate(userDataPath, userDataContent);
  try {
    const created = await os.json('server', 'create', '--image', state.bootImage, '--flavor', state.flavor,
      '--network', state.network, '--security-group', state.securityGroup, '--user-data', userDataPath,
      '--property', `gaia_slug=${slug}`, name);
    const server = created.id;
    if (!uuid.test(server || '')) throw new Error('OpenStack n’a pas renvoyé l’identifiant de l’instance.');
    return server;
  } finally {
    rmSync(userDataPath, { force: true });
  }
}

export async function ageKeypair() {
  const output = await command('age-keygen', [], { privateOutput: true });
  const backupAgeRecipient = /^#\s*public key:\s*(age1[0-9a-z]+)\s*$/m.exec(output)?.[1];
  const backupAgeIdentity = /^(AGE-SECRET-KEY-1[0-9A-Z]+)\s*$/m.exec(output)?.[1];
  if (!backupAgeRecipient || !backupAgeIdentity) {
    throw new Error('age-keygen n’a pas produit de paire de clés valide.');
  }
  return { backupAgeIdentity, backupAgeRecipient };
}

export async function ensureBackupIdentity(state) {
  if (!state.backupSecret) state.backupSecret = secret(32);
  if (!state.backupAgeIdentity || !state.backupAgeRecipient) {
    const pair = await ageKeypair();
    state.backupAgeIdentity = pair.backupAgeIdentity;
    state.backupAgeRecipient = pair.backupAgeRecipient;
  }
  if (!state.backupBucket && state.resource) {
    state.backupBucket = `gaia-backup-${state.resource}`;
  }
  return state;
}

const cloudPorts = `services:
  gateway:
    ports:
      - "80:80"
      - "443:443"
    volumes:
      - /run/gaia-backup:/run/gaia-backup
`;

const siteCaddy = `tls {
\tissuer acme
}

@gaia_backup {
\tpath /_gaia/backup
}
handle @gaia_backup {
\treverse_proxy unix//run/gaia-backup/agent.sock
}
`;

const backupAgentUnit = `[Unit]
Description=Gaia Tenant Backup Agent
After=docker.service
Requires=docker.service

[Service]
Type=simple
ExecStartPre=/bin/mkdir -p /run/gaia-backup
ExecStartPre=/bin/chmod 0700 /run/gaia-backup
ExecStart=/usr/bin/python3 /opt/gaia/backup-agent.py
EnvironmentFile=/opt/gaia/backup-agent.env
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
`;

function backupAgentEnv(state) {
  return [
    `GAIA_BACKUP_SECRET=${state.backupSecret}`,
    `GAIA_BACKUP_AGE_RECIPIENT=${state.backupAgeRecipient}`,
    'GAIA_BACKUP_SOCKET=/run/gaia-backup/agent.sock',
    '',
  ].join('\n');
}

const shellQuote = (value) => `'${String(value).replace(/'/g, "'\\''")}'`;

function restoreEnv(restore) {
  return [
    `GAIA_RESTORE_URL=${shellQuote(restore.url)}`,
    `GAIA_RESTORE_CIPHER_SHA256=${shellQuote(restore.cipherSha256)}`,
    `GAIA_RESTORE_PLAIN_SHA256=${shellQuote(restore.plainSha256)}`,
    `GAIA_RESTORE_AGE_KEY=${shellQuote(restore.ageIdentity)}`,
    '',
  ].join('\n');
}

const composeArgs = [
  'docker',
  'compose',
  '--project-name',
  'gaia',
  '--project-directory',
  '/opt/gaia',
  '--env-file',
  '/opt/gaia/.env',
  '-f',
  '/opt/gaia/compose.yaml',
  '-f',
  '/opt/gaia/public.yaml',
];
const composeBase = composeArgs.join(' ');

const restoreScript = `#!/usr/bin/env bash
set -euo pipefail
umask 077

work=$(mktemp -d)
cleanup() {
  rm -f /opt/gaia/restore.env
  rm -rf -- "$work"
}
trap cleanup EXIT

set -a
# shellcheck disable=SC1091
source /opt/gaia/restore.env
# shellcheck disable=SC1091
source /opt/gaia/.env
set +a

curl -fsSL -o "$work/dump.pgdump.age" "$GAIA_RESTORE_URL"
actual_cipher=$(sha256sum "$work/dump.pgdump.age" | awk '{print $1}')
if [[ "$actual_cipher" != "$GAIA_RESTORE_CIPHER_SHA256" ]]; then
  echo "Restore cipher checksum mismatch" >&2
  exit 1
fi

printf '%s\\n' "$GAIA_RESTORE_AGE_KEY" > "$work/key.txt"
chmod 0600 "$work/key.txt"
age -d -i "$work/key.txt" -o "$work/dump.pgdump" "$work/dump.pgdump.age"
rm -f /opt/gaia/restore.env "$work/key.txt"

actual_plain=$(sha256sum "$work/dump.pgdump" | awk '{print $1}')
if [[ "$actual_plain" != "$GAIA_RESTORE_PLAIN_SHA256" ]]; then
  echo "Restore plaintext checksum mismatch" >&2
  exit 1
fi

compose() {
  ${composeBase} "$@"
}

ready=0
for _ in $(seq 1 60); do
  if compose exec -T postgres pg_isready -U gaia -d gaia >/dev/null 2>&1; then
    ready=1
    break
  fi
  sleep 2
done
if [[ $ready -ne 1 ]]; then
  echo "PostgreSQL did not become ready" >&2
  exit 1
fi

compose exec -T -e PGPASSWORD="$POSTGRES_PASSWORD" postgres psql -XAtq -v ON_ERROR_STOP=1 -U gaia -d gaia \\
  -c "DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS gaia_chat CASCADE; DROP SCHEMA IF EXISTS gaia_journal CASCADE;"
compose exec -T -e PGPASSWORD="$POSTGRES_PASSWORD" postgres \\
  pg_restore --exit-on-error --no-owner --no-privileges -U gaia -d gaia < "$work/dump.pgdump"
`;

const restoreBootstrapCommand = `set -euo pipefail
trap 'echo GAIA_RESTORE_FAILED; echo GAIA_RESTORE_FAILED > /dev/console 2>/dev/null || true' ERR
mkdir -p /run/gaia-backup && chmod 0700 /run/gaia-backup
systemctl enable --now docker
${composeBase} up -d postgres
/opt/gaia/restore.sh
${composeBase} up -d backend web
ready=0
for i in $(seq 1 90); do
  if ${composeBase} exec -T backend node -e "fetch('http://127.0.0.1:4000/api/branding').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"; then
    ready=1
    break
  fi
  sleep 2
done
if [ "$ready" -ne 1 ]; then
  echo GAIA_RESTORE_FAILED; echo GAIA_RESTORE_FAILED > /dev/console 2>/dev/null || true
  exit 1
fi
${composeBase} up -d gateway
systemctl daemon-reload
systemctl enable --now gaia-backup-agent.service
echo GAIA_RESTORE_READY; echo GAIA_RESTORE_READY > /dev/console 2>/dev/null || true`;

export function cloudConfig(state, { restore } = {}) {
  const entries = [
    { path: '/opt/gaia/compose.yaml', permissions: '0600', content: template('tenant.compose.yaml') },
    { path: '/opt/gaia/public.yaml', permissions: '0600', content: cloudPorts },
    { path: '/opt/gaia/Caddyfile', permissions: '0600', content: template('Caddyfile') },
    { path: '/opt/gaia/tls/site.caddy', permissions: '0600', content: siteCaddy },
    { path: '/opt/gaia/.env', permissions: '0600', content: tenantEnv(state) },
    { path: '/opt/gaia/export-tenant-backup.sh', permissions: '0700', content: template('export-tenant-backup.sh') },
    { path: '/opt/gaia/backup-agent.py', permissions: '0700', content: template('backup-agent.py') },
    { path: '/opt/gaia/backup-agent.env', permissions: '0600', content: backupAgentEnv(state) },
    { path: '/etc/systemd/system/gaia-backup-agent.service', permissions: '0644', content: backupAgentUnit },
    { path: '/etc/tmpfiles.d/gaia-backup.conf', permissions: '0644', content: 'd /run/gaia-backup 0700 root root -\n' },
  ];
  if (restore) {
    entries.push(
      { path: '/opt/gaia/restore.env', permissions: '0600', content: restoreEnv(restore) },
      { path: '/opt/gaia/restore.sh', permissions: '0700', content: restoreScript },
    );
  }
  const writeFiles = entries.map(({ path, permissions, content }) =>
    `  - path: ${path}\n    permissions: '${permissions}'\n    encoding: b64\n    content: ${Buffer.from(content).toString('base64')}`,
  ).join('\n');

  const runcmd = restore
    ? `  - [ bash, -c, ${JSON.stringify(restoreBootstrapCommand)} ]`
    : `  - [ sh, -c, "mkdir -p /run/gaia-backup && chmod 0700 /run/gaia-backup" ]
  - [ systemctl, enable, --now, docker ]
  - [ ${composeArgs.join(', ')}, up, --detach ]
  - [ systemctl, daemon-reload ]
  - [ systemctl, enable, --now, gaia-backup-agent.service ]`;

  // Ubuntu 26.04 LTS cloud image; do not pass cloud, S3, or registry credentials to the VM.
  return `#cloud-config
ssh_pwauth: false
disable_root: true
package_update: true
packages:
  - docker.io
  - docker-compose-v2
  - age
  - curl
write_files:
${writeFiles}
runcmd:
${runcmd}
`;
}
