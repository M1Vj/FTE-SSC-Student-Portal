import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("keeps payment environment isolation out of the shared test configuration", () => {
  expect(readFileSync("vitest.config.ts", "utf8")).not.toContain("envDir");
  expect(existsSync("vitest.payments.config.ts")).toBe(false);
});
