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
