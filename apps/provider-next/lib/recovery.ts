import type { WorkspaceAction } from '../../provider/src/inventory.ts';

type RecoveryAction = Extract<WorkspaceAction, 'recover' | 'secret' | 'resume'>;

export function isRecoveryAction(action: unknown): action is RecoveryAction {
  return action === 'recover' || action === 'secret' || action === 'resume';
}
