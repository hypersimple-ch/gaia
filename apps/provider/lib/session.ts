import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { sessionExpiredPath, signInPath } from '../src/sign-in-path';
import { providerRuntime } from './runtime';

export async function requireProviderSession() {
  const runtime = providerRuntime();
  const cookie = (await headers()).get('cookie');
  const auth = runtime.access.sessionFor(cookie);
  // A browser that still sends the cookie of a session the console no longer knows is told that it expired.
  if (!auth) redirect(runtime.access.sessionEnded(cookie) ? sessionExpiredPath : signInPath);
  return { auth, runtime };
}
