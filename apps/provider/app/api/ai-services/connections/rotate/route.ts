import { fanOutConnectionOp } from '../../../../../lib/connection-push.ts';
import { protectedForm } from '../../../../../lib/forms.ts';

// Rotating an inference connection's key (ticket #218, ADR 0001): store the new write-only key encrypted
// at rest and push it to every concerned tenant instance. Confirmed only after all instances acknowledge.
export async function POST(request: Request) {
  const result = await protectedForm(request);
  if (result instanceof Response) return result;
  const { form, runtime } = result;
  const connectionId = form.get('connectionId')?.trim() ?? '';
  let push;
  try {
    push = runtime.aiServices.prepareRotationPush(connectionId, form);
  } catch (error) {
    if (!(error instanceof runtime.AiRegistryError)) throw error;
    return Response.json({ error: error.message, field: error.field }, { status: 422 });
  }
  const { confirmed, results } = await fanOutConnectionOp(
    runtime.workspaces,
    connectionId,
    (slug) => runtime.workspaces.pushInferenceConnection(slug, push),
  );
  if (!confirmed) return Response.json({ confirmed, results }, { status: 502 });
  const connection = runtime.aiServices.rotateConnectionKey(connectionId, form);
  return Response.json({ connection, confirmed, results }, { status: 200 });
}
