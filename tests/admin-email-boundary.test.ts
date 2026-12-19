import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SendEmailInput } from "../src/server/admin/email";

const state = vi.hoisted(() => ({ mode: "sandbox" as "sandbox" | "live", sender: "" }));
vi.mock("server-only", () => ({}));
vi.mock("@/server/admin/get-store", () => ({
  getWriteCapability: () => ({ mode: state.mode }),
}));
vi.mock("@/lib/supabase/env", () => ({
  getSupabaseEnv: () => ({ url: "https://database.example.test", anonKey: "fake-anon-key" }),
}));
vi.mock("@/lib/supabase/service-role", () => ({
  readServiceRoleKey: () => "fake-service-key",
}));

const valid: SendEmailInput = {
  to: "reader@example.test",
  subject: "Council update",
  text: "The meeting record is available.\nThank you.",
};

beforeEach(async () => {
  state.mode = "sandbox";
  state.sender = "";
  vi.unstubAllGlobals();
  const { __resetEmailForTests } = await import("../src/server/admin/email");
  __resetEmailForTests();
  vi.stubEnv("LOCAL_ADMIN_SESSION_SECRET", "e".repeat(64));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("shared email sending boundary", () => {
  it.each([
    ["leading newline", "\nCouncil update"],
    ["trailing carriage return", "Council update\r"],
    ["embedded delete", "Council\u007fupdate"],
    ["embedded C1 control", "Council\u0085update"],
  ])("rejects a subject with %s before adding it to the outbox", async (_label, subject) => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const { sendEmail, listOutbox } = await import("../src/server/admin/email");
    const result = await sendEmail({ ...valid, subject });
    expect(result).toMatchObject({ ok: false, error: { code: "invalid_input" } });
    expect(listOutbox()).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("rejects recipient control characters before whitespace normalization", async () => {
    const { sendEmail, listOutbox } = await import("../src/server/admin/email");
    expect(await sendEmail({ ...valid, to: "reader@example.test\r\n" })).toMatchObject({
      ok: false,
      error: { code: "invalid_input" },
    });
    expect(listOutbox()).toEqual([]);
  });

  it.each([null, { ...valid, subject: 42 }, { ...valid, text: null }])(
    "returns an input error for malformed runtime input instead of throwing",
    async (input) => {
      const { sendEmail } = await import("../src/server/admin/email");
      await expect(sendEmail(input as unknown as SendEmailInput)).resolves.toMatchObject({
        ok: false,
        error: { code: "invalid_input" },
      });
    },
  );

  it.each(["", "not-an-address", "council@example.test\r\n", "council\u007f@example.test"])(
    "rejects an invalid persisted sender before provider delivery",
    async (sender) => {
      state.mode = "live";
      state.sender = sender;
      const { deriveEmailKey, encryptEmailKey } = await import(
        "../src/server/admin/account-crypto"
      );
      const secret = encryptEmailKey("re_fake_boundary_key", deriveEmailKey("e".repeat(64))!);
      const fetchSpy = vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method !== "GET") throw new Error("Only mocked settings reads are allowed");
        const rows = url.includes("admin_secrets") ? [secret] : [{ email_from: state.sender }];
        return new Response(JSON.stringify(rows), { status: 200 });
      });
      vi.stubGlobal("fetch", fetchSpy);
      const { sendEmail, listOutbox } = await import("../src/server/admin/email");
      expect(await sendEmail(valid)).toMatchObject({
        ok: false,
        error: { code: "invalid_input", message: "Email sender is invalid." },
      });
      expect(listOutbox()).toEqual([]);
      expect(fetchSpy.mock.calls.every(([, init]) => init?.method === "GET")).toBe(true);
    },
  );

  it("preserves ordinary whitespace, inline tabs and body newlines in sandbox previews", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const { sendEmail, listOutbox, EMAIL_FROM_FALLBACK } = await import(
      "../src/server/admin/email"
    );
    expect(
      await sendEmail({ ...valid, to: " reader@example.test ", subject: " Council\tupdate " }),
    ).toMatchObject({ ok: true, mode: "sandbox", data: { testMode: true } });
    expect(listOutbox()).toMatchObject([
      {
        to: valid.to,
        subject: "Council\tupdate",
        text: valid.text,
        from: EMAIL_FROM_FALLBACK,
      },
    ]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
