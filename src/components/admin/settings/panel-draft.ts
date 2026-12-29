"use client";

import { createContext, useContext, useEffect } from "react";
import { useUnsavedChangesGuard } from "@/components/admin/ui/guarded-link";

// The server mounts only the active administration panel. A tab switch unmounts
// it, unlike the public settings form shared by the other tabs.
export type PanelState = "clean" | "dirty" | "pending";
export const PanelDraftContext = createContext<((state: PanelState) => void) | null>(null);

export function usePanelDraft(dirty: boolean, pending: boolean) {
  const report = useContext(PanelDraftContext);
  useUnsavedChangesGuard(dirty || pending);
  useEffect(() => {
    report?.(pending ? "pending" : dirty ? "dirty" : "clean");
    return () => report?.("clean");
  }, [dirty, pending, report]);
}
