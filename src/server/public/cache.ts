import "server-only";

import { unstable_cache } from "next/cache";
import { getSupabaseEnv } from "@/lib/supabase/env";

export const PUBLIC_CACHE_SECONDS = 300;

export function cachePublicRead<Args extends unknown[], Value>(
  key: string,
  tags: string[],
  read: (...args: Args) => Promise<Value>,
): (...args: Args) => Promise<Value> {
  const load = async (_source: string, ...args: Args) => ({
    value: await read(...args),
    cachedAt: Date.now(),
  });
  let cached: typeof load | undefined;
  return async (...args) => {
    const env = getSupabaseEnv();
    if (!env) return read(...args);
    cached ??= unstable_cache(load, ["public-read-v1", key], {
      tags,
      revalidate: PUBLIC_CACHE_SECONDS,
    });
    const result = await cached(env.url, ...args);
    // Next's time-based revalidation serves stale once; enforce the public safety ceiling.
    if (Date.now() - result.cachedAt >= PUBLIC_CACHE_SECONDS * 1000) return read(...args);
    return result.value;
  };
}
