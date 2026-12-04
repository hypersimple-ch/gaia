import { openProviderAccess, type ProviderAccess } from '../src/access.ts';
import { InputError, openWorkspaces, type WorkspaceStore } from '../src/workspaces.ts';
import { createGoogleBroker } from '../src/google-broker.ts';
import { googleLogin } from '../src/google-login.ts';

// The native Node launcher and Next's server bundles must use the same process-local store.
const state = globalThis as typeof globalThis & {
  gaiaProviderRuntime?: {
    access: ProviderAccess;
    workspaces: WorkspaceStore;
    googleBroker?: ReturnType<typeof createGoogleBroker>;
    // The store throws the native module's errors, not a second constructor compiled by Next.
    InputError: typeof InputError;
  };
};

export function initializeProvider() {
  if (state.gaiaProviderRuntime) return state.gaiaProviderRuntime;
  const access = openProviderAccess();
  const workspaces = openWorkspaces();
  const clientId = process.env.GOOGLE_LOGIN_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_LOGIN_CLIENT_SECRET;
  const origin = process.env.GAIA_PROVIDER_ORIGIN!;
  const googleBroker = clientId && clientSecret
    ? createGoogleBroker(origin, googleLogin(origin, clientId, clientSecret), workspaces.authenticateGoogleSpace)
    : undefined;
  return (state.gaiaProviderRuntime = { access, workspaces, googleBroker, InputError });
}

export function providerRuntime() {
  if (!state.gaiaProviderRuntime) throw new Error('La console doit être lancée avec son serveur fournisseur.');
  return state.gaiaProviderRuntime;
}
