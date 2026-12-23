import {
  savedRows,
  reconcile,
  materialize,
} from "../src/components/admin/settings/roster/grid-state";
import { makeRow, mapChanges } from "../src/components/admin/settings/roster/draft";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { act } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => ({
  jar: new Map<string, string>(),
  host: "preview.example.test",
  primary: vi.fn(),
  officer: vi.fn(),
  pool: null as unknown,
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (mocks.jar.has(name) ? { value: mocks.jar.get(name) } : undefined),
  }),
  headers: async () => new Headers({ host: mocks.host }),
}));

vi.mock("../src/server/admin/primary-accounts", () => ({
  resolvePrimaryAccounts: mocks.primary,
}));

vi.mock("../src/server/admin/admin-accounts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/server/admin/admin-accounts")>()),
  resolveOfficerLogoutSession: mocks.officer,
}));

vi.mock("../src/server/clearance/postgres-pool", () => ({
  createClearancePostgresPool: () => mocks.pool,
}));

import {
  DELETE as rosterDelete,
  GET as rosterGet,
  HEAD as rosterHead,
  OPTIONS as rosterOptions,
  PATCH as rosterPatch,
  POST,
  PUT as rosterPut,
} from "../app/api/admin/settings/roster/route";
import StudentRosterPage from "../app/(admin)/admin/roster/page";
import { createAccountSession, SECURE_SESSION_COOKIE } from "../src/lib/auth/local-auth";
import { signOfficerSession } from "../src/lib/auth/officer-session";
import { ClearanceAccessError } from "../src/server/clearance/access";
import { createConfigurationWorkflow } from "../src/server/clearance/configuration-store";
import { createClearanceInitialization } from "../src/server/clearance/initialization";
import {
  createOperatorContextAccess,
  reviewOperatorConfiguration,
  WHOLE_TERM_ROSTER_GROUP,
} from "../src/server/clearance/operator-context";
import {
  isOperatorUuid,
  operatorHttpResponse,
  operatorSessionKey,
  type OperatorScope,
} from "../src/server/clearance/operator-http";
import { createOperatorClearanceRuntime } from "../src/server/clearance/operator-runtime";
import { withClearanceOperatorTransaction } from "../src/server/clearance/operator-transaction";
import { RosterPreviewError } from "../src/server/clearance/roster-preview";
import { rosterSettingsHttpResponse } from "../src/server/clearance/roster-settings-http";
import {
  createRosterSettingsRuntime,
  hasRosterOperatorAccess,
  rosterSettingsRuntime,
} from "../src/server/clearance/roster-settings-runtime";
import { createRosterSetup } from "../src/server/clearance/roster-setup";

const pgliteModule = process.env.CLEARANCE_PGLITE_MODULE;
const jsdomModule = process.env.CLEARANCE_JSDOM_MODULE;

const unitScope: OperatorScope = {
  termId: "term-2026-1",
  templateId: "template-2026-1",
  termLabel: "First Semester AY 2026-2027",
};

const unitSession = {
  subject: "primary:00000000-0000-4000-8000-000000000010",
  primaryEpoch: 1,
  sessionScope: "a".repeat(64),
};

const validHandle = "00000000-0000-4000-8000-000000000020";
const validDigest = "d".repeat(64);

function jsonRequest(
  body: unknown,
  {
    method = "POST",
    contentType = "application/json",
    rawBody,
  }: { method?: string; contentType?: string | null; rawBody?: string } = {},
) {
  const headers = new Headers();
  if (contentType !== null) headers.set("content-type", contentType);
  return new Request("https://synthetic.test/api/admin/settings/roster", {
    method,
    headers,
    ...(method === "GET" || method === "HEAD" ? {} : { body: rawBody ?? JSON.stringify(body) }),
  });
}

function expectPrivacyHeaders(response: Response) {
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(response.headers.get("referrer-policy")).toBe("no-referrer");
  expect(response.headers.get("x-robots-tag")).toBe("noindex, nofollow");
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  mocks.jar.clear();
  mocks.pool = null;
});

describe("rosterSettingsHttpResponse and route boundary checks", () => {
  function setupHttpDeps(
    overrides: {
      epoch?: () => number;
      readSession?: () => Promise<typeof unitSession | null>;
      guard?: (request: Request, mutation?: boolean) => Promise<void>;
      recordActivity?: (session: typeof unitSession) => Promise<void>;
    } = {},
  ) {
    const events: string[] = [];
    const rosterState = {
      roster: {
        revision: 2,
        identities: [{ studentId: "S-1", name: "Synthetic One" }],
        memberships: [{ termId: unitScope.termId, studentId: "S-1" }],
      },
      pendingHandles: [validHandle],
    };
    const services = {
      readRosterState: vi.fn(async () => {
        events.push("service:readRosterState");
        return rosterState;
      }),
      roster: {
        preview: vi.fn(async () => {
          events.push("service:preview");
          return { mode: "preview_only", candidateCount: 1, unresolvedCount: 0 };
        }),
        stage: vi.fn(async () => {
          events.push("service:stage");
          return { status: "review", handle: validHandle, digest: validDigest };
        }),
        inspect: vi.fn(async () => {
          events.push("service:inspect");
          return { status: "review", handle: validHandle, digest: validDigest };
        }),
        confirm: vi.fn(async () => {
          events.push("service:confirm");
          return { status: "applied", handle: validHandle };
        }),
      },
    };
    const guard = vi.fn(async (request: Request, mutation?: boolean) => {
      events.push(mutation ? "guard:mutation" : "guard:read");
      await overrides.guard?.(request, mutation);
    });
    const readSession = vi.fn(async () => {
      events.push("readSession");
      if (overrides.readSession) return overrides.readSession();
      return { ...unitSession, primaryEpoch: overrides.epoch?.() ?? 1 };
    });
    const recordActivity = vi.fn(async (session: typeof unitSession) => {
      events.push("recordActivity");
      await overrides.recordActivity?.(session);
    });
    const open = vi.fn(async () => {
      events.push("open");
      return services;
    });
    return {
      events,
      rosterState,
      services,
      guard,
      readSession,
      recordActivity,
      open,
      deps: { guard, readSession, recordActivity, open },
    };
  }

  it("fails closed with 503 and privacy headers when unconfigured on POST route", async () => {
    vi.stubEnv("CLEARANCE_SETUP_ENABLED", "");
    vi.stubEnv("CLEARANCE_SETUP_SCOPE", JSON.stringify(unitScope));
    vi.stubEnv("CLEARANCE_OPERATOR_DATABASE_URL", "postgres://synthetic:secret@db.invalid/app");

    expect(rosterSettingsRuntime()).toBeNull();

    const response = await POST(jsonRequest({ action: "bootstrap" }));
    expect(response.status).toBe(503);
    expectPrivacyHeaders(response);
    expect(await response.json()).toEqual({ error: "Student roster is unavailable." });

    vi.stubEnv("CLEARANCE_SETUP_ENABLED", "true");
    vi.stubEnv("CLEARANCE_OPERATOR_DATABASE_URL", "");
    const noDbResponse = await POST(jsonRequest({ action: "bootstrap" }));
    expect(noDbResponse.status).toBe(503);
    expectPrivacyHeaders(noDbResponse);
    expect(await noDbResponse.json()).toEqual({ error: "Student roster is unavailable." });
  });

  it("delegates POST to rosterSettingsRuntime() when configured and fails closed with 503 + privacy headers if runtime throws", async () => {
    const primaryId = "00000000-0000-4000-8000-000000000015";
    const actor = `primary:${primaryId}`;
    const origin = "https://preview.example.test";
    const account = {
      primaryId,
      username: "route-primary",
      sessionEpoch: "1",
      passwordHash: `scrypt$${"a".repeat(32)}$${"b".repeat(128)}`,
      secret: "c".repeat(64),
      origin,
      secure: true,
      universal: false,
    };
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("LOCAL_ADMIN_USERNAME", "");
    vi.stubEnv("LOCAL_ADMIN_ORIGIN", "");
    vi.stubEnv("CLEARANCE_SETUP_ENABLED", "true");
    vi.stubEnv("CLEARANCE_SETUP_SCOPE", JSON.stringify(unitScope));
    vi.stubEnv("CLEARANCE_OPERATOR_DATABASE_URL", "postgres://synthetic:secret@db.invalid/app");
    mocks.host = "preview.example.test";
    mocks.primary.mockResolvedValue([account]);
    mocks.officer.mockResolvedValue({ status: "invalid" });
    mocks.jar.set(SECURE_SESSION_COOKIE, createAccountSession(account));
    mocks.pool = {
      connect: async () => ({
        query: async (sql: string) => {
          if (sql.includes("clearance_assert_operator_acl")) return { rows: [{ allowed: true }] };
          if (sql.includes("clearance_operator_context")) {
            return {
              rows: [
                {
                  result: {
                    actor,
                    term: { id: unitScope.termId, label: unitScope.termLabel },
                    templateId: unitScope.templateId,
                    grants: ["read", "configure"].map((action) => ({
                      subject: actor,
                      termId: unitScope.termId,
                      action,
                      role: null,
                      active: true,
                    })),
                    roster: {
                      revision: 4,
                      identities: [{ studentId: "S-1", name: "Synthetic One" }],
                      memberships: [{ termId: unitScope.termId, studentId: "S-1" }],
                    },
                    sources: { payments: [], attendance: [] },
                    proof: validDigest,
                  },
                },
              ],
            };
          }
          if (sql.includes("clearance_roster_setup_read") && sql.includes("NULL::uuid"))
            return { rows: [{ result: [] }] };
          return { rows: [] };
        },
        release: () => {},
      }),
      close: async () => {},
    };

    vi.resetModules();
    const { POST: configuredPost } = await import("../app/api/admin/settings/roster/route");
    const response = await configuredPost(
      new Request(`${origin}/api/admin/settings/roster`, {
        method: "POST",
        headers: {
          host: mocks.host,
          origin,
          "content-type": "application/json",
        },
        body: JSON.stringify({ action: "bootstrap" }),
      }),
    );
    expect(response.status).toBe(200);
    expectPrivacyHeaders(response);
    const body = await response.json();
    expect(body.sessionKey).toMatch(/^[a-f0-9]{64}$/);
    expect(body.result).toEqual({
      ...unitScope,
      roster: {
        revision: 4,
        identities: [{ studentId: "S-1", name: "Synthetic One" }],
        memberships: [{ termId: unitScope.termId, studentId: "S-1" }],
      },
      pendingHandles: [],
    });

    try {
      vi.doMock("@/server/clearance/roster-settings-runtime", () => ({
        rosterSettingsRuntime: () => ({
          handle: async () => {
            throw new Error("postgres://leaked-secret@db.invalid/app");
          },
        }),
      }));
      vi.resetModules();
      const { POST: handleRejectsPost } = await import("../app/api/admin/settings/roster/route");
      const rejectedRes = await handleRejectsPost(jsonRequest({ action: "bootstrap" }));
      expect(rejectedRes.status).toBe(503);
      expectPrivacyHeaders(rejectedRes);
      const rejectedBody = await rejectedRes.json();
      expect(rejectedBody).toEqual({ error: "Student roster is unavailable." });
      expect(JSON.stringify(rejectedBody)).not.toContain("leaked-secret");

      vi.doMock("@/server/clearance/roster-settings-runtime", () => ({
        rosterSettingsRuntime: () => {
          throw new Error("runtime initialization leaked-secret");
        },
      }));
      vi.resetModules();
      const { POST: runtimeThrowsPost } = await import("../app/api/admin/settings/roster/route");
      const thrownRes = await runtimeThrowsPost(jsonRequest({ action: "bootstrap" }));
      expect(thrownRes.status).toBe(503);
      expectPrivacyHeaders(thrownRes);
      expect(await thrownRes.json()).toEqual({ error: "Student roster is unavailable." });
    } finally {
      vi.doUnmock("@/server/clearance/roster-settings-runtime");
      vi.resetModules();
    }
  });

  it("rejects GET/PUT/OPTIONS (and HEAD/PATCH/DELETE) with 405 and full operatorResponseHeaders on roster route, plus 405/415/400 on rosterSettingsHttpResponse", async () => {
    for (const [method, handler] of [
      ["GET", rosterGet],
      ["HEAD", rosterHead],
      ["PUT", rosterPut],
      ["PATCH", rosterPatch],
      ["DELETE", rosterDelete],
      ["OPTIONS", rosterOptions],
    ] as const) {
      const routeRes = await handler();
      expect(routeRes.status, method).toBe(405);
      expectPrivacyHeaders(routeRes);
      expect(await routeRes.json()).toEqual({ error: "Method not allowed." });
    }

    const { deps, open, recordActivity } = setupHttpDeps();

    for (const method of ["GET", "PUT", "OPTIONS"]) {
      const response = await rosterSettingsHttpResponse(
        jsonRequest({ action: "bootstrap" }, { method }),
        unitScope,
        deps,
      );
      expect(response.status, method).toBe(405);
      expectPrivacyHeaders(response);
    }

    for (const contentType of ["text/plain", "multipart/form-data", null]) {
      const response = await rosterSettingsHttpResponse(
        jsonRequest({ action: "bootstrap" }, { contentType }),
        unitScope,
        deps,
      );
      expect(response.status).toBe(415);
      expectPrivacyHeaders(response);
    }

    const oversizedBody = JSON.stringify({ action: "bootstrap" }).padEnd(4 * 1024 * 1024 + 1);
    for (const rawBody of ["{malformed", "", "null", "[]", '"string"', "{}", oversizedBody]) {
      const response = await rosterSettingsHttpResponse(
        jsonRequest(null, { rawBody }),
        unitScope,
        deps,
      );
      expect(response.status).toBe(400);
      expectPrivacyHeaders(response);
    }

    expect(open).not.toHaveBeenCalled();
    expect(recordActivity).not.toHaveBeenCalled();

    const charsetResponse = await rosterSettingsHttpResponse(
      jsonRequest({ action: "bootstrap" }, { contentType: "application/json; charset=utf-8" }),
      unitScope,
      deps,
    );
    expect(charsetResponse.status).toBe(200);
    expectPrivacyHeaders(charsetResponse);
    expect(open).toHaveBeenCalledTimes(1);
    expect(recordActivity).toHaveBeenCalledTimes(1);
  });

  it("rejects unknown and forged requests, oversized batch arrays, and unconfirmed imports", async () => {
    const boot = setupHttpDeps();
    const bootRes = await rosterSettingsHttpResponse(
      jsonRequest({ action: "bootstrap" }),
      unitScope,
      boot.deps,
    );
    expect(bootRes.status).toBe(200);
    const { sessionKey } = (await bootRes.json()) as { sessionKey: string };
    expect(sessionKey).toMatch(/^[a-f0-9]{64}$/);

    const { deps, open, recordActivity } = setupHttpDeps();

    const clearanceAndUnknownPayloads: unknown[] = [
      { action: "unknown", sessionKey },
      { action: "bootstrap", actor: unitSession.subject },
      { action: "stage_configuration", sessionKey, draft: {}, expectedRevision: 0 },
      {
        action: "approve_configuration",
        sessionKey,
        revision: 1,
        draftDigest: validDigest,
        confirmed: true,
      },
      {
        action: "publish_configuration",
        sessionKey,
        revision: 1,
        approvedDigest: validDigest,
        expectedActiveDigest: null,
        confirmed: true,
      },
      { action: "plan_initialization", sessionKey },
      {
        action: "initialize",
        sessionKey,
        requestId: validHandle,
        plan: {},
        reviewedExactStudents: true,
        initializeEmptyCases: true,
      },
      { action: "recover_initialization", sessionKey, requestId: validHandle },
      { action: "reload" },
      {
        action: "preview_roster",
        sessionKey,
        input: { termId: "other-term", rows: [], resolutions: [] },
      },
      {
        action: "stage_roster",
        sessionKey,
        handle: validHandle,
        input: {
          termId: "other-term",
          rows: [{ studentId: "S-1", name: "Synthetic One" }],
          resolutions: [],
        },
        attestations: [{ row: 1, studentId: "S-1", evidenceReference: "Checked" }],
      },
      {
        action: "preview_roster",
        sessionKey,
        input: {
          termId: unitScope.termId,
          rows: Array.from({ length: 2001 }, (_, i) => ({
            studentId: `S-${i + 1}`,
            name: `Student ${i + 1}`,
          })),
          resolutions: [],
        },
      },
      {
        action: "stage_roster",
        sessionKey,
        handle: validHandle,
        input: {
          termId: unitScope.termId,
          rows: Array.from({ length: 2001 }, (_, i) => ({
            studentId: `S-${i + 1}`,
            name: `Student ${i + 1}`,
          })),
          resolutions: [],
        },
        attestations: [{ row: 1, studentId: "S-1", evidenceReference: "Checked" }],
      },
      {
        action: "stage_roster",
        sessionKey,
        handle: validHandle,
        input: {
          termId: unitScope.termId,
          rows: [{ studentId: "S-1", name: "Synthetic One" }],
          resolutions: [],
        },
        attestations: Array.from({ length: 2001 }, (_, i) => ({
          row: i + 1,
          studentId: `S-${i + 1}`,
          evidenceReference: "Checked",
        })),
      },
      ...["preview_roster", "stage_roster"].map((action) => ({
        action,
        sessionKey,
        input: {
          termId: unitScope.termId,
          rows: [{ studentId: "S-1", name: "Synthetic One" }],
          resolutions: Array.from({ length: 2001 }, (_, i) => ({
            row: i + 1,
            action: "exclude",
            reason: "Withdrawn",
            evidenceReference: "Registrar list",
          })),
        },
        ...(action === "stage_roster" ? { handle: validHandle, attestations: [] } : {}),
      })),
      {
        action: "inspect_roster",
        sessionKey,
        handle: "not-a-uuid",
      },
      {
        action: "confirm_roster",
        sessionKey,
        handle: validHandle,
        digest: validDigest,
        reviewedExactIds: false,
        confirmedImport: true,
      },
      {
        action: "confirm_roster",
        sessionKey,
        handle: validHandle,
        digest: validDigest,
        reviewedExactIds: true,
        confirmedImport: false,
      },
      {
        action: "confirm_roster",
        sessionKey,
        handle: validHandle,
        digest: validDigest,
        reviewedExactIds: "true",
        confirmedImport: true,
      },
      {
        action: "confirm_roster",
        sessionKey,
        handle: validHandle,
        digest: "bad-digest",
        reviewedExactIds: true,
        confirmedImport: true,
      },
      {
        action: "confirm_roster",
        sessionKey,
        handle: validHandle,
        digest: validDigest,
      },
      { action: "preview_roster", sessionKey, input: null },
      { action: "preview_roster", sessionKey, input: [] },
      { action: "preview_roster", sessionKey, input: "string" },
      {
        action: "preview_roster",
        sessionKey,
        input: { termId: unitScope.termId, rows: "not-array", resolutions: [] },
      },
      {
        action: "preview_roster",
        sessionKey,
        input: { termId: unitScope.termId, rows: [], resolutions: {} },
      },
      {
        action: "stage_roster",
        sessionKey,
        handle: validHandle,
        input: null,
        attestations: [],
      },
      {
        action: "stage_roster",
        sessionKey,
        handle: validHandle,
        input: { termId: unitScope.termId, rows: {}, resolutions: [] },
        attestations: [],
      },
      {
        action: "stage_roster",
        sessionKey,
        handle: validHandle,
        input: { termId: unitScope.termId, rows: [], resolutions: "not-array" },
        attestations: [],
      },
      {
        action: "stage_roster",
        sessionKey,
        handle: validHandle,
        input: {
          termId: unitScope.termId,
          rows: [{ studentId: "S-1", name: "Synthetic One" }],
          resolutions: [],
        },
        attestations: "not-array",
      },
      {
        action: "stage_roster",
        sessionKey,
        handle: validHandle,
        input: {
          termId: unitScope.termId,
          rows: [],
          resolutions: [],
        },
        attestations: [],
      },
      {
        action: "stage_roster",
        sessionKey,
        handle: validHandle,
        input: {
          termId: unitScope.termId,
          rows: [{ studentId: "S-1", name: "Synthetic One" }],
          resolutions: [],
        },
        attestations: [null],
      },
      {
        action: "stage_roster",
        sessionKey,
        handle: validHandle,
        input: {
          termId: unitScope.termId,
          rows: [{ studentId: "S-1", name: "Synthetic One" }],
          resolutions: [],
        },
        attestations: [{ row: 1, studentId: "S-1", evidenceReference: "" }],
      },
      {
        action: "stage_roster",
        sessionKey,
        handle: validHandle,
        input: {
          termId: unitScope.termId,
          rows: [{ studentId: "S-1", name: "Synthetic One" }],
          resolutions: [],
        },
        attestations: [{ row: 1, studentId: "S-1", evidenceReference: "   " }],
      },
      {
        action: "stage_roster",
        sessionKey,
        handle: validHandle,
        input: {
          termId: unitScope.termId,
          rows: [{ studentId: "S-1", name: "Synthetic One" }],
          resolutions: [],
        },
        attestations: [{ row: 1, studentId: "   ", evidenceReference: "Checked" }],
      },
      {
        action: "stage_roster",
        sessionKey,
        handle: validHandle,
        input: {
          termId: unitScope.termId,
          rows: [{ studentId: "S-1", name: "Synthetic One" }],
          resolutions: [],
        },
        attestations: [{ row: 0, studentId: "S-1", evidenceReference: "Checked" }],
      },
      { action: "inspect_roster", "handle,sessionKey": "x" },
      { action: "reload", "action,sessionKey": "x" },
    ];

    for (const payload of clearanceAndUnknownPayloads) {
      const response = await rosterSettingsHttpResponse(jsonRequest(payload), unitScope, deps);
      expect(response.status, JSON.stringify(payload).slice(0, 180)).toBe(400);
      expectPrivacyHeaders(response);
    }

    // All-excluded rows pass HTTP schema checks but must reject with 400 (never 503/403) inside createRosterSetup.stage
    const allExcludedPool = {
      connect: vi.fn(),
    } as unknown as Parameters<typeof createRosterSetup>[0]["pool"];
    const allExcludedServices = {
      readRosterState: async () => ({
        roster: { revision: 0, identities: [], memberships: [] },
        pendingHandles: [],
      }),
      roster: createRosterSetup({
        actor: unitSession.subject,
        termId: unitScope.termId,
        sessionScope: unitSession.sessionScope,
        pool: allExcludedPool,
        readSession: async () => unitSession,
        initialEpoch: 1,
        preview: {
          readGrants: async () => [
            {
              subject: unitSession.subject,
              termId: unitScope.termId,
              action: "read",
              role: null,
              active: true,
            },
            {
              subject: unitSession.subject,
              termId: unitScope.termId,
              action: "configure",
              role: null,
              active: true,
            },
          ],
          readDirectory: async () => ({
            termId: unitScope.termId,
            revision: "0",
            references: [],
          }),
        },
        readSnapshot: vi.fn(),
      }),
    };
    const allExcludedPreviewRes = await rosterSettingsHttpResponse(
      jsonRequest({
        action: "preview_roster",
        sessionKey,
        input: {
          termId: unitScope.termId,
          rows: [{ studentId: "", name: "Blank Row" }],
          resolutions: [],
        },
      }),
      unitScope,
      {
        guard: async () => {},
        readSession: async () => unitSession,
        open: async () => allExcludedServices,
      },
    );
    expect(allExcludedPreviewRes.status).toBe(200);
    const {
      result: { sourceDigest: allExcludedDigest },
    } = (await allExcludedPreviewRes.json()) as { result: { sourceDigest: string } };
    const allExcludedRes = await rosterSettingsHttpResponse(
      jsonRequest({
        action: "stage_roster",
        sessionKey,
        handle: validHandle,
        input: {
          termId: unitScope.termId,
          rows: [{ studentId: "", name: "Blank Row" }],
          expectedSourceDigest: allExcludedDigest,
          resolutions: [
            {
              row: 1,
              action: "exclude",
              reason: "Blank row",
              evidenceReference: "CSV row 1",
            },
          ],
        },
        attestations: [],
      }),
      unitScope,
      {
        guard: async () => {},
        readSession: async () => unitSession,
        open: async () => allExcludedServices,
      },
    );
    expect(allExcludedRes.status).toBe(400);
    expectPrivacyHeaders(allExcludedRes);
    expect(allExcludedPool.connect).not.toHaveBeenCalled();

    const wrongSessionKey = sessionKey.replace(/^./, sessionKey[0] === "a" ? "b" : "a");
    for (const badKey of ["wrong", "", wrongSessionKey]) {
      const response = await rosterSettingsHttpResponse(
        jsonRequest({ action: "reload", sessionKey: badKey }),
        unitScope,
        deps,
      );
      expect(response.status).toBe(401);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
    }

    const missingSessionDeps = setupHttpDeps({ readSession: async () => null });
    const missingSessionResponse = await rosterSettingsHttpResponse(
      jsonRequest({ action: "bootstrap" }),
      unitScope,
      missingSessionDeps.deps,
    );
    expect(missingSessionResponse.status).toBe(401);
    expect(missingSessionDeps.open).not.toHaveBeenCalled();

    expect(open).not.toHaveBeenCalled();
    expect(recordActivity).not.toHaveBeenCalled();
  });

  it("enforces guard(request, true) only on stage_roster/confirm_roster, sets Cache-Control, and records activity only after post-execution session re-verification", async () => {
    const boot = setupHttpDeps();
    const bootResponse = await rosterSettingsHttpResponse(
      jsonRequest({ action: "bootstrap" }),
      unitScope,
      boot.deps,
    );
    expect(bootResponse.status).toBe(200);
    expect(bootResponse.headers.get("cache-control")).toBe("private, no-store");
    const bootBody = (await bootResponse.json()) as {
      sessionKey: string;
      result: Record<string, unknown>;
    };
    expect(bootBody).toEqual({
      sessionKey: bootBody.sessionKey,
      result: {
        ...unitScope,
        ...boot.rosterState,
      },
    });
    expect(boot.guard).toHaveBeenCalledTimes(1);
    expect(boot.guard.mock.calls[0][1]).toBeUndefined();
    expect(boot.events).toEqual([
      "guard:read",
      "readSession",
      "open",
      "service:readRosterState",
      "readSession",
      "recordActivity",
    ]);
    expect(boot.recordActivity).toHaveBeenCalledTimes(1);
    expect(boot.recordActivity).toHaveBeenCalledWith(unitSession);

    const { sessionKey } = bootBody;
    const validInput = {
      termId: unitScope.termId,
      rows: [{ studentId: "S-1", name: "Synthetic One" }],
      resolutions: [],
    };
    const validAttestations = [{ row: 1, studentId: "S-1", evidenceReference: "Checked" }];

    for (const [action, extra] of [
      ["reload", {}],
      ["preview_roster", { input: validInput }],
      ["inspect_roster", { handle: validHandle }],
    ] as const) {
      const run = setupHttpDeps();
      const response = await rosterSettingsHttpResponse(
        jsonRequest({ action, sessionKey, ...extra }),
        unitScope,
        run.deps,
      );
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(run.guard).toHaveBeenCalledTimes(1);
      expect(run.guard.mock.calls.some(([, mutation]) => mutation === true)).toBe(false);
      expect(run.events.at(-2)).toBe("readSession");
      expect(run.events.at(-1)).toBe("recordActivity");
    }

    for (const [action, extra] of [
      ["stage_roster", { handle: validHandle, input: validInput, attestations: validAttestations }],
      [
        "confirm_roster",
        {
          handle: validHandle,
          digest: validDigest,
          reviewedExactIds: true,
          confirmedImport: true,
        },
      ],
    ] as const) {
      const run = setupHttpDeps();
      const response = await rosterSettingsHttpResponse(
        jsonRequest({ action, sessionKey, ...extra }),
        unitScope,
        run.deps,
      );
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(run.guard).toHaveBeenCalledTimes(2);
      expect(run.guard.mock.calls[0][1]).toBeUndefined();
      expect(run.guard.mock.calls[1][1]).toBe(true);
      expect(run.events.at(-2)).toBe("readSession");
      expect(run.events.at(-1)).toBe("recordActivity");

      const deniedMutation = setupHttpDeps({
        guard: async (_req, mutation) => {
          if (mutation) throw new ClearanceAccessError(403);
        },
      });
      const deniedResponse = await rosterSettingsHttpResponse(
        jsonRequest({ action, sessionKey, ...extra }),
        unitScope,
        deniedMutation.deps,
      );
      expect(deniedResponse.status).toBe(403);
      expect(deniedMutation.open).not.toHaveBeenCalled();
      expect(deniedMutation.recordActivity).not.toHaveBeenCalled();
    }

    // Mid-request session epoch rotation fails closed with 401 and never records activity.
    let epoch = 1;
    const rotated = setupHttpDeps({ epoch: () => epoch });
    rotated.services.roster.inspect.mockImplementationOnce(async () => {
      epoch = 2;
      return { status: "review", handle: validHandle, digest: validDigest };
    });
    const rotatedResponse = await rosterSettingsHttpResponse(
      jsonRequest({ action: "inspect_roster", sessionKey, handle: validHandle }),
      unitScope,
      rotated.deps,
    );
    expect(rotatedResponse.status).toBe(401);
    expect(rotatedResponse.headers.get("cache-control")).toBe("private, no-store");
    expect(rotated.recordActivity).not.toHaveBeenCalled();

    // Mid-request session disappearance also fails closed with 401 and never records activity.
    let activeSession: typeof unitSession | null = unitSession;
    const vanished = setupHttpDeps({ readSession: async () => activeSession });
    vanished.services.roster.preview.mockImplementationOnce(async () => {
      activeSession = null;
      return { mode: "preview_only", candidateCount: 1, unresolvedCount: 0 };
    });
    const vanishedResponse = await rosterSettingsHttpResponse(
      jsonRequest({ action: "preview_roster", sessionKey, input: validInput }),
      unitScope,
      vanished.deps,
    );
    expect(vanishedResponse.status).toBe(401);
    expectPrivacyHeaders(vanishedResponse);
    expect(vanished.recordActivity).not.toHaveBeenCalled();
  });

  it("accepts 2,000 preview and stage rows within the 4 MiB JSON cap", async () => {
    const { deps, services, recordActivity } = setupHttpDeps();
    const boot = await rosterSettingsHttpResponse(
      jsonRequest({ action: "bootstrap" }),
      unitScope,
      deps,
    );
    const { sessionKey } = (await boot.json()) as { sessionKey: string };
    const rows = Array.from({ length: 2000 }, (_, i) => ({
      studentId: `S-${i + 1}`,
      name: `Synthetic student ${i + 1} ${"A".repeat(130)}`,
    }));
    const input = { termId: unitScope.termId, rows, resolutions: [] };
    const preview = await rosterSettingsHttpResponse(
      jsonRequest({
        action: "preview_roster",
        sessionKey,
        input,
      }),
      unitScope,
      deps,
    );
    expect(preview.status).toBe(200);
    expect(services.roster.preview).toHaveBeenCalledWith(input);

    const attestations = rows.map((row, i) => ({
      row: i + 1,
      studentId: row.studentId,
      evidenceReference: "Registrar list ".padEnd(200, "x"),
    }));
    const stageBody = {
      action: "stage_roster",
      sessionKey,
      handle: validHandle,
      input,
      attestations,
    };
    const byteLength = Buffer.byteLength(JSON.stringify(stageBody));
    expect(byteLength).toBeGreaterThan(512 * 1024);
    expect(byteLength).toBeLessThan(4 * 1024 * 1024);
    const stage = await rosterSettingsHttpResponse(jsonRequest(stageBody), unitScope, deps);
    expect(stage.status).toBe(200);
    expect(services.roster.stage).toHaveBeenCalledWith(validHandle, input, attestations);
    expect(recordActivity).toHaveBeenCalledTimes(3);
  });

  it("maps RosterPreviewError(400|409) and unexpected errors without calling recordActivity", async () => {
    const boot = setupHttpDeps();
    const bootRes = await rosterSettingsHttpResponse(
      jsonRequest({ action: "bootstrap" }),
      unitScope,
      boot.deps,
    );
    const { sessionKey } = (await bootRes.json()) as { sessionKey: string };

    const validInput = {
      termId: unitScope.termId,
      rows: [{ studentId: "S-1", name: "Synthetic One" }],
      resolutions: [],
    };
    const validAttestations = [{ row: 1, studentId: "S-1", evidenceReference: "Checked" }];

    for (const [status, expectedError] of [
      [400, "Roster request failed validation. Review the student rows, corrections, and reasons."],
      [409, "Roster source or directory changed. Preview again before staging."],
    ] as const) {
      const previewRun = setupHttpDeps();
      previewRun.services.roster.preview.mockRejectedValueOnce(
        new RosterPreviewError(`internal preview leak ${status}`, status),
      );
      const previewRes = await rosterSettingsHttpResponse(
        jsonRequest({ action: "preview_roster", sessionKey, input: validInput }),
        unitScope,
        previewRun.deps,
      );
      expect(previewRes.status).toBe(status);
      expectPrivacyHeaders(previewRes);
      expect(await previewRes.json()).toEqual({ error: expectedError });
      expect(previewRun.recordActivity).not.toHaveBeenCalled();

      const stageRun = setupHttpDeps();
      stageRun.services.roster.stage.mockRejectedValueOnce(
        new RosterPreviewError(`internal stage leak ${status}`, status),
      );
      const stageRes = await rosterSettingsHttpResponse(
        jsonRequest({
          action: "stage_roster",
          sessionKey,
          handle: validHandle,
          input: validInput,
          attestations: validAttestations,
        }),
        unitScope,
        stageRun.deps,
      );
      expect(stageRes.status).toBe(status);
      expectPrivacyHeaders(stageRes);
      expect(await stageRes.json()).toEqual({ error: expectedError });
      expect(stageRun.recordActivity).not.toHaveBeenCalled();
    }

    const unexpectedRun = setupHttpDeps();
    unexpectedRun.services.roster.inspect.mockRejectedValueOnce(
      new Error("unexpected raw SQL error"),
    );
    const unexpectedRes = await rosterSettingsHttpResponse(
      jsonRequest({ action: "inspect_roster", sessionKey, handle: validHandle }),
      unitScope,
      unexpectedRun.deps,
    );
    expect(unexpectedRes.status).toBe(503);
    expectPrivacyHeaders(unexpectedRes);
    const unexpectedBody = await unexpectedRes.json();
    expect(JSON.stringify(unexpectedBody)).not.toContain("unexpected raw SQL error");
    expect(unexpectedRun.recordActivity).not.toHaveBeenCalled();
  });
});

describe("createRosterSettingsRuntime synthetic SQL boundary checks", () => {
  const origin = "https://preview.example.test";
  const primaryId = "00000000-0000-4000-8000-000000000014";
  const actor = `primary:${primaryId}`;
  const account = {
    primaryId,
    username: "synthetic-boundary-primary",
    sessionEpoch: "1",
    passwordHash: `scrypt$${"a".repeat(32)}$${"b".repeat(128)}`,
    secret: "c".repeat(64),
    origin,
    secure: true,
    universal: false,
  };

  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("LOCAL_ADMIN_USERNAME", "");
    vi.stubEnv("LOCAL_ADMIN_ORIGIN", "");
    mocks.host = "preview.example.test";
    mocks.primary.mockResolvedValue([account]);
    mocks.officer.mockResolvedValue({ status: "invalid" });
  });

  function makeContextResult(
    grants = ["read", "configure"].map((action) => ({
      subject: actor,
      termId: unitScope.termId,
      action,
      role: null,
      active: true,
    })),
  ) {
    return {
      actor,
      term: { id: unitScope.termId, label: unitScope.termLabel },
      templateId: unitScope.templateId,
      grants,
      roster: { revision: 0, identities: [], memberships: [] },
      sources: { payments: [], attendance: [] },
      proof: validDigest,
    };
  }

  it("validates the bounded discovery response and fences session rotation", async () => {
    const token = createAccountSession(account);
    const sessionScope = createHash("sha256").update(token).digest("hex");
    mocks.jar.set(SECURE_SESSION_COOKIE, token);

    const postBootstrap = (runtime: ReturnType<typeof createRosterSettingsRuntime>) =>
      runtime.handle(
        new Request(`${origin}/api/admin/settings/roster`, {
          method: "POST",
          headers: { host: mocks.host, origin, "content-type": "application/json" },
          body: JSON.stringify({ action: "bootstrap" }),
        }),
      );

    const first = "00000000-0000-4000-8000-000000000401";
    const second = "00000000-0000-4000-8000-000000000402";
    let discover: () => unknown = () => [first, second];
    const queries: Array<readonly unknown[] | undefined> = [];
    let contextHandler: () => unknown = () => makeContextResult();
    const txCommands: string[] = [];

    mocks.pool = {
      connect: async () => ({
        query: async (sql: string, values?: readonly unknown[]) => {
          if (sql === "COMMIT" || sql === "ROLLBACK") txCommands.push(sql);
          if (sql.includes("clearance_assert_operator_acl")) return { rows: [{ allowed: true }] };
          if (sql.includes("clearance_operator_context"))
            return { rows: [{ result: contextHandler() }] };
          if (sql.includes("clearance_roster_setup_read") && sql.includes("NULL::uuid")) {
            queries.push(values);
            return { rows: [{ result: discover() }] };
          }
          if (
            sql.includes("clearance_roster_journal") ||
            sql.includes("clearance_roster_setup_read")
          )
            throw new Error("Unexpected per-draft query");
          return { rows: [] };
        },
        release: () => {},
      }),
      close: async () => {},
    };

    const runtime = createRosterSettingsRuntime({
      connectionString: "postgres://synthetic-operator",
      scope: unitScope,
    });

    const filteredRes = await postBootstrap(runtime);
    expect(filteredRes.status).toBe(200);
    expect((await filteredRes.json()).result.pendingHandles).toEqual([first, second]);
    expect(queries).toEqual([[actor, sessionScope, 1, unitScope.termId]]);

    for (const malformed of [
      null,
      { status: "unknown", automaticRetryAllowed: false },
      ["00000000-0000-0000-8000-000000000401"],
      ["00000000-0000-4000-0000-000000000401"],
      [first, first],
      [second, first],
      Array.from(
        { length: 5000 },
        (_, idx) => `00000000-0000-4000-8000-${String(idx).padStart(12, "0")}`,
      ),
    ]) {
      discover = () => malformed;
      const res = await postBootstrap(runtime);
      expect(res.status).toBe(503);
      expectPrivacyHeaders(res);
    }

    discover = () => [];
    for (const grants of [
      [],
      [{ subject: actor, termId: unitScope.termId, action: "read", role: null, active: true }],
      ["read", "configure"].map((action) => ({
        subject: actor,
        termId: "other-term",
        action,
        role: null,
        active: true,
      })),
    ]) {
      contextHandler = () => makeContextResult(grants);
      const deniedRes = await postBootstrap(runtime);
      expect(deniedRes.status).toBe(403);
      expectPrivacyHeaders(deniedRes);
    }

    contextHandler = () => makeContextResult();
    for (const rotate of [
      () => mocks.primary.mockResolvedValue([{ ...account, sessionEpoch: "2" }]),
      () => mocks.jar.set(SECURE_SESSION_COOKIE, createAccountSession(account)),
    ]) {
      mocks.primary.mockResolvedValue([account]);
      txCommands.length = 0;
      discover = () => {
        rotate();
        return [first];
      };
      const response = await postBootstrap(runtime);
      expect(response.status).toBe(401);
      expectPrivacyHeaders(response);
      expect(txCommands).toEqual(["ROLLBACK"]);
    }

    await runtime.close();
  });

  it("keeps both discovery and per-handle SQL planId predicates aligned with isOperatorUuid", () => {
    const sql = readFileSync(
      new URL(
        "../supabase/migrations/20261216130527_bound_roster_draft_discovery.sql",
        import.meta.url,
      ),
      "utf8",
    );
    const matches = Array.from(
      sql.matchAll(/j\.application->>'planId'\s*~\s*'([^']+)'/g),
      (match) => match[1],
    );
    expect(matches).toHaveLength(2);
    for (const pattern of matches) {
      expect(pattern).toBe(
        "^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$",
      );
      const regex = new RegExp(pattern);
      for (const candidate of [
        "00000000-0000-0000-0000-000000000000",
        "00000000-0000-0000-8000-000000000401",
        "00000000-0000-4000-0000-000000000401",
        "00000000-0000-6000-8000-000000000401",
        "00000000-0000-4000-c000-000000000401",
        "00000000-0000-4000-8000-00000000040A",
        "00000000-0000-1000-8000-000000000001",
        "00000000-0000-4000-9000-000000000002",
        "00000000-0000-5000-b000-000000000003",
      ]) {
        expect(regex.test(candidate), candidate).toBe(isOperatorUuid(candidate));
      }
    }
  });

  it("documents app-first rollback retaining upgraded SQL because 20261110000011 reverts NULL-claim matching receipts", () => {
    const oldSql = readFileSync(
      new URL("../supabase/migrations/20261110000011_roster_setup_requests.sql", import.meta.url),
      "utf8",
    );
    const newSql = readFileSync(
      new URL(
        "../supabase/migrations/20261216130527_bound_roster_draft_discovery.sql",
        import.meta.url,
      ),
      "utf8",
    );
    const deployment = readFileSync(new URL("../docs/DEPLOYMENT.md", import.meta.url), "utf8");

    const oldClaimGuard = oldSql.indexOf("if journal->'application'<>'null'::jsonb then");
    const oldRecover = oldSql.indexOf("public.clearance_recover_roster_import(");
    const oldEndIf = oldSql.indexOf("end if;", oldRecover);
    expect(oldClaimGuard).toBeGreaterThan(-1);
    expect(oldEndIf).toBeGreaterThan(oldRecover);
    expect(oldSql.indexOf("clearance_roster_import_receipts", oldEndIf)).toBe(-1);
    expect(oldSql.indexOf("clearance_recover_roster_import", oldEndIf)).toBe(-1);

    const newNullReceipt = newSql.indexOf(
      "and plan_id=draft.id and payload_digest=draft.payload_digest",
    );
    const newExpired = newSql.indexOf("if draft.expires_at<=now() then", newNullReceipt);
    expect(newNullReceipt).toBeGreaterThan(-1);
    expect(newExpired).toBeGreaterThan(newNullReceipt);

    const entry = deployment
      .split("\n")
      .find((line) => line.includes("20261216130527_bound_roster_draft_discovery.sql"));
    expect(entry).toBeDefined();
    expect(entry).toMatch(/Roll back app-first and retain the upgraded SQL/);
    expect(entry).toMatch(/Do not restore the prior `20261110000011`/);
    expect(entry).not.toMatch(/Drop `clearance_roster_recovery_discovery_scope` and restore/);
  });

  it("gates legacy app rollback in docs/DEPLOYMENT.md because 20261130000501 list filters receipts against divergent journal claims", () => {
    const legacyJournalSql = readFileSync(
      new URL(
        "../supabase/migrations/20261130000501_clearance_remove_offices.sql",
        import.meta.url,
      ),
      "utf8",
    );
    const discoverySql = readFileSync(
      new URL(
        "../supabase/migrations/20261216130527_bound_roster_draft_discovery.sql",
        import.meta.url,
      ),
      "utf8",
    );
    const deployment = readFileSync(new URL("../docs/DEPLOYMENT.md", import.meta.url), "utf8");

    const listStart = legacyJournalSql.indexOf("if p_op='list' then");
    const listEnd = legacyJournalSql.indexOf("return answer;", listStart);
    expect(listStart).toBeGreaterThan(-1);
    expect(listEnd).toBeGreaterThan(listStart);
    const listBranch = legacyJournalSql.slice(listStart, listEnd);
    expect(listBranch).toContain(
      "and not exists(select 1 from public.clearance_roster_import_receipts a where a.actor=j.actor and a.term_id=j.term_id",
    );
    expect(listBranch).toContain(
      "and a.request_id=j.application_id::text and a.plan_id::text=j.application->>'planId' and a.payload_digest=j.application->>'digest')",
    );
    expect(listBranch).not.toContain("clearance_roster_plans");

    expect(discoverySql).toContain("join public.clearance_roster_plans p");
    expect(discoverySql).toContain("and a.plan_id=p.id and a.payload_digest=p.payload_digest");

    const entry = deployment
      .split("\n")
      .find((line) => line.includes("20261216130527_bound_roster_draft_discovery.sql"));
    expect(entry).toBeDefined();
    expect(entry).not.toMatch(/remains backward-compatible/i);
    expect(entry).toMatch(/compatibility gate/i);
    expect(entry).toMatch(/quiesce/i);
    expect(entry).toMatch(/divergent or malformed/i);
    expect(entry).toMatch(/20261130000501/);
    expect(entry).toMatch(/clearance_roster_journal\(\.\.\., 'list', \.\.\.\)/);
    expect(entry).toMatch(/incompatible results/i);
    expect(entry).toMatch(/pagination limit/i);
    expect(entry).toMatch(/fewer than 5,000 rows/i);
    expect(entry).toMatch(/per `\(actor, session_scope, epoch\)` across accessible terms/i);
    expect(entry).not.toMatch(/exceed its 250 × 20 \(5,000-row\) pagination limit across scopes/i);
    expect(entry).toMatch(/withhold legacy roster access/i);
    expect(entry).toMatch(/recover a compatible build/i);
    expect(entry).toMatch(/retain(?:ing)? the upgraded SQL/i);
  });
});

describe.skipIf(!pgliteModule)("Settings roster PGlite SQL integration journey", () => {
  const origin = "https://preview.example.test";
  const primaryId = "00000000-0000-4000-8000-000000000010";
  const actor = `primary:${primaryId}`;
  const account = {
    primaryId,
    username: "synthetic-primary",
    sessionEpoch: "1",
    passwordHash: `scrypt$${"a".repeat(32)}$${"b".repeat(128)}`,
    secret: "c".repeat(64),
    origin,
    secure: true,
    universal: false,
  };
  const scope: OperatorScope = {
    termId: "term",
    templateId: "template",
    termLabel: "First Semester AY 2026-2027",
  };

  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("LOCAL_ADMIN_USERNAME", "");
    vi.stubEnv("LOCAL_ADMIN_ORIGIN", "");
    mocks.host = "preview.example.test";
    mocks.primary.mockResolvedValue([account]);
    mocks.officer.mockResolvedValue({ status: "invalid" });
  });

  it("preserves the pre-upgrade primary roster workflow, including its legacy import grant and no-replay invariants", async () => {
    const { PGlite } = await import(/* @vite-ignore */ pgliteModule!);
    const db = new PGlite();
    try {
      await db.exec(`
create role anon;
create role authenticated;
create role service_role bypassrls;
grant usage on schema public to anon,authenticated,service_role;
create schema storage;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key,bucket_id text,name text,created_at timestamptz default now());`);

      const directory = new URL("../supabase/migrations/", import.meta.url);
      for (const file of readdirSync(directory)
        .filter(
          (name) =>
            name === "20261216130527_bound_roster_draft_discovery.sql" ||
            (name.endsWith(".sql") && name < "20261130000501"),
        )
        .sort()) {
        await db.exec(readFileSync(new URL(file, directory), "utf8"));
      }

      await db.exec("insert into councils(id,name) values('fte-ssc','Synthetic FTE SSC')");
      await db.query(
        "insert into admin_primary_accounts(id,council_id,username,password_hash) values($1,'fte-ssc','synthetic-primary',$2)",
        [primaryId, account.passwordHash],
      );
      await db.exec(
        "insert into academic_terms(id,council_id,slug,academic_year,name,starts_on,ends_on) values('term','fte-ssc','term','2026-2027','First Semester','2026-08-01','2026-12-20')",
      );
      await db.exec(`
revoke select on pg_catalog.pg_largeobject from public;
create role journey_operator login noinherit;
grant fte_clearance_operator to journey_operator;`);

      for (const action of ["read", "configure"]) {
        await db.query(
          "insert into clearance_access_grants(subject,term_id,action) values($1,'term',$2)",
          [actor, action],
        );
      }
      await db.query("insert into clearance_roster_import_grants values($1,'term',true)", [actor]);

      let busy = false;
      const pool = {
        connect: async () => {
          if (busy) throw Error("nested checkout");
          busy = true;
          return {
            query: async (sql: string, values?: readonly unknown[]) => {
              if (sql === "BEGIN") await db.exec("SET SESSION AUTHORIZATION journey_operator");
              const result = await db.query(sql, values as never);
              if (sql === "COMMIT" || sql === "ROLLBACK") {
                await db.exec("SET SESSION AUTHORIZATION postgres;RESET ROLE");
              }
              return result;
            },
            release: () => {
              busy = false;
            },
          };
        },
        close: async () => {},
      };
      mocks.pool = pool;

      const token = createAccountSession(account);
      const sessionScope = createHash("sha256").update(token).digest("hex");
      mocks.jar.set(SECURE_SESSION_COOKIE, token);

      const postSettings = async (
        runtime: ReturnType<typeof createRosterSettingsRuntime>,
        payload: Record<string, unknown>,
      ) => {
        const response = await runtime.handle(
          new Request(`${origin}/api/admin/settings/roster`, {
            method: "POST",
            headers: {
              host: mocks.host,
              origin,
              "content-type": "application/json",
            },
            body: JSON.stringify(payload),
          }),
        );
        return { response, body: await response.json() };
      };

      const runtime1 = createRosterSettingsRuntime({
        connectionString: "postgres://synthetic-operator",
        scope,
      });

      const initial = await postSettings(runtime1, { action: "bootstrap" });
      expect(initial.response.status, JSON.stringify(initial.body)).toBe(200);
      expect(initial.response.headers.get("cache-control")).toBe("private, no-store");
      const sessionKey = initial.body.sessionKey as string;
      expect(initial.body.result).toEqual({
        ...scope,
        roster: { revision: 0, identities: [], memberships: [] },
        pendingHandles: [],
      });

      const studentInput = {
        termId: "term",
        rows: [{ studentId: "S-1", name: "Synthetic One" }],
        resolutions: [],
      };
      const previewed = await postSettings(runtime1, {
        action: "preview_roster",
        sessionKey,
        input: studentInput,
      });
      expect(previewed.response.status, JSON.stringify(previewed.body)).toBe(200);
      expect(previewed.body.result.mode).toBe("preview_only");
      expect(previewed.body.result.unresolvedCount).toBe(0);
      expect(previewed.body.result.candidateCount).toBe(1);

      const handle1 = "00000000-0000-4000-8000-000000000020";
      const staged = await postSettings(runtime1, {
        action: "stage_roster",
        sessionKey,
        handle: handle1,
        input: studentInput,
        attestations: [
          { row: 1, studentId: "S-1", evidenceReference: "Synthetic registrar roster verified" },
        ],
      });
      expect(staged.response.status, JSON.stringify(staged.body)).toBe(200);
      expect(staged.body.result.status).toBe("review");
      expect(staged.body.result).not.toHaveProperty("newIdentities");
      expect(staged.body.result.newMemberships).toBe(1);
      expect(staged.body.result.confirmationAllowed).toBe(true);

      // Fresh runtime instance discovers the staged handle from the durable DB journal.
      const runtime2 = createRosterSettingsRuntime({
        connectionString: "postgres://synthetic-operator",
        scope,
      });
      const rebooted = await postSettings(runtime2, { action: "bootstrap" });
      expect(rebooted.response.status, JSON.stringify(rebooted.body)).toBe(200);
      expect(rebooted.body.sessionKey).toBe(sessionKey);
      expect(rebooted.body.result).toEqual({
        ...scope,
        roster: { revision: 0, identities: [], memberships: [] },
        pendingHandles: [handle1],
      });

      const reloadedBeforeConfirm = await postSettings(runtime2, {
        action: "reload",
        sessionKey,
      });
      expect(reloadedBeforeConfirm.response.status).toBe(200);
      expect(reloadedBeforeConfirm.body.result.pendingHandles).toEqual([handle1]);

      const inspected = await postSettings(runtime2, {
        action: "inspect_roster",
        sessionKey,
        handle: handle1,
      });
      expect(inspected.response.status).toBe(200);
      expect(inspected.body.result.status).toBe("review");
      expect(inspected.body.result.digest).toBe(staged.body.result.digest);

      const confirmed = await postSettings(runtime2, {
        action: "confirm_roster",
        sessionKey,
        handle: handle1,
        digest: staged.body.result.digest,
        reviewedExactIds: true,
        confirmedImport: true,
      });
      expect(confirmed.response.status, JSON.stringify(confirmed.body)).toBe(200);
      expect(confirmed.body.result.status).toBe("applied");
      expect(confirmed.body.result.receipt).toMatchObject({
        status: "applied",
        insertedIdentities: 1,
        insertedMemberships: 1,
        historicalReceipt: true,
      });

      const reloadedAfterConfirm = await postSettings(runtime2, {
        action: "reload",
        sessionKey,
      });
      expect(reloadedAfterConfirm.response.status).toBe(200);
      expect(reloadedAfterConfirm.body.result).toEqual({
        ...scope,
        roster: {
          revision: 1,
          identities: [{ studentId: "S-1", name: "Synthetic One" }],
          memberships: [{ termId: "term", studentId: "S-1" }],
        },
        pendingHandles: [],
      });

      // Clearance setup seamlessly consumes the shared roster imported via Settings,
      // while operatorHttpResponse rejects roster actions (e.g. stage_roster) with 400.
      const session = async () => ({
        subject: actor,
        primaryEpoch: 1,
        sessionScope,
      });
      let setupSessionKey = "";
      const sendSetup = async (action: string, fields: Record<string, unknown> = {}) => {
        const response = await operatorHttpResponse(
          new Request(`${origin}/api/admin/clearance/setup`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              action,
              ...(action === "bootstrap" ? {} : { sessionKey: setupSessionKey }),
              ...fields,
            }),
          }),
          scope,
          {
            guard: async () => {},
            readSession: session,
            open: async () => {
              const context = createOperatorContextAccess(actor, session, pool, scope);
              return {
                sourceCatalog: async () => (await context.read()).sources,
                configuration: createConfigurationWorkflow({
                  repository: context.repository,
                  session,
                  grants: async () => context.current().grants,
                  review: async (d, a) => reviewOperatorConfiguration(d, context.current(), a),
                }),
                initialization: createClearanceInitialization(actor, session, pool),
              };
            },
          },
        );
        const body = await response.json();
        expect(response.status, JSON.stringify(body)).toBe(200);
        setupSessionKey = body.sessionKey;
        return body.result;
      };

      await sendSetup("bootstrap");
      const openSpy = vi.fn();
      const rejectedRosterOnSetup = await operatorHttpResponse(
        new Request(`${origin}/api/admin/clearance/setup`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            action: "stage_roster",
            sessionKey: setupSessionKey,
            handle: "00000000-0000-4000-8000-000000000029",
            input: {
              termId: "term",
              rows: [{ studentId: "S-9", name: "Synthetic Nine" }],
              resolutions: [],
            },
            attestations: [
              { row: 1, studentId: "S-9", evidenceReference: "Should be rejected by setup route" },
            ],
          }),
        }),
        scope,
        {
          guard: async () => {},
          readSession: session,
          open: openSpy,
        },
      );
      expect(rejectedRosterOnSetup.status).toBe(400);
      expect(openSpy).not.toHaveBeenCalled();
      const draft = {
        templateId: "template",
        termId: "term",
        revision: 1,
        term: scope.termLabel,
        applicableGroups: [WHOLE_TERM_ROSTER_GROUP],
        requirements: [
          {
            id: "manual",
            sourceId: "paper",
            label: "Paper verification",
            kind: "manual",
            manualVerification: true,
            verificationGuidance: "Inspect synthetic paper evidence",
          },
        ],
        signoffRoles: ["finance"],
      };
      const stagedConfig = await sendSetup("stage_configuration", { draft, expectedRevision: 0 });
      const approvedConfig = await sendSetup("approve_configuration", {
        revision: 1,
        draftDigest: stagedConfig.digest,
        confirmed: true,
      });
      expect(approvedConfig.template.sourcePlan.reviewedStudentIds).toEqual(["S-1"]);
      await sendSetup("publish_configuration", {
        revision: 1,
        approvedDigest: approvedConfig.digest,
        expectedActiveDigest: null,
        confirmed: true,
      });
      const plan = await sendSetup("plan_initialization");
      expect(plan.rosterRevision).toBe(1);
      expect(plan.studentIds).toEqual(["S-1"]);

      const initRequestId = "00000000-0000-4000-8000-000000000030";
      const initialized = await sendSetup("initialize", {
        requestId: initRequestId,
        plan,
        reviewedExactStudents: true,
        initializeEmptyCases: true,
      });
      expect(initialized.insertedCases).toBe(1);
      const cases = await db.query("select student_id,state from clearance_cases");
      expect(cases.rows).toHaveLength(1);
      expect(cases.rows[0].student_id).toBe("S-1");
      expect(cases.rows[0].state.signoffs).toEqual([]);
      expect(cases.rows[0].state.overrides).toEqual([]);

      // No-replay invariants: repeating confirm or reusing a staged handle never replays imports/audits.
      const reconfirmed = await postSettings(runtime2, {
        action: "confirm_roster",
        sessionKey,
        handle: handle1,
        digest: staged.body.result.digest,
        reviewedExactIds: true,
        confirmedImport: true,
      });
      expect(reconfirmed.response.status).toBe(200);
      expect(reconfirmed.body.result.status).toBe("applied");
      expect(reconfirmed.body.result.receipt.historicalReceipt).toBe(true);

      const reusedHandle = await postSettings(runtime2, {
        action: "stage_roster",
        sessionKey,
        handle: handle1,
        input: {
          termId: "term",
          rows: [{ studentId: "S-2", name: "Synthetic Two" }],
          resolutions: [],
        },
        attestations: [
          { row: 1, studentId: "S-2", evidenceReference: "Synthetic registrar roster verified" },
        ],
      });
      expect(reusedHandle.response.ok).toBe(false);

      // Missing clearance_roster_import_grants blocks confirm_roster while preserving audit/no-replay invariants.
      await db.query("delete from clearance_roster_import_grants where subject=$1", [actor]);
      const handle2 = "00000000-0000-4000-8000-000000000021";
      const secondInput = {
        termId: "term",
        rows: [{ studentId: "S-2", name: "Synthetic Two" }],
        resolutions: [],
      };
      const staged2 = await postSettings(runtime2, {
        action: "stage_roster",
        sessionKey,
        handle: handle2,
        input: secondInput,
        attestations: [
          { row: 1, studentId: "S-2", evidenceReference: "Synthetic registrar roster verified" },
        ],
      });
      expect(staged2.response.status, JSON.stringify(staged2.body)).toBe(200);
      expect(staged2.body.result.status).toBe("review");

      const blockedConfirm = await postSettings(runtime2, {
        action: "confirm_roster",
        sessionKey,
        handle: handle2,
        digest: staged2.body.result.digest,
        reviewedExactIds: true,
        confirmedImport: true,
      });
      expect(blockedConfirm.response.status).toBe(503);

      expect(
        (await db.query("select student_id from clearance_roster_identities order by student_id"))
          .rows,
      ).toEqual([{ student_id: "S-1" }]);
      expect(
        (await db.query("select student_id from clearance_roster_memberships where term_id='term'"))
          .rows,
      ).toEqual([{ student_id: "S-1" }]);
      expect((await db.query("select revision from clearance_roster_revision")).rows).toEqual([
        { revision: 1 },
      ]);
      expect(
        (await db.query("select count(*)::int as n from clearance_roster_plan_audit")).rows,
      ).toEqual([{ n: 2 }]);
      expect(
        (await db.query("select count(*)::int as n from clearance_roster_import_receipts")).rows,
      ).toEqual([{ n: 1 }]);
      expect(
        (await db.query("select count(*)::int as n from clearance_roster_import_audit")).rows,
      ).toEqual([{ n: 1 }]);
      expect(
        (
          await db.query(
            "select application from clearance_roster_recovery_journal where handle=$1",
            [handle2],
          )
        ).rows,
      ).toEqual([{ application: null }]);

      const stillPending = await postSettings(runtime2, { action: "reload", sessionKey });
      expect(stillPending.response.status).toBe(200);
      expect(stillPending.body.result.pendingHandles).toEqual([handle2]);
      const stillReview = await postSettings(runtime2, {
        action: "inspect_roster",
        sessionKey,
        handle: handle2,
      });
      expect(stillReview.response.status).toBe(200);
      expect(stillReview.body.result.status).toBe("review");

      // Restoring the explicit import grant allows confirming handle2 once without replay.
      await db.query("insert into clearance_roster_import_grants values($1,'term',true)", [actor]);
      const allowedConfirm = await postSettings(runtime2, {
        action: "confirm_roster",
        sessionKey,
        handle: handle2,
        digest: staged2.body.result.digest,
        reviewedExactIds: true,
        confirmedImport: true,
      });
      expect(allowedConfirm.response.status, JSON.stringify(allowedConfirm.body)).toBe(200);
      expect(allowedConfirm.body.result.status).toBe("applied");

      const replayBlocked = await postSettings(runtime2, {
        action: "confirm_roster",
        sessionKey,
        handle: handle2,
        digest: staged2.body.result.digest,
        reviewedExactIds: true,
        confirmedImport: true,
      });
      expect(replayBlocked.response.status).toBe(200);
      expect(replayBlocked.body.result.receipt.historicalReceipt).toBe(true);
      expect(
        (await db.query("select count(*)::int as n from clearance_roster_import_receipts")).rows,
      ).toEqual([{ n: 2 }]);
      expect(
        (await db.query("select count(*)::int as n from clearance_roster_import_audit")).rows,
      ).toEqual([{ n: 2 }]);
      await runtime1.close();
      await runtime2.close();
    } finally {
      await db.close();
    }
  }, 60_000);

  async function openMigratedRosterDb(
    primaryAccount: typeof account,
    extraTerms: Array<{ id: string; slug: string; name: string }> = [],
    options: { beforeMigration?: string } = {},
  ) {
    const { PGlite } = await import(/* @vite-ignore */ pgliteModule!);
    const db = new PGlite();
    await db.exec(`
create role anon;
create role authenticated;
create role service_role bypassrls;
grant usage on schema public to anon,authenticated,service_role;
create schema storage;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key,bucket_id text,name text,created_at timestamptz default now());`);
    const directory = new URL("../supabase/migrations/", import.meta.url);
    for (const file of readdirSync(directory)
      .filter(
        (name) =>
          name.endsWith(".sql") && (!options.beforeMigration || name < options.beforeMigration),
      )
      .sort()) {
      await db.exec(readFileSync(new URL(file, directory), "utf8"));
    }
    await db.exec("insert into councils(id,name) values('fte-ssc','Synthetic FTE SSC')");
    await db.query(
      "insert into admin_primary_accounts(id,council_id,username,password_hash) values($1,'fte-ssc',$2,$3)",
      [primaryAccount.primaryId, primaryAccount.username, primaryAccount.passwordHash],
    );
    await db.exec(
      "insert into academic_terms(id,council_id,slug,academic_year,name,starts_on,ends_on) values('term','fte-ssc','term','2026-2027','First Semester','2026-08-01','2026-12-20')",
    );
    for (const extra of extraTerms) {
      await db.query(
        "insert into academic_terms(id,council_id,slug,academic_year,name,starts_on,ends_on) values($1,'fte-ssc',$2,'2026-2027',$3,'2027-01-01','2027-05-20')",
        [extra.id, extra.slug, extra.name],
      );
    }
    await db.exec(`
revoke select on pg_catalog.pg_largeobject from public;
create role journey_operator login noinherit;
grant fte_clearance_operator to journey_operator;`);
    let busy = false;
    const pool = {
      connect: async () => {
        if (busy) throw Error("nested checkout");
        busy = true;
        return {
          query: async (sql: string, values?: readonly unknown[]) => {
            if (sql === "BEGIN") await db.exec("SET SESSION AUTHORIZATION journey_operator");
            const result = await db.query(sql, values as never);
            if (sql === "COMMIT" || sql === "ROLLBACK") {
              await db.exec("SET SESSION AUTHORIZATION postgres;RESET ROLE");
            }
            return result;
          },
          release: () => {
            busy = false;
          },
        };
      },
      close: async () => {},
    };
    return { db, pool };
  }

  async function postRosterSettings(
    runtime: ReturnType<typeof createRosterSettingsRuntime>,
    payload: Record<string, unknown>,
    headers: Record<string, string> = {
      "x-roster-profiles": "1",
      host: mocks.host,
      origin,
      "content-type": "application/json",
    },
  ) {
    const response = await runtime.handle(
      new Request(`${origin}/api/admin/settings/roster`, {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
      }),
    );
    return { response, body: await response.json() };
  }

  describe.skipIf(!jsdomModule)("mounted roster page with a signed officer session", () => {
    const officerId = "00000000-0000-4000-8000-000000000060";
    const officerActor = `officer:${officerId}`;
    const accountOrigin = "https://fixture-db.example.invalid";
    const endpoint = "/api/admin/settings/roster";
    const csv = "Student ID,Name\n23-1-90101,Synthetic One\n23-1-90102,Synthetic Two\n";
    const responses = new Map<string, number>();
    let db: Awaited<ReturnType<typeof openMigratedRosterDb>>["db"];
    let root: Root | undefined;
    let win: (Window & typeof globalThis) | undefined;
    let officerSections: string[];
    let revokeAfterStage = false;

    beforeEach(async () => {
      const opened = await openMigratedRosterDb(account);
      db = opened.db;
      mocks.pool = opened.pool;
      await db.query(
        `insert into admin_accounts(id,council_id,email,active,session_epoch,sections)
         values($1,'fte-ssc','roster-officer@example.invalid',true,1,'{dashboard}')`,
        [officerId],
      );
      revokeAfterStage = false;
      officerSections = ["dashboard"];
      const { rows: officerRows } = await db.query(
        `select id, council_id, email, active, session_epoch, created_at::text, updated_at::text
         from admin_accounts where id = $1`,
        [officerId],
      );
      const signingKey = "1".repeat(64);
      vi.stubEnv("NODE_ENV", "development");
      vi.stubEnv("LOCAL_ADMIN_SESSION_SECRET", signingKey);
      vi.stubEnv("SUPABASE_URL", accountOrigin);
      vi.stubEnv("SUPABASE_ANON_KEY", "synthetic-anon");
      vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic-service-role");
      vi.stubEnv("CLEARANCE_SETUP_ENABLED", "true");
      vi.stubEnv("CLEARANCE_SETUP_SCOPE", JSON.stringify(scope));
      vi.stubEnv("CLEARANCE_OPERATOR_DATABASE_URL", "postgres://synthetic-mounted-officer");
      mocks.jar.set(SECURE_SESSION_COOKIE, signOfficerSession(officerId, 1, signingKey));
      const accounts = await vi.importActual<typeof import("../src/server/admin/admin-accounts")>(
        "../src/server/admin/admin-accounts",
      );
      mocks.officer.mockImplementation(accounts.resolveOfficerLogoutSession);

      // Resolve current account sections and dispatch same-origin client requests in-process.
      vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
        if (
          url ===
          `${accountOrigin}/rest/v1/admin_accounts?id=eq.${officerId}&council_id=eq.fte-ssc&select=*&limit=1`
        ) {
          expect(init?.method).toBe("GET");
          return Response.json([{ ...officerRows[0], sections: officerSections }]);
        }
        expect(url).toBe(endpoint);
        const response = await post(init!);
        const action = JSON.parse(String(init?.body)).action;
        responses.set(action, response.status);
        if (action === "stage_roster" && response.ok && revokeAfterStage) {
          await db.query("update admin_accounts set sections='{dashboard}' where id=$1", [
            officerId,
          ]);
          officerSections = ["dashboard"];
        }
        return response;
      });
    }, 60_000);

    afterEach(async () => {
      await act(async () => root?.unmount());
      root = undefined;
      win?.close();
      win = undefined;
      responses.clear();
      vi.unstubAllGlobals();
      vi.stubEnv("CLEARANCE_SETUP_ENABLED", "");
      rosterSettingsRuntime();
      await db?.close();
      db = undefined;
    });

    function post(init: RequestInit) {
      const headers = new Headers(init.headers);
      headers.set("host", mocks.host);
      headers.set("origin", origin);
      return POST(new Request(`${origin}${endpoint}`, { ...init, headers }));
    }

    async function mountPage() {
      const element = await StudentRosterPage();
      const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
      const window = new JSDOM("<div id='roster'></div>", {
        url: `${origin}/admin/settings/roster`,
      }).window as Window & typeof globalThis;
      win = window;
      vi.stubGlobal("HTMLElement", window.HTMLElement);
      vi.stubGlobal("HTMLDialogElement", window.HTMLDialogElement);
      vi.stubGlobal("Node", window.Node);
      vi.stubGlobal("Element", window.Element);
      window.HTMLDialogElement.prototype.showModal = function () {
        this.open = true;
      };
      window.HTMLDialogElement.prototype.close = function () {
        this.open = false;
      };
      Object.defineProperty(window, "matchMedia", {
        value: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
        configurable: true,
      });
      vi.stubGlobal("window", window);
      vi.stubGlobal("self", window);
      vi.stubGlobal("document", window.document);
      vi.stubGlobal("navigator", window.navigator);
      vi.stubGlobal("sessionStorage", window.sessionStorage);
      vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
      const { createRoot } = await import("react-dom/client");
      const container = window.document.getElementById("roster")!;
      root = createRoot(container);
      await act(async () => root!.render(element));
      return container;
    }

    function findButton(container: HTMLElement, label: string) {
      const button = [...container.querySelectorAll("button")].find(
        (candidate) => candidate.textContent?.trim() === label,
      );
      expect(button, label).toBeDefined();
      expect(button!.matches(":disabled"), label).toBe(false);
      return button!;
    }

    async function awaitResponse(action: string, status: number) {
      await vi.waitFor(() => expect(responses.has(action), action).toBe(true), 5000);
      expect(responses.get(action), action).toBe(status);
    }

    async function readLedger() {
      const { rows: memberships } = await db.query(
        "select term_id,student_id from clearance_roster_memberships order by term_id,student_id",
      );
      const {
        rows: [{ revision }],
      } = await db.query("select revision::int as revision from clearance_roster_revision");
      const { rows: receipts } = await db.query(
        "select actor,term_id,revision::int,inserted_memberships from clearance_roster_import_receipts",
      );
      return { memberships, revision, receipts };
    }

    async function stageCsvThroughPage() {
      await db.query("update admin_accounts set sections='{dashboard,clearance}' where id=$1", [
        officerId,
      ]);
      officerSections = ["dashboard", "clearance"];
      const container = await mountPage();
      await act(async () => awaitResponse("bootstrap", 200));
      await act(async () => findButton(container, "Import list").click());
      const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!;
      expect(fileInput.matches(":disabled")).toBe(false);
      Object.defineProperty(fileInput, "files", { value: [new File([csv], "synthetic.csv")] });
      await act(async () => {
        const parsed = new Promise<void>((resolve) => {
          vi.spyOn(fileInput, "value", "set").mockImplementation(() => resolve());
        });
        fileInput.dispatchEvent(new win!.Event("change", { bubbles: true }));
        await parsed;
      });
      await act(async () => findButton(container, "Load 2 changes").click());
      await act(async () => {
        findButton(container, "Review and save (2)").click();
        await awaitResponse("preview_roster", 200);
      });
      const note = win!.document.querySelector<HTMLInputElement>(
        "dialog input:not([type=checkbox])",
      )!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(win!.HTMLInputElement.prototype, "value")!.set!.call(
          note,
          "Synthetic list",
        );
        note.dispatchEvent(new win!.Event("input", { bubbles: true }));
      });
      await act(async () =>
        win!.document.querySelector<HTMLInputElement>("dialog input[type=checkbox]")!.click(),
      );
      return container;
    }

    it("imports a CSV through the ordinary page and POST with the Clearance section", async () => {
      const container = await stageCsvThroughPage();
      await act(async () => {
        findButton(win!.document.body, "Save").click();
        await awaitResponse("stage_roster", 200);
        await awaitResponse("confirm_roster", 200);
        await awaitResponse("reload", 200);
      });
      expect(container.querySelector('[aria-label="Saved changes"]')?.textContent).toContain(
        "2 students added",
      );
      for (const [id, name] of [
        ["23-1-90101", "Synthetic One"],
        ["23-1-90102", "Synthetic Two"],
      ]) {
        const row = container.querySelector('[data-row="saved-' + id + '"]');
        expect(row?.querySelector("[data-column=studentId]")?.textContent).toContain(id);
        expect(row?.querySelector("[data-column=name]")?.textContent).toBe(name);
      }
      expect(await readLedger()).toEqual({
        memberships: [
          { term_id: "term", student_id: "23-1-90101" },
          { term_id: "term", student_id: "23-1-90102" },
        ],
        revision: 1,
        receipts: [{ actor: officerActor, term_id: "term", revision: 1, inserted_memberships: 2 }],
      });
    });

    it("denies the standalone page and a direct stage POST to an officer without Clearance", async () => {
      await expect(mountPage()).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
      expect(responses.size).toBe(0);
      const sessionKey = operatorSessionKey(
        { subject: officerActor, officerEpoch: 1, sessionScope: "a".repeat(64) },
        scope,
      );
      const response = await post({
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "stage_roster",
          sessionKey,
          handle: validHandle,
          input: {
            termId: "term",
            rows: [{ studentId: "23-1-90101", name: "Synthetic One" }],
            resolutions: [],
          },
          attestations: [{ row: 1, studentId: "23-1-90101", evidenceReference: "synthetic.csv" }],
        }),
      });
      expect(response.status).toBe(403);
      expectPrivacyHeaders(response);
      expect(await readLedger()).toEqual({ memberships: [], revision: 0, receipts: [] });
      expect(
        (await db.query("select count(*)::int as n from clearance_roster_plans")).rows,
      ).toEqual([{ n: 0 }]);
    });

    it("leaves memberships, revision and receipts unchanged when the signed officer loses import access before confirmation", async () => {
      const container = await stageCsvThroughPage();
      const stagedLedger = await readLedger();
      revokeAfterStage = true;
      await act(async () => {
        findButton(win!.document.body, "Save").click();
        await awaitResponse("stage_roster", 200);
        await awaitResponse("confirm_roster", 403);
      });
      expect(stagedLedger).toEqual({ memberships: [], revision: 0, receipts: [] });
      expect(await readLedger()).toEqual(stagedLedger);
      expect(container.querySelector('[aria-label="Applied roster import"]')).toBeNull();
      expect(container.textContent).toContain("could not be confirmed");
    });
  });

  it("saves term details only at confirmation and recovers the reviewed change without rewriting identity", async () => {
    const { db, pool } = await openMigratedRosterDb(account);
    mocks.pool = pool;
    const runtime = createRosterSettingsRuntime({
      connectionString: "postgres://synthetic-operator",
      scope,
    });
    try {
      const token = createAccountSession(account);
      const sessionScope = createHash("sha256").update(token).digest("hex");
      mocks.jar.set(SECURE_SESSION_COOKIE, token);
      for (const action of ["read", "configure"])
        await db.query(
          "insert into clearance_access_grants(subject,term_id,action) values($1,'term',$2)",
          [actor, action],
        );
      await db.query("insert into clearance_roster_import_grants values($1,'term',true)", [actor]);
      await db.exec(
        "insert into clearance_roster_identities(student_id,display_name) values('0007','Synthetic One'); insert into clearance_roster_memberships(term_id,student_id) values('term','0007')",
      );
      const boot = await postRosterSettings(runtime, { action: "bootstrap" });
      expect(boot.response.status).toBe(200);
      expect(boot.body.result.roster.profiles).toEqual({});
      const sessionKey = boot.body.sessionKey;
      const post = (action: string, data = {}) =>
        postRosterSettings(runtime, { action, sessionKey, ...data });
      const profile = { name: "Synthetic Ña", program: "BSEd", year: "3", archived: true };
      const input = {
        termId: "term",
        rows: [{ studentId: "0007", name: "Synthetic One" }],
        resolutions: [],
        details: { revision: 0, profiles: [profile], editing: [true] },
      };
      const preview = await post("preview_roster", { input });
      expect(preview.response.status).toBe(200);
      const handle = "00000000-0000-4000-8000-000000000771";
      const stage = {
        input: { ...input, expectedSourceDigest: preview.body.result.sourceDigest },
        handle,
        attestations: [{ row: 1, studentId: "0007", evidenceReference: "Synthetic register" }],
      };
      expect(
        (
          await post("stage_roster", {
            ...stage,
            input: {
              ...stage.input,
              details: { revision: 0, profiles: [{ ...profile, year: "4" }], editing: [true] },
            },
          })
        ).response.status,
      ).toBe(409);
      expect((await post("stage_roster", { ...stage, input })).response.status).toBe(400);
      for (const details of [
        { ...input.details, editing: [false] },
        { ...input.details, profiles: [{ ...profile, year: "x".repeat(25) }] },
      ]) {
        const invalid = await post("preview_roster", { input: { ...input, details } });
        expect(invalid.response.status).toBe(200);
        expect(invalid.body.result.reviewed[0]).toMatchObject({
          row: 1,
          status: "needs_review",
          problems: [details.editing[0] ? "invalid_profile" : "duplicate_import_id"],
        });
        expect(
          (
            await post("stage_roster", {
              ...stage,
              input: { ...input, details, expectedSourceDigest: invalid.body.result.sourceDigest },
            })
          ).response.status,
        ).toBe(403);
      }
      expect(
        (
          await db.query(
            "select has_table_privilege('fte_clearance_operator','public.clearance_roster_term_profiles','UPDATE') as direct_write,has_function_privilege('fte_clearance_operator','public.clearance_roster_read_base(text,text,bigint,uuid,text)','EXECUTE') as bypass",
          )
        ).rows,
      ).toEqual([{ direct_write: false, bypass: false }]);
      const draft = await post("stage_roster", stage);
      expect(draft.response.status).toBe(200);
      expect(draft.body.result.rows[0].profile).toEqual(profile);
      expect(await discoverHandlesViaSql(db, actor, sessionScope)).toEqual([handle]);
      expect(
        await callSetupReadViaSql(db, {
          actor,
          scope: sessionScope,
          epoch: 1,
          term: "term",
          handle,
          claims: operatorClaims(actor, sessionScope, 1, "term"),
        }),
      ).toEqual({
        status: "pending",
        handle,
        automaticRetryAllowed: false,
        receipt: { status: "unknown", automaticRetryAllowed: false },
      });
      expect((await post("inspect_roster", { handle })).body.result.rows).toEqual(
        draft.body.result.rows,
      );
      expect((await post("reload")).body.result.roster.profiles).toEqual({});
      const confirmation = {
        handle,
        digest: draft.body.result.digest,
        reviewedExactIds: true,
        confirmedImport: true,
      };
      const legacyHeaders = { host: mocks.host, origin, "content-type": "application/json" };
      for (const request of [
        { action: "inspect_roster", handle },
        { action: "confirm_roster", ...confirmation },
      ]) {
        const old = await postRosterSettings(runtime, { sessionKey, ...request }, legacyHeaders);
        expect(old.body.result).toMatchObject({ status: "pending", confirmationAllowed: false });
        expect(old.body.result.rows).toBeUndefined();
      }
      const rejected = await post("confirm_roster", { ...confirmation, digest: "0".repeat(64) });
      expect(rejected.response.status).toBe(403);
      expect((await post("reload")).body.result.roster.profiles).toEqual({});
      expect(
        (
          await db.query(
            "select count(*)::int as count from public.clearance_roster_import_receipts",
          )
        ).rows,
      ).toEqual([{ count: 0 }]);
      const applied = await post("confirm_roster", confirmation);
      expect(applied.body.result?.receipt).toMatchObject({ revision: 1, insertedMemberships: 0 });
      expect((await post("confirm_roster", confirmation)).body.result.receipt).toEqual(
        applied.body.result.receipt,
      );
      expect((await post("reload")).body.result.roster).toMatchObject({
        profiles: { "0007": profile },
        identities: input.rows,
        revision: 1,
      });
      expect((await post("preview_roster", { input })).response.status).toBe(409);
      expect(
        (
          await db.query(
            "select source_audit#>'{retainedRows,0,profile}' as profile from clearance_roster_import_audit",
          )
        ).rows,
      ).toEqual([{ profile }]);
      const shared = async () =>
        (await db.query("select public.admin_read_settings_roster('term',3000) as roster")).rows[0]
          .roster;
      const archived = await shared();
      expect(archived).toMatchObject({ rows: [], count: 0 });
      expect(archived.updatedAt).toBeTruthy();
      expect(
        (
          await db.query(
            "select has_function_privilege('authenticated','public.admin_read_settings_roster(text,integer)','execute') as officer,has_function_privilege('service_role','public.admin_read_settings_roster(text,integer)','execute') as service",
          )
        ).rows,
      ).toEqual([{ officer: false, service: true }]);
      const restored = { ...profile, archived: false };
      const additions = [
        { ...restored, name: "Synthetic Two" },
        { ...restored, name: "Excluded Student" },
        { ...restored, name: "Synthetic Three" },
      ];
      const mixed = {
        termId: "term",
        rows: [
          ...input.rows,
          { studentId: "0008", name: additions[0].name },
          { studentId: "0009", name: additions[1].name },
          { studentId: "", name: additions[2].name },
        ],
        resolutions: [],
        details: {
          revision: 1,
          profiles: [restored, ...additions],
          editing: [true, false, false, false],
        },
      };
      const baseline = await post("preview_roster", { input: mixed });
      expect(baseline.response.status).toBe(200);
      const reason = { reason: "Checked register", evidenceReference: "Synthetic source" };
      const corrected = {
        ...mixed,
        expectedSourceDigest: baseline.body.result.sourceDigest,
        resolutions: [
          { row: 3, action: "exclude", ...reason },
          { row: 4, action: "correct_id", studentId: "0010", ...reason },
        ],
      };
      expect(
        (
          await post("preview_roster", {
            input: {
              ...corrected,
              resolutions: [{ row: 4, action: "correct_id", studentId: "0007", ...reason }],
            },
          })
        ).body.result.reviewed.find((row: { row: number }) => row.row === 4).problems,
      ).toContain("duplicate_import_id");
      expect((await post("preview_roster", { input: corrected })).body.result.unresolvedCount).toBe(
        0,
      );
      const secondHandle = "00000000-0000-4000-8000-000000000772";
      const staged = await post("stage_roster", {
        handle: secondHandle,
        input: corrected,
        attestations: ["0007", "0008", "0010"].map((studentId, index) => ({
          row: [1, 2, 4][index],
          studentId,
          evidenceReference: reason.evidenceReference,
        })),
      });
      expect(staged.response.status).toBe(200);
      expect((await post("reload")).body.result.roster.profiles).toEqual({ "0007": profile });
      const approved = await post("confirm_roster", {
        ...confirmation,
        handle: secondHandle,
        digest: staged.body.result.digest,
      });
      expect(approved.body.result.receipt).toMatchObject({ revision: 2, insertedMemberships: 2 });
      expect((await post("reload")).body.result.roster.profiles).toEqual({
        "0007": restored,
        "0008": additions[0],
        "0010": additions[2],
      });
      const active = await shared();
      expect(active).toMatchObject({
        count: 3,
        rows: [
          { studentId: "0007", name: restored.name },
          { studentId: "0008", name: additions[0].name },
          { studentId: "0010", name: additions[2].name },
        ],
      });
      expect(active.updatedAt).not.toEqual(archived.updatedAt);
      expect(
        (
          await db.query(
            "select display_name from clearance_roster_identities where student_id='0007'",
          )
        ).rows,
      ).toEqual([{ display_name: "Synthetic One" }]);
    } finally {
      await runtime.close();
      await db.close();
    }
  }, 60000);

  it("matches a registrar list, protects cross-term names and expires abandoned reviews under the journal lock", async () => {
    const primaryId = "00000000-0000-4000-8000-000000000084";
    const user = { ...account, primaryId, username: "other-term-registrar" };
    mocks.primary.mockResolvedValue([user]);
    const { db, pool } = await openMigratedRosterDb(user, [
      { id: "other-term", slug: "other-term", name: "Second Semester" },
    ]);
    mocks.pool = pool;
    mocks.jar.set(SECURE_SESSION_COOKIE, createAccountSession(user));
    const runtime = createRosterSettingsRuntime({
      connectionString: "postgres://synthetic-operator",
      scope,
    });
    try {
      await db.exec(`
insert into clearance_roster_identities(student_id,display_name) values ('001','Earlier verified name'),('002','Current name'),('003','Unchanged');
insert into clearance_roster_memberships(term_id,student_id) values ('other-term','001'),('term','002'),('term','003');
insert into clearance_roster_term_profiles(term_id,student_id,profile) values ('other-term','001','{"name":"Corrected Ñ","program":"BEEd","year":"1","archived":false}');
`);
      const boot = await postRosterSettings(runtime, { action: "bootstrap" });
      expect(boot.response.status).toBe(200);
      const sessionKey = boot.body.sessionKey;
      const post = (action: string, data = {}) =>
        postRosterSettings(runtime, { action, sessionKey, ...data });
      const matched = reconcile(
        savedRows(boot.body.result.roster),
        [
          { studentId: "003", name: "Unchanged" },
          { studentId: "002", name: "Current corrected" },
          { studentId: "001", name: "Corrected Ñ" },
          { studentId: "004", name: "New" },
        ],
        true,
      );
      expect(matched).toMatchObject({ added: 2, updated: 1, unchanged: 1, missing: 0 });
      let index = 0;
      const changes = materialize(matched.updates, () => makeRow("entry-" + ++index));
      const input = { termId: "term", ...mapChanges(changes, 0), resolutions: [] };
      input.rows[1].name += "\u00a0";
      const preview = await post("preview_roster", { input });
      expect(preview.body.result.reviewed[1]).toMatchObject({
        row: 2,
        problems: ["verified_name_conflict"],
        status: "needs_review",
      });
      expect(JSON.stringify(preview.body)).not.toContain("Earlier verified name");
      const expectedSourceDigest = preview.body.result.sourceDigest;
      const handle = "00000000-0000-4000-8000-000000007721";
      const attestations = changes.map((row, i) => ({
        row: i + 1,
        studentId: row.studentId,
        evidenceReference: "Synthetic register",
      }));
      expect(
        (
          await post("stage_roster", {
            handle,
            attestations,
            input: { ...input, expectedSourceDigest },
          })
        ).response.status,
      ).toBe(403);
      const decision = {
        row: 2,
        action: "same_student",
        reason: "Checked registrar correction",
        evidenceReference: "Synthetic register",
      };
      const reviewed = { ...input, expectedSourceDigest, resolutions: [decision] };
      expect(
        (
          await post("preview_roster", {
            input: { ...reviewed, resolutions: [{ ...decision, reason: "" }] },
          })
        ).response.status,
      ).toBe(400);
      const corrected = {
        ...reviewed,
        resolutions: [{ ...decision, studentId: "005" }],
      };
      const unneeded = await post("preview_roster", { input: corrected });
      expect(unneeded.response.status).toBe(200);
      expect(unneeded.body.result.reviewed[1]).toMatchObject({
        row: 2,
        status: "needs_review",
        problems: ["same_student_unneeded"],
      });
      expect(
        (await post("stage_roster", { handle, attestations, input: corrected })).response.status,
      ).toBe(403);
      expect((await post("preview_roster", { input: reviewed })).body.result.unresolvedCount).toBe(
        0,
      );
      const draft = await post("stage_roster", { handle, attestations, input: reviewed });
      expect(draft.response.status).toBe(200);
      expect(draft.body.result.rows[1]).toMatchObject({
        studentId: "001",
        name: "Corrected Ñ",
        profile: { name: "Corrected Ñ" },
      });
      expect(JSON.stringify(draft.body)).not.toContain("Earlier verified name");
      const rawId = (
        await db.query(
          "select stage_id::text as id from clearance_roster_recovery_journal where handle=$1",
          [handle],
        )
      ).rows[0].id;
      await expect(
        withClearanceOperatorTransaction(
          pool,
          async () => ({ subject: "primary:" + primaryId, primaryEpoch: 1 }),
          {
            actor: "primary:" + primaryId,
            termId: "term",
            sessionScope: createHash("sha256")
              .update(mocks.jar.get(SECURE_SESSION_COOKIE)!)
              .digest("hex"),
          },
          (c) =>
            c.query("select public.clearance_recover_roster_plan($1,'term',$2)", [
              "primary:" + primaryId,
              rawId,
            ]),
        ),
      ).rejects.toMatchObject({ status: 503 });
      expect(JSON.stringify((await post("inspect_roster", { handle })).body)).not.toContain(
        "Earlier verified name",
      );
      const confirmation = {
        handle,
        digest: draft.body.result.digest,
        reviewedExactIds: true,
        confirmedImport: true,
      };
      expect((await post("confirm_roster", confirmation)).body.result.receipt).toMatchObject({
        revision: 1,
        insertedIdentities: 1,
        insertedMemberships: 2,
      });
      expect(
        (
          await db.query(
            "select source_audit#>'{decisions,0}' as decision,source_audit#>>'{retainedRows,1,input,name}' as verified from clearance_roster_import_audit",
          )
        ).rows[0],
      ).toMatchObject({ decision, verified: "Earlier verified name" });
      const refreshed = (await post("reload")).body.result.roster;
      expect(refreshed.profiles["001"].name).toBe("Corrected Ñ");
      expect(refreshed.profiles["002"].name).toBe("Current corrected");
      const update = {
        termId: "term",
        rows: [{ studentId: "002", name: "Current name" }],
        details: {
          revision: 1,
          editing: [true],
          profiles: [{ ...refreshed.profiles["002"], year: "3" }],
        },
        resolutions: [],
      };
      const check = await post("preview_roster", { input: update });
      const stageAgain = async (handle: string) =>
        post("stage_roster", {
          handle,
          input: { ...update, expectedSourceDigest: check.body.result.sourceDigest },
          attestations: attestations.slice(0, 1),
        });
      const abandon = "00000000-0000-4000-8000-000000007722";
      const staged = await stageAgain(abandon);
      const abandoned = { handle: abandon, digest: staged.body.result.digest };
      expect((await post("abandon_roster", abandoned)).body.result.status).toBe("expired");
      expect(
        (await post("confirm_roster", { ...confirmation, ...abandoned })).body.result.status,
      ).toBe("expired");
      expect((await post("reload")).body.result.pendingHandles).toEqual([]);
      // PGlite serializes connections. Interleave the term delete between stage and confirm.
      const stale = "00000000-0000-4000-8000-000000007723";
      const interrupted = await stageAgain(stale);
      expect(interrupted.response.status).toBe(200);
      await db.exec("set role service_role");
      const removed = await db.query(
        "select public.admin_hard_delete('term','other-term',null,(select updated_at from academic_terms where id='other-term'),'fixture','Fixture deletion reason') as result",
      );
      await db.exec("reset role");
      expect(
        (
          await post("confirm_roster", {
            ...confirmation,
            handle: stale,
            digest: interrupted.body.result.digest,
          })
        ).response.status,
      ).toBe(503);
      expect((await post("inspect_roster", { handle: stale })).body.result.status).toBe("review");
      expect((await post("reload")).body.result.roster.profiles["002"].year).toBe("");
      await db.exec("set role service_role");
      await db.query("select public.admin_trash_restore($1,'fixture')", [
        removed.rows[0].result.trashId,
      ]);
      await db.exec("reset role");
      expect(
        (
          await db.query(
            "select profile->>'name' as name from clearance_roster_term_profiles where term_id='other-term'",
          )
        ).rows,
      ).toEqual([{ name: "Corrected Ñ" }]);
    } finally {
      await runtime.close();
      await db.close();
    }
  }, 60000);
  it("previews, stages, and confirms 5,000 students in batches of up to 2,000 through migrated SQL", async () => {
    const { db, pool } = await openMigratedRosterDb(account);
    mocks.pool = pool;
    const runtime = createRosterSettingsRuntime({
      connectionString: "postgres://synthetic-operator",
      scope,
    });
    try {
      for (const action of ["read", "configure"]) {
        await db.query(
          "insert into clearance_access_grants(subject,term_id,action) values($1,'term',$2)",
          [actor, action],
        );
      }
      await db.query("insert into clearance_roster_import_grants values($1,'term',true)", [actor]);
      mocks.jar.set(SECURE_SESSION_COOKIE, createAccountSession(account));
      const boot = await postRosterSettings(runtime, { action: "bootstrap" });
      expect(boot.response.status).toBe(200);
      const sessionKey = boot.body.sessionKey as string;

      let imported = 0;
      for (const count of [2000, 2000, 1000]) {
        const handle = `00000000-0000-4000-8000-${String(imported + 1).padStart(12, "0")}`;
        const rows = Array.from({ length: count }, (_, i) => ({
          studentId: `S-${imported + i + 1}`,
          name: `Synthetic student ${imported + i + 1}`,
        }));
        const input = { termId: "term", rows, resolutions: [] };
        const preview = await postRosterSettings(runtime, {
          action: "preview_roster",
          sessionKey,
          input,
        });
        expect(preview.response.status, preview.body.error).toBe(200);
        expect(preview.body.result).toMatchObject({ candidateCount: count, unresolvedCount: 0 });
        const stage = await postRosterSettings(runtime, {
          action: "stage_roster",
          sessionKey,
          handle,
          input: { ...input, expectedSourceDigest: preview.body.result.sourceDigest },
          attestations: rows.map(({ studentId }, index) => ({
            row: index + 1,
            studentId,
            evidenceReference: "Synthetic enrollment list",
          })),
        });
        expect(stage.response.status, `Stage ${count} students: ${stage.body.error ?? ""}`).toBe(
          200,
        );
        expect(stage.body.result).toMatchObject({
          status: "review",
          newMemberships: count,
        });
        expect(stage.body.result).not.toHaveProperty("newIdentities");
        expect(stage.body.result.rows).toHaveLength(count);
        expect(stage.body.result.rows.at(-1)).toMatchObject({
          sourceRow: count,
          studentId: `S-${imported + count}`,
        });
        const confirm = await postRosterSettings(runtime, {
          action: "confirm_roster",
          sessionKey,
          handle,
          digest: stage.body.result.digest,
          reviewedExactIds: true,
          confirmedImport: true,
        });
        expect(confirm.response.status, confirm.body.error).toBe(200);
        expect(confirm.body.result).toMatchObject({
          status: "applied",
          receipt: { insertedIdentities: count, insertedMemberships: count },
        });
        imported += count;
      }
      const reloaded = await postRosterSettings(runtime, { action: "reload", sessionKey });
      expect(reloaded.response.status, reloaded.body.error).toBe(200);
      expect(reloaded.body.result.roster.memberships).toHaveLength(5000);
      const rows = Array.from({ length: 2000 }, (_, i) => ({
        studentId: "S-" + (i + 1),
        name: "Synthetic student " + (i + 1),
      }));
      const details = {
        revision: reloaded.body.result.roster.revision,
        editing: rows.map(() => true),
        profiles: rows.map(({ name }) => ({ name, program: "BSEd", year: "2", archived: false })),
      };
      const input = { termId: "term", rows, details, resolutions: [] };
      const preview = await postRosterSettings(runtime, {
        action: "preview_roster",
        sessionKey,
        input,
      });
      expect(preview.body.result).toMatchObject({ unresolvedCount: 0, candidateCount: 2000 });
      const handle = "00000000-0000-4000-8000-000000009999";
      const edited = await postRosterSettings(runtime, {
        action: "stage_roster",
        sessionKey,
        handle,
        input: { ...input, expectedSourceDigest: preview.body.result.sourceDigest },
        attestations: rows.map(({ studentId }, i) => ({
          row: i + 1,
          studentId,
          evidenceReference: "Synthetic register",
        })),
      });
      expect(edited.response.status).toBe(200);
      const applied = await postRosterSettings(runtime, {
        action: "confirm_roster",
        sessionKey,
        handle,
        digest: edited.body.result.digest,
        reviewedExactIds: true,
        confirmedImport: true,
      });
      expect(applied.body.result).toMatchObject({
        status: "applied",
        receipt: { insertedIdentities: 0, insertedMemberships: 0 },
      });
      expect(
        (
          await db.query(
            "select count(*)::int as n from clearance_roster_term_profiles where profile->>'year'='2'",
          )
        ).rows,
      ).toEqual([{ n: 2000 }]);
    } finally {
      await runtime.close();
      await db.close();
    }
  }, 120_000);

  it("handles preview_roster with ids = [] (missing_id and payment_id_incompatible), correct_id and exclude resolutions, stale digest (409), and missing reason (400)", async () => {
    const testPrimaryId = "00000000-0000-4000-8000-000000000013";
    const testActor = `primary:${testPrimaryId}`;
    const testAccount = { ...account, primaryId: testPrimaryId, username: "preview-primary" };
    mocks.primary.mockResolvedValue([testAccount]);
    const { db, pool } = await openMigratedRosterDb(testAccount);
    try {
      for (const action of ["read", "configure"]) {
        await db.query(
          "insert into clearance_access_grants(subject,term_id,action) values($1,'term',$2)",
          [testActor, action],
        );
      }
      await db.query("insert into clearance_roster_import_grants values($1,'term',true)", [
        testActor,
      ]);
      mocks.pool = pool;
      mocks.jar.set(SECURE_SESSION_COOKIE, createAccountSession(testAccount));

      const runtime = createRosterSettingsRuntime({
        connectionString: "postgres://synthetic-operator",
        scope,
      });

      const boot = await postRosterSettings(runtime, { action: "bootstrap" });
      expect(boot.response.status).toBe(200);
      const sessionKey = boot.body.sessionKey as string;

      // Blank ID -> missing_id, dot ID "26.0001" -> payment_id_incompatible => ids.length === 0 in readDirectory
      const rawRows = [
        { studentId: "", name: "Blank Id Student" },
        { studentId: "26.0001", name: "Dot Id Student" },
      ];
      const initialPreview = await postRosterSettings(runtime, {
        action: "preview_roster",
        sessionKey,
        input: { termId: "term", rows: rawRows, resolutions: [] },
      });
      expect(initialPreview.response.status, JSON.stringify(initialPreview.body)).toBe(200);
      expect(initialPreview.body.result.mode).toBe("preview_only");
      expect(initialPreview.body.result.unresolvedCount).toBe(2);
      expect(initialPreview.body.result.candidateCount).toBe(0);
      expect(initialPreview.body.result.baseline[0].problems).toContain("missing_id");
      expect(initialPreview.body.result.baseline[1].problems).toContain("payment_id_incompatible");
      const sourceDigest = initialPreview.body.result.sourceDigest as string;

      // Missing reason -> 400
      const missingReason = await postRosterSettings(runtime, {
        action: "preview_roster",
        sessionKey,
        input: {
          termId: "term",
          rows: rawRows,
          expectedSourceDigest: sourceDigest,
          resolutions: [
            {
              row: 2,
              action: "correct_id",
              studentId: "26-0001",
              reason: "   ",
              evidenceReference: "Registrar card #26-0001",
            },
          ],
        },
      });
      expect(missingReason.response.status).toBe(400);
      expect(missingReason.body).toEqual({
        error:
          "Roster request failed validation. Review the student rows, corrections, and reasons.",
      });

      // Invalid corrected ID: blank corrected ID -> 400; non-payment-compatible corrected ID -> 200 unresolvedCount > 0 (unstageable)
      const blankCorrectedId = await postRosterSettings(runtime, {
        action: "preview_roster",
        sessionKey,
        input: {
          termId: "term",
          rows: rawRows,
          expectedSourceDigest: sourceDigest,
          resolutions: [
            {
              row: 2,
              action: "correct_id",
              studentId: "   ",
              reason: "Attempt blank correction",
              evidenceReference: "Registrar card",
            },
          ],
        },
      });
      expect(blankCorrectedId.response.status).toBe(400);

      const incompatibleCorrectedId = await postRosterSettings(runtime, {
        action: "preview_roster",
        sessionKey,
        input: {
          termId: "term",
          rows: rawRows,
          expectedSourceDigest: sourceDigest,
          resolutions: [
            {
              row: 1,
              action: "exclude",
              reason: "Blank row",
              evidenceReference: "CSV row 1",
            },
            {
              row: 2,
              action: "correct_id",
              studentId: "26.0002",
              reason: "Still incompatible ID",
              evidenceReference: "Registrar card",
            },
          ],
        },
      });
      expect(incompatibleCorrectedId.response.status).toBe(200);
      expect(incompatibleCorrectedId.body.result.unresolvedCount).toBe(1);
      expect(incompatibleCorrectedId.body.result.reviewed[0].problems).toContain(
        "payment_id_incompatible",
      );
      const unresolvedStage = await postRosterSettings(runtime, {
        action: "stage_roster",
        sessionKey,
        handle: "00000000-0000-4000-8000-000000000600",
        input: {
          termId: "term",
          rows: rawRows,
          expectedSourceDigest: sourceDigest,
          resolutions: [
            {
              row: 1,
              action: "exclude",
              reason: "Blank row",
              evidenceReference: "CSV row 1",
            },
            {
              row: 2,
              action: "correct_id",
              studentId: "26.0002",
              reason: "Still incompatible ID",
              evidenceReference: "Registrar card",
            },
          ],
        },
        attestations: [{ row: 2, studentId: "26.0002", evidenceReference: "Registrar card" }],
      });
      expect(unresolvedStage.response.status).toBe(403);
      expect(
        (await db.query("select count(*)::int as n from clearance_roster_plans")).rows,
      ).toEqual([{ n: 0 }]);

      // Stale expectedSourceDigest -> 409
      const staleDigest = await postRosterSettings(runtime, {
        action: "preview_roster",
        sessionKey,
        input: {
          termId: "term",
          rows: rawRows,
          expectedSourceDigest: "f".repeat(64),
          resolutions: [
            {
              row: 1,
              action: "exclude",
              reason: "Blank row",
              evidenceReference: "CSV row 1",
            },
            {
              row: 2,
              action: "correct_id",
              studentId: "26-0001",
              reason: "Normalized dot separator",
              evidenceReference: "Registrar card #26-0001",
            },
          ],
        },
      });
      expect(staleDigest.response.status).toBe(409);
      expect(staleDigest.body).toEqual({
        error: "Roster source or directory changed. Preview again before staging.",
      });

      // Valid exclude + valid correct_id ("26-0001") -> 200 with unresolvedCount: 0, then stage & confirm
      const resolvedInput = {
        termId: "term",
        rows: rawRows,
        expectedSourceDigest: sourceDigest,
        resolutions: [
          {
            row: 1,
            action: "exclude",
            reason: "Blank row in source",
            evidenceReference: "CSV row 1",
          },
          {
            row: 2,
            action: "correct_id",
            studentId: "26-0001",
            reason: "Normalized dot separator",
            evidenceReference: "Registrar card #26-0001",
          },
        ],
      };
      const resolvedPreview = await postRosterSettings(runtime, {
        action: "preview_roster",
        sessionKey,
        input: resolvedInput,
      });
      expect(resolvedPreview.response.status, JSON.stringify(resolvedPreview.body)).toBe(200);
      expect(resolvedPreview.body.result.unresolvedCount).toBe(0);
      expect(resolvedPreview.body.result.candidateCount).toBe(1);
      expect(resolvedPreview.body.result.excludedRows).toEqual([1]);
      expect(resolvedPreview.body.result.reviewed).toMatchObject([
        { row: 2, normalizedId: "26-0001", status: "new_id_candidate" },
      ]);

      const resolvedHandle = "00000000-0000-4000-8000-000000000601";
      const staged = await postRosterSettings(runtime, {
        action: "stage_roster",
        sessionKey,
        handle: resolvedHandle,
        input: resolvedInput,
        attestations: [
          { row: 2, studentId: "26-0001", evidenceReference: "Registrar card #26-0001" },
        ],
      });
      expect(staged.response.status, JSON.stringify(staged.body)).toBe(200);
      expect(staged.body.result.rows).toEqual([
        { sourceRow: 2, studentId: "26-0001", name: "Dot Id Student" },
      ]);

      const confirmed = await postRosterSettings(runtime, {
        action: "confirm_roster",
        sessionKey,
        handle: resolvedHandle,
        digest: staged.body.result.digest,
        reviewedExactIds: true,
        confirmedImport: true,
      });
      expect(confirmed.response.status).toBe(200);
      expect(confirmed.body.result.status).toBe("applied");
      expect((await db.query("select student_id from clearance_roster_identities")).rows).toEqual([
        { student_id: "26-0001" },
      ]);
      await runtime.close();
    } finally {
      await db.close();
    }
  }, 60_000);

  it("discovers handles without reading draft payloads and excludes other-term and expired drafts", async () => {
    const testPrimaryId = "00000000-0000-4000-8000-000000000011";
    const testActor = `primary:${testPrimaryId}`;
    const testAccount = { ...account, primaryId: testPrimaryId, username: "paging-primary" };
    mocks.primary.mockResolvedValue([testAccount]);
    const { db, pool } = await openMigratedRosterDb(testAccount, [
      { id: "other-term", slug: "other-term", name: "Second Semester" },
    ]);
    try {
      for (const term of ["term", "other-term"]) {
        for (const action of ["read", "configure"]) {
          await db.query(
            "insert into clearance_access_grants(subject,term_id,action) values($1,$2,$3)",
            [testActor, term, action],
          );
        }
      }
      mocks.pool = pool;
      mocks.jar.set(SECURE_SESSION_COOKIE, createAccountSession(testAccount));

      const runtimeTerm = createRosterSettingsRuntime({
        connectionString: "postgres://synthetic-operator",
        scope,
      });
      const runtimeOther = createRosterSettingsRuntime({
        connectionString: "postgres://synthetic-operator",
        scope: { ...scope, termId: "other-term", termLabel: "Second Semester AY 2026-2027" },
      });

      const termBoot = await postRosterSettings(runtimeTerm, { action: "bootstrap" });
      const otherBoot = await postRosterSettings(runtimeOther, { action: "bootstrap" });
      expect(termBoot.response.status).toBe(200);
      expect(otherBoot.response.status).toBe(200);
      const termSessionKey = termBoot.body.sessionKey as string;
      const otherSessionKey = otherBoot.body.sessionKey as string;

      const activeHandles = Array.from(
        { length: 25 },
        (_, idx) => `00000000-0000-4000-8000-${String(1001 + idx).padStart(12, "0")}`,
      );
      const otherTermHandle = "00000000-0000-4000-8000-000000001000";
      const expiredHandle = "00000000-0000-4000-8000-000000001026";

      for (const handle of activeHandles) {
        const res = await postRosterSettings(runtimeTerm, {
          action: "stage_roster",
          sessionKey: termSessionKey,
          handle,
          input: {
            termId: "term",
            rows: [{ studentId: "S-1", name: "Synthetic One" }],
            resolutions: [],
          },
          attestations: [{ row: 1, studentId: "S-1", evidenceReference: "Paged handle check" }],
        });
        expect(res.response.status, JSON.stringify(res.body)).toBe(200);
      }

      const stagedOther = await postRosterSettings(runtimeOther, {
        action: "stage_roster",
        sessionKey: otherSessionKey,
        handle: otherTermHandle,
        input: {
          termId: "other-term",
          rows: [{ studentId: "S-1", name: "Synthetic One" }],
          resolutions: [],
        },
        attestations: [{ row: 1, studentId: "S-1", evidenceReference: "Other term handle" }],
      });
      expect(stagedOther.response.status, JSON.stringify(stagedOther.body)).toBe(200);

      const stagedExpired = await postRosterSettings(runtimeTerm, {
        action: "stage_roster",
        sessionKey: termSessionKey,
        handle: expiredHandle,
        input: {
          termId: "term",
          rows: [{ studentId: "S-1", name: "Synthetic One" }],
          resolutions: [],
        },
        attestations: [{ row: 1, studentId: "S-1", evidenceReference: "Expired handle" }],
      });
      expect(stagedExpired.response.status, JSON.stringify(stagedExpired.body)).toBe(200);

      // Satisfy check (expires_at > created_at) while placing expires_at 1 hour in the past.
      await db.query(
        `update clearance_roster_plans p
         set created_at = now() - interval '25 hours',
             expires_at = now() - interval '1 hour'
         from clearance_roster_recovery_journal j
         where j.handle = $1
           and p.actor = j.actor
           and p.term_id = j.term_id
           and p.request_id = j.stage_id::text`,
        [expiredHandle],
      );

      // A payload that cannot be parsed must not prevent metadata discovery.
      await db.query(
        `update clearance_roster_plans p set payload_text = 'not JSON'
         from clearance_roster_recovery_journal j
         where j.handle = $1
           and p.actor = j.actor and p.term_id = j.term_id and p.request_id = j.stage_id::text`,
        [activeHandles[0]],
      );

      const runtimeFresh = createRosterSettingsRuntime({
        connectionString: "postgres://synthetic-operator",
        scope,
      });
      const bootAfter = await postRosterSettings(runtimeFresh, { action: "bootstrap" });
      expect(bootAfter.response.status, JSON.stringify(bootAfter.body)).toBe(200);
      expect(bootAfter.body.result.pendingHandles).toEqual(activeHandles);
      expect(bootAfter.body.result.pendingHandles).not.toContain(otherTermHandle);
      expect(bootAfter.body.result.pendingHandles).not.toContain(expiredHandle);

      const reloadAfter = await postRosterSettings(runtimeFresh, {
        action: "reload",
        sessionKey: bootAfter.body.sessionKey,
      });
      expect(reloadAfter.response.status).toBe(200);
      expect(reloadAfter.body.result.pendingHandles).toEqual(activeHandles);

      const corruptInspect = await postRosterSettings(runtimeFresh, {
        action: "inspect_roster",
        sessionKey: bootAfter.body.sessionKey,
        handle: activeHandles[0],
      });
      expect(corruptInspect.response.status).toBe(503);

      const expiredInspect = await postRosterSettings(runtimeFresh, {
        action: "inspect_roster",
        sessionKey: bootAfter.body.sessionKey,
        handle: expiredHandle,
      });
      expect(expiredInspect.response.status).toBe(200);
      expect(expiredInspect.body.result).toEqual({
        status: "expired",
        automaticRetryAllowed: false,
        confirmationAllowed: false,
      });

      await runtimeTerm.close();
      await runtimeOther.close();
      await runtimeFresh.close();
    } finally {
      await db.close();
    }
  }, 60_000);

  const operatorClaims = (
    actorId: string,
    sessionScope: string,
    epoch = 1,
    termId = "term",
  ): Record<string, unknown> => ({
    role: "authenticated",
    sub: actorId,
    clearance_subject: actorId,
    clearance_session_epoch: String(epoch),
    clearance_term: termId,
    clearance_recovery_scope: sessionScope,
  });

  async function callSetupReadViaSql(
    db: Awaited<ReturnType<typeof openMigratedRosterDb>>["db"],
    p: {
      actor: string | null;
      scope: string | null;
      epoch: number | null;
      handle: string | null;
      term: string | null;
      claims: Record<string, unknown> | null;
    },
  ) {
    await db.exec("SET SESSION AUTHORIZATION journey_operator; BEGIN");
    try {
      await db.exec("SET LOCAL ROLE fte_clearance_operator");
      await db.query("SELECT set_config('request.jwt.claims', $1, true)", [
        p.claims === null ? "" : JSON.stringify(p.claims),
      ]);
      const res = await db.query(
        "SELECT public.clearance_roster_setup_read($1::text,$2::text,$3::bigint,$4::uuid,$5::text) AS result",
        [p.actor, p.scope, p.epoch, p.handle, p.term],
      );
      return (res.rows[0] as { result: unknown }).result;
    } finally {
      await db.exec("ROLLBACK; SET SESSION AUTHORIZATION postgres; RESET ROLE");
    }
  }

  const discoverHandlesViaSql = (
    db: Awaited<ReturnType<typeof openMigratedRosterDb>>["db"],
    actorId: string,
    sessionScope: string,
    termId = "term",
  ) =>
    callSetupReadViaSql(db, {
      actor: actorId,
      scope: sessionScope,
      epoch: 1,
      handle: null,
      term: termId,
      claims: operatorClaims(actorId, sessionScope, 1, termId),
    }) as Promise<string[]>;

  async function claimDraftViaSql(
    pool: Awaited<ReturnType<typeof openMigratedRosterDb>>["pool"],
    actor: string,
    sessionScope: string,
    handle: string,
    planId: string,
    digest: string,
  ) {
    return withClearanceOperatorTransaction(
      pool,
      async () => ({ subject: actor, primaryEpoch: 1 }),
      { actor, termId: "term", sessionScope },
      async (c) => {
        const sql =
          "SELECT public.clearance_roster_journal($1::text,$2::text,$3::bigint,$4,$5::jsonb) AS result";
        const run = (op: string, body: unknown) =>
          c.query(sql, [actor, sessionScope, 1, op, JSON.stringify(body)]);
        const record = (await run("read", { handle })).rows[0].result as {
          termId: string;
          applicationId: string;
        };
        const request = { termId: record.termId, requestId: record.applicationId, planId, digest };
        return (await run("claim", { handle, record, request })).rows[0].result;
      },
    );
  }

  it("enforces SQL draft discovery limit at 4,999 active handles and fails closed on the 5,000th", async () => {
    const testPrimaryId = "00000000-0000-4000-8000-000000000018";
    const testActor = `primary:${testPrimaryId}`;
    const testAccount = { ...account, primaryId: testPrimaryId, username: "limit-primary" };
    mocks.primary.mockResolvedValue([testAccount]);
    const { db, pool } = await openMigratedRosterDb(testAccount, [
      { id: "other-term", slug: "other-term", name: "Second Semester" },
    ]);
    try {
      for (const term of ["term", "other-term"]) {
        for (const action of ["read", "configure"]) {
          await db.query(
            "insert into clearance_access_grants(subject,term_id,action) values($1,$2,$3)",
            [testActor, term, action],
          );
        }
      }
      mocks.pool = pool;
      const token = createAccountSession(testAccount);
      const sessionScope = createHash("sha256").update(token).digest("hex");
      mocks.jar.set(SECURE_SESSION_COOKIE, token);

      // Seed 4,999 active unresolved drafts for 'term' plus 3 non-qualifying drafts (total 5,002).
      await db.query(
        `insert into public.clearance_roster_plans (actor, term_id, request_id, payload_text, payload_digest)
         select $1, 'term', ('00000000-0000-4000-8200-' || lpad(n::text, 12, '0')), '{}', repeat('a', 64)
         from generate_series(1, 4999) as n`,
        [testActor],
      );
      await db.query(
        `insert into public.clearance_roster_recovery_journal
           (handle, actor, session_scope, epoch, term_id, stage_id, application_id)
         select
           ('00000000-0000-4000-8100-' || lpad(n::text, 12, '0'))::uuid,
           $1,
           $2,
           1,
           'term',
           ('00000000-0000-4000-8200-' || lpad(n::text, 12, '0'))::uuid,
           ('00000000-0000-4000-8300-' || lpad(n::text, 12, '0'))::uuid
         from generate_series(1, 4999) as n`,
        [testActor, sessionScope],
      );

      // 1. Expired unclaimed draft (excluded from active count)
      const expiredHandle = "00000000-0000-4000-8100-000000009001";
      const expiredStage = "00000000-0000-4000-8200-000000009001";
      const expiredApp = "00000000-0000-4000-8300-000000009001";
      await db.query(
        `insert into public.clearance_roster_plans
           (actor, term_id, request_id, payload_text, payload_digest, created_at, expires_at)
         values ($1, 'term', $2, '{}', repeat('a', 64), now() - interval '25 hours', now() - interval '1 hour')`,
        [testActor, expiredStage],
      );
      await db.query(
        `insert into public.clearance_roster_recovery_journal
           (handle, actor, session_scope, epoch, term_id, stage_id, application_id)
         values ($1::uuid, $2, $3, 1, 'term', $4::uuid, $5::uuid)`,
        [expiredHandle, testActor, sessionScope, expiredStage, expiredApp],
      );

      // 2. Applied draft with matching receipt (excluded from active count)
      const appliedHandle = "00000000-0000-4000-8100-000000009002";
      const appliedStage = "00000000-0000-4000-8200-000000009002";
      const appliedApp = "00000000-0000-4000-8300-000000009002";
      const appliedPlanId = (
        await db.query(
          `insert into public.clearance_roster_plans (actor, term_id, request_id, payload_text, payload_digest)
           values ($1, 'term', $2, '{}', repeat('a', 64)) returning id`,
          [testActor, appliedStage],
        )
      ).rows[0].id as string;
      await db.query(
        `insert into public.clearance_roster_recovery_journal
           (handle, actor, session_scope, epoch, term_id, stage_id, application_id, application)
         values ($1::uuid, $2, $3, 1, 'term', $4::uuid, $5::uuid, $6::jsonb)`,
        [
          appliedHandle,
          testActor,
          sessionScope,
          appliedStage,
          appliedApp,
          JSON.stringify({
            termId: "term",
            requestId: appliedApp,
            planId: appliedPlanId,
            digest: "a".repeat(64),
          }),
        ],
      );
      await db.query(
        `insert into public.clearance_roster_import_receipts
           (actor, term_id, request_id, plan_id, payload_digest, revision, inserted_identities, inserted_memberships)
         values ($1, 'term', $2, $3::uuid, repeat('a', 64), 1, 1, 1)`,
        [testActor, appliedApp, appliedPlanId],
      );

      // 3. Active draft in 'other-term' (excluded from 'term' count)
      const otherTermHandle = "00000000-0000-4000-8100-000000009003";
      const otherTermStage = "00000000-0000-4000-8200-000000009003";
      const otherTermApp = "00000000-0000-4000-8300-000000009003";
      await db.query(
        `insert into public.clearance_roster_plans (actor, term_id, request_id, payload_text, payload_digest)
         values ($1, 'other-term', $2, '{}', repeat('a', 64))`,
        [testActor, otherTermStage],
      );
      await db.query(
        `insert into public.clearance_roster_recovery_journal
           (handle, actor, session_scope, epoch, term_id, stage_id, application_id)
         values ($1::uuid, $2, $3, 1, 'other-term', $4::uuid, $5::uuid)`,
        [otherTermHandle, testActor, sessionScope, otherTermStage, otherTermApp],
      );
      await db.exec(
        "analyze public.clearance_roster_plans, public.clearance_roster_recovery_journal, public.clearance_roster_import_receipts",
      );

      const expectedHandles = Array.from(
        { length: 4999 },
        (_, idx) => `00000000-0000-4000-8100-${String(idx + 1).padStart(12, "0")}`,
      );

      const sqlBoundary = await discoverHandlesViaSql(db, testActor, sessionScope, "term");
      expect(sqlBoundary).toHaveLength(4999);
      expect(sqlBoundary).toEqual(expectedHandles);

      const runtime = createRosterSettingsRuntime({
        connectionString: "postgres://synthetic-operator",
        scope,
      });
      try {
        const boot4999 = await postRosterSettings(runtime, { action: "bootstrap" });
        expect(boot4999.response.status, JSON.stringify(boot4999.body)).toBe(200);
        expectPrivacyHeaders(boot4999.response);
        expect(boot4999.body.result.pendingHandles).toEqual(expectedHandles);
        const sessionKey = boot4999.body.sessionKey as string;

        const reload4999 = await postRosterSettings(runtime, { action: "reload", sessionKey });
        expect(reload4999.response.status, JSON.stringify(reload4999.body)).toBe(200);
        expectPrivacyHeaders(reload4999.response);
        expect(reload4999.body.result.pendingHandles).toEqual(expectedHandles);

        // Add the 5,000th active unresolved draft for 'term' -> SQL and HTTP must fail closed.
        const handle5000 = "00000000-0000-4000-8100-000000005000";
        const stage5000 = "00000000-0000-4000-8200-000000005000";
        const app5000 = "00000000-0000-4000-8300-000000005000";
        await db.query(
          `insert into public.clearance_roster_plans (actor, term_id, request_id, payload_text, payload_digest)
           values ($1, 'term', $2, '{}', repeat('a', 64))`,
          [testActor, stage5000],
        );
        await db.query(
          `insert into public.clearance_roster_recovery_journal
             (handle, actor, session_scope, epoch, term_id, stage_id, application_id)
           values ($1::uuid, $2, $3, 1, 'term', $4::uuid, $5::uuid)`,
          [handle5000, testActor, sessionScope, stage5000, app5000],
        );

        await expect(discoverHandlesViaSql(db, testActor, sessionScope, "term")).rejects.toThrow(
          /Roster discovery exceeds limit/,
        );

        const boot5000 = await postRosterSettings(runtime, { action: "bootstrap" });
        expect(boot5000.response.status).toBe(503);
        expectPrivacyHeaders(boot5000.response);
        expect(JSON.stringify(boot5000.body)).not.toContain("Roster discovery exceeds limit");
        expect(JSON.stringify(boot5000.body)).not.toContain(handle5000);

        const reload5000 = await postRosterSettings(runtime, { action: "reload", sessionKey });
        expect(reload5000.response.status).toBe(503);
        expectPrivacyHeaders(reload5000.response);
        expect(JSON.stringify(reload5000.body)).not.toContain("Roster discovery exceeds limit");

        // Overflow in 'term' must not prevent discovery for 'other-term'.
        expect(await discoverHandlesViaSql(db, testActor, sessionScope, "other-term")).toEqual([
          otherTermHandle,
        ]);
      } finally {
        await runtime.close();
      }
    } finally {
      await db.close();
    }
  }, 60_000);

  it("fails closed on a conflicting import receipt during SQL draft discovery while allowing matching receipts and pending claims", async () => {
    const testPrimaryId = "00000000-0000-4000-8000-000000000019";
    const testActor = `primary:${testPrimaryId}`;
    const testAccount = { ...account, primaryId: testPrimaryId, username: "conflict-primary" };
    mocks.primary.mockResolvedValue([testAccount]);
    const { db, pool } = await openMigratedRosterDb(testAccount);
    try {
      for (const action of ["read", "configure"]) {
        await db.query(
          "insert into clearance_access_grants(subject,term_id,action) values($1,'term',$2)",
          [testActor, action],
        );
      }
      mocks.pool = pool;
      const token = createAccountSession(testAccount);
      const sessionScope = createHash("sha256").update(token).digest("hex");
      mocks.jar.set(SECURE_SESSION_COOKIE, token);

      const digestA = "a".repeat(64);
      const digestB = "b".repeat(64);

      // 1. Active unclaimed draft (control: always included)
      const activeHandle = "00000000-0000-4000-8400-000000000001";
      const activeStage = "00000000-0000-4000-8500-000000000001";
      const activeApp = "00000000-0000-4000-8600-000000000001";
      await db.query(
        `insert into public.clearance_roster_plans (actor, term_id, request_id, payload_text, payload_digest)
         values ($1, 'term', $2, '{}', $3)`,
        [testActor, activeStage, digestA],
      );
      await db.query(
        `insert into public.clearance_roster_recovery_journal
           (handle, actor, session_scope, epoch, term_id, stage_id, application_id)
         values ($1::uuid, $2, $3, 1, 'term', $4::uuid, $5::uuid)`,
        [activeHandle, testActor, sessionScope, activeStage, activeApp],
      );

      // 2. Claimed draft whose plan already expired and has no receipt yet (control: stays pending)
      const claimedHandle = "00000000-0000-4000-8400-000000000002";
      const claimedStage = "00000000-0000-4000-8500-000000000002";
      const claimedApp = "00000000-0000-4000-8600-000000000002";
      const claimedPlanId = (
        await db.query(
          `insert into public.clearance_roster_plans
             (actor, term_id, request_id, payload_text, payload_digest, created_at, expires_at)
           values ($1, 'term', $2, '{}', $3, now() - interval '25 hours', now() - interval '1 hour')
           returning id`,
          [testActor, claimedStage, digestA],
        )
      ).rows[0].id as string;
      await db.query(
        `insert into public.clearance_roster_recovery_journal
           (handle, actor, session_scope, epoch, term_id, stage_id, application_id, application)
         values ($1::uuid, $2, $3, 1, 'term', $4::uuid, $5::uuid, $6::jsonb)`,
        [
          claimedHandle,
          testActor,
          sessionScope,
          claimedStage,
          claimedApp,
          JSON.stringify({
            termId: "term",
            requestId: claimedApp,
            planId: claimedPlanId,
            digest: digestA,
          }),
        ],
      );

      // 3. Applied draft with matching receipt (control: excluded without conflict)
      const appliedHandle = "00000000-0000-4000-8400-000000000003";
      const appliedStage = "00000000-0000-4000-8500-000000000003";
      const appliedApp = "00000000-0000-4000-8600-000000000003";
      const appliedPlanId = (
        await db.query(
          `insert into public.clearance_roster_plans (actor, term_id, request_id, payload_text, payload_digest)
           values ($1, 'term', $2, '{}', $3) returning id`,
          [testActor, appliedStage, digestA],
        )
      ).rows[0].id as string;
      await db.query(
        `insert into public.clearance_roster_recovery_journal
           (handle, actor, session_scope, epoch, term_id, stage_id, application_id, application)
         values ($1::uuid, $2, $3, 1, 'term', $4::uuid, $5::uuid, $6::jsonb)`,
        [
          appliedHandle,
          testActor,
          sessionScope,
          appliedStage,
          appliedApp,
          JSON.stringify({
            termId: "term",
            requestId: appliedApp,
            planId: appliedPlanId,
            digest: digestA,
          }),
        ],
      );
      await db.query(
        `insert into public.clearance_roster_import_receipts
           (actor, term_id, request_id, plan_id, payload_digest, revision, inserted_identities, inserted_memberships)
         values ($1, 'term', $2, $3::uuid, $4, 1, 1, 1)`,
        [testActor, appliedApp, appliedPlanId, digestA],
      );

      // Extra plan row to act as a distinct FK target for the mismatched plan_id conflict case.
      const otherPlanId = (
        await db.query(
          `insert into public.clearance_roster_plans (actor, term_id, request_id, payload_text, payload_digest)
           values ($1, 'term', $2, '{}', $3) returning id`,
          [testActor, "00000000-0000-4000-8500-000000000004", digestA],
        )
      ).rows[0].id as string;

      const runtime = createRosterSettingsRuntime({
        connectionString: "postgres://synthetic-operator",
        scope,
      });
      try {
        expect(await discoverHandlesViaSql(db, testActor, sessionScope, "term")).toEqual([
          activeHandle,
          claimedHandle,
        ]);
        const baselineBoot = await postRosterSettings(runtime, { action: "bootstrap" });
        expect(baselineBoot.response.status, JSON.stringify(baselineBoot.body)).toBe(200);
        expectPrivacyHeaders(baselineBoot.response);
        expect(baselineBoot.body.result.pendingHandles).toEqual([activeHandle, claimedHandle]);
        const sessionKey = baselineBoot.body.sessionKey as string;

        const claims = operatorClaims(testActor, sessionScope, 1, "term");
        const baseRead = { actor: testActor, scope: sessionScope, epoch: 1, term: "term", claims };
        const listLegacyHandlesViaSql = async () => {
          await db.exec("SET SESSION AUTHORIZATION journey_operator; BEGIN");
          try {
            await db.exec("SET LOCAL ROLE fte_clearance_operator");
            await db.query("SELECT set_config('request.jwt.claims', $1, true)", [
              JSON.stringify(claims),
            ]);
            const res = await db.query(
              "SELECT public.clearance_roster_journal($1::text,$2::text,$3::bigint,'list',$4::jsonb) AS result",
              [testActor, sessionScope, 1, JSON.stringify({ limit: 20, after: "" })],
            );
            return (res.rows[0] as { result: Array<{ handle: string }> }).result.map(
              (item) => item.handle,
            );
          } finally {
            await db.exec("ROLLBACK; SET SESSION AUTHORIZATION postgres; RESET ROLE");
          }
        };
        // Baseline control: legacy list excludes healthy exact appliedHandle while retaining active/claimed handles.
        expect(await listLegacyHandlesViaSql(), "baseline:legacy-list").toEqual([
          activeHandle,
          claimedHandle,
        ]);
        expect(
          await callSetupReadViaSql(db, { ...baseRead, handle: appliedHandle }),
          "baseline:applied-per-handle",
        ).toMatchObject({
          status: "applied",
          handle: appliedHandle,
          automaticRetryAllowed: false,
          receipt: {
            status: "applied",
            requestId: appliedApp,
            planId: appliedPlanId,
            digest: digestA,
            historicalReceipt: true,
          },
        });
        const setClaimAndReceipt = async (
          jPlan: string,
          jDigest: string,
          rPlan: string,
          rDigest: string,
        ) => {
          const app = { termId: "term", requestId: claimedApp, planId: jPlan, digest: jDigest };
          await db.query(
            "update public.clearance_roster_recovery_journal set application=$2::jsonb where handle=$1::uuid",
            [claimedHandle, JSON.stringify(app)],
          );
          await db.query(
            "update public.clearance_roster_import_receipts set plan_id=$3::uuid,payload_digest=$4 where actor=$1 and term_id='term' and request_id=$2",
            [testActor, claimedApp, rPlan, rDigest],
          );
        };
        const expectConflictFailClosed = async (label: string) => {
          for (const handle of [claimedHandle, null]) {
            await expect(
              callSetupReadViaSql(db, { ...baseRead, handle }),
              `${label}:${handle ? "per-handle" : "discovery"}`,
            ).rejects.toThrow(/Roster request conflict/);
          }
          for (const payload of [
            { action: "inspect_roster", sessionKey, handle: claimedHandle },
            { action: "bootstrap" },
            { action: "reload", sessionKey },
          ]) {
            const res = await postRosterSettings(runtime, payload);
            expect(res.response.status, `${label}:${payload.action}`).toBe(503);
            expectPrivacyHeaders(res.response);
            const raw = JSON.stringify(res.body);
            expect(raw).not.toContain("Roster request conflict");
            expect(raw).not.toContain(claimedHandle);
          }
        };

        // Seed receipt for claimedApp, then exercise receipt mismatches against the saved plan
        // (both with aligned journal.application and with divergent journal-only matches).
        await db.query(
          `insert into public.clearance_roster_import_receipts
             (actor, term_id, request_id, plan_id, payload_digest, revision, inserted_identities, inserted_memberships)
           values ($1, 'term', $2, $3::uuid, $4, 2, 1, 1)`,
          [testActor, claimedApp, otherPlanId, digestA],
        );
        for (const [label, jPlan, jDigest, rPlan, rDigest, legacyListHandles] of [
          [
            "receipt wrong planId",
            claimedPlanId,
            digestA,
            otherPlanId,
            digestA,
            [activeHandle, claimedHandle],
          ],
          [
            "receipt wrong digest",
            claimedPlanId,
            digestA,
            claimedPlanId,
            digestB,
            [activeHandle, claimedHandle],
          ],
          [
            "divergent journal-only planId",
            otherPlanId,
            digestA,
            otherPlanId,
            digestA,
            [activeHandle],
          ],
          [
            "divergent journal-only digest",
            claimedPlanId,
            digestB,
            claimedPlanId,
            digestB,
            [activeHandle],
          ],
          [
            "divergent journal-only planId+digest",
            otherPlanId,
            digestB,
            otherPlanId,
            digestB,
            [activeHandle],
          ],
        ] as const) {
          await setClaimAndReceipt(jPlan, jDigest, rPlan, rDigest);
          await expectConflictFailClosed(label);
          // Legacy 20261130000501 list filters receipts against j.application rather than the saved plan,
          // so divergent journal-only conflicts are omitted from legacy list before per-handle setup_read runs.
          expect(await listLegacyHandlesViaSql(), `${label}:legacy-list`).toEqual([
            ...legacyListHandles,
          ]);
        }

        // Parity control: divergent journal.application with receipt matching saved plan resolves
        // as applied in inspect_roster and suppresses the handle in null-handle discovery.
        await setClaimAndReceipt(otherPlanId, digestB, claimedPlanId, digestA);
        expect(
          await listLegacyHandlesViaSql(),
          "divergent-claim-plan-matched-receipt:legacy-list",
        ).toEqual([activeHandle, claimedHandle]);
        const planMatched = await postRosterSettings(runtime, {
          action: "inspect_roster",
          sessionKey,
          handle: claimedHandle,
        });
        expect(planMatched.response.status, JSON.stringify(planMatched.body)).toBe(200);
        expect(planMatched.body.result).toMatchObject({
          status: "applied",
          handle: claimedHandle,
          automaticRetryAllowed: false,
          confirmationAllowed: false,
          receipt: {
            status: "applied",
            requestId: claimedApp,
            planId: claimedPlanId,
            digest: digestA,
            historicalReceipt: true,
          },
        });
        expect(await discoverHandlesViaSql(db, testActor, sessionScope, "term")).toEqual([
          activeHandle,
        ]);
        const planMatchedBoot = await postRosterSettings(runtime, { action: "bootstrap" });
        expect(planMatchedBoot.response.status, JSON.stringify(planMatchedBoot.body)).toBe(200);
        expectPrivacyHeaders(planMatchedBoot.response);
        expect(planMatchedBoot.body.result.pendingHandles).toEqual([activeHandle]);
        await setClaimAndReceipt(claimedPlanId, digestA, claimedPlanId, digestB);

        // Once the receipt matches both plan_id and payload_digest, discovery resolves cleanly.
        await db.query(
          `update public.clearance_roster_import_receipts
           set payload_digest = $3
           where actor = $1 and term_id = 'term' and request_id = $2`,
          [testActor, claimedApp, digestA],
        );

        expect(await discoverHandlesViaSql(db, testActor, sessionScope, "term")).toEqual([
          activeHandle,
        ]);
        const resolvedBoot = await postRosterSettings(runtime, { action: "bootstrap" });
        expect(resolvedBoot.response.status, JSON.stringify(resolvedBoot.body)).toBe(200);
        expectPrivacyHeaders(resolvedBoot.response);
        expect(resolvedBoot.body.result.pendingHandles).toEqual([activeHandle]);
        // Healthy exact exclusion: legacy list, current discovery, and per-handle setup_read all agree applied.
        expect(await listLegacyHandlesViaSql(), "healthy-exact-exclusion:legacy-list").toEqual([
          activeHandle,
        ]);
        expect(
          await callSetupReadViaSql(db, { ...baseRead, handle: claimedHandle }),
          "healthy-exact-exclusion:per-handle",
        ).toMatchObject({
          status: "applied",
          handle: claimedHandle,
          automaticRetryAllowed: false,
          receipt: {
            status: "applied",
            requestId: claimedApp,
            planId: claimedPlanId,
            digest: digestA,
            historicalReceipt: true,
          },
        });
      } finally {
        await runtime.close();
      }
    } finally {
      await db.close();
    }
  }, 60_000);

  it("fails closed privately on corrupt JSON null and malformed claims across SQL discovery and inspection while preserving SQL NULL and valid claims", async () => {
    const testPrimaryId = "00000000-0000-4000-8000-000000000023";
    const testActor = `primary:${testPrimaryId}`;
    const testAccount = { ...account, primaryId: testPrimaryId, username: "claim-parity-primary" };
    mocks.primary.mockResolvedValue([testAccount]);
    const { db, pool } = await openMigratedRosterDb(testAccount);
    try {
      mocks.pool = pool;
      const token = createAccountSession(testAccount);
      const sessionScope = createHash("sha256").update(token).digest("hex");
      mocks.jar.set(SECURE_SESSION_COOKIE, token);

      const runtime = createRosterSettingsRuntime({
        connectionString: "postgres://synthetic-operator",
        scope,
      });
      try {
        const initialBoot = await postRosterSettings(runtime, { action: "bootstrap" });
        expect(initialBoot.response.status, JSON.stringify(initialBoot.body)).toBe(200);
        const sessionKey = initialBoot.body.sessionKey as string;

        const [activeH, expiredH, pendingH, appliedH, probeH] = [1, 2, 3, 4, 5].map(
          (n) => `00000000-0000-4000-8900-00000000000${n}`,
        );
        const digests: Record<string, string> = {};
        for (const [handle, studentId, name] of [
          [activeH, "CLM-001", "Active Unclaimed"],
          [expiredH, "CLM-002", "Expired Unclaimed"],
          [pendingH, "CLM-003", "Valid Pending"],
          [appliedH, "CLM-004", "Valid Applied"],
          [probeH, "CLM-005", "Corrupt Probe"],
        ] as const) {
          const res = await postRosterSettings(runtime, {
            action: "stage_roster",
            sessionKey,
            handle,
            input: { termId: "term", rows: [{ studentId, name }], resolutions: [] },
            attestations: [{ row: 1, studentId, evidenceReference: name }],
          });
          expect(res.response.status, JSON.stringify(res.body)).toBe(200);
          digests[handle] = res.body.result.digest as string;
        }

        const meta = async (handle: string) =>
          (
            await db.query(
              `select p.id as plan_id, p.payload_digest as digest, j.application_id::text as app_id
               from public.clearance_roster_recovery_journal j
               join public.clearance_roster_plans p
                 on p.actor=j.actor and p.term_id=j.term_id and p.request_id=j.stage_id::text
               where j.handle=$1::uuid`,
              [handle],
            )
          ).rows[0] as { plan_id: string; digest: string; app_id: string };

        const pendingMeta = await meta(pendingH);
        const probeMeta = await meta(probeH);

        const appliedRes = await postRosterSettings(runtime, {
          action: "confirm_roster",
          sessionKey,
          handle: appliedH,
          digest: digests[appliedH],
          reviewedExactIds: true,
          confirmedImport: true,
        });
        expect(appliedRes.response.status, JSON.stringify(appliedRes.body)).toBe(200);
        expect(appliedRes.body.result.status).toBe("applied");

        expect(
          await claimDraftViaSql(
            pool,
            testActor,
            sessionScope,
            pendingH,
            pendingMeta.plan_id,
            pendingMeta.digest,
          ),
        ).toBe(true);

        const setExpiry = async (handle: string, expired: boolean) => {
          await db.query(
            expired
              ? `update public.clearance_roster_plans p
                 set created_at=now()-interval '25 hours', expires_at=now()-interval '1 hour'
                 from public.clearance_roster_recovery_journal j
                 where j.handle=$1::uuid and p.actor=j.actor and p.term_id=j.term_id and p.request_id=j.stage_id::text`
              : `update public.clearance_roster_plans p
                 set created_at=now(), expires_at=now()+interval '24 hours'
                 from public.clearance_roster_recovery_journal j
                 where j.handle=$1::uuid and p.actor=j.actor and p.term_id=j.term_id and p.request_id=j.stage_id::text`,
            [handle],
          );
        };
        await setExpiry(expiredH, true);
        await setExpiry(pendingH, true);

        const claims = operatorClaims(testActor, sessionScope, 1, "term");
        const baseRead = { actor: testActor, scope: sessionScope, epoch: 1, term: "term", claims };

        // Baseline controls: active SQL NULL and expired valid pending claims are discovered;
        // expired SQL NULL and valid applied claims are excluded.
        expect(await discoverHandlesViaSql(db, testActor, sessionScope, "term")).toEqual([
          activeH,
          pendingH,
          probeH,
        ]);
        for (const payload of [{ action: "bootstrap" }, { action: "reload", sessionKey }]) {
          const res = await postRosterSettings(runtime, payload);
          expect(res.response.status, JSON.stringify(res.body)).toBe(200);
          expectPrivacyHeaders(res.response);
          expect(res.body.result.pendingHandles).toEqual([activeH, pendingH, probeH]);
        }

        const inspectHttp = async (handle: string) => {
          const res = await postRosterSettings(runtime, {
            action: "inspect_roster",
            sessionKey,
            handle,
          });
          expect(res.response.status, `${handle}:${JSON.stringify(res.body)}`).toBe(200);
          expectPrivacyHeaders(res.response);
          return res.body.result;
        };
        expect(await callSetupReadViaSql(db, { ...baseRead, handle: activeH })).toMatchObject({
          status: "review",
          handle: activeH,
        });
        expect(await inspectHttp(activeH)).toMatchObject({
          status: "review",
          handle: activeH,
          confirmationAllowed: true,
        });
        expect(await callSetupReadViaSql(db, { ...baseRead, handle: expiredH })).toEqual({
          status: "expired",
          automaticRetryAllowed: false,
        });
        expect(await inspectHttp(expiredH)).toEqual({
          status: "expired",
          automaticRetryAllowed: false,
          confirmationAllowed: false,
        });
        expect(await callSetupReadViaSql(db, { ...baseRead, handle: pendingH })).toMatchObject({
          status: "pending",
          handle: pendingH,
          receipt: { status: "unknown", automaticRetryAllowed: false },
          automaticRetryAllowed: false,
        });
        expect(await inspectHttp(pendingH)).toEqual({
          status: "pending",
          handle: pendingH,
          receipt: { status: "unknown", automaticRetryAllowed: false },
          automaticRetryAllowed: false,
          confirmationAllowed: false,
        });
        expect(await callSetupReadViaSql(db, { ...baseRead, handle: appliedH })).toMatchObject({
          status: "applied",
          handle: appliedH,
          automaticRetryAllowed: false,
        });
        expect(await inspectHttp(appliedH)).toMatchObject({
          status: "applied",
          handle: appliedH,
          automaticRetryAllowed: false,
          confirmationAllowed: false,
        });

        const expectInvalidClaimFailClosed = async (label: string, withHttp = true) => {
          for (const handle of [probeH, null]) {
            await expect(
              callSetupReadViaSql(db, { ...baseRead, handle }),
              `${label}:${handle ? "per-handle" : "discovery"}`,
            ).rejects.toThrow(/Invalid application claim/);
          }
          if (!withHttp) return;
          for (const payload of [
            { action: "inspect_roster", sessionKey, handle: probeH },
            { action: "bootstrap" },
            { action: "reload", sessionKey },
          ]) {
            const res = await postRosterSettings(runtime, payload);
            expect(res.response.status, `${label}:${payload.action}`).toBe(503);
            expectPrivacyHeaders(res.response);
            const raw = JSON.stringify(res.body);
            expect(raw).not.toContain("Invalid application claim");
            expect(raw).not.toContain(probeH);
            expect(raw).not.toContain("CLM-005");
          }
        };

        const validProbeClaim = {
          termId: "term",
          requestId: probeMeta.app_id,
          planId: probeMeta.plan_id,
          digest: probeMeta.digest,
        };
        const corruptPayloads: Array<[string, string, boolean]> = [
          ["JSON null", "null", true],
          ["empty object", "{}", true],
          [
            "missing digest",
            JSON.stringify({
              termId: "term",
              requestId: probeMeta.app_id,
              planId: probeMeta.plan_id,
            }),
            false,
          ],
          ["extra key", JSON.stringify({ ...validProbeClaim, extra: true }), false],
          ["wrong termId", JSON.stringify({ ...validProbeClaim, termId: "other-term" }), false],
          [
            "wrong requestId",
            JSON.stringify({ ...validProbeClaim, requestId: pendingMeta.app_id }),
            false,
          ],
          ["malformed planId", JSON.stringify({ ...validProbeClaim, planId: "not-a-uuid" }), false],
          [
            "version-zero planId",
            JSON.stringify({ ...validProbeClaim, planId: "00000000-0000-0000-8000-000000000401" }),
            true,
          ],
          [
            "variant-zero planId",
            JSON.stringify({ ...validProbeClaim, planId: "00000000-0000-4000-0000-000000000401" }),
            true,
          ],
          [
            "nil planId",
            JSON.stringify({ ...validProbeClaim, planId: "00000000-0000-0000-0000-000000000000" }),
            false,
          ],
          [
            "out-of-range version/variant planId",
            JSON.stringify({ ...validProbeClaim, planId: "00000000-0000-6000-c000-000000000401" }),
            false,
          ],
          [
            "uppercase planId",
            JSON.stringify({ ...validProbeClaim, planId: "00000000-0000-4000-8000-00000000040A" }),
            false,
          ],
          ["non-string planId", JSON.stringify({ ...validProbeClaim, planId: null }), false],
          ["malformed digest", JSON.stringify({ ...validProbeClaim, digest: "short" }), false],
          ["non-object array", "[]", true],
        ];

        // Corrupt JSON null and malformed claims fail closed privately for both active and expired drafts.
        for (const expired of [false, true]) {
          await setExpiry(probeH, expired);
          for (const [label, jsonLiteral, withHttp] of corruptPayloads) {
            await db.query(
              "update public.clearance_roster_recovery_journal set application=$2::jsonb where handle=$1::uuid",
              [probeH, jsonLiteral],
            );
            await expectInvalidClaimFailClosed(
              `${expired ? "expired" : "active"}:${label}`,
              withHttp,
            );
            if (!expired && (label === "JSON null" || label === "version-zero planId")) {
              const confirmCorrupt = await postRosterSettings(runtime, {
                action: "confirm_roster",
                sessionKey,
                handle: probeH,
                digest: digests[probeH],
                reviewedExactIds: true,
                confirmedImport: true,
              });
              expect(confirmCorrupt.response.status).toBe(503);
              expectPrivacyHeaders(confirmCorrupt.response);
              const raw = JSON.stringify(confirmCorrupt.body);
              expect(raw).not.toContain("Invalid application claim");
              expect(raw).not.toContain(probeH);
              expect(raw).not.toContain("CLM-005");
            }
          }
        }

        // Valid restoration control (no receipt): restoring an operator UUID claim recovers pending state.
        await db.query(
          "update public.clearance_roster_recovery_journal set application=$2::jsonb where handle=$1::uuid",
          [probeH, JSON.stringify(validProbeClaim)],
        );
        expect(await discoverHandlesViaSql(db, testActor, sessionScope, "term")).toEqual([
          activeH,
          pendingH,
          probeH,
        ]);
        expect(await inspectHttp(probeH)).toEqual({
          status: "pending",
          handle: probeH,
          receipt: { status: "unknown", automaticRetryAllowed: false },
          automaticRetryAllowed: false,
          confirmationAllowed: false,
        });

        // Even with a receipt matching the saved plan, corrupt JSON null and malformed object still fail closed.
        await db.query(
          `insert into public.clearance_roster_import_receipts
             (actor, term_id, request_id, plan_id, payload_digest, revision, inserted_identities, inserted_memberships)
           values ($1, 'term', $2, $3::uuid, $4, 2, 1, 1)`,
          [testActor, probeMeta.app_id, probeMeta.plan_id, probeMeta.digest],
        );
        for (const [label, jsonLiteral] of [
          ["matched-receipt:JSON null", "null"],
          ["matched-receipt:malformed object", "{}"],
          [
            "matched-receipt:version-zero planId",
            JSON.stringify({ ...validProbeClaim, planId: "00000000-0000-0000-8000-000000000401" }),
          ],
          [
            "matched-receipt:variant-zero planId",
            JSON.stringify({ ...validProbeClaim, planId: "00000000-0000-4000-0000-000000000401" }),
          ],
        ] as const) {
          await db.query(
            "update public.clearance_roster_recovery_journal set application=$2::jsonb where handle=$1::uuid",
            [probeH, jsonLiteral],
          );
          await expectInvalidClaimFailClosed(label, true);
        }

        // Saved-plan receipt authority: a structurally valid claim with divergent planId/digest
        // resolves as applied when the receipt matches the saved plan, and a receipt mismatch
        // preserves Roster request conflict fail-closed parity and privacy.
        await db.query(
          "update public.clearance_roster_recovery_journal set application=$2::jsonb where handle=$1::uuid",
          [
            probeH,
            JSON.stringify({
              ...validProbeClaim,
              planId: pendingMeta.plan_id,
              digest: "e".repeat(64),
            }),
          ],
        );
        expect(await discoverHandlesViaSql(db, testActor, sessionScope, "term")).toEqual([
          activeH,
          pendingH,
        ]);
        expect(await inspectHttp(probeH)).toMatchObject({
          status: "applied",
          handle: probeH,
          automaticRetryAllowed: false,
          confirmationAllowed: false,
        });

        await db.query(
          "update public.clearance_roster_import_receipts set payload_digest=$3 where actor=$1 and term_id='term' and request_id=$2",
          [testActor, probeMeta.app_id, "f".repeat(64)],
        );
        for (const handle of [probeH, null]) {
          await expect(
            callSetupReadViaSql(db, { ...baseRead, handle }),
            `conflict:${handle ? "per-handle" : "discovery"}`,
          ).rejects.toThrow(/Roster request conflict/);
        }
        for (const payload of [
          { action: "inspect_roster", sessionKey, handle: probeH },
          { action: "bootstrap" },
        ]) {
          const res = await postRosterSettings(runtime, payload);
          expect(res.response.status, `conflict:${payload.action}`).toBe(503);
          expectPrivacyHeaders(res.response);
          const raw = JSON.stringify(res.body);
          expect(raw).not.toContain("Roster request conflict");
          expect(raw).not.toContain(probeH);
        }

        // Restoring SQL NULL on expired probeH while its saved plan has a mismatched-digest receipt
        // still fails closed privately across discovery, inspect, and confirm; once that receipt is
        // absent, genuinely unconsumed expired probeH is excluded and returns expired.
        await db.query(
          "update public.clearance_roster_recovery_journal set application=NULL where handle=$1::uuid",
          [probeH],
        );
        for (const handle of [probeH, null]) {
          await expect(
            callSetupReadViaSql(db, { ...baseRead, handle }),
            `expired-unclaimed-conflict:${handle ? "per-handle" : "discovery"}`,
          ).rejects.toThrow(/Roster request conflict/);
        }
        for (const payload of [
          { action: "inspect_roster", sessionKey, handle: probeH },
          { action: "bootstrap" },
          { action: "reload", sessionKey },
          {
            action: "confirm_roster",
            sessionKey,
            handle: probeH,
            digest: digests[probeH],
            reviewedExactIds: true,
            confirmedImport: true,
          },
        ]) {
          const res = await postRosterSettings(runtime, payload);
          expect(res.response.status, `expired-unclaimed-conflict:${payload.action}`).toBe(503);
          expectPrivacyHeaders(res.response);
          const raw = JSON.stringify(res.body);
          expect(raw).not.toContain("Roster request conflict");
          expect(raw).not.toContain(probeH);
          expect(raw).not.toContain("CLM-005");
        }
        await db.query(
          "delete from public.clearance_roster_import_receipts where plan_id=$1::uuid",
          [probeMeta.plan_id],
        );
        expect(await discoverHandlesViaSql(db, testActor, sessionScope, "term")).toEqual([
          activeH,
          pendingH,
        ]);
        expect(await inspectHttp(probeH)).toEqual({
          status: "expired",
          automaticRetryAllowed: false,
          confirmationAllowed: false,
        });
      } finally {
        await runtime.close();
      }
    } finally {
      await db.close();
    }
  }, 60_000);

  it("fails closed privately when a saved plan is already consumed under a different request while preserving exact receipts and absent controls", async () => {
    const testPrimaryId = "00000000-0000-4000-8000-000000000024";
    const testActor = `primary:${testPrimaryId}`;
    const testAccount = { ...account, primaryId: testPrimaryId, username: "consumed-plan-primary" };
    mocks.primary.mockResolvedValue([testAccount]);
    const { db, pool } = await openMigratedRosterDb(testAccount, [
      { id: "other-term", slug: "other-term", name: "Second Semester" },
    ]);
    try {
      mocks.pool = pool;
      const token = createAccountSession(testAccount);
      const sessionScope = createHash("sha256").update(token).digest("hex");
      mocks.jar.set(SECURE_SESSION_COOKIE, token);

      const runtime = createRosterSettingsRuntime({
        connectionString: "postgres://synthetic-operator",
        scope,
      });
      try {
        const initialBoot = await postRosterSettings(runtime, { action: "bootstrap" });
        expect(initialBoot.response.status, JSON.stringify(initialBoot.body)).toBe(200);
        const sessionKey = initialBoot.body.sessionKey as string;

        const [activeH, expiredH, pendingH, appliedH, probeH, otherTermH] = [1, 2, 3, 4, 5, 6].map(
          (n) => `00000000-0000-4000-8a00-00000000000${n}`,
        );
        const altRequestId = "00000000-0000-4000-8a10-000000000099";
        const otherTermStage = "00000000-0000-4000-8a20-000000000006";
        const otherTermApp = "00000000-0000-4000-8a30-000000000006";
        const genericError =
          "Roster request could not be confirmed. Reload or check the original operation before making another change.";

        // Confirm appliedH first so later staged drafts share expectedRevision = 1.
        const stageDraft = async (handle: string, studentId: string, name: string) => {
          const res = await postRosterSettings(runtime, {
            action: "stage_roster",
            sessionKey,
            handle,
            input: { termId: "term", rows: [{ studentId, name }], resolutions: [] },
            attestations: [{ row: 1, studentId, evidenceReference: name }],
          });
          expect(res.response.status, `${handle}:${JSON.stringify(res.body)}`).toBe(200);
          return res.body.result.digest as string;
        };

        const appliedDigest = await stageDraft(appliedH, "CON-004", "Exact Applied Control");
        const appliedRes = await postRosterSettings(runtime, {
          action: "confirm_roster",
          sessionKey,
          handle: appliedH,
          digest: appliedDigest,
          reviewedExactIds: true,
          confirmedImport: true,
        });
        expect(appliedRes.response.status, JSON.stringify(appliedRes.body)).toBe(200);
        expect(appliedRes.body.result.status).toBe("applied");

        const digests: Record<string, string> = { [appliedH]: appliedDigest };
        for (const [handle, studentId, name] of [
          [activeH, "CON-001", "Active Unclaimed Control"],
          [expiredH, "CON-002", "Expired Unclaimed Control"],
          [pendingH, "CON-003", "Pending Claimed Control"],
          [probeH, "CON-005", "Alternate Consumed Probe"],
        ] as const) {
          digests[handle] = await stageDraft(handle, studentId, name);
        }

        // Unrelated active draft in other-term to verify term isolation on consumed-plan failures.
        await db.query(
          `insert into public.clearance_roster_plans (actor, term_id, request_id, payload_text, payload_digest)
           values ($1, 'other-term', $2, '{}', repeat('a', 64))`,
          [testActor, otherTermStage],
        );
        await db.query(
          `insert into public.clearance_roster_recovery_journal
             (handle, actor, session_scope, epoch, term_id, stage_id, application_id)
           values ($1::uuid, $2, $3, 1, 'other-term', $4::uuid, $5::uuid)`,
          [otherTermH, testActor, sessionScope, otherTermStage, otherTermApp],
        );

        const meta = async (handle: string) =>
          (
            await db.query(
              `select p.id as plan_id, p.payload_digest as digest, j.application_id::text as app_id
               from public.clearance_roster_recovery_journal j
               join public.clearance_roster_plans p
                 on p.actor=j.actor and p.term_id=j.term_id and p.request_id=j.stage_id::text
               where j.handle=$1::uuid`,
              [handle],
            )
          ).rows[0] as { plan_id: string; digest: string; app_id: string };

        const pendingMeta = await meta(pendingH);
        const probeMeta = await meta(probeH);

        expect(
          await claimDraftViaSql(
            pool,
            testActor,
            sessionScope,
            pendingH,
            pendingMeta.plan_id,
            pendingMeta.digest,
          ),
        ).toBe(true);
        expect(
          await claimDraftViaSql(
            pool,
            testActor,
            sessionScope,
            probeH,
            probeMeta.plan_id,
            probeMeta.digest,
          ),
        ).toBe(true);

        const setExpiry = async (handle: string, expired: boolean) => {
          await db.query(
            expired
              ? `update public.clearance_roster_plans p
                 set created_at=now()-interval '25 hours', expires_at=now()-interval '1 hour'
                 from public.clearance_roster_recovery_journal j
                 where j.handle=$1::uuid and p.actor=j.actor and p.term_id=j.term_id and p.request_id=j.stage_id::text`
              : `update public.clearance_roster_plans p
                 set created_at=now(), expires_at=now()+interval '24 hours'
                 from public.clearance_roster_recovery_journal j
                 where j.handle=$1::uuid and p.actor=j.actor and p.term_id=j.term_id and p.request_id=j.stage_id::text`,
            [handle],
          );
        };
        await setExpiry(expiredH, true);
        await setExpiry(pendingH, true);

        const claims = operatorClaims(testActor, sessionScope, 1, "term");
        const baseRead = { actor: testActor, scope: sessionScope, epoch: 1, term: "term", claims };
        const inspectHttp = async (handle: string) => {
          const res = await postRosterSettings(runtime, {
            action: "inspect_roster",
            sessionKey,
            handle,
          });
          expect(res.response.status, `${handle}:${JSON.stringify(res.body)}`).toBe(200);
          expectPrivacyHeaders(res.response);
          return res.body.result;
        };

        // Absent-receipt and exact-receipt controls before alternate consumption.
        expect(await discoverHandlesViaSql(db, testActor, sessionScope, "term")).toEqual([
          activeH,
          pendingH,
          probeH,
        ]);
        for (const payload of [{ action: "bootstrap" }, { action: "reload", sessionKey }]) {
          const res = await postRosterSettings(runtime, payload);
          expect(res.response.status, JSON.stringify(res.body)).toBe(200);
          expectPrivacyHeaders(res.response);
          expect(res.body.result.pendingHandles).toEqual([activeH, pendingH, probeH]);
        }
        expect(await inspectHttp(activeH)).toMatchObject({
          status: "review",
          handle: activeH,
          confirmationAllowed: true,
        });
        expect(await inspectHttp(expiredH)).toEqual({
          status: "expired",
          automaticRetryAllowed: false,
          confirmationAllowed: false,
        });
        expect(await inspectHttp(pendingH)).toEqual({
          status: "pending",
          handle: pendingH,
          receipt: { status: "unknown", automaticRetryAllowed: false },
          automaticRetryAllowed: false,
          confirmationAllowed: false,
        });
        expect(await inspectHttp(appliedH)).toMatchObject({
          status: "applied",
          handle: appliedH,
          automaticRetryAllowed: false,
          confirmationAllowed: false,
        });
        expect(await inspectHttp(probeH)).toEqual({
          status: "pending",
          handle: probeH,
          receipt: { status: "unknown", automaticRetryAllowed: false },
          automaticRetryAllowed: false,
          confirmationAllowed: false,
        });

        // Consume probeH's saved plan through the real SQL apply RPC under a DIFFERENT requestId.
        const altApplied = await withClearanceOperatorTransaction(
          pool,
          async () => ({ subject: testActor, primaryEpoch: 1 }),
          { actor: testActor, termId: "term", sessionScope },
          async (c) =>
            (
              await c.query(
                "SELECT public.clearance_apply_roster_plan($1::text,$2::text,$3::text,$4::uuid,$5::text) AS result",
                [testActor, "term", altRequestId, probeMeta.plan_id, probeMeta.digest],
              )
            ).rows[0].result as Record<string, unknown>,
        );
        expect(altApplied).toMatchObject({
          status: "applied",
          requestId: altRequestId,
          planId: probeMeta.plan_id,
          digest: probeMeta.digest,
          historicalReceipt: true,
        });

        // Confirm clearance_apply_roster_plan refuses repeat consumption under probeMeta.app_id.
        await db.exec("SET SESSION AUTHORIZATION journey_operator; BEGIN");
        try {
          await db.exec("SET LOCAL ROLE fte_clearance_operator");
          await db.query("SELECT set_config('request.jwt.claims', $1, true)", [
            JSON.stringify(claims),
          ]);
          await expect(
            db.query(
              "SELECT public.clearance_apply_roster_plan($1::text,$2::text,$3::text,$4::uuid,$5::text) AS result",
              [testActor, "term", probeMeta.app_id, probeMeta.plan_id, probeMeta.digest],
            ),
          ).rejects.toThrow(/Roster plan already consumed/);
        } finally {
          await db.exec("ROLLBACK; SET SESSION AUTHORIZATION postgres; RESET ROLE");
        }

        const expectPrivateFailure = async (
          label: string,
          sqlPattern: RegExp,
          includeConfirm = true,
          targetHandle = probeH,
          targetMeta = probeMeta,
          extraSecrets: readonly string[] = [],
        ) => {
          for (const handle of [targetHandle, null]) {
            await expect(
              callSetupReadViaSql(db, { ...baseRead, handle }),
              `${label}:${handle ? "per-handle" : "discovery"}`,
            ).rejects.toThrow(sqlPattern);
          }
          const payloads: Array<Record<string, unknown>> = [
            { action: "inspect_roster", sessionKey, handle: targetHandle },
            { action: "bootstrap" },
            { action: "reload", sessionKey },
          ];
          if (includeConfirm) {
            payloads.push({
              action: "confirm_roster",
              sessionKey,
              handle: targetHandle,
              digest: digests[targetHandle],
              reviewedExactIds: true,
              confirmedImport: true,
            });
          }
          for (const payload of payloads) {
            const res = await postRosterSettings(runtime, payload);
            expect(res.response.status, `${label}:${payload.action}`).toBe(503);
            expectPrivacyHeaders(res.response);
            expect(res.body).toEqual({ error: genericError });
            const raw = JSON.stringify(res.body);
            for (const secret of [
              "Roster plan already consumed",
              "Roster request conflict",
              "Invalid application claim",
              targetHandle,
              altRequestId,
              targetMeta.plan_id,
              targetMeta.app_id,
              "CON-005",
              ...extraSecrets,
            ]) {
              expect(raw, `${label}:${payload.action}:no-leak:${secret}`).not.toContain(secret);
            }
          }
        };

        // 1. Valid claimed draft (active and expired) with alternate-request receipt fails closed.
        await expectPrivateFailure("claimed-active-alt-consumed", /Roster plan already consumed/);
        await setExpiry(probeH, true);
        await expectPrivateFailure("claimed-expired-alt-consumed", /Roster plan already consumed/);

        // 2. Legitimate divergent journal.application with alternate-request receipt still fails closed.
        const divergentClaim = {
          termId: "term",
          requestId: probeMeta.app_id,
          planId: pendingMeta.plan_id,
          digest: "e".repeat(64),
        };
        await db.query(
          "update public.clearance_roster_recovery_journal set application=$2::jsonb where handle=$1::uuid",
          [probeH, JSON.stringify(divergentClaim)],
        );
        await expectPrivateFailure(
          "claimed-divergent-alt-consumed",
          /Roster plan already consumed/,
        );

        // Term isolation: consumed-plan conflict in 'term' does not block 'other-term' discovery.
        expect(await discoverHandlesViaSql(db, testActor, sessionScope, "other-term")).toEqual([
          otherTermH,
        ]);

        // 3. Precedence: same-request conflict (Roster request conflict) and corrupt claim still win.
        const otherPlanId = (
          await db.query(
            `insert into public.clearance_roster_plans (actor, term_id, request_id, payload_text, payload_digest)
             values ($1, 'term', $2, '{}', $3) returning id`,
            [testActor, "00000000-0000-4000-8a20-000000000098", "d".repeat(64)],
          )
        ).rows[0].id as string;
        await db.query(
          `insert into public.clearance_roster_import_receipts
             (actor, term_id, request_id, plan_id, payload_digest, revision, inserted_identities, inserted_memberships)
           values ($1, 'term', $2, $3::uuid, $4, 3, 1, 1)`,
          [testActor, probeMeta.app_id, otherPlanId, "d".repeat(64)],
        );
        await expectPrivateFailure("request-conflict-precedence", /Roster request conflict/, false);
        await db.query(
          "delete from public.clearance_roster_import_receipts where actor=$1 and term_id='term' and request_id=$2",
          [testActor, probeMeta.app_id],
        );

        await db.query(
          "update public.clearance_roster_recovery_journal set application='null'::jsonb where handle=$1::uuid",
          [probeH],
        );
        await expectPrivateFailure("corrupt-claim-precedence", /Invalid application claim/, false);

        // 4. Unclaimed cases: both active and expired SQL NULL on a consumed saved plan fail
        // closed privately (never offering review/confirmation or misleading expired status).
        await setExpiry(probeH, false);
        await db.query(
          "update public.clearance_roster_recovery_journal set application=NULL where handle=$1::uuid",
          [probeH],
        );
        await expectPrivateFailure("unclaimed-active-consumed", /Roster plan already consumed/);

        await setExpiry(probeH, true);
        await expectPrivateFailure("unclaimed-expired-consumed", /Roster plan already consumed/);
        expect(await discoverHandlesViaSql(db, testActor, sessionScope, "other-term")).toEqual([
          otherTermH,
        ]);
        expect(await discoverHandlesViaSql(db, testActor, "other-scope-1234", "term")).toEqual([]);

        // 5. Exact-receipt control (including divergent journal.application): once the receipt's
        // request_id matches probeMeta.app_id, discovery suppresses probeH and inspection returns applied.
        await db.query(
          "update public.clearance_roster_recovery_journal set application=$2::jsonb where handle=$1::uuid",
          [probeH, JSON.stringify(divergentClaim)],
        );
        await db.query(
          "update public.clearance_roster_import_receipts set request_id=$3 where actor=$1 and term_id='term' and request_id=$2",
          [testActor, altRequestId, probeMeta.app_id],
        );
        expect(await discoverHandlesViaSql(db, testActor, sessionScope, "term")).toEqual([
          activeH,
          pendingH,
        ]);
        for (const payload of [{ action: "bootstrap" }, { action: "reload", sessionKey }]) {
          const res = await postRosterSettings(runtime, payload);
          expect(res.response.status, JSON.stringify(res.body)).toBe(200);
          expectPrivacyHeaders(res.response);
          expect(res.body.result.pendingHandles).toEqual([activeH, pendingH]);
        }
        expect(await inspectHttp(probeH)).toMatchObject({
          status: "applied",
          handle: probeH,
          automaticRetryAllowed: false,
          confirmationAllowed: false,
          receipt: {
            status: "applied",
            requestId: probeMeta.app_id,
            planId: probeMeta.plan_id,
            digest: probeMeta.digest,
            historicalReceipt: true,
          },
        });

        // 6. Active SQL NULL draft with unused plan P whose application request R is occupied by
        // another plan Q receipt fails closed privately; moving Q's receipt off R restores review,
        // and restoring it to R fails closed again without breaking other scopes or precedence.
        const activeMeta = await meta(activeH);
        const freeRequestId = "00000000-0000-4000-8a10-000000000097";
        const expectUnusedPlan = async () =>
          expect(
            (
              await db.query(
                "select count(*)::int as n from public.clearance_roster_import_receipts where plan_id=$1::uuid",
                [activeMeta.plan_id],
              )
            ).rows,
          ).toEqual([{ n: 0 }]);
        const expectActiveFail = (label: string, pat: RegExp, confirm = true) =>
          expectPrivateFailure(label, pat, confirm, activeH, activeMeta, [otherPlanId, "CON-001"]);
        const moveReceipt = (fromId: string, toId: string) =>
          db.query(
            "update public.clearance_roster_import_receipts set request_id=$3 where actor=$1 and term_id='term' and request_id=$2",
            [testActor, fromId, toId],
          );

        await expectUnusedPlan();
        await db.query(
          `insert into public.clearance_roster_import_receipts
             (actor, term_id, request_id, plan_id, payload_digest, revision, inserted_identities, inserted_memberships)
           values ($1, 'term', $2, $3::uuid, $4, 4, 1, 1)`,
          [testActor, activeMeta.app_id, otherPlanId, "d".repeat(64)],
        );
        await expectUnusedPlan();
        await expectActiveFail("unclaimed-active-occupied-request", /Roster request conflict/);
        expect(await discoverHandlesViaSql(db, testActor, sessionScope, "other-term")).toEqual([
          otherTermH,
        ]);
        expect(await discoverHandlesViaSql(db, testActor, "other-scope-1234", "term")).toEqual([]);
        expect(await inspectHttp(probeH)).toMatchObject({ status: "applied", handle: probeH });

        await db.query(
          "update public.clearance_roster_recovery_journal set application='null'::jsonb where handle=$1::uuid",
          [activeH],
        );
        await expectActiveFail("occupied-req-invalid-claim", /Invalid application claim/, false);
        await db.query(
          "update public.clearance_roster_recovery_journal set application=NULL where handle=$1::uuid",
          [activeH],
        );

        await setExpiry(activeH, true);
        expect(await discoverHandlesViaSql(db, testActor, sessionScope, "term")).toEqual([
          pendingH,
        ]);
        expect(await inspectHttp(activeH)).toEqual({
          status: "expired",
          automaticRetryAllowed: false,
          confirmationAllowed: false,
        });
        const expiredOccupiedConfirm = await postRosterSettings(runtime, {
          action: "confirm_roster",
          sessionKey,
          handle: activeH,
          digest: digests[activeH],
          reviewedExactIds: true,
          confirmedImport: true,
        });
        expect(expiredOccupiedConfirm.response.status).toBe(200);
        expect(expiredOccupiedConfirm.body.result).toEqual({
          status: "expired",
          automaticRetryAllowed: false,
          confirmationAllowed: false,
        });
        await setExpiry(activeH, false);

        await moveReceipt(activeMeta.app_id, freeRequestId);
        expect(await discoverHandlesViaSql(db, testActor, sessionScope, "term")).toEqual([
          activeH,
          pendingH,
        ]);
        const reviewBoot = await postRosterSettings(runtime, { action: "bootstrap" });
        expect(reviewBoot.response.status, JSON.stringify(reviewBoot.body)).toBe(200);
        expect(reviewBoot.body.result.pendingHandles).toEqual([activeH, pendingH]);
        expect(await inspectHttp(activeH)).toMatchObject({
          status: "review",
          handle: activeH,
          confirmationAllowed: true,
        });

        await moveReceipt(freeRequestId, activeMeta.app_id);
        await expectUnusedPlan();
        await expectActiveFail("unclaimed-active-occupied-restored", /Roster request conflict/);
      } finally {
        await runtime.close();
      }
    } finally {
      await db.close();
    }
  }, 60_000);

  it("enforces origin, fetch-site, write limits and current SQL officer sections", async () => {
    const testPrimaryId = "00000000-0000-4000-8000-000000000012";
    const testActor = `primary:${testPrimaryId}`;
    const testAccount = { ...account, primaryId: testPrimaryId, username: "guard-primary" };
    const officerId = "00000000-0000-4000-8000-000000000050";
    const officerActor = `officer:${officerId}`;
    const { db, pool } = await openMigratedRosterDb(testAccount, [
      { id: "other-term", slug: "other-term", name: "Second Semester" },
    ]);
    try {
      await db.query(
        "insert into admin_accounts(id,council_id,email,active,session_epoch,sections) values($1,'fte-ssc','settings-only@example.invalid',true,1,'{dashboard,settings}')",
        [officerId],
      );
      for (const action of ["read", "configure"]) {
        await db.query(
          "insert into clearance_access_grants(subject,term_id,action) values($1,'term',$2)",
          [testActor, action],
        );
      }
      await db.query("insert into clearance_roster_import_grants values($1,'term',true)", [
        testActor,
      ]);

      mocks.pool = pool;
      mocks.primary.mockResolvedValue([testAccount]);
      mocks.jar.set(SECURE_SESSION_COOKIE, createAccountSession(testAccount));

      const runtime = createRosterSettingsRuntime({
        connectionString: "postgres://synthetic-operator",
        scope,
      });

      // 1. Missing/foreign Origin and sec-fetch-site: cross-site -> 403
      const badHeaderCases: Record<string, string>[] = [
        { host: mocks.host, "content-type": "application/json" },
        {
          host: mocks.host,
          origin: "https://foreign.example.test",
          "content-type": "application/json",
        },
        {
          host: mocks.host,
          origin,
          "sec-fetch-site": "cross-site",
          "content-type": "application/json",
        },
      ];
      for (const badHeaders of badHeaderCases) {
        const denied = await postRosterSettings(runtime, { action: "bootstrap" }, badHeaders);
        expect(denied.response.status).toBe(403);
        expectPrivacyHeaders(denied.response);
      }

      // 2. Write rate-limit exhaustion (> 30 mutations/min -> 503 matching guardClearanceOperatorRequest)
      const boot = await postRosterSettings(runtime, { action: "bootstrap" });
      expect(boot.response.status).toBe(200);
      const sessionKey = boot.body.sessionKey as string;

      const seededHandle = "00000000-0000-4000-8000-000000002001";
      const staged = await postRosterSettings(runtime, {
        action: "stage_roster",
        sessionKey,
        handle: seededHandle,
        input: {
          termId: "term",
          rows: [{ studentId: "S-1", name: "Synthetic One" }],
          resolutions: [],
        },
        attestations: [{ row: 1, studentId: "S-1", evidenceReference: "Rate-limit seed" }],
      });
      expect(staged.response.status).toBe(200);
      const digest = staged.body.result.digest as string;

      // 1 stage + 29 confirm_roster calls = 30 writes (all within budget).
      for (let i = 0; i < 29; i++) {
        const res = await postRosterSettings(runtime, {
          action: "confirm_roster",
          sessionKey,
          handle: seededHandle,
          digest,
          reviewedExactIds: true,
          confirmedImport: true,
        });
        expect(res.response.status).toBe(200);
      }

      // 31st mutation exceeds WRITE_ATTEMPTS_PER_WINDOW (30) and fails closed before SQL.
      const overflowHandle = "00000000-0000-4000-8000-000000002002";
      const throttled = await postRosterSettings(runtime, {
        action: "stage_roster",
        sessionKey,
        handle: overflowHandle,
        input: {
          termId: "term",
          rows: [{ studentId: "S-2", name: "Synthetic Two" }],
          resolutions: [],
        },
        attestations: [{ row: 1, studentId: "S-2", evidenceReference: "Should be throttled" }],
      });
      expect(throttled.response.status).toBe(503);
      expectPrivacyHeaders(throttled.response);
      expect(
        (await db.query("select count(*)::int as n from clearance_roster_plans")).rows,
      ).toEqual([{ n: 1 }]);
      expect(
        (await postRosterSettings(runtime, { action: "reload", sessionKey })).response.status,
      ).toBe(200);

      // The mocked account response can lag behind the current SQL account row.
      mocks.primary.mockResolvedValue([]);
      mocks.jar.set(SECURE_SESSION_COOKIE, "synthetic-settings-officer-token");
      mocks.officer.mockResolvedValue({
        status: "valid",
        account: {
          id: officerId,
          email: "settings-only@example.invalid",
          sections: ["dashboard", "settings", "clearance"],
          active: true,
          sessionEpoch: 1,
        },
      });

      // Zero DB grants -> denied
      const zeroGrantsRes = await postRosterSettings(runtime, { action: "bootstrap" });
      expect(zeroGrantsRes.response.status).toBe(503);
      expectPrivacyHeaders(zeroGrantsRes.response);

      // read-only grant without configure -> denied
      await db.query(
        "insert into clearance_access_grants(subject,term_id,action) values($1,'term','read')",
        [officerActor],
      );
      const readOnlyRes = await postRosterSettings(runtime, { action: "bootstrap" });
      expect(readOnlyRes.response.status).toBe(503);
      expectPrivacyHeaders(readOnlyRes.response);

      // wrong-term (other-term) grants only -> denied
      await db.query("delete from clearance_access_grants where subject=$1", [officerActor]);
      for (const action of ["read", "configure"]) {
        await db.query(
          "insert into clearance_access_grants(subject,term_id,action) values($1,'other-term',$2)",
          [officerActor, action],
        );
      }
      const wrongTermRes = await postRosterSettings(runtime, { action: "bootstrap" });
      expect(wrongTermRes.response.status).toBe(503);
      expectPrivacyHeaders(wrongTermRes.response);

      await db.query(
        "update admin_accounts set sections='{dashboard,settings,clearance}' where id=$1",
        [officerId],
      );
      const authorizedOfficerRes = await postRosterSettings(runtime, { action: "bootstrap" });
      expect(authorizedOfficerRes.response.status).toBe(200);
      expectPrivacyHeaders(authorizedOfficerRes.response);
      const officerSessionKey = authorizedOfficerRes.body.sessionKey as string;

      // Removing Clearance from the account blocks both preview and stage.
      await db.query("update admin_accounts set sections='{dashboard,settings}' where id=$1", [
        officerId,
      ]);
      const revokedPreview = await postRosterSettings(runtime, {
        action: "preview_roster",
        sessionKey: officerSessionKey,
        input: {
          termId: "term",
          rows: [{ studentId: "S-2", name: "Synthetic Two" }],
          resolutions: [],
        },
      });
      expect(revokedPreview.response.status).toBe(503);
      const revokedStage = await postRosterSettings(runtime, {
        action: "stage_roster",
        sessionKey: officerSessionKey,
        handle: "00000000-0000-4000-8000-000000002003",
        input: {
          termId: "term",
          rows: [{ studentId: "S-2", name: "Synthetic Two" }],
          resolutions: [],
        },
        attestations: [{ row: 1, studentId: "S-2", evidenceReference: "Revoked configure check" }],
      });
      expect(revokedStage.response.status).toBe(503);
      expect(
        (await db.query("select count(*)::int as n from clearance_roster_plans")).rows,
      ).toEqual([{ n: 1 }]);

      await runtime.close();
    } finally {
      await db.close();
    }
  }, 60_000);

  it("rejects stage_roster with rows: [], all-excluded rows, and malformed attestations (400), and supports tab/NBSP-padded studentIds end-to-end in PGlite SQL", async () => {
    const testPrimaryId = "00000000-0000-4000-8000-000000000016";
    const testActor = `primary:${testPrimaryId}`;
    const testAccount = { ...account, primaryId: testPrimaryId, username: "padded-primary" };
    mocks.primary.mockResolvedValue([testAccount]);
    const { db, pool } = await openMigratedRosterDb(testAccount);
    try {
      for (const action of ["read", "configure"]) {
        await db.query(
          "insert into clearance_access_grants(subject,term_id,action) values($1,'term',$2)",
          [testActor, action],
        );
      }
      await db.query("insert into clearance_roster_import_grants values($1,'term',true)", [
        testActor,
      ]);
      mocks.pool = pool;
      mocks.jar.set(SECURE_SESSION_COOKIE, createAccountSession(testAccount));

      const runtime = createRosterSettingsRuntime({
        connectionString: "postgres://synthetic-operator",
        scope,
      });

      const boot = await postRosterSettings(runtime, { action: "bootstrap" });
      expect(boot.response.status).toBe(200);
      const sessionKey = boot.body.sessionKey as string;

      // 1. stage_roster validation failures return 400 (not 503/403)
      const blankPreview = await postRosterSettings(runtime, {
        action: "preview_roster",
        sessionKey,
        input: {
          termId: "term",
          rows: [{ studentId: "", name: "Blank Row" }],
          resolutions: [],
        },
      });
      expect(blankPreview.response.status).toBe(200);
      const blankSourceDigest = blankPreview.body.result.sourceDigest as string;

      const invalidStageCases = [
        {
          handle: "00000000-0000-4000-8000-000000003001",
          input: { termId: "term", rows: [], resolutions: [] },
          attestations: [],
        },
        {
          handle: "00000000-0000-4000-8000-000000003002",
          input: {
            termId: "term",
            rows: [{ studentId: "", name: "Blank Row" }],
            expectedSourceDigest: blankSourceDigest,
            resolutions: [
              { row: 1, action: "exclude", reason: "Blank row", evidenceReference: "CSV row 1" },
            ],
          },
          attestations: [],
        },
        {
          handle: "00000000-0000-4000-8000-000000003003",
          input: {
            termId: "term",
            rows: [{ studentId: "S-1", name: "Synthetic One" }],
            resolutions: [],
          },
          attestations: [null],
        },
        {
          handle: "00000000-0000-4000-8000-000000003004",
          input: {
            termId: "term",
            rows: [{ studentId: "S-1", name: "Synthetic One" }],
            resolutions: [],
          },
          attestations: [{ row: 1, studentId: "S-1", evidenceReference: "   " }],
        },
      ];
      for (const bad of invalidStageCases) {
        const res = await postRosterSettings(runtime, {
          action: "stage_roster",
          sessionKey,
          ...bad,
        });
        expect(res.response.status, JSON.stringify(bad)).toBe(400);
        expectPrivacyHeaders(res.response);
      }
      expect(
        (await db.query("select count(*)::int as n from clearance_roster_plans")).rows,
      ).toEqual([{ n: 0 }]);

      // 2. \t and \u00A0-padded studentIds succeed end-to-end through preview -> stage -> confirm in PGlite SQL
      const paddedInput = {
        termId: "term",
        rows: [
          { studentId: "\t26-0010\u00A0", name: "Tab NBSP Student" },
          { studentId: "\u00A0 s-11 \t", name: "Lowercase Padded Student" },
        ],
        resolutions: [],
      };
      const previewRes = await postRosterSettings(runtime, {
        action: "preview_roster",
        sessionKey,
        input: paddedInput,
      });
      expect(previewRes.response.status, JSON.stringify(previewRes.body)).toBe(200);
      expect(previewRes.body.result.unresolvedCount).toBe(0);
      expect(previewRes.body.result.candidateCount).toBe(2);
      expect(previewRes.body.result.reviewed).toMatchObject([
        { row: 1, normalizedId: "26-0010", status: "new_id_candidate" },
        { row: 2, normalizedId: "S-11", status: "new_id_candidate" },
      ]);

      const paddedHandle = "00000000-0000-4000-8000-000000003005";
      const stageRes = await postRosterSettings(runtime, {
        action: "stage_roster",
        sessionKey,
        handle: paddedHandle,
        input: paddedInput,
        attestations: [
          { row: 1, studentId: "26-0010", evidenceReference: "Registrar card #26-0010" },
          { row: 2, studentId: "S-11", evidenceReference: "Registrar card #S-11" },
        ],
      });
      expect(stageRes.response.status, JSON.stringify(stageRes.body)).toBe(200);
      expect(stageRes.body.result.status).toBe("review");
      expect(stageRes.body.result.rows).toEqual([
        { sourceRow: 1, studentId: "26-0010", name: "Tab NBSP Student" },
        { sourceRow: 2, studentId: "S-11", name: "Lowercase Padded Student" },
      ]);

      const confirmRes = await postRosterSettings(runtime, {
        action: "confirm_roster",
        sessionKey,
        handle: paddedHandle,
        digest: stageRes.body.result.digest,
        reviewedExactIds: true,
        confirmedImport: true,
      });
      expect(confirmRes.response.status, JSON.stringify(confirmRes.body)).toBe(200);
      expect(confirmRes.body.result.status).toBe("applied");
      expect(
        (await db.query("select student_id from clearance_roster_identities order by student_id"))
          .rows,
      ).toEqual([{ student_id: "26-0010" }, { student_id: "S-11" }]);
      expect(
        (
          await db.query(
            "select student_id from clearance_roster_memberships where term_id='term' order by student_id",
          )
        ).rows,
      ).toEqual([{ student_id: "26-0010" }, { student_id: "S-11" }]);

      await runtime.close();
    } finally {
      await db.close();
    }
  }, 60_000);

  it("evaluates hasRosterOperatorAccess and single-transaction readSetupBootstrap against real PGlite SQL", async () => {
    const testPrimaryId = "00000000-0000-4000-8000-000000000017";
    const testActor = `primary:${testPrimaryId}`;
    const testAccount = { ...account, primaryId: testPrimaryId, username: "bootstrap-primary" };
    const officerId = "00000000-0000-4000-8000-000000000051";
    const officerActor = `officer:${officerId}`;

    const { db, pool } = await openMigratedRosterDb(testAccount, [
      { id: "other-term", slug: "other-term", name: "Second Semester" },
    ]);
    try {
      await db.query(
        "insert into admin_accounts(id,council_id,email,active,session_epoch,sections) values($1,'fte-ssc','roster-access@example.invalid',true,1,'{dashboard}')",
        [officerId],
      );

      let beginCount = 0;
      let commitCount = 0;
      const queriesInTx: string[] = [];
      const countedPool = {
        connect: async () => {
          const conn = await pool.connect();
          return {
            query: async (sql: string, values?: readonly unknown[]) => {
              if (sql === "BEGIN") beginCount++;
              if (sql === "COMMIT") commitCount++;
              if (
                sql.includes("clearance_operator_context") ||
                sql.includes("clearance_configuration_lock")
              ) {
                queriesInTx.push(sql);
              }
              return conn.query(sql, values);
            },
            release: () => conn.release(),
          };
        },
        close: () => pool.close(),
      };

      mocks.pool = countedPool;
      vi.stubEnv("CLEARANCE_SETUP_ENABLED", "true");
      vi.stubEnv("CLEARANCE_SETUP_SCOPE", JSON.stringify(scope));
      vi.stubEnv("CLEARANCE_OPERATOR_DATABASE_URL", "postgres://synthetic-operator");

      // A still-valid cookie and stale application account data cannot bypass SQL.
      mocks.primary.mockResolvedValue([]);
      mocks.jar.set(SECURE_SESSION_COOKIE, "synthetic-officer-token");
      mocks.officer.mockResolvedValue({
        status: "valid",
        account: {
          id: officerId,
          email: "roster-access@example.invalid",
          sections: ["dashboard", "clearance"],
          active: true,
          sessionEpoch: 1,
        },
      });
      const officerSession = { subject: officerActor, officerEpoch: 1 };

      // Missing grants -> false
      expect(await hasRosterOperatorAccess(officerSession)).toBe(false);

      // read-only -> false
      await db.query(
        "insert into clearance_access_grants(subject,term_id,action) values($1,'term','read')",
        [officerActor],
      );
      expect(await hasRosterOperatorAccess(officerSession)).toBe(false);

      // wrong-term read+configure -> false
      await db.query("delete from clearance_access_grants where subject=$1", [officerActor]);
      for (const action of ["read", "configure"]) {
        await db.query(
          "insert into clearance_access_grants(subject,term_id,action) values($1,'other-term',$2)",
          [officerActor, action],
        );
      }
      expect(await hasRosterOperatorAccess(officerSession)).toBe(false);

      await db.query("update admin_accounts set sections='{dashboard,clearance}' where id=$1", [
        officerId,
      ]);
      expect(await hasRosterOperatorAccess(officerSession)).toBe(true);

      // Removed Clearance section -> false.
      await db.query("update admin_accounts set sections='{dashboard}' where id=$1", [officerId]);
      expect(await hasRosterOperatorAccess(officerSession)).toBe(false);

      // Restoring the section works until the account is disabled.
      await db.query("update admin_accounts set sections='{dashboard,clearance}' where id=$1", [
        officerId,
      ]);
      expect(await hasRosterOperatorAccess(officerSession)).toBe(true);
      await db.query("update admin_accounts set active=false where id=$1", [officerId]);
      expect(await hasRosterOperatorAccess(officerSession)).toBe(false);

      // A primary account has access with its normal cookie and no legacy grant.
      mocks.primary.mockResolvedValue([testAccount]);
      mocks.officer.mockResolvedValue({ status: "invalid" });
      const primaryToken = createAccountSession(testAccount);
      mocks.jar.set(SECURE_SESSION_COOKIE, primaryToken);
      const primarySession = { subject: testActor, primaryEpoch: 1 };
      expect(await hasRosterOperatorAccess(primarySession)).toBe(true);

      mocks.jar.delete(SECURE_SESSION_COOKIE);
      expect(await hasRosterOperatorAccess(primarySession)).toBe(false);
      mocks.jar.set(SECURE_SESSION_COOKIE, primaryToken);

      // 3. Single-transaction readSetupBootstrap via createOperatorClearanceRuntime in PGlite SQL
      await db.exec(
        "insert into clearance_roster_identities(student_id,display_name) values('26-0001','Verified One'),('26-0002','Verified Two');insert into clearance_roster_memberships(term_id,student_id) values('term','26-0001'),('term','26-0002');update clearance_roster_revision set revision=3 where singleton",
      );

      const operatorRuntime = createOperatorClearanceRuntime({
        connectionString: "postgres://synthetic-operator",
        scope,
      });

      beginCount = 0;
      commitCount = 0;
      queriesInTx.length = 0;
      const bootRes = await operatorRuntime.handle(
        new Request(`${origin}/api/admin/clearance/setup`, {
          method: "POST",
          headers: { host: mocks.host, origin, "content-type": "application/json" },
          body: JSON.stringify({ action: "bootstrap" }),
        }),
      );
      expect(bootRes.status).toBe(200);
      expectPrivacyHeaders(bootRes);
      const bootBody = (await bootRes.json()) as {
        sessionKey: string;
        result: Record<string, unknown>;
      };
      expect(beginCount).toBe(1);
      expect(commitCount).toBe(1);
      expect(queriesInTx).toHaveLength(2);
      expect(queriesInTx[0]).toContain("clearance_operator_context");
      expect(queriesInTx[1]).toContain("clearance_configuration_lock");
      expect(bootBody.result).toEqual({
        ...scope,
        configuration: { versions: [], approvals: [], active: null, audit: [] },
        sourceCatalog: { payments: [], attendance: [] },
        rosterSummary: { revision: 3, verifiedStudentCount: 2 },
      });

      beginCount = 0;
      commitCount = 0;
      queriesInTx.length = 0;
      const reloadRes = await operatorRuntime.handle(
        new Request(`${origin}/api/admin/clearance/setup`, {
          method: "POST",
          headers: { host: mocks.host, origin, "content-type": "application/json" },
          body: JSON.stringify({ action: "reload", sessionKey: bootBody.sessionKey }),
        }),
      );
      expect(reloadRes.status).toBe(200);
      expectPrivacyHeaders(reloadRes);
      expect(beginCount).toBe(1);
      expect(commitCount).toBe(1);
      expect(queriesInTx).toHaveLength(2);

      await operatorRuntime.close();
    } finally {
      vi.unstubAllEnvs();
      rosterSettingsRuntime();
      await db.close();
    }
  }, 60_000);

  it("flags out-of-term conflicts for legacy clients, rechecks identity at confirmation and recovers claims", async () => {
    const testPrimaryId = "00000000-0000-4000-8000-000000000018";
    const testActor = `primary:${testPrimaryId}`;
    const testAccount = { ...account, primaryId: testPrimaryId, username: "savepoint-primary" };
    mocks.primary.mockResolvedValue([testAccount]);
    mocks.officer.mockResolvedValue({ status: "invalid" });
    mocks.host = "preview.example.test";

    const { db, pool } = await openMigratedRosterDb(testAccount);
    try {
      for (const action of ["read", "configure"]) {
        await db.query(
          "insert into clearance_access_grants(subject,term_id,action) values($1,'term',$2)",
          [testActor, action],
        );
      }
      await db.query("insert into clearance_roster_import_grants values($1,'term',true)", [
        testActor,
      ]);
      await db.exec(
        "insert into clearance_roster_identities(student_id,display_name) values('26-0100','Preexisting Match'),('26-0101','Preexisting Conflict')",
      );

      mocks.pool = pool;
      const token = createAccountSession(testAccount);
      const sessionScope = createHash("sha256").update(token).digest("hex");
      mocks.jar.set(SECURE_SESSION_COOKIE, token);

      vi.stubEnv("CLEARANCE_SETUP_ENABLED", "true");
      vi.stubEnv("CLEARANCE_SETUP_SCOPE", JSON.stringify(scope));
      vi.stubEnv("CLEARANCE_OPERATOR_DATABASE_URL", "postgres://synthetic-operator");
      rosterSettingsRuntime();

      // No x-roster-profiles header. Even the legacy client sees the flagged row, but no hidden name or profile controls.
      const postRoute = async (payload: Record<string, unknown>) => {
        const response = await POST(
          new Request(`${origin}/api/admin/settings/roster`, {
            method: "POST",
            headers: { host: mocks.host, origin, "content-type": "application/json" },
            body: JSON.stringify(payload),
          }),
        );
        const body = await response.json();
        expect(JSON.stringify(body)).not.toContain("Preexisting Conflict");
        return { response, body };
      };

      const boot = await postRoute({ action: "bootstrap" });
      expect(boot.response.status, JSON.stringify(boot.body)).toBe(200);
      expectPrivacyHeaders(boot.response);
      expect(boot.body.result.roster).not.toHaveProperty("profiles");
      const sessionKey = boot.body.sessionKey as string;

      // Comma-keyed JSON fails closed with 400 on the real POST route.
      const commaKeyed = await postRoute({ action: "inspect_roster", "handle,sessionKey": "x" });
      expect(commaKeyed.response.status).toBe(400);
      expectPrivacyHeaders(commaKeyed.response);

      const previewPayload = {
        action: "preview_roster",
        sessionKey,
        input: {
          termId: "term",
          rows: [
            { studentId: "26-0100", name: "Preexisting Match" },
            { studentId: "26-0101", name: "Conflicting Name" },
            { studentId: "26-0102", name: "New Student" },
          ],
          resolutions: [],
        },
      };
      const dirPreview = await postRoute(previewPayload);
      expect(dirPreview.response.status, JSON.stringify(dirPreview.body)).toBe(200);
      expect(dirPreview.body.result).toMatchObject({ unresolvedCount: 1, candidateCount: 2 });
      expect(dirPreview.body.result.reviewed).toEqual(
        previewPayload.input.rows.map((input, index) => ({
          row: index + 1,
          input,
          normalizedId: input.studentId,
          status: index === 1 ? "needs_review" : "new_id_candidate",
          problems: index === 1 ? ["verified_name_conflict"] : [],
        })),
      );

      const conflictHandle = "00000000-0000-4000-8000-000000004002";
      const stageConflict = {
        action: "stage_roster",
        sessionKey,
        handle: conflictHandle,
        input: { ...previewPayload.input, rows: [previewPayload.input.rows[1]] },
        attestations: [
          { row: 1, studentId: "26-0101", evidenceReference: "Synthetic enrollment list" },
        ],
      };
      const refused = await postRoute(stageConflict);
      expect(refused.response.status).toBe(403);
      expectPrivacyHeaders(refused.response);
      expect(
        (await postRoute({ action: "reload", sessionKey })).body.result.pendingHandles,
      ).toEqual([]);
      // Legacy clients can correct or exclude. Only a profile-capable client may acknowledge a different name.
      const unsupported = await postRoute({
        ...previewPayload,
        input: {
          ...previewPayload.input,
          expectedSourceDigest: dirPreview.body.result.sourceDigest,
          resolutions: [
            {
              row: 2,
              action: "same_student",
              reason: "Sample verification",
              evidenceReference: "Synthetic register",
            },
          ],
        },
      });
      expect(unsupported.response.status).toBe(400);

      // A matching name can be staged. Change it after staging without changing
      // the revision so the locked identity comparison itself has to stop apply.
      await db.exec(
        "update clearance_roster_identities set display_name='Conflicting Name' where student_id='26-0101'",
      );
      const afterRename = await postRoute(previewPayload);
      expect(afterRename.response.status).toBe(200);
      expect(afterRename.body.result).toMatchObject({ unresolvedCount: 0, candidateCount: 3 });
      expect(afterRename.body.result.reviewed[1]).toMatchObject({
        row: 2,
        status: "new_id_candidate",
        problems: [],
      });
      const conflict = await postRoute(stageConflict);
      expect(conflict.response.status).toBe(200);
      expect(conflict.body.result.status).toBe("review");
      expect(conflict.body.result).not.toHaveProperty("newIdentities");
      await db.exec(
        "update clearance_roster_identities set display_name='Preexisting Conflict' where student_id='26-0101'",
      );
      const confirmation = await postRoute({
        action: "confirm_roster",
        sessionKey,
        handle: conflictHandle,
        digest: conflict.body.result.digest,
        reviewedExactIds: true,
        confirmedImport: true,
      });
      expect(confirmation.response.status).toBe(503);
      expectPrivacyHeaders(confirmation.response);
      const inspectedConflict = await postRoute({
        action: "inspect_roster",
        sessionKey,
        handle: conflictHandle,
      });
      expect(inspectedConflict.response.status).toBe(200);
      expectPrivacyHeaders(inspectedConflict.response);
      expect(inspectedConflict.body.result).toMatchObject({
        status: "review",
        confirmationAllowed: true,
        rows: [{ sourceRow: 1, studentId: "26-0101", name: "Conflicting Name" }],
      });
      expect(
        (
          await db.query(
            "select display_name from clearance_roster_identities where student_id='26-0101'",
          )
        ).rows,
      ).toEqual([{ display_name: "Preexisting Conflict" }]);
      expect(
        (await db.query("select * from clearance_roster_memberships where student_id='26-0101'"))
          .rows,
      ).toEqual([]);

      // Simulate an interrupted apply by claiming the journal entry without a receipt.
      const claimedHandle = "00000000-0000-4000-8000-000000004001";
      const staged = await postRoute({
        action: "stage_roster",
        sessionKey,
        handle: claimedHandle,
        input: {
          termId: "term",
          rows: [{ studentId: "26-0100", name: "Preexisting Match" }],
          resolutions: [],
        },
        attestations: [
          { row: 1, studentId: "26-0100", evidenceReference: "Savepoint claim check" },
        ],
      });
      expect(staged.response.status, JSON.stringify(staged.body)).toBe(200);
      expect(staged.body.result.status).toBe("review");

      const planRow = (
        await db.query(
          "select p.id from public.clearance_roster_plans p join public.clearance_roster_recovery_journal j on p.actor=j.actor and p.term_id=j.term_id and p.request_id=j.stage_id::text where p.actor=$1 and p.term_id='term' and j.handle=$2::uuid",
          [testActor, claimedHandle],
        )
      ).rows[0] as { id: string };

      const claimed = await claimDraftViaSql(
        pool,
        testActor,
        sessionScope,
        claimedHandle,
        planRow.id,
        staged.body.result.digest,
      );
      expect(claimed).toBe(true);
      expect(
        (await db.query("select count(*)::int as n from public.clearance_roster_import_receipts"))
          .rows,
      ).toEqual([{ n: 0 }]);

      // Bootstrap lists the claimed handle. Inspection keeps the operation pending.
      const activeBoot = await postRoute({ action: "bootstrap" });
      expect(activeBoot.response.status, JSON.stringify(activeBoot.body)).toBe(200);
      expect(activeBoot.body.result.pendingHandles).toEqual([claimedHandle, conflictHandle]);

      const pendingInspect = await postRoute({
        action: "inspect_roster",
        sessionKey,
        handle: claimedHandle,
      });
      expect(pendingInspect.response.status, JSON.stringify(pendingInspect.body)).toBe(200);
      expect(pendingInspect.body.result).toEqual({
        status: "pending",
        handle: claimedHandle,
        receipt: { status: "unknown", automaticRetryAllowed: false },
        automaticRetryAllowed: false,
        confirmationAllowed: false,
      });

      // Current account authority still exposes the original pending operation.
      await db.query("DELETE FROM public.clearance_roster_import_grants WHERE subject = $1", [
        testActor,
      ]);

      const bootAfterDelete = await postRoute({ action: "bootstrap" });
      expect(bootAfterDelete.response.status, JSON.stringify(bootAfterDelete.body)).toBe(200);
      expectPrivacyHeaders(bootAfterDelete.response);
      expect(bootAfterDelete.body.result.pendingHandles).toEqual([claimedHandle, conflictHandle]);

      const reloadAfterDelete = await postRoute({ action: "reload", sessionKey });
      expect(reloadAfterDelete.response.status, JSON.stringify(reloadAfterDelete.body)).toBe(200);
      expectPrivacyHeaders(reloadAfterDelete.response);
      expect(reloadAfterDelete.body.result.pendingHandles).toEqual([claimedHandle, conflictHandle]);
    } finally {
      vi.unstubAllEnvs();
      rosterSettingsRuntime();
      await db.close();
    }
  }, 60_000);

  it("upgrades a populated immediate-base DB through bounded discovery and term profiles while preserving OIDs, receipts, privileges and drafts", async () => {
    const targetMigration = "20261216130527_bound_roster_draft_discovery.sql";
    const testPrimaryId = "00000000-0000-4000-8000-000000000020";
    const testActor = `primary:${testPrimaryId}`;
    const testAccount = { ...account, primaryId: testPrimaryId, username: "exact-upgrade-primary" };
    mocks.primary.mockResolvedValue([testAccount]);
    const { db, pool } = await openMigratedRosterDb(
      testAccount,
      [{ id: "other-term", slug: "other-term", name: "Second Semester" }],
      { beforeMigration: targetMigration },
    );
    try {
      await db.exec(
        "create role journey_runtime login noinherit; grant fte_clearance_runtime to journey_runtime;",
      );
      mocks.pool = pool;
      const token = createAccountSession(testAccount);
      const sessionScope = createHash("sha256").update(token).digest("hex");
      mocks.jar.set(SECURE_SESSION_COOKIE, token);
      const sessionKey = operatorSessionKey(
        { subject: testActor, primaryEpoch: 1, sessionScope },
        scope,
      );
      const runtime = createRosterSettingsRuntime({
        connectionString: "postgres://synthetic-operator",
        scope,
      });
      try {
        const [activeH, expiredH, claimedH, appliedH] = [1, 2, 3, 4].map(
          (n) => `00000000-0000-4000-8700-00000000000${n}`,
        );
        // Seed applied, active, expired, and claimed-expired drafts before 20261216130527.
        const digests: Record<string, string> = {};
        for (const [handle, studentId, name] of [
          [appliedH, "UPG-001", "Upgrade Applied"],
          [activeH, "UPG-002", "Upgrade Active"],
          [expiredH, "UPG-003", "Upgrade Expired"],
          [claimedH, "UPG-004", "Upgrade Claimed"],
        ] as const) {
          const res = await postRosterSettings(runtime, {
            action: "stage_roster",
            sessionKey,
            handle,
            input: { termId: "term", rows: [{ studentId, name }], resolutions: [] },
            attestations: [{ row: 1, studentId, evidenceReference: name }],
          });
          expect(res.response.status, JSON.stringify(res.body)).toBe(200);
          digests[handle] = res.body.result.digest as string;
        }
        const confirmed = await postRosterSettings(runtime, {
          action: "confirm_roster",
          sessionKey,
          handle: appliedH,
          digest: digests[appliedH],
          reviewedExactIds: true,
          confirmedImport: true,
        });
        expect(confirmed.response.status, JSON.stringify(confirmed.body)).toBe(200);
        expect(confirmed.body.result.status).toBe("applied");

        const cPlanId = (
          await db.query(
            "select p.id from public.clearance_roster_plans p join public.clearance_roster_recovery_journal j on p.actor=j.actor and p.term_id=j.term_id and p.request_id=j.stage_id::text where j.handle=$1::uuid",
            [claimedH],
          )
        ).rows[0].id as string;
        const cDigest = digests[claimedH];
        expect(
          await claimDraftViaSql(pool, testActor, sessionScope, claimedH, cPlanId, cDigest),
        ).toBe(true);
        await db.query(
          "update public.clearance_roster_plans p set created_at=now()-interval '25 hours',expires_at=now()-interval '1 hour' from public.clearance_roster_recovery_journal j where j.handle=any($1::uuid[]) and p.actor=j.actor and p.term_id=j.term_id and p.request_id=j.stage_id::text",
          [[expiredH, claimedH]],
        );

        // Pre-upgrade: null-handle discovery fails closed (503); per-handle receipt readback works.
        for (const payload of [{ action: "bootstrap" }, { action: "reload", sessionKey }]) {
          const res = await postRosterSettings(runtime, payload);
          expect(res.response.status, payload.action).toBe(503);
          expectPrivacyHeaders(res.response);
        }
        const inspect = async (handle: string) => {
          const res = await postRosterSettings(runtime, {
            action: "inspect_roster",
            sessionKey,
            handle,
          });
          expect(res.response.status, `${handle}:${JSON.stringify(res.body)}`).toBe(200);
          return res.body.result;
        };
        const beforeApplied = await inspect(appliedH);
        expect(beforeApplied).toMatchObject({
          status: "applied",
          handle: appliedH,
          automaticRetryAllowed: false,
          confirmationAllowed: false,
          receipt: {
            status: "applied",
            revision: 1,
            insertedIdentities: 1,
            insertedMemberships: 1,
            historicalReceipt: true,
          },
        });

        const procSig = "public.clearance_roster_setup_read(text,text,bigint,uuid,text)";
        const snapshot = async () =>
          (
            await db.query(
              `select
                 (select jsonb_build_object('owner',proowner::regrole::text,'acl',proacl::text,'secdef',prosecdef,'config',proconfig) from pg_proc where oid=to_regprocedure($1)) as proc,
                 (select jsonb_build_object('identities',(select count(*) from public.clearance_roster_identities),'memberships',(select count(*) from public.clearance_roster_memberships),'plans',(select count(*) from public.clearance_roster_plans),'journal',(select count(*) from public.clearance_roster_recovery_journal),'receipts',(select count(*) from public.clearance_roster_import_receipts))) as counts,
                 (select coalesce(jsonb_agg(jsonb_build_object('actor',actor,'term_id',term_id,'request_id',request_id,'plan_id',plan_id::text,'payload_digest',payload_digest,'revision',revision,'inserted_identities',inserted_identities,'inserted_memberships',inserted_memberships) order by actor,term_id,request_id),'[]'::jsonb) from public.clearance_roster_import_receipts) as receipts,
                 exists(select 1 from pg_indexes where schemaname='public' and tablename='clearance_roster_recovery_journal' and indexname='clearance_roster_recovery_discovery_scope') as has_index`,
              [procSig],
            )
          ).rows[0] as {
            proc: { owner: string; acl: string; secdef: boolean; config: string[] };
            counts: Record<string, number>;
            receipts: Array<Record<string, unknown>>;
            has_index: boolean;
          };

        const before = await snapshot();
        expect(before).toMatchObject({
          proc: { secdef: true, config: ['search_path=""'] },
          counts: { identities: 1, memberships: 1, plans: 4, journal: 4, receipts: 1 },
          has_index: false,
        });
        expect(before.receipts).toHaveLength(1);
        expect(before.receipts[0]).toMatchObject({
          actor: testActor,
          term_id: "term",
          revision: 1,
          inserted_identities: 1,
          inserted_memberships: 1,
        });

        // Apply only 20261216130527 and verify receipts, metadata, index, and privileges gate.
        const migrationUrl = new URL(`../supabase/migrations/${targetMigration}`, import.meta.url);
        await db.exec(readFileSync(migrationUrl, "utf8"));
        expect(await snapshot()).toEqual({ ...before, has_index: true });

        for (const [login, role, fn] of [
          ["journey_operator", "fte_clearance_operator", "clearance_assert_operator_acl"],
          ["journey_runtime", "fte_clearance_runtime", "clearance_assert_runtime_acl"],
        ] as const) {
          await db.exec(`SET SESSION AUTHORIZATION ${login}; BEGIN; SET LOCAL ROLE ${role}`);
          try {
            expect((await db.query(`SELECT public.${fn}() AS allowed`)).rows).toEqual([
              { allowed: true },
            ]);
          } finally {
            await db.exec("ROLLBACK; SET SESSION AUTHORIZATION postgres; RESET ROLE");
          }
        }
        for (const role of [
          "fte_clearance_operator",
          "fte_clearance_runtime",
          "public",
          "anon",
          "authenticated",
          "service_role",
        ] as const) {
          const { rows } = await db.query(
            "select has_function_privilege($1, $2, 'EXECUTE') as allowed",
            [role, procSig],
          );
          expect(rows, role).toEqual([{ allowed: role === "fte_clearance_operator" }]);
          if (role !== "fte_clearance_operator" && role !== "public") {
            await db.exec(`SET ROLE ${role}`);
            try {
              await expect(
                db.query(
                  "SELECT public.clearance_roster_setup_read($1::text,$2::text,$3::bigint,NULL::uuid,$4::text)",
                  [testActor, sessionScope, 1, "term"],
                ),
                role,
              ).rejects.toMatchObject({ code: "42501" });
            } finally {
              await db.exec("RESET ROLE");
            }
          }
        }

        // Post-upgrade discovery and all four pre-upgrade lifecycle states.
        for (const payload of [{ action: "bootstrap" }, { action: "reload", sessionKey }]) {
          const res = await postRosterSettings(runtime, payload);
          expect(res.response.status, JSON.stringify(res.body)).toBe(200);
          expectPrivacyHeaders(res.response);
          expect(res.body.result.pendingHandles).toEqual([activeH, claimedH]);
          if (payload.action === "bootstrap") {
            expect(res.body.result.roster).toEqual({
              revision: 1,
              identities: [{ studentId: "UPG-001", name: "Upgrade Applied" }],
              memberships: [{ termId: "term", studentId: "UPG-001" }],
            });
          }
        }
        expect(await inspect(activeH)).toMatchObject({
          status: "review",
          handle: activeH,
          confirmationAllowed: true,
          rows: [{ sourceRow: 1, studentId: "UPG-002", name: "Upgrade Active" }],
        });
        expect(await inspect(expiredH)).toEqual({
          status: "expired",
          automaticRetryAllowed: false,
          confirmationAllowed: false,
        });
        expect(await inspect(claimedH)).toEqual({
          status: "pending",
          handle: claimedH,
          receipt: { status: "unknown", automaticRetryAllowed: false },
          automaticRetryAllowed: false,
          confirmationAllowed: false,
        });
        expect(await inspect(appliedH)).toEqual(beforeApplied);
        const handles = [activeH, expiredH, claimedH, appliedH];
        const legacyRead = (handle: string) =>
          callSetupReadViaSql(db, {
            actor: testActor,
            scope: sessionScope,
            epoch: 1,
            term: "term",
            handle,
            claims: operatorClaims(testActor, sessionScope, 1, "term"),
          });
        const rosterFunctionIds = async () =>
          (
            await db.query(`select
          'public.clearance_roster_setup_read(text,text,bigint,uuid,text)'::regprocedure::oid as read_oid,
          'public.clearance_roster_setup_stage(text,text,bigint,uuid,text,text)'::regprocedure::oid as stage_oid,
          'public.clearance_recover_roster_plan(text,text,text)'::regprocedure::oid as recover_oid`)
          ).rows[0];
        const originalIds = await rosterFunctionIds();
        const oldShapes = [];
        for (const handle of handles)
          oldShapes.push({ raw: await legacyRead(handle), view: await inspect(handle) });
        await db.exec(
          readFileSync(
            new URL(
              "../supabase/migrations/20261223010000_roster_term_profiles.sql",
              import.meta.url,
            ),
            "utf8",
          ),
        );
        expect(await rosterFunctionIds()).toEqual(originalIds);
        expect(await discoverHandlesViaSql(db, testActor, sessionScope)).toEqual([
          activeH,
          claimedH,
        ]);
        const upgraded = await postRosterSettings(runtime, { action: "reload", sessionKey });
        expect(upgraded.body.result).toMatchObject({
          pendingHandles: [activeH, claimedH],
          roster: { profiles: {} },
        });
        for (const [index, handle] of handles.entries()) {
          expect(await legacyRead(handle)).toEqual(oldShapes[index].raw);
          expect(await inspect(handle)).toEqual(oldShapes[index].view);
        }
      } finally {
        await runtime.close();
      }
    } finally {
      await db.close();
    }
  }, 60_000);

  it("enforces direct null-handle scope, actor, term, and epoch isolation and denial in clearance_roster_setup_read", async () => {
    const [primaryIdA, primaryIdB, officerId] = [
      "00000000-0000-4000-8000-000000000021",
      "00000000-0000-4000-8000-000000000022",
      "00000000-0000-4000-8000-000000000052",
    ];
    const [actorA, actorB, officerActor] = [
      `primary:${primaryIdA}`,
      `primary:${primaryIdB}`,
      `officer:${officerId}`,
    ];
    const testAccountA = {
      ...account,
      primaryId: primaryIdA,
      username: "isolation-primary-a",
      sessionEpoch: "2",
    };

    const { db } = await openMigratedRosterDb(testAccountA, [
      { id: "other-term", slug: "other-term", name: "Second Semester" },
    ]);
    try {
      await db.query("update public.admin_primary_accounts set session_epoch=2 where id=$1", [
        primaryIdA,
      ]);
      await db.query(
        "insert into public.admin_primary_accounts(id,council_id,username,password_hash,session_epoch) values($1,'fte-ssc','isolation-primary-b',$2,2)",
        [primaryIdB, account.passwordHash],
      );
      await db.query(
        "insert into public.admin_accounts(id,council_id,email,active,session_epoch,sections) values($1,'fte-ssc','no-clearance@example.invalid',true,1,'{dashboard}')",
        [officerId],
      );

      const [scopeA, scopeB, digest] = ["a".repeat(64), "b".repeat(64), "c".repeat(64)];
      const [targetH, otherScopeH, otherEpochH, otherTermH, otherActorH, orphanH] = Array.from(
        { length: 6 },
        (_, i) => `00000000-0000-4000-8800-${String(i + 1).padStart(12, "0")}`,
      );
      const seeds: Array<[string, string, string, number, string, boolean]> = [
        [targetH, actorA, scopeA, 2, "term", true],
        [otherScopeH, actorA, scopeB, 2, "term", true],
        [otherEpochH, actorA, scopeA, 1, "term", true],
        [otherTermH, actorA, scopeA, 2, "other-term", true],
        [otherActorH, actorB, scopeA, 2, "term", true],
        [orphanH, actorA, scopeA, 2, "term", false],
      ];
      for (const [idx, [h, aId, sScope, ep, tId, withPlan]] of seeds.entries()) {
        const sfx = String(idx + 1).padStart(12, "0");
        const stageId = `00000000-0000-4000-8810-${sfx}`;
        const appId = `00000000-0000-4000-8820-${sfx}`;
        if (withPlan) {
          await db.query(
            "insert into public.clearance_roster_plans(actor,term_id,request_id,payload_text,payload_digest) values($1,$2,$3,'{}',$4)",
            [aId, tId, stageId, digest],
          );
        }
        await db.query(
          "insert into public.clearance_roster_recovery_journal(handle,actor,session_scope,epoch,term_id,stage_id,application_id) values($1::uuid,$2,$3,$4,$5,$6::uuid,$7::uuid)",
          [h, aId, sScope, ep, tId, stageId, appId],
        );
      }

      // 4-way positive isolation across scope, epoch, term, actor, and orphan exclusion.
      for (const [actor, sc, term, expected] of [
        [actorA, scopeA, "term", targetH],
        [actorA, scopeB, "term", otherScopeH],
        [actorA, scopeA, "other-term", otherTermH],
        [actorB, scopeA, "term", otherActorH],
      ] as const) {
        const claims = operatorClaims(actor, sc, 2, term);
        const call = { actor, scope: sc, epoch: 2, handle: null, term, claims };
        expect(await callSetupReadViaSql(db, call), `${actor}:${term}`).toEqual([expected]);
      }

      // Fail-closed denials across scope, term, epoch, actor, claims, and section authority.
      const validClaims = operatorClaims(actorA, scopeA, 2, "term");
      const scopeCall = (s: string) => ({
        scope: s,
        claims: { ...validClaims, clearance_recovery_scope: s },
      });
      const dropClaim = (key: string) => {
        const next = { ...validClaims };
        delete next[key];
        return next;
      };
      const baseCall = {
        actor: actorA as string | null,
        scope: scopeA as string | null,
        epoch: 2 as number | null,
        handle: null,
        term: "term" as string | null,
        claims: validClaims as Record<string, unknown> | null,
      };
      const jErr = /Journal access required/;
      const sErr = /Operator session required/;
      const pErr = /Roster plan access required/;
      const unknownTerm = {
        term: "missing-term",
        claims: operatorClaims(actorA, scopeA, 2, "missing-term"),
      };
      const officerNoClearance = {
        actor: officerActor,
        epoch: 1,
        claims: operatorClaims(officerActor, scopeA, 1, "term"),
      };
      const denials: Array<[string, Partial<typeof baseCall>, RegExp]> = [
        ["scope mismatch", { scope: scopeB }, jErr],
        ["null scope", { scope: null }, jErr],
        ["short scope", scopeCall("short"), jErr],
        ["bad scope", scopeCall("bad scope!"), jErr],
        ["missing scope claim", { claims: dropClaim("clearance_recovery_scope") }, jErr],
        ["term mismatch", { term: "other-term" }, jErr],
        ["null term", { term: null }, jErr],
        ["missing term claim", { claims: dropClaim("clearance_term") }, jErr],
        ["unknown term", unknownTerm, pErr],
        ["epoch mismatch", { epoch: 1 }, jErr],
        ["null epoch", { epoch: null }, jErr],
        ["stale JWT epoch", { epoch: 1, claims: operatorClaims(actorA, scopeA, 1, "term") }, sErr],
        ["missing epoch claim", { claims: dropClaim("clearance_session_epoch") }, sErr],
        ["cross-actor mismatch", { actor: actorB }, sErr],
        ["null actor", { actor: null }, sErr],
        ["unset claims", { claims: null }, jErr],
        ["officer no clearance", officerNoClearance, pErr],
      ];
      for (const [label, overrides, pattern] of denials) {
        await expect(callSetupReadViaSql(db, { ...baseCall, ...overrides }), label).rejects.toThrow(
          pattern,
        );
      }
      await db.query("update public.admin_primary_accounts set active=false where id=$1", [
        primaryIdA,
      ]);
      await expect(callSetupReadViaSql(db, baseCall), "disabled primary").rejects.toThrow(sErr);
    } finally {
      await db.close();
    }
  }, 60_000);

  it("treats SQL NULL unclaimed drafts with an exact saved-plan receipt as excluded and applied before and after expiry", async () => {
    const testPrimaryId = "00000000-0000-4000-8000-000000000025";
    const testActor = `primary:${testPrimaryId}`;
    const testAccount = {
      ...account,
      primaryId: testPrimaryId,
      username: "unclaimed-exact-primary",
    };
    mocks.primary.mockResolvedValue([testAccount]);
    const { db, pool } = await openMigratedRosterDb(testAccount, [
      { id: "other-term", slug: "other-term", name: "Second Semester" },
    ]);
    try {
      mocks.pool = pool;
      const token = createAccountSession(testAccount);
      const sessionScope = createHash("sha256").update(token).digest("hex");
      mocks.jar.set(SECURE_SESSION_COOKIE, token);

      const runtime = createRosterSettingsRuntime({
        connectionString: "postgres://synthetic-operator",
        scope,
      });
      try {
        const initialBoot = await postRosterSettings(runtime, { action: "bootstrap" });
        expect(initialBoot.response.status, JSON.stringify(initialBoot.body)).toBe(200);
        const sessionKey = initialBoot.body.sessionKey as string;

        const [activeH, expiredH, unclaimedExactH, otherTermH, otherActorH] = [1, 2, 3, 4, 5].map(
          (n) => `00000000-0000-4000-8b00-00000000000${n}`,
        );
        const otherPrimaryId = "00000000-0000-4000-8000-000000000099";
        const otherActor = `primary:${otherPrimaryId}`;
        const altRequestId = "00000000-0000-4000-8b10-000000000099";
        const otherTermStage = "00000000-0000-4000-8b20-000000000004";
        const otherTermApp = "00000000-0000-4000-8b30-000000000004";
        const otherActorStage = "00000000-0000-4000-8b20-000000000005";
        const otherActorApp = "00000000-0000-4000-8b30-000000000005";
        const genericError =
          "Roster request could not be confirmed. Reload or check the original operation before making another change.";

        const stageDraft = async (handle: string, studentId: string, name: string) => {
          const res = await postRosterSettings(runtime, {
            action: "stage_roster",
            sessionKey,
            handle,
            input: { termId: "term", rows: [{ studentId, name }], resolutions: [] },
            attestations: [{ row: 1, studentId, evidenceReference: name }],
          });
          expect(res.response.status, `${handle}:${JSON.stringify(res.body)}`).toBe(200);
          return res.body.result.digest as string;
        };

        const exactDigest = await stageDraft(unclaimedExactH, "EXR-003", "Unclaimed Exact Applied");
        const exactMeta = (
          await db.query(
            `select p.id as plan_id, p.payload_digest as digest, j.application_id::text as app_id
             from public.clearance_roster_recovery_journal j
             join public.clearance_roster_plans p
               on p.actor=j.actor and p.term_id=j.term_id and p.request_id=j.stage_id::text
             where j.handle=$1::uuid`,
            [unclaimedExactH],
          )
        ).rows[0] as { plan_id: string; digest: string; app_id: string };
        expect(exactMeta.digest).toBe(exactDigest);

        // Commit the exact receipt directly while leaving journal.application SQL NULL.
        const directApplied = await withClearanceOperatorTransaction(
          pool,
          async () => ({ subject: testActor, primaryEpoch: 1 }),
          { actor: testActor, termId: "term", sessionScope },
          async (c) =>
            (
              await c.query(
                "SELECT public.clearance_apply_roster_plan($1::text,$2::text,$3::text,$4::uuid,$5::text) AS result",
                [testActor, "term", exactMeta.app_id, exactMeta.plan_id, exactMeta.digest],
              )
            ).rows[0].result as Record<string, unknown>,
        );
        expect(directApplied).toMatchObject({
          status: "applied",
          requestId: exactMeta.app_id,
          planId: exactMeta.plan_id,
          digest: exactMeta.digest,
          revision: 1,
          insertedIdentities: 1,
          insertedMemberships: 1,
          historicalReceipt: true,
        });
        expect(
          (
            await db.query(
              "select application is null as is_sql_null from public.clearance_roster_recovery_journal where handle=$1::uuid",
              [unclaimedExactH],
            )
          ).rows,
        ).toEqual([{ is_sql_null: true }]);

        // Stage active and expired unclaimed controls plus isolated other-term and other-actor drafts.
        await stageDraft(activeH, "EXR-001", "Active Unclaimed Control");
        await stageDraft(expiredH, "EXR-002", "Expired Unclaimed Control");
        await db.query(
          `insert into public.admin_primary_accounts(id,council_id,username,password_hash,session_epoch)
           values ($1,'fte-ssc','unclaimed-exact-other-primary',$2,1)`,
          [otherPrimaryId, account.passwordHash],
        );
        await db.query(
          `insert into public.clearance_roster_plans (actor, term_id, request_id, payload_text, payload_digest)
           values ($1, 'other-term', $2, '{}', repeat('a', 64)),
                  ($3, 'term', $4, '{}', repeat('a', 64))`,
          [testActor, otherTermStage, otherActor, otherActorStage],
        );
        await db.query(
          `insert into public.clearance_roster_recovery_journal
             (handle, actor, session_scope, epoch, term_id, stage_id, application_id)
           values ($1::uuid, $2, $3, 1, 'other-term', $4::uuid, $5::uuid),
                  ($6::uuid, $7, $3, 1, 'term', $8::uuid, $9::uuid)`,
          [
            otherTermH,
            testActor,
            sessionScope,
            otherTermStage,
            otherTermApp,
            otherActorH,
            otherActor,
            otherActorStage,
            otherActorApp,
          ],
        );

        const setExpiry = async (handle: string, expired: boolean) => {
          await db.query(
            expired
              ? `update public.clearance_roster_plans p
                 set created_at=now()-interval '25 hours', expires_at=now()-interval '1 hour'
                 from public.clearance_roster_recovery_journal j
                 where j.handle=$1::uuid and p.actor=j.actor and p.term_id=j.term_id and p.request_id=j.stage_id::text`
              : `update public.clearance_roster_plans p
                 set created_at=now(), expires_at=now()+interval '24 hours'
                 from public.clearance_roster_recovery_journal j
                 where j.handle=$1::uuid and p.actor=j.actor and p.term_id=j.term_id and p.request_id=j.stage_id::text`,
            [handle],
          );
        };
        await setExpiry(expiredH, true);

        const claims = operatorClaims(testActor, sessionScope, 1, "term");
        const baseRead = { actor: testActor, scope: sessionScope, epoch: 1, term: "term", claims };
        const expectedReceipt = {
          status: "applied",
          requestId: exactMeta.app_id,
          planId: exactMeta.plan_id,
          digest: exactMeta.digest,
          revision: 1,
          insertedIdentities: 1,
          insertedMemberships: 1,
          historicalReceipt: true,
        };
        const inspectHttp = async (handle: string) => {
          const res = await postRosterSettings(runtime, {
            action: "inspect_roster",
            sessionKey,
            handle,
          });
          expect(res.response.status, `${handle}:${JSON.stringify(res.body)}`).toBe(200);
          expectPrivacyHeaders(res.response);
          return res.body.result;
        };
        const expectExactApplied = async (phase: string) => {
          expect(await discoverHandlesViaSql(db, testActor, sessionScope, "term"), phase).toEqual([
            activeH,
          ]);
          for (const payload of [{ action: "bootstrap" }, { action: "reload", sessionKey }]) {
            const res = await postRosterSettings(runtime, payload);
            expect(res.response.status, `${phase}:${payload.action}`).toBe(200);
            expectPrivacyHeaders(res.response);
            expect(res.body.result.pendingHandles).toEqual([activeH]);
          }
          expect(
            await callSetupReadViaSql(db, { ...baseRead, handle: unclaimedExactH }),
            `${phase}:sql`,
          ).toEqual({
            status: "applied",
            handle: unclaimedExactH,
            receipt: expectedReceipt,
            automaticRetryAllowed: false,
          });
          expect(await inspectHttp(unclaimedExactH), `${phase}:http-inspect`).toEqual({
            status: "applied",
            handle: unclaimedExactH,
            receipt: expectedReceipt,
            automaticRetryAllowed: false,
            confirmationAllowed: false,
          });
          const confirmRes = await postRosterSettings(runtime, {
            action: "confirm_roster",
            sessionKey,
            handle: unclaimedExactH,
            digest: exactDigest,
            reviewedExactIds: true,
            confirmedImport: true,
          });
          expect(confirmRes.response.status, `${phase}:confirm`).toBe(200);
          expectPrivacyHeaders(confirmRes.response);
          expect(confirmRes.body.result).toEqual({
            status: "applied",
            handle: unclaimedExactH,
            receipt: expectedReceipt,
            automaticRetryAllowed: false,
            confirmationAllowed: false,
          });
        };

        // 1. Both before and after expiry, SQL NULL + exact receipt is excluded and applied.
        await expectExactApplied("before-expiry");
        expect(await inspectHttp(activeH)).toMatchObject({
          status: "review",
          handle: activeH,
          confirmationAllowed: true,
        });
        expect(await inspectHttp(expiredH)).toEqual({
          status: "expired",
          automaticRetryAllowed: false,
          confirmationAllowed: false,
        });

        await setExpiry(unclaimedExactH, true);
        await expectExactApplied("after-expiry");

        const expectPrivateFail = async (label: string, sqlPattern: RegExp) => {
          for (const handle of [unclaimedExactH, null]) {
            await expect(
              callSetupReadViaSql(db, { ...baseRead, handle }),
              `${label}:${handle ? "per-handle" : "discovery"}`,
            ).rejects.toThrow(sqlPattern);
          }
          for (const payload of [
            { action: "inspect_roster", sessionKey, handle: unclaimedExactH },
            { action: "bootstrap" },
            { action: "reload", sessionKey },
            {
              action: "confirm_roster",
              sessionKey,
              handle: unclaimedExactH,
              digest: exactDigest,
              reviewedExactIds: true,
              confirmedImport: true,
            },
          ]) {
            const res = await postRosterSettings(runtime, payload);
            expect(res.response.status, `${label}:${payload.action}`).toBe(503);
            expectPrivacyHeaders(res.response);
            expect(res.body).toEqual({ error: genericError });
            const raw = JSON.stringify(res.body);
            for (const secret of [
              "Invalid application claim",
              "Roster request conflict",
              "Roster plan already consumed",
              unclaimedExactH,
              exactMeta.plan_id,
              exactMeta.app_id,
              altRequestId,
              "EXR-003",
            ]) {
              expect(raw, `${label}:${payload.action}:no-leak:${secret}`).not.toContain(secret);
            }
          }
        };

        // 2. Corrupt non-null claims still fail closed privately even with an exact receipt.
        for (const expired of [true, false]) {
          await setExpiry(unclaimedExactH, expired);
          for (const [label, jsonLiteral] of [
            ["json-null", "null"],
            ["empty-object", "{}"],
          ] as const) {
            await db.query(
              "update public.clearance_roster_recovery_journal set application=$2::jsonb where handle=$1::uuid",
              [unclaimedExactH, jsonLiteral],
            );
            await expectPrivateFail(
              `${expired ? "expired" : "active"}:${label}`,
              /Invalid application claim/,
            );
          }
        }
        await db.query(
          "update public.clearance_roster_recovery_journal set application=NULL where handle=$1::uuid",
          [unclaimedExactH],
        );

        // 3. Any contradictory receipt consuming the same saved plan fails closed privately on
        // SQL NULL both before and after expiry (discovery, inspect, confirm), while keeping
        // other-term, other-scope, and other-actor discovery isolated.
        const expectIsolatedControls = async (phase: string) => {
          expect(
            await discoverHandlesViaSql(db, testActor, sessionScope, "other-term"),
            phase,
          ).toEqual([otherTermH]);
          expect(
            await discoverHandlesViaSql(db, testActor, "other-scope-1234", "term"),
            phase,
          ).toEqual([]);
          expect(await discoverHandlesViaSql(db, otherActor, sessionScope, "term"), phase).toEqual([
            otherActorH,
          ]);
        };
        const nonExactMutations: Array<[string, string, unknown[], RegExp]> = [
          [
            "wrong-digest",
            "update public.clearance_roster_import_receipts set payload_digest=$2 where plan_id=$1::uuid",
            [exactMeta.plan_id, "f".repeat(64)],
            /Roster request conflict/,
          ],
          [
            "alt-request",
            "update public.clearance_roster_import_receipts set payload_digest=$2, request_id=$3 where plan_id=$1::uuid",
            [exactMeta.plan_id, exactMeta.digest, altRequestId],
            /Roster plan already consumed/,
          ],
          [
            "other-term-receipt",
            "update public.clearance_roster_import_receipts set request_id=$2, term_id='other-term' where plan_id=$1::uuid",
            [exactMeta.plan_id, exactMeta.app_id],
            /Roster plan already consumed/,
          ],
          [
            "other-actor-receipt",
            "update public.clearance_roster_import_receipts set term_id='term', actor=$2 where plan_id=$1::uuid",
            [exactMeta.plan_id, otherActor],
            /Roster plan already consumed/,
          ],
        ];
        for (const [label, sql, params, pattern] of nonExactMutations) {
          await db.query(sql, params);
          for (const expired of [false, true]) {
            await setExpiry(unclaimedExactH, expired);
            await expectPrivateFail(`${expired ? "expired" : "active"}:${label}`, pattern);
            await expectIsolatedControls(`${expired ? "expired" : "active"}:${label}`);
          }
        }

        // 4. Lifecycle transition on expired SQL NULL: exact (above) -> alternate (above) ->
        // receipt absent (excluded/expired) -> occupied DIFFERENT plan alone (still excluded/expired,
        // contrasting with wrong-digest consuming the SAME plan) -> both (Roster request conflict) ->
        // exact restoration (excluded/applied).
        await db.query("delete from public.clearance_roster_import_audit where plan_id=$1::uuid", [
          exactMeta.plan_id,
        ]);
        await db.query(
          "delete from public.clearance_roster_import_receipts where plan_id=$1::uuid",
          [exactMeta.plan_id],
        );
        const expectUnconsumedExpired = async (phase: string) => {
          expect(await discoverHandlesViaSql(db, testActor, sessionScope, "term"), phase).toEqual([
            activeH,
          ]);
          expect(await inspectHttp(unclaimedExactH), `${phase}:inspect`).toEqual({
            status: "expired",
            automaticRetryAllowed: false,
            confirmationAllowed: false,
          });
          const confirmRes = await postRosterSettings(runtime, {
            action: "confirm_roster",
            sessionKey,
            handle: unclaimedExactH,
            digest: exactDigest,
            reviewedExactIds: true,
            confirmedImport: true,
          });
          expect(confirmRes.response.status, `${phase}:confirm`).toBe(200);
          expectPrivacyHeaders(confirmRes.response);
          expect(confirmRes.body.result, `${phase}:confirm-body`).toEqual({
            status: "expired",
            automaticRetryAllowed: false,
            confirmationAllowed: false,
          });
        };
        await expectUnconsumedExpired("expired-receipt-absent");

        const otherPlanId = (
          await db.query(
            `insert into public.clearance_roster_plans (actor, term_id, request_id, payload_text, payload_digest)
             values ($1, 'term', $2, '{}', $3) returning id`,
            [testActor, "00000000-0000-4000-8b20-000000000098", "d".repeat(64)],
          )
        ).rows[0].id as string;
        await db.query(
          `insert into public.clearance_roster_import_receipts
             (actor, term_id, request_id, plan_id, payload_digest, revision, inserted_identities, inserted_memberships)
           values ($1, 'term', $2, $3::uuid, $4, 2, 1, 1)`,
          [testActor, exactMeta.app_id, otherPlanId, "d".repeat(64)],
        );
        await expectUnconsumedExpired("expired-occupied-different-plan-alone");

        await db.query(
          `insert into public.clearance_roster_import_receipts
             (actor, term_id, request_id, plan_id, payload_digest, revision, inserted_identities, inserted_memberships)
           values ($1, 'term', $2, $3::uuid, $4, 3, 1, 1)`,
          [testActor, altRequestId, exactMeta.plan_id, exactMeta.digest],
        );
        await expectPrivateFail("expired-occupied-and-consumed-both", /Roster request conflict/);
        await expectIsolatedControls("expired-occupied-and-consumed-both");

        await db.query(
          "delete from public.clearance_roster_import_receipts where plan_id=any($1::uuid[])",
          [[exactMeta.plan_id, otherPlanId]],
        );
        await db.query(
          `insert into public.clearance_roster_import_receipts
             (actor, term_id, request_id, plan_id, payload_digest, revision, inserted_identities, inserted_memberships)
           values ($1, 'term', $2, $3::uuid, $4, 1, 1, 1)`,
          [testActor, exactMeta.app_id, exactMeta.plan_id, exactMeta.digest],
        );
        await expectExactApplied("restored-after-absent");
      } finally {
        await runtime.close();
      }
    } finally {
      await db.close();
    }
  }, 60_000);

  it("keeps active and expired NULL-claim matching receipts applied across app-first rollback retaining upgraded SQL and reproduces 20261110000011 restore regression", async () => {
    const testPrimaryId = "00000000-0000-4000-8000-000000000026";
    const testActor = `primary:${testPrimaryId}`;
    const testAccount = { ...account, primaryId: testPrimaryId, username: "rollback-null-primary" };
    mocks.primary.mockResolvedValue([testAccount]);
    const { db, pool } = await openMigratedRosterDb(testAccount);
    try {
      await db.exec(
        "create role journey_runtime login noinherit; grant fte_clearance_runtime to journey_runtime;",
      );
      mocks.pool = pool;
      const token = createAccountSession(testAccount);
      const sessionScope = createHash("sha256").update(token).digest("hex");
      mocks.jar.set(SECURE_SESSION_COOKIE, token);

      const runtime = createRosterSettingsRuntime({
        connectionString: "postgres://synthetic-operator",
        scope,
      });
      try {
        const initialBoot = await postRosterSettings(runtime, { action: "bootstrap" });
        expect(initialBoot.response.status, JSON.stringify(initialBoot.body)).toBe(200);
        const sessionKey = initialBoot.body.sessionKey as string;

        const [appliedH, activeH, expiredH, claimedH, activeNullExactH, expiredNullExactH] = [
          1, 2, 3, 4, 5, 6,
        ].map((n) => `00000000-0000-4000-8c00-00000000000${n}`);

        const digests: Record<string, string> = {};
        const stageDraft = async (handle: string, studentId: string, name: string) => {
          const res = await postRosterSettings(runtime, {
            action: "stage_roster",
            sessionKey,
            handle,
            input: { termId: "term", rows: [{ studentId, name }], resolutions: [] },
            attestations: [{ row: 1, studentId, evidenceReference: name }],
          });
          expect(res.response.status, `${handle}:${JSON.stringify(res.body)}`).toBe(200);
          digests[handle] = res.body.result.digest as string;
        };
        const readMeta = async (handle: string) =>
          (
            await db.query(
              `select p.id as plan_id, p.payload_digest as digest, j.application_id::text as app_id
               from public.clearance_roster_recovery_journal j
               join public.clearance_roster_plans p
                 on p.actor=j.actor and p.term_id=j.term_id and p.request_id=j.stage_id::text
               where j.handle=$1::uuid`,
              [handle],
            )
          ).rows[0] as { plan_id: string; digest: string; app_id: string };

        // Stage and apply each applied draft sequentially so plan expectedRevision matches.
        await stageDraft(appliedH, "RLB-001", "Rollback Claimed Applied");
        const confirmed = await postRosterSettings(runtime, {
          action: "confirm_roster",
          sessionKey,
          handle: appliedH,
          digest: digests[appliedH],
          reviewedExactIds: true,
          confirmedImport: true,
        });
        expect(confirmed.response.status, JSON.stringify(confirmed.body)).toBe(200);
        expect(confirmed.body.result.status).toBe("applied");

        // Commit exact saved-plan receipts directly while leaving journal.application SQL NULL.
        const nullReceipts: Record<string, Record<string, unknown>> = {};
        for (const [handle, studentId, name, expectedRevision] of [
          [activeNullExactH, "RLB-005", "Rollback Active Null Receipt", 2],
          [expiredNullExactH, "RLB-006", "Rollback Expired Null Receipt", 3],
        ] as const) {
          await stageDraft(handle, studentId, name);
          const meta = await readMeta(handle);
          const applied = await withClearanceOperatorTransaction(
            pool,
            async () => ({ subject: testActor, primaryEpoch: 1 }),
            { actor: testActor, termId: "term", sessionScope },
            async (c) =>
              (
                await c.query(
                  "SELECT public.clearance_apply_roster_plan($1::text,$2::text,$3::text,$4::uuid,$5::text) AS result",
                  [testActor, "term", meta.app_id, meta.plan_id, meta.digest],
                )
              ).rows[0].result as Record<string, unknown>,
          );
          expect(applied).toMatchObject({
            status: "applied",
            requestId: meta.app_id,
            planId: meta.plan_id,
            digest: meta.digest,
            revision: expectedRevision,
            insertedIdentities: 1,
            insertedMemberships: 1,
            historicalReceipt: true,
          });
          nullReceipts[handle] = applied;
        }

        for (const [handle, studentId, name] of [
          [activeH, "RLB-002", "Rollback Active Review"],
          [expiredH, "RLB-003", "Rollback Expired Unclaimed"],
          [claimedH, "RLB-004", "Rollback Claimed Pending"],
        ] as const) {
          await stageDraft(handle, studentId, name);
        }
        const claimedMeta = await readMeta(claimedH);
        expect(
          await claimDraftViaSql(
            pool,
            testActor,
            sessionScope,
            claimedH,
            claimedMeta.plan_id,
            claimedMeta.digest,
          ),
        ).toBe(true);
        await db.query(
          `update public.clearance_roster_plans p
           set created_at=now()-interval '25 hours', expires_at=now()-interval '1 hour'
           from public.clearance_roster_recovery_journal j
           where j.handle=any($1::uuid[])
             and p.actor=j.actor and p.term_id=j.term_id and p.request_id=j.stage_id::text`,
          [[expiredH, claimedH, expiredNullExactH]],
        );
        expect(
          (
            await db.query(
              "select count(*)::int as cnt from public.clearance_roster_recovery_journal where handle=any($1::uuid[]) and application is null",
              [[activeNullExactH, expiredNullExactH]],
            )
          ).rows,
        ).toEqual([{ cnt: 2 }]);

        // Mirror previous app (pre-20261216130527) list + SAVEPOINT per-handle setup_read flow.
        const readAsPreviousApp = () =>
          withClearanceOperatorTransaction(
            pool,
            async () => ({ subject: testActor, primaryEpoch: 1 }),
            { actor: testActor, termId: "term", sessionScope },
            async (c) => {
              const listRes = await c.query(
                "SELECT public.clearance_roster_journal($1::text,$2::text,$3::bigint,'list',$4::jsonb) AS result",
                [testActor, sessionScope, 1, JSON.stringify({ limit: 20, after: "" })],
              );
              const batch = listRes.rows[0].result as Array<{ handle: string; termId: string }>;
              const listedHandles = batch.map((item) => item.handle);
              const pendingHandles: string[] = [];
              const statuses: Record<string, Record<string, unknown>> = {};
              for (const item of batch) {
                if (item.termId !== "term") continue;
                await c.query("SAVEPOINT roster_journal_read");
                const readRes = await c.query(
                  "SELECT public.clearance_roster_setup_read($1::text,$2::text,$3::bigint,$4::uuid,$5::text) AS result",
                  [testActor, sessionScope, 1, item.handle, "term"],
                );
                await c.query("RELEASE SAVEPOINT roster_journal_read");
                const result = readRes.rows[0].result as Record<string, unknown>;
                statuses[item.handle] = result;
                if (result.status === "review" || result.status === "pending") {
                  pendingHandles.push(item.handle);
                }
              }
              return { listedHandles, pendingHandles, statuses };
            },
          );

        // App-first rollback retaining upgraded 20261216130527 SQL keeps both active and expired
        // NULL-claim matching receipts applied and excluded from pendingHandles.
        expect(await discoverHandlesViaSql(db, testActor, sessionScope, "term")).toEqual([
          activeH,
          claimedH,
        ]);
        const retained = await readAsPreviousApp();
        expect(retained.listedHandles).toEqual([
          activeH,
          expiredH,
          claimedH,
          activeNullExactH,
          expiredNullExactH,
        ]);
        expect(retained.pendingHandles).toEqual([activeH, claimedH]);
        expect(retained.statuses[activeH].status).toBe("review");
        expect(retained.statuses[expiredH]).toEqual({
          status: "expired",
          automaticRetryAllowed: false,
        });
        expect(retained.statuses[claimedH]).toEqual({
          status: "pending",
          handle: claimedH,
          receipt: { status: "unknown", automaticRetryAllowed: false },
          automaticRetryAllowed: false,
        });
        for (const handle of [activeNullExactH, expiredNullExactH]) {
          expect(retained.statuses[handle], handle).toEqual({
            status: "applied",
            handle,
            receipt: nullReceipts[handle],
            automaticRetryAllowed: false,
          });
          const inspected = await postRosterSettings(runtime, {
            action: "inspect_roster",
            sessionKey,
            handle,
          });
          expect(inspected.response.status, `${handle}:inspect`).toBe(200);
          expectPrivacyHeaders(inspected.response);
          expect(inspected.body.result).toEqual({
            status: "applied",
            handle,
            receipt: nullReceipts[handle],
            automaticRetryAllowed: false,
            confirmationAllowed: false,
          });
          const reconfirm = await postRosterSettings(runtime, {
            action: "confirm_roster",
            sessionKey,
            handle,
            digest: digests[handle],
            reviewedExactIds: true,
            confirmedImport: true,
          });
          expect(reconfirm.response.status, `${handle}:confirm`).toBe(200);
          expectPrivacyHeaders(reconfirm.response);
          expect(reconfirm.body.result).toEqual(inspected.body.result);
        }

        // Recheck both clearance ACL assertions and catalog/index state with upgraded SQL retained.
        for (const [login, role, fn] of [
          ["journey_operator", "fte_clearance_operator", "clearance_assert_operator_acl"],
          ["journey_runtime", "fte_clearance_runtime", "clearance_assert_runtime_acl"],
        ] as const) {
          await db.exec(`SET SESSION AUTHORIZATION ${login}; BEGIN; SET LOCAL ROLE ${role}`);
          try {
            expect((await db.query(`SELECT public.${fn}() AS allowed`)).rows).toEqual([
              { allowed: true },
            ]);
          } finally {
            await db.exec("ROLLBACK; SET SESSION AUTHORIZATION postgres; RESET ROLE");
          }
        }
        expect(
          (
            await db.query(
              "select exists(select 1 from pg_indexes where schemaname='public' and tablename='clearance_roster_recovery_journal' and indexname='clearance_roster_recovery_discovery_scope') as has_index, (select count(*)::int from public.clearance_roster_import_receipts) as receipts",
            )
          ).rows,
        ).toEqual([{ has_index: true, receipts: 3 }]);

        // Regression proof: restoring prior 20261110000011 clearance_roster_setup_read reverts
        // active NULL-claim matching receipt from applied to review and expired one to expired.
        const oldMigrationSql = readFileSync(
          new URL(
            "../supabase/migrations/20261110000011_roster_setup_requests.sql",
            import.meta.url,
          ),
          "utf8",
        );
        const oldReadFn = oldMigrationSql.match(
          /create function public\.clearance_roster_setup_read[\s\S]*?end \$\$;/,
        )?.[0];
        expect(oldReadFn).toBeDefined();
        await db.exec(oldReadFn!.replace(/^create function/, "create or replace function"));

        const reverted = await readAsPreviousApp();
        expect(reverted.pendingHandles).toEqual([activeH, claimedH, activeNullExactH]);
        expect(reverted.statuses[activeNullExactH]).toMatchObject({
          status: "review",
          handle: activeNullExactH,
          digest: digests[activeNullExactH],
        });
        expect(reverted.statuses[expiredNullExactH]).toEqual({
          status: "expired",
          automaticRetryAllowed: false,
        });
        const activeInspectAfterRestore = await postRosterSettings(runtime, {
          action: "inspect_roster",
          sessionKey,
          handle: activeNullExactH,
        });
        expect(activeInspectAfterRestore.response.status).toBe(200);
        expect(activeInspectAfterRestore.body.result).toMatchObject({
          status: "review",
          handle: activeNullExactH,
          confirmationAllowed: true,
        });
        const expiredInspectAfterRestore = await postRosterSettings(runtime, {
          action: "inspect_roster",
          sessionKey,
          handle: expiredNullExactH,
        });
        expect(expiredInspectAfterRestore.response.status).toBe(200);
        expect(expiredInspectAfterRestore.body.result).toEqual({
          status: "expired",
          automaticRetryAllowed: false,
          confirmationAllowed: false,
        });
        const claims = operatorClaims(testActor, sessionScope, 1, "term");
        expect(
          await callSetupReadViaSql(db, {
            actor: testActor,
            scope: sessionScope,
            epoch: 1,
            handle: appliedH,
            term: "term",
            claims,
          }),
        ).toMatchObject({ status: "applied", handle: appliedH });
      } finally {
        await runtime.close();
      }
    } finally {
      await db.close();
    }
  }, 60_000);
});
