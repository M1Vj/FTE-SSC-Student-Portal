import { execFileSync } from "node:child_process";
import { expect, it } from "vitest";

it("unit startup removes inherited service and login settings before module imports", () => {
  const guardedKeys = [
    "SUPABASE_SERVICE_ROLE_KEY",
    "NEXT_PUBLIC_SUPABASE_URL",
    "FUTURE_SUPABASE_SETTING",
    "LOCAL_ADMIN_SESSION_SECRET",
    "LOCAL_ADMIN_PASSWORD",
    "LOCAL_AUTH_TEST_PASSWORD",
  ];
  const setup = new URL("./unit-environment.mjs", import.meta.url);
  const script = `
    await import(${JSON.stringify(setup.href)});
    console.log(JSON.stringify({
      guardedKeysPresent: ${JSON.stringify(guardedKeys)}.filter(key => key in process.env),
      unrelatedPreserved: process.env.UNIT_ENV_SENTINEL === "keep"
    }));
  `;
  const output = execFileSync(process.execPath, ["--input-type=module", "-e", script], {
    env: {
      ...process.env,
      ...Object.fromEntries(guardedKeys.map((key) => [key, "unit-only-sentinel"])),
      UNIT_ENV_SENTINEL: "keep",
    },
    encoding: "utf8",
  });
  expect(JSON.parse(output)).toEqual({ guardedKeysPresent: [], unrelatedPreserved: true });
});
