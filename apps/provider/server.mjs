import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { format } from 'node:util';
import next from 'next';
import { initializeProvider, providerRuntime } from './lib/runtime.ts';
import { startLocalGoogleBroker } from './src/local-google-broker.ts';
import { providerLog } from './src/log.ts';

const host = process.env.GAIA_PROVIDER_HOST ?? '127.0.0.1';
const port = Number(process.env.PORT ?? '3100');
let access;
try {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT doit être un port TCP valide.');
  // Validate runtime-only secrets and acquire the SQLite lock before binding the port.
  // `next start` in the installed release announces readiness before loading configuration.
  ({ access } = initializeProvider());
} catch (error) {
  await new Promise((done) => providerLog(format(error), 'error', done));
  process.exit(1);
}
const dev = process.env.NODE_ENV === 'development';
const devSocket = dev ? ` ${access.origin.replace(/^http/, 'ws')}` : '';
const app = next({ dev, dir: fileURLToPath(new URL('.', import.meta.url)), hostname: host, port });
const handle = app.getRequestHandler();
await app.prepare();

const server = createServer({ requestTimeout: 15_000, headersTimeout: 10_000 }, (request, response) => {
  // Observe completion of provider API requests without recording URLs, forms, cookies or tokens.
  if (dev && process.argv.includes('--split-provider-logs') && /^\/api(?:\/|\?|$)/.test(request.url ?? '')) {
    const started = performance.now();
    response.once('finish', () => providerLog(`API fournisseur ${request.method} · HTTP ${response.statusCode} (${Math.round(performance.now() - started)} ms)`));
  }
  response.setHeader('Referrer-Policy', 'same-origin');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  if (access.secure) response.setHeader('Strict-Transport-Security', 'max-age=31536000');

  const nonce = randomBytes(16).toString('base64');
  const evalSource = dev ? " 'unsafe-eval'" : '';
  const styleSource = dev ? "'unsafe-inline'" : `'nonce-${nonce}'`;
  const csp = `default-src 'none'; script-src 'nonce-${nonce}' 'strict-dynamic'${evalSource}; style-src 'self' ${styleSource}; style-src-attr 'unsafe-inline'; img-src 'self'; font-src 'self'; connect-src 'self'${devSocket}; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`;
  // Next tags the rendered scripts from the request's CSP; browsers enforce the response's CSP.
  request.headers['content-security-policy'] = csp;
  request.headers['x-gaia-csp-nonce'] = nonce;
  response.setHeader('Content-Security-Policy', csp);
  // Let Next cache the build files it resolves, not requests that could normalize to an app route.
  const buildAsset = !dev && (request.method === 'GET' || request.method === 'HEAD')
    && /^\/_next\/static\/(?:[\w-]+\/)*[\w-][\w.-]*(?:\?|$)/.test(request.url ?? '');
  // The tab icons may stay in the browser cache: an icon answered no-store keeps Chrome from restoring a page
  // from its back-forward cache (#280). They are public files, the same for everyone.
  const tabIcon = (request.method === 'GET' || request.method === 'HEAD')
    && /^\/(?:icon\.svg|apple-icon\.png)(?:\?|$)/.test(request.url ?? '');
  if (tabIcon) response.setHeader('Cache-Control', 'public, max-age=3600');
  else if (!buildAsset) response.setHeader('Cache-Control', 'no-store');

  void handle(request, response).catch(() => {
    providerLog('Erreur interne dans la console fournisseur.', 'error');
    if (response.headersSent) response.destroy();
    else response.writeHead(500, { 'Cache-Control': 'no-store' }).end();
  });
});
let localGoogleBroker = null;
let closing = false;
async function shutdown() {
  if (closing) return;
  closing = true;
  const forceExit = setTimeout(() => process.exit(0), 1_000);
  forceExit.unref();
  try {
    await localGoogleBroker?.close().catch(() => {});
    if (server.listening) {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(() => resolve()));
    }
  } finally {
    clearTimeout(forceExit);
    process.exit(0);
  }
}
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);

try {
  const listening = once(server, 'listening');
  server.listen(port, host);
  await listening;
  localGoogleBroker = await startLocalGoogleBroker(
    access.origin,
    () => {
      const runtime = providerRuntime();
      return { googleBroker: runtime.googleBroker, googleToolsBroker: runtime.googleToolsBroker };
    },
    { onError: () => providerLog('Erreur interne du relais Google local.', 'error') },
  );
  providerLog('Console fournisseur Gaia (Next.js) disponible.');
  process.send?.({ type: 'gaia-provider-ready' }, () => {}); // Optional dev supervisor.
} catch (error) {
  // Next's uncaught-exception handler otherwise leaves a failed bind alive in dev.
  await localGoogleBroker?.close().catch(() => {});
  if (server.listening) {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(() => resolve()));
  }
  await new Promise((done) => providerLog(String(error), 'error', done));
  process.exit(1);
}
