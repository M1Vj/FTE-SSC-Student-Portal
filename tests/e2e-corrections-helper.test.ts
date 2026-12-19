import { describe, expect, it } from "vitest";
import { assertCorrectionsSandboxHealth } from "../tests/e2e/helpers/corrections.mjs";

const validHealth = {
  service: "fte-ssc-board",
  supabaseConfigured: false,
  adminMode: "sandbox",
  adminWriteReason: "no_supabase",
  settingsSource: "fixture",
  e2eLoginLimit: 200,
};

describe("corrections e2e helper boundary", () => {
  it("accepts the verified dev sandbox health payload", () => {
    expect(assertCorrectionsSandboxHealth(validHealth)).toEqual(validHealth);
  });

  it("accepts the verified dev sandbox default before the sandbox restart", () => {
    expect(assertCorrectionsSandboxHealth({ ...validHealth, e2eLoginLimit: 5 }).e2eLoginLimit).toBe(
      5,
    );
  });

  it("rejects a production-shaped sandbox response that omits the e2e signal", () => {
    const productionHealth = { ...validHealth } as Record<string, unknown>;
    delete productionHealth.e2eLoginLimit;

    expect(() => assertCorrectionsSandboxHealth(productionHealth)).toThrow();
  });

  it("rejects a forged sandbox mode when Supabase is configured", () => {
    const forgedHealth = { ...validHealth, supabaseConfigured: true };

    expect(() => assertCorrectionsSandboxHealth(forgedHealth)).toThrow();
  });
});
