import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { act, createElement } from "react";
import { expect, it, vi } from "vitest";
import PublicError from "../app/(site)/(public)/error";
import TermProjectsError from "../app/(site)/(public-details)/publication/[term]/projects/(index)/error";

const jsdomModule = process.env.FTE_JSDOM_MODULE;

const recoveryCases = [
  { scenario: "the same page recovers", destination: "main-content" },
  { scenario: "a closed dialog stays in the shell", dialog: "closed", destination: "main-content" },
  { scenario: "an open dialog remains", dialog: "open", destination: "" },
  { scenario: "another control already has focus", moveFocus: true, destination: "shell-action" },
  { scenario: "the student has navigated to Projects", navigate: "/projects", destination: "" },
  { scenario: "the student has switched terms", navigate: "/documents?term=2", destination: "" },
  {
    scenario: "the student has opened a document anchor",
    navigate: "#record-policy",
    destination: "",
  },
  { scenario: "the retry fails again", failed: true, destination: "" },
  { scenario: "the student leaves without retrying", withoutRetry: true, destination: "" },
  { scenario: "only reset is available", onlyReset: true, destination: "main-content" },
] as const;

it("wires term-qualified Projects listing to the shared public error boundary without widening to [slug]", () => {
  expect(TermProjectsError).toBe(PublicError);
  const projectsDir = resolve(
    process.cwd(),
    "app/(site)/(public-details)/publication/[term]/projects",
  );
  expect(existsSync(resolve(projectsDir, "(index)/page.tsx"))).toBe(true);
  expect(existsSync(resolve(projectsDir, "(index)/error.tsx"))).toBe(true);
  expect(existsSync(resolve(projectsDir, "page.tsx"))).toBe(false);
  expect(existsSync(resolve(projectsDir, "error.tsx"))).toBe(false);
  expect(existsSync(resolve(projectsDir, "[slug]/error.tsx"))).toBe(false);
});

it.skipIf(!jsdomModule).each(recoveryCases)("public retry: $scenario", async (testCase) => {
  const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
  const dom = new JSDOM(
    '<main id="main-content" tabindex="-1"><div id="route"></div></main>' +
      '<button id="shell-action">Menu</button><dialog aria-modal="true"></dialog>',
    { url: "https://example.invalid/documents?term=1" },
  );
  const win = dom.window as Window & typeof globalThis;
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", win.document);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => frames.push(callback));
  const { createRoot } = await import("react-dom/client");
  const route = win.document.getElementById("route")!;
  const root = createRoot(route);
  const reset = vi.fn();
  const retry = vi.fn();
  const withoutRetry = "withoutRetry" in testCase;
  const onlyReset = "onlyReset" in testCase;

  try {
    const failingView = createElement(PublicError, {
      error: new Error("Private request details"),
      reset,
      retry: onlyReset ? undefined : retry,
    });
    await act(async () => root.render(failingView));
    const button = route.querySelector("button")!;
    expect(button.textContent).toBe("Try again");
    expect(route.textContent).not.toContain("Private request details");
    button.focus();

    if (!withoutRetry) await act(async () => button.click());
    expect(retry).toHaveBeenCalledTimes(!withoutRetry && !onlyReset ? 1 : 0);
    expect(reset).toHaveBeenCalledTimes(onlyReset ? 1 : 0);

    if ("dialog" in testCase && testCase.dialog === "open")
      win.document.querySelector("dialog")!.setAttribute("open", "");
    if ("navigate" in testCase) win.history.pushState({}, "", testCase.navigate);
    if ("moveFocus" in testCase) win.document.getElementById("shell-action")!.focus();

    const failed = "failed" in testCase;
    await act(async () => {
      root.render(
        failed
          ? createElement(PublicError, {
              key: "second-failure",
              error: new Error("Private retry details"),
              reset,
              retry,
            })
          : createElement("h1", null, "Recovered documents"),
      );
    });
    if (failed) expect(route.querySelector("button")?.textContent).toBe("Try again");
    for (const frame of frames.splice(0)) frame(0);

    const expected = testCase.destination
      ? win.document.getElementById(testCase.destination)
      : win.document.body;
    expect(expected).not.toBeNull();
    expect(win.document.activeElement).toBe(expected);
  } finally {
    await act(async () => root.unmount());
    win.close();
    vi.unstubAllGlobals();
  }
});
