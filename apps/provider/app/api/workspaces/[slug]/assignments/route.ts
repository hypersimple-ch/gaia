import { randomUUID } from 'node:crypto';
import { protectedForm } from '../../../../../lib/forms.ts';
import { assignmentView, parseAssignmentForm, resolveChoice, singletonRouteId, singletonUsages, validateDescription } from '../../../../../src/ai-assignments.ts';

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
  const { form, runtime } = result;
  try {
    const choice = parseAssignmentForm(form);
    const model = resolveChoice(runtime.aiServices, choice);
    validateDescription(choice);
    const requested = form.get('routeId')?.trim() ?? '';
    let routeId = requested;
    if (requested && choice.usage === 'chat') {
      const stored = await runtime.workspaces.readInferenceRoutes(slug);
      if (!stored.some(route => route.id === requested)) {
        return Response.json({ error: 'Cette affectation est introuvable. Actualisez avant de réessayer.', field: 'routeId' }, { status: 400 });
      }
    } else if (!requested && singletonUsages.includes(choice.usage)) {
      // The active slot of a singleton usage is read from the instance, so the push replaces it in place.
      const current = await runtime.workspaces.readInferenceRoutes(slug);
      routeId = singletonRouteId(choice.usage, current, model.id);
    } else if (!requested) {
      routeId = `route-${randomUUID().replaceAll('-', '').slice(0, 20)}`;
    }
    await runtime.workspaces.pushInferenceConnection(slug, runtime.aiServices.connectionPush(model.connectionId));
    const stored = await runtime.workspaces.pushInferenceRoute(slug, routeId, {
      connectionId: model.connectionId, model: model.modelId, usage: choice.usage, name: choice.name,
      inputCreditsPerMillion: choice.inputCreditsPerMillion, outputCreditsPerMillion: choice.outputCreditsPerMillion,
    });
    // The description of a chat assignment belongs to the conversational settings of the espace; the other
    // settings (default, fallback order) are preserved exactly as the instance holds them.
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
    return Response.json({ error: error.message, field: error.field }, { status: 400 });
  }
}
