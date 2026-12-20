import { beforeEach, describe, expect, it, vi } from "vitest";
import { replyToMessageAction } from "../src/server/admin/actions/email";

const { sendEmail, appendAudit } = vi.hoisted(() => ({
  sendEmail: vi.fn(),
  appendAudit: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/server/admin/permissions", () => ({
  getAdminAccess: async () => ({ isSuperAdmin: true }),
}));
vi.mock("@/server/admin/guard", () => ({
  guardMutation: async () => ({ ok: true, data: { actor: "admin@example.test" } }),
}));
vi.mock("@/server/admin/message-contacts", () => ({
  getMessageContact: async () => "student@example.test",
}));
vi.mock("@/server/admin/get-store", () => ({ getAdminStore: () => ({ appendAudit }) }));
vi.mock("@/server/admin/email", () => ({
  getEmailSettings: async () => ({ allowEmailReplies: true }),
  sendEmail,
}));

function reply() {
  const form = new FormData();
  form.set("id", "FB-MSG");
  form.set("subject", "Council update");
  form.set("body", "Your question has been answered.");
  return replyToMessageAction(null, form);
}

describe("reply delivery and its History entry", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it.each([
    { mode: "live", testMode: false },
    { mode: "sandbox", testMode: true },
  ] as const)("preserves the $mode send result when History fails", async ({ mode, testMode }) => {
    sendEmail.mockResolvedValue({ ok: true, mode, data: { testMode } });
    appendAudit.mockRejectedValue(new Error("History unavailable"));

    expect(await reply()).toEqual({ ok: true, mode, data: { testMode, historyRecorded: false } });
    expect(sendEmail).toHaveBeenCalledOnce();
    expect(appendAudit).toHaveBeenCalledOnce();
  });

  it("confirms when both the fake send and History write succeed", async () => {
    sendEmail.mockResolvedValue({ ok: true, mode: "live", data: { testMode: false } });
    appendAudit.mockResolvedValue(undefined);

    expect(await reply()).toEqual({
      ok: true,
      mode: "live",
      data: { testMode: false, historyRecorded: true },
    });
    expect(sendEmail).toHaveBeenCalledOnce();
    expect(appendAudit).toHaveBeenCalledOnce();
  });

  it("returns a rejected send without writing a History entry", async () => {
    const rejected = { ok: false, error: { code: "invalid_input", message: "Reply rejected." } };
    sendEmail.mockResolvedValue(rejected);

    expect(await reply()).toEqual(rejected);
    expect(sendEmail).toHaveBeenCalledOnce();
    expect(appendAudit).not.toHaveBeenCalled();
  });
});
