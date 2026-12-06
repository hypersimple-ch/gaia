'use client';

import { useSearchParams } from 'next/navigation';
import type { ComponentProps } from 'react';
import { workspaceSheetHref, type WorkspaceSection } from '../src/workspace-sheet';

export function WorkspaceSheetLink({ slug, section = 'branding', ...props }: Omit<ComponentProps<'a'>, 'href'> & { slug: string; section?: WorkspaceSection }) {
  const params = useSearchParams();
  return <a {...props} href={workspaceSheetHref(slug, section, { vue: params.get('vue') ?? undefined, q: params.get('q') ?? undefined })} />;
}
