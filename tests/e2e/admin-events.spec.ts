import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test, type Page, type Locator } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { adminLogin } from "./helpers/admin-login.mjs";
import {
  PUBLIC_CROSSFADE_DURATION_MS,
  PUBLIC_MORPH_DURATION_MS,
  PUBLIC_MORPH_OPEN_EASE,
  PUBLIC_MORPH_CLOSE_EASE,
  dialogOriginTransform,
} from "../../src/components/public/morph-dialog";

type MorphSample = {
  phase: string | undefined;
  duration: number | undefined;
  easing: string | undefined;
  frames: Keyframe[];
};
type MotionWindow = typeof window & { __evtMorph: MorphSample[] };

async function dialogChrome(dialog: Locator) {
  return dialog.evaluate((node) => {
    const header = node.querySelector<HTMLElement>(".responsive-dialog-header")!;
    const close = node.querySelector<HTMLElement>(".responsive-dialog-close")!;
    const heading = header.querySelector<HTMLElement>(".responsive-dialog-heading")!;
    const box = close.getBoundingClientRect();
    const glyph = getComputedStyle(close, "::before");
    const properties = [
      "padding",
      "backgroundColor",
      "border",
      "borderRadius",
      "fontSize",
      "color",
    ] as const;
    const styles = (element: HTMLElement) => {
      const css = getComputedStyle(element);
      return Object.fromEntries(properties.map((property) => [property, css[property]]));
    };
    return {
      header: styles(header),
      close: { ...styles(close), width: box.width, height: box.height },
      glyph: {
        content: glyph.content,
        width: glyph.width,
        height: glyph.height,
        background: glyph.backgroundColor,
      },
      centred:
        Math.abs(parseFloat(glyph.left) - close.clientWidth / 2) < 1 &&
        Math.abs(parseFloat(glyph.top) - close.clientHeight / 2) < 1,
      sideBySide: heading.getBoundingClientRect().right <= box.left,
    };
  });
}

test.describe.configure({ mode: "serial" });
test.setTimeout(240_000);
test.beforeEach(async ({ page }) => {
  page.setDefaultTimeout(15_000);
});
const term = "ay-2026-2027-first-semester";
const shots = "tmp/admin-loop/shots-EVT";
// Synthetic public 1x1 PNG, no student data and within the public-media budget.
const uploadImage = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNQSGgAAAGkAQG5hcRHAAAAAElFTkSuQmCC",
  "base64",
);
async function cleanLayout(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true,
  );
}

async function expectSectionHeadingClear(page: Page, section: string) {
  const heading = page.locator(`#evt-section-${section}-title`);
  await expect
    .poll(
      async () =>
        heading.evaluate((node) => {
          const box = node.getBoundingClientRect();
          return [box.y + 2, box.bottom - 2].map((y) => {
            const visible = document.elementFromPoint(box.x + 4, y);
            if (visible === node || (visible !== null && node.contains(visible))) return "clear";
            const section = node.parentElement!;
            return JSON.stringify({
              hit: visible
                ? `${visible.tagName}#${visible.id}.${visible.getAttribute("class")}`
                : null,
              heading: [box.x, box.y, box.bottom],
              margin: getComputedStyle(section).scrollMarginTop,
              topbarBottom: document.querySelector(".admin-topbar")?.getBoundingClientRect().bottom,
              active: document.activeElement?.id,
              hash: location.hash,
              scroll: [window.scrollX, window.scrollY],
              viewport: [innerWidth, innerHeight],
            });
          });
        }),
      { message: `${section} heading clears sticky editor controls` },
    )
    .toEqual(["clear", "clear"]);
}

async function matrix(page: Page, state: string, target?: Locator) {
  const chrome: Record<string, Awaited<ReturnType<typeof dialogChrome>>> = {};
  mkdirSync(shots, { recursive: true });
  for (const theme of ["light", "dark"])
    for (const width of [1440, 834, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate((theme) => {
        document.documentElement.dataset.theme = theme;
        localStorage.setItem("fte-ssc-theme", theme);
      }, theme);
      await cleanLayout(page);
      if (state === "lightbox" || state === "document-viewer") {
        const dialog = page.locator("dialog[open]");
        await expect(dialog).toHaveAttribute("data-morph-phase", "open");
        // Theme changes can start finite CSS transitions on the shared X.
        // Compare the settled chrome, as the screenshots do, rather than an
        // intermediate color from the preceding theme.
        await dialog.evaluate(async (node) => {
          await Promise.all(
            node
              .getAnimations({ subtree: true })
              .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
              .map((animation) => animation.finished.catch(() => undefined)),
          );
        });
        chrome[`${width}-${theme}`] = await dialogChrome(dialog);
        expect(chrome[`${width}-${theme}`].centred).toBe(true);
        expect(chrome[`${width}-${theme}`].sideBySide).toBe(true);
      }
      if (state === "gallery")
        expect(
          await page
            .locator(".event-gallery-grid")
            .evaluate((node) => getComputedStyle(node).gridTemplateColumns.split(" ").length),
        ).toBe(width >= 1200 ? 3 : width >= 600 ? 2 : 1);
      if (target) {
        await target.scrollIntoViewIfNeeded();
        await expect(target).toBeVisible();
      }
      if (target && (state === "gallery" || state.startsWith("editor-"))) {
        // Crop a full-page capture taken at the top: fixed shell controls
        // otherwise obscure element screenshots while the gallery is scrolled.
        await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
        const box = await target.boundingBox();
        expect(box).not.toBeNull();
        await target.evaluate((target) => {
          for (const node of document.querySelectorAll<HTMLElement>("body *")) {
            if (
              !node.contains(target) &&
              ["fixed", "sticky"].includes(getComputedStyle(node).position)
            )
              node.dataset.evtCaptureOverlay = "";
          }
        });
        try {
          await page.screenshot({
            caret: "initial",
            path: `${shots}/${state}-${width}-${theme}.png`,
            fullPage: true,
            clip: {
              x: Math.floor(box!.x),
              y: Math.floor(box!.y),
              width: Math.ceil(box!.x + box!.width) - Math.floor(box!.x),
              height: Math.ceil(box!.y + box!.height) - Math.floor(box!.y),
            },
            scale: "css",
            animations: "disabled",
            style: "[data-evt-capture-overlay], nextjs-portal { visibility: hidden !important; }",
          });
        } finally {
          await page.evaluate(() => {
            for (const node of document.querySelectorAll<HTMLElement>("[data-evt-capture-overlay]"))
              delete node.dataset.evtCaptureOverlay;
          });
        }
        continue;
      }
      await (target ?? page).screenshot({
        caret: "initial",
        path: `${shots}/${state}-${width}-${theme}.png`,
        animations: "disabled",
      });
    }
  return chrome;
}
async function fillBasics(page: Page, title: string, slug: string) {
  await page.getByRole("textbox", { name: "Title", exact: true }).fill(title);
  await page.getByRole("textbox", { name: "Web address", exact: true }).fill(slug);
  await page.locator("#evt-date").fill("2026-10-04");
  await page.getByRole("textbox", { name: "Location", exact: true }).fill("FTE Learning Commons");
  await page
    .getByRole("textbox", { name: "Summary", exact: true })
    .fill("A council event created by the owned Events regression test.");
  await page
    .getByRole("combobox", { name: "Term", exact: true })
    .selectOption("TERM-2026-2027-FIRST");
}
async function addImage(page: Page, index: number, alt = true) {
  await page.getByRole("button", { name: "Add image", exact: true }).click();
  const uploaded = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/admin/media?section=events") &&
      response.request().method() === "POST",
  );
  await page.getByLabel(`Image ${index}`, { exact: true }).setInputFiles({
    name: `synthetic-public-event-${index}.png`,
    mimeType: "image/png",
    buffer: uploadImage,
  });
  expect((await uploaded).status()).toBe(201);
  await expect(page.locator("[data-event-image]").nth(index - 1)).toContainText(
    "Image uploaded. Save this form to attach it.",
  );
  if (alt)
    await page
      .getByRole("textbox", { name: `Image ${index} alt text`, exact: true })
      .fill(`Students at activity ${index}`);
  await page
    .getByRole("textbox", { name: `Image ${index} caption`, exact: true })
    .fill(`Council activity ${index}`);
}
async function moveEventToTrash(page: Page) {
  const title = await page.getByRole("textbox", { name: "Title", exact: true }).inputValue();
  const topRow = page.locator(".project-editor-toprow");
  const deleteControl = topRow.getByRole("button", {
    name: "Delete",
    exact: true,
  });
  await expect(deleteControl).toBeVisible();
  await deleteControl.click();
  const dialog = page.getByRole("dialog", {
    name: /^Move “.+” to Trash\?$/,
    exact: true,
  });
  await expect(dialog).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await dialog.getByRole("textbox", { name: /^Type .* to confirm$/ }).fill(title);
  await dialog
    .getByRole("textbox", { name: /^Reason/ })
    .fill("Finished owned Events regression fixture");
  await dialog.getByRole("button", { name: "Move to Trash", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/events$/);
}

test("draft creation, required alt, ordered cover, stale version, publish, history and reasoned deletion", async ({
  page,
  context,
}, info) => {
  await page.addInitScript(() => localStorage.setItem("fte-admin-tours-off", "1"));
  page.on("dialog", (dialog) => dialog.accept());
  expect(await adminLogin(page, "http://localhost:3002")).toBe(true);
  await page.goto("/admin/events?keep=evt");
  await expect(page.getByRole("link", { name: "New event", exact: true })).toBeVisible();
  await page.getByRole("button", { name: /^Filter/ }).click();
  await page.getByRole("checkbox", { name: /^Draft/ }).click();
  await expect(page).toHaveURL(/status=draft/);
  await expect(page.getByRole("checkbox", { name: /^Draft/ })).toBeChecked();
  await page.getByRole("checkbox", { name: /^Published/ }).click();
  await expect(page).toHaveURL(/keep=evt/);
  await expect(page).toHaveURL(/status=draft%2Cpublished/);
  await page.keyboard.press("Escape");
  await page.reload();
  await page.getByRole("button", { name: /^Filter/ }).click();
  await expect(page.getByRole("checkbox", { name: /^Draft/ })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: /^Published/ })).toBeChecked();
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "New event", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Title", exact: true })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/status=draft%2Cpublished/);
  await expect(page).toHaveURL(/keep=evt/);
  await page.goForward();
  await expect(page.getByRole("textbox", { name: "Title", exact: true })).toBeVisible();
  if (info.project.name === "chromium") {
    const viewport = page.viewportSize()!;
    await page.setViewportSize({ width: 393, height: 852 });
    const documentRoot = page.locator("html");
    await documentRoot.evaluate((root) => (root.style.zoom = "2"));
    try {
      await expect(page.locator(".project-editor-savebar__status")).toHaveText("Unsaved draft");
      await expect
        .poll(() => documentRoot.evaluate((root) => root.scrollWidth - innerWidth))
        .toBe(0);
    } finally {
      await documentRoot.evaluate((root) => root.style.removeProperty("zoom"));
      await page.setViewportSize(viewport);
    }
  }
  const slug = `zz-evt-${info.project.name}-${Date.now()}`;
  const title = `Events test ${slug}`;
  let editUrl: string | null = null;
  let cleanupFailed = false;
  let cleanupError: unknown;
  const publicPage = await context.newPage();
  try {
    await fillBasics(page, title, slug);
    await page.getByRole("button", { name: "Add story section", exact: true }).click();
    await page
      .getByRole("textbox", { name: "Section 1 heading", exact: true })
      .fill("Learning together");
    await page
      .getByRole("textbox", { name: "Section 1 paragraphs", exact: true })
      .fill("Students share ideas and prepare their teaching activities.");
    await addImage(page, 1, false);
    await page.getByRole("button", { name: "Save draft", exact: true }).click();
    await expect(page.locator("#evt-images-0-alt")).toHaveAttribute("aria-invalid", "true");
    await expect(page).toHaveURL(/\/new/);
    await page
      .getByRole("textbox", { name: "Image 1 alt text", exact: true })
      .fill("Students work together at tables");
    await addImage(page, 2);
    await addImage(page, 3);
    await page.getByRole("button", { name: "Set image 2 as cover", exact: true }).click();
    await page.getByRole("button", { name: "Move image 2 up", exact: true }).click();
    await expect(page.locator('[data-event-image="0"]')).toContainText("Cover");
    await page.getByRole("button", { name: "Save draft", exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/events\/.+\/edit/, { timeout: 30_000 });
    editUrl = page.url();
    await expect(page.locator(".project-editor-savebar")).toContainText("All saved");
    await expect(page.locator(".evt-save-notice")).toHaveText("Event saved in test mode");
    await publicPage.goto(`/events?term=${term}`);
    await expect(publicPage.locator(`[data-event-index][data-term="${term}"]`)).toBeVisible();
    await expect(publicPage.locator('[data-public-shell-ready="true"]')).toBeVisible();
    await expect(publicPage.getByRole("link", { name: title, exact: true })).toHaveCount(0);
    const draftResponse = await publicPage.goto(`/events/${slug}?term=${term}`);
    expect(draftResponse?.status()).toBe(404);
    await expect(
      publicPage.getByRole("heading", { name: "That page is not published.", exact: true }),
    ).toBeVisible();
    const stale = await context.newPage();
    try {
      await stale.goto(editUrl);
      await page.setViewportSize({ width: 393, height: 852 });
      await page
        .getByRole("textbox", { name: "Summary", exact: true })
        .fill("The saved event summary from the first editor.");
      await page.getByRole("button", { name: "Save changes", exact: true }).click();
      await expect(page.locator(".project-editor-savebar")).toContainText("All saved");
      const success = page.locator(".evt-save-notice");
      const location = page.getByRole("textbox", { name: "Location", exact: true });
      await expect(success).toHaveText("Event saved in test mode");
      await expect(page.locator(".admin-kit-toast").filter({ hasText: "Event saved" })).toHaveCount(
        0,
      );
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
      const bannerBox = (await success.boundingBox())!;
      const locationBox = (await location.boundingBox())!;
      expect(bannerBox.y + bannerBox.height).toBeLessThan(locationBox.y);
      await page.setViewportSize({ width: 320, height: 852 });
      const addStory = page.getByRole("button", { name: "Add story section", exact: true });
      await addStory.scrollIntoViewIfNeeded();
      await expect(addStory).toBeInViewport({ ratio: 1 });
      const footer = page.locator(".project-editor-savebar");
      expect(await footer.evaluate((bar) => getComputedStyle(bar).position)).toBe("static");
      const storyBox = (await addStory.boundingBox())!;
      expect(storyBox.y + storyBox.height).toBeLessThan((await footer.boundingBox())!.y);
      await stale
        .getByRole("textbox", { name: "Summary", exact: true })
        .fill("Keep this stale draft on refusal.");
      await stale.getByRole("button", { name: "Save changes", exact: true }).click();
      await expect(stale.getByRole("alert").filter({ hasText: /changed.*Reload/ })).toBeVisible();
      await expect(stale.getByRole("textbox", { name: "Summary", exact: true })).toHaveValue(
        "Keep this stale draft on refusal.",
      );
      await stale.getByRole("button", { name: "Reload", exact: true }).click();
      // #77: the confirmation must remain authoritative during a slow read.
      let release!: () => void;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      let intercepted = false;
      const editPath = new URL(editUrl).pathname;
      await stale.route(
        (url) => url.pathname === editPath,
        async (route) => {
          if (route.request().method() === "POST") {
            intercepted = true;
            await held;
          }
          await route.continue();
        },
      );
      try {
        await stale
          .getByRole("dialog")
          .getByRole("button", { name: "Reload", exact: true })
          .click();
        await expect.poll(() => intercepted).toBe(true);
        await expect(
          stale.getByRole("dialog").getByRole("button", { name: "Keep editing", exact: true }),
        ).toBeDisabled();
        await expect(
          stale.getByRole("dialog").getByRole("button", { name: /Reload/, exact: true }),
        ).toBeDisabled();
      } finally {
        release();
      }
      await expect(stale.getByRole("textbox", { name: "Summary", exact: true })).toHaveValue(
        "The saved event summary from the first editor.",
      );
    } finally {
      await stale.close();
    }
    await page.getByRole("button", { name: "Publish event", exact: true }).click();
    await expect(page.getByRole("button", { name: "Unpublish event", exact: true })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Title", exact: true })).toBeDisabled();
    await publicPage.goto(`/events?term=${term}`);
    await expect(publicPage.getByRole("link", { name: title, exact: true })).toBeVisible();
    await publicPage.goto(`/events/${slug}?term=${term}`);
    await expect(publicPage.locator("[data-event-article] h1")).toHaveText(title);
    await expect(publicPage.locator(".event-article-cover img")).toHaveAttribute(
      "alt",
      "Students at activity 2",
    );
    await expect(publicPage.locator(".event-gallery-thumb")).toHaveCount(3);
    await page.getByRole("button", { name: "History", exact: true }).click();
    await expect(page.getByRole("dialog")).toContainText("Created");
    await expect(page.getByRole("dialog")).toContainText("Published");
    await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
    await moveEventToTrash(page);
    editUrl = null;
    await publicPage.goto(`/events?term=${term}`);
    await expect(publicPage.getByRole("link", { name: title, exact: true })).toHaveCount(0);
    expect((await publicPage.goto(`/events/${slug}?term=${term}`))?.status()).toBe(404);
  } finally {
    try {
      await publicPage.close();
      if (!editUrl && /\/events\/new/.test(page.url())) {
        const ownedId = await page.locator(".evt-editor").getAttribute("data-event-id");
        if (ownedId) editUrl = `/admin/events/${encodeURIComponent(ownedId)}/edit`;
      }
      if (editUrl) {
        // Cleanup needs a fresh server snapshot, not this editor's retained draft
        // or navigation cache after the deliberate stale-editor interaction.
        const cleanup = await context.newPage();
        try {
          await cleanup.goto(editUrl);
          await moveEventToTrash(cleanup);
        } finally {
          await cleanup.close();
        }
      }
    } catch (error) {
      cleanupFailed = true;
      cleanupError = error;
      await info.attach("owned-event-cleanup-failure", {
        body: error instanceof Error ? error.stack || error.message : String(error),
        contentType: "text/plain",
      });
    }
  }
  // A thrown body assertion skips this point and remains the primary failure.
  // Cleanup still fails an otherwise successful test and is attached above.
  if (cleanupFailed) throw cleanupError;
});

test("clean up exact owned drafts from failed navigation reproof", async ({ page }) => {
  expect(await adminLogin(page, "http://localhost:3002")).toBe(true);
  for (const slug of ["zz-evt-chromium-1791068946898", "zz-evt-chromium-1791069186105"]) {
    await page.goto(`/admin/events?q=${slug}`);
    const row = page.getByRole("link", {
      name: `Open Events test ${slug} in the editor`,
      exact: true,
    });
    if (await row.count()) {
      await row.click();
      await moveEventToTrash(page);
    }
    await page.goto(`/admin/events?q=${slug}`);
    await expect(
      page.getByRole("link", {
        name: `Open Events test ${slug} in the editor`,
        exact: true,
      }),
    ).toHaveCount(0);
  }
});

for (const reducedMotion of ["no-preference", "reduce"] as const)
  test(`public gallery shared morph (${reducedMotion}), arrow keys, Escape focus and chrome parity`, async ({
    page,
  }, info) => {
    await page.emulateMedia({ reducedMotion });
    await page.addInitScript(() => {
      (window as MotionWindow).__evtMorph = [];
      const animate = Element.prototype.animate;
      Element.prototype.animate = function (frames, options) {
        if (
          this instanceof HTMLDialogElement &&
          this.classList.contains("event-lightbox") &&
          typeof options === "object" &&
          !options.pseudoElement
        ) {
          (window as MotionWindow).__evtMorph.push({
            phase: this.dataset.morphPhase,
            duration: typeof options.duration === "number" ? options.duration : undefined,
            easing: options.easing,
            frames: frames as Keyframe[],
          });
        }
        return animate.call(this, frames, options);
      };
    });
    await page.goto(`/events/future-teachers-learning-day?term=${term}`);
    const gallery = page.locator(".event-gallery");
    await expect(gallery.locator(".event-gallery-thumb")).toHaveCount(3);
    await expect(gallery.locator(".event-gallery-thumb img").first()).toHaveAttribute(
      "loading",
      "lazy",
    );
    const captures = info.project.name === "chromium" && reducedMotion === "no-preference";
    if (captures) await matrix(page, "gallery", gallery);
    const trigger = gallery.locator(".event-gallery-thumb").nth(1);
    await trigger.scrollIntoViewIfNeeded();
    const origin = await trigger.boundingBox();
    await trigger.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveClass(/responsive-dialog/);
    await expect(dialog).toHaveAttribute("data-morph", "true");
    await expect(dialog).toHaveAttribute("data-morph-phase", "open");
    await expect(
      dialog.locator(".responsive-dialog-header .responsive-dialog-close"),
    ).toHaveAttribute("aria-label", "Close photographs");
    await expect(
      dialog.getByRole("button", { name: "Close photographs", exact: true }),
    ).toBeFocused();
    const motion = await page.evaluate(() => (window as MotionWindow).__evtMorph[0]);
    expect(motion.phase).toBe("opening");
    expect(motion.duration).toBe(
      reducedMotion === "reduce" ? PUBLIC_CROSSFADE_DURATION_MS : PUBLIC_MORPH_DURATION_MS,
    );
    expect(motion.easing).toBe(reducedMotion === "reduce" ? "linear" : PUBLIC_MORPH_OPEN_EASE);
    if (reducedMotion === "reduce") {
      expect(motion.frames.every((frame) => frame.transform === undefined)).toBe(true);
    } else {
      expect(motion.frames[0].transform).toContain("scale(");
      if ((await page.evaluate(() => innerWidth)) > 640) {
        const box = await dialog.boundingBox();
        expect(motion.frames[0].transform).toBe(
          dialogOriginTransform(
            { left: origin!.x, top: origin!.y, width: origin!.width, height: origin!.height },
            { left: box!.x, top: box!.y, width: box!.width, height: box!.height },
          ),
        );
      }
    }
    await expect(dialog.locator('[aria-live="polite"]')).toHaveText("2 of 3");
    await expect(dialog.locator("figure figcaption")).not.toBeEmpty();
    await page.keyboard.press("Shift+Tab");
    await expect(
      dialog.getByRole("button", { name: "Next photograph", exact: true }),
    ).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(
      dialog.getByRole("button", { name: "Close photographs", exact: true }),
    ).toBeFocused();
    await page.keyboard.press("ArrowLeft");
    await expect(dialog.locator('[aria-live="polite"]')).toHaveText("1 of 3");
    await page.keyboard.press("ArrowLeft");
    await expect(dialog.locator('[aria-live="polite"]')).toHaveText("3 of 3");
    await page.keyboard.press("ArrowRight");
    await expect(dialog.locator('[aria-live="polite"]')).toHaveText("1 of 3");
    await page.keyboard.press("ArrowRight");
    await expect(dialog.locator('[aria-live="polite"]')).toHaveText("2 of 3");
    const lightboxChrome = captures ? await matrix(page, "lightbox") : null;
    await cleanLayout(page);
    const audit = await new AxeBuilder({ page })
      .include(".event-lightbox")
      .withTags(["wcag2a", "wcag2aa"])
      .analyze();
    expect(audit.violations).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(dialog).not.toBeVisible();
    await expect(trigger).toBeFocused();
    const closing = await page.evaluate(() => (window as MotionWindow).__evtMorph.at(-1)!);
    expect(closing.phase).toBe("closing");
    expect(closing.duration).toBe(motion.duration);
    expect(closing.easing).toBe(reducedMotion === "reduce" ? "linear" : PUBLIC_MORPH_CLOSE_EASE);
    const auditGallery = await new AxeBuilder({ page })
      .include(".event-gallery")
      .withTags(["wcag2a", "wcag2aa"])
      .analyze();
    expect(auditGallery.violations).toEqual([]);

    // Exercise the shared X and navigation buttons as well as keyboard dismissal.
    await trigger.click();
    await expect(dialog).toHaveAttribute("data-morph-phase", "open");
    await dialog.getByRole("button", { name: "Next photograph", exact: true }).click();
    await expect(dialog.locator('[aria-live="polite"]')).toHaveText("3 of 3");
    await dialog.getByRole("button", { name: "Previous photograph", exact: true }).click();
    await expect(dialog.locator('[aria-live="polite"]')).toHaveText("2 of 3");
    await dialog.getByRole("button", { name: "Close photographs", exact: true }).click();
    await expect(dialog).not.toBeVisible();
    await expect(trigger).toBeFocused();

    if (captures) {
      await page.goto(`/?term=${term}#documents`);
      const scope = page.getByRole("combobox", { name: "Filter documents" });
      await page.waitForFunction(() => {
        const element = document.getElementById("public-documents-scope");
        return element && Object.keys(element).some((key) => key.startsWith("__reactFiber"));
      });
      await scope.selectOption("reports");
      await page
        .getByRole("button", {
          name: "View document for Annual Accomplishment Report AY 2026–2027",
          exact: true,
        })
        .click();
      const viewer = page.locator("dialog.public-document-viewer-dialog[open]");
      await expect(viewer).toHaveAttribute("data-morph-phase", "open");
      const documentChrome = await matrix(page, "document-viewer");
      expect(lightboxChrome).toEqual(documentChrome);
      writeFileSync(
        `${shots}/chrome-parity.json`,
        JSON.stringify({ lightboxChrome, documentChrome }, null, 2),
      );
      await page.keyboard.press("Escape");
      await expect(viewer).not.toBeVisible();
    }
  });

test("images cap and confirmation, dirty discard, editor and list visual matrix", async ({
  page,
  viewport,
}, info) => {
  await page.addInitScript(() => localStorage.setItem("fte-admin-tours-off", "1"));
  page.on("dialog", (d) => d.accept());
  expect(await adminLogin(page, "http://localhost:3002")).toBe(true);
  await page.goto("/admin/events");
  if (info.project.name === "chromium") await matrix(page, "list");
  await page.getByRole("link", { name: "New event", exact: true }).click();
  await fillBasics(page, "Events editor preview", "zz-evt-preview");
  await page.getByRole("button", { name: "Add story section", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Section 1 heading", exact: true })
    .fill("An event story");
  await page
    .getByRole("textbox", { name: "Section 1 paragraphs", exact: true })
    .fill("Share the details of the council activity and what students learned.");
  for (let index = 1; index <= 3; index++) await addImage(page, index);
  if (viewport) await page.setViewportSize(viewport);
  // The Next.js development indicator is outside the editor and can intercept
  // the heading hit test while finishing a cold route compilation.
  await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
  for (const section of ["basics", "story", "images", "publish"]) {
    await page
      .getByRole("navigation", { name: "Event sections" })
      .getByRole("link")
      .and(page.locator(`a[href="#evt-section-${section}"]`))
      .click();
    await expectSectionHeadingClear(page, section);
  }
  if (info.project.name === "chromium") {
    for (const section of ["basics", "story", "images", "publish"])
      await matrix(page, `editor-${section}`, page.locator(`#evt-section-${section}`));
  }
  const audit = await new AxeBuilder({ page })
    .include(".evt-editor")
    .withTags(["wcag2a", "wcag2aa"])
    .analyze();
  expect(audit.violations).toEqual([]);
  await page.getByRole("button", { name: "Remove photo entry 1", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Remove this image?");
  await dialog.getByRole("button", { name: "Keep image", exact: true }).click();
  await expect(page.locator("[data-event-image]")).toHaveCount(3);
  for (let index = 4; index <= 12; index++)
    await page.getByRole("button", { name: "Add image", exact: true }).click();
  await expect(page.getByRole("button", { name: "Add image", exact: true })).toBeDisabled();
  await expect(page.locator("[data-event-image]")).toHaveCount(12);
  await page.getByRole("button", { name: "Discard", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Discard", exact: true }).click();
  await expect(page.locator("[data-event-image]")).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Title", exact: true })).toHaveValue("");
  await cleanLayout(page);
  if (info.project.name === "chromium") {
    await test.step("Event section headings and Add image clear the topbar at 200% CSS zoom", async () => {
      await page.setViewportSize({ width: 393, height: 852 });
      await page.locator("html").evaluate((root) => {
        root.style.zoom = "2";
        window.scrollTo({ top: 0, behavior: "instant" });
      });
      await expect(page.locator(".admin-shell")).toHaveAttribute("data-zoom-compact", "true");
      const nav = page.getByRole("navigation", { name: "Event sections" });
      for (const section of ["basics", "story", "publish", "images"]) {
        await nav.locator("summary").click();
        await nav
          .getByRole("link")
          .and(nav.locator(`a[href="#evt-section-${section}"]`))
          .click();
        await expectSectionHeadingClear(page, section);
      }
      const addImage = page.getByRole("button", { name: "Add image", exact: true });
      await addImage.evaluate((node) =>
        node.scrollIntoView({ block: "start", behavior: "instant" }),
      );
      const clearance = await addImage.evaluate((node) => {
        const topbar = document.querySelector(".admin-topbar")!;
        return node.getBoundingClientRect().top - topbar.getBoundingClientRect().bottom;
      });
      expect(clearance).toBeGreaterThanOrEqual(0);
      await addImage.click({ trial: true });
    });
  }
});
