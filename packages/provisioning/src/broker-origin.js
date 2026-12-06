export function isGoogleLoginBrokerOrigin(value) {
  try {
    const origin = new URL(value);
    return origin.origin === value && (origin.protocol === 'https:' || (origin.protocol === 'http:' &&
      (['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname) || origin.hostname.endsWith('.localhost'))));
  } catch {
    return false;
  }
}
