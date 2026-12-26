import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const auth = vi.hoisted(() => ({
  actor: null as { actor: string } | null,
  officer: null as { email: string; sections: string[] } | null,
}));
const scheduled = vi.hoisted(() => [] as (() => Promise<void>)[]);
vi.mock("next/server", () => ({ after: (fn: () => Promise<void>) => scheduled.push(fn) }));
vi.mock("../src/server/admin/actor", () => ({ getAdminActor: async () => auth.actor }));
vi.mock("../src/server/admin/primary-accounts", () => ({
  resolvePrimaryAccounts: async () => [{ username: "officer", email: "admin@example.invalid" }],
}));
vi.mock("../src/server/admin/admin-accounts", () => ({
  resolveOfficerSession: async () => auth.officer,
  readOfficerSessionCookie: async () => null,
}));
vi.mock("../src/lib/auth/local-auth", () => ({
  trustedClientThrottleKey: () => "direct",
  consumeWriteAttempt: () => true,
  readAdminAccounts: () => [{ username: "officer", email: "admin@example.invalid" }],
  allowedRequestOriginForAccount: (_a: unknown, origin: string) =>
    origin === "http://localhost:3002",
}));
vi.mock("../src/lib/supabase/env", () => ({
  getSupabaseEnv: () => null,
  hasAnySupabaseConfiguration: () => false,
}));
vi.mock("../src/lib/supabase/service-role", () => ({ readServiceRoleKey: () => null }));
const deliverReceiptOverride = vi.hoisted(() => ({
  fn: null as
    | ((
        id: string,
        retry?: boolean,
        expected?: import("../src/server/payments/upgrade-store").ExpectedDeliverySnapshot,
      ) => Promise<
        | import("../src/server/payments/email").UncheckedDeliveryResult
        | import("../src/server/payments/email").CheckedDeliveryResult
      >)
    | null,
}));
vi.mock("../src/server/payments/email", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/server/payments/email")>();
  return {
    ...actual,
    deliverReceipt: (
      id: string,
      retry?: boolean,
      expected?: import("../src/server/payments/upgrade-store").ExpectedDeliverySnapshot,
    ) =>
      deliverReceiptOverride.fn
        ? deliverReceiptOverride.fn(id, retry, expected)
        : (
            actual.deliverReceipt as (
              id: string,
              retry?: boolean,
              expected?: import("../src/server/payments/upgrade-store").ExpectedDeliverySnapshot,
            ) => Promise<
              | import("../src/server/payments/email").UncheckedDeliveryResult
              | import("../src/server/payments/email").CheckedDeliveryResult
            >
          )(id, retry, expected),
  };
});
import { GET as reportGET, POST as reportPOST } from "../app/api/admin/payments/upgrade/route";
import { GET as smtpGET, POST as smtpPOST } from "../app/api/admin/settings/smtp/route";
import { POST as receiptPOST } from "../app/api/pay/receipt/route";
import { POST as paymentPOST } from "../app/api/admin/payments/route";
import { paymentFixtures } from "../src/domain/payments-fixture";
import {
  submitPayment,
  savePayable,
  getSubmission,
  updateSubmission,
} from "../src/server/payments/store";
import {
  upgradeSandbox,
  readSmtp,
  writeSmtp,
  changeCollection,
} from "../src/server/payments/upgrade-store";
const origin = "http://localhost:3002",
  id = paymentFixtures()[0].id;
const request = (path: string, body?: unknown, from = origin) =>
  new Request(origin + path, {
    method: body ? "POST" : "GET",
    headers: { origin: from, host: "localhost:3002", "Content-Type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
beforeEach(() => {
  auth.actor = null;
  auth.officer = null;
  deliverReceiptOverride.fn = null;
  scheduled.length = 0;
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("SETTINGS_ENCRYPTION_KEY", "11".repeat(32));
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", origin);
  delete (globalThis as Record<string, unknown>).__ftePaymentsSandbox;
  delete (globalThis as Record<string, unknown>).__ftePaymentRates;
});
describe("PAY UP1 route acceptance", () => {
  it("Scenario: a successful SMTP test names the authenticated recipient", async () => {
    auth.actor = { actor: "admin@example.invalid" };
    delete (globalThis as Record<string, unknown>).__ftePaymentsUpgrade;
    const result = await smtpPOST(
      request("/api/admin/settings/smtp", {
        action: "test",
        version: 0,
        to: "ignored@example.invalid",
      }),
    );
    expect(result.status).toBe(200);
    expect(await result.json()).toMatchObject({
      status: "sent",
      recipient: "admin@example.invalid",
    });
  });
  it("Scenario: Given a TSV roster, When POST imports it, Then names survive and a malformed replacement persists nothing", async () => {
    auth.actor = { actor: "admin@example.invalid" };
    const header = "studentId\tname\tprogram\tyear\n";
    const imported = await reportPOST(
      request("/api/admin/payments/upgrade", {
        action: "roster",
        payableId: id,
        version: 1,
        roster: header + "S1\tCruz, Ana\tBSIT\t2",
      }),
    );
    expect(imported.status).toBe(200);
    const saved = (await imported.json()).records;
    expect(saved.roster).toEqual([
      { studentId: "S1", name: "Cruz, Ana", program: "BSIT", year: "2" },
    ]);
    const before = structuredClone(upgradeSandbox().collections);
    const rejected = await reportPOST(
      request("/api/admin/payments/upgrade", {
        action: "roster",
        payableId: id,
        version: saved.version,
        roster: header + "S2\tValid Student\tBSIT\t2\nS3\tCruz, Ana\tBSIT",
      }),
    );
    expect(rejected.status).toBe(400);
    expect(await rejected.json()).toEqual({ error: "Row 3: year is missing" });
    expect(upgradeSandbox().collections).toEqual(before);
  });
  it("Scenario: closed-collection refund rejects an empty correction and saves the supplied reason", async () => {
    auth.actor = { actor: "admin@example.invalid" };
    const p = paymentFixtures()[0];
    const submitted = await submitPayment(
      id,
      {
        identity: {
          studentId: "CORRECT-1",
          name: "Synthetic",
          program: "BSIT",
          year: "3",
          section: "A",
        },
        lines: [{ variantId: "L-Polo", quantity: 1 }],
        methodId: "gcash",
        transactionReference: "SYNTHETIC-CORRECTION",
        paidCents: 45000,
        consent: true,
      },
      "synthetic-proof",
    );
    const s = await updateSubmission(
      submitted.id,
      { version: 1, action: "verified", historyChecked: true },
      "officer",
    );
    const transfer = await changeCollection(
      id,
      "remittance",
      {
        version: p.version,
        remittance: {
          from: "Synthetic treasurer",
          to: "Synthetic council",
          amountCents: 45000,
          at: "2026-10-01T08:00:00Z",
          notes: "Synthetic count",
        },
      },
      "officer",
    );
    await changeCollection(
      id,
      "close",
      { version: transfer.records.version, reason: "Collection completed" },
      "officer",
    );
    const change = { version: s.version, action: "refunded", reason: "Returned to payer" };
    expect(
      (await paymentPOST(request("/api/admin/payments", { action: "update", id: s.id, change })))
        .status,
    ).toBe(400);
    expect(await getSubmission(s.id)).toEqual(s);
    const correctionReason = "Treasurer approved refund after close";
    const accepted = await paymentPOST(
      request("/api/admin/payments", {
        action: "update",
        id: s.id,
        change: { ...change, correctionReason },
      }),
    );
    expect(accepted.status).toBe(200);
    const saved = (await accepted.json()).submission;
    expect(saved.paymentStatus).toBe("refunded");
    expect(saved.audit.at(-1)).toMatchObject({ action: "correction", reason: correctionReason });
  });
  it("Scenario: test recipient is the signed-in council admin and the shared cooldown survives fresh modules, changed IPs and settings saves", async () => {
    auth.actor = { actor: "admin@example.invalid" };
    const test = () =>
      request("/api/admin/settings/smtp", {
        action: "test",
        version: upgradeSandbox().smtp?.version ?? 0,
        to: "victim@example.invalid",
      });
    expect((await smtpPOST(test())).status).toBe(200);
    expect(upgradeSandbox().messages).toMatchObject([{ to: auth.actor.actor }]);
    vi.resetModules();
    const fresh = await import("../app/api/admin/settings/smtp/route");
    const second = test();
    second.headers.set("x-forwarded-for", "198.51.100.2");
    const blocked = await fresh.POST(second);
    expect(blocked.status).toBe(429);
    expect(await blocked.json()).toEqual({ error: "Wait a minute before sending another test." });
    expect(upgradeSandbox().messages).toHaveLength(1);
    await writeSmtp(
      {
        version: 1,
        config: {
          host: "smtp.example.invalid",
          port: 465,
          security: "tls",
          username: "synthetic",
          fromName: "Council",
          fromAddress: "sender@example.invalid",
          replyTo: "",
        },
        passwordCiphertext: "v1.synthetic",
      },
      auth.actor.actor,
    );
    expect((await fresh.POST(test())).status).toBe(429);
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now + 60_001);
    try {
      expect((await fresh.POST(test())).status).toBe(200);
      expect(upgradeSandbox().messages).toHaveLength(2);
    } finally {
      clock.mockRestore();
    }
  });
  it("Scenario: an admin sends only to that account's own email", async () => {
    auth.actor = { actor: "admin@example.invalid" };
    expect(
      (
        await smtpPOST(
          request("/api/admin/settings/smtp", {
            action: "test",
            version: 0,
            to: "victim@example.invalid",
          }),
        )
      ).status,
    ).toBe(200);
    expect(upgradeSandbox().messages[0].to).toBe("admin@example.invalid");
  });
  it("Scenario: an incomplete destination edit leaves the saved server, version and password intact", async () => {
    auth.actor = { actor: "admin@example.invalid" };
    const input = {
      action: "save",
      version: 0,
      host: "smtp.original.invalid",
      port: 465,
      security: "tls",
      username: "synthetic",
      password: "synthetic-original-password",
      fromName: "Council",
      fromAddress: "sender@example.invalid",
      replyTo: "",
    };
    expect((await smtpPOST(request("/api/admin/settings/smtp", input))).status).toBe(200);
    const original = await readSmtp();
    const rejected = await smtpPOST(
      request("/api/admin/settings/smtp", {
        ...input,
        version: 1,
        host: "smtp.attacker.invalid",
        password: undefined,
      }),
    );
    const message = "Re-enter the password because the server or username changed.";
    expect(rejected.status).toBe(400);
    expect(await rejected.json()).toEqual({ error: message });
    expect(await readSmtp()).toEqual(original);
    const current = await (await smtpGET(request("/api/admin/settings/smtp"))).json();
    expect(current).toMatchObject({
      version: 1,
      passwordSaved: true,
      config: { host: input.host },
    });
    for (const action of ["save", "test"]) {
      const response = await smtpPOST(
        request("/api/admin/settings/smtp", {
          ...input,
          action,
          version: 0,
          host: "stale.example.invalid",
        }),
      );
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ code: "smtp_changed", settings: current });
      expect(await readSmtp()).toEqual(original);
      expect(upgradeSandbox().messages).toHaveLength(0);
    }
    expect(JSON.stringify(current)).not.toContain(input.password);
    expect(
      (
        await smtpPOST(
          request("/api/admin/settings/smtp", {
            ...input,
            version: current.version,
            host: "smtp.attacker.invalid",
            password: "synthetic-replacement",
          }),
        )
      ).status,
    ).toBe(200);
  });
  it("rejects a missing or malformed test version before claiming a send", async () => {
    auth.actor = { actor: "admin@example.invalid" };
    for (const version of [undefined, -1, null, "0", 1.2]) {
      const result = await smtpPOST(
        request("/api/admin/settings/smtp", { action: "test", version }),
      );
      expect(result.status).toBe(400);
    }
    expect(upgradeSandbox().lastTestAt).toBeNull();
    expect(upgradeSandbox().messages).toHaveLength(0);
  });
  it("rejects malformed, non-object and overlarge JSON as input errors", async () => {
    auth.actor = { actor: "admin@example.invalid" };
    for (const body of [
      "{",
      "[]",
      '"text"',
      JSON.stringify({ action: "test", to: "x".repeat(20000) }),
    ]) {
      const r = await smtpPOST(
        new Request(origin + "/api/admin/settings/smtp", {
          method: "POST",
          headers: { origin, host: "localhost:3002", "Content-Type": "application/json" },
          body,
        }),
      );
      expect(r.status).toBe(400);
    }
  });
  it("checks section permissions and origin before reading or changing data", async () => {
    expect((await reportGET(request(`/api/admin/payments/upgrade?payableId=${id}`))).status).toBe(
      401,
    );
    auth.officer = { email: "settings@example.invalid", sections: ["settings"] };
    expect((await reportGET(request(`/api/admin/payments/upgrade?payableId=${id}`))).status).toBe(
      403,
    );
    const smtpPath = "/api/admin/settings/smtp";
    const settingsOnly = await smtpGET(request(smtpPath));
    expect(settingsOnly.status).toBe(403);
    expect(await settingsOnly.json()).toEqual({ error: "Only a council admin can manage SMTP." });
    expect((await smtpPOST(request(smtpPath, { action: "test" }))).status).toBe(403);
    expect((await smtpPOST(request(smtpPath, { action: "save" }))).status).toBe(403);
    auth.actor = { actor: "admin@example.invalid" };
    expect((await smtpGET(request(smtpPath))).status).toBe(200);
    expect(
      (
        await smtpPOST(
          request(
            "/api/admin/settings/smtp",
            { action: "test", to: "test@example.invalid" },
            "https://evil.invalid",
          ),
        )
      ).status,
    ).toBe(403);
    auth.actor = null;
    auth.officer.sections = ["payments"];
    expect((await smtpGET(request("/api/admin/settings/smtp"))).status).toBe(403);
    expect(
      (
        await reportPOST(
          request(
            "/api/admin/payments/upgrade",
            { action: "roster", payableId: id, version: 1, roster: [] },
            "https://evil.invalid",
          ),
        )
      ).status,
    ).toBe(403);
  });
  it("Scenario: SMTP responses expose only saved state and never ciphertext or plaintext", async () => {
    auth.actor = { actor: "admin@example.invalid" };
    const password = "synthetic-settings-password";
    const saved = await smtpPOST(
      request("/api/admin/settings/smtp", {
        action: "save",
        version: 0,
        host: "smtp.example.invalid",
        port: 465,
        security: "tls",
        username: "synthetic",
        password,
        fromName: "Council",
        fromAddress: "council@example.invalid",
        replyTo: "",
      }),
    );
    expect(saved.status).toBe(200);
    expect(await saved.text()).not.toContain(password);
    const output = await (await smtpGET(request("/api/admin/settings/smtp"))).text();
    expect(output).not.toContain(password);
    expect(output).not.toContain((await readSmtp())!.passwordCiphertext);
    expect(output).toContain('"passwordSaved":true');
  });
  it("Scenario: verification responds before deferred email; failures preserve verification; masked lookup shares generic 404", async () => {
    auth.actor = { actor: "admin@example.invalid" };
    const p = paymentFixtures()[0];
    await savePayable(
      { ...p, identityFields: [...p.identityFields, { key: "email", required: true }] },
      "officer",
    );
    const s = await submitPayment(
      id,
      {
        identity: {
          studentId: "S-123",
          name: "Synthetic Payer",
          email: "payer@example.invalid",
          program: "BSIT",
          year: "3",
          section: "A",
        },
        lines: [{ variantId: "L-Polo", quantity: 1 }],
        methodId: "gcash",
        transactionReference: "UNIQUE",
        paidCents: 45000,
        consent: true,
      },
      "proof",
    );
    upgradeSandbox().failMail = true;
    for (const historyChecked of [undefined, false, "true", 1]) {
      const rejected = await paymentPOST(
        request("/api/admin/payments", {
          action: "update",
          id: s.id,
          change: { action: "verified", version: 1, historyChecked },
        }),
      );
      expect(rejected.status).toBe(400);
      expect(await rejected.json()).toMatchObject({
        code: "invalid_input",
        fieldErrors: { historyChecked: expect.any(String) },
      });
    }
    expect(await getSubmission(s.id)).toMatchObject({
      paymentStatus: "pending",
      version: 1,
      audit: s.audit,
    });
    expect(scheduled).toHaveLength(0);
    const verified = await paymentPOST(
      request("/api/admin/payments", {
        action: "update",
        id: s.id,
        change: { action: "verified", version: 1, historyChecked: true },
      }),
    );
    expect(verified.status).toBe(200);
    expect(scheduled).toHaveLength(1);
    expect(upgradeSandbox().messages).toHaveLength(0);
    await scheduled[0]();
    const saved = await getSubmission(s.id);
    expect(saved!.paymentStatus).toBe("verified");
    expect(saved!.audit.at(-1)).toMatchObject({
      action: "verified",
      actor: "admin@example.invalid",
      reason: "Officer confirmed the payment in the GCash / bank history.",
    });
    const lookup = () =>
      receiptPOST(request("/api/pay/receipt", { reference: s.reference, studentId: "S-123" }));
    const valid = await lookup();
    expect(valid.headers.get("Cache-Control")).toContain("no-store");
    expect(valid.headers.get("X-Robots-Tag")).toContain("noindex");
    const data = await valid.json();
    expect(data.receipt.validity).toBe("VALID");
    expect(JSON.stringify(data)).not.toMatch(/S-123|Synthetic Payer|payer@example|proof|"actor"/);
    const wrong = await receiptPOST(
      request("/api/pay/receipt", { reference: s.reference, studentId: "WRONG" }),
    );
    const absent = await receiptPOST(
      request("/api/pay/receipt", { reference: "PAY-0000-0000", studentId: "WRONG" }),
    );
    expect(wrong.status).toBe(404);
    expect(await wrong.json()).toEqual(await absent.json());
    upgradeSandbox().failMail = false;
    // Legacy unversioned action fails closed with HTTP 400 and sends zero mail (#449).
    const legacyResend = await reportPOST(
      request("/api/admin/payments/upgrade", { action: "resend_receipt", submissionId: s.id }),
    );
    expect(legacyResend.status).toBe(400);
    expect(upgradeSandbox().messages).toHaveLength(0);

    // Missing or malformed reviewed snapshot fails closed with HTTP 400 and sends zero mail.
    for (const badPayload of [
      { action: "resend_receipt_checked", submissionId: s.id },
      {
        action: "resend_receipt_checked",
        submissionId: s.id,
        expectedStatus: "none",
        expectedAttempt: "unexpected",
        expectedUnconfirmed: false,
      },
      {
        action: "resend_receipt_checked",
        submissionId: s.id,
        expectedStatus: "none",
        expectedAttempt: null,
        expectedUnconfirmed: true,
      },
      {
        action: "resend_receipt_checked",
        submissionId: s.id,
        expectedStatus: "failed",
        expectedAttempt: "",
        expectedUnconfirmed: false,
      },
      {
        action: "resend_receipt_checked",
        submissionId: s.id,
        expectedStatus: "failed",
        expectedAttempt: "att-1",
      },
    ]) {
      const bad = await reportPOST(request("/api/admin/payments/upgrade", badPayload));
      expect(bad.status).toBe(400);
    }
    expect(upgradeSandbox().messages).toHaveLength(0);

    // Stale snapshot (e.g. claiming 'none' when a failed delivery exists) returns HTTP 409 with current delivery.
    const failedDelivery = upgradeSandbox().deliveries.get(s.id)!;
    expect(failedDelivery.status).toBe("failed");
    const staleResend = await reportPOST(
      request("/api/admin/payments/upgrade", {
        action: "resend_receipt_checked",
        submissionId: s.id,
        expectedStatus: "none",
        expectedAttempt: null,
        expectedUnconfirmed: false,
      }),
    );
    expect(staleResend.status).toBe(409);
    expect(await staleResend.json()).toEqual({
      error: "Receipt email status changed. Review the current status before sending another copy.",
      delivery: failedDelivery,
      stale: true,
      claimed: false,
      reason: "stale",
    });
    expect(upgradeSandbox().messages).toHaveLength(0);

    // Matching reviewed snapshot succeeds with HTTP 200 and sends one email.
    const resendOk = await reportPOST(
      request("/api/admin/payments/upgrade", {
        action: "resend_receipt_checked",
        submissionId: s.id,
        expectedStatus: "failed",
        expectedAttempt: failedDelivery.attempt,
        expectedUnconfirmed: false,
      }),
    );
    expect(resendOk.status).toBe(200);
    expect(await resendOk.json()).toMatchObject({
      claimed: true,
      delivery: { status: "sent" },
    });
    expect(upgradeSandbox().messages).toHaveLength(1);

    // Inside the 1-minute sending protection window:
    // - Mismatched snapshot returns HTTP 409 stale (not 200 cooldown)
    // - Matching snapshot returns HTTP 200 { claimed: false, reason: "cooldown", delivery }
    const cooldownDelivery = {
      status: "sending" as const,
      unconfirmed: true,
      reason: "The mail server response was lost after sending.",
      at: new Date().toISOString(),
      attempt: "cooldown-attempt",
    };
    upgradeSandbox().deliveries.set(s.id, cooldownDelivery);
    const staleDuringCooldown = await reportPOST(
      request("/api/admin/payments/upgrade", {
        action: "resend_receipt_checked",
        submissionId: s.id,
        expectedStatus: "sending",
        expectedAttempt: "wrong-attempt",
        expectedUnconfirmed: true,
      }),
    );
    expect(staleDuringCooldown.status).toBe(409);
    expect(await staleDuringCooldown.json()).toMatchObject({
      stale: true,
      claimed: false,
      reason: "stale",
      delivery: cooldownDelivery,
    });
    const resendBlocked = await reportPOST(
      request("/api/admin/payments/upgrade", {
        action: "resend_receipt_checked",
        submissionId: s.id,
        expectedStatus: "sending",
        expectedAttempt: "cooldown-attempt",
        expectedUnconfirmed: true,
      }),
    );
    expect(resendBlocked.status).toBe(200);
    expect(await resendBlocked.json()).toEqual({
      claimed: false,
      reason: "cooldown",
      delivery: cooldownDelivery,
    });
    expect(upgradeSandbox().messages).toHaveLength(1);
    await paymentPOST(
      request("/api/admin/payments", {
        action: "update",
        id: s.id,
        change: { action: "refunded", version: 2, reason: "Returned payment" },
      }),
    );
    expect((await (await lookup()).json()).receipt).toMatchObject({
      validity: "NOT VALID",
      verifiedAt: null,
    });
  });
  it("Scenario: claimed resend returns authoritative persisted delivery over an obsolete local attempt while declined claims keep locked delivery", async () => {
    auth.actor = { actor: "admin@example.invalid" };
    const submissionId = "00000000-0000-4000-8000-000000000449";
    const obsoleteAttemptA = {
      status: "failed" as const,
      reason: "Older attempt A lost the update race.",
      at: "2026-12-16T10:00:00.000Z",
      attempt: "attempt-a-obsolete",
    };
    const supersedingAttemptB = {
      status: "sent" as const,
      reason: "",
      at: "2026-12-16T10:01:00.000Z",
      attempt: "attempt-b-superseding",
    };
    upgradeSandbox().deliveries.set(submissionId, supersedingAttemptB);

    deliverReceiptOverride.fn = async () => ({
      claimed: true,
      delivery: obsoleteAttemptA,
    });
    const claimedResponse = await reportPOST(
      request("/api/admin/payments/upgrade", {
        action: "resend_receipt_checked",
        submissionId,
        expectedStatus: "none",
        expectedAttempt: null,
        expectedUnconfirmed: false,
      }),
    );
    expect(claimedResponse.status).toBe(200);
    expect(await claimedResponse.json()).toEqual({
      claimed: true,
      delivery: supersedingAttemptB,
    });

    // When persisted storage has no delivery row, fall back to result.delivery.
    upgradeSandbox().deliveries.delete(submissionId);
    const fallbackResponse = await reportPOST(
      request("/api/admin/payments/upgrade", {
        action: "resend_receipt_checked",
        submissionId,
        expectedStatus: "none",
        expectedAttempt: null,
        expectedUnconfirmed: false,
      }),
    );
    expect(fallbackResponse.status).toBe(200);
    expect(await fallbackResponse.json()).toEqual({
      claimed: true,
      delivery: obsoleteAttemptA,
    });

    // Declined claims (stale / cooldown) still return the locked result.delivery directly.
    upgradeSandbox().deliveries.set(submissionId, supersedingAttemptB);
    const lockedStaleDelivery = {
      status: "sending" as const,
      unconfirmed: true,
      reason: "Locked stale snapshot.",
      at: "2026-12-16T10:00:30.000Z",
      attempt: "attempt-locked-stale",
    };
    deliverReceiptOverride.fn = async () => ({
      claimed: false,
      reason: "stale",
      delivery: lockedStaleDelivery,
    });
    const staleResponse = await reportPOST(
      request("/api/admin/payments/upgrade", {
        action: "resend_receipt_checked",
        submissionId,
        expectedStatus: "none",
        expectedAttempt: null,
        expectedUnconfirmed: false,
      }),
    );
    expect(staleResponse.status).toBe(409);
    expect(await staleResponse.json()).toEqual({
      error: "Receipt email status changed. Review the current status before sending another copy.",
      delivery: lockedStaleDelivery,
      stale: true,
      claimed: false,
      reason: "stale",
    });

    const lockedCooldownDelivery = {
      status: "sending" as const,
      unconfirmed: true,
      reason: "Locked cooldown snapshot.",
      at: "2026-12-16T10:00:45.000Z",
      attempt: "attempt-locked-cooldown",
    };
    deliverReceiptOverride.fn = async () => ({
      claimed: false,
      reason: "cooldown",
      delivery: lockedCooldownDelivery,
    });
    const cooldownResponse = await reportPOST(
      request("/api/admin/payments/upgrade", {
        action: "resend_receipt_checked",
        submissionId,
        expectedStatus: "sending",
        expectedAttempt: lockedCooldownDelivery.attempt,
        expectedUnconfirmed: true,
      }),
    );
    expect(cooldownResponse.status).toBe(200);
    expect(await cooldownResponse.json()).toEqual({
      delivery: lockedCooldownDelivery,
      claimed: false,
      reason: "cooldown",
    });
  });
});
