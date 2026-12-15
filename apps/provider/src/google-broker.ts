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

export type GoogleLoginIdentity = { email: string; subject: string };
export type GoogleLogin = {
  authorizationUrl(input: { state: string; nonce: string; challenge: string }): string;
  identity(input: { code: string; verifier: string; nonce: string }): Promise<GoogleLoginIdentity>;
};
export type GoogleBroker = (request: Request) => Promise<Response>;

export function createGoogleBroker(
  origin: string,
  google: GoogleLogin,
  authenticate: (spaceOrigin: string, authorization: string) => Promise<boolean>,
  now = Date.now,
): GoogleBroker {
  const attempts = new Map<string, BaseAttempt>();
  const handoffs = new Map<string, BaseHandoff<GoogleLoginIdentity>>();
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

    if (url.pathname === '/api/google/start' || url.pathname === '/api/google/redeem') {
      const auth = await authenticateBrokerPost(request, authenticate);
      if (!auth.ok) return auth.response;
      if (!isOpaqueToken(auth.body.proof)) return brokerResponse(400);
      const proofHash = sha256(auth.body.proof);

      if (url.pathname === '/api/google/start') {
        if (attempts.size >= 10_000) return brokerResponse(503);
        const state = randomOpaque();
        attempts.set(state, {
          origin: auth.space,
          proofHash,
          expires: now() + attemptLifetime,
          nonce: randomOpaque(),
          verifier: randomOpaque(),
        });
        return brokerJson({ url: `${origin}/api/google/authorize?state=${state}`, state });
      }

      const identity = redeemBrokerHandoff(handoffs, auth.space, proofHash, auth.body, now);
      return identity ? brokerJson(identity) : brokerResponse(400);
    }

    return handleBrokerGet(request, url, {
      origin,
      cookiePrefix: 'gaia-google',
      authorizePath: '/api/google/authorize',
      callbackPath: '/api/google/callback',
      tenantAuthorizePath: '/api/auth/google/authorize',
      tenantCallbackPath: '/api/auth/google/callback',
      attempts,
      handoffs,
      now,
      authorizationUrl: (attempt, state, challenge) => google.authorizationUrl({ state, nonce: attempt.nonce, challenge }),
      exchange: (attempt, code) => google.identity({ code, verifier: attempt.verifier, nonce: attempt.nonce }),
    });
  };
}
