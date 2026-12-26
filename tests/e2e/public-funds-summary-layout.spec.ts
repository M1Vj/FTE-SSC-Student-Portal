import { expect, test } from "@playwright/test";

for (const theme of ["light", "dark"] as const) {
  test(`spanning Semestral Budget metric is centered while 3-column desktop stays left-aligned (${theme})`, async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== "chromium",
      "This test explicitly sweeps desktop, spanning tablet, and mobile widths in the chromium project.",
    );

    await page.addInitScript((t) => localStorage.setItem("fte-ssc-theme", t), theme);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/?term=ay-2026-2027-first-semester#funds");
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);

    const summaryLine = page.locator("#funds .summary-line");
    const semestralBudget = summaryLine.locator('[data-metric="Semestral Budget"]');
    const popover = page.locator("#metricPopover");

    await expect(semestralBudget).toBeVisible();
    // A moving hit area can oscillate under a pointer at the lower edge.
    await page.mouse.move(0, 0);
    await page.evaluate(() => document.fonts.ready);
    await semestralBudget.scrollIntoViewIfNeeded();
    const bounds = await semestralBudget.boundingBox();
    if (!bounds) throw new Error("The budget button is missing");
    await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height - 1);
    const positions = await semestralBudget.evaluate(async (button) => {
      const samples = [];
      for (let i = 0; i < 8; i++) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        samples.push(button.getBoundingClientRect().top + window.scrollY);
      }
      return samples;
    });
    expect(Math.max(...positions) - Math.min(...positions)).toBeLessThan(1);

    for (const width of [1440, 721]) {
      await page.mouse.move(0, 0);
      await page.setViewportSize({ width, height: 900 });
      await expect
        .poll(() => semestralBudget.evaluate((el) => getComputedStyle(el).textAlign))
        .toBe("left");

      const wide = await summaryLine.evaluate((line) => {
        const items = Array.from(line.querySelectorAll<HTMLElement>(".summary-item"));
        const boxes = items.map((item) => item.getBoundingClientRect());
        return {
          aligns: items.map((item) => getComputedStyle(item).textAlign),
          rowSpread: Math.max(...boxes.map((b) => b.top)) - Math.min(...boxes.map((b) => b.top)),
          overflowX: document.documentElement.scrollWidth - window.innerWidth,
        };
      });
      expect(wide.aligns).toEqual(["left", "left", "left"]);
      expect(wide.rowSpread).toBeLessThan(2);
      expect(wide.overflowX).toBeLessThanOrEqual(0);
    }

    for (const width of [720, 680, 393, 320]) {
      await page.mouse.move(0, 0);
      await page.setViewportSize({ width, height: 800 });
      await expect
        .poll(() => semestralBudget.evaluate((el) => getComputedStyle(el).textAlign))
        .toBe("center");

      const spanning = await summaryLine.evaluate((line) => {
        const lineBox = line.getBoundingClientRect();
        const [first, second, third] = Array.from(
          line.querySelectorAll<HTMLElement>(".summary-item"),
        );
        const firstBox = first!.getBoundingClientRect();
        const secondBox = second!.getBoundingClientRect();
        const thirdBox = third!.getBoundingClientRect();
        const labelBox = third!.querySelector("span")!.getBoundingClientRect();
        const valueBox = third!.querySelector("strong")!.getBoundingClientRect();
        const thirdCenter = thirdBox.left + thirdBox.width / 2;
        return {
          firstAlign: getComputedStyle(first!).textAlign,
          secondAlign: getComputedStyle(second!).textAlign,
          thirdAlign: getComputedStyle(third!).textAlign,
          thirdAlignItems: getComputedStyle(third!).alignItems,
          topRowDelta: Math.abs(firstBox.top - secondBox.top),
          thirdBelowTopRow: thirdBox.top >= firstBox.bottom - 1,
          spansFullWidth: Math.abs(thirdBox.width - lineBox.width) <= 2,
          labelCenterDelta: Math.abs(labelBox.left + labelBox.width / 2 - thirdCenter),
          valueCenterDelta: Math.abs(valueBox.left + valueBox.width / 2 - thirdCenter),
          overflowX: document.documentElement.scrollWidth - window.innerWidth,
        };
      });

      expect(spanning.firstAlign).toBe("left");
      expect(spanning.secondAlign).toBe("left");
      expect(spanning.thirdAlign).toBe("center");
      expect(spanning.thirdAlignItems).toBe("center");
      expect(spanning.topRowDelta).toBeLessThan(2);
      expect(spanning.thirdBelowTopRow).toBe(true);
      expect(spanning.spansFullWidth).toBe(true);
      expect(spanning.labelCenterDelta).toBeLessThan(2);
      expect(spanning.valueCenterDelta).toBeLessThan(2);
      expect(spanning.overflowX).toBeLessThanOrEqual(0);

      await semestralBudget.scrollIntoViewIfNeeded();
      await semestralBudget.click();
      await expect(semestralBudget).toHaveAttribute("aria-expanded", "true");
      await expect(popover).toHaveClass(/show/);
      await expect(popover).toHaveAttribute("data-morph-phase", "open");

      const popGeometry = await popover.evaluate((pop, vw) => {
        const popBox = pop.getBoundingClientRect();
        const triggerBox = document
          .querySelector<HTMLElement>('#funds [data-metric="Semestral Budget"]')!
          .getBoundingClientRect();
        return {
          left: popBox.left,
          right: popBox.right,
          centerDelta: Math.abs(
            popBox.left + popBox.width / 2 - (triggerBox.left + triggerBox.width / 2),
          ),
          fitsViewport: popBox.left >= 8 && popBox.right <= vw - 8,
        };
      }, width);
      expect(popGeometry.fitsViewport).toBe(true);
      expect(popGeometry.centerDelta).toBeLessThan(2);

      await page.keyboard.press("Escape");
      await expect(semestralBudget).toHaveAttribute("aria-expanded", "false");
      await expect(popover).not.toHaveClass(/show/);
      await expect(popover).toHaveAttribute("data-morph-phase", "closed");
    }
  });

  test(`finance popovers stay anchored to their trigger on scroll without horizontal overflow (${theme})`, async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== "chromium",
      "This test explicitly sweeps desktop, tablet, and mobile widths in the chromium project.",
    );

    await page.addInitScript((t) => localStorage.setItem("fte-ssc-theme", t), theme);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/?term=ay-2026-2027-first-semester#funds");
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);

    const startingBalance = page.locator('#funds [data-metric="Starting Balance"]');
    const semestralBudget = page.locator('#funds [data-metric="Semestral Budget"]');
    const metricPopover = page.locator("#metricPopover");
    const reconcileToggle = page.locator("#reconcileToggle");
    const commitTrigger = page.locator("#commitInfoBtn");
    const commitPopover = page.locator("#commitPopover");

    const assertScrollAnchored = async (
      trigger: typeof startingBalance,
      popover: typeof metricPopover,
      label: string,
    ) => {
      await trigger.evaluate((el) => el.scrollIntoView({ behavior: "instant", block: "center" }));
      await trigger.click();
      await expect(trigger).toHaveAttribute("aria-expanded", "true");
      await expect(popover).toHaveClass(/show/);
      await expect(popover).toHaveAttribute("data-morph-phase", "open");

      const before = await popover.evaluate(
        (pop, triggerSel) => {
          const trg = document.querySelector<HTMLElement>(triggerSel)!;
          const popRect = pop.getBoundingClientRect();
          const trgRect = trg.getBoundingClientRect();
          return {
            position: getComputedStyle(pop).position,
            scrollY: window.scrollY,
            triggerTop: trgRect.top,
            popoverTop: popRect.top,
            delta: popRect.top - trgRect.top,
          };
        },
        label === "commit" ? "#commitInfoBtn" : `#funds [data-metric="${label}"]`,
      );
      expect(before.position, `${label} popover position`).toBe("absolute");

      await page.evaluate(() => window.scrollBy({ top: 200, behavior: "instant" }));
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      );

      const after = await popover.evaluate(
        (pop, triggerSel) => {
          const trg = document.querySelector<HTMLElement>(triggerSel)!;
          const popRect = pop.getBoundingClientRect();
          const trgRect = trg.getBoundingClientRect();
          return {
            scrollY: window.scrollY,
            triggerTop: trgRect.top,
            popoverTop: popRect.top,
            delta: popRect.top - trgRect.top,
          };
        },
        label === "commit" ? "#commitInfoBtn" : `#funds [data-metric="${label}"]`,
      );

      const scrolledBy = after.scrollY - before.scrollY;
      expect(scrolledBy, `${label} scroll distance`).toBeGreaterThanOrEqual(150);
      expect(
        Math.abs(after.delta - before.delta),
        `${label} popover vertical offset drift (before=${before.delta}, after=${after.delta})`,
      ).toBeLessThanOrEqual(2);
      expect(
        before.popoverTop - after.popoverTop,
        `${label} popover scrolled upward with page`,
      ).toBeGreaterThanOrEqual(150);

      testInfo.annotations.push({
        type: "scroll-anchor-measurement",
        description: JSON.stringify({
          theme,
          label,
          position: before.position,
          scrollYBefore: Math.round(before.scrollY),
          scrollYAfter: Math.round(after.scrollY),
          triggerTopBefore: Math.round(before.triggerTop * 10) / 10,
          triggerTopAfter: Math.round(after.triggerTop * 10) / 10,
          popoverTopBefore: Math.round(before.popoverTop * 10) / 10,
          popoverTopAfter: Math.round(after.popoverTop * 10) / 10,
          deltaBefore: Math.round(before.delta * 10) / 10,
          deltaAfter: Math.round(after.delta * 10) / 10,
          driftPx: Math.round(Math.abs(after.delta - before.delta) * 100) / 100,
        }),
      });

      return { before, after };
    };

    // 1. #metricPopover on Starting Balance stays locked on scroll, dismisses on Escape
    await assertScrollAnchored(startingBalance, metricPopover, "Starting Balance");
    await page.keyboard.press("Escape");
    await expect(startingBalance).toHaveAttribute("aria-expanded", "false");
    await expect(metricPopover).not.toHaveClass(/show/);
    await expect(metricPopover).toHaveAttribute("data-morph-phase", "closed");

    // 2. #metricPopover on Semestral Budget stays locked on scroll, dismisses on outside click
    await assertScrollAnchored(semestralBudget, metricPopover, "Semestral Budget");
    await page.locator("#funds-title").click();
    await expect(semestralBudget).toHaveAttribute("aria-expanded", "false");
    await expect(metricPopover).not.toHaveClass(/show/);
    await expect(metricPopover).toHaveAttribute("data-morph-phase", "closed");

    // 3. #commitPopover stays locked on scroll, dismisses on Escape
    await reconcileToggle.evaluate((el) =>
      el.scrollIntoView({ behavior: "instant", block: "center" }),
    );
    await reconcileToggle.click();
    await expect(reconcileToggle).toHaveAttribute("aria-expanded", "true");
    await expect(commitTrigger).toBeVisible();
    await assertScrollAnchored(commitTrigger, commitPopover, "commit");
    await page.keyboard.press("Escape");
    await expect(commitTrigger).toHaveAttribute("aria-expanded", "false");
    await expect(commitPopover).not.toHaveClass(/show/);
    await expect(commitPopover).toHaveAttribute("data-morph-phase", "closed");

    // 4. Live window.resize recalculation keeps open #metricPopover clamped with 0px overflow
    await semestralBudget.evaluate((el) =>
      el.scrollIntoView({ behavior: "instant", block: "center" }),
    );
    await semestralBudget.click();
    await expect(metricPopover).toHaveAttribute("data-morph-phase", "open");
    await page.setViewportSize({ width: 393, height: 800 });
    await expect
      .poll(() =>
        metricPopover.evaluate((pop) => {
          const r = pop.getBoundingClientRect();
          return {
            fits: r.left >= 8 && r.right <= window.innerWidth - 8,
            overflowX: document.documentElement.scrollWidth - window.innerWidth,
          };
        }),
      )
      .toEqual({ fits: true, overflowX: 0 });
    await page.keyboard.press("Escape");
    await expect(metricPopover).toHaveAttribute("data-morph-phase", "closed");

    // 5. Sweep 1440 / 666 / 393 / 320 for 0px horizontal overflow on both popovers + centered Semestral Budget
    for (const width of [1440, 666, 393, 320]) {
      await page.setViewportSize({ width, height: 840 });

      await semestralBudget.evaluate((el) =>
        el.scrollIntoView({ behavior: "instant", block: "center" }),
      );
      await semestralBudget.click();
      await expect(metricPopover).toHaveAttribute("data-morph-phase", "open");
      const metricBounds = await metricPopover.evaluate((pop, vw) => {
        const popBox = pop.getBoundingClientRect();
        const trgBox = document
          .querySelector<HTMLElement>('#funds [data-metric="Semestral Budget"]')!
          .getBoundingClientRect();
        return {
          overflowX: document.documentElement.scrollWidth - window.innerWidth,
          fitsViewport: popBox.left >= 8 && popBox.right <= vw - 8,
          centerDelta: Math.abs(popBox.left + popBox.width / 2 - (trgBox.left + trgBox.width / 2)),
        };
      }, width);
      expect(
        metricBounds.overflowX,
        `metric overflow at ${width}px (${theme})`,
      ).toBeLessThanOrEqual(0);
      expect(metricBounds.fitsViewport, `metric bounds at ${width}px (${theme})`).toBe(true);
      if (width <= 720) {
        expect(metricBounds.centerDelta, `Semestral Budget center at ${width}px`).toBeLessThan(2);
      }
      await page.keyboard.press("Escape");
      await expect(metricPopover).toHaveAttribute("data-morph-phase", "closed");

      await commitTrigger.evaluate((el) =>
        el.scrollIntoView({ behavior: "instant", block: "center" }),
      );
      await commitTrigger.click();
      await expect(commitPopover).toHaveAttribute("data-morph-phase", "open");
      const commitBounds = await commitPopover.evaluate((pop, vw) => {
        const popBox = pop.getBoundingClientRect();
        return {
          overflowX: document.documentElement.scrollWidth - window.innerWidth,
          fitsViewport: popBox.left >= 8 && popBox.right <= vw - 8,
        };
      }, width);
      expect(
        commitBounds.overflowX,
        `commit overflow at ${width}px (${theme})`,
      ).toBeLessThanOrEqual(0);
      expect(commitBounds.fitsViewport, `commit bounds at ${width}px (${theme})`).toBe(true);
      await page.keyboard.press("Escape");
      await expect(commitPopover).toHaveAttribute("data-morph-phase", "closed");
    }
  });
}
