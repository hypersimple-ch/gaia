import { protectedForm } from '../../../../../lib/forms.ts';

// Rotating an inference connection's key (ticket #218, ADR 0001).
export async function POST(request: Request) {
  const result = await protectedForm(request);
  if (result instanceof Response) return result;
  const { form, runtime } = result;
  const outcome = await runtime.inference.rotateConnection(form.get('connectionId')?.trim() ?? '', form);
  if (outcome.status === 'invalid') return Response.json({ error: outcome.error, field: outcome.field }, { status: 422 });
  if (outcome.status === 'partial') return Response.json({ confirmed: false, results: outcome.results }, { status: 502 });
  return Response.json({ connection: outcome.connection, confirmed: true, results: outcome.results }, { status: 200 });
}
