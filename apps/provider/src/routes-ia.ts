import type { AiAssignment } from './ai-assignments.ts';
import { aiUsages, usageLabels, type AiUsage } from './ai-usages.ts';
import { connectionChoiceLabel, selectedConnection, serviceIaConnectionHref } from './service-ia.ts';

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
  connectionLabel: string;
  connectionText: string;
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
      connectionLabel: match.connection.label,
      connectionText: connectionChoiceLabel(match.service.label, match.connection.label),
      connectionHref: serviceIaConnectionHref(match.connection.id),
    };
  }
  const serviceLabel = assignment.serviceLabel;
  const connectionLabel = serviceLabel && assignment.connectionLabel.startsWith(`${serviceLabel}/`)
    ? assignment.connectionLabel.slice(serviceLabel.length + 1)
    : assignment.connectionLabel;
  return {
    serviceLabel,
    connectionLabel,
    connectionText: serviceLabel && connectionLabel
      ? connectionChoiceLabel(serviceLabel, connectionLabel)
      : assignment.connectionLabel,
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
