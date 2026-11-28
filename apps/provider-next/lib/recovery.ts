import type { WorkspaceAction } from '../../provider/src/inventory.ts';

type RecoveryAction = Extract<WorkspaceAction, 'recover' | 'secret' | 'resume'>;

export function isRecoveryAction(action: unknown): action is RecoveryAction {
  return action === 'recover' || action === 'secret' || action === 'resume';
}

export function recoveryDialogId(slug: string, action: RecoveryAction) {
  return `espace-${slug}-${action}-dialog`;
}
