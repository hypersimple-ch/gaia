'use client';

import { useSearchParams } from 'next/navigation';
import type { ComponentProps } from 'react';
import { workspaceRecoveryHref, workspaceSheetHref, type WorkspaceSection } from '../src/workspace-sheet';

export function WorkspaceSheetLink({ slug, section = 'branding', recovery = false, ...props }: Omit<ComponentProps<'a'>, 'href'> & { slug: string; section?: WorkspaceSection; recovery?: boolean }) {
  const params = useSearchParams();
  const scope = { vue: params.get('vue') ?? undefined, q: params.get('q') ?? undefined };
  return <a {...props} href={recovery ? workspaceRecoveryHref(slug, scope) : workspaceSheetHref(slug, section, scope)} />;
}
