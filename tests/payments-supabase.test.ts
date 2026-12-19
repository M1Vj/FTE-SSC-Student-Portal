import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const settings = vi.hoisted(() => ({ configured: true, service: true }));
vi.mock("../src/lib/supabase/env", () => ({
  getSupabaseEnv: () =>
    settings.configured ? { url: "https://synthetic.invalid", anonKey: "TEST-ANON" } : null,
  hasAnySupabaseConfiguration: () => settings.configured,
}));
vi.mock("../src/lib/supabase/service-role", () => ({
  readServiceRoleKey: () => (settings.service ? "TEST-SERVICE" : null),
}));
import {
  listPayables,
  listSubmissions,
  submissionPage,
  paymentSummaries,
  consumePublicPaymentRate,
  paymentBackend,
  paymentRemote,
  savePayable,
  submitPayment,
  saveProof,
  readProof,
  removeProof,
  proofInventory,
  staleHolds,
  releaseStaleHolds,
} from "../src/server/payments/store";
import { paymentFixtures } from "../src/domain/payments-fixture";

const mockFetch = vi.fn();
beforeEach(() => {
  settings.configured = true;
  settings.service = true;
  vi.stubEnv("NODE_ENV", "production");
  vi.stubGlobal("fetch", mockFetch);
  mockFetch.mockReset();
});
describe("Supabase payment adapter contracts (mocked, no database effects)", () => {
  it.each([400, 409])("Scenario: officer RPC conflict %s asks for a reload", async (status) => {
    mockFetch.mockResolvedValueOnce(Response.json({ message: "private SQL" }, { status }));
    await expect(
      paymentRemote("rpc/council_payment_update", { method: "POST" }),
    ).rejects.toMatchObject({
      status: 409,
      message:
        "This record changed or the collection is closed. Reload the page before trying again.",
    });
  });
  it("Scenario: a duplicate transaction reference uses the payer guidance without exposing SQL details", async () => {
    mockFetch.mockResolvedValueOnce(
      Response.json(
        {
          code: "23505",
          message:
            'duplicate key value violates unique constraint "council_payment_transaction_in_use"',
          details: "Synthetic private upstream detail",
        },
        { status: 409 },
      ),
    );
    await expect(
      paymentRemote("rpc/council_payment_submit", { method: "POST" }),
    ).rejects.toMatchObject({
      status: 409,
      message:
        "This transaction reference is already recorded. Do not send another payment. Contact the council with the reference and proof so an officer can check the record.",
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
  it("uses private exact-path storage contracts and preserves ambiguous upload outcomes", async () => {
    const bytes = new Uint8Array([137, 80, 78, 71]);
    mockFetch.mockResolvedValueOnce(Response.json({}));
    const path = await saveProof(bytes, "image/png", "png");
    expect(mockFetch.mock.calls[0][0]).toBe(
      `https://synthetic.invalid/storage/v1/object/council-payment-proofs/${path}`,
    );
    expect(mockFetch.mock.calls[0][1]).toMatchObject({
      method: "POST",
      cache: "no-store",
      body: bytes,
      headers: {
        Authorization: "Bearer TEST-SERVICE",
        "Content-Type": "image/png",
        "x-upsert": "false",
      },
    });
    mockFetch.mockResolvedValueOnce(
      new Response(bytes, { headers: { "Content-Type": "image/png" } }),
    );
    expect(await readProof(path)).toEqual({ bytes, type: "image/png" });
    expect(mockFetch.mock.calls[1][1]).toMatchObject({ method: "GET", cache: "no-store" });
    mockFetch.mockResolvedValueOnce(Response.json({}));
    await removeProof(path);
    expect(mockFetch.mock.calls[2][1]).toMatchObject({
      method: "DELETE",
      body: JSON.stringify({ prefixes: [path] }),
    });
    mockFetch.mockRejectedValueOnce(new Error("uncertain upload"));
    await expect(saveProof(bytes, "image/png", "png")).rejects.toThrow("uncertain upload");
    expect(mockFetch).toHaveBeenCalledTimes(4);
  });
  it("fails storage operations safely and does not fetch invalid proof paths", async () => {
    const path = `${crypto.randomUUID()}/${crypto.randomUUID()}.png`;
    expect(await readProof("../private")).toBeNull();
    expect(mockFetch).not.toHaveBeenCalled();
    for (const call of [
      () => saveProof(new Uint8Array([1]), "image/png", "png"),
      () => readProof(path),
      () => removeProof(path),
    ]) {
      mockFetch.mockResolvedValueOnce(Response.json({ message: "private" }, { status: 503 }));
      await expect(call()).rejects.toMatchObject({ status: 503 });
    }
  });
  it("uses bounded officer-only stale release and metadata inventory RPCs", async () => {
    const p = paymentFixtures()[0];
    mockFetch.mockResolvedValueOnce(Response.json([]));
    await staleHolds(p.id, 3);
    expect(JSON.parse(mockFetch.mock.calls[0][1].body)).toEqual({ p_payable: p.id, p_days: 3 });
    const selected = [{ id: crypto.randomUUID(), version: 1 }];
    mockFetch.mockResolvedValueOnce(Response.json({ released: 1 }));
    expect(
      await releaseStaleHolds(p.id, 3, selected, "No receipt after contact", "officer"),
    ).toEqual({ released: 1 });
    expect(JSON.parse(mockFetch.mock.calls[1][1].body)).toMatchObject({
      p_selected: selected,
      p_days: 3,
      p_actor: "officer",
    });
    mockFetch.mockResolvedValueOnce(
      Response.json({ complete: false, scanned: 10000, unreferenced: [] }),
    );
    expect(await proofInventory()).toMatchObject({ complete: false });
    expect(mockFetch.mock.calls[2][0]).toContain("rpc/council_payment_proof_inventory");
  });
  it("calls the shared rate RPC with a nonidentifying client digest and fails closed", async () => {
    mockFetch.mockResolvedValueOnce(Response.json(false));
    expect(await consumePublicPaymentRate("submit", "192.0.2.1")).toBe(false);
    const body = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(body.p_client).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.stringify(body)).not.toContain("192.0.2.1");
    mockFetch.mockResolvedValueOnce(Response.json({}, { status: 503 }));
    await expect(consumePublicPaymentRate("submit", "192.0.2.1")).rejects.toMatchObject({
      status: 503,
    });
  });
  it("loads grouped totals without downloading submission snapshots", async () => {
    mockFetch.mockResolvedValueOnce(Response.json([{ payableId: "test", verifiedCents: 90000 }]));
    expect(await paymentSummaries()).toEqual([{ payableId: "test", verifiedCents: 90000 }]);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch.mock.calls[0][0]).toContain("rpc/council_payment_summaries");
  });
  it("requests one bounded server-filtered page", async () => {
    mockFetch.mockResolvedValueOnce(Response.json({ submissions: [], total: 10000 }));
    expect(
      await submissionPage(paymentFixtures()[0].id, {
        query: "O'Brien%",
        status: "pending",
        fulfilment: "ready",
        page: 3,
      }),
    ).toEqual({ submissions: [], total: 10000 });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(JSON.parse(mockFetch.mock.calls[0][1].body)).toMatchObject({
      p_query: "O'Brien%",
      p_status: "pending",
      p_fulfilment: "ready",
      p_offset: 100,
      p_limit: 50,
    });
  });
  it("fails closed on partial configuration instead of using fixtures", () => {
    settings.service = false;
    expect(() => paymentBackend()).toThrow("unavailable");
    vi.stubEnv("NODE_ENV", "development");
    expect(() => paymentBackend()).toThrow("unavailable");
  });
  it("reads only through the server service client and masks upstream errors", async () => {
    mockFetch.mockResolvedValueOnce(Response.json([{ config: paymentFixtures()[0] }]));
    expect((await listPayables())[0].title).toBe("Org Shirt");
    expect(mockFetch.mock.calls[0][1]).toMatchObject({
      cache: "no-store",
      headers: { Authorization: "Bearer TEST-SERVICE" },
    });
    mockFetch.mockResolvedValueOnce(Response.json({ message: "private data" }, { status: 500 }));
    await expect(listPayables()).rejects.toThrow("could not be saved");
  });
  it("sends computed cents and snapshot version into atomic submit RPC", async () => {
    const p = paymentFixtures()[0];
    mockFetch
      .mockResolvedValueOnce(Response.json([{ config: p }]))
      .mockImplementationOnce(async (_url, init) => Response.json(JSON.parse(init.body).p_data));
    const s = await submitPayment(
      p.id,
      {
        identity: {
          studentId: "TEST-2026",
          name: "Synthetic",
          program: "BSIT",
          year: "3",
          section: "A",
        },
        extras: {},
        lines: [{ variantId: "L-Polo", quantity: 2, unitCents: 1 }],
        methodId: "gcash",
        transactionReference: "TEST-REF",
        paidCents: 90000,
        totalCents: 1,
        consent: true,
      },
      "private-proof",
    );
    expect(s.totalCents).toBe(90000);
    expect(s.payableVersion).toBe(p.version);
    expect(mockFetch.mock.calls[1][0]).toContain("/rpc/council_payment_submit");
    expect(JSON.parse(mockFetch.mock.calls[1][1].body).p_actor).toBe("payer");
  });
  it("passes expected payable version for compare-and-swap updates", async () => {
    const p = paymentFixtures()[0];
    mockFetch.mockImplementationOnce(async (_url, init) =>
      Response.json(JSON.parse(init.body).p_config),
    );
    expect((await savePayable(p, "officer")).version).toBe(2);
    expect(JSON.parse(mockFetch.mock.calls[0][1].body)).toMatchObject({
      p_expected_version: 1,
      p_actor: "officer",
    });
  });
  it("retries only the reference unique constraint and preserves the order identity", async () => {
    const p = paymentFixtures()[0];
    const input = {
      identity: {
        studentId: "TEST-2026",
        name: "Synthetic",
        program: "BSIT",
        year: "3",
        section: "A",
      },
      lines: [{ variantId: "L-Polo", quantity: 1 }],
      methodId: "gcash",
      transactionReference: "TEST-REF",
      paidCents: 45000,
      consent: true,
    };
    mockFetch
      .mockResolvedValueOnce(Response.json([{ config: p }]))
      .mockResolvedValueOnce(
        Response.json(
          {
            code: "23505",
            message:
              'duplicate key value violates unique constraint "council_payment_submissions_reference_key"',
          },
          { status: 409 },
        ),
      )
      .mockImplementationOnce(async (_url, init) => Response.json(JSON.parse(init.body).p_data));
    const result = await submitPayment(p.id, input, "proof");
    const first = JSON.parse(mockFetch.mock.calls[1][1].body).p_data;
    expect(result.id).toBe(first.id);
    expect(result.reference).not.toBe(first.reference);
    expect(result.reference).toMatch(/^PAY-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
    expect(mockFetch).toHaveBeenCalledTimes(3);

    mockFetch.mockReset();
    mockFetch.mockResolvedValueOnce(Response.json([{ config: p }])).mockResolvedValueOnce(
      Response.json(
        {
          code: "23505",
          message:
            'duplicate key value violates unique constraint "council_payment_submissions_method_key_transaction_reference_key"',
        },
        { status: 409 },
      ),
    );
    await expect(submitPayment(p.id, input, "proof")).rejects.toMatchObject({ status: 409 });
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });
  it("bounds collision retries and does not retry an uncertain upstream failure", async () => {
    const p = paymentFixtures()[0];
    const input = {
      identity: {
        studentId: "TEST-2026",
        name: "Synthetic",
        program: "BSIT",
        year: "3",
        section: "A",
      },
      lines: [{ variantId: "L-Polo", quantity: 1 }],
      methodId: "gcash",
      transactionReference: "TEST-REF",
      paidCents: 45000,
      consent: true,
    };
    mockFetch.mockResolvedValueOnce(Response.json([{ config: p }])).mockImplementation(async () =>
      Response.json(
        {
          code: "23505",
          message:
            'duplicate key value violates unique constraint "council_payment_submissions_reference_key"',
        },
        { status: 409 },
      ),
    );
    await expect(submitPayment(p.id, input, "proof")).rejects.toThrow("allocate");
    expect(mockFetch).toHaveBeenCalledTimes(6);
    mockFetch.mockReset();
    mockFetch
      .mockResolvedValueOnce(Response.json([{ config: p }]))
      .mockResolvedValueOnce(Response.json({}, { status: 503 }));
    await expect(submitPayment(p.id, input, "proof")).rejects.toMatchObject({ status: 503 });
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });
  it("paginates complete submission exports beyond the default row cap", async () => {
    mockFetch
      .mockResolvedValueOnce(
        Response.json(Array.from({ length: 500 }, (_, i) => ({ data: { id: String(i) } }))),
      )
      .mockResolvedValueOnce(Response.json([{ data: { id: "500" } }]));
    expect(await listSubmissions()).toHaveLength(501);
    expect(mockFetch.mock.calls[1][0]).toContain("offset=500");
  });
});
