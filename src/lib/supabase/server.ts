import "server-only";

import { logger } from "@/lib/logger";
import { getSupabaseEnv, type SupabaseEnv } from "./env";

/**
 * Minimal fetch-based Supabase REST client (server-only).
 *
 * Zero new dependencies by design: uses native fetch against
 * `<SUPABASE_URL>/rest/v1` with the anon `apikey` header. Reads are
 * public anon read-only; no secrets are ever logged.
 */
export type SupabaseServerClient = Readonly<{
  env: SupabaseEnv;
  rest: <T>(path: string, init?: RequestInit) => Promise<T>;
}>;

/**
 * Returns a minimal REST client, or null when Supabase env is missing.
 * Null means connection details are unavailable; it does not authorize fixture data.
 */
export function createSupabaseServerClient(): SupabaseServerClient | null {
  const env = getSupabaseEnv();
  if (env === null) return null;

  const baseUrl = env.url.replace(/\/+$/, "");

  return {
    env,
    async rest<T>(path: string, init?: RequestInit): Promise<T> {
      const response = await fetch(`${baseUrl}/rest/v1/${path}`, {
        ...init,
        cache: "no-store",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          apikey: env.anonKey,
          Authorization: `Bearer ${env.anonKey}`,
          ...(init?.headers ?? {}),
        },
      });
      if (!response.ok) {
        // Status only: the request URL can carry row filters, so it is never
        // logged. A failed live read must not be replaced by fixture records.
        const error: unknown = await response.json().catch(() => null);
        const fields = error && typeof error === "object" ? (error as Record<string, unknown>) : {};
        const code =
          typeof fields.code === "string" && /^[A-Z0-9]{5,12}$/.test(fields.code)
            ? fields.code
            : "unknown";
        const message =
          typeof fields.message === "string"
            ? fields.message.replaceAll(env.anonKey, "[redacted]").slice(0, 200)
            : "Unavailable";
        logger.warn("supabase_rest_error", { status: response.status, code, message });
        throw new Error(`Supabase REST request failed (${response.status})`);
      }
      return (await response.json()) as T;
    },
  };
}
