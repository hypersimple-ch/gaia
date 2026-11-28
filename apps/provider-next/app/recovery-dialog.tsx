'use client';

import type { ReactNode } from 'react';

export function RecoveryDialog({ id, children }: { id: string; children: ReactNode }) {
  return (
    <dialog
      id={id}
      className="provider-dialog recovery-dialog"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-subject`}
      onClose={(event) => event.currentTarget.querySelector('form')?.reset()}
    >
      {children}
    </dialog>
  );
}
