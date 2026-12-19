import { NextResponse } from "next/server";
import { FIXTURE_VERSION } from "@/domain/fixture";
import { getSiteSettingsWithSource } from "@/domain/supabase-board-repository";
import {
  getSupabaseEnv,
  getPublicDataMode,
  hasAnySupabaseConfiguration,
  isSupabaseConfigured,
} from "@/lib/supabase/env";
import { getLoginAttemptLimit } from "@/lib/auth/local-auth";
import { getWriteCapability } from "@/server/admin/get-store";

/**
 * Liveness + dependency signal for deploy probes (e.g. `GET /api/health`).
 * Public by design: reports only presence booleans and the settings source
 * flag — never env values, hashes, or row contents. Never throws; a failing
 * settings read degrades to the fixture source instead of a 500.
 *
 * `adminMode`/`adminWriteReason` mirror the admin write capability so probes
 * can detect a sandbox gap (e.g. missing service-role key) that the
 * `supabaseConfigured` boolean alone cannot surface.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  const [supabaseConfigured, { source }] = await Promise.all([
    Promise.resolve(isSupabaseConfigured()),
    getSiteSettingsWithSource().catch(() => ({ source: "fixture" as const })),
  ]);
  const writeCapability = getWriteCapability();
  const publicDataMode = getPublicDataMode();
  let supabaseLocal = false;
  try {
    const host = new URL(getSupabaseEnv()?.url ?? "").hostname;
    supabaseLocal = host === "127.0.0.1" || host === "localhost";
  } catch {
    /* Missing configuration is never admitted by the live test gate. */
  }
  const loginLimit = getLoginAttemptLimit();
  // Both signals describe the same eligible development fixture. Keep eligibility
  // explicit rather than inferring clearance isolation from another output field.
  // A limit below the supported default (5) is not an eligible browser fixture.
  const e2eFixtureEligible =
    process.env.NODE_ENV !== "production" &&
    writeCapability.mode === "sandbox" &&
    writeCapability.reason === "no_supabase" &&
    !hasAnySupabaseConfiguration() &&
    loginLimit >= 5;
  const e2eLoginLimit = e2eFixtureEligible ? loginLimit : undefined;
  // A presence-only signal: never publish names, connection strings, scopes or CA values.
  // Even disabled-looking nonempty settings are rejected by the default browser fixture.
  const e2eClearanceIsolated = !e2eFixtureEligible
    ? undefined
    : !Object.entries(process.env).some(
        ([key, value]) => key.startsWith("CLEARANCE_") && value !== undefined && value !== "",
      );
  return NextResponse.json(
    {
      ok: publicDataMode !== "unavailable",
      publicDataMode,
      service: "fte-ssc-board",
      fixtureVersion: FIXTURE_VERSION,
      supabaseConfigured,
      supabaseLocal,
      adminMode: writeCapability.mode,
      adminWriteReason: writeCapability.reason,
      ...(e2eLoginLimit === undefined ? {} : { e2eLoginLimit }),
      ...(e2eClearanceIsolated === undefined ? {} : { e2eClearanceIsolated }),
      settingsSource: source,
      time: new Date().toISOString(),
    },
    {
      status: publicDataMode === "unavailable" ? 503 : 200,
      headers: { "Cache-Control": "no-store" },
    },
  );
}
