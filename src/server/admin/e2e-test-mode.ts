import "server-only";

import { hasAnySupabaseConfiguration } from "@/lib/supabase/env";
import { getWriteCapability } from "./get-store";
import { isExplicitSandbox } from "./data-mode";

/** The corrections test control exists only in the explicitly configured local e2e sandbox. */
export function isCorrectionsE2ESandbox(): boolean {
  if (process.env.NODE_ENV !== "development") return false;
  if (hasAnySupabaseConfiguration()) return false;
  if (!isExplicitSandbox()) return false;
  const capability = getWriteCapability();
  return capability.mode === "sandbox" && capability.reason === "no_supabase";
}
