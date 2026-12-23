import { GaiaEmptyState, GaiaInfoButton } from '@gaia/ui';
import type { WorkspaceSearchParams } from '../../../../src/workspace-sheet';
import { canEditWorkspaceSettings } from '../../../../src/workspaces';
import { requireWorkspace, workspaceSheetMetadata } from '../require-workspace';
import { WorkspaceSheet } from '../workspace-sheet';
import { FeedbackSettingEditor } from './feedback-setting-editor';
import { GoogleToolsEditor } from './google-tools-editor';

export const generateMetadata = workspaceSheetMetadata('capabilities');

export default async function CapabilitiesPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<WorkspaceSearchParams> }) {
  const { auth, runtime, workspace, slug } = await requireWorkspace(params);
  // The fiche shows these settings once the provisioning of the espace is confirmed: before, nothing is asked
  // of the espace.
  let feedback;
  let googleTools;
  if (canEditWorkspaceSettings(workspace)) {
    [feedback, googleTools] = await Promise.all([
      runtime.workspaces.readFeedbackSetting(slug).catch(() => undefined),
      runtime.workspaces.readGoogleToolsCapabilities(slug).catch(() => undefined),
    ]);
  }
  return (
    <WorkspaceSheet workspace={workspace} csrf={auth.session.csrf} email={auth.email} section="capabilities" searchParams={await searchParams}>
      <section className="gaia-form" aria-labelledby="feedback-title">
        <div className="gaia-heading-info">
          <h3 id="feedback-title">Avis des utilisateurs</h3>
          <GaiaInfoButton label="Informations sur les avis des utilisateurs">
            <p>Allumé, «&nbsp;Donner votre avis&nbsp;» apparaît en bas de la barre latérale de l’espace. Éteint, le bouton disparaît&nbsp;; les avis déjà reçus restent dans la page Avis.</p>
          </GaiaInfoButton>
        </div>
        <FeedbackSettingEditor key={slug} slug={slug} csrf={auth.session.csrf} initialSetting={feedback} />
      </section>
      <section className="gaia-form" aria-labelledby="tools-title">
        <div className="gaia-heading-info">
          <h3 id="tools-title">Outils métier Google</h3>
          <GaiaInfoButton label="Informations sur les outils métier Google">
            <p>Activez uniquement les capacités autorisées pour cet espace. Chaque collaborateur autorise ensuite son propre compte Google dans ses réglages privés, indépendamment de la connexion à Gaia.</p>
          </GaiaInfoButton>
        </div>
        <GoogleToolsEditor
          key={slug}
          slug={slug}
          name={workspace.name}
          csrf={auth.session.csrf}
          initialSetting={googleTools}
          brokerConfigured={Boolean(runtime.googleToolsBroker)}
        />
      </section>
      <section className="gaia-form" aria-labelledby="options-title">
        <h3 id="options-title">Options métier de l’espace</h3>
        <GaiaEmptyState
          title="Réglage indisponible."
          description="Aucune commande de configuration des options métier n’est actuellement disponible dans la console fournisseur."
        />
      </section>
    </WorkspaceSheet>
  );
}
