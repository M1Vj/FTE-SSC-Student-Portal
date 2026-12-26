import { act, createElement, StrictMode, useState } from "react";
import type { Root } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import inventory from "@/domain/withheld-document-assets.json";
import { WITHHELD_DOCUMENT_MESSAGE } from "@/domain/withheld-documents";
import type { DocumentViewerDialogProps } from "@/components/public/document-viewer-dialog";

// Import the actual viewer, copy component, ResponsiveDialog and morph wrapper.
// Only missing JSDOM platform primitives are shimmed; no source extraction or
// component mocks. Animation completion is immediate, not visual acceptance.
const jsdomModule = process.env.FTE_JSDOM_MODULE;
describe.skipIf(!jsdomModule)("independent mounted document-copy lifecycle", () => {
  let dom: { window: Window & typeof globalThis };
  let createRoot: typeof import("react-dom/client").createRoot;
  let Viewer: typeof import("@/components/public/document-viewer-dialog").DocumentViewerDialog;
  let root: Root | null;
  let container: HTMLDivElement;
  let callback: ReturnType<typeof vi.fn<NonNullable<DocumentViewerDialogProps["onCopyLink"]>>>;
  let fetchGuard: ReturnType<typeof vi.fn>;
  let animate: ReturnType<typeof vi.fn>;
  let props: DocumentViewerDialogProps;

  beforeAll(async () => {
    const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
    dom = new JSDOM("<!doctype html><html><body></body></html>", {
      url: "https://synthetic.invalid",
      pretendToBeVisual: true,
    });
    for (const key of [
      "window",
      "document",
      "navigator",
      "HTMLElement",
      "HTMLDialogElement",
      "HTMLFormElement",
      "Event",
      "MouseEvent",
      "KeyboardEvent",
      "MutationObserver",
      "CustomEvent",
      "HashChangeEvent",
      "PopStateEvent",
      "Node",
    ] as const)
      vi.stubGlobal(key, key === "window" ? dom.window : dom.window[key]);
    vi.stubGlobal("getComputedStyle", dom.window.getComputedStyle.bind(dom.window));
    vi.stubGlobal("CSS", { supports: () => false });
    vi.stubGlobal("innerWidth", 1024);
    vi.stubGlobal("innerHeight", 768);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    dom.window.matchMedia = () =>
      ({
        matches: true,
        addEventListener() {},
        removeEventListener() {},
      }) as unknown as MediaQueryList;
    vi.stubGlobal("matchMedia", dom.window.matchMedia);
    dom.window.scrollTo = () => {};
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    dom.window.HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    dom.window.HTMLDialogElement.prototype.close = function () {
      this.open = false;
      this.dispatchEvent(new dom.window.Event("close"));
    };
    animate = vi.fn(() => ({ finished: Promise.resolve(), cancel() {} }));
    dom.window.HTMLElement.prototype.animate =
      animate as unknown as typeof HTMLElement.prototype.animate;
    dom.window.HTMLElement.prototype.getAnimations = () => [];
    ({ createRoot } = await import("react-dom/client"));
    ({ DocumentViewerDialog: Viewer } = await import("@/components/public/document-viewer-dialog"));
  });
  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    callback = vi
      .fn<NonNullable<DocumentViewerDialogProps["onCopyLink"]>>()
      .mockResolvedValue(true);
    fetchGuard = vi.fn(() => {
      throw new Error("Unexpected network attempt in local-only test");
    });
    vi.stubGlobal("fetch", fetchGuard);
    window.history.replaceState(null, "", "/");
    props = {
      document: { id: "synthetic-a", title: "Synthetic document A" },
      open: true,
      onOpenChange: vi.fn(),
      onCopyLink: callback,
    };
  });
  afterEach(async () => {
    if (root) await act(async () => root!.unmount());
    root = null;
    container.remove();
    expect(fetchGuard).not.toHaveBeenCalled();
  });
  afterAll(() => {
    dom.window.close();
    vi.unstubAllGlobals();
  });

  async function render(next: Partial<DocumentViewerDialogProps> = {}, strict = false) {
    props = { ...props, ...next };
    await act(async () =>
      root!.render(
        strict
          ? createElement(StrictMode, null, createElement(Viewer, props))
          : createElement(Viewer, props),
      ),
    );
  }
  it("never starts a HEAD probe or iframe for withheld records across reopen and selection changes", async () => {
    for (const file of inventory.files) {
      for (const filePath of [
        file.urlPath,
        `https://synthetic.invalid${file.urlPath}?download=1`,
      ]) {
        await render(
          {
            document: {
              id: file.path,
              title: "Record details",
              status: "Published",
              format: "PDF",
              date: "2026-10-01",
              filePath,
            },
            open: true,
          },
          true,
        );
        expect(container.textContent).toContain(WITHHELD_DOCUMENT_MESSAGE);
        expect(container.textContent).toContain("Published");
        expect(container.textContent).toContain("Record status");
        expect(container.textContent).toContain("Record published");
        expect(container.textContent).toContain("File format");
        expect(container.querySelector("iframe")).toBeNull();
        expect(container.querySelector("a[download], a.document-viewer-fallback-link")).toBeNull();
        expect(fetchGuard).not.toHaveBeenCalled();
      }
    }
    await render({ open: false });
    expect(container.querySelector("dialog")).toBeNull();
    await render({ document: { id: "missing", title: "Metadata only" }, open: true });
    expect(container.textContent).toContain("Document preview unavailable.");
    expect(container.textContent).not.toContain(WITHHELD_DOCUMENT_MESSAGE);
    await render({
      document: {
        id: "external",
        title: "Real external record",
        filePath: "https://external.test/documents/OR-2026-041.pdf",
      },
    });
    expect(container.querySelector("a[download]")?.getAttribute("href")).toBe(
      "https://external.test/documents/OR-2026-041.pdf",
    );
    expect(container.textContent).not.toContain(WITHHELD_DOCUMENT_MESSAGE);
    await render({
      document: {
        id: "encoded",
        title: "Known record",
        filePath: "https://synthetic.invalid/documents/%4fR-2026-041.pdf",
      },
    });
    expect(container.textContent).toContain(WITHHELD_DOCUMENT_MESSAGE);
    expect(fetchGuard).not.toHaveBeenCalled();
  });

  const button = () => container.querySelector<HTMLButtonElement>(".document-viewer-copy-link")!;
  const status = () => container.querySelector<HTMLElement>('dialog [role="status"]')!;
  const label = () =>
    button().querySelector('.document-viewer-copy-label [aria-hidden="false"]')!.textContent;
  async function click() {
    await act(async () => button().click());
  }
  function deferred() {
    let resolve!: (value: boolean | void) => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<boolean | void>((yes, no) => {
      resolve = yes;
      reject = no;
    });
    return {
      promise,
      resolve: async (value: boolean | void) => {
        await act(async () => resolve(value));
      },
      reject: async () => {
        await act(async () => reject(new Error("Synthetic denied clipboard")));
      },
    };
  }
  function expectIdle() {
    expect(status().textContent).toBe("");
    expect(status().className).toBe("sr-only");
    expect(button().disabled).toBe(false);
    expect(label()).toBe("Copy link");
  }

  it.each(["false", "sync-throw", "reject"] as const)(
    "renders %s failure in the active modal and permits successful retry",
    async (kind) => {
      callback
        .mockImplementationOnce(() => {
          if (kind === "false") return false;
          if (kind === "sync-throw") throw Error("Synthetic clipboard unavailable");
          return Promise.reject(Error("Synthetic clipboard unavailable"));
        })
        .mockResolvedValueOnce(true);
      await render({}, true);
      const originalStatus = status();
      expectIdle();
      expect(status().closest("dialog")!.open).toBe(true);
      expect(status().getAttribute("aria-live")).toBe("polite");
      expect(status().getAttribute("aria-atomic")).toBe("true");
      button().focus();
      await click();
      expect(status()).toBe(originalStatus);
      expect(status().textContent).toBe("Could not copy the link. Please try again.");
      expect(status().className).toBe("document-viewer-copy-error");
      expect(status().closest("dialog")).toBe(button().closest("dialog"));
      expect(button().disabled).toBe(false);
      expect(label()).toBe("Copy link");
      expect(document.activeElement).toBe(button());
      await click();
      expect(callback).toHaveBeenCalledTimes(2);
      expect(status()).toBe(originalStatus);
      expect(status().textContent).toBe("");
      expect(label()).toBe("Copied");
    },
  );

  it.each([true, undefined])("accepts callback success value %s", async (value) => {
    callback.mockResolvedValueOnce(value);
    await render();
    await click();
    expect(status().textContent).toBe("");
    expect(label()).toBe("Copied");
  });

  it.each([false, true])(
    "clears previous result %s while retry is pending and publishes retry failure",
    async (previous) => {
      const request = deferred();
      callback.mockResolvedValueOnce(previous).mockReturnValueOnce(request.promise);
      await render();
      await click();
      await click();
      expect(button().disabled).toBe(true);
      expect(status().textContent).toBe("");
      expect(label()).toBe("Copy link");
      await request.reject();
      expect(status().textContent).toContain("Could not copy");
      expect(button().disabled).toBe(false);
    },
  );

  it("guards ordinary consecutive activations through pending success", async () => {
    const request = deferred();
    callback.mockReturnValueOnce(request.promise);
    await render();
    await click();
    await click();
    await click();
    expect(callback).toHaveBeenCalledTimes(1);
    expect(button().disabled).toBe(true);
    await request.resolve(true);
    expect(label()).toBe("Copied");
    expect(button().disabled).toBe(false);
  });

  it("guards same-turn double DOM click dispatch", async () => {
    const request = deferred();
    callback.mockReturnValue(request.promise);
    await render();
    await act(async () => {
      button().click();
      button().click();
    });
    expect(callback).toHaveBeenCalledTimes(1);
    await request.resolve(false);
  });

  it.each(["resolve", "reject"] as const)(
    "isolates pending %s completion after close and reopen of same record",
    async (completion) => {
      const request = deferred();
      callback.mockReturnValueOnce(request.promise);
      await render();
      await click();
      await render({ open: false });
      expect(container.querySelector("dialog")).toBeNull();
      await render({ open: true });
      expectIdle();
      if (completion === "resolve") await request.resolve(true);
      else await request.reject();
      expectIdle();
      await click();
      expect(label()).toBe("Copied");
    },
  );

  it.each([false, true])("clears settled feedback %s across close/reopen", async (result) => {
    callback.mockResolvedValueOnce(result);
    await render();
    await click();
    await render({ open: false });
    await render({ open: true });
    expectIdle();
  });

  it.each(["resolve", "reject"] as const)(
    "isolates pending %s completion after switching records",
    async (completion) => {
      const old = deferred();
      const current = deferred();
      callback.mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise);
      await render();
      await click();
      await render({
        document: { id: "synthetic-b", title: "Synthetic document B" },
      });
      expectIdle();
      await click();
      if (completion === "resolve") await old.resolve(true);
      else await old.reject();
      expect(button().disabled).toBe(true);
      expect(status().textContent).toBe("");
      expect(label()).toBe("Copy link");
      await current.resolve(false);
      expect(status().textContent).toContain("Could not copy");
      expect(button().disabled).toBe(false);
    },
  );

  it("isolates A to B to A completion after the newly mounted A succeeds", async () => {
    const old = deferred();
    callback.mockReturnValueOnce(old.promise).mockResolvedValueOnce(true);
    await render();
    await click();
    await render({
      document: { id: "synthetic-b", title: "Synthetic document B" },
    });
    await render({
      document: { id: "synthetic-a", title: "Synthetic document A" },
    });
    await click();
    expect(label()).toBe("Copied");
    await old.resolve(false);
    expect(label()).toBe("Copied");
    expect(status().textContent).toBe("");
  });

  it("unmounts pending copy on callback removal and document nulling", async () => {
    const old = deferred();
    callback.mockReturnValueOnce(old.promise);
    await render();
    await click();
    await render({ onCopyLink: undefined });
    expect(button()).toBeNull();
    await render({ onCopyLink: callback });
    expectIdle();
    await old.reject();
    expectIdle();
    await render({ document: null });
    expect(container.querySelector("dialog")).toBeNull();
  });

  it.each(["resolve", "reject"] as const)(
    "does not recreate a dialog after unmount then pending %s",
    async (completion) => {
      const request = deferred();
      callback.mockReturnValueOnce(request.promise);
      await render();
      await click();
      await act(async () => root!.unmount());
      root = null;
      if (completion === "resolve") await request.resolve(false);
      else await request.reject();
      expect(container.childElementCount).toBe(0);
    },
  );

  it("uses real Close control to reset and reopen with pending operation isolated", async () => {
    const request = deferred();
    callback.mockReturnValueOnce(request.promise);
    function Host() {
      const [open, setOpen] = useState(true);
      return createElement(
        "div",
        null,
        createElement("button", { id: "reopen", onClick: () => setOpen(true) }, "Reopen"),
        createElement(Viewer, { ...props, open, onOpenChange: setOpen }),
      );
    }
    await act(async () => root!.render(createElement(Host)));
    await click();
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[aria-label="Close document viewer"]')!.click(),
    );
    expect(container.querySelector("dialog")).toBeNull();
    await act(async () => container.querySelector<HTMLButtonElement>("#reopen")!.click());
    expectIdle();
    await request.reject();
    expectIdle();
  });

  async function mountLibrary(reportId = "same", termIndex = 0) {
    const { DocumentsLibrary } = await import("@/components/public/documents-library");
    const { ToastProvider } = await import("@/components/ui/toast");
    const { CURRENT_PUBLICATION, PUBLIC_TERMS } = await import("@/domain/public-board-fixture");
    const { publicPublication } = await import("@/domain/amount-masking");
    const record = {
      ...CURRENT_PUBLICATION.records[0],
      id: "same",
      title: "Synthetic record",
      filePath: undefined,
    };
    const report = { ...record, id: reportId, title: "Synthetic report" };
    const publication = {
      ...publicPublication(CURRENT_PUBLICATION, "off"),
      id: `synthetic-publication-${termIndex}`,
      records: [record],
      reports: [report],
      financeDocuments: [],
      expenses: [],
      projects: [],
    };
    await act(async () => {
      root!.render(
        createElement(
          ToastProvider,
          null,
          createElement(DocumentsLibrary, {
            publication,
            term: { ...PUBLIC_TERMS[termIndex], isCurrent: termIndex === 0 },
          }),
        ),
      );
    });
    await act(async () => new Promise((resolve) => setTimeout(resolve, 30)));
  }
  async function selectHash(hash: string) {
    await act(async () => {
      window.history.pushState(null, "", hash);
      window.dispatchEvent(new dom.window.PopStateEvent("popstate"));
    });
  }
  async function clickLibraryRecord() {
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>('[aria-label="View document for Synthetic record"]')!
        .click(),
    );
  }
  function mockClipboard(promise: Promise<unknown>) {
    const writeText = vi.fn<(text: string) => Promise<unknown>>(() => promise);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    return writeText;
  }

  it("actual library isolates pending completion when hash switches record to same-ID report", async () => {
    const request = deferred();
    mockClipboard(request.promise);
    await mountLibrary();
    await clickLibraryRecord();
    await click();
    await selectHash("#reports-same");
    expect(container.querySelector("dialog h2")!.textContent).toBe("Report metadata");
    expect(container.querySelector(".responsive-dialog-heading p")!.textContent).toBe(
      "Synthetic report",
    );
    expectIdle();
    await request.reject();
    expectIdle();
  });

  it("actual library does not replace newer report URL after stale record clipboard rejection", async () => {
    const request = deferred();
    mockClipboard(request.promise);
    await mountLibrary();
    await clickLibraryRecord();
    await click();
    await selectHash("#reports-same");
    const newerURL = window.location.href;
    await request.reject();
    expect(window.location.href).toBe(newerURL);
    expect(container.querySelector(".responsive-dialog-heading p")!.textContent).toBe(
      "Synthetic report",
    );
  });

  it("actual library does not rewrite URL after Close and later clipboard rejection", async () => {
    const request = deferred();
    mockClipboard(request.promise);
    await mountLibrary();
    await clickLibraryRecord();
    await click();
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[aria-label="Close document preview"]')!.click(),
    );
    expect(container.querySelector("dialog")).toBeNull();
    const closedURL = window.location.href;
    await request.reject();
    expect(window.location.href).toBe(closedURL);
    expect(container.querySelector(".toast")).toBeNull();
  });

  it.each(["resolve", "reject"] as const)(
    "actual library suppresses stale %s URL and toast after distinct-ID record switch",
    async (completion) => {
      const request = deferred();
      mockClipboard(request.promise);
      await mountLibrary("different");
      await clickLibraryRecord();
      await click();
      await selectHash("#reports-different");
      expectIdle();
      const newerURL = window.location.href;
      if (completion === "resolve") await request.resolve(true);
      else await request.reject();
      expect(window.location.href).toBe(newerURL);
      expect(container.querySelector(".toast")).toBeNull();
      expectIdle();
    },
  );

  it("actual library suppresses URL and toast after unmount then rejection", async () => {
    const request = deferred();
    mockClipboard(request.promise);
    await mountLibrary();
    await clickLibraryRecord();
    await click();
    await act(async () => root!.unmount());
    root = null;
    window.history.pushState(null, "", "#newer-navigation");
    const newerURL = window.location.href;
    await request.reject();
    expect(window.location.href).toBe(newerURL);
    expect(container.childElementCount).toBe(0);
  });

  it("actual library isolates old same-record failure after Close and successful reopen retry", async () => {
    const request = deferred();
    const write = mockClipboard(request.promise);
    // Explicit first pending attempt, then immediate success on the reopened copy.
    write.mockReset().mockReturnValueOnce(request.promise).mockResolvedValueOnce(undefined);
    await mountLibrary();
    await clickLibraryRecord();
    await click();
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[aria-label="Close document preview"]')!.click(),
    );
    await clickLibraryRecord();
    await click();
    expect(label()).toBe("Copied");
    const newerURL = window.location.href;
    await request.reject();
    expect(label()).toBe("Copied");
    expect(status().textContent).toBe("");
    expect(window.location.href).toBe(newerURL);
    expect(container.querySelector(".toast")!.textContent).toBe("Document link copied.");
  });

  it("negative control: false callback publishes failure status after actual Copy click", async () => {
    callback.mockResolvedValueOnce(false);
    await render();
    await click();
    expect(callback).toHaveBeenCalledTimes(1);
    expect(container.querySelector('dialog [role="status"]')?.textContent).toBe(
      "Could not copy the link. Please try again.",
    );
  });

  it("actual library current rejection keeps its term-pinned manual-copy fallback and modal feedback", async () => {
    const request = deferred();
    const write = mockClipboard(request.promise);
    await mountLibrary();
    await clickLibraryRecord();
    await click();
    await request.reject();
    expect(write).toHaveBeenCalledTimes(1);
    const copiedURL = new URL(write.mock.calls[0][0]);
    expect(copiedURL.hash).toBe("#records-same");
    expect(copiedURL.searchParams.get("term")).toBe("ay-2026-2027-first-semester");
    expect(window.location.href).toBe(copiedURL.href);
    expect(status().textContent).toBe("Could not copy the link. Please try again.");
    expect(container.querySelector(".toast")!.textContent).toBe(
      "Could not copy. You can copy the link from your address bar.",
    );
  });

  it("actual library missing clipboard still permits manual fallback and retry", async () => {
    Object.defineProperty(navigator, "clipboard", {
      value: undefined,
      configurable: true,
    });
    await mountLibrary();
    await clickLibraryRecord();
    await click();
    expect(status().textContent).toContain("Could not copy");
    expect(window.location.hash).toBe("#records-same");
    mockClipboard(Promise.resolve());
    await click();
    expect(label()).toBe("Copied");
    expect(status().textContent).toBe("");
  });

  it("actual library current success preserves URL and reports Copied", async () => {
    const write = mockClipboard(Promise.resolve());
    await mountLibrary();
    await clickLibraryRecord();
    const before = window.location.href;
    await click();
    expect(write).toHaveBeenCalledTimes(1);
    expect(window.location.href).toBe(before);
    expect(label()).toBe("Copied");
    expect(status().textContent).toBe("");
  });

  it.each(["resolve", "reject"] as const)(
    "actual library preserves newer same-identity location after stale %s",
    async (completion) => {
      const request = deferred();
      mockClipboard(request.promise);
      await mountLibrary();
      await clickLibraryRecord();
      await click();
      await selectHash("?newer=kept#records-same");
      expect(container.querySelector(".responsive-dialog-heading p")!.textContent).toBe(
        "Synthetic record",
      );
      const newerURL = window.location.href;
      if (completion === "resolve") await request.resolve(true);
      else await request.reject();
      expect(window.location.href).toBe(newerURL);
      expect(container.querySelector(".toast")).toBeNull();
    },
  );

  it.each(["resolve", "reject"] as const)(
    "actual library suppresses stale %s feedback after term change",
    async (completion) => {
      const request = deferred();
      mockClipboard(request.promise);
      await mountLibrary();
      await clickLibraryRecord();
      await click();
      await mountLibrary("same", 1);
      expect(container.querySelector("dialog")).toBeNull();
      await clickLibraryRecord();
      expectIdle();
      const newerURL = window.location.href;
      if (completion === "resolve") await request.resolve(true);
      else await request.reject();
      expect(window.location.href).toBe(newerURL);
      expect(container.querySelector(".toast")).toBeNull();
      expectIdle();
    },
  );
});
