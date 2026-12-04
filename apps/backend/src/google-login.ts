import { createHash, createHmac, randomBytes } from 'node:crypto';
import { createAuthEndpoint } from 'better-auth/api';
import { setSessionCookie } from 'better-auth/cookies';
import { z } from 'zod';

export type GoogleLoginIdentity = { email: string; subject: string };
export type GoogleLogin = {
  start(proof: string): Promise<{ url: string; state: string }>;
  redeem(proof: string, state: string, handoff: string): Promise<GoogleLoginIdentity>;
};
const opaque = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const startSchema = z.object({ url: z.string().url(), state: opaque });
const identitySchema = z.object({ email: z.string().email(), subject: z.string().min(1) });

export function googleLoginBroker(brokerOrigin: string, origin: string, provisionSecret: string, request = fetch): GoogleLogin {
  const broker = new URL(brokerOrigin);
  if (broker.origin !== brokerOrigin || (broker.protocol !== 'https:' && !(broker.protocol === 'http:' && (broker.hostname === 'localhost' || broker.hostname === '127.0.0.1' || broker.hostname.endsWith('.localhost'))))) {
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
  accept(token: string, identity: GoogleLoginIdentity, revision: number): Promise<string | false>;
  googleMember(subject: string, revision: number): Promise<string | undefined>;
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
        if (!setting.google) return ctx.json({ error: 'google_login_disabled' }, { status: 404 });
        if (ctx.body.token && !await store.previewInvitation(ctx.body.token)) {
          return ctx.json({ error: 'invalid_invitation' }, { status: 404 });
        }
        const proof = randomBytes(32).toString('base64url');
        let attempt;
        try { attempt = await broker.start(proof); }
        catch { return ctx.json({ error: 'google_login_unavailable' }, { status: 503 }); }
        await ctx.setSignedCookie(cookieName, JSON.stringify({
          state: attempt.state, proof, token: ctx.body.token, revision: setting.revision, expiresAt: Date.now() + cookieOptions.maxAge * 1000,
        }), cookieSecret, cookieOptions);
        return ctx.json({ url: attempt.url });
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
        const id = challenge.token ? await store.accept(challenge.token, identity, challenge.revision) : await store.googleMember(identity.subject, challenge.revision);
        if (!id) throw ctx.redirect(refused);
        const user = await ctx.context.internalAdapter.findUserById(id);
        if (!user) throw ctx.redirect(failure);
        const session = await ctx.context.internalAdapter.createSession(id);
        if (!session) throw ctx.redirect(failure);
        await setSessionCookie(ctx, { session, user });
        throw ctx.redirect(origin);
      }),
    },
  };
}
