import { describe, expect, it } from "vitest";
import { trustedSelfOrigin } from "@/server/public/event-route-availability";

const env = (values: Record<string, string | undefined>) => values as unknown as NodeJS.ProcessEnv;

describe("trustedSelfOrigin", () => {
  it("permits the explicitly configured loopback sandbox in a local production build", () => {
    expect(
      trustedSelfOrigin(
        env({
          NEXT_PUBLIC_SITE_URL: "http://localhost:3025",
          LOCAL_ADMIN_ORIGIN: "http://localhost:3025",
        }),
      ),
    ).toBe("http://localhost:3025");
    for (const overrides of [
      { LOCAL_ADMIN_ORIGIN: "" },
      { LOCAL_ADMIN_ORIGIN: "http://localhost:3002" },
      { VERCEL_ENV: "production" },
      { VERCEL_ENV: "preview" },
      { VERCEL_URL: "deployment.vercel.app" },
      { NEXT_PUBLIC_SITE_URL: "http://localhost.evil.example:3025" },
      { NEXT_PUBLIC_SITE_URL: "http://user:password@localhost:3025" },
    ]) {
      expect(
        trustedSelfOrigin(
          env({
            NEXT_PUBLIC_SITE_URL: "http://localhost:3025",
            LOCAL_ADMIN_ORIGIN: "http://localhost:3025",
            ...overrides,
          }),
        ),
      ).toBeNull();
    }
  });
  it("uses the preview deployment itself so previews never ask older production code", () => {
    expect(
      trustedSelfOrigin(
        env({
          VERCEL_ENV: "preview",
          VERCEL_URL: "fte-abc123-team.vercel.app",
          NEXT_PUBLIC_SITE_URL: "https://fte-ssc.vercel.app",
        }),
      ),
    ).toBe("https://fte-abc123-team.vercel.app");
  });

  it("keeps the configured site origin in production", () => {
    expect(
      trustedSelfOrigin(
        env({
          VERCEL_ENV: "production",
          VERCEL_URL: "fte-abc123-team.vercel.app",
          NEXT_PUBLIC_SITE_URL: "https://fte-ssc.vercel.app/",
        }),
      ),
    ).toBe("https://fte-ssc.vercel.app");
  });

  it("rejects a malformed preview host and falls back to the configured origin", () => {
    expect(
      trustedSelfOrigin(
        env({
          VERCEL_ENV: "preview",
          VERCEL_URL: "evil.example/@x",
          NEXT_PUBLIC_SITE_URL: "https://fte-ssc.vercel.app",
        }),
      ),
    ).toBe("https://fte-ssc.vercel.app");
  });

  it("refuses non-https, credentialed or missing configured origins", () => {
    expect(
      trustedSelfOrigin(env({ NEXT_PUBLIC_SITE_URL: "http://fte-ssc.vercel.app" })),
    ).toBeNull();
    expect(
      trustedSelfOrigin(env({ NEXT_PUBLIC_SITE_URL: "https://u:p@fte-ssc.vercel.app" })),
    ).toBeNull();
    expect(trustedSelfOrigin(env({}))).toBeNull();
  });
});
