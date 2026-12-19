import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({
  guard: vi.fn(),
  getStore: vi.fn(),
  revalidate: vi.fn(),
}));
vi.mock("@/server/admin/guard", () => ({ guardMutation: mocks.guard }));
vi.mock("@/server/admin/get-store", () => ({ getAdminStore: mocks.getStore }));
vi.mock("@/server/admin/revalidate", () => ({ revalidateAfterAdminChange: mocks.revalidate }));

import { sandboxPublicBoardRepository } from "@/domain/sandbox-public-board";
import { reorderOfficersAction } from "@/server/admin/actions/officers";
import { SandboxAdminStore } from "@/server/admin/sandbox-store";
import { SupabaseAdminStore } from "@/server/admin/supabase-store";

const ctx = { actor: "officer@example.invalid", requestId: "rank-test" };
const input = {
  name: "A new officer",
  position: "President",
  committee: "Executive",
  officeHours: "",
};
const termId = "TERM-2026-2027-FIRST";
const termRow = {
  id: termId,
  starts_on: "2000-01-01",
  ends_on: "2100-12-31",
  is_current: true,
  publication_status: "published",
};

async function publicOrder() {
  const board = await sandboxPublicBoardRepository.getPublicBoard();
  if (board.state !== "ready") throw new Error("Expected a published sandbox term");
  return board.publication.appointments.map(({ personId, sortOrder }) => [personId, sortOrder]);
}

beforeEach(() => {
  Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
  Reflect.deleteProperty(globalThis, "__fteAdminSandboxVersions");
  vi.resetAllMocks();
  vi.stubEnv("NODE_ENV", "development");
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-21T00:00:00Z"));
  mocks.guard.mockResolvedValue({ ok: true, mode: "sandbox", data: ctx });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
  Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
  Reflect.deleteProperty(globalThis, "__fteAdminSandboxVersions");
});

describe("officer ranking action and sandbox", () => {
  it("guards a valid order, sends the expected and proposed IDs, and saves both lists", async () => {
    const store = new SandboxAdminStore();
    mocks.getStore.mockReturnValue(store);
    const write = vi.spyOn(store, "reorderOfficers");
    const before = await store.listOfficers();
    const expectedIds = before.map(({ id }) => id);
    const orderedIds = ["C", "A", "B", ...expectedIds.slice(3)];
    const result = await reorderOfficersAction(expectedIds, orderedIds);

    expect(mocks.guard).toHaveBeenCalledWith("admin-officers");
    expect(write).toHaveBeenCalledExactlyOnceWith(expectedIds, orderedIds, ctx);
    expect(mocks.revalidate).toHaveBeenCalledWith("officers");
    expect(result).toMatchObject({
      ok: true,
      data: orderedIds.map((id, index) => ({ id, sortOrder: index + 1 })),
    });
    expect((await store.listOfficers()).map(({ id }) => id)).toEqual(orderedIds);
    expect(await publicOrder()).toEqual(orderedIds.map((id, index) => [id, index + 1]));
    const after = await store.listOfficers();
    expect(after[3]!.updatedAt).toBe(before[3]!.updatedAt);
    expect(after[0]!.updatedAt).not.toBe(before[2]!.updatedAt);
    expect(
      (await store.listAudit(20)).filter(({ requestId }) => requestId === ctx.requestId),
    ).toHaveLength(3);
    expect(await store.listEntityHistory("officer", "C")).toContainEqual(
      expect.objectContaining({ label: "Public order: 3 → 1", actor: ctx.actor }),
    );
  });

  it("rejects a stale order without changing officers or audit history", async () => {
    const store = new SandboxAdminStore();
    mocks.getStore.mockReturnValue(store);
    const expected = (await store.listOfficers()).map(({ id }) => id);
    expect((await store.reorderOfficers(expected, [...expected].reverse(), ctx)).ok).toBe(true);
    const before = await store.listOfficers();
    const audit = await store.listAudit(20);
    const result = await reorderOfficersAction(expected, [
      expected[1]!,
      expected[0]!,
      ...expected.slice(2),
    ]);
    expect(result).toMatchObject({ ok: false, error: { code: "conflict" } });
    expect(await store.listOfficers()).toEqual(before);
    expect(await store.listAudit(20)).toEqual(audit);
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });

  it.each([
    ["duplicate", ["A", "A", "C"]],
    ["missing", ["A", "C"]],
    ["unknown", ["A", "B", "unknown"]],
    ["empty", []],
    ["too long", Array.from({ length: 501 }, (_, index) => `id-${index}`)],
    ["invalid ID", ["A", "B", {}]],
  ])("rejects %s before guarding or consulting the store", async (_label, ordered) => {
    const result = await reorderOfficersAction(["A", "B", "C"], ordered);
    expect(result).toMatchObject({ ok: false, error: { code: "invalid_input" } });
    expect(mocks.guard).not.toHaveBeenCalled();
    expect(mocks.getStore).not.toHaveBeenCalled();
  });

  it("rejects an invalid expected order before consulting the store", async () => {
    expect(await reorderOfficersAction([" A ", "A"], ["A", "B"])).toMatchObject({
      ok: false,
      error: { code: "invalid_input" },
    });
    expect(mocks.guard).not.toHaveBeenCalled();
    expect(mocks.getStore).not.toHaveBeenCalled();
  });

  it("honors denial of officer write permission", async () => {
    mocks.guard.mockResolvedValue({ ok: false, error: { code: "forbidden", message: "Denied." } });
    expect(await reorderOfficersAction(["A", "B"], ["B", "A"])).toMatchObject({
      ok: false,
      error: { code: "forbidden" },
    });
    expect(mocks.guard).toHaveBeenCalledWith("admin-officers");
    expect(mocks.getStore).not.toHaveBeenCalled();
  });

  it("rejects a malformed permutation at the sandbox store boundary too", async () => {
    const store = new SandboxAdminStore();
    const before = await store.listOfficers();
    const existing = before.map(({ id }) => id);
    expect(
      await store.reorderOfficers(existing, ["unknown", ...existing.slice(1)], ctx),
    ).toMatchObject({
      ok: false,
      error: { code: "invalid_input" },
    });
    expect(await store.listOfficers()).toEqual(before);
  });

  it("appends a new officer and retains the rank of a former officer", async () => {
    const store = new SandboxAdminStore();
    const before = await store.listOfficers();
    const max = before.at(-1)!.sortOrder;
    const created = await store.createOfficer(input, ctx);
    if (!created.ok) throw new Error(created.error.message);
    expect(created.data.sortOrder).toBe(max + 1);
    expect((await publicOrder()).at(-1)).toEqual([created.data.id, max + 1]);

    expect(
      (await store.setOfficerActive("B", false, { ...ctx, reason: "Role ended at term close." }))
        .ok,
    ).toBe(true);
    expect((await store.listOfficers())[1]).toMatchObject({ id: "B", sortOrder: 2, active: false });
    expect((await publicOrder()).slice(0, 2)).toEqual([
      ["A", 1],
      ["C", 3],
    ]);
  });
});

function liveFetch(handler: (url: URL, request?: RequestInit) => Response) {
  const fetch = vi.fn<typeof globalThis.fetch>(async (resource, request) => {
    const url = new URL(String(resource));
    if (url.pathname.endsWith("/academic_terms")) return Response.json([termRow]);
    return handler(url, request);
  });
  vi.stubGlobal("fetch", fetch);
  return { store: new SupabaseAdminStore("https://sandbox.example.invalid", "test-key"), fetch };
}

function officerRow(id: string, sortOrder: number) {
  return {
    id,
    sort_order: sortOrder,
    name: input.name,
    position: input.position,
    committee: input.committee,
    office_hours: "",
    email: "",
    active: true,
  };
}

describe("live officer ranking transport", () => {
  it("posts the term, expected IDs and new order with audit attribution", async () => {
    const { store, fetch } = liveFetch((url) => {
      expect(url.pathname).toBe("/rest/v1/rpc/admin_reorder_officers");
      return Response.json([officerRow("C", 1), officerRow("A", 2), officerRow("B", 3)]);
    });
    expect(await store.reorderOfficers(["A", "B", "C"], ["C", "A", "B"], ctx)).toMatchObject({
      ok: true,
      data: [{ id: "C", sortOrder: 1 }, { id: "A" }, { id: "B" }],
    });
    const request = fetch.mock.calls[1]?.[1];
    expect(request?.method).toBe("POST");
    expect(new Headers(request?.headers).get("x-admin-actor")).toBe(ctx.actor);
    expect(new Headers(request?.headers).get("x-request-id")).toBe(ctx.requestId);
    expect(JSON.parse(String(request?.body))).toEqual({
      p_term_id: termId,
      p_expected_ids: ["A", "B", "C"],
      p_ordered_ids: ["C", "A", "B"],
    });
  });

  it.each([
    [
      404,
      "PGRST202",
      "upstream_error",
      "Officer ranking needs the latest database update. Contact the administrator.",
    ],
    [
      404,
      "",
      "upstream_error",
      "Officer ranking needs the latest database update. Contact the administrator.",
    ],
    [
      409,
      "PT409",
      "conflict",
      "Another officer changed the order. Reload to see the latest order.",
    ],
    [400, "PT400", "invalid_input", "The order must include each officer exactly once."],
  ])("maps RPC status %s and code %s to %s", async (status, code, error, message) => {
    const { store } = liveFetch(() => Response.json({ code }, { status }));
    expect(await store.reorderOfficers(["A", "B"], ["B", "A"], ctx)).toEqual({
      ok: false,
      error: { code: error, message },
    });
  });

  it("reads the current term maximum before inserting a new officer at rank four", async () => {
    const { store, fetch } = liveFetch((url, request) => {
      if (request?.method === "GET") {
        expect(Object.fromEntries(url.searchParams)).toEqual({
          term_id: `eq.${termId}`,
          select: "sort_order",
          order: "sort_order.desc",
          limit: "1",
        });
        return Response.json([{ sort_order: 3 }]);
      }
      const body = JSON.parse(String(request?.body));
      expect(body).toMatchObject({ term_id: termId, sort_order: 4 });
      return Response.json([officerRow(body.id, body.sort_order)]);
    });
    expect(await store.createOfficer(input, ctx)).toMatchObject({
      ok: true,
      data: { sortOrder: 4 },
    });
    expect(fetch.mock.calls.map(([, request]) => request?.method)).toEqual(["GET", "GET", "POST"]);
  });

  it("persists omitted and cleared committees as empty text through PostgREST", async () => {
    const { store } = liveFetch((_url, request) => {
      if (request?.method === "GET") return Response.json([]);
      const body = JSON.parse(String(request?.body));
      expect(body).toHaveProperty("committee", "");
      return Response.json([{ ...officerRow(body.id ?? "A", 1), committee: body.committee }]);
    });
    expect(
      await store.createOfficer(
        { name: input.name, position: input.position, officeHours: "" },
        ctx,
      ),
    ).toMatchObject({ ok: true, data: { committee: "" } });
    expect(await store.updateOfficer("A", { committee: " " }, ctx)).toMatchObject({
      ok: true,
      data: { committee: "" },
    });
  });
});
