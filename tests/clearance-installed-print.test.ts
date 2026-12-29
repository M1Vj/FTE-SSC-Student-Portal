import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { InstalledClearancePrint } from "../src/components/admin/clearance/installed-print";
import type { ClearancePrintData } from "../src/domain/clearance-print";

const caseId = "11111111-1111-4111-8111-111111111111";
const otherCaseId = "22222222-2222-4222-8222-222222222222";
const sessionKey = "a".repeat(64);
const roles = ["Course Treasurer", "Faculty Treasurer", "Council Treasurer", "Dean"];
function fixture(id = caseId, revision = 1): ClearancePrintData {
  return {
    caseId: id,
    revision,
    termLabel: "Synthetic term",
    student: {
      name: `Synthetic Student ${revision}`,
      id: "TEST-001",
      programAndYear: "BSED 1",
      faculty: "FTE",
    },
    finances: { collectiblesCents: null, balanceCents: null, finesCents: 0 },
    signoffRoles: roles,
    review: {
      checkedAt: "2026-11-10T00:00:00.000Z",
      status: "needs_review",
      requirements: [
        { id: "test-evidence", label: "Synthetic requirement", status: "unknown", stale: false },
      ],
      signoffs: roles.map((role) => ({ role, status: "missing" })),
    },
  };
}
function response(result: unknown = fixture(), key = sessionKey) {
  return new Response(JSON.stringify({ result, sessionKey: key }), {
    headers: { "Content-Type": "application/json" },
  });
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

it("server-renders a private guard and explicit controls without a student snapshot or print permit", () => {
  const html = renderToStaticMarkup(
    createElement(InstalledClearancePrint, { caseId, afterCaseId: null }),
  );
  expect(html).toContain('href="/admin/clearance"');
  expect(html).toContain('class="clearance-print-guard"');
  expect(html).toContain("Refresh and print");
  expect(html).not.toContain('data-print-ready="true"');
  expect(html).not.toContain('class="clearance-print"');
  expect(html).not.toContain("TEST-001");
});

// Opt in to an existing local JSDOM installation. No browser or network is launched.
// CLEARANCE_JSDOM_MODULE=/absolute/path/to/jsdom/lib/api.js pnpm test -- tests/clearance-installed-print.test.ts
const jsdomModule = process.env.CLEARANCE_JSDOM_MODULE;
describe.skipIf(!jsdomModule)("private clearance print lifecycle (React/JSDOM)", () => {
  let makeDom: () => { window: Window & typeof globalThis & { close: () => void } };
  let dom: ReturnType<typeof makeDom>;
  let root: Root | null;
  let container: HTMLDivElement;
  let send: ReturnType<typeof vi.fn<typeof fetch>>;
  let print: ReturnType<typeof vi.fn<() => void>>;

  beforeAll(async () => {
    const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
    makeDom = () =>
      new JSDOM("<!doctype html><html><body></body></html>", {
        url: "https://clearance.example.test",
      });
  });
  beforeEach(() => {
    dom = makeDom();
    vi.stubGlobal("window", dom.window);
    vi.stubGlobal("document", dom.window.document);
    vi.stubGlobal("navigator", dom.window.navigator);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    send = vi.fn<typeof fetch>(async () => response());
    vi.stubGlobal("fetch", send);
    print = vi.fn<() => void>(() => {
      window.dispatchEvent(new dom.window.Event("beforeprint"));
    });
    window.print = print;
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(async () => {
    await act(async () => root?.unmount());
    root = null;
    dom.window.close();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  async function mount(id = caseId, cursor: string | null = null, strict = false) {
    await act(async () => {
      const view = createElement(InstalledClearancePrint, { caseId: id, afterCaseId: cursor });
      root!.render(strict ? createElement(StrictMode, null, view) : view);
    });
  }
  function button(label: string) {
    const found = [...container.querySelectorAll("button")].find((b) => b.textContent === label);
    if (!found) throw new Error(`Missing button: ${label}`);
    return found;
  }
  async function click(label: string) {
    await act(async () => button(label).click());
  }
  async function event(name: string) {
    await act(async () => window.dispatchEvent(new dom.window.Event(name)));
  }
  function ready() {
    return container.querySelector(".clearance-print-view")?.getAttribute("data-print-ready");
  }
  function snapshot() {
    return container.querySelector(".clearance-print");
  }

  it("fetches exactly the selected case and cursor, without printing or storing the initial preview", async () => {
    const storage = vi.spyOn(dom.window.Storage.prototype, "setItem");
    await mount(caseId, otherCaseId);
    expect(send).toHaveBeenCalledTimes(1);
    const [url, init] = send.mock.calls[0];
    expect(url).toBe("/api/admin/clearance/print");
    expect(init).toMatchObject({
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      referrerPolicy: "no-referrer",
      headers: { "Content-Type": "application/json" },
    });
    expect(JSON.parse(init!.body as string)).toEqual({ caseId, afterCaseId: otherCaseId });
    expect(snapshot()?.textContent).toContain("Synthetic Student 1");
    expect(container.querySelector("time")?.dateTime).toBe(fixture().review!.checkedAt);
    expect(print).not.toHaveBeenCalled();
    expect(storage).not.toHaveBeenCalled();
    expect(ready()).toBeNull();
    const links = [...container.querySelectorAll("nav a")];
    const href = (label: string) =>
      links.find((link) => link.textContent === label)?.getAttribute("href");
    expect(href("Back to clearance desk")).toBe("/admin/clearance?view=desk");
    expect(href("Clearance home")).toBe("/admin/clearance");
    expect(container.textContent).toContain("original tab");
    expect(container.textContent).toContain("select the student again");
  });

  it.each([1, 20])(
    "preserves all %s configured signoff roles in the mounted preview",
    async (count) => {
      const data = fixture();
      data.signoffRoles = Array.from({ length: count }, (_, i) => `Configured role ${i + 1}`);
      data.review!.signoffs = data.signoffRoles.map((role) => ({ role, status: "missing" }));
      send.mockResolvedValueOnce(response(data));
      await mount();
      expect(snapshot()?.querySelectorAll(".clearance-print__signoff")).toHaveLength(count);
      for (const role of data.signoffRoles) {
        if (count === 1) expect(snapshot()?.textContent).not.toContain(role);
        else expect(snapshot()?.textContent).toContain(role);
      }
      expect(print).not.toHaveBeenCalled();
    },
  );

  it("survives StrictMode setup/cleanup without duplicate initial fetches", async () => {
    await mount(caseId, null, true);
    expect(send).toHaveBeenCalledTimes(1);
    expect(snapshot()?.textContent).toContain("Synthetic Student 1");
  });

  it("shows the recorded officer and date without the internal sign-off label", async () => {
    const data = fixture();
    data.signoffRoles = ["FTE SSC"];
    data.review!.status = "cleared";
    data.review!.requirements = [
      { id: "verified", label: "Verified", status: "satisfied", stale: false },
    ];
    data.review!.signoffs = [
      {
        role: "FTE SSC",
        status: "current",
        name: "Officer One",
        at: "2026-11-10T08:00:00.000Z",
      },
    ];
    send.mockResolvedValueOnce(response(data));
    await mount();
    expect(snapshot()?.textContent).toMatch(/Cleared by Officer One on .*2026/);
    expect(snapshot()?.querySelector(".clearance-print__signoffs")?.textContent).not.toContain(
      "FTE SSC",
    );
  });

  it("clears the preview while fresh data is pending and prints only the newly committed snapshot", async () => {
    await mount();
    const pending = deferred<Response>();
    send.mockReturnValueOnce(pending.promise);
    await click("Refresh and print");
    expect(snapshot()).toBeNull();
    expect(ready()).toBeNull();
    expect(button("Refresh and print").disabled).toBe(true);
    await click("Refresh and print");
    await click("Refresh preview");
    expect(send).toHaveBeenCalledTimes(2);
    print.mockImplementation(() => {
      expect(snapshot()?.textContent).toContain("Synthetic Student 2");
      expect(ready()).toBe("true");
      window.dispatchEvent(new dom.window.Event("beforeprint"));
    });
    await act(async () => pending.resolve(response(fixture(caseId, 2))));
    expect(print).toHaveBeenCalledTimes(1);
    expect(ready()).toBe("true");
    await event("blur");
    expect(ready()).toBe("true");
    await event("afterprint");
    expect(ready()).toBeNull();
    expect(button("Refresh and print").disabled).toBe(false);
    expect(snapshot()?.textContent).toContain("Synthetic Student 2");
  });

  it("never reuses a previous print authorization", async () => {
    await mount();
    await click("Refresh and print");
    await event("afterprint");
    await event("beforeprint");
    expect(ready()).toBeNull();
    expect(snapshot()).toBeNull();
    expect(print).toHaveBeenCalledTimes(1);
    send.mockResolvedValueOnce(response(fixture(caseId, 3)));
    await click("Refresh and print");
    expect(send).toHaveBeenCalledTimes(3);
    expect(print).toHaveBeenCalledTimes(2);
    expect(snapshot()?.textContent).toContain("Synthetic Student 3");
  });

  it("does not grant browser-menu printing to a preview or replayed beforeprint event", async () => {
    await mount();
    await event("beforeprint");
    expect(ready()).toBeNull();
    expect(snapshot()).toBeNull();
    expect(print).not.toHaveBeenCalled();
    await click("Refresh and print");
    expect(ready()).toBe("true");
    await event("beforeprint");
    expect(ready()).toBeNull();
    expect(snapshot()).toBeNull();
    expect(button("Refresh preview").disabled).toBe(false);
  });

  it.each(["ctrlKey", "metaKey"])(
    "revokes an outstanding print lease for %s+P",
    async (modifier) => {
      await mount();
      await click("Refresh and print");
      await act(async () =>
        window.dispatchEvent(
          new dom.window.KeyboardEvent("keydown", { key: "P", [modifier]: true }),
        ),
      );
      expect(ready()).toBeNull();
      await event("beforeprint");
      expect(ready()).toBeNull();
      expect(snapshot()).toBeNull();
    },
  );

  it("clears stale content on denied refresh and allows a later explicit retry without automatic printing", async () => {
    await mount();
    send.mockResolvedValueOnce(new Response(null, { status: 403 }));
    await click("Refresh and print");
    expect(snapshot()).toBeNull();
    expect(ready()).toBeNull();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("unavailable");
    expect(print).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledTimes(2);
    await click("Refresh preview");
    expect(snapshot()).not.toBeNull();
    expect(print).not.toHaveBeenCalled();
  });

  it.each([
    ["missing review", () => ({ ...fixture(), review: undefined }), sessionKey],
    ["wrong case", () => fixture(otherCaseId), sessionKey],
    ["invalid data", () => ({ ...fixture(), finances: null }), sessionKey],
    ["bad session", () => fixture(), "a"],
    ["missing result", () => null, sessionKey],
  ])("rejects %s before mounting or printing", async (_label, data, key) => {
    send.mockResolvedValueOnce(response((data as () => unknown)(), key as string));
    await mount();
    expect(snapshot()).toBeNull();
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    expect(print).not.toHaveBeenCalled();
  });

  it("fails closed on a session change without adopting or printing the new account's snapshot", async () => {
    await mount();
    send.mockResolvedValueOnce(response(fixture(caseId, 2), "b".repeat(64)));
    await click("Refresh and print");
    expect(snapshot()).toBeNull();
    expect(print).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("session changed");
    expect(button("Refresh preview").disabled).toBe(true);
    await click("Refresh preview");
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("aborts old navigation requests and ignores late responses even if the transport ignores abort", async () => {
    await mount();
    const pending = deferred<Response>();
    send.mockReturnValueOnce(pending.promise);
    await click("Refresh and print");
    const oldSignal = send.mock.calls[1][1]!.signal;
    send.mockResolvedValueOnce(response(fixture(otherCaseId, 3)));
    await mount(otherCaseId, caseId);
    expect(oldSignal!.aborted).toBe(true);
    await act(async () => pending.resolve(response(fixture(caseId, 2))));
    expect(snapshot()?.textContent).toContain("Synthetic Student 3");
    expect(snapshot()?.textContent).not.toContain("Synthetic Student 2");
    expect(print).not.toHaveBeenCalled();
    expect(JSON.parse(send.mock.calls[2][1]!.body as string)).toEqual({
      caseId: otherCaseId,
      afterCaseId: caseId,
    });
  });

  it("treats cursor-only navigation as a new private view", async () => {
    await mount();
    const pending = deferred<Response>();
    send.mockReturnValueOnce(pending.promise);
    await mount(caseId, otherCaseId);
    expect(snapshot()).toBeNull();
    await act(async () => pending.resolve(response(fixture(caseId, 4))));
    expect(snapshot()?.textContent).toContain("Synthetic Student 4");
    expect(print).not.toHaveBeenCalled();
  });

  it.each(["pagehide", "popstate", "pageshow"])(
    "clears snapshots and stale work on %s without automatic reloading",
    async (name) => {
      await mount();
      const pending = deferred<Response>();
      send.mockReturnValueOnce(pending.promise);
      await click("Refresh and print");
      const signal = send.mock.calls[1][1]!.signal;
      await act(async () =>
        window.dispatchEvent(new dom.window.PageTransitionEvent(name, { persisted: true })),
      );
      expect(signal!.aborted).toBe(true);
      expect(snapshot()).toBeNull();
      expect(ready()).toBeNull();
      await act(async () => pending.resolve(response(fixture(caseId, 2))));
      expect(snapshot()).toBeNull();
      expect(print).not.toHaveBeenCalled();
      expect(send).toHaveBeenCalledTimes(2);
      await click("Refresh preview");
      expect(snapshot()).not.toBeNull();
      expect(send).toHaveBeenCalledTimes(3);
    },
  );

  it("removes a settled preview synchronously before page caching and never restores it automatically", async () => {
    await mount();
    await act(async () => {
      window.dispatchEvent(new dom.window.PageTransitionEvent("pagehide", { persisted: true }));
      expect(snapshot()).toBeNull();
    });
    await act(async () =>
      window.dispatchEvent(new dom.window.PageTransitionEvent("pageshow", { persisted: true })),
    );
    expect(snapshot()).toBeNull();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("does not clear a settled preview for the ordinary initial pageshow event", async () => {
    await mount();
    await act(async () =>
      window.dispatchEvent(new dom.window.PageTransitionEvent("pageshow", { persisted: false })),
    );
    expect(snapshot()).not.toBeNull();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("aborts on unmount and never prints a delayed response", async () => {
    await mount();
    const pending = deferred<Response>();
    send.mockReturnValueOnce(pending.promise);
    await click("Refresh and print");
    const signal = send.mock.calls[1][1]!.signal;
    await act(async () => root!.unmount());
    root = null;
    expect(signal!.aborted).toBe(true);
    await act(async () => pending.resolve(response(fixture(caseId, 2))));
    expect(container.textContent).toBe("");
    expect(print).not.toHaveBeenCalled();
  });

  it("expires a missing afterprint lease and requires a fresh request", async () => {
    await mount();
    vi.useFakeTimers();
    await click("Refresh and print");
    expect(ready()).toBe("true");
    await act(async () => vi.advanceTimersByTime(60_000));
    expect(ready()).toBeNull();
    expect(button("Refresh and print").disabled).toBe(false);
    expect(container.textContent).toContain("authorization expired");
    expect(print).toHaveBeenCalledTimes(1);
  });

  it("reports a request timeout without retaining stale content or automatically retrying", async () => {
    await mount();
    vi.useFakeTimers();
    send.mockImplementationOnce(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init!.signal!.addEventListener("abort", () => reject(new Error("Aborted")));
        }),
    );
    await click("Refresh and print");
    await act(async () => vi.advanceTimersByTime(15_000));
    expect(snapshot()).toBeNull();
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    expect(button("Refresh preview").disabled).toBe(false);
    expect(send).toHaveBeenCalledTimes(2);
    expect(print).not.toHaveBeenCalled();
  });

  it("expires a transport that ignores abort and ignores its late result", async () => {
    await mount();
    vi.useFakeTimers();
    const pending = deferred<Response>();
    send.mockReturnValueOnce(pending.promise);
    await click("Refresh and print");
    await act(async () => vi.advanceTimersByTime(15_000));
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    expect(button("Refresh preview").disabled).toBe(false);
    await act(async () => pending.resolve(response(fixture(caseId, 2))));
    expect(snapshot()).toBeNull();
    expect(print).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("clears both snapshot and authorization if the browser rejects window.print", async () => {
    await mount();
    print.mockImplementation(() => {
      throw new Error("Print unavailable");
    });
    await click("Refresh and print");
    expect(snapshot()).toBeNull();
    expect(ready()).toBeNull();
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    expect(button("Refresh preview").disabled).toBe(false);
  });

  it("ignores stale JSON decoding after navigation", async () => {
    await mount();
    const json = deferred<unknown>();
    send.mockResolvedValueOnce({ ok: true, json: () => json.promise } as Response);
    await click("Refresh and print");
    send.mockResolvedValueOnce(response(fixture(otherCaseId, 5)));
    await mount(otherCaseId);
    await act(async () => json.resolve({ result: fixture(), sessionKey }));
    expect(snapshot()?.textContent).toContain("Synthetic Student 5");
    expect(print).not.toHaveBeenCalled();
  });
});
