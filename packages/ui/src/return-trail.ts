// Where one was (DESIGN.md, « Barre latérale repliée », #326): a second press on the command of a page leads
// back where one was before entering it. The pages are whole pages of the browser, so what a second press
// needs outlives a new page: a tab of the browser keeps it, each tab its own, until it closes. Nothing is
// kept per account, and nothing but addresses of the application itself.

/** A page entered by its command, and the address one was at. */
type Step = { page: string; from: string };
type Kept = { trail: Step[]; returned?: true };

// More pages than anyone enters one from the other: what is older leads back nowhere.
const longest = 20;

const isStep = (value: unknown): value is Step =>
  typeof value === "object" && value !== null
  && typeof (value as Step).page === "string" && typeof (value as Step).from === "string";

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
 * - `leave(page)`: the second press is followed: the arrival that comes next is a return. Until then the trail
 *   is `leaving`: a press in between (a double press, Escape twice) must do nothing, or it would lead elsewhere.
 *
 * A browser that keeps nothing leads back nowhere: the application then does what it does for a page reached
 * directly.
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
    back(page: string): string | undefined {
      const { trail } = read();
      return leadsBack(trail, page) ? trail.at(-1)!.from : undefined;
    },
    leave(page: string) {
      const { trail } = read();
      write({ trail: leadsBack(trail, page) ? trail.slice(0, -1) : trail, returned: true });
      leaving = true;
    },
  };
}

export type ReturnTrail = ReturnType<typeof createReturnTrail>;
