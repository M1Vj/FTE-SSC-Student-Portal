"use client";

import { useCallback } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

export type UrlFilterSchema = {
  /** Query keys owned by filters/search. Everything else is preserved. */
  keys: readonly string[];
  /** Query key holding the page number. */
  pageKey?: string;
};

/**
 * #09 history rules: immediate filter/search updates REPLACE the current
 * history entry; explicit pagination creates entries. Every filter or search
 * change resets pagination. Back/forward restores the complete URL state.
 */
export function useUrlFilters(schema: UrlFilterSchema): {
  get: (key: string) => string | null;
  setFilters: (values: Readonly<Record<string, string | null>>) => void;
  setPage: (page: number) => void;
} {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const pageKey = schema.pageKey ?? "page";

  const get = useCallback((key: string) => searchParams.get(key), [searchParams]);

  const setFilters = useCallback(
    (values: Readonly<Record<string, string | null>>) => {
      const next = new URLSearchParams(searchParams.toString());
      for (const [key, value] of Object.entries(values)) {
        if (value === null || value === "") next.delete(key);
        else next.set(key, value);
      }
      next.delete(pageKey);
      router.replace(`${pathname}?${next.toString()}`, { scroll: false });
    },
    [pathname, router, searchParams, pageKey],
  );

  const setPage = useCallback(
    (page: number) => {
      const next = new URLSearchParams(searchParams.toString());
      if (page <= 1) next.delete(pageKey);
      else next.set(pageKey, String(page));
      router.push(`${pathname}?${next.toString()}`, { scroll: false });
    },
    [pathname, router, searchParams, pageKey],
  );

  return { get, setFilters, setPage };
}
