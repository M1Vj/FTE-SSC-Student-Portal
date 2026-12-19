import { expect, it, vi } from "vitest";
import { prefetchDetailIntent, detailPrefetchHref } from "../src/components/public/intent-link";

it("keeps the publication in the route path when Next prefetches without search parameters", () => {
  expect(detailPrefetchHref("/projects/basa?term=ay-2025-2026-second-semester")).toBe(
    "/publication/ay-2025-2026-second-semester/projects/basa",
  );
  expect(detailPrefetchHref("/events/day?term=second%20semester")).toBe(
    "/publication/second%20semester/events/day",
  );
  expect(detailPrefetchHref("/projects/basa")).toBe("/projects/basa");
});

it("warms public detail routes once per full href and preserves term-specific payloads", () => {
  const prefetch = vi.fn();
  const seen = new Set<string>();
  for (const href of [
    "/projects/basa?term=a",
    "/projects/basa?term=a",
    "/projects/basa?term=b",
    "/events/learning-day",
  ])
    prefetchDetailIntent(href, prefetch, seen);
  expect(prefetch.mock.calls).toEqual([
    ["/publication/a/projects/basa"],
    ["/publication/b/projects/basa"],
    ["/events/learning-day"],
  ]);
});

it("does not warm indexes, hash links, external destinations or script URLs", () => {
  const prefetch = vi.fn();
  for (const href of [
    "/projects",
    "/events",
    "/#documents",
    "https://example.com/projects/basa",
    "javascript:alert(1)",
    "//example.com/events/day",
    "/events/day#photos",
  ])
    prefetchDetailIntent(href, prefetch, new Set());
  expect(prefetch).not.toHaveBeenCalled();
});

it("bounds the dedupe cache during a long browsing session", () => {
  const seen = new Set<string>();
  for (let i = 0; i < 140; i++) prefetchDetailIntent(`/projects/p${i}`, () => undefined, seen);
  expect(seen.size).toBe(128);
  expect(seen.has("/projects/p0")).toBe(false);
  expect(seen.has("/projects/p139")).toBe(true);
});
