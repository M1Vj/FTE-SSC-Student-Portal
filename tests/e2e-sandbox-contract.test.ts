import { afterEach, describe, expect, it, vi } from "vitest";
import { assertSandbox } from "./e2e/helpers/admin-login.mjs";

afterEach(() => vi.unstubAllGlobals());

describe("browser sandbox boundary", () => {
  it("rejects the live port before contacting it", async () => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    await expect(assertSandbox("http://localhost:3107")).rejects.toThrow("localhost:3002");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each([
    { service: "fte-ssc-board", supabaseConfigured: true, adminMode: "sandbox" },
    { service: "fte-ssc-board", supabaseConfigured: false, adminMode: "live" },
    { service: "other", supabaseConfigured: false, adminMode: "sandbox" },
    {
      service: "fte-ssc-board",
      supabaseConfigured: false,
      adminMode: "sandbox",
      adminWriteReason: "no_service_role",
      settingsSource: "fixture",
    },
    {
      service: "fte-ssc-board",
      supabaseConfigured: false,
      adminMode: "sandbox",
      adminWriteReason: "no_supabase",
      settingsSource: "supabase",
    },
    {},
  ])("refuses unsafe or incomplete health metadata", async (health) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(health)));
    await expect(assertSandbox()).rejects.toThrow("Supabase-free");
  });

  it("rejects a health redirect instead of following it", async () => {
    const fetcher = vi.fn().mockRejectedValue(new TypeError("redirect mode is error"));
    vi.stubGlobal("fetch", fetcher);
    await expect(assertSandbox()).rejects.toThrow("redirect mode is error");
    expect(fetcher).toHaveBeenCalledWith(
      "http://localhost:3002/api/health",
      expect.objectContaining({ redirect: "error" }),
    );
  });

  it("accepts only a healthy fixture-backed sandbox", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        Response.json({
          service: "fte-ssc-board",
          supabaseConfigured: false,
          adminMode: "sandbox",
          adminWriteReason: "no_supabase",
          settingsSource: "fixture",
          e2eClearanceIsolated: true,
        }),
      ),
    );
    await expect(assertSandbox()).resolves.toBeUndefined();
  });
});

it.each([false, undefined, null, "true", 1])(
  "rejects missing or invalid clearance isolation: %s",
  async (signal) => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        Response.json({
          service: "fte-ssc-board",
          supabaseConfigured: false,
          adminMode: "sandbox",
          adminWriteReason: "no_supabase",
          settingsSource: "fixture",
          e2eClearanceIsolated: signal,
        }),
      ),
    );
    await expect(assertSandbox()).rejects.toThrow("clearance isolation");
  },
);
