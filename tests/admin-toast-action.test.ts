import { act, createElement } from "react";
import { expect, it, vi } from "vitest";
import { ToastProvider, useToast } from "@/components/admin/ui/toast";

const jsdomModule = process.env.FTE_JSDOM_MODULE;

it.skipIf(!jsdomModule)("runs Undo once and dismisses the actionable toast", async () => {
  const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
  const dom = new JSDOM("<div id='root'></div>");
  const win = dom.window as Window & typeof globalThis;
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", win.document);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const { createRoot } = await import("react-dom/client");
  const container = win.document.getElementById("root")!;
  const root = createRoot(container);
  const onAction = vi.fn();

  function Trigger() {
    const notify = useToast();
    return createElement(
      "button",
      { onClick: () => notify("Project moved to Trash.", { action: { label: "Undo", onAction } }) },
      "Move to Trash",
    );
  }

  try {
    await act(async () => root.render(createElement(ToastProvider, null, createElement(Trigger))));
    await act(async () => container.querySelector<HTMLButtonElement>("button")!.click());
    const notice = container.querySelector('[role="status"]')!;
    expect(notice.textContent).toContain("Project moved to Trash.");
    const undo = Array.from(notice.querySelectorAll("button")).find(
      (button) => button.textContent === "Undo",
    );
    expect(undo).toBeDefined();
    expect(onAction).not.toHaveBeenCalled();
    await act(async () => undo!.click());
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[role="status"]')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    win.close();
    vi.unstubAllGlobals();
  }
});
