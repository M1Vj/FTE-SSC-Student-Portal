import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ClearanceOperatorSetup } from "@/components/admin/clearance/operator-setup";
import {
  createOperatorClient,
  OperatorRequestError,
} from "@/components/admin/clearance/operator-client";

const jsdomModule = process.env.CLEARANCE_JSDOM_MODULE;

let dom: { window: Window & typeof globalThis } | undefined;
let root: ReturnType<typeof createRoot> | undefined;
afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  dom?.window.close();
  dom = undefined;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const key = "a".repeat(64);
const payload = (result: unknown) =>
  new Response(JSON.stringify({ sessionKey: key, result }), {
    headers: { "Content-Type": "application/json" },
  });

describe.skipIf(!jsdomModule)("mounted setup original-operation recovery", () => {
  it.each(["fetch", "JSON body"])(
    "expires stalled %s after 15 seconds while preserving original initialization recovery",
    async (blockedPhase) => {
      const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
      dom = new JSDOM("<!doctype html><html><body></body></html>", {
        url: "https://synthetic.example.test",
      });
      vi.stubGlobal("window", dom!.window);
      vi.stubGlobal("document", dom!.window.document);
      vi.stubGlobal("navigator", dom!.window.navigator);
      vi.stubGlobal("sessionStorage", dom!.window.sessionStorage);
      vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
      let settleLate!: () => void;
      const send = vi.fn(async (_url: unknown, init: RequestInit) => {
        const { action } = JSON.parse(init.body as string);
        if (action === "bootstrap")
          return payload({
            termId: "term",
            templateId: "template",
            termLabel: "Synthetic term",
            configuration: {
              versions: [],
              approvals: [],
              active: { revision: 1, digest: "b".repeat(64) },
              audit: [],
            },
          });
        if (action === "plan_initialization")
          return payload({
            termId: "term",
            templateId: "template",
            generation: 1,
            revision: 1,
            digest: "b".repeat(64),
            rosterRevision: 1,
            studentIds: ["SYNTHETIC-1"],
            template: {},
          });
        if (action === "initialize") {
          if (blockedPhase === "fetch")
            return new Promise<Response>((resolve) => {
              settleLate = () => resolve(payload({ insertedCases: 1 }));
            });
          return {
            ok: true,
            json: () =>
              new Promise((resolve) => {
                settleLate = () => resolve({ sessionKey: key, result: { insertedCases: 1 } });
              }),
          } as Response;
        }
        if (action === "recover_initialization") return payload({ status: "committed" });
        throw Error("Unexpected synthetic action: " + action);
      });
      vi.stubGlobal("fetch", send);
      const container = document.createElement("div");
      document.body.append(container);
      root = createRoot(container);
      const button = (text: string) =>
        [...container.querySelectorAll("button")].find((el) => el.textContent === text)!;
      await act(async () => root!.render(createElement(ClearanceOperatorSetup)));
      await act(async () => button("Preview students").click());
      const approval = [...container.querySelectorAll("label")]
        .find((el) => el.textContent?.includes("I checked these students"))!
        .querySelector("input")!;
      await act(async () => approval.click());
      expect(button("Create clearance records").disabled).toBe(false);
      vi.useFakeTimers();
      await act(async () => button("Create clearance records").click());
      const stored = JSON.parse(sessionStorage.getItem("fte-clearance-setup:" + key)!);
      expect(stored.pending).toBe("initialization");
      expect(stored.initId).toMatch(/^[a-f0-9-]{36}$/);
      await act(async () => vi.advanceTimersByTime(15_001));
      expect(button("Check if the last create finished").disabled).toBe(false);
      expect(button("Reload saved setup").disabled).toBe(false);
      expect(button("Create clearance records").disabled).toBe(true);
      expect(container.querySelector('[role="alert"]')).not.toBeNull();
      expect(JSON.parse(sessionStorage.getItem("fte-clearance-setup:" + key)!)).toEqual(stored);
      expect(send).toHaveBeenCalledTimes(3);
      expect(send.mock.calls[2][1].signal?.aborted).toBe(true);
      await act(async () => button("Check if the last create finished").click());
      expect(JSON.parse(send.mock.calls[3][1].body as string)).toMatchObject({
        action: "recover_initialization",
        requestId: stored.initId,
      });
      expect(container.textContent).toContain(
        "The last create finished. Clearance records are ready.",
      );
      expect(JSON.parse(sessionStorage.getItem("fte-clearance-setup:" + key)!)).toEqual({});
      await act(async () => settleLate());
      expect(container.textContent).toContain(
        "The last create finished. Clearance records are ready.",
      );
      expect(
        send.mock.calls.filter(
          ([, init]) => JSON.parse(init.body as string).action === "initialize",
        ),
      ).toHaveLength(1);
    },
  );
});

describe("operator transport deadline", () => {
  it("keeps one budget across headers and body, without replay or late settlement", async () => {
    vi.useFakeTimers();
    let finishBody!: (value: unknown) => void;
    const send = vi.fn<typeof fetch>(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10_000));
      return {
        ok: true,
        json: () =>
          new Promise((resolve) => {
            finishBody = resolve;
          }),
      } as Response;
    });
    const call = createOperatorClient("/api/admin/clearance/setup", send);
    const result = call("initialize", key, { requestId: "original-id" });
    const success = vi.fn();
    const failure = vi.fn();
    void result.then(success, failure);
    await vi.advanceTimersByTimeAsync(14_999);
    expect(success).not.toHaveBeenCalled();
    expect(failure).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await expect(result).rejects.toThrow("Check the original operation");
    expect(send.mock.calls[0][1]?.signal?.aborted).toBe(true);
    expect(failure).toHaveBeenCalledTimes(1);
    finishBody({ sessionKey: key, result: { committed: true } });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(success).not.toHaveBeenCalled();
    expect(failure).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("aborts a stalled transport that honors cancellation without retry", async () => {
    vi.useFakeTimers();
    const send = vi.fn<typeof fetch>(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init!.signal!.addEventListener("abort", () => reject(new Error("Abort")), { once: true });
        }),
    );
    const result = createOperatorClient("/api/admin/clearance/setup", send)("bootstrap");
    const rejected = expect(result).rejects.toThrow("Check the original operation");
    await vi.advanceTimersByTimeAsync(15_000);
    await rejected;
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][1]?.signal?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("preserves a timely response and clears its deadline without aborting it later", async () => {
    vi.useFakeTimers();
    const send = vi.fn<typeof fetch>(async () => {
      await new Promise((resolve) => setTimeout(resolve, 14_999));
      return payload({ status: "committed" });
    });
    const result = createOperatorClient("/api/admin/clearance/setup", send)(
      "recover_initialization",
      key,
    );
    await vi.advanceTimersByTimeAsync(14_999);
    await expect(result).resolves.toEqual({ sessionKey: key, result: { status: "committed" } });
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(send.mock.calls[0][1]?.signal?.aborted).toBe(false);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it.each(["HTTP", "session", "JSON", "network"])(
    "cleans up after a %s failure",
    async (failure) => {
      vi.useFakeTimers();
      const send = vi.fn<typeof fetch>(async () => {
        if (failure === "network") throw new Error("offline");
        if (failure === "HTTP") return new Response(null, { status: 403 });
        if (failure === "JSON") return new Response("not JSON");
        return Response.json({ sessionKey: "b".repeat(64), result: {} });
      });
      await expect(
        createOperatorClient("/api/admin/clearance/setup", send)("reload", key),
      ).rejects.toThrow();
      expect(vi.getTimerCount()).toBe(0);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(send).toHaveBeenCalledTimes(1);
      expect(send.mock.calls[0][1]?.signal?.aborted).toBe(false);
    },
  );

  it("throws OperatorRequestError preserving status and sanitized bounded error message on HTTP error", async () => {
    const send = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json(
          { error: "  Roster source or directory changed. Preview again before staging.  " },
          { status: 409 },
        ),
      )
      .mockResolvedValueOnce(Response.json({ error: "bad\u0007control" }, { status: 400 }))
      .mockResolvedValueOnce(Response.json({ error: "x".repeat(301) }, { status: 400 }));
    const call = createOperatorClient("/api/admin/settings/roster", send);

    await expect(call("preview_roster", key)).rejects.toMatchObject({
      name: "OperatorRequestError",
      status: 409,
      message: "Roster source or directory changed. Preview again before staging.",
    });
    await expect(call("preview_roster", key)).rejects.toMatchObject({
      name: "OperatorRequestError",
      status: 400,
      message: "Setup request could not be confirmed.",
    });
    try {
      await call("preview_roster", key);
    } catch (err) {
      expect(err).toBeInstanceOf(OperatorRequestError);
      expect((err as OperatorRequestError).status).toBe(400);
      expect((err as OperatorRequestError).message).toBe("Setup request could not be confirmed.");
    }
  });
});

describe.skipIf(!jsdomModule)("operator bootstrap request ownership", () => {
  const bootstrapPayload = () =>
    new Response(
      JSON.stringify({
        sessionKey: "a".repeat(64),
        result: {
          termId: "new-term",
          templateId: "template",
          termLabel: "Current successful term",
          configuration: { versions: [], approvals: [], active: null, audit: [] },
        },
      }),
      { headers: { "Content-Type": "application/json" } },
    );

  it("still reports a timeout for the current bootstrap instead of checking access forever", async () => {
    const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
    dom = new JSDOM("<!doctype html><html><body></body></html>", {
      url: "https://synthetic.example.test",
    });
    vi.stubGlobal("window", dom!.window);
    vi.stubGlobal("self", dom!.window);
    vi.stubGlobal("document", dom!.window.document);
    vi.stubGlobal("navigator", dom!.window.navigator);
    vi.stubGlobal("sessionStorage", dom!.window.sessionStorage);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const send = vi.fn<typeof fetch>(() => new Promise<Response>(() => {}));
    vi.stubGlobal("fetch", send);
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    vi.useFakeTimers();
    await act(async () => root!.render(createElement(ClearanceOperatorSetup)));
    expect(container.textContent).toContain("Checking setup access");
    await act(async () => vi.advanceTimersByTime(15_000));
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "Setup is unavailable",
    );
    expect(container.querySelector("fieldset")).toBeNull();
    const recovery = container.querySelector('nav[aria-label="Clearance setup recovery"]');
    const roster = recovery?.querySelector('a[href="/admin/settings/roster"]');
    expect(roster?.textContent).toBe("Open student roster");
    expect(roster?.classList.contains("admin-kit-button--primary")).toBe(true);
    expect(recovery?.querySelectorAll("a")).toHaveLength(2);
    expect(send.mock.calls[0][1]?.signal?.aborted).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it.each(["endpoint replacement", "StrictMode effect replacement"])(
    "does not paint a stale bootstrap timeout over %s",
    async (mode) => {
      const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
      dom = new JSDOM("<!doctype html><html><body></body></html>", {
        url: "https://synthetic.example.test",
      });
      vi.stubGlobal("window", dom!.window);
      vi.stubGlobal("document", dom!.window.document);
      vi.stubGlobal("navigator", dom!.window.navigator);
      vi.stubGlobal("sessionStorage", dom!.window.sessionStorage);
      vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
      const send = vi
        .fn()
        .mockImplementationOnce(() => new Promise<Response>(() => {}))
        .mockImplementation(async () => bootstrapPayload());
      vi.stubGlobal("fetch", send);
      const container = document.createElement("div");
      document.body.append(container);
      root = createRoot(container);
      vi.useFakeTimers();
      if (mode === "endpoint replacement") {
        await act(async () =>
          root!.render(createElement(ClearanceOperatorSetup, { endpoint: "/old-endpoint" })),
        );
        await act(async () =>
          root!.render(createElement(ClearanceOperatorSetup, { endpoint: "/current-endpoint" })),
        );
      } else {
        await act(async () =>
          root!.render(createElement(StrictMode, null, createElement(ClearanceOperatorSetup))),
        );
      }
      expect(send).toHaveBeenCalledTimes(2);
      expect(container.textContent).toContain("Current successful term");
      expect(container.querySelector('[role="alert"]')).toBeNull();
      await act(async () => vi.advanceTimersByTime(15_001));
      expect(container.textContent).toContain("Current successful term");
      expect(container.querySelector('[role="alert"]')?.textContent ?? null).toBeNull();
      expect(send).toHaveBeenCalledTimes(2);
    },
  );
});
