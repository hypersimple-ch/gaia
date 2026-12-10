import { assignmentView } from '../../../../src/ai-assignments';
import { canEditWorkspaceSettings } from '../../../../src/workspaces';
import type { WorkspaceSearchParams } from '../../../../src/workspace-sheet';
import { AssignmentsEditor } from '../assignments/assignments-editor';
import { requireWorkspace } from '../require-workspace';
import { WorkspaceSheet } from '../workspace-sheet';
import '../assignments/assignments.css';
import '../branding/branding.css';
import './catalogue.css';

export default async function CataloguePage({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<WorkspaceSearchParams>;
}) {
  const { auth, runtime, workspace, slug } = await requireWorkspace(params);
  const editable = canEditWorkspaceSettings(workspace);
  const services = editable ? runtime.aiServices.services().map(service => ({
    ...service,
    connections: runtime.aiServices.connections(service.id).map(connection => ({
      ...connection,
      models: runtime.aiServices.models(connection.id),
    })),
  })) : [];
  let assignments;
  let settings;
  if (editable) {
    try {
      const stored = await runtime.workspaces.readInferenceRoutes(slug);
      assignments = stored.map(route => assignmentView(runtime.aiServices, route));
      settings = await runtime.workspaces.readChatSettings(slug);
    } catch { /* Assignments cannot be pushed without reading the current state of the instance. */ }
  }
  return (
    <WorkspaceSheet workspace={workspace} section="catalogue" csrf={auth.session.csrf} searchParams={await searchParams}>
      {editable ? (
        <AssignmentsEditor
          slug={slug}
          workspaceName={workspace.name}
          csrf={auth.session.csrf}
          services={services}
          assignments={assignments}
          settings={settings}
        />
      ) : (
        <p>Confirmez le provisionnement de l’espace avant de configurer ses routes IA.</p>
      )}
    </WorkspaceSheet>
  );
}
