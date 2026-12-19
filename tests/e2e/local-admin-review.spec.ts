import { expect, test } from "@playwright/test";
import { adminLogin } from "./helpers/admin-login.mjs";

test.use({ trace: "off", screenshot: "off", video: "off" });
test.describe.configure({ retries: 0 });

test("review all authenticated admin pages at desktop and mobile widths", async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  expect(await adminLogin(page)).toBe(true);

  const routes = [
    ["dashboard", "/admin"],
    ["finances", "/admin/finances"],
    ["projects", "/admin/projects"],
    ["records", "/admin/records"],
    ["officers", "/admin/officers"],
    ["messages", "/admin/messages"],
    ["meetings", "/admin/meetings"],
    ["settings", "/admin/settings"],
  ] as const;

  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    let editorPath: string | null = null;

    const reviewPage = async (name: string, path: string) => {
      const response = await page.goto(path);
      expect(response?.ok(), `${name} responds successfully`).toBe(true);
      expect(new URL(page.url()).pathname).toBe(new URL(path, page.url()).pathname);
      await expect(page.locator(".admin-shell")).toBeVisible();
      const account = page.getByRole("button", { name: /^Account menu for/ });
      await account.click();
      await expect(page.getByRole("menuitem", { name: "Sign out", exact: true })).toBeVisible();
      await page.keyboard.press("Escape");
      const main = page.getByRole("main");
      await expect(main).toHaveCount(1);
      await expect(main).toBeVisible();
      await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await page.screenshot({
        path: testInfo.outputPath(`admin-${name}-${viewport.width}.png`),
        fullPage: true,
      });
      const overflow = await page.evaluate(() => ({
        width: document.documentElement.clientWidth,
        content: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
        offenders: [...document.querySelectorAll<HTMLElement>("main *")]
          .filter((element) => element.getBoundingClientRect().right > innerWidth + 2)
          .slice(-20)
          .map((element) => ({
            tag: element.tagName,
            className: typeof element.className === "string" ? element.className : "",
            right: Math.round(element.getBoundingClientRect().right),
            width: Math.round(element.getBoundingClientRect().width),
            scroll: element.scrollWidth,
            grid: getComputedStyle(element).gridTemplateColumns,
          })),
        chain: (() => {
          let element: HTMLElement | null =
            document.querySelector<HTMLElement>(".tag-editor > div");
          const result = [];
          while (element && result.length < 8) {
            const bounds = element.getBoundingClientRect();
            result.push({
              tag: element.tagName,
              className: element.className,
              left: Math.round(bounds.left),
              width: Math.round(bounds.width),
              scroll: element.scrollWidth,
              grid: getComputedStyle(element).gridTemplateColumns,
            });
            element = element.parentElement;
          }
          return result;
        })(),
      }));
      expect
        .soft(
          overflow.content,
          `${name} at ${viewport.width}px has no page overflow: ${JSON.stringify(overflow.chain)} / ${JSON.stringify(overflow.offenders)}`,
        )
        .toBeLessThanOrEqual(overflow.width + 1);
    };

    for (const [name, path] of routes) {
      await reviewPage(name, path);
      if (name === "projects") {
        const editor = page
          .getByRole("main")
          .locator('a[href^="/admin/projects/"][href$="/edit"]')
          .first();
        await expect(editor).toHaveCount(1);
        editorPath = await editor.getAttribute("href");
        expect(editorPath).toMatch(/^\/admin\/projects\/[^/]+\/edit$/u);
      }
      if (name === "finances") {
        const trigger = page.getByRole("button", { name: "Log expense", exact: true });
        await trigger.click();
        const dialog = page.getByRole("dialog", { name: "Log expense", exact: true });
        await expect(dialog).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(dialog).toBeHidden();
        await expect(trigger).toBeFocused();
      }
    }
    expect(editorPath, "Project register exposes an existing editor destination").toBeTruthy();
    await reviewPage("project-edit", editorPath!);
  }
});
