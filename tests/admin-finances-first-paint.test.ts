import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/admin/finances",
}));
vi.mock("server-only", () => ({}));

describe("finance first paint", () => {
  it("renders a loading region before viewport measurement, never 25 mobile rows", async () => {
    const { FinancesClient } = await import(
      process.env.FIN_PROOF_CLIENT_MODULE ?? "../src/components/admin/finances/finances-client"
    );
    const markup = renderToStaticMarkup(
      createElement(FinancesClient, {
        expenses: Array.from({ length: 30 }, (_, index) => ({
          receipt: `OR-2026-${String(index + 1).padStart(3, "0")}`,
          description: "Expense first paint fixture",
          category: "Operations",
          transactedOn: "2026-10-01",
          postedOn: null,
          amountCents: 100,
          status: "Approved",
          voidReason: null,
          voidedAt: null,
          updatedAt: "2026-10-01T00:00:00Z",
        })),
        categories: ["Operations"],
        projects: [],
        allowCorrections: false,
        publicFunds: null,
        termLabel: "First Semester",
        summary: { availableCents: 10000, spentCents: 3000, committedCents: 0 },
      }),
    );
    expect(markup).toContain('aria-label="Loading expenses"');
    expect(markup).not.toContain("Expense first paint fixture");
    expect(markup).not.toContain("Showing 1");
  });
});
