import { afterEach, expect, it, vi } from "vitest";
import { SupabaseAdminStore } from "../src/server/admin/supabase-store";
import { getPublicFinance, getTermFinance } from "../src/server/admin/finance";

vi.mock("server-only", () => ({}));
const state = vi.hoisted(() => ({ store: undefined as unknown }));
vi.mock("@/server/admin/get-store", () => ({ getAdminStore: () => state.store }));
afterEach(() => vi.unstubAllGlobals());

function setup(missing = false, failExpenses = false) {
  let termReads = 0;
  const expenseTerms: string[] = [];
  const fundsTerms: string[] = [];
  const terms = ["A", "B"].map((id, i) => ({
    id,
    academic_year: "2026-2027",
    name: "First Semester",
    starts_on: "2026-01-01",
    ends_on: "2026-12-31",
    publication_status: "published",
    opening_cents: i ? 10_000 : 1000,
  }));
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      expect(url.origin).toBe("https://finance.invalid");
      const id = url.searchParams.get("term_id")?.slice(3) ?? "";
      if (url.pathname.endsWith("/academic_terms")) {
        if (missing) return Response.json([]);
        const selected = url.searchParams.get("id")?.slice(3);
        if (selected) return Response.json(terms.filter((t) => t.id === selected));
        termReads++;
        return Response.json(
          terms.map((t) => ({ ...t, is_current: t.id === (termReads === 1 ? "A" : "B") })),
        );
      }
      if (url.pathname.endsWith("/term_funds")) {
        fundsTerms.push(id);
        return Response.json([{ inflow_cents: 50, committed_cents: 20 }]);
      }
      if (url.pathname.endsWith("/rpc/admin_get_public_funds")) {
        const selected = url.searchParams.get("p_term_id");
        fundsTerms.push(selected ?? "");
        if (failExpenses) return Response.json({}, { status: 503 });
        return Response.json({
          termId: selected,
          updatedAt: "2026-11-30T01:00:00+00:00",
          openingCents: selected === "A" ? 1000 : 10_000,
          inflowCents: 50,
          committedCents: 20,
          spentOverrideCents: null,
          spentNote: null,
          publishedSpentCents: selected === "A" ? 100 : 700,
        });
      }
      expect(url.pathname).toBe("/rest/v1/expenses");
      expenseTerms.push(id);
      if (failExpenses) return Response.json({}, { status: 503 });
      if (Number(url.searchParams.get("offset") ?? 0)) return Response.json([]);
      return Response.json(
        ["Published", "Approved", "Voided"].map((status, i) => ({
          receipt: `OR-${i}`,
          description: "Synthetic expense",
          category: "Operations",
          transacted_on: "2026-10-01",
          posted_on: null,
          amount_cents: id === "A" ? 100 : 700,
          status,
        })),
      );
    }),
  );
  state.store = new SupabaseAdminStore("https://finance.invalid", "synthetic-key");
  return { expenseTerms, fundsTerms };
}

it.each([
  ["admin", getTermFinance, 200],
  ["mirror", getPublicFinance, 100],
] as const)(
  "%s pins one term despite a concurrent switch and historical caller selection",
  async (_, read, spent) => {
    const { expenseTerms, fundsTerms } = setup();
    expect(await read("historical-caller-selection")).toMatchObject({
      termId: "A",
      openingCents: 1000,
      inflowCents: 50,
      committedCents: 20,
      spentCents: spent,
      balanceCents: 1030 - spent,
    });
    expect(expenseTerms.every((id) => id === "A")).toBe(true);
    expect(fundsTerms).toEqual(["A"]);
  },
);
it.each([getTermFinance, getPublicFinance])(
  "fails closed on missing term and read errors",
  async (read) => {
    setup(true);
    await expect(read()).rejects.toThrow();
    setup(false, true);
    await expect(read()).rejects.toThrow(
      read === getPublicFinance ? "Public funds are unavailable" : "Expenses are unavailable",
    );
  },
);
