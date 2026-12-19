/** Set the initial focus only if the dialog and the user's focus stayed put. */
export function scheduleAdminLoginInitialFocus(
  dialog: HTMLDialogElement,
  isCurrent: () => boolean,
) {
  const initialFocus = dialog.ownerDocument.activeElement;
  let moved = false;
  let cancelled = false;
  const recordMove = () => {
    moved = true;
  };
  dialog.addEventListener("focusin", recordMove, { once: true });
  const frame = requestAnimationFrame(() => {
    dialog.removeEventListener("focusin", recordMove);
    if (
      cancelled ||
      moved ||
      !isCurrent() ||
      !dialog.open ||
      dialog.ownerDocument.activeElement !== initialFocus
    )
      return;
    dialog.querySelector<HTMLInputElement>('input[name="username"]')?.focus({
      preventScroll: true,
    });
  });

  return () => {
    cancelled = true;
    cancelAnimationFrame(frame);
    dialog.removeEventListener("focusin", recordMove);
  };
}
