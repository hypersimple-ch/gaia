import { protectedForm } from '../../../../../lib/forms.ts';

// Guarded deletion of an inference connection (ticket #215).
export async function POST(request: Request) {
  const result = await protectedForm(request);
  if (result instanceof Response) return result;
  const { form, runtime } = result;
  const outcome = runtime.inference.deleteConnection(form.get('connectionId')?.trim() ?? '');
  if (outcome.status === 'deleted') return new Response(null, { status: 204 });
  if (outcome.status === 'conflict') return Response.json({ error: outcome.error, spaces: outcome.spaces }, { status: 409 });
  return Response.json({ error: outcome.error, field: outcome.field }, { status: 422 });
}
