import { protectedForm } from '../../../lib/forms';

export async function POST(request: Request) {
  const operation = await protectedForm(request, 32_768);
  if (operation instanceof Response) return operation;
  const { form, runtime } = operation;

  try {
    // The store claims the slug before starting the provisioner, including for concurrent requests.
    const slug = runtime.workspaces.create(form);
    return new Response(null, {
      status: request.headers.get('accept') === 'application/json' ? 201 : 303,
      headers: { Location: `/#espace-${encodeURIComponent(slug)}` },
    });
  } catch (error) {
    if (!(error instanceof runtime.InputError)) throw error;
    // Keep entered values in the existing form, not in a URL, cookie, or response body.
    return Response.json({ error: error.message, field: error.field }, { status: 422 });
  }
}
