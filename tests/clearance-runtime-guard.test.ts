import { expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({
  session: vi.fn(),
  allowed: vi.fn(() => true),
  write: vi.fn(() => true),
}));
vi.mock("../src/server/clearance/operator-session", () => ({
  readClearanceOperatorSession: m.session,
}));
vi.mock("../src/lib/auth/local-auth", () => ({
  allowedRequestOriginForAccount: m.allowed,
  consumeWriteAttempt: m.write,
  isLoopbackSameOrigin: () => false,
  readAdminAccounts: () => [{ universal: false }],
}));
vi.mock("../src/lib/auth/request-origin", () => ({ isAllowedRequestOrigin: m.allowed }));
import {
  guardClearanceRequest,
  readClearanceOfficerSession,
} from "../src/server/clearance/runtime-guard";
it("uses the existing durable officer and primary session reader", async () => {
  m.session.mockResolvedValue(null);
  expect(await readClearanceOfficerSession()).toBeNull();
  m.session.mockResolvedValue({ subject: "officer:guard-test", officerEpoch: 1 });
  expect((await readClearanceOfficerSession())?.subject).toBe("officer:guard-test");
  m.session.mockResolvedValue({ subject: "primary:guard-test", primaryEpoch: 1 });
  expect((await readClearanceOfficerSession())?.subject).toBe("primary:guard-test");
});
it("read restore does not consume write budget and duplicate guards charge one write", async () => {
  m.session.mockResolvedValue({ subject: "officer:guard-test", officerEpoch: 1 });
  m.write.mockClear();
  for (let i = 0; i < 100; i++) await guardClearanceRequest(new Request("https://example.test"));
  expect(m.write).not.toHaveBeenCalled();
  const r = new Request("https://example.test");
  await guardClearanceRequest(r, true);
  await guardClearanceRequest(r, true);
  expect(m.write).toHaveBeenCalledTimes(1);
});
it("origin denial and session revocation fail even after earlier guard", async () => {
  const r = new Request("https://example.test");
  m.session.mockResolvedValue({ subject: "officer:guard-test", officerEpoch: 1 });
  m.allowed.mockReturnValue(false);
  await expect(guardClearanceRequest(r)).rejects.toThrow();
  m.allowed.mockReturnValue(true);
  await guardClearanceRequest(r);
  m.session.mockResolvedValue(null);
  await expect(guardClearanceRequest(r, true)).rejects.toThrow();
});
