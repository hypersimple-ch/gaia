import { protectedForm } from '../../../../../lib/forms.ts';

export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const result = await protectedForm(request, 32_768);
  if (result instanceof Response) return result;
  const { slug } = await params;
  const { form, runtime, auth } = result;
  try {
    await runtime.workspaces.updateCatalogue(slug, form, auth.email);
    return new Response(null, { status: 204 });
  } catch (error) {
    if (!(error instanceof runtime.InputError)) throw error;
    return new Response(error.message, { status: 400 });
  }
}
