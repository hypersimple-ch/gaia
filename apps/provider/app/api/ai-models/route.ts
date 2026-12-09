import { protectedForm } from '../../../lib/forms.ts';

// Pre-registering a model in the common registry (ticket #210): only a model this connection's key
// discovered can be pre-registered, with the metadata its service published. No free identifier is accepted,
// and no Gaia credit scale is kept here.
export async function POST(request: Request) {
  const result = await protectedForm(request);
  if (result instanceof Response) return result;
  const { form, runtime } = result;
  try {
    const model = runtime.aiServices.registerModel(form.get('connectionId') ?? '', form);
    return Response.json(model, { status: 201 });
  } catch (error) {
    if (!(error instanceof runtime.AiRegistryError)) throw error;
    return Response.json({ error: error.message, field: error.field }, { status: 422 });
  }
}
