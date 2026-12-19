const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function deckProgressFromDrag(
  startProgress: number,
  deltaX: number,
  stepPx: number,
  cardCount: number,
): number {
  if (cardCount <= 1 || stepPx <= 0) return 0;
  const raw = startProgress - deltaX / stepPx;
  const max = cardCount - 1;
  if (raw < 0) return raw * 0.22;
  if (raw > max) return max + (raw - max) * 0.22;
  return raw;
}

export function snapDeckIndex(
  progress: number,
  velocityPxPerMs: number,
  cardCount: number,
): number {
  if (cardCount <= 1) return 0;
  const flick = Math.abs(velocityPxPerMs) > 0.45 ? -Math.sign(velocityPxPerMs) * 0.5 : 0;
  return clamp(Math.round(progress + flick), 0, cardCount - 1);
}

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
