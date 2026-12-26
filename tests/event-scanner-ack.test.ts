import { readFileSync } from "node:fs";
import { webcrypto } from "node:crypto";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import * as feedback from "../src/components/admin/event-attendance/scanner-feedback";
import { createScannerPause } from "../src/components/admin/event-attendance/scanner-pause";

type Result = { kind: string; message: string; hint?: string; student?: { studentId: string } };

const source = readFileSync("src/components/admin/event-attendance/event-scanner.tsx", "utf8");
const body = source.slice(
  source.indexOf("  async function scan("),
  source.indexOf("  async function startCamera("),
);
const js = ts.transpileModule(body, {
  compilerOptions: { target: ts.ScriptTarget.ES2022 },
}).outputText;

type HarnessSnapshot = {
  actor: string;
  code: string;
  eventId: string;
  title: string;
  revision: number;
  deviceId: string;
  preparedAt: string;
  expiresAt: string;
  sessions: Array<{ id: string; title: string; opensAt: string; closesAt: string }>;
  registrations: unknown[];
  recordedKeys: string[];
};

type HarnessScopeState = {
  replayRecorded?: boolean;
  activeDeviceId: string | null;
  pendingReleases: unknown[];
  snapshot: HarnessSnapshot | undefined;
  snapshotExpired: boolean;
  hasTombstone: boolean;
  attempts: unknown[];
  pendingCount: number;
  reviewCount: number;
};

function harness(
  request: (body: { token?: string; registrationId?: string }) => Promise<unknown>,
  onLine = true,
  options: {
    beforeVerify?: () => Promise<void>;
    readOfflineScope?: () => Promise<HarnessScopeState>;
    offline?: (
      attemptId: string,
      capturedAt: string,
      sessionId: string,
      token?: string,
      registrationId?: string,
    ) => Promise<{ id: string; student: { studentId: string; name?: string } } | undefined>;
  } = {},
) {
  const state: {
    result?: Result;
    lastUndo?: unknown;
    calls: number;
    verifyCalls: number;
    offlineCalls: number;
    denyAccessCalls: number;
    busyChanges: boolean[];
    feedbackCalls: string[];
    now: number;
    signedOut: boolean;
    durableValid: boolean;
    accessDenied: boolean;
    cameraStopped: number;
  } = {
    calls: 0,
    verifyCalls: 0,
    offlineCalls: 0,
    denyAccessCalls: 0,
    busyChanges: [],
    feedbackCalls: [],
    now: 1_000_000,
    signedOut: false,
    durableValid: true,
    accessDenied: false,
    cameraStopped: 0,
  };
  const pause = createScannerPause();
  const ref = <T>(current: T) => ({ current });
  class HarnessRequestError extends Error {
    constructor(
      message: string,
      readonly status: number,
    ) {
      super(message);
    }
  }
  const verifyCurrent = async () => {
    state.verifyCalls += 1;
    await options.beforeVerify?.();
    if (!state.durableValid) state.signedOut = true;
    return !state.signedOut;
  };
  const defaultSnapshot: HarnessSnapshot | undefined = onLine
    ? undefined
    : {
        actor: "actor-1",
        code: "synthetic",
        eventId: "event-1",
        title: "Synthetic Event",
        revision: 1,
        deviceId: "device-1",
        preparedAt: new Date(state.now - 10_000).toISOString(),
        expiresAt: new Date(state.now + 3_600_000).toISOString(),
        sessions: [
          {
            id: "session-1",
            title: "AM In",
            opensAt: new Date(state.now - 60_000).toISOString(),
            closesAt: new Date(state.now + 7_200_000).toISOString(),
          },
        ],
        registrations: [],
        recordedKeys: [],
      };
  const snap = ref<HarnessSnapshot | undefined>(defaultSnapshot);
  const scanAck = ref<Record<string, unknown> | undefined>(undefined);
  const failedScan = ref<Record<string, unknown> | undefined>(undefined);
  const handleSnapshotExpiry = () => {
    snap.current = undefined;
    scanAck.current = undefined;
    failedScan.current = undefined;
  };
  const applyScopeState = (scope: HarnessScopeState) => {
    if (!scope.snapshot || scope.snapshotExpired) {
      snap.current = undefined;
      if (scanAck.current?.scopeDeviceId) scanAck.current = undefined;
      return;
    }
    const prev = snap.current;
    if (
      !prev ||
      prev.deviceId !== scope.snapshot.deviceId ||
      prev.preparedAt !== scope.snapshot.preparedAt ||
      prev.expiresAt !== scope.snapshot.expiresAt
    ) {
      snap.current = scope.snapshot;
      if (prev) {
        scanAck.current = undefined;
        failedScan.current = undefined;
      }
    }
  };
  const defaultReadOfflineScope = async (): Promise<HarnessScopeState> => {
    const active = snap.current;
    const expired = Boolean(active && state.now >= Date.parse(active.expiresAt));
    return {
      activeDeviceId: active ? active.deviceId : null,
      replayRecorded: true,
      pendingReleases: [],
      snapshot: active && !expired ? active : undefined,
      snapshotExpired: expired,
      hasTombstone: false,
      attempts: [],
      pendingCount: 0,
      reviewCount: 0,
    };
  };
  const denied = ref(false);
  const stopCamera = () => {
    state.cameraStopped += 1;
  };
  const denyAccess = () => {
    state.denyAccessCalls += 1;
    denied.current = true;
    pause.denyAccess();
    state.accessDenied = true;
    stopCamera();
    snap.current = undefined;
    scanAck.current = undefined;
    failedScan.current = undefined;
    state.result = undefined;
    state.lastUndo = null;
  };
  const bindings: Record<string, unknown> = {
    ...feedback,
    actor: "actor-1",
    live: ref(true),
    denied,
    inFlight: ref(false),
    pause,
    session: {
      isCurrent: () => !state.signedOut,
      verify: verifyCurrent,
    },
    canUseRoster: () => !state.signedOut && !pause.isBlocked(),
    verifySession: async () => (await verifyCurrent()) && !pause.isBlocked(),
    selection: ref("session-1"),
    snap,
    scanAck,
    failedScan,
    mirrorAttendance: async () => {},
    offlineFailure: ref(0),
    handleSnapshotExpiry,
    readOfflineScope: () =>
      options.readOfflineScope ? options.readOfflineScope() : defaultReadOfflineScope(),
    applyScopeState,
    passPattern: /^FTE1:/,
    sessionTitle: "AM In",
    setResult: (r: Result) => {
      state.result = r;
    },
    setAccessDenied: (value: boolean) => {
      state.accessDenied = value;
    },
    stopCamera,
    denyAccess,
    isAuthDenial: (error: unknown) =>
      error instanceof HarnessRequestError && (error.status === 401 || error.status === 403),
    giveFeedback: (kind: string) => {
      state.feedbackCalls.push(kind);
    },
    feedbackRef: ref(false),
    setBusy: (busy: boolean) => {
      state.busyChanges.push(busy);
    },
    setFindOpen: () => {},
    crypto: webcrypto,
    navigator: { onLine },
    Date: class extends Date {
      static now() {
        return state.now;
      }
    },
    offline: async (
      attemptId: string,
      capturedAt: string,
      sessionId: string,
      token?: string,
      registrationId?: string,
    ) => {
      state.offlineCalls += 1;
      if (options.offline) {
        return options.offline(attemptId, capturedAt, sessionId, token, registrationId);
      }
      if (token === "FTE1:B") throw new Error("Not registered / revoked / wrong event.");
      return { id: "reg-a", student: { studentId: "A", name: "Student A" } };
    },
    endpoint: "/synthetic",
    event: { code: "synthetic" },
    request: async (_url: string, payload: { token?: string; registrationId?: string }) => {
      state.calls++;
      return request(payload);
    },
    setLastUndo: (value: unknown) => {
      state.lastUndo = value;
    },
    setCounts: () => {},
    TransportError: class extends Error {},
    RequestError: HarnessRequestError,
    plainResult: (message: string) => ({ message }),
  };
  const scan = new Function(...Object.keys(bindings), `${js}; return scan;`)(
    ...Object.values(bindings),
  ) as (token?: string, registrationId?: string) => Promise<void>;
  return { scan, state, bindings, pause, RequestError: HarnessRequestError };
}

const recordA = {
  duplicate: false,
  record: {
    id: "record-a",
    sessionId: "session-1",
    checkedAt: new Date(0).toISOString(),
    student: { studentId: "A", name: "Student A" },
  },
};

describe("scanner debounce acknowledgement (FLOW-01)", () => {
  it("Given A recorded and B rejected, When B is rescanned within 4s, Then a new request is made and A is never shown for B", async () => {
    const { scan, state } = harness(async (payload) => {
      if (payload.token === "FTE1:A") return recordA;
      throw new Error("Not registered / revoked / wrong event.");
    });
    await scan("FTE1:A");
    expect(state.result?.kind).toBe("recorded");
    state.now += 500;
    await scan("FTE1:B");
    expect(state.result?.kind).toBe("error");
    state.now += 1500;
    await scan("FTE1:B");
    expect(state.calls).toBe(3);
    expect(state.result?.kind).toBe("error");
    expect(state.result?.message).not.toBe("Already scanned just now");
    expect(state.result?.hint ?? "").not.toContain("Student A");
    expect(state.result?.student?.studentId).not.toBe("A");
  });

  it("Given B just failed, camera frames of the same pass within the hold keep the error without hammering the server", async () => {
    const { scan, state } = harness(async () => {
      throw new Error("Not registered / revoked / wrong event.");
    });
    await scan("FTE1:B");
    state.now += 100;
    await scan("FTE1:B");
    expect(state.calls).toBe(1);
    expect(state.result?.kind).toBe("error");
    state.now += feedback.SCAN_RETRY_HOLD_MS;
    await scan("FTE1:B");
    expect(state.calls).toBe(2);
  });

  it("Given A recorded, When A is re-presented within 4s, Then it says already scanned for A without a new request", async () => {
    const { scan, state } = harness(async () => recordA);
    await scan("FTE1:A");
    state.now += 1000;
    await scan("FTE1:A");
    expect(state.calls).toBe(1);
    expect(state.result?.message).toBe("Already scanned just now");
    expect(state.result?.hint).toBe("Already counted: Student A");
    state.now += feedback.SCAN_ACK_MS;
    await scan("FTE1:A");
    expect(state.calls).toBe(2);
  });

  it("keeps the acknowledged student when continuous QR frames replace a server duplicate's timestamp message", async () => {
    const { scan, state } = harness(async () => ({ ...recordA, duplicate: true }));
    await scan("FTE1:A");
    expect(state.result?.message).toMatch(/^Already recorded at /);
    for (let frame = 0; frame < 39; frame++) {
      state.now += 100;
      await scan("FTE1:A");
      expect(state.calls).toBe(1);
      expect(state.result?.kind).toBe("duplicate");
      expect(state.result?.message).toBe("Already scanned just now");
      expect(state.result?.student?.studentId).toBe("A");
    }
    state.now += 100;
    await scan("FTE1:A");
    expect(state.calls).toBe(2);
    expect(state.result?.message).toMatch(/^Already recorded at /);
  });

  it("binds the acknowledgement to the session: the same pass in another session makes a new request", async () => {
    const { scan, state, bindings } = harness(async () => recordA);
    await scan("FTE1:A");
    (bindings.selection as { current: string }).current = "session-2";
    state.now += 500;
    await scan("FTE1:A");
    expect(state.calls).toBe(2);
  });

  it("acknowledges a stored offline attempt with a confirmed recorded marker", async () => {
    const { scan, state } = harness(async () => recordA, false);
    await scan("FTE1:B");
    expect(state.result?.kind).toBe("error");
    state.now += 1500;
    await scan("FTE1:B");
    expect(state.result?.message).not.toBe("Already scanned just now");
    await scan("FTE1:A");
    state.now += 500;
    await scan("FTE1:A");
    expect(state.result?.message).toBe("Already scanned just now");
    expect(state.result?.hint).toBe("Already counted: Student A");
  });

  it("does not display a scan response from before sign-out", async () => {
    const sent = Promise.withResolvers<void>();
    const response = Promise.withResolvers<typeof recordA>();
    const { scan, state } = harness(() => {
      sent.resolve();
      return response.promise;
    });
    const pending = scan("FTE1:A");
    await sent.promise;
    state.signedOut = true;
    response.resolve(recordA);
    await pending;
    expect(state.calls).toBe(1);
    expect(state.result).toBeUndefined();
  });

  it("does not display a delayed scan response when durable sign-out invalidation is detected asynchronously", async () => {
    const sent = Promise.withResolvers<void>();
    const response = Promise.withResolvers<typeof recordA>();
    const { scan, state, bindings } = harness(() => {
      sent.resolve();
      return response.promise;
    });
    const pending = scan("FTE1:A");
    await sent.promise;
    // Simulate a peer tab sign-out where localStorage hit quota and no push event arrived yet.
    state.durableValid = false;
    response.resolve(recordA);
    await pending;
    expect(state.calls).toBe(1);
    expect(state.signedOut).toBe(true);
    expect(state.result).toBeUndefined();
    expect((bindings.scanAck as { current?: unknown }).current).toBeUndefined();
  });

  it("verifies durable session before replaying a repeated pass or dispatching an online POST on stale generation", async () => {
    // Repeated token within the 4s ack window must not show the cached student name or POST.
    const repeated = harness(async () => recordA);
    await repeated.scan("FTE1:A");
    expect(repeated.state.calls).toBe(1);
    expect(repeated.state.result?.kind).toBe("recorded");
    repeated.state.result = undefined;
    const feedbackBefore = repeated.state.feedbackCalls.length;
    const busyBefore = repeated.state.busyChanges.length;

    repeated.state.durableValid = false;
    repeated.state.now += 500;
    await repeated.scan("FTE1:A");
    expect(repeated.state.signedOut).toBe(true);
    expect(repeated.state.calls).toBe(1);
    expect(repeated.state.result).toBeUndefined();
    expect(repeated.state.feedbackCalls).toHaveLength(feedbackBefore);
    expect(repeated.state.busyChanges).toHaveLength(busyBefore);

    // New token online must verify durable session before dispatching POST.
    const freshToken = harness(async () => recordA);
    freshToken.state.durableValid = false;
    await freshToken.scan("FTE1:B");
    expect(freshToken.state.signedOut).toBe(true);
    expect(freshToken.state.calls).toBe(0);
    expect(freshToken.state.result).toBeUndefined();
    expect(freshToken.state.busyChanges).toEqual([]);
    expect(freshToken.state.feedbackCalls).toEqual([]);

    // Manual registration selection online must verify durable session before dispatching POST.
    const manualReg = harness(async () => recordA);
    manualReg.state.durableValid = false;
    await manualReg.scan(undefined, "reg-1");
    expect(manualReg.state.signedOut).toBe(true);
    expect(manualReg.state.calls).toBe(0);
    expect(manualReg.state.result).toBeUndefined();
  });

  it("preserves rapid scan de-duplication while durable session verification is pending", async () => {
    const gate = Promise.withResolvers<void>();
    let gateFirst = true;
    const { scan, state } = harness(async () => recordA, true, {
      beforeVerify: async () => {
        if (gateFirst) {
          gateFirst = false;
          await gate.promise;
        }
      },
    });
    const first = scan("FTE1:A");
    const second = scan("FTE1:A");
    gate.resolve();
    await Promise.all([first, second]);
    expect(state.verifyCalls).toBe(2);
    expect(state.calls).toBe(1);
    expect(state.result?.kind).toBe("recorded");

    // A rapid repeated valid pass still replays without busy toggle, feedback, or POST.
    const busyBefore = state.busyChanges.length;
    const feedbackBefore = state.feedbackCalls.length;
    state.now += 500;
    await scan("FTE1:A");
    expect(state.calls).toBe(1);
    expect(state.result?.message).toBe("Already scanned just now");
    expect(state.result?.hint).toBe("Already counted: Student A");
    expect(state.busyChanges).toHaveLength(busyBefore);
    expect(state.feedbackCalls).toHaveLength(feedbackBefore);
  });

  it("latches 403 revocation arriving during sign-out pause so cancelling sign-out stays blocked", async () => {
    const sent = Promise.withResolvers<void>();
    const response = Promise.withResolvers<typeof recordA>();
    const { scan, state, pause, RequestError } = harness(() => {
      sent.resolve();
      return response.promise;
    });
    const pending = scan("FTE1:A");
    await sent.promise;
    pause.setSigningOut(true);
    response.reject(new RequestError("Access revoked.", 403));
    await pending;
    pause.setSigningOut(false);
    expect(state.accessDenied).toBe(true);
    expect(state.cameraStopped).toBe(1);
    expect(pause.isBlocked()).toBe(true);
    expect(state.result).toEqual({ kind: "error", message: "Access revoked." });
    await scan("FTE1:A");
    expect(state.calls).toBe(1);
  });

  it("recentScanAck matches only the same token, session and window and preserves extension fields", () => {
    const ack = {
      token: "FTE1:A",
      sessionId: "s1",
      at: 0,
      student: { studentId: "A", name: "Student A" },
      scopeDeviceId: "device-1",
      preparedAt: "2026-12-18T00:00:00.000Z",
      expiresAt: 60_000,
    };
    const matched = feedback.recentScanAck(ack, "FTE1:A", "s1", 3999);
    expect(matched).toBe(ack);
    expect(matched?.scopeDeviceId).toBe("device-1");
    expect(matched?.preparedAt).toBe("2026-12-18T00:00:00.000Z");
    expect(matched?.expiresAt).toBe(60_000);
    expect(feedback.recentScanAck(ack, "FTE1:A", "s1", 4000)).toBeUndefined();
    expect(feedback.recentScanAck(ack, "FTE1:B", "s1", 10)).toBeUndefined();
    expect(feedback.recentScanAck(ack, "FTE1:A", "s2", 10)).toBeUndefined();
    expect(feedback.recentScanAck(undefined, "FTE1:A", "s1", 10)).toBeUndefined();
  });

  it("refuses cached offline ack replay when durable offline scope is cleared or re-prepared", async () => {
    let durableState: "active" | "reprepared" | "cleared" = "active";
    const repreparedSnapshot: { current?: HarnessSnapshot } = {};
    const { scan, state, bindings } = harness(async () => recordA, false, {
      readOfflineScope: async () => {
        const active = (bindings.snap as { current?: HarnessSnapshot }).current;
        if (durableState === "cleared" || !active) {
          return {
            activeDeviceId: null,
            pendingReleases: [],
            snapshot: undefined,
            snapshotExpired: false,
            hasTombstone: false,
            attempts: [],
            pendingCount: 0,
            reviewCount: 0,
          };
        }
        const current =
          durableState === "reprepared" && repreparedSnapshot.current
            ? repreparedSnapshot.current
            : active;
        return {
          activeDeviceId: current.deviceId,
          replayRecorded: true,
          pendingReleases: [],
          snapshot: current,
          snapshotExpired: false,
          hasTombstone: false,
          attempts: [],
          pendingCount: 0,
          reviewCount: 0,
        };
      },
      offline: async () => {
        if (durableState === "cleared") {
          throw new Error(
            "Prepare offline while online first; this snapshot is missing, expired or changed.",
          );
        }
        if (durableState === "reprepared") {
          throw new Error("Not registered / revoked / wrong event.");
        }
        return { id: "reg-a", student: { studentId: "A", name: "Student A" } };
      },
    });

    await scan("FTE1:A");
    expect(state.offlineCalls).toBe(1);
    state.now += 500;
    await scan("FTE1:A");
    expect(state.offlineCalls).toBe(1);
    expect(state.result?.message).toBe("Already scanned just now");

    // Peer re-prepares same deviceId with a newer preparedAt revoking the pass.
    const initialSnap = (bindings.snap as { current?: HarnessSnapshot }).current!;
    repreparedSnapshot.current = {
      ...initialSnap,
      preparedAt: new Date(state.now + 10_000).toISOString(),
    };
    durableState = "reprepared";
    state.now += 500;
    await scan("FTE1:A");
    expect(state.offlineCalls).toBe(2);
    expect(state.result?.kind).toBe("error");
    expect(state.result?.message).not.toBe("Already scanned just now");
    expect(state.result?.student).toBeUndefined();

    // Fresh offline ack on the re-prepared snapshot, then peer clears durable scope.
    durableState = "active";
    state.now += feedback.SCAN_RETRY_HOLD_MS + 100;
    await scan("FTE1:A");
    expect(state.offlineCalls).toBe(3);

    durableState = "cleared";
    state.now += 500;
    await scan("FTE1:A");
    expect(state.offlineCalls).toBe(4);
    expect(state.result?.kind).toBe("error");
    expect(state.result?.message).not.toBe("Already scanned just now");
    expect(state.result?.student).toBeUndefined();
  });

  it("redacts cached acknowledgements, undo, and snapshot on 401/403 scan denial and drops late scan results", async () => {
    // Subcase 1: scan 401/403 clears prior cached ack and prevents replay inside the 4s window.
    let mode: "ok" | "401" | "403" = "ok";
    const h1 = harness(async () => {
      if (mode === "401") {
        throw new h1.RequestError(
          "Sign in again before syncing. Your pending evidence is retained.",
          401,
        );
      }
      if (mode === "403") {
        throw new h1.RequestError("Officer access revoked.", 403);
      }
      return recordA;
    });
    (h1.bindings.snap as { current?: unknown }).current = { deviceId: "dev-1" };
    await h1.scan("FTE1:A");
    expect(h1.state.result?.student?.studentId).toBe("A");
    expect(h1.state.lastUndo).toBeDefined();
    expect((h1.bindings.scanAck as { current?: unknown }).current).toBeDefined();

    mode = "403";
    h1.state.now += 500;
    await h1.scan("FTE1:B");
    expect(h1.state.denyAccessCalls).toBe(1);
    expect(h1.state.accessDenied).toBe(true);
    expect(h1.state.lastUndo).toBeNull();
    expect((h1.bindings.snap as { current?: unknown }).current).toBeUndefined();
    expect((h1.bindings.scanAck as { current?: unknown }).current).toBeUndefined();
    expect((h1.bindings.failedScan as { current?: unknown }).current).toBeUndefined();
    expect(h1.state.result).toEqual({ kind: "error", message: "Officer access revoked." });
    expect(h1.state.result?.student).toBeUndefined();

    // Re-presenting token A inside the 4s ack window must not replay identity or POST.
    const callsAfterDeny = h1.state.calls;
    h1.state.now += 500;
    await h1.scan("FTE1:A");
    expect(h1.state.calls).toBe(callsAfterDeny);
    expect(h1.state.result).toEqual({ kind: "error", message: "Officer access revoked." });

    // Subcase 2: 401 redirected-auth denial also invokes denyAccess and clears cached ack.
    const h2 = harness(async () => {
      if (mode === "401") {
        throw new h2.RequestError(
          "Sign in again before syncing. Your pending evidence is retained.",
          401,
        );
      }
      return recordA;
    });
    mode = "ok";
    await h2.scan("FTE1:A");
    expect((h2.bindings.scanAck as { current?: unknown }).current).toBeDefined();
    mode = "401";
    h2.state.now += 500;
    await h2.scan("FTE1:B");
    expect(h2.state.denyAccessCalls).toBe(1);
    expect((h2.bindings.scanAck as { current?: unknown }).current).toBeUndefined();
    expect(h2.state.result?.kind).toBe("error");
    expect(h2.state.result?.student).toBeUndefined();

    // Subcase 3: late online scan resolving after external denyAccess drops identity, ack, undo, and feedback.
    const sent = Promise.withResolvers<void>();
    const reply = Promise.withResolvers<typeof recordA>();
    const h3 = harness(() => {
      sent.resolve();
      return reply.promise;
    });
    const inFlight = h3.scan("FTE1:A");
    await sent.promise;
    (h3.bindings.denyAccess as () => void)();
    const feedbackBefore = h3.state.feedbackCalls.length;
    reply.resolve(recordA);
    await inFlight;
    expect(h3.state.result).toBeUndefined();
    expect(h3.state.lastUndo).toBeNull();
    expect((h3.bindings.scanAck as { current?: unknown }).current).toBeUndefined();
    expect(h3.state.feedbackCalls).toHaveLength(feedbackBefore);
  });
});

describe("scannerRequest auth denial classification and payload sanitization", () => {
  const reqSection = source.slice(
    source.indexOf("class RequestError"),
    source.indexOf("function FindHost("),
  );
  const reqJs = ts.transpileModule(reqSection, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;

  function loadScannerRequest(fetchImpl: (url: string, init?: RequestInit) => Promise<unknown>) {
    return new Function(
      "fetch",
      "AbortSignal",
      `${reqJs}; return { scannerRequest, isAuthDenial, RequestError, TransportError };`,
    )(fetchImpl, AbortSignal) as {
      scannerRequest: <T>(url: string, body?: unknown) => Promise<T>;
      isAuthDenial: (error: unknown) => boolean;
      RequestError: new (message: string, status: number) => Error & { status: number };
      TransportError: new (message: string) => Error;
    };
  }

  function mockRes(options: {
    status: number;
    redirected?: boolean;
    contentType?: string | null;
    json?: () => Promise<unknown>;
  }) {
    const contentType =
      options.contentType === undefined ? "application/json" : options.contentType;
    return {
      ok: options.status >= 200 && options.status < 300,
      status: options.status,
      redirected: options.redirected ?? false,
      headers: {
        get: (name: string) => (name.toLowerCase() === "content-type" ? contentType : null),
      },
      json: options.json ?? (async () => ({})),
    };
  }

  it("classifies every 401/403 body shape as auth denial and suppresses unknown sensitive payloads", async () => {
    const cases: Array<{
      label: string;
      res: ReturnType<typeof mockRes>;
      expectedStatus: number;
      forbidden: string[];
    }> = [
      {
        label: "403 null",
        res: mockRes({ status: 403, json: async () => null }),
        expectedStatus: 403,
        forbidden: [],
      },
      {
        label: "401 null",
        res: mockRes({ status: 401, json: async () => null }),
        expectedStatus: 401,
        forbidden: [],
      },
      {
        label: "403 primitive",
        res: mockRes({ status: 403, json: async () => 403 }),
        expectedStatus: 403,
        forbidden: [],
      },
      {
        label: "403 string",
        res: mockRes({ status: 403, json: async () => "raw-secret" }),
        expectedStatus: 403,
        forbidden: ["raw-secret"],
      },
      {
        label: "403 array",
        res: mockRes({ status: 403, json: async () => ["arr-secret"] }),
        expectedStatus: 403,
        forbidden: ["arr-secret"],
      },
      {
        label: "403 empty object",
        res: mockRes({ status: 403, json: async () => ({}) }),
        expectedStatus: 403,
        forbidden: [],
      },
      {
        label: "403 non-string error",
        res: mockRes({ status: 403, json: async () => ({ error: { token: "obj-secret" } }) }),
        expectedStatus: 403,
        forbidden: ["obj-secret", "[object Object]"],
      },
      {
        label: "403 unexpected fields",
        res: mockRes({
          status: 403,
          json: async () => ({ message: "msg-secret", detail: "reg-1" }),
        }),
        expectedStatus: 403,
        forbidden: ["msg-secret", "reg-1"],
      },
      {
        label: "403 invalid JSON",
        res: mockRes({
          status: 403,
          json: async () => {
            throw new SyntaxError("bad json");
          },
        }),
        expectedStatus: 403,
        forbidden: ["bad json"],
      },
      {
        label: "401 invalid JSON",
        res: mockRes({
          status: 401,
          json: async () => {
            throw new SyntaxError("bad json 401");
          },
        }),
        expectedStatus: 401,
        forbidden: ["bad json 401"],
      },
      {
        label: "403 non-JSON HTML",
        res: mockRes({
          status: 403,
          contentType: "text/html",
          json: async () => {
            throw new Error("should-not-parse");
          },
        }),
        expectedStatus: 403,
        forbidden: ["should-not-parse"],
      },
      {
        label: "403 missing content-type",
        res: mockRes({ status: 403, contentType: null }),
        expectedStatus: 403,
        forbidden: [],
      },
      {
        label: "403 unknown sensitive string",
        res: mockRes({
          status: 403,
          json: async () => ({ error: "Bearer secret-tok for alice@vsu.edu.ph" }),
        }),
        expectedStatus: 403,
        forbidden: ["secret-tok", "alice@vsu.edu.ph"],
      },
      {
        label: "401 unknown sensitive string",
        res: mockRes({
          status: 401,
          json: async () => ({ error: "Cookie sid=secret-401 invalid" }),
        }),
        expectedStatus: 401,
        forbidden: ["secret-401"],
      },
      {
        label: "200 redirected HTML login",
        res: mockRes({ status: 200, redirected: true, contentType: "text/html" }),
        expectedStatus: 401,
        forbidden: [],
      },
    ];

    for (const c of cases) {
      const { scannerRequest, isAuthDenial, RequestError } = loadScannerRequest(async () => c.res);
      let caught: unknown;
      try {
        await scannerRequest("/synthetic");
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(RequestError);
      expect(isAuthDenial(caught)).toBe(true);
      expect((caught as Error & { status: number }).status).toBe(c.expectedStatus);
      for (const secret of c.forbidden) {
        expect((caught as Error).message).not.toContain(secret);
      }
    }

    // Known safe generic auth messages remain preserved verbatim.
    for (const safe of [
      "Authorized officer session and same-origin request required.",
      "Officer access revoked.",
      "Session revoked.",
    ]) {
      const { scannerRequest, isAuthDenial } = loadScannerRequest(async () =>
        mockRes({ status: 403, json: async () => ({ error: safe, extra: "hidden-extra" }) }),
      );
      let caught: unknown;
      try {
        await scannerRequest("/synthetic");
      } catch (err) {
        caught = err;
      }
      expect(isAuthDenial(caught)).toBe(true);
      expect((caught as Error).message).toBe(safe);
    }
  });

  it("discriminating controls: preserves 200 JSON, 200 invalid JSON TransportError, and non-auth 400/429/500 errors without misclassifying as auth denial", async () => {
    const okApi = loadScannerRequest(async () =>
      mockRes({ status: 200, json: async () => ({ counts: { s1: 3 } }) }),
    );
    expect(await okApi.scannerRequest("/synthetic")).toEqual({ counts: { s1: 3 } });

    const broken200 = loadScannerRequest(async () =>
      mockRes({
        status: 200,
        json: async () => {
          throw new SyntaxError("truncated");
        },
      }),
    );
    let brokenErr: unknown;
    try {
      await broken200.scannerRequest("/synthetic");
    } catch (err) {
      brokenErr = err;
    }
    expect(brokenErr).toBeInstanceOf(broken200.TransportError);
    expect(broken200.isAuthDenial(brokenErr)).toBe(false);

    for (const [status, body, expectedMsg] of [
      [500, null, "Attendance request failed."],
      [400, { error: "Not registered" }, "Not registered"],
      [429, { error: "Too many scans. Wait a moment." }, "Too many scans. Wait a moment."],
      [503, { error: 123 }, "Attendance request failed."],
    ] as const) {
      const api = loadScannerRequest(async () => mockRes({ status, json: async () => body }));
      let caught: unknown;
      try {
        await api.scannerRequest("/synthetic");
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(api.RequestError);
      expect(api.isAuthDenial(caught)).toBe(false);
      expect((caught as Error & { status: number }).status).toBe(status);
      expect((caught as Error).message).toBe(expectedMsg);
    }
  });
});
