import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { publicPublication } from "@/domain/amount-masking";
import { livePublicBoardRepository } from "@/domain/live-public-board";
import { sandboxPublicBoardRepository } from "@/domain/sandbox-public-board";
import { SandboxAdminStore } from "@/server/admin/sandbox-store";
import { SupabaseAdminStore } from "@/server/admin/supabase-store";
import { CURRENT_TERM_ID } from "@/domain/public-board-fixture";

vi.mock("server-only", () => ({}));
vi.mock("@/server/public/cache", () => ({
  cachePublicRead: (_key: string, _tags: string[], read: (...args: unknown[]) => unknown) => read,
}));

const ctx = { actor: "finance@example.invalid", requestId: "public-funds-test" };
const edited = {
  openingCents: 12_500_000,
  inflowCents: 2_000_000,
  committedCents: 1_700_000,
  spentOverrideCents: 10_500_000,
  spentNote: "Includes reconciled late posting.",
};

beforeEach(() => Reflect.deleteProperty(globalThis, "__fteAdminSandbox"));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
});

it("uses the sandbox's published expenses only and restores their total in Automatic mode", async () => {
  vi.stubEnv("NODE_ENV", "development");
  for (const name of [
    "SUPABASE_URL",
    "SUPABASE_ANON_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
    "NEXT_PUBLIC_SUPABASE_URL",
    "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  ])
    vi.stubEnv(name, "");
  const store = new SandboxAdminStore();
  const initial = await store.getPublicFunds(CURRENT_TERM_ID);
  const draft = await store.createExpense(
    {
      receipt: "OR-2026-999",
      description: "Private approval",
      amountCents: 100_000,
      category: "Operations",
      transactedOn: "2026-10-03",
    },
    ctx,
  );
  expect(draft.ok).toBe(true);
  if (!draft.ok) throw new Error("Synthetic expense could not be created.");
  expect((await store.getPublicFunds(CURRENT_TERM_ID)).publishedSpentCents).toBe(
    initial.publishedSpentCents,
  );
  const manual = await store.setPublicFunds({ ...initial, ...edited }, ctx);
  expect(manual.ok).toBe(true);
  if (!manual.ok) throw new Error("Synthetic public funds could not be saved.");
  const readManual = await sandboxPublicBoardRepository.getPublicBoard();
  expect(readManual.state).toBe("ready");
  if (readManual.state !== "ready") throw new Error("The sandbox public board did not load.");
  expect(readManual.publication.funds).toMatchObject({
    openingCents: edited.openingCents,
    inflowCents: edited.inflowCents,
    committedCents: edited.committedCents,
    outflowCents: edited.spentOverrideCents,
    spentNote: edited.spentNote,
    availableCents: 2_300_000,
  });
  expect(
    readManual.publication.expenses.some((expense) => expense.receipt === draft.data.receipt),
  ).toBe(false);
  const masked = publicPublication(readManual.publication, "leading");
  expect(masked.funds).toMatchObject({
    spentNote: edited.spentNote,
    outflowCents: { masked: true },
  });
  expect(masked.funds).not.toHaveProperty("spentOverrideCents");
  const published = await store.publishExpense(draft.data.receipt, {
    ...ctx,
    expectedUpdatedAt: draft.data.updatedAt,
  });
  expect(published.ok).toBe(true);
  const automatic = await store.setPublicFunds(
    {
      ...manual.data,
      spentOverrideCents: null,
      spentNote: null,
    },
    ctx,
  );
  expect(automatic).toMatchObject({
    ok: true,
    data: { publishedSpentCents: initial.publishedSpentCents + 100_000 },
  });
  const readAutomatic = await sandboxPublicBoardRepository.getPublicBoard();
  expect(readAutomatic).toMatchObject({
    state: "ready",
    publication: { funds: { outflowCents: initial.publishedSpentCents + 100_000 } },
  });
  expect(readAutomatic).not.toHaveProperty("publication.funds.spentNote");
});

it.each([-1, 10_000_000_001, 1.5])(
  "rejects %s invalid cents in the sandbox without editing or auditing",
  async (inflowCents) => {
    const store = new SandboxAdminStore();
    const initial = await store.getPublicFunds(CURRENT_TERM_ID);
    await expect(store.setPublicFunds({ ...initial, inflowCents }, ctx)).resolves.toMatchObject({
      ok: false,
      error: { code: "invalid_input", fieldErrors: { inflowCents: expect.any(String) } },
    });
    await expect(store.getPublicFunds(CURRENT_TERM_ID)).resolves.toEqual(initial);
    await expect(store.listAudit(10)).resolves.toEqual([]);
  },
);

it("maps the live store mutation to the RPC and maps a refused stale version to conflict", async () => {
  const input = { ...edited, termId: "term", updatedAt: "2026-11-30T02:00:00+00:00" };
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json({
        ...input,
        publishedSpentCents: 5000,
        updatedAt: "2026-11-30T02:00:01.125432+00:00",
      }),
    )
    .mockResolvedValueOnce(Response.json({ code: "PT409" }, { status: 409 }));
  vi.stubGlobal("fetch", fetcher);
  const store = new SupabaseAdminStore("https://finance.invalid", "synthetic");
  const result = await store.setPublicFunds(input, ctx);
  expect(result).toMatchObject({ ok: true, data: { ...edited, publishedSpentCents: 5000 } });
  const [url, init] = fetcher.mock.calls[0];
  expect(url).toBe("https://finance.invalid/rest/v1/rpc/admin_set_public_funds");
  expect(init?.method).toBe("POST");
  expect(new Headers(init?.headers).get("x-admin-actor")).toBe(ctx.actor);
  expect(JSON.parse(String(init?.body))).toEqual({
    p_term_id: input.termId,
    p_expected_updated_at: input.updatedAt,
    p_opening_cents: edited.openingCents,
    p_inflow_cents: edited.inflowCents,
    p_committed_cents: edited.committedCents,
    p_spent_override_cents: edited.spentOverrideCents,
    p_spent_note: edited.spentNote,
  });
  await expect(store.setPublicFunds(input, ctx)).resolves.toMatchObject({
    ok: false,
    error: { code: "conflict" },
  });
});

it("uses the published snapshot override and opening balance with published-only expense rows", async () => {
  vi.stubEnv("SUPABASE_URL", "https://finance.invalid");
  vi.stubEnv("SUPABASE_ANON_KEY", "synthetic-anon");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic-server-key");
  const term = {
    id: "term",
    slug: "public-term",
    council_id: "fte-ssc",
    academic_year: "2026-2027",
    name: "First Semester",
    starts_on: "2026-08-01",
    ends_on: "2026-12-19",
    is_current: true,
    publication_status: "published",
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      const url = new URL(input);
      switch (url.pathname.split("/").at(-1)) {
        case "academic_terms":
          return Response.json([term]);
        case "public_funds_snapshot": {
          expect(url.pathname).toBe("/rest/v1/rpc/public_funds_snapshot");
          expect(url.searchParams.get("p_term_key")).toBe(term.id);
          expect(new Headers(init?.headers).get("apikey")).toBe("synthetic-server-key");
          expect(init?.redirect).toBe("error");
          return Response.json([
            {
              term_id: term.id,
              opening_cents: edited.openingCents,
              inflow_cents: edited.inflowCents,
              committed_cents: edited.committedCents,
              spent_override_cents: edited.spentOverrideCents,
              spent_note: edited.spentNote,
              published_spent_cents: 500,
            },
          ]);
        }
        case "expenses": {
          expect(url.searchParams.get("status")).toBe("eq.Published");
          return Response.json([
            {
              receipt: "Receipt",
              description: "Published expense",
              category: "Operations",
              amount_cents: 500,
              transacted_on: "2026-08-04",
              posted_on: "2026-08-05",
            },
          ]);
        }
        default:
          return Response.json([]);
      }
    }),
  );
  await expect(livePublicBoardRepository.getPublicBoard()).resolves.toMatchObject({
    state: "ready",
    publication: {
      funds: {
        openingCents: edited.openingCents,
        outflowCents: edited.spentOverrideCents,
        spentNote: edited.spentNote,
        availableCents: 2_300_000,
      },
      expenses: [{ receipt: "Receipt", status: "Published" }],
    },
  });
});
