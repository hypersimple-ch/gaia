"use client";

import { useId, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { Button, Dialog, DialogTrigger, Link, Tooltip, TooltipTrigger } from "react-aria-components";
import { AccountMenu, linkFollowed, SidebarAccountContext, tooltipDelay, type FollowLink, type GaiaAccount } from "./account-menu";
import { Popover } from "./hidden-close";
import { Pictogram, type PictogramName } from "./notice";
import { useScreenTheme } from "./screen-theme";
import { useShownAgain } from "./shown-again";

/**
 * A command of the rail: a pictogram of 40 px named by the label its line has in the open bar. It goes to a
 * page (`href`) or does something (`onPress`, given the button pressed, to which a dialog gives the focus back).
 */
export type GaiaSidebarCommand = {
  id: string;
  label: string;
  icon: PictogramName;
  /**
   * The page in progress: the pill in relief of the bar. « section » when the page shown is a page under this
   * one (a fiche d’espace under « Espaces »): the same relief, without naming the command the page itself.
   */
  current?: boolean | "section";
  /** « new »: white and circled, as « Nouvelle conversation » in the bar. */
  variant?: "new";
  disabled?: boolean;
} & ({ href: string; onPress?: never } | { href?: never; onPress: (trigger: HTMLElement) => void });

/**
 * The account of the bar. With its entries (`GaiaAccount`), the initials of the rail and the line of the account
 * of the open bar (`GaiaAccountLine`) open the menu of the account (#345). The form before it, which the
 * application keeps until it takes that menu in turn (#347): the initials open, right of the rail, a small
 * dialog with who is signed in and an `action`.
 */
export type GaiaSidebarAccount = GaiaAccount | {
  initials: string;
  address: string;
  /** A line under the address: the credits used, a role. */
  detail?: string;
  /** What the dialog offers, « Se déconnecter ». */
  action: ReactNode;
  entries?: never;
};

function RailCommand({ command }: { command: GaiaSidebarCommand }) {
  const shared = {
    className: command.variant === "new" ? "gaia-sidebar-rail-item gaia-sidebar-rail-new" : "gaia-sidebar-rail-item",
    "aria-label": command.label,
    "aria-current": command.current === "section" ? "true" as const : command.current ? "page" as const : undefined,
    isDisabled: command.disabled,
  };
  const { href, onPress } = command;
  return (
    <TooltipTrigger delay={tooltipDelay}>
      {href !== undefined
        ? <Link {...shared} href={href}><Pictogram name={command.icon} /></Link>
        : <Button {...shared} onPress={event => onPress(event.target as HTMLElement)}><Pictogram name={command.icon} /></Button>}
      <Tooltip className="gaia-tooltip" placement="right" offset={8}>{command.label}</Tooltip>
    </TooltipTrigger>
  );
}

// The account of the rail in its form before the menu of the account (#347 takes it away).
function RailAccountDialog({ account }: { account: Exclude<GaiaSidebarAccount, GaiaAccount> }) {
  const theme = useScreenTheme();
  return (
    <DialogTrigger>
      <TooltipTrigger delay={tooltipDelay}>
        <Button className="gaia-sidebar-rail-item gaia-sidebar-rail-account" aria-label={`Compte : ${account.address}`}>
          <span className="gaia-sidebar-avatar" aria-hidden="true">{account.initials}</span>
        </Button>
        <Tooltip className="gaia-tooltip" placement="right" offset={8}>{account.address}</Tooltip>
      </TooltipTrigger>
      {/* 8 px right of the rail: the button is 12 px from its edge. */}
      <Popover placement="right bottom" offset={20} className="gaia-dropdown gaia-sidebar-account-menu" style={theme}>
        <Dialog className="gaia-sidebar-account" aria-label="Compte">
          <p className="gaia-sidebar-account-identity">
            <span>{account.address}</span>
            {account.detail && <small>{account.detail}</small>}
          </p>
          {account.action}
        </Dialog>
      </Popover>
    </DialogTrigger>
  );
}

/**
 * A sidebar that folds, on a computer, into a rail of 64 px (DESIGN.md, « Barre latérale repliée », #326). The
 * application gives the open bar as children and what is its own in the rail: the commands, the page in
 * progress, the account. One button, at the same height in both states, folds the bar and shows it again; the
 * focus stays on it. The bar opens folded when `defaultCollapsed` says so (the application reads it where it
 * keeps it) and tells each change to `onCollapsedChange`. Shown again by the browser as it kept the page (its
 * Back button), the bar takes the state kept now (`keptCollapsed`). Under the width where the bar goes on top
 * of the page (`topBarUnder`), nothing folds: no button, no rail.
 *
 * A second press on the command of the page shown leads back where one was (#335): the application knows
 * where. The bar tells it, by `onFollow`, each link followed in this page, of the rail as of the open bar,
 * before the browser leaves: the application notes where one is, or keeps the page (`preventDefault`) and
 * leads back itself. Space follows a link of the bar or of its rail as a plain press does, this second press
 * included. Escape closes the menu of the account and never folds the bar. A link of the menu of the account
 * is told the same way.
 */
export function GaiaSidebar({ label, className, topBarUnder = "48rem", defaultCollapsed = false, onCollapsedChange, keptCollapsed, onFollow, rail, children }: {
  /** The name of the landmark, « Navigation principale ». */
  label: string;
  className?: string;
  /** The width under which its application puts the bar on top of the page: 48rem (the application), 60rem (the console). */
  topBarUnder?: "48rem" | "60rem";
  defaultCollapsed?: boolean;
  onCollapsedChange?: (collapsed: boolean) => void;
  /**
   * Whether the browser keeps the bar folded, now: read when the browser shows the page again as it kept it
   * (its Back button), for the bar may have been folded, or shown again, on another page since.
   */
  keptCollapsed?: () => boolean;
  /** A link of the bar or of its rail is followed in this page (not into a new tab): the link, and the way to keep the page. */
  onFollow?: FollowLink;
  rail: { top: readonly GaiaSidebarCommand[]; bottom: readonly GaiaSidebarCommand[]; account: GaiaSidebarAccount };
  children: ReactNode;
}) {
  const panelId = useId();
  const [collapsed, setCollapsed] = useState(defaultCollapsed);
  useShownAgain(() => { if (keptCollapsed) setCollapsed(keptCollapsed()); });
  const name = collapsed ? "Afficher la barre latérale" : "Replier la barre latérale";
  // Before the link itself hears the press: a link of the rail keeps its press to itself.
  function follow(event: MouseEvent<HTMLElement>) {
    const link = onFollow && linkFollowed(event);
    if (link) onFollow(link, event);
  }
  // Space presses a link of the bar or of its rail as a plain press does (#326, « Entrée et Espace activent »):
  // left alone, a browser follows a link by Enter only, and scrolls the page on Space. A field, a button, the
  // line of a menu keep the key; held, it presses once.
  function pressBySpace(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== " " || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const link = event.target;
    if (!(link instanceof HTMLAnchorElement) || !link.href) return;
    event.preventDefault();
    if (!event.repeat) link.click();
  }
  const { account } = rail;
  // What the line of the account of the open bar reads (GaiaAccountLine): the account, and to whom a link of
  // its menu is told.
  const shared = { account: account.entries ? account : undefined, onFollow };
  return (
    <SidebarAccountContext.Provider value={shared}>
      <aside className={className ? `gaia-sidebar ${className}` : "gaia-sidebar"} aria-label={label} data-collapsed={collapsed || undefined} data-top-bar-under={topBarUnder} onClickCapture={follow} onKeyDown={pressBySpace}>
        <TooltipTrigger delay={tooltipDelay}>
          {/* One button for both states, so that the focus follows it: open, a pictogram button of the bar
              (button-icon); folded, the first button of the rail. */}
          <Button
            className={collapsed ? "gaia-sidebar-rail-item gaia-sidebar-toggle" : "gaia-button gaia-icon-button gaia-sidebar-toggle"}
            aria-label={name}
            aria-expanded={!collapsed}
            aria-controls={panelId}
            onPress={() => {
              setCollapsed(!collapsed);
              onCollapsedChange?.(!collapsed);
            }}
          >
            <Pictogram name="barre" />
          </Button>
          <Tooltip className="gaia-tooltip" placement={collapsed ? "right" : "bottom"} offset={collapsed ? 8 : 6}>{name}</Tooltip>
        </TooltipTrigger>
        <div className="gaia-sidebar-rail">
          {rail.top.map(command => <RailCommand key={command.id} command={command} />)}
          <div className="gaia-sidebar-rail-bottom">
            {rail.bottom.map(command => <RailCommand key={command.id} command={command} />)}
            {/* The menu of the account, 8 px right of the rail: the initials are 12 px from its edge. */}
            {account.entries ? <AccountMenu account={account} from="rail" offset={20} /> : <RailAccountDialog account={account} />}
          </div>
        </div>
        <div className="gaia-sidebar-panel" id={panelId}>{children}</div>
      </aside>
    </SidebarAccountContext.Provider>
  );
}
