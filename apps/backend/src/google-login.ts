import { createHash, createHmac, randomBytes } from 'node:crypto';
import { isGoogleLoginBrokerOrigin } from '@gaia/provisioning/broker-origin';
import { createAuthEndpoint } from 'better-auth/api';
import { setSessionCookie } from 'better-auth/cookies';
import { z } from 'zod';
import type { GoogleSession } from './auth.js';

export type GoogleLoginIdentity = { email: string; subject: string };
export type GoogleLogin = {
  start(proof: string): Promise<{ url: string; state: string }>;
  authorize(proof: string, state: string, browser: string): string;
  redeem(proof: string, state: string, handoff: string): Promise<GoogleLoginIdentity>;
};
const opaque = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const startSchema = z.object({ url: z.string().url(), state: opaque });
const identitySchema = z.object({ email: z.string().email(), subject: z.string().min(1) });

/**
 * Rewrites server-to-server broker requests in local development to go through
 * the Docker-bridge host relay while preserving the external brokerOrigin on URLs.
 */
export function devBrokerFetch(brokerOrigin: string, relayOrigin?: string, request: typeof fetch = fetch): typeof fetch {
  if (!relayOrigin) return request;
  let relay: URL;
  try { relay = new URL(relayOrigin); }
  catch { throw new Error('GAIA_DEV_GOOGLE_BROKER_RELAY must be an exact HTTP origin'); }
  if (relay.protocol !== 'http:' || relay.origin !== relayOrigin) {
    throw new Error('GAIA_DEV_GOOGLE_BROKER_RELAY must be an exact HTTP origin');
  }
  return (input, init) => {
    const target = typeof input === 'string'
      ? new URL(input)
      : input instanceof URL
        ? new URL(input.href)
        : new URL(input.url);
    if (target.origin !== brokerOrigin) return request(input, init);
    const forwarded = `${relay.origin}${target.pathname}${target.search}`;
    if (input instanceof Request) return request(new Request(forwarded, input), init);
    return request(forwarded, init);
  };
}

export function googleLoginBroker(brokerOrigin: string, origin: string, provisionSecret: string, request = fetch): GoogleLogin {
  if (!isGoogleLoginBrokerOrigin(brokerOrigin)) {
    throw new Error('GAIA_GOOGLE_LOGIN_BROKER_ORIGIN must be an exact HTTPS origin (HTTP only for local development)');
  }
  async function exchange(operation: 'start' | 'redeem', body: object) {
    const response = await request(`${brokerOrigin}/api/google/${operation}`, {
      method: 'POST', headers: { authorization: `Bearer ${provisionSecret}`, 'content-type': 'application/json' },
      body: JSON.stringify({ origin, ...body }), redirect: 'error', signal: AbortSignal.timeout(45_000),
    });
    if (!response.ok) throw new Error('Google login broker refused');
    return response.json();
  }
  return {
    async start(proof) {
      const start = startSchema.parse(await exchange('start', { proof }));
      if (start.url !== `${brokerOrigin}/api/google/authorize?state=${start.state}`) throw new Error('Invalid Google login broker URL');
      return start;
    },
    authorize(proof, state, browser) {
      const signature = createHmac('sha256', createHash('sha256').update(proof).digest())
        .update(state).update('\0').update(browser).digest('base64url');
      return `${brokerOrigin}/api/google/authorize?state=${state}&signature=${signature}`;
    },
    async redeem(proof, state, handoff) {
      return identitySchema.parse(await exchange('redeem', { proof, state, handoff }));
    },
  };
}

const challengeSchema = z.object({
  state: opaque, proof: opaque, token: opaque.optional(), expiresAt: z.number(), revision: z.number(),
});

export function googleLoginPlugin(store: {
  googleLoginSetting(): Promise<{ google: boolean; revision: number }>;
  previewInvitation(token: string): Promise<string | undefined>;
  googleSession(identity: GoogleLoginIdentity, revision: number, token?: string): Promise<GoogleSession | undefined>;
}, origin: string, secret: string, broker: GoogleLogin) {
  const cookieName = `${origin.startsWith('https:') ? '__Secure-' : ''}gaia-${createHash('sha256').update(origin).digest('hex').slice(0, 16)}-google-challenge`;
  const cookieSecret = createHmac('sha256', secret).update(`gaia-google-challenge\0${origin}`).digest('hex');
  const cookieOptions = { httpOnly: true, secure: origin.startsWith('https:'), sameSite: 'lax' as const, path: '/api/auth/google', maxAge: 600 };
  return {
    id: 'gaia-google-login',
    endpoints: {
      googleStart: createAuthEndpoint('/google/start', {
        method: 'POST', body: z.object({ token: opaque.optional() }),
      }, async (ctx) => {
        const setting = await store.googleLoginSetting();
        if (!setting.google) throw ctx.error(404, { code: 'google_login_disabled' });
        if (ctx.body.token && !await store.previewInvitation(ctx.body.token)) {
          throw ctx.error(404, { code: 'invalid_invitation' });
        }
        const proof = randomBytes(32).toString('base64url');
        let attempt;
        try { attempt = await broker.start(proof); }
        catch { throw ctx.error(503, { code: 'google_login_unavailable' }); }
        await ctx.setSignedCookie(cookieName, JSON.stringify({
          state: attempt.state, proof, token: ctx.body.token, revision: setting.revision, expiresAt: Date.now() + cookieOptions.maxAge * 1000,
        }), cookieSecret, cookieOptions);
        return ctx.json({ url: attempt.url });
      }),
      googleAuthorize: createAuthEndpoint('/google/authorize', {
        method: 'GET', query: z.object({ state: opaque, browser: opaque }),
      }, async (ctx) => {
        ctx.setHeader('Referrer-Policy', 'no-referrer');
        const raw = await ctx.getSignedCookie(cookieName, cookieSecret);
        let challenge: z.infer<typeof challengeSchema> | undefined;
        if (raw) {
          try { challenge = challengeSchema.parse(JSON.parse(raw)); } catch { /* invalid challenge */ }
        }
        const setting = await store.googleLoginSetting();
        if (!challenge || challenge.expiresAt <= Date.now() ||
          challenge.state !== ctx.query.state || !setting.google || setting.revision !== challenge.revision) {
          throw ctx.redirect(`${origin}/connexion?google=refused`);
        }
        throw ctx.redirect(broker.authorize(challenge.proof, challenge.state, ctx.query.browser));
      }),
      googleCallback: createAuthEndpoint('/google/callback', {
        method: 'GET', query: z.object({ handoff: opaque.optional(), state: opaque.optional() }),
      }, async (ctx) => {
        ctx.setHeader('Referrer-Policy', 'no-referrer');
        const raw = await ctx.getSignedCookie(cookieName, cookieSecret);
        let challenge: z.infer<typeof challengeSchema> | undefined;
        if (raw) {
          try { challenge = challengeSchema.parse(JSON.parse(raw)); } catch { /* invalid challenge */ }
        }
        const failure = `${origin}/connexion?google=refused`;
        if (!challenge || challenge.expiresAt <= Date.now() || ctx.query.state !== challenge.state) {
          throw ctx.redirect(failure);
        }
        // A stale callback from another tab must not cancel its replacement.
        ctx.setCookie(cookieName, '', { ...cookieOptions, maxAge: 0 });
        const refused = challenge.token ? `${origin}/invitation?google=refused` : failure;
        const setting = await store.googleLoginSetting();
        if (!ctx.query.handoff || !setting.google || setting.revision !== challenge.revision) throw ctx.redirect(refused);
        let identity: GoogleLoginIdentity;
        try { identity = await broker.redeem(challenge.proof, challenge.state, ctx.query.handoff); }
        catch { throw ctx.redirect(refused); }
        const authenticated = await store.googleSession(identity, challenge.revision, challenge.token);
        if (!authenticated) throw ctx.redirect(refused);
        await setSessionCookie(ctx, authenticated);
        throw ctx.redirect(origin);
      }),
    },
  };
}
