// Pure before -> after diff calculation for assignment changes (ticket #217), shared between the
// server-side command validation and the browser editor without pulling store dependencies.
import type { AiUsage } from './ai-usages.ts';

export type AssignmentPreviewSnapshot = {
  serviceLabel: string;
  connectionLabel: string;
  modelId: string;
  modelRegistryId: string;
  capabilities: string[];
  contextWindow: number | null;
  maxOutputTokens: number | null;
  usage: AiUsage;
  name: string;
  description: string;
  inputCreditsPerMillion: number;
  outputCreditsPerMillion: number;
};

export type AssignmentChangeKind =
  | 'connection'
  | 'model'
  | 'capabilities'
  | 'limits'
  | 'name'
  | 'description'
  | 'inputCreditsPerMillion'
  | 'outputCreditsPerMillion';

export type AssignmentPreview = {
  routeId: string;
  revision?: string;
  approvedBy?: string;
  approvedAt?: string;
  previous: AssignmentPreviewSnapshot;
  next: AssignmentPreviewSnapshot;
  changes: AssignmentChangeKind[];
  hasChanges: boolean;
};

export type PreviewCurrent = {
  id: string;
  revision?: string;
  approvedBy?: string;
  approvedAt?: string;
  serviceLabel: string;
  connectionLabel: string;
  modelId: string;
  modelRegistryId: string;
  capabilities: string[];
  contextWindow: number | null;
  maxOutputTokens: number | null;
  usage: AiUsage;
  name: string;
  inputCreditsPerMillion: number;
  outputCreditsPerMillion: number;
};

export type PreviewNextModel = {
  serviceLabel: string;
  connectionLabel: string;
  modelId: string;
  modelRegistryId: string;
  capabilities: string[];
  contextWindow: number | null;
  maxOutputTokens: number | null;
};

export type PreviewNextChoice = {
  usage: AiUsage;
  name: string;
  description: string;
  inputCreditsPerMillion: number;
  outputCreditsPerMillion: number;
};

export function buildAssignmentPreview(
  current: PreviewCurrent,
  nextModel: PreviewNextModel,
  choice: PreviewNextChoice,
  currentDescription = '',
): AssignmentPreview {
  const previous: AssignmentPreviewSnapshot = {
    serviceLabel: current.serviceLabel,
    connectionLabel: current.connectionLabel,
    modelId: current.modelId,
    modelRegistryId: current.modelRegistryId,
    capabilities: current.capabilities,
    contextWindow: current.contextWindow,
    maxOutputTokens: current.maxOutputTokens,
    usage: current.usage,
    name: current.name,
    description: current.usage === 'chat' ? currentDescription : '',
    inputCreditsPerMillion: current.inputCreditsPerMillion,
    outputCreditsPerMillion: current.outputCreditsPerMillion,
  };
  const next: AssignmentPreviewSnapshot = {
    serviceLabel: nextModel.serviceLabel,
    connectionLabel: nextModel.connectionLabel,
    modelId: nextModel.modelId,
    modelRegistryId: nextModel.modelRegistryId,
    capabilities: nextModel.capabilities,
    contextWindow: nextModel.contextWindow,
    maxOutputTokens: nextModel.maxOutputTokens,
    usage: choice.usage,
    name: choice.name,
    description: choice.usage === 'chat' ? choice.description : '',
    inputCreditsPerMillion: choice.inputCreditsPerMillion,
    outputCreditsPerMillion: choice.outputCreditsPerMillion,
  };
  const changes: AssignmentChangeKind[] = [];
  if (previous.connectionLabel !== next.connectionLabel) changes.push('connection');
  if (previous.modelId !== next.modelId) changes.push('model');
  if (JSON.stringify(previous.capabilities) !== JSON.stringify(next.capabilities)) changes.push('capabilities');
  if (previous.contextWindow !== next.contextWindow || previous.maxOutputTokens !== next.maxOutputTokens) changes.push('limits');
  if (previous.name !== next.name) changes.push('name');
  if (previous.description !== next.description) changes.push('description');
  if (previous.inputCreditsPerMillion !== next.inputCreditsPerMillion) changes.push('inputCreditsPerMillion');
  if (previous.outputCreditsPerMillion !== next.outputCreditsPerMillion) changes.push('outputCreditsPerMillion');
  return {
    routeId: current.id,
    revision: current.revision,
    approvedBy: current.approvedBy,
    approvedAt: current.approvedAt,
    previous,
    next,
    changes,
    hasChanges: changes.length > 0,
  };
}
