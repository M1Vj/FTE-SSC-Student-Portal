import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { morphPublicDialog } from "../src/components/public/morph-dialog";

describe("public dialog opening reads", () => {
  const operations: string[] = [];
  class Element {
    isConnected = true;
    dataset: Record<string, string> = {};
    children: Element[] = [];
    getBoundingClientRect() {
      operations.push(this instanceof Dialog ? "dialog rect" : "trigger rect");
      return { left: 20, top: 30, width: 100, height: 40, right: 120, bottom: 70 };
    }
    animate = vi.fn(() => ({
      finished: new Promise<void>(() => {}),
      cancel: vi.fn(),
    }));
  }
  class Dialog extends Element {
    open = false;
    getBoundingClientRect() {
      operations.push("dialog rect");
      return { left: 200, top: 100, width: 600, height: 500, right: 800, bottom: 600 };
    }
    showModal() {
      operations.push("show modal");
      this.open = true;
    }
  }
  beforeEach(() => {
    operations.length = 0;
    vi.stubGlobal("HTMLElement", Element);
    vi.stubGlobal("HTMLDialogElement", Dialog);
    vi.stubGlobal("innerWidth", 1440);
    vi.stubGlobal("innerHeight", 900);
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    vi.stubGlobal("getComputedStyle", (element: Element) => {
      operations.push(element instanceof Dialog ? "dialog style" : "trigger style");
      return { borderTopLeftRadius: "12px" };
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("captures the opener before entering the top layer and reads modal style only afterward", () => {
    const dialog = new Dialog();
    morphPublicDialog(
      dialog as unknown as HTMLDialogElement,
      new Element() as unknown as HTMLElement,
      true,
    );
    expect(operations).toEqual([
      "trigger rect",
      "trigger style",
      "show modal",
      "dialog rect",
      "dialog style",
    ]);
    expect(dialog.open).toBe(true);
    expect(dialog.dataset.morphPhase).toBe("opening");
    expect(dialog.animate.mock.calls[0]).toMatchObject([
      [
        {
          transform: "translate(-180px, -70px) scale(0.16666666666666666, 0.08)",
        },
        { transform: "none" },
      ],
      { duration: 340 },
    ]);
  });

  it("uses the supplied native entry exactly once without re-entering an instance wrapper", () => {
    const dialog = new Dialog();
    const show = vi.fn(() => dialog.showModal());
    morphPublicDialog(dialog as unknown as HTMLDialogElement, null, true, undefined, true, show);
    expect(show).toHaveBeenCalledOnce();
    expect(dialog.animate.mock.calls[0]).toMatchObject([
      [{ opacity: 0 }, { opacity: 1 }],
      { duration: 150 },
    ]);
  });
});
