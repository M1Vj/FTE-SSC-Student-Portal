import { act, createElement } from "react";
import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { PublicDataUnavailable } from "@/components/public/public-data-unavailable";
import { HISTORICAL_TERM_SLUG } from "@/domain/public-board-fixture";

const jsdomModule = process.env.FTE_JSDOM_MODULE;
const paths = [
  `/?term=${HISTORICAL_TERM_SLUG}`,
  `/projects/example?term=${HISTORICAL_TERM_SLUG}&view=photos`,
  `/publication/${HISTORICAL_TERM_SLUG}/events/example`,
];

it.skipIf(!jsdomModule).each(paths)(
  "offers a native retry without hydration at %s",
  async (path) => {
    const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
    const url = new URL(path, "https://synthetic.invalid");
    const html = renderToString(createElement(PublicDataUnavailable));
    const win = new JSDOM(html, { url: url.href }).window as Window;
    try {
      const links = Array.from(win.document.links);
      expect(links.find((link) => link.textContent === "Try again")?.href).toBe(url.href);
      expect(links.find((link) => link.textContent === "Contact the council")?.pathname).toBe(
        "/contact",
      );
      expect(win.document.querySelector("button")).toBeNull();
    } finally {
      win.close();
    }
  },
);

it.skipIf(!jsdomModule)(
  "reloads in place after hydration and leaves modified clicks native",
  async () => {
    const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
    const page = createElement(PublicDataUnavailable);
    const win = new JSDOM(`<main>${renderToString(page)}</main>`, {
      url: `https://synthetic.invalid/?term=${HISTORICAL_TERM_SLUG}#records`,
    }).window as Window & typeof globalThis;
    vi.stubGlobal("window", win);
    vi.stubGlobal("document", win.document);
    vi.stubGlobal("self", win);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const { hydrateRoot } = await import("react-dom/client");
    let root: ReturnType<typeof hydrateRoot> | undefined;
    try {
      await act(async () => {
        root = hydrateRoot(document.querySelector("main")!, page);
      });
      const retry = document.querySelector<HTMLAnchorElement>("a.ds-button")!;
      const reload = vi.fn();
      // Observe the native handoff before JSDOM attempts navigation.
      const click = (ctrlKey: boolean) => {
        let intercepted = false;
        document.addEventListener(
          "click",
          (event) => {
            intercepted = event.defaultPrevented;
            event.preventDefault();
          },
          { once: true },
        );
        retry.dispatchEvent(
          new win.MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey }),
        );
        return intercepted;
      };
      vi.stubGlobal("window", { location: { reload } });
      expect(click(true)).toBe(false);
      expect(reload).not.toHaveBeenCalled();
      expect(click(false)).toBe(true);
      expect(reload).toHaveBeenCalledOnce();
    } finally {
      vi.stubGlobal("window", win);
      act(() => root?.unmount());
      vi.unstubAllGlobals();
      win.close();
    }
  },
);
