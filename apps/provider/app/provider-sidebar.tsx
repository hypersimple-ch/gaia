'use client';

import { ActionButton, createReturnTrail, focusPageTitle, GaiaSidebar, Pictogram, type GaiaSidebarCommand } from '@gaia/ui';
import { useEffect, useRef, useState } from 'react';
import { rememberSidebarCollapsed } from '../lib/sidebar-preference';
import { consolePageOf, directReturnOf } from '../src/sidebar-return';

// Where one was (#335), kept by the tab of the browser across the pages of the console: each tab its own,
// until it closes. The application keeps its own, under another name.
const trail = createReturnTrail('gaia-provider-return');

function initialsOf(email: string): string {
  const local = email.split('@')[0] ?? '';
  const parts = local.split(/[._-]+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  const clean = local.replace(/[^a-zA-Z0-9]/g, '');
  return (clean.slice(0, 2) || 'GA').toUpperCase();
}

// The page shown, among the destinations of the sidebar: « Espaces » when none is named (the list and the fiches
// d’espace), none for an address that leads nowhere (`introuvable`).
export type ProviderSection = 'service-ia' | 'avis' | 'introuvable';

export function ProviderSidebar({ csrf, email, home, section, defaultCollapsed }: {
  csrf: string;
  email: string;
  home?: boolean;
  section?: ProviderSection;
  /** The bar arrives folded into its rail: what the browser kept (lib/sidebar-preference). */
  defaultCollapsed: boolean;
}) {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    // Escape closes the drawer and gives the focus back to « Menu », which opened it.
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      setOpen(false);
      toggle.current?.focus();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  // The page shows, or shows again as the browser kept it (the Back button). After a return, the focus goes
  // on its title, without a ring.
  useEffect(() => {
    const arrive = () => { if (trail.arrive(consolePageOf(window.location.pathname))) focusPageTitle(document.getElementById('main-title')); };
    const shownAgain = (event: PageTransitionEvent) => { if (event.persisted) arrive(); };
    arrive();
    window.addEventListener('pageshow', shownAgain);
    return () => window.removeEventListener('pageshow', shownAgain);
  }, []);

  // A page of the bar or of its rail is pressed (src/sidebar-return). Another page: the console notes where one
  // is, and the browser goes on. The page shown, pressed again: back where one was before entering it;
  // reached directly, « Service IA » and « Avis » lead to « Espaces », and nothing happens on « Espaces ».
  // The brand is not a command: it opens « Espaces », as before. Escape leaves no page.
  function follow(link: HTMLAnchorElement, event: { preventDefault: () => void }) {
    const page = link.origin === window.location.origin ? consolePageOf(link.pathname) : undefined;
    if (!page) return;
    if (page !== consolePageOf(window.location.pathname)) {
      trail.enter(page, window.location.pathname + window.location.search);
      return;
    }
    if (link.classList.contains('provider-brand')) return;
    event.preventDefault();
    // A press again while the page before is on its way does nothing more.
    const back = trail.leaving ? undefined : trail.back(page) ?? directReturnOf(page);
    if (!back) return;
    trail.leave(page);
    window.location.assign(back);
  }

  // The rail shows the three pages of the bar, in its order, with its pictograms and the same page in relief:
  // « Espaces » is the page on the list, and stands above the page on a fiche d’espace.
  const railTop: GaiaSidebarCommand[] = [
    { id: 'espaces', label: 'Espaces', icon: 'admin', href: '/', current: home ? true : !section ? 'section' : false },
    { id: 'service-ia', label: 'Service IA', icon: 'cle', href: '/service-ia', current: section === 'service-ia' },
    { id: 'avis', label: 'Avis', icon: 'avis', href: '/avis', current: section === 'avis' },
  ];
  // The initials of the rail open a menu with what the foot of the bar shows: who is signed in, and the way out.
  const account = {
    initials: initialsOf(email),
    address: email,
    detail: 'Super administrateur',
    action: (
      <form className="provider-logout" action="/api/logout" method="post">
        <input type="hidden" name="csrf" value={csrf} />
        <ActionButton type="submit" variant="primary" fullWidth>Se déconnecter</ActionButton>
      </form>
    ),
  };

  return (
    <GaiaSidebar
      className="provider-sidebar"
      label="Navigation principale"
      // Under 60rem the bar of the console is on top of the page, behind « Menu »: nothing folds there.
      topBarUnder="60rem"
      defaultCollapsed={defaultCollapsed}
      onCollapsedChange={rememberSidebarCollapsed}
      onFollow={follow}
      rail={{ top: railTop, bottom: [], account }}
    >
      <div className="provider-sidebar-open">
        <div className="provider-sidebar-bar">
          <a className="provider-brand" href="/" aria-label="Gaia — Console fournisseur">
            <img src="/gaia.svg" alt="" />
            <span>Console fournisseur</span>
          </a>
          <ActionButton
            ref={toggle}
            type="button"
            variant="secondary"
            className="provider-menu-toggle"
            aria-expanded={open}
            aria-controls="provider-sidebar-drawer"
            onPress={() => setOpen((current) => !current)}
          >
            {open ? 'Fermer' : 'Menu'}
          </ActionButton>
        </div>
        <div id="provider-sidebar-drawer" className="provider-sidebar-drawer" data-open={open ? 'true' : undefined}>
          <nav className="provider-nav" aria-label="Console fournisseur">
            <a
              className="gaia-sidebar-item"
              href="/"
              data-current={!section ? 'true' : undefined}
              aria-current={home ? 'page' : !section ? 'true' : undefined}
              onClick={() => setOpen(false)}
            >
              <Pictogram name="admin" />
              <span>Espaces</span>
            </a>
            <a
              className="gaia-sidebar-item"
              href="/service-ia"
              data-current={section === 'service-ia' ? 'true' : undefined}
              aria-current={section === 'service-ia' ? 'page' : undefined}
              onClick={() => setOpen(false)}
            >
              <Pictogram name="cle" />
              <span>Service IA</span>
            </a>
            <a
              className="gaia-sidebar-item"
              href="/avis"
              data-current={section === 'avis' ? 'true' : undefined}
              aria-current={section === 'avis' ? 'page' : undefined}
              onClick={() => setOpen(false)}
            >
              <Pictogram name="avis" />
              <span>Avis</span>
            </a>
          </nav>
          <div className="provider-sidebar-footer">
            <div className="provider-operator">
              <span className="provider-operator-initials" aria-hidden="true">{initialsOf(email)}</span>
              <div className="provider-operator-meta">
                <span className="provider-operator-email" title={email}>{email}</span>
                <span className="provider-operator-role">Super administrateur</span>
              </div>
            </div>
            <form className="provider-logout" action="/api/logout" method="post">
              <input type="hidden" name="csrf" value={csrf} />
              <ActionButton type="submit" variant="secondary">Se déconnecter</ActionButton>
            </form>
          </div>
        </div>
      </div>
    </GaiaSidebar>
  );
}
