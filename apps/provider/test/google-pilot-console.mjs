import { initializeProvider } from '../lib/runtime.ts';
import { googleIdentityFixture } from './google-identity-fixture.mjs';

// Initialize the real process-local runtime, replacing only Google's identity boundary.
const origin = new URL(process.env.GAIA_TEST_GOOGLE_ORIGIN);
if (origin.hostname !== 'google.localhost' || origin.protocol !== 'http:') throw new Error('Local Google fixture only');
initializeProvider(googleIdentityFixture(origin.origin));
await import('../server.mjs');
