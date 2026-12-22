"use client";

import { useEffect, useId, useImperativeHandle, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode, type Ref } from "react";
import { Button, Link, Tooltip, TooltipTrigger } from "react-aria-components";
import { AccountMenu, linkFollowed, SidebarAccountContext, tooltipDelay, type FollowLink, type GaiaAccount } from "./account-menu";
import { Pictogram, type PictogramName } from "./notice";
import { useShownAgain } from "./shown-again";
import { SidebarDrawer, type GaiaSidebarDrawer } from "./sidebar-drawer";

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

/**
 * A sidebar that folds, on a computer, into a rail of 64 px (DESIGN.md, « Barre latérale repliée », #326). The
 * application gives the open bar as children and what is its own in the rail: the commands, the page in
 * progress, the account. One button, at the same height in both states, folds the bar and shows it again; the
 * focus stays on it. The bar opens folded when `defaultCollapsed` says so (the application reads it where it
 * keeps it) and tells each change to `onCollapsedChange`. Shown again by the browser as it kept the page (its
 * Back button), the bar takes the state kept now (`keptCollapsed`).
 *
 * Under the width where its application puts the bar on top of the page (`topBarUnder`), nothing folds: the bar
 * is a drawer (DESIGN.md, « Tiroir de navigation », #348). The sidebar is then a band that shows one button,
 * named by `drawer.label`, and what the application puts beside it (`drawer.band`); the button opens what the
 * bar holds in a modal window that comes from the left and pushes the page. A link followed in the drawer, an
 * entry of the menu of the account, Escape, a press on what is left of the page or a swipe to the left close
 * it; the application closes it for its own commands (`drawer.control`). Wider than that width again, the
 * drawer closes and the bar comes back as it was kept.
 *
 * A second press on the command of the page shown leads back where one was (#335): the application knows
 * where. The bar tells it, by `onFollow`, each link followed in this page, of the rail as of the open bar,
 * before the browser leaves: the application notes where one is, or keeps the page (`preventDefault`) and
 * leads back itself. Space follows a link of the bar or of its rail as a plain press does, this second press
 * included. Escape closes the menu of the account and never folds the bar. A link of the menu of the account
 * is told the same way.
 */
export function GaiaSidebar({ label, className, topBarUnder = "48rem", defaultCollapsed = false, onCollapsedChange, keptCollapsed, onFollow, rail, drawer, children }: {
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
  /** The commands of the rail, and the account: its initials, last in the rail, and its line in the open bar (`GaiaAccountLine`) open the menu of the account. */
  rail: { top: readonly GaiaSidebarCommand[]; bottom: readonly GaiaSidebarCommand[]; account: GaiaAccount };
  /** The bar on a phone, a drawer. */
  drawer: {
    /** The name of the button that opens the drawer, a pictogram alone: « Navigation », « Menu ». */
    label: string;
    /** What the band on top of the page shows beside the button: the logo of the console. */
    band?: ReactNode;
    /** What the drawer shows above what the bar holds: the brand of the application. */
    head?: ReactNode;
    /** Given the drawer: the application closes it when one of its own commands is chosen (a conversation). */
    control?: Ref<GaiaSidebarDrawer>;
  };
  children: ReactNode;
}) {
  const panelId = useId();
  const [collapsed, setCollapsed] = useState(defaultCollapsed);
  useShownAgain(() => { if (keptCollapsed) setCollapsed(keptCollapsed()); });
  const name = collapsed ? "Afficher la barre latérale" : "Replier la barre latérale";

  // The drawer: open, and on the page (open, or leaving). What the bar holds is shown once: in the drawer while
  // it is on the page, in the open bar otherwise.
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [inDrawer, setInDrawer] = useState(false);
  const drawerButton = useRef<HTMLButtonElement>(null);
  const byKeyboard = useRef(false);
  const afterDrawer = useRef<((button: HTMLElement) => void)[]>([]);
  const now = useRef({ drawerOpen, inDrawer });
  now.current = { drawerOpen, inDrawer };
  const control = useMemo<GaiaSidebarDrawer>(() => ({
    close(then) {
      if (!now.current.inDrawer) {
        if (then && drawerButton.current) then(drawerButton.current);
        return;
      }
      if (then) afterDrawer.current.push(then);
      setDrawerOpen(false);
    },
  }), []);
  // Opened again on its way out (a press on the strip of page), the drawer stays: what waited for it to leave
  // is given up.
  function showDrawer(open: boolean) {
    if (open) afterDrawer.current = [];
    setDrawerOpen(open);
  }
  useImperativeHandle(drawer.control, () => control, [control]);
  function drawerExited() {
    // Open again meanwhile (or checked twice by React in development): the drawer stays.
    if (!now.current.drawerOpen) setInDrawer(false);
  }
  // The drawer has left and what the bar holds is back in the bar: what waited for it is called, the focus on the
  // button before a dialog opens from it, so that the dialog gives it back there.
  useEffect(() => {
    const waiting = inDrawer ? [] : afterDrawer.current.splice(0);
    const button = drawerButton.current;
    if (!button || waiting.length === 0) return;
    button.focus({ preventScroll: true });
    for (const then of waiting) then(button);
  }, [inDrawer]);
  // Wider than a phone (a tablet turned, a window widened), the drawer has no place: it closes, at once.
  useEffect(() => {
    const phone = window.matchMedia(`(width <= ${topBarUnder})`);
    const widened = () => { if (!phone.matches) setDrawerOpen(false); };
    phone.addEventListener("change", widened);
    return () => phone.removeEventListener("change", widened);
  }, [topBarUnder]);

  // Before the link itself hears the press: a link of the rail keeps its press to itself. A link followed
  // from the drawer closes it.
  function follow(event: MouseEvent<HTMLElement>) {
    // The menu of the account lies outside the bar, in its own layer, and tells its links itself.
    if (!(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return;
    const link = linkFollowed(event);
    if (!link) return;
    onFollow?.(link, event);
    control.close();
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
  const shared = { account, onFollow: (link: HTMLAnchorElement, event: { preventDefault: () => void }) => { onFollow?.(link, event); control.close(); } };
  return (
    <SidebarAccountContext.Provider value={shared}>
      <aside className={className ? `gaia-sidebar ${className}` : "gaia-sidebar"} aria-label={label} data-collapsed={collapsed || undefined} data-top-bar-under={topBarUnder} onClickCapture={follow} onKeyDown={pressBySpace}>
        {/* On a phone: the button of the drawer, then what the application shows beside it. Pressed with a
            pointer, a button does not take the focus in every browser: the drawer gives it back to this one. */}
        <Button
          ref={drawerButton}
          className="gaia-drawer-toggle"
          aria-label={drawer.label}
          aria-expanded={drawerOpen}
          aria-haspopup="dialog"
          onPress={event => {
            drawerButton.current?.focus({ preventScroll: true });
            byKeyboard.current = event.pointerType === "keyboard" || event.pointerType === "virtual";
            setInDrawer(true);
            showDrawer(true);
          }}
        >
          <Pictogram name="barre" />
        </Button>
        {drawer.band !== undefined && <div className="gaia-sidebar-band">{drawer.band}</div>}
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
            <AccountMenu account={account} from="rail" offset={20} />
          </div>
        </div>
        <div className="gaia-sidebar-panel" id={panelId}>{!inDrawer && children}</div>
      </aside>
      {inDrawer && (
        <SidebarDrawer open={drawerOpen} topBarUnder={topBarUnder} byKeyboard={byKeyboard.current} control={control} head={drawer.head}
          onOpenChange={showDrawer} onExited={drawerExited} onClickCapture={follow} onKeyDown={pressBySpace}>
          {children}
        </SidebarDrawer>
      )}
    </SidebarAccountContext.Provider>
  );
}
