import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { expect, it, vi } from "vitest";

const jsdomModule = process.env.FTE_JSDOM_MODULE;
const actions = vi.hoisted(() => ({ list: vi.fn(), toggle: vi.fn(), upload: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/server/admin/actions/documents", () => ({
  setDocumentVisibilityAction: actions.toggle,
  documentDownloadAction: vi.fn(),
  removeDocumentAction: vi.fn(),
}));
vi.mock("@/components/admin/shared/document-upload-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/admin/shared/document-upload-client")>()),
  uploadDocument: actions.upload,
  loadDocuments: actions.list,
}));

it.skipIf(!jsdomModule)(
  "renders accessible private rows, per-file progress and a retryable inline failure",
  async () => {
    const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
    const dom = new JSDOM("<div id='root'></div>", { url: "https://unit.invalid" });
    let root: Root | undefined;
    try {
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
      dom.window.matchMedia = () =>
        ({
          matches: false,
          addEventListener() {},
          removeEventListener() {},
        }) as unknown as MediaQueryList;
      dom.window.HTMLDialogElement.prototype.close = function () {
        this.open = false;
      };
      const { createRoot } = await import("react-dom/client");
      const { DocumentList } = await import("@/components/admin/shared/document-list");
      const { AdminIdentityProvider } = await import("@/components/admin/ui/admin-identity");
      const { UploadFailure } = await import("@/components/admin/shared/document-upload-client");
      const host = document.querySelector("#root")!;
      root = createRoot(host);
      actions.list.mockResolvedValue([]);
      const render = (isSuperAdmin: boolean) =>
        act(async () =>
          root!.render(
            createElement(
              AdminIdentityProvider,
              { identity: { accountId: "test", isSuperAdmin, displayName: "Test", email: "" } },
              createElement(DocumentList, {
                parent: { section: "projects", id: "test" },
                removalLocked: true,
              }),
            ),
          ),
        );
      await render(true);
      expect(host.textContent).toContain("No documents yet.");
      const input = host.querySelector<HTMLInputElement>("input[type=file]")!;
      expect(input.multiple).toBe(true);
      expect(input.accept).toContain("application/pdf");
      const file = new dom.window.File(["%PDF-1.7"], "Budget.pdf", { type: "application/pdf" });
      Object.defineProperty(input, "files", { value: [file] });
      let reject!: (error: Error) => void;
      actions.upload.mockImplementationOnce((_parent, _id, _file, progress) => {
        progress(40);
        return new Promise((_resolve, rejectUpload) => {
          reject = rejectUpload;
        });
      });
      await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
      expect(host.querySelector("[role=status]")?.textContent).toBe("Uploading 40%…");
      await act(async () => reject(new UploadFailure("Network unavailable.", true)));
      expect(host.querySelector("[role=alert]")?.textContent).toBe("Network unavailable.");
      expect(
        [...host.querySelectorAll("button")].find(
          (button) => button.textContent === "Add documents",
        )?.disabled,
      ).toBe(false);
      const documentRow = {
        id: "pdf",
        name: "Budget.pdf",
        type: "application/pdf",
        bytes: 1200,
        isPublic: false,
        removing: false,
      };
      const retry = [...host.querySelectorAll("button")].find(
        (button) => button.textContent === "Retry",
      )!;
      actions.upload.mockRejectedValueOnce(new UploadFailure("Invalid PDF."));
      await act(async () => retry.click());
      expect(host.querySelector("[role=alert]")?.textContent).toBe("Invalid PDF.");
      expect(
        [...host.querySelectorAll("button")].some((button) => button.textContent === "Retry"),
      ).toBe(false);
      const dismiss = host.querySelector<HTMLButtonElement>(
        "button[aria-label='Dismiss Budget.pdf']",
      )!;
      await act(async () => dismiss.click());
      expect(host.textContent).toContain("No documents yet.");
      actions.upload.mockResolvedValueOnce(documentRow);
      await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
      const toggle = host.querySelector<HTMLInputElement>("[role=switch]")!;
      expect(toggle.getAttribute("aria-label")).toBe("Show Budget.pdf on public site");
      expect(toggle.checked).toBe(false);
      expect(host.querySelector("[title='Budget.pdf']")).not.toBeNull();
      const deletion = host.querySelector("button[aria-label='Delete Budget.pdf']");
      expect(deletion?.textContent).toBe("Delete");
      actions.toggle.mockResolvedValue({ ok: true, data: { ...documentRow, isPublic: true } });
      await act(async () => toggle.click());
      expect(toggle.checked).toBe(true);
      expect(actions.toggle).toHaveBeenCalledWith({ section: "projects", id: "test" }, "pdf", true);
      await render(false);
      expect(toggle.disabled).toBe(true);
      expect(host.querySelector("button[aria-label='Delete Budget.pdf']")).toBeNull();
      expect(
        host.querySelector<HTMLButtonElement>("button[aria-label='Request deletion of Budget.pdf']")
          ?.disabled,
      ).toBe(false);
    } finally {
      if (root) await act(async () => root!.unmount());
      dom.window.close();
      vi.unstubAllGlobals();
    }
  },
);
