import { GaiaEmptyState, GaiaInfoButton } from '@gaia/ui';
import type { WorkspaceSearchParams } from '../../../../src/workspace-sheet';
import { canEditWorkspaceSettings } from '../../../../src/workspaces';
import { requireWorkspace } from '../require-workspace';
import { WorkspaceSheet } from '../workspace-sheet';
import { FeedbackSettingEditor } from './feedback-setting-editor';

export default async function CapabilitiesPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<WorkspaceSearchParams> }) {
  const { auth, runtime, workspace, slug } = await requireWorkspace(params);
  const editable = canEditWorkspaceSettings(workspace);
  let feedback;
  if (editable) {
    try { feedback = await runtime.workspaces.readFeedbackSetting(slug); } catch { /* The instance may be temporarily unavailable. */ }
  }
  return (
    <WorkspaceSheet workspace={workspace} csrf={auth.session.csrf} email={auth.email} section="capabilities" searchParams={await searchParams}>
      <section className="gaia-form provider-prose" aria-labelledby="feedback-title">
        <div className="gaia-heading-info">
          <h3 id="feedback-title">Avis des utilisateurs</h3>
          {editable && (
            <GaiaInfoButton label="Informations sur les avis des utilisateurs">
              <p>Allumé, « Donner votre avis » apparaît en bas de la barre latérale de l’espace. Éteint, le bouton disparaît ; les avis déjà reçus restent dans la page Avis.</p>
            </GaiaInfoButton>
          )}
        </div>
        {editable ? <FeedbackSettingEditor key={slug} slug={slug} csrf={auth.session.csrf} initialSetting={feedback} />
          : <p className="provider-muted">Recueil des avis indisponible : le provisionnement de l’espace n’est pas confirmé.</p>}
      </section>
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
