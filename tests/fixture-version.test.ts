import { describe, expect, it } from "vitest";
import {
  assertFixtureVersion,
  createTransparencyRepository,
  EXPECTED_FIXTURE_VERSION,
} from "@/domain/repository";
import { FIXTURE_VERSION } from "@/domain/fixture";

describe("fixture version gate", () => {
  it("accepts the current fixture version", () => {
    expect(EXPECTED_FIXTURE_VERSION).toBe(FIXTURE_VERSION);
    expect(() => assertFixtureVersion(FIXTURE_VERSION)).not.toThrow();
  });

  it("throws on version mismatch", () => {
    expect(() => assertFixtureVersion("0.0.0-mismatch")).toThrow(/fixture version mismatch/i);
  });

  it("guards repository creation", () => {
    expect(() => createTransparencyRepository()).not.toThrow();
  });
});
