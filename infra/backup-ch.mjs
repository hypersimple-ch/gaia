#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  ageKeypair, cloudConfig, createNovaServer, defaultStateDir, deleteServer, openstack,
  requireSpend, settings, stateFile, userDataFile, verifyScope, waitForServerActiveAndPort,
} from './ch-common.mjs';
import {
  checkSlug, command, ensureStateDir, isSlug, readState, saveState, secret, waitForTenant,
  withTenantLock,
} from './provision-common.mjs';
import { createS3Client, s3EndpointForRegion, validateRetentionDays } from './s3-ch.mjs';

const RPO_MAX_SECONDS = 86_400;

function sha256Hex(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

function loadReadyState(root, slug, config) {
  const file = stateFile(root, slug);
  const state = readState(file);
  if (!state || state.ready !== true) {
    throw new Error(`Aucun espace prêt pour le slug « ${slug} ».`);
  }
  if (state.deleting) {
    throw new Error(`Suppression en cours pour le slug « ${slug} ».`);
  }
  verifyScope(state, config);
  if (!state.backupSecret || !state.backupAgeIdentity || !state.backupBucket || !state.origin || !state.resource) {
    throw new Error(`Métadonnées de sauvegarde absentes dans l’état de « ${slug} ».`);
  }
  return { file, state };
}

function pickEc2Credential(rows, projectId) {
  if (!Array.isArray(rows) || rows.length === 0) return null;
  const extract = (row) => ({
    access: row?.access ?? row?.Access,
    secretKey: row?.secret ?? row?.Secret,
    tenantId: row?.tenant_id ?? row?.project_id ?? row?.['Project ID'] ?? row?.['Tenant ID'],
  });
  const matching = rows.map(extract).find((row) => row.access && row.secretKey && row.tenantId === projectId);
  if (matching) return matching;
  return rows.map(extract).find((row) => row.access && row.secretKey && !row.tenantId) ?? null;
}

export async function s3ClientForState(os, state, { allowCreateCredentials = false } = {}) {
  const envAccess = process.env.GAIA_CH_S3_ACCESS_KEY;
  const envSecret = process.env.GAIA_CH_S3_SECRET_KEY;
  let accessKey;
  let secretKey;
  if (envAccess || envSecret) {
    if (!envAccess || !envSecret) {
      throw new Error('GAIA_CH_S3_ACCESS_KEY et GAIA_CH_S3_SECRET_KEY doivent être définis ensemble.');
    }
    accessKey = envAccess;
    secretKey = envSecret;
  } else {
    const listed = await os.json('ec2', 'credentials', 'list');
    let cred = pickEc2Credential(listed, state.project);
    if (!cred) {
      if (!allowCreateCredentials) {
        throw new Error('Aucun identifiant S3 EC2 trouvé pour ce projet OpenStack.');
      }
      const created = await os.json('ec2', 'credentials', 'create');
      cred = {
        access: created?.access ?? created?.Access,
        secretKey: created?.secret ?? created?.Secret,
      };
    }
    if (!cred?.access || !cred?.secretKey) {
      throw new Error('Identifiants S3 EC2 OpenStack invalides.');
    }
    accessKey = cred.access;
    secretKey = cred.secretKey;
  }
  const endpoint = process.env.GAIA_CH_S3_ENDPOINT || s3EndpointForRegion(state.region);
  return createS3Client({ endpoint, region: state.region, accessKey, secretKey });
}

function requestBackupFromAgent(origin, backupSecret) {
  const target = new URL('/_gaia/backup', origin);
  const transport = target.protocol === 'https:' ? httpsRequest : httpRequest;
  return new Promise((resolvePromise, reject) => {
    const req = transport(target, {
      method: 'POST',
      headers: { Authorization: `Bearer ${backupSecret}` },
      rejectUnauthorized: true,
      timeout: 300_000,
    }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolvePromise({
        status: res.statusCode ?? 0,
        headers: res.headers,
        body: Buffer.concat(chunks),
      }));
    });
    req.on('timeout', () => req.destroy(new Error('Délai d’attente dépassé lors de la requête vers l’agent de sauvegarde.')));
    req.on('error', reject);
    req.end();
  });
}

async function withPrivateTempDirAsync(action) {
  const work = mkdtempSync(join(tmpdir(), 'gaia-ch-backup-'));
  chmodSync(work, 0o700);
  try {
    return await action(work);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

async function validatePgDumpList(dumpFile) {
  const toc = await command('pg_restore', ['--list', dumpFile]);
  if (/gaia_journal|gaia_admin_event/i.test(toc)) {
    throw new Error('Validation refusée : le dump contient gaia_journal ou gaia_admin_event.');
  }
  if (/\bTABLE DATA public session\b/.test(toc)) {
    throw new Error('Validation refusée : le dump contient TABLE DATA public session.');
  }
  if (!/\bTABLE(?: DATA)? public \S+/.test(toc)) {
    throw new Error('Validation refusée : le dump ne contient aucune table du schéma public.');
  }
}

async function decryptAndVerifyDump({
  cipherBuffer,
  ageIdentity,
  expectedCipherSha256,
  expectedPlainSha256,
  expectedPlainBytes,
}, onVerified) {
  const actualCipherSha256 = sha256Hex(cipherBuffer);
  if (actualCipherSha256 !== expectedCipherSha256) {
    throw new Error('Contrôle d’intégrité chiffré (SHA-256) échoué.');
  }
  return withPrivateTempDirAsync(async (work) => {
    const keyFile = join(work, 'identity.txt');
    const cipherFile = join(work, 'dump.pgdump.age');
    const plainFile = join(work, 'dump.pgdump');
    writeFileSync(keyFile, `${ageIdentity}\n`, { mode: 0o600 });
    writeFileSync(cipherFile, cipherBuffer, { mode: 0o600 });
    await command('age', ['-d', '-i', keyFile, '-o', plainFile, cipherFile], { privateOutput: true });
    const plainBuffer = readFileSync(plainFile);
    const plainSha256 = sha256Hex(plainBuffer);
    const plainBytes = plainBuffer.length;
    if (plainSha256 !== expectedPlainSha256) {
      throw new Error('Contrôle d’intégrité déchiffré (SHA-256) échoué.');
    }
    if (expectedPlainBytes !== undefined && plainBytes !== expectedPlainBytes) {
      throw new Error('Taille du dump déchiffré incohérente.');
    }
    await validatePgDumpList(plainFile);
    return onVerified ? onVerified({ work, plainFile, plainBuffer, plainSha256, plainBytes, cipherSha256: actualCipherSha256 }) : undefined;
  });
}

function normalizeTimestampId(isoTimestamp) {
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Horodatage de sauvegarde invalide : ${String(isoTimestamp)}`);
  }
  const createdAt = date.toISOString();
  const timestampId = createdAt.replace(/[:.]/g, '-');
  return { createdAt, timestampId };
}

function computeRpo(createdAt) {
  const parsed = Date.parse(createdAt);
  if (Number.isNaN(parsed)) throw new Error(`Horodatage de sauvegarde invalide : ${String(createdAt)}`);
  const ageSeconds = Math.max(0, Math.floor((Date.now() - parsed) / 1000));
  return { ageSeconds, withinRpo24h: ageSeconds <= RPO_MAX_SECONDS };
}

function resolveBackupPairKeys(backupKey) {
  if (backupKey.endsWith('.meta.json')) {
    return { metaKey: backupKey, dataKey: `${backupKey.slice(0, -'.meta.json'.length)}.pgdump.age` };
  }
  if (backupKey.endsWith('.pgdump.age')) {
    return { metaKey: `${backupKey.slice(0, -'.pgdump.age'.length)}.meta.json`, dataKey: backupKey };
  }
  const base = backupKey.startsWith('backups/') ? backupKey : `backups/${backupKey}`;
  return { metaKey: `${base}.meta.json`, dataKey: `${base}.pgdump.age` };
}

async function listBackupEntries(s3, bucket) {
  const objects = await s3.listObjects(bucket, 'backups/');
  const metaObjects = objects.filter((obj) => obj.key.endsWith('.meta.json'));
  const entries = [];
  for (const obj of metaObjects) {
    const raw = await s3.getObject(bucket, obj.key);
    const meta = JSON.parse(raw.toString('utf8'));
    const { ageSeconds, withinRpo24h } = computeRpo(meta.createdAt);
    entries.push({
      key: `${obj.key.slice(0, -'.meta.json'.length)}.pgdump.age`,
      metaKey: obj.key,
      ...meta,
      ageSeconds,
      withinRpo24h,
    });
  }
  entries.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  return entries;
}

async function verifyTenantBackup(s3, slug, state, backupKey, onVerified) {
  let targetMetaKey;
  let targetDataKey;
  if (backupKey) {
    ({ metaKey: targetMetaKey, dataKey: targetDataKey } = resolveBackupPairKeys(backupKey));
  } else {
    const entries = await listBackupEntries(s3, state.backupBucket);
    if (entries.length === 0) {
      throw new Error(`Aucune sauvegarde disponible dans ${state.backupBucket}.`);
    }
    targetMetaKey = entries[0].metaKey;
    targetDataKey = entries[0].key;
  }

  const meta = JSON.parse((await s3.getObject(state.backupBucket, targetMetaKey)).toString('utf8'));
  if (meta.slug !== slug || meta.resource !== state.resource || meta.region !== state.region) {
    throw new Error('Métadonnées de sauvegarde incompatibles avec cet espace.');
  }
  const cipherBuffer = await s3.getObject(state.backupBucket, targetDataKey);
  if (meta.cipherBytes !== undefined && cipherBuffer.length !== meta.cipherBytes) {
    throw new Error('Taille de l’archive chiffrée incohérente.');
  }
  const { ageSeconds, withinRpo24h } = computeRpo(meta.createdAt);
  if (!withinRpo24h) {
    throw new Error(`Sauvegarde trop ancienne (${ageSeconds}s > ${RPO_MAX_SECONDS}s, RPO 24h dépassé).`);
  }

  const verifiedExtra = await decryptAndVerifyDump({
    cipherBuffer,
    ageIdentity: state.backupAgeIdentity,
    expectedCipherSha256: meta.cipherSha256,
    expectedPlainSha256: meta.plainSha256,
    expectedPlainBytes: meta.dumpBytes,
  }, onVerified);

  return {
    meta,
    backupKey: targetDataKey,
    metaKey: targetMetaKey,
    ageSeconds,
    withinRpo24h,
    verifiedExtra,
  };
}

async function backupTenant(root, slug) {
  const config = settings();
  const { state } = loadReadyState(root, slug, config);
  const retentionDays = validateRetentionDays(process.env.GAIA_CH_BACKUP_RETENTION_DAYS);
  const os = openstack(config);
  const s3 = await s3ClientForState(os, state, { allowCreateCredentials: true });
  await s3.ensureBucket(state.backupBucket, retentionDays);

  const response = await requestBackupFromAgent(state.origin, state.backupSecret);
  if (response.status !== 200) {
    throw new Error(`L’agent de sauvegarde a répondu ${response.status}.`);
  }

  const headerTimestamp = response.headers['x-gaia-backup-timestamp'];
  const expectedPlainSha256 = response.headers['x-gaia-backup-plain-sha256'];
  const expectedCipherSha256 = response.headers['x-gaia-backup-cipher-sha256'];
  const expectedPlainBytes = Number(response.headers['x-gaia-backup-plain-bytes']);
  const headerSchemas = String(response.headers['x-gaia-backup-schemas'] || '');
  const headerExcluded = String(response.headers['x-gaia-backup-excluded'] || '');
  if (!headerTimestamp || !expectedPlainSha256 || !expectedCipherSha256 || !Number.isInteger(expectedPlainBytes)) {
    throw new Error('En-têtes de sauvegarde manquants ou invalides dans la réponse de l’agent.');
  }

  const { createdAt, timestampId } = normalizeTimestampId(headerTimestamp);
  const dataKey = `backups/${timestampId}.pgdump.age`;
  const metaKey = `backups/${timestampId}.meta.json`;

  const verified = await decryptAndVerifyDump({
    cipherBuffer: response.body,
    ageIdentity: state.backupAgeIdentity,
    expectedCipherSha256,
    expectedPlainSha256,
    expectedPlainBytes,
  }, ({ plainSha256, plainBytes, cipherSha256 }) => ({
    plainSha256,
    plainBytes,
    cipherSha256,
  }));

  const metadata = {
    version: 1,
    slug,
    resource: state.resource,
    origin: state.origin,
    region: state.region,
    createdAt,
    schemas: headerSchemas.split(',').map((s) => s.trim()).filter(Boolean),
    excluded: headerExcluded.split(',').map((s) => s.trim()).filter(Boolean),
    dumpBytes: verified.plainBytes,
    cipherBytes: response.body.length,
    plainSha256: verified.plainSha256,
    cipherSha256: verified.cipherSha256,
    retentionDays,
    encryption: 'age-v1',
    format: 'pg_dump-custom',
  };

  await s3.putObject(state.backupBucket, dataKey, response.body, {
    contentType: 'application/octet-stream',
    metadata: {
      slug,
      'plain-sha256': verified.plainSha256,
      'cipher-sha256': verified.cipherSha256,
    },
  });
  await s3.putObject(state.backupBucket, metaKey, Buffer.from(JSON.stringify(metadata, null, 2) + '\n'), {
    contentType: 'application/json',
  });

  return {
    slug,
    region: state.region,
    bucket: state.backupBucket,
    key: dataKey,
    metaKey,
    createdAt,
    retentionDays,
    dumpBytes: verified.plainBytes,
    cipherBytes: response.body.length,
    plainSha256: verified.plainSha256,
    cipherSha256: verified.cipherSha256,
  };
}

async function waitForRestoreBootstrap(os, serverId, timeoutMs = 600_000) {
  const deadline = Date.now() + timeoutMs;
  do {
    const details = await os.json('server', 'show', serverId, '-c', 'status');
    if (details.status === 'ERROR') {
      throw new Error(`Instance de restauration ${serverId} passée en erreur Nova.`);
    }
    const log = await os.runCli('console', 'log', 'show', serverId);
    if (log.includes('GAIA_RESTORE_FAILED')) {
      throw new Error(`Échec signalé par la restauration cloud-init (GAIA_RESTORE_FAILED) sur ${serverId}.`);
    }
    if (log.includes('GAIA_RESTORE_READY')) {
      return;
    }
    await sleep(5000);
  } while (Date.now() < deadline);
  throw new Error(`Délai dépassé en attente de GAIA_RESTORE_READY sur ${serverId}.`);
}

async function restoreTenant(root, slug, backupKey) {
  requireSpend();
  const config = settings();
  const { file, state } = loadReadyState(root, slug, config);
  const os = openstack(config);
  const s3 = await s3ClientForState(os, state);

  const { backupAgeIdentity: restoreIdentity, backupAgeRecipient: restoreRecipient } = await ageKeypair();
  const { meta, backupKey: resolvedBackupKey, ageSeconds, withinRpo24h, verifiedExtra } = await verifyTenantBackup(
    s3,
    slug,
    state,
    backupKey,
    async ({ work, plainFile }) => {
      const stagedPath = join(work, 'staged.pgdump.age');
      await command('age', ['-r', restoreRecipient, '-o', stagedPath, plainFile], { privateOutput: true });
      const stagedBuffer = readFileSync(stagedPath);
      return {
        stagedBuffer,
        stagedCipherSha256: sha256Hex(stagedBuffer),
      };
    },
  );

  const stagingKey = `restore/${secret(16)}.pgdump.age`;
  await s3.putObject(state.backupBucket, stagingKey, verifiedExtra.stagedBuffer, {
    contentType: 'application/octet-stream',
  });
  const presignedUrl = s3.presignGetUrl(state.backupBucket, stagingKey, 1800);

  const newBackupSecret = secret(32);
  const replacementName = `${state.resource}-restore-${secret(4)}`;
  const restoreUserData = cloudConfig(
    { ...state, backupSecret: newBackupSecret },
    {
      restore: {
        url: presignedUrl,
        cipherSha256: verifiedExtra.stagedCipherSha256,
        plainSha256: meta.plainSha256,
        ageIdentity: restoreIdentity,
      },
    },
  );

  let newServer;
  try {
    newServer = await createNovaServer(os, {
      userDataPath: userDataFile(root, `${slug}-restore`),
      userDataContent: restoreUserData,
      name: replacementName,
      slug,
      state,
    });
    state.pendingRestoreServer = newServer;
    saveState(file, state);

    const newPort = await waitForServerActiveAndPort(os, newServer, state.network);
    await waitForRestoreBootstrap(os, newServer, 600_000);
    await os.runCli('floating', 'ip', 'set', '--port', newPort, state.fip);

    const previousServer = state.server;
    state.previousServer = previousServer;
    state.server = newServer;
    state.backupSecret = newBackupSecret;
    delete state.pendingRestoreServer;
    saveState(file, state);

    // Stop the old VM before polling HTTPS so Neutron cutover lag cannot let it answer for the new VM.
    if (previousServer && previousServer !== newServer) {
      const prev = await os.json('server', 'show', previousServer, '-c', 'status').catch(() => null);
      if (prev?.status === 'ACTIVE') {
        await os.runCli('server', 'stop', previousServer).catch(() => {});
      }
    }

    await waitForTenant(state.origin, 720_000);
    await s3.deleteObject(state.backupBucket, stagingKey);
    if (previousServer && previousServer !== newServer) {
      await deleteServer(os, previousServer);
    }

    const restoredAt = new Date(Date.now()).toISOString();
    delete state.previousServer;
    state.lastRestoredAt = restoredAt;
    state.lastRestoredFrom = resolvedBackupKey;
    saveState(file, state);

    return {
      slug,
      region: state.region,
      bucket: state.backupBucket,
      backupKey: resolvedBackupKey,
      backupCreatedAt: meta.createdAt,
      restoredAt,
      rpoSeconds: ageSeconds,
      withinRpo24h,
      previousServer,
      server: newServer,
      fip: state.fip,
      origin: state.origin,
    };
  } catch (error) {
    if (newServer && state.server !== newServer) {
      let deleted = false;
      try {
        await deleteServer(os, newServer);
        deleted = true;
      } catch {
        // Keep pendingRestoreServer in state so reset can clean it up later.
      }
      if (deleted && state.pendingRestoreServer === newServer) {
        delete state.pendingRestoreServer;
        saveState(file, state);
      }
    }
    await s3.deleteObject(state.backupBucket, stagingKey).catch(() => {});
    throw error;
  }
}

async function listTenant(root, slug) {
  const config = settings();
  const { state } = loadReadyState(root, slug, config);
  const os = openstack(config);
  const s3 = await s3ClientForState(os, state);
  const backups = await listBackupEntries(s3, state.backupBucket);
  return {
    slug,
    bucket: state.backupBucket,
    region: state.region,
    backups,
  };
}

async function verifyCommand(root, slug, backupKey) {
  const config = settings();
  const { state } = loadReadyState(root, slug, config);
  const os = openstack(config);
  const s3 = await s3ClientForState(os, state);
  const verified = await verifyTenantBackup(s3, slug, state, backupKey);
  return {
    ok: true,
    slug,
    bucket: state.backupBucket,
    region: state.region,
    backupKey: verified.backupKey,
    createdAt: verified.meta.createdAt,
    ageSeconds: verified.ageSeconds,
    withinRpo24h: verified.withinRpo24h,
    plainSha256: verified.meta.plainSha256,
    cipherSha256: verified.meta.cipherSha256,
    dumpBytes: verified.meta.dumpBytes,
    cipherBytes: verified.meta.cipherBytes,
  };
}

async function purgeTenant(root, slug, flag) {
  if (flag !== '--confirm-purge') {
    throw new Error('Suppression des sauvegardes refusée : passer explicitement --confirm-purge.');
  }
  const config = settings();
  const { state } = loadReadyState(root, slug, config);
  const os = openstack(config);
  const s3 = await s3ClientForState(os, state);
  await s3.deleteBucket(state.backupBucket);
  return {
    slug,
    bucket: state.backupBucket,
    purged: true,
  };
}

async function backupAll(root) {
  const entries = readdirSync(root).filter((name) => name.endsWith('.json') && !name.startsWith('.')).sort();
  const results = [];
  let succeeded = 0;
  let failed = 0;
  for (const entry of entries) {
    const slug = entry.slice(0, -'.json'.length);
    if (!isSlug(slug)) continue;
    const state = readState(stateFile(root, slug));
    if (state?.ready !== true || state.deleting) continue;
    try {
      let summary;
      await withTenantLock(root, slug, async () => {
        summary = await backupTenant(root, slug);
      });
      succeeded += 1;
      results.push({ ok: true, ...summary });
    } catch (error) {
      failed += 1;
      results.push({ ok: false, slug, error: error.message });
    }
  }
  return { total: succeeded + failed, succeeded, failed, results };
}

async function main() {
  const root = ensureStateDir(defaultStateDir());
  const args = process.argv.slice(2);
  const [commandName, slugArg, extraArg] = args;

  if (commandName === 'backup-all' && args.length === 1) {
    const summary = await backupAll(root);
    console.log(JSON.stringify(summary));
    if (summary.failed > 0) process.exitCode = 1;
    return;
  }

  if (commandName === 'backup' && args.length === 2) {
    const slug = checkSlug(slugArg);
    await withTenantLock(root, slug, async () => {
      console.log(JSON.stringify(await backupTenant(root, slug)));
    });
    return;
  }

  if (commandName === 'list' && args.length === 2) {
    const slug = checkSlug(slugArg);
    await withTenantLock(root, slug, async () => {
      console.log(JSON.stringify(await listTenant(root, slug)));
    });
    return;
  }

  if (commandName === 'verify' && (args.length === 2 || args.length === 3)) {
    const slug = checkSlug(slugArg);
    await withTenantLock(root, slug, async () => {
      console.log(JSON.stringify(await verifyCommand(root, slug, extraArg)));
    });
    return;
  }

  if (commandName === 'restore' && (args.length === 2 || args.length === 3)) {
    const slug = checkSlug(slugArg);
    await withTenantLock(root, slug, async () => {
      console.log(JSON.stringify(await restoreTenant(root, slug, extraArg)));
    });
    return;
  }

  if (commandName === 'purge' && (args.length === 2 || args.length === 3)) {
    const slug = checkSlug(slugArg);
    await withTenantLock(root, slug, async () => {
      console.log(JSON.stringify(await purgeTenant(root, slug, extraArg)));
    });
    return;
  }

  throw new Error('Utilisation : backup <slug> | backup-all | list <slug> | verify <slug> [key] | restore <slug> [key] | purge <slug> --confirm-purge');
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
