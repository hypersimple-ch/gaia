"use client";

import { Children, useEffect, useLayoutEffect, useRef, type ComponentProps } from 'react';

// The tab of the row that is chosen, the one its page is on.
const chosenTab = (row: HTMLElement) => row.querySelector(':scope > [aria-current="page"]');

// The tab of the row that has the focus of the keyboard, if any.
const focusedTab = (row: HTMLElement) => row.querySelector(':scope > a:focus-visible');

// Brings a tab whole into view, by moving the row alone, never the page: the tab stops before the edge that fades
// (the scroll padding of the row, in styles.css).
function showTab(row: HTMLElement, tab: Element | null, behavior: ScrollBehavior) {
  if (!tab) return;
  const beforeEdge = parseFloat(getComputedStyle(row).scrollPaddingInlineStart) || 0;
  const [shown, box] = [row.getBoundingClientRect(), tab.getBoundingClientRect()];
  // A row stops on a whole pixel: the one past the tab, not the one that cuts it.
  const past = Math.floor(Math.min(0, box.left - shown.left - beforeEdge)) || Math.ceil(Math.max(0, box.right - shown.right + beforeEdge));
  if (past) row.scrollTo({ left: row.scrollLeft + past, behavior });
}

// Tells the styles towards which edge of the row tabs remain, the one that fades: `before`, `after`, `both`, or
// nothing when the row shows them all. A row moved by a finger stops between two pixels: less than one is none.
function tellWhatRemains(row: HTMLElement) {
  const before = row.scrollLeft > 1;
  const after = row.scrollLeft < row.scrollWidth - row.clientWidth - 1;
  if (before || after) row.dataset.gaiaTabsRemain = before && after ? 'both' : before ? 'before' : 'after';
  else delete row.dataset.gaiaTabsRemain;
}

// The row keeps its own ref, to move itself: it takes none from who shows it.
export function GaiaTabNavigation({ className, onPointerOver, onPointerLeave, onFocus, ...props }: Omit<ComponentProps<'nav'>, 'ref'>) {
  const row = useRef<HTMLElement>(null);
  const shownTab = useRef<Element | null>(null);
  const tabCount = Children.count(props.children);

  // The chosen tab is in view when the page opens, and the row slides to it when it changes, unless motion is
  // reduced.
  useLayoutEffect(() => {
    const nav = row.current;
    if (!nav) return;
    const [previous, chosen] = [shownTab.current, chosenTab(nav)];
    if (chosen === previous) return;
    shownTab.current = chosen;
    showTab(nav, chosen, previous && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'instant');
  });

  // The edge that fades follows the row as it moves; when the row or a tab changes size (a window, a font that
  // arrives), the tab that has the focus of the keyboard stays in view, else the chosen one.
  useEffect(() => {
    const nav = row.current;
    if (!nav) return;
    const moved = () => tellWhatRemains(nav);
    const sizes = new ResizeObserver(() => {
      showTab(nav, focusedTab(nav) ?? chosenTab(nav), 'instant');
      tellWhatRemains(nav);
    });
    nav.addEventListener('scroll', moved, { passive: true });
    for (const box of [nav, ...nav.children]) sizes.observe(box);
    return () => {
      nav.removeEventListener('scroll', moved);
      sizes.disconnect();
    };
  }, [tabCount]);

  return <nav {...props} ref={row} className={className ? `gaia-tab-navigation ${className}` : 'gaia-tab-navigation'}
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
    }}
    // A browser brings a tab that takes the focus into view only when none of it shows: one the edge of the row
    // cuts stays cut. With the focus of the keyboard, it comes whole into view, its ring too.
    onFocus={event => {
      const tab = event.target instanceof Element ? event.target.closest('a') : null;
      if (tab?.parentElement === event.currentTarget && tab.matches(':focus-visible')) showTab(event.currentTarget, tab, 'instant');
      onFocus?.(event);
    }} />;
}
