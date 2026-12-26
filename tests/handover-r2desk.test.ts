import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ClearanceWorkspace,
  type ClearanceWorkspaceProps,
} from "../src/components/admin/clearance/clearance-workspace";
import { openOfficerApplication } from "../src/server/clearance/officer-application";
import { fixture } from "./fixtures/officer-application-fixture";

vi.mock("server-only", () => ({}));
const jsdomModule = process.env.CLEARANCE_JSDOM_MODULE;
describe.skipIf(!jsdomModule)("clearance desk focus and draft recovery", () => {
  let root: Root;
  let props: ClearanceWorkspaceProps;
  beforeEach(async () => {
    const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
    const dom = new JSDOM("<!doctype html><body></body>", { url: "https://example.test" });
    vi.stubGlobal("window", dom.window);
    vi.stubGlobal("document", dom.window.document);
    vi.stubGlobal("navigator", dom.window.navigator);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.spyOn(window, "confirm").mockReturnValue(false);
    const { createRoot } = await import("react-dom/client");
    root = createRoot(document.body.appendChild(document.createElement("div")));
    const app = await openOfficerApplication(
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
