import type { MouseEvent } from "react";

export function activateTableRow(event: MouseEvent<HTMLTableRowElement>) {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey ||
    !(event.target instanceof Element) ||
    event.target.closest(
      'a, button, input, select, textarea, label, summary, [role="button"], [role="link"], [role="checkbox"], [contenteditable]:not([contenteditable="false"])',
    ) ||
    window.getSelection()?.toString()
  ) {
    return;
  }
  const opener = event.currentTarget.querySelector<HTMLElement>("[data-row-opener]");
  if (!opener || opener.matches(":disabled, [aria-disabled='true']")) return;
  opener.focus({ preventScroll: true });
  opener.click();
}
