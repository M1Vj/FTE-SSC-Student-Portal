import { selectHistoryRows } from "./helpers/history-rest";
import { afterEach, expect, it, vi } from "vitest";
import { SupabaseAdminStore } from "../src/server/admin/supabase-store";
import { parseHistoryCursor } from "../src/server/admin/history-cursor";

vi.mock("server-only", () => ({}));
type Row = ReturnType<typeof row>;
function row(key: number, attendance: boolean, visible: boolean, tied: boolean) {
  return {
    id: `00000000-0000-0000-0000-${String(key).padStart(12, "0")}`,
    occurred_at: tied
      ? "2026-10-01T00:00:00.000Z"
      : new Date(Date.UTC(2026, 9, 1) + key * 1000).toISOString(),
    entity_type: attendance ? "meeting_attendance" : "meetings",
    entity_id: attendance ? "MT_001:OFF-1" : "MT_001",
    action: attendance ? "meeting_attendance.update" : "meetings.update",
    before: { title: "Old", status: "Present" },
    after: { title: "New", status: "Late" },
    reason: visible ? "Correction confirmed" : null,
    actor: "synthetic",
    request_id: "conservation",
  };
}
function backend(rows: Row[]) {
  let requests = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      requests++;
      const url = new URL(String(input));
      expect(url.origin).toBe("https://history.invalid");
      expect(url.searchParams.getAll("or").length).toBeLessThanOrEqual(1);
      expect(url.searchParams.get("order")).toBe("occurred_at.desc,id.desc");
      return Response.json(selectHistoryRows(rows, url));
    }),
  );
  return {
    store: new SupabaseAdminStore("https://history.invalid", "synthetic-key"),
    requests: () => requests,
  };
}
async function traverse(rows: Row[], limit: number) {
  const { store, requests } = backend(rows);
  const ids: string[] = [];
  let options: { limit: number; before?: string; beforeId?: string } = { limit };
  let done = false;
  for (let i = 0; i < 100; i++) {
    const beforeCalls = requests();
    const page = await store.listEntityHistoryPageResult("meeting", "MT_001", options);
    expect(requests() - beforeCalls).toBeLessThanOrEqual(10);
    if (!page.ok) throw new Error(page.error.message);
    ids.push(...page.data.events.map((e) => e.id));
    if (!page.data.hasOlder) {
      done = true;
      break;
    }
    const last = page.data.events.at(-1);
    const cursor = last
      ? { before: last.at, beforeId: last.id }
      : parseHistoryCursor(page.data.resumeCursor);
    if (!cursor) throw new Error("Missing continuation");
    options = { limit, ...cursor };
  }
  expect(done).toBe(true);
  const expected = rows
    .filter((r) => r.reason && (r.entity_id === "MT_001" || r.entity_id.startsWith("MT_001:")))
    .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at) || b.id.localeCompare(a.id))
    .map((r) => r.id);
  expect(ids).toEqual(expected);
  expect(new Set(ids).size).toBe(ids.length);
}
afterEach(() => vi.unstubAllGlobals());

it("isolates escaped meeting IDs and entity types in one globally ordered query", async () => {
  const good = row(5, true, true, false);
  const sibling = { ...row(6, true, true, false), entity_id: "MTX001:OFF-1" };
  const unrelated = { ...row(7, false, true, false), entity_type: "expenses" };
  const { store } = backend([good, sibling, unrelated]);
  const result = await store.listEntityHistoryPageResult("meeting", "MT_001");
  expect(result.ok && result.data.events.map((event) => event.id)).toEqual([good.id]);
});

it("preserves legacy timestamp-only cursors and empty/single-stream traversal", async () => {
  const rows = [row(5, false, true, false), row(4, true, true, false)];
  const { store } = backend(rows);
  const result = await store.listEntityHistoryPageResult("meeting", "MT_001", {
    before: rows[0].occurred_at,
  });
  expect(result.ok && result.data.events.map((event) => event.id)).toEqual([rows[1].id]);
  await traverse([], 10);
  await traverse(
    Array.from({ length: 135 }, (_, i) => row(3000 - i, false, i === 134, false)),
    10,
  );
});

for (const tied of [false, true])
  for (const reverse of [false, true]) {
    for (const visibleAtCap of [0, 3, 10, 11]) {
      it(`conserves asymmetric streams across cap with visible=${visibleAtCap}, reversed=${reverse}, tied=${tied}`, async () => {
        const rows = [
          ...Array.from({ length: 110 }, (_, i) => row(3000 - i, reverse, i < visibleAtCap, tied)),
          row(2500, reverse, true, tied),
          ...Array.from({ length: 11 }, (_, i) => row(1500 - i, !reverse, true, tied)),
        ];
        await traverse(rows, 10);
      });
    }
    for (const limit of [1, 50]) {
      it(`conserves surplus streams at page size ${limit}, reversed=${reverse}, tied=${tied}`, async () => {
        await traverse(
          [
            ...Array.from({ length: limit + 1 }, (_, i) => row(3000 - i, reverse, false, tied)),
            row(2500, reverse, true, tied),
            ...Array.from({ length: limit + 1 }, (_, i) => row(1500 - i, !reverse, true, tied)),
          ],
          limit,
        );
      });
    }
    it(`conserves visible interleaving, reversed=${reverse}, tied=${tied}`, async () => {
      await traverse(
        Array.from({ length: 23 }, (_, i) => row(3000 - i, Boolean(i % 2) !== reverse, true, tied)),
        10,
      );
    });
  }
