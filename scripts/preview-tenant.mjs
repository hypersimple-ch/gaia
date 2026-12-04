#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { createHash, randomBytes, X509Certificate } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { pendingInvitation } from './preview-fixtures/pending-invitation.mjs';
import { signedInAdmin } from './preview-fixtures/signed-in-admin.mjs';

const checkout = fileURLToPath(new URL('../', import.meta.url));
const provisioner = join(checkout, 'infra/provision-local.mjs');

// A starting state prepares an already provisioned space through its normal
// interfaces, then returns a browser entry point. It never owns the lifecycle.
const fixtures = new Map([
  ['pending-invitation', pendingInvitation],
  ['signed-in-admin', signedInAdmin],
]);

async function preview() {
  const { values } = parseArgs({ options: { fixture: { type: 'string' } } });
  const fixture = values.fixture === undefined ? undefined : fixtures.get(values.fixture);
  if (values.fixture !== undefined && !fixture) throw Error(`Fixture inconnue : ${values.fixture}`);

  process.umask(0o077);
  const nonce = randomBytes(12).toString('hex');
  const slug = `preview-${nonce}`;
  const image = `gaia-preview:${nonce}`;
  const work = mkdtempSync(join(tmpdir(), 'gaia-preview-'));
  const root = join(work, 'tenants');
  // Compose interpolation and the provisioner must never inherit a persistent
  // development inventory, image, origin, product secret or OAuth configuration.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !/^(GAIA_|COMPOSE_|GOOGLE_LOGIN_|POSTGRES_PASSWORD$|BETTER_AUTH_SECRET$|PROVISION_SECRET$|PUBLIC_ORIGIN$|TENANT_HOST$|NODE_EXTRA_CA_CERTS$)/.test(key)));
  Object.assign(env, { GAIA_LOCAL_STATE_DIR: root, GAIA_LOCAL_IMAGE: image, GAIA_TENANT_ORIGIN_SUFFIX: 'localhost' });

  let stage = 'construction', signal, browser, provisionAttempted = false;
  let wake;
  const stopped = new Promise(resolve => { wake = resolve; });
  const stop = (name) => { signal ??= name; wake(); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  // Finish the current Docker/provisioning operation before resetting its state.
  // A terminal Ctrl-C must not kill Compose halfway through writing resources,
  // nor race a detached provisioner that still holds the tenant lock.
  async function run(binary, args, { input, capture = false } = {}) {
    const child = spawn(binary, args, { cwd: checkout, env, detached: true,
      stdio: [input === undefined ? 'ignore' : 'pipe', capture ? 'pipe' : 'inherit', 'inherit'] });
    let output = '';
    if (capture) child.stdout.on('data', chunk => { output += chunk; });
    if (input !== undefined) {
      child.stdin.on('error', () => {}); // Exit status reports a failed provisioner.
      child.stdin.end(input);
    }
    const [code, termination] = await once(child, 'close');
    if (code !== 0) throw Error(`${binary} : arrêt ${code ?? termination}`);
    return output.trim();
  }
  const provision = (args, options) => run(process.execPath, [provisioner, ...args], options);

  try {
    await run('docker', ['build', '--pull=false', '-f', join(checkout, 'infra/Dockerfile'),
      '--label', `ch.hypersimple.gaia.preview.checkout=${checkout}`, '-t', image, checkout]);
    if (signal) return;
    stage = 'provisionnement';
    provisionAttempted = true;
    const connection = JSON.parse(await provision([], { input: JSON.stringify({ slug }), capture: true }));
    if (signal) return;
    const caPath = join(root, 'ca.crt');
    const ca = readFileSync(caPath);
    const certificate = new X509Certificate(readFileSync(join(root, slug, 'tls/tenant.crt')));
    const pin = createHash('sha256').update(certificate.publicKey.export({ type: 'spki', format: 'der' })).digest('base64');
    const browserArgs = [`--ignore-certificate-errors-spki-list=${pin}`];
    stage = 'fixture';
    const entry = fixture ? await fixture({ ...connection, ca, work, browserArgs }) : { url: `${connection.origin}/connexion` };
    if (signal) return;
    stage = 'navigateur';
    // A terminal reviewer gets a new browser, not an existing personal profile.
    // Non-interactive callers can open the advertised entry in their own fresh context.
    if (process.stdout.isTTY && (process.env.DISPLAY || process.env.WAYLAND_DISPLAY)) {
      const { chromium } = await import('playwright');
      browser = await chromium.launch({ channel: 'chrome', headless: false, args: browserArgs,
        handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false });
      const context = await browser.newContext({ storageState: entry.storageState });
      const page = await context.newPage();
      const response = await page.goto(entry.url);
      if (!response?.ok()) throw Error('La page de départ ne répond pas.');
    }
    if (signal) return;
    console.log(`Aperçu prêt : ${entry.url}\nCA locale : ${caPath}\nChrome (profil vierge) : ${browserArgs.join(' ')}\nCtrl-C pour arrêter.`);
    if (entry.storageState) console.log(`Session Playwright privée : ${entry.storageState}`);
    // Signal listeners alone do not keep a headless Node process alive.
    const keepAlive = setInterval(() => {}, 60_000);
    try { await stopped; }
    finally { clearInterval(keepAlive); }
  } catch (error) {
    console.error(`Échec (${stage}) : ${error.message}`);
    process.exitCode = 1;
  } finally {
    let cleanupFailed = false;
    async function cleanup(label, action) {
      try { await action(); }
      catch (error) { cleanupFailed = true; console.error(`Échec (nettoyage ${label}) : ${error.message}`); }
    }
    if (browser) await cleanup('navigateur', () => browser.close());
    if (provisionAttempted) await cleanup('espace', () => provision(['reset', slug]));
    await cleanup('image', async () => {
      const found = await run('docker', ['image', 'ls', '--filter', `reference=${image}`, '--format', '{{.Repository}}:{{.Tag}}'], { capture: true });
      if (found.split('\n').includes(image)) await run('docker', ['image', 'rm', image]);
    });
    if (!cleanupFailed) await cleanup('état', () => rmSync(work, { recursive: true, force: true }));
    if (cleanupFailed) {
      console.error(`État conservé pour diagnostic : ${work}`);
      process.exitCode = 1;
    } else if (signal && !process.exitCode) {
      process.exitCode = signal === 'SIGINT' ? 130 : 143;
    }
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
  }
}

try { await preview(); }
catch (error) { console.error(error.message); process.exitCode = 1; }
