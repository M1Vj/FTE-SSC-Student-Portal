import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("../src/lib/supabase/env", () => ({
  getSupabaseEnv: () => null,
  hasAnySupabaseConfiguration: () => false,
}));
vi.mock("../src/lib/supabase/service-role", () => ({ readServiceRoleKey: () => null }));
const mailer = vi.hoisted(() => ({ createTransport: vi.fn() }));
vi.mock("nodemailer", () => ({ default: mailer }));
import { paymentFixtures } from "../src/domain/payments-fixture";
import {
  getPayable,
  savePayable,
  submitPayment,
  updateSubmission,
  releaseStaleHolds,
} from "../src/server/payments/store";
import {
  changeCollection,
  collectionReport,
  upgradeSandbox,
  readSmtp,
  readDelivery,
  claimDelivery,
  finishDelivery,
} from "../src/server/payments/upgrade-store";
import {
  decryptSmtpPassword,
  deliverReceipt,
  encryptSmtpPassword,
  publicSmtpSettings,
  saveSmtpSettings,
  sendPaymentMail,
} from "../src/server/payments/email";
const id = paymentFixtures()[0].id;
const details = (studentId = "S-123") => ({
  identity: {
    studentId,
    name: "Synthetic Payer",
    email: "payer@example.invalid",
    program: "BSIT",
    year: "3",
    section: "A",
  },
  lines: [{ variantId: "L-Polo", quantity: 1 }],
  methodId: "gcash",
  transactionReference: studentId,
  paidCents: 45000,
  consent: true,
});
beforeEach(() => {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("SETTINGS_ENCRYPTION_KEY", "11".repeat(32));
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost:3002");
  delete (globalThis as Record<string, unknown>).__ftePaymentsSandbox;
  vi.clearAllMocks();
});
describe("PAY UP1 store acceptance", () => {
  it("shares SMTP settings and fake messages across separate route module instances", async () => {
    const first = upgradeSandbox();
    first.messages.push({ to: "route@example.invalid", subject: "Synthetic", text: "Route A" });
    first.failMail = true;
    vi.resetModules();
    const otherRoute = await import("../src/server/payments/upgrade-store");
    expect(otherRoute.upgradeSandbox().messages).toEqual(first.messages);
    expect(otherRoute.upgradeSandbox().failMail).toBe(true);
  });
  it("Scenario: close-out refuses submissions, edits, stale releases and permits reasoned corrections", async () => {
    const pending = await submitPayment(id, details(), "proof");
    await expect(
      changeCollection(id, "close", { version: 1, reason: "Collection finished" }, "officer"),
    ).rejects.toThrow("Verify or reject the 1 pending submission before closing out.");
    const s = await updateSubmission(
      pending.id,
      { version: 1, action: "verified", historyChecked: true },
      "officer",
    );
    const r = await changeCollection(
      id,
      "remittance",
      {
        version: 1,
        remittance: {
          from: "Treasurer",
          to: "Council",
          amountCents: 45000,
          at: "2026-10-01T00:00:00Z",
          notes: "Counted cash",
        },
      },
      "officer",
    );
    await changeCollection(
      id,
      "close",
      { version: r.records.version, reason: "Collection finished" },
      "officer",
    );
    await expect(submitPayment(id, details("S-456"), "proof")).rejects.toThrow("not open");
    await expect(savePayable(await getPayable(id), "officer")).rejects.toThrow("closed");
    await expect(
      updateSubmission(s.id, { version: 2, action: "refunded", reason: "Returned" }, "officer"),
    ).rejects.toThrow("closed");
    await expect(
      releaseStaleHolds(id, 3, [{ id: s.id, version: 2 }], "Stale hold", "officer"),
    ).rejects.toThrow("closed");
    const next = await updateSubmission(
      s.id,
      {
        version: 2,
        action: "refunded",
        reason: "Returned",
        correctionReason: "Refund approved after close-out",
      },
      "officer",
    );
    expect(next.audit.at(-1)).toMatchObject({
      action: "correction",
      actor: "officer",
      reason: "Refund approved after close-out",
    });
    expect((await collectionReport(id)).payable.closedOutAt).toBeTruthy();
  });
  it("roster changes use optimistic concurrency and do not reopen a closed collection", async () => {
    const value = { version: 1, roster: "studentId,name,program,year,section\nS-001,Test,X,1,A" };
    await changeCollection(id, "roster", value, "officer");
    await expect(changeCollection(id, "roster", value, "officer")).rejects.toThrow("changed");
    expect((await collectionReport(id)).report.notPaid[0].studentId).toBe("S-001");
  });
  it("Scenario: encrypted SMTP storage and write-only replacement never expose a password", async () => {
    const password = "synthetic-pass-only";
    const input = {
      version: 0,
      host: "smtp.example.invalid",
      port: 465,
      security: "tls",
      username: "synthetic",
      password,
      fromName: "Council",
      fromAddress: "council@example.invalid",
      replyTo: "",
    };
    const result = await saveSmtpSettings(input, "settings-officer");
    expect(JSON.stringify(result)).not.toContain(password);
    const saved = (await readSmtp())!;
    expect(saved.passwordCiphertext).not.toContain(password);
    expect(decryptSmtpPassword(saved.passwordCiphertext)).toBe(password);
    await saveSmtpSettings(
      { ...input, version: 1, password: undefined, fromName: "Updated" },
      "officer",
    );
    expect((await readSmtp())!.passwordCiphertext).toBe(saved.passwordCiphertext);
    expect((await publicSmtpSettings()).passwordSaved).toBe(true);
    expect(encryptSmtpPassword(password)).not.toBe(saved.passwordCiphertext);
    vi.stubEnv("SETTINGS_ENCRYPTION_KEY", "22".repeat(32));
    expect(() => decryptSmtpPassword(saved.passwordCiphertext)).toThrow("could not be decrypted");
    vi.stubEnv("SETTINGS_ENCRYPTION_KEY", "");
    expect(() => encryptSmtpPassword(password)).toThrow("encryption");
  });
  it("Scenario: required email sends once; failure preserves verified state and retries", async () => {
    const p = paymentFixtures()[0];
    await savePayable(
      { ...p, identityFields: [...p.identityFields, { key: "email", required: true }] },
      "officer",
    );
    const s = await submitPayment(id, details(), "proof");
    await updateSubmission(
      s.id,
      { version: 1, action: "verified", historyChecked: true },
      "officer",
    );
    upgradeSandbox().failMail = true;
    await deliverReceipt(s.id);
    expect((await readDelivery(s.id))?.status).toBe("failed");
    expect((await collectionReport(id)).report.groups[0].paid).toBe(1);
    upgradeSandbox().failMail = false;
    await Promise.all([deliverReceipt(s.id, true), deliverReceipt(s.id, true)]);
    expect(upgradeSandbox().messages).toHaveLength(1);
    expect(upgradeSandbox().messages[0].text).toContain(`/pay/receipt/${s.reference}`);
    expect(upgradeSandbox().messages[0].text).not.toContain("proof");
    expect((await readDelivery(s.id))?.status).toBe("sent");
    await deliverReceipt(s.id);
    expect(upgradeSandbox().messages).toHaveLength(1);
    expect(mailer.createTransport).not.toHaveBeenCalled();
    const saved = (await getPayable(id))!;
    await savePayable(
      { ...saved, identityFields: saved.identityFields.filter((field) => field.key !== "email") },
      "officer",
    );
    const no = await submitPayment(id, details("S-NO"), "proof");
    await updateSubmission(
      no.id,
      { version: 1, action: "verified", historyChecked: true },
      "officer",
    );
    await expect(deliverReceipt(no.id)).rejects.toThrow("eligible for receipt delivery");
  });
  it("late delivery results cannot overwrite a newer retry and sandbox never creates a transport", async () => {
    const a = await claimDelivery(id, false);
    expect(a).not.toBeNull();
    upgradeSandbox().deliveries.set(id, { ...a!, at: "2020-01-01T00:00:00Z" });
    const b = await claimDelivery(id, true);
    await finishDelivery(id, { ...a!, status: "failed" });
    expect((await readDelivery(id))?.attempt).toBe(b!.attempt);
    await sendPaymentMail({ to: "test@example.invalid", subject: "Test", text: "Synthetic" });
    expect(mailer.createTransport).not.toHaveBeenCalled();
  });
});
