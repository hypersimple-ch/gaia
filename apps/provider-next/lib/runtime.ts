import { emailInput } from '@gaia/provisioning';
import { openProviderAccess, type ProviderAccess } from '../../provider/src/access.ts';
import { InputError, openWorkspaces, type WorkspaceStore } from '../../provider/src/workspaces.ts';

// The native Node launcher and Next's server bundles must use the same process-local store.
const state = globalThis as typeof globalThis & {
  gaiaProviderRuntime?: {
    access: ProviderAccess;
    workspaces: WorkspaceStore;
    // The store throws the native module's errors, not a second constructor compiled by Next.
    InputError: typeof InputError;
  };
};

export function initializeProvider() {
  if (state.gaiaProviderRuntime) return state.gaiaProviderRuntime;
  const access = openProviderAccess();
  if (!emailInput.safeParse(process.env.GAIA_PROVIDER_EMAIL).success) {
    throw new Error('GAIA_PROVIDER_EMAIL doit être une adresse utilisable dans le formulaire de connexion.');
  }
  return (state.gaiaProviderRuntime = { access, workspaces: openWorkspaces(), InputError });
}

export function providerRuntime() {
  if (!state.gaiaProviderRuntime) throw new Error('La console doit être lancée avec son serveur fournisseur.');
  return state.gaiaProviderRuntime;
}
