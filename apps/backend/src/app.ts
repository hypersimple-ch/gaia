import { createHash, timingSafeEqual } from 'node:crypto';
import { brandingUpdateInput, provisionInput } from '@gaia/provisioning';
import { googleToolsCapabilityUpdateInput } from '@gaia/provisioning/google-tools';
import { betterAuth } from 'better-auth';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { streamSSE } from 'hono/streaming';
import { createMiddleware } from 'hono/factory';
import type { Kysely } from 'kysely';
import { authOptions } from './auth.js';
import type { ChatStreamEvent, PrivateChat, SendResult } from './chat.js';
import { creditsStore, type CreditsStore } from './credits.js';
import { feedbackInput, feedbackSettingInput, feedbackStore } from './feedback.js';
import { googleLoginPlugin, type GoogleLogin } from './google-login.js';
import { googleToolsStore, registerGoogleToolsRoutes, type GoogleToolsBrokerClient } from './google-tools.js';
import { inferenceIdInput, inferenceStore, type InferenceStore } from './inference.js';
import {
  acceptanceInput, companyInvitationInput, invitationIdInput, invitationPreviewInput, reissueInput, rightsPatchInput,
  creditAlertIdInput, creditAlertInput, creditLimitsInput, creditCycleInput, creditAdjustmentInput,
  googleLoginSettingInput,
} from './input.js';
import { brandLogoFile, type LogoVariant } from './logo.js';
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

function adminResponse(context: Context, result: object | string | undefined, status: 200 | 201 = 200) {
  if (result === undefined) return context.body(null, 204);
  if (result === 'forbidden') return context.json({ error: result }, 403);
  if (result === 'not_found') return context.json({ error: result }, 404);
  if (typeof result === 'string') return context.json({ error: result }, 409);
  return context.json(result, status);
}

export function tenantApp(
  database: Kysely<TenantDatabase>,
  origin: string,
  authSecret: string,
  provisionSecret: string,
  google?: GoogleLogin,
  chat?: PrivateChat,
  deps?: { credits?: CreditsStore; inference?: InferenceStore; sessionCheckIntervalMs?: number; googleToolsBroker?: GoogleToolsBrokerClient },
) {
  const googleToolsBroker = deps?.googleToolsBroker;
  const store = tenantStore(database, origin, authSecret);
  const auth = betterAuth({
    ...authOptions(database, origin, authSecret),
    plugins: google ? [googleLoginPlugin(store, origin, authSecret, google)] : [],
  });
  const credits = deps?.credits ?? creditsStore(database);
  const feedback = feedbackStore(database);
  const googleTools = googleToolsStore(database, origin, authSecret, googleToolsBroker);
  // The keys of the pushed inference connections are encrypted with a secret of this instance, which the
  // supplier console does not hold.
  const inference = deps?.inference ?? inferenceStore(database, authSecret, { credits });
  const expectedAuthorization = createHash('sha256').update(`Bearer ${provisionSecret}`).digest();
  const limit = bodyLimit({ maxSize: 16 * 1024 });
  const app = new Hono<{ Variables: { adminId: string; chatUserId: string } }>();

  async function getSession(context: Context) {
    return auth.api.getSession({
      headers: context.req.raw.headers,
      query: { disableCookieCache: true, disableRefresh: true },
    });
  }

  app.use('*', async (context, next) => {
    context.header('Cache-Control', 'no-store');
    await next();
  });

  app.get('/api/branding', async (context) => context.json(await store.branding()));

  // The logo files of the espace (#232, #234), each at its own address. They are only ever shown as an image
  // or a CSS mask: served with a sandbox, nothing in them can run. The address carries the start of the hash
  // of the file: when it matches, the browser keeps the file for good; otherwise it asks again each time.
  for (const variant of ['logo', 'light-logo'] as const satisfies LogoVariant[]) {
    app.get(`/api/branding/${variant}`, async (context) => {
      const file = await brandLogoFile(database, variant);
      if (!file) return context.json({ error: 'not_found' }, 404);
      const etag = `"${file.sha256}"`;
      context.header('Cache-Control', context.req.query('v') === file.sha256.slice(0, 16)
        ? 'public, max-age=31536000, immutable' : 'no-cache');
      context.header('ETag', etag);
      context.header('Content-Security-Policy', "default-src 'none'; sandbox");
      context.header('X-Content-Type-Options', 'nosniff');
      context.header('Cross-Origin-Resource-Policy', 'same-origin');
      if (context.req.header('If-None-Match')?.split(',').some((tag) => tag.trim() === etag)) return context.body(null, 304);
      context.header('Content-Type', file.media_type);
      return context.body(new Uint8Array(file.content), 200);
    });
  }

  const requireProvisionBearer = createMiddleware(async (context, next) => {
    const authorization = context.req.header('Authorization');
    if (!authorization || !timingSafeEqual(createHash('sha256').update(authorization).digest(), expectedAuthorization)) {
      return context.json({ error: 'unauthorized' }, 401);
    }
    await next();
  });

  app.get('/api/auth/google/setting', requireProvisionBearer, async (context) => {
    if (!google) return context.json({ error: 'unavailable' }, 503);
    return context.json(await store.googleLoginSetting());
  });

  app.post('/api/auth/google/setting', requireProvisionBearer, limit, async (context) => {
    if (!google) return context.json({ error: 'unavailable' }, 503);
    const input = googleLoginSettingInput.safeParse(await jsonBody(context));
    if (!input.success) return context.json({ error: 'invalid_request' }, 400);
    const setting = await store.updateGoogleLoginSetting(input.data);
    return setting ? context.json(setting) : context.json({ error: 'setting_conflict' }, 409);
  });

  app.get('/api/google-tools/capabilities', requireProvisionBearer, async (context) =>
    context.json(await googleTools.capabilities()));

  app.put('/api/google-tools/capabilities', requireProvisionBearer, limit, async (context) => {
    const input = googleToolsCapabilityUpdateInput.safeParse(await jsonBody(context));
    if (!input.success) return context.json({ error: 'invalid_request' }, 400);
    const updated = await googleTools.updateCapability(input.data);
    if (updated === 'conflict') return context.json({ error: 'setting_conflict' }, 409);
    return context.json(updated);
  });

  // Whether the espace collects avis d’utilisateur (ticket #238): the applied state is answered.
  app.get('/api/feedback/setting', requireProvisionBearer, async (context) => context.json(await feedback.setting()));
  app.get('/api/feedback/provider', requireProvisionBearer, async (context) => context.json({ feedback: await feedback.list() }));
  app.put('/api/feedback/setting', requireProvisionBearer, limit, async (context) => {
    const input = feedbackSettingInput.safeParse(await jsonBody(context));
    if (!input.success) return context.json({ error: 'invalid_request' }, 400);
    const setting = await feedback.updateSetting(input.data);
    return setting ? context.json(setting) : context.json({ error: 'setting_conflict' }, 409);
  });

  // The apparence and its logos, sent together by the console (#232): two files of 1 Mo at most, in base64.
  app.patch('/api/branding', requireProvisionBearer, bodyLimit({ maxSize: 3 * 1024 * 1024 }), async (context) => {
    const input = brandingUpdateInput.safeParse(await jsonBody(context));
    if (!input.success) return context.json({ error: 'invalid_request' }, 400);
    const branding = await store.updateBranding(input.data);
    if (branding === 'invalid_logo') return context.json({ error: branding }, 400);
    if (branding === 'branding_conflict') return context.json({ error: branding }, 409);
    return context.json(branding);
  });

  app.post('/api/provision', requireProvisionBearer, limit, async (context) => {
    const input = provisionInput.safeParse(await jsonBody(context));
    if (!input.success) return context.json({ error: 'invalid_request' }, 400);
    const invitation = await store.provision(input.data);
    if (!invitation) return context.json({ error: 'provisioning_conflict' }, 409);
    return context.json(invitation);
  });

  app.post('/api/credits/initialize', requireProvisionBearer, limit, async (context) => {
    const input = creditCycleInput.safeParse(await jsonBody(context));
    if (!input.success) return context.json({ error: 'invalid_request' }, 400);
    const result = await credits.initialize(input.data);
    if (result === 'invalid_cycle') return context.json({ error: result }, 400);
    return adminResponse(context, result);
  });

  app.get('/api/credits/provider', requireProvisionBearer, async (context) =>
    context.json(await credits.providerView()));

  // Inference connections pushed by the supplier console: the key is written and never read back.
  app.get('/api/inference/connections', requireProvisionBearer, async (context) =>
    context.json({ connections: await inference.connections() }));
  app.get('/api/inference/connections/:id', requireProvisionBearer, async (context) => {
    const id = inferenceIdInput.safeParse(context.req.param('id'));
    const connection = id.success && await inference.connection(id.data);
    return connection ? context.json(connection) : context.json({ error: 'not_found' }, 404);
  });
  app.put('/api/inference/connections/:id', requireProvisionBearer, limit, async (context) => {
    const id = inferenceIdInput.safeParse(context.req.param('id'));
    if (!id.success) return context.json({ error: 'invalid_request' }, 400);
    const result = await inference.pushConnection(id.data, await jsonBody(context));
    if (result === 'invalid_request') return context.json({ error: result }, 400);
    if (result === 'endpoint_immutable') return context.json({ error: result }, 409);
    return context.json(result);
  });
  app.post('/api/inference/connections/:id/disable', requireProvisionBearer, async (context) => {
    const id = inferenceIdInput.safeParse(context.req.param('id'));
    if (!id.success) return context.json({ error: 'invalid_request' }, 400);
    const result = await inference.disableConnection(id.data);
    if (result === 'not_found') return context.json({ error: 'not_found' }, 404);
    return context.json(result);
  });
  app.get('/api/inference/routes', requireProvisionBearer, async (context) =>
    context.json({ routes: await inference.routes() }));
  app.get('/api/inference/routes/:id', requireProvisionBearer, async (context) => {
    const id = inferenceIdInput.safeParse(context.req.param('id'));
    const route = id.success && await inference.route(id.data);
    return route ? context.json(route) : context.json({ error: 'not_found' }, 404);
  });
  app.put('/api/inference/routes/:id', requireProvisionBearer, limit, async (context) => {
    const id = inferenceIdInput.safeParse(context.req.param('id'));
    if (!id.success) return context.json({ error: 'invalid_request' }, 400);
    const result = await inference.pushRoute(id.data, await jsonBody(context));
    if (result === 'invalid_request') return context.json({ error: result }, 400);
    if (result === 'connection_not_found' || result === 'name_conflict' || result === 'revision_conflict') return context.json({ error: result }, 409);
    return context.json(result);
  });
  // The conversational settings of the chat assignments (ticket #213): descriptions, default and fallback
  // order, by route id. Only chat assignments are named; the applied state is returned.
  app.get('/api/inference/chat-catalogue', requireProvisionBearer, async (context) =>
    context.json(await inference.chatSettings()));
  app.put('/api/inference/chat-catalogue', requireProvisionBearer, limit, async (context) => {
    const result = await inference.pushChatSettings(await jsonBody(context));
    if (result === 'invalid_request') return context.json({ error: result }, 400);
    return context.json(result);
  });

  app.post('/api/credits/adjust', requireProvisionBearer, limit, async (context) => {
    const input = creditAdjustmentInput.safeParse(await jsonBody(context));
    if (!input.success) return context.json({ error: 'invalid_request' }, 400);
    return adminResponse(context, await credits.adjust(input.data));
  });

  app.post('/api/invitations/first/reissue', requireProvisionBearer, limit, async (context) => {
    const text = await context.req.text();
    const input = text ? reissueInput.safeParse(await jsonBody(context, text)) : undefined;
    if (input && !input.success) return context.json({ error: 'invalid_request' }, 400);
    const invitation = await store.reissueFirstInvitation(input?.data.email);
    if (!invitation) return context.json({ error: 'invitation_reissue_conflict' }, 409);
    return context.json(invitation);
  });

  const requireSameOrigin = createMiddleware(async (context, next) => {
    const requestOrigin = context.req.header('Origin');
    if (requestOrigin && requestOrigin !== origin) return context.json({ error: 'forbidden_origin' }, 403);
    await next();
  });

  app.post('/api/invitations/preview', limit, requireSameOrigin, async (context) => {
    const input = invitationPreviewInput.safeParse(await jsonBody(context));
    if (!input.success) return context.json({ error: 'invalid_request' }, 400);
    const email = await store.previewInvitation(input.data.token);
    if (email === undefined) return context.json({ error: 'invalid_invitation' }, 404);
    return context.json({ email });
  });

  app.post('/api/invitations/accept', limit, requireSameOrigin, async (context) => {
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
  app.get('/api/auth/methods', async (context) =>
    context.json({ google: !!google && (await store.googleLoginSetting()).google }));
  if (google) {
    app.post('/api/auth/google/start', limit, requireSameOrigin, (context) => auth.handler(context.req.raw));
    app.get('/api/auth/google/authorize', limit, (context) => auth.handler(context.req.raw));
    app.get('/api/auth/google/callback', (context) => auth.handler(context.req.raw));
  }

  app.get('/api/me', async (context) => {
    const session = await getSession(context);
    const member = session && await store.rightsFor(session.user.id);
    if (!session || !member) return context.json({ error: 'unauthorized' }, 401);
    // Whether the espace collects avis d’utilisateur: the application shows « Donner votre avis » or not.
    return context.json({ email: session.user.email, ...member, feedbackEnabled: (await feedback.setting()).enabled });
  });

  registerGoogleToolsRoutes(app, {
    googleTools,
    googleToolsBroker,
    origin,
    authSecret,
    limit,
    requireSameOrigin,
    getSession,
    hasMembership: async (userId) => Boolean(await store.rightsFor(userId)),
  });

  // An avis d’utilisateur, from a member or an administrateur d’entreprise. Nobody reads one back here: the
  // administration channel alone lists them (GET /api/feedback/provider).
  app.post('/api/feedback', requireSameOrigin, limit, async (context) => {
    const session = await getSession(context);
    if (!session) return context.json({ error: 'unauthorized' }, 401);
    const input = feedbackInput.safeParse(await jsonBody(context));
    if (!input.success) return context.json({ error: 'invalid_request' }, 400);
    const result = await feedback.send(session.user.id, input.data);
    if (result === 'unauthorized') return context.json({ error: result }, 401);
    if (result === 'feedback_disabled') return context.json({ error: result }, 409);
    return context.body(null, 204);
  });

  app.get('/api/credits/me', async (context) => {
    const session = await getSession(context);
    const summary = session && await credits.ownView(session.user.id);
    if (!summary) return context.json({ error: 'unauthorized' }, 401);
    return context.json(summary);
  });

  app.put('/api/credits/alerts/:id/acknowledge', requireSameOrigin, limit, async (context) => {
    const session = await getSession(context);
    if (!session) return context.json({ error: 'unauthorized' }, 401);
    const id = creditAlertIdInput.safeParse(context.req.param('id'));
    const input = creditAlertInput.safeParse(await jsonBody(context));
    if (!id.success || !input.success) return context.json({ error: 'invalid_request' }, 400);
    const result = await credits.acknowledge(session.user.id, id.data, input.data.scope);
    if (result === 'unauthorized') return context.json({ error: result }, 401);
    return adminResponse(context, result);
  });

  const requireChatMember = createMiddleware<{ Variables: { chatUserId: string } }>(async (context, next) => {
    const session = await getSession(context);
    if (!session || !await store.rightsFor(session.user.id)) return context.json({ error: 'unauthorized' }, 401);
    if (!chat) return context.json({ error: 'unavailable' }, 503);
    context.set('chatUserId', session.user.id);
    await next();
  });
  const chatMessageLimit = bodyLimit({ maxSize: 128 * 1024 });
  const chatOptionKeys = ['requestId', 'variantId', 'editId', 'regenerateId'] as const;
  function parseChatMessageInput(input: unknown, allowedKeys: readonly (typeof chatOptionKeys)[number][]) {
    if (!input || typeof input !== 'object' || Array.isArray(input) || !('message' in input) || typeof input.message !== 'string' ||
      input.message.length > 100_000 || ('model' in input && (typeof input.model !== 'string' || input.model.length > 120 || !input.model))) return undefined;
    const options: { requestId?: string; variantId?: string; editId?: string; regenerateId?: string; model?: string } = {};
    if ('model' in input) options.model = input.model as string;
    for (const key of chatOptionKeys) {
      if (key in input) {
        if (!allowedKeys.includes(key)) return undefined;
        const value = (input as Record<string, unknown>)[key];
        if (typeof value !== 'string' || !/^[0-9a-f-]{36}$/i.test(value)) return undefined;
        options[key] = value;
      }
    }
    if (options.editId && options.regenerateId || !options.regenerateId && !input.message.trim()) return undefined;
    return { message: input.message, options };
  }
  function chatErrorResponse(context: Context, result: Exclude<SendResult, 'accepted'>) {
    return context.json({ error: result }, result === 'not_found' ? 404 : result === 'unavailable' || result === 'context_incompatible' ? 503 : result === 'invalid_request' ? 400 : 409);
  }
  app.use('/api/chat/*', requireSameOrigin, requireChatMember);
  app.use('/api/agent-controller/gaia-chat/sessions/*', requireSameOrigin, requireChatMember);
  app.get('/api/chat/models', async context => context.json(await inference.chatModels()));
  app.get('/api/chat/threads', async context => context.json(await chat!.list(context.get('chatUserId'), context.req.query('q'))));
  app.post('/api/chat/threads', chatMessageLimit, async context => {
    const parsed = parseChatMessageInput(await jsonBody(context), ['requestId']);
    if (!parsed) return context.json({ error: 'invalid_request' }, 400);
    const result = await chat!.createAndSend(context.get('chatUserId'), parsed.message, parsed.options);
    if (result.status === 'accepted') return context.json({ id: result.id, status: 'running' }, 202);
    return chatErrorResponse(context, result.status);
  });
  app.delete('/api/chat/threads', async context => {
    await chat!.remove(context.get('chatUserId'));
    return context.body(null, 204);
  });
  app.delete('/api/chat/threads/:id', async context =>
    await chat!.remove(context.get('chatUserId'), context.req.param('id')) ? context.body(null, 204) : context.json({ error: 'not_found' }, 404));
  app.patch('/api/chat/threads/:id', limit, async context => {
    const input = await jsonBody(context);
    if (!input || typeof input !== 'object' || !('title' in input) || typeof input.title !== 'string' || !input.title.trim() || input.title.trim().length > 160) {
      return context.json({ error: 'invalid_request' }, 400);
    }
    const result = await chat!.rename(context.get('chatUserId'), context.req.param('id'), input.title.trim());
    return result === 'accepted' ? context.body(null, 204) : context.json({ error: result }, result === 'not_found' ? 404 : 409);
  });
  app.get('/api/chat/threads/:id', async context => {
    const thread = await chat!.read(context.get('chatUserId'), context.req.param('id'));
    return thread ? context.json(thread) : context.json({ error: 'not_found' }, 404);
  });
  app.post('/api/chat/threads/:id/variants/:variantId/select', async context => {
    const result = await chat!.selectVariant(context.get('chatUserId'), context.req.param('id'), context.req.param('variantId'));
    return result === 'accepted' ? context.body(null, 204) : context.json({ error: result }, result === 'not_found' ? 404 : 409);
  });
  const sessionCheckIntervalMs = deps?.sessionCheckIntervalMs ?? 1_000;
  app.get('/api/chat/threads/:id/events', async context => {
    const userId = context.get('chatUserId');
    const id = context.req.param('id');
    const queue: ChatStreamEvent[] = [];
    let notify: (() => void) | undefined;
    let closed = false;
    const wake = () => {
      const fn = notify;
      notify = undefined;
      fn?.();
    };
    const sub = await chat!.subscribe(
      userId,
      id,
      event => {
        if (closed) return;
        queue.push(event);
        if (event.event === 'snapshot' && event.data.status !== 'running') {
          closed = true;
        }
        wake();
      },
      () => {
        closed = true;
        wake();
      },
    );
    if (!sub) return context.json({ error: 'not_found' }, 404);

    return streamSSE(context, async stream => {
      let aborted = stream.aborted;
      let revoked = false;
      let checking = false;
      let timer: ReturnType<typeof setInterval> | undefined;
      stream.onAbort(() => {
        aborted = true;
        closed = true;
        wake();
      });
      try {
        if (!aborted) {
          await stream.writeSSE({ event: 'snapshot', data: JSON.stringify(sub.initial) });
          if (sub.initial.discarded) {
            await sub.acknowledgeDiscarded?.();
          }
        }
        if (sub.initial.status !== 'running' || aborted || revoked) return;

        timer = setInterval(() => {
          if (checking || aborted || closed || revoked) return;
          checking = true;
          void (async () => {
            try {
              const session = await getSession(context);
              if (session?.user.id !== userId || !await store.rightsFor(userId)) {
                revoked = true;
                closed = true;
                wake();
              }
            } catch {
              revoked = true;
              closed = true;
              wake();
            } finally {
              checking = false;
            }
          })();
        }, sessionCheckIntervalMs);
        timer.unref();

        while (!aborted && !revoked) {
          while (queue.length > 0 && !aborted && !revoked) {
            const next = queue.shift()!;
            await stream.writeSSE({ event: next.event, data: JSON.stringify(next.data) });
            if (next.event === 'snapshot' && next.data.status !== 'running') {
              if (next.data.discarded) {
                await sub.acknowledgeDiscarded?.();
              }
              return;
            }
          }
          if (closed || aborted || revoked) break;
          await new Promise<void>(resolve => {
            notify = resolve;
          });
        }
      } finally {
        if (timer) clearInterval(timer);
        sub.unsubscribe();
      }
    });
  });
  app.post('/api/agent-controller/gaia-chat/sessions/:id/messages', chatMessageLimit, async context => {
    const parsed = parseChatMessageInput(await jsonBody(context), chatOptionKeys);
    if (!parsed) return context.json({ error: 'invalid_request' }, 400);
    const result = await chat!.send(context.get('chatUserId'), context.req.param('id'), parsed.message, parsed.options);
    if (result === 'accepted') return context.json({ status: 'running' }, 202);
    return chatErrorResponse(context, result);
  });
  app.post('/api/agent-controller/gaia-chat/sessions/:id/abort', async context => {
    return await chat!.stop(context.get('chatUserId'), context.req.param('id'))
      ? context.body(null, 204) : context.json({ error: 'not_found' }, 404);
  });

  app.use('/api/admin/*', requireSameOrigin, async (context, next) => {
    const session = await getSession(context);
    if (!session) return context.json({ error: 'unauthorized' }, 401);
    const member = await store.rightsFor(session.user.id);
    if (member?.role !== 'admin') return context.json({ error: 'forbidden' }, 403);
    context.set('adminId', session.user.id);
    await next();
  });

  app.get('/api/admin/users', async (context) =>
    adminResponse(context, await store.users(context.get('adminId'))));

  app.post('/api/admin/invitations', limit, async (context) => {
    const input = companyInvitationInput.safeParse(await jsonBody(context));
    if (!input.success) return context.json({ error: 'invalid_request' }, 400);
    return adminResponse(context, await store.createInvitation(context.get('adminId'), input.data), 201);
  });

  app.patch('/api/admin/invitations/:id', limit, async (context) => {
    const id = invitationIdInput.safeParse(context.req.param('id'));
    if (!id.success) return context.json({ error: 'not_found' }, 404);
    const input = rightsPatchInput.safeParse(await jsonBody(context));
    if (!input.success) return context.json({ error: 'invalid_request' }, 400);
    return adminResponse(context, await store.changeInvitationRights(context.get('adminId'), id.data, input.data));
  });

  app.post('/api/admin/invitations/:id/resend', limit, async (context) => {
    const id = invitationIdInput.safeParse(context.req.param('id'));
    if (!id.success) return context.json({ error: 'not_found' }, 404);
    return adminResponse(context, await store.resendInvitation(context.get('adminId'), id.data));
  });

  app.delete('/api/admin/invitations/:id', async (context) => {
    const id = invitationIdInput.safeParse(context.req.param('id'));
    if (!id.success) return context.json({ error: 'not_found' }, 404);
    return adminResponse(context, await store.cancelInvitation(context.get('adminId'), id.data));
  });

  app.patch('/api/admin/members/:id', limit, async (context) => {
    const input = rightsPatchInput.safeParse(await jsonBody(context));
    if (!input.success) return context.json({ error: 'invalid_request' }, 400);
    return adminResponse(context, await store.changeMemberRights(context.get('adminId'), context.req.param('id'), input.data));
  });

  app.get('/api/admin/credits', async (context) =>
    adminResponse(context, await credits.adminView(context.get('adminId'))));

  app.get('/api/admin/credits/alert', async (context) =>
    adminResponse(context, await credits.companyAlert(context.get('adminId'))));

  app.put('/api/admin/credits/limits', limit, async (context) => {
    const input = creditLimitsInput.safeParse(await jsonBody(context));
    if (!input.success) return context.json({ error: 'invalid_request' }, 400);
    return adminResponse(context, await credits.setLimits(context.get('adminId'), input.data));
  });

  app.get('/api/admin/journal', async (context) =>
    adminResponse(context, await store.journal(context.get('adminId'))));

  return Object.assign(app, { googleTools });
}
