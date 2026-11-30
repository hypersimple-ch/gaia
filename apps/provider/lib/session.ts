import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { providerRuntime } from './runtime';

export async function requireProviderSession() {
  const runtime = providerRuntime();
  const auth = runtime.access.sessionFor((await headers()).get('cookie'));
  if (!auth) redirect('/connexion');
  return { auth, runtime };
}
