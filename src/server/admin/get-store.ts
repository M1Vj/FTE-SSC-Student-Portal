import "server-only";

import { getSupabaseEnv } from "@/lib/supabase/env";
import { readServiceRoleKey } from "@/lib/supabase/service-role";
import type { AdminMode } from "./result";
import { databaseUnavailableMessage, isExplicitSandbox } from "./data-mode";
import { SandboxAdminStore } from "./sandbox-store";
import { SupabaseAdminStore } from "./supabase-store";
import type { AdminStore } from "./store";

const sandboxStore = new SandboxAdminStore();

export function getAdminStore(): AdminStore {
  const supabase = getSupabaseEnv();
  const serviceRoleKey = readServiceRoleKey();
  if (!supabase || !serviceRoleKey) {
    if (isExplicitSandbox()) return sandboxStore;
    throw new Error(databaseUnavailableMessage());
  }
  return new SupabaseAdminStore(supabase.url, serviceRoleKey);
}

export function getWriteCapability(): {
  mode: AdminMode;
  reason: "connected" | "no_supabase" | "no_service_role";
} {
  if (!getSupabaseEnv()) return { mode: "sandbox", reason: "no_supabase" };
  if (!readServiceRoleKey()) return { mode: "sandbox", reason: "no_service_role" };
  return { mode: "live", reason: "connected" };
}
