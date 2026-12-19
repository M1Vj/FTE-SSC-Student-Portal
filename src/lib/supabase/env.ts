/** Supabase env access for server components. No secrets are logged here. */

export type SupabaseEnv = Readonly<{
  url: string;
  anonKey: string;
}>;

function readEnv(name: string): string | null {
  const raw = process.env[name];
  if (raw === undefined) return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** True when any Supabase environment setting is present, including partial configuration. */
export function hasAnySupabaseConfiguration(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return Object.entries(env).some(
    ([name, value]) =>
      (name.startsWith("SUPABASE_") || name.startsWith("NEXT_PUBLIC_SUPABASE_")) &&
      typeof value === "string" &&
      value.trim().length > 0,
  );
}

/**
 * Returns the public Supabase connection details, or null when the
 * environment is incomplete. Never throws; callers must choose an unavailable
 * result unless their sandbox policy explicitly allows fixtures.
 */
export function getSupabaseEnv(): SupabaseEnv | null {
  const url = readEnv("SUPABASE_URL") ?? readEnv("NEXT_PUBLIC_SUPABASE_URL");
  const anonKey = readEnv("SUPABASE_ANON_KEY") ?? readEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  if (url === null || anonKey === null) return null;
  return { url, anonKey };
}

/** True only when both public connection settings are present. */
export function isSupabaseConfigured(): boolean {
  return getSupabaseEnv() !== null;
}

/** Never use fictional records in production or beside partial/live configuration. */
export function canUsePublicFixtures(): boolean {
  return process.env.NODE_ENV !== "production" && !hasAnySupabaseConfiguration();
}

/** Selection only, not proof that a configured database is reachable. */
export function getPublicDataMode(): "live" | "sandbox" | "unavailable" {
  if (isSupabaseConfigured()) return "live";
  return canUsePublicFixtures() ? "sandbox" : "unavailable";
}
