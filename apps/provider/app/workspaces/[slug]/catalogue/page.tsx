import { listServicesWithConnections } from '../../../../src/inference-control-plane';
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
  // The fiche shows these settings once the provisioning of the espace is confirmed: before, nothing is read.
  const editable = canEditWorkspaceSettings(workspace);
  const services = editable
    ? listServicesWithConnections(runtime.inference, connection => ({
      ...connection,
      models: runtime.inference.models(connection.id),
    }))
    : [];
  let assignments;
  let settings;
  if (editable) {
    try {
      const catalogue = await runtime.inference.readSpaceCatalogue(slug);
      assignments = catalogue.assignments;
      settings = catalogue.settings;
    } catch { /* Assignments cannot be pushed without reading the current state of the instance. */ }
  }
  return (
    <WorkspaceSheet workspace={workspace} section="catalogue" csrf={auth.session.csrf} email={auth.email} searchParams={await searchParams}>
      <AssignmentsEditor
        slug={slug}
        workspaceName={workspace.name}
        csrf={auth.session.csrf}
        services={services}
        assignments={assignments}
        settings={settings}
      />
    </WorkspaceSheet>
  );
}
