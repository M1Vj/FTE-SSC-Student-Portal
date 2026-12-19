import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { trustedClientThrottleKey } from "@/lib/auth/local-auth";

describe("trusted proxy throttle defaults", () => {
  beforeEach(() => {
    vi.stubEnv("VERCEL", undefined);
    vi.stubEnv("LOCAL_ADMIN_TRUST_PROXY", undefined);
    vi.stubEnv("LOCAL_ADMIN_TRUSTED_PROXY_HOPS", undefined);
  });
  afterEach(() => vi.unstubAllEnvs());

  it("uses per-address buckets on Vercel without an explicit proxy setting", () => {
    vi.stubEnv("VERCEL", "1");
    expect(trustedClientThrottleKey("203.0.113.5")).toBe("ip:203.0.113.5");
    expect(trustedClientThrottleKey("198.51.100.7")).toBe("ip:198.51.100.7");
  });

  it("honors an explicit proxy opt-out on Vercel", () => {
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("LOCAL_ADMIN_TRUST_PROXY", "false");
    expect(trustedClientThrottleKey("203.0.113.5")).toBe("direct");
  });

  it("keeps local requests in the direct bucket by default", () => {
    expect(trustedClientThrottleKey("203.0.113.5")).toBe("direct");
  });

  it("keeps spoof-shaped Vercel headers in the direct bucket", () => {
    vi.stubEnv("VERCEL", "1");
    expect(trustedClientThrottleKey("not-an-ip")).toBe("direct");
  });

  it("continues to allow explicit proxy trust outside Vercel with the same hop logic", () => {
    vi.stubEnv("LOCAL_ADMIN_TRUST_PROXY", "true");
    expect(trustedClientThrottleKey("203.0.113.5, 198.51.100.7")).toBe("ip:203.0.113.5");
  });
});
