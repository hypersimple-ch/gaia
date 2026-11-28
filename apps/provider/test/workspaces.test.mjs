import assert from 'node:assert/strict';
import { createCipheriv, randomBytes } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { provisionInput } from '@gaia/provisioning';
import { openWorkspaces } from '../src/workspaces.ts';
import { dashboard } from '../src/views.ts';

const slug = 'societe';
const origin = `https://${slug}.localhost`;
const secret = 'test-provider-bearer';
const key = Buffer.alloc(32, 1);
const provision = { name: 'Maison', logoUrl: '/gaia.svg', color: '#24624d', email: 'ancienne@example.test' };
const correctedEmail = 'corrige@example.test';

async function awaitStatus(provider, expected) {
  const until = Date.now() + 3_000;
  while (Date.now() < until) {
    if (provider.list()[0]?.status === expected) return;
    await delay(10);
  }
  assert.equal(provider.list()[0]?.status, expected);
}

function legacyInventory(directory) {
  const db = new DatabaseSync(join(directory, 'provider.sqlite'));
  db.exec(`
    CREATE TABLE workspace (slug TEXT PRIMARY KEY, name TEXT NOT NULL, origin TEXT, status TEXT NOT NULL, handoff_until INTEGER) STRICT;
    CREATE TABLE operational_state (slug TEXT PRIMARY KEY REFERENCES workspace(slug), payload BLOB NOT NULL) STRICT;
  `);
  db.prepare('INSERT INTO workspace (slug, name, origin, status) VALUES (?, ?, ?, ?)')
    .run(slug, provision.name, origin, 'issuing');
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce).setAAD(Buffer.from(`${slug}:pending`));
  const blob = Buffer.concat([cipher.update(JSON.stringify({ branding: { ...provision, radius: 12 }, secret }), 'utf8'), cipher.final()]);
  db.prepare('INSERT INTO operational_state (slug, payload) VALUES (?, ?)')
    .run(slug, Buffer.concat([nonce, cipher.getAuthTag(), blob]));
  db.close();
}

test('an ambiguous tenant response never pairs a recipient with an unrelated link or confirms unapplied branding', { timeout: 15_000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'gaia-provider-reconcile-'));
  const command = join(directory, 'inspect.mjs');
  const env = {
    GAIA_PROVIDER_STATE_DIR: directory, GAIA_PROVIDER_STATE_KEY: key.toString('hex'),
    GAIA_PROVISION_COMMAND: command, GAIA_TENANT_ORIGIN_SUFFIX: 'localhost',
  };
  const previous = Object.fromEntries(Object.keys(env).map((name) => [name, process.env[name]]));
  t.after(async () => {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await rm(directory, { recursive: true, force: true });
  });
  Object.assign(process.env, env);
  await writeFile(command, `#!/usr/bin/env node\nconsole.log(${JSON.stringify(JSON.stringify({ origin, provisionSecret: secret }))});\n`, { mode: 0o700 });
  legacyInventory(directory);

  const { email: initialEmail, ...initialBranding } = provision;
  const editedBranding = { name: 'Maison rénovée', logoUrl: '', color: '#112233' };
  const delayedBranding = { ...editedBranding, name: 'Nouvelle maison' };
  const link = (token) => `${origin}/invitation#token=${token}`;
  const invitation = (token) => ({ invitationUrl: link(token), expiresAt: new Date(Date.now() + 60_000).toISOString() });
  let activeEmail = initialEmail;
  let appliedBranding = initialBranding;
  let tenantUnavailable = false;
  t.mock.method(globalThis, 'fetch', async (url, { method, body, headers }) => {
    if (method !== 'GET' && headers.authorization !== `Bearer ${secret}`) return new Response(null, { status: 401 });
    if (url === `${origin}/api/provision`) {
      const input = provisionInput.safeParse(JSON.parse(body));
      if (!input.success) return new Response(null, { status: 400 });
      return input.data.email === initialEmail ? Response.json(invitation('initial')) : new Response(null, { status: 409 });
    }
    if (url === `${origin}/api/invitations/first/reissue`) {
      if (body) {
        activeEmail = JSON.parse(body).email;
        // The corrected address may be committed, but the response cannot prove this link belongs to it.
        return Response.json({ ...invitation('unrelated'), email: initialEmail });
      }
      return Response.json({ ...invitation('renewed'), email: activeEmail });
    }
    if (url === `${origin}/api/branding`) {
      if (tenantUnavailable) throw new Error('connection lost');
      if (method === 'GET') return Response.json(appliedBranding);
      appliedBranding = JSON.parse(body);
      return Response.json(initialBranding);
    }
    throw new Error(`Unexpected tenant URL: ${url}`);
  });

  const provider = openWorkspaces();
  provider.resume(slug);
  await awaitStatus(provider, 'ready');
  assert.deepEqual(provider.handoff(slug), { email: initialEmail, invitationUrl: link('initial') });

  await provider.reissue(slug, new URLSearchParams({ email: correctedEmail }));
  await awaitStatus(provider, 'reissue_uncertain');
  assert.throws(() => provider.handoff(slug), /Aucun lien/);
  await provider.reissue(slug);
  await awaitStatus(provider, 'ready');
  const renewed = { email: correctedEmail, invitationUrl: link('renewed') };
  assert.deepEqual(provider.handoff(slug), renewed);

  await provider.updateBranding(slug, new URLSearchParams(editedBranding));
  assert.equal(provider.list()[0].name, editedBranding.name);
  assert.ok(!provider.list()[0].brandingUnconfirmed);
  assert.deepEqual(provider.handoff(slug), renewed);
  provider.acknowledge(slug);
  await awaitStatus(provider, 'complete');
  const queue = () => dashboard(provider.list(), 'test-csrf', undefined, 'a-traiter');

  tenantUnavailable = true;
  await assert.rejects(provider.updateBranding(slug, new URLSearchParams(delayedBranding)), /n’est pas confirmée/);
  assert.equal(provider.list()[0].name, editedBranding.name);
  assert.ok(provider.list()[0].brandingUnconfirmed);
  const pending = queue();
  assert.match(pending, /À traiter <span class="count">1<\/span>/);
  assert.match(pending, /id="espace-societe"/);
  assert.match(pending, /href="\/workspaces\/societe\/branding">Vérifier l’apparence<\/a>/);
  await assert.rejects(provider.readBranding(slug), /Impossible de charger l’apparence/);
  assert.match(queue(), /id="espace-societe"/);
  tenantUnavailable = false;
  assert.deepEqual(await provider.readBranding(slug), { branding: editedBranding, confirmed: false });
  assert.match(queue(), /id="espace-societe"/);
  appliedBranding = delayedBranding;
  assert.deepEqual(await provider.readBranding(slug), { branding: delayedBranding, confirmed: true });
  assert.equal(provider.list()[0].name, delayedBranding.name);
  assert.ok(!provider.list()[0].brandingUnconfirmed);
  const reconciled = queue();
  assert.match(reconciled, /À traiter <span class="count">0<\/span>/);
  assert.doesNotMatch(reconciled, /id="espace-societe"/);
});
