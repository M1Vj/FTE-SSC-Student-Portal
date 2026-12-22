/** Arrow, Home and End move focus along the officer grid; vertical keys stay with the page. */
export function officerIndexForKey(key: string, active: number, cardCount: number): number | null {
  if (cardCount <= 0) return null;
  switch (key) {
    case "ArrowRight":
      return Math.min(cardCount - 1, active + 1);
    case "ArrowLeft":
      return Math.max(0, active - 1);
    case "Home":
      return 0;
    case "End":
      return cardCount - 1;
    default:
      return null;
  }
}

/**
 * Desktop columns for the officer grid. Six across, unless that would leave one
 * or two people alone on the last row; then the fuller of five or four.
 */
export function officerColumns(count: number): number {
  if (count <= 6) return Math.max(4, count);
  const fullness = (columns: number) => (count % columns || columns) / columns;
  if (fullness(6) >= 0.5) return 6;
  return fullness(5) > fullness(4) ? 5 : 4;
}
