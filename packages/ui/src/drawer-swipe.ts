/** Where a finger is on the screen, and when (ms). */
export type SwipePoint = { x: number; y: number; time: number };

/** A finger put down on the open drawer: how far the drawer follows it, and whether it closes when the finger lifts. */
export type DrawerSwipe = {
  /** How far the drawer follows the finger (0 open, minus its width closed); null while the gesture is no swipe. */
  move(point: SwipePoint): number | null;
  /** The finger lifts: whether the drawer closes. */
  release(time: number): boolean;
  /** Whether the drawer has followed the finger: the press that ends such a gesture chooses nothing. */
  readonly sliding: boolean;
};

// A finger that has not moved this far is still a press.
const slop = 8;
// Past this part of its width, the drawer closes wherever the finger goes on.
const closingPart = 1 / 3;
// Faster than this to the left (px per ms), a gesture closes the drawer whatever its length.
const closingSpeed = 0.4;
// The speed of a gesture is the one of its last moments: a finger that stopped has none.
const speedWindow = 100;

/**
 * The decision of the swipe that closes the drawer of the bar (#348), apart from the page: a gesture is a swipe
 * when it starts to the left, at least as far as up or down; anything else scrolls what the drawer holds, for
 * good. The drawer then follows the finger and, released, closes past a third of its width or on a quick gesture
 * to the left; otherwise it comes back.
 */
export function startDrawerSwipe(start: SwipePoint, width: number): DrawerSwipe {
  let state: "pressed" | "sliding" | "scrolling" = "pressed";
  let offset = 0;
  let recent: SwipePoint[] = [start];
  let leftwards = false;
  return {
    get sliding() { return state === "sliding"; },
    move(point) {
      const [dx, dy] = [point.x - start.x, point.y - start.y];
      if (state === "pressed" && Math.max(Math.abs(dx), Math.abs(dy)) >= slop) {
        state = dx < 0 && Math.abs(dy) <= -dx ? "sliding" : "scrolling";
      }
      if (state !== "sliding") return null;
      leftwards = point.x < recent[recent.length - 1]!.x;
      recent = [...recent.filter(past => past.time >= point.time - speedWindow), point];
      offset = Math.min(0, Math.max(-width, dx));
      return offset;
    },
    release(time) {
      if (state !== "sliding") return false;
      if (offset < -width * closingPart) return true;
      const last = recent.filter(past => past.time >= time - speedWindow);
      const [from, to] = [last[0], last[last.length - 1]];
      if (!leftwards || !from || !to || to.time === from.time) return false;
      return (to.x - from.x) / (to.time - from.time) < -closingSpeed;
    },
  };
}
