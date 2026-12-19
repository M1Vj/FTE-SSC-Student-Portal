import { test, expect } from "@playwright/test";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

// Round-3 review: this baseline used to live in a lane-local /tmp path, so the
// proof could not be reproduced by anyone else. It is now a committed fixture.
const BEFORE_CSS = resolve(
  process.cwd(),
  "tests/e2e/fixtures/reference-projects-carousel.before.css",
);

test("R2 legacy stylesheet preserves visible resting geometry with recycled positions", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const original = readFileSync(BEFORE_CSS, "utf8");
  await page.emulateMedia({ reducedMotion: "reduce" });
  const evidence: unknown[] = [];
  for (const width of [320, 390, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/", { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    await expect(page.locator("#projectRail")).toHaveAttribute("data-moving", "false");
    await page.locator("#projectRail").scrollIntoViewIfNeeded();
    await expect
      .poll(() =>
        page.locator("#projectRail").evaluate((rail) => {
          const active = rail.querySelector('[data-active="true"]')!;
          return Math.abs(active.getBoundingClientRect().left - rail.getBoundingClientRect().left);
        }),
      )
      .toBeLessThanOrEqual(1);
    const cards = page.locator("#projectRail article:not([aria-hidden])");
    const measure = () =>
      cards.evaluateAll((nodes) => {
        const rail = document.querySelector("#projectRail")!.getBoundingClientRect();
        return nodes
          .map((node) => {
            const r = node.getBoundingClientRect();
            return {
              index: node.getAttribute("data-project-index"),
              x: r.x,
              y: r.y,
              width: r.width,
              height: r.height,
              visible: r.right > rail.left && r.left < rail.right,
            };
          })
          .sort((a, b) => Number(a.index) - Number(b.index));
      });
    const repaired = await measure();
    // Legacy rules must retain structural transforms and the uniform shell
    // height that flex stretching previously supplied.
    const heights = await cards.evaluateAll((nodes) => {
      const previous = nodes.map((node) => (node as HTMLElement).style.height);
      const measured = nodes.map((node) => node.getBoundingClientRect().height);
      for (const [index, node] of nodes.entries()) {
        const card = node as HTMLElement;
        card.style.setProperty("transform", card.style.transform, "important");
        card.style.height = `${measured[index]}px`;
      }
      return previous;
    });
    const style = await page.addStyleTag({ content: original });
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    const before = await measure();
    expect(repaired).toHaveLength(8);
    expect(before.length).toBe(repaired.length);
    expect(before.map((card) => card.index)).toEqual(repaired.map((card) => card.index));
    expect(before.filter((card) => card.visible).map((card) => card.index)).toEqual(
      repaired.filter((card) => card.visible).map((card) => card.index),
    );
    expect(before.filter((card) => card.visible).length).toBeGreaterThan(0);
    for (let i = 0; i < before.length; i++)
      for (const key of ["x", "y", "width", "height"] as const) {
        if ((key === "x" || key === "y") && !before[i].visible) continue;
        expect(
          Math.abs(before[i][key] - repaired[i][key]),
          `${width}px card${i} ${key}`,
        ).toBeLessThanOrEqual(1);
      }
    evidence.push({ width, before, repaired });
    await style.evaluate((node) => node.parentNode?.removeChild(node));
    await cards.evaluateAll((nodes, heights) => {
      for (const [index, node] of nodes.entries()) {
        const card = node as HTMLElement;
        card.style.setProperty("transform", card.style.transform);
        card.style.height = heights[index];
      }
    }, heights);
  }
  mkdirSync("tmp/admin-loop/shots-PUBM/round2", { recursive: true });
  writeFileSync(
    "tmp/admin-loop/shots-PUBM/round2/resting-geometry.json",
    JSON.stringify(evidence, null, 2),
  );
});
