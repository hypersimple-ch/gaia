import { protectedForm } from '../../../../../../lib/forms';

export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const result = await protectedForm(request);
  if (result instanceof Response) return result;
  const { slug } = await params;
  const { runtime } = result;
  try {
    // The tenant read may reconcile a pending local intent, so this is never a GET route.
    return Response.json(await runtime.workspaces.readBranding(slug));
  } catch (error) {
    if (!(error instanceof runtime.InputError)) throw error;
    return new Response(error.message, { status: 400 });
  }
}
