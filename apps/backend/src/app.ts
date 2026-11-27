import { createHash, timingSafeEqual } from 'node:crypto';
import { brandingInput, provisionInput } from '@gaia/provisioning';
import { betterAuth } from 'better-auth';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { createMiddleware } from 'hono/factory';
import type { Kysely } from 'kysely';
import { authOptions } from './auth.js';
import { acceptanceInput, invitationPreviewInput, reissueInput } from './input.js';
import { tenantStore, type TenantDatabase } from './store.js';

async function jsonBody(context: Context, text?: string): Promise<unknown> {
  const mediaType = context.req.header('Content-Type')?.split(';', 1)[0]?.trim().toLowerCase();
  if (mediaType !== 'application/json') return undefined;
  try {
    return text === undefined ? await context.req.json() : JSON.parse(text);
  } catch {
    return undefined;
  }
}

export function tenantApp(database: Kysely<TenantDatabase>, origin: string, authSecret: string, provisionSecret: string) {
  const auth = betterAuth(authOptions(database, origin, authSecret));
  const store = tenantStore(database, origin, authSecret);
  const expectedAuthorization = createHash('sha256').update(`Bearer ${provisionSecret}`).digest();
  const limit = bodyLimit({ maxSize: 16 * 1024 });
  const app = new Hono();

  app.use('*', async (context, next) => {
    context.header('Cache-Control', 'no-store');
    await next();
  });

  app.get('/api/branding', async (context) => context.json(await store.branding()));

  const requireProvisionBearer = createMiddleware(async (context, next) => {
    const authorization = context.req.header('Authorization');
    if (!authorization || !timingSafeEqual(createHash('sha256').update(authorization).digest(), expectedAuthorization)) {
      return context.json({ error: 'unauthorized' }, 401);
    }
    await next();
  });

  app.patch('/api/branding', requireProvisionBearer, limit, async (context) => {
    const input = brandingInput.safeParse(await jsonBody(context));
    if (!input.success) return context.json({ error: 'invalid_request' }, 400);
    const branding = await store.updateBranding(input.data);
    if (!branding) return context.json({ error: 'branding_conflict' }, 409);
    return context.json(branding);
  });

  app.post('/api/provision', requireProvisionBearer, limit, async (context) => {
    const input = provisionInput.safeParse(await jsonBody(context));
    if (!input.success) return context.json({ error: 'invalid_request' }, 400);
    const invitation = await store.provision(input.data);
    if (!invitation) return context.json({ error: 'provisioning_conflict' }, 409);
    return context.json(invitation);
  });

  app.post('/api/invitations/first/reissue', requireProvisionBearer, limit, async (context) => {
    const text = await context.req.text();
    const input = text ? reissueInput.safeParse(await jsonBody(context, text)) : undefined;
    if (input && !input.success) return context.json({ error: 'invalid_request' }, 400);
    const invitation = await store.reissueFirstInvitation(input?.data.email);
    if (!invitation) return context.json({ error: 'invitation_reissue_conflict' }, 409);
    return context.json(invitation);
  });

  const requireInvitationOrigin = createMiddleware(async (context, next) => {
    const requestOrigin = context.req.header('Origin');
    if (requestOrigin && requestOrigin !== origin) return context.json({ error: 'forbidden_origin' }, 403);
    await next();
  });

  app.post('/api/invitations/preview', limit, requireInvitationOrigin, async (context) => {
    const input = invitationPreviewInput.safeParse(await jsonBody(context));
    if (!input.success) return context.json({ error: 'invalid_request' }, 400);
    const email = await store.previewInvitation(input.data.token);
    if (email === undefined) return context.json({ error: 'invalid_invitation' }, 404);
    return context.json({ email });
  });

  app.post('/api/invitations/accept', limit, requireInvitationOrigin, async (context) => {
    const input = acceptanceInput.safeParse(await jsonBody(context));
    if (!input.success) return context.json({ error: 'invalid_request' }, 400);
    if (!await store.accept(input.data.token, input.data.password)) {
      return context.json({ error: 'invalid_invitation' }, 404);
    }
    return context.body(null, 204);
  });

  // Explicitly allow only the public Better Auth operations used by this tenant.
  app.post('/api/auth/sign-in/email', limit, (context) => auth.handler(context.req.raw));
  app.post('/api/auth/sign-out', limit, (context) => auth.handler(context.req.raw));

  app.get('/api/me', async (context) => {
    const session = await auth.api.getSession({
      headers: context.req.raw.headers,
      query: { disableCookieCache: true, disableRefresh: true },
    });
    const role = session && await store.roleFor(session.user.id);
    if (!session || !role) return context.json({ error: 'unauthorized' }, 401);
    return context.json({ email: session.user.email, role });
  });

  return app;
}
