import { spawn } from 'node:child_process';
import { createHash, randomBytes, X509Certificate } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { requireLocalDocker } from './local-docker.mjs';

const checkout = fileURLToPath(new URL('../', import.meta.url));
const provisioner = join(checkout, 'infra/provision-local.mjs');

// Builds this checkout, starts it as one disposable espace d'entreprise, hands it to `use`, then removes
// everything it started: also when `use` fails, and on SIGINT or SIGTERM. Returns what `use` returned, or
// undefined after a failure or an interruption, which set the exit status and say why.
//
// `use` receives the provisioner's connection (origin, provisionSecret…), the local CA (`ca`, `caPath`),
// the private work directory, the Chromium arguments that trust this espace only (`browserArgs`), an
// abort `signal` raised by an interruption, `stage(name)` to name what is running in a failure message, and
// `onCleanup(label, action)` for what must be closed before the espace is removed, and
// `database(statement, variables)` to run SQL in the espace's database, for what none of its interfaces
// prepares: psql reads the statement, which names each variable as :'name', and prints its rows unaligned.
//
// With `googleLoginBrokerOrigin`, the espace can offer Google sign-in through that broker, once its setting
// is enabled; the broker is only contacted when someone signs in with Google.
export async function withDisposableTenant(use, { googleLoginBrokerOrigin } = {}) {
  requireLocalDocker(process.env);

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
  if (googleLoginBrokerOrigin) env.GAIA_GOOGLE_LOGIN_BROKER_ORIGIN = googleLoginBrokerOrigin;

  let stage = 'construction', signal, provisionAttempted = false;
  const closers = [];
  const controller = new AbortController();
  const stop = (name) => { signal ??= name; controller.abort(); };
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

  async function database(statement, variables = {}) {
    const { project } = JSON.parse(readFileSync(join(root, slug, 'state.json'), 'utf8'));
    const container = await run('docker', ['ps', '--quiet', '--filter', `label=com.docker.compose.project=${project}`,
      '--filter', 'label=com.docker.compose.service=postgres'], { capture: true });
    if (!/^[0-9a-f]+$/.test(container)) throw Error(`la base de données de l’espace est introuvable (${container ? 'plusieurs conteneurs' : 'aucun conteneur'}).`);
    const names = Object.entries(variables).map(([name, value]) => `--set=${name}=${value}`);
    return run('docker', ['exec', '--interactive', container, 'psql', '--username=gaia', '--dbname=gaia', '--no-psqlrc',
      '--quiet', '--tuples-only', '--no-align', '--set=ON_ERROR_STOP=1', ...names], { input: statement, capture: true });
  }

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
    const result = await use({ ...connection, ca, caPath, work, browserArgs, signal: controller.signal, database,
      stage: (name) => { stage = name; },
      onCleanup: (label, action) => { closers.push([label, action]); } });
    if (signal) return;
    return result;
  } catch (error) {
    if (!signal) {
      console.error(`Échec (${stage}) : ${error.message}`);
      process.exitCode = 1;
    }
  } finally {
    let cleanupFailed = false;
    async function cleanup(label, action) {
      try { await action(); }
      catch (error) { cleanupFailed = true; console.error(`Échec (nettoyage ${label}) : ${error.message}`); }
    }
    // What was opened last depends on what was opened before it: close in reverse.
    for (const [label, action] of closers.toReversed()) await cleanup(label, action);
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
