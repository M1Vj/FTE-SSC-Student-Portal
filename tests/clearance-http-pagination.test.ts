import { it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
import {
  officerHttpResponse,
  type OfficerBootstrap,
} from "../src/server/clearance/officer-http-host";
import { openOfficerApplication } from "../src/server/clearance/officer-application";
import { createOfficerHttpClient } from "../src/components/admin/clearance/officer-http-client";
import { fixture, manual } from "./fixtures/officer-application-fixture";
const cursor = "00000000-0000-4000-8000-000000000001";
const scope = {
  termId: "term",
  templateId: "template",
  templateRevision: 1,
  termLabel: "Synthetic",
  templateLabel: "Synthetic",
  role: "finance",
};
function setup() {
  const f = fixture();
  const open = vi.fn(
    async (_request: Request, options: { loadInitialCases: boolean; afterCaseId?: string }) => ({
      ...(await openOfficerApplication(scope, f.deps, options)),
      pageInfo: {
        pageSize: 25 as const,
        nextCursor: options.afterCaseId ? null : cursor,
        hasMore: !options.afterCaseId,
      },
    }),
  );
  const send = vi.fn(async (_url: unknown, init?: RequestInit) =>
    officerHttpResponse(new Request("https://test.example/clearance", { ...init }), {
      guard: async () => {},
      open,
    }),
  ) as unknown as typeof fetch;
  const bootstrap = async () =>
    (
      await (
        await send("/clearance", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "bootstrap" }),
        })
      ).json()
    ).result as OfficerBootstrap;
  return { ...f, open, send, bootstrap };
}
it("loads explicit next and previous pages and forwards page scope on reads/saves", async () => {
  const h = setup(),
    first = await h.bootstrap();
  expect(first.pageInfo.hasMore).toBe(true);
  const client = createOfficerHttpClient("/clearance", first, h.send);
  const next = await client.loadPage(cursor);
  expect(next.afterCaseId).toBe(cursor);
  expect(next.pageInfo.hasMore).toBe(false);
  const second = createOfficerHttpClient("/clearance", next, h.send);
  await second.onInspectFence(next.initialCases[0].id);
  await second.onVerifyManual!(manual(next.initialCases[0]));
  expect(h.open.mock.calls.at(-1)?.[1]).toEqual({
    loadInitialCases: false,
    afterCaseId: cursor,
  });
  expect((await second.loadPage(null)).afterCaseId).toBeNull();
});
it("stale session cannot load another page", async () => {
  const h = setup(),
    first = await h.bootstrap();
  h.setSession({ subject: "officer:synthetic", officerEpoch: 2 });
  await expect(
    createOfficerHttpClient("/clearance", first, h.send).loadPage(cursor),
  ).rejects.toThrow();
  expect(h.commits()).toBe(0);
});
it("rejects malformed cursors before opening and rejects oversized bootstrap", async () => {
  const h = setup(),
    first = await h.bootstrap();
  h.open.mockClear();
  const response = await h.send("/clearance", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      action: "page",
      sessionKey: first.sessionKey,
      afterCaseId: "invalid",
    }),
  });
  expect(response.status).toBe(400);
  expect(h.open).not.toHaveBeenCalled();
  const base = await openOfficerApplication(scope, h.deps);
  h.open.mockResolvedValueOnce({
    ...base,
    initialCases: Array(26).fill(base.initialCases[0]),
    pageInfo: { pageSize: 25, nextCursor: null, hasMore: false },
  });
  await expect(
    createOfficerHttpClient("/clearance", first, h.send).loadPage(null),
  ).rejects.toThrow();
});
it("page network failure does not retry and stale response is rejected", async () => {
  const h = setup(),
    first = await h.bootstrap();
  const send = vi.fn(async () => {
    throw Error("lost");
  }) as unknown as typeof fetch;
  await expect(
    createOfficerHttpClient("/clearance", first, send).loadPage(cursor),
  ).rejects.toThrow();
  expect(send).toHaveBeenCalledTimes(1);
  const foreign = vi.fn(async () =>
    Response.json({ sessionKey: "b".repeat(64), result: first }),
  ) as unknown as typeof fetch;
  await expect(
    createOfficerHttpClient("/clearance", first, foreign).loadPage(cursor),
  ).rejects.toThrow();
});
