import { expect, test } from "@playwright/test";

test("Given directional copies, only one instance per project is accessible before and after resize", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#projects");
  const rail = page.locator("#projectRail");
  await expect(rail.locator("article")).toHaveCount(24);
  await expect(rail.locator("article[aria-hidden='true'][inert]")).toHaveCount(16);
  const titles = await rail.locator("article:not([aria-hidden]) h3").allTextContents();
  expect(new Set(titles).size).toBe(8);
  await expect(rail.locator("[data-project-sizer]")).toHaveAttribute("aria-hidden", "true");
  await expect(rail.locator("[data-project-sizer]")).toHaveAttribute("inert", "");
  await expect(rail.locator("[data-project-sizer] .card-image")).toHaveCount(0);
  for (let index = 0; index < 10; index++) {
    await page.locator("#nextBtn").click();
    await expect(rail).toHaveAttribute("data-moving", "false");
    await expect(rail.locator("article[data-active='true']")).toHaveAttribute(
      "data-project-index",
      String((index + 1) % 8),
    );
  }
  await page.setViewportSize({ width: 2600, height: 900 });
  await rail.evaluate((node) => {
    node.style.width = "2600px";
  });
  await expect(rail.locator("article")).toHaveCount(24);
  await expect(rail.locator("article:not([aria-hidden])")).toHaveCount(8);
  await expect(rail.locator("article[aria-hidden='true'][inert]")).toHaveCount(16);
  await expect(rail.locator("article[data-active='true']")).toHaveAttribute(
    "data-project-index",
    "2",
  );
  await page.locator("#nextBtn").click();
  await expect(rail).toHaveAttribute("data-moving", "false");
  const alignment = await rail.evaluate((node) => {
    const active = node.querySelector("article[data-active='true']")!;
    return Math.abs(
      active.getBoundingClientRect().left -
        document.querySelector("#projects-heading")!.getBoundingClientRect().left,
    );
  });
  expect(alignment).toBeLessThanOrEqual(2);
});

test("Given repeated retargeting across the window, recycled transforms stay finite", async ({
  page,
}) => {
  await page.goto("/#projects");
  const rail = page.locator("#projectRail");
  for (const direction of ["prev", "next"]) {
    await page.evaluate((direction) => {
      const button = document.querySelector<HTMLButtonElement>(`#${direction}Btn`)!;
      for (let index = 0; index < 24; index++) button.click();
    }, direction);
    await expect(rail).toHaveAttribute("data-moving", "false");
    expect(
      await rail.evaluate((node) =>
        [...node.querySelectorAll<HTMLElement>("article")].every((card) => {
          const transform = getComputedStyle(card).transform;
          return transform === "none" || Number.isFinite(new DOMMatrixReadOnly(transform).m41);
        }),
      ),
    ).toBe(true);
    await expect(rail.locator("article[data-active='true']")).toHaveAttribute(
      "data-project-index",
      "0",
    );
  }
});

test("Given an active snap, reduced motion settles immediately and cancelled drags stay idle", async ({
  page,
}) => {
  await page.goto("/#projects");
  const rail = page.locator("#projectRail");
  await page.locator("#nextBtn").click();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(rail).toHaveAttribute("data-moving", "false");
  expect(
    await rail.evaluate(
      (node) =>
        node
          .getAnimations({ subtree: true })
          .filter((animation) => animation.playState === "running").length,
    ),
  ).toBe(0);
  const step = await rail.getAttribute("data-step");
  await rail.evaluate((node) => {
    node.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        pointerId: 9,
        button: 0,
        clientX: 300,
        clientY: 50,
      }),
    );
    node.dispatchEvent(
      new PointerEvent("pointermove", { bubbles: true, pointerId: 9, clientX: 100, clientY: 50 }),
    );
    node.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true, pointerId: 9 }));
  });
  await expect(rail).toHaveAttribute("data-dragging", "false");
  await expect(rail).toHaveAttribute("data-step", step!);
});
