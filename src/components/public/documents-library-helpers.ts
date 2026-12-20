const MONTH_INDEX: Readonly<Record<string, number>> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  sept: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};

export const BUILTIN_RECORD_TYPE_SCOPES: ReadonlyMap<string, string> = new Map([
  ["Executive Order", "executive-orders"],
  ["Minutes", "minutes"],
  ["Memorandum", "memoranda"],
  ["Project", "projects"],
]);

/**
 * Parse publication dates consistently in UTC so case variations ("15 sep 2026")
 * and full/abbreviated month names ("15 Sept 2026", "15 September 2026") never
 * collapse to January or skew across local timezones during sorting.
 */
export function parseDocumentDate(value: string, termStartYear?: number): number {
  const trimmed = String(value).trim();
  const yearless = trimmed.match(/^(\d{1,2})\s+([A-Za-z]{3,9})$/);
  if (yearless) {
    const token = yearless[2].toLowerCase();
    const month = MONTH_INDEX[token] ?? MONTH_INDEX[token.slice(0, 3)];
    if (termStartYear === undefined || !Number.isInteger(termStartYear) || month === undefined) {
      return 0;
    }
    const day = Number(yearless[1]);
    const date = new Date(Date.UTC(termStartYear, month, day));
    return date.getUTCFullYear() === termStartYear &&
      date.getUTCMonth() === month &&
      date.getUTCDate() === day
      ? date.getTime()
      : 0;
  }
  const match = trimmed.match(/^(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})$/);
  if (match) {
    const token = match[2].toLowerCase();
    const month = MONTH_INDEX[token] ?? MONTH_INDEX[token.slice(0, 3)];
    if (month !== undefined) {
      return Date.UTC(Number(match[3]), month, Number(match[1]));
    }
  }
  const timestamp = Date.parse(trimmed);
  return Number.isNaN(timestamp) ? 0 : timestamp;
}

/**
 * Safely decode a `type:<encoded>` document scope. Returns null for empty,
 * whitespace-only, or malformed percent-encoded scopes instead of throwing.
 */
export function decodeCustomDocumentTypeScope(scope: string): string | null {
  if (!scope.startsWith("type:")) return null;
  const raw = scope.slice(5);
  if (!raw) return null;
  try {
    const decoded = decodeURIComponent(raw);
    return decoded.trim() ? decoded : null;
  } catch {
    return null;
  }
}

/**
 * Map a decoded `type:*` value to its canonical scope value: built-in record
 * types map to their fixed scope ("Project" -> "projects", etc.) while custom
 * types normalize to `type:${encodeURIComponent(decoded)}`.
 */
export function canonicalDocumentScopeForCustomType(decodedType: string): string {
  return BUILTIN_RECORD_TYPE_SCOPES.get(decodedType) ?? `type:${encodeURIComponent(decodedType)}`;
}

/**
 * Keep the selected filter synchronized with the rendered <select> options so
 * built-in legacy `#type:*` bookmarks map to their matching option, encoded
 * custom types stay matched, and unavailable scopes fall back without trapping
 * the list in a zero-match state.
 */
export function resolveEffectiveDocumentScope<TScope extends string>(
  requestedScope: TScope,
  availableScopes: readonly { value: TScope }[],
  fallback: TScope,
): TScope {
  if (availableScopes.some((option) => option.value === requestedScope)) {
    return requestedScope;
  }
  const decodedCustomType = decodeCustomDocumentTypeScope(requestedScope);
  if (decodedCustomType !== null) {
    const canonical = canonicalDocumentScopeForCustomType(decodedCustomType);
    if (availableScopes.some((option) => option.value === canonical)) {
      return canonical as TScope;
    }
    const decodedMatch = availableScopes.find(
      (option) => decodeCustomDocumentTypeScope(option.value) === decodedCustomType,
    );
    if (decodedMatch) return decodedMatch.value;
  }
  return fallback;
}

export type SortPopoverPositionInput = Readonly<{
  triggerRect: Readonly<{ top: number; bottom: number; right: number }>;
  hostOffset: Readonly<{ x: number; y: number }>;
  viewport: Readonly<{ width: number; height: number }>;
  popoverHeight: number;
  padding?: number;
  gap?: number;
}>;

export type SortPopoverPosition = Readonly<{
  top: number;
  left: number;
  maxHeight: number;
}>;

/**
 * Compute viewport-clamped coordinates for the body-portaled sort menu relative
 * to the popover's own fixed-position containing block. Flips above when below
 * overflows and clamps within the viewport so short/phone screens never clip.
 */
export function computeSortPopoverPosition(args: SortPopoverPositionInput): SortPopoverPosition {
  const padding = args.padding ?? 12;
  const gap = args.gap ?? 8;
  const { triggerRect, hostOffset, viewport } = args;
  const width = Math.min(256, Math.max(0, viewport.width - padding * 2));
  const maxHeight = Math.max(0, viewport.height - padding * 2);
  const popHeight = Math.min(args.popoverHeight > 0 ? args.popoverHeight : 260, maxHeight);
  const viewportLeft = Math.max(
    padding,
    Math.min(viewport.width - width - padding, triggerRect.right - width),
  );
  let viewportTop = triggerRect.bottom + gap;
  if (viewportTop + popHeight > viewport.height - padding) {
    const spaceAbove = triggerRect.top - gap - padding;
    const spaceBelow = viewport.height - padding - (triggerRect.bottom + gap);
    if (triggerRect.top - popHeight - gap >= padding) {
      viewportTop = triggerRect.top - popHeight - gap;
    } else if (spaceAbove > spaceBelow) {
      viewportTop = padding;
    } else {
      viewportTop = viewport.height - padding - popHeight;
    }
  }
  const maxViewportTop = Math.max(padding, viewport.height - padding - popHeight);
  viewportTop = Math.max(padding, Math.min(viewportTop, maxViewportTop));
  return {
    top: Math.round(viewportTop - hostOffset.y),
    left: Math.round(viewportLeft - hostOffset.x),
    maxHeight: Math.round(maxHeight),
  };
}

/**
 * Border-box height the sort menu wants, ignoring any inline max-height left by
 * a previous, shorter viewport. Reading layout instead of clearing the style
 * keeps the menu's scroll position (and the keyboard-focused option) intact.
 */
export function measureSortPopoverHeight(
  popover: Readonly<{ scrollHeight: number; offsetHeight: number; clientHeight: number }>,
): number {
  return popover.scrollHeight + Math.max(0, popover.offsetHeight - popover.clientHeight);
}

export function nextDocumentSortFocusIndex(
  key: string,
  currentIndex: number,
  total: number,
): number | null {
  if (total <= 0) return null;
  if (key === "ArrowDown") return (currentIndex + 1) % total;
  if (key === "ArrowUp") return (currentIndex - 1 + total) % total;
  if (key === "Home") return 0;
  if (key === "End") return total - 1;
  return null;
}
