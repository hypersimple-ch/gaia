"use client";

import { ActionToast, focusPageTitle, GaiaAccountLine, GaiaScreenBrand, GaiaSidebar, Pictogram, useShownAgain, type GaiaAccountEntry, type GaiaSidebarCommand } from '@gaia/ui';
import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { whereBack, workspacePageOf } from '../../lib/return-rule';
import { sidebarPreference } from '../../lib/sidebar-preference';
import { currentAddress, unsavedText, workspaceTrail } from '../../lib/workspace-return';
import { useSignOut } from './sign-out';
import { WorkspaceFeedback, type WorkspaceFeedbackHandle } from './workspace-feedback';
import './workspace-sidebar.css';

export function WorkspaceSidebar({ email, admin, section = 'chat', collectsFeedback, children, creditLabel, defaultCollapsed, railTop, onEscape }: {
  email: string; admin: boolean; section?: 'chat' | 'administration' | 'reglages';
  children: ReactNode; creditLabel?: string;
  /** The espace collects avis d’utilisateur: « Donner votre avis » is an entry of the menu of the account. */
  collectsFeedback: boolean;
  /** The bar arrives folded into its rail: what the browser kept (lib/sidebar-preference). */
  defaultCollapsed: boolean;
  /** « Rechercher » and « Nouvelle conversation » in the rail: what the page gives the top of the open bar. */
  railTop: readonly GaiaSidebarCommand[];
  /**
   * Escape, once nothing open on the page took it: the chat leads back from what opens for a moment (the search,
   * a new conversation still empty) and says whether it did. A whole page gives nothing: Escape never leaves it.
   */
  onEscape?: () => boolean;
}) {
  const feedback = useRef<WorkspaceFeedbackHandle>(null);
  const signOut = useSignOut();

  // The brand is laid over the open bar and, on a phone, over the band of the top (workspace-sidebar.css). With
  // the name under the logo (#235) it has no fixed height: the bar starts under it, and the band is as high as
  // it, at the height measured here. The screen keeps that height: what the bar holds leaves it for the drawer.
  useLayoutEffect(() => {
    const brand = document.querySelector<HTMLElement>('.gaia-shell > .gaia-brand');
    const shell = brand?.parentElement;
    if (!brand || !shell) return;
    const observer = new ResizeObserver(() => shell.style.setProperty('--workspace-brand-height', `${brand.offsetHeight}px`));
    observer.observe(brand);
    return () => {
      observer.disconnect();
      shell.style.removeProperty('--workspace-brand-height');
    };
  }, []);

  // The Administration or the Réglages show (the chat says itself when it shows a page). After a return, the
  // focus goes on the title of the page, without a ring.
  useEffect(() => {
    if (section !== 'chat' && workspaceTrail.arrive(section)) focusPageTitle(document.querySelector<HTMLElement>('main h1'));
  }, [section]);
  // Shown again as the browser kept it (the Back button): where one was is read again for the page shown.
  useShownAgain(() => { workspaceTrail.arrive(workspacePageOf(currentAddress())); });

  // A link of the bar, of its rail or of the menu of the account is pressed (#335, lib/return-rule): the
  // Réglages and the Administration are entries of that menu. Another page a second press leaves:
  // the application notes where one is, and the browser goes on. The page shown, pressed again: back where one
  // was before entering it, whatever the tab opened since; nowhere while a typed text would be lost.
  function follow(link: HTMLAnchorElement, event: { preventDefault: () => void }) {
    const page = link.origin === window.location.origin ? workspacePageOf(link.pathname + link.search) : undefined;
    if (!page) return;
    const here = currentAddress();
    if (page !== workspacePageOf(here)) {
      workspaceTrail.enter(page, here);
      return;
    }
    event.preventDefault();
    workspaceTrail.goBack(page, cameFrom => whereBack({ page, cameFrom, unsaved: unsavedText() }), to => window.location.assign(to));
  }

  // Escape closes first what is open, and does one thing only (#335): what took it before it reaches the page
  // (a dialog, a title being renamed, a menu: the menu of the account, which gives the focus back to its line
  // or to the initials; then, on a phone, the drawer of the bar, a dialog too); only then does the chat lead
  // back. It never folds the bar.
  const escape = useRef<(event: KeyboardEvent) => void>(undefined);
  escape.current = event => {
    if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
    if (document.querySelector('[role="dialog"], [role="menu"], [role="listbox"]') || !onEscape?.()) return;
    event.preventDefault();
  };
  useEffect(() => {
    const listen = (event: KeyboardEvent) => escape.current?.(event);
    window.addEventListener('keydown', listen);
    return () => window.removeEventListener('keydown', listen);
  }, []);
  const initials = email.split('@')[0].split(/[._+-]/).filter(Boolean).slice(0, 2).map(word => word[0]).join('').toLocaleUpperCase('fr');
  // The rail shows what the foot of the bar shows: « Espace de travail » out of the chat, then the account.
  const railBottom: GaiaSidebarCommand[] = section !== 'chat' ? [{ id: 'workspace', label: 'Espace de travail', icon: 'gauche', href: '/' }] : [];
  // The menu of the account (#345), the same from its line and from the initials of the rail. The entry of the
  // page shown has no mark: pressed, it leads back where one was (`follow`). « Donner votre avis » opens its
  // fenêtre, which gives the focus back to what opened the menu. « Se déconnecter » keeps the menu open while
  // the espace answers.
  const entries: GaiaAccountEntry[] = [
    { id: 'reglages', label: 'Réglages', icon: 'reglages', href: '/reglages' },
    ...(admin ? [{ id: 'administration', label: 'Administration', icon: 'admin', href: '/administration' } as const] : []),
    ...(collectsFeedback ? [{ id: 'avis', label: 'Donner votre avis', icon: 'avis', onAction: (trigger: HTMLElement) => feedback.current?.open(trigger) } as const] : []),
    { id: 'sortie', label: 'Se déconnecter', icon: 'sortie', lineBefore: true, pendingLabel: 'Déconnexion…', pending: signOut.pending, onAction: () => { void signOut.ask(); } },
  ];
  return <><GaiaSidebar
    className="workspace-sidebar"
    label="Navigation principale"
    // On a phone the bar is a drawer behind « Navigation » (#348), the brand of the espace at its head: the one
    // above the page slides away with the page.
    drawer={{ label: 'Navigation', head: <div className="workspace-drawer-brand"><GaiaScreenBrand /></div> }}
    defaultCollapsed={defaultCollapsed}
    onCollapsedChange={sidebarPreference.remember}
    keptCollapsed={sidebarPreference.collapsed}
    onFollow={follow}
    rail={{ top: railTop, bottom: railBottom }}
    // The credits consumed, under the address: where the page knows them, in the chat.
    account={{ initials, address: email, detail: creditLabel, entries }}
  >
    <div className="workspace-sidebar-bar">
      <div className="workspace-sidebar-body">
        <div className="workspace-destinations">{children}</div>
        <div className="workspace-account-area">
          {section !== 'chat' && <a className="workspace-nav-link" href="/"><Pictogram name="gauche" /> Espace de travail</a>}
          {/* The menu of the account opens 8 px above the line of this foot: 13 px above the line of the account. */}
          <div className="workspace-account"><GaiaAccountLine menuOffset={13} /></div>
        </div>
      </div>
    </div>
  </GaiaSidebar>
    {/* Out of the bar, which leaves the page for the drawer of a phone and comes back: the fenêtre opens once
        the drawer has left, and a refusal is said whatever the bar shows. */}
    {collectsFeedback && <WorkspaceFeedback ref={feedback} section={section} />}
    {/* Out of the menu of the account: said even if the menu was closed while the espace answered. */}
    <ActionToast title={signOut.failed ? 'Déconnexion non confirmée' : undefined} description="Réessayez dans un instant." error onDismiss={signOut.dismiss} />
  </>;
}
