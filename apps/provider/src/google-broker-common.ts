import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const brokerHeaders = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };
export const attemptLifetime = 600_000;
export const handoffLifetime = 60_000;

export type BaseAttempt = {
  origin: string;
  proofHash: Buffer;
  expires: number;
  browser?: string;
  nonce: string;
  verifier: string;
};

export type BaseHandoff<T> = {
  origin: string;
  proofHash: Buffer;
  expires: number;
  state: string;
  value: T;
};

export const randomOpaque = () => randomBytes(32).toString('base64url');
export const sha256 = (value: string) => createHash('sha256').update(value).digest();
export const isOpaqueToken = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);

export const brokerResponse = (status: number) => new Response(null, { status, headers: brokerHeaders });
export const brokerJson = (data: object, status = 200) => Response.json(data, { status, headers: brokerHeaders });
export const brokerRedirect = (location: string, setCookie?: string) => new Response(null, {
  status: 302,
  headers: { ...brokerHeaders, Location: location, ...(setCookie ? { 'Set-Cookie': setCookie } : {}) },
});

export function brokerCookieName(origin: string, prefix: string, state: string): string {
  return `${origin.startsWith('https:') ? '__Host-' : ''}${prefix}-${state}`;
}

export function formatBrokerCookie(origin: string, prefix: string, state: string, value: string, maxAge: number): string {
  const secure = origin.startsWith('https:') ? '; Secure' : '';
  return `${brokerCookieName(origin, prefix, state)}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export function readBrokerCookie(request: Request, origin: string, prefix: string, state: string): string | undefined {
  const name = brokerCookieName(origin, prefix, state);
  return request.headers.get('cookie')
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`))
    ?.slice(name.length + 1);
}

export function verifyBrokerSignature(proofHash: Buffer, state: string, browser: string, signature: string): boolean {
  const expected = createHmac('sha256', proofHash).update(state).update('\0').update(browser).digest();
  const received = Buffer.from(signature, 'base64url');
  return received.length === expected.length && timingSafeEqual(expected, received);
}

export function verifyBrowserToken(received: string, expected: string): boolean {
  return timingSafeEqual(sha256(received), sha256(expected));
}

export function pruneExpired<T extends { expires: number }>(map: Map<string, T>, time: number): void {
  for (const [key, value] of map) if (value.expires <= time) map.delete(key);
}

/**
 * Reads a size-bounded JSON object request body without buffering an unrestricted payload.
 */
export async function readBoundedJsonBody(request: Request, maxBytes = 4096): Promise<Record<string, unknown> | 'too_large' | 'invalid'> {
  if (!request.body) return 'invalid';
  try {
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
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

export async function authenticateBrokerPost(
  request: Request,
  authenticate: (spaceOrigin: string, authorization: string) => Promise<boolean>,
): Promise<{ ok: true; body: Record<string, unknown>; space: string } | { ok: false; response: Response }> {
  if (request.method !== 'POST') return { ok: false, response: brokerResponse(405) };
  const body = await readBoundedJsonBody(request);
  if (body === 'too_large') return { ok: false, response: brokerResponse(413) };
  if (body === 'invalid' || typeof body.origin !== 'string') return { ok: false, response: brokerResponse(400) };
  const authorization = request.headers.get('authorization');
  if (!authorization) return { ok: false, response: brokerResponse(401) };
  try {
    if (!await authenticate(body.origin, authorization)) return { ok: false, response: brokerResponse(401) };
  } catch {
    return { ok: false, response: brokerResponse(503) };
  }
  return { ok: true, body, space: body.origin };
}

export function redeemBrokerHandoff<T>(
  handoffs: Map<string, BaseHandoff<T>>,
  space: string,
  proofHash: Buffer,
  body: Record<string, unknown>,
  now: () => number,
): T | null {
  if (!isOpaqueToken(body.handoff) || !isOpaqueToken(body.state)) return null;
  const transfer = handoffs.get(body.handoff);
  if (
    !transfer ||
    transfer.expires <= now() ||
    transfer.origin !== space ||
    transfer.state !== body.state ||
    transfer.proofHash.length !== proofHash.length ||
    !timingSafeEqual(transfer.proofHash, proofHash)
  ) {
    return null;
  }
  handoffs.delete(body.handoff);
  return transfer.value;
}

/**
 * Handles the browser authorize + OAuth callback GET flow shared by the login and tools brokers.
 */
export async function handleBrokerGet<TAttempt extends BaseAttempt, THandoff>(
  request: Request,
  url: URL,
  config: {
    origin: string;
    cookiePrefix: string;
    authorizePath: string;
    callbackPath: string;
    tenantAuthorizePath: string;
    tenantCallbackPath: string;
    attempts: Map<string, TAttempt>;
    handoffs: Map<string, BaseHandoff<THandoff>>;
    now: () => number;
    authorizationUrl(attempt: TAttempt, state: string, challenge: string): string;
    exchange(attempt: TAttempt, code: string): Promise<THandoff>;
  },
): Promise<Response> {
  if (request.method !== 'GET') return brokerResponse(405);
  const state = url.searchParams.get('state');
  if (!isOpaqueToken(state)) return brokerResponse(400);
  const attempt = config.attempts.get(state);
  if (!attempt) return brokerResponse(400);
  const browser = readBrokerCookie(request, config.origin, config.cookiePrefix, state);

  if (url.pathname === config.authorizePath) {
    if (attempt.browser) return brokerResponse(400);
    const signature = url.searchParams.get('signature');
    if (!signature) {
      const challenge = randomOpaque();
      const target = new URL(config.tenantAuthorizePath, attempt.origin);
      target.searchParams.set('state', state);
      target.searchParams.set('browser', challenge);
      return brokerRedirect(target.href, formatBrokerCookie(config.origin, config.cookiePrefix, state, challenge, 600));
    }
    if (!isOpaqueToken(browser) || !isOpaqueToken(signature)) return brokerResponse(400);
    if (!verifyBrokerSignature(attempt.proofHash, state, browser, signature)) return brokerResponse(400);
    attempt.browser = browser;
    return brokerRedirect(config.authorizationUrl(attempt, state, sha256(attempt.verifier).toString('base64url')));
  }

  if (url.pathname !== config.callbackPath) return brokerResponse(404);
  if (!attempt.browser || !isOpaqueToken(browser) || !verifyBrowserToken(browser, attempt.browser)) {
    return brokerResponse(400);
  }
  // Claim before awaiting Google, preventing concurrent callbacks and replays.
  config.attempts.delete(state);
  const target = new URL(config.tenantCallbackPath, attempt.origin);
  target.searchParams.set('state', state);
  const code = url.searchParams.get('code');
  if (code && !url.searchParams.has('error')) {
    try {
      const value = await config.exchange(attempt, code);
      if (attempt.expires > config.now() && config.handoffs.size < 10_000) {
        const handoff = randomOpaque();
        config.handoffs.set(handoff, {
          origin: attempt.origin,
          proofHash: attempt.proofHash,
          state,
          value,
          expires: config.now() + handoffLifetime,
        });
        target.searchParams.set('handoff', handoff);
      }
    } catch {
      /* Refuse without forwarding Google response details. */
    }
  }
  return brokerRedirect(target.href, formatBrokerCookie(config.origin, config.cookiePrefix, state, '', 0));
}
