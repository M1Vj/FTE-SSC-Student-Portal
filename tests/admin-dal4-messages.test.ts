import { beforeEach, describe, expect, it, vi } from "vitest";
import { selectHistoryRows } from "./helpers/history-rest";

vi.mock("server-only", () => ({}));

const accessMock = vi.hoisted(() => ({
  access: {
    isSuperAdmin: false,
    sections: ["messages"],
    email: "officer@example.test",
    displayName: "officer",
  },
}));

vi.mock("@/server/admin/permissions", () => ({
  getAdminAccess: vi.fn(async () => accessMock.access),
}));

function resetSandbox(): void {
  Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
}

beforeEach(async () => {
  vi.resetModules();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  resetSandbox();
  const { __resetFeedbackContactsForTests } = await import("../src/server/admin/feedback-contacts");
  __resetFeedbackContactsForTests();
  accessMock.access = {
    isSuperAdmin: false,
    sections: ["messages"],
    email: "officer@example.test",
    displayName: "officer",
  };
});

type Ctx = { actor: string; requestId: string };
const ctx: Ctx = { actor: "officer@example.test", requestId: "dal4-probe" };

async function sandboxStore() {
  const { getAdminStore } = await import("@/server/admin/get-store");
  return getAdminStore();
}

async function messageVersion(
  store: Awaited<ReturnType<typeof sandboxStore>>,
  id: string,
): Promise<string> {
  const found = (await store.listMessages()).find((message) => message.id === id);
  if (!found?.updatedAt) throw new Error(`Expected a version stamp for ${id}.`);
  return found.updatedAt;
}

describe("DAL4 message versions on the DTO", () => {
  it("stamps every listed message with a version", async () => {
    const store = await sandboxStore();
    const messages = await store.listMessages();
    expect(messages.length).toBeGreaterThan(0);
    for (const message of messages) {
      expect(typeof message.updatedAt).toBe("string");
      expect(message.updatedAt?.length).toBeGreaterThan(0);
    }
  });

  it("bumps the version on every accepted status write and note", async () => {
    const store = await sandboxStore();
    const before = await messageVersion(store, "FB-001");
    const moved = await store.setMessageStatus("FB-001", "In review", {
      ...ctx,
      expectedUpdatedAt: before,
    });
    expect(moved.ok).toBe(true);
    if (!moved.ok) throw new Error("Expected the status write to succeed.");
    expect(moved.data.updatedAt).toBeTruthy();
    expect(moved.data.updatedAt).not.toBe(before);

    const noted = await store.addMessageNote("FB-001", "Called the sender back", ctx);
    expect(noted.ok).toBe(true);
    if (!noted.ok) throw new Error("Expected the note to succeed.");
    expect(noted.data.updatedAt).toBeTruthy();
    expect(noted.data.updatedAt).not.toBe(moved.data.updatedAt);
  });

  it("keeps saved notes and the message version when an append exceeds capacity", async () => {
    const store = await sandboxStore();
    for (let i = 1; i <= 100; i += 1) {
      expect((await store.addMessageNote("FB-001", `Note ${i}`, ctx)).ok).toBe(true);
    }
    const before = (await store.listMessages()).find((message) => message.id === "FB-001");
    expect(before?.internalNotes).toHaveLength(100);
    expect(await store.addMessageNote("FB-001", "One more note", ctx)).toMatchObject({
      ok: false,
      error: { code: "conflict", message: expect.stringContaining("100 internal notes") },
    });
    expect((await store.listMessages()).find((message) => message.id === "FB-001")).toEqual(before);
  });
});

describe("DAL4 locked message transitions (sandbox)", () => {
  async function correctionsOn(): Promise<void> {
    const store = await sandboxStore();
    const saved = await store.saveAdminSettings({ allowCorrections: true }, ctx);
    expect(saved.ok).toBe(true);
  }

  it("reopens a resolved message with a reason and the current version", async () => {
    await correctionsOn();
    const store = await sandboxStore();
    const before = await messageVersion(store, "FB-003");
    const reason = "New reply from the student";
    const reopened = await store.correctEntity(
      "message",
      "FB-003",
      { status: "In review" },
      { ...ctx, reason, expectedUpdatedAt: before },
    );
    expect(reopened.ok).toBe(true);
    if (!reopened.ok) throw new Error("Expected the reopen to succeed.");
    expect(reopened.data.status).toBe("In review");

    const after = await messageVersion(store, "FB-003");
    expect(after).not.toBe(before);
    // The returned DTO carries the post-write stamp, so a follow-up write
    // threading it must not conflict against its own just-completed write.
    expect(reopened.data.updatedAt).toBe(after);
    const second = await store.correctEntity(
      "message",
      "FB-003",
      { status: "New" },
      { ...ctx, reason: "Needs more detail", expectedUpdatedAt: reopened.data.updatedAt },
    );
    expect(second.ok).toBe(true);
    if (!second.ok) throw new Error("Expected the chained correction to succeed.");
    expect(second.data.updatedAt).toBe(await messageVersion(store, "FB-003"));

    const history = await store.listEntityHistory("message", "FB-003", 2);
    expect(history.map((event) => event.reason)).toEqual(["Needs more detail", reason]);
  });

  it("refuses a reopen without a reason and changes nothing", async () => {
    await correctionsOn();
    const store = await sandboxStore();
    const before = await messageVersion(store, "FB-003");
    const refused = await store.correctEntity(
      "message",
      "FB-003",
      { status: "In review" },
      { ...ctx, reason: "", expectedUpdatedAt: before },
    );
    expect(refused).toMatchObject({ ok: false, error: { code: "invalid_input" } });
    expect((await store.listMessages()).find((message) => message.id === "FB-003")?.status).toBe(
      "Resolved",
    );
    expect(await messageVersion(store, "FB-003")).toBe(before);
  });

  it("refuses a direct reopen even with a version and a reason", async () => {
    const store = await sandboxStore();
    const before = await messageVersion(store, "FB-003");
    const refused = await store.setMessageStatus("FB-003", "In review", {
      ...ctx,
      reason: "New reply from the student",
      expectedUpdatedAt: before,
    });
    expect(refused).toMatchObject({ ok: false, error: { code: "conflict" } });
    if (refused.ok) throw new Error("Expected the direct reopen to fail.");
    expect(refused.error.message).toMatch(/correction/i);
    expect((await store.listMessages()).find((message) => message.id === "FB-003")?.status).toBe(
      "Resolved",
    );
    expect(await messageVersion(store, "FB-003")).toBe(before);
  });

  it("refuses an over-long audit reason at the store and changes nothing", async () => {
    const store = await sandboxStore();
    const before = await messageVersion(store, "FB-001");
    const refused = await store.setMessageStatus("FB-001", "In review", {
      ...ctx,
      reason: "r".repeat(501),
      expectedUpdatedAt: before,
    });
    expect(refused).toMatchObject({ ok: false, error: { code: "invalid_input" } });
    expect((await store.listMessages()).find((message) => message.id === "FB-001")?.status).toBe(
      "New",
    );
    expect(await messageVersion(store, "FB-001")).toBe(before);
  });

  it("resolves the sandbox history page through the Result variant", async () => {
    const store = await sandboxStore();
    const result = await store.listEntityHistoryPageResult("message", "FB-001", { limit: 10 });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("Expected the sandbox page to succeed.");
    expect(result.data.hasOlder).toBe(false);
  });

  it("refuses a stale version and changes nothing", async () => {
    const store = await sandboxStore();
    const rendered = await messageVersion(store, "FB-001");
    const first = await store.setMessageStatus("FB-001", "In review", {
      ...ctx,
      expectedUpdatedAt: rendered,
    });
    expect(first.ok).toBe(true);
    const current = await messageVersion(store, "FB-001");
    expect(current).not.toBe(rendered);

    const stale = await store.setMessageStatus("FB-001", "Resolved", {
      ...ctx,
      expectedUpdatedAt: rendered,
    });
    expect(stale).toMatchObject({ ok: false, error: { code: "conflict" } });
    expect((await store.listMessages()).find((message) => message.id === "FB-001")?.status).toBe(
      "In review",
    );
    expect(await messageVersion(store, "FB-001")).toBe(current);
  });

  it("refuses a missing or blank version like records and expenses", async () => {
    const store = await sandboxStore();
    const before = await messageVersion(store, "FB-001");
    for (const missing of [undefined, "", "   "]) {
      const refused = await store.setMessageStatus(
        "FB-001",
        "In review",
        missing === undefined ? { ...ctx } : { ...ctx, expectedUpdatedAt: missing },
      );
      expect(refused).toMatchObject({ ok: false, error: { code: "invalid_input" } });
      if (refused.ok) throw new Error("Expected the versionless write to fail.");
      expect(refused.error.message).toMatch(/changed/i);
      expect(refused.error.fieldErrors?.version).toBeTruthy();
    }
    expect((await store.listMessages()).find((message) => message.id === "FB-001")?.status).toBe(
      "New",
    );
    expect(await messageVersion(store, "FB-001")).toBe(before);
  });

  it("refuses a same-status move and changes nothing", async () => {
    const store = await sandboxStore();
    const before = await messageVersion(store, "FB-001");
    const refused = await store.setMessageStatus("FB-001", "New", {
      ...ctx,
      expectedUpdatedAt: before,
    });
    expect(refused).toMatchObject({ ok: false, error: { code: "conflict" } });
    if (refused.ok) throw new Error("Expected the no-op move to fail.");
    expect(refused.error.message).toMatch(/already/i);
    expect(await messageVersion(store, "FB-001")).toBe(before);
  });
});

describe("DAL4 same-timestamp history paging (sandbox)", () => {
  it("returns all 120 events across a shared-timestamp page boundary", async () => {
    const store = await sandboxStore();
    // Notes stay out of history by design (verb "note" describes nothing),
    // so mint 120 status-change events, all stamped with one frozen clock.
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-03T08:00:00.000Z"));
    try {
      let version = await messageVersion(store, "FB-001");
      for (let i = 0; i < 120; i += 1) {
        const next = i % 2 === 0 ? "In review" : "New";
        const result = await store.setMessageStatus("FB-001", next, {
          ...ctx,
          requestId: `dal4-note-${i}`,
          expectedUpdatedAt: version,
        });
        expect(result.ok).toBe(true);
        if (!result.ok) throw new Error("Setup write failed.");
        const stamp = result.data.updatedAt;
        if (!stamp) throw new Error("Setup write carried no version.");
        version = stamp;
      }
    } finally {
      vi.useRealTimers();
    }

    const { encodeHistoryCursor, parseHistoryCursor } =
      await import("../src/server/admin/history-cursor");
    const seen: string[] = [];
    let pages = 0;
    let cursor: string | null = null;
    for (;;) {
      const parsed = cursor === null ? null : parseHistoryCursor(cursor);
      expect(cursor === null || parsed !== null).toBe(true);
      const page = await store.listEntityHistoryPage("message", "FB-001", {
        limit: 50,
        ...(parsed ? { before: parsed.before, beforeId: parsed.beforeId } : {}),
      });
      pages += 1;
      for (const event of page.events) seen.push(event.id);
      if (!page.hasOlder) break;
      const last = page.events[page.events.length - 1];
      if (!last) throw new Error("A page with older events must end in an event.");
      cursor = encodeHistoryCursor(last.at, last.id);
      if (pages > 10) throw new Error("Paging did not terminate.");
    }
    expect(pages).toBe(3);
    expect(seen).toHaveLength(120);
    expect(new Set(seen).size).toBe(120);
  });
});

describe("DAL4 message transition table", () => {
  it("allows triage moves and locks resolved messages to the corrections flow", async () => {
    const { messageTransitionError, messageCorrectionError } =
      await import("../src/server/admin/message-transitions");
    expect(messageTransitionError("New", "In review")).toBeNull();
    expect(messageTransitionError("New", "Resolved")).toBeNull();
    expect(messageTransitionError("In review", "New")).toBeNull();
    expect(messageTransitionError("In review", "Resolved")).toBeNull();
    expect(messageTransitionError("Resolved", "In review")).not.toBeNull();
    expect(messageTransitionError("Resolved", "New")).not.toBeNull();
    expect(messageTransitionError("New", "New")).toMatch(/already/);
    expect(messageCorrectionError("Resolved", "New")).toBeNull();
    expect(messageCorrectionError("Resolved", "In review")).toBeNull();
    expect(messageCorrectionError("New", "New")).toMatch(/already/);
  });
});

describe("DAL4 history cursor codec", () => {
  it("round-trips and rejects malformed cursors", async () => {
    const { encodeHistoryCursor, parseHistoryCursor } =
      await import("../src/server/admin/history-cursor");
    const cursor = encodeHistoryCursor("2026-10-03T08:00:00.000Z", "abc-123");
    expect(parseHistoryCursor(cursor)).toEqual({
      before: "2026-10-03T08:00:00.000Z",
      beforeId: "abc-123",
    });
    for (const bad of [
      "",
      "no-separator",
      "|only-id",
      "only-at|",
      "   |   ",
      "not-a-date|abc",
      // Date.parse accepts these, but they are not ISO stamps the stores
      // write: accepting them would yield a silently empty history page.
      "January 1, 2020|abc-123",
      "2026/10/03 08:00:00|abc-123",
      "2026-10-03 08:00:00|abc-123",
      // Cursor ids must be store-minted audit ids: no filter syntax.
      "2026-10-03T08:00:00.000Z|a|b",
      "2026-10-03T08:00:00.000Z|abc 123",
      "2026-10-03T08:00:00.000Z|abc%23",
      "2026-10-03T08:00:00.000Z|(occurred_at",
      `${"2026-10-03T08:00:00.000Z"}|${"x".repeat(129)}`,
      42,
      null,
    ]) {
      expect(parseHistoryCursor(bad)).toBeNull();
    }
    // Real store-minted audit ids round-trip, including the `#` separator.
    const real = encodeHistoryCursor("2026-10-03T08:00:00.000Z", "2026-10-03T08:00:00.000Z#000042");
    expect(parseHistoryCursor(real)).toEqual({
      before: "2026-10-03T08:00:00.000Z",
      beforeId: "2026-10-03T08:00:00.000Z#000042",
    });
    expect(parseHistoryCursor(encodeHistoryCursor("2026-10-03T08:00:00.000Z", "abc-123"))).toEqual({
      before: "2026-10-03T08:00:00.000Z",
      beforeId: "abc-123",
    });
  });
});

describe("DAL4 selected-message contact boundary", () => {
  it("returns only the selected message contact in sandbox mode", async () => {
    accessMock.access.sections = ["messages"];
    accessMock.access.isSuperAdmin = true;
    const { recordFeedbackContact } = await import("../src/server/admin/feedback-contacts");
    const { getMessageContact } = await import("../src/server/admin/message-contacts");
    recordFeedbackContact("FB-001", "sender@example.test");
    expect(await getMessageContact("FB-001")).toBe("sender@example.test");
    expect(await getMessageContact("FB-002")).toBeNull();
    expect(await getMessageContact("no-such-message")).toBeNull();
    expect(await getMessageContact("")).toBeNull();
  });

  it("returns nothing without the messages section", async () => {
    accessMock.access.sections = ["records"];
    accessMock.access.isSuperAdmin = true;
    const { recordFeedbackContact } = await import("../src/server/admin/feedback-contacts");
    const { getMessageContact } = await import("../src/server/admin/message-contacts");
    recordFeedbackContact("FB-001", "sender@example.test");
    expect(await getMessageContact("FB-001")).toBeNull();
  });

  it("returns nothing to a non-super admin even with the messages section", async () => {
    // Sender addresses are PII: the reply composer the page gates on
    // isSuperAdmin is the only reader, so the lookup requires it too.
    accessMock.access.sections = ["messages"];
    accessMock.access.isSuperAdmin = false;
    const { recordFeedbackContact } = await import("../src/server/admin/feedback-contacts");
    const { getMessageContact } = await import("../src/server/admin/message-contacts");
    recordFeedbackContact("FB-001", "sender@example.test");
    expect(await getMessageContact("FB-001")).toBeNull();
  });

  it("refuses a correction patch with unsupported fields", async () => {
    const store = await sandboxStore();
    await store.saveAdminSettings({ allowCorrections: true }, ctx);
    const version = await messageVersion(store, "FB-001");
    const result = await store.correctEntity(
      "message",
      "FB-001",
      { status: "In review", note: "sneaky" },
      { ...ctx, reason: "Triage correction with an extra field", expectedUpdatedAt: version },
    );
    expect(result).toMatchObject({ ok: false, error: { code: "invalid_input" } });
    expect((await store.listMessages()).find((m) => m.id === "FB-001")?.status).toBe("New");
  });

  it("reads a single contact row in live mode", async () => {
    accessMock.access.sections = ["messages"];
    accessMock.access.isSuperAdmin = true;
    vi.stubEnv("SUPABASE_URL", "https://supabase.example.test");
    vi.stubEnv("SUPABASE_ANON_KEY", "anon-key");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
    const fetchMock = vi.fn<typeof fetch>(async () => {
      return new Response(JSON.stringify([{ sender_email: "live-sender@example.test" }]), {
        status: 200,
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { getMessageContact } = await import("../src/server/admin/message-contacts");
    expect(await getMessageContact("FB-001")).toBe("live-sender@example.test");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const url = String(fetchMock.mock.calls[0]?.[0] ?? "");
    expect(url).toContain("/rest/v1/messages?");
    expect(url).toContain("id=eq.FB-001");
    expect(url).toContain("council_id=eq.fte-ssc");
    expect(url).toContain("select=sender_email");
  });

  it("never fetches for a non-super admin in live mode", async () => {
    accessMock.access.sections = ["messages"];
    accessMock.access.isSuperAdmin = false;
    vi.stubEnv("SUPABASE_URL", "https://supabase.example.test");
    vi.stubEnv("SUPABASE_ANON_KEY", "anon-key");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);
    const { getMessageContact } = await import("../src/server/admin/message-contacts");
    expect(await getMessageContact("FB-001")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("never fetches for an unauthorized role in live mode", async () => {
    accessMock.access.sections = [];
    accessMock.access.isSuperAdmin = false;
    vi.stubEnv("SUPABASE_URL", "https://supabase.example.test");
    vi.stubEnv("SUPABASE_ANON_KEY", "anon-key");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);
    const { getMessageContact } = await import("../src/server/admin/message-contacts");
    expect(await getMessageContact("FB-001")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("DAL4 message versions + locked transitions (live transport)", () => {
  const liveRow = (status: string, updatedAt: string) => ({
    id: "FB-001",
    sender: "Anonymous",
    topic: "Funds",
    message: "Could each report have a download button?",
    status,
    created_at: "2026-09-18T09:10:00.000Z",
    internal_notes: [],
    updated_at: updatedAt,
  });

  async function liveStore(bodies: unknown[]) {
    const fetchMock = vi.fn<typeof fetch>(async () => {
      return new Response(JSON.stringify(bodies.shift() ?? []), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { SupabaseAdminStore } = await import("../src/server/admin/supabase-store");
    return {
      store: new SupabaseAdminStore("https://supabase.example.test", "service-key"),
      fetchMock,
    };
  }

  it("lists and updates a realistic PostgREST message row using updated_at", async () => {
    const stamp = "2026-10-03T08:00:00+00:00";
    const postgrestRow = {
      id: "FB-LIVE-002",
      sender: "Anonymous",
      topic: "Funds",
      message: "Please add a report download.",
      status: "New",
      created_at: "2026-10-03T07:59:00+00:00",
      internal_notes: [],
      updated_at: stamp,
    };
    const savedRow = {
      ...postgrestRow,
      status: "In review",
      updated_at: "2026-10-03T08:05:00+00:00",
    };
    const { store, fetchMock } = await liveStore([
      [postgrestRow],
      [{ id: postgrestRow.id, status: "New" }],
      [savedRow],
    ]);

    const listed = (await store.listMessages())[0];
    if (!listed?.updatedAt) throw new Error("Expected updated_at to map to updatedAt.");
    expect(listed).toEqual({
      id: postgrestRow.id,
      sender: postgrestRow.sender,
      topic: postgrestRow.topic,
      message: postgrestRow.message,
      status: "New",
      date: postgrestRow.created_at,
      internalNotes: [],
      updatedAt: stamp,
    });

    const listCall = fetchMock.mock.calls[0];
    if (!listCall) throw new Error("Expected the live message list request.");
    const listUrl = new URL(String(listCall[0]));
    expect(listUrl.searchParams.get("council_id")).toBe("eq.fte-ssc");
    expect(listUrl.searchParams.get("select")).toBe(
      "id,sender,topic,message,status,created_at,internal_notes,updated_at",
    );
    expect(listUrl.searchParams.get("select")).not.toContain("version");
    expect(listUrl.searchParams.get("select")).not.toContain("sender_email");

    const saved = await store.setMessageStatus("FB-LIVE-002", "In review", {
      ...ctx,
      expectedUpdatedAt: listed.updatedAt,
    });
    expect(saved).toMatchObject({
      ok: true,
      data: { id: postgrestRow.id, status: "In review", updatedAt: savedRow.updated_at },
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const patch = fetchMock.mock.calls[2];
    if (!patch) throw new Error("Expected the live compare-and-swap PATCH.");
    const patchUrl = new URL(String(patch[0]));
    expect(patchUrl.searchParams.get("updated_at")).toBe(`eq.${stamp}`);
    expect(patchUrl.searchParams.get("status")).toBe("eq.New");
  });

  it("refuses a live status write whose version stamp is not a store stamp", async () => {
    // The live stamp is interpolated into a PostgREST predicate, so anything
    // neither store mints must fail before a request is built.
    const bodies: unknown[] = [[liveRow("New", "2026-10-03T08:00:00.000Z")]];
    const fetchMock = vi.fn<typeof fetch>(async () => {
      return new Response(JSON.stringify(bodies.shift() ?? []), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { SupabaseAdminStore } = await import("../src/server/admin/supabase-store");
    const store = new SupabaseAdminStore("https://supabase.example.test", "service-key");
    const crafted = await store.setMessageStatus("FB-001", "In review", {
      ...ctx,
      expectedUpdatedAt: "2026-01-01T00:00:00.000Z,or=(id.eq.x)",
    });
    expect(crafted).toMatchObject({
      ok: false,
      error: {
        code: "invalid_input",
        message: "This item changed. Reload and review before saving.",
      },
    });
    // One request only: the pre-read. The mutation never left the process.
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("saves a triage move with the version predicate and the reason header", async () => {
    const version = "2026-10-01T00:00:00.000Z";
    const { store, fetchMock } = await liveStore([
      [liveRow("New", version)],
      [liveRow("In review", "2026-10-03T08:00:00.000Z")],
    ]);
    const result = await store.setMessageStatus("FB-001", "In review", {
      ...ctx,
      reason: "Triage pass",
      expectedUpdatedAt: version,
    });
    expect(result).toMatchObject({ ok: true, data: { id: "FB-001", status: "In review" } });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const mutation = fetchMock.mock.calls[1];
    if (!mutation) throw new Error("Expected a status mutation request.");
    const url = String(mutation[0]);
    expect(url).toContain("status=eq.New");
    expect(url).toContain(`updated_at=eq.${encodeURIComponent(version)}`);
    const headers = new Headers(mutation[1]?.headers);
    expect(headers.get("x-admin-actor")).toBe(ctx.actor);
    const reason = headers.get("x-admin-reason-b64");
    expect(reason).toBeTruthy();
    expect(Buffer.from(reason as string, "base64").toString("utf8")).toBe("Triage pass");
    const body = JSON.parse(String(mutation[1]?.body ?? "{}")) as Record<string, unknown>;
    expect(body.status).toBe("In review");
    expect(typeof body.updated_at).toBe("string");
  });

  it("returns the RPC-minted stamp on the live note success path", async () => {
    // A note append is not compare-and-swap, but it still advances the
    // version: the caller must refresh its map from the returned message or
    // the next status write sends a stale stamp. Pin the stamp here so a
    // future refactor cannot silently drop it.
    const minted = "2026-10-03T09:30:00.000Z";
    const noted = { ...liveRow("New", minted), internal_notes: ["Follow up with the sender"] };
    const { store, fetchMock } = await liveStore([[noted]]);
    const result = await store.addMessageNote("FB-001", "Follow up with the sender", ctx);
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) throw new Error("Expected the live note append to resolve.");
    expect(result.data.updatedAt).toBe(minted);
    expect(result.data.internalNotes).toEqual(["Follow up with the sender"]);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("/rpc/admin_add_message_note");
  });

  it("reports the database note limit as a conflict the officer can understand", async () => {
    const { store, fetchMock } = await liveStore([]);
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ code: "PT409", message: "message_note_limit_reached" }), {
        status: 409,
      }),
    );
    expect(await store.addMessageNote("FB-001", "One more note", ctx)).toMatchObject({
      ok: false,
      error: { code: "conflict", message: expect.stringContaining("100 internal notes") },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("escapes LIKE wildcards in the meeting-attendance history leg", async () => {
    // Meeting ids contain underscores, and the attendance leg is a PostgREST
    // LIKE prefix scan. An unescaped `_` matches any character, so without
    // escaping, history for MEET_2026_001 also returns rows for MEETX2026Y001.
    const goodRow = (entityId: string, id: string) => ({
      id,
      occurred_at: "2026-10-03T10:00:00.000Z",
      actor: "officer@example.test",
      action: "attendance.correct",
      entity_type: "meeting_attendance",
      entity_id: entityId,
      before: { location: "Room A" },
      after: { location: "Room B" },
      request_id: "dal4-live-page",
      reason: "Roster fix",
    });
    const candidates = [
      goodRow("MEET_2026_001:OFF-7", "2026-10-03T10:00:00#good"),
      goodRow("MEETX2026Y001:OFF-9", "2026-10-03T10:00:00#decoy"),
    ];
    // Faithful PostgREST LIKE: backslash escapes, `*` is the wildcard.
    const likeMatches = (pattern: string, value: string): boolean => {
      let rx = "^";
      for (let i = 0; i < pattern.length; i += 1) {
        const ch = pattern[i];
        if (ch === "\\" && i + 1 < pattern.length) {
          rx += pattern[i + 1].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          i += 1;
        } else if (ch === "*" || ch === "%") rx += ".*";
        else if (ch === "_") rx += ".";
        else rx += ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      }
      return new RegExp(`${rx}$`).test(value);
    };
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (!url.includes("entity_id.like.")) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      const encoded = url.match(/entity_id\.like\.([^)&]*)/)?.[1] ?? "";
      const pattern = decodeURIComponent(encoded);
      const matched = candidates.filter((row) => likeMatches(pattern, row.entity_id));
      return new Response(JSON.stringify(matched), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { SupabaseAdminStore } = await import("../src/server/admin/supabase-store");
    const store = new SupabaseAdminStore("https://supabase.example.test", "service-key");
    const page = await store.listEntityHistoryPage("meeting", "MEET_2026_001", { limit: 10 });
    const attendanceUrl = fetchMock.mock.calls.map(([input]) => String(input)).join("\n");
    expect(attendanceUrl).toContain("MEET%5C_2026%5C_001");
    expect(page.events.map((entry) => entry.id)).toEqual(["2026-10-03T10:00:00#good"]);
  });

  it("drops a history row repeated across batches instead of surfacing it twice", async () => {
    // A mid-walk insert shifts offsets, so one row can arrive in two batches.
    // Without the id set the repeat consumes page budget twice and renders
    // twice; the page must contain each event once and end honestly.
    const statusRow = (id: string, at: string) => ({
      id,
      occurred_at: at,
      actor: "officer@example.test",
      action: "message.status",
      entity_type: "message",
      entity_id: "FB-001",
      before: { status: "New" },
      after: { status: "In review" },
      request_id: "dal4-live-page",
      reason: null,
    });
    const silentRow = (id: string, at: string) => ({
      ...statusRow(id, at),
      action: "message.note",
      before: null,
      after: { note: "Internal reminder" },
    });
    const v1 = statusRow("2026-10-03T10:00:03#h1", "2026-10-03T10:00:03.000Z");
    const v2 = statusRow("2026-10-03T10:00:02#h2", "2026-10-03T10:00:02.000Z");
    const v3 = statusRow("2026-10-03T10:00:00#h3", "2026-10-03T10:00:00.000Z");
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      const offset = Number(url.match(/[?&]offset=(\d+)/)?.[1] ?? "0");
      const batch =
        offset === 0
          ? [
              silentRow("2026-10-03T10:00:04#s1", "2026-10-03T10:00:04.000Z"),
              v1,
              v2,
              silentRow("2026-10-03T10:00:01#s1b", "2026-10-03T10:00:01.000Z"),
            ]
          : offset === 4
            ? [v2, v3, silentRow("2026-10-03T09:00:00#s2", "2026-10-03T09:00:00.000Z")]
            : [];
      return new Response(JSON.stringify(batch), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { SupabaseAdminStore } = await import("../src/server/admin/supabase-store");
    const store = new SupabaseAdminStore("https://supabase.example.test", "service-key");
    const page = await store.listEntityHistoryPage("message", "FB-001", { limit: 3 });
    const ids = page.events.map((entry) => entry.id);
    expect(ids).toEqual([
      "2026-10-03T10:00:03#h1",
      "2026-10-03T10:00:02#h2",
      "2026-10-03T10:00:00#h3",
    ]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(page.hasOlder).toBe(false);
  });

  it("refuses a stale version without touching the row twice", async () => {
    const { store, fetchMock } = await liveStore([
      [liveRow("New", "2026-10-03T08:00:00.000Z")],
      [],
    ]);
    const result = await store.setMessageStatus("FB-001", "In review", {
      ...ctx,
      expectedUpdatedAt: "2026-10-01T00:00:00.000Z",
    });
    expect(result).toMatchObject({ ok: false, error: { code: "conflict" } });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("refuses a missing version after the status check, without writing", async () => {
    const { store, fetchMock } = await liveStore([[liveRow("New", "2026-10-03T08:00:00Z")]]);
    const result = await store.setMessageStatus("FB-001", "In review", ctx);
    expect(result).toMatchObject({
      ok: false,
      error: {
        code: "invalid_input",
        message: "This item changed. Reload and review before saving.",
      },
    });
    // The pre-write check runs (mirroring records), but no PATCH is sent.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls.every(([, init]) => init?.method === "GET")).toBe(true);
  });

  it("refuses a direct reopen of a resolved message, even with version and reason", async () => {
    const { store, fetchMock } = await liveStore([[liveRow("Resolved", "2026-10-03T08:00:00Z")]]);
    const result = await store.setMessageStatus("FB-001", "In review", {
      ...ctx,
      reason: "New reply from the student",
      expectedUpdatedAt: "2026-10-03T08:00:00Z",
    });
    expect(result).toMatchObject({ ok: false, error: { code: "conflict" } });
    if (!result.ok) expect(result.error.message).toMatch(/correction/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("filters live history with the (occurred_at, id) cursor predicate", async () => {
    const auditRow = (id: string, at: string, statusFrom: string, statusTo: string) => ({
      id,
      occurred_at: at,
      actor: "officer@example.test",
      action: "message.update",
      entity_type: "message",
      entity_id: "FB-001",
      before: { status: statusFrom },
      after: { status: statusTo },
      request_id: "dal4-live-page",
      reason: null,
    });
    const older = auditRow(
      "2026-10-03T08:00:00.000Z#000001",
      "2026-10-03T08:00:00.000Z",
      "New",
      "In review",
    );
    const { store, fetchMock } = await liveStore([[older]]);
    const page = await store.listEntityHistoryPage("message", "FB-001", {
      limit: 10,
      before: "2026-10-03T09:00:00.000Z",
      beforeId: "2026-10-03T09:00:00.000Z#000002",
    });
    const historyUrl = String(fetchMock.mock.calls[0]?.[0] ?? "");
    // The exact nested predicate: older timestamps, or the same timestamp
    // with a smaller id (a flat `or` without the nested `and` would
    // over-fetch same-timestamp rows already seen).
    const encodedBefore = encodeURIComponent("2026-10-03T09:00:00.000Z");
    const encodedId = encodeURIComponent("2026-10-03T09:00:00.000Z#000002");
    expect(historyUrl).toContain(
      `or=(occurred_at.lt.${encodedBefore},and(occurred_at.eq.${encodedBefore},id.lt.${encodedId}))`,
    );
    expect(page.events).toHaveLength(1);
    expect(page.events[0]?.label).toMatch(/In review/);
  });

  it("skips silent audit rows instead of truncating the live page", async () => {
    const silent = {
      id: "2026-10-03T09:00:00.000Z#000003",
      occurred_at: "2026-10-03T09:00:00.000Z",
      actor: "officer@example.test",
      action: "message.note",
      entity_type: "message",
      entity_id: "FB-001",
      before: null,
      after: { note: "Internal reminder" },
      request_id: "dal4-live-page",
      reason: null,
    };
    const middle = {
      id: "2026-10-03T08:30:00.000Z#000002",
      occurred_at: "2026-10-03T08:30:00.000Z",
      actor: "officer@example.test",
      action: "message.update",
      entity_type: "message",
      entity_id: "FB-001",
      before: { status: "New" },
      after: { status: "In review" },
      request_id: "dal4-live-page",
      reason: null,
    };
    const oldest = {
      id: "2026-10-03T08:00:00.000Z#000001",
      occurred_at: "2026-10-03T08:00:00.000Z",
      actor: "officer@example.test",
      action: "message.update",
      entity_type: "message",
      entity_id: "FB-001",
      before: { status: "In review" },
      after: { status: "Resolved" },
      request_id: "dal4-live-page",
      reason: null,
    };
    // PostgREST-faithful mock: honor limit/offset so a silent row really can
    // consume a single-batch fetch budget.
    const allRows = [silent, middle, oldest];
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      const limit = Number(url.match(/[?&]limit=(\d+)/)?.[1] ?? "50");
      const offset = Number(url.match(/[?&]offset=(\d+)/)?.[1] ?? "0");
      return new Response(JSON.stringify(allRows.slice(offset, offset + limit)), {
        status: 200,
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { SupabaseAdminStore } = await import("../src/server/admin/supabase-store");
    const store = new SupabaseAdminStore("https://supabase.example.test", "service-key");
    const page = await store.listEntityHistoryPage("message", "FB-001", { limit: 1 });
    expect(page.events).toHaveLength(1);
    expect(page.events[0]?.id).toBe("2026-10-03T08:30:00.000Z#000002");
    expect(page.hasOlder).toBe(true);
  });

  it("reaches meeting history past a short attendance batch", async () => {
    // Direct rows arrive newest-first; the attendance query returns a short
    // batch on the first page. A loop that lets EITHER query end the walk
    // would stop here with zero events and hasOlder false, burying the older
    // correction. Only the direct query draining ends the walk.
    const silentUpdate = (n: number) => ({
      id: `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`,
      occurred_at: `2026-10-03T10:00:${String(n % 60).padStart(2, "0")}.000Z`,
      actor: "officer@example.test",
      action: "meeting.update",
      entity_type: "meeting",
      entity_id: "MT-001",
      before: { title: "Forum" },
      after: { title: "Forum" },
      request_id: "dal4-live-meeting",
      reason: null,
    });
    const directRows = [
      ...Array.from({ length: 12 }, (_, i) => silentUpdate(12 - i)),
      {
        id: "11111111-1111-1111-1111-111111111111",
        occurred_at: "2026-10-03T08:00:00.000Z",
        actor: "officer@example.test",
        action: "meeting.update",
        entity_type: "meeting",
        entity_id: "MT-001",
        before: { title: "Forum" },
        after: { title: "Forum Hall" },
        request_id: "dal4-live-meeting",
        reason: "Title fix",
      },
    ];
    const attendanceRows = [0, 1].map((i) => ({
      id: `22222222-2222-2222-2222-00000000000${i}`,
      occurred_at: `2026-10-03T09:00:0${i}.000Z`,
      actor: "officer@example.test",
      action: "meeting_attendance.update",
      entity_type: "meeting_attendance",
      entity_id: `MT-001:OFF-2026-00${i + 1}`,
      before: null,
      after: null,
      request_id: "dal4-live-meeting",
      reason: null,
    }));
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      const rows = selectHistoryRows([...directRows, ...attendanceRows], new URL(url));
      return new Response(JSON.stringify(rows), {
        status: 200,
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { SupabaseAdminStore } = await import("../src/server/admin/supabase-store");
    const store = new SupabaseAdminStore("https://supabase.example.test", "service-key");
    const page = await store.listEntityHistoryPage("meeting", "MT-001", { limit: 10 });
    expect(page.events).toHaveLength(1);
    expect(page.events[0]?.reason).toBe("Title fix");
  });

  it("drains the attendance leg past a short direct leg", async () => {
    // The direct leg runs dry after its first batch while the attendance leg
    // still has pages. Ending the walk on direct exhaustion alone would
    // report hasOlder=false with attendance rows never fetched, so the
    // meeting's attendance corrections would vanish from its history. The
    // starvation rows carry NO reason, so describeAuditEntry hides them: that
    // is what forces the walk to keep batching instead of stopping early.
    const pad = (n: number) => String(n).padStart(6, "0");
    const sec = (n: number) => String(n % 60).padStart(2, "0");
    const attendanceRow = (n: number, reason: string | null) => ({
      id: `2026-10-03T09:00:${sec(n)}#${pad(n)}`,
      occurred_at: `2026-10-03T09:00:${sec(n)}.000Z`,
      actor: "officer@example.test",
      action: "meeting_attendance.update",
      entity_type: "meeting_attendance",
      entity_id: `MT-001:OFF-2026-${pad(n)}`,
      before: null,
      after: null,
      request_id: "dal4-live-attendance",
      reason,
    });
    const directRows = [
      {
        id: "2026-10-03T08:00:00.000Z#000001",
        occurred_at: "2026-10-03T08:00:00.000Z",
        actor: "officer@example.test",
        action: "meeting.save",
        entity_type: "meeting",
        entity_id: "MT-001",
        before: { title: "Forum" },
        after: { title: "Forum Hall" },
        request_id: "dal4-live-attendance",
        reason: null,
      },
    ];
    const attendanceRows = [
      ...Array.from({ length: 12 }, (_, i) => attendanceRow(59 - i, null)),
      ...Array.from({ length: 9 }, (_, i) => attendanceRow(20 - i, "Attendance corrected")),
    ];
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      const rows = selectHistoryRows([...directRows, ...attendanceRows], new URL(url));
      return new Response(JSON.stringify(rows), {
        status: 200,
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { SupabaseAdminStore } = await import("../src/server/admin/supabase-store");
    const store = new SupabaseAdminStore("https://supabase.example.test", "service-key");
    const page = await store.listEntityHistoryPage("meeting", "MT-001", { limit: 5 });
    expect(page.events).toHaveLength(5);
    expect(page.events[0]?.label).toMatch(/attendance/i);
    expect(page.hasOlder).toBe(true);
  });

  it("reports a failed live history read instead of an empty page", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response("boom", { status: 500 }));
    vi.stubGlobal("fetch", fetchMock);
    const { SupabaseAdminStore } = await import("../src/server/admin/supabase-store");
    const store = new SupabaseAdminStore("https://supabase.example.test", "service-key");
    // The Result variant surfaces the failure so the UI renders
    // unavailable/Retry (lesson 11) instead of "no changes yet".
    const result = await store.listEntityHistoryPageResult("message", "FB-001", { limit: 10 });
    expect(result).toMatchObject({ ok: false, error: { code: "upstream_error" } });
    // The legacy array-shaped read keeps its empty-page behaviour.
    const legacy = await store.listEntityHistoryPage("message", "FB-001", { limit: 10 });
    expect(legacy).toEqual({ events: [], hasOlder: false });
  });

  it("reports a failed meeting-attendance leg instead of omitting it quietly", async () => {
    // The attendance leg only ever adds rows, but a failed merge must not
    // present a partial page as complete: surface it like a failed direct
    // read so the UI renders unavailable/Retry (lesson 11).
    // Route on the entity_id predicate: both legs name meeting_attendance
    // in entity_type=in.(...), but only the attendance leg uses like.
    const fetchMock = vi.fn<typeof fetch>(async (input) =>
      String(input).includes("entity_id.like.")
        ? new Response("boom", { status: 500 })
        : new Response(JSON.stringify([]), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const { SupabaseAdminStore } = await import("../src/server/admin/supabase-store");
    const store = new SupabaseAdminStore("https://supabase.example.test", "service-key");
    const result = await store.listEntityHistoryPageResult("meeting", "MT-001", { limit: 10 });
    expect(result).toMatchObject({ ok: false, error: { code: "upstream_error" } });
    const legacy = await store.listEntityHistoryPage("meeting", "MT-001", { limit: 10 });
    expect(legacy).toEqual({ events: [], hasOlder: false });
  });

  it("reports a non-array direct history payload instead of an empty page", async () => {
    // A 200 whose body is not a row array (an HTML error page, a proxy reply)
    // is a load failure, not zero rows. Treating it as zero rows would render
    // "no changes yet" for an item that has history (lesson 11).
    const fetchMock = vi.fn<typeof fetch>(
      async () => new Response(JSON.stringify({ message: "not a list" }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const { SupabaseAdminStore } = await import("../src/server/admin/supabase-store");
    const store = new SupabaseAdminStore("https://supabase.example.test", "service-key");
    const result = await store.listEntityHistoryPageResult("message", "FB-001", { limit: 10 });
    expect(result).toMatchObject({ ok: false, error: { code: "upstream_error" } });
  });

  it("conserves visible continuation between uneven silent streams at the cap", async () => {
    const silentDirect = (n: number, at: string) => ({
      id: `d-${String(n).padStart(4, "0")}`,
      occurred_at: at,
      actor: "officer@example.test",
      action: "meeting.update",
      entity_type: "meeting",
      entity_id: "MT-001",
      before: { title: "Forum" },
      after: { title: "Forum" },
      request_id: "dal4-live-anchor",
      reason: null,
    });
    const silentAttendance = (n: number, at: string) => ({
      id: `a-${String(n).padStart(4, "0")}`,
      occurred_at: at,
      actor: "officer@example.test",
      action: "meeting_attendance.update",
      entity_type: "meeting_attendance",
      entity_id: `MT-001:OFF-2026-${String(n).padStart(4, "0")}`,
      before: null,
      after: null,
      request_id: "dal4-live-anchor",
      reason: null,
    });
    const at = (baseSeconds: number, n: number) =>
      new Date(Date.parse("2026-10-03T10:00:00.000Z") + (baseSeconds - n) * 1000).toISOString();
    const directRows = Array.from({ length: 110 }, (_, n) => silentDirect(n, at(6550, n)));
    const attendanceRows = Array.from({ length: 110 }, (_, n) => silentAttendance(n, at(10150, n)));
    const correction = {
      ...silentDirect(999, at(8000, 0)),
      after: { title: "Forum Hall" },
      reason: "Verified correction",
    };
    const allRows = [...directRows, ...attendanceRows, correction];
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const rows = selectHistoryRows(allRows, new URL(String(input)));
      return new Response(JSON.stringify(rows), {
        status: 200,
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { SupabaseAdminStore } = await import("../src/server/admin/supabase-store");
    const store = new SupabaseAdminStore("https://supabase.example.test", "service-key");
    const page = await store.listEntityHistoryPageResult("meeting", "MT-001", { limit: 10 });
    expect(page.ok).toBe(true);
    if (!page.ok) throw new Error("Expected the capped meeting page to resolve.");
    expect(page.data.events).toHaveLength(0);
    expect(page.data.hasOlder).toBe(true);
    const { parseHistoryCursor } = await import("../src/server/admin/history-cursor");
    const anchor = parseHistoryCursor(page.data.resumeCursor);
    expect(anchor).not.toBeNull();
    expect(anchor?.before).toBe(attendanceRows[attendanceRows.length - 1]?.occurred_at);
    if (!anchor) throw new Error("Missing cursor");
    const continuation = await store.listEntityHistoryPageResult("meeting", "MT-001", {
      limit: 10,
      ...anchor,
    });
    if (!continuation.ok) throw new Error("Continuation failed");
    expect(continuation.data.events.map((event) => event.id)).toEqual([correction.id]);
    expect(continuation.data.hasOlder).toBe(true);
    const last = continuation.data.events.at(-1)!;
    const final = await store.listEntityHistoryPageResult("meeting", "MT-001", {
      limit: 10,
      before: last.at,
      beforeId: last.id,
    });
    if (!final.ok) throw new Error("Final page failed");
    // Another capped silent page may remain, but it cannot hide the correction.
    expect(final.data.events).toEqual([]);
  });

  it("ends an anchorless capped walk honestly instead of promising a page", async () => {
    // Ten full batches without a single row carrying an id and timestamp:
    // no resume cursor can be built, so hasOlder must be false. Claiming
    // true would ship a cursor-less page the action cannot continue from.
    const garbage = Array.from({ length: 110 }, (_, i) => ({ batch: i }));
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      const limit = Number(url.match(/[?&]limit=(\d+)/)?.[1] ?? "50");
      const offset = Number(url.match(/[?&]offset=(\d+)/)?.[1] ?? "0");
      return new Response(JSON.stringify(garbage.slice(offset, offset + limit)), {
        status: 200,
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { SupabaseAdminStore } = await import("../src/server/admin/supabase-store");
    const store = new SupabaseAdminStore("https://supabase.example.test", "service-key");
    const page = await store.listEntityHistoryPageResult("message", "FB-001", { limit: 10 });
    expect(page.ok).toBe(true);
    if (!page.ok) throw new Error("Expected the anchorless page to resolve.");
    expect(page.data.events).toHaveLength(0);
    expect(page.data.hasOlder).toBe(false);
    expect(page.data.resumeCursor ?? null).toBeNull();
  });

  it("stays honest when the live batch cap fires with rows still arriving", async () => {
    // 100 silent rows then 15 visible ones, newest first: 10 batches of 11
    // collect only 10 visible events, so the cap fires while full batches
    // keep arriving. hasOlder must stay true, never a silent "done".
    const pad = (n: number) => String(n).padStart(6, "0");
    const sec = (n: number) => String(n).padStart(2, "0");
    const silentRow = (n: number) => ({
      id: `2026-10-03T10:00:${sec(n % 60)}#${pad(n)}`,
      occurred_at: `2026-10-03T10:00:${sec(n % 60)}.000Z`,
      actor: "officer@example.test",
      action: "message.note",
      entity_type: "message",
      entity_id: "FB-001",
      before: null,
      after: { note: "Internal reminder" },
      request_id: "dal4-live-page",
      reason: null,
    });
    const visibleRow = (n: number) => ({
      id: `2026-10-03T09:00:${sec(n)}#${pad(n)}`,
      occurred_at: `2026-10-03T09:00:${sec(n)}.000Z`,
      actor: "officer@example.test",
      action: "message.update",
      entity_type: "message",
      entity_id: "FB-001",
      before: { status: "New" },
      after: { status: "In review" },
      request_id: "dal4-live-page",
      reason: null,
    });
    const allRows = [
      ...Array.from({ length: 100 }, (_, i) => silentRow(100 - i)),
      ...Array.from({ length: 15 }, (_, i) => visibleRow(15 - i)),
    ];
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      const limit = Number(url.match(/[?&]limit=(\d+)/)?.[1] ?? "50");
      const offset = Number(url.match(/[?&]offset=(\d+)/)?.[1] ?? "0");
      return new Response(JSON.stringify(allRows.slice(offset, offset + limit)), {
        status: 200,
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { SupabaseAdminStore } = await import("../src/server/admin/supabase-store");
    const store = new SupabaseAdminStore("https://supabase.example.test", "service-key");
    const page = await store.listEntityHistoryPage("message", "FB-001", { limit: 10 });
    expect(page.events).toHaveLength(10);
    expect(page.hasOlder).toBe(true);
  });

  it("resumes a capped walk that found no visible event yet", async () => {
    // 130 silent rows and no visible event inside the first 10 batches: the
    // capped page is empty, so the action cannot build a cursor from a
    // returned event. The store must anchor a resume cursor on the oldest
    // examined row, otherwise hasOlder=true ships a null cursor and the walk
    // dead-ends with events still unlisted.
    const pad = (n: number) => String(n).padStart(6, "0");
    const sec = (n: number) => String(n % 60).padStart(2, "0");
    const silentRow = (n: number) => ({
      id: `2026-10-03T10:00:${sec(n)}#${pad(n)}`,
      occurred_at: `2026-10-03T10:00:${sec(n)}.000Z`,
      actor: "officer@example.test",
      action: "message.note",
      entity_type: "message",
      entity_id: "FB-001",
      before: null,
      after: { note: "Internal reminder" },
      request_id: "dal4-live-page",
      reason: null,
    });
    const allRows = Array.from({ length: 130 }, (_, i) => silentRow(130 - i));
    // PostgREST-faithful slice: the mock honors the (occurred_at, id)
    // continuation bound instead of re-serving the first page forever, so a
    // resumed walk genuinely terminates instead of capping again.
    const boundOf = (url: string): { at: string; id: string | null } | null => {
      const lt = url.match(/occurred_at\.lt\.([^,)&]+)/);
      const eq = url.match(/occurred_at\.eq\.([^,)&]+)/);
      const idLt = url.match(/[(,]id\.lt\.([^,)&]+)/);
      const raw = lt?.[1] ?? eq?.[1];
      if (!raw) return null;
      return { at: decodeURIComponent(raw), id: idLt?.[1] ? decodeURIComponent(idLt[1]) : null };
    };
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      const limit = Number(url.match(/[?&]limit=(\d+)/)?.[1] ?? "50");
      const offset = Number(url.match(/[?&]offset=(\d+)/)?.[1] ?? "0");
      const bound = boundOf(url);
      const rows = bound
        ? allRows.filter(
            (row) =>
              row.occurred_at < bound.at ||
              (row.occurred_at === bound.at && bound.id !== null && row.id < bound.id),
          )
        : allRows;
      return new Response(JSON.stringify(rows.slice(offset, offset + limit)), {
        status: 200,
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { SupabaseAdminStore } = await import("../src/server/admin/supabase-store");
    const store = new SupabaseAdminStore("https://supabase.example.test", "service-key");
    const page = await store.listEntityHistoryPageResult("message", "FB-001", { limit: 10 });
    expect(page.ok).toBe(true);
    if (!page.ok) throw new Error("Expected the capped page to resolve.");
    expect(page.data.events).toHaveLength(0);
    expect(page.data.hasOlder).toBe(true);
    expect(page.data.resumeCursor).toBeTruthy();

    // The action must accept that resume cursor through the LIVE store and
    // terminate the walk: without it the UI would re-read the first page
    // forever. The action resolves its store from get-store, which falls
    // back to the sandbox without Supabase env, so the live store is wired
    // explicitly: otherwise this half of the test passes vacuously against
    // sandbox fixtures that never contain FB-001.
    const live = new SupabaseAdminStore("https://supabase.example.test", "service-key");
    vi.doMock("@/server/admin/get-store", () => ({
      getAdminStore: () => live,
      getWriteCapability: () => ({ mode: "live", reason: "connected" }),
    }));
    const { loadEntityHistoryPageAction } = await import("@/server/admin/actions/history");
    const resume = page.data.resumeCursor;
    const paged = await loadEntityHistoryPageAction("message", "FB-001", 10, resume ?? undefined);
    expect(paged.ok).toBe(true);
    if (!paged.ok) throw new Error("Expected the paged action to resolve.");
    expect(paged.data.events).toHaveLength(0);
    expect(paged.data.hasOlder).toBe(false);
    expect(paged.data.cursor).toBeNull();
    // The resume cursor must decode into a keyset continuation predicate on
    // the wire: a fresh walk (no cursor) sends no occurred_at bound.
    const walked = fetchMock.mock.calls.some(([input]) =>
      String(input).includes("occurred_at.lt."),
    );
    expect(walked).toBe(true);
  });

  it("skips audit rows without an id or timestamp instead of inventing a cursor", async () => {
    const broken = {
      id: "",
      occurred_at: "",
      actor: "officer@example.test",
      action: "message.note",
      entity_type: "message",
      entity_id: "FB-001",
      before: null,
      after: { note: "Row the trigger could not key" },
      request_id: "dal4-live-page",
      reason: null,
    };
    const visible = {
      id: "2026-10-03T08:00:00.000Z#000001",
      occurred_at: "2026-10-03T08:00:00.000Z",
      actor: "officer@example.test",
      action: "message.update",
      entity_type: "message",
      entity_id: "FB-001",
      before: { status: "New" },
      after: { status: "In review" },
      request_id: "dal4-live-page",
      reason: null,
    };
    const fetchMock = vi.fn<typeof fetch>(
      async () => new Response(JSON.stringify([broken, visible]), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const { SupabaseAdminStore } = await import("../src/server/admin/supabase-store");
    const store = new SupabaseAdminStore("https://supabase.example.test", "service-key");
    const page = await store.listEntityHistoryPage("message", "FB-001", { limit: 10 });
    expect(page.events).toHaveLength(1);
    expect(page.events[0]?.id).toBe(visible.id);
    expect(page.hasOlder).toBe(false);
  });

  it("does not resolve a transition through the prototype chain", async () => {
    const { messageTransitionError } = await import("../src/server/admin/message-transitions");
    // A crafted status string must not inherit an allowed target from the
    // prototype chain, which would authorize a move the table never allows.
    expect(messageTransitionError("constructor" as never, "In review" as never)).toMatch(
      /cannot move/i,
    );
    expect(messageTransitionError("toString" as never, "In review" as never)).toMatch(
      /cannot move/i,
    );
  });

  it("reopens a resolved message through the reasoned correction", async () => {
    const version = "2026-10-03T08:00:00.000Z";
    const bodies: unknown[] = [
      [{ allow_corrections: true }],
      [
        {
          id: "TERM-2026",
          starts_on: "2000-01-01",
          ends_on: "2100-12-31",
          is_current: true,
          publication_status: "published",
        },
      ],
      [liveRow("Resolved", version)],
      [liveRow("New", "2026-10-03T09:00:00.000Z")],
    ];
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.includes("/rest/v1/admin_settings?")) {
        return new Response(JSON.stringify(bodies.shift() ?? []), { status: 200 });
      }
      if (url.includes("/rest/v1/academic_terms?")) {
        return new Response(JSON.stringify(bodies.shift() ?? []), { status: 200 });
      }
      return new Response(JSON.stringify(bodies.shift() ?? []), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { SupabaseAdminStore } = await import("../src/server/admin/supabase-store");
    const store = new SupabaseAdminStore("https://supabase.example.test", "service-key");
    const result = await store.correctEntity(
      "message",
      "FB-001",
      { status: "New" },
      {
        ...ctx,
        reason: "New reply from the student",
        expectedUpdatedAt: version,
      },
    );
    expect(result).toMatchObject({ ok: true, data: { id: "FB-001", status: "New" } });
    // The returned DTO carries the post-write stamp, not the sent one.
    if (!result.ok) throw new Error("Expected the correction to succeed.");
    expect(result.data.updatedAt).toBe("2026-10-03T09:00:00.000Z");
    const patch = fetchMock.mock.calls.find(([input]) =>
      String(input).includes("status=eq.Resolved"),
    );
    if (!patch) throw new Error("Expected a predicated status PATCH.");
    expect(String(patch[0])).toContain(`updated_at=eq.${encodeURIComponent(version)}`);
  });

  it("carries the version stamp on live message DTOs", async () => {
    const { store } = await liveStore([
      [{ ...liveRow("New", "2026-10-03T08:00:00.000Z"), id: "FB-010" }],
    ]);
    const messages = await store.listMessages();
    expect(messages.find((message) => message.id === "FB-010")?.updatedAt).toBe(
      "2026-10-03T08:00:00.000Z",
    );
  });
});

describe("DAL4 message version migration", () => {
  it("adds updated_at with the shared touch trigger and stays re-runnable", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const migration = readFileSync(
      join(__dirname, "../supabase/migrations/20261003000001_message_versions.sql"),
      "utf8",
    );
    expect(migration).toContain("add column if not exists updated_at timestamptz");
    expect(migration).toContain("messages_touch_updated_at");
    expect(migration).toContain("public.touch_updated_at()");
    expect(migration).toContain("drop trigger if exists messages_touch_updated_at");
    expect(migration).toContain("before update on public.messages");
    // The trigger the migration binds must exist and stamp with a real
    // clock: without clock_timestamp, two writes in one transaction share a
    // stamp and the CAS predicate cannot tell them apart.
    const { readFileSync: readHelper } = await import("node:fs");
    const helper = readHelper(
      join(__dirname, "../supabase/migrations/20260929000010_atomic_admin_writes.sql"),
      "utf8",
    );
    expect(helper).toContain("create or replace function public.touch_updated_at()");
    expect(helper).toContain("NEW.updated_at := clock_timestamp()");
  });
});
