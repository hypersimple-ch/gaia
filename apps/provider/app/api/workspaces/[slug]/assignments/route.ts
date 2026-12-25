import { protectedForm } from '../../../../../lib/forms.ts';

// Assigning an exact pre-registered model to a usage of an espace (tickets #212, #213, #214).
export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const result = await protectedForm(request);
  if (result instanceof Response) return result;
  const { slug } = await params;
  const { auth, form, runtime } = result;
  const outcome = await runtime.inference.assignModel(slug, form, auth.email);
  switch (outcome.status) {
    case 'created':
      return Response.json(outcome.assignment, { status: 201 });
    case 'updated':
      return Response.json(outcome.assignment, { status: 200 });
    case 'conflict':
      return Response.json({ error: outcome.error, field: outcome.field }, { status: 409 });
    case 'invalid':
      return Response.json({ error: outcome.error, field: outcome.field }, { status: 400 });
  }
}
