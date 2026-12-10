import { protectedForm } from '../../../../../lib/forms.ts';

// Deleting an inference connection of an AI service (ticket #215): a connection still assigned in at least
// one espace is refused — HTTP 409, with the espaces concerned named — and kept, with its key. Once no space
// uses it, the deletion succeeds, with the models pre-registered through it (none is assigned).
export async function POST(request: Request) {
  const result = await protectedForm(request);
  if (result instanceof Response) return result;
  const { form, runtime } = result;
  const connectionId = form.get('connectionId')?.trim() ?? '';
  try {
    runtime.aiServices.deleteConnection(connectionId, (target) => runtime.workspaces.spacesUsing(target));
    return new Response(null, { status: 204 });
  } catch (error) {
    if (!(error instanceof runtime.AiRegistryError)) throw error;
    const concerned = runtime.workspaces.spacesUsing({ connectionId });
    if (concerned.length) return Response.json({ error: error.message, spaces: concerned }, { status: 409 });
    return Response.json({ error: error.message, field: error.field }, { status: 422 });
  }
}
