import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { HttpOfficerClearanceApplication } from "../src/components/admin/clearance/http-officer-application";
import { openOfficerApplication } from "../src/server/clearance/officer-application";
import type { OfficerBootstrap } from "../src/server/clearance/officer-http-host";
import { fixture } from "./fixtures/officer-application-fixture";

vi.mock("server-only", () => ({}));
const jsdomModule = process.env.CLEARANCE_JSDOM_MODULE;
let dom: { window: Window & typeof globalThis } | undefined;
let root: Root | undefined;
afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  dom?.window.close();
  dom = undefined;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function mount() {
  const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
  dom = new JSDOM("<!doctype html><html><body></body></html>", {
    url: "https://synthetic.example.test",
  });
  vi.stubGlobal("window", dom!.window);
  vi.stubGlobal("document", dom!.window.document);
  vi.stubGlobal("navigator", dom!.window.navigator);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => {
    fn(0);
    return 0;
  });
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  const f = fixture();
  const application = await openOfficerApplication(
    {
      termId: "term",
      templateId: "template",
      templateRevision: 1,
      termLabel: "Synthetic term",
      templateLabel: "Synthetic template",
      role: "finance",
    },
    f.deps,
  );
  const cursor = "00000000-0000-4000-8000-000000000001";
  const first: OfficerBootstrap = {
    sessionKey: application.sessionKey,
    termLabel: application.termLabel,
    templateLabel: application.templateLabel,
    initialCases: [application.initialCases[0]],
    unavailableCaseCount: 0,
    afterCaseId: null,
    pageInfo: { pageSize: 25, hasMore: true, nextCursor: cursor },
  };
  const second: OfficerBootstrap = {
    ...first,
    initialCases: [application.initialCases[1]],
    afterCaseId: cursor,
    pageInfo: { pageSize: 25, hasMore: false, nextCursor: null },
  };
  let pageError = false;
  const send = vi.fn<typeof fetch>(async (_url, init) => {
    const request = JSON.parse(init!.body as string);
    let result: unknown;
    if (request.action === "page") {
      if (pageError) throw Error("Synthetic unavailable page");
      result = request.afterCaseId === null ? first : second;
    } else if (request.action === "inspect")
      result = await application.onInspectFence(request.caseId);
    else if (request.action === "refresh") result = await application.onRefresh(request.caseId);
    else if (request.action === "verify_manual") {
      if (!(await application.onAdmit(request.request))) throw Error("Synthetic admission failed");
      result = await application.onVerifyManual!(request.request);
    } else throw Error("Unexpected action: " + request.action);
    return Response.json({ sessionKey: first.sessionKey, result });
  });
  vi.stubGlobal("fetch", send);
  const container = document.createElement("div");
  document.body.append(container);
  const { createRoot } = await import("react-dom/client");
  root = createRoot(container);
  await act(async () =>
    root!.render(
      createElement(HttpOfficerClearanceApplication, { endpoint: "/clearance", bootstrap: first }),
    ),
  );
  const button = (text: string) => {
    const found = [...container.querySelectorAll("button")].find((el) => el.textContent === text);
    if (!found) throw Error("Missing button: " + text);
    return found;
  };
  const pages = () =>
    send.mock.calls.filter(([, init]) => JSON.parse(init!.body as string).action === "page");
  const edit = async () => {
    await act(async () => button("Verify off-system").click());
    const evidence = container.querySelector<HTMLInputElement>("#manual-evidence")!;
    const reason = container.querySelector<HTMLTextAreaElement>("#manual-reason")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!.call(
        evidence,
        "Synthetic receipt 123",
      );
      evidence.dispatchEvent(new window.Event("input", { bubbles: true }));
      Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")!.set!.call(
        reason,
        "Recorded offline",
      );
      reason.dispatchEvent(new window.Event("input", { bubbles: true }));
    });
    const unload = new window.Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);
    return { evidence, reason };
  };
  return {
    container,
    button,
    confirm,
    pages,
    edit,
    send,
    commits: f.commits,
    loseResponse: f.loseResponse,
    setPageError: (v: boolean) => {
      pageError = v;
    },
  };
}

describe.skipIf(!jsdomModule)("mounted clearance page navigation preserves drafts", () => {
  it("cancelling next-page navigation keeps the verification draft without dispatching a page request", async () => {
    const h = await mount();
    const draft = await h.edit();
    await act(async () => h.button("Next students").click());
    expect.soft(h.confirm).toHaveBeenCalledTimes(1);
    expect.soft(h.pages()).toHaveLength(0);
    expect.soft(h.container.querySelector("#manual-evidence")).toBe(draft.evidence);
    expect(draft.evidence.value).toBe("Synthetic receipt 123");
    expect(draft.reason.value).toBe("Recorded offline");
    expect.soft(h.container.textContent).toContain("Page 1:");
  });

  it("clean next and previous navigation does not ask to discard work", async () => {
    const h = await mount();
    await act(async () => h.button("Next students").click());
    expect(h.container.textContent).toContain("Page 2:");
    await act(async () => h.button("Previous students").click());
    expect(h.container.textContent).toContain("Page 1:");
    expect(h.pages()).toHaveLength(2);
    expect(h.confirm).not.toHaveBeenCalled();
  });

  it("cancelling previous-page navigation preserves the second-page draft and cursor", async () => {
    const h = await mount();
    await act(async () => h.button("Next students").click());
    const draft = await h.edit();
    await act(async () => h.button("Previous students").click());
    expect(h.confirm).toHaveBeenCalledTimes(1);
    expect(h.pages()).toHaveLength(1);
    expect(h.container.textContent).toContain("Page 2:");
    expect(h.container.querySelector("#manual-evidence")).toBe(draft.evidence);
    expect(draft.reason.value).toBe("Recorded offline");
  });

  it("confirmed next navigation dispatches once and clears only the departed draft", async () => {
    const h = await mount();
    await h.edit();
    h.confirm.mockReturnValue(true);
    await act(async () => {
      h.button("Next students").click();
      h.button("Next students").click();
    });
    expect(h.pages()).toHaveLength(1);
    expect(h.confirm).toHaveBeenCalledTimes(1);
    expect(h.container.textContent).toContain("Page 2:");
    expect(h.container.querySelector("#manual-evidence")).toBeNull();
    await act(async () => h.button("Previous students").click());
    expect(h.confirm).toHaveBeenCalledTimes(1);
    expect(h.container.querySelector("#manual-evidence")).toBeNull();
    expect(h.commits()).toBe(0);
  });

  it("failed confirmed navigation preserves the draft and requires confirmation again", async () => {
    const h = await mount();
    const draft = await h.edit();
    h.confirm.mockReturnValue(true);
    h.setPageError(true);
    await act(async () => h.button("Next students").click());
    expect(h.container.textContent).toContain("Your current page is unchanged");
    expect(h.container.querySelector("#manual-evidence")).toBe(draft.evidence);
    expect(draft.evidence.value).toBe("Synthetic receipt 123");
    expect(draft.reason.value).toBe("Recorded offline");
    h.confirm.mockReturnValue(false);
    await act(async () => h.button("Next students").click());
    expect(h.confirm).toHaveBeenCalledTimes(2);
    expect(h.pages()).toHaveLength(1);
    expect(h.container.textContent).toContain("Page 1:");
  });

  it("discarding the verification form clears the page navigation warning", async () => {
    const h = await mount();
    await h.edit();
    h.confirm.mockReturnValue(true);
    await act(async () => h.button("Cancel verification").click());
    expect(h.confirm).toHaveBeenCalledTimes(1);
    await act(async () => h.button("Next students").click());
    expect(h.confirm).toHaveBeenCalledTimes(1);
    expect(h.container.textContent).toContain("Page 2:");
    expect(h.commits()).toBe(0);
  });

  it("blocks page navigation and retains recovery after a committed response is lost", async () => {
    const h = await mount();
    await h.edit();
    h.loseResponse();
    const approved = h.container.querySelector<HTMLInputElement>(
      ".clearance-desk__manual-confirm input",
    )!;
    await act(async () => approved.click());
    await act(async () => h.button("Save verification").click());
    expect(h.commits()).toBe(1);
    expect(h.container.textContent).toContain("Manual verification could not be confirmed");
    expect(h.button("Next students").disabled).toBe(true);
    await act(async () => h.button("Next students").click());
    expect(h.confirm).not.toHaveBeenCalled();
    expect(h.pages()).toHaveLength(0);
    expect(h.container.textContent).toContain("Page 1:");
    expect(h.button("Check original save").disabled).toBe(false);
    await act(async () => h.button("Check original save").click());
    expect(h.container.textContent).toContain("Current save status checked and refreshed");
    expect(h.commits()).toBe(1);
    expect(
      h.send.mock.calls.filter(
        ([, init]) => JSON.parse(init!.body as string).action === "verify_manual",
      ),
    ).toHaveLength(1);
  });
});
