import { fanOutConnectionOp } from '../../../../../lib/connection-push.ts';
import { protectedForm } from '../../../../../lib/forms.ts';

// Emergency disable of an inference connection (ticket #218, ADR 0001): push the disable command to every
// concerned tenant instance, blocking new calls and aborting in-flight calls on that connection only.
export async function POST(request: Request) {
  const result = await protectedForm(request);
  if (result instanceof Response) return result;
  const { form, runtime } = result;
  const connectionId = form.get('connectionId')?.trim() ?? '';
  let connection;
  try {
    connection = runtime.aiServices.connection(connectionId);
  } catch (error) {
    if (!(error instanceof runtime.AiRegistryError)) throw error;
    return Response.json({ error: error.message, field: error.field }, { status: 422 });
  }
  const { confirmed, results } = await fanOutConnectionOp(
    runtime.workspaces,
    connectionId,
    (slug) => runtime.workspaces.disableInferenceConnection(slug, connectionId),
  );
  if (!confirmed) return Response.json({ connection, confirmed, results }, { status: 502 });
  const disabled = runtime.aiServices.markConnectionDisabled(connectionId);
  return Response.json({ connection: disabled, confirmed, results }, { status: 200 });
}
