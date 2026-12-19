import { act, createElement, type ComponentProps } from "react";
import { expect, it, vi } from "vitest";
import type { AdminRecord } from "@/domain/admin-data";
import { RecordDetailDialog } from "@/components/admin/records/record-detail-dialog";

const writes = vi.hoisted(() => ({
  status: vi.fn(),
  update: vi.fn(),
  correct: vi.fn(),
}));
vi.mock("@/server/admin/actions/records", () => ({
  setRecordStatusAction: writes.status,
  updateRecordAction: writes.update,
}));
vi.mock("@/server/admin/actions/corrections", () => ({ correctEntityAction: writes.correct }));
vi.mock("@/server/admin/actions/history", () => ({ loadEntityHistoryPageAction: vi.fn() }));
vi.mock("@/components/admin/settings/lists-context", () => ({
  useOptionSettings: () => undefined,
}));
vi.mock("@/components/admin/ui/permanent-delete-button", () => ({
  PermanentDeleteButton: () => null,
}));
vi.mock("@/components/admin/ui/reason-dialog", () => ({ isReasonValid: () => true }));
vi.mock("@/components/admin/ui/guarded-link", () => ({ GuardedLink: () => null }));
vi.mock("@/components/admin/shared/format-date", () => ({
  formatAdminDate: (value: string) => value,
}));
vi.mock("@/domain/site-settings", () => ({
  optionList: () => [{ value: "Minutes", label: "Minutes" }],
  optionValues: () => ["Minutes"],
  optionLabel: (_settings: unknown, _list: string, value: string) => value,
}));
vi.mock("@/components/admin/ui", async () => {
  const dialogs = await import("@/components/admin/ui/dialogs");
  const { Button } = await import("@/components/admin/ui/buttons");
  const unused = () => null;
  return {
    ...dialogs,
    Button,
    DateField: unused,
    ErrorSummary: unused,
    FileField: unused,
    HistoryButton: unused,
    HistoryView: unused,
    SelectField: unused,
    TextareaField: ({ id, label }: { id: string; label: string }) =>
      createElement("label", { htmlFor: id }, label, createElement("textarea", { id })),
    TextField: unused,
    StatusChip: ({ children }: ComponentProps<"span">) => createElement("span", null, children),
    useToast: () => unused,
    useUnsavedChangesGuard: () => undefined,
  };
});

const modulePath = process.env.FTE_JSDOM_MODULE;
const publishConditions = [
  "marks the record Public",
  "term’s publication is visible",
  "Documents is enabled",
] as const;
const transitions = [
  ["Draft", "Make public", publishConditions],
  ["Needs review", "Make public", publishConditions],
  [
    "Published",
    "Unpublish",
    [
      "returns the record to Draft",
      "won’t be listed in Documents",
      "reason stays in the record history",
      "doesn’t delete attached files or copies already downloaded",
    ],
  ],
  ["Draft", "Archive", ["draft is already hidden", "restore it as a draft"]],
  ["Published", "Archive", ["no longer see this record in Documents", "restore it as a draft"]],
] as const;

const cases = transitions.flatMap(([status, trigger, phrases]) =>
  (["Cancel", "Back"] as const).map((dismiss) => [status, trigger, dismiss, phrases] as const),
);

it.skipIf(!modulePath).each(cases)(
  "%s → %s describes the result and %s restores focus",
  async (status, triggerText, dismiss, phrases) => {
    vi.clearAllMocks();
    const { JSDOM } = await import(/* @vite-ignore */ modulePath!);
    const dom = new JSDOM('<button id="origin">Open record</button><div id="app"></div>', {
      url: "https://example.invalid/admin/records",
    });
    const win = dom.window as Window & typeof globalThis;
    const doc = win.document;
    const dialogPrototype = win.HTMLDialogElement.prototype;
    // This unit runner checks DOM and focus identity; native modal behavior is browser-only.
    Object.defineProperties(dialogPrototype, {
      showModal: {
        value(this: HTMLDialogElement) {
          this.setAttribute("open", "");
        },
      },
      close: {
        value(this: HTMLDialogElement) {
          this.removeAttribute("open");
        },
      },
    });
    vi.stubGlobal("window", win);
    vi.stubGlobal("document", doc);
    vi.stubGlobal("HTMLElement", win.HTMLElement);
    vi.stubGlobal("HTMLDialogElement", win.HTMLDialogElement);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => {
      fn(0);
      return 1;
    });
    vi.stubGlobal("cancelAnimationFrame", () => undefined);
    Object.defineProperty(win, "matchMedia", { value: () => ({ matches: true }) });
    const { createRoot } = await import("react-dom/client");
    const root = createRoot(doc.getElementById("app")!);
    const close = vi.fn();
    const onChanged = vi.fn();
    const record = {
      id: "fictional-record",
      title: "Synthetic minutes",
      type: "Minutes",
      docDate: "2026-12-01",
      status,
      updatedAt: "2026-12-01T12:00:00.000Z",
    } as AdminRecord;
    try {
      doc.getElementById("origin")!.focus();
      await act(async () =>
        root.render(
          createElement(RecordDetailDialog, {
            record,
            open: true,
            onOpenChange: close,
            onChanged,
          }),
        ),
      );
      const dialog = doc.querySelector("dialog[open]")!;
      const button = (label: string) =>
        Array.from(dialog.querySelectorAll("button")).find(
          (control) => control.textContent?.trim() === label,
        );
      const trigger = button(triggerText)!;
      expect(trigger).toBeDefined();
      const originalDescription = dialog.getAttribute("aria-describedby");
      await act(async () => trigger.click());
      expect(doc.querySelectorAll("dialog[open]")).toHaveLength(1);
      const descriptionId = dialog.getAttribute("aria-describedby");
      expect(descriptionId).not.toBe(originalDescription);
      expect(descriptionId).toBeTruthy();
      const description = doc.getElementById(descriptionId!);
      expect(description?.closest("dialog")).toBe(dialog);
      for (const phrase of phrases) expect(description?.textContent).toContain(phrase);
      expect([button("Cancel"), button("Back")]).toContain(doc.activeElement);
      const dismissButton = button(dismiss)!;
      expect(dismissButton).toBeDefined();
      await act(async () => dismissButton.click());
      expect(dialog.getAttribute("aria-describedby")).toBe(originalDescription);
      expect(doc.activeElement).toBe(button(triggerText));
      expect(close).not.toHaveBeenCalled();
      expect(onChanged).not.toHaveBeenCalled();
      for (const write of Object.values(writes)) expect(write).not.toHaveBeenCalled();
    } finally {
      await act(async () => root.unmount());
      win.close();
      vi.unstubAllGlobals();
    }
  },
);
