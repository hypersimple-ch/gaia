import { assignmentView } from '../../../../src/ai-assignments';
import { listServicesWithConnections } from '../../../../src/ai-services';
import { canEditWorkspaceSettings } from '../../../../src/workspaces';
import type { WorkspaceSearchParams } from '../../../../src/workspace-sheet';
import { AssignmentsEditor } from '../assignments/assignments-editor';
import { requireWorkspace, workspaceSheetMetadata } from '../require-workspace';
import { WorkspaceSheet } from '../workspace-sheet';
import '../assignments/assignments.css';

export const generateMetadata = workspaceSheetMetadata('catalogue');

export default async function CataloguePage({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<WorkspaceSearchParams>;
}) {
  const { auth, runtime, workspace, slug } = await requireWorkspace(params);
  const editable = canEditWorkspaceSettings(workspace);
  const services = editable
    ? listServicesWithConnections(runtime.aiServices, connection => ({
      ...connection,
      models: runtime.aiServices.models(connection.id),
    }))
    : [];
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
    <WorkspaceSheet workspace={workspace} section="catalogue" csrf={auth.session.csrf} email={auth.email} searchParams={await searchParams}>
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
