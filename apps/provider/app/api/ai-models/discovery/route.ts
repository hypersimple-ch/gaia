import { protectedForm } from '../../../../lib/forms.ts';

// Discovering the models a connection's key gives access to (ticket #210): the service is asked for its list
// of models, which triggers no generation. The answer is what the connection now knows: the models its key
// gives access to, and those the operator pre-registered, as they now stand — a model the service no longer
// declares is flagged there, and kept. A service that fails is answered as such, with what was discovered
// before left as it was.
export async function POST(request: Request) {
  const result = await protectedForm(request);
  if (result instanceof Response) return result;
  const { form, runtime } = result;
  const connectionId = form.get('connectionId') ?? '';
  try {
    const discovery = await runtime.aiServices.discoverModels(connectionId);
    return Response.json({ discovery, models: runtime.aiServices.models(connectionId) });
  } catch (error) {
    if (!(error instanceof runtime.AiRegistryError)) throw error;
    return Response.json({ error: error.message, field: error.field }, { status: 422 });
  }
}
