import { brandShades, gaiaNavy } from '@gaia/provisioning/appearance';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { openProviderAccess } from './access.ts';
import { brandingPage, correctEmailPage, dashboard, handoffPage, login, newWorkspacePage, page } from './views.ts';
import type { InventoryView } from './views.ts';
import { InputError, openWorkspaces } from './workspaces.ts';

const access = openProviderAccess();
const port = Number(process.env.PORT ?? '3100');
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT doit être un port TCP valide.');
const host = process.env.GAIA_PROVIDER_HOST ?? '127.0.0.1';
const workspaces = openWorkspaces();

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
  if (access.secure) response.setHeader('Strict-Transport-Security', 'max-age=31536000');
  const [path, query = ''] = request.url?.split('?') ?? [];
  const action = path?.match(actionPath);
  const cookie = request.headers.cookie;
  const auth = access.sessionFor(cookie);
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
    if (request.headers.origin !== access.origin) {
      respond(response, 403, page('Requête refusée', '<p>Revenez à la console et réessayez.</p>'));
      return;
    }
    if (path === '/login') {
      if (auth) {
        redirect(response);
        return;
      }
      const result = access.signIn(await readForm(request));
      if (result.status === 429) {
        response.setHeader('Retry-After', result.retryAfter);
        respond(response, 429, login('Trop de tentatives. Réessayez dans quelques minutes.'));
        return;
      }
      if (result.status === 401) {
        respond(response, 401, login('Adresse e-mail ou mot de passe incorrect.'));
        return;
      }
      response.setHeader('Set-Cookie', result.cookie);
      redirect(response);
      return;
    }
    if (!auth) {
      respond(response, 401, login('Connectez-vous pour accéder à cette action.'));
      return;
    }
    form = await readForm(request, path === '/workspaces' ? 32_768 : undefined);
    if (!access.validForm(cookie, auth.session, form)) {
      respond(response, 403, page('Requête refusée', '<p>Revenez à la console et réessayez.</p>'));
      return;
    }
    if (path === '/logout') {
      response.setHeader('Set-Cookie', access.signOut(auth.id));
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
