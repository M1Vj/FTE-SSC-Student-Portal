import { expect, test, type Page } from "@playwright/test";
import { buildKitRuntime } from "./helpers/kit-runtime.mjs";

let runtimePath: string;

test.beforeAll(async () => {
  runtimePath = await buildKitRuntime();
});

async function mountToast(page: Page) {
  await page.clock.install();
  await page.goto("about:blank");
  await page.setContent(
    '<meta name="viewport" content="width=device-width, initial-scale=1"><main class="admin-shell"><div id="root"></div></main>',
  );
  await page.addScriptTag({ path: runtimePath });
  await page.addScriptTag({
    content: `const {React:R,components:C,render}=window.kit;const h=R.createElement;
      function Trigger(){const notify=C.useToast();return h('button',{onClick:()=>notify('Saved',{durationMs:1000})},'Save')}
      render(h(C.ToastProvider,null,h(Trigger)));`,
  });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Saved×");
}

test.describe("touch notification expiry", () => {
  test.use({ isMobile: false, hasTouch: true, viewport: { width: 390, height: 844 } });

  test("Given a touch-only device, synthetic mouse entry does not stop notification expiry", async ({
    page,
  }) => {
    await mountToast(page);
    expect(await page.evaluate(() => matchMedia("(hover: hover)").matches)).toBe(false);
    await page.getByRole("region", { name: "Notifications" }).dispatchEvent("mouseover");
    await page.clock.fastForward(1500);
    await expect(page.getByRole("status")).toHaveCount(0);
  });
});

test.describe("desktop notification hover", () => {
  test.use({ isMobile: false, hasTouch: false, viewport: { width: 1440, height: 900 } });

  test("Given a hover-capable device, hovering pauses expiry until the pointer leaves", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await mountToast(page);
    expect(await page.evaluate(() => matchMedia("(hover: hover)").matches)).toBe(true);
    const region = page.getByRole("region", { name: "Notifications" });
    await region.dispatchEvent("mouseover");
    await page.clock.fastForward(1500);
    await expect(page.getByRole("status")).toHaveCount(1);
    await region.dispatchEvent("mouseout");
    expect(errors).toEqual([]);
    await page.clock.fastForward(1000);
    await expect(page.getByRole("status")).toHaveCount(0);
  });
});
