"use client";

import type { ComponentProps } from 'react';

export function GaiaTabNavigation({ className, onPointerOver, onPointerLeave, ...props }: ComponentProps<'nav'>) {
  return <nav {...props} className={className ? `gaia-tab-navigation ${className}` : 'gaia-tab-navigation'}
    onPointerOver={event => {
      if (event.pointerType !== 'touch' && event.target instanceof Element) {
        const tab = event.target.closest('a');
        const nav = event.currentTarget;
        if (tab?.parentElement === nav) {
          const previous = nav.querySelector(':scope > [data-gaia-hover-tab]');
          if (previous !== tab) {
            previous?.removeAttribute('data-gaia-hover-tab');
            if (tab.getAttribute('aria-current') !== 'page') tab.setAttribute('data-gaia-hover-tab', '');
          }
        }
      }
      onPointerOver?.(event);
    }}
    onPointerLeave={event => {
      event.currentTarget.querySelector(':scope > [data-gaia-hover-tab]')?.removeAttribute('data-gaia-hover-tab');
      onPointerLeave?.(event);
    }} />;
}
