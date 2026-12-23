import "server-only";
import { readBoundedJson } from "../../lib/auth/api-input";
import { MAX_ROSTER_BATCH_ROWS } from "../../domain/roster-file-parser";
import { ClearanceAccessError } from "./access";
import {
  exactOperatorFields,
  isOperatorDigest,
  isOperatorObject,
  isOperatorUuid,
  operatorResponseHeaders,
  operatorSessionKey,
  type OperatorRosterService,
  type OperatorScope,
  type OperatorSession,
} from "./operator-http";
import { RosterPreviewError, type RosterPreviewInput } from "./roster-preview";
import type { Attestation } from "./roster-import-plan";

const MAX_ROSTER_JSON_BYTES = 4 * 1024 * 1024; // Below Vercel's 4.5 MB request cap.

type RosterState = {
  roster: {
    revision: number;
    identities: { studentId: string; name: string }[];
    memberships: { termId: string; studentId: string }[];
  };
  pendingHandles: string[];
};

export type RosterSettingsBootstrap = OperatorScope &
  RosterState & {
    sessionKey: string;
  };

const isTrimmedText = (v: unknown, limit: number): v is string =>
  typeof v === "string" &&
  v.length > 0 &&
  v.length <= limit &&
  v.trim() === v &&
  !/[\p{Cc}\p{Cf}]/u.test(v);

/** Real request boundary, with dependencies bound by roster-settings-runtime. No browser authority/role accepted. */
export async function rosterSettingsHttpResponse(
  request: Request,
  scope: OperatorScope,
  deps: {
    guard(request: Request, mutation?: boolean): Promise<void>;
    readSession(): Promise<OperatorSession | null>;
    recordActivity?(session: OperatorSession): Promise<void>;
    open(
      session: OperatorSession,
      profileCapable: boolean,
    ): Promise<{
      readRosterState(): Promise<RosterState>;
      roster: OperatorRosterService & {
        abandon?(handle: string, digest: string): Promise<unknown>;
      };
    }>;
  },
): Promise<Response> {
  const fail = (status: number) =>
    Response.json(
      {
        error:
          "Roster request could not be confirmed. Reload or check the original operation before making another change.",
      },
      { status, headers: operatorResponseHeaders },
    );
  if (request.method !== "POST") return fail(405);
  try {
    await deps.guard(request);
    const before = await deps.readSession();
    if (!before) throw new ClearanceAccessError(401);
    const sessionKey = operatorSessionKey(before, scope);
    if (
      request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json"
    )
      return fail(415);
    let value: unknown;
    try {
      value = await readBoundedJson(request, MAX_ROSTER_JSON_BYTES);
    } catch {
      return fail(400);
    }
    if (!isOperatorObject(value) || typeof value.action !== "string") return fail(400);
    const fields: Record<string, string[]> = {
      bootstrap: ["action"],
      reload: ["action", "sessionKey"],
      preview_roster: ["action", "sessionKey", "input"],
      stage_roster: ["action", "sessionKey", "handle", "input", "attestations"],
      inspect_roster: ["action", "sessionKey", "handle"],
      abandon_roster: ["action", "sessionKey", "handle", "digest"],
      confirm_roster: [
        "action",
        "sessionKey",
        "handle",
        "digest",
        "reviewedExactIds",
        "confirmedImport",
      ],
    };
    if (!Object.hasOwn(fields, value.action) || !exactOperatorFields(value, fields[value.action]))
      return fail(400);
    if (value.action !== "bootstrap" && value.sessionKey !== sessionKey) return fail(401);
    const mutations = new Set(["stage_roster", "confirm_roster", "abandon_roster"]);
    if (mutations.has(value.action)) await deps.guard(request, true);
    // Validate before loading private context. Unknown input never widens fixed scope.
    if (
      ["preview_roster", "stage_roster"].includes(value.action) &&
      (!isOperatorObject(value.input) ||
        value.input.termId !== scope.termId ||
        !Array.isArray(value.input.rows) ||
        value.input.rows.length > MAX_ROSTER_BATCH_ROWS ||
        !Array.isArray(value.input.resolutions) ||
        value.input.resolutions.length > MAX_ROSTER_BATCH_ROWS)
    )
      return fail(400);
    if (
      ["stage_roster", "inspect_roster", "confirm_roster", "abandon_roster"].includes(
        value.action,
      ) &&
      !isOperatorUuid(value.handle)
    )
      return fail(400);
    if (
      value.action === "stage_roster" &&
      ((value.input as { rows: unknown[] }).rows.length === 0 ||
        !Array.isArray(value.attestations) ||
        value.attestations.length > MAX_ROSTER_BATCH_ROWS ||
        value.attestations.some(
          (a) =>
            !isOperatorObject(a) ||
            !exactOperatorFields(a, ["row", "studentId", "evidenceReference"]) ||
            !Number.isSafeInteger(a.row) ||
            (a.row as number) < 1 ||
            !isTrimmedText(a.studentId, 64) ||
            !isTrimmedText(a.evidenceReference, 200),
        ))
    )
      return fail(400);
    if (
      value.action === "confirm_roster" &&
      (!isOperatorDigest(value.digest) ||
        value.reviewedExactIds !== true ||
        value.confirmedImport !== true)
    )
      return fail(400);
    const capable = request.headers.get("x-roster-profiles") === "1";
    if (value.action === "abandon_roster" && (!capable || !isOperatorDigest(value.digest)))
      return fail(400);
    const services = await deps.open(before, capable);
    let result: unknown;
    switch (value.action) {
      case "bootstrap":
      case "reload": {
        const state = await services.readRosterState();
        result = {
          ...scope,
          roster: state.roster,
          pendingHandles: state.pendingHandles,
        };
        break;
      }
      case "preview_roster":
        result = await services.roster.preview(value.input as RosterPreviewInput);
        break;
      case "stage_roster":
        result = await services.roster.stage(
          value.handle as string,
          value.input as RosterPreviewInput,
          value.attestations as Attestation[],
        );
        break;
      case "inspect_roster":
        result = await services.roster.inspect(value.handle as string);
        break;
      case "abandon_roster":
        if (!services.roster.abandon) return fail(400);
        result = await services.roster.abandon(value.handle as string, value.digest as string);
        break;
      case "confirm_roster":
        result = await services.roster.confirm(value.handle as string, value.digest as string, {
          reviewedExactIds: true,
          confirmedImport: true,
        });
        break;
    }
    const after = await deps.readSession();
    if (!after || operatorSessionKey(after, scope) !== sessionKey)
      throw new ClearanceAccessError(401);
    await deps.recordActivity?.(after);
    return Response.json({ sessionKey, result }, { headers: operatorResponseHeaders });
  } catch (error) {
    if (error instanceof RosterPreviewError) {
      const status = error.status === 409 ? 409 : 400;
      return Response.json(
        {
          error:
            status === 409
              ? "Roster source or directory changed. Preview again before staging."
              : "Roster request failed validation. Review the student rows, corrections, and reasons.",
        },
        { status, headers: operatorResponseHeaders },
      );
    }
    return fail(error instanceof ClearanceAccessError ? error.status : 503);
  }
}
