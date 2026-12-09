import { openProviderAccess, type ProviderAccess } from '../src/access.ts';
import { AiRegistryError, openAiServices, type AiServiceRegistry } from '../src/ai-services.ts';
import { InputError, openWorkspaces, type WorkspaceStore } from '../src/workspaces.ts';
import { createGoogleBroker, type GoogleBroker, type GoogleLogin } from '../src/google-broker.ts';
import { googleLogin } from '../src/google-login.ts';

// The native Node launcher and Next's server bundles must use the same process-local store.
const state = globalThis as typeof globalThis & {
  gaiaProviderRuntime?: {
    access: ProviderAccess;
    workspaces: WorkspaceStore;
    aiServices: AiServiceRegistry;
    googleBroker?: GoogleBroker;
    // The store throws the native module's errors, not a second constructor compiled by Next.
    InputError: typeof InputError;
    AiRegistryError: typeof AiRegistryError;
  };
};

export function initializeProvider(google?: GoogleLogin) {
  if (state.gaiaProviderRuntime) return state.gaiaProviderRuntime;
  const access = openProviderAccess();
  const workspaces = openWorkspaces();
  const aiServices = openAiServices();
  const clientId = process.env.GOOGLE_LOGIN_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_LOGIN_CLIENT_SECRET;
  const origin = access.origin;
  const identity = google ?? (clientId && clientSecret ? googleLogin(origin, clientId, clientSecret) : undefined);
  const googleBroker = identity
    ? createGoogleBroker(origin, identity, workspaces.authenticateGoogleSpace)
    : undefined;
  return (state.gaiaProviderRuntime = { access, workspaces, aiServices, googleBroker, InputError, AiRegistryError });
}

export function providerRuntime() {
  if (!state.gaiaProviderRuntime) throw new Error('La console doit être lancée avec son serveur fournisseur.');
  return state.gaiaProviderRuntime;
}
