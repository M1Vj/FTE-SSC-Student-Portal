import { scryptSync } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

import {
  clientThrottleKey,
  consumeLoginAttempt,
  consumeWriteAttempt,
  readAuthConfig,
  readSiteOrigin,
  allowedOrigin,
  WRITE_ATTEMPTS_PER_WINDOW,
} from "../src/lib/auth/local-auth";
import { logger, redactDetail } from "../src/lib/logger";
import { siteUrl } from "../src/lib/site-url";
import { getSiteSettingsWithSource } from "../src/domain/supabase-board-repository";
import robots from "../app/robots";
import sitemap from "../app/sitemap";
import manifest from "../app/manifest";

const password = "disposable-test-password";
const salt = Buffer.alloc(16, 7);
const hash = scryptSync(password, salt, 64).toString("hex");
const baseEnv = {
  LOCAL_ADMIN_USERNAME: "admin",
  LOCAL_ADMIN_PASSWORD_HASH: `scrypt$${salt.toString("hex")}$${hash}`,
  LOCAL_ADMIN_SESSION_SECRET: "b".repeat(64),
  LOCAL_ADMIN_ORIGIN: "http://localhost:3002",
};

describe("deploy readiness: throttle keys", () => {
  it("derives per-address buckets and falls back to direct", () => {
    expect(clientThrottleKey("203.0.113.9", null)).toBe("ip:203.0.113.9");
    expect(clientThrottleKey("203.0.113.9, 70.41.3.18", null)).toBe("ip:203.0.113.9");
    expect(clientThrottleKey(null, "2001:db8::1")).toBe("ip:2001:db8::1");
    expect(clientThrottleKey(null, null)).toBe("direct");
    expect(clientThrottleKey("not-an-ip", null)).toBe("direct");
    expect(clientThrottleKey(null, "")).toBe("direct");
  });

  it("isolates login budgets per address while keeping the legacy global shape", () => {
    const start = 400_000;
    for (let count = 0; count < 5; count += 1) {
      expect(consumeLoginAttempt(start, "ip:203.0.113.9")).toBe(true);
    }
    expect(consumeLoginAttempt(start, "ip:203.0.113.9")).toBe(false);
    expect(consumeLoginAttempt(start, "ip:198.51.100.4")).toBe(true);
    // Legacy single-arg calls keep global-bucket semantics.
    for (let count = 0; count < 5; count += 1) {
      expect(consumeLoginAttempt(start + 1_000_000)).toBe(true);
    }
    expect(consumeLoginAttempt(start + 1_000_000)).toBe(false);
  });

  it("isolates write budgets per namespace and address", () => {
    const start = 900_000;
    for (let count = 0; count < WRITE_ATTEMPTS_PER_WINDOW; count += 1) {
      expect(consumeWriteAttempt("deploy-test", start, "ip:203.0.113.9")).toBe(true);
    }
    expect(consumeWriteAttempt("deploy-test", start, "ip:203.0.113.9")).toBe(false);
    expect(consumeWriteAttempt("deploy-test", start, "ip:198.51.100.4")).toBe(true);
    expect(consumeWriteAttempt("deploy-test-other", start, "ip:203.0.113.9")).toBe(true);
  });
});

describe("deploy readiness: origin allowlist", () => {
  it("reads the canonical site origin only when well-formed", () => {
    expect(readSiteOrigin({ NEXT_PUBLIC_SITE_URL: "https://board.example.edu" })).toBe(
      "https://board.example.edu",
    );
    expect(readSiteOrigin({ NEXT_PUBLIC_SITE_URL: "https://board.example.edu/" })).toBe(
      "https://board.example.edu",
    );
    expect(readSiteOrigin({})).toBeNull();
    expect(readSiteOrigin({ NEXT_PUBLIC_SITE_URL: "not-a-url" })).toBeNull();
    expect(readSiteOrigin({ NEXT_PUBLIC_SITE_URL: "ftp://board.example.edu" })).toBeNull();
  });

  it("stays loopback-only when no site URL is configured", () => {
    const config = readAuthConfig({ ...baseEnv })!;
    expect(allowedOrigin("http://localhost:3002", config)).toBe(true);
    expect(allowedOrigin("https://board.example.edu", config)).toBe(false);
    expect(
      readAuthConfig({ ...baseEnv, LOCAL_ADMIN_ORIGIN: "https://board.example.edu" }),
    ).toBeNull();
  });

  it("accepts the deployed site origin when it equals NEXT_PUBLIC_SITE_URL", () => {
    const env = {
      ...baseEnv,
      NEXT_PUBLIC_SITE_URL: "https://board.example.edu",
      LOCAL_ADMIN_ORIGIN: "https://board.example.edu",
    };
    const config = readAuthConfig(env)!;
    expect(config).not.toBeNull();
    expect(config.secure).toBe(true);
    expect(allowedOrigin("https://board.example.edu", config)).toBe(true);
    expect(allowedOrigin("https://evil.example.edu", config)).toBe(false);
    expect(allowedOrigin("http://board.example.edu", config)).toBe(false);
    // Near-miss origins never match.
    expect(
      readAuthConfig({ ...env, LOCAL_ADMIN_ORIGIN: "https://board.example.edu.evil.test" }),
    ).toBeNull();
  });
});

describe("deploy readiness: logger", () => {
  it("redacts secret-looking values and never throws", () => {
    expect(redactDetail("hash scrypt$abcd1234$eeff rest")).toContain("[redacted]");
    expect(redactDetail("Bearer abcDEF123")).toContain("[redacted]");
    expect(redactDetail(`plain event for council fte-ssc`)).toContain("fte-ssc");
    expect(() => logger.warn("deploy_test_event", { councilId: "fte-ssc" })).not.toThrow();
  });
});

describe("deploy readiness: site URL and SEO routes", () => {
  it("falls back to loopback when the site URL is missing or malformed", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    expect(siteUrl()).toBe("http://localhost:3000");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "not-a-url");
    expect(siteUrl()).toBe("http://localhost:3000");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://board.example.edu/");
    expect(siteUrl()).toBe("https://board.example.edu");
    vi.unstubAllEnvs();
  });

  it("serves robots with admin/api disallowed and a sitemap pointer", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://board.example.edu");
    const policy = robots();
    expect(policy.sitemap).toBe("https://board.example.edu/sitemap.xml");
    const rules = Array.isArray(policy.rules) ? policy.rules : [policy.rules];
    expect(rules[0].disallow).toContain("/admin");
    vi.unstubAllEnvs();
  });

  it("covers home, section indexes, and every detail-public project/event slug", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://board.example.edu");
    const entries = await sitemap();
    const urls = entries.map((entry) => entry.url);
    for (const route of ["/", "/projects", "/events", "/contact", "/privacy", "/terms"]) {
      expect(urls).toContain(`https://board.example.edu${route}`);
    }
    expect(urls).toContain("https://board.example.edu/projects/project-basa");
    expect(urls).not.toContain("https://board.example.edu/projects/community-teaching-clinic");
    expect(urls).toContain("https://board.example.edu/events/future-teachers-learning-day");
    vi.unstubAllEnvs();
  });

  it("serves a standalone manifest with brand icons", () => {
    const webmanifest = manifest();
    expect(webmanifest.name).toBe("FTE SSC Student Portal");
    expect(webmanifest.start_url).toBe("/");
    expect(webmanifest.icons?.length).toBeGreaterThan(0);
  });
});

describe("deploy readiness: settings source flag and health", () => {
  it("reports the fixture source when Supabase is unconfigured", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_URL", "");
    const result = await getSiteSettingsWithSource("fte-ssc");
    expect(result.source).toBe("fixture");
    expect(result.settings.councilId).toBe("fte-ssc");
    vi.unstubAllEnvs();
  });

  it("answers health with presence booleans and no secrets", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_URL", "");
    const { GET } = await import("../app/api/health/route");
    const response = await GET();
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.ok).toBe(true);
    expect(body.service).toBe("fte-ssc-board");
    expect(typeof body.fixtureVersion).toBe("string");
    expect(body.supabaseConfigured).toBe(false);
    expect(body.settingsSource).toBe("fixture");
    expect(JSON.stringify(body)).not.toContain("scrypt");
    vi.unstubAllEnvs();
  });
});
