import { expect, test, type Locator, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const TERM = "ay-2026-2027-first-semester";

/** Relative luminance of an sRGB color string, per WCAG. */
function luminance(r: number, g: number, b: number): number {
  const f = (v: number): number => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function parseRgba(color: string): [number, number, number, number] {
  const hex = /#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})/u.exec(color);
  if (hex) {
    const h =
      hex[1].length === 3
        ? hex[1]
            .split("")
            .map((c) => c + c)
            .join("")
        : hex[1];
    return [
      Number.parseInt(h.slice(0, 2), 16),
      Number.parseInt(h.slice(2, 4), 16),
      Number.parseInt(h.slice(4, 6), 16),
      1,
    ];
  }
  const cssColor = /color\(srgb ([0-9.]+) ([0-9.]+) ([0-9.]+)(?: \/ ([0-9.]+))?/u.exec(color);
  if (cssColor) {
    return [
      Number(cssColor[1]) * 255,
      Number(cssColor[2]) * 255,
      Number(cssColor[3]) * 255,
      cssColor[4] === undefined ? 1 : Number(cssColor[4]),
    ];
  }
  const m = /rgba?\(([^)]+)\)/u.exec(color);
  if (!m) throw new Error(`cannot parse color ${color}`);
  const body = m[1];
  // Legacy comma form and modern space form ("r g b / a" or "r g b / a%").
  const parts = body.includes(",")
    ? body.split(",").map((v) => v.trim())
    : body.replace("/", " ").split(/\s+/u).filter(Boolean);
  const alphaText = parts[3] ?? "1";
  const alpha = alphaText.endsWith("%") ? Number.parseFloat(alphaText) / 100 : Number(alphaText);
  return [Number(parts[0]), Number(parts[1]), Number(parts[2]), Number.isNaN(alpha) ? 1 : alpha];
}

function parseRgb(color: string): [number, number, number] {
  const [r, g, b] = parseRgba(color);
  return [r, g, b];
}

/** Effective color of a translucent ink painted over an opaque backdrop.
 *  Alpha-blind comparison would pass a 14%-alpha background token as ink. */
function over(fg: [number, number, number, number], bg: [number, number, number]) {
  const a = fg[3];
  return [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a)];
}

function contrast(ink: string, background: string): number {
  const bg = parseRgb(background);
  const [r, g, b] = over(parseRgba(ink), bg);
  const bgL = luminance(bg[0], bg[1], bg[2]);
  const inkL = luminance(r, g, b);
  const lighter = Math.max(bgL, inkL);
  const darker = Math.min(bgL, inkL);
  return (lighter + 0.05) / (darker + 0.05);
}

async function openSpendingExplorer(page: Page): Promise<Locator> {
  await page.goto(`/?term=${TERM}#funds`);
  const trigger = page.getByRole("button", { name: /All spending \(\d+\)/u });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Spending explorer" });
  await expect(dialog).toBeVisible();
  // The shared sandbox morphs this dialog open (scale ~0.99 -> 1). Measure
  // only once the transform has settled, or getBoundingClientRect returns
  // a scaled height.
  await expect
    .poll(
      () =>
        dialog.evaluate((el) => {
          const t = getComputedStyle(el).transform;
          return t === "none" || /matrix\(1,\s*0,\s*0,\s*1,/.test(t);
        }),
      { timeout: 8000 },
    )
    .toBe(true);
  // Nothing may hang outside the viewport once the dialog is open.
  const bounds = await dialog.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return {
      left: r.left,
      right: r.right,
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  });
  expect(bounds.overflowX).toBe(0);
  expect(bounds.left).toBeGreaterThanOrEqual(-0.5);
  expect(bounds.right).toBeLessThanOrEqual(
    (await page.evaluate(() => document.documentElement.clientWidth)) + 0.5,
  );
  return dialog;
}

/** Another lane morphs this dialog open; clicks inside it need the settled box. */
async function settleDialog(dialog: Locator): Promise<void> {
  await expect
    .poll(
      () =>
        dialog.evaluate((el) => {
          const t = getComputedStyle(el).transform;
          return t === "none" || /matrix\(1,\s*0,\s*0,\s*1,/.test(t);
        }),
      { timeout: 8000 },
    )
    .toBe(true);
}

test("PUBF P7: category select text is vertically centred", async ({ page }) => {
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    for (const width of [1440, 834, 390, 320]) {
      await page.setViewportSize({ width, height: 800 });
      const dialog = await openSpendingExplorer(page);
      // The dialog morphs open with a scale transition (another lane's
      // dialog morph); measure only once the transform has settled.
      await expect
        .poll(
          () =>
            dialog.evaluate((el) =>
              getComputedStyle(el).transform === "none" ? "settled" : "morphing",
            ),
          { timeout: 5000 },
        )
        .toBe("settled");
      const select = dialog.locator("#funds-explorer-category");
      await expect(select).toBeVisible();
      const box = await select.evaluate((el) => {
        const style = getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        const field = el.closest(".funds-explorer-category-field");
        const chevron = field ? getComputedStyle(field, "::after") : null;
        return {
          height: rect.height,
          appearance: style.appearance,
          paddingTop: Number.parseFloat(style.paddingTop),
          paddingBottom: Number.parseFloat(style.paddingBottom),
          borderTop: Number.parseFloat(style.borderTopWidth),
          borderBottom: Number.parseFloat(style.borderBottomWidth),
          lineHeight: Number.parseFloat(style.lineHeight),
          chevronTranslate: chevron?.translate ?? "none",
        };
      });
      // 48px control; 1px covers sheet-layout subpixel rounding (seen 0.72).
      expect(Math.abs(box.height - 48)).toBeLessThanOrEqual(1);
      // Appearance: the control must not paint the UA default widget.
      expect(box.appearance).not.toBe("auto");
      expect(box.paddingTop).toBe(box.paddingBottom);
      const contentHeight =
        box.height - box.borderTop - box.borderBottom - box.paddingTop - box.paddingBottom;
      expect(Math.abs(box.lineHeight - contentHeight)).toBeLessThanOrEqual(2);
      expect(box.chevronTranslate).not.toBe("none");
      await dialog.getByRole("button", { name: "Close" }).click();
    }
  }
});

test("PUBF P8: spending list scrollbar is thin with transparent track", async ({ page }) => {
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    const dialog = await openSpendingExplorer(page);
    const list = dialog.locator("[data-funds-evidence-scroll]");
    await expect(list).toBeVisible();
    const style = await list.evaluate((el) => {
      const computed = getComputedStyle(el);
      return {
        width: computed.scrollbarWidth,
        color: computed.scrollbarColor,
        gutter: computed.scrollbarGutter,
      };
    });
    expect(style.width).toBe("thin");
    expect(style.color).not.toBe("auto");
    // Load-bearing: the section default paints a bright #f1f5f9 track.
    expect(style.color).toContain("rgba(0, 0, 0, 0)");
    expect(style.gutter).toContain("stable");
    const thumb = await list.evaluate((el) => {
      const token = getComputedStyle(document.documentElement)
        .getPropertyValue("--ds-border-strong")
        .trim();
      return {
        thumb: getComputedStyle(el, "::-webkit-scrollbar-thumb").backgroundColor,
        track: getComputedStyle(el, "::-webkit-scrollbar-track").backgroundColor,
        radius: getComputedStyle(el, "::-webkit-scrollbar-thumb").borderRadius,
        clip: getComputedStyle(el, "::-webkit-scrollbar-thumb").backgroundClip,
        token,
      };
    });
    // Track transparency is the owner-reported bug (bright white band).
    expect(thumb.track).toBe("rgba(0, 0, 0, 0)");
    expect(thumb.radius).toBe("999px");
    expect(thumb.clip).toBe("padding-box");
    // The brief fixes the thumb to the muted border token at 60%: assert
    // the specified mix exactly (alpha ~0.6 over the token rgb). A full 3:1
    // UI contrast is intentionally not required here: the token itself is
    // too light for 3:1 on either list background, and the list stays fully
    // keyboard/touch operable, so the brief's subtle thumb wins.
    // Pill geometry keeps the thumb inside the container's rounded corner.
    expect(thumb.radius).toBe("999px");
    expect(thumb.clip).toBe("padding-box");
    const [tr, tg, tb, ta] = parseRgba(thumb.thumb);
    expect(ta).toBeGreaterThanOrEqual(0.55);
    expect(ta).toBeLessThanOrEqual(0.65);
    const [er, eg, eb] = parseRgb(thumb.token);
    expect(tr).toBeCloseTo(er, -1);
    expect(tg).toBeCloseTo(eg, -1);
    expect(tb).toBeCloseTo(eb, -1);
    const webkit = await page.evaluate(() => {
      for (const sheet of Array.from(document.styleSheets)) {
        let rules: CSSRuleList | null = null;
        try {
          rules = sheet.cssRules;
        } catch {
          continue;
        }
        for (const rule of Array.from(rules ?? [])) {
          if (
            rule instanceof CSSStyleRule &&
            rule.selectorText.includes("transactions-list::-webkit-scrollbar")
          ) {
            if (rule.selectorText.includes("-thumb")) continue;
            if (rule.selectorText.includes("-track")) continue;
            return rule.style.width;
          }
        }
      }
      return null;
    });
    expect(webkit).toBe("8px");
    await dialog.getByRole("button", { name: "Close" }).click();
  }
});

test("PUBF P9: show document clears the category", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const dialog = await openSpendingExplorer(page);
  await dialog.locator("#funds-explorer-category").selectOption("Training");
  await settleDialog(dialog);
  const row = dialog.locator("[data-funds-transaction]").first();
  const receipt = await row.getAttribute("data-funds-transaction");
  expect(receipt).toBeTruthy();
  await row.getByRole("link", { name: /View document/u }).click();
  await expect(dialog).toBeHidden();

  const documents = page.locator("#documents");
  await expect(documents).toBeVisible();
  await expect(page.locator(".public-documents-context")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Clear selection (1 document)", exact: true }),
  ).toBeVisible();
  await expect(page.locator("#public-documents-scope")).toHaveValue("all");
  await expect(page.locator("#public-documents-search")).toHaveValue("");

  const target = page.locator(`#receipts-${encodeURIComponent(receipt ?? "")}`);
  await expect(target).toBeVisible();
  await expect.poll(() => target.evaluate((el) => el.className)).toContain("public-document-flash");
  // Highlight geometry: a 4px ring outside the row (offsets on the 4/8 scale).
  const ring = await target.evaluate((el) => {
    const style = getComputedStyle(el);
    return { width: style.outlineWidth, offset: style.outlineOffset, offsetY: style.verticalAlign };
  });
  expect(ring.width).toBe("4px");
  expect(ring.offset).toBe("4px");
  void ring.offsetY;
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.id ?? ""))
    .toBe(`receipts-${encodeURIComponent(receipt ?? "")}`);
  expect(new URL(page.url()).hash).not.toMatch(/receipts-/u);
  await expect(target).toHaveAttribute("data-selected", "true");
  await page.getByRole("button", { name: "Clear selection (1 document)", exact: true }).click();
  await expect(target).not.toHaveAttribute("data-selected", "true");
});

test("PUBF P9: showing the same document twice flashes again", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const showFirstTrainingRow = async () => {
    const dialog = await openSpendingExplorer(page);
    await dialog.locator("#funds-explorer-category").selectOption("Training");
    await settleDialog(dialog);
    const row = dialog.locator("[data-funds-transaction]").first();
    const receipt = await row.getAttribute("data-funds-transaction");
    await row.getByRole("link", { name: /View document/u }).click();
    await expect(dialog).toBeHidden();
    return receipt;
  };
  const first = await showFirstTrainingRow();
  const target = page.locator(`#receipts-${encodeURIComponent(first ?? "")}`);
  await expect.poll(() => target.evaluate((el) => el.className)).toContain("public-document-flash");
  // Let the transient highlight expire, then repeat: the same-hash path
  // must re-run the sync (flash again, filters cleared, scope URL kept).
  await expect
    .poll(() => target.evaluate((el) => el.className), { timeout: 8000 })
    .not.toContain("public-document-flash");
  const second = await showFirstTrainingRow();
  expect(second).toBe(first);
  await expect.poll(() => target.evaluate((el) => el.className)).toContain("public-document-flash");
  await expect(page.locator("#public-documents-scope")).toHaveValue("all");
  expect(new URL(page.url()).hash).not.toMatch(/receipts-/u);
});

test("PUBF P9: the document viewer owns link sharing", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/?term=${TERM}#documents`);
  const documents = page.locator("#documents");
  await expect(documents).toBeVisible();
  const first = documents.locator("[data-public-document='true']").first();
  const title = await first.getAttribute("data-doc-title");
  expect(title).toBeTruthy();
  // Sharing must not depend on a selection state: it opens from the row the
  // visitor is already reading, and creates no selection of its own.
  await first.getByRole("button", { name: /View document/u }).click();
  const viewer = page.getByRole("dialog", { name: /metadata/iu });
  await expect(viewer).toBeVisible();
  const share = viewer.getByRole("button", { name: /Copy link/iu });
  await expect(share).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (value: string) => {
          document.body.dataset.copiedDocument = value;
        },
      },
    });
  });
  await share.click();
  await expect(page.getByRole("status").filter({ hasText: "Document link copied." })).toBeVisible();
  await expect(page.locator("body")).toHaveAttribute("data-copied-document", /#[a-z]+-[^#]+$/u);
  await expect(page.locator("[data-selected='true']")).toHaveCount(0);
  await expect(page.locator(".public-documents-context")).toHaveCount(0);
  // The row itself keeps its single action cell: no button count drift.
  await expect(first.getByRole("button")).toHaveCount(1);
});

test("PUBF P10: attendance numbers meet contrast in both themes", async ({ page }) => {
  for (const theme of ["light", "dark"] as const) {
    await page.addInitScript((value) => localStorage.setItem("fte-ssc-theme", value), theme);
    await page.goto("/#officers");
    const card = page.locator("#officersRail .officer-card[data-index='0']");
    await card.scrollIntoViewIfNeeded();
    await card.locator(".officer-name-link").click();
    const dialog = page.locator("#profileDialog");
    await expect(dialog).toBeVisible();
    await dialog.locator("#dialogMetricToggle").click();
    const numbers = dialog.locator("#dialogBreakdown .attendance-legend > span");
    await expect(numbers.first()).toBeVisible();
    const ratios = await numbers.evaluateAll((els) =>
      els.map((el) => {
        const chip = el.closest(".attendance-disclosure");
        const surface = chip ? getComputedStyle(chip) : undefined;
        return {
          ink: getComputedStyle(el).color,
          backgrounds: surface?.backgroundImage.match(/rgba?\([^)]+\)/g) ?? [
            surface?.backgroundColor ?? "rgb(255,255,255)",
          ],
        };
      }),
    );
    expect(ratios.length).toBeGreaterThan(0);
    for (const { ink, backgrounds } of ratios) {
      for (const background of backgrounds)
        expect(contrast(ink, background)).toBeGreaterThanOrEqual(4.5);
    }
    // The ink must be opaque text colour, not a translucent background token.
    for (const { ink } of ratios) {
      expect(parseRgba(ink)[3]).toBe(1);
    }
    // Guard case: the helper above must reject the translucent token that a
    // token-swap regression would introduce (rgb(91 147 245 / 14%)).
    expect(parseRgba("rgb(91 147 245 / 14%)")[3]).toBeLessThan(1);
    expect(contrast("rgb(91 147 245 / 14%)", "rgb(34, 57, 90)")).toBeLessThan(4.5);
    await page.keyboard.press("Escape");
    await expect(dialog).not.toHaveAttribute("open", "");
  }
});

test("PUBF P12: event page shows full breadcrumb", async ({ page }) => {
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await page.goto(`/events/future-teachers-learning-day?term=${TERM}`);
    const crumb = page.getByRole("navigation", { name: "Breadcrumb" });
    await expect(crumb).toBeVisible();
    const links = crumb.getByRole("link");
    await expect(links).toHaveCount(2);
    await expect(links.nth(0)).toHaveText(/Home/u);
    await expect(links.nth(0)).toHaveAttribute("href", `/?term=${TERM}`);
    await expect(links.nth(1)).toHaveText(/Events/u);
    await expect(links.nth(1)).toHaveAttribute("href", new RegExp(`/events\\?term=${TERM}`));
    const current = crumb.locator('[aria-current="page"]');
    // Shared component rule: below 620px the story breadcrumb hides the
    // current-page crumb (and its separator) to stop mid-word truncation;
    // the crumb stays in the DOM with aria-current and the full title.
    const viewportWidth = page.viewportSize()?.width ?? 1440;
    if (viewportWidth <= 620) {
      await expect(current).toBeAttached();
      await expect(current).toHaveText(/Future Teachers/u);
      await expect(current).toHaveAttribute("title", /Future Teachers/u);
    } else {
      await expect(current).toBeVisible();
      await expect(current).toHaveText(/Future Teachers/u);
      await expect(current).toHaveAttribute("title", /Future Teachers/u);
    }
    await expect(page.locator(".event-back")).toHaveCount(0);
    // Crumbs must read on the page background in both themes (4.5:1).
    const colors = await links.first().evaluate((el) => {
      const ink = getComputedStyle(el).color;
      let node: Element | null = el;
      let background = "rgba(0, 0, 0, 0)";
      while (node && background === "rgba(0, 0, 0, 0)") {
        background = getComputedStyle(node).backgroundColor;
        node = node.parentElement;
      }
      return { ink, background };
    });
    expect(contrast(colors.ink, colors.background)).toBeGreaterThanOrEqual(4.5);
  }
});

test("PUBF P14: project story background spans flush with no seam", async ({ page }) => {
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    for (const width of [1440, 1280, 1024, 834, 390, 320]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(`/projects/project-basa?term=${TERM}`);
      const story = page.locator("#main-content [data-project-story-page]");
      await expect(story).toBeVisible();
      const probe = await story.evaluate((el) => {
        const style = getComputedStyle(el);
        return {
          backgroundColor: style.backgroundColor,
          borderLeft: style.borderLeftWidth,
          borderRight: style.borderRightWidth,
          shadow: style.boxShadow,
          clipPath: style.clipPath,
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        };
      });
      expect(probe.borderLeft).toBe("0px");
      expect(probe.borderRight).toBe("0px");
      // Q11 / P14: story container stays transparent with no 100vmax bleed
      // box-shadow so the portal backdrop runs continuously without seams.
      expect(probe.backgroundColor).toBe("rgba(0, 0, 0, 0)");
      expect(probe.shadow).toBe("none");
      expect(probe.clipPath).toBe("none");
      expect(probe.overflow).toBe(0);
    }
  }
});

// Scope note: axe runs on the components this lane owns (the story
// breadcrumb and fact rows on the project page, the breadcrumb on the event
// article). A whole-page scan is not a lane-level gate: other lanes' surfaces
// (records, terms, officers copy) still carry their own violations, so a
// page-wide expect([]) would report other lanes' work as this lane's.
async function settleReveals(page: Page): Promise<void> {
  // axe blends a partially transparent element into its reported colours, so a
  // mid-fade surface reads as a contrast failure. Wait for the story/event
  // reveal transitions to finish (same approach as tests/e2e/events.spec.ts).
  await page
    .waitForFunction(
      () => document.querySelectorAll("[data-reveal]:not([data-revealed])").length === 0,
    )
    .catch(() => undefined);
  await page.waitForTimeout(600);
}

test("PUBF axe: changed surfaces pass WCAG 2A/2AA", async ({ page }) => {
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/projects/project-basa?term=${TERM}`);
    await settleReveals(page);
    const storyAudit = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa"])
      .include(
        ".public-project-story-breadcrumb, .public-project-story[data-project-story-page] .public-project-fact-row",
      )
      .analyze();
    expect(storyAudit.violations).toEqual([]);
    await page.goto(`/events/future-teachers-learning-day?term=${TERM}`);
    await settleReveals(page);
    const eventAudit = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa"])
      .include(".event-article .public-project-story-breadcrumb")
      .analyze();
    expect(eventAudit.violations).toEqual([]);
  }
});
