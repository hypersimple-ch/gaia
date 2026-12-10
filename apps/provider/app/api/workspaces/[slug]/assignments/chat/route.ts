import { protectedForm } from '../../../../../../lib/forms.ts';
import type { StoredChatSettings } from '../../../../../../src/ai-assignments.ts';

// The conversational settings of the chat assignments of an espace (ticket #213): the description of each
// chat assignment, the default chat model and the order of the conversational reserves, pushed by route id
// over the administration channel and confirmed against the applied state. Only chat assignments are named.
export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const result = await protectedForm(request);
  if (result instanceof Response) return result;
  const { slug } = await params;
  const { form, runtime } = result;
  try {
    let parsed: unknown;
    try { parsed = JSON.parse(form.get('settings') ?? ''); } catch { throw new runtime.InputError('Réglages du chat invalides.'); }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new runtime.InputError('Réglages du chat invalides.');
    const value = parsed as Partial<StoredChatSettings>;
    const descriptions = value.descriptions ?? {};
    if (typeof descriptions !== 'object' || descriptions === null || Array.isArray(descriptions) ||
      Object.entries(descriptions).some(([id, text]) => !/^[A-Za-z0-9_-]{8,64}$/.test(id) || typeof text !== 'string' || text.length > 300 || /[\u0000-\u001f\u007f]/.test(text))) {
      throw new runtime.InputError('Chaque description compte au plus 300 caractères et nomme une affectation de chat.', 'descriptions');
    }
    const fallbackOrder = value.fallbackOrder ?? [];
    if (!Array.isArray(fallbackOrder) || fallbackOrder.length > 20 ||
      fallbackOrder.some(id => typeof id !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(id)) ||
      new Set(fallbackOrder).size !== fallbackOrder.length) {
      throw new runtime.InputError('L’ordre des secours nomme des affectations de chat distinctes.', 'fallbackOrder');
    }
    const defaultRouteId = value.defaultRouteId;
    if (defaultRouteId !== undefined && (typeof defaultRouteId !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(defaultRouteId))) {
      throw new runtime.InputError('Le modèle par défaut nomme une affectation de chat.', 'defaultRouteId');
    }
    const settings: StoredChatSettings = { descriptions, ...(defaultRouteId !== undefined ? { defaultRouteId } : {}), fallbackOrder };
    const applied = await runtime.workspaces.pushChatSettings(slug, settings);
    return Response.json(applied);
  } catch (error) {
    if (!(error instanceof runtime.InputError)) throw error;
    return Response.json({ error: error.message, field: error.field }, { status: 400 });
  }
}
