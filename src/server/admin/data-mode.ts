import "server-only";

import { getSupabaseEnv, hasAnySupabaseConfiguration } from "@/lib/supabase/env";
import { readServiceRoleKey } from "@/lib/supabase/service-role";

export type DataMode = "live" | "sandbox" | "unavailable";

/**
 * Explicit sandbox gate for hosted-live operations.
 *
 * Sandbox fixtures are permitted only in isolated tests:
 * - unit runs (`NODE_ENV=test`), or
 * - explicit `FTE_DATA_MODE=sandbox` in development with no Supabase settings.
 *
 * Ordinary development/production runs require the hosted database. Partial
 * configuration (URL without keys, keys without URL) never selects a silent
 * fixture fallback; it resolves to `unavailable` and callers fail closed.
 */
export function isExplicitSandbox(
  env: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env,
): boolean {
  if (env.NODE_ENV === "test") return true;
  return (
    env.FTE_DATA_MODE === "sandbox" &&
    env.NODE_ENV === "development" &&
    !hasAnySupabaseConfiguration(env)
  );
}

export function getDataMode(): DataMode {
  const supabase = getSupabaseEnv();
  const serviceRoleKey = readServiceRoleKey();
  if (supabase && serviceRoleKey) return "live";
  if (isExplicitSandbox()) return "sandbox";
  return "unavailable";
}

export function databaseUnavailableMessage(): string {
  return "Database is unavailable. Configure Supabase to continue.";
}
