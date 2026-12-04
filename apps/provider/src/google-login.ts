import { CodeChallengeMethod, OAuth2Client } from 'google-auth-library';
import type { GoogleLogin } from './google-broker.ts';

export function googleLogin(origin: string, clientId: string, clientSecret: string): GoogleLogin {
  const redirectUri = `${origin}/api/google/callback`;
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
