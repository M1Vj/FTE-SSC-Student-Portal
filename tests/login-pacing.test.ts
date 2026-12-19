import { describe, expect, it } from "vitest";
import { loginPacingIntervalFromHealth } from "../tests/e2e/helpers/login-pacing.mjs";

describe("e2e login pacing", () => {
  it("uses one second when sandbox health reports the e2e login limit", () => {
    expect(loginPacingIntervalFromHealth({ e2eLoginLimit: 200 })).toBe(1_000);
  });

  it.each([undefined, null, {}, { e2eLoginLimit: 5 }, { e2eLoginLimit: 1001 }])(
    "keeps the normal delay when health does not report a safe e2e limit",
    (health) => {
      expect(loginPacingIntervalFromHealth(health)).toBe(13_000);
    },
  );
});
