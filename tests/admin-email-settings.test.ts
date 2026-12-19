import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  updateTag: vi.fn(),
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, set: vi.fn(), delete: vi.fn() }),
  headers: async () => ({ get: () => null }),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));
vi.mock("@/server/admin/permissions", async (importOriginal) => {
  const mod = await importOriginal<typeof import("../src/server/admin/permissions")>();
  return {
    ...mod,
    getAdminAccess: async () => ({
      isSuperAdmin: true,
      sections: [
        "dashboard",
        "messages",
        "projects",
        "finances",
        "records",
        "meetings",
        "officers",
        "settings",
      ],
      email: "admin@example.test",
      displayName: "admin",
    }),
  };
});
vi.mock("@/server/admin/guard", () => ({
  guardMutation: async () => ({
    ok: true as const,
    mode: "sandbox" as const,
    data: { actor: "admin@example.test", requestId: "request-email-test" },
  }),
}));

const ctx = { actor: "admin@example.test", requestId: "request-email-test" };
const LIVE_KEY = "re_live_abcdef1234";

process.env.LOCAL_ADMIN_SESSION_SECRET = "e".repeat(64);

beforeEach(async () => {
  Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
  const { __resetEmailForTests } = await import("../src/server/admin/email");
  __resetEmailForTests();
  const { __resetFeedbackContactsForTests } = await import("../src/server/admin/feedback");
  __resetFeedbackContactsForTests();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("council email settings", () => {
  it("defaults to showing the public email field", async () => {
    const { getEmailSettings } = await import("../src/server/admin/email");
    const current = await getEmailSettings();
    expect(current.askEmailOnFeedback).toBe(true);
    expect(current.notifyOnFeedback).toBe(false);
    expect(current.keyConfigured).toBe(false);
    expect(current.keyLast4).toBe("");
  });

  it("never exposes the provider key", async () => {
    const { getEmailSettings, saveEmailSettings } = await import("../src/server/admin/email");
    const saved = await saveEmailSettings(
      { emailFrom: "council@vsu.edu.ph", emailNotifyTo: ["board@vsu.edu.ph"] },
      LIVE_KEY,
      ctx,
    );
    expect(saved.ok).toBe(true);
    const current = await getEmailSettings();
    expect(current.keyConfigured).toBe(true);
    expect(current.keyLast4).toBe("1234");
    expect(JSON.stringify(current)).not.toContain(LIVE_KEY);
    expect(JSON.stringify(saved)).not.toContain(LIVE_KEY);
  });

  it("keeps the stored key when the key field is empty", async () => {
    const { getEmailSettings, saveEmailSettings } = await import("../src/server/admin/email");
    await saveEmailSettings({ emailFrom: "council@vsu.edu.ph" }, LIVE_KEY, ctx);
    const kept = await saveEmailSettings({ notifyOnFeedback: true }, undefined, ctx);
    expect(kept.ok).toBe(true);
    expect((await getEmailSettings()).keyLast4).toBe("1234");
  });

  it("rejects an invalid key and sender address", async () => {
    const { saveEmailSettings } = await import("../src/server/admin/email");
    const badKey = await saveEmailSettings({}, "x", ctx);
    expect(badKey.ok).toBe(false);
    const badFrom = await saveEmailSettings({ emailFrom: "not-an-email" }, undefined, ctx);
    expect(badFrom.ok).toBe(false);
  });
});

describe("email encryption at rest", () => {
  it("round-trips through AES-256-GCM and hides the plaintext", async () => {
    const { deriveEmailKey, decryptEmailKey, encryptEmailKey } = await import(
      "../src/server/admin/account-crypto"
    );
    const derived = deriveEmailKey("e".repeat(64));
    expect(derived).not.toBeNull();
    if (!derived) return;
    const encrypted = encryptEmailKey(LIVE_KEY, derived);
    expect(encrypted).not.toBeNull();
    if (!encrypted) return;
    expect(JSON.stringify(encrypted)).not.toContain(LIVE_KEY);
    expect(decryptEmailKey(encrypted, derived)).toBe(LIVE_KEY);
    const wrongKey = deriveEmailKey("f".repeat(64));
    expect(wrongKey).not.toBeNull();
    if (!wrongKey) return;
    expect(decryptEmailKey(encrypted, wrongKey)).toBeNull();
  });
});

describe("sandbox outbox and replies", () => {
  it("never calls fetch in test mode and records the outbox", async () => {
    const fetchSpy = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchSpy);
    const { getEmailSettings, saveEmailSettings, sendEmail } = await import(
      "../src/server/admin/email"
    );
    await saveEmailSettings(
      { emailFrom: "council@vsu.edu.ph", emailNotifyTo: ["board@vsu.edu.ph"] },
      LIVE_KEY,
      ctx,
    );
    expect((await getEmailSettings()).emailFrom).toBe("council@vsu.edu.ph");
    const sent = await sendEmail({ to: "board@vsu.edu.ph", subject: "T", text: "B" });
    expect(sent.ok).toBe(true);
    if (sent.ok) expect(sent.data.testMode).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
    const { listOutbox } = await import("../src/server/admin/email");
    expect(listOutbox()).toHaveLength(1);
  });

  it("replies by email and records reply history", async () => {
    const { getAdminStore } = await import("../src/server/admin/get-store");
    const { saveEmailSettings } = await import("../src/server/admin/email");
    await saveEmailSettings(
      { emailFrom: "council@vsu.edu.ph", allowEmailReplies: true },
      LIVE_KEY,
      ctx,
    );
    const store = getAdminStore();
    const created = await store.submitFeedback({
      topic: "Funds",
      message: "Please add CSV",
      email: "student@vsu.edu.ph",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const { replyToMessageAction } = await import("../src/server/admin/actions/email");
    const form = new FormData();
    form.set("id", created.data.id);
    form.set("subject", "Re: Funds");
    form.set("body", "CSV export is on the way.");
    const replied = await replyToMessageAction(null, form);
    expect(replied.ok).toBe(true);
    const { listOutbox } = await import("../src/server/admin/email");
    expect(listOutbox().at(-1)?.to).toBe("student@vsu.edu.ph");
    const events = await store.listEntityHistory("message", created.data.id);
    expect(events.some((entry) => entry.label === "Replied by email")).toBe(true);
  });

  it("refuses replies without a sender email or permission", async () => {
    const { getAdminStore } = await import("../src/server/admin/get-store");
    const { saveEmailSettings } = await import("../src/server/admin/email");
    await saveEmailSettings({ emailFrom: "council@vsu.edu.ph" }, LIVE_KEY, ctx);
    const store = getAdminStore();
    const created = await store.submitFeedback({ topic: "Funds", message: "No email here" });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const { replyToMessageAction } = await import("../src/server/admin/actions/email");
    const form = new FormData();
    form.set("id", created.data.id);
    form.set("subject", "Re: Funds");
    form.set("body", "Hello.");
    const refused = await replyToMessageAction(null, form);
    expect(refused.ok).toBe(false);
  });
});
