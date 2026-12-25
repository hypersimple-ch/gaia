import { createHash } from 'node:crypto';

export const GOOGLE_OAUTH_SECRET_KEYS = Object.freeze([
  'GOOGLE_LOGIN_CLIENT_ID',
  'GOOGLE_LOGIN_CLIENT_SECRET',
  'GOOGLE_TOOLS_CLIENT_ID',
  'GOOGLE_TOOLS_CLIENT_SECRET',
]);

export function isGoogleBrokerOrigin(value) {
  try {
    const origin = new URL(value);
    return origin.origin === value && (origin.protocol === 'https:' || (origin.protocol === 'http:' &&
      (['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname) || origin.hostname.endsWith('.localhost'))));
  } catch {
    return false;
  }
}

export function isLocalGoogleBrokerOrigin(value) {
  return isGoogleBrokerOrigin(value) && value.startsWith('http://');
}

export const localGoogleBrokerContainerDir = '/run/gaia-google-broker';
export const localGoogleBrokerSocketName = 'broker.sock';
export const localGoogleBrokerContainerSocket = `${localGoogleBrokerContainerDir}/${localGoogleBrokerSocketName}`;

export function localGoogleBrokerSocketDir(origin, uid) {
  if (!isLocalGoogleBrokerOrigin(origin) || !Number.isInteger(uid) || uid < 0) {
    throw new Error('Local Google broker socket requires an HTTP loopback origin and a valid UID.');
  }
  const hash = createHash('sha256').update(origin).digest('hex').slice(0, 16);
  return `/tmp/gaia-local-${uid}/google-broker-${hash}`;
}

export function isLocalGoogleBrokerTransport(value) {
  if (typeof value !== 'string') return false;
  if (value.startsWith('unix:/') && value.length > 6 && !value.includes('\0')) return true;
  try {
    const url = new URL(value);
    return url.origin === value && url.protocol === 'http:' && url.hostname === 'host.docker.internal';
  } catch {
    return false;
  }
}
