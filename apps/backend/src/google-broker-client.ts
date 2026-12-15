import { createHash, createHmac } from 'node:crypto';
import { isGoogleBrokerOrigin } from '@gaia/provisioning/broker-origin';
import { z } from 'zod';

export const opaqueBrokerToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const brokerStartSchema = z.object({ url: z.string().url(), state: opaqueBrokerToken });

/**
 * Rewrites server-to-server broker requests in local development to go through
 * the Docker-bridge host relay while preserving the external brokerOrigin on URLs.
 */
export function devBrokerFetch(brokerOrigin: string, relayOrigin?: string, request: typeof fetch = fetch): typeof fetch {
  if (!relayOrigin) return request;
  let relay: URL;
  try { relay = new URL(relayOrigin); }
  catch { throw new Error('GAIA_DEV_GOOGLE_BROKER_RELAY must be an exact HTTP origin'); }
  if (relay.protocol !== 'http:' || relay.origin !== relayOrigin) {
    throw new Error('GAIA_DEV_GOOGLE_BROKER_RELAY must be an exact HTTP origin');
  }
  return (input, init) => {
    const target = typeof input === 'string'
      ? new URL(input)
      : input instanceof URL
        ? new URL(input.href)
        : new URL(input.url);
    if (target.origin !== brokerOrigin) return request(input, init);
    const forwarded = `${relay.origin}${target.pathname}${target.search}`;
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
