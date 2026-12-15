import { areAllowedGoogleToolsScopes } from '@gaia/provisioning/google-tools';
import {
  attemptLifetime,
  authenticateBrokerPost,
  brokerJson,
  brokerResponse,
  handleBrokerGet,
  isOpaqueToken,
  pruneExpired,
  randomOpaque,
  redeemBrokerHandoff,
  sha256,
  type BaseAttempt,
  type BaseHandoff,
} from './google-broker-common.ts';

export class GoogleToolsRevokedError extends Error {
  constructor(message = 'Google tools token revoked') {
    super(message);
  }
}

export type GoogleToolsPayload = {
  email: string;
  subject: string;
  accessToken: string;
  refreshToken?: string;
  expiresAt?: string;
  scopes: string[];
};

export type GoogleToolsRefreshResult = {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: string;
  scopes?: string[];
};

export type GoogleToolsClient = {
  authorizationUrl(input: { state: string; nonce: string; challenge: string; scopes: string[]; loginHint?: string }): string;
  exchange(input: { code: string; verifier: string; nonce: string }): Promise<GoogleToolsPayload>;
  refresh(input: { refreshToken: string }): Promise<GoogleToolsRefreshResult>;
};

export type GoogleToolsBroker = (request: Request) => Promise<Response>;

type Attempt = BaseAttempt & {
  scopes: string[];
  loginHint?: string;
};

export function createGoogleToolsBroker(
  origin: string,
  google: GoogleToolsClient,
  authenticate: (spaceOrigin: string, authorization: string) => Promise<boolean>,
  now = Date.now,
): GoogleToolsBroker {
  const attempts = new Map<string, Attempt>();
  const handoffs = new Map<string, BaseHandoff<GoogleToolsPayload>>();
  setInterval(() => {
    const time = now();
    pruneExpired(attempts, time);
    pruneExpired(handoffs, time);
  }, 60_000).unref();

  return async (request: Request): Promise<Response> => {
    const time = now();
    pruneExpired(attempts, time);
    pruneExpired(handoffs, time);
    const url = new URL(request.url);

    if (url.pathname === '/api/google-tools/start' || url.pathname === '/api/google-tools/redeem' || url.pathname === '/api/google-tools/refresh') {
      const auth = await authenticateBrokerPost(request, authenticate);
      if (!auth.ok) return auth.response;

      if (url.pathname === '/api/google-tools/refresh') {
        if (typeof auth.body.refreshToken !== 'string' || !auth.body.refreshToken || auth.body.refreshToken.length > 2048) {
          return brokerResponse(400);
        }
        try {
          return brokerJson(await google.refresh({ refreshToken: auth.body.refreshToken }));
        } catch (error) {
          if (error instanceof GoogleToolsRevokedError) return brokerJson({ error: 'revoked' }, 401);
          return brokerResponse(502);
        }
      }

      if (!isOpaqueToken(auth.body.proof)) return brokerResponse(400);
      const proofHash = sha256(auth.body.proof);

      if (url.pathname === '/api/google-tools/start') {
        const scopes = Array.isArray(auth.body.scopes) && auth.body.scopes.every((s): s is string => typeof s === 'string')
          ? auth.body.scopes
          : null;
        if (!scopes || !areAllowedGoogleToolsScopes(scopes)) return brokerResponse(400);
        const loginHint = typeof auth.body.loginHint === 'string' && auth.body.loginHint.trim() && auth.body.loginHint.length <= 254
          ? auth.body.loginHint.trim()
          : undefined;
        if (attempts.size >= 10_000) return brokerResponse(503);
        const state = randomOpaque();
        attempts.set(state, {
          origin: auth.space,
          proofHash,
          expires: now() + attemptLifetime,
          nonce: randomOpaque(),
          verifier: randomOpaque(),
          scopes,
          loginHint,
        });
        return brokerJson({ url: `${origin}/api/google-tools/authorize?state=${state}`, state });
      }

      const payload = redeemBrokerHandoff(handoffs, auth.space, proofHash, auth.body, now);
      return payload ? brokerJson(payload) : brokerResponse(400);
    }

    return handleBrokerGet(request, url, {
      origin,
      cookiePrefix: 'gaia-google-tools',
      authorizePath: '/api/google-tools/authorize',
      callbackPath: '/api/google-tools/callback',
      tenantAuthorizePath: '/api/google-tools/authorize',
      tenantCallbackPath: '/api/google-tools/callback',
      attempts,
      handoffs,
      now,
      authorizationUrl: (attempt, state, challenge) => google.authorizationUrl({
        state,
        nonce: attempt.nonce,
        challenge,
        scopes: attempt.scopes,
        loginHint: attempt.loginHint,
      }),
      exchange: (attempt, code) => google.exchange({ code, verifier: attempt.verifier, nonce: attempt.nonce }),
    });
  };
}
