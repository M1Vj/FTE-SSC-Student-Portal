/**
 * Roving index math for the editor More menu. Pure so the keyboard contract
 * (arrows wrap, Home is first, End is last) is unit-testable without a DOM.
 */
export function nextMenuIndex(key: string, current: number, total: number): number | null {
  if (total <= 0) return null;
  switch (key) {
    case "ArrowDown":
      return (current + 1) % total;
    case "ArrowUp":
      return (current - 1 + total) % total;
    case "Home":
      return 0;
    case "End":
      return total - 1;
    default:
      return null;
  }
}
