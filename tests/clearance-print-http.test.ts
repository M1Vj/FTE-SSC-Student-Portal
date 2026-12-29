import { it, expect, vi, afterEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
vi.mock("server-only", () => ({}));
import { clearancePrintHttpResponse } from "../src/server/clearance/print-http";
import type { OfficerHttpDependencies } from "../src/server/clearance/officer-http-host";
import { ClearanceAccessError } from "../src/server/clearance/access";
const h = vi.hoisted(() => ({ runtime: vi.fn(), session: vi.fn(), enabled: vi.fn() }));
vi.mock("../src/server/clearance/installed-runtime", () => ({
  officerRuntime: h.runtime,
  clearanceReleaseAvailable: h.enabled,
}));
vi.mock("../src/server/clearance/runtime-guard", () => ({
  readClearanceOfficerSession: h.session,
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw Error("not-found");
  },
}));
import {
  DELETE,
  GET,
  HEAD,
  OPTIONS,
  PATCH,
  POST,
  PUT,
} from "../app/api/admin/clearance/print/route";
import Page from "../app/(clearance-print)/admin/clearance/print/[caseId]/page";
import PrintNotFound from "../app/(clearance-print)/admin/clearance/print/[caseId]/not-found";
const caseId = "00000000-0000-4000-8000-000000000001";
const request = (
  input: unknown = { caseId, afterCaseId: null },
  method = "POST",
  type = "application/json",
) =>
  new Request("https://synthetic.test/api/admin/clearance/print", {
    method,
    headers: { "content-type": type },
    ...(method === "GET" ? {} : { body: JSON.stringify(input) }),
  });
function fixture() {
  const onPrint = vi.fn(async () => ({ caseId }));
  const open = vi.fn(async () => ({
    sessionKey: "a".repeat(64),
    onPrint,
  })) as unknown as OfficerHttpDependencies["open"];
  const guard = vi.fn(async () => {});
  return { onPrint, open, guard };
}
afterEach(() => vi.clearAllMocks());
it("authorizes before parsing and opens only the selected read-only page", async () => {
  const f = fixture(),
    r = await clearancePrintHttpResponse(request(), f);
  expect(r.status).toBe(200);
  expect(f.guard).toHaveBeenCalledTimes(1);
  expect(f.open).toHaveBeenCalledWith(expect.any(Request), {
    loadInitialCases: false,
  });
  expect(f.onPrint).toHaveBeenCalledExactlyOnceWith(caseId);
  expect(r.headers.get("cache-control")).toBe("private, no-store");
  expect(r.headers.get("referrer-policy")).toBe("no-referrer");
  expect(r.headers.get("x-robots-tag")).toBe("noindex, nofollow");
  const next = fixture();
  await clearancePrintHttpResponse(request({ caseId, afterCaseId: caseId }), next);
  expect(next.open).toHaveBeenCalledWith(expect.any(Request), {
    loadInitialCases: false,
    afterCaseId: caseId,
  });
});
it.each([
  null,
  [],
  {},
  { caseId },
  { caseId, afterCaseId: "bad" },
  { caseId, afterCaseId: null, student: { name: "FORGED" } },
  { caseId, afterCaseId: null, scope: { termId: "foreign" } },
  { caseId: "../foreign", afterCaseId: null },
])("rejects malformed/client-owned print input %j", async (input) => {
  const f = fixture();
  expect((await clearancePrintHttpResponse(request(input), f)).status).toBe(400);
  expect(f.open).not.toHaveBeenCalled();
});
it.each([401, 403, 503] as const)(
  "redacts guard failure %s without reading a case",
  async (status) => {
    const f = fixture();
    f.guard.mockRejectedValue(new ClearanceAccessError(status));
    const response = await clearancePrintHttpResponse(request(), f);
    expect(response.status).toBe(status);
    expect(f.open).not.toHaveBeenCalled();
    expect(JSON.stringify(await response.json())).not.toContain(caseId);
  },
);
it("rejects GET, wrong media type and oversized input without a print read", async () => {
  const f = fixture();
  expect((await clearancePrintHttpResponse(request(undefined, "GET"), f)).status).toBe(405);
  expect(
    (await clearancePrintHttpResponse(request(undefined, "POST", "text/plain"), f)).status,
  ).toBe(415);
  expect(
    (await clearancePrintHttpResponse(request({ caseId: "x".repeat(3000), afterCaseId: null }), f))
      .status,
  ).toBe(400);
  expect(f.open).not.toHaveBeenCalled();
});
it("mounted route fails closed when disabled or runtime is unavailable and rejects non-POST methods with 405 privacy headers", async () => {
  for (const [method, handler] of [
    ["GET", GET],
    ["HEAD", HEAD],
    ["PUT", PUT],
    ["PATCH", PATCH],
    ["DELETE", DELETE],
    ["OPTIONS", OPTIONS],
  ] as const) {
    const response = await handler();
    expect(response.status, method).toBe(405);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(response.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(await response.json()).toEqual({ error: "Method not allowed." });
  }
  h.runtime.mockReturnValue(null);
  const disabled = await POST(request());
  expect(disabled.status).toBe(503);
  expect(disabled.headers.get("cache-control")).toBe("private, no-store");
  expect(disabled.headers.get("referrer-policy")).toBe("no-referrer");
  expect(disabled.headers.get("x-robots-tag")).toBe("noindex, nofollow");
  h.runtime.mockImplementation(() => {
    throw Error("PRIVATE connection string");
  });
  const r = await POST(request());
  expect(r.status).toBe(503);
  expect(await r.text()).not.toContain("PRIVATE");
});
it("mounted route delegates only to the fixed print reader", async () => {
  const print = vi.fn(async () => Response.json({ test: "read" })),
    handle = vi.fn();
  h.runtime.mockReturnValue({ print, handle });
  expect((await POST(request())).status).toBe(200);
  expect(print).toHaveBeenCalledTimes(1);
  expect(handle).not.toHaveBeenCalled();
});
it("dedicated page requires release and an existing officer session before returning a view", async () => {
  const props = { params: Promise.resolve({ caseId }), searchParams: Promise.resolve({}) };
  h.enabled.mockReturnValue(false);
  await expect(Page(props)).rejects.toThrow("not-found");
  expect(h.session).not.toHaveBeenCalled();
  h.enabled.mockReturnValue(true);
  h.session.mockResolvedValue(null);
  await expect(Page(props)).rejects.toThrow("not-found");
  h.session.mockResolvedValue({ subject: "officer:synthetic", officerEpoch: 1 });
  const page = await Page(props);
  expect(page.props).toEqual({ caseId, afterCaseId: null });
  await expect(
    Page({ ...props, searchParams: Promise.resolve({ afterCaseId: [caseId] }) }),
  ).rejects.toThrow("not-found");
});
it("renders only fixed recovery links in the print not-found view", () => {
  const html = renderToStaticMarkup(PrintNotFound());
  expect(html).toContain("Clearance print view unavailable");
  expect(html).toContain(
    "Return to Clearance to check another record, or ask a clearance officer for assistance.",
  );
  expect(html).toContain('href="/admin/clearance">Return to Clearance');
  expect(html).toContain('href="/">Back to home');
  expect(html).not.toContain(caseId);
  expect(h.enabled).not.toHaveBeenCalled();
  expect(h.session).not.toHaveBeenCalled();
});
