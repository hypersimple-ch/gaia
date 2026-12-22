import { requireProviderSession } from '../../lib/session';
import { listServicesWithConnections } from '../../src/ai-services';
import { selectedConnection } from '../../src/service-ia';
import { consoleTabTitle } from '../../src/page-title';
import { ProviderConsole } from '../provider-console';
import { ServiceIaEditor } from './service-ia-editor';
import './service-ia.css';

export const metadata = { title: consoleTabTitle('Service IA') };

export default async function ServiceIaPage({ searchParams }: {
  searchParams?: Promise<{ connexion?: string | string[] }>;
}) {
  const { auth, runtime } = await requireProviderSession();
  const { aiServices } = runtime;
  const allAssignments = runtime.workspaces.inferenceAssignments();
  const services = listServicesWithConnections(aiServices, (connection) => {
    const models = aiServices.models(connection.id);
    return {
      ...connection,
      discovery: aiServices.discovery(connection.id),
      models,
      // The espaces and assignments concerned (tickets #215/#218), from the mirror of pushed/read routes.
      spaces: runtime.workspaces.spacesUsing({ connectionId: connection.id }),
      assignments: allAssignments
        .filter(assignment => assignment.connectionId === connection.id)
        .map(({ slug, name, model, usage }) => ({ slug, name, model, usage })),
      modelSpaces: Object.fromEntries(models.map(model => [model.id, runtime.workspaces.spacesUsing({ connectionId: connection.id, model: model.modelId })])),
    };
  });
  const resolvedSearchParams = (await searchParams) ?? {};
  const selected = selectedConnection(services, resolvedSearchParams.connexion);

  const intro = (
    <p>
      Registre commun · Modèles préenregistrés par service et connexion d’inférence nommée.
      Un service se déclare une fois par son endpoint HTTPS public, qui ne change plus ensuite. Chaque connexion porte sa propre clé&nbsp;:
      écrite une seule fois, chiffrée au repos, jamais renvoyée par une lecture et jamais envoyée ailleurs qu’à l’endpoint déclaré.
      Le registre publie les tarifs externes communiqués par le service (ou «&nbsp;non communiqué&nbsp;»), sans aucun barème en crédits Gaia.
    </p>
  );

  return (
    <ProviderConsole
      title="Service IA"
      titleInfo={intro}
      titleInfoLabel="Informations sur Service IA"
      csrf={auth.session.csrf}
      email={auth.email}
      section="service-ia"
    >
      <ServiceIaEditor key={selected?.connection.id ?? 'all'} csrf={auth.session.csrf} services={services} selectedConnectionId={selected?.connection.id} />
    </ProviderConsole>
  );
}
