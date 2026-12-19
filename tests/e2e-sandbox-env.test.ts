import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { expect, it } from "vitest";
import { createSandboxEnvironment } from "../scripts/e2e-sandbox-env.mjs";
import { readAdminAccounts, verifyAccountCredentials } from "../src/lib/auth/local-auth";

const testInputs = {
  LOCAL_AUTH_TEST_USERNAME: "e2e-admin",
  LOCAL_AUTH_TEST_PASSWORD: "disposable-test-password",
  LOCAL_AUTH_TEST_EMAIL: "e2e-admin@example.invalid",
  LOCAL_AUTH_E2E_LOGIN_LIMIT: "6",
};

it("creates usable disposable credentials and removes inherited live configuration", async () => {
  const env = createSandboxEnvironment({
    ...testInputs,
    SUPABASE_URL: "https://unwanted.example.invalid",
    SUPABASE_SERVICE_ROLE_KEY: "unused-test-marker",
    LOCAL_ADMIN_UNIVERSAL_USERNAME: "unwanted-admin",
    LOCAL_ADMIN_UNIVERSAL_EMAIL: "unwanted@example.invalid",
    LOCAL_ADMIN_UNIVERSAL_PASSWORD_HASH: "unwanted-hash",
    LOCAL_ADMIN_TRUST_PROXY: "true",
    LOCAL_ADMIN_TRUSTED_PROXY_HOPS: "3",
    NODE_ENV: "production",
    NEXT_PUBLIC_SITE_URL: "https://unwanted.example.invalid",
  });
  expect(env.SUPABASE_URL).toBe("");
  expect(env.SUPABASE_SERVICE_ROLE_KEY).toBe("");
  expect(env.LOCAL_ADMIN_UNIVERSAL_USERNAME).toBe("");
  expect(env.LOCAL_ADMIN_UNIVERSAL_EMAIL).toBe("");
  expect(env.LOCAL_ADMIN_UNIVERSAL_PASSWORD_HASH).toBe("");
  expect(env.LOCAL_ADMIN_TRUST_PROXY).toBe("false");
  expect(env.LOCAL_ADMIN_TRUSTED_PROXY_HOPS).toBe("");
  expect(env.LOCAL_AUTH_E2E_LOGIN_LIMIT).toBe("200");
  expect(env.NODE_ENV).toBe("development");
  expect(env.FTE_DATA_MODE).toBe("sandbox");
  expect(env.NODE_OPTIONS).toBe("--max-old-space-size=3072");
  expect(env.NEXT_PUBLIC_SITE_URL).toBe("http://localhost:3002");
  const fresh = createSandboxEnvironment(testInputs);
  expect(fresh.LOCAL_ADMIN_SESSION_SECRET).not.toBe(env.LOCAL_ADMIN_SESSION_SECRET);
  expect(fresh.LOCAL_ADMIN_PASSWORD_HASH).not.toBe(env.LOCAL_ADMIN_PASSWORD_HASH);
  const accounts = readAdminAccounts(env);
  expect(accounts).toHaveLength(1);
  expect(
    await verifyAccountCredentials(
      testInputs.LOCAL_AUTH_TEST_USERNAME,
      testInputs.LOCAL_AUTH_TEST_PASSWORD,
      accounts,
    ),
  ).not.toBeNull();
});

it.each(["512", "640", "1024", "3072"])(
  "uses only the chosen sandbox heap cap of %s MiB",
  (heap) => {
    const input = {
      ...testInputs,
      FTE_E2E_HEAP_MIB: heap,
      NODE_OPTIONS: "--require never-load-this-test-marker.cjs",
    };
    const env = createSandboxEnvironment(input);
    expect(env.NODE_OPTIONS).toBe(`--max-old-space-size=${heap}`);
    expect(env.FTE_DATA_MODE).toBe("sandbox");
    expect(input.NODE_OPTIONS).toBe("--require never-load-this-test-marker.cjs");
  },
);

it.each(["", "511", "3073", "0640", "640.5", "6.4e2", "640 ", "640\n", "640 --require marker"])(
  "rejects an invalid sandbox heap cap",
  (heap) => {
    expect(() => createSandboxEnvironment({ ...testInputs, FTE_E2E_HEAP_MIB: heap })).toThrow(
      "FTE_E2E_HEAP_MIB must be a whole number from 512 to 3072.",
    );
  },
);

it("preserves the hash and refuses local env-file values during Next startup", () => {
  const directory = mkdtempSync(join(tmpdir(), "fte-e2e-env-test-"));
  const require = createRequire(import.meta.url);
  const nextRequire = createRequire(require.resolve("next/package.json"));
  try {
    writeFileSync(
      join(directory, ".env.development.local"),
      "LOCAL_ADMIN_PASSWORD_HASH=scrypt$discarded$discarded\nUNEXPECTED_FILE_MARKER=must-not-load\n",
    );
    const env = createSandboxEnvironment(testInputs);
    const code = `const before = process.env.LOCAL_ADMIN_PASSWORD_HASH;
      const { loadEnvConfig } = require(${JSON.stringify(nextRequire.resolve("@next/env"))});
      loadEnvConfig(${JSON.stringify(directory)}, true, {info(){},error(){}});
      process.stdout.write(JSON.stringify({hashPreserved: before === process.env.LOCAL_ADMIN_PASSWORD_HASH,
        fileIgnored: process.env.UNEXPECTED_FILE_MARKER === undefined}));`;
    const result = spawnSync(process.execPath, ["-e", code], { env, encoding: "utf8" });
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({ hashPreserved: true, fileIgnored: true });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

it("removes every inherited clearance runtime setting without mutating the parent", () => {
  const inherited = {
    ...testInputs,
    CLEARANCE_SETUP_ENABLED: "true",
    CLEARANCE_SETUP_SCOPE:
      '{"termId":"synthetic","templateId":"synthetic","termLabel":"Synthetic"}',
    CLEARANCE_RELEASE_ENABLED: "true",
    CLEARANCE_RELEASE_SCOPE: "synthetic-release-scope",
    CLEARANCE_OPERATOR_DATABASE_URL: "synthetic-operator-connection-marker",
    CLEARANCE_OFFICER_DATABASE_URL: "synthetic-officer-connection-marker",
    CLEARANCE_DATABASE_CA: "synthetic-ca-marker",
    CLEARANCE_FUTURE_OPTION: "synthetic-future-marker",
  };
  const snapshot = { ...inherited };
  const env = createSandboxEnvironment(inherited);
  for (const key of Object.keys(inherited).filter((key) => key.startsWith("CLEARANCE_"))) {
    expect(env[key]).toBe("");
  }
  expect(inherited).toEqual(snapshot);
});
