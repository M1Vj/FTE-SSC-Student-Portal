import { execFileSync } from "node:child_process";
import { expect, it } from "vitest";

it("Given concurrent excuse submission and session removal, exactly one wins and no excuse is orphaned", () => {
  const output = execFileSync(process.execPath, ["tests/fixtures/event-excuse-session-race.mjs"], {
    encoding: "utf8",
    timeout: 20_000,
  });
  expect(JSON.parse(output)).toEqual({ schedules: 256, winners: ["edit", "submit"] });
}, 25_000);
