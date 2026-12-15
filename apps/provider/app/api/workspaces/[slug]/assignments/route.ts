import { randomUUID } from 'node:crypto';
import { protectedForm } from '../../../../../lib/forms.ts';
import { assignmentView, parseAssignmentForm, resolveChoice, singletonRouteId, singletonUsages, validateDescription, type StoredAssignment } from '../../../../../src/ai-assignments.ts';

// Assigning an exact pre-registered model to a usage of an espace (tickets #212, #213, #214): the console
// pushes the connection (write-only key) and the AI route to the concerned instance over the administration
// channel, then confirms the applied state. A service and a key alone are never a valid choice. The same
// pre-registered model may serve several assignments: each chat push creates its own route id, so names
// and tariffs stay independent per assignment; a `routeId` field edits an existing assignment in place.
// Condensation and memory keep one active assignment: a new choice replaces the active slot cleanly.
export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const result = await protectedForm(request);
  if (result instanceof Response) return result;
  const { slug } = await params;
  const { auth, form, runtime } = result;
  try {
    const choice = parseAssignmentForm(form);
    const model = resolveChoice(runtime.aiServices, choice);
    validateDescription(choice);
    const requested = form.get('routeId')?.trim() ?? '';
    let routeId = requested;
    let existing: StoredAssignment | undefined;
    if (requested || singletonUsages.includes(choice.usage)) {
      const storedRoutes = await runtime.workspaces.readInferenceRoutes(slug);
      if (requested && choice.usage === 'chat') {
        existing = storedRoutes.find(route => route.id === requested);
        if (!existing) {
          return Response.json({ error: 'Cette affectation est introuvable. Actualisez avant de réessayer.', field: 'routeId' }, { status: 400 });
        }
      } else if (requested) {
        existing = storedRoutes.find(route => route.id === requested);
        if (existing && existing.usage !== choice.usage) {
          return Response.json({ error: 'L’usage d’une affectation existante ne peut pas être changé.', field: 'usage' }, { status: 400 });
        }
        if (!existing) existing = storedRoutes.find(route => route.usage === choice.usage);
      } else {
        existing = storedRoutes.find(route => route.usage === choice.usage);
        routeId = singletonRouteId(choice.usage, storedRoutes, model.id);
      }
    } else {
      routeId = `route-${randomUUID().replaceAll('-', '').slice(0, 20)}`;
    }
    if (existing) {
      if (form.get('approve')?.trim() !== 'yes') {
        return Response.json({ error: 'Prévisualisez et approuvez explicitement le changement d’affectation avant de l’appliquer.', field: 'approve' }, { status: 400 });
      }
      const expectedRevision = form.get('expectedRevision')?.trim() ?? '';
      if (existing.revision && expectedRevision !== existing.revision) {
        return Response.json({ error: 'Cette affectation a été modifiée entre-temps. Prévisualisez à nouveau avant d’approuver.', field: 'expectedRevision' }, { status: 409 });
      }
    }
    await runtime.workspaces.pushInferenceConnection(slug, runtime.aiServices.connectionPush(model.connectionId));
    const stored = await runtime.workspaces.pushInferenceRoute(slug, routeId, {
      connectionId: model.connectionId, model: model.modelId, usage: choice.usage, name: choice.name,
      inputCreditsPerMillion: choice.inputCreditsPerMillion, outputCreditsPerMillion: choice.outputCreditsPerMillion,
      ...(model.contextWindow !== null ? { contextWindow: model.contextWindow } : {}),
      ...(model.maxOutputTokens !== null ? { maxOutputTokens: model.maxOutputTokens } : {}),
      ...(existing ? { approve: true as const, approvedBy: auth.email, ...(existing.revision ? { expectedRevision: existing.revision } : {}) } : {}),
    });
    if (choice.usage === 'chat' && (choice.description !== '' || requested !== '')) {
      const settings = await runtime.workspaces.readChatSettings(slug);
      const descriptions = { ...settings.descriptions };
      if (choice.description) descriptions[routeId] = choice.description;
      else delete descriptions[routeId];
      if (choice.description || routeId in settings.descriptions) {
        await runtime.workspaces.pushChatSettings(slug, { ...settings, descriptions });
      }
    }
    return Response.json(assignmentView(runtime.aiServices, stored), { status: requested ? 200 : 201 });
  } catch (error) {
    if (!(error instanceof runtime.InputError)) throw error;
    return Response.json({ error: error.message, field: error.field }, { status: error.field === 'expectedRevision' ? 409 : 400 });
  }
}
