import { protectedForm } from '../../../../lib/forms.ts';

// Deleting a pre-registered model of the common registry (ticket #215): a model still assigned in at least
// one espace is refused — HTTP 409, with the espaces concerned named — and kept, disappeared or not. Once no
// space uses it, the deletion succeeds; the existing assignments of other models never move.
export async function POST(request: Request) {
  const result = await protectedForm(request);
  if (result instanceof Response) return result;
  const { form, runtime } = result;
  const modelId = form.get('modelId')?.trim() ?? '';
  try {
    runtime.aiServices.deleteModel(modelId, (target) => runtime.workspaces.spacesUsing(target));
    return new Response(null, { status: 204 });
  } catch (error) {
    if (!(error instanceof runtime.AiRegistryError)) throw error;
    const model = runtime.aiServices.models().find((candidate) => candidate.id === modelId);
    if (model) {
      const concerned = runtime.workspaces.spacesUsing({ connectionId: model.connectionId, model: model.modelId });
      if (concerned.length) return Response.json({ error: error.message, spaces: concerned }, { status: 409 });
    }
    return Response.json({ error: error.message, field: error.field }, { status: 422 });
  }
}
