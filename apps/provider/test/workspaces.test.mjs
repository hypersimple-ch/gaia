import assert from 'node:assert/strict';
import { createCipheriv, createHash, randomBytes } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { provisionInput } from '@gaia/provisioning';
import { workspaceActions, workspaceInventory } from '../src/inventory.ts';
import { openWorkspaces } from '../src/workspaces.ts';

const slug = 'societe';
const origin = `https://${slug}.localhost`;
const secret = 'test-provider-bearer';
const key = Buffer.alloc(32, 1);
const provision = { name: 'Maison', color: '#24624d', email: 'ancienne@example.test' };
const brandingForm = ({ name, color }, fields = {}) => new URLSearchParams({ name, color, ...fields });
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

  const { email: initialEmail, ...initialFields } = provision;
  const initialBranding = { ...initialFields, showName: false, logo: null, lightLogo: null };
  const editedBranding = { name: 'Maison rénovée', color: '#112233', showName: false, logo: null, lightLogo: null };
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

  await provider.updateBranding(slug, brandingForm(editedBranding));
  assert.equal(provider.list()[0].name, editedBranding.name);
  assert.ok(!provider.list()[0].brandingUnconfirmed);
  assert.deepEqual(provider.handoff(slug), renewed);
  provider.acknowledge(slug);
  await awaitStatus(provider, 'complete');
  const queue = () => workspaceInventory(provider.list(), 'a-traiter');
  assert.equal(queue().countPending, 0);

  tenantUnavailable = true;
  // The espace may hold the change: the console says so apart from a refusal, so that the page offers to check it (#236).
  await assert.rejects(provider.updateBranding(slug, brandingForm(delayedBranding)),
    (error) => /n’est pas confirmée/.test(error.message) && error.unconfirmed === true);
  assert.equal(provider.list()[0].name, editedBranding.name);
  assert.ok(provider.list()[0].brandingUnconfirmed);
  const pending = queue();
  assert.equal(pending.countPending, 1);
  assert.deepEqual(pending.shown.map((workspace) => workspace.slug), [slug]);
  assert.ok(workspaceActions(pending.shown[0]).includes('branding'));
  await assert.rejects(provider.readBranding(slug), /Impossible de charger l’apparence/);
  assert.equal(queue().countPending, 1);
  tenantUnavailable = false;
  assert.deepEqual(await provider.readBranding(slug), { branding: editedBranding, confirmed: false });
  assert.equal(queue().countPending, 1);
  appliedBranding = delayedBranding;
  assert.deepEqual(await provider.readBranding(slug), { branding: delayedBranding, confirmed: true });
  assert.equal(provider.list()[0].name, delayedBranding.name);
  assert.ok(!provider.list()[0].brandingUnconfirmed);
  const reconciled = queue();
  assert.equal(reconciled.countPending, 0);
  assert.deepEqual(reconciled.shown, []);
});

test('the effective Google login setting is read freshly and an unavailable instance is not reported as disabled', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'gaia-google-setting-'));
  const command = join(directory, 'inspect.mjs');
  const env = {
    GAIA_PROVIDER_STATE_DIR: directory, GAIA_PROVIDER_STATE_KEY: key.toString('hex'),
    GAIA_PROVISION_COMMAND: command, GAIA_TENANT_ORIGIN_SUFFIX: 'localhost',
  };
  const previous = Object.fromEntries(Object.keys(env).map(name => [name, process.env[name]]));
  t.after(async () => {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await rm(directory, { recursive: true, force: true });
  });
  Object.assign(process.env, env);
  await writeFile(command, `#!/usr/bin/env node\nconsole.log(${JSON.stringify(JSON.stringify({ origin, provisionSecret: secret }))});\n`, { mode: 0o700 });
  let setting = { google: false, revision: 0 };
  let unavailable = false;
  let refuseChange = false;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (options.headers.authorization !== `Bearer ${secret}`) return new Response(null, { status: 401 });
    if (url === `${origin}/api/provision`) return Response.json({
      invitationUrl: `${origin}/invitation#token=first`, expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });
    if (url !== `${origin}/api/auth/google/setting`) return new Response(null, { status: 404 });
    if (!unavailable && options.method === 'POST' && !refuseChange) {
      const change = JSON.parse(options.body);
      if (change.revision !== setting.revision) return new Response(null, { status: 409 });
      setting = { google: change.google, revision: setting.revision + 1 };
    }
    return unavailable ? new Response(null, { status: 503 }) : Response.json(setting);
  });
  const provider = openWorkspaces();
  provider.create(new URLSearchParams({ slug, ...provision }));
  await awaitStatus(provider, 'ready');
  assert.deepEqual(await provider.readGoogleLoginSetting(slug), { google: false, revision: 0 });
  await provider.updateGoogleLoginSetting(slug, { google: true, revision: 0 });
  assert.deepEqual(await provider.readGoogleLoginSetting(slug), { google: true, revision: 1 });
  refuseChange = true;
  await assert.rejects(provider.updateGoogleLoginSetting(slug, { google: false, revision: 1 }));
  assert.deepEqual(await provider.readGoogleLoginSetting(slug), { google: true, revision: 1 });
  refuseChange = false;
  await provider.updateGoogleLoginSetting(slug, { google: false, revision: 1 });
  assert.deepEqual(await provider.readGoogleLoginSetting(slug), { google: false, revision: 2 });
  unavailable = true;
  await assert.rejects(provider.updateGoogleLoginSetting(slug, { google: true, revision: 2 }));
  await assert.rejects(provider.readGoogleLoginSetting(slug));
  unavailable = false;
  setting = { google: false };
  await assert.rejects(provider.readGoogleLoginSetting(slug));
});

test('tenant origins allow dynamic HTTPS ports for the exact worktree suffix only', async (t) => {
  const suffix = 'wt-0123456789ab.localhost';
  const validOrigin = `https://${slug}.${suffix}:8443`;
  const directory = await mkdtemp(join(tmpdir(), 'gaia-provider-origin-'));
  const command = join(directory, 'provision.mjs');
  const env = {
    GAIA_PROVIDER_STATE_DIR: directory, GAIA_PROVIDER_STATE_KEY: key.toString('hex'),
    GAIA_PROVISION_COMMAND: command, GAIA_TENANT_ORIGIN_SUFFIX: suffix,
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
  t.mock.method(globalThis, 'fetch', async (url) => Response.json({
    invitationUrl: `${new URL(url).origin}/invitation#token=fixture`,
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  }));

  const cases = [
    [suffix, validOrigin, 'ready'],
    [suffix, validOrigin.replace(slug, 'autre'), 'deployment_uncertain'],
    [suffix, validOrigin.replace(suffix, 'wt-abcdef012345.localhost'), 'deployment_uncertain'],
    [suffix, validOrigin.replace('https:', 'http:'), 'deployment_uncertain'],
    ['example.test:7443', `https://${slug}.example.test:7443`, 'ready'],
    ['example.test:7443', `https://${slug}.example.test:8443`, 'deployment_uncertain'],
  ];
  for (const [index, [profileSuffix, returnedOrigin, expected]] of cases.entries()) {
    await t.test(returnedOrigin, async () => {
      process.env.GAIA_PROVIDER_STATE_DIR = join(directory, String(index));
      process.env.GAIA_TENANT_ORIGIN_SUFFIX = profileSuffix;
      const output = JSON.stringify({ origin: returnedOrigin, provisionSecret: secret });
      await writeFile(command, `#!/usr/bin/env node\nconsole.log(${JSON.stringify(output)});\n`, { mode: 0o700 });
      const provider = openWorkspaces();
      provider.create(new URLSearchParams({ slug, ...provision }));
      await awaitStatus(provider, expected);
      assert.equal(provider.list()[0].origin, expected === 'ready' ? returnedOrigin : null);
    });
  }
});

test('opening an encrypted inventory with the wrong key fails before serving it and preserves the original handoff', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'gaia-provider-key-'));
  const command = join(directory, 'provision.mjs');
  const env = {
    GAIA_PROVIDER_STATE_DIR: directory, GAIA_PROVIDER_STATE_KEY: 'a'.repeat(64),
    GAIA_PROVISION_COMMAND: command, GAIA_TENANT_ORIGIN_SUFFIX: 'localhost',
    NODE_ENV: 'development',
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
  await writeFile(command, '#!/usr/bin/env node\n', { mode: 0o700 });
  legacyInventory(directory);
  const handoff = { email: provision.email, invitationUrl: `${origin}/invitation#token=original` };
  const db = new DatabaseSync(join(directory, 'provider.sqlite'));
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce).setAAD(Buffer.from(`${slug}:handoff`));
  const blob = Buffer.concat([cipher.update(JSON.stringify(handoff)), cipher.final()]);
  db.prepare("UPDATE workspace SET status = 'ready', handoff_until = ?").run(Date.now() + 60_000);
  db.prepare('UPDATE operational_state SET payload = ?').run(Buffer.concat([nonce, cipher.getAuthTag(), blob]));
  db.exec('PRAGMA user_version = 2');
  db.close();
  assert.throws(() => openWorkspaces(), /clé d’origine/);
  // A production startup must keep its original per-workspace failure
  // boundary. Use a separate process because a successful open owns SQLite.
  const { spawnSync } = await import('node:child_process');
  const production = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import { openWorkspaces } from ${JSON.stringify(new URL('../src/workspaces.ts', import.meta.url).href)};
    const store = openWorkspaces();
    console.log(JSON.stringify(store.list().map(workspace => workspace.status)));
  `], { env: { ...process.env, NODE_ENV: 'production' }, encoding: 'utf8' });
  assert.equal(production.status, 0, production.stderr);
  assert.deepEqual(JSON.parse(production.stdout), ['ready']);
  process.env.GAIA_PROVIDER_STATE_KEY = key.toString('hex');
  assert.deepEqual(openWorkspaces().handoff(slug), handoff);
});

test('confirming the transmission keeps when the link expires, not the link, and the status stays « Invitation transmise » after that date', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'gaia-provider-handoff-'));
  const command = join(directory, 'provision.mjs');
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
  // The instance gives its invitation 336 hours.
  const expiresAt = Date.now() + 336 * 3600 * 1000;
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url === `${origin}/api/provision`) {
      return Response.json({ invitationUrl: `${origin}/invitation#token=first`, expiresAt: new Date(expiresAt).toISOString() });
    }
    return new Response(null, { status: 404 });
  });
  const provider = openWorkspaces();
  provider.create(new URLSearchParams({ slug, ...provision }));
  await awaitStatus(provider, 'ready');
  provider.acknowledge(slug);
  assert.deepEqual(provider.list().map(({ status, handoffUntil }) => ({ status, handoffUntil })), [{ status: 'complete', handoffUntil: expiresAt }]);
  assert.throws(() => provider.handoff(slug), /Aucun lien d’invitation/);
  t.mock.timers.enable({ apis: ['Date'], now: expiresAt + 1 });
  assert.deepEqual(provider.list().map(({ status, handoffUntil }) => ({ status, handoffUntil })), [{ status: 'complete', handoffUntil: expiresAt }]);
});

test('pushInferenceRoute verifies applied contextWindow and maxOutputTokens against what was pushed', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'gaia-provider-route-limits-'));
  const command = join(directory, 'provision.mjs');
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

  let mode = 'match';
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url === `${origin}/api/provision`) {
      return Response.json({ invitationUrl: `${origin}/invitation#token=first`, expiresAt: new Date(Date.now() + 60_000).toISOString() });
    }
    if (url.startsWith(`${origin}/api/inference/routes/`)) {
      const id = url.split('/').pop();
      const body = JSON.parse(options.body);
      if (mode === 'drop-context') {
        const { contextWindow: _dropped, ...rest } = body;
        return Response.json({ id, ...rest });
      }
      if (mode === 'alter-output') {
        return Response.json({ id, ...body, maxOutputTokens: 1024 });
      }
      if (mode === 'null-context') {
        return Response.json({ id, ...body, contextWindow: null });
      }
      if (mode === 'invent-limit') {
        return Response.json({ id, ...body, contextWindow: 128_000 });
      }
      return Response.json({ id, ...body });
    }
    return new Response(null, { status: 404 });
  });

  const provider = openWorkspaces();
  provider.create(new URLSearchParams({ slug, ...provision }));
  await awaitStatus(provider, 'ready');

  const base = {
    connectionId: 'conn-a1', model: 'alpha-v2', usage: 'chat', name: 'Alpha',
    inputCreditsPerMillion: 500, outputCreditsPerMillion: 1500,
  };
  const confirmed = await provider.pushInferenceRoute(slug, 'route-alpha', {
    ...base, contextWindow: 131_072, maxOutputTokens: 8_192,
  });
  assert.equal(confirmed.contextWindow, 131_072);
  assert.equal(confirmed.maxOutputTokens, 8_192);

  const withoutLimits = await provider.pushInferenceRoute(slug, 'route-beta', base);
  assert.equal(Object.hasOwn(withoutLimits, 'contextWindow'), false);
  assert.equal(Object.hasOwn(withoutLimits, 'maxOutputTokens'), false);

  for (const mismatch of ['drop-context', 'alter-output', 'null-context']) {
    mode = mismatch;
    await assert.rejects(
      provider.pushInferenceRoute(slug, 'route-alpha', { ...base, contextWindow: 131_072, maxOutputTokens: 8_192 }),
      /Affectation non confirmée/,
      mismatch,
    );
  }

  mode = 'invent-limit';
  await assert.rejects(
    provider.pushInferenceRoute(slug, 'route-beta', base),
    /Affectation non confirmée/,
  );
});

// The logo of an espace (#232, #233, #234): a file chosen on the page Apparence is checked, then kept in the
// SQLite of the console until the apparence takes it to the espace, with what Gaia does with a logo too clear.
test('a logo chosen in the console stays in its inventory until the apparence takes it to the espace', { timeout: 15_000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'gaia-provider-logo-'));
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

  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#FBBC51"/></svg>';
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  const sha256 = (content) => createHash('sha256').update(content).digest('hex');
  // The espace as the administration channel answers it: it keeps a logo by its hash, or takes a new file.
  let applied = { name: provision.name, color: provision.color, showName: false, logo: null, lightLogo: null };
  const sent = [];
  let tenantUnavailable = false;
  // An espace that would keep its logo alone whatever it is sent.
  let logoAlone = false;
  const stored = (variant, file, reading = {}) => {
    const content = Buffer.from(file.content, 'base64');
    const type = content[0] === 0x89 ? 'image/png' : 'image/svg+xml';
    return { url: `/api/branding/${variant}?v=${sha256(content).slice(0, 16)}`, name: file.name, type, size: content.length, sha256: sha256(content), ...reading };
  };
  t.mock.method(globalThis, 'fetch', async (url, { method, body } = {}) => {
    if (url === `${origin}/api/provision`) return Response.json({ invitationUrl: `${origin}/invitation#token=t`, expiresAt: new Date(Date.now() + 60_000).toISOString() });
    if (url !== `${origin}/api/branding`) throw new Error(`Unexpected tenant URL: ${url}`);
    if (tenantUnavailable) throw new Error('connection lost');
    if (method !== 'PATCH') return Response.json(applied);
    const change = JSON.parse(body);
    sent.push(change);
    const apply = (variant, current, logo) => {
      if (logo === null) return null;
      if ('keep' in logo) return current?.sha256 === logo.keep ? current : undefined;
      const { correction, displayColor } = logo;
      return stored(variant, logo, variant === 'logo' ? { correction, ...(displayColor && { displayColor }) } : {});
    };
    const logo = apply('logo', applied.logo, change.logo);
    const lightLogo = apply('light-logo', applied.lightLogo, change.lightLogo);
    if (logo === undefined || lightLogo === undefined) return Response.json({ error: 'branding_conflict' }, { status: 409 });
    applied = { name: change.name, color: change.color, showName: !logoAlone && change.showName, logo, lightLogo };
    return Response.json(applied);
  });

  const provider = openWorkspaces();
  provider.resume(slug);
  await awaitStatus(provider, 'ready');

  // A file that is neither SVG nor PNG by its first bytes, or over 1 Mo, is refused with the message shown under the field.
  const webp = Buffer.from([0x52, 0x49, 0x46, 0x46, 1, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
  await assert.rejects(provider.stageLogo(slug, 'logo.webp', webp), { message: 'Ce fichier n’est pas une image SVG ou PNG.' });
  await assert.rejects(provider.stageLogo(slug, 'logo.png', Buffer.concat([png, Buffer.alloc(1024 * 1024)])), { message: 'Le fichier dépasse 1 Mo.' });
  await assert.rejects(provider.stageLogo('autre', 'logo.svg', Buffer.from(svg)), /ne peut pas être modifié/);

  const logo = await provider.stageLogo(slug, 'maison.svg', Buffer.from(svg));
  assert.deepEqual({ ...logo, id: undefined }, { id: undefined, name: 'maison.svg', type: 'image/svg+xml', size: Buffer.byteLength(svg) });
  const lightLogo = await provider.stageLogo(slug, 'maison-fond-clair.png', png);
  // Kept in the console, not yet in the espace.
  assert.deepEqual(Buffer.from((await provider.logoFile(slug, logo.id)).content), Buffer.from(svg));
  assert.equal((await provider.logoFile('autre', logo.id)), undefined);
  assert.equal(sent.length, 0);

  // The espace cannot be reached: the files stay in the console, and the apparence is not confirmed.
  tenantUnavailable = true;
  const withLogos = brandingForm(provision, {
    logo: `upload:${logo.id}`, logoCorrection: 'darken', logoDisplayColor: '#e5a42c', lightLogo: `upload:${lightLogo.id}`,
  });
  await assert.rejects(provider.updateBranding(slug, withLogos), /n’est pas confirmée|Impossible de vérifier/);
  assert.ok(await provider.logoFile(slug, logo.id));
  tenantUnavailable = false;

  // Sent with the apparence: the file, its name, and the colour Gaia shows a too clear logo in.
  await provider.updateBranding(slug, withLogos);
  assert.deepEqual(sent.at(-1), {
    name: provision.name, color: provision.color, showName: false,
    logo: { name: 'maison.svg', content: Buffer.from(svg).toString('base64'), correction: 'darken', displayColor: '#E5A42C' },
    lightLogo: { name: 'maison-fond-clair.png', content: png.toString('base64') },
  });
  const confirmed = await provider.readBranding(slug);
  assert.equal(confirmed.confirmed, true);
  assert.deepEqual(confirmed.branding.logo, stored('logo', { name: 'maison.svg', content: Buffer.from(svg).toString('base64') }, { correction: 'darken', displayColor: '#E5A42C' }));
  // Confirmed by the espace: the console no longer keeps the files, and shows the ones the espace serves.
  assert.equal(await provider.logoFile(slug, logo.id), undefined);
  assert.equal(await provider.logoFile(slug, lightLogo.id), undefined);
  await assert.rejects(provider.updateBranding(slug, withLogos),
    (error) => /n’est plus disponible/.test(error.message) && error.unconfirmed === false);

  // The name changes; the logo is kept by its hash, and the logo for a light background is removed.
  await provider.updateBranding(slug, brandingForm({ ...provision, name: 'Maison SA' }, { logo: `keep:${applied.logo.sha256}` }));
  assert.deepEqual(sent.at(-1), { name: 'Maison SA', color: provision.color, showName: false, logo: { keep: sha256(svg) }, lightLogo: null });
  assert.equal(applied.lightLogo, null);
  assert.equal(applied.logo.sha256, sha256(svg));
  assert.equal(provider.list()[0].name, 'Maison SA');
  assert.ok(!provider.list()[0].brandingUnconfirmed);

  // The name shown under the logo goes with the apparence, and is confirmed with it (#235).
  const withName = brandingForm({ ...provision, name: 'Maison SA' }, { logo: `keep:${applied.logo.sha256}`, showName: 'on' });
  await provider.updateBranding(slug, withName);
  assert.equal(sent.at(-1).showName, true);
  assert.equal((await provider.readBranding(slug)).branding.showName, true);
  logoAlone = true;
  await assert.rejects(provider.updateBranding(slug, withName), /n’est pas confirmée/);
  assert.ok(provider.list()[0].brandingUnconfirmed);
  logoAlone = false;
  await provider.updateBranding(slug, withName);
  assert.ok(!provider.list()[0].brandingUnconfirmed);

  // A logo to keep that the espace no longer holds is not confirmed.
  await assert.rejects(provider.updateBranding(slug, brandingForm(provision, { logo: `keep:${sha256('autre')}` })), /n’est pas confirmée/);
  assert.ok(provider.list()[0].brandingUnconfirmed);
});

test('a logo chosen for a new espace waits in the console, then goes to the espace with its initial apparence', { timeout: 15_000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'gaia-provider-new-logo-'));
  const command = join(directory, 'provision.mjs');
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

  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#24624D"/></svg>';
  const sha256 = (content) => createHash('sha256').update(content).digest('hex');
  // The espace as it answers: provisioned with its name, its colour and the name under the logo; then its logo.
  const provisioned = [];
  const sent = [];
  let applied;
  let tenantRefuses = false;
  t.mock.method(globalThis, 'fetch', async (url, { method, body } = {}) => {
    if (url === `${origin}/api/provision`) {
      provisioned.push(JSON.parse(body));
      const { name, color, showName } = provisionInput.parse(JSON.parse(body));
      applied = { name, color, showName, logo: null, lightLogo: null };
      return Response.json({ invitationUrl: `${origin}/invitation#token=t`, expiresAt: new Date(Date.now() + 60_000).toISOString() });
    }
    if (url !== `${origin}/api/branding`) throw new Error(`Unexpected tenant URL: ${url}`);
    if (method !== 'PATCH') return Response.json(applied);
    const change = JSON.parse(body);
    sent.push(change);
    if (tenantRefuses) return new Response(null, { status: 503 });
    const content = Buffer.from(change.logo.content, 'base64');
    applied = { ...applied, name: change.name, color: change.color, showName: change.showName, logo: {
      url: `/api/branding/logo?v=${sha256(content).slice(0, 16)}`, name: change.logo.name, type: 'image/svg+xml', size: content.length,
      sha256: sha256(content), correction: change.logo.correction,
    } };
    return Response.json(applied);
  });
  const provider = openWorkspaces();
  const until = async (condition) => {
    const deadline = Date.now() + 3_000;
    while (!condition() && Date.now() < deadline) await delay(10);
    assert.ok(condition());
  };

  // Chosen before the espace exists: checked as on the page Apparence, and kept in the console.
  await assert.rejects(provider.stageLogo(null, 'logo.webp', Buffer.from([0x52, 0x49, 0x46, 0x46, 1, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])),
    { message: 'Ce fichier n’est pas une image SVG ou PNG.' });
  const logo = await provider.stageLogo(null, 'maison.svg', Buffer.from(svg));
  assert.deepEqual(Buffer.from((await provider.logoFile(null, logo.id)).content), Buffer.from(svg));
  assert.equal(await provider.logoFile(slug, logo.id), undefined);

  // A file the console no longer keeps stops the creation before anything starts.
  const creation = (fields = {}) => new URLSearchParams({
    slug, name: 'Maison', color: '#24624D', email: 'ada@example.test', showName: 'on',
    logo: `upload:${logo.id}`, logoCorrection: 'none', lightLogo: '', ...fields,
  });
  assert.throws(() => provider.create(creation({ logo: 'upload:00000000-0000-4000-8000-000000000000' })), /n’est plus disponible/);
  assert.deepEqual(provider.list(), []);

  // Created: the espace is provisioned with its name, its colour and the name under the logo, then receives its
  // logo over the channel of the apparence; confirmed, the console no longer keeps the file.
  provider.create(creation());
  await awaitStatus(provider, 'ready');
  assert.deepEqual(provisioned, [{ name: 'Maison', color: '#24624d', showName: true, email: 'ada@example.test' }]);
  await until(() => sent.length === 1 && !provider.list()[0].brandingUnconfirmed);
  assert.deepEqual(sent[0], {
    name: 'Maison', color: '#24624d', showName: true,
    logo: { name: 'maison.svg', content: Buffer.from(svg).toString('base64'), correction: 'none' }, lightLogo: null,
  });
  assert.equal(applied.logo.sha256, sha256(svg));
  assert.equal(await provider.logoFile(null, logo.id), undefined);
  assert.equal(await provider.logoFile(slug, logo.id), undefined);

  // An espace that does not confirm its logo is said unconfirmed, as an apparence would be.
  const other = await provider.stageLogo(null, 'autre.svg', Buffer.from(svg));
  tenantRefuses = true;
  const second = 'maison-bis';
  await writeFile(command, `#!/usr/bin/env node\nconsole.log(${JSON.stringify(JSON.stringify({ origin: `https://${second}.localhost`, provisionSecret: secret }))});\n`, { mode: 0o700 });
  t.mock.method(globalThis, 'fetch', async (url, { method, body } = {}) => {
    if (url === `https://${second}.localhost/api/provision`) {
      return Response.json({ invitationUrl: `https://${second}.localhost/invitation#token=t`, expiresAt: new Date(Date.now() + 60_000).toISOString() });
    }
    if (url === `https://${second}.localhost/api/branding`) {
      if (method === 'PATCH') sent.push(JSON.parse(body));
      return method === 'PATCH' ? new Response(null, { status: 503 }) : Response.json({ name: 'Maison', color: '#24624d', showName: false, logo: null, lightLogo: null });
    }
    throw new Error(`Unexpected tenant URL: ${url}`);
  });
  provider.create(creation({ slug: second, logo: `upload:${other.id}`, showName: '' }));
  await until(() => sent.length === 2 && provider.list().find((workspace) => workspace.slug === second)?.brandingUnconfirmed);
});
