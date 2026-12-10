import { workspaceActions } from '../../../../../src/inventory.ts';
import { providerLog } from '../../../../../src/log.ts';
import { protectedForm } from '../../../../../lib/forms.ts';
import { isRecoveryAction } from '../../../../../lib/recovery.ts';
import { workspaceRecoveryHref } from '../../../../../src/workspace-sheet.ts';

export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const result = await protectedForm(request);
  if (result instanceof Response) return result;
  const { slug } = await params;
  const { form, runtime: { InputError, workspaces } } = result;
  const action = form.get('action');
  if (!isRecoveryAction(action)) return new Response(null, { status: 400 });

  function back(feedback?: 'etat' | 'recover' | 'secret' | 'resume') {
    const vue = form.get('vue');
    const q = form.get('q');
    const location = workspaceRecoveryHref(slug, {
      vue: typeof vue === 'string' ? vue : undefined,
      q: typeof q === 'string' ? q : undefined,
    }, feedback);
    return new Response(null, {
      status: 303,
      headers: { Location: location, 'Cache-Control': 'no-store' },
    });
  }

  try {
    const workspace = workspaces.list().find((item) => item.slug === slug);
    if (!workspace) return new Response(null, { status: 404 });
    if (!workspaceActions(workspace).includes(action)) return back('etat');

    // Check eligibility and claim the invitation synchronously, before any other request can claim it.
    workspaces.resume(slug, action === 'resume' ? undefined : form);
    return back();
  } catch (error) {
    if (error instanceof InputError) return back(action);
    providerLog('Impossible d’enregistrer la reprise du provisionnement.', 'error');
    return new Response(null, { status: 500 });
  }
}
