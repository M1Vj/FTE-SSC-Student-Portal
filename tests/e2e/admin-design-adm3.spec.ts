import { expect, test, type Page } from "@playwright/test";
import { adminLogin } from "./helpers/admin-login.mjs";

test.beforeEach(async ({ page }) => {
  expect(await adminLogin(page)).toBe(true);
});

async function theme(page: Page, value: "light" | "dark") {
  await page.evaluate((value) => {
    document.documentElement.dataset.theme = value;
    localStorage.setItem("fte-ssc-theme", value);
  }, value);
}

test("P1: More is an icon menu with a separate danger sign-out row", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "More", exact: true }).click();
  const menu = page.getByRole("dialog", { name: "More", exact: true });
  const list = menu.locator(".admin-more-list");
  await expect(list).toHaveCSS("list-style-type", "none");
  await expect(list).toHaveCSS("padding-left", "0px");
  for (const row of await list.locator("a, button").all()) {
    await expect.poll(async () => (await row.boundingBox())!.height).toBe(52);
    await expect(row).toHaveCSS("text-align", "left");
    await expect(row).toHaveCSS("gap", "12px");
    expect(await row.locator("svg").count()).toBe(1);
    expect((await row.locator("svg").boundingBox())!.width).toBe(20);
  }
  await expect(list.locator(".admin-more-signout")).toHaveCSS("border-top-width", "1px");
  const signout = menu.getByRole("button", { name: "Sign out", exact: true });
  expect(
    await signout.evaluate((node) => {
      const probe = document.createElement("span");
      probe.style.color = "var(--adm-danger)";
      node.append(probe);
      const matches = getComputedStyle(node).color === getComputedStyle(probe).color;
      probe.remove();
      return matches;
    }),
  ).toBe(true);
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(page.getByRole("button", { name: "More", exact: true })).toBeFocused();
});

test("P2: phone editors have a 44px back control and a non-overlapping title", async ({ page }) => {
  for (const [path, parent] of [
    ["/admin/projects/project-basa/edit", "Projects"],
    ["/admin/events/new", "Events"],
  ]) {
    await page.goto(path);
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      const back = page.getByRole("link", { name: `Back to ${parent}`, exact: true });
      await expect(back).toBeVisible();
      const box = (await back.boundingBox())!;
      expect([box.width, box.height]).toEqual([44, 44]);
      const heading = (await page.locator("#admin-page-title").boundingBox())!;
      expect(heading.x).toBeGreaterThanOrEqual(box.x + box.width);
      expect(heading.x + heading.width).toBeLessThanOrEqual(width);
      await expect(page.locator(".admin-topbar-parent")).toBeHidden();
      await expect(page.locator("#admin-page-title")).toHaveCSS("text-overflow", "ellipsis");
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    await expect(page.locator(".admin-topbar-parent")).toBeVisible();
    await expect(page.locator(".admin-topbar-back")).toBeHidden();
  }
});

test("P3: six phone toolbars keep their accessible create action on the controls row", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const pages = [
    ["finances", "Log expense"],
    ["meetings", "Schedule meeting"],
    ["projects", "New project"],
    ["officers", "Add officer"],
    ["records", "Add record"],
    ["events", "New event"],
  ];
  for (const [path, label] of pages) {
    await page.goto(`/admin/${path}`);
    for (const width of [320, 390, 480]) {
      await page.setViewportSize({ width, height: 844 });
      const toolbar = page.locator(".adm-page-toolbar");
      const action = toolbar
        .getByRole("button", { name: label, exact: true })
        .or(toolbar.getByRole("link", { name: label, exact: true }));
      await expect(action).toBeVisible();
      const box = (await action.boundingBox())!;
      expect([box.width, box.height]).toEqual([44, 44]);
      const filter = (await toolbar.getByRole("button", { name: /^Filter/ }).boundingBox())!;
      expect(Math.abs(box.y - filter.y)).toBeLessThan(1);
      expect(box.x + box.width).toBeLessThanOrEqual(width - 15);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      ).toBeLessThanOrEqual(1);
    }
  }
});

test("P3: finance figures share a row and preserve help and number alignment", async ({ page }) => {
  await page.goto("/admin/finances");
  for (const width of [320, 390, 480]) {
    await page.setViewportSize({ width, height: 844 });
    const figures = page.locator(".adm-key-figures__item");
    const boxes = await figures.evaluateAll((nodes) =>
      nodes.map((node) => {
        const value = node.querySelector("strong")!.getBoundingClientRect();
        const label = node.querySelector(".adm-key-figures__label")!.getBoundingClientRect();
        return { y: value.y, left: value.left, right: value.right, labelLeft: label.left };
      }),
    );
    expect(boxes).toHaveLength(3);
    expect(
      Math.max(...boxes.map((box) => box.y)) - Math.min(...boxes.map((box) => box.y)),
    ).toBeLessThan(1);
    const container = await page.locator(".fin-figures-scroll").evaluate((node) => ({
      right: node.getBoundingClientRect().right,
      overflow: node.scrollWidth - node.clientWidth,
    }));
    expect(container.overflow).toBeLessThanOrEqual(1);
    for (const box of boxes) {
      expect(Math.abs(box.left - box.labelLeft)).toBeLessThan(1);
      expect(box.right).toBeLessThanOrEqual(width - 15);
      expect(box.right).toBeLessThanOrEqual(container.right + 0.5);
    }
    await expect(page.getByRole("button", { name: "About Balance", exact: true })).toBeVisible();
    await expect(
      page.getByRole("button", { name: "About Semestral Budget", exact: true }),
    ).toBeVisible();
    await expect(page.locator(".fin-figures-scroll")).toHaveCSS("mask-image", "none");
  }
  await page.goto("/admin");
  const label = (await page.locator(".dash-balance__label").boundingBox())!;
  const amount = (await page.locator(".dash-balance__amount").boundingBox())!;
  expect(Math.abs(label.x - amount.x)).toBeLessThan(1);
});

test("P4: dialog footer buttons have no icons and the primary is last", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/admin/officers?id=A");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator(".adm-dialog__foot button").last()).toHaveText("Edit");
  await page.goto("/admin/records");
  await page.locator("[data-row-opener]").first().click();
  await expect(dialog.getByRole("button", { name: "Unpublish", exact: true })).toHaveClass(
    /--secondary/,
  );
  await expect(dialog.getByRole("button", { name: "Archive", exact: true })).toHaveClass(
    /--secondary/,
  );
  for (const [path, action] of [
    ["finances", "Log expense"],
    ["meetings", "Schedule meeting"],
    ["officers", "Add officer"],
    ["projects", "New project"],
  ]) {
    await page.goto(`/admin/${path}`);
    await page.getByRole("button", { name: action, exact: true }).click();
    await expect(dialog).toBeVisible();
    await expect(dialog.locator(".adm-dialog__foot .admin-kit-button__icon")).toHaveCount(0);
    await expect(dialog.locator(".adm-dialog__foot .admin-kit-button:visible").last()).toHaveClass(
      /--primary/,
    );
  }
});

test("P5: finances uses an uncapped internal scroller with a sticky table header", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/admin/finances");
  const table = page.locator(".fin-surface .adm-scroll-table");
  await expect(table).toHaveCSS("max-height", "none");
  await expect(table).toHaveCSS("overflow-y", "auto");
  await expect(table).toHaveCSS("contain", "none");
  await expect(page.locator(".fin-surface .adm-surface__footer")).toHaveCount(0);
  await table.evaluate((node) => {
    node.scrollTop = node.scrollHeight;
  });
  await expect.poll(() => table.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
  await expect
    .poll(async () => {
      const head = (await table.locator("thead").boundingBox())!;
      const bounds = (await table.boundingBox())!;
      return Math.abs(head.y - bounds.y);
    })
    .toBeLessThanOrEqual(1);
});

test("P6: dark avatar contrast and custom radios retain keyboard selection", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/admin/officers");
  await theme(page, "dark");
  for (const avatar of [
    page.locator(".admin-account-avatar"),
    page.locator(".admin-officers-avatar").first(),
  ]) {
    await expect(avatar).toHaveCSS("background-color", "rgb(30, 58, 138)");
    await expect(avatar).toHaveCSS("color", "rgb(219, 234, 254)");
    await expect(avatar).toHaveCSS("border-radius", /50%|999px/);
  }
  expect((await page.locator(".admin-officers-avatar").first().boundingBox())!.width).toBe(32);
  await page.goto("/admin/projects");
  await page.getByRole("button", { name: "New project", exact: true }).click();
  for (const value of ["light", "dark"] as const) {
    await theme(page, value);
    const radios = page.getByRole("dialog").getByRole("radio");
    await expect(radios.first()).toHaveCSS("appearance", "none");
    await radios.first().check();
    await expect(radios.first()).toHaveCSS("background-image", /radial-gradient/);
    await expect(radios.nth(1)).toHaveCSS("background-image", "none");
    await radios.first().focus();
    await page.keyboard.press("ArrowRight");
    await expect(radios.nth(1)).toBeChecked();
    await expect(radios.first()).not.toBeChecked();
  }
});
