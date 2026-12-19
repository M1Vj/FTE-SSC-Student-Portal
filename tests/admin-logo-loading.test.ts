import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
it("shares the public logo loader and pending indicator with admin", () => {
  const read = (p: string) => readFileSync(p, "utf8");
  expect(read("app/(admin)/admin/loading.tsx")).toContain("<RouteLoadingFallback");
  expect(read("app/(admin)/admin/layout.tsx")).toContain("<RoutePendingIndicator");
  expect(read("src/components/public/route-pending-overlay.tsx")).toContain(
    '<BrandMark size="100%" tone="brand" animated',
  );
  expect(read("styles/loading-overlay.css")).toContain("public-loader-sweep");
  expect(read("styles/loading-overlay.css")).toContain("prefers-reduced-motion: reduce");
});
