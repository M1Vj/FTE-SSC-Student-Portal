import { expect, test } from "@playwright/test";

const term = "ay-2026-2027-first-semester";

async function activeLeftError(page: import("@playwright/test").Page) {
  return page.locator("#projectRail").evaluate((rail) => {
    const card = rail.querySelector<HTMLElement>(".project-showcase-card[data-active='true']");
    if (!card) return Infinity;
    const heading = document.querySelector<HTMLElement>("#projects-heading");
    if (!heading) return Infinity;
    const cardRect = card.getBoundingClientRect();
    return Math.abs(cardRect.left - heading.getBoundingClientRect().left);
  });
}

test("project index filters, searches, keeps hidden details private, and opens a public story", async ({
  page,
}) => {
  await page.goto(`/projects?term=${term}`);
  const index = page.locator(".all-projects-page");
  await expect(index.locator(".all-projects-card")).toHaveCount(8);

  await index.getByRole("button", { name: "Ongoing projects (3)" }).click();
  await expect(index.locator(".all-projects-card")).toHaveCount(3);
  await index.getByRole("searchbox", { name: "Search all projects" }).fill("laboratory");
  await expect(index.locator(".all-projects-card")).toHaveCount(1);
  await expect(index.locator(".all-projects-results")).toContainText("Showing 1 of 8 projects");

  const image = index.locator(".all-projects-card .all-projects-image");
  const imageBox = await image.boundingBox();
  expect(imageBox).not.toBeNull();
  await page.mouse.click(imageBox!.x + imageBox!.width / 2, imageBox!.y + imageBox!.height / 2);
  await expect(page).toHaveURL(`/projects?term=${term}`);
  await expect(index.locator(".all-projects-card .all-projects-soon")).toHaveText(
    "Story published after completion",
  );
  await index.getByRole("button", { name: "Completed projects (3)" }).click();
  await index.getByRole("searchbox", { name: "Search all projects" }).fill("Basa");
  await index.getByRole("link", { name: /Read the project story/u }).click();
  await expect(page).toHaveURL(/\/projects\/project-basa\?term=ay-2026-2027-first-semester$/u);
  await expect(page.locator(".public-project-story-hero-facts")).toContainText("Reported spend");
});

test("project controls keep visible focus and reduced-motion content", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/?term=${term}#projects`);
  const projects = page.locator("#projects");
  await projects.getByRole("button", { name: "Next project" }).focus();
  await expect(projects.getByRole("button", { name: "Next project" })).toBeFocused();
  await projects.getByRole("button", { name: "Next project" }).press("Enter");
  await expect(
    projects.locator(".project-showcase-card[data-active='true'] .card-title"),
  ).toContainText("Teaching Laboratory");
  await expect(projects.locator(".project-showcase-card[data-active='true']")).toHaveCSS(
    "animation-name",
    "none",
  );
});

test("carousel focus keeps details hidden; Enter opens and Escape closes", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/?term=${term}#projects`);
  const card = page.locator(
    "#projects .project-showcase-card[data-active='true']:not([aria-hidden])",
  );
  await expect(card).toBeVisible();
  await card.scrollIntoViewIfNeeded();
  await expect(card.locator(".project-showcase-details")).toHaveAttribute("aria-hidden", "true");
  await page.keyboard.press("Tab");
  const toggle = card.locator(".project-card-disclosure");
  await toggle.focus();
  await expect(toggle).toBeFocused();
  await expect(card.locator(".project-showcase-details")).toHaveAttribute("aria-hidden", "true");
  await toggle.press("Enter");
  await expect(card.locator(".project-showcase-details")).toHaveAttribute("aria-hidden", "false");
  await toggle.press("Escape");
  await expect(card.locator(".project-showcase-details")).toHaveAttribute("aria-hidden", "true");
  await toggle.press("Enter");
  await expect(card.locator(".project-showcase-details")).toHaveAttribute("aria-hidden", "false");
  await expect(
    card.getByRole("link", { name: "Read the project story for Project Basa" }),
  ).toHaveAttribute("href", `/projects/project-basa?term=${term}`);
});

for (const width of [390, 768, 1440])
  test(`the carousel wraps in both directions at ${width}px`, async ({ page }) => {
    test.setTimeout(45000);
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/?term=${term}#projects`);
    const rail = page.locator("#projectRail");
    const cards = rail.locator(".project-showcase-card:not([aria-hidden])");
    const count = await cards.count();
    for (let index = 1; index < count; index++) {
      await page.getByRole("button", { name: "Next project" }).click();
      await expect(rail.locator(".project-showcase-card[data-active='true']")).toHaveAttribute(
        "data-project-index",
        String(index),
      );
      await expect.poll(() => activeLeftError(page)).toBeLessThanOrEqual(2);
      await expect(rail).not.toHaveAttribute("data-moving", "true");
    }
    await page.getByRole("button", { name: "Next project" }).click();
    await expect(rail.locator(".project-showcase-card[data-active='true']")).toHaveAttribute(
      "data-project-index",
      "0",
    );
    await expect.poll(() => activeLeftError(page)).toBeLessThanOrEqual(2);
    await expect(rail).not.toHaveAttribute("data-moving", "true");
    await page.getByRole("button", { name: "Previous project" }).click();
    await expect(rail.locator(".project-showcase-card[data-active='true']")).toHaveAttribute(
      "data-project-index",
      String(count - 1),
    );
    await expect.poll(() => activeLeftError(page)).toBeLessThanOrEqual(2);
    await expect(
      rail.locator(".project-showcase-card[aria-hidden='true']:not([inert])"),
    ).toHaveCount(0);
    expect(
      await rail.locator(".project-showcase-card[aria-hidden='true'] a[tabindex='0']").count(),
    ).toBe(0);
    expect(await rail.locator(".project-showcase-card[aria-hidden='true'][id]").count()).toBe(0);
  });

test("mouse drag and horizontal wheel snap while vertical wheel scrolls the page", async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/?term=${term}#projects`, { waitUntil: "domcontentloaded" });
  const rail = page.locator("#projectRail");
  await expect(rail).toBeVisible({ timeout: 30000 });
  await page.getByRole("button", { name: "Next project" }).click();
  await expect(rail.locator(".project-showcase-card[data-active='true']")).toHaveAttribute(
    "data-project-index",
    "1",
  );
  await expect(rail).not.toHaveAttribute("data-moving", "true");
  await rail.scrollIntoViewIfNeeded();
  const box = await rail.boundingBox();
  expect(box).not.toBeNull();
  const x = box!.x + box!.width / 2;
  const y = box!.y + box!.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 260, y, { steps: 8 });
  await expect(rail).toHaveAttribute("data-dragging", "true");
  await page.mouse.up();
  await expect.poll(() => activeLeftError(page)).toBeLessThanOrEqual(2);
  const first = await rail
    .locator(".project-showcase-card[data-active='true']")
    .getAttribute("data-project-index");
  await page.mouse.wheel(140, 0);
  await expect
    .poll(async () =>
      rail.locator(".project-showcase-card[data-active='true']").getAttribute("data-project-index"),
    )
    .not.toBe(first);
  await expect.poll(() => activeLeftError(page)).toBeLessThanOrEqual(2);
  const scrollY = await page.evaluate(() => window.scrollY);
  await page.mouse.wheel(0, 260);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(scrollY);
  await expect.poll(() => activeLeftError(page)).toBeLessThanOrEqual(2);
  const greyIndex = await rail.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    return Array.from(
      element.querySelectorAll<HTMLElement>(
        "article[data-details-public='false'][data-active='false']:not([aria-hidden])",
      ),
    ).find((card) => {
      const rect = card.getBoundingClientRect();
      return rect.x + 30 >= bounds.x && rect.x + 30 < bounds.right;
    })?.dataset.projectIndex;
  });
  expect(greyIndex).toBeDefined();
  const greyCard = rail.locator(`article[data-project-index='${greyIndex}']:not([aria-hidden])`);
  await greyCard.evaluate((element) => element.scrollIntoView({ block: "center" }));
  await greyCard.click({ position: { x: 30, y: 30 } });
  await expect(
    rail.locator(".project-showcase-card[data-active='true'][data-details-public='false']"),
  ).toHaveCount(1);
  await expect(page).toHaveURL(`/?term=${term}#projects`);
  await expect.poll(() => activeLeftError(page)).toBeLessThanOrEqual(2);
});

test("thirty mixed gestures always settle on a left-aligned card", async ({ page }) => {
  test.setTimeout(70000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/?term=${term}#projects`);
  const rail = page.locator("#projectRail");
  let seed = 12345;
  await rail.scrollIntoViewIfNeeded();
  await expect.poll(() => activeLeftError(page)).toBeLessThanOrEqual(2);
  await expect(page.locator("header.public-site-header")).toHaveAttribute(
    "data-public-shell-ready",
    "true",
  );
  for (let index = 0; index < 30; index++) {
    seed = (seed * 16807) % 2147483647;
    const gesture = seed % 3;
    if (gesture === 0) await page.getByRole("button", { name: "Next project" }).click();
    else if (gesture === 1) await page.getByRole("button", { name: "Previous project" }).click();
    else {
      const box = await rail.boundingBox();
      expect(box).not.toBeNull();
      await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
      await page.mouse.wheel(seed % 2 ? -120 : 120, 0);
    }
    await expect(rail).not.toHaveAttribute("data-moving", "true");
    await expect.poll(() => activeLeftError(page)).toBeLessThanOrEqual(2);
  }
});

test("resize, pointer cancel, and tab visibility keep the active card left-aligned", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/?term=${term}#projects`);
  const rail = page.locator("#projectRail");
  await page.getByRole("button", { name: "Next project" }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => activeLeftError(page)).toBeLessThanOrEqual(2);
  await rail.evaluate((element) =>
    element.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true, pointerId: 1 })),
  );
  await expect.poll(() => activeLeftError(page)).toBeLessThanOrEqual(2);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect.poll(() => activeLeftError(page)).toBeLessThanOrEqual(2);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect.poll(() => activeLeftError(page)).toBeLessThanOrEqual(2);
});

test("small filters retain one accessible copy per project and wrap in both directions", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/?term=${term}#projects`);
  const rail = page.locator("#projectRail");
  await rail.scrollIntoViewIfNeeded();
  await expect.poll(() => activeLeftError(page)).toBeLessThanOrEqual(2);
  await expect(page.locator("header.public-site-header")).toHaveAttribute(
    "data-public-shell-ready",
    "true",
  );
  await page.locator("#projects button[data-filter='completed']").click();
  await expect(rail.locator(".project-showcase-card")).toHaveCount(9);
  await expect(rail.locator(".project-showcase-card:not([aria-hidden])")).toHaveCount(3);
  await expect(rail.locator(".project-showcase-card[aria-hidden='true'][inert]")).toHaveCount(6);
  await expect(rail.locator(".project-showcase-card[id]")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Previous project" })).toBeEnabled();
  await expect.poll(() => activeLeftError(page)).toBeLessThanOrEqual(2);
  await page.getByRole("button", { name: "Next project" }).click();
  await page.getByRole("button", { name: "Next project" }).click();
  await expect(rail.locator(".project-showcase-card[data-active='true']")).toHaveAttribute(
    "data-project-index",
    "2",
  );
  await expect(page.getByRole("button", { name: "Next project" })).toBeEnabled();
  await page.getByRole("button", { name: "Next project" }).click();
  await expect(rail.locator(".project-showcase-card[data-active='true']")).toHaveAttribute(
    "data-project-index",
    "0",
  );
  await page.getByRole("button", { name: "Previous project" }).click();
  await expect(rail.locator(".project-showcase-card[data-active='true']")).toHaveAttribute(
    "data-project-index",
    "2",
  );
  await expect.poll(() => activeLeftError(page)).toBeLessThanOrEqual(2);
  await page.locator("#projects button[data-filter='proposed']").click();
  await expect(rail.locator(".project-showcase-card")).toHaveCount(6);
  await expect(rail.locator(".project-showcase-card:not([aria-hidden])")).toHaveCount(2);
  await expect(rail.locator(".project-showcase-card[aria-hidden='true'][inert]")).toHaveCount(4);
  await expect(rail.locator(".project-showcase-card[aria-hidden='true']:not([inert])")).toHaveCount(
    0,
  );
  await expect(
    rail.locator(".project-showcase-card[aria-hidden='true'] a[tabindex='0']"),
  ).toHaveCount(0);
  await page.locator("#projects button[data-filter='all']").click();
  await expect(rail.locator(".project-showcase-card").first()).toBeVisible();
  await expect.poll(() => activeLeftError(page)).toBeLessThanOrEqual(2);
  await expect(page.getByRole("button", { name: "Previous project" })).toBeEnabled();
});

test("wrap recentre does not flicker the active card or leave its photo unloaded", async ({
  page,
}) => {
  test.setTimeout(90000);
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const direction of ["prev", "next"] as const) {
      await page.goto(`/?term=${term}#projects`);
      await page.locator("#projectRail").scrollIntoViewIfNeeded();
      await page.waitForTimeout(1000);
      const target = direction === "prev" ? "7" : "0";
      if (direction === "next") {
        for (let i = 0; i < 12; i++) {
          const atLast = await page.evaluate(
            () =>
              document
                .querySelector("#projectRail .project-showcase-card[data-active='true']")
                ?.getAttribute("data-project-index") === "7",
          );
          if (atLast) break;
          await page.locator("#nextBtn").click();
          await page.waitForTimeout(650);
        }
      }
      await page.locator(direction === "prev" ? "#prevBtn" : "#nextBtn").click();
      const trace = await page.evaluate(
        ({ want }) =>
          new Promise<{ max: number; drops: number }>((resolve) => {
            const widths: number[] = [];
            const tick = () => {
              const card = document.querySelector<HTMLElement>(
                "#projectRail .project-showcase-card[data-active='true']",
              );
              if (card?.getAttribute("data-project-index") === want) {
                widths.push(card.getBoundingClientRect().width);
              }
              if (widths.length < 110) requestAnimationFrame(tick);
              else {
                const max = Math.max(...widths);
                const peak = widths.findIndex((w) => w >= max - 2);
                resolve({ max, drops: widths.slice(peak).filter((w) => w < max - 8).length });
              }
            };
            requestAnimationFrame(tick);
          }),
        { want: target },
      );
      expect(trace.drops).toBe(0);
      await expect
        .poll(
          () =>
            page.evaluate(() => {
              const img = document.querySelector(
                "#projectRail .project-showcase-card[data-active='true'] img",
              ) as HTMLImageElement | null;
              return img ? img.naturalWidth : 0;
            }),
          { timeout: 15000 },
        )
        .toBeGreaterThan(0);
      await expect.poll(() => activeLeftError(page)).toBeLessThanOrEqual(2);
    }
  }
});

test("the carousel never moves the page during a sixty second idle soak", async ({ page }) => {
  test.setTimeout(75000);
  await page.goto(`/?term=${term}#projects`);
  await page.locator("#projectRail").scrollIntoViewIfNeeded();
  await page.waitForTimeout(800);
  const samples = await page.evaluate(async () => {
    const values = [window.scrollY];
    for (let index = 0; index < 120; index++) {
      await new Promise((resolve) => window.setTimeout(resolve, 500));
      values.push(window.scrollY);
    }
    return values;
  });
  expect(new Set(samples).size).toBe(1);
});
