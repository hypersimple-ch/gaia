/** Repair RAC's fallback to another action in this inventory cell after an overlay closes. */
export function restoreInventoryMenuFocus(trigger: HTMLButtonElement) {
  const document = trigger.ownerDocument;
  const interaction = new AbortController();
  const cancelRestore = () => interaction.abort();
  document.addEventListener('keydown', cancelRestore, { capture: true, once: true, signal: interaction.signal });
  document.addEventListener('pointerdown', cancelRestore, { capture: true, once: true, signal: interaction.signal });
  // Run after the overlay and the grid have both restored their focus scopes.
  requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => {
    const focused = document.activeElement;
    const cell = trigger.closest('[role="gridcell"]');
    if (!interaction.signal.aborted && !document.hidden && trigger.isConnected && cell && focused !== trigger && cell.contains(focused)) {
      trigger.focus({ preventScroll: true });
    }
    interaction.abort();
  })));
}
