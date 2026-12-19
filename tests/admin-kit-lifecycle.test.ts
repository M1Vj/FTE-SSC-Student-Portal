import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const runtime = vi.hoisted(() => ({
  refs: [] as { current: unknown }[],
  index: 0,
  dialog: null as unknown,
}));

vi.mock("react", async (original) => {
  const actual = await original<typeof import("react")>();
  return {
    ...actual,
    useRef: (value: unknown) => {
      const index = runtime.index++;
      return (runtime.refs[index] ??= { current: index === 1 ? runtime.dialog : value });
    },
    useLayoutEffect: (effect: () => void) => effect(),
    useEffect: () => {},
  };
});
vi.mock("../src/components/admin/admin-motion", () => ({
  prefersReducedMotion: () => true,
  resolveExitMs: () => 0,
}));

import { Dialog } from "../src/components/admin/ui/dialogs";

describe("native dialog lifecycle", () => {
  let active: FakeElement;
  class FakeElement {
    isConnected = true;
    parentElement: FakeElement | null = null;
    classList = { contains: () => false };
    getAttribute() {
      return null;
    }
    focus = vi.fn(() => {
      setActive(this);
    });
  }
  function setActive(element: FakeElement) {
    active = element;
  }
  let opener: FakeElement;
  let heading: FakeElement;
  let dialog: {
    open: boolean;
    showModal: ReturnType<typeof vi.fn>;
    close: ReturnType<typeof vi.fn>;
    querySelector: () => null;
  };

  function render(open: boolean) {
    runtime.index = 0;
    return renderToStaticMarkup(
      h(Dialog, { open, onOpenChange: () => {}, title: "Record", children: "Body" }),
    );
  }

  beforeEach(() => {
    runtime.refs = [];
    opener = new FakeElement();
    heading = new FakeElement();
    active = opener;
    dialog = {
      open: false,
      showModal: vi.fn(() => {
        dialog.open = true;
        active = heading;
      }),
      close: vi.fn(() => {
        dialog.open = false;
      }),
      querySelector: () => null,
    };
    runtime.dialog = dialog;
    vi.stubGlobal("HTMLElement", FakeElement);
    vi.stubGlobal("document", {
      get activeElement() {
        return active;
      },
      body: new FakeElement(),
      getElementById: () => heading,
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("calls showModal once on open and never when closed", () => {
    render(false);
    expect(dialog.showModal).not.toHaveBeenCalled();
    render(true);
    expect(dialog.showModal).toHaveBeenCalledTimes(1);
    render(true);
    expect(dialog.showModal).toHaveBeenCalledTimes(1);
  });

  it("captures the opener before showModal autofocus and restores it on close", () => {
    render(true);
    expect(active).toBe(heading);
    render(false);
    expect(dialog.close).toHaveBeenCalledOnce();
    expect(opener.focus).toHaveBeenCalledOnce();
    expect(active).toBe(opener);
  });
});
