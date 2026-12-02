import { createHmac } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { slugPattern } from '../../../../../../src/workspaces';
import { providerLog } from '../../../../../../src/log.ts';
import { protectedForm } from '../../../../../../lib/forms';

const workspaceSlug = new RegExp(`^${slugPattern}$`);
const headers = { 'Cache-Control': 'no-store' };

export async function POST(request: Request, { params }: {
  params: Promise<{ slug: string; operation: string }>;
}) {
  const { slug, operation } = await params;
  if (slug.length > 30 || !workspaceSlug.test(slug) ||
      !['handoff', 'acknowledge', 'reissue', 'correct-email'].includes(operation)) {
    return new Response(null, { status: 404, headers });
  }
  const result = await protectedForm(request);
  if (result instanceof Response) return result;
  const { runtime: { workspaces, InputError }, form, auth } = result;

  // A delayed confirmation must not clear a replacement that this session never saw.
  function receipt(invitationUrl: string) {
    return createHmac('sha256', auth.session.csrf).update(invitationUrl).digest('base64url');
  }

  try {
    if (operation === 'handoff') {
      const handoff = workspaces.handoff(slug);
      return Response.json({ ...handoff, receipt: receipt(handoff.invitationUrl) }, { headers });
    }
    if (operation === 'acknowledge') {
      if (form.get('receipt') !== receipt(workspaces.handoff(slug).invitationUrl)) {
        return Response.json({ error: 'Le lien a changé. Affichez la nouvelle invitation avant de confirmer sa transmission.' }, { status: 409, headers });
      }
      workspaces.acknowledge(slug);
    } else {
      await workspaces.reissue(slug, operation === 'correct-email' ? form : undefined);
    }
    revalidatePath('/');
    return new Response(null, { status: 204, headers });
  } catch (error) {
    if (error instanceof InputError) return Response.json({ error: error.message }, { status: 400, headers });
    providerLog('Erreur interne dans la gestion de la première invitation.', 'error');
    return new Response(null, { status: 500, headers });
  }
}
