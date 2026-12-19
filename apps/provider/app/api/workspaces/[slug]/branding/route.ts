import { protectedForm } from '../../../../../lib/forms';

export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const result = await protectedForm(request);
  if (result instanceof Response) return result;
  const { slug } = await params;
  const { form, runtime } = result;
  try {
    await runtime.workspaces.updateBranding(slug, form);
    return new Response(null, { status: 204 });
  } catch (error) {
    if (!(error instanceof runtime.InputError)) throw error;
    // Refused, the espace has not changed; not confirmed, it may have: the page then offers to check it (#236).
    return new Response(error.message, { status: error.unconfirmed ? 502 : 400 });
  }
}
