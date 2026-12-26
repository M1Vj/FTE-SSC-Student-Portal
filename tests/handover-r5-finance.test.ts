import { afterEach, expect, it, vi } from "vitest";
import { publishExpenseAction } from "@/server/admin/actions/expenses";
import {
  buildRecordsHref,
  recordsPageHref,
  parseRecordTypes,
} from "@/components/admin/records/records-helpers";

const store = vi.hoisted(() => ({
  getCurrentTerm: vi.fn(async () => ({ id: "current" })),
  publishExpense: vi.fn(async () => ({ ok: true })),
}));
const revalidate = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("@/server/admin/get-store", () => ({ getAdminStore: () => store }));
vi.mock("@/server/admin/guard", () => ({
  guardMutation: async () => ({ ok: true, data: { actor: "officer" } }),
}));
vi.mock("@/server/admin/revalidate", () => ({ revalidateAfterAdminChange: revalidate }));
afterEach(() => {
  vi.clearAllMocks();
});

function publish(...terms: string[]) {
  const data = new FormData();
  data.set("receipt", "OR-2026-123");
  data.set("expectedUpdatedAt", "reviewed-version");
  for (const term of terms) data.append("expectedTermId", term);
  return publishExpenseAction(null, data);
}

it("requires exactly one valid reviewed term before publishing", async () => {
  for (const terms of [[], [""], ["bad,term"], ["current", "current"]]) {
    expect(await publish(...terms)).toMatchObject({ ok: false, error: { code: "invalid_input" } });
  }
  expect(store.getCurrentTerm).not.toHaveBeenCalled();
  expect(store.publishExpense).not.toHaveBeenCalled();
  expect(revalidate).not.toHaveBeenCalled();
});

it("fails closed on rollover or an unavailable term, then forwards both reviewed guards", async () => {
  expect(await publish("old")).toMatchObject({ ok: false, error: { code: "conflict" } });
  store.getCurrentTerm.mockRejectedValueOnce(new Error("unavailable"));
  expect(await publish("current")).toMatchObject({ ok: false, error: { code: "upstream_error" } });
  expect(store.publishExpense).not.toHaveBeenCalled();
  expect(revalidate).not.toHaveBeenCalled();
  expect(await publish("current")).toMatchObject({ ok: true });
  expect(store.publishExpense).toHaveBeenCalledExactlyOnceWith("OR-2026-123", {
    actor: "officer",
    expectedUpdatedAt: "reviewed-version",
    expectedTermId: "current",
  });
  expect(revalidate).toHaveBeenCalledExactlyOnceWith("finances");
});

const params = (href: string) => new URL(href, "https://example.invalid").searchParams;
it.each([
  { types: ["A,B", "C"], collision: "A%2CB,C" },
  { types: ["A", "B"], collision: "A,B" },
  { types: ["A%2CB"], collision: "A%252CB" },
])("keeps the selected identities after removing a type from $types", ({ types, collision }) => {
  const current = new URLSearchParams("foreign=keep");
  for (const href of [buildRecordsHref({ types }), recordsPageHref(current, { types })]) {
    const page = params(recordsPageHref(params(href), { page: 2, id: "row" }));
    const known = [collision, ...types.slice(1)];
    expect(parseRecordTypes(page.get("type"), known, page.get("typeEncoding"))).toEqual(types);
    expect(parseRecordTypes(page.get("type"), known)).toEqual([collision]);
    const cleared = params(recordsPageHref(page, { types: [] }));
    expect(cleared.has("type")).toBe(false);
    expect(cleared.has("typeEncoding")).toBe(false);
    expect(cleared.get("id")).toBe("row");
  }
});
