import type { AiAssignment } from './inference-control-plane.ts';
import { aiUsages, usageLabels, type AiUsage } from './ai-usages.ts';
import { selectedConnection, serviceIaConnectionHref } from './service-ia.ts';

export type RouteServiceSummary = {
  id: string;
  label: string;
  connections: { id: string; label: string }[];
};

export type AssignedRouteRow = {
  kind: 'assigned';
  id: string;
  name: string;
  usage: AiUsage;
  usageLabel: string;
  serviceLabel: string;
  connectionName: string;
  connectionHref?: string;
  modelId: string;
  inputCreditsPerMillion: number;
  outputCreditsPerMillion: number;
  available: boolean;
  approvedBy?: string;
  approvedAt?: string;
  assignment: AiAssignment;
};

export type UnassignedRouteRow = {
  kind: 'unassigned';
  usage: AiUsage;
  usageLabel: string;
  statusLabel: 'Non affectée';
};

export type RouteRow = AssignedRouteRow | UnassignedRouteRow;

function resolveConnectionDisplay(assignment: AiAssignment, services: RouteServiceSummary[]) {
  const match = assignment.connectionId ? selectedConnection(services, assignment.connectionId) : undefined;
  if (match) {
    return {
      serviceLabel: match.service.label,
      connectionName: match.connection.label,
      connectionHref: serviceIaConnectionHref(match.connection.id),
    };
  }
  return {
    serviceLabel: assignment.serviceLabel,
    connectionName: assignment.connectionName || assignment.connectionLabel,
    connectionHref: assignment.connectionId ? serviceIaConnectionHref(assignment.connectionId) : undefined,
  };
}

/** Builds one row per assigned AI route (repeating shared connections) and one Non affectée row per unassigned usage. */
export function buildRouteRows(assignments: AiAssignment[], services: RouteServiceSummary[] = []): RouteRow[] {
  const rows: RouteRow[] = [];
  for (const usage of aiUsages) {
    const matching = assignments.filter((assignment) => assignment.usage === usage);
    if (matching.length === 0) {
      rows.push({
        kind: 'unassigned',
        usage,
        usageLabel: usageLabels[usage],
        statusLabel: 'Non affectée',
      });
      continue;
    }
    for (const assignment of matching) {
      const connection = resolveConnectionDisplay(assignment, services);
      rows.push({
        kind: 'assigned',
        id: assignment.id,
        name: assignment.name,
        usage: assignment.usage,
        usageLabel: usageLabels[assignment.usage],
        ...connection,
        modelId: assignment.modelId,
        inputCreditsPerMillion: assignment.inputCreditsPerMillion,
        outputCreditsPerMillion: assignment.outputCreditsPerMillion,
        available: assignment.available,
        approvedBy: assignment.approvedBy,
        approvedAt: assignment.approvedAt,
        assignment,
      });
    }
  }
  return rows;
}

const assignmentInlineFields = new Set(['model', 'name', 'inputCreditsPerMillion', 'outputCreditsPerMillion']);
const chatSettingsInlineFields = new Set(['descriptions', 'defaultRouteId', 'fallbackOrder']);

function partitionFormError(
  refusal: { error: string; field?: string },
  inlineFields: ReadonlySet<string>,
): { fieldError?: { field: string; error: string }; bannerError?: string } {
  if (refusal.field && inlineFields.has(refusal.field)) {
    return { fieldError: { field: refusal.field, error: refusal.error } };
  }
  return { bannerError: refusal.error };
}

/** Routes assignment 400/409 refusal errors either to an inline FieldFeedback slot or to a visible banner Notice. */
export function partitionAssignmentError(
  refusal: { error: string; field?: string },
  options: { showDescription: boolean },
) {
  const inlineFields = options.showDescription
    ? new Set([...assignmentInlineFields, 'description'])
    : assignmentInlineFields;
  return partitionFormError(refusal, inlineFields);
}

/** Routes chat settings 400 refusal errors either to the sentence under their group of settings or to a visible banner Notice. */
export function partitionChatSettingsError(refusal: { error: string; field?: string }) {
  return partitionFormError(refusal, chatSettingsInlineFields);
}
