import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("../src/lib/supabase/env", () => ({
  getSupabaseEnv: () => ({ url: "https://synthetic.supabase.invalid" }),
  hasAnySupabaseConfiguration: () => true,
}));
vi.mock("../src/lib/supabase/service-role", () => ({
  readServiceRoleKey: () => "synthetic-service-key",
}));
const transport = vi.hoisted(() => ({ sendMail: vi.fn(), close: vi.fn() }));
const mailer = vi.hoisted(() => ({ createTransport: vi.fn() }));
const resolver = vi.hoisted(() => vi.fn());
const sockets = vi.hoisted(() => ({ connect: vi.fn() }));
vi.mock("node:dns/promises", () => ({ lookup: resolver }));
vi.mock("node:net", async (original) => ({
  ...(await original<typeof import("node:net")>()),
  connect: sockets.connect,
}));
vi.mock("node:tls", () => ({ connect: sockets.connect }));
vi.mock("../src/server/admin/actor", () => ({
  getAdminActor: async () => ({ actor: "admin@example.invalid" }),
}));
vi.mock("../src/server/admin/primary-accounts", () => ({
  resolvePrimaryAccounts: async () => [{ username: "synthetic", email: "admin@example.invalid" }],
}));
vi.mock("../src/lib/auth/local-auth", () => ({
  readAdminAccounts: () => [{ username: "synthetic" }],
  allowedRequestOriginForAccount: () => true,
  consumeWriteAttempt: () => true,
  trustedClientThrottleKey: () => "synthetic",
}));
vi.mock("nodemailer", () => ({ default: mailer }));
import { paymentFixtures } from "../src/domain/payments-fixture";
import { prepareSubmission, type PaymentSubmission } from "../src/domain/payments";
import {
  sendPaymentMail,
  encryptSmtpPassword,
  publicSmtpSettings,
  saveSmtpSettings,
} from "../src/server/payments/email";
import { createDecipheriv } from "node:crypto";
vi.mock("node:crypto", async (original) => {
  const crypto = await original<typeof import("node:crypto")>();
  return { ...crypto, createDecipheriv: vi.fn(crypto.createDecipheriv) };
});
import {
  changeCollection,
  collectionRecords,
  claimDelivery,
  finishDelivery,
  readDelivery,
  writeSmtp,
  collectionReport,
} from "../src/server/payments/upgrade-store";
import { updateSubmission } from "../src/server/payments/store";
const fetcher = vi.fn();
const p = paymentFixtures()[0];
beforeEach(() => {
  vi.stubGlobal("fetch", fetcher);
  fetcher.mockReset();
  vi.clearAllMocks();
  resolver.mockResolvedValue([{ address: "8.8.8.8", family: 4 }]);
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("SETTINGS_ENCRYPTION_KEY", "11".repeat(32));
  mailer.createTransport.mockReturnValue(transport);
  transport.sendMail.mockResolvedValue({ accepted: ["recipient@example.invalid"] });
});
describe("PAY UP1 live adapters with synthetic fetch/SMTP boundaries", () => {
  it("Scenario: a missing encryption key is reported without decrypting saved SMTP credentials", async () => {
    vi.stubEnv("SETTINGS_ENCRYPTION_KEY", "");
    fetcher.mockResolvedValue(
      Response.json([{ data: { version: 1, config: {}, passwordCiphertext: "opaque" } }]),
    );
    expect(await publicSmtpSettings()).toMatchObject({ encryptionAvailable: false });
    expect(createDecipheriv).not.toHaveBeenCalled();
  });
  it("Scenario: a configured encryption key is reported without exposing its value", async () => {
    fetcher.mockResolvedValue(Response.json([]));
    const settings = await publicSmtpSettings();
    expect(settings).toMatchObject({ encryptionAvailable: true });
    expect(JSON.stringify(settings)).not.toContain("11".repeat(32));
  });
  it("Scenario: fresh live route instances share the durable claim and block before decrypt/DNS/transport", async () => {
    let claimed = false;
    const saved = {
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
      passwordCiphertext: encryptSmtpPassword("synthetic-password"),
    };
    fetcher.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith("rpc/council_payment_smtp_test_claim")) {
        expect(init).toMatchObject({ method: "POST", body: "{}" });
        const allowed = !claimed;
        claimed = true;
        return Response.json(allowed);
      }
      expect(claimed).toBe(true);
      return Response.json([{ data: saved }]);
    });
    const request = (ip: string) =>
      new Request("https://council.example.invalid/api/admin/settings/smtp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://council.example.invalid",
          host: "council.example.invalid",
          "x-forwarded-for": ip,
        },
        body: JSON.stringify({ action: "test", version: 1, to: "victim@example.invalid" }),
      });
    const first = await import("../app/api/admin/settings/smtp/route");
    expect((await first.POST(request("198.51.100.1"))).status).toBe(200);
    expect(transport.sendMail).toHaveBeenCalledWith(
      expect.objectContaining({ to: "admin@example.invalid" }),
    );
    vi.clearAllMocks();
    vi.resetModules();
    const second = await import("../app/api/admin/settings/smtp/route");
    const blocked = await second.POST(request("198.51.100.2"));
    expect(blocked.status).toBe(429);
    expect(await blocked.json()).toEqual({ error: "Wait a minute before sending another test." });
    expect(createDecipheriv).not.toHaveBeenCalled();
    expect(resolver).not.toHaveBeenCalled();
    expect(mailer.createTransport).not.toHaveBeenCalled();
    expect(sockets.connect).not.toHaveBeenCalled();
  });
  it.each([
    "127.0.0.1",
    "10.0.0.1",
    "172.16.0.1",
    "192.168.0.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "224.0.0.1",
    "::1",
    "::",
    "fc00::1",
    "fe80::1",
    "fec0::1",
    "ff02::1",
    "::ffff:127.0.0.1",
    "::ffff:a00:1",
  ])(
    "Scenario: literal restricted host %s is refused at save and send before transport/socket creation",
    async (host) => {
      const config = {
        host,
        port: 465,
        security: "tls",
        username: "synthetic",
        fromName: "Council",
        fromAddress: "sender@example.invalid",
        replyTo: "",
      };
      fetcher.mockImplementation(async () => Response.json([]));
      await expect(
        saveSmtpSettings({ ...config, version: 0, password: "synthetic-password" }, "officer"),
      ).rejects.toThrow("This mail server address is not allowed.");
      fetcher.mockImplementation(async () =>
        Response.json([
          {
            data: {
              version: 1,
              config,
              passwordCiphertext: encryptSmtpPassword("synthetic-password"),
            },
          },
        ]),
      );
      await expect(
        sendPaymentMail({ to: "officer@example.invalid", subject: "Test", text: "Test" }),
      ).rejects.toThrow("This mail server address is not allowed.");
      expect(mailer.createTransport).not.toHaveBeenCalled();
      expect(sockets.connect).not.toHaveBeenCalled();
    },
  );
  it.each(["database", "environment"])(
    "Scenario: %s DNS containing any private address is refused before transport/socket creation",
    async (source) => {
      const config = {
        host: "smtp.example.invalid",
        port: 465,
        security: "tls",
        username: "synthetic",
        fromName: "Council",
        fromAddress: "sender@example.invalid",
        replyTo: "",
      };
      fetcher.mockImplementation(async () =>
        Response.json(
          source === "database"
            ? [
                {
                  data: {
                    version: 1,
                    config,
                    passwordCiphertext: encryptSmtpPassword("synthetic-password"),
                  },
                },
              ]
            : [],
        ),
      );
      for (const [key, value] of Object.entries({
        SMTP_HOST: config.host,
        SMTP_USERNAME: config.username,
        SMTP_PASSWORD: "synthetic-password",
        SMTP_FROM_ADDRESS: config.fromAddress,
        SMTP_PORT: "465",
      }))
        vi.stubEnv(key, value);
      resolver.mockResolvedValue([
        { address: "8.8.8.8", family: 4 },
        { address: "::ffff:192.168.1.1", family: 6 },
      ]);
      await expect(
        sendPaymentMail({ to: "officer@example.invalid", subject: "Test", text: "Test" }),
      ).rejects.toThrow("This mail server address is not allowed.");
      expect(mailer.createTransport).not.toHaveBeenCalled();
      expect(sockets.connect).not.toHaveBeenCalled();
    },
  );
  it("Scenario: disallowed ports are refused at save and send without transport/socket creation", async () => {
    const config = {
      host: "smtp.example.invalid",
      port: 8443,
      security: "tls",
      username: "synthetic",
      fromName: "Council",
      fromAddress: "sender@example.invalid",
      replyTo: "",
    };
    fetcher.mockImplementation(async () => Response.json([]));
    await expect(
      saveSmtpSettings({ ...config, version: 0, password: "synthetic-password" }, "officer"),
    ).rejects.toThrow("This mail server address is not allowed.");
    fetcher.mockImplementation(async () =>
      Response.json([
        {
          data: {
            version: 1,
            config,
            passwordCiphertext: encryptSmtpPassword("synthetic-password"),
          },
        },
      ]),
    );
    await expect(
      sendPaymentMail({ to: "officer@example.invalid", subject: "Test", text: "Test" }),
    ).rejects.toThrow("This mail server address is not allowed.");
    expect(mailer.createTransport).not.toHaveBeenCalled();
    expect(sockets.connect).not.toHaveBeenCalled();
  });
  it("reports 10000 submissions through one narrow RPC without full history downloads", async () => {
    const submissions = Array.from({ length: 10000 }, (_, i) => ({
      identity: {
        studentId: `S-${i}`,
        name: "Synthetic",
        program: "P",
        year: "1",
      },
      paymentStatus: i < 6000 ? "verified" : "pending",
      totalCents: 100,
    }));
    // A normalized duplicate is still one paid student; both verified orders count.
    submissions.push({
      ...submissions[0],
      identity: { ...submissions[0].identity, studentId: " s-0 " },
    });
    submissions.push({ ...submissions[6000], identity: submissions[0].identity });
    const records = {
      roster: [
        {
          studentId: "S-0",
          name: "Roster wins",
          program: "P",
          year: "1",
        },
        {
          studentId: "ABSENT",
          name: "Not paid",
          program: "P",
          year: "1",
        },
      ],
      remittances: [],
      audit: [],
    };
    let bytes = 0;
    fetcher.mockImplementation(async (url: string) => {
      let data: unknown;
      if (url.includes("council_payables?")) data = [{ config: p }];
      else if (url.includes("council_payment_collection_records?")) data = [{ data: records }];
      else if (url.endsWith("rpc/council_payment_report_rows")) data = submissions;
      else throw new Error("Report attempted a full submission snapshot read");
      const json = JSON.stringify(data);
      bytes += Buffer.byteLength(json);
      return new Response(json);
    });
    const result = await collectionReport(p.id);
    expect(fetcher).toHaveBeenCalledTimes(3);
    const call = fetcher.mock.calls.find(([url]) =>
      url.endsWith("rpc/council_payment_report_rows"),
    )!;
    expect(call[1]).toMatchObject({ method: "POST", body: JSON.stringify({ p_payable_id: p.id }) });
    expect(result.report).toMatchObject({
      rosterCount: 2,
      withoutRoster: false,
      notPaid: [records.roster[1]],
    });
    // Payers missing from the roster stay out of the roster sections.
    expect(result.report.groups).toHaveLength(1);
    expect(result.report.offRoster).toEqual({ paid: 5999, pending: 4000, verifiedCents: 599900 });
    expect(result.report.groups).toContainEqual({
      program: "P",
      year: "1",
      paid: 1,
      pending: 0,
      notPaid: 1,
      verifiedCents: 200,
    });
    expect(bytes).toBeLessThan(2000000);
    expect(JSON.stringify(result.report)).not.toMatch(/proofPath|privacy|transactionReference/);
  });
  it("returns only the masked winning SMTP version after a concurrent database rejection", async () => {
    const config = {
      host: "smtp.example.invalid",
      port: 465,
      security: "tls",
      username: "original",
      fromName: "Council",
      fromAddress: "sender@example.invalid",
      replyTo: "",
    };
    const original = { version: 1, config, passwordCiphertext: "synthetic-ciphertext" };
    const winner = {
      version: 2,
      config: { ...config, username: "winner", password: "synthetic-private" },
      passwordCiphertext: "synthetic-winner",
    };
    fetcher
      .mockResolvedValueOnce(Response.json([{ data: original }]))
      .mockResolvedValueOnce(Response.json({ message: "stale smtp settings" }, { status: 400 }))
      .mockResolvedValueOnce(Response.json([{ data: winner }]));
    const error = await saveSmtpSettings(
      { ...config, version: 1, fromName: "Other" },
      "admin",
    ).catch((cause: unknown) => cause);
    expect(error).toMatchObject({
      status: 409,
      settings: { version: 2, passwordSaved: true, config: { username: "winner" } },
    });
    expect(JSON.stringify(error)).not.toMatch(/synthetic-|passwordCiphertext/);
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(createDecipheriv).not.toHaveBeenCalled();
    expect(mailer.createTransport).not.toHaveBeenCalled();
  });
  it.each([
    { host: "smtp.attacker.invalid" },
    { port: 587 },
    { security: "starttls" },
    { username: "changed-user" },
  ])(
    "rejects an incomplete change %j without moving the saved secret or testing a stale version",
    async (change) => {
      let saved = {
        version: 1,
        config: {
          host: "smtp.original.invalid",
          port: 465,
          security: "tls",
          username: "original-user",
          fromName: "Council",
          fromAddress: "sender@example.invalid",
          replyTo: "",
        },
        passwordCiphertext: encryptSmtpPassword("synthetic-original-password"),
      };
      fetcher.mockImplementation(async (url: string, init?: RequestInit) => {
        if (url.includes("rpc/council_payment_smtp_save")) {
          saved = JSON.parse(init!.body as string).p_data;
          return Response.json(saved);
        }
        return Response.json([{ data: saved }]);
      });
      const input = { ...saved.config, ...change, version: 1 };
      const message = "Re-enter the password because the server or username changed.";
      const initial = structuredClone(saved);
      for (const password of [undefined, "", "   "]) {
        await expect(
          saveSmtpSettings({ ...input, password }, "settings-only-officer"),
        ).rejects.toThrow(password ? "valid replacement" : message);
        expect(saved).toEqual(initial);
      }
      expect((await publicSmtpSettings()).passwordSaved).toBe(true);
      await expect(
        sendPaymentMail({ to: "test@example.invalid", subject: "Test", text: "Synthetic" }, 0),
      ).rejects.toThrow("SMTP settings changed");
      expect(createDecipheriv).not.toHaveBeenCalled();
      expect(resolver).not.toHaveBeenCalled();
      expect(mailer.createTransport).not.toHaveBeenCalled();
      expect(transport.sendMail).not.toHaveBeenCalled();
      await saveSmtpSettings(
        { ...input, password: "synthetic-replacement" },
        "settings-only-officer",
      );
      expect(saved.version).toBe(2);
      await sendPaymentMail({ to: "test@example.invalid", subject: "Test", text: "Synthetic" });
      expect(mailer.createTransport).toHaveBeenCalledWith(
        expect.objectContaining({
          host: "8.8.8.8",
          tls: expect.objectContaining({ servername: saved.config.host }),
          port: saved.config.port,
          secure: saved.config.security === "tls",
          auth: { user: saved.config.username, pass: "synthetic-replacement" },
        }),
      );
    },
  );
  it("uses environment fallback only with an empty database and requires TLS without exposing credentials", async () => {
    for (const [key, value] of Object.entries({
      SMTP_HOST: "smtp.example.invalid",
      SMTP_PORT: "587",
      SMTP_SECURITY: "starttls",
      SMTP_USERNAME: "synthetic-user",
      SMTP_PASSWORD: "synthetic-env-password",
      SMTP_FROM_ADDRESS: "sender@example.invalid",
      SMTP_FROM_NAME: "Council",
      SMTP_REPLY_TO: "reply@example.invalid",
    }))
      vi.stubEnv(key, value);
    fetcher.mockImplementation(async () => new Response("[]"));
    await sendPaymentMail({
      to: "recipient@example.invalid",
      subject: "Synthetic test",
      text: "Body",
    });
    expect(mailer.createTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        host: "8.8.8.8",
        port: 587,
        secure: false,
        requireTLS: true,
        auth: { user: "synthetic-user", pass: "synthetic-env-password" },
        tls: {
          minVersion: "TLSv1.2",
          rejectUnauthorized: true,
          servername: "smtp.example.invalid",
        },
        debug: false,
        logger: false,
        disableFileAccess: true,
        disableUrlAccess: true,
      }),
    );
    expect(transport.close).toHaveBeenCalledOnce();
    expect(JSON.stringify(await publicSmtpSettings())).not.toContain("synthetic-env-password");
    const saved = {
      version: 1,
      config: {
        host: "db.example.invalid",
        port: 465,
        security: "tls",
        username: "db-user",
        fromName: "DB",
        fromAddress: "db@example.invalid",
        replyTo: "",
      },
      passwordCiphertext: encryptSmtpPassword("synthetic-db-password"),
    };
    fetcher.mockImplementation(async () => Response.json([{ data: saved }]));
    await sendPaymentMail({ to: "recipient@example.invalid", subject: "Synthetic", text: "Body" });
    expect(mailer.createTransport).toHaveBeenLastCalledWith(
      expect.objectContaining({
        host: "8.8.8.8",
        tls: expect.objectContaining({ servername: "db.example.invalid" }),
        secure: true,
        requireTLS: false,
        auth: { user: "db-user", pass: "synthetic-db-password" },
      }),
    );
    vi.stubEnv("SETTINGS_ENCRYPTION_KEY", "22".repeat(32));
    const calls = mailer.createTransport.mock.calls.length;
    await expect(
      sendPaymentMail({ to: "recipient@example.invalid", subject: "Synthetic", text: "Body" }),
    ).rejects.toThrow("decrypted");
    expect(mailer.createTransport).toHaveBeenCalledTimes(calls);
  });
  it("closes the SMTP transport on failure", async () => {
    const saved = {
      version: 1,
      config: {
        host: "smtp.example.invalid",
        port: 465,
        security: "tls",
        username: "test",
        fromName: "",
        fromAddress: "sender@example.invalid",
        replyTo: "",
      },
      passwordCiphertext: encryptSmtpPassword("synthetic-only"),
    };
    fetcher.mockImplementation(async () => Response.json([{ data: saved }]));
    transport.sendMail.mockRejectedValue(new Error("Synthetic refusal"));
    await expect(
      sendPaymentMail({ to: "recipient@example.invalid", subject: "Test", text: "Body" }),
    ).rejects.toThrow("Synthetic refusal");
    expect(transport.close).toHaveBeenCalledOnce();
  });
  it("sends close-out/SMTP/email operations through service-only RPCs", async () => {
    fetcher.mockImplementation(async () => Response.json({}));
    await changeCollection(p.id, "roster", { version: 1, roster: [] }, "officer");
    expect(fetcher.mock.calls.at(-1)?.[0]).toContain("rpc/council_payment_collection_change");
    expect(JSON.parse(fetcher.mock.calls.at(-1)?.[1].body)).toEqual({
      p_id: p.id,
      p_version: 1,
      p_action: "roster",
      p_value: [],
      p_actor: "officer",
    });
    await writeSmtp(
      {
        version: 1,
        config: {
          host: "smtp.example.invalid",
          port: 465,
          security: "tls",
          username: "test",
          fromName: "",
          fromAddress: "sender@example.invalid",
          replyTo: "",
        },
        passwordCiphertext: "v1.synthetic",
      },
      "officer",
    );
    expect(fetcher.mock.calls.at(-1)?.[0]).toContain("rpc/council_payment_smtp_save");
    await claimDelivery(p.id, true);
    expect(fetcher.mock.calls.at(-1)?.[0]).toContain("rpc/council_payment_email_claim");
    expect(JSON.parse(fetcher.mock.calls.at(-1)?.[1].body).p_data).toMatchObject({
      status: "sending",
      reason: expect.stringMatching(/may already.*accepted.*another copy/i),
    });
    const staleDelivery = {
      status: "sent" as const,
      reason: "",
      at: "2026-10-23T00:00:00Z",
      attempt: "att-live-1",
    };
    fetcher.mockImplementationOnce(async () =>
      Response.json({ claimed: false, reason: "stale", delivery: staleDelivery }),
    );
    expect(
      await claimDelivery(p.id, true, {
        expectedStatus: "none",
        expectedAttempt: null,
        expectedUnconfirmed: false,
      }),
    ).toEqual({ claimed: false, reason: "stale", delivery: staleDelivery });
    expect(JSON.parse(fetcher.mock.calls.at(-1)?.[1].body)).toMatchObject({
      p_id: p.id,
      p_retry: true,
      p_expected_attempt: null,
      p_expected_status: "none",
      p_expected_unconfirmed: false,
      p_require_match: true,
    });
    fetcher.mockImplementationOnce(async () => Response.json({ invalid: true }));
    await expect(
      claimDelivery(p.id, true, {
        expectedStatus: "sent",
        expectedAttempt: "att-live-1",
        expectedUnconfirmed: false,
      }),
    ).rejects.toThrow("Receipt delivery status unavailable.");
    await finishDelivery(p.id, {
      attempt: "synthetic",
      status: "sent",
      reason: "",
      at: "2026-10-23T00:00:00Z",
    });
    expect(fetcher.mock.calls.at(-1)?.[0]).toContain("rpc/council_payment_email_finish");
    fetcher.mockImplementation(async () => Response.json([]));
    expect(await collectionRecords(p.id)).toEqual({
      version: 1,
      roster: [],
      remittances: [],
      audit: [],
    });
    expect(await readDelivery(p.id)).toBeNull();
    for (const [, init] of fetcher.mock.calls)
      expect(init.headers.Authorization).toBe("Bearer synthetic-service-key");
  });
  it("forwards correction audit and expected version to the existing live update RPC", async () => {
    const data = prepareSubmission(
      p,
      {
        identity: { studentId: "S-1", name: "Synthetic", program: "X", year: "1", section: "A" },
        lines: [{ variantId: "L-Polo", quantity: 1 }],
        methodId: "gcash",
        transactionReference: "SYNTHETIC",
        paidCents: 45000,
        consent: true,
      },
      [],
    );
    const s: PaymentSubmission = {
      ...data,
      id: p.id,
      reference: "PAY-0000-0001",
      proofPath: "private",
      audit: [],
    };
    fetcher.mockImplementation(async (url: string, init: RequestInit) =>
      url.includes("rpc/")
        ? Response.json(JSON.parse(init.body as string).p_data)
        : Response.json([{ data: s }]),
    );
    const next = await updateSubmission(
      s.id,
      {
        version: 1,
        action: "verified",
        historyChecked: true,
        correctionReason: "Approved late verification",
      },
      "officer",
    );
    expect(next.audit.at(-1)).toMatchObject({
      action: "correction",
      reason: "Approved late verification",
    });
    expect(JSON.parse(fetcher.mock.calls.at(-1)?.[1].body).p_expected_version).toBe(1);
  });
});
