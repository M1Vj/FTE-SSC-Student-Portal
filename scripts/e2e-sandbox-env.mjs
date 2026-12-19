import { randomBytes, scryptSync } from "node:crypto";

export function createSandboxEnvironment(parentEnv = process.env) {
  const username = parentEnv.LOCAL_AUTH_TEST_USERNAME;
  const password = parentEnv.LOCAL_AUTH_TEST_PASSWORD;
  if (!username || !password) throw new Error("Launch this sandbox through Playwright.");
  const configuredHeap = parentEnv.FTE_E2E_HEAP_MIB ?? "3072";
  const heapMiB = Number(configuredHeap);
  if (
    !Number.isInteger(heapMiB) ||
    String(heapMiB) !== configuredHeap ||
    heapMiB < 512 ||
    heapMiB > 3072
  ) {
    throw new Error("FTE_E2E_HEAP_MIB must be a whole number from 512 to 3072.");
  }
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64).toString("hex");
  const env = { ...parentEnv };
  for (const key of Object.keys(env)) {
    if (
      key.includes("SUPABASE") ||
      key.startsWith("LOCAL_ADMIN_") ||
      key.startsWith("SMTP_") ||
      key.startsWith("CLEARANCE_") ||
      key === "SETTINGS_ENCRYPTION_KEY"
    )
      env[key] = "";
  }
  Object.assign(env, {
    // Next's loader expands existing $-delimited hashes when a local env file
    // defines the same key. This test-only environment is already complete.
    // The startup regression test pins this internal loader contract to the
    // installed Next version; the browser health gate separately checks it.
    __NEXT_PROCESSED_ENV: "true",
    NODE_ENV: "development",
    FTE_DATA_MODE: "sandbox",
    // Synthetic sandbox-only encryption key; fake transport never opens SMTP.
    SETTINGS_ENCRYPTION_KEY: "11".repeat(32),
    NODE_OPTIONS: `--max-old-space-size=${heapMiB}`,
    NEXT_DIST_DIR: ".next/e2e",
    NEXT_PUBLIC_SITE_URL: "http://localhost:3002",
    NEXT_PUBLIC_SUPABASE_URL: "",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "",
    SUPABASE_URL: "",
    SUPABASE_ANON_KEY: "",
    SUPABASE_SERVICE_ROLE_KEY: "",
    LOCAL_ADMIN_USERNAME: username,
    LOCAL_ADMIN_EMAIL: parentEnv.LOCAL_AUTH_TEST_EMAIL ?? "",
    LOCAL_ADMIN_PASSWORD: "",
    LOCAL_ADMIN_PASSWORD_HASH: `scrypt$${salt.toString("hex")}$${hash}`,
    LOCAL_ADMIN_SESSION_SECRET: randomBytes(32).toString("hex"),
    LOCAL_ADMIN_ORIGIN: "http://localhost:3002",
    LOCAL_ADMIN_SESSION_EPOCH: "1",
    LOCAL_ADMIN_UNIVERSAL_USERNAME: "",
    LOCAL_ADMIN_UNIVERSAL_EMAIL: "",
    LOCAL_ADMIN_UNIVERSAL_PASSWORD_HASH: "",
    LOCAL_ADMIN_UNIVERSAL_SESSION_SECRET: "",
    LOCAL_ADMIN_TRUST_PROXY: "false",
    LOCAL_ADMIN_TRUSTED_PROXY_HOPS: "",
    LOCAL_AUTH_E2E_LOGIN_LIMIT: "200",
  });
  return env;
}
