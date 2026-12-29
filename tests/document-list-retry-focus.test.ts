import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UploadFailure } from "@/components/admin/shared/document-upload-client";

const jsdomModule = process.env.FTE_JSDOM_MODULE;
const actions = vi.hoisted(() => ({ list: vi.fn(), upload: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/server/admin/actions/documents", () => ({
  setDocumentVisibilityAction: vi.fn(),
  documentDownloadAction: vi.fn(),
  removeDocumentAction: vi.fn(),
}));
vi.mock("@/components/admin/shared/document-upload-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/admin/shared/document-upload-client")>()),
  uploadDocument: actions.upload,
  loadDocuments: actions.list,
}));

const saved = {
  id: "saved",
  name: "Budget.pdf",
  type: "application/pdf",
  bytes: 8,
  isPublic: false,
  wasPublic: false,
  removing: false,
};

describe.skipIf(!jsdomModule)("document retry focus", () => {
  let root: Root;
  beforeEach(async () => {
    const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
    const dom = new JSDOM("<button id='outside'>Other work</button><div id='root'></div>", {
      url: "https://unit.invalid",
    });
    for (const name of [
      "window",
      "document",
      "navigator",
      "HTMLElement",
      "HTMLDialogElement",
      "Event",
      "MouseEvent",
      "Node",
    ] as const)
      vi.stubGlobal(name, name === "window" ? dom.window : dom.window[name]);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    dom.window.HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
    const { createRoot } = await import("react-dom/client");
    root = createRoot(document.querySelector("#root")!);
    actions.list.mockReset().mockResolvedValue([]);
    actions.upload.mockReset().mockRejectedValue(new UploadFailure("Retry later.", true));
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    window.close();
    vi.unstubAllGlobals();
  });

  async function mount(...names: string[]) {
    const { DocumentList } = await import("@/components/admin/shared/document-list");
    await act(async () =>
      root.render(
        createElement(DocumentList, {
          parent: { section: "finances", id: "term" },
        }),
      ),
    );
    if (!names.length) return;
    const input = document.querySelector<HTMLInputElement>("input[type=file]")!;
    Object.defineProperty(input, "files", {
      value: names.map((name) => new window.File(["%PDF-1.7"], name, { type: saved.type })),
    });
    await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
  }

  function button(label: string) {
    const match = [...document.querySelectorAll("button")].find(
      (button) => (button.getAttribute("aria-label") ?? button.textContent) === label,
    );
    expect(match, label).toBeDefined();
    return match!;
  }
  async function activate(label: string) {
    const target = button(label);
    target.focus();
    expect(document.activeElement).toBe(target);
    await act(async () => target.click());
  }

  it("keeps upload focus through progress and repeated failure", async () => {
    await mount(saved.name);
    const retry = "Retry upload of Budget.pdf";
    const pending = Promise.withResolvers<never>();
    actions.upload.mockReturnValueOnce(pending.promise);
    await activate(retry);
    expect(document.activeElement).toBe(document.querySelector("[role=status]")!.closest("li"));
    await act(async () => pending.reject(new UploadFailure("Still offline.", true)));
    expect(document.activeElement).toBe(button(retry));
    expect(actions.upload.mock.calls[1]![1]).toBe(actions.upload.mock.calls[0]![1]);
  });

  it("offers Dismiss after terminal failure and Add after the last dismissal", async () => {
    await mount(saved.name);
    const retry = "Retry upload of Budget.pdf";
    actions.upload.mockRejectedValueOnce(new UploadFailure("Invalid PDF."));
    await activate(retry);
    expect(document.activeElement).toBe(button("Dismiss Budget.pdf"));
    await activate("Dismiss Budget.pdf");
    expect(document.querySelector("li")).toBeNull();
    expect(document.activeElement).toBe(button("Add documents"));
  });

  it("moves to the next then previous failed file and returns to Add after the last retry succeeds", async () => {
    await mount("Budget.pdf", "Budget.pdf", "Agenda.pdf");
    actions.upload.mockResolvedValueOnce(saved);
    await activate("Retry upload of Budget.pdf (1 of 2)");
    expect(document.activeElement).toBe(button("Retry upload of Budget.pdf"));
    await activate("Dismiss Agenda.pdf");
    expect(document.activeElement).toBe(button("Retry upload of Budget.pdf"));
    actions.upload.mockResolvedValueOnce({ ...saved, id: "second" });
    await activate("Retry upload of Budget.pdf");
    expect(document.activeElement).toBe(button("Add documents"));
    expect(button("Download Budget.pdf (2 of 2)")).toBeDefined();
  });

  it("skips an upload in flight and ignores its late completion", async () => {
    await mount("First.pdf", saved.name, "Last.pdf");
    const pending = Promise.withResolvers<typeof saved>();
    actions.upload.mockReturnValueOnce(pending.promise);
    await activate("Retry upload of Budget.pdf");
    await activate("Dismiss First.pdf");
    const next = button("Retry upload of Last.pdf");
    expect(document.activeElement).toBe(next);
    await act(async () => pending.resolve(saved));
    expect(document.activeElement).toBe(next);
  });

  it.each(["success", "failure"])("respects changed focus after upload %s", async (outcome) => {
    await mount(saved.name);
    const pending = Promise.withResolvers<typeof saved>();
    actions.upload.mockReturnValueOnce(pending.promise);
    await activate("Retry upload of Budget.pdf");
    const outside = button("Other work");
    outside.focus();
    await act(async () => {
      if (outcome === "success") pending.resolve(saved);
      else pending.reject(new UploadFailure("Retry later.", true));
    });
    expect(document.activeElement).toBe(outside);
  });

  it("keeps focus on the list retry while loading, then offers Retry or Add", async () => {
    const retry = "Retry loading documents";
    const pending = Promise.withResolvers<never>();
    actions.list
      .mockRejectedValueOnce(new UploadFailure("Offline.", true))
      .mockReturnValueOnce(pending.promise);
    await mount();
    await activate(retry);
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement?.textContent).toContain("Loading documents");
    await act(async () => pending.reject(new UploadFailure("Still offline.", true)));
    expect(document.activeElement).toBe(button(retry));
    await activate(retry);
    expect(document.activeElement).toBe(button("Add documents"));
  });

  it("keeps a terminal list error readable when Retry is no longer available", async () => {
    actions.list
      .mockRejectedValueOnce(new UploadFailure("Offline.", true))
      .mockRejectedValueOnce(new UploadFailure("Reload the editor."));
    await mount();
    await activate("Retry loading documents");
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement?.textContent).toBe("Reload the editor.");
    expect(button("Add documents").disabled).toBe(true);
  });

  it("does not reclaim focus when a list retry finishes elsewhere", async () => {
    const pending = Promise.withResolvers<never[]>();
    actions.list
      .mockRejectedValueOnce(new UploadFailure("Offline.", true))
      .mockReturnValueOnce(pending.promise);
    await mount();
    await activate("Retry loading documents");
    const outside = button("Other work");
    outside.focus();
    await act(async () => pending.resolve([]));
    expect(document.activeElement).toBe(outside);
  });
});
