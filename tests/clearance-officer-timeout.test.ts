import { act, createElement } from "react";
import { beforeAll, afterAll, beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import type { Root } from "react-dom/client";
vi.mock("server-only", () => ({}));
import { officerHttpResponse } from "../src/server/clearance/officer-http-host";
import { openOfficerApplication } from "../src/server/clearance/officer-application";
import { fixture, manual } from "./fixtures/officer-application-fixture";
import { createOfficerHttpClient } from "../src/components/admin/clearance/officer-http-client";
import type { OfficerBootstrap } from "../src/server/clearance/officer-http-host";
let dom: { window: Window & typeof globalThis },
  root: Root | null = null,
  container: HTMLDivElement;
let createRoot: typeof import("react-dom/client").createRoot;
let Application: typeof import("../src/components/admin/clearance/http-officer-application").HttpOfficerClearanceApplication;
const scope = {
  termId: "term",
  templateId: "template",
  templateRevision: 1,
  termLabel: "Synthetic",
  templateLabel: "Synthetic",
  role: "finance",
};
describe.skipIf(!process.env.CLEARANCE_JSDOM_MODULE)("mounted officer deadline recovery", () => {
  beforeAll(async () => {
    const path = process.env.CLEARANCE_JSDOM_MODULE!;
    const { JSDOM } = await import(/* @vite-ignore */ path);
    dom = new JSDOM("<!doctype html><html><body></body></html>", {
      url: "https://synthetic.invalid",
    });
    for (const key of [
      "window",
      "document",
      "navigator",
      "HTMLElement",
      "HTMLInputElement",
      "Event",
      "MouseEvent",
    ] as const)
      vi.stubGlobal(key, key === "window" ? dom.window : dom.window[key]);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("requestAnimationFrame", () => 1);
    ({ createRoot } = await import("react-dom/client"));
    ({ HttpOfficerClearanceApplication: Application } =
      await import("../src/components/admin/clearance/http-officer-application"));
  });
  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });
  afterEach(async () => {
    if (root) await act(async () => root!.unmount());
    root = null;
    container.remove();
    vi.useRealTimers();
  });
  afterAll(() => {
    dom.window.close();
    vi.unstubAllGlobals();
  });
  const buttons = () => Array.from(container.querySelectorAll("button"));
  const button = (label: string) => buttons().find((b) => b.textContent === label)!;
  const tick = async () => {
    for (let i = 0; i < 80; i++) await Promise.resolve();
  };
  async function mount(mode: "headers" | "body" | "reject") {
    const f = fixture();
    const handler = (body: unknown) =>
      officerHttpResponse(
        new Request("https://synthetic.invalid/clearance", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }),
        {
          guard: async () => {},
          open: (_req, opts) => openOfficerApplication(scope, f.deps, opts),
        },
      );
    let bootstrap = (await (await handler({ action: "bootstrap" })).json()).result;
    const seed = await handler({
      action: "verify_manual",
      sessionKey: bootstrap.sessionKey,
      request: manual(bootstrap.initialCases[0]),
    });
    expect(seed.ok).toBe(true);
    bootstrap = (await (await handler({ action: "bootstrap" })).json()).result;
    let release!: () => void, releaseResponse: Response | undefined;
    const actions: string[] = [];
    let saveSignal: AbortSignal | null | undefined;
    const send = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(init!.body as string);
      actions.push(body.action);
      const response = await handler(body);
      if (body.action === "sign") {
        saveSignal = init?.signal;
        releaseResponse = response;
        if (mode === "headers")
          return new Promise<Response>((resolve) => (release = () => resolve(response)));
        if (mode === "body")
          return {
            ok: true,
            json: () =>
              new Promise((resolve) => (release = async () => resolve(await response.json()))),
          } as Response;
        throw Error("Synthetic response lost after commit");
      }
      return response;
    });
    vi.stubGlobal("fetch", send);
    root = createRoot(container);
    await act(async () => {
      root!.render(createElement(Application, { endpoint: "/clearance", bootstrap }));
      await tick();
    });
    const checked = container.querySelector<HTMLInputElement>("footer input[type=checkbox]")!;
    expect(checked.disabled).toBe(false);
    await act(async () => checked.click());
    expect(button("Sign off").disabled).toBe(false);
    await act(async () => {
      button("Sign off").click();
      await tick();
    });
    expect(f.commits()).toBe(2);
    return {
      f,
      actions,
      send,
      saveSignal: () => saveSignal,
      release: async () => {
        expect(releaseResponse).toBeTruthy();
        await act(async () => {
          release();
          await tick();
        });
      },
    };
  }
  it.each(["headers", "body"] as const)(
    "stalled %s releases recovery without replay or accepting a late save",
    async (mode) => {
      const state = await mount(mode);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(14_999);
        await tick();
      });
      expect(container.querySelector("fieldset")!.disabled).toBe(true);
      expect(state.actions.filter((a) => a === "sign")).toHaveLength(1);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
        await tick();
      });
      expect(
        container.querySelector('[aria-label="Clearance workspace"]')!.getAttribute("aria-busy"),
      ).toBe("false");
      expect(state.saveSignal()?.aborted).toBe(true);
      expect(container.querySelector("fieldset")!.disabled).toBe(false);
      expect(button("Check original save").disabled).toBe(false);
      expect(button("Sign off").disabled).toBe(true);
      expect(buttons().find((b) => b.textContent?.includes("Synthetic two"))!.disabled).toBe(false);
      expect(container.textContent).toContain("Save could not be confirmed");
      expect(container.querySelector("h3")!.textContent).toBe("Synthetic one");
      await act(async () => {
        button("Check original save").click();
        await tick();
      });
      expect(container.textContent).toContain("Current save status checked and refreshed");
      expect(state.actions.slice(-2)).toEqual(["inspect", "refresh"]);
      await state.release();
      expect(container.textContent).toContain("Current save status checked and refreshed");
      expect(container.querySelector("h3")!.textContent).toBe("Synthetic one");
      expect(container.querySelector(".clearance-desk__count strong")!.textContent).toBe("0");
      expect(state.actions.filter((a) => a === "sign")).toHaveLength(1);
      expect(state.f.commits()).toBe(2);
    },
  );
  it("CONTROL: a rejected lost response reaches read-only recovery and never replays the committed save", async () => {
    const state = await mount("reject");
    expect(button("Check original save").disabled).toBe(false);
    expect(button("Sign off").disabled).toBe(true);
    await act(async () => {
      button("Check original save").click();
      await tick();
    });
    expect(button("Refresh status").disabled).toBe(false);
    expect(container.textContent).toContain("Current save status checked and refreshed");
    expect(state.actions.filter((a) => a === "sign")).toHaveLength(1);
    expect(state.f.commits()).toBe(2);
    expect(state.actions.slice(-2)).toEqual(["inspect", "refresh"]);
  });
});

describe("officer JSON transport deadline", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  const bootstrap: OfficerBootstrap = {
    sessionKey: "a".repeat(64),
    initialCases: [],
    termLabel: "Synthetic term",
    templateLabel: "Synthetic template",
    unavailableCaseCount: 0,
    afterCaseId: null,
    pageInfo: { pageSize: 25, hasMore: false, nextCursor: null },
  };
  type Client = ReturnType<typeof createOfficerHttpClient>;
  const signRequest: Parameters<Client["onSign"]>[0] = {
    caseId: "one",
    requestId: "original-sign",
    expectedRevision: 0,
    evaluationToken: "b".repeat(64),
    role: "finance",
  };
  const manualRequest: Parameters<NonNullable<Client["onVerifyManual"]>>[0] = {
    caseId: "one",
    requestId: "original-manual",
    action: "verify_manual",
    requirementId: "dues",
    reason: "Recorded offline",
    evidenceDescription: "Synthetic receipt",
    expectedVersion: 0,
    expectedEvaluationToken: "b".repeat(64),
  };
  const cancelRequest: Parameters<NonNullable<Client["onCancelPending"]>>[0] = {
    caseId: "one",
    requestId: "original-pending",
    expectedVersion: 0,
    confirmed: true,
    reason: "Synthetic reconciliation",
  };
  const operations: [string, (client: Client) => Promise<unknown>][] = [
    ["sign", (client) => client.onSign(signRequest)],
    ["verify_manual", (client) => client.onVerifyManual!(manualRequest)],
    ["cancel_pending", (client) => client.onCancelPending!(cancelRequest)],
    ["page", (client) => client.loadPage(null)],
    ["inspect", (client) => client.onInspectFence("one")],
    ["refresh", (client) => client.onRefresh("one")],
    ["inspect_resolution", (client) => client.onInspectResolution!("one")],
  ];
  it.each(operations)(
    "settles stalled %s without retry and clears its deadline",
    async (action, run) => {
      vi.useFakeTimers();
      const send = vi.fn<typeof fetch>(
        (_url, init) =>
          new Promise((_resolve, reject) => {
            init!.signal?.addEventListener("abort", () => reject(new Error("Synthetic abort")), {
              once: true,
            });
          }),
      );
      const result = run(createOfficerHttpClient("/clearance", bootstrap, send));
      const failed = expect(result).rejects.toThrow("Check the original save");
      await vi.advanceTimersByTimeAsync(15_000);
      await failed;
      expect(send).toHaveBeenCalledTimes(1);
      expect(send.mock.calls[0][1]).toMatchObject({
        credentials: "same-origin",
        cache: "no-store",
        referrerPolicy: "no-referrer",
        method: "POST",
      });
      expect(JSON.parse(send.mock.calls[0][1]!.body as string)).toMatchObject({
        action,
        sessionKey: bootstrap.sessionKey,
        afterCaseId: null,
      });
      expect(send.mock.calls[0][1]!.signal?.aborted).toBe(true);
      expect(vi.getTimerCount()).toBe(0);
    },
  );
  it("shares one deadline across headers and body and never accepts a late result", async () => {
    vi.useFakeTimers();
    let complete!: (value: unknown) => void;
    const send = vi.fn<typeof fetch>(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10_000));
      return {
        ok: true,
        json: () =>
          new Promise((resolve) => {
            complete = resolve;
          }),
      } as Response;
    });
    const result = createOfficerHttpClient("/clearance", bootstrap, send).onSign(signRequest);
    const success = vi.fn(),
      failure = vi.fn();
    void result.then(success, failure);
    await vi.advanceTimersByTimeAsync(14_999);
    expect(success).not.toHaveBeenCalled();
    expect(failure).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await expect(result).rejects.toThrow("Check the original save");
    complete({ sessionKey: bootstrap.sessionKey, result: { status: "committed" } });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(success).not.toHaveBeenCalled();
    expect(failure).toHaveBeenCalledTimes(1);
    expect(JSON.parse(send.mock.calls[0][1]!.body as string).request).toEqual(signRequest);
    expect(send).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
  it("keeps a timely result and clears the deadline without later abort", async () => {
    vi.useFakeTimers();
    const fence = {
      status: "clear",
      caseId: "one",
      observedVersion: 1,
      automaticRetryAllowed: false,
    };
    const send = vi.fn<typeof fetch>(async () => {
      await new Promise((resolve) => setTimeout(resolve, 14_999));
      return Response.json({ sessionKey: bootstrap.sessionKey, result: fence });
    });
    const result = createOfficerHttpClient("/clearance", bootstrap, send).onInspectFence("one");
    await vi.advanceTimersByTimeAsync(14_999);
    await expect(result).resolves.toEqual(fence);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(send.mock.calls[0][1]!.signal?.aborted).toBe(false);
    expect(send).toHaveBeenCalledTimes(1);
  });
  it.each(["HTTP", "session", "JSON", "network"])(
    "clears the timer after an early %s failure",
    async (kind) => {
      vi.useFakeTimers();
      const send = vi.fn<typeof fetch>(async () => {
        if (kind === "network") throw Error("Synthetic network failure");
        if (kind === "HTTP") return new Response(null, { status: 503 });
        if (kind === "JSON") return new Response("invalid JSON");
        return Response.json({ sessionKey: "wrong-session", result: {} });
      });
      await expect(
        createOfficerHttpClient("/clearance", bootstrap, send).onSign(signRequest),
      ).rejects.toThrow();
      expect(vi.getTimerCount()).toBe(0);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(send).toHaveBeenCalledTimes(1);
      expect(send.mock.calls[0][1]!.signal?.aborted).toBe(false);
    },
  );
});
