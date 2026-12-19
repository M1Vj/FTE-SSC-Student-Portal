import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("../src/lib/supabase/env", () => ({
  getSupabaseEnv: () => null,
  hasAnySupabaseConfiguration: () => false,
}));
vi.mock("../src/lib/supabase/service-role", () => ({ readServiceRoleKey: () => null }));
const mailer = vi.hoisted(() => ({ createTransport: vi.fn() }));
vi.mock("nodemailer", () => ({ default: mailer }));
vi.mock("../src/server/payments/upgrade-store", async (original) => {
  const store = await original<typeof import("../src/server/payments/upgrade-store")>();
  return { ...store, finishDelivery: vi.fn(store.finishDelivery) };
});

import { paymentFixtures } from "../src/domain/payments-fixture";
import { deliverReceipt } from "../src/server/payments/email";
import {
  getSubmission,
  savePayable,
  submitPayment,
  updateSubmission,
} from "../src/server/payments/store";
import {
  claimDelivery,
  finishDelivery,
  readDelivery,
  upgradeSandbox,
} from "../src/server/payments/upgrade-store";

const finish = vi.mocked(finishDelivery);
let actualFinish: typeof finishDelivery;
beforeEach(async () => {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost:3002");
  delete (globalThis as Record<string, unknown>).__ftePaymentsSandbox;
  actualFinish = (
    await vi.importActual<typeof import("../src/server/payments/upgrade-store")>(
      "../src/server/payments/upgrade-store",
    )
  ).finishDelivery;
  finish.mockReset().mockImplementation(actualFinish);
  mailer.createTransport.mockClear();
});

async function verified(emailRequired = true) {
  const p = paymentFixtures()[0];
  await savePayable(
    { ...p, identityFields: [...p.identityFields, { key: "email", required: emailRequired }] },
    "officer",
  );
  const s = await submitPayment(
    p.id,
    {
      identity: {
        studentId: "S-85",
        name: "Synthetic Payer",
        email: "payer@example.invalid",
        program: "BSIT",
        year: "3",
        section: "A",
      },
      lines: [{ variantId: "L-Polo", quantity: 1 }],
      methodId: "gcash",
      transactionReference: "TEST-85",
      paidCents: 45000,
      consent: true,
    },
    "synthetic-proof",
  );
  return updateSubmission(
    s.id,
    { version: 1, action: "verified", historyChecked: true },
    "officer",
  );
}

describe("receipt send and bookkeeping boundaries (#85)", () => {
  for (const applied of [false, true])
    it(`Scenario: accepted send is not failed when finalization ${applied ? "applies then loses its response" : "fails before applying"}`, async () => {
      const s = await verified();
      finish.mockImplementationOnce(async (id, data) => {
        if (applied) await actualFinish(id, data);
        throw new Error("synthetic persistence failure; do not expose");
      });
      const error = await deliverReceipt(s.id).catch((error: unknown) => error);
      expect(upgradeSandbox().messages).toHaveLength(1);
      const delivery = await readDelivery(s.id);
      expect(delivery?.status).toBe(applied ? "sent" : "sending");
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toMatch(/accepted.*record.*confirmed/i);
      if (!applied) expect(delivery?.reason).toMatch(/may already.*accepted.*another copy/i);
      expect(finish).toHaveBeenCalledTimes(1);
      expect((await getSubmission(s.id))?.paymentStatus).toBe("verified");
      await deliverReceipt(s.id);
      expect(upgradeSandbox().messages).toHaveLength(1);
      expect(mailer.createTransport).not.toHaveBeenCalled();
    });

  it("Scenario: explicit retry of an unconfirmed attempt is guarded and may send another copy", async () => {
    const s = await verified();
    finish.mockRejectedValueOnce(new Error("synthetic persistence failure"));
    await expect(deliverReceipt(s.id)).rejects.toThrow(/accepted/);
    const old = (await readDelivery(s.id))!;
    await deliverReceipt(s.id, true);
    expect(upgradeSandbox().messages).toHaveLength(1);
    upgradeSandbox().deliveries.set(s.id, { ...old, at: "2020-01-01T00:00:00Z" });
    await deliverReceipt(s.id, true);
    expect(upgradeSandbox().messages).toHaveLength(2);
    const next = (await readDelivery(s.id))!;
    expect(next.status).toBe("sent");
    expect(next.attempt).not.toBe(old.attempt);
    await actualFinish(s.id, { ...old, status: "failed" });
    expect(await readDelivery(s.id)).toEqual(next);
  });

  it("Scenario: a newer attempt is preserved when an older send finalization fails", async () => {
    const s = await verified();
    let newerAttempt = "";
    finish.mockImplementationOnce(async (id, data) => {
      upgradeSandbox().deliveries.set(id, {
        ...data,
        status: "sending",
        at: "2020-01-01T00:00:00Z",
      });
      newerAttempt = (await claimDelivery(id, true))!.attempt;
      throw new Error("synthetic old finalization failure");
    });
    await expect(deliverReceipt(s.id)).rejects.toThrow(/accepted/);
    expect((await readDelivery(s.id))?.attempt).toBe(newerAttempt);
    expect((await readDelivery(s.id))?.status).toBe("sending");
    expect(finish).toHaveBeenCalledTimes(1);
  });

  it("Scenario: genuine send failure records failed with no accepted message", async () => {
    const s = await verified();
    upgradeSandbox().failMail = true;
    await deliverReceipt(s.id);
    expect(upgradeSandbox().messages).toHaveLength(0);
    expect((await readDelivery(s.id))?.status).toBe("failed");
    expect((await getSubmission(s.id))?.paymentStatus).toBe("verified");
  });

  it("Scenario: ordinary success deduplicates and consent/verification guards remain", async () => {
    const s = await verified();
    await deliverReceipt(s.id);
    await deliverReceipt(s.id);
    expect(upgradeSandbox().messages).toHaveLength(1);
    expect((await readDelivery(s.id))?.status).toBe("sent");
    await updateSubmission(
      s.id,
      { version: 2, action: "refunded", reason: "Synthetic refund" },
      "officer",
    );
    await expect(deliverReceipt(s.id, true)).rejects.toThrow(/verified payment/);
    delete (globalThis as Record<string, unknown>).__ftePaymentsSandbox;
    const optionalEmail = await verified(false);
    await expect(deliverReceipt(optionalEmail.id)).rejects.toThrow(/eligible for receipt delivery/);
    expect(mailer.createTransport).not.toHaveBeenCalled();
  });
});
