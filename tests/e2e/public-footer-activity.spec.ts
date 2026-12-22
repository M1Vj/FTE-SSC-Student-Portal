import { expect, test, type Locator } from "@playwright/test";
import { adminLogin, sandboxOrigin } from "./helpers/admin-login.mjs";

test.use({ trace: "off", screenshot: "off", video: "off" });

async function readStampParts(line: Locator) {
  return line.evaluate((element) => ({
    text: (element.textContent ?? "").replace(/\s+/g, " ").trim(),
    times: Array.from(element.querySelectorAll("time")).map((time) => ({
      dateTime: time.getAttribute("dateTime"),
      label: (time.textContent ?? "").trim(),
    })),
  }));
}

async function expectFormattedStamp(line: Locator) {
  const stamp = await readStampParts(line);
  expect(stamp.times).toHaveLength(1);
  for (const time of stamp.times) {
    expect(time.dateTime).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/);
    expect(Number.isFinite(Date.parse(time.dateTime!))).toBe(true);
    expect(time.label).toMatch(/^\d{1,2} [A-Z][a-z]{2} \d{4}, \d{1,2}:\d{2} [AP]M$/);
    const date = new Date(time.dateTime!);
    const day = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Manila",
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(date);
    const clock = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Manila",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).format(date);
    expect(time.label).toBe(`${day}, ${clock}`);
  }
  expect(stamp.text).toBe(`Last edit: ${stamp.times[0].label}`);
  return stamp;
}

test.describe("public footer activity", () => {
  test("renders only the current formatted edit timestamp", async ({ page }, testInfo) => {
    const line = page.locator(".public-footer-activity");
    await page.goto("/");
    await line.scrollIntoViewIfNeeded();
    await expect(line).toBeVisible();
    await expectFormattedStamp(line);
    // The line belongs to the footer bottom row, on one line with the legal
    // links and closing the row on the content's right edge.
    const row = await line.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const bottom = element.closest(".public-footer-bottom")!.getBoundingClientRect();
      const links = document.querySelector(".public-footer-links")!.getBoundingClientRect();
      return {
        edge: Math.abs(box.right - bottom.right),
        level: Math.abs(box.top + box.height / 2 - (links.top + links.height / 2)),
      };
    });
    expect(row.edge).toBeLessThanOrEqual(1);
    expect(row.level).toBeLessThanOrEqual(1);
    // No duplicate stamp line leaked elsewhere on the page.
    expect(await page.locator(".public-footer-activity").count()).toBe(1);
    await page.locator(".public-footer-bottom").screenshot({
      path: testInfo.outputPath("last-edit-footer.png"),
      animations: "disabled",
    });
  });

  test("keeps Privacy, Terms, Contact and the stamp from overflowing", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 844 });
    await page.goto("/");
    const line = page.locator(".public-footer-activity");
    await line.scrollIntoViewIfNeeded();
    await expect(line).toBeVisible();
    await expectFormattedStamp(line);
    const links = page.getByRole("navigation", { name: "Legal and contact links" });
    for (const name of ["Privacy", "Terms", "Contact"]) {
      await expect(links.getByRole("link", { name, exact: true })).toBeVisible();
    }
    const metrics = await line.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return {
        left: rect.left,
        right: rect.right,
        width: window.innerWidth,
        lines: element.getClientRects().length,
        overflow: element.scrollWidth - element.clientWidth,
        contentLeft: element.closest(".public-footer-inner")!.getBoundingClientRect().left,
      };
    });
    expect(metrics.left).toBeGreaterThanOrEqual(0);
    expect(metrics.right).toBeLessThanOrEqual(metrics.width + 1);
    expect(metrics.overflow).toBeLessThanOrEqual(1);
    expect(Math.abs(metrics.left - metrics.contentLeft)).toBeLessThanOrEqual(1);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(1);
  });

  test("advances Last edit after an admin save", async ({ page }) => {
    test.setTimeout(120_000);
    const line = page.locator(".public-footer-activity");
    await page.goto("/");
    await line.scrollIntoViewIfNeeded();
    const before = await expectFormattedStamp(line);

    await adminLogin(page);
    await page.goto("/admin/projects/project-basa/edit");
    const expectedUpdatedAt = await page.locator('input[name="version"]').inputValue();
    // API origin check: server fetches through page.request carry no Origin
    // header by default, and the guard fails closed without one.
    const response = await page.request.patch(`${sandboxOrigin}/api/admin/projects`, {
      headers: { Origin: sandboxOrigin },
      data: {
        id: "PROJ-2026-001",
        expectedUpdatedAt,
        cardMetaPublic: false,
        reason: "stamp freshness verification",
      },
    });
    expect(response.ok()).toBe(true);

    await page.goto("/");
    await line.scrollIntoViewIfNeeded();
    const after = await expectFormattedStamp(line);
    expect(Date.parse(after.times[0].dateTime!)).toBeGreaterThan(
      Date.parse(before.times[0].dateTime!),
    );
  });
});
