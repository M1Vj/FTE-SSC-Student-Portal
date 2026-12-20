import net from "node:net";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { sendMail, closeTransport, createTransport } = vi.hoisted(() => {
  const sendMail = vi.fn();
  const closeTransport = vi.fn();
  const createTransport = vi.fn<
    () => { sendMail: (options: Record<string, unknown>) => Promise<unknown>; close: () => void }
  >(() => ({ sendMail, close: closeTransport }));
  return { sendMail, closeTransport, createTransport };
});

const liveState = vi.hoisted(() => ({
  deliveries: new Map<string, Record<string, unknown>>(),
  submission: null as Record<string, unknown> | null,
  payable: null as Record<string, unknown> | null,
}));

vi.mock("server-only", () => ({}));
vi.mock("nodemailer", () => ({ default: { createTransport } }));
vi.mock("../src/server/payments/smtp-destination", () => ({
  checkSmtpDestination: () => undefined,
  resolveSmtpDestination: async () => "198.51.100.25",
}));
vi.mock("../src/server/payments/store", () => ({
  paymentBackend: () => ({ mode: "live", url: "https://fake.supabase.invalid", key: "fake-key" }),
  getSubmission: async () => liveState.submission,
  getPayable: async () => liveState.payable,
}));
vi.mock("../src/server/payments/upgrade-store", () => ({
  upgradeSandbox: () => ({ messages: [], failMail: false }),
  readSmtp: async () => null,
  writeSmtp: async () => undefined,
  claimDelivery: async (
    id: string,
    retry: boolean,
    expected?: {
      expectedStatus: string;
      expectedAttempt: string | null;
      expectedUnconfirmed: boolean;
    },
  ) => {
    const existing = liveState.deliveries.get(id) ?? null;
    if (expected !== undefined) {
      if (expected.expectedStatus === "none") {
        if (
          existing !== null ||
          expected.expectedAttempt !== null ||
          expected.expectedUnconfirmed
        ) {
          return { claimed: false, reason: "stale" as const, delivery: structuredClone(existing) };
        }
      } else {
        const oldUnconfirmed =
          typeof existing?.unconfirmed === "boolean" ? existing.unconfirmed : false;
        if (
          existing === null ||
          existing.attempt !== expected.expectedAttempt ||
          existing.status !== expected.expectedStatus ||
          oldUnconfirmed !== expected.expectedUnconfirmed
        ) {
          return { claimed: false, reason: "stale" as const, delivery: structuredClone(existing) };
        }
      }
      if (existing && !retry) {
        return { claimed: false, reason: "stale" as const, delivery: structuredClone(existing) };
      }
      if (
        existing &&
        existing.status === "sending" &&
        Date.now() - Date.parse(String(existing.at)) < 60_000
      ) {
        return {
          claimed: false,
          reason: "cooldown" as const,
          delivery: structuredClone(existing),
        };
      }
      const claimed = {
        status: "sending",
        reason: "Receipt delivery is in progress or unconfirmed.",
        at: new Date().toISOString(),
        attempt: `attempt-${liveState.deliveries.size + 1}`,
      };
      liveState.deliveries.set(id, claimed);
      return { claimed: true, reason: null, delivery: structuredClone(claimed) };
    }
    if (existing && !retry) return null;
    const claimed = {
      status: "sending",
      reason: "Receipt delivery is in progress or unconfirmed.",
      at: "2026-12-08T00:00:00Z",
      attempt: `attempt-${liveState.deliveries.size + 1}`,
    };
    liveState.deliveries.set(id, claimed);
    return structuredClone(claimed);
  },
  finishDelivery: async (id: string, data: Record<string, unknown>) => {
    const current = liveState.deliveries.get(id);
    if (current?.attempt === data.attempt) liveState.deliveries.set(id, structuredClone(data));
  },
  readDelivery: async (id: string) => structuredClone(liveState.deliveries.get(id) ?? null),
}));

import { classifySmtpFailure } from "../src/domain/payments-smtp-presets";
import { deliverReceipt } from "../src/server/payments/email";
import { paymentFixtures } from "../src/domain/payments-fixture";

describe("RFC 5321 SMTP failure classification and lost-final-reply boundary (#462)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    liveState.deliveries.clear();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://payments.example.test");
    vi.stubEnv("SMTP_HOST", "smtp.example.test");
    vi.stubEnv("SMTP_PORT", "465");
    vi.stubEnv("SMTP_SECURITY", "tls");
    vi.stubEnv("SMTP_USERNAME", "council-mailer");
    vi.stubEnv("SMTP_PASSWORD", "synthetic-secret");
    vi.stubEnv("SMTP_FROM_ADDRESS", "council@example.test");
    const payable = paymentFixtures()[0];
    liveState.payable = payable;
    liveState.submission = {
      id: "sub-462",
      payableId: payable.id,
      payableTitle: payable.title,
      reference: "PAY-4620-TEST",
      version: 2,
      paymentStatus: "verified",
      fulfilmentStatus: "not_released",
      goods: false,
      receiptEmailConsent: true,
      totalCents: 45000,
      lines: [
        {
          variantId: "base",
          label: "Contribution",
          quantity: 1,
          unitCents: 45000,
          totalCents: 45000,
        },
      ],
      method: { kind: "gcash", label: "GCash", transactionReference: "TX-462" },
      identity: {
        studentId: "S-462",
        name: "Synthetic Student",
        email: "student@example.test",
        program: "BSIT",
        year: "3",
      },
      extras: {},
      audit: [
        {
          action: "verified",
          actor: "officer@example.test",
          at: "2026-12-08T00:00:00Z",
          reason: "Matched",
        },
      ],
    };
  });

  it("classifies only concrete pre-acceptance or 4xx/5xx SMTP refusals as definite", () => {
    expect(classifySmtpFailure({ code: "EAUTH", responseCode: 535 })).toBe("definite_refusal");
    expect(classifySmtpFailure({ code: "EDNS" })).toBe("definite_refusal");
    expect(classifySmtpFailure({ code: "ECONNREFUSED" })).toBe("definite_refusal");
    expect(classifySmtpFailure({ code: "ENOTFOUND" })).toBe("definite_refusal");
    expect(classifySmtpFailure({ code: "EAI_AGAIN" })).toBe("definite_refusal");
    expect(classifySmtpFailure({ code: "ENETUNREACH", syscall: "connect" })).toBe(
      "definite_refusal",
    );
    expect(classifySmtpFailure({ code: "EHOSTUNREACH", syscall: "connect" })).toBe(
      "definite_refusal",
    );
    expect(classifySmtpFailure({ code: "ETLS" })).toBe("definite_refusal");
    expect(classifySmtpFailure({ code: "EENVELOPE" })).toBe("definite_refusal");
    expect(classifySmtpFailure({ code: "EENVELOPE", command: "DATA" })).toBe("definite_refusal");
    expect(
      classifySmtpFailure({ code: "ESOCKET", originalCode: "ECONNREFUSED", command: "CONN" }),
    ).toBe("definite_refusal");
    expect(
      classifySmtpFailure({ code: "ECONNECTION", originalCode: "ENOTFOUND", command: "CONN" }),
    ).toBe("definite_refusal");
    expect(
      classifySmtpFailure({
        code: "ESOCKET",
        originalCode: "EHOSTUNREACH",
        syscall: "connect",
        command: "CONN",
      }),
    ).toBe("definite_refusal");
    expect(
      classifySmtpFailure({
        code: "ECONNECTION",
        originalCode: "ENETUNREACH",
        syscall: "connect",
        command: "CONN",
      }),
    ).toBe("definite_refusal");
    expect(classifySmtpFailure({ code: "EMESSAGE", command: "DATA", responseCode: 550 })).toBe(
      "definite_refusal",
    );

    // Reachability errors outside connect() (read/write/missing syscall) can happen on an
    // established socket after DATA, so both direct and wrapped forms must fail closed.
    for (const osCode of ["EHOSTUNREACH", "ENETUNREACH"] as const) {
      expect(classifySmtpFailure({ code: osCode })).toBe("unconfirmed");
      expect(classifySmtpFailure({ code: osCode, syscall: "read" })).toBe("unconfirmed");
      expect(classifySmtpFailure({ code: osCode, syscall: "write" })).toBe("unconfirmed");
      for (const wrapper of ["ESOCKET", "ECONNECTION"] as const) {
        expect(classifySmtpFailure({ code: wrapper, originalCode: osCode, command: "CONN" })).toBe(
          "unconfirmed",
        );
        expect(
          classifySmtpFailure({
            code: wrapper,
            originalCode: osCode,
            syscall: "read",
            command: "CONN",
          }),
        ).toBe("unconfirmed");
        expect(
          classifySmtpFailure({
            code: wrapper,
            originalCode: osCode,
            syscall: "write",
            command: "CONN",
          }),
        ).toBe("unconfirmed");
      }
    }

    // Ambiguous ECONNECTION/CONN, generic timeouts/disconnects, or post-DATA reply loss must remain unconfirmed.
    expect(classifySmtpFailure({ code: "ECONNECTION", command: "CONN" })).toBe("unconfirmed");
    expect(classifySmtpFailure({ code: "ECONNECTION" })).toBe("unconfirmed");
    expect(
      classifySmtpFailure({ code: "ESOCKET", originalCode: "ECONNRESET", command: "CONN" }),
    ).toBe("unconfirmed");
    expect(classifySmtpFailure({ code: "ETIMEDOUT" })).toBe("unconfirmed");
    expect(classifySmtpFailure({ code: "ETIMEDOUT", command: "DATA" })).toBe("unconfirmed");
    expect(classifySmtpFailure({ code: "ECONNRESET", command: "DATA_END" })).toBe("unconfirmed");
    expect(
      classifySmtpFailure({ code: "ESOCKET", message: "Connection closed unexpectedly" }),
    ).toBe("unconfirmed");
    expect(classifySmtpFailure(new Error("socket hang up"))).toBe("unconfirmed");
  });

  it("records status='failed' on a definite pre-acceptance SMTP refusal with zero delivered mail", async () => {
    sendMail.mockRejectedValueOnce(
      Object.assign(new Error("535 5.7.8 Authentication failed"), {
        code: "EAUTH",
        responseCode: 535,
      }),
    );

    await deliverReceipt("sub-462");

    expect(sendMail).toHaveBeenCalledOnce();
    expect(closeTransport).toHaveBeenCalledOnce();
    expect(liveState.deliveries.get("sub-462")).toMatchObject({
      status: "failed",
      reason: "the mail server refused the login",
    });
    expect(liveState.deliveries.get("sub-462")?.unconfirmed).toBeUndefined();
  });

  it("keeps status='sending' with unconfirmed=true when final SMTP reply is lost after acceptance", async () => {
    let acceptedByRemoteServer = 0;
    sendMail.mockImplementationOnce(async () => {
      acceptedByRemoteServer++;
      throw Object.assign(new Error("Connection closed unexpectedly after DATA"), {
        code: "ECONNRESET",
        command: "DATA",
      });
    });

    await deliverReceipt("sub-462");

    expect(acceptedByRemoteServer).toBe(1);
    expect(closeTransport).toHaveBeenCalledOnce();
    const record = liveState.deliveries.get("sub-462");
    expect(record).toMatchObject({
      status: "sending",
      unconfirmed: true,
    });
    expect(String(record?.reason)).toMatch(/may already have been accepted/i);
    // Automatic deduplicated delivery must not resend while unconfirmed.
    await expect(deliverReceipt("sub-462", false)).resolves.toEqual({
      claimed: false,
      delivery: null,
    });
    expect(sendMail).toHaveBeenCalledOnce();
    expect(acceptedByRemoteServer).toBe(1);

    // Checked manual resend with stale snapshot returns stale and never contacts SMTP.
    await expect(
      deliverReceipt("sub-462", true, {
        expectedStatus: "failed",
        expectedAttempt: String(record?.attempt),
        expectedUnconfirmed: false,
      }),
    ).resolves.toEqual({
      claimed: false,
      reason: "stale",
      delivery: record,
    });
    expect(sendMail).toHaveBeenCalledOnce();

    // Checked manual resend with matching snapshot inside the 1-minute cooldown returns cooldown without sending.
    await expect(
      deliverReceipt("sub-462", true, {
        expectedStatus: "sending",
        expectedAttempt: String(record?.attempt),
        expectedUnconfirmed: true,
      }),
    ).resolves.toEqual({
      claimed: false,
      reason: "cooldown",
      delivery: record,
    });
    expect(sendMail).toHaveBeenCalledOnce();
  });

  it("keeps status='sending' with unconfirmed=true against real nodemailer when SMTP destroys socket after DATA before 250 OK", async () => {
    const realNodemailer = (await vi.importActual<typeof import("nodemailer")>("nodemailer"))
      .default;
    const acceptedBodies: string[] = [];
    let observedTransportError: unknown = null;

    const server = net.createServer((socket) => {
      let mode: "command" | "data" = "command";
      let commandBuffer = "";
      let dataBuffer = "";
      socket.write("220 mock.smtp.test ESMTP\r\n");
      socket.on("data", (chunk) => {
        const text = chunk.toString("utf8");
        if (mode === "command") {
          commandBuffer += text;
          while (commandBuffer.includes("\r\n")) {
            const idx = commandBuffer.indexOf("\r\n");
            const line = commandBuffer.slice(0, idx);
            commandBuffer = commandBuffer.slice(idx + 2);
            const upper = line.toUpperCase();
            if (upper.startsWith("EHLO ") || upper.startsWith("HELO ")) {
              socket.write("250-mock.smtp.test\r\n250 OK\r\n");
            } else if (upper.startsWith("MAIL FROM:") || upper.startsWith("RCPT TO:")) {
              socket.write("250 OK\r\n");
            } else if (upper === "DATA") {
              mode = "data";
              dataBuffer = commandBuffer;
              commandBuffer = "";
              socket.write("354 End data with <CR><LF>.<CR><LF>\r\n");
              if (dataBuffer.includes("\r\n.\r\n")) {
                acceptedBodies.push(dataBuffer);
                socket.destroy();
                return;
              }
            } else if (upper === "QUIT") {
              socket.end("221 Bye\r\n");
            } else {
              socket.write("250 OK\r\n");
            }
          }
        } else {
          dataBuffer += text;
          if (dataBuffer.includes("\r\n.\r\n")) {
            acceptedBodies.push(dataBuffer);
            // Server received the full DATA terminator but drops TCP before sending 250 OK.
            socket.destroy();
          }
        }
      });
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Expected TCP address");

    try {
      createTransport.mockImplementationOnce(() => {
        const realTransport = realNodemailer.createTransport({
          host: "127.0.0.1",
          port: address.port,
          secure: false,
          ignoreTLS: true,
          connectionTimeout: 5000,
          greetingTimeout: 5000,
          socketTimeout: 5000,
        });
        return {
          sendMail: async (options: Parameters<typeof realTransport.sendMail>[0]) => {
            try {
              return await realTransport.sendMail(options);
            } catch (error) {
              observedTransportError = error;
              throw error;
            }
          },
          close: () => realTransport.close(),
        };
      });

      const firstOutcome = await deliverReceipt("sub-462");
      expect(firstOutcome).toMatchObject({
        claimed: true,
        delivery: { status: "sending", unconfirmed: true },
      });
      expect(acceptedBodies).toHaveLength(1);
      expect(acceptedBodies[0]).toContain("PAY-4620-TEST");
      expect(observedTransportError).toBeTruthy();
      expect(classifySmtpFailure(observedTransportError)).toBe("unconfirmed");

      const record = liveState.deliveries.get("sub-462");
      expect(record).toMatchObject({
        status: "sending",
        unconfirmed: true,
      });
      expect(record?.status).not.toBe("failed");

      // Status recheck / automatic dedup send must not send a duplicate email.
      await expect(deliverReceipt("sub-462", false)).resolves.toEqual({
        claimed: false,
        delivery: null,
      });
      expect(acceptedBodies).toHaveLength(1);
      expect(liveState.deliveries.get("sub-462")).toEqual(record);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("still records status='failed' against real nodemailer on pre-connect ECONNREFUSED", async () => {
    const realNodemailer = (await vi.importActual<typeof import("nodemailer")>("nodemailer"))
      .default;
    const probe = net.createServer();
    await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", () => resolve()));
    const address = probe.address();
    if (!address || typeof address === "string") throw new Error("Expected TCP address");
    const closedPort = address.port;
    await new Promise<void>((resolve) => probe.close(() => resolve()));

    createTransport.mockImplementationOnce(() => {
      const realTransport = realNodemailer.createTransport({
        host: "127.0.0.1",
        port: closedPort,
        secure: false,
        ignoreTLS: true,
        connectionTimeout: 5000,
        greetingTimeout: 5000,
        socketTimeout: 5000,
      });
      return {
        sendMail: (options) => realTransport.sendMail(options),
        close: () => realTransport.close(),
      };
    });

    const outcome = await deliverReceipt("sub-462");
    expect(outcome).toMatchObject({
      claimed: true,
      delivery: { status: "failed", reason: "the mail server could not be reached" },
    });
    expect(liveState.deliveries.get("sub-462")).toMatchObject({
      status: "failed",
      reason: "the mail server could not be reached",
    });
    expect(liveState.deliveries.get("sub-462")?.unconfirmed).toBeUndefined();
  });
});
