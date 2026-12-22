// The per-space AI assignments the supplier console pushes to a tenant instance (tickets #212, #214).
//
// An assignment names one exact pre-registered model (by its AiRegisteredModel.id in the common registry)
// for one usage — chat, condensation du contexte or mémoire persistante — with its local displayed name
// and two independent tariffs in AI credits per million tokens, set by the operator, never deduced from
// the supplier's published price. A service and a key alone are never a valid choice: the selector resolves
// service / connection label / pre-registered model id. Condensation and memory are singleton usages: at
// most one active assignment each per espace; memory is configuration only (no Hindsight here).
import type { AiRegisteredModel, AiServiceRegistry } from './ai-services.ts';
import { aiUsages, singletonUsages, type AiUsage } from './ai-usages.ts';
import { buildAssignmentPreview, type AssignmentPreview } from './assignment-preview.ts';
import { InputError } from './workspaces.ts';

export { aiUsages, singletonUsages, usageLabels, type AiUsage } from './ai-usages.ts';
export { buildAssignmentPreview, type AssignmentChangeKind, type AssignmentPreview, type AssignmentPreviewSnapshot } from './assignment-preview.ts';
export {
  buildRouteRows,
  partitionAssignmentError,
  partitionChatSettingsError,
  type AssignedRouteRow,
  type RouteRow,
  type RouteServiceSummary,
  type UnassignedRouteRow,
} from './routes-ia.ts';
// One assignment of an espace, as the instance stores and returns it (no key).
export type StoredAssignment = {
  id: string; connectionId: string; model: string; usage: AiUsage; name: string;
  inputCreditsPerMillion: number; outputCreditsPerMillion: number;
  contextWindow?: number; maxOutputTokens?: number;
  revision?: string; approvedBy?: string; approvedAt?: string;
};

// The conversational settings of the chat assignments of an espace (ticket #213), as the instance stores
// and returns them: a description per assignment, the default chat assignment and the order of the
// conversational reserves, all by route id. « Good » and « Fast » are free names, never routing roles.
export type StoredChatSettings = { descriptions: Record<string, string>; defaultRouteId?: string; fallbackOrder: string[] };

// What the console shows for one assignment: the exact pre-registered model it names, resolved to
// service / connection label / model id, with its usage, local name and two tariffs.
export type AiAssignment = Omit<StoredAssignment, 'contextWindow' | 'maxOutputTokens'> & {
  modelId: string; modelRegistryId: string; serviceId: string; serviceLabel: string; connectionName: string; connectionLabel: string; available: boolean;
  capabilities: string[]; contextWindow: number | null; maxOutputTokens: number | null; priceLabel: string;
};
export type AssignmentChoice = { modelRegistryId: string; usage: AiUsage; name: string; description: string; inputCreditsPerMillion: number; outputCreditsPerMillion: number };

const nameRE = /^[^\u0000-\u001f\u007f]{1,120}$/;

function tariff(raw: string, field: string): number {
  if (!/^\d+$/.test(raw.trim())) throw new InputError('Saisissez un tarif en crédits IA par million de tokens (nombre entier).', field);
  const value = Number(raw.trim());
  if (!Number.isSafeInteger(value) || value > 2_147_483_647) throw new InputError('Saisissez un tarif en crédits IA par million de tokens (nombre entier).', field);
  return value;
}

export function parseAssignmentForm(form: URLSearchParams): AssignmentChoice {
  const usage = form.get('usage')?.trim() || 'chat';
  if (!aiUsages.includes(usage as AiUsage)) throw new InputError('Cet usage n’est pas pris en charge.', 'usage');
  return {
    modelRegistryId: form.get('model')?.trim() ?? '',
    usage: usage as AiUsage,
    name: form.get('name')?.trim() ?? '',
    description: form.get('description')?.trim() ?? '',
    inputCreditsPerMillion: tariff(form.get('inputCreditsPerMillion') ?? '', 'inputCreditsPerMillion'),
    outputCreditsPerMillion: tariff(form.get('outputCreditsPerMillion') ?? '', 'outputCreditsPerMillion'),
  };
}

// The description of a chat assignment: at most 300 characters, no control character. Other usages carry
// no conversational description.
export function validateDescription(choice: AssignmentChoice) {
  if (choice.usage !== 'chat') return;
  if (choice.description.length > 300 || /[\u0000-\u001f\u007f]/.test(choice.description)) {
    throw new InputError('Saisissez une description de 300 caractères au plus.', 'description');
  }
}

// Resolves an assignment choice to the exact pre-registered model it names. A service and a key alone are
// never a valid choice: the registry id must name a pre-registered model of a known connection. A model the
// last successful discovery no longer listed is refused (ticket #215): no new assignment may name it; the
// existing assignments keep it, neither replaced nor erased.
export function resolveChoice(registry: AiServiceRegistry, choice: AssignmentChoice): AiRegisteredModel {
  if (!aiUsages.includes(choice.usage)) throw new InputError('Cet usage n’est pas pris en charge.', 'usage');
  if (!nameRE.test(choice.name)) throw new InputError('Saisissez un nom de modèle affiché de 1 à 120 caractères.', 'name');
  const model = registry.models().find(candidate => candidate.id === choice.modelRegistryId);
  if (!model) throw new InputError('Choisissez un modèle préenregistré\u00a0: le service et la clé seuls ne constituent pas un choix valide.', 'model');
  if (!model.available) throw new InputError('Ce modèle a disparu du service\u00a0: aucune nouvelle affectation ne peut le nommer. Les affectations existantes sont conservées.', 'model');
  const service = registry.services().find(candidate => candidate.id === model.serviceId);
  const connection = service && registry.connections(service.id).find(candidate => candidate.id === model.connectionId);
  if (!service || !connection) throw new InputError('Cette connexion d’inférence est introuvable.', 'model');
  return model;
}

// What the console shows of a stored assignment: the registry model it names, with service and connection
// labels. A stored assignment whose model left the registry keeps its stored identity, shown as such.
export function assignmentView(registry: AiServiceRegistry, stored: StoredAssignment): AiAssignment {
  const model = registry.models().find(candidate => candidate.connectionId === stored.connectionId && candidate.modelId === stored.model);
  const service = model && registry.services().find(candidate => candidate.id === model.serviceId);
  const connection = service && registry.connections(service.id).find(candidate => candidate.id === stored.connectionId);
  return {
    ...stored,
    modelId: stored.model,
    modelRegistryId: model?.id ?? '', serviceId: service?.id ?? '', serviceLabel: service?.label ?? '',
    connectionName: connection?.label ?? '',
    connectionLabel: connection ? `${service!.label}/${connection.label}` : stored.connectionId,
    available: model?.available ?? false,
    capabilities: model?.capabilities ?? [],
    contextWindow: model?.contextWindow ?? stored.contextWindow ?? null,
    maxOutputTokens: model?.maxOutputTokens ?? stored.maxOutputTokens ?? null,
    priceLabel: model?.priceLabel ?? 'non communiqué',
  };
}

export function previewAssignmentChange(
  registry: AiServiceRegistry,
  current: AiAssignment,
  choice: AssignmentChoice,
  currentDescription = '',
): AssignmentPreview {
  const model = resolveChoice(registry, choice);
  validateDescription(choice);
  const service = registry.services().find(candidate => candidate.id === model.serviceId)!;
  const connection = registry.connections(service.id).find(candidate => candidate.id === model.connectionId)!;
  return buildAssignmentPreview(current, {
    serviceLabel: service.label,
    connectionLabel: `${service.label}/${connection.label}`,
    modelId: model.modelId,
    modelRegistryId: model.id,
    capabilities: model.capabilities,
    contextWindow: model.contextWindow,
    maxOutputTokens: model.maxOutputTokens,
  }, choice, currentDescription);
}
// The route id that keeps a singleton usage to one active assignment: pushing a new choice over the active
// slot replaces it cleanly; with no active assignment yet, the new route takes the slot by its model id.
export function singletonRouteId(usage: AiUsage, stored: StoredAssignment[], modelRegistryId: string): string {
  return stored.find(route => route.usage === usage)?.id ?? `route-${modelRegistryId}`;
}