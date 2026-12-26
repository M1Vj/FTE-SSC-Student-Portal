import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ClearanceWorkspace,
  type ClearanceWorkspaceProps,
} from "../src/components/admin/clearance/clearance-workspace";
import { openOfficerApplication } from "../src/server/clearance/officer-application";
import { ClearanceRecoveryDesk } from "../src/components/admin/clearance/clearance-recovery-desk";
import { fixture, manual } from "./fixtures/officer-application-fixture";

vi.mock("server-only", () => ({}));
const jsdomModule = process.env.CLEARANCE_JSDOM_MODULE;
describe.skipIf(!jsdomModule)("clearance desk focus and draft recovery", () => {
  let root: Root;
  let app: Awaited<ReturnType<typeof openOfficerApplication>>;
  let props: ClearanceWorkspaceProps;
  beforeEach(async () => {
    const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
    const dom = new JSDOM("<!doctype html><body></body>", { url: "https://example.test" });
    vi.stubGlobal("window", dom.window);
    vi.stubGlobal("document", dom.window.document);
    vi.stubGlobal("navigator", dom.window.navigator);
    vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => fn(0));
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.spyOn(window, "confirm").mockReturnValue(false);
    const { createRoot } = await import("react-dom/client");
    root = createRoot(document.body.appendChild(document.createElement("div")));
    app = await openOfficerApplication(
      {
        termId: "term",
        templateId: "template",
        templateRevision: 1,
        termLabel: "Synthetic term",
        templateLabel: "Synthetic template",
        role: "finance",
      },
      fixture().deps,
    );
    props = {
      termLabel: app.termLabel,
      templateLabel: app.templateLabel,
      initialCases: app.initialCases,
      onSign: vi.fn(),
      onRefresh: vi.fn(),
      onVerifyManual: async (request) => {
        await app.onAdmit(request);
        return app.onVerifyManual!(request);
      },
    };
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    window.close();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  async function mount() {
    await act(async () => root.render(createElement(ClearanceWorkspace, props)));
  }
  function button(label: string, index = 0) {
    return [...document.querySelectorAll("button")].filter((b) => b.textContent === label)[index];
  }
  async function click(control: HTMLElement) {
    await act(async () => {
      control.focus();
      control.click();
    });
  }
  async function fill(selector: string, value: string) {
    const field = document.querySelector(selector)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")!.set!.call(
        field,
        value,
      );
      field.dispatchEvent(new window.Event("input", { bubbles: true }));
    });
  }

  const review = () => document.querySelector<HTMLInputElement>("footer input[type=checkbox]")!;
  const selectStudent = (name: string) =>
    click([...document.querySelectorAll("button")].find((b) => b.textContent?.includes(name))!);
  const announcements = () =>
    [...document.querySelectorAll('[role="status"], [role="alert"], [aria-live]')]
      .map((node) => node.textContent)
      .filter((text) => text && !/^\d+ students?$/.test(text));
  async function readyDesk() {
    for (const item of app.initialCases) {
      const request = manual(item);
      expect(await app.onAdmit(request)).toBe(true);
      await app.onVerifyManual(request);
    }
    const onAdmit = vi.fn(app.onAdmit);
    const onInspectFence = vi.fn(app.onInspectFence);
    const onRefresh = vi.fn(app.onRefresh);
    const onSign = vi.fn<typeof app.onSign>(async (request) => {
      // The first reservation is still pending. The second decision committed before the reply dropped.
      if (request.caseId === "two") await app.onSign(request);
      throw Error("Synthetic lost reply");
    });
    const render = async () =>
      act(async () =>
        root.render(
          createElement(ClearanceRecoveryDesk, {
            ...app,
            onSign,
            onAdmit,
            onInspectFence,
            onRefresh,
          }),
        ),
      );
    await render();
    return { render, onAdmit, onSign, onInspectFence, onRefresh };
  }

  it("announces a lost save once and recovers each student independently on the mounted desk", async () => {
    const desk = await readyDesk();
    await click(review());
    await click(button("Sign off"));
    expect(announcements()).toEqual([expect.stringContaining("Save could not be confirmed")]);
    expect(review().disabled).toBe(true);
    expect(button("Sign off").disabled).toBe(true);
    expect(button("Inspect pending save")).toBeUndefined();
    await selectStudent("Synthetic two");
    expect(announcements()).toEqual([]);
    expect(review().disabled).toBe(false);
    expect(review().checked).toBe(false);
    expect(button("Check original save")).toBeUndefined();
    await click(review());
    await click(button("Sign off"));
    expect(document.querySelectorAll('[aria-label="Unconfirmed saves"] button')).toHaveLength(2);
    await click(button("Check original save"));
    expect(desk.onInspectFence).toHaveBeenLastCalledWith("two");
    expect(desk.onRefresh).toHaveBeenLastCalledWith("two");
    expect(document.querySelector("h3")?.textContent).toBe("Synthetic two");
    expect(button("Check original save")).toBeUndefined();
    expect(document.querySelector('[aria-label="Unconfirmed saves"]')?.textContent).toBe(
      "Review unconfirmed save · DEMO-1",
    );
    await click(button("Review unconfirmed save · DEMO-1"));
    expect(announcements()).toEqual([expect.stringContaining("awaiting confirmation")]);
    expect(
      document
        .querySelector(".clearance-desk__hint")
        ?.closest('[role="status"], [role="alert"], [aria-live]'),
    ).toBeNull();
    await click(button("Check original save"));
    expect(desk.onInspectFence).toHaveBeenLastCalledWith("one");
    expect(desk.onRefresh).toHaveBeenCalledTimes(3);
    expect(announcements()).toEqual([expect.stringContaining("still unconfirmed")]);
    expect(review().disabled).toBe(true);
    expect(desk.onSign.mock.calls.map(([r]) => r.caseId)).toEqual(["one", "two"]);
    expect(desk.onAdmit).toHaveBeenCalledTimes(2);
  });

  it("restores the server lock after remount without the local shortcut or another signature", async () => {
    const desk = await readyDesk();
    await click(review());
    await click(button("Sign off"));
    expect(button("Check original save").disabled).toBe(false);
    await act(async () => root.render(null));
    desk.onInspectFence.mockClear();
    desk.onRefresh.mockClear();
    await desk.render();
    expect(desk.onInspectFence.mock.calls.map(([id]) => id).sort()).toEqual(["one", "two"]);
    expect(desk.onRefresh).toHaveBeenCalledExactlyOnceWith("two");
    expect(document.querySelector('[aria-label="Unconfirmed saves"]')).toBeNull();
    expect(button("Check original save")).toBeUndefined();
    expect(button("Refresh status").disabled).toBe(false);
    expect(announcements()).toEqual([expect.stringContaining("awaiting confirmation")]);
    expect(review().disabled).toBe(true);
    await click(button("Refresh status"));
    expect(announcements()).toEqual([expect.stringContaining("Status could not be refreshed")]);
    expect(review().disabled).toBe(true);
    await selectStudent("Synthetic two");
    expect(announcements()).toEqual([]);
    expect(review().disabled).toBe(false);
    await click(review());
    expect(button("Sign off").disabled).toBe(false);
    await selectStudent("Synthetic one");
    expect(review().checked).toBe(false);
    expect(review().disabled).toBe(true);
    expect(button("Sign off").disabled).toBe(true);
    expect(desk.onSign).toHaveBeenCalledOnce();
    expect(desk.onAdmit).toHaveBeenCalledOnce();
  });

  it("keeps the pending explanation visible through a failed read and rechecks only that student", async () => {
    const desk = await readyDesk();
    await click(review());
    await click(button("Sign off"));
    await act(async () => root.render(null));
    await desk.render();
    desk.onInspectFence.mockClear();
    desk.onRefresh.mockClear();
    const pending = () =>
      [...document.querySelectorAll(".clearance-desk__banner")].filter((p) =>
        p.textContent?.includes("still awaiting confirmation"),
      );
    await click(button("Refresh status"));
    expect(desk.onInspectFence).toHaveBeenCalledExactlyOnceWith("one");
    expect(desk.onRefresh).not.toHaveBeenCalled();
    expect(announcements()).toEqual([expect.stringContaining("Status could not be refreshed")]);
    expect(pending()).toHaveLength(1);
    expect(pending()[0].textContent).toContain("Please do not submit it again");
    expect(pending()[0].closest('[role="status"], [role="alert"], [aria-live]')).toBeNull();
    expect(review().disabled).toBe(true);
    await selectStudent("Synthetic two");
    expect(pending()).toHaveLength(0);
    expect(announcements()).toEqual([]);
    await click(review());
    expect(button("Sign off").disabled).toBe(false);
    await selectStudent("Synthetic one");
    expect(pending()).toHaveLength(1);
    expect(announcements()).toEqual([expect.stringContaining("still awaiting confirmation")]);
    expect(review().disabled).toBe(true);
    expect(button("Sign off").disabled).toBe(true);

    // The original admitted request finishes on the server, without another desk submission.
    await app.onSign(desk.onSign.mock.calls[0][0]);
    await click(button("Refresh status"));
    expect(desk.onInspectFence.mock.calls).toEqual([["one"], ["one"]]);
    expect(desk.onRefresh).toHaveBeenCalledExactlyOnceWith("one");
    expect(pending()).toHaveLength(0);
    expect(announcements()).toEqual([expect.stringContaining("Current save status checked")]);
    expect(desk.onSign).toHaveBeenCalledOnce();
    expect(desk.onAdmit).toHaveBeenCalledOnce();
  });

  it("rejects another student's refresh and keeps the failed case locked until its own read", async () => {
    const desk = await readyDesk();
    const other = await app.onRefresh("two");
    desk.onRefresh.mockResolvedValueOnce({ ...other, name: "Wrong case projection" });
    await click(button("Refresh status"));
    expect(document.body.textContent).not.toContain("Wrong case projection");
    expect(document.querySelector("h3")?.textContent).toBe("Synthetic one");
    expect(review().disabled).toBe(true);
    await selectStudent("Synthetic two");
    expect(announcements()).toEqual([]);
    expect(review().disabled).toBe(false);
    await selectStudent("Synthetic one");
    expect(announcements()).toEqual([expect.stringContaining("Actions remain locked")]);
    await click(button("Refresh status"));
    expect(review().disabled).toBe(false);
    expect(review().checked).toBe(false);
    expect(button("Sign off").disabled).toBe(true);
    expect(desk.onSign).not.toHaveBeenCalled();
    expect(desk.onAdmit).not.toHaveBeenCalled();
  });

  it("points the resolver to the available read after a lost cancellation reply", async () => {
    await prepareResolution();
    vi.mocked(props.onCancelPending!).mockRejectedValueOnce(Error("Synthetic lost reply"));
    await click(button("Cancel pending save"));
    const item = props.initialCases[0];
    props.onInspectResolution = async () => ({
      caseId: item.id,
      status: "clear",
      observedVersion: item.revision,
    });
    await mount();
    await click(button("Inspect pending save"));
    expect(button("Refresh status")).toBeUndefined();
    expect(button("Check original save").disabled).toBe(false);
    expect(announcements()).toEqual([expect.stringContaining("Check original save")]);
    expect(props.onCancelPending).toHaveBeenCalledOnce();
    expect(props.onSign).not.toHaveBeenCalled();
  });

  it("moves to the basis, keeps a declined draft and restores the exact second trigger", async () => {
    const requirements = props.initialCases[0].evaluation.requirements;
    requirements.push({ ...requirements[0], id: "other", label: "Other dues" });
    await mount();
    expect(button("Verify off-system", 1).getAttribute("aria-label")).toContain("Other dues");
    await click(button("Verify off-system", 1));
    expect(document.activeElement).toBe(document.querySelector("#manual-basis"));
    await fill("#manual-reason", "Checked offline");
    await click(button("Cancel verification"));
    expect(document.activeElement).toBe(button("Cancel verification"));
    expect(document.querySelector("textarea")?.value).toBe("Checked offline");
    vi.mocked(window.confirm).mockReturnValueOnce(true);
    await click(button("Cancel verification"));
    expect(document.activeElement).toBe(button("Verify off-system", 1));
  });

  async function submitVerification() {
    await mount();
    await click(button("Verify off-system"));
    await fill("#manual-evidence", "Paper receipt");
    await fill("#manual-reason", "Checked offline");
    await click(document.querySelector<HTMLInputElement>(".clearance-desk__manual-confirm input")!);
    await click(button("Save verification"));
  }
  it.each([false, true])("keeps focus after verification, lost response = %s", async (lost) => {
    if (lost) props.onVerifyManual = vi.fn().mockRejectedValue(Error("offline"));
    await submitVerification();
    if (lost) {
      expect(document.activeElement).toBe(button("Check original save"));
      expect(document.querySelector("textarea")?.value).toBe("Checked offline");
    } else {
      expect(document.body.textContent).toContain("Manual verification saved");
      expect(document.activeElement).toBe(
        document.querySelector(".clearance-desk__requirements li"),
      );
    }
  });

  it("does not take focus back if the officer moved away during a slow save", async () => {
    const verify = props.onVerifyManual!;
    let finish!: () => void;
    const delay = new Promise<void>((resolve) => {
      finish = resolve;
    });
    props.onVerifyManual = async (request) => {
      await delay;
      return verify(request);
    };
    await submitVerification();
    expect(button("Save verification").disabled).toBe(true);
    const outside = document.body.appendChild(document.createElement("button"));
    outside.focus();
    await act(async () => finish());
    expect(document.body.textContent).toContain("Manual verification saved");
    expect(document.activeElement).toBe(outside);
  });

  async function prepareResolution() {
    const item = props.initialCases[0];
    item.canResolveRequests = true;
    props.blockedCaseIds = [item.id];
    props.onRestore = vi.fn(async () => item);
    props.onCancelPending = vi.fn();
    props.onInspectResolution = async () => ({
      caseId: item.id,
      status: "pending",
      requestId: "request",
      observedVersion: item.revision,
      expectedVersion: item.revision,
      createdAt: "2026-11-09T00:00:00Z",
    });
    await mount();
    await click(button("Inspect pending save"));
    await fill("textarea", "Interrupted save");
    await click(
      document.querySelector<HTMLInputElement>('section[aria-label="Resolve pending save"] input')!,
    );
    expect(button("Cancel pending save").disabled).toBe(false);
  }
  it("declining refresh keeps the inspection, reason and confirmation without dispatch", async () => {
    await prepareResolution();
    await click(button("Refresh status"));
    expect(window.confirm).toHaveBeenCalledTimes(1);
    expect(props.onRestore).not.toHaveBeenCalled();
    expect(document.querySelector("textarea")?.value).toBe("Interrupted save");
    expect(button("Cancel pending save").disabled).toBe(false);
    expect(props.onCancelPending).not.toHaveBeenCalled();
  });
  it.each([false, true])(
    "confirmed refresh clears the draft only on success, failure = %s",
    async (fails) => {
      await prepareResolution();
      if (fails) vi.mocked(props.onRestore!).mockRejectedValueOnce(Error("offline"));
      vi.mocked(window.confirm).mockReturnValueOnce(true);
      await click(button("Refresh status"));
      expect(window.confirm).toHaveBeenCalledTimes(1);
      expect(props.onRestore).toHaveBeenCalledTimes(1);
      expect(document.querySelector("textarea")).toBeNull();
      if (fails)
        expect(document.querySelector('[role="alert"]')?.textContent).toContain(
          "recover your reason",
        );
      await click(button("Inspect pending save"));
      expect(document.querySelector("textarea")?.value).toBe(fails ? "Interrupted save" : "");
      expect(button("Cancel pending save").disabled).toBe(true);
      expect(props.onCancelPending).not.toHaveBeenCalled();
    },
  );
});
