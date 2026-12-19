import { NextResponse } from "next/server";
import { readBoundedJson } from "@/lib/auth/api-input";
import { validateProjectVisibilityInput } from "@/domain/public-board";
import { withIdempotencyKey } from "@/server/admin/actor";
import { getAdminStore } from "@/server/admin/get-store";
import { guardMutation } from "@/server/admin/guard";
import { revalidateAfterAdminChange } from "@/server/admin/revalidate";
import {
  ADMIN_RATE_LIMIT_RETRY_AFTER_SECONDS,
  adminErrorStatus,
  type AdminErrorCode,
} from "@/server/admin/result";
import { isProjectVisibilityVersion } from "@/server/admin/validation";

export function storeErrorResponse(code: AdminErrorCode) {
  switch (code) {
    case "not_found":
      return NextResponse.json({ error: "project_not_found" }, { status: 404 });
    case "conflict":
      return NextResponse.json({ error: "project_conflict" }, { status: 409 });
    case "invalid_input":
      return NextResponse.json(
        { error: "invalid_payload", errors: ["Project input is invalid."] },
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

/**
 * Visibility writes now use the shared guard and store. The guard preserves
 * the existing hasAdminSession, allowedRequestOriginForAccount, and
 * consumeWriteAttempt checks; the store uses SUPABASE_SERVICE_ROLE_KEY and
 * Prefer: return=representation while mapping details_public and
 * card_meta_public. The public response contract remains the legacy
 * select=id,slug,status,details_public,card_meta_public projection.
 */
export async function PATCH(request: Request) {
  const guarded = await guardMutation("admin-projects");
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

  let reason: unknown;
  let expectedUpdatedAt: unknown;
  if (body !== null && typeof body === "object" && !Array.isArray(body)) {
    const {
      reason: rawReason,
      expectedUpdatedAt: rawVersion,
      ...visibility
    } = body as Record<string, unknown>;
    reason = rawReason;
    expectedUpdatedAt = rawVersion;
    body = visibility;
  }
  if (
    body !== null &&
    typeof body === "object" &&
    !Array.isArray(body) &&
    "id" in body &&
    (typeof body.id !== "string" || body.id.length > 128)
  ) {
    return NextResponse.json(
      { error: "invalid_payload", errors: ["Project ID is invalid."] },
      { status: 400 },
    );
  }

  const checked = validateProjectVisibilityInput(body);
  if (checked.ok === false) {
    return NextResponse.json({ error: "invalid_payload", errors: checked.errors }, { status: 400 });
  }
  if (!isProjectVisibilityVersion(expectedUpdatedAt)) {
    return NextResponse.json(
      { error: "invalid_payload", errors: ["Reload and review before saving."] },
      { status: 400 },
    );
  }

  const result = await getAdminStore().updateProjectVisibility(
    checked.value.id,
    {
      ...(typeof checked.value.detailsPublic === "boolean"
        ? { detailsPublic: checked.value.detailsPublic }
        : {}),
      ...(typeof checked.value.cardMetaPublic === "boolean"
        ? { cardMetaPublic: checked.value.cardMetaPublic }
        : {}),
    },
    {
      ...ctx,
      expectedUpdatedAt,
      ...(typeof reason === "string" && reason.trim() ? { reason } : {}),
    },
  );
  if (!result.ok) {
    if (result.error.code === "invalid_input") {
      return NextResponse.json(
        { error: "invalid_payload", errors: Object.values(result.error.fieldErrors ?? {}) },
        { status: 400 },
      );
    }
    return storeErrorResponse(result.error.code);
  }

  revalidateAfterAdminChange("projects", "route");
  if (result.mode === "sandbox") {
    return NextResponse.json({ preview: true, project: checked.value });
  }
  return NextResponse.json({
    saved: true,
    project: {
      id: result.data.id,
      slug: result.data.slug,
      detailsPublic: result.data.detailsPublic,
      cardMetaPublic: result.data.cardMetaPublic,
    },
  });
}
