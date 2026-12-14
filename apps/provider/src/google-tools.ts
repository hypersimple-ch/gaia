import { normalizeGoogleScope } from '@gaia/provisioning/google-tools';
import { CodeChallengeMethod, OAuth2Client, type OAuth2ClientOptions } from 'google-auth-library';
import { GoogleToolsRevokedError, type GoogleToolsClient } from './google-tools-broker.ts';

function isInvalidGrant(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { message?: unknown; response?: { data?: { error?: unknown } } };
  if (candidate.response?.data?.error === 'invalid_grant') return true;
  return typeof candidate.message === 'string' && candidate.message.includes('invalid_grant');
}

function parseScopes(raw: string | undefined, fallback: string[] = []): string[] {
  if (!raw) return fallback;
  return raw.split(/\s+/).map((scope) => normalizeGoogleScope(scope.trim())).filter(Boolean);
}

export function googleToolsClient(
  origin: string,
  clientId: string,
  clientSecret: string,
  transport?: OAuth2ClientOptions['transporterOptions'],
): GoogleToolsClient {
  const redirectUri = `${origin}/api/google-tools/callback`;

  function makeClient() {
    return new OAuth2Client({ clientId, clientSecret, redirectUri, transporterOptions: transport });
  }

  return {
    authorizationUrl({ state, nonce, challenge, scopes, loginHint }) {
      const url = new URL(makeClient().generateAuthUrl({
        access_type: 'offline',
        prompt: 'consent select_account',
        include_granted_scopes: false,
        scope: scopes,
        state,
        code_challenge: challenge,
        code_challenge_method: CodeChallengeMethod.S256,
        ...(loginHint ? { login_hint: loginHint } : {}),
      }));
      url.searchParams.set('nonce', nonce);
      return url.href;
    },

    async exchange({ code, verifier, nonce }) {
      const client = makeClient();
      const { tokens } = await client.getToken({ code, codeVerifier: verifier, redirect_uri: redirectUri });
      if (!tokens.id_token || !tokens.access_token) {
        throw new Error('Google tools did not return an ID token and access token');
      }
      const ticket = await client.verifyIdToken({ idToken: tokens.id_token, audience: clientId });
      const claims = ticket.getPayload();
      if (!claims?.sub || !claims.email || claims.email_verified !== true || claims.nonce !== nonce) {
        throw new Error('Google tools identity was not verified');
      }
      return {
        email: claims.email.trim().toLowerCase(),
        subject: claims.sub,
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token ?? undefined,
        expiresAt: typeof tokens.expiry_date === 'number' ? new Date(tokens.expiry_date).toISOString() : undefined,
        scopes: parseScopes(tokens.scope),
      };
    },

    async refresh({ refreshToken }) {
      const client = makeClient();
      client.setCredentials({ refresh_token: refreshToken });
      try {
        const { credentials } = await client.refreshAccessToken();
        if (!credentials.access_token) {
          throw new Error('Google tools refresh did not return an access token');
        }
        return {
          accessToken: credentials.access_token,
          refreshToken: credentials.refresh_token ?? undefined,
          expiresAt: typeof credentials.expiry_date === 'number' ? new Date(credentials.expiry_date).toISOString() : undefined,
          ...(credentials.scope ? { scopes: parseScopes(credentials.scope) } : {}),
        };
      } catch (error) {
        if (isInvalidGrant(error)) throw new GoogleToolsRevokedError();
        throw error;
      }
    },
  };
}
