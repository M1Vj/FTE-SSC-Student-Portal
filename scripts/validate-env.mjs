// Checks required env var presence (names only, never values). Exit 0 when all
// required vars are set, 1 otherwise. Supabase vars are warnings by default;
// pass --strict to require them (post-migration CI).
// NEXT_PUBLIC_SITE_URL must also parse as an http(s) origin, so a typo fails
// here instead of silently degrading to the loopback fallback at runtime.
// Usage: node scripts/validate-env.mjs [--strict]

const REQUIRED = [
  "NEXT_PUBLIC_SITE_URL",
  "LOCAL_ADMIN_USERNAME",
  "LOCAL_ADMIN_PASSWORD_HASH",
  "LOCAL_ADMIN_SESSION_SECRET",
  "LOCAL_ADMIN_ORIGIN",
];

// Each Supabase slot is satisfied by either alias, mirroring
// src/lib/supabase/env.ts (SUPABASE_* or NEXT_PUBLIC_SUPABASE_*) and
// src/lib/supabase/service-role.ts (SUPABASE_SERVICE_ROLE_KEY). Names only:
// never prints values, only the var names.
const SUPABASE_SLOTS = [
  {
    label: "NEXT_PUBLIC_SUPABASE_URL|SUPABASE_URL",
    names: ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_URL"],
  },
  {
    label: "NEXT_PUBLIC_SUPABASE_ANON_KEY|SUPABASE_ANON_KEY",
    names: ["NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_ANON_KEY"],
  },
  { label: "SUPABASE_SERVICE_ROLE_KEY", names: ["SUPABASE_SERVICE_ROLE_KEY"] },
];

const strict = process.argv.includes("--strict");

const missing = REQUIRED.filter((name) => !process.env[name]);
if ((strict || process.env.VERCEL_ENV === "production") && !process.env.CRON_SECRET)
  missing.push("CRON_SECRET");

if (missing.length > 0) {
  for (const name of missing) console.error(`missing: ${name}`);
  process.exit(1);
}

// Origin-shape gate: mirrors src/lib/site-url.ts (new URL + http/https).
// Names only: never prints the value, only the var name and expected shape.
let siteUrlValid = false;
try {
  const parsed = new URL(process.env.NEXT_PUBLIC_SITE_URL);
  siteUrlValid = parsed.protocol === "http:" || parsed.protocol === "https:";
} catch {
  siteUrlValid = false;
}
if (!siteUrlValid) {
  console.error("invalid: NEXT_PUBLIC_SITE_URL (expected http(s) origin)");
  process.exit(1);
}

const missingSupabase = SUPABASE_SLOTS.filter(
  (slot) => !slot.names.some((name) => process.env[name]?.trim()),
).map((slot) => slot.label);
if (missingSupabase.length > 0) {
  const message = `supabase not configured: ${missingSupabase.join(", ")}`;
  if (strict) {
    console.error(`missing: ${message}`);
    process.exit(1);
  } else {
    console.warn(`warn: ${message}`);
  }
}

console.log("env ok");
