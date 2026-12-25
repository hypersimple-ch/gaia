import { createHash, createHmac } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import {
  isGoogleBrokerOrigin,
  isLocalGoogleBrokerOrigin,
  isLocalGoogleBrokerTransport,
} from '@gaia/provisioning/broker-origin';
import { z } from 'zod';

export const opaqueBrokerToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const brokerStartSchema = z.object({ url: z.string().url(), state: opaqueBrokerToken });

function extractHeaders(initHeaders?: HeadersInit): Record<string, string> {
  const result: Record<string, string> = {};
  if (!initHeaders) return result;
  if (initHeaders instanceof Headers) {
    initHeaders.forEach((value, key) => { result[key] = value; });
  } else if (Array.isArray(initHeaders)) {
    for (const [key, value] of initHeaders) result[key] = value;
  } else {
    for (const [key, value] of Object.entries(initHeaders)) {
      if (value !== undefined) result[key] = value;
    }
  }
  return result;
}

async function readRequestBody(input: Parameters<typeof fetch>[0], init?: RequestInit): Promise<Buffer> {
  const body = init?.body;
  if (body !== undefined) {
    if (body === null) return Buffer.alloc(0);
    if (typeof body === 'string') return Buffer.from(body);
    if (body instanceof Uint8Array) return Buffer.from(body);
    if (body instanceof ArrayBuffer) return Buffer.from(body);
    if (ArrayBuffer.isView(body)) return Buffer.from(body.buffer, body.byteOffset, body.byteLength);
    return Buffer.from(String(body));
  }
  if (input instanceof Request) {
    return Buffer.from(await input.arrayBuffer());
  }
  return Buffer.alloc(0);
}

function unixBrokerRequest(
  socketPath: string,
  target: URL,
  input: Parameters<typeof fetch>[0],
  init?: RequestInit,
): Promise<Response> {
  return readRequestBody(input, init).then((body) => new Promise((resolve, reject) => {
    const baseHeaders = input instanceof Request ? extractHeaders(input.headers) : {};
    const headers: Record<string, string> = {
      ...baseHeaders,
      ...extractHeaders(init?.headers),
      host: target.host,
      'content-length': String(body.byteLength),
    };
    const method = init?.method ?? (input instanceof Request ? input.method : 'POST');
    const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
    const req = httpRequest({
      socketPath,
      method,
      path: `${target.pathname}${target.search}`,
      headers,
      signal: signal ?? undefined,
    }, (res) => {
      const chunks: Buffer[] = [];
      let size = 0;
      res.on('data', (chunk: Buffer) => {
        size += chunk.byteLength;
        if (size > 65_536) {
          res.destroy(new Error('Google broker response too large'));
          return;
        }
        chunks.push(chunk);
      });
      res.on('error', reject);
      res.on('end', () => {
        const status = res.statusCode ?? 500;
        const contentType = res.headers['content-type'];
        resolve(new Response(status === 204 || status === 304 ? null : Buffer.concat(chunks, size), {
          status,
          headers: { 'content-type': Array.isArray(contentType) ? contentType[0] : (contentType ?? 'application/json') },
        }));
      });
    });
    req.on('error', reject);
    req.end(body);
  }));
}

/**
 * Routes server-to-server broker requests for local HTTP broker origins through
 * a private Unix domain socket (Linux) or host.docker.internal (non-Linux)
 * while preserving the external brokerOrigin on URLs and Host headers.
 */
export function googleBrokerFetch(brokerOrigin: string, transport?: string, request: typeof fetch = fetch): typeof fetch {
  if (!transport) return request;
  if (!isLocalGoogleBrokerOrigin(brokerOrigin)) {
    throw new Error('GAIA_GOOGLE_BROKER_TRANSPORT is only allowed for local HTTP broker origins');
  }
  if (!isLocalGoogleBrokerTransport(transport)) {
    throw new Error('GAIA_GOOGLE_BROKER_TRANSPORT must be a unix:/... socket path or http://host.docker.internal[:port]');
  }
  const socketPath = transport.startsWith('unix:') ? transport.slice('unix:'.length) : undefined;
  return (input, init) => {
    const target = typeof input === 'string'
      ? new URL(input)
      : input instanceof URL
        ? new URL(input.href)
        : new URL(input.url);
    if (target.origin !== brokerOrigin) return request(input, init);
    if (socketPath) return unixBrokerRequest(socketPath, target, input, init);
    const forwarded = `${transport}${target.pathname}${target.search}`;
    if (input instanceof Request) return request(new Request(forwarded, input), init);
    return request(forwarded, init);
  };
}

export function assertGoogleBrokerOrigin(brokerOrigin: string, envVarName: string): void {
  if (!isGoogleBrokerOrigin(brokerOrigin)) {
    throw new Error(`${envVarName} must be an exact HTTPS origin (HTTP only for local development)`);
  }
}

export function signBrokerAuthorizeUrl(
  brokerOrigin: string,
  authorizePath: string,
  proof: string,
  state: string,
  browser: string,
): string {
  const signature = createHmac('sha256', createHash('sha256').update(proof).digest())
    .update(state).update('\0').update(browser).digest('base64url');
  return `${brokerOrigin}${authorizePath}?state=${state}&signature=${signature}`;
}

export function postBrokerJson(
  brokerOrigin: string,
  path: string,
  origin: string,
  provisionSecret: string,
  body: object,
  request: typeof fetch = fetch,
): Promise<Response> {
  return request(`${brokerOrigin}${path}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${provisionSecret}`, 'content-type': 'application/json' },
    body: JSON.stringify({ origin, ...body }),
    redirect: 'error',
    signal: AbortSignal.timeout(45_000),
  });
}
