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
import StudentRosterPage from "../app/(admin)/admin/settings/roster/page";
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
          if (sql.includes("clearance_roster_journal")) return { rows: [{ result: [] }] };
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

  function makeJournalEntry(
    handle: string,
    sessionScope: string,
    overrides: Record<string, unknown> = {},
  ) {
    return {
      handle,
      actor,
      sessionScope,
      epoch: 1,
      termId: unitScope.termId,
      stageId: "00000000-0000-4000-8000-000000000501",
      applicationId: "00000000-0000-4000-8000-000000000502",
      application: null,
      ...overrides,
    };
  }

  function validReviewRead(item: ReturnType<typeof makeJournalEntry>) {
    return {
      status: "review",
      handle: item.handle,
      digest: validDigest,
      expiresAt: "2099-01-01T00:00:00.000Z",
      rows: [{ sourceRow: 1, studentId: "S-1", name: "Synthetic One" }],
      newIdentities: 1,
      newMemberships: 1,
      journal: item,
      request: {
        termId: item.termId,
        requestId: item.applicationId,
        planId: "00000000-0000-4000-8000-000000000503",
        digest: validDigest,
      },
    };
  }

  it("filters pendingHandles to review/pending only, validates journal/read shapes + RFC 4122 UUIDs, fails closed on 250-page overflow (503) & insufficient grants (403), and returns 401 on mid-request epoch rotation", async () => {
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

    // 1. Keeps only "review" and "pending" handles (excluding "expired", "unknown", "applied").
    const hReview = "00000000-0000-4000-8000-000000000401";
    const hPending = "00000000-0000-4000-8000-000000000402";
    const hExpired = "00000000-0000-4000-8000-000000000403";
    const hUnknown = "00000000-0000-4000-8000-000000000404";
    const hApplied = "00000000-0000-4000-8000-000000000405";
    const planId = "00000000-0000-4000-8000-000000000503";

    const reviewItem = makeJournalEntry(hReview, sessionScope, {
      stageId: "00000000-0000-4000-8000-000000000511",
      applicationId: "00000000-0000-4000-8000-000000000521",
    });
    const pendingAppId = "00000000-0000-4000-8000-000000000522";
    const pendingItem = makeJournalEntry(hPending, sessionScope, {
      stageId: "00000000-0000-4000-8000-000000000512",
      applicationId: pendingAppId,
      application: {
        termId: unitScope.termId,
        requestId: pendingAppId,
        planId,
        digest: validDigest,
      },
    });
    const expiredItem = makeJournalEntry(hExpired, sessionScope, {
      stageId: "00000000-0000-4000-8000-000000000513",
      applicationId: "00000000-0000-4000-8000-000000000523",
    });
    const unknownItem = makeJournalEntry(hUnknown, sessionScope, {
      stageId: "00000000-0000-4000-8000-000000000514",
      applicationId: "00000000-0000-4000-8000-000000000524",
    });
    const appliedAppId = "00000000-0000-4000-8000-000000000525";
    const appliedItem = makeJournalEntry(hApplied, sessionScope, {
      stageId: "00000000-0000-4000-8000-000000000515",
      applicationId: appliedAppId,
      application: {
        termId: unitScope.termId,
        requestId: appliedAppId,
        planId,
        digest: validDigest,
      },
    });
    const readMap = new Map<string, unknown>([
      [hReview, validReviewRead(reviewItem)],
      [
        hPending,
        {
          status: "pending",
          handle: hPending,
          receipt: { status: "unknown", automaticRetryAllowed: false },
          automaticRetryAllowed: false,
        },
      ],
      [hExpired, { status: "expired", automaticRetryAllowed: false }],
      [hUnknown, { status: "unknown", automaticRetryAllowed: false }],
      [
        hApplied,
        {
          status: "applied",
          handle: hApplied,
          receipt: {
            status: "applied",
            requestId: appliedAppId,
            planId,
            digest: validDigest,
            revision: 1,
            insertedIdentities: 1,
            insertedMemberships: 1,
            historicalReceipt: true,
          },
          automaticRetryAllowed: false,
        },
      ],
    ]);

    let journalHandler: (values?: readonly unknown[]) => unknown = () => [
      reviewItem,
      pendingItem,
      expiredItem,
      unknownItem,
      appliedItem,
    ];
    let readHandler: (handle: string) => unknown = (handle) => readMap.get(handle);
    let contextHandler: () => unknown = () => makeContextResult();
    const txCommands: string[] = [];

    mocks.pool = {
      connect: async () => ({
        query: async (sql: string, values?: readonly unknown[]) => {
          if (sql === "COMMIT" || sql === "ROLLBACK") txCommands.push(sql);
          if (sql.includes("clearance_assert_operator_acl")) return { rows: [{ allowed: true }] };
          if (sql.includes("clearance_operator_context"))
            return { rows: [{ result: contextHandler() }] };
          if (sql.includes("clearance_roster_journal")) {
            return { rows: [{ result: journalHandler(values) }] };
          }
          if (sql.includes("clearance_roster_setup_read")) {
            return { rows: [{ result: readHandler(String(values?.[3])) }] };
          }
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
    expect((await filteredRes.json()).result.pendingHandles).toEqual([hReview, hPending]);

    // 2. Malformed SQL journal payloads fail closed with 503.
    const badJournalCases: unknown[] = [
      { notAnArray: true },
      Array.from({ length: 21 }, (_, idx) =>
        makeJournalEntry(
          `00000000-0000-4000-8000-${(idx + 1).toString(16).padStart(12, "0")}`,
          sessionScope,
        ),
      ),
      [makeJournalEntry("00000000-0000-0000-8000-000000000401", sessionScope)], // non-RFC-4122 version nibble 0
      [makeJournalEntry("00000000-0000-4000-0000-000000000401", sessionScope)], // non-RFC-4122 variant nibble 0
      [
        makeJournalEntry(hReview, sessionScope, {
          actor: "officer:00000000-0000-4000-8000-000000000099",
        }),
      ],
      [makeJournalEntry(hReview, sessionScope, { epoch: 2 })],
      [makeJournalEntry(hReview, "b".repeat(64))],
      [reviewItem, reviewItem], // duplicate / non-ascending handle
    ];
    for (const bad of badJournalCases) {
      journalHandler = () => bad;
      const res = await postBootstrap(runtime);
      expect(res.status, JSON.stringify(bad)).toBe(503);
      expectPrivacyHeaders(res);
    }

    // 3. Malformed clearance_roster_setup_read payloads fail closed with 503.
    journalHandler = () => [reviewItem];
    for (const badRead of [
      null,
      { status: "bogus", automaticRetryAllowed: false },
      { status: "expired", automaticRetryAllowed: true },
      { ...validReviewRead(reviewItem), digest: "bad-digest" },
      {
        ...validReviewRead(reviewItem),
        journal: { ...reviewItem, actor: "officer:00000000-0000-4000-8000-000000000099" },
      },
      { ...validReviewRead(reviewItem), extraField: true },
    ]) {
      readHandler = () => badRead;
      const res = await postBootstrap(runtime);
      expect(res.status, JSON.stringify(badRead)).toBe(503);
      expectPrivacyHeaders(res);
    }

    // 4. 250-page overflow (250 full pages of 20 items) fails closed with 503.
    let journalPages = 0;
    journalHandler = () => {
      const pageIdx = journalPages++;
      return Array.from({ length: 20 }, (_, i) => {
        const seq = pageIdx * 20 + i + 1;
        const h = `00000000-0000-4000-8000-${seq.toString(16).padStart(12, "0")}`;
        return makeJournalEntry(h, sessionScope, { termId: "other-term" });
      });
    };
    const overflowRes = await postBootstrap(runtime);
    expect(overflowRes.status).toBe(503);
    expectPrivacyHeaders(overflowRes);
    expect(journalPages).toBe(250);

    // 5. Insufficient grants returned from clearance_operator_context fail closed with 403.
    journalHandler = () => [];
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

    // 6. Mid-request epoch rotation during journal/read returns 401 (not 503) and rolls back.
    contextHandler = () => makeContextResult();
    txCommands.length = 0;
    journalHandler = () => {
      mocks.primary.mockResolvedValue([{ ...account, sessionEpoch: "2" }]);
      return [reviewItem];
    };
    readHandler = () => validReviewRead(reviewItem);
    const rotatedJournalRes = await postBootstrap(runtime);
    expect(rotatedJournalRes.status).toBe(401);
    expectPrivacyHeaders(rotatedJournalRes);
    expect(txCommands).toEqual(["ROLLBACK"]);

    mocks.primary.mockResolvedValue([account]);
    txCommands.length = 0;
    journalHandler = () => [reviewItem];
    readHandler = () => {
      mocks.primary.mockResolvedValue([{ ...account, sessionEpoch: "2" }]);
      return validReviewRead(reviewItem);
    };
    const rotatedReadRes = await postBootstrap(runtime);
    expect(rotatedReadRes.status).toBe(401);
    expectPrivacyHeaders(rotatedReadRes);
    expect(txCommands).toEqual(["ROLLBACK"]);

    // Mid-request sessionScope / cookie disappearance returns 401 (not 503) and rolls back.
    mocks.primary.mockResolvedValue([account]);
    txCommands.length = 0;
    journalHandler = () => [reviewItem];
    readHandler = () => {
      mocks.jar.set(SECURE_SESSION_COOKIE, createAccountSession(account));
      return validReviewRead(reviewItem);
    };
    const rotatedScopeRes = await postBootstrap(runtime);
    expect(rotatedScopeRes.status).toBe(401);
    expectPrivacyHeaders(rotatedScopeRes);
    expect(txCommands).toEqual(["ROLLBACK"]);

    await runtime.close();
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
        .filter((name) => name.endsWith(".sql") && name < "20261130000501")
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
      .filter((name) => name.endsWith(".sql"))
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
    const csv = "Student ID,Name\nS-101,Synthetic One\nS-102,Synthetic Two\n";
    const responses = new Map<string, number>();
    let db: Awaited<ReturnType<typeof openMigratedRosterDb>>["db"];
    let root: Root | undefined;
    let win: (Window & typeof globalThis) | undefined;
    let officerSections: string[];

    beforeEach(async () => {
      const opened = await openMigratedRosterDb(account);
      db = opened.db;
      mocks.pool = opened.pool;
      await db.query(
        `insert into admin_accounts(id,council_id,email,active,session_epoch,sections)
         values($1,'fte-ssc','roster-officer@example.invalid',true,1,'{dashboard}')`,
        [officerId],
      );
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
        responses.set(JSON.parse(String(init?.body)).action, response.status);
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
      await act(async () => findButton(container, "Load 2 students").click());
      await act(async () => {
        findButton(container, "Preview roster").click();
        await awaitResponse("preview_roster", 200);
      });
      await act(async () => {
        findButton(container, "Stage roster for review").click();
        await awaitResponse("stage_roster", 200);
      });
      const confirmation = container.querySelector<HTMLInputElement>(
        '[aria-label="Roster confirmation"] input[type="checkbox"]',
      )!;
      await act(async () => confirmation.click());
      return container;
    }

    it("imports a CSV through the ordinary page and POST with the Clearance section", async () => {
      const container = await stageCsvThroughPage();
      await act(async () => {
        findButton(container, "Confirm roster import").click();
        await awaitResponse("confirm_roster", 200);
        await awaitResponse("reload", 200);
      });
      expect(
        container.querySelector('[aria-label="Applied roster import"]')?.textContent,
      ).toContain("Inserted memberships: 2");
      expect(container.textContent).toContain("S-101 · Synthetic One");
      expect(container.textContent).toContain("S-102 · Synthetic Two");
      expect(await readLedger()).toEqual({
        memberships: [
          { term_id: "term", student_id: "S-101" },
          { term_id: "term", student_id: "S-102" },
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
            rows: [{ studentId: "S-101", name: "Synthetic One" }],
            resolutions: [],
          },
          attestations: [{ row: 1, studentId: "S-101", evidenceReference: "synthetic.csv" }],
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
      await db.query("update admin_accounts set sections='{dashboard}' where id=$1", [officerId]);
      officerSections = ["dashboard"];
      await act(async () => {
        findButton(container, "Confirm roster import").click();
        await awaitResponse("confirm_roster", 403);
      });
      expect(stagedLedger).toEqual({ memberships: [], revision: 0, receipts: [] });
      expect(await readLedger()).toEqual(stagedLedger);
      expect(container.querySelector('[aria-label="Applied roster import"]')).toBeNull();
      expect(container.textContent).toContain("could not be confirmed");
    });
  });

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
    } finally {
      await runtime.close();
      await db.close();
    }
  }, 60_000);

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

  it("paginates > 20 pending handles across journal pages while excluding other-term and expired drafts", async () => {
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

  it("keeps claims recoverable and checks out-of-term identity conflicts only at confirmation", async () => {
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

      const postRoute = async (payload: Record<string, unknown>) => {
        const response = await POST(
          new Request(`${origin}/api/admin/settings/roster`, {
            method: "POST",
            headers: { host: mocks.host, origin, "content-type": "application/json" },
            body: JSON.stringify(payload),
          }),
        );
        return { response, body: await response.json() };
      };

      const boot = await postRoute({ action: "bootstrap" });
      expect(boot.response.status, JSON.stringify(boot.body)).toBe(200);
      expectPrivacyHeaders(boot.response);
      const sessionKey = boot.body.sessionKey as string;

      // 1. Comma-keyed JSON fails closed with 400 on the real POST route.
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
      expect(dirPreview.body.result.unresolvedCount).toBe(0);
      expect(dirPreview.body.result.candidateCount).toBe(3);
      expect(
        dirPreview.body.result.reviewed.map(
          ({ status, problems }: { status: string; problems: string[] }) => ({ status, problems }),
        ),
      ).toEqual(Array.from({ length: 3 }, () => ({ status: "new_id_candidate", problems: [] })));
      await db.exec(
        "update clearance_roster_identities set display_name='Conflicting Name' where student_id='26-0101'",
      );
      const afterRename = await postRoute(previewPayload);
      expect(afterRename.response.status).toBe(200);
      expect(afterRename.body).toEqual(dirPreview.body);
      await db.exec(
        "update clearance_roster_identities set display_name='Preexisting Conflict' where student_id='26-0101'",
      );

      const conflictHandle = "00000000-0000-4000-8000-000000004002";
      const conflict = await postRoute({
        action: "stage_roster",
        sessionKey,
        handle: conflictHandle,
        input: { ...previewPayload.input, rows: [previewPayload.input.rows[1]] },
        attestations: [
          { row: 1, studentId: "26-0101", evidenceReference: "Synthetic enrollment list" },
        ],
      });
      expect(conflict.response.status).toBe(200);
      expect(conflict.body.result).not.toHaveProperty("newIdentities");
      const confirmation = await postRoute({
        action: "confirm_roster",
        sessionKey,
        handle: conflictHandle,
        digest: conflict.body.result.digest,
        reviewedExactIds: true,
        confirmedImport: true,
      });
      expect(confirmation.response.status).toBe(503);
      expect(JSON.stringify(confirmation.body)).not.toContain("Preexisting Conflict");
      const inspectedConflict = await postRoute({
        action: "inspect_roster",
        sessionKey,
        handle: conflictHandle,
      });
      expect(inspectedConflict.body.result.status).toBe("review");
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

      // 3. Stage a plan and claim its journal entry without inserting a receipt (in-flight/interrupted apply).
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
          "select id from public.clearance_roster_plans where actor=$1 and term_id='term' order by created_at desc limit 1",
          [testActor],
        )
      ).rows[0] as { id: string };

      const claimed = await withClearanceOperatorTransaction(
        pool,
        async () => ({ subject: testActor, primaryEpoch: 1 }),
        { actor: testActor, termId: "term", sessionScope },
        async (c) => {
          const readJournal = await c.query(
            "SELECT public.clearance_roster_journal($1::text,$2::text,$3::bigint,'read',$4::jsonb) AS result",
            [testActor, sessionScope, 1, JSON.stringify({ handle: claimedHandle })],
          );
          const record = readJournal.rows[0].result as {
            termId: string;
            applicationId: string;
          };
          const claimRes = await c.query(
            "SELECT public.clearance_roster_journal($1::text,$2::text,$3::bigint,'claim',$4::jsonb) AS result",
            [
              testActor,
              sessionScope,
              1,
              JSON.stringify({
                handle: claimedHandle,
                record,
                request: {
                  termId: record.termId,
                  requestId: record.applicationId,
                  planId: planRow.id,
                  digest: staged.body.result.digest,
                },
              }),
            ],
          );
          return claimRes.rows[0].result;
        },
      );
      expect(claimed).toBe(true);
      expect(
        (await db.query("select count(*)::int as n from public.clearance_roster_import_receipts"))
          .rows,
      ).toEqual([{ n: 0 }]);

      // 4. With clearance_roster_import_grants active, bootstrap lists the claimed handle and inspect_roster returns status "pending".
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
});
