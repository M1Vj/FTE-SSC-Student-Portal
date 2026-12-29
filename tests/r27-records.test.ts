import { readFileSync } from "node:fs";
import { act, createElement, type ComponentProps, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminRecord } from "@/domain/admin-data";
import {
  clampRecordPage,
  diffRecordFields,
  findRecordFieldConflicts,
  isRecordEditReloadError,
  isVersionConflictError,
  parseRecordStatusFilter,
  rebaseRecordDraft,
  recordFormErrorItems,
  recordPageSizeForWidth,
  recordSnapshotKey,
  recordsPageHref,
  resolveRecordDraftWithLatest,
  shouldRewriteRecordPage,
  validateRecordFile,
} from "@/components/admin/records/records-helpers";

const recordMocks = vi.hoisted(() => ({
  status: vi.fn(),
  update: vi.fn(),
  correct: vi.fn(),
  history: vi.fn(),
  toast: vi.fn(),
}));
vi.mock("@/server/admin/actions/records", () => ({
  setRecordStatusAction: recordMocks.status,
  updateRecordAction: recordMocks.update,
}));
vi.mock("@/server/admin/actions/corrections", () => ({
  correctEntityAction: recordMocks.correct,
}));
vi.mock("@/server/admin/actions/history", () => ({
  loadEntityHistoryPageAction: recordMocks.history,
}));
vi.mock("@/components/admin/settings/lists-context", () => ({
  useOptionSettings: () => undefined,
}));
vi.mock("@/components/admin/ui/permanent-delete-button", () => ({
  PermanentDeleteButton: ({ disabled }: { disabled?: boolean }) =>
    createElement("button", { type: "button", disabled, "data-testid": "delete-record" }, "Delete"),
}));
vi.mock("@/components/admin/ui/reason-dialog", () => ({
  isReasonValid: (value: string) => value.trim().length >= 10 && value.trim().length <= 500,
}));
vi.mock("@/components/admin/ui/guarded-link", () => ({ GuardedLink: () => null }));
vi.mock("@/components/admin/shared/format-date", () => ({
  formatAdminDate: (value: string | Date) => String(value),
}));
vi.mock("@/domain/site-settings", () => ({
  optionList: () => [
    { value: "Minutes", label: "Minutes" },
    { value: "Memorandum", label: "Memorandum" },
    { value: "Executive Order", label: "Executive Order" },
  ],
  optionValues: () => ["Minutes", "Memorandum", "Executive Order"],
  optionLabel: (_settings: unknown, _list: string, value: string) => value,
}));
vi.mock("@/components/admin/ui", async () => {
  const dialogs = await import("@/components/admin/ui/dialogs");
  const { HistoryButton, HistoryView } = await import("@/components/admin/ui/history");
  const { Button } = await import("@/components/admin/ui/buttons");
  const unused = () => null;
  return {
    ...dialogs,
    Button,
    TextField: ({
      id,
      label,
      value,
      onChange,
      disabled,
      error,
    }: {
      id: string;
      label: string;
      value: string;
      onChange: (event: unknown) => void;
      disabled?: boolean;
      error?: string;
    }) =>
      createElement(
        "label",
        { htmlFor: id },
        label,
        createElement("input", { id, value, onChange, disabled }),
        error ? createElement("span", { role: "alert" }, error) : null,
      ),
    SelectField: ({
      id,
      label,
      value,
      onChange,
      disabled,
      children,
      error,
    }: {
      id: string;
      label: string;
      value: string;
      onChange: (event: unknown) => void;
      disabled?: boolean;
      children?: ReactNode;
      error?: string;
    }) =>
      createElement(
        "label",
        { htmlFor: id },
        label,
        createElement("select", { id, value, onChange, disabled }, children),
        error ? createElement("span", { role: "alert" }, error) : null,
      ),
    DateField: ({
      id,
      label,
      value,
      onChange,
      disabled,
      error,
    }: {
      id: string;
      label: string;
      value: string;
      onChange: (event: unknown) => void;
      disabled?: boolean;
      error?: string;
    }) =>
      createElement(
        "label",
        { htmlFor: id },
        label,
        createElement("input", { id, type: "date", value, onChange, disabled }),
        error ? createElement("span", { role: "alert" }, error) : null,
      ),
    TextareaField: ({
      id,
      label,
      value,
      onChange,
      disabled,
      error,
    }: {
      id: string;
      label: string;
      value: string;
      onChange: (event: unknown) => void;
      disabled?: boolean;
      error?: string;
    }) =>
      createElement(
        "label",
        { htmlFor: id },
        label,
        createElement("textarea", { id, value, onChange, disabled }),
        error ? createElement("span", { role: "alert" }, error) : null,
      ),
    ErrorSummary: ({ errors }: { errors: readonly { message: string }[] }) =>
      errors.length > 0
        ? createElement(
            "div",
            { role: "alert", "data-error-summary": "true" },
            errors.map((err, idx) => createElement("p", { key: idx }, err.message)),
          )
        : null,
    FileField: unused,
    HistoryButton,
    HistoryView,
    StatusChip: ({ children }: ComponentProps<"span">) => createElement("span", null, children),
    useToast: () => recordMocks.toast,
    useUnsavedChangesGuard: () => undefined,
  };
});

import { RecordDetailDialog } from "@/components/admin/records/record-detail-dialog";

function makeRecord(
  overrides: Partial<AdminRecord> & Pick<AdminRecord, "id" | "title">,
): AdminRecord {
  return {
    type: "Minutes",
    docDate: "2026-09-20",
    status: "Draft",
    updatedAt: "2026-10-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("r27 records mobile pagination & URL query state", () => {
  it("accepts saved status aliases and ignores unknown filter names", () => {
    expect(parseRecordStatusFilter("Published")).toBe("Public");
    expect(parseRecordStatusFilter("Needs review")).toBe("Waiting for review");
    for (const name of ["constructor", "toString", "__proto__", "valueOf"]) {
      expect(parseRecordStatusFilter(name)).toBe("All");
    }
  });

  it("does not clamp a mobile ?page= deep link before viewport width is measured", () => {
    const count = 23;
    const requestedPage = 2;
    const assumedDesktopSize = recordPageSizeForWidth(1440);
    const desktopClamped = clampRecordPage(requestedPage, count, assumedDesktopSize);
    expect(desktopClamped).toBe(1);
    // Before hydration measures window.innerWidth (null), never rewrite ?page=2 away.
    expect(shouldRewriteRecordPage(requestedPage, desktopClamped, null)).toBe(false);

    // Once measured on a 390px phone (10 rows/page), ?page=2 is valid and stays untouched.
    const phoneSize = recordPageSizeForWidth(390);
    const phonePage = clampRecordPage(requestedPage, count, phoneSize);
    expect(phonePage).toBe(2);
    expect(shouldRewriteRecordPage(requestedPage, phonePage, 390)).toBe(false);

    // Out-of-range pages still clamp once width is known on both phone and desktop.
    expect(shouldRewriteRecordPage(9, clampRecordPage(9, count, phoneSize), 390)).toBe(true);
    expect(shouldRewriteRecordPage(2, desktopClamped, 1440)).toBe(true);
  });

  it("preserves consecutive rapid filter updates when applied from the latest written query", () => {
    const step1 = recordsPageHref(new URLSearchParams(""), { status: "Draft", page: 1 });
    expect(step1).toBe("/admin/records?status=Draft");

    const latestQuery = new URLSearchParams(step1.slice(step1.indexOf("?") + 1));
    const step2 = recordsPageHref(latestQuery, { types: ["Minutes"], page: 1 });
    expect(step2).toBe("/admin/records?status=Draft&type=Minutes");
  });

  it("wires viewport guard, currentQuery ref, stale id cleanup and keyboard clear focus in explorer", () => {
    const source = readFileSync("src/components/admin/records/records-explorer.tsx", "utf8");
    expect(source).toContain("shouldRewriteRecordPage(requestedPage, page, viewportWidth)");
    expect(source).toContain("const currentQuery = useRef(searchParams.toString());");
    expect(source).toContain('const staleId = searchParams.has("id") && selectedRecord === null;');
    expect(source).toContain(
      'selectedTypes.map((type) => optionLabel(optionSettings, "documentTypes", type))',
    );
    expect(source).toContain("if (event.detail === 0)");
  });
});

describe("r27 records stale edit reload, rebasing and locked-record recovery", () => {
  it("recognizes version conflicts and server locked-record rejections as reloadable edit errors", () => {
    const conflict = { code: "conflict", message: "Someone changed this item. Reload and review." };
    const transport = {
      code: "upstream_error",
      message:
        "Could not confirm the save. Your changes are kept. Reload and review before trying again.",
      fieldErrors: { version: "Reload and review before trying again." },
    };
    const sandboxLocked = {
      code: "invalid_input",
      message: "Published and archived records change only through a correction with a reason.",
      fieldErrors: { record: "Use Correct with a reason instead of Edit." },
    };
    const liveLocked = {
      code: "invalid_input",
      message:
        "Published and archived records change only through a correction with a reason. Use Correct instead of Edit.",
      fieldErrors: {
        reason: "Write a reason between 10 and 500 characters.",
        corrections: "Turn on corrections in Settings to correct this record.",
      },
    };
    const ordinaryFieldError = {
      code: "invalid_input",
      message: "Record input is invalid.",
      fieldErrors: { title: "Use at least 3 characters." },
    };

    expect(isRecordEditReloadError(conflict)).toBe(true);
    expect(isRecordEditReloadError(transport)).toBe(true);
    expect(isRecordEditReloadError(sandboxLocked)).toBe(true);
    expect(isRecordEditReloadError(liveLocked)).toBe(true);
    expect(isRecordEditReloadError(ordinaryFieldError)).toBe(false);
    // Existing isVersionConflictError contract stays strict for ordinary reason failures.
    expect(isVersionConflictError(sandboxLocked)).toBe(false);
  });

  it("rebases untouched fields onto the latest server record without losing local edits", () => {
    const base = { title: "Session Minutes", type: "Minutes", docDate: "2026-09-20" };
    const localDraft = {
      title: "Session 11 Minutes (checked)",
      type: "Minutes",
      docDate: "2026-09-20",
    };
    const latestFromServer = makeRecord({
      id: "REC-001",
      title: "Session Minutes",
      type: "Memorandum",
      docDate: "2026-09-22",
      updatedAt: "2026-10-02T00:00:00.000Z",
    });

    const rebased = rebaseRecordDraft(base, localDraft, latestFromServer);
    expect(rebased).toEqual({
      title: "Session 11 Minutes (checked)",
      type: "Memorandum",
      docDate: "2026-09-22",
    });
    // Diffing the rebased draft against latest touches ONLY the field the officer edited.
    expect(diffRecordFields(latestFromServer, rebased)).toEqual([
      { label: "Title", from: "Session Minutes", to: "Session 11 Minutes (checked)" },
    ]);
  });

  it("keeps the officer's local edit when both sides changed the same field", () => {
    const base = { title: "Original", type: "Minutes", docDate: "2026-09-20" };
    const localDraft = { title: "Officer A title", type: "Minutes", docDate: "2026-09-20" };
    const latestFromServer = makeRecord({
      id: "REC-001",
      title: "Officer B title",
      type: "Minutes",
      docDate: "2026-09-20",
    });

    const rebased = rebaseRecordDraft(base, localDraft, latestFromServer);
    expect(rebased.title).toBe("Officer A title");
    expect(diffRecordFields(latestFromServer, rebased)).toEqual([
      { label: "Title", from: "Officer B title", to: "Officer A title" },
    ]);
  });

  it("never destroys edit drafts via window.location.reload and protects cancel/discard/correction flows", () => {
    const source = readFileSync("src/components/admin/records/record-detail-dialog.tsx", "utf8");
    expect(source).not.toContain("window.location.reload");
    expect(source).toContain("Use latest version");
    expect(source).toContain("Continue as correction");
    expect(source).toContain("const [correctVersion, setCorrectVersion]");
    expect(source).toContain("const [correctBase, setCorrectBase]");
    expect(source).toContain('data-record-detail-action="edit"');
    expect(source).toContain('data-record-detail-action="correct"');
    expect(source).toContain("disabled={anyPending}");
    expect(source).toContain('initialFocus={activeId === "discard" ? "cancel" : "title"}');
    expect(source).toContain("function discardAllAndClose()");
    expect(source).toContain("clearUntouchedDraft");
    expect(source).toContain('{option.archived ? " (archived)" : ""}');
    expect(source).not.toContain("correctVersion ?? recordVersion");
    expect(source).not.toContain("Reloaded the latest version. Review it before saving.");
  });

  it("detects competing field edits and resolves them explicitly while untouched fields follow latest", () => {
    const base = { title: "Original", type: "Minutes", docDate: "2026-09-20" };
    const localDraft = { title: "Officer A title", type: "Minutes", docDate: "2026-09-21" };
    const latestFromServer = makeRecord({
      id: "REC-001",
      title: "Officer B title",
      type: "Memorandum",
      docDate: "2026-09-20",
      updatedAt: "2026-10-02T00:00:00.000Z",
    });

    expect(findRecordFieldConflicts(base, localDraft, latestFromServer)).toEqual([
      {
        field: "title",
        label: "Title",
        base: "Original",
        latest: "Officer B title",
        draft: "Officer A title",
      },
    ]);
    expect(
      resolveRecordDraftWithLatest(base, localDraft, latestFromServer, "use-latest-on-conflicts"),
    ).toEqual({
      title: "Officer B title",
      type: "Memorandum",
      docDate: "2026-09-21",
    });
    expect(
      resolveRecordDraftWithLatest(base, localDraft, latestFromServer, "keep-draft-on-conflicts"),
    ).toEqual({
      title: "Officer A title",
      type: "Memorandum",
      docDate: "2026-09-21",
    });
    expect(recordSnapshotKey(latestFromServer)).not.toBe(
      recordSnapshotKey({ ...latestFromServer, updatedAt: "2026-10-03T00:00:00.000Z" }),
    );
  });
});

describe("r27 records error summaries, focus safety and attachment validation", () => {
  it("surfaces message-only server errors and anchors non-field errors to the focusable form", () => {
    expect(
      recordFormErrorItems({
        clientErrors: {},
        serverError: { message: "Someone changed this item. Reload and review." },
        formId: "record-edit-form",
        fieldPrefix: "record-edit",
      }),
    ).toEqual([
      { fieldId: "record-edit-form", message: "Someone changed this item. Reload and review." },
    ]);

    expect(
      recordFormErrorItems({
        clientErrors: {},
        serverError: {
          message:
            "Could not confirm the save. Your changes are kept. Reload and review before trying again.",
          fieldErrors: { version: "Reload and review before trying again." },
        },
        formId: "record-form",
        fieldPrefix: "record",
      }),
    ).toEqual([
      {
        fieldId: "record-form",
        message:
          "Could not confirm the save. Your changes are kept. Reload and review before trying again.",
      },
    ]);

    expect(
      recordFormErrorItems({
        clientErrors: {},
        serverError: {
          message: "Published and archived records change only through a correction with a reason.",
          fieldErrors: { record: "Use Correct with a reason instead of Edit." },
        },
        formId: "record-edit-form",
        fieldPrefix: "record-edit",
      }),
    ).toEqual([
      {
        fieldId: "record-edit-form",
        message: "Published and archived records change only through a correction with a reason.",
      },
      {
        fieldId: "record-edit-form",
        label: "Record",
        message: "Use Correct with a reason instead of Edit.",
      },
    ]);

    expect(
      recordFormErrorItems({
        clientErrors: { title: "Use 3 to 160 characters." },
        serverError: {
          message: "Record input is invalid.",
          fieldErrors: { docDate: "Enter a real calendar date." },
        },
        formId: "record-form",
        fieldPrefix: "record",
      }),
    ).toEqual([
      { fieldId: "record-docDate", label: "Document date", message: "Enter a real calendar date." },
      { fieldId: "record-title", label: "Title", message: "Use 3 to 160 characters." },
    ]);
  });

  it("removes keystroke focus-steal loop and deduplicates result effects in RecordFormDialog", () => {
    const source = readFileSync("src/components/admin/records/record-form-dialog.tsx", "utf8");
    expect(source).toContain('id="record-form"\n      tabIndex={-1}');
    expect(source).toContain("handledResultRef");
    expect(source).toContain("dismissedResult");
    expect(source).toContain("showBack: false");
    expect(source).toContain('initialFocus={discarding ? "cancel" : "title"}');
    expect(source).not.toMatch(/useEffect\(\(\) => \{\s*if \(errorItems\.length === 0\) return;/);
  });

  it("rejects parameterized and mixed-case SVG MIME types while allowing valid PDFs and photos", () => {
    expect(
      validateRecordFile({ name: "scan.png", type: "image/svg+xml;charset=utf-8", size: 1024 }),
    ).toContain("SVG files are not allowed");
    expect(validateRecordFile({ name: "scan.png", type: "image/SVG+XML", size: 1024 })).toContain(
      "SVG files are not allowed",
    );
    expect(validateRecordFile({ name: "scan.png", type: "IMAGE/SVG+XML", size: 1024 })).toContain(
      "SVG files are not allowed",
    );
    expect(
      validateRecordFile({
        name: "minutes.pdf",
        type: "application/pdf;charset=binary",
        size: 512,
      }),
    ).toBeUndefined();
    expect(validateRecordFile({ name: "photo.png", type: "IMAGE/PNG", size: 512 })).toBeUndefined();
  });
});

const jsdomModule = process.env.FTE_JSDOM_MODULE;
describe.skipIf(!jsdomModule)(
  "r27 mounted RecordDetailDialog conflict, reload and draft guards",
  () => {
    let dom: { window: Window & typeof globalThis };
    let root: Root | null = null;
    let container: HTMLDivElement;
    let createRoot: typeof import("react-dom/client").createRoot;

    beforeAll(async () => {
      const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
      dom = new JSDOM("<!doctype html><html><body></body></html>", {
        url: "https://synthetic.invalid/admin/records",
      });
      const win = dom.window as Window & typeof globalThis;
      const dialogProto = win.HTMLDialogElement.prototype;
      Object.defineProperties(dialogProto, {
        showModal: {
          configurable: true,
          value(this: HTMLDialogElement) {
            this.setAttribute("open", "");
            Object.defineProperty(this, "open", {
              value: true,
              configurable: true,
              writable: true,
            });
          },
        },
        close: {
          configurable: true,
          value(this: HTMLDialogElement) {
            this.removeAttribute("open");
            Object.defineProperty(this, "open", {
              value: false,
              configurable: true,
              writable: true,
            });
          },
        },
      });
      for (const key of [
        "window",
        "document",
        "navigator",
        "Node",
        "HTMLElement",
        "HTMLDialogElement",
        "HTMLInputElement",
        "HTMLSelectElement",
        "HTMLTextAreaElement",
        "FormData",
        "Event",
        "MouseEvent",
        "KeyboardEvent",
      ] as const) {
        vi.stubGlobal(key, key === "window" ? win : win[key]);
      }
      vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
      vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => {
        fn(0);
        return 1;
      });
      vi.stubGlobal("cancelAnimationFrame", () => undefined);
      Object.defineProperty(win, "matchMedia", { value: () => ({ matches: true }) });
      ({ createRoot } = await import("react-dom/client"));
    });

    beforeEach(() => {
      vi.clearAllMocks();
      container = document.createElement("div");
      document.body.appendChild(container);
    });

    afterEach(async () => {
      if (root) await act(async () => root!.unmount());
      root = null;
      container.remove();
    });

    afterAll(() => {
      dom.window.close();
      vi.unstubAllGlobals();
    });

    async function renderDialog(props: {
      record: AdminRecord | null;
      open?: boolean;
      onOpenChange?: (open: boolean) => void;
      onChanged?: () => void | Promise<void>;
      allowCorrections?: boolean | null;
    }) {
      root ??= createRoot(container);
      await act(async () => {
        root!.render(
          createElement(RecordDetailDialog, {
            record: props.record,
            open: props.open ?? true,
            onOpenChange: props.onOpenChange ?? vi.fn(),
            onChanged: props.onChanged ?? vi.fn(),
            allowCorrections: props.allowCorrections,
          }),
        );
      });
    }

    function findButton(label: string): HTMLButtonElement | undefined {
      const dialog = document.querySelector("dialog[open]");
      if (!dialog) return undefined;
      return Array.from(dialog.querySelectorAll("button")).find(
        (btn) => !btn.closest("[hidden]") && btn.textContent?.trim() === label,
      );
    }

    function setValue(
      element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
      value: string,
    ) {
      const proto =
        element instanceof dom.window.HTMLTextAreaElement
          ? dom.window.HTMLTextAreaElement.prototype
          : element instanceof dom.window.HTMLSelectElement
            ? dom.window.HTMLSelectElement.prototype
            : dom.window.HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(element, value);
      element.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
      element.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    }

    it("keeps events and display names when the next page fails and retries the same cursor", async () => {
      const record = makeRecord({ id: "REC-history", title: "Minutes" });
      const event = {
        id: "first",
        label: "Created",
        actor: "private-id",
        actorDisplayName: "Secretary",
        at: "2026-10-01T00:00:00Z",
      };
      recordMocks.history
        .mockResolvedValueOnce({
          ok: true,
          data: { events: [event], hasOlder: true, cursor: "next" },
        })
        .mockResolvedValueOnce({ ok: false, error: { message: "unavailable" } })
        .mockResolvedValueOnce({
          ok: true,
          data: {
            events: [event, { ...event, id: "older", label: "Drafted", actorDisplayName: "Chair" }],
            hasOlder: false,
            cursor: null,
          },
        });
      await renderDialog({ record });
      await act(async () => findButton("History")!.click());
      expect(document.body.textContent).toContain("Created by Secretary");
      expect(recordMocks.history).toHaveBeenCalledTimes(1);
      await act(async () => findButton("Older events")!.click());
      expect(document.body.textContent).toContain("Created by Secretary");
      expect(document.body.textContent).toContain("Older history is unavailable");
      await act(async () => findButton("Retry older events")!.click());
      expect(document.body.textContent).toContain("Drafted by Chair");
      expect(document.body.textContent).not.toContain("private-id");
      expect(document.querySelectorAll(".adm-history-list__event")).toHaveLength(2);
      expect(findButton("Older events")).toBeUndefined();
      expect(recordMocks.history.mock.calls).toEqual(
        [undefined, "next", "next"].map((cursor) => ["record", record.id, 10, cursor]),
      );
    });

    it("retries an initial history failure and can page beyond an empty window", async () => {
      const record = makeRecord({ id: "REC-empty", title: "Minutes" });
      recordMocks.history
        .mockRejectedValueOnce(new Error("offline"))
        .mockResolvedValueOnce({ ok: true, data: { events: [], hasOlder: true, cursor: "resume" } })
        .mockResolvedValueOnce({
          ok: true,
          data: {
            events: [{ id: "old", label: "Created", actor: "Officer", at: "2026-10-01T00:00:00Z" }],
            hasOlder: false,
            cursor: null,
          },
        });
      await renderDialog({ record });
      await act(async () => findButton("History")!.click());
      expect(document.body.textContent).toContain("History is unavailable");
      await act(async () => findButton("Retry")!.click());
      await act(async () => findButton("Older events")!.click());
      expect(document.body.textContent).toContain("Created by Officer");
      expect(recordMocks.history.mock.calls.map((args) => args[3])).toEqual([
        undefined,
        undefined,
        "resume",
      ]);
    });

    it("distinguishes unavailable settings from disabled corrections and preserves a reviewed draft", async () => {
      const record = makeRecord({ id: "REC-settings", title: "Minutes", status: "Published" });
      const onChanged = vi.fn();
      await renderDialog({ record, allowCorrections: false });
      expect(findButton("Retry correction settings")).toBeUndefined();
      await renderDialog({ record, allowCorrections: null, onChanged });
      expect(findButton("Correct…")).toBeUndefined();
      await act(async () => findButton("Retry correction settings")!.click());
      expect(onChanged).toHaveBeenCalledOnce();
      await renderDialog({ record, allowCorrections: true });
      await act(async () => findButton("Correct…")!.click());
      await act(async () =>
        setValue(document.querySelector<HTMLInputElement>("#record-correct-title")!, "New title"),
      );
      await act(async () => findButton("Review correction")!.click());
      const reason = "Correct the title in the minutes.";
      await act(async () =>
        setValue(document.querySelector<HTMLTextAreaElement>("#record-correct-reason")!, reason),
      );
      await renderDialog({ record, allowCorrections: null, onChanged });
      expect(findButton("Save correction")?.disabled).toBe(true);
      await act(async () => findButton("Retry correction settings")!.click());
      expect(onChanged).toHaveBeenCalledTimes(2);
      expect(recordMocks.correct).not.toHaveBeenCalled();
      await renderDialog({ record, allowCorrections: true });
      expect(findButton("Save correction")?.disabled).toBe(false);
      expect(document.querySelector<HTMLTextAreaElement>("#record-correct-reason")!.value).toBe(
        reason,
      );
      expect(document.body.textContent).toContain("New title");
    });

    function hasLoadedToast(): boolean {
      return recordMocks.toast.mock.calls.some(([msg]) =>
        /reloaded the latest|loaded the latest/i.test(String(msg)),
      );
    }

    it("never claims reload succeeded before a changed record arrives and handles unchanged/failed reloads without writes", async () => {
      const v1 = makeRecord({
        id: "REC-R1-01",
        title: "Original minutes",
        updatedAt: "2026-10-01T00:00:00.000Z",
      });
      recordMocks.update.mockResolvedValue({
        ok: false,
        error: { code: "conflict", message: "Someone changed this item. Reload and review." },
      });

      const syncNoopRefresh = vi.fn();
      await renderDialog({ record: v1, onChanged: syncNoopRefresh });

      await act(async () => findButton("Edit details")!.click());
      const titleInput = document.getElementById("record-edit-title") as HTMLInputElement;
      await act(async () => setValue(titleInput, "Officer A draft title"));

      await act(async () => findButton("Save record")!.click());
      expect(recordMocks.update).toHaveBeenCalledTimes(1);
      expect((recordMocks.update.mock.calls[0][1] as FormData).get("expectedUpdatedAt")).toBe(
        v1.updatedAt,
      );

      // 1. Sync unchanged refresh: no write, no success toast, draft preserved, conflict kept.
      recordMocks.toast.mockClear();
      await act(async () => findButton("Reload record")!.click());
      expect(syncNoopRefresh).toHaveBeenCalledTimes(1);
      expect(recordMocks.update).toHaveBeenCalledTimes(1);
      expect(recordMocks.status).not.toHaveBeenCalled();
      expect(recordMocks.correct).not.toHaveBeenCalled();
      expect(hasLoadedToast()).toBe(false);
      expect(document.body.textContent).toContain("Reload requested. Your changes are kept.");
      expect(document.body.textContent).not.toContain("Checking for the latest saved version");
      expect(document.body.textContent).not.toContain("A newer version of this record was saved");
      expect((document.getElementById("record-edit-title") as HTMLInputElement).value).toBe(
        "Officer A draft title",
      );

      // 2. Async unchanged refresh: transitions to unchanged notice, never claims success.
      const asyncUnchangedRefresh = vi.fn(async () => undefined);
      await renderDialog({ record: v1, onChanged: asyncUnchangedRefresh });
      await act(async () => {
        findButton("Reload record")!.click();
        await Promise.resolve();
      });
      expect(hasLoadedToast()).toBe(false);
      expect(document.body.textContent).toContain("No newer version arrived");
      expect(document.body.textContent).not.toContain("Refresh the page");
      expect(recordMocks.update).toHaveBeenCalledTimes(1);

      // 3. Throwing / rejecting reload: reports danger error, preserves draft, no success toast.
      const failingRefresh = vi.fn(() => {
        throw new Error("offline");
      });
      await renderDialog({ record: v1, onChanged: failingRefresh });
      await act(async () => findButton("Reload record")!.click());
      expect(hasLoadedToast()).toBe(false);
      expect(recordMocks.toast).toHaveBeenCalledWith(
        expect.stringContaining("Could not reload this record"),
        { tone: "danger" },
      );
      expect((document.getElementById("record-edit-title") as HTMLInputElement).value).toBe(
        "Officer A draft title",
      );

      recordMocks.toast.mockClear();
      const rejectingRefresh = vi.fn(async () => {
        throw new Error("timeout");
      });
      await renderDialog({ record: v1, onChanged: rejectingRefresh });
      await act(async () => {
        findButton("Reload record")!.click();
        await Promise.resolve();
      });
      expect(hasLoadedToast()).toBe(false);
      expect(recordMocks.toast).toHaveBeenCalledWith(
        expect.stringContaining("Could not reload this record"),
        { tone: "danger" },
      );
      expect(recordMocks.update).toHaveBeenCalledTimes(1);

      // A late failure for the old snapshot must not replace the new conflict notice.
      let rejectRefresh!: (error: Error) => void;
      const deferred = new Promise<void>((_, reject) => {
        rejectRefresh = reject;
      });
      const refresh = () => deferred;
      await renderDialog({ record: v1, onChanged: refresh });
      await act(async () => findButton("Reload record")!.click());
      const v2 = { ...v1, title: "Newer minutes", updatedAt: "2026-10-02T00:00:00.000Z" };
      await renderDialog({ record: v2, onChanged: refresh });
      recordMocks.toast.mockClear();
      await act(async () => rejectRefresh(new Error("stale response")));
      expect(recordMocks.toast).not.toHaveBeenCalled();
      expect(document.body.textContent).not.toContain("Could not reload this record");
      expect(document.body.textContent).toContain("Saved version: Newer minutes");
      expect(document.body.textContent).toContain("Your draft: Officer A draft title");
      expect(findButton("Save record")?.disabled).toBe(true);
      expect(recordMocks.update).toHaveBeenCalledTimes(1);
    });

    it("R1 & R2 (Corrections): never auto-adopts V2 or unrelated V3 after unchanged reload, surfaces competing edits, and binds explicit resolution to displayed version", async () => {
      const v1 = makeRecord({
        id: "REC-R1-CORR",
        title: "Session Minutes",
        type: "Minutes",
        docDate: "2026-09-20",
        status: "Published",
        updatedAt: "2026-10-01T00:00:00.000Z",
      });
      const v2 = {
        ...v1,
        title: "Officer B published title",
        type: "Memorandum",
        updatedAt: "2026-10-02T00:00:00.000Z",
      };
      const v3 = {
        ...v1,
        title: "Officer C published title",
        type: "Executive Order",
        updatedAt: "2026-10-03T00:00:00.000Z",
      };

      recordMocks.correct.mockResolvedValueOnce({
        ok: false,
        error: { code: "conflict", message: "Someone changed this item. Reload and review." },
      });

      const onChanged = vi.fn<() => void | Promise<void>>();
      await renderDialog({ record: v1, allowCorrections: true, onChanged });

      await act(async () => findButton("Correct…")!.click());
      const titleInput = document.getElementById("record-correct-title") as HTMLInputElement;
      await act(async () => setValue(titleInput, "Officer A corrected title"));
      await act(async () => findButton("Review correction")!.click());

      const reasonInput = document.getElementById("record-correct-reason") as HTMLTextAreaElement;
      await act(async () => setValue(reasonInput, "Correcting title wording after clerk review."));
      await act(async () => findButton("Save correction")!.click());

      expect(recordMocks.correct).toHaveBeenCalledTimes(1);
      expect((recordMocks.correct.mock.calls[0][1] as FormData).get("expectedUpdatedAt")).toBe(
        v1.updatedAt,
      );

      // Reload (sync router.refresh shape) and deliver V2: notifies loaded once,
      // does NOT silently advance correctVersion or clear conflict.
      recordMocks.toast.mockClear();
      await act(async () => findButton("Reload record")!.click());
      expect(hasLoadedToast()).toBe(false);
      await renderDialog({ record: v2, allowCorrections: true, onChanged });

      expect(hasLoadedToast()).toBe(true);
      expect(document.body.textContent).toContain("Saved version: Officer B published title");
      expect(document.body.textContent).toContain("Your draft: Officer A corrected title");
      expect(findButton("Save correction")?.disabled).toBe(true);
      expect(recordMocks.correct).toHaveBeenCalledTimes(1);

      // R1 counterexample: click Reload again on already-updated V2, refresh stays unchanged,
      // then unrelated V3 arrives later -> V3 MUST NOT be auto-adopted and conflict stays active.
      recordMocks.toast.mockClear();
      onChanged.mockResolvedValueOnce(undefined);
      await act(async () => {
        findButton("Reload record")!.click();
        await Promise.resolve();
      });
      expect(hasLoadedToast()).toBe(false);
      expect(document.body.textContent).toContain("No newer version arrived");

      await renderDialog({ record: v3, allowCorrections: true, onChanged });
      expect(hasLoadedToast()).toBe(false);
      expect(findButton("Save correction")?.disabled).toBe(true);
      expect(document.body.textContent).toContain("Saved version: Officer C published title");
      expect(document.body.textContent).toContain("Your draft: Officer A corrected title");
      expect(recordMocks.correct).toHaveBeenCalledTimes(1);

      // Deliberate "Use latest version" adopts V3 on competing title + untouched type (no overwrite, no write).
      await act(async () => findButton("Use latest version")!.click());
      expect(recordMocks.correct).toHaveBeenCalledTimes(1);
      expect((document.getElementById("record-correct-title") as HTMLInputElement).value).toBe(
        "Officer C published title",
      );
      expect((document.getElementById("record-correct-type") as HTMLSelectElement).value).toBe(
        "Executive Order",
      );

      // Now Officer A edits deliberately on top of V3, reviews, and saves against V3.
      recordMocks.correct.mockResolvedValueOnce({
        ok: true,
        mode: "sandbox",
        data: { ...v3, title: "Officer A + C merged title", updatedAt: "2026-10-04T00:00:00.000Z" },
      });
      await act(async () =>
        setValue(
          document.getElementById("record-correct-title") as HTMLInputElement,
          "Officer A + C merged title",
        ),
      );
      await act(async () => findButton("Review correction")!.click());
      expect((document.getElementById("record-correct-reason") as HTMLTextAreaElement).value).toBe(
        "Correcting title wording after clerk review.",
      );
      await act(async () => findButton("Save correction")!.click());
      expect(recordMocks.correct).toHaveBeenCalledTimes(2);
      expect((recordMocks.correct.mock.calls[1][1] as FormData).get("expectedUpdatedAt")).toBe(
        v3.updatedAt,
      );
    });

    it("R2 (Edits): requires deliberate resolution on competing edits, preserves non-competing edits, and blocks stale V1/V2/V3 saves", async () => {
      const v1 = makeRecord({
        id: "REC-R2-EDIT",
        title: "Original",
        type: "Minutes",
        docDate: "2026-09-20",
        updatedAt: "2026-10-01T00:00:00.000Z",
      });
      const v2 = {
        ...v1,
        title: "Officer B title",
        type: "Memorandum",
        updatedAt: "2026-10-02T00:00:00.000Z",
      };
      const v3 = {
        ...v2,
        title: "Officer C title",
        updatedAt: "2026-10-03T00:00:00.000Z",
      };

      const onChanged = vi.fn();
      await renderDialog({ record: v1, onChanged });
      await act(async () => findButton("Edit details")!.click());

      await act(async () =>
        setValue(
          document.getElementById("record-edit-title") as HTMLInputElement,
          "Officer A title",
        ),
      );
      await act(async () =>
        setValue(document.getElementById("record-edit-docDate") as HTMLInputElement, "2026-09-21"),
      );

      // Concurrent V2 arrives -> Save is disabled, competing title shown, draft untouched.
      await renderDialog({ record: v2, onChanged });
      expect(findButton("Save record")?.disabled).toBe(true);
      expect(document.body.textContent).toContain("Saved version: Officer B title");
      expect(document.body.textContent).toContain("Your draft: Officer A title");
      expect((document.getElementById("record-edit-title") as HTMLInputElement).value).toBe(
        "Officer A title",
      );

      // Choosing "Use latest version" adopts V2 on competing title & untouched type, keeps non-competing docDate.
      await act(async () => findButton("Use latest version")!.click());
      expect(recordMocks.update).not.toHaveBeenCalled();
      expect((document.getElementById("record-edit-title") as HTMLInputElement).value).toBe(
        "Officer B title",
      );
      expect((document.getElementById("record-edit-type") as HTMLSelectElement).value).toBe(
        "Memorandum",
      );
      expect((document.getElementById("record-edit-docDate") as HTMLInputElement).value).toBe(
        "2026-09-21",
      );
      expect(findButton("Save record")?.disabled).toBe(false);

      // Before saving, unrelated V3 arrives -> Save is immediately blocked again (no silent V3 adoption).
      await renderDialog({ record: v3, onChanged });
      expect(findButton("Save record")?.disabled).toBe(true);

      // Officer explicitly chooses "Use latest version" for V3, then saves with V3 stamp.
      await act(async () => findButton("Use latest version")!.click());
      expect((document.getElementById("record-edit-title") as HTMLInputElement).value).toBe(
        "Officer C title",
      );
      recordMocks.update.mockResolvedValueOnce({
        ok: true,
        mode: "sandbox",
        data: { ...v3, docDate: "2026-09-21", updatedAt: "2026-10-04T00:00:00.000Z" },
      });
      await act(async () => findButton("Save record")!.click());
      expect(recordMocks.update).toHaveBeenCalledTimes(1);
      const submitted = recordMocks.update.mock.calls[0][1] as FormData;
      expect(submitted.get("expectedUpdatedAt")).toBe(v3.updatedAt);
      expect(submitted.get("title")).toBe("Officer C title");
      expect(submitted.get("type")).toBe("Memorandum");
      expect(submitted.get("docDate")).toBe("2026-09-21");
    });

    it("R1 fail-closed negative control: refuses edit writes when version snapshot is missing", async () => {
      const versionless = makeRecord({
        id: "REC-NO-VER",
        title: "Versionless draft",
        updatedAt: undefined,
      });
      await renderDialog({ record: versionless, allowCorrections: true });
      // Correct is hidden without a version stamp.
      expect(findButton("Correct…")).toBeUndefined();

      await act(async () => findButton("Edit details")!.click());
      await act(async () =>
        setValue(document.getElementById("record-edit-title") as HTMLInputElement, "Updated draft"),
      );
      expect(findButton("Save record")?.disabled).toBe(true);
      const form = document.getElementById("record-edit-form") as HTMLFormElement;
      await act(async () => {
        form.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
      });
      expect(recordMocks.update).not.toHaveBeenCalled();
    });

    it("R3: surfaces kept drafts on detail with Resume and confirmed Discard, gates status actions, and preserves clean detail behavior", async () => {
      const draftRec = makeRecord({
        id: "REC-R3-DRAFT",
        title: "Original draft title",
        status: "Draft",
        updatedAt: "2026-10-01T00:00:00.000Z",
      });

      await renderDialog({ record: draftRec });
      // Clean detail: no kept-draft notice, status actions enabled.
      expect(document.querySelector("[data-record-kept-draft]")).toBeNull();
      expect(findButton("Send for review")?.disabled).toBe(false);
      expect(findButton("Make public")?.disabled).toBe(false);
      expect(findButton("Archive")?.disabled).toBe(false);

      // Dirty edit -> Cancel -> detail exposes Resume editing + Discard draft and disables status actions.
      await act(async () => findButton("Edit details")!.click());
      await act(async () =>
        setValue(
          document.getElementById("record-edit-title") as HTMLInputElement,
          "Unsaved edited title",
        ),
      );
      await act(async () => findButton("Cancel")!.click());

      expect(document.querySelector("[data-record-kept-draft]")).not.toBeNull();
      expect(findButton("Resume editing")).toBeDefined();
      expect(findButton("Discard draft")).toBeDefined();
      expect(findButton("Send for review")?.disabled).toBe(true);
      expect(findButton("Make public")?.disabled).toBe(true);
      expect(findButton("Archive")?.disabled).toBe(true);

      // Clicking gated status buttons performs zero writes.
      await act(async () => findButton("Make public")!.click());
      await act(async () => findButton("Send for review")!.click());
      expect(recordMocks.status).not.toHaveBeenCalled();

      // Resume editing returns to the preserved draft.
      await act(async () => findButton("Resume editing")!.click());
      expect((document.getElementById("record-edit-title") as HTMLInputElement).value).toBe(
        "Unsaved edited title",
      );

      // Confirmed Discard draft: Keep editing retains draft; Discard draft clears and re-enables status actions.
      await act(async () => findButton("Cancel")!.click());
      await act(async () => findButton("Discard draft")!.click());
      expect(document.body.textContent).toContain("Discard unsaved draft?");
      await act(async () => findButton("Keep editing")!.click());
      expect(document.querySelector("[data-record-kept-draft]")).not.toBeNull();
      expect(findButton("Make public")?.disabled).toBe(true);

      await act(async () => findButton("Discard draft")!.click());
      const confirmDiscardBtn = Array.from(document.querySelectorAll("dialog[open] button")).find(
        (btn) => !btn.closest("[hidden]") && btn.textContent?.trim() === "Discard draft",
      ) as HTMLButtonElement;
      await act(async () => confirmDiscardBtn.click());

      expect(document.querySelector("[data-record-kept-draft]")).toBeNull();
      expect(findButton("Make public")?.disabled).toBe(false);
      expect(findButton("Archive")?.disabled).toBe(false);
    });

    it("R3 (Corrections) & R2 Keep my draft: surfaces kept correction draft on detail, gates Unpublish/Archive, and supports deliberate Keep my draft on latest version", async () => {
      const pubV1 = makeRecord({
        id: "REC-R3-CORR",
        title: "Published minutes",
        type: "Minutes",
        docDate: "2026-09-20",
        status: "Published",
        updatedAt: "2026-10-01T00:00:00.000Z",
      });
      const pubV2 = {
        ...pubV1,
        title: "Officer B published minutes",
        docDate: "2026-09-24",
        updatedAt: "2026-10-02T00:00:00.000Z",
      };

      await renderDialog({ record: pubV1, allowCorrections: true });
      await act(async () => findButton("Correct…")!.click());
      await act(async () =>
        setValue(
          document.getElementById("record-correct-title") as HTMLInputElement,
          "Officer A draft correction",
        ),
      );
      await act(async () => findButton("Cancel")!.click());

      // Detail exposes Resume correction + Discard draft and disables Unpublish & Archive.
      expect(document.querySelector("[data-record-kept-draft]")).not.toBeNull();
      expect(findButton("Resume correction")).toBeDefined();
      expect(findButton("Discard draft")).toBeDefined();
      expect(findButton("Unpublish")?.disabled).toBe(true);
      expect(findButton("Archive")?.disabled).toBe(true);
      await act(async () => findButton("Unpublish")!.click());
      expect(recordMocks.status).not.toHaveBeenCalled();

      // Resume correction while V2 arrived underneath -> deliberate "Keep my draft on latest version".
      await renderDialog({ record: pubV2, allowCorrections: true });
      await act(async () => findButton("Resume correction")!.click());
      expect(document.body.textContent).toContain("Saved version: Officer B published minutes");
      expect(document.body.textContent).toContain("Your draft: Officer A draft correction");

      await act(async () => findButton("Keep my draft on latest version")!.click());
      expect(recordMocks.correct).not.toHaveBeenCalled();
      expect((document.getElementById("record-correct-title") as HTMLInputElement).value).toBe(
        "Officer A draft correction",
      );
      // Untouched docDate followed V2.
      expect((document.getElementById("record-correct-date") as HTMLInputElement).value).toBe(
        "2026-09-24",
      );
    });
  },
);
