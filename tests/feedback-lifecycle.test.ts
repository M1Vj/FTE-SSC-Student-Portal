import { beforeEach, expect, it, vi } from "vitest";
import { feedbackOutcome } from "@/components/public/feedback-submission";

const mocks = vi.hoisted(() => ({
  callbacks: [] as (() => unknown)[],
  settings: vi.fn(),
  send: vi.fn(),
  save: vi.fn(),
  warn: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: (callback: () => unknown) => mocks.callbacks.push(callback),
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/server/admin/get-store", () => ({
  getAdminStore: () => ({ submitFeedback: mocks.save }),
}));
vi.mock("@/server/admin/email", () => ({
  getEmailSettings: mocks.settings,
  sendEmail: mocks.send,
}));
vi.mock("@/lib/logger", () => ({ logger: { warn: mocks.warn } }));

const message = { id: "FB-test", sender: "Anonymous", topic: "Funds", message: "Test feedback" };
const request = (body: unknown = { topic: "Funds", message: "Test feedback" }) =>
  new Request("http://localhost:3002/api/feedback", {
    method: "POST",
    body: JSON.stringify(body),
  });

beforeEach(async () => {
  vi.resetAllMocks();
  mocks.callbacks.length = 0;
  mocks.save.mockResolvedValue({ ok: true, data: message });
  mocks.settings.mockResolvedValue({
    notifyOnFeedback: true,
    emailNotifyTo: ["board@example.test"],
  });
  mocks.send.mockResolvedValue({ ok: true });
  const { __resetFeedbackThrottleForTests } = await import("@/server/admin/feedback");
  __resetFeedbackThrottleForTests();
});

it("returns 201 before settings/send and keeps the registered callback pending until both settle", async () => {
  const settings = Promise.withResolvers<{ notifyOnFeedback: boolean; emailNotifyTo: string[] }>();
  const send = Promise.withResolvers<{ ok: boolean }>();
  mocks.settings.mockReturnValue(settings.promise);
  mocks.send.mockReturnValue(send.promise);
  const { POST } = await import("../app/api/feedback/route");
  const receipt = await POST(request());
  expect(receipt.status).toBe(201);
  expect(await feedbackOutcome(receipt)).toBe("sent");
  expect(mocks.callbacks).toHaveLength(1);
  expect(mocks.settings).not.toHaveBeenCalled();
  let settled = false;
  const work = mocks.callbacks[0]();
  expect(work).toBeInstanceOf(Promise);
  const lifetime = Promise.resolve(work).then(() => {
    settled = true;
  });
  await Promise.resolve();
  expect(settled).toBe(false);
  settings.resolve({ notifyOnFeedback: true, emailNotifyTo: ["board@example.test"] });
  await vi.waitFor(() => expect(mocks.send).toHaveBeenCalledOnce());
  expect(settled).toBe(false);
  send.resolve({ ok: true });
  await lifetime;
  expect(settled).toBe(true);
});

it.each(["settings", "send"] as const)("catches and logs rejected %s work", async (stage) => {
  mocks[stage].mockRejectedValue(new Error("synthetic failure"));
  const { notifyFeedbackReceived } = await import("@/server/admin/feedback");
  const work = notifyFeedbackReceived(message as Parameters<typeof notifyFeedbackReceived>[0]);
  expect(work).toBeInstanceOf(Promise);
  await expect(work).resolves.toBeUndefined();
  expect(mocks.warn).toHaveBeenCalledWith("feedback_notify_failed", {});
});

it("does not send when notifications are disabled", async () => {
  mocks.settings.mockResolvedValue({
    notifyOnFeedback: false,
    emailNotifyTo: ["board@example.test"],
  });
  const { POST } = await import("../app/api/feedback/route");
  await POST(request());
  expect(mocks.callbacks).toHaveLength(1);
  await mocks.callbacks[0]();
  expect(mocks.send).not.toHaveBeenCalled();
});

it.each([
  { topic: "Funds", message: "Test feedback", website: "spam" },
  { topic: "Funds", message: "" },
])("does not schedule notification for honeypot or invalid submissions: %j", async (body) => {
  const { POST } = await import("../app/api/feedback/route");
  await POST(request(body));
  expect(mocks.callbacks).toHaveLength(0);
});

it("does not schedule after an unsuccessful save or throttle rejection", async () => {
  mocks.save.mockResolvedValue({ ok: false, error: { code: "upstream_error" } });
  const { POST } = await import("../app/api/feedback/route");
  expect((await POST(request())).status).toBe(503);
  const { checkFeedbackRate } = await import("@/server/admin/feedback");
  for (let i = 0; i < 300; i++) checkFeedbackRate("direct");
  expect((await POST(request())).status).toBe(429);
  expect(mocks.callbacks).toHaveLength(0);
});
