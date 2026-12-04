import { initializeProvider } from '../lib/runtime.ts';
import { googleLogin } from '../src/google-login.ts';

// Only the external token and certificate HTTP endpoints are redirected in this test launcher.
// The OAuth library still verifies signatures, issuer, audience, expiry and Gaia checks nonce/email.
const fixture = new URL(process.env.GAIA_TEST_GOOGLE_ORIGIN);
if (fixture.hostname !== 'google.localhost' || fixture.protocol !== 'http:') throw new Error('Local Google fixture only');
const endpoints = new Set(['https://oauth2.googleapis.com/token', 'https://www.googleapis.com/oauth2/v1/certs', 'https://www.googleapis.com/oauth2/v3/certs']);
initializeProvider(googleLogin(process.env.GAIA_PROVIDER_ORIGIN, process.env.GOOGLE_LOGIN_CLIENT_ID, process.env.GOOGLE_LOGIN_CLIENT_SECRET, {
  fetchImplementation(input, init) {
    const url = new URL(input instanceof Request ? input.url : input);
    if (!endpoints.has(url.href)) throw new Error('Unexpected external Google endpoint');
    return fetch(new URL(url.pathname, fixture), init);
  },
}));
await import('../server.mjs');
