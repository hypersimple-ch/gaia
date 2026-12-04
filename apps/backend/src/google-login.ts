import { createHash, createHmac, randomBytes } from 'node:crypto';
import { createAuthEndpoint } from 'better-auth/api';
import { setSessionCookie } from 'better-auth/cookies';
import { CodeChallengeMethod, OAuth2Client } from 'google-auth-library';
import { z } from 'zod';

export type GoogleLoginIdentity = { email: string; subject: string };
export type GoogleLogin = {
  authorizationUrl(input: { state: string; nonce: string; challenge: string }): string;
  identity(input: { code: string; verifier: string; nonce: string }): Promise<GoogleLoginIdentity>;
};

export function googleLogin(origin: string, clientId: string, clientSecret: string): GoogleLogin {
  const redirectUri = `${origin}/api/auth/google/callback`;
  const client = new OAuth2Client(clientId, clientSecret, redirectUri);
  return {
    authorizationUrl({ state, nonce, challenge }) {
      const url = new URL(client.generateAuthUrl({
        scope: ['openid', 'email'], state, code_challenge: challenge, code_challenge_method: CodeChallengeMethod.S256,
      }));
      url.searchParams.set('nonce', nonce);
      return url.href;
    },
    async identity({ code, verifier, nonce }) {
      const { tokens } = await client.getToken({ code, codeVerifier: verifier, redirect_uri: redirectUri });
      if (!tokens.id_token) throw new Error('Google login did not return an ID token');
      const ticket = await client.verifyIdToken({ idToken: tokens.id_token, audience: clientId });
      const claims = ticket.getPayload();
      if (!claims?.sub || !claims.email || claims.email_verified !== true || claims.nonce !== nonce) {
        throw new Error('Google login identity was not verified');
      }
      return { email: claims.email.trim().toLowerCase(), subject: claims.sub };
    },
  };
}

const random = () => randomBytes(32).toString('base64url');
const challengeSchema = z.object({
  state: z.string(), nonce: z.string(), verifier: z.string(), token: z.string().optional(), expiresAt: z.number(),
});

export function googleLoginPlugin(store: {
  previewInvitation(token: string): Promise<string | undefined>;
  accept(token: string, identity: GoogleLoginIdentity): Promise<string | false>;
  googleMember(subject: string): Promise<string | undefined>;
}, origin: string, secret: string, provider: GoogleLogin) {
  const cookieName = `${origin.startsWith('https:') ? '__Secure-' : ''}gaia-${createHash('sha256').update(origin).digest('hex').slice(0, 16)}-google-challenge`;
  const cookieSecret = createHmac('sha256', secret).update(`gaia-google-challenge\0${origin}`).digest('hex');
  const cookieOptions = { httpOnly: true, secure: origin.startsWith('https:'), sameSite: 'lax' as const, path: '/api/auth/google', maxAge: 600 };
  return {
    id: 'gaia-google-login',
    endpoints: {
      googleStart: createAuthEndpoint('/google/start', {
        method: 'POST', body: z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/).optional() }),
      }, async (ctx) => {
        if (ctx.body.token && !await store.previewInvitation(ctx.body.token)) {
          return ctx.json({ error: 'invalid_invitation' }, { status: 404 });
        }
        const state = random();
        const nonce = random();
        const verifier = random();
        await ctx.setSignedCookie(cookieName, JSON.stringify({
          state, nonce, verifier, token: ctx.body.token, expiresAt: Date.now() + cookieOptions.maxAge * 1000,
        }), cookieSecret, cookieOptions);
        return ctx.json({ url: provider.authorizationUrl({ state, nonce, challenge: createHash('sha256').update(verifier).digest('base64url') }) });
      }),
      googleCallback: createAuthEndpoint('/google/callback', {
        method: 'GET', query: z.object({ code: z.string().optional(), state: z.string().optional(), error: z.string().optional() }),
      }, async (ctx) => {
        const raw = await ctx.getSignedCookie(cookieName, cookieSecret);
        let challenge: z.infer<typeof challengeSchema> | undefined;
        if (raw) {
          try { challenge = challengeSchema.parse(JSON.parse(raw)); } catch { /* invalid challenge */ }
        }
        const failure = `${origin}/connexion?google=refused`;
        if (!challenge || challenge.expiresAt <= Date.now() || ctx.query.state !== challenge.state) {
          throw ctx.redirect(failure);
        }
        // Only a callback matching the stored state consumes the challenge: a stale callback
        // from another tab must not cancel the sign-in that replaced it.
        ctx.setCookie(cookieName, '', { ...cookieOptions, maxAge: 0 });
        const refused = challenge.token
          ? `${origin}/invitation?google=refused#token=${challenge.token}`
          : failure;
        if (!ctx.query.code || ctx.query.error) throw ctx.redirect(refused);
        let identity: GoogleLoginIdentity;
        try { identity = await provider.identity({ code: ctx.query.code, verifier: challenge.verifier, nonce: challenge.nonce }); }
        catch { throw ctx.redirect(refused); }
        const id = challenge.token ? await store.accept(challenge.token, identity) : await store.googleMember(identity.subject);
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
