// Where one was (DESIGN.md, « Barre latérale repliée », #326): a second press on the command of a page leads
// back where one was before entering it. The pages are whole pages of the browser, so what a second press
// needs outlives a new page: a tab of the browser keeps it, each tab its own, until it closes. Nothing is
// kept per account, and nothing but addresses of the application itself.

/** A page entered by its command, and the address one was at. */
type Step = { page: string; from: string };
type Kept = { trail: Step[]; returned?: true };

// More pages than anyone enters one from the other: what is older leads back nowhere.
const longest = 20;

// What the tab kept is not trusted: whoever writes in it would choose where a second press leads. An address
// is followed only if it is a path of the site: it starts with one « / », and the browser itself reads it as
// an address of the same site (« //hôte », « /\hôte » and a tab before the second « / » name another one).
const site = "https://site.invalid";
function isSitePath(address: string): boolean {
  if (!address.startsWith("/")) return false;
  try {
    return new URL(address, site).origin === site;
  } catch {
    return false;
  }
}

const isStep = (value: unknown): value is Step =>
  typeof value === "object" && value !== null
  && typeof (value as Step).page === "string" && typeof (value as Step).from === "string" && isSitePath((value as Step).from);

/**
 * The trail of an application, kept under `key` in the tab of the browser (`sessionStorage`). A page names
 * itself as the application names its commands (« reglages », « service-ia »); a page no second press leaves
 * (a conversation, a fiche d’espace) has no name.
 *
 * - `enter(page, from)`: the command of another page is pressed at the address `from`.
 * - `arrive(page)`: a page shows. Reached otherwise than by its command (the Back button of the browser), it
 *   leads where one was before entering it the first time; a page without a name forgets the trail. True when
 *   this arrival is a return: the page then puts the focus where DESIGN.md says.
 * - `back(page)`: where a second press on the command of `page` leads; nowhere for a page reached directly.
 * - `leave(page, go)`: the second press is followed, by `go`: the arrival that comes next is a return. Until
 *   then the trail is `leaving`: a press in between (a double press, Escape twice) must do nothing, or it would
 *   lead elsewhere. If `go` fails, nothing is on its way: the page is as reached directly, and the failure is
 *   given to the caller.
 * - `goBack(page, where, go)`: the second press on the command of `page` (or Escape, for what it leaves), whole.
 *   The application says where it leads, given where one was (`where`: nowhere when nothing must happen), and
 *   how to go there (`go`). Nothing happens while a return is on its way. True when the page leads back.
 *
 * A browser that keeps nothing, or something else than paths of the site, leads back nowhere: the application
 * then does what it does for a page reached directly.
 */
export function createReturnTrail(key: string, storage: () => Pick<Storage, "getItem" | "setItem"> = () => window.sessionStorage) {
  function read(): Kept {
    try {
      const kept: unknown = JSON.parse(storage().getItem(key) ?? "null");
      const trail = (kept as Kept | null)?.trail;
      if (!Array.isArray(trail) || !trail.every(isStep)) return { trail: [] };
      return { trail, ...((kept as Kept).returned === true ? { returned: true } : {}) };
    } catch {
      return { trail: [] };
    }
  }
  function write(kept: Kept) {
    try {
      storage().setItem(key, JSON.stringify({ ...kept, trail: kept.trail.slice(-longest) }));
    } catch {
      // Nothing is kept: a second press does what it does on a page reached directly.
    }
  }
  const leadsBack = (trail: readonly Step[], page: string) => trail.at(-1)?.page === page;
  let leaving = false;
  function back(page: string): string | undefined {
    const { trail } = read();
    return leadsBack(trail, page) ? trail.at(-1)!.from : undefined;
  }
  function leave(page: string, go: () => void = () => {}) {
    const { trail } = read();
    write({ trail: leadsBack(trail, page) ? trail.slice(0, -1) : trail, returned: true });
    leaving = true;
    try {
      go();
    } catch (failure) {
      write({ trail: read().trail });
      leaving = false;
      throw failure;
    }
  }
  return {
    get leaving() {
      return leaving;
    },
    enter(page: string, from: string) {
      write({ trail: [...read().trail, { page, from }] });
    },
    arrive(page: string | undefined): boolean {
      leaving = false;
      const { trail, returned } = read();
      const last = page === undefined ? -1 : trail.findLastIndex(step => step.page === page);
      write({ trail: trail.slice(0, last + 1) });
      return returned === true;
    },
    back,
    leave,
    goBack(page: string, where: (cameFrom: string | undefined) => string | undefined, go: (to: string) => void): boolean {
      if (leaving) return false;
      const to = where(back(page));
      if (!to) return false;
      leave(page, () => go(to));
      return true;
    },
  };
}

export type ReturnTrail = ReturnType<typeof createReturnTrail>;
