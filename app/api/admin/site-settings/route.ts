import { NextResponse } from "next/server";
import { hasAdminSession } from "@/lib/auth/require-admin";
import { readBoundedJson } from "@/lib/auth/api-input";
import { validateSiteSettings, type SiteSettings } from "@/domain/site-settings";
import { getSiteSettings } from "@/domain/supabase-board-repository";
import { withIdempotencyKey } from "@/server/admin/actor";
import { getDataMode } from "@/server/admin/data-mode";
import { getAdminStore } from "@/server/admin/get-store";
import { guardMutation } from "@/server/admin/guard";
import { revalidateAfterAdminChange } from "@/server/admin/revalidate";
import {
  ADMIN_RATE_LIMIT_RETRY_AFTER_SECONDS,
  adminErrorStatus,
  type AdminErrorCode,
  type AdminResult,
} from "@/server/admin/result";

export function storeErrorResponse(code: AdminErrorCode) {
  switch (code) {
    case "not_found":
      return NextResponse.json({ error: "settings_not_found" }, { status: 404 });
    case "conflict":
      return NextResponse.json({ error: "settings_conflict" }, { status: 409 });
    case "invalid_input":
      return NextResponse.json(
        { error: "invalid_payload", errors: ["Settings input is invalid."] },
        { status: 400 },
      );
    case "upstream_error":
      return NextResponse.json({ error: "upstream_error" }, { status: 503 });
    case "unauthorized":
    case "forbidden":
    case "forbidden_origin":
    case "rate_limited": {
      const status = adminErrorStatus(code);
      return NextResponse.json(
        { error: code },
        {
          status,
          ...(status === 429
            ? { headers: { "Retry-After": String(ADMIN_RATE_LIMIT_RETRY_AFTER_SECONDS) } }
            : {}),
        },
      );
    }
    default: {
      const _exhaustive: never = code;
      void _exhaustive;
      return NextResponse.json({ error: "upstream_error" }, { status: 503 });
    }
  }
}

export type { SiteSettings };

async function loadCurrentSettings(): Promise<SiteSettings> {
  return getSiteSettings();
}

export async function GET() {
  if (!(await hasAdminSession())) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const settings = await loadCurrentSettings();
  return NextResponse.json({ settings });
}

export async function PUT(request: Request) {
  const guarded = await guardMutation("site-settings");
  if (!guarded.ok) {
    const status = adminErrorStatus(guarded.error.code);
    return NextResponse.json(
      { error: guarded.error.code },
      {
        status,
        ...(status === 429
          ? { headers: { "Retry-After": String(ADMIN_RATE_LIMIT_RETRY_AFTER_SECONDS) } }
          : {}),
      },
    );
  }
  if (getDataMode() === "unavailable") return storeErrorResponse("upstream_error");
  const ctx = withIdempotencyKey(guarded.data, request.headers.get("idempotency-key"));

  let body: unknown;
  try {
    body = await readBoundedJson(request);
  } catch {
    return NextResponse.json(
      { error: "invalid_payload", errors: ["Body must be valid JSON."] },
      { status: 400 },
    );
  }

  const checked = validateSiteSettings(body);
  if (!checked.ok || !checked.value) {
    return NextResponse.json({ error: "invalid_payload", errors: checked.errors }, { status: 400 });
  }

  const store = getAdminStore();
  let result: AdminResult<SiteSettings>;
  try {
    result = await store.saveSiteSettings(checked.value, ctx);
  } catch (error) {
    revalidateAfterAdminChange("settings", "route");
    throw error;
  }
  if (!result.ok) {
    if (result.error.mutationApplied || result.error.code === "upstream_error") {
      revalidateAfterAdminChange("settings", "route");
    }
    if (result.error.code === "invalid_input") {
      return NextResponse.json(
        { error: "invalid_payload", errors: Object.values(result.error.fieldErrors ?? {}) },
        { status: 400 },
      );
    }
    return storeErrorResponse(result.error.code);
  }

  revalidateAfterAdminChange("settings", "route");
  if (result.mode === "sandbox") {
    return NextResponse.json({ preview: true, settings: result.data });
  }
  return NextResponse.json({ saved: true, settings: result.data });
}
