import { expect, it, vi } from "vitest";
import { createOfficerHttpClient } from "../src/components/admin/clearance/officer-http-client";
import type { OfficerBootstrap } from "../src/server/clearance/officer-http-host";
const bootstrap: OfficerBootstrap = {
  sessionKey: "session",
  initialCases: [],
  termLabel: "Term",
  templateLabel: "Template",
  unavailableCaseCount: 0,
  afterCaseId: null,
  pageInfo: { pageSize: 25, hasMore: false, nextCursor: null },
};
const pending = {
  caseId: "case",
  status: "pending",
  requestId: "request",
  expectedVersion: 1,
  observedVersion: 1,
  createdAt: "2026-11-09T00:00:00Z",
};
const request = {
  caseId: "case",
  requestId: "request",
  expectedVersion: 1,
  reason: "Interrupted save",
  confirmed: true as const,
};
const cancelled = {
  caseId: "case",
  requestId: "request",
  status: "cancelled",
  observedVersion: 1,
  reloadRequired: true,
  automaticRetryAllowed: false,
};
function client(result: unknown, sessionKey = "session") {
  const send = vi.fn(async () => new Response(JSON.stringify({ sessionKey, result })));
  return { send, api: createOfficerHttpClient("/clearance", bootstrap, send) };
}
it("sends one explicit inspect/cancel command with the bound session", async () => {
  const c = client(pending);
  await expect(c.api.onInspectResolution!("case")).resolves.toEqual(pending);
  expect(
    JSON.parse((c.send.mock.calls[0] as unknown as [string, RequestInit])[1].body as string),
  ).toMatchObject({ action: "inspect_resolution", caseId: "case", sessionKey: "session" });
  const d = client(cancelled);
  await expect(d.api.onCancelPending!(request)).resolves.toEqual(cancelled);
  expect(d.send).toHaveBeenCalledTimes(1);
});
it.each([
  { ...pending, caseId: "other" },
  { ...pending, expectedVersion: -1 },
  { ...pending, observedVersion: 0 },
  { ...pending, createdAt: "invalid" },
  { ...pending, requestId: "" },
  { ...pending, status: "cancelled" },
])("rejects malformed inspection %#", async (value) => {
  const c = client(value);
  await expect(c.api.onInspectResolution!("case")).rejects.toThrow();
  expect(c.send).toHaveBeenCalledTimes(1);
});
it.each([
  { ...cancelled, caseId: "other" },
  { ...cancelled, requestId: "other" },
  { ...cancelled, reloadRequired: false },
  { ...cancelled, automaticRetryAllowed: true },
  { ...cancelled, observedVersion: 0 },
  { ...cancelled, status: "pending" },
])("rejects malformed cancellation without retry %#", async (value) => {
  const c = client(value);
  await expect(c.api.onCancelPending!(request)).rejects.toThrow();
  expect(c.send).toHaveBeenCalledTimes(1);
});
it("rejects lost and wrong-session responses without replay", async () => {
  const send = vi.fn(async () => {
    throw Error("Lost");
  });
  const api = createOfficerHttpClient("/clearance", bootstrap, send);
  await expect(api.onCancelPending!(request)).rejects.toThrow();
  expect(send).toHaveBeenCalledTimes(1);
  await expect(client(cancelled, "other").api.onCancelPending!(request)).rejects.toThrow();
});
it.each([
  { ...pending, observedVersion: 2 },
  { ...pending, requestId: "x".repeat(129) },
  { ...pending, requestId: "request\u0000" },
  { ...pending, requestId: "request\u200b" },
  { ...pending, createdAt: " ".repeat(65) + pending.createdAt },
  { ...pending, extra: true },
  { caseId: "case", status: "clear", observedVersion: 1, extra: true },
])("rejects noncanonical or expanded inspection envelopes %#", async (value) => {
  const c = client(value);
  await expect(c.api.onInspectResolution!("case")).rejects.toThrow();
  expect(c.send).toHaveBeenCalledTimes(1);
});
it.each([
  { ...cancelled, status: "committed" },
  { ...cancelled, extra: true },
])("rejects expanded or unadvanced committed cancellation envelopes %#", async (value) => {
  const c = client(value);
  await expect(c.api.onCancelPending!(request)).rejects.toThrow();
  expect(c.send).toHaveBeenCalledTimes(1);
});
it("accepts a committed result only after the original version advanced", async () => {
  const value = { ...cancelled, status: "committed", observedVersion: 2 };
  await expect(client(value).api.onCancelPending!(request)).resolves.toEqual(value);
});
