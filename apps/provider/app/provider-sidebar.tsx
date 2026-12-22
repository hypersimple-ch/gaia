'use client';

import { ActionButton, createReturnTrail, focusPageTitle, GaiaAccountLine, GaiaSidebar, Pictogram, useShownAgain, type GaiaAccount, type GaiaSidebarCommand } from '@gaia/ui';
import { useEffect, useRef, useState } from 'react';
import { sidebarPreference } from '../lib/sidebar-preference';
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
  const logout = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (!open) return;
    // Escape closes the drawer and gives the focus back to « Menu », which opened it. The menu of the account,
    // open above its line, takes the key first and keeps it.
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      setOpen(false);
      toggle.current?.focus();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  // The page shows, or shows again as the browser kept it (the Back button). After a return, the focus goes
  // on its title, without a ring.
  const arrive = () => { if (trail.arrive(consolePageOf(window.location.pathname))) focusPageTitle(document.getElementById('main-title')); };
  useEffect(arrive, []);
  useShownAgain(arrive);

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
    trail.goBack(page, cameFrom => cameFrom ?? directReturnOf(page), to => window.location.assign(to));
  }

  // The rail shows the three pages of the bar, in its order, with its pictograms and the same page in relief:
  // « Espaces » is the page on the list, and stands above the page on a fiche d’espace.
  const railTop: GaiaSidebarCommand[] = [
    { id: 'espaces', label: 'Espaces', icon: 'admin', href: '/', current: home ? true : !section ? 'section' : false },
    { id: 'service-ia', label: 'Service IA', icon: 'cle', href: '/service-ia', current: section === 'service-ia' },
    { id: 'avis', label: 'Avis', icon: 'avis', href: '/avis', current: section === 'avis' },
  ];
  // The account (#346): the line at the foot of the bar and the initials of the rail show who is signed in and
  // open the same menu, whose only entry is the way out. The console has nothing else to offer there: its
  // account is the one set on the server. « Se déconnecter » sends the form below, with its token.
  const account: GaiaAccount = {
    initials: initialsOf(email),
    address: email,
    detail: 'Super administrateur',
    entries: [{ id: 'sortie', label: 'Se déconnecter', icon: 'sortie', onAction: () => logout.current?.requestSubmit() }],
  };

  return (
    <GaiaSidebar
      className="provider-sidebar"
      label="Navigation principale"
      drawer={{ label: 'Menu' }}
      // Under 60rem the bar of the console is on top of the page, behind « Menu »: nothing folds there.
      topBarUnder="60rem"
      defaultCollapsed={defaultCollapsed}
      onCollapsedChange={sidebarPreference.remember}
      keptCollapsed={sidebarPreference.collapsed}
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
          {/* The menu of the account opens 8 px above the line of this foot: 17 px above the line of the account. */}
          <div className="provider-sidebar-footer">
            <GaiaAccountLine menuOffset={17} />
          </div>
        </div>
        <form ref={logout} action="/api/logout" method="post" hidden>
          <input type="hidden" name="csrf" value={csrf} />
        </form>
      </div>
    </GaiaSidebar>
  );
}
