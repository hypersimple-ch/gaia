import { logoSizeLimit, logoSizeMessage } from '@gaia/provisioning/logo';
import { protectedUpload } from '../../../../../../lib/forms';

// A logo file chosen on the page Apparence (#232): checked, then kept in the console until the apparence is
// saved. One byte over the limit is enough to know the file is too large.
export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const result = await protectedUpload(request, logoSizeLimit + 1);
  if (result instanceof Response) {
    if (result.status !== 413) return result;
    return new Response(logoSizeMessage, { status: 400 });
  }
  const { slug } = await params;
  const { name, content, runtime } = result;
  try {
    return Response.json(await runtime.workspaces.stageLogo(slug, name, content), { status: 201 });
  } catch (error) {
    if (!(error instanceof runtime.InputError)) throw error;
    return new Response(error.message, { status: 400 });
  }
}
