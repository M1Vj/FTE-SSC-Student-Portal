import { afterEach, expect, it, vi } from "vitest";
import { officerSessionCookieFlagsForOrigin } from "@/lib/auth/officer-session";
import { resolveRequestOrigin } from "@/lib/auth/request-origin";

const jar = vi.hoisted(() => new Map<string, string>());
const request = vi.hoisted(() => ({ host: "localhost:3002" }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => ({ value: jar.get(name) }) }),
  headers: async () => new Headers({ host: request.host }),
}));

afterEach(() => {
  jar.clear();
  vi.unstubAllEnvs();
});

it.each([
  ["development", "localhost:3002", "https://board.example.test", false],
  ["development", "127.0.0.1:3002", "https://board.example.test", false],
  ["development", "preview.example.test", "http://localhost:3002", true],
  ["production", "board.example.test", "http://localhost:3002", true],
] as const)(
  "Given %s serving %s, Then issue/read agree despite canonical %s",
  async (mode, host, canonical, secure) => {
    vi.stubEnv("NODE_ENV", mode);
    request.host = host;
    vi.stubEnv("LOCAL_ADMIN_ORIGIN", canonical);
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", canonical);
    const flags = officerSessionCookieFlagsForOrigin(resolveRequestOrigin(host));
    expect(flags).toEqual({
      name: secure ? "__Host-fte-local-admin" : "fte-local-admin",
      secure,
    });
    jar.set(flags.name, "synthetic-session");
    const { readOfficerSessionCookie } = await import("@/server/admin/admin-accounts");
    expect(await readOfficerSessionCookie()).toBe("synthetic-session");
    jar.set(secure ? "fte-local-admin" : "__Host-fte-local-admin", "other-session");
    expect(await readOfficerSessionCookie()).toBeUndefined();
    jar.delete(flags.name);
    expect(await readOfficerSessionCookie()).toBeUndefined();
  },
);

it("Given production loopback or malformed host, Then readback fails closed", async () => {
  vi.stubEnv("NODE_ENV", "production");
  jar.set("__Host-fte-local-admin", "synthetic-session");
  const { readOfficerSessionCookie } = await import("@/server/admin/admin-accounts");
  for (const host of ["localhost:3002", "user@board.example", "[evil]"]) {
    request.host = host;
    expect(await readOfficerSessionCookie()).toBeUndefined();
  }
});
