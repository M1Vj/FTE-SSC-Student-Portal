import { expect, test } from "@playwright/test";

for (const theme of ["light", "dark"] as const) {
  test(`header over-hero state updates on client-side route change (${theme})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.addInitScript((value) => localStorage.setItem("fte-ssc-theme", value), theme);
    await page.goto("/");
    const shell = page.locator("header.public-site-header");
    await expect(shell).toHaveAttribute("data-public-shell-ready", "true");
    await expect(page.locator("#hero")).toBeVisible();
    await expect(shell).toHaveAttribute("data-over-hero", "true");

    await page.locator("#eventTitleLink").click();
    await expect(page).toHaveURL(/\/events\//);
    await expect(page.locator("#hero")).toHaveCount(0);
    await expect(shell).toHaveAttribute("data-over-hero", "false");

    await shell.getByRole("link", { name: "FTE SSC Student Portal home" }).click();
    await expect(page).toHaveURL(/\/\?term=/);
    await expect(page.locator("#hero")).toBeVisible();
    await expect(shell).toHaveAttribute("data-over-hero", "true");

    await page.goBack();
    await expect(page).toHaveURL(/\/events\//);
    await expect(shell).toHaveAttribute("data-over-hero", "false");
    await page.goForward();
    await expect(page).toHaveURL(/\/\?term=/);
    await expect(shell).toHaveAttribute("data-over-hero", "true");
  });
}
