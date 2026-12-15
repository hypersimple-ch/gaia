#!/usr/bin/env node
import { rmSync } from 'node:fs';
import { isIPv4 } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  cloudConfig, createNovaServer, creationSettings, defaultStateDir, deleteServer, dnsZone,
  ensureBackupIdentity, floatingIpId, floatingNetwork, openstack, ownedRecord, provisionZone,
  recordTtl, recoverServerId, removeDns, requireSpend, savedId, settings, stateFile, userDataFile,
  uuid, verifyScope, waitForDns, waitForServerActiveAndPort,
} from './ch-common.mjs';
import { credentials, googleLoginBrokerOrigin, printConnection, readState, run, saveState, secret,
  waitForTenant } from './provision-common.mjs';

await run(import.meta.url, defaultStateDir(), {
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
      const resource = `gaia-${secret(12)}`;
      state = await ensureBackupIdentity({
        ...creation, ...config, origin: `https://${slug}.${creation.zone}`,
        resource, ...credentials(),
        ...(brokerOrigin ? { googleLoginBrokerOrigin: brokerOrigin } : {}),
      });
      await ownedRecord(os, state);
      saveState(file, state);
    }
    verifyScope(state, config);
    if (state.deleting) throw new Error('Suppression déjà entamée : relancer reset avant de reprovisionner.');
    if (state.origin !== `https://${slug}.${zoneName}`) throw new Error('L’origine enregistrée ne correspond pas à GAIA_CH_ZONE.');
    const hadBackupIdentity = Boolean(state.backupSecret && state.backupAgeIdentity && state.backupAgeRecipient && state.backupBucket);
    await ensureBackupIdentity(state);
    if (!hadBackupIdentity) saveState(file, state);
    const record = await ownedRecord(os, state);
    let server = savedId(state.server, 'de l’instance') ?? await recoverServerId(os, state, slug);
    if (!server) {
      server = await createNovaServer(os, {
        userDataPath: userDataFile(root, slug),
        userDataContent: cloudConfig(state),
        name: state.resource,
        slug,
        state,
      });
    }
    state.server = server;
    saveState(file, state);
    const port = await waitForServerActiveAndPort(os, server, state.network);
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
    await waitForDns(os, state, host, ip);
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
    const savedPreviousServer = savedId(state.previousServer, 'de l’instance précédente');
    const savedPendingRestoreServer = savedId(state.pendingRestoreServer, 'de l’instance de restauration');
    savedId(state.fip, 'de l’IP flottante');
    state.deleting = true;
    saveState(file, state);
    await removeDns(os, file, state);
    const server = savedServer ?? await recoverServerId(os, state, slug);
    if (server) {
      state.server = server;
      saveState(file, state);
      await deleteServer(os, server);
    }
    const deletedIds = new Set(server ? [server.toLowerCase()] : []);
    for (const extraServer of [savedPreviousServer, savedPendingRestoreServer]) {
      if (extraServer && !deletedIds.has(extraServer.toLowerCase())) {
        await deleteServer(os, extraServer);
        deletedIds.add(extraServer.toLowerCase());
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
