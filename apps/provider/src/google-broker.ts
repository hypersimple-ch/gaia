import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export type GoogleLoginIdentity = { email: string; subject: string };
export type GoogleLogin = {
  authorizationUrl(input: { state: string; nonce: string; challenge: string }): string;
  identity(input: { code: string; verifier: string; nonce: string }): Promise<GoogleLoginIdentity>;
};
export type GoogleBroker = (request: Request) => Promise<Response>;

const random = () => randomBytes(32).toString('base64url');
const digest = (value: string) => createHash('sha256').update(value).digest();
const opaque = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
const attemptLifetime = 600_000;
const handoffLifetime = 60_000;
type Attempt = { origin: string; proofHash: Buffer; expires: number; browser?: string; nonce: string; verifier: string };
type Handoff = { origin: string; proofHash: Buffer; expires: number; state: string; identity: GoogleLoginIdentity };

export function createGoogleBroker(origin: string, google: GoogleLogin,
  authenticate: (spaceOrigin: string, authorization: string) => Promise<boolean>, now = Date.now): GoogleBroker {
  const attempts = new Map<string, Attempt>();
  const handoffs = new Map<string, Handoff>();
  const cookieName = (state: string) => `${origin.startsWith('https:') ? '__Host-' : ''}gaia-google-${state}`;
  const cookie = (state: string, value: string, age: number) => `${cookieName(state)}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${origin.startsWith('https:') ? '; Secure' : ''}`;
  const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };
  const response = (status: number) => new Response(null, { status, headers });
  const json = (data: object) => Response.json(data, { headers });
  const redirect = (location: string, setCookie?: string) => new Response(null, { status: 302, headers: { ...headers, Location: location, ...(setCookie ? { 'Set-Cookie': setCookie } : {}) } });
  function prune() {
    const time = now();
    for (const [key, value] of attempts) if (value.expires <= time) attempts.delete(key);
    for (const [key, value] of handoffs) if (value.expires <= time) handoffs.delete(key);
  }
  setInterval(prune, 60_000).unref();
  return async (request: Request): Promise<Response> => {
    prune();
    const url = new URL(request.url);
    if (url.pathname === '/api/google/start' || url.pathname === '/api/google/redeem') {
      if (request.method !== 'POST') return response(405);
      let body: Record<string, unknown>;
      try {
        // Never parse an unrestricted public request body.
        if (!request.body) return response(400);
        const reader = request.body.getReader();
        const chunks: Uint8Array[] = [];
        let size = 0;
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > 4096) { await reader.cancel(); return response(413); }
          chunks.push(value);
        }
        body = JSON.parse(Buffer.concat(chunks, size).toString('utf8'));
      } catch { return response(400); }
      if (!body || typeof body.origin !== 'string' || !opaque(body.proof)) return response(400);
      const space = body.origin;
      const authorization = request.headers.get('authorization');
      if (!authorization) return response(401);
      try { if (!await authenticate(space, authorization)) return response(401); }
      catch { return response(503); }
      const proofHash = digest(body.proof);
      if (url.pathname === '/api/google/start') {
        if (attempts.size >= 10_000) return response(503);
        const state = random();
        attempts.set(state, { origin: space, proofHash, expires: now() + attemptLifetime, nonce: random(), verifier: random() });
        return json({ url: `${origin}/api/google/authorize?state=${state}`, state });
      }
      if (!opaque(body.handoff) || !opaque(body.state)) return response(400);
      const transfer = handoffs.get(body.handoff);
      if (!transfer || transfer.expires <= now() || transfer.origin !== space || transfer.state !== body.state || !timingSafeEqual(transfer.proofHash, proofHash)) return response(400);
      handoffs.delete(body.handoff);
      return json(transfer.identity);
    }
    if (request.method !== 'GET') return response(405);
    const state = url.searchParams.get('state');
    if (!opaque(state)) return response(400);
    const attempt = attempts.get(state);
    if (!attempt) return response(400);
    const browser = request.headers.get('cookie')?.split(';').map(part => part.trim()).find(part => part.startsWith(`${cookieName(state)}=`))?.slice(cookieName(state).length + 1);
    if (url.pathname === '/api/google/authorize') {
      if (attempt.browser) return response(400);
      const signature = url.searchParams.get('signature');
      if (!signature) {
        const challenge = random();
        const target = new URL('/api/auth/google/authorize', attempt.origin);
        target.searchParams.set('state', state);
        target.searchParams.set('browser', challenge);
        return redirect(target.href, cookie(state, challenge, 600));
      }
      if (!opaque(browser) || !opaque(signature)) return response(400);
      const expected = createHmac('sha256', attempt.proofHash).update(state).update('\0').update(browser).digest();
      if (!timingSafeEqual(expected, Buffer.from(signature, 'base64url'))) return response(400);
      attempt.browser = browser;
      return redirect(google.authorizationUrl({ state, nonce: attempt.nonce, challenge: digest(attempt.verifier).toString('base64url') }));
    }
    if (url.pathname !== '/api/google/callback') return response(404);
    if (!attempt.browser || !opaque(browser) || !timingSafeEqual(digest(browser), digest(attempt.browser))) return response(400);
    // Claim before awaiting Google, preventing concurrent callbacks and replays.
    attempts.delete(state);
    const target = new URL('/api/auth/google/callback', attempt.origin);
    target.searchParams.set('state', state);
    const code = url.searchParams.get('code');
    if (code && !url.searchParams.has('error')) {
      try {
        const identity = await google.identity({ code, verifier: attempt.verifier, nonce: attempt.nonce });
        if (attempt.expires > now() && handoffs.size < 10_000) {
          const handoff = random();
          handoffs.set(handoff, { origin: attempt.origin, proofHash: attempt.proofHash, state, identity, expires: now() + handoffLifetime });
          target.searchParams.set('handoff', handoff);
        }
      } catch { /* Refuse without forwarding Google response details. */ }
    }
    return redirect(target.href, cookie(state, '', 0));
  };
}
