import { expect, test } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";

const widths = [1440, 834, 390, 320];
const themes = ["light", "dark"] as const;
const artifacts = "tmp/admin-loop/shots-PUBPROD";

const previousTerm = "ay-2025-2026-second-semester";

for (const width of [320, 390, 834, 1440]) {
  test.describe(`Student entry points at ${width}px`, () => {
    const touch = width !== 1440;
    test.use({
      viewport: { width, height: width === 320 ? 610 : 900 },
      hasTouch: touch,
      isMobile: touch,
      reducedMotion: "reduce",
    });

    test("Quick links accept a pointer on current and archived event boards", async ({ page }) => {
      test.setTimeout(120_000);
      for (const suffix of ["", `?term=${previousTerm}`]) {
        const links = [
          [/^(Pay fees|Fee collections)$/, "/pay"],
          [/^Payment status$/, "/pay/status"],
          [/^Attendance$/, `/attendance${suffix}`],
        ] as const;
        for (const [name, destination] of links) {
          await page.goto(`/${suffix}`);
          await page.locator('[data-public-shell-ready="true"]').waitFor();
          const group = page.getByRole("navigation", { name: "Quick links", exact: true });
          const link = group.getByRole("link", { name });
          await expect(link).toHaveAttribute("href", destination);
          if (touch) await link.tap({ timeout: 5_000 });
          else await link.click({ timeout: 5_000 });
          await expect(page).toHaveURL(destination);
        }
      }
    });
  });
}

test.describe("Help without scripts", () => {
  test.use({ javaScriptEnabled: false, viewport: { width: 320, height: 610 } });
  test("Attendance can return to the selected semester without JavaScript", async ({ page }) => {
    for (const suffix of ["", `?term=${previousTerm}`]) {
      await page.goto(`/attendance${suffix}`, { waitUntil: "load" });
      const home = page
        .getByRole("navigation", { name: "Breadcrumb", exact: true })
        .getByRole("link", { name: "Home", exact: true });
      await expect(home).toBeVisible();
      await expect(home).toHaveAttribute("href", `/${suffix}`);
      await home.click();
      await expect(page).toHaveURL(`/${suffix}`);
    }
  });
  test("Feedback offers a direct route to the same semester's council", async ({ page }) => {
    for (const suffix of ["", `?term=${previousTerm}`]) {
      await page.goto(`/feedback${suffix}`, { waitUntil: "load" });
      const main = page.locator("main");
      await expect(main.getByText(/form needs JavaScript/)).toBeVisible();
      await expect(main.locator(".public-loader-reserve")).toBeHidden();
      await expect(main.getByRole("button", { name: /Share feedback/ })).toHaveCount(0);
      const contact = main.getByRole("link", { name: "Contact", exact: true });
      await expect(contact).toHaveAttribute("href", `/contact${suffix}`);
      await contact.click();
      await expect(page).toHaveURL(`/contact${suffix}`);
      await expect(page.getByRole("link", { name: /View the council/ })).toHaveAttribute(
        "href",
        `/${suffix}#officers`,
      );
      const brand = page.locator(".public-site-header .public-brand").first();
      expect((await brand.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(44);
      await expect(page.locator(".feedback-fab")).toBeHidden();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        320,
      );
    }
  });
});

test("footer statement and legacy quote keep all glyphs visible with short and long copy", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const theme of themes) {
    await page.addInitScript((t) => localStorage.setItem("fte-ssc-theme", t), theme);
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/");
      await page.locator('[data-public-shell-ready="true"]').waitFor();
      const footer = page.locator(".public-footer");
      await footer.scrollIntoViewIfNeeded();
      // Preserve the served branch's nodes and inline styles, then exercise the
      // legacy single-line shape and both statement pairs without changing data.
      for (const branch of ["statement", "legacy"])
        for (const length of ["served", "short", "long"]) {
          await page.locator(".public-footer-statement").evaluate(
            (p, { branch, length }) => {
              const original = p.getAttribute("data-test-original") ?? p.innerHTML;
              p.setAttribute("data-test-original", original);
              p.innerHTML = original;
              const lines = Array.from(p.querySelectorAll(".reveal-line"));
              if (branch === "legacy") {
                lines.slice(1).forEach((line) => line.remove());
                lines[0].querySelector("em")?.remove();
              }
              if (length !== "served") {
                for (const line of p.querySelectorAll(".reveal-line")) {
                  const span = line.firstElementChild!;
                  const accent = span.querySelector("em");
                  const text =
                    length === "short"
                      ? "Trust."
                      : "Community accountability and transparent public reporting "
                          .repeat(5)
                          .slice(0, 280);
                  span.replaceChildren(document.createTextNode(text));
                  if (accent) {
                    accent.textContent = text;
                    span.append(accent);
                  }
                }
              }
            },
            { branch, length },
          );
          const metrics = await page.locator(".public-footer-statement").evaluate((p) => {
            const failures: string[] = [];
            for (const el of [p, ...p.querySelectorAll(".reveal-line")]) {
              if (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1)
                failures.push(
                  `${el.className}: ${el.scrollHeight}/${el.clientHeight}, ${el.scrollWidth}/${el.clientWidth}`,
                );
            }
            const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
            while (walker.nextNode()) {
              const node = walker.currentNode;
              if (!node.textContent?.trim()) continue;
              const range = document.createRange();
              range.selectNodeContents(node);
              for (const r of range.getClientRects()) {
                if (r.left < 0 || r.right > innerWidth) failures.push("glyph outside viewport");
                for (
                  let el = node.parentElement;
                  el && el !== p.parentElement;
                  el = el.parentElement
                ) {
                  const style = getComputedStyle(el),
                    box = el.getBoundingClientRect();
                  const margin =
                    style.overflow === "clip" ? parseFloat(style.overflowClipMargin) || 0 : 0;
                  if (
                    ["hidden", "clip"].includes(style.overflow) &&
                    (r.top < box.top - margin - 1 || r.bottom > box.bottom + margin + 1)
                  )
                    failures.push(`clipped glyph: ${el.className}`);
                }
              }
            }
            return failures;
          });
          expect(metrics, `${branch}/${length} ${width} ${theme}`).toEqual([]);
        }
    }
  }
});

test("officer rail clips paint to its section without clipping attendance or the Suggest chip", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.locator('[data-public-shell-ready="true"]').waitFor();
  await page.locator("#officers").scrollIntoViewIfNeeded();
  await expect(page.locator(".officer-card.is-active .attendance-row")).toBeVisible();
  const metrics = await page.evaluate(() => {
    const section = document.querySelector("#officers")!.getBoundingClientRect();
    const rail = document.querySelector("#officersRail")!;
    const box = rail.getBoundingClientRect();
    const card = rail.querySelector(".is-active")!.getBoundingClientRect();
    const attendance = rail.querySelector(".is-active .attendance-row")!.getBoundingClientRect();
    const chip = document.querySelector(".public-feedback-trigger")!.getBoundingClientRect();
    return {
      clip: getComputedStyle(document.querySelector("#officers")!).overflowX,
      railContained: box.left >= section.left && box.right <= section.right,
      attendanceContained:
        attendance.left >= card.left &&
        attendance.right <= card.right &&
        attendance.top >= card.top &&
        attendance.bottom <= card.bottom,
      chipContained:
        chip.left >= 0 && chip.right <= innerWidth && chip.top >= 0 && chip.bottom <= innerHeight,
    };
  });
  expect(metrics.railContained).toBe(true);
  expect(metrics.clip).toBe("clip");
  expect(metrics.attendanceContained).toBe(true);
  expect(metrics.chipContained).toBe(true);
  await expect(page.locator(".officer-card.is-active .attendance-row")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Suggestions & feedback", exact: true }),
  ).toBeVisible();
});

test("P-013 text measures at least 4.5 to 1 in both themes", async ({ page }, info) => {
  test.setTimeout(180_000);
  const measurements: unknown[] = [];
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const theme of themes) {
    await page.addInitScript((t) => localStorage.setItem("fte-ssc-theme", t), theme);
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      for (const [route, selector] of [
        [
          "/projects",
          'article[data-status="completed"] .all-projects-status, article[data-status="completed"] h2, article[data-status="completed"] p, article[data-status="completed"] .all-projects-link',
        ],
        ["/board-team", ".public-documents-column-headings > span"],
        ["/events", ".event-crumb a, .event-crumb > span:last-child"],
      ]) {
        await page.goto(route);
        await expect(page.locator('[data-public-shell-ready="true"]')).toBeVisible();
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        await page.evaluate(() => document.fonts.ready);
        await page.locator(selector).first().waitFor({ state: "attached" });
        await page
          .locator(selector)
          .first()
          .evaluate(async (element) => {
            const animations = new Set<Animation>();
            for (let node: Element | null = element; node; node = node.parentElement) {
              for (const animation of node.getAnimations()) {
                if (Number.isFinite(animation.effect?.getComputedTiming().endTime)) {
                  animations.add(animation);
                }
              }
            }
            await Promise.all(
              [...animations].map((animation) => animation.finished.catch(() => undefined)),
            );
          });
        const ratios = await page.locator(selector).evaluateAll((elements) =>
          elements.map((el) => {
            const rgba = (value: string) => {
              const v = value.match(/[\d.]+/g)!.map(Number);
              return [v[0], v[1], v[2], v[3] ?? 1];
            };
            const blend = (top: number[], bottom: number[]) =>
              top
                .slice(0, 3)
                .map((n, i) => n * top[3] + bottom[i] * (1 - top[3]))
                .concat(1);
            const chain: Element[] = [];
            for (let n: Element | null = el; n; n = n.parentElement) chain.push(n);
            let bg = [255, 255, 255, 1];
            for (const n of chain.reverse())
              bg = blend(rgba(getComputedStyle(n).backgroundColor), bg);
            const fg = blend(rgba(getComputedStyle(el).color), bg);
            const luminance = (rgb: number[]) =>
              rgb
                .slice(0, 3)
                .map((n) => {
                  const c = n / 255;
                  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
                })
                .reduce((sum, n, i) => sum + n * [0.2126, 0.7152, 0.0722][i], 0);
            const a = luminance(fg),
              b = luminance(bg);
            return {
              text: el.textContent?.trim(),
              color: getComputedStyle(el).color,
              background: bg,
              ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05),
              display: getComputedStyle(el.parentElement!).display,
            };
          }),
        );
        measurements.push({ theme, width, route, ratios });
        for (const value of ratios)
          expect(value.ratio, `${theme} ${width} ${route}: ${value.text}`).toBeGreaterThanOrEqual(
            4.5,
          );
      }
    }
  }
  mkdirSync(artifacts, { recursive: true });
  writeFileSync(
    `${artifacts}/contrast-${info.project.name}.json`,
    JSON.stringify(measurements, null, 2),
  );
});

for (const failure of ["disabled", "bundles-failed"])
  test(`home sections fail open when JavaScript is ${failure}`, async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: failure !== "disabled" });
    try {
      const page = await context.newPage();
      if (failure === "bundles-failed")
        await page.route("**/_next/**/*.js*", (route) => route.abort());
      await page.goto("/");
      const opacities = await page
        .locator(".public-sections > section, .public-sections > section > header, .public-footer")
        .evaluateAll((elements) =>
          elements.map((el) => ({ id: el.id, opacity: getComputedStyle(el).opacity })),
        );
      expect(opacities.length).toBeGreaterThan(3);
      for (const entry of opacities) expect(entry.opacity, entry.id).toBe("1");
      expect(await page.locator("[data-reveal]").count()).toBe(0);
    } finally {
      await context.close();
    }
  });

test("priority project image requests use the Next optimizer", async ({ page }) => {
  const optimized = page.waitForRequest(
    (request) =>
      request.url().includes("/_next/image?") &&
      new URL(request.url()).searchParams.get("url") === "/images/projects/project-basa-cover.jpg",
  );
  await page.goto("/projects");
  await optimized;
  const image = page.locator('[data-featured="true"] [data-project-image]');
  await expect(image).toHaveAttribute("fetchpriority", "high");
  expect(await image.getAttribute("src")).toContain("/_next/image?");
});

test("project evidence does not promise a file for a withheld reference", async ({ page }) => {
  await page.goto("/projects/project-basa?term=ay-2026-2027-first-semester");
  await page.locator('[data-public-shell-ready="true"]').waitFor();
  const disclosure = page.locator(".public-project-verification-disclosure");
  await disclosure.getByText("Verification details", { exact: true }).click();
  await expect(disclosure).toContainText("6 photo references · 3 document references.");
  await expect(disclosure).toContainText(
    "Under Evidence, choose View document for details and any available file links.",
  );

  await page
    .getByRole("button", { name: "View document for Completion report PR-CUR-001", exact: true })
    .click();
  const viewer = page.getByRole("dialog", { name: "Completion report PR-CUR-001" });
  await expect(viewer).toContainText("Supporting document unavailable pending verification.");
  await expect(viewer.locator("iframe")).toHaveCount(0);
  await expect(viewer.getByRole("link", { name: /Download file|Open original file/ })).toHaveCount(
    0,
  );
});

// Keep these interaction regressions in the required public browser CI suite.
for (const width of [1440, 390]) {
  test.describe(`document filtered status at ${width}`, () => {
    test.use({
      viewport: { width, height: width === 390 ? 844 : 900 },
      isMobile: width === 390,
      hasTouch: width === 390,
      contextOptions: { reducedMotion: "reduce" },
    });

    test("filtered status counts only linked documents currently shown", async ({ page }) => {
      await page.goto("/#funds");
      await page.locator('[data-public-shell-ready="true"]').waitFor();
      const rows = page.locator("#documents [data-public-document]");
      const status = page.locator("#documents .public-documents-results-count");
      const query = page.getByRole("searchbox", { name: "Search documents" });
      const total = await rows.count();
      await page.locator('[data-funds-category="Student support"]').click();
      const linked = rows.filter({ has: page.locator(".linked-mark") });
      await expect(linked.first()).toBeAttached();
      const linkedTotal = await linked.count();
      expect(linkedTotal).toBeGreaterThan(1);
      const linkedId = await linked.first().getAttribute("data-document-id");
      const unlinkedId = await rows
        .filter({ hasNot: page.locator(".linked-mark") })
        .first()
        .getAttribute("data-document-id");
      const clear = page.getByRole("button", {
        name: `Clear selection (${linkedTotal} documents)`,
      });
      await query.fill("no-such-evidence-xyz");
      await expect(rows).toHaveCount(0);
      await expect(status).toHaveText(
        `0 of ${total} documents. No matching documents. Try another search or filter.`,
      );
      await expect(clear).toBeVisible();
      await query.fill(linkedId!);
      await expect(rows).toHaveCount(1);
      await expect(status).toHaveText(`1 of ${total} documents · Showing 1 linked document first`);
      await query.fill(unlinkedId!);
      await expect(rows).toHaveCount(1);
      await expect(status).toHaveText(`1 of ${total} documents`);
      await query.clear();
      await expect(status).toHaveText(
        `${total} of ${total} documents · Showing ${linkedTotal} linked documents first`,
      );
      await page.getByLabel("Filter documents", { exact: true }).selectOption("minutes");
      await expect(linked).toHaveCount(0);
      const scopedTotal = await rows.count();
      expect(scopedTotal).toBeGreaterThan(0);
      await expect(status).toHaveText(`${scopedTotal} of ${scopedTotal} documents`);
      await expect(clear).toBeVisible();
      await page.getByLabel("Filter documents", { exact: true }).selectOption("all");
      await expect(status).toHaveText(
        `${total} of ${total} documents · Showing ${linkedTotal} linked documents first`,
      );
    });

    test("filtered status counts direct document selection only when shown", async ({ page }) => {
      await page.goto("/#receipts-OR-2026-029");
      await page.locator('[data-public-shell-ready="true"]').waitFor();
      const rows = page.locator("#documents [data-public-document]");
      const status = page.locator("#documents .public-documents-results-count");
      const query = page.getByRole("searchbox", { name: "Search documents" });
      await expect(page.locator("#receipts-OR-2026-029")).toHaveAttribute("data-selected", "true");
      const total = await rows.count();
      await expect(status).toHaveText(
        `${total} of ${total} documents · Showing 1 linked document first`,
      );
      await query.fill("no-such-evidence-xyz");
      await expect(rows).toHaveCount(0);
      await expect(status).toHaveText(
        `0 of ${total} documents. No matching documents. Try another search or filter.`,
      );
      await expect(
        page.getByRole("button", { name: "Clear selection (1 document)" }),
      ).toBeVisible();
      await query.fill("OR-2026-029");
      await expect(rows).toHaveCount(1);
      await expect(status).toHaveText(`1 of ${total} documents · Showing 1 linked document first`);
      await query.clear();
      await expect(status).toHaveText(
        `${total} of ${total} documents · Showing 1 linked document first`,
      );
    });
  });
}
