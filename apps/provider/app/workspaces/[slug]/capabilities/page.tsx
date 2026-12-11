import { GaiaInfoButton } from '@gaia/ui';
import { canEditWorkspaceSettings } from '../../../../src/workspaces';
import type { WorkspaceSearchParams } from '../../../../src/workspace-sheet';
import { requireWorkspace } from '../require-workspace';
import { WorkspaceSheet } from '../workspace-sheet';

export default async function CapabilitiesPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<WorkspaceSearchParams> }) {
  const { auth, workspace } = await requireWorkspace(params);
  const editable = canEditWorkspaceSettings(workspace);
  return (
    <WorkspaceSheet workspace={workspace} csrf={auth.session.csrf} section="capabilities" searchParams={await searchParams}>
      {!editable && <p>Réglages distants indisponibles : le provisionnement de l’espace n’est pas confirmé.</p>}
      <section className="gaia-form" aria-labelledby="tools-title">
        <div className="gaia-heading-info">
          <h3 id="tools-title">Outils métier Google</h3>
          <GaiaInfoButton label="Informations sur les outils métier Google">
            <p>Drive, Gmail et Sheets nécessitent une autorisation pour les outils métier, indépendante de la méthode de connexion à Gaia.</p>
          </GaiaInfoButton>
        </div>
        <p><strong>Réglage indisponible.</strong> La console fournisseur ne permet pas encore de configurer ces outils pour l’espace.</p>
      </section>
      <section className="gaia-form" aria-labelledby="options-title">
        <h3 id="options-title">Options métier de l’espace</h3>
        <p><strong>Réglage indisponible.</strong> Aucune commande de configuration des options métier n’est actuellement disponible dans la console fournisseur.</p>
      </section>
    </WorkspaceSheet>
  );
}
