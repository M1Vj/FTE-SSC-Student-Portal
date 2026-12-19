import { expect } from "@playwright/test";

// React logs this family exactly once per offending element per transition,
// e.g. "A component is changing an uncontrolled input to be controlled."
const CONTROLLED_SWITCH_WARNING = "A component is changing";

export function collectReactWarnings(page) {
  if (!page || typeof page.on !== "function") {
    throw new TypeError("collectReactWarnings requires a Playwright page.");
  }
  const warnings = [];
  const onConsole = (message) => {
    if (message.type() === "debug") return;
    const text = message.text();
    if (text.includes(CONTROLLED_SWITCH_WARNING)) warnings.push(text);
  };
  page.on("console", onConsole);
  return {
    warnings,
    async expectNone(where) {
      // React reports during commit; let one frame land before judging.
      if (!page.isClosed()) {
        await page.evaluate(
          () => new Promise((resolve) => requestAnimationFrame(() => resolve(undefined))),
        );
      }
      expect(warnings, `${where}: React logged a controlled/uncontrolled input warning`).toEqual(
        [],
      );
    },
    stop() {
      page.off("console", onConsole);
    },
  };
}
