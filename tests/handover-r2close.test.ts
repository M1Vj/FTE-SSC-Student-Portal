import { readFileSync } from "node:fs";
import { act, createElement, type ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { paymentFixtures } from "@/domain/payments-fixture";
import { submitPayment, updateSubmission } from "@/server/payments/store";
import { collectionReport } from "@/server/payments/upgrade-store";
import { collectionAction } from "@/components/admin/payments/collection-data";
import { Closeout } from "@/components/admin/payments/closeout";
import { GET, POST } from "../app/api/admin/payments/upgrade/route";

const actor = vi.hoisted(() => ({ name: "officer" }));
vi.mock("server-only", () => ({}));
const remote = vi.hoisted(() => ({ enabled: false }));
vi.mock("@/lib/supabase/env", () => ({
  getSupabaseEnv: () => (remote.enabled ? { url: "https://example.invalid" } : null),
  hasAnySupabaseConfiguration: () => remote.enabled,
}));
vi.mock("@/lib/supabase/service-role", () => ({
  readServiceRoleKey: () => (remote.enabled ? "synthetic" : null),
}));
vi.mock("@/server/payments/http", async (original) => ({
  ...(await original<typeof import("@/server/payments/http")>()),
  paymentAdmin: async () => actor.name,
}));
vi.mock("@/server/admin/revalidate", () => ({ revalidateAfterPaymentChange: vi.fn() }));
vi.mock("@/server/payments/email", () => ({}));
vi.mock("@/components/admin/ui", async (original) => ({
  ...(await original<typeof import("@/components/admin/ui")>()),
  useAnnounce: () => vi.fn(),
  Dialog: () => null,
  ScrollTable: () => null,
  ReasonDialog: ({
    open,
    onConfirm,
    summary,
  }: {
    open: boolean;
    onConfirm: (reason: string) => Promise<unknown>;
    summary: ReactNode;
  }) =>
    open
      ? createElement(
          "section",
          null,
          summary,
          createElement(
            "button",
            { id: "confirm", onClick: () => void onConfirm(reason) },
            "Confirm",
          ),
        )
      : null,
}));

const p = paymentFixtures()[0];
const reason = "Reviewed the final totals";
const post = (body: unknown) =>
  POST(
    new Request("https://example.invalid/api/admin/payments/upgrade", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
beforeEach(() => {
  vi.stubEnv("NODE_ENV", "development");
  delete (globalThis as Record<string, unknown>).__ftePaymentsSandbox;
  delete (globalThis as Record<string, unknown>).__ftePaymentsUpgrade;
  vi.stubGlobal("fetch", (_url: string, init: RequestInit) => post(JSON.parse(String(init.body))));
});
afterEach(() => {
  remote.enabled = false;
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("Given a refund after refresh, when closing at the same records version, then require review before any write", async () => {
  const submitted = await submitPayment(
    p.id,
    {
      payableVersion: p.version,
      identity: { studentId: "S-1", name: "Synthetic", program: "BSIT", year: "3", section: "A" },
      lines: [{ variantId: "L-Polo", quantity: 1 }],
      methodId: "gcash",
      paidCents: 45000,
      transactionReference: "SYNTHETIC-CLOSE",
      consent: true,
    },
    "proof",
  );
  const verified = await updateSubmission(
    submitted.id,
    { version: 1, action: "verified", historyChecked: true },
    "officer",
  );
  const reviewed = await collectionReport(p.id);
  expect(reviewed.verifiedCents).toBe(45000);
  await updateSubmission(
    submitted.id,
    { version: verified.version, action: "refunded", reason: "Returned to payer" },
    "officer",
  );
  const current = await collectionReport(p.id);
  expect(current).toMatchObject({ version: reviewed.version, verifiedCents: 0 });
  const close = (report: typeof reviewed) =>
    collectionAction(p.id, report.version, "close", {
      reason,
      expectedPayableVersion: report.payable.version,
      expectedVerifiedCents: report.verifiedCents,
      expectedRemittedCents: report.remittedCents,
    });
  await expect(close(reviewed)).rejects.toThrow(/changed/i);
  expect(await collectionReport(p.id)).toEqual(current);
  const result = await close(current);
  expect(result.records.audit.at(-1)).toMatchObject({
    action: "close",
    reason,
    verifiedCents: 0,
    remittedCents: 0,
    varianceCents: 0,
  });
});

it("Given an old or incomplete client, then never infer what the officer reviewed", async () => {
  const before = await collectionReport(p.id);
  for (const action of ["close", "close_checked"]) {
    const response = await post({ action, version: before.version, payableId: p.id, reason });
    expect(response.status).toBe(400);
  }
  expect(await collectionReport(p.id)).toEqual(before);
});

const checked = {
  action: "close_checked",
  payableId: p.id,
  version: 1,
  reason,
  expectedPayableVersion: p.version,
  expectedVerifiedCents: 0,
  expectedRemittedCents: 0,
};

const jsdom = process.env.FTE_JSDOM_MODULE;
it.skipIf(!jsdom)(
  "Given a commit conflict, then show fresh totals and wait for explicit confirmation",
  async () => {
    const { JSDOM } = await import(/* @vite-ignore */ jsdom!);
    const win = new JSDOM("<!doctype html><body></body>").window;
    vi.stubGlobal("window", win);
    vi.stubGlobal("document", win.document);
    vi.stubGlobal("HTMLElement", win.HTMLElement);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const { createRoot } = await import("react-dom/client");
    const host = document.body.appendChild(document.createElement("div"));
    const root = createRoot(host);
    try {
      const empty = await collectionReport(p.id);
      const review = { ...empty, verifiedCents: 45000, varianceCents: 45000 };
      const onClosed = vi.fn();
      const fetcher = vi
        .fn()
        .mockResolvedValueOnce(Response.json(review))
        .mockResolvedValueOnce(Response.json(review))
        .mockResolvedValueOnce(Response.json({ error: "Collection changed" }, { status: 409 }))
        .mockResolvedValueOnce(Response.json(empty));
      vi.stubGlobal("fetch", fetcher);
      await act(async () =>
        root.render(
          createElement(Closeout, {
            payableId: p.id,
            title: p.title,
            closedOut: false,
            onClosed,
          }),
        ),
      );
      await act(async () =>
        Array.from(host.querySelectorAll("button"))
          .find((el) => el.textContent?.includes("Close out collection"))!
          .click(),
      );
      expect(host.textContent).toContain("450.00");
      await act(async () => host.querySelector<HTMLButtonElement>("#confirm")!.click());
      expect(fetcher.mock.calls.map(([, init]) => init.method ?? "GET")).toEqual([
        "GET",
        "GET",
        "POST",
        "GET",
      ]);
      expect(JSON.parse(fetcher.mock.calls[2][1].body)).toEqual({
        ...checked,
        expectedVerifiedCents: 45000,
      });
      expect(host.textContent).not.toContain("450.00");
      expect(host.querySelector("#confirm")).not.toBeNull();
      expect(onClosed).not.toHaveBeenCalled();
    } finally {
      await act(async () => root.unmount());
      win.close();
    }
  },
);

it("Given invalid or stale snapshot fields, then reject without a close audit", async () => {
  const before = await collectionReport(p.id);
  for (const patch of [
    { expectedPayableVersion: 0 },
    { expectedVerifiedCents: "0" },
    { expectedRemittedCents: null },
    { expectedVerifiedCents: -1 },
    { expectedRemittedCents: 1.5 },
    { expectedVerifiedCents: Number.MAX_SAFE_INTEGER + 1 },
  ])
    expect((await post({ ...checked, ...patch })).status).toBe(400);
  expect((await post({ ...checked, expectedRemittedCents: 1 })).status).toBe(409);
  expect((await post({ ...checked, expectedPayableVersion: p.version + 1 })).status).toBe(409);
  expect(await collectionReport(p.id)).toEqual(before);
});

it("Given a missing checked RPC, then send the reviewed totals once with no unchecked fallback", async () => {
  remote.enabled = true;
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(Response.json([{ pendingCount: 0 }]))
    .mockResolvedValueOnce(Response.json({}, { status: 404 }));
  vi.stubGlobal("fetch", fetcher);
  const result = await post({
    ...checked,
    expectedVerifiedCents: 45000,
    expectedRemittedCents: 41000,
  });
  expect(result.status).toBe(503);
  expect(fetcher.mock.calls.map(([url]) => new URL(url).pathname)).toEqual([
    "/rest/v1/rpc/council_payment_summaries",
    "/rest/v1/rpc/council_payment_close_checked",
  ]);
  expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({
    p_id: p.id,
    p_version: 1,
    p_reason: reason,
    p_actor: "officer",
    p_expected_payable_version: p.version,
    p_expected_verified_cents: 45000,
    p_expected_remitted_cents: 41000,
  });
});

it("Given a closed response with a different audit total, then never claim confirmation", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValueOnce(
      Response.json({
        payable: { id: p.id, status: "closed", closedOutAt: "2026-01-01", version: p.version + 1 },
        records: {
          version: 2,
          audit: [
            { action: "close", reason, verifiedCents: 1, remittedCents: 0, varianceCents: 1 },
          ],
        },
      }),
    ),
  );
  await expect(collectionAction(p.id, 1, "close", checked)).rejects.toThrow(/confirmed/i);
});

const pglite = process.env.CLEARANCE_PGLITE_MODULE;
it.skipIf(!pglite)(
  "Given a locked SQL close, then stale reviews roll back both audits and a matching review commits once",
  async () => {
    const { PGlite } = await import(/* @vite-ignore */ pglite!);
    const db = new PGlite();
    try {
      await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create schema storage;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create function public.reject_admin_audit_log_mutation() returns trigger language plpgsql
        as $$ begin raise exception 'append only'; end; $$;
    `);
      for (const file of [
        "20261024000101_council_payments.sql",
        "20261024000104_council_payments_upgrade.sql",
        "20261025000112_council_payments_reconcile.sql",
        "20261025000113_council_payments_correction_reason.sql",
        "20261224010000_payment_close_checked.sql",
      ]) {
        await db.exec(
          readFileSync(new URL(`../supabase/migrations/${file}`, import.meta.url), "utf8"),
        );
      }
      const signature =
        "public.council_payment_close_checked(uuid,integer,text,text,integer,bigint,bigint)";
      const acl = await db.query(
        `select has_function_privilege('anon',$1,'execute') as anon,
      has_function_privilege('authenticated',$1,'execute') as authenticated,
      has_function_privilege('service_role',$1,'execute') as service`,
        [signature],
      );
      expect(acl.rows).toEqual([{ anon: false, authenticated: false, service: true }]);
      await db.exec(`
      set role service_role;
      insert into public.council_payables(id,slug,version,config)
        values ('${p.id}','synthetic',1,'{"version":1,"status":"open"}');
      insert into public.council_payment_submissions(id,payable_id,reference,student_id,method_key,
        transaction_reference,quantity,total_cents,payment_status,version,data)
        values (gen_random_uuid(),'${p.id}','PAY-1','S-1','gcash','TX-1',1,45000,'verified',1,'{}');
      select public.council_payment_collection_change('${p.id}',1,'remittance',
        '{"id":"r","from":"A","to":"B","at":"2020-01-01T00:00:00Z","amountCents":40000,"notes":""}', 'officer');
      select public.council_payment_collection_change('${p.id}',2,'correct_remittance',
        '{"id":"c","correctsId":"r","kind":"correction","reason":"Synthetic recount","notes":"","amountCents":41000}', 'officer');
      update public.council_payment_submissions set payment_status='refunded', version=2;
    `);
      const state = async () =>
        (
          await db.query(`select config, version, data,
      (select count(*)::int from public.council_payment_audit) as audits
      from public.council_payables cross join public.council_payment_collection_records`)
        ).rows;
      const close = (version: number, verified: number | null, remitted: number, records = 3) =>
        db.query(
          "select public.council_payment_close_checked($1,$2,$3,'officer',$4,$5,$6) as result",
          [p.id, records, reason, version, verified, remitted],
        );
      const before = await state();
      await expect(close(1, 45000, 41000)).rejects.toThrow("stale collection review");
      await expect(close(1, 0, 40000)).rejects.toThrow("stale collection review");
      await expect(close(2, 0, 41000)).rejects.toThrow("stale collection review");
      await expect(close(1, null, 41000)).rejects.toThrow("invalid collection review");
      await expect(close(1, 0, 41000, 2)).rejects.toThrow("stale collection records");
      expect(await state()).toEqual(before);
      await db.exec("update public.council_payment_submissions set payment_status='pending'");
      await expect(close(1, 0, 41000)).rejects.toThrow("pending submissions");
      expect(await state()).toEqual(before);
      await db.exec("update public.council_payment_submissions set payment_status='refunded'");
      const result = (await close(1, 0, 41000)).rows[0].result;
      expect(result.records.audit.at(-1)).toMatchObject({
        action: "close",
        reason,
        verifiedCents: 0,
        remittedCents: 41000,
        varianceCents: -41000,
      });
      await expect(close(1, 0, 41000)).rejects.toThrow("closed");
      expect(await state()).toMatchObject([
        { version: 2, audits: 3, data: { version: 4 }, config: { status: "closed" } },
      ]);
    } finally {
      await db.close();
    }
  },
  15000,
);

it("durable remittance recovery binds new writes to the authenticated actor and rejects duplicate IDs even at a later version", async () => {
  const read = async () =>
    (
      await GET(new Request("https://example.invalid/api/admin/payments/upgrade?payableId=" + p.id))
    ).json();
  const before = await read();
  const remittanceScope = before.remittanceScope;
  expect(remittanceScope).toMatch(/^[a-f0-9]{64}$/);
  actor.name = "second";
  expect((await read()).remittanceScope).not.toBe(remittanceScope);
  actor.name = "officer";
  const attempt = {
    action: "remittance_checked",
    remittanceScope,
    remittanceKey: crypto.randomUUID(),
    version: before.version,
    payableId: p.id,
    remittance: {
      from: "A",
      to: "B",
      amountCents: 1200,
      notes: "",
      at: "2025-01-01T01:00:00+08:00",
    },
  };
  for (const bad of [
    { remittanceScope: "b".repeat(64) },
    { remittanceKey: "bad" },
    { remittanceKey: null },
  ])
    expect((await post({ ...attempt, ...bad })).ok).toBe(false);
  const replies = await Promise.all([post(attempt), post(attempt)]);
  expect(replies.filter((r) => r.ok)).toHaveLength(1);
  const after = await read();
  expect(after.remittances).toHaveLength(1);
  expect(after.remittances[0].id).toBe(attempt.remittanceKey);
  expect((await post({ ...attempt, version: after.version })).ok).toBe(false);
  expect(
    (
      await post({
        ...attempt,
        version: after.version,
        remittance: { ...attempt.remittance, notes: "changed" },
      })
    ).ok,
  ).toBe(false);
  expect((await read()).remittances).toEqual(after.remittances);
});
