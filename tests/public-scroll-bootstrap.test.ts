import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";

const source = readFileSync(new URL("../app/layout.tsx", import.meta.url), "utf8");
const script = source.match(/const publicScrollBootstrap = `([\s\S]*?)`;/)?.[1];

function bootstrap(section: string) {
  const root = { dataset: {} as Record<string, string>, style: {} };
  const replaced: string[] = [];
  const history = {
    state: null,
    scrollRestoration: "auto",
    replaceState: (_state: unknown, _unused: string, url: string) => replaced.push(url),
  };
  let fallback = () => {};
  let landed = () => {};
  const cancelTimer = vi.fn();
  const scrollIntoView = vi.fn();
  const getElementById = vi.fn(() => ({ scrollIntoView }));
  const removeListener = vi.fn();
  new Function(
    "performance",
    "history",
    "location",
    "document",
    "setTimeout",
    "clearTimeout",
    "addEventListener",
    "removeEventListener",
    script!,
  )(
    { getEntriesByType: () => [{ type: "navigate" }] },
    history,
    { pathname: "/", search: "?term=historical", hash: `#${section}` },
    { documentElement: root, getElementById },
    (callback: () => void, delay: number) => {
      fallback = callback;
      expect(delay).toBe(1500);
      return 1;
    },
    cancelTimer,
    (type: string, callback: () => void, options: AddEventListenerOptions) => {
      expect(type).toBe("public-section-landed");
      expect(options.once).toBe(true);
      landed = callback;
    },
    removeListener,
  );
  return {
    root,
    replaced,
    history,
    fallback,
    landed,
    cancelTimer,
    scrollIntoView,
    getElementById,
    removeListener,
  };
}

it.each([
  "projects",
  "funds",
  "documents",
  "officers",
  "records",
  "reports",
  "finance",
  "receipts",
])("defers the initial #%s scroll until the board layout is ready", (section) => {
  expect(script).toBeDefined();
  const { root, replaced, history } = bootstrap(section);
  expect(root.dataset.initialSectionHash).toBe(section);
  expect(root.dataset.pendingSectionHash).toBe(section);
  expect(replaced).toEqual(["/?term=historical"]);
  expect(history.scrollRestoration).toBe("manual");
});

it.each([
  "projects",
  "funds",
  "documents",
  "officers",
  "records",
  "reports",
  "finance",
  "receipts",
])("reveals #%s at the canonical anchor if hydration never finishes", (section) => {
  const state = bootstrap(section);
  state.fallback();
  expect(state.replaced).toEqual(["/?term=historical", `/?term=historical#${section}`]);
  expect(state.getElementById).toHaveBeenCalledWith(
    ["records", "reports", "finance", "receipts"].includes(section) ? "documents" : section,
  );
  expect(state.scrollIntoView).toHaveBeenCalledWith({ behavior: "instant" });
  expect(state.root.dataset.initialSectionHash).toBeUndefined();
  expect(state.root.dataset.pendingSectionHash).toBe(section);
  expect(state.removeListener).toHaveBeenCalledWith("public-section-landed", state.landed);
});

it("cancels the fallback after a successful landing and cannot overwrite later navigation", () => {
  const state = bootstrap("funds");
  delete state.root.dataset.initialSectionHash;
  state.landed();
  expect(state.root.dataset.pendingSectionHash).toBeUndefined();
  expect(state.cancelTimer).toHaveBeenCalledWith(1);
  state.fallback();
  expect(state.replaced).toEqual(["/?term=historical"]);
  expect(state.scrollIntoView).not.toHaveBeenCalled();
});
