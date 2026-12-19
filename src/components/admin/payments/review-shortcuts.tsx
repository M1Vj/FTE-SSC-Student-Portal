"use client";
import { useEffect, useState } from "react";

export type ShortcutTargets = {
  verify: () => void;
  reject: () => void;
  next: () => void;
  proof: () => void;
};

/** Ignores typing, IME composition, repeats and modified keys. Never decides on its own. */
export function shouldHandleShortcut(event: KeyboardEvent): boolean {
  if (event.repeat || event.isComposing || event.altKey || event.ctrlKey || event.metaKey)
    return false;
  const target = event.target as HTMLElement | null;
  if (!target) return true;
  return !(target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
}

export function ReviewShortcuts({
  enabled,
  busy,
  targets,
}: {
  enabled: boolean;
  busy: boolean;
  targets: ShortcutTargets;
}) {
  const [help, setHelp] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    function onKey(event: KeyboardEvent) {
      if (busy || !shouldHandleShortcut(event)) return;
      const key = event.key.toLowerCase();
      if (key === "v") targets.verify();
      else if (key === "r") targets.reject();
      else if (key === "n") targets.next();
      else if (key === "p") targets.proof();
      else if (key === "?") setHelp((value) => !value);
      else return;
      event.preventDefault();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [enabled, busy, targets]);
  if (!enabled || !help) return null;
  return (
    <p className="pay-admin-hint" role="note">
      Shortcuts: V moves to Verify (press Enter to confirm) · R opens Reject · N skips to the next
      pending · P moves to the proof · ? hides this help.
    </p>
  );
}
