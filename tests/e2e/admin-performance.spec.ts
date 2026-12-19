import { expect, test } from "@playwright/test";
import { adminLogin } from "./helpers/admin-login.mjs";
import AxeBuilder from "@axe-core/playwright";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("fte-admin-tours-off", "1"));
  expect(await adminLogin(page, "http://localhost:3002")).toBe(true);
});

test("search input owns keystroke renders and preserves focus and URL history", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    const state = window as unknown as {
      __adminRenders: Record<string, number>;
      __adminCommits: number;
      __adminInjected: number;
      __adminTargets: Record<string, unknown>;
      __REACT_DEVTOOLS_GLOBAL_HOOK__: unknown;
    };
    state.__adminRenders = {};
    state.__adminCommits = 0;
    state.__adminInjected = 0;
    state.__adminTargets = {};
    type Fiber = {
      type?: { name?: string; displayName?: string; type?: { name?: string } };
      flags: number;
      memoizedState?: unknown;
      memoizedProps?: unknown;
      alternate?: Fiber;
      child?: Fiber;
      sibling?: Fiber;
    };
    const renderers = new Map();
    state.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
      supportsFiber: true,
      renderers,
      inject: (renderer: unknown) => {
        const id = ++state.__adminInjected;
        renderers.set(id, renderer);
        return id;
      },
      onCommitFiberRoot: (_id: number, root: { current: Fiber }) => {
        state.__adminCommits++;
        const visit = (fiber?: Fiber) => {
          if (!fiber) return;
          const name =
            Object.entries(state.__adminTargets).find(([, type]) => type === fiber.type)?.[0] ||
            fiber.type?.displayName ||
            fiber.type?.name ||
            fiber.type?.type?.name;
          if (
            name &&
            ((fiber.flags & 1) !== 0 ||
              !fiber.alternate ||
              fiber.memoizedState !== fiber.alternate.memoizedState ||
              fiber.memoizedProps !== fiber.alternate.memoizedProps)
          )
            state.__adminRenders[name] = (state.__adminRenders[name] ?? 0) + 1;
          visit(fiber.child);
          visit(fiber.sibling);
        };
        visit(root.current);
      },
      onCommitFiberUnmount: () => {},
    };
  });
  await page.goto("/admin/projects");
  const input = page.getByRole("searchbox", { name: "Project name", exact: true });
  await expect(input).toBeVisible();
  await expect
    .poll(() =>
      input.evaluate((element) =>
        Object.getOwnPropertyNames(element).some((key) => key.startsWith("__reactFiber$")),
      ),
    )
    .toBe(true);
  const targets = await input.evaluate((element) => {
    type Fiber = { type?: unknown; return?: Fiber };
    const componentType = (node: Element): unknown => {
      const key = Object.getOwnPropertyNames(node).find((name) =>
        name.startsWith("__reactFiber$"),
      )!;
      let fiber = (node as unknown as Record<string, Fiber>)[key];
      while (fiber && typeof fiber.type !== "function") fiber = fiber.return!;
      return fiber?.type;
    };
    const state = window as unknown as { __adminTargets: Record<string, unknown> };
    state.__adminTargets = {
      SearchControl: componentType(element),
      ProjectsExplorerInner: componentType(element.closest(".admin-projects-page")!),
    };
    return (
      Object.values(state.__adminTargets).every((type) => typeof type === "function") &&
      state.__adminTargets.SearchControl !== state.__adminTargets.ProjectsExplorerInner
    );
  });
  expect(targets).toBe(true);
  await input.focus();
  await page.waitForTimeout(350);
  await page.evaluate(() => {
    (window as unknown as { __adminRenders: Record<string, number> }).__adminRenders = {};
  });
  await input.pressSequentially("teaching", { delay: 10 });
  const renders = await page.evaluate(
    () => (window as unknown as { __adminRenders: Record<string, number> }).__adminRenders,
  );
  expect(renders.SearchControl, JSON.stringify(renders)).toBeGreaterThanOrEqual(8);
  expect(renders.ProjectsExplorerInner ?? 0, JSON.stringify(renders)).toBe(0);
  await expect(page).toHaveURL(/q=teaching/);
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("teaching");
  await page.goto("/admin/projects?q=clinic");
  await expect(input).toHaveValue("clinic");
  await page.goBack();
  await expect(input).toHaveValue("teaching");
});

test("pending search survives an earlier response and clear cancels pending input", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto("/admin/projects");
  await page.route("**/admin/projects?**", async (route) => {
    const q = new URL(route.request().url()).searchParams.get("q");
    if (q === "tea" || q === "teaching")
      await new Promise((resolve) => setTimeout(resolve, q === "tea" ? 800 : 1400));
    await route.continue().catch(() => {});
  });
  const input = page.getByRole("searchbox", { name: "Project name", exact: true });
  await expect(input).toBeVisible();
  const committed = page.waitForRequest(
    (request) => new URL(request.url()).searchParams.get("q") === "tea",
  );
  await input.fill("tea");
  await committed;
  await input.pressSequentially("ching", { delay: 10 });
  await page.waitForTimeout(900);
  await expect(input).toHaveValue("teaching");
  await expect(page).toHaveURL(/q=teaching/);
  await expect(input).toBeFocused();
  await page.unroute("**/admin/projects?**");
  await page.goto("/admin/projects?status=Completed");
  await expect(input).toHaveValue("");
  await input.fill("pending");
  await page.locator(".adm-active-tokens__clear").click();
  await expect(input).toHaveValue("");
  await page.waitForTimeout(500);
  expect(new URL(page.url()).searchParams.has("q")).toBe(false);
});

test("tablet projects contain a readable table and desktop row targets reach 40px", async ({
  page,
}) => {
  await page.setViewportSize({ width: 768, height: 900 });
  await page.goto("/admin/projects");
  const table = page.locator(".adm-scroll-table table");
  await expect(table).toBeVisible();
  const width = await table
    .locator("th")
    .first()
    .evaluate((el) => el.getBoundingClientRect().width);
  expect(width).toBeGreaterThanOrEqual(200);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/admin/records");
  const row = page.locator(".adm-scroll-table td:first-child > a").first();
  await expect(row).toBeVisible();
  expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(40);
  await row.click();
  const close = page.getByRole("dialog").last().getByRole("button", { name: "Close", exact: true });
  await expect(close).toBeVisible();
  await expect.poll(async () => (await close.boundingBox())!.height).toBeGreaterThanOrEqual(39.9);
});

test("balance help has an invisible 44px target on fine pointers", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/admin");
  const help = page.getByRole("button", { name: "About Available balance", exact: true });
  await expect(help).toBeVisible();
  const hit = await help.evaluate((el) => {
    const b = el.getBoundingClientRect();
    return [-21, 21].flatMap((x) =>
      [-21, 21].map(
        (y) =>
          document
            .elementFromPoint(b.x + b.width / 2 + x, b.y + b.height / 2 + y)
            ?.closest("button") === el,
      ),
    );
  });
  expect(hit).toEqual([true, true, true, true]);
});

test("settings exposes distinct notification landmarks", async ({ page }) => {
  await page.goto("/admin/settings");
  await expect(
    page.getByRole("region", { name: "Settings notifications", exact: true }),
  ).toHaveCount(1);
  await expect(page.getByRole("region", { name: "Notifications", exact: true })).toHaveCount(1);
});

test("explorer and settings landmarks have unique accessible names", async ({ page }) => {
  test.setTimeout(120_000);
  for (const route of ["records", "finances", "meetings", "settings"]) {
    await page.goto(`/admin/${route}`);
    await expect(page.locator("#admin-page-title")).toHaveText(
      route[0]!.toUpperCase() + route.slice(1),
    );
    const audit = await new AxeBuilder({ page }).withRules(["landmark-unique"]).analyze();
    expect(audit.violations, route).toEqual([]);
  }
});

test("closing manual guidance restores toolbar input and leaves the sidebar marker anchored", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem("fte-admin-tours-off", "0");
    for (const key of Object.keys(localStorage))
      if (key.startsWith("fte-admin-tour:")) localStorage.removeItem(key);
  });
  await page.goto("/admin/projects");
  const tour = page.getByRole("dialog", { name: "Tour: projects", exact: true });
  await expect(tour).toHaveCount(0);
  await page.getByRole("button", { name: /^Account menu/ }).click();
  await page.getByRole("menuitem", { name: "Take a tour", exact: true }).click();
  await expect(tour).toBeVisible();
  await expect(tour).toHaveAttribute("aria-modal", "true");
  await expect(page.locator(".adm-tour__pop")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(tour).toBeHidden();
  const input = page.getByRole("searchbox", { name: "Project name", exact: true });
  await input.click();
  await input.pressSequentially("teaching", { delay: 10 });
  await expect(input).toBeFocused();
  await expect(tour).toBeHidden();
  await expect(input).toHaveValue("teaching");
  if (test.info().project.name === "chromium") {
    const current = page.locator('.admin-nav-item[aria-current="page"]');
    await expect(current).toBeVisible();
    const marker = await current.evaluate((el) => {
      const style = getComputedStyle(el, "::before");
      return { position: style.position, top: style.top, transition: style.transitionDuration };
    });
    expect(marker).toEqual({ position: "absolute", top: "0px", transition: "0s" });
  }
});

test("phone toolbar has its compact geometry before hydration", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/_next/static/**/*.js", (route) => route.abort());
  await page.goto("/admin/records");
  const toolbar = page.locator(".adm-page-toolbar");
  await expect(toolbar).toBeVisible();
  await expect(toolbar).toHaveCSS("display", "grid");
  await expect(page.locator(".adm-sort-button__short")).toBeVisible();
  await expect(page.locator(".adm-sort-button__full")).toBeHidden();
  const search = await page.locator(".adm-page-toolbar__search").boundingBox();
  const primary = await page.locator(".adm-page-toolbar__primary").boundingBox();
  expect(primary!.y - search!.y).toBe(56);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test("officer confirmation keeps destructive button contrast on hover", async ({ page }) => {
  for (const theme of ["light", "dark"]) {
    await page.evaluate((value) => localStorage.setItem("fte-ssc-theme", value), theme);
    await page.goto("/admin/officers");
    await page
      .locator('main a[aria-label^="Open"]:visible,main .adm-scroll-list__button:visible')
      .first()
      .click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Mark as former officer", exact: true }).click();
    const submit = dialog.getByRole("button", { name: "Mark as former officer", exact: true });
    await submit.hover();
    await page.waitForTimeout(200);
    const contrast = await submit.evaluate((element) => {
      const style = getComputedStyle(element);
      const luminance = (color: string) => {
        const channels = color
          .match(/[\d.]+/g)!
          .slice(0, 3)
          .map(Number)
          .map((channel) => {
            const value = channel / 255;
            return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
          });
        return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
      };
      const color = luminance(style.color);
      const background = luminance(style.backgroundColor);
      return (Math.max(color, background) + 0.05) / (Math.min(color, background) + 0.05);
    });
    expect(contrast, theme).toBeGreaterThanOrEqual(4.5);
  }
});
