import { test, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
test("R2 native filter picker motion capability probe", async ({ page }) => {
  await page.goto("/", { waitUntil: "networkidle" });
  await page.addStyleTag({
    content:
      "#public-documents-scope, #public-documents-scope::picker(select) {appearance:base-select} #public-documents-scope::picker(select) {border-radius:12px; background:Canvas; padding:12px;}",
  });
  const select = page.locator("#public-documents-scope");
  const capabilities = await select.evaluate((element) => {
    const select = element as HTMLSelectElement;
    select.style.appearance = "base-select";
    let pseudo: string;
    try {
      const a = select.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: 340,
        pseudoElement: "::picker(select)",
      });
      pseudo = String((a.effect as KeyframeEffect).pseudoElement);
      a.cancel();
    } catch (error) {
      pseudo = String(error);
    }
    return {
      appearance: getComputedStyle(select).appearance,
      supported: CSS.supports("appearance", "base-select"),
      pseudo,
    };
  });
  mkdirSync("tmp/admin-loop/shots-PUBM/round2", { recursive: true });
  writeFileSync(
    "tmp/admin-loop/shots-PUBM/round2/picker-probe.json",
    JSON.stringify(capabilities, null, 2),
  );
  expect(capabilities.supported).toBe(true);
});
