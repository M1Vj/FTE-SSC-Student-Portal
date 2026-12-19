import { act, createElement } from "react";
import { expect, it, vi } from "vitest";

const action = vi.hoisted(() => ({ hardDelete: vi.fn(), request: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: action.refresh }) }));
vi.mock("@/server/admin/actions/hard-delete", () => ({ hardDeleteAction: action.hardDelete }));
vi.mock("@/server/admin/actions/deletion-approvals", () => ({
  requestDeletionAction: action.request,
}));
const jsdomModule = process.env.FTE_JSDOM_MODULE;

it.skipIf(!jsdomModule)(
  "gates the button by role and preserves one confirmation view through validation and save",
  async () => {
    const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
    const dom = new JSDOM("<div id='root'></div>", {
      url: "https://synthetic.invalid/admin/records",
      pretendToBeVisual: true,
    });
    const win = dom.window as Window & typeof globalThis;
    for (const key of [
      "document",
      "HTMLElement",
      "HTMLDialogElement",
      "HTMLInputElement",
      "getComputedStyle",
    ] as const)
      vi.stubGlobal(key, win[key]);
    vi.stubGlobal("window", win);
    vi.stubGlobal("requestAnimationFrame", win.requestAnimationFrame.bind(win));
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    win.HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    win.HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
    const { createRoot } = await import("react-dom/client");
    const { Dialog } = await import("@/components/admin/ui/dialogs");
    const { AdminIdentityProvider } = await import("@/components/admin/ui/admin-identity");
    const { PermanentDeleteButton } = await import("@/components/admin/ui/permanent-delete-button");
    const container = win.document.getElementById("root")!;
    const root = createRoot(container);
    const close = vi.fn();
    const reason = "Remove this disposable record.";
    const target = {
      kind: "record" as const,
      id: "R1",
      label: "Report Alpha",
      version: "2026-11-01T00:00:00Z",
    };
    const render = (isSuperAdmin: boolean, accountId?: string, label = target.label) =>
      act(async () =>
        root.render(
          createElement(
            AdminIdentityProvider,
            { identity: { isSuperAdmin, accountId, displayName: "Test admin", email: "" } },
            createElement(
              Dialog as (
                props: Omit<Parameters<typeof Dialog>[0], "children">,
              ) => ReturnType<typeof Dialog>,
              {
                open: true,
                title: "Record details",
                onOpenChange: close,
                history: createElement(PermanentDeleteButton, {
                  target: { ...target, label },
                  onDeleted: close,
                }),
              },
            ),
          ),
        ),
      );
    const trigger = () =>
      container.querySelector<HTMLButtonElement>('header [aria-label="Delete"]');
    const input = (index: number) =>
      container.querySelectorAll<HTMLInputElement>("form input")[index]!;
    const submit = () => container.querySelector<HTMLButtonElement>("footer button[type=submit]")!;
    async function fill(field: HTMLInputElement, value: string) {
      Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, "value")!.set!.call(
        field,
        value,
      );
      await act(async () => field.dispatchEvent(new win.InputEvent("input", { bubbles: true })));
    }
    try {
      await render(false);
      expect(trigger()).toBeNull();
      await render(true);
      expect(trigger()).not.toBeNull();
      await act(async () => trigger()!.click());
      expect(container.querySelectorAll("dialog")).toHaveLength(1);
      expect(container.querySelector("h2")?.textContent).toBe("Move “Report Alpha” to Trash?");
      expect(container.textContent).toContain(
        "It moves to Trash, where you can restore it for 7 days. History keeps a one-line deletion note.",
      );
      await fill(input(1), reason);
      await fill(input(0), "Wrong label");
      expect(submit().disabled).toBe(true);
      expect(submit().textContent).toBe("Move to Trash");
      expect(container.querySelector("code")?.textContent).toBe(target.label);
      expect(action.hardDelete).not.toHaveBeenCalled();
      await fill(input(0), target.label);
      let resolve!: (result: unknown) => void;
      action.hardDelete.mockReturnValue(
        new Promise((done) => {
          resolve = done;
        }),
      );
      await act(async () => {
        submit().click();
        submit().click();
      });
      expect(action.hardDelete).toHaveBeenCalledExactlyOnceWith(
        "record",
        target.id,
        target.label,
        reason,
        target.version,
      );
      expect(submit().disabled).toBe(true);
      expect(submit().textContent).toBe("Moving to Trash…");
      await act(async () => resolve({ ok: true, mode: "sandbox", data: { id: target.id } }));
      expect(container.querySelector("h2")?.textContent).toBe("Record details");
      expect(close).toHaveBeenCalledTimes(1);
      expect(action.refresh).toHaveBeenCalledTimes(1);

      await render(false, "officer:records", "");
      const request = container.querySelector<HTMLButtonElement>(
        'header [aria-label="Request deletion"]',
      )!;
      expect(trigger()).toBeNull();
      await act(async () => request.click());
      expect(container.querySelectorAll("dialog")).toHaveLength(1);
      expect(container.querySelector("h2")?.textContent).toBe("Request deletion");
      expect(container.textContent).toContain("before anything is deleted");
      expect(container.textContent).toContain(
        "Once approved, it moves to Trash, where a super admin can restore it for 7 days.",
      );
      await fill(input(0), "DELETE");
      expect(submit().disabled).toBe(true);
      await fill(input(1), reason);
      await act(async () => {
        container.querySelector<HTMLButtonElement>("[data-dialog-cancel]")!.click();
      });
      await act(async () => request.click());
      expect(input(1).value).toBe(reason);
      expect(submit().textContent).toBe("Submit deletion request");
      action.request.mockResolvedValue({ ok: true, mode: "sandbox", data: { id: "RQ-1" } });
      await act(async () => submit().click());
      expect(action.request).toHaveBeenCalledExactlyOnceWith(
        { ...target, label: "DELETE" },
        reason,
      );
      expect(action.hardDelete).toHaveBeenCalledTimes(1);
      expect(close).toHaveBeenCalledTimes(1);
      expect(action.refresh).toHaveBeenCalledTimes(1);
      expect(container.querySelector("h2")?.textContent).toBe("Record details");
    } finally {
      await act(async () => root.unmount());
      win.close();
      vi.unstubAllGlobals();
    }
  },
);
