import { beforeEach, afterEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("../src/lib/supabase/env", () => ({
  getSupabaseEnv: () => null,
  hasAnySupabaseConfiguration: () => false,
}));
vi.mock("../src/lib/supabase/service-role", () => ({ readServiceRoleKey: () => null }));
const terms = vi.hoisted(() => vi.fn());
vi.mock("../src/server/payments/clearance-terms", () => ({ listPayableClearanceTerms: terms }));
import { parsePayable } from "../src/domain/payments";
import { newPayable, paymentFixtures } from "../src/domain/payments-fixture";
import { getPayable, listPayables, savePayable } from "../src/server/payments/store";

const draft = () => ({ ...newPayable(), title: "Synthetic dues", slug: "synthetic-dues" });
beforeEach(() => {
  vi.stubEnv("NODE_ENV", "development");
  delete (globalThis as Record<string, unknown>).__ftePaymentsSandbox;
  terms.mockReset().mockResolvedValue([{ id: "term-a", label: "Synthetic term" }]);
});
afterEach(() => vi.unstubAllEnvs());

it("leaves legacy payables unmapped without looking up or guessing a term", async () => {
  expect(parsePayable(draft())).not.toHaveProperty("termId");
  const saved = await savePayable(draft(), "synthetic-officer");
  expect(saved).not.toHaveProperty("termId");
  expect(terms).not.toHaveBeenCalled();
});
it.each(["", " term-a", "term-a ", "a\n", "a\u200b", 1, true, {}, []])(
  "rejects malformed exact mapping %j",
  (termId) => expect(() => parsePayable({ ...draft(), termId })).toThrow(),
);
it("normalizes only an explicit string term to the fixed council and rejects foreign/partial metadata", () => {
  expect(parsePayable({ ...draft(), termId: "term-a" })).toMatchObject({
    termId: "term-a",
    councilId: "fte-ssc",
  });
  expect(parsePayable({ ...draft(), termId: null })).toMatchObject({
    termId: null,
    councilId: null,
  });
  expect(() => parsePayable({ ...draft(), termId: "term-a", councilId: "other" })).toThrow();
  expect(() => parsePayable({ ...draft(), councilId: "fte-ssc" })).toThrow();
});
it("requires explicit confirmation and an existing exact FTE term for a new association", async () => {
  await expect(savePayable({ ...draft(), termId: "term-a" }, "synthetic-officer")).rejects.toThrow(
    "confirm",
  );
  await expect(
    savePayable(
      { ...draft(), termId: "missing", clearanceTermMappingConfirmed: true },
      "synthetic-officer",
    ),
  ).rejects.toThrow("existing");
  const saved = await savePayable(
    { ...draft(), termId: "term-a", clearanceTermMappingConfirmed: true },
    "synthetic-officer",
  );
  expect(saved).toMatchObject({ termId: "term-a", councilId: "fte-ssc", version: 1 });
  expect(saved).not.toHaveProperty("clearanceTermMappingConfirmed");
});
it("preserves an established mapping for a legacy edit and requires confirmation to clear it", async () => {
  const saved = await savePayable(
    { ...draft(), termId: "term-a", clearanceTermMappingConfirmed: true },
    "synthetic-officer",
  );
  const { termId: _term, councilId: _council, ...legacy } = saved;
  void _term;
  void _council;
  const edited = await savePayable(
    { ...legacy, title: "Ordinary title edit" },
    "synthetic-officer",
  );
  expect(edited).toMatchObject({ termId: "term-a", councilId: "fte-ssc", version: 2 });
  await expect(
    savePayable({ ...edited, termId: null, councilId: null }, "synthetic-officer"),
  ).rejects.toThrow("confirm");
  expect(
    await savePayable(
      { ...edited, termId: null, councilId: null, clearanceTermMappingConfirmed: true },
      "synthetic-officer",
    ),
  ).toMatchObject({ termId: null, councilId: null });
});
it("does not silently normalize a same-term partial legacy mapping", async () => {
  const rows = await listPayables();
  const original = rows[0];
  const state = (
    globalThis as unknown as { __ftePaymentsSandbox: { payables: Record<string, unknown>[] } }
  ).__ftePaymentsSandbox;
  const stored = state.payables.find((item) => item.id === original.id)!;
  stored.termId = "term-a";
  delete stored.councilId;
  await expect(savePayable({ ...original, termId: "term-a" }, "synthetic-officer")).rejects.toThrow(
    "confirm",
  );
  expect((await getPayable(original.id))?.councilId).toBeUndefined();
});
it("rechecks slug uniqueness after asynchronous term validation", async () => {
  let unblock!: (value: { id: string; label: string }[]) => void;
  const paused = new Promise<{ id: string; label: string }[]>((resolve) => {
    unblock = resolve;
  });
  terms.mockReturnValue(paused);
  const attempts = [1, 2].map(() =>
    savePayable(
      { ...draft(), termId: "term-a", clearanceTermMappingConfirmed: true },
      "synthetic-officer",
    ),
  );
  unblock([{ id: "term-a", label: "Term" }]);
  const results = await Promise.allSettled(attempts);
  expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
  expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
  expect(
    (await listPayables()).filter((payable) => payable.slug === "synthetic-dues"),
  ).toHaveLength(1);
});
it("rechecks the original version when another edit wins during term lookup", async () => {
  let unblock!: (value: { id: string; label: string }[]) => void;
  terms.mockReturnValue(
    new Promise((resolve) => {
      unblock = resolve;
    }),
  );
  const original = paymentFixtures()[0];
  const pending = savePayable(
    { ...original, termId: "term-a", clearanceTermMappingConfirmed: true },
    "synthetic-officer",
  );
  await savePayable({ ...original, title: "Concurrent edit" }, "synthetic-officer");
  unblock([{ id: "term-a", label: "Term" }]);
  await expect(pending).rejects.toThrow("changed");
  expect(await getPayable(original.id)).toMatchObject({ title: "Concurrent edit", version: 2 });
  expect(await getPayable(original.id)).not.toHaveProperty("termId");
});

it("preserves partial council-only legacy metadata without silently authorizing a term", async () => {
  const original = (await listPayables())[0];
  const state = (
    globalThis as unknown as { __ftePaymentsSandbox: { payables: Record<string, unknown>[] } }
  ).__ftePaymentsSandbox;
  const stored = state.payables.find((item) => item.id === original.id)!;
  stored.councilId = "other";
  const saved = await savePayable({ ...original, title: "Ordinary edit" }, "synthetic-officer");
  expect(saved).toMatchObject({ councilId: "other" });
  expect(saved).not.toHaveProperty("termId");
  expect(terms).not.toHaveBeenCalled();
});
it("term lookup failure cannot partially save the payable", async () => {
  terms.mockRejectedValue(new Error("Term service unavailable"));
  const original = (await listPayables())[0];
  await expect(
    savePayable(
      { ...original, termId: "term-a", clearanceTermMappingConfirmed: true },
      "synthetic-officer",
    ),
  ).rejects.toThrow("unavailable");
  expect(await getPayable(original.id)).toEqual(original);
});
