/** Offset of the fixed-position containing block for fixed popovers.
 *  A transformed/filtered ancestor (e.g. the page-enter wrapper) becomes the
 *  containing block, so viewport coords must be shifted into its space. */
export function fixedHostOffset(anchor: HTMLElement): { x: number; y: number } {
  let host: HTMLElement | null = anchor.parentElement;
  while (host) {
    const style = getComputedStyle(host);
    if (
      style.transform !== "none" ||
      style.filter !== "none" ||
      style.backdropFilter !== "none" ||
      style.perspective !== "none"
    ) {
      const rect = host.getBoundingClientRect();
      return { x: rect.left + host.clientLeft, y: rect.top + host.clientTop };
    }
    host = host.parentElement;
  }
  return { x: 0, y: 0 };
}
