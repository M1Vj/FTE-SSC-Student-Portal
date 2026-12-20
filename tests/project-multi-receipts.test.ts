import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildExpenseProjectMap } from "@/components/admin/finances/finances-lib";
import { parseProjectPatch } from "@/server/admin/validation";

vi.mock("server-only", () => ({}));

const ctx = { actor: "receipts@example.test", requestId: "receipt-test" };
const receipts = ["OR-2026-040", "OR-2026-038", "OR-2026-037"];

beforeEach(() => {
  Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("project receipt selection", () => {
  it("renumbers an approved draft, preserves its history and reverse link, and rejects duplicate and stale writes", async () => {
    const { SandboxAdminStore } = await import("@/server/admin/sandbox-store");
    const store = new SandboxAdminStore();
    const old = "OR-2026-998";
    const next = "OR-2026-999";
    const project = (await store.getAdminProject("project-basa"))!;
    const created = await store.createExpense(
      {
        receipt: old,
        description: "Draft receipt for supplies",
        category: "Student support",
        transactedOn: "2026-08-15",
        amountCents: 100,
      },
      ctx,
    );
    if (!created.ok) throw new Error(created.error.message);
    const expense = created.data;
    expect(expense).toMatchObject({ status: "Approved", postedOn: null });
    await store.saveAdminSettings({ allowCorrections: true }, ctx);
    expect(
      await store.correctEntity(
        "project",
        project.id,
        { linkedReceipts: [receipts[0]!, old] },
        {
          ...ctx,
          expectedUpdatedAt: project.updatedAt,
          reason: "Correct the expense evidence.",
        },
      ),
    ).toMatchObject({ ok: true });
    const initial = await store.correctEntity(
      "expense",
      old,
      { description: "Verified receipt" },
      {
        ...ctx,
        expectedUpdatedAt: expense.updatedAt,
        reason: "Checked the original receipt",
      },
    );
    if (!initial.ok) throw new Error(initial.error.message);
    const editCtx = { ...ctx, expectedUpdatedAt: initial.data.updatedAt };
    await expect(
      store.updateExpense(old, { receipt: receipts[0] }, editCtx),
    ).resolves.toMatchObject({
      ok: false,
      error: {
        code: "conflict",
        fieldErrors: { receipt: "That receipt number is already in use." },
      },
    });
    expect((await store.getAdminProject(project.slug))?.details.linkedReceipts).toEqual([
      receipts[0],
      old,
    ]);
    await expect(
      store.updateExpense(old, { receipt: next, amountCents: expense.amountCents + 75 }, editCtx),
    ).resolves.toMatchObject({ ok: true, data: { receipt: next } });
    expect((await store.listExpenses()).some((entry) => entry.receipt === old)).toBe(false);
    const linked = await store.getAdminProject(project.slug);
    const linkedOther = (await store.listExpenses()).find(
      (entry) => entry.receipt === receipts[0],
    )!;
    expect(linked?.details).toMatchObject({
      linkedReceipts: [receipts[0], next],
      budgetSpentCents: linkedOther.amountCents + 175,
    });
    const reverse = buildExpenseProjectMap([
      { slug: project.slug, title: project.name, details: linked?.details },
    ]);
    expect(reverse.has(old)).toBe(false);
    expect(reverse.get(next)?.slug).toBe(project.slug);
    const history = await store.listEntityHistory("expense", next);
    expect(history.map(({ label }) => label)).toEqual(
      expect.arrayContaining([
        `Receipt number: ${old} → ${next}`,
        "Corrected: description",
        "Created",
      ]),
    );
    expect(await store.listEntityHistory("expense", old)).toEqual([]);
    expect(await store.updateExpense(next, { amountCents: 1 }, editCtx)).toMatchObject({
      ok: false,
      error: { code: "conflict" },
    });
  });

  it("refuses a voided expense correction and preserves its receipt and description", async () => {
    const { SandboxAdminStore } = await import("@/server/admin/sandbox-store");
    const store = new SandboxAdminStore();
    const expense = (await store.listExpenses()).find((entry) => entry.receipt === receipts[2])!;
    await store.saveAdminSettings({ allowCorrections: true }, ctx);
    const voided = await store.voidExpense(expense.receipt, "Duplicate expense receipt", {
      ...ctx,
      expectedUpdatedAt: expense.updatedAt,
    });
    if (!voided.ok) throw new Error(voided.error.message);
    expect(
      await store.correctEntity(
        "expense",
        expense.receipt,
        { description: "Must stay unchanged" },
        {
          ...ctx,
          expectedUpdatedAt: voided.data.updatedAt,
          reason: "Review of a voided expense",
        },
      ),
    ).toMatchObject({
      ok: false,
      error: {
        code: "conflict",
        message: "Voided expenses can't be corrected. Log a corrected expense instead.",
      },
    });
    expect(
      (await store.listExpenses()).find((entry) => entry.receipt === expense.receipt),
    ).toMatchObject({ status: "Voided", description: expense.description });
  });

  it("saves three receipts, exposes the sum and reverse links, and clears the links and spend", async () => {
    const { SandboxAdminStore } = await import("@/server/admin/sandbox-store");
    const store = new SandboxAdminStore();
    const project = (await store.getAdminProject("project-basa"))!;
    expect(project.details).toHaveProperty("linkedReceipts", [receipts[0]]);
    expect(project.details).not.toHaveProperty("linkedReceipt");
    await store.saveAdminSettings({ allowCorrections: true }, ctx);
    const updateCtx = {
      ...ctx,
      expectedUpdatedAt: project.updatedAt,
      reason: "Correct the expense evidence.",
    };
    const saved = await store.correctEntity(
      "project",
      project.id,
      { linkedReceipts: receipts },
      updateCtx,
    );
    expect(saved).toMatchObject({
      ok: true,
      data: { details: { linkedReceipts: receipts, budgetSpentCents: 3_223_625 } },
    });
    if (!saved.ok) throw new Error(saved.error.message);
    expect(saved.data).not.toHaveProperty("details.linkedReceipt");
    const listedProjects = (await store.listProjects()).map((entry) => ({
      slug: entry.slug,
      title: entry.name,
      details: entry.details,
    }));
    const reverse = buildExpenseProjectMap(listedProjects);
    for (const receipt of receipts) expect(reverse.get(receipt)?.slug).toBe(project.slug);
    const expense = (await store.listExpenses()).find(({ receipt }) => receipt === receipts[2])!;
    expect(
      await store.updateExpense(
        expense.receipt,
        { amountCents: expense.amountCents + 75 },
        {
          ...ctx,
          expectedUpdatedAt: expense.updatedAt,
        },
      ),
    ).toMatchObject({ ok: true });
    const repriced = (await store.getAdminProject(project.slug))!;
    expect(repriced.details.budgetSpentCents).toBe(3_223_700);
    expect(repriced.updatedAt).not.toBe(saved.data.updatedAt);
    expect(
      await store.deleteEntity("project", project.id, {
        ...ctx,
        expectedUpdatedAt: repriced.updatedAt,
        reason: "Test linked deletion guard",
      }),
    ).toMatchObject({
      ok: false,
      error: { code: "conflict", message: "Unlink its expenses first." },
    });
    const cleared = await store.correctEntity(
      "project",
      project.id,
      { linkedReceipts: [] },
      {
        ...ctx,
        expectedUpdatedAt: repriced.updatedAt,
        reason: "Remove the incorrect expense links.",
      },
    );
    expect(cleared).toMatchObject({
      ok: true,
      data: { details: { linkedReceipts: [], budgetSpentCents: 0 } },
    });
    expect((await store.getAdminProject(project.slug))?.details.linkedReceipts).toEqual([]);
  });

  it("rejects duplicate, unknown, other-term, over-limit and already-claimed selections without a write", async () => {
    const { SandboxAdminStore } = await import("@/server/admin/sandbox-store");
    const store = new SandboxAdminStore();
    const project = (await store.getAdminProject("project-basa"))!;
    const [otherTerm, currentTerm] = ["TERM-2025-2026-SECOND", "TERM-2026-2027-FIRST"];
    const switchTerm = async (id: string) =>
      store.setCurrentTerm(id, {
        ...ctx,
        expectedUpdatedAt: (await store.listTerms()).find((term) => term.id === id)?.updatedAt,
      });
    expect(await switchTerm(otherTerm!)).toMatchObject({ ok: true });
    const otherReceipt = "OR-2025-001";
    expect(
      await store.createExpense(
        {
          receipt: otherReceipt,
          description: "Materials in a different term",
          category: "Student support",
          transactedOn: "2026-02-14",
          amountCents: 100,
        },
        ctx,
      ),
    ).toMatchObject({ ok: true });
    expect(await switchTerm(currentTerm!)).toMatchObject({ ok: true });
    await store.saveAdminSettings({ allowCorrections: true }, ctx);
    const updateCtx = {
      ...ctx,
      expectedUpdatedAt: project.updatedAt,
      reason: "Correct the expense evidence.",
    };
    const invalid = [
      [[receipts[0]!, receipts[0]!], /only once/],
      [["OR-2026-999"], /this term/],
      [[otherReceipt], /this term/],
      [["R-TOO-LONG-000"], /this term/],
      [Array.from({ length: 51 }, (_, index) => `R-${index}`), /up to 50/],
      [["OR-2026-041"], /Teaching Laboratory Revitalization/],
    ] as const;
    for (const [linkedReceipts, message] of invalid) {
      await expect(
        store.correctEntity("project", project.id, { linkedReceipts }, updateCtx),
      ).resolves.toMatchObject({
        ok: false,
        error: { code: "invalid_input", fieldErrors: { linkedReceipts: message } },
      });
      expect(await store.getAdminProject(project.slug)).toEqual(project);
    }
  });

  it("normalizes an older correction payload into the canonical field", () => {
    expect(parseProjectPatch({ linkedReceipt: receipts[0] })).toEqual({
      ok: true,
      value: { linkedReceipts: [receipts[0]] },
    });
    expect(parseProjectPatch({ linkedReceipt: "" })).toEqual({
      ok: true,
      value: { linkedReceipts: [] },
    });
  });

  it("sends the canonical patch to PostgREST and maps the receipt validation error to the picker", async () => {
    const { SupabaseAdminStore } = await import("@/server/admin/supabase-store");
    const store = new SupabaseAdminStore("https://example.invalid", "fixture-key");
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (url) => {
      if (String(url).includes("/academic_terms?")) {
        return Response.json([
          {
            id: "term",
            council_id: "fte-ssc",
            academic_year: "2026-2027",
            name: "First Semester",
            starts_on: "2026-01-01",
            ends_on: "2099-12-31",
            publication_status: "published",
            is_current: true,
          },
        ]);
      }
      if (String(url).endsWith("/rpc/admin_update_project")) {
        return Response.json(
          {
            code: "PT422",
            hint: "linkedReceipts",
            message: "A selected receipt is already linked to “Other project”.",
          },
          { status: 422 },
        );
      }
      throw new Error("Unexpected request");
    });
    vi.stubGlobal("fetch", fetchMock);
    const result = await store.updateProject(
      "project",
      { linkedReceipts: receipts },
      {
        ...ctx,
        expectedUpdatedAt: "2026-11-20T00:00:00Z",
      },
    );
    expect(result).toMatchObject({
      ok: false,
      error: { code: "invalid_input", fieldErrors: { linkedReceipts: /Other project/ } },
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toMatchObject({
      p_project_id: "project",
      p_term_id: "term",
      p_patch: { details: { linkedReceipts: receipts } },
    });
  });
});
