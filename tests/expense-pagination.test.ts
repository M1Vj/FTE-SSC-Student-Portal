import { afterEach, expect, it, vi } from "vitest";
import { SupabaseAdminStore } from "../src/server/admin/supabase-store";

vi.mock("server-only", () => ({}));
const term = {
  id: "TERM-test",
  academic_year: "2026-2027",
  name: "First Semester",
  starts_on: "2026-01-01",
  ends_on: "2026-12-31",
  publication_status: "published",
  is_current: true,
  opening_cents: 1_000_000,
};
function expense(index: number, status = "Published") {
  return {
    receipt: `OR-${String(index).padStart(6, "0")}`,
    term_id: term.id,
    description: "Synthetic expense",
    category: "Operations",
    transacted_on: "2026-10-01",
    posted_on: null,
    amount_cents: 100,
    status,
  };
}
function transport(count: number, cap = 1000, broken?: "failed" | "malformed" | "duplicate") {
  const rows = Array.from({ length: count }, (_, index) => expense(count - index));
  const requests: URL[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      expect(url.origin).toBe("https://pagination.invalid");
      requests.push(url);
      if (url.pathname.endsWith("/academic_terms")) return Response.json([term]);
      if (url.pathname.endsWith("/term_funds")) return Response.json([]);
      expect(url.pathname).toBe("/rest/v1/expenses");
      expect(url.searchParams.get("term_id")).toBe(`eq.${term.id}`);
      expect(url.searchParams.get("order")).toBe("transacted_on.desc,receipt.desc");
      const offset = Number(url.searchParams.get("offset") ?? 0);
      if (offset && broken === "failed") return Response.json({}, { status: 503 });
      if (offset && broken === "malformed") return Response.json([{}]);
      if (offset && broken === "duplicate") return Response.json([rows[0]]);
      const filtered = url.searchParams.has("status")
        ? rows.filter((r) => r.status !== "Voided")
        : rows;
      return Response.json(
        filtered.slice(
          offset,
          offset + Math.min(cap, Number(url.searchParams.get("limit") ?? cap)),
        ),
      );
    }),
  );
  return {
    rows,
    requests,
    store: new SupabaseAdminStore("https://pagination.invalid", "synthetic-key"),
  };
}
afterEach(() => vi.unstubAllGlobals());

it.each([0, 1, 999, 1000, 1001, 2000, 2001])(
  "reads every one of %i expenses before totaling funds",
  async (count) => {
    const { store } = transport(count);
    expect(await store.listExpenses()).toHaveLength(count);
    expect(await store.getFundsSummary()).toMatchObject({
      spentCents: count * 100,
      availableCents: 1_000_000 - count * 100,
    });
  },
);
it("advances by actual page length and confirms exhaustion below the requested limit", async () => {
  const { store, requests } = transport(21, 10);
  expect(await store.listExpenses()).toHaveLength(21);
  expect(
    requests
      .filter((u) => u.pathname.endsWith("/expenses"))
      .map((u) => u.searchParams.get("offset")),
  ).toEqual(["0", "10", "20", "21"]);
});
it.each(["failed", "malformed", "duplicate"] as const)(
  "rejects %s later pages instead of returning partial funds",
  async (broken) => {
    const { store } = transport(1001, 1000, broken);
    await expect(store.getFundsSummary()).rejects.toThrow("Expenses are unavailable");
  },
);
it("preserves status filtering and excludes only Voided from admin spending", async () => {
  const { store, rows } = transport(3, 1);
  rows[0].status = "Approved";
  rows[1].status = "Published";
  rows[2].status = "Voided";
  expect(await store.listExpenses(false)).toHaveLength(2);
  expect(await store.getFundsSummary()).toMatchObject({ spentCents: 200 });
});

it("fails closed at the bounded request ceiling", async () => {
  const { store } = transport(1001, 1);
  await expect(store.listExpenses()).rejects.toThrow("Expenses are unavailable");
});
