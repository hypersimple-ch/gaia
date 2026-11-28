import { brandShades, gaiaNavy } from '@gaia/provisioning/appearance';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { brandingPage, correctEmailPage, dashboard, handoffPage, login, newWorkspacePage, page } from './views.ts';
import type { InventoryView } from './views.ts';
import { InputError, openWorkspaces } from './workspaces.ts';

const configuredOrigin = process.env.GAIA_PROVIDER_ORIGIN ?? '';
const publicUrl = URL.parse(configuredOrigin);
if (!publicUrl || publicUrl.origin !== configuredOrigin ||
    (publicUrl.protocol !== 'https:' && !(publicUrl.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(publicUrl.hostname)))) {
  throw new Error('GAIA_PROVIDER_ORIGIN doit être l’origine HTTPS exacte de la console (HTTP autorisé uniquement en boucle locale).');
}
const configuredEmail = process.env.GAIA_PROVIDER_EMAIL?.trim().toLowerCase() ?? '';
const configuredPassword = process.env.GAIA_PROVIDER_PASSWORD ?? '';
if (configuredEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(configuredEmail) ||
    configuredPassword.length < 24 || configuredPassword.length > 512) {
  throw new Error('Configurez GAIA_PROVIDER_EMAIL et un GAIA_PROVIDER_PASSWORD de 24 à 512 caractères aléatoires.');
}
const port = Number(process.env.PORT ?? '3100');
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT doit être un port TCP valide.');
const host = process.env.GAIA_PROVIDER_HOST ?? '127.0.0.1';
const workspaces = openWorkspaces();

function digest(value: string) {
  return createHash('sha256').update(value, 'utf8').digest();
}
const emailDigest = digest(configuredEmail);
const passwordDigest = digest(configuredPassword);
const secure = publicUrl.protocol === 'https:';
const cookieName = secure ? '__Host-gaia_provider' : 'gaia_provider';
const sessionLifetime = 8 * 60 * 60;
const sessionCookie = (id: string, seconds: number) =>
  `${cookieName}=${id}; Path=/; Max-Age=${seconds}; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}`;
type Session = { csrf: string; until: number };
const sessions = new Map<string, Session>();
const loginWindow = 5 * 60_000;
const loginFailures: number[] = [];

function sessionFor(request: IncomingMessage) {
  const values = (request.headers.cookie ?? '').split(';').map((part) => part.trim());
  const value = values.find((part) => part.startsWith(`${cookieName}=`));
  const id = value?.slice(cookieName.length + 1) ?? '';
  if (!/^[0-9a-f]{64}$/.test(id)) return;
  const session = sessions.get(id);
  if (!session) return;
  if (session.until <= Date.now()) {
    sessions.delete(id);
    return;
  }
  return { id, session };
}

function respond(response: ServerResponse, status: number, html: string) {
  response.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' });
  response.end(html);
}

function redirect(response: ServerResponse, target = '/') {
  response.writeHead(303, { Location: target });
  response.end();
}

async function readForm(request: IncomingMessage, byteLimit = 16_384) {
  if ((request.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase() !== 'application/x-www-form-urlencoded') {
    throw new InputError('Format de formulaire invalide.');
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > byteLimit) {
      request.resume();
      throw new InputError('Formulaire trop volumineux.');
    }
    chunks.push(chunk);
  }
  return new URLSearchParams(Buffer.concat(chunks, size).toString('utf8'));
}

const actionPath = /^\/workspaces\/([a-z][a-z0-9-]{0,29})\/(recover|resume|handoff|acknowledge|reissue|correct-email|branding)$/;

// The console theme is independent of the workspace being administered.
const shade = brandShades(gaiaNavy);
const consoleTheme = `:root {
  --accent: ${gaiaNavy};
  --accent-hover: ${shade('#1c3057')};
  --auth-gradient-top: ${shade('#e6ebf1')};
  --auth-gradient-middle: ${shade('#f3f5f8')};
  --sidebar-gradient-top: ${shade('#eef2f6')};
  --sidebar-gradient-bottom: ${shade('#f7f9fb')};
  --sidebar-divider: ${shade('#ebeef2')};
}
`;

const uiAssets = new URL('../../../packages/ui/public/', import.meta.url);
const typefaces = readFileSync(new URL('gaia-typefaces.css', uiAssets));
// Explicit public assets only; request paths never become filesystem paths.
const assets = new Map<string, { type: string; body: Buffer }>();
for (const [name, type, file] of [
  ['console.css', 'text/css; charset=utf-8', new URL('./console.css', import.meta.url)],
  ['gaia.svg', 'image/svg+xml', new URL('gaia.svg', uiAssets)],
  ['geist-variable.woff2', 'font/woff2', new URL('geist-variable.woff2', uiAssets)],
  ['outfit-variable.woff2', 'font/woff2', new URL('outfit-variable.woff2', uiAssets)],
] as const) {
  const source = readFileSync(file);
  const body = name === 'console.css' ? Buffer.concat([Buffer.from(consoleTheme), typefaces, source]) : source;
  assets.set(`/assets/${name}`, { type, body });
}

const server = createServer(async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  // Same-origin form navigation must preserve its Origin header.
  response.setHeader('Referrer-Policy', 'same-origin');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
  if (secure) response.setHeader('Strict-Transport-Security', 'max-age=31536000');
  const [path, query = ''] = request.url?.split('?') ?? [];
  const action = path?.match(actionPath);
  const auth = sessionFor(request);
  const view: InventoryView = new URLSearchParams(query).get('vue') === 'a-traiter' ? 'a-traiter' : 'tous';
  let form: URLSearchParams | undefined;
  try {
    const asset = path && assets.get(path);
    if (asset && (request.method === 'GET' || request.method === 'HEAD')) {
      response.writeHead(200, { 'Content-Type': asset.type, 'Content-Length': asset.body.length, 'Cache-Control': 'no-cache' });
      response.end(request.method === 'HEAD' ? undefined : asset.body);
      return;
    }
    if (request.method === 'GET' && path === '/') {
      respond(response, 200, auth ? dashboard(workspaces.list(), auth.session.csrf, undefined, view) : login());
      return;
    }
    if (request.method === 'GET' && path === '/workspaces/new') {
      respond(response, auth ? 200 : 401, auth ? newWorkspacePage(auth.session.csrf) : login('Connectez-vous pour accéder à cette action.'));
      return;
    }
    if (request.method === 'GET' && action?.[2] === 'branding') {
      if (!auth) {
        respond(response, 401, login('Connectez-vous pour accéder à cette action.'));
        return;
      }
      const { branding, confirmed } = await workspaces.readBranding(action[1]);
      respond(response, 200, brandingPage(action[1], auth.session.csrf, branding, confirmed));
      return;
    }
    if (request.method !== 'POST') {
      respond(response, 404, page('Page introuvable', '<p><a href="/">Retour à la console</a></p>'));
      return;
    }
    if (request.headers.origin !== configuredOrigin) {
      respond(response, 403, page('Requête refusée', '<p>Revenez à la console et réessayez.</p>'));
      return;
    }
    if (path === '/login') {
      if (auth) {
        redirect(response);
        return;
      }
      const credentials = await readForm(request);
      const now = Date.now();
      while (loginFailures.length && loginFailures[0] <= now - loginWindow) loginFailures.shift();
      if (loginFailures.length >= 12) {
        response.setHeader('Retry-After', Math.ceil((loginFailures[0] + loginWindow - now) / 1000));
        respond(response, 429, login('Trop de tentatives. Réessayez dans quelques minutes.'));
        return;
      }
      const validEmail = timingSafeEqual(emailDigest, digest((credentials.get('email') ?? '').trim().toLowerCase()));
      const validPassword = timingSafeEqual(passwordDigest, digest(credentials.get('password') ?? ''));
      if (!validEmail || !validPassword) {
        loginFailures.push(now);
        respond(response, 401, login('Adresse e-mail ou mot de passe incorrect.'));
        return;
      }
      loginFailures.length = 0;
      for (const [id, session] of sessions) if (session.until <= now) sessions.delete(id);
      if (sessions.size >= 32) {
        const oldest = sessions.keys().next().value;
        if (oldest) sessions.delete(oldest);
      }
      const id = randomBytes(32).toString('hex');
      sessions.set(id, { csrf: randomBytes(32).toString('hex'), until: now + sessionLifetime * 1000 });
      response.setHeader('Set-Cookie', sessionCookie(id, sessionLifetime));
      redirect(response);
      return;
    }
    if (!auth) {
      respond(response, 401, login('Connectez-vous pour accéder à cette action.'));
      return;
    }
    form = await readForm(request, path === '/workspaces' ? 32_768 : undefined);
    if (sessionFor(request)?.session !== auth.session ||
        !timingSafeEqual(digest(form.get('csrf') ?? ''), digest(auth.session.csrf))) {
      respond(response, 403, page('Requête refusée', '<p>Revenez à la console et réessayez.</p>'));
      return;
    }
    if (path === '/logout') {
      sessions.delete(auth.id);
      response.setHeader('Set-Cookie', sessionCookie('', 0));
      redirect(response);
      return;
    }
    if (path === '/workspaces') {
      const slug = workspaces.create(form);
      redirect(response, `/#espace-${encodeURIComponent(slug)}`);
      return;
    }
    if (!action) {
      respond(response, 404, page('Page introuvable', '<p><a href="/">Retour à la console</a></p>'));
      return;
    }
    const [, slug, operation] = action;
    if (operation === 'handoff') {
      respond(response, 200, handoffPage(slug, auth.session.csrf, workspaces.handoff(slug)));
      return;
    }
    if (operation === 'acknowledge') workspaces.acknowledge(slug);
    else if (operation === 'reissue' || operation === 'correct-email') {
      try {
        await workspaces.reissue(slug, operation === 'correct-email' ? form : undefined);
      } catch (error) {
        if (!(error instanceof InputError) || operation !== 'correct-email') throw error;
        const workspace = workspaces.reissuableWorkspace(slug);
        if (!workspace) throw error;
        respond(response, 400, correctEmailPage(workspace, auth.session.csrf, form.get('email') ?? '', error.message));
        return;
      }
    } else if (operation === 'branding') await workspaces.updateBranding(slug, form);
    else workspaces.resume(slug, operation === 'recover' ? form : undefined);
    redirect(response, `/#espace-${encodeURIComponent(slug)}`);
  } catch (error) {
    if (error instanceof InputError) {
      if (auth && path === '/workspaces' && form) {
        // Keep what the operator typed, except the CSRF token, so a refused creation can be corrected.
        const values = Object.fromEntries(['slug', 'name', 'logoUrl', 'color', 'email'].map((key) => [key, form?.get(key) ?? '']));
        respond(response, 400, newWorkspacePage(auth.session.csrf, error.message, values));
        return;
      }
      respond(response, 400, auth ? dashboard(workspaces.list(), auth.session.csrf, error.message) : login(error.message));
      return;
    }
    console.error('Erreur interne dans la console fournisseur.');
    respond(response, 500, page('La console est momentanément indisponible', '<p><a href="/">Retour à la console</a></p>'));
  }
});
server.requestTimeout = 15_000;
server.headersTimeout = 10_000;
server.listen(port, host, () => console.info('Console fournisseur Gaia disponible.'));
