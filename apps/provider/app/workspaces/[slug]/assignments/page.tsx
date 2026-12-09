import { notFound } from 'next/navigation';
import { canEditWorkspaceSettings } from '../../../../src/workspaces';
import { assignmentView } from '../../../../src/ai-assignments';
import { requireProviderSession } from '../../../../lib/session';
import { ProviderConsole } from '../../../provider-console';
import { AssignmentsEditor } from './assignments-editor';
import '../branding/branding.css';
import './assignments.css';
import '../catalogue/catalogue.css';

export default async function AssignmentsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { auth, runtime } = await requireProviderSession();
  const { slug } = await params;
  const workspace = runtime.workspaces.list().find(entry => entry.slug === slug);
  if (!workspace || !canEditWorkspaceSettings(workspace)) notFound();
  const services = runtime.aiServices.services().map(service => ({
    ...service,
    connections: runtime.aiServices.connections(service.id).map(connection => ({
      ...connection,
      models: runtime.aiServices.models(connection.id),
    })),
  }));
  let assignments;
  let settings;
  try {
    const stored = await runtime.workspaces.readInferenceRoutes(slug);
    assignments = stored.filter(route => route.usage === 'chat').map(route => assignmentView(runtime.aiServices, route));
    settings = await runtime.workspaces.readChatSettings(slug);
  } catch { /* Assignments cannot be pushed without reading the current state of the instance. */ }
  return <ProviderConsole title="Affectations IA" csrf={auth.session.csrf}>
    <a className="provider-control provider-control-outline branding-back" href={`/#espace-${encodeURIComponent(slug)}`}>Retour aux espaces</a>
    <h2>{workspace.name}</h2>
    <AssignmentsEditor slug={slug} csrf={auth.session.csrf} services={services} assignments={assignments} settings={settings} />
  </ProviderConsole>;
}