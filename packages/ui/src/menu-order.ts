// What deletes or cuts off comes last, in its order, after a line when other entries precede it (DESIGN.md,
// menus).
export function orderMenuEntries<Item extends { destructive?: boolean }>(items: readonly Item[]) {
  const ordered = [...items.filter(item => !item.destructive), ...items.filter(item => item.destructive)];
  return ordered.map((item, index) => ({
    item,
    lineBefore: Boolean(item.destructive) && index > 0 && !ordered[index - 1].destructive,
  }));
}
