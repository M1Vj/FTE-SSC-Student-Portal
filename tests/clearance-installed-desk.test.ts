import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { InstalledClearanceDesk } from "../src/components/admin/clearance/installed-desk";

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
const payload = (label = "Current authorized term") => {
  const sessionKey = "a".repeat(64);
  return {
    sessionKey,
    result: {
      sessionKey,
      initialCases: [],
      termLabel: label,
      templateLabel: "Synthetic template",
      unavailableCaseCount: 0,
      afterCaseId: null,
      pageInfo: { pageSize: 25, hasMore: false, nextCursor: null },
    },
  };
};
async function mount(send: typeof fetch, strict = false) {
  const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
  dom = new JSDOM("<!doctype html><html><body></body></html>", {
    url: "https://synthetic.example.test",
  });
  vi.stubGlobal("window", dom!.window);
  vi.stubGlobal("document", dom!.window.document);
  vi.stubGlobal("navigator", dom!.window.navigator);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", send);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () =>
    root!.render(
      strict
        ? createElement(StrictMode, null, createElement(InstalledClearanceDesk))
        : createElement(InstalledClearanceDesk),
    ),
  );
  return container;
}

describe.skipIf(!jsdomModule)("installed clearance bootstrap deadline", () => {
  it.each(["headers", "body"])(
    "expires stalled %s and allows an explicit fresh read without accepting the late response",
    async (phase) => {
      let oldResponse!: () => void;
      const send = vi
        .fn<typeof fetch>()
        .mockImplementationOnce(async () => {
          if (phase === "headers")
            return new Promise<Response>((resolve) => {
              oldResponse = () => resolve(Response.json(payload("Obsolete term")));
            });
          return {
            ok: true,
            json: () =>
              new Promise((resolve) => {
                oldResponse = () => resolve(payload("Obsolete term"));
              }),
          } as Response;
        })
        .mockResolvedValueOnce(Response.json(payload()));
      const container = await mount(send);
      await act(async () => vi.advanceTimersByTimeAsync(14_999));
      expect(container.textContent).toContain("Checking clearance access");
      expect(container.querySelector("button")).toBeNull();
      await act(async () => vi.advanceTimersByTimeAsync(1));
      expect(container.querySelector('[role="alert"]')).not.toBeNull();
      expect(send.mock.calls[0][1]?.signal?.aborted).toBe(true);
      expect(send).toHaveBeenCalledTimes(1);
      const retry = container.querySelector<HTMLButtonElement>("button")!;
      expect(retry.textContent).toBe("Retry clearance access");
      await act(async () => retry.click());
      expect(container.textContent).toContain("Current authorized term");
      await act(async () => oldResponse());
      expect(container.textContent).not.toContain("Obsolete term");
      expect(container.textContent).toContain("Current authorized term");
      await act(async () => vi.advanceTimersByTimeAsync(60_000));
      expect(send).toHaveBeenCalledTimes(2);
      for (const [, init] of send.mock.calls) {
        expect(JSON.parse(init!.body as string)).toEqual({ action: "bootstrap" });
        expect(init).toMatchObject({
          credentials: "same-origin",
          cache: "no-store",
          referrerPolicy: "no-referrer",
          method: "POST",
        });
      }
    },
  );

  it("uses one deadline across delayed headers and a stalled body", async () => {
    const send = vi.fn<typeof fetch>(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10_000));
      return { ok: true, json: () => new Promise(() => {}) } as Response;
    });
    const container = await mount(send);
    await act(async () => vi.advanceTimersByTimeAsync(14_999));
    expect(container.textContent).toContain("Checking clearance access");
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    expect(send.mock.calls[0][1]?.signal?.aborted).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it.each(["headers", "body"])("aborts and retires a stalled %s read on unmount", async (phase) => {
    let settle!: () => void;
    const json = vi.fn(async () => payload("Unmounted term"));
    const send = vi.fn<typeof fetch>(async () => {
      if (phase === "headers")
        return new Promise<Response>((resolve) => {
          settle = () => resolve({ ok: true, json } as unknown as Response);
        });
      return {
        ok: true,
        json: () =>
          new Promise((resolve) => {
            settle = () => resolve(payload());
          }),
      } as Response;
    });
    const container = await mount(send);
    await act(async () => root!.unmount());
    root = undefined;
    expect(send.mock.calls[0][1]?.signal?.aborted).toBe(true);
    await act(async () => {
      settle();
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(container.childElementCount).toBe(0);
    expect(send).toHaveBeenCalledTimes(1);
    if (phase === "headers") expect(json).not.toHaveBeenCalled();
  });

  it.each(["success", "failure"])(
    "ignores obsolete StrictMode %s after the newer access check succeeds",
    async (outcome) => {
      let stale!: () => void;
      const send = vi
        .fn<typeof fetch>()
        .mockImplementationOnce(
          () =>
            new Promise<Response>((resolve, reject) => {
              stale = () =>
                outcome === "success"
                  ? resolve(Response.json(payload("Obsolete term")))
                  : reject(Error("Obsolete failure"));
            }),
        )
        .mockResolvedValueOnce(Response.json(payload()));
      const container = await mount(send, true);
      expect(send).toHaveBeenCalledTimes(2);
      expect(send.mock.calls[0][1]?.signal?.aborted).toBe(true);
      expect(container.textContent).toContain("Current authorized term");
      await act(async () => {
        stale();
        await vi.advanceTimersByTimeAsync(60_000);
      });
      expect(container.textContent).toContain("Current authorized term");
      expect(container.textContent).not.toContain("Obsolete term");
      expect(container.querySelector('[role="alert"]')).toBeNull();
      expect(send.mock.calls[1][1]?.signal?.aborted).toBe(false);
      expect(send).toHaveBeenCalledTimes(2);
    },
  );

  it("ignores old headers during a pending retry without clearing the new deadline", async () => {
    let stale!: () => void;
    const json = vi.fn(async () => payload("Obsolete term"));
    const send = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            stale = () => resolve({ ok: true, json } as unknown as Response);
          }),
      )
      .mockImplementationOnce(() => new Promise(() => {}));
    const container = await mount(send);
    await act(async () => vi.advanceTimersByTimeAsync(15_000));
    await act(async () => container.querySelector<HTMLButtonElement>("button")!.click());
    await act(async () => stale());
    expect(json).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Checking clearance access");
    expect(container.querySelector('[role="alert"]')).toBeNull();
    await act(async () => vi.advanceTimersByTimeAsync(14_999));
    expect(container.querySelector('[role="alert"]')).toBeNull();
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    expect(send.mock.calls[1][1]?.signal?.aborted).toBe(true);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it.each(["HTTP", "network", "JSON", "envelope"])(
    "allows only explicit retry after an early %s failure",
    async (kind) => {
      const send = vi
        .fn<typeof fetch>()
        .mockImplementationOnce(async () => {
          if (kind === "network") throw Error("Synthetic network failure");
          if (kind === "HTTP") return new Response(null, { status: 403 });
          if (kind === "JSON") return new Response("invalid JSON");
          return Response.json({ ...payload(), sessionKey: "wrong-session" });
        })
        .mockResolvedValueOnce(Response.json(payload()));
      const container = await mount(send);
      expect(container.querySelector('[role="alert"]')).not.toBeNull();
      expect(container.textContent).toContain("No save was attempted");
      expect(send.mock.calls[0][1]?.signal?.aborted).toBe(true);
      expect(vi.getTimerCount()).toBe(0);
      await act(async () => vi.advanceTimersByTimeAsync(60_000));
      expect(send).toHaveBeenCalledTimes(1);
      await act(async () => container.querySelector<HTMLButtonElement>("button")!.click());
      expect(container.textContent).toContain("Current authorized term");
      expect(send).toHaveBeenCalledTimes(2);
    },
  );

  it("keeps a timely bootstrap and clears its deadline without later abort", async () => {
    const send = vi.fn<typeof fetch>(async () => {
      await new Promise((resolve) => setTimeout(resolve, 14_999));
      return Response.json(payload());
    });
    const container = await mount(send);
    await act(async () => vi.advanceTimersByTimeAsync(14_999));
    expect(container.textContent).toContain("Current authorized term");
    expect(vi.getTimerCount()).toBe(0);
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(send.mock.calls[0][1]?.signal?.aborted).toBe(false);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("coalesces repeated retry clicks into one new read while access is checking", async () => {
    const send = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(Error("Synthetic network failure"))
      .mockImplementationOnce(() => new Promise(() => {}));
    const container = await mount(send);
    const retry = container.querySelector<HTMLButtonElement>("button")!;
    await act(async () => {
      retry.click();
      retry.click();
    });
    expect(send).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain("Checking clearance access");
    expect(container.querySelector("button")).toBeNull();
  });

  it("actually aborts a cooperative stalled transport and still permits fresh access checking", async () => {
    const aborted = vi.fn();
    const send = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(
        (_url, init) =>
          new Promise((_resolve, reject) => {
            init!.signal!.addEventListener(
              "abort",
              () => {
                aborted();
                reject(Error("Synthetic abort"));
              },
              { once: true },
            );
          }),
      )
      .mockResolvedValueOnce(Response.json(payload()));
    const container = await mount(send);
    await act(async () => vi.advanceTimersByTimeAsync(15_000));
    expect(aborted).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    await act(async () => container.querySelector<HTMLButtonElement>("button")!.click());
    expect(container.textContent).toContain("Current authorized term");
    expect(send).toHaveBeenCalledTimes(2);
  });
});
