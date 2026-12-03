import type { ComponentProps } from 'react';

export function GaiaTabNavigation({ className, ...props }: ComponentProps<'nav'>) {
  return <nav {...props} className={className ? `gaia-tab-navigation ${className}` : 'gaia-tab-navigation'} />;
}
