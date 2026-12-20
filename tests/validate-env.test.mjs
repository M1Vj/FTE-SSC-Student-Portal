import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../scripts/validate-env.mjs", import.meta.url));
const required = {
  NEXT_PUBLIC_SITE_URL: "https://site.fixture.invalid",
  LOCAL_ADMIN_USERNAME: "fixture-user",
  LOCAL_ADMIN_PASSWORD_HASH: "fixture-hash",
  LOCAL_ADMIN_SESSION_SECRET: "fixture-session",
  LOCAL_ADMIN_ORIGIN: "https://site.fixture.invalid",
  CRON_SECRET: "fixture-cron",
};
const valid = {
  NEXT_PUBLIC_SUPABASE_URL: "https://database.fixture.invalid",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "fixture-anon",
  SUPABASE_SERVICE_ROLE_KEY: "fixture-service",
};

function validate(supabase, { strict = true } = {}) {
  const result = spawnSync(process.execPath, [script, ...(strict ? ["--strict"] : [])], {
    env: { ...required, ...supabase },
    encoding: "utf8",
    timeout: 5_000,
  });
  assert.equal(result.error, undefined);
  assert.equal(result.signal, null);
  return result;
}

for (const [name, label] of [
  ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL|SUPABASE_URL"],
  ["NEXT_PUBLIC_SUPABASE_ANON_KEY", "NEXT_PUBLIC_SUPABASE_ANON_KEY|SUPABASE_ANON_KEY"],
  ["SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SERVICE_ROLE_KEY"],
]) {
  test(`strict validation rejects whitespace-only ${name}`, () => {
    const result = validate({ ...valid, [name]: " \t\r\n" });
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.equal(result.stderr, `missing: supabase not configured: ${label}\n`);
  });
}

test("blank public aliases do not hide configured fallback aliases", () => {
  const result = validate({
    NEXT_PUBLIC_SUPABASE_URL: " \t ",
    SUPABASE_URL: " https://database.fixture.invalid ",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: " \t ",
    SUPABASE_ANON_KEY: " fixture-anon ",
    SUPABASE_SERVICE_ROLE_KEY: " fixture-service ",
  });
  assert.equal(result.status, 0);
  assert.equal(result.stdout, "env ok\n");
  assert.equal(result.stderr, "");
});

test("default validation warns about a blank slot without printing values or failing", () => {
  const result = validate({ ...valid, SUPABASE_SERVICE_ROLE_KEY: " \t " }, { strict: false });
  assert.equal(result.status, 0);
  assert.equal(result.stdout, "env ok\n");
  assert.equal(result.stderr, "warn: supabase not configured: SUPABASE_SERVICE_ROLE_KEY\n");
});
