import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const settings = vi.hoisted(() => ({ configured: true, service: true, unexpected: false }));
const privateValue = "SEEDED-PRIVATE-PAYER-payer@example.invalid-TOKEN";
vi.mock("../src/lib/supabase/env", () => ({
  getSupabaseEnv: () => {
    if (settings.unexpected) throw new Error("SEEDED-PRIVATE-PAYER-payer@example.invalid-TOKEN");
    return settings.configured
      ? { url: "https://seeded-private-host.invalid", anonKey: "SEEDED-ANON" }
      : null;
  },
  hasAnySupabaseConfiguration: () => settings.configured,
}));
vi.mock("../src/lib/supabase/service-role", () => ({
  readServiceRoleKey: () => (settings.service ? "SEEDED-SERVICE-SECRET" : null),
}));

import PaymentsPage from "../app/(site)/pay/page";
import { listPayables, paymentRemote } from "../src/server/payments/store";
import { paymentFixtures } from "../src/domain/payments-fixture";

const mockFetch = vi.fn();
let errors: ReturnType<typeof vi.spyOn>;
let warnings: ReturnType<typeof vi.spyOn>;
let logs: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  settings.configured = true;
  settings.service = true;
  settings.unexpected = false;
  vi.stubEnv("NODE_ENV", "production");
  vi.stubGlobal("fetch", mockFetch);
  mockFetch.mockReset();
  errors = vi.spyOn(console, "error").mockImplementation(() => {});
  warnings = vi.spyOn(console, "warn").mockImplementation(() => {});
  logs = vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  const calls = [...errors.mock.calls, ...warnings.mock.calls, ...logs.mock.calls];
  try {
    const serialized = JSON.stringify(calls);
    for (const seed of [
      privateValue,
      "SEEDED-ANON",
      "SEEDED-SERVICE-SECRET",
      "seeded-private-host",
    ])
      expect(serialized).not.toContain(seed);
    for (const call of calls) for (const value of call) expect(value).not.toBeInstanceOf(Error);
    expect(warnings).not.toHaveBeenCalled();
    expect(logs).not.toHaveBeenCalled();
  } finally {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});

async function expectUnavailable(diagnostic: Record<string, unknown>) {
  const page = await PaymentsPage();
  expect(page.props.children[2]?.props).toMatchObject({
    href: "/pay/status",
    prefetch: false,
    children: "Already submitted? Check payment status",
  });
  expect(page.props.children[0].props.children).toBe("Couldn’t load open collections");
  expect(page.props.children[1].props.children).toBe(
    "If you need to start a new payment, try again later or contact the council.",
  );
  expect(errors.mock.calls).toEqual([["public_payables_read_failed", diagnostic]]);
}

describe("public payables diagnostics (synthetic configuration and mocked transport only)", () => {
  it.each(["public", "service"])(
    "Given missing %s configuration, when the page reads payables, then it logs config_missing without fetching",
    async (missing) => {
      if (missing === "public") settings.configured = false;
      else settings.service = false;
      await expectUnavailable({ reason: "config_missing" });
      expect(mockFetch).not.toHaveBeenCalled();
    },
  );

  it.each([
    [400, "42703"],
    [401, "PGRST301"],
    [403, "42501"],
    [404, "PGRST205"],
    [409, "42P01"],
    [500, "PGRST002"],
    [503, undefined],
  ])(
    "Given upstream HTTP %s, when the page reads payables, then it logs only status and an allowlisted code",
    async (status, code) => {
      mockFetch.mockResolvedValueOnce(
        Response.json(
          { code, message: privateValue, details: privateValue, hint: privateValue },
          { status, headers: { "x-private-header": privateValue } },
        ),
      );
      await expectUnavailable({ reason: "upstream_http", status, ...(code ? { code } : {}) });
      expect(mockFetch).toHaveBeenCalledTimes(1);
    },
  );

  it.each([privateValue, "PGRST999", "99999", "PGRST205\n" + privateValue, { code: privateValue }])(
    "Given an unapproved upstream code, when the page fails, then the code is omitted",
    async (code) => {
      mockFetch.mockResolvedValueOnce(
        Response.json({ code, message: privateValue }, { status: 500 }),
      );
      await expectUnavailable({ reason: "upstream_http", status: 500 });
    },
  );

  it("Given an HTML upstream error, when the page fails, then HTTP status survives without body text", async () => {
    mockFetch.mockResolvedValueOnce(new Response(privateValue, { status: 502 }));
    await expectUnavailable({ reason: "upstream_http", status: 502 });
  });

  it("Given a transport failure with private exception fields, when the page fails, then it logs only transport", async () => {
    const error = new Error(privateValue, { cause: { headers: privateValue } });
    error.stack = privateValue;
    mockFetch.mockRejectedValueOnce(error);
    await expectUnavailable({ reason: "transport" });
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it("Given malformed success JSON, when the page fails, then it logs only malformed", async () => {
    mockFetch.mockResolvedValueOnce(new Response(privateValue));
    await expectUnavailable({ reason: "malformed" });
  });

  it("Given an unexpected configuration exception, when the page fails, then it logs only unknown", async () => {
    settings.unexpected = true;
    await expectUnavailable({ reason: "unknown" });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("Given a filter failure, when the page catches it, then it logs only unknown", async () => {
    mockFetch.mockResolvedValueOnce(Response.json([{ config: null, privateValue }]));
    await expectUnavailable({ reason: "unknown" });
  });

  it("Given successful paginated reads, when payables load, then no failure diagnostic is emitted", async () => {
    const payable = paymentFixtures()[0];
    mockFetch
      .mockResolvedValueOnce(
        Response.json(Array.from({ length: 500 }, () => ({ config: payable }))),
      )
      .mockResolvedValueOnce(Response.json([{ config: payable }]));
    expect(await listPayables()).toHaveLength(501);
    expect(mockFetch.mock.calls[1][0]).toContain("offset=500");
    expect(errors).not.toHaveBeenCalled();
  });

  it("Given an officer write failure, when the adapter rejects, then no public-read log or extra body read occurs", async () => {
    const response = Response.json({ message: privateValue }, { status: 400 });
    const readBody = vi.spyOn(response, "json");
    mockFetch.mockResolvedValueOnce(response);
    await expect(
      paymentRemote("rpc/council_payment_update", { method: "POST" }),
    ).rejects.toMatchObject({
      status: 409,
      message:
        "This record changed or the collection is closed. Reload the page before trying again.",
    });
    expect(readBody).not.toHaveBeenCalled();
    expect(errors).not.toHaveBeenCalled();
  });
});
