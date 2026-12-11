import { GaiaEmptyState, GaiaInfoButton } from '@gaia/ui';
import type { WorkspaceSearchParams } from '../../../../src/workspace-sheet';
import { requireWorkspace } from '../require-workspace';
import { WorkspaceSheet } from '../workspace-sheet';

export default async function CapabilitiesPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<WorkspaceSearchParams> }) {
  const { auth, workspace } = await requireWorkspace(params);
  return (
    <WorkspaceSheet workspace={workspace} csrf={auth.session.csrf} email={auth.email} section="capabilities" searchParams={await searchParams}>
      <section className="gaia-form provider-prose" aria-labelledby="tools-title">
        <div className="gaia-heading-info">
          <h3 id="tools-title">Outils métier Google</h3>
          <GaiaInfoButton label="Informations sur les outils métier Google">
            <p>Drive, Gmail et Sheets nécessitent une autorisation pour les outils métier, indépendante de la méthode de connexion à Gaia.</p>
          </GaiaInfoButton>
        </div>
        <GaiaEmptyState
          title="Réglage indisponible."
          description="La console fournisseur ne permet pas encore de configurer ces outils pour l’espace."
        />
      </section>
      <section className="gaia-form provider-prose" aria-labelledby="options-title">
        <h3 id="options-title">Options métier de l’espace</h3>
        <GaiaEmptyState
          title="Réglage indisponible."
          description="Aucune commande de configuration des options métier n’est actuellement disponible dans la console fournisseur."
        />
      </section>
    </WorkspaceSheet>
  );
}
