import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

/** FIX65code m1: request/idempotency keys strip control chars like the actor sanitizer. */
describe("FIX65code m1 request hygiene", () => {
  it("strips control characters including CRLF, caps length, and keeps unicode", async () => {
    const mod = await import("../src/server/admin/actor");
    expect(mod.resolveRequestId("abc\r\ndef")).toBe("abcdef");
    expect(mod.normalizeIdempotencyKey("key\nline")).toBe("keyline");
    expect(mod.resolveRequestId(`x${String.fromCharCode(0)}y`)).toBe("xy");
    expect(mod.resolveRequestId("  spaced  ")).toBe("spaced");
    expect(mod.resolveRequestId("")).toMatch(/^[0-9a-f-]{36}$/);
    expect(mod.resolveRequestId("a".repeat(129))).toMatch(/^[0-9a-f-]{36}$/);
    expect(mod.normalizeIdempotencyKey("b".repeat(129))).toBeUndefined();
    expect(mod.normalizeIdempotencyKey("日本語キー")).toBe("日本語キー");
    expect(mod.normalizeIdempotencyKey("emoji-🎓-key")).toBe("emoji-🎓-key");
  });
});
