import { requireProviderSession } from '../../lib/session';
import { selectedConnection } from '../../src/service-ia';
import { ProviderConsole } from '../provider-console';
import { ServiceIaEditor } from './service-ia-editor';
import './service-ia.css';

export default async function ServiceIaPage({ searchParams }: {
  searchParams?: Promise<{ connexion?: string | string[] }>;
}) {
  const { auth, runtime } = await requireProviderSession();
  const { aiServices } = runtime;
  const allAssignments = runtime.workspaces.inferenceAssignments();
  const services = aiServices.services()
    .map(service => ({
      ...service,
      connections: aiServices.connections(service.id).map(connection => {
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
      }),
    }));
  const resolvedSearchParams = (await searchParams) ?? {};
  const selected = selectedConnection(services, resolvedSearchParams.connexion);

  return (
    <ProviderConsole title="Service IA" csrf={auth.session.csrf} section="service-ia">
      <ServiceIaEditor key={selected?.connection.id ?? 'all'} csrf={auth.session.csrf} services={services} selectedConnectionId={selected?.connection.id} />
    </ProviderConsole>
  );
}
