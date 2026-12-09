import { protectedForm } from '../../../../../lib/forms.ts';

// Recording a named inference connection of an AI service (ticket #209): its key is written once and never
// answered.
export async function POST(request: Request, { params }: { params: Promise<{ serviceId: string }> }) {
  const result = await protectedForm(request);
  if (result instanceof Response) return result;
  const { serviceId } = await params;
  const { form, runtime } = result;
  try {
    const connection = runtime.aiServices.registerConnection(serviceId, form);
    return Response.json(connection, { status: 201 });
  } catch (error) {
    if (!(error instanceof runtime.AiRegistryError)) throw error;
    return Response.json({ error: error.message, field: error.field }, { status: 422 });
  }
}
