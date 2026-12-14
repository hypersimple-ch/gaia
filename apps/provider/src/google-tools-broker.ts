import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { areAllowedGoogleToolsScopes } from '@gaia/provisioning/google-tools';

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

const random = () => randomBytes(32).toString('base64url');
const digest = (value: string) => createHash('sha256').update(value).digest();
const opaque = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
const attemptLifetime = 600_000;
const handoffLifetime = 60_000;
type Attempt = {
  origin: string;
  proofHash: Buffer;
  expires: number;
  browser?: string;
  nonce: string;
  verifier: string;
  scopes: string[];
  loginHint?: string;
};
type Handoff = { origin: string; proofHash: Buffer; expires: number; state: string; payload: GoogleToolsPayload };

async function readJsonBody(request: Request): Promise<Record<string, unknown> | 'too_large' | 'invalid'> {
  if (!request.body) return 'invalid';
  try {
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 4096) {
        await reader.cancel();
        return 'too_large';
      }
      chunks.push(value);
    }
    const parsed = JSON.parse(Buffer.concat(chunks, size).toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return 'invalid';
    return parsed as Record<string, unknown>;
  } catch {
    return 'invalid';
  }
}

export function createGoogleToolsBroker(
  origin: string,
  google: GoogleToolsClient,
  authenticate: (spaceOrigin: string, authorization: string) => Promise<boolean>,
  now = Date.now,
): GoogleToolsBroker {
  const attempts = new Map<string, Attempt>();
  const handoffs = new Map<string, Handoff>();
  const cookieName = (state: string) => `${origin.startsWith('https:') ? '__Host-' : ''}gaia-google-tools-${state}`;
  const cookie = (state: string, value: string, age: number) =>
    `${cookieName(state)}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${origin.startsWith('https:') ? '; Secure' : ''}`;
  const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };
  const response = (status: number) => new Response(null, { status, headers });
  const json = (data: object, status = 200) => Response.json(data, { status, headers });
  const redirect = (location: string, setCookie?: string) => new Response(null, {
    status: 302,
    headers: { ...headers, Location: location, ...(setCookie ? { 'Set-Cookie': setCookie } : {}) },
  });

  function prune() {
    const time = now();
    for (const [key, value] of attempts) if (value.expires <= time) attempts.delete(key);
    for (const [key, value] of handoffs) if (value.expires <= time) handoffs.delete(key);
  }
  setInterval(prune, 60_000).unref();

  return async (request: Request): Promise<Response> => {
    prune();
    const url = new URL(request.url);
    if (url.pathname === '/api/google-tools/start' || url.pathname === '/api/google-tools/redeem' || url.pathname === '/api/google-tools/refresh') {
      if (request.method !== 'POST') return response(405);
      const body = await readJsonBody(request);
      if (body === 'too_large') return response(413);
      if (body === 'invalid' || typeof body.origin !== 'string') return response(400);
      const space = body.origin;
      const authorization = request.headers.get('authorization');
      if (!authorization) return response(401);
      try {
        if (!await authenticate(space, authorization)) return response(401);
      } catch {
        return response(503);
      }

      if (url.pathname === '/api/google-tools/refresh') {
        if (typeof body.refreshToken !== 'string' || !body.refreshToken || body.refreshToken.length > 2048) {
          return response(400);
        }
        try {
          return json(await google.refresh({ refreshToken: body.refreshToken }));
        } catch (error) {
          if (error instanceof GoogleToolsRevokedError) return json({ error: 'revoked' }, 401);
          return response(502);
        }
      }

      if (!opaque(body.proof)) return response(400);
      const proofHash = digest(body.proof);
      if (url.pathname === '/api/google-tools/start') {
        const scopes = Array.isArray(body.scopes) && body.scopes.every((s): s is string => typeof s === 'string') ? body.scopes : null;
        if (!scopes || !areAllowedGoogleToolsScopes(scopes)) return response(400);
        const loginHint = typeof body.loginHint === 'string' && body.loginHint.trim() && body.loginHint.length <= 254
          ? body.loginHint.trim()
          : undefined;
        if (attempts.size >= 10_000) return response(503);
        const state = random();
        attempts.set(state, {
          origin: space,
          proofHash,
          expires: now() + attemptLifetime,
          nonce: random(),
          verifier: random(),
          scopes,
          loginHint,
        });
        return json({ url: `${origin}/api/google-tools/authorize?state=${state}`, state });
      }

      if (!opaque(body.handoff) || !opaque(body.state)) return response(400);
      const transfer = handoffs.get(body.handoff);
      if (!transfer || transfer.expires <= now() || transfer.origin !== space || transfer.state !== body.state ||
        !timingSafeEqual(transfer.proofHash, proofHash)) {
        return response(400);
      }
      handoffs.delete(body.handoff);
      return json(transfer.payload);
    }

    if (request.method !== 'GET') return response(405);
    const state = url.searchParams.get('state');
    if (!opaque(state)) return response(400);
    const attempt = attempts.get(state);
    if (!attempt) return response(400);
    const browser = request.headers.get('cookie')?.split(';').map((part) => part.trim())
      .find((part) => part.startsWith(`${cookieName(state)}=`))?.slice(cookieName(state).length + 1);

    if (url.pathname === '/api/google-tools/authorize') {
      if (attempt.browser) return response(400);
      const signature = url.searchParams.get('signature');
      if (!signature) {
        const challenge = random();
        const target = new URL('/api/google-tools/authorize', attempt.origin);
        target.searchParams.set('state', state);
        target.searchParams.set('browser', challenge);
        return redirect(target.href, cookie(state, challenge, 600));
      }
      if (!opaque(browser) || !opaque(signature)) return response(400);
      const expected = createHmac('sha256', attempt.proofHash).update(state).update('\0').update(browser).digest();
      if (!timingSafeEqual(expected, Buffer.from(signature, 'base64url'))) return response(400);
      attempt.browser = browser;
      return redirect(google.authorizationUrl({
        state,
        nonce: attempt.nonce,
        challenge: digest(attempt.verifier).toString('base64url'),
        scopes: attempt.scopes,
        loginHint: attempt.loginHint,
      }));
    }

    if (url.pathname !== '/api/google-tools/callback') return response(404);
    if (!attempt.browser || !opaque(browser) || !timingSafeEqual(digest(browser), digest(attempt.browser))) {
      return response(400);
    }
    // Claim before awaiting Google, preventing concurrent callbacks and replays.
    attempts.delete(state);
    const target = new URL('/api/google-tools/callback', attempt.origin);
    target.searchParams.set('state', state);
    const code = url.searchParams.get('code');
    if (code && !url.searchParams.has('error')) {
      try {
        const payload = await google.exchange({ code, verifier: attempt.verifier, nonce: attempt.nonce });
        if (attempt.expires > now() && handoffs.size < 10_000) {
          const handoff = random();
          handoffs.set(handoff, {
            origin: attempt.origin,
            proofHash: attempt.proofHash,
            state,
            payload,
            expires: now() + handoffLifetime,
          });
          target.searchParams.set('handoff', handoff);
        }
      } catch {
        /* Refuse without forwarding Google response details. */
      }
    }
    return redirect(target.href, cookie(state, '', 0));
  };
}
