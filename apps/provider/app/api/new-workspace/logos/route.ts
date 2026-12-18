import { logoSizeLimit, logoSizeMessage } from '@gaia/provisioning/logo';
import { protectedUpload } from '../../../../lib/forms';

// A logo file chosen with « Nouvel espace » (#237), before the espace exists: checked, then kept in the console
// until the espace is created and provisioned. One byte over the limit is enough to know the file is too large.
export async function POST(request: Request) {
  const result = await protectedUpload(request, logoSizeLimit + 1);
  if (result instanceof Response) {
    if (result.status !== 413) return result;
    return new Response(logoSizeMessage, { status: 400 });
  }
  const { name, content, runtime } = result;
  try {
    return Response.json(await runtime.workspaces.stageLogo(null, name, content), { status: 201 });
  } catch (error) {
    if (!(error instanceof runtime.InputError)) throw error;
    return new Response(error.message, { status: 400 });
  }
}
