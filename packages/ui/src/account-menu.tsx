"use client";

import { createContext, Fragment, useContext, useId, useRef, useState, type MouseEvent } from "react";
import { flushSync } from "react-dom";
import { Button, Header, Menu, MenuItem, MenuSection, MenuTrigger, Separator, Tooltip, TooltipTrigger } from "react-aria-components";
import { GaiaSpinner } from "./controls";
import { Popover } from "./hidden-close";
import { restoreTriggerFocus } from "./modal";
import { Pictogram, type PictogramName } from "./notice";
import { useScreenTheme } from "./screen-theme";
import { useGaiaSidebarDrawer } from "./sidebar-drawer";

/**
 * An entry of the menu of the account: a line of menu with its pictogram. It goes to a page (`href`) or does
 * something (`onAction`, given the line or the initials that opened the menu, to which a dialog gives the
 * focus back; from the drawer of a phone, given the button of the drawer, once the drawer has left). An entry
 * that can wait (`pendingLabel`) keeps the menu open when it is pressed; while its
 * application says it waits (`pending`), it shows that label with the ring and no longer answers.
 */
export type GaiaAccountEntry = {
  id: string;
  label: string;
  icon: PictogramName;
  /** A line before this entry: what follows stands apart (« Se déconnecter »). */
  lineBefore?: boolean;
} & (
  | { href: string; onAction?: never; pendingLabel?: never; pending?: never }
  | { href?: never; onAction: (trigger: HTMLElement) => void; pendingLabel?: string; pending?: boolean }
);

/** Who is signed in, and what the menu of the account offers. */
export type GaiaAccount = {
  initials: string;
  address: string;
  /** A line under the address: the credits used, a role. */
  detail?: string;
  entries: readonly GaiaAccountEntry[];
};

/** A link followed in this page: the link, and the way to keep the page (GaiaSidebar, `onFollow`). */
export type FollowLink = (link: HTMLAnchorElement, event: { preventDefault: () => void }) => void;

/** What a sidebar tells the line of the account it holds: its account, and to whom a link followed is told. */
export const SidebarAccountContext = createContext<{ account?: GaiaAccount; onFollow?: FollowLink }>({});

/** A plain press on a link, followed in this page (not into a new tab, not a download): the link, or nothing. */
export function linkFollowed(event: MouseEvent<HTMLElement>): HTMLAnchorElement | null {
  if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return null;
  const link = event.target instanceof Element ? event.target.closest("a") : null;
  if (!link?.href || link.hasAttribute("download") || (link.target && link.target !== "_self")) return null;
  return link;
}

export const tooltipDelay = 300;

/**
 * The account of a sidebar and its menu (DESIGN.md, « Menu du compte », #345): one component for the line of
 * the account at the foot of the open bar (`from="line"`) and for the initials of the rail (`from="rail"`).
 * The menu opens above the line, as wide as it, `offset` px above it; right of the rail from the initials. In
 * its head, in grey, who is signed in: not an entry, it never takes the focus, and names the group of the
 * entries for a screen reader. Escape, Tab, a press beside it or a second press on what opened it close the
 * menu and give the focus back.
 */
export function AccountMenu({ account, from, offset }: { account: GaiaAccount; from: "line" | "rail"; offset: number }) {
  const theme = useScreenTheme();
  const { onFollow } = useContext(SidebarAccountContext);
  const drawer = useGaiaSidebarDrawer();
  const trigger = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const [open, setOpen] = useState(false);
  const name = `Compte\u00a0: ${account.address}`;
  const initials = <span className="gaia-sidebar-avatar" aria-hidden="true">{account.initials}</span>;

  function run(entry: GaiaAccountEntry) {
    const { onAction } = entry;
    if (!onAction || entry.pending) return;
    const button = trigger.current;
    // An entry that waits keeps the menu open, and the drawer of a phone with it.
    if (entry.pendingLabel !== undefined) {
      if (button) onAction(button);
      return;
    }
    // An entry can open a dialog: the menu leaves the page first, and the focus is back on what opened it. From
    // the drawer of a phone, the drawer leaves too: the entry acts then, for the button that opened the drawer.
    flushSync(() => setOpen(false));
    if (drawer) {
      drawer.close(opener => onAction(opener));
      return;
    }
    button?.focus({ preventScroll: true });
    if (button) onAction(button);
  }
  function show(next: boolean) {
    setOpen(next);
    if (!next) restoreTriggerFocus(trigger.current);
  }
  // The entries are out of the bar, in the layer of the menu: the bar is told a link followed from here too,
  // before the link itself hears the press.
  function follow(event: MouseEvent<HTMLElement>) {
    const link = onFollow && linkFollowed(event);
    if (link) onFollow(link, event);
  }

  return (
    <MenuTrigger isOpen={open} onOpenChange={show}>
      {from === "rail" ? (
        <TooltipTrigger delay={tooltipDelay}>
          <Button ref={trigger} className="gaia-sidebar-rail-item gaia-sidebar-rail-account" aria-label={name}>{initials}</Button>
          <Tooltip className="gaia-tooltip" placement="right" offset={8}>{account.address}</Tooltip>
        </TooltipTrigger>
      ) : (
        <Button ref={trigger} className="gaia-account-line" aria-label={name}>
          {initials}
          <span className="gaia-account-identity">
            <span>{account.address}</span>
            {account.detail && <small>{account.detail}</small>}
          </span>
          <Pictogram name="chevrons" />
        </Button>
      )}
      <Popover
        placement={from === "rail" ? "right bottom" : "top start"}
        offset={offset}
        className="gaia-dropdown gaia-account-menu"
        data-from={from}
        style={theme}
      >
        {/* Tab closes the menu as Escape does: the focus, kept in the menu, would stay where it is. */}
        <div onKeyDownCapture={event => {
          if (event.key !== "Tab") return;
          event.preventDefault();
          show(false);
        }}>
          {/* Named « Compte », by itself: left alone, React Aria names a menu after what opened it. */}
          <Menu id={menuId} className="gaia-dropdown-menu" aria-label="Compte" aria-labelledby={menuId} onClickCapture={follow}>
            <MenuSection>
              <Header className="gaia-account-menu-head">
                <span>{account.address}</span>
                {account.detail && <small>{account.detail}</small>}
              </Header>
              {account.entries.map(entry => {
                const waits = entry.pending === true;
                return (
                  <Fragment key={entry.id}>
                    {entry.lineBefore && <Separator className="gaia-dropdown-separator" />}
                    <MenuItem
                      id={entry.id}
                      href={entry.href}
                      className="gaia-dropdown-item gaia-account-menu-item"
                      textValue={entry.label}
                      data-pending={waits || undefined}
                      shouldCloseOnSelect={entry.pendingLabel === undefined}
                      onAction={() => run(entry)}
                    >
                      {waits ? <GaiaSpinner /> : <Pictogram name={entry.icon} />}
                      <span>{waits ? entry.pendingLabel : entry.label}</span>
                    </MenuItem>
                  </Fragment>
                );
              })}
            </MenuSection>
          </Menu>
        </div>
      </Popover>
    </MenuTrigger>
  );
}

/**
 * The line of the account, at the foot of the open bar of a `GaiaSidebar`: the initials in their pill, the
 * address, the line of detail and `chevrons`. It shows the account its sidebar was given (`account`) and
 * opens the same menu as the initials of the rail, above itself: `menuOffset` px above, so that the menu
 * stands 8 px above the line its application draws over the foot of the bar.
 */
export function GaiaAccountLine({ menuOffset }: { menuOffset: number }) {
  const { account } = useContext(SidebarAccountContext);
  return account ? <AccountMenu account={account} from="line" offset={menuOffset} /> : null;
}
