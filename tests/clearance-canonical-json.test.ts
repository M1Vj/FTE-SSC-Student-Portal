import { expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { canonicalClearanceJson } from "../src/server/clearance/canonical-json";
it("canonicalizes JSONB-reordered nested objects without changing array order", () => {
  expect(canonicalClearanceJson({ z: [{ b: 2, a: 1 }], a: 3 })).toBe(
    canonicalClearanceJson({ a: 3, z: [{ a: 1, b: 2 }] }),
  );
  expect(canonicalClearanceJson([1, 2])).not.toBe(canonicalClearanceJson([2, 1]));
});
it.each([undefined, NaN, Infinity, new Date(), () => 0])("rejects non-JSON data %s", (v) => {
  expect(() => canonicalClearanceJson(v)).toThrow();
});
