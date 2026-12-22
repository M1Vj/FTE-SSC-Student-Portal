import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { adminLogin } from "./helpers/admin-login.mjs";
import { showFeedbackLauncher } from "./helpers/feedback-launcher";

const historicalTerm = "ay-2025-2026-second-semester";
const currentTerm = "ay-2026-2027-first-semester";
const midyearTerm = "ay-2025-2026-midyear";
const sectionIds = ["projects", "funds", "documents", "officers"];

const forbiddenPresentationText =
  /sample data|mock data|synthetic|demo data|prototype data|sample-data/i;

async function openOfficer(page: Page, index: number) {
  await expect(page.locator("header.public-site-header")).toHaveAttribute(
    "data-public-shell-ready",
    "true",
  );
  const card = page.locator("#officers [data-officer-card]").nth(index);
  await expect(card).toBeVisible();
  const trigger = card.locator(".officer-name-link");
  await expect(trigger).toBeEnabled();
  await trigger.click();
  const dialog = page.locator("#profileDialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute("data-morph-phase", "open");
  return { card, trigger, dialog };
}

async function presentationCopy(page: Page): Promise<string[]> {
  return page.locator("body").evaluate((body) => {
    const values = [(body as HTMLElement).innerText];
    for (const element of Array.from(body.querySelectorAll<HTMLElement>("*"))) {
      for (const attribute of ["aria-label", "aria-description", "title", "alt"]) {
        const value = element.getAttribute(attribute);
        if (value) values.push(value);
      }
    }
    return values;
  });
}

test.describe("audit dataset and global presentation contracts", () => {
  test("header owns global term context while evidence dates remain local", async ({ page }) => {
    await page.goto(`/?term=${currentTerm}`);

    const header = page.locator("header.public-site-header:not(.public-navigation-fallback)");
    const selector = header.locator(".term-selector");
    const trigger = selector.getByRole("button", { name: /semester/i });
    await expect(trigger).toHaveAccessibleName(/2026-2027|first semester/i);
    await expect(page.locator("#funds")).toBeVisible();

    const separator = header.locator(
      "[role='separator'], [data-term-separator], .public-term-separator",
    );
    await expect(separator).toHaveCount(1);

    const repeatedContext = await page.locator("body").evaluate(
      (body, termLabel) =>
        Array.from(body.querySelectorAll<HTMLElement>("body *"))
          .filter(
            (element) =>
              !element.closest("header") &&
              element.getClientRects().length > 0 &&
              getComputedStyle(element).visibility !== "hidden" &&
              element.children.length === 0 &&
              (element.textContent ?? "").includes(termLabel),
          )
          .map((element) => element.textContent?.trim() ?? "")
          .filter(Boolean),
      `First Semester · AY 2026–27`,
    );
    expect(repeatedContext).toEqual([]);

    await expect(page.locator("body")).not.toContainText(
      /\b(updated|last changed|last updated)\b/i,
    );
    const evidenceDate = /\b(?:\d{1,2}\s+[A-Z][a-z]{2,9}(?:\s+\d{4})?|[A-Z][a-z]+\s+\d{4})\b/;
    await page.locator("#funds .funds-view-all").click();
    await expect(
      page.locator("#funds-explorer-dialog .funds-transaction-meta > span").first(),
    ).toContainText(evidenceDate);
    await page.keyboard.press("Escape");
    await expect(
      page.locator("#records .public-document-library-row-copy p").first(),
    ).toContainText(evidenceDate);
    const { dialog } = await openOfficer(page, 0);
    await dialog.locator("#dialogMetricToggle").click();
    await expect(dialog.locator(".attendance-item-date").first()).toContainText(evidenceDate);
    await page.keyboard.press("Escape");
  });

  test("desktop term separator is visible with a restrained rendered dimension", async ({
    page,
  }) => {
    // r53 matrix-branch rationale: desktop-only separator geometry (width <=4px,
    // height >=12px) runs on the chromium project; mobile/mobile-320/mobile-393
    // branches skip here (viewport <768) and cover mobile footer flow separately.
    test.skip((page.viewportSize()?.width ?? 0) < 768, "desktop separator geometry");
    await page.goto(`/?term=${currentTerm}`);
    const header = page.locator("header.public-site-header:not(.public-navigation-fallback)");
    const separator = header.locator(
      "[role='separator'], [data-term-separator], .public-term-separator",
    );
    await expect(separator).toHaveCount(1);
    await expect(separator).toBeVisible();
    const box = await separator.boundingBox();
    expect(box?.width ?? 0).toBeGreaterThan(0);
    expect(box?.width ?? Number.POSITIVE_INFINITY).toBeLessThanOrEqual(4);
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(12);
  });

  test("fixture provenance wording is absent from visible and accessible presentation", async ({
    page,
  }) => {
    await page.goto(`/?term=${currentTerm}`);
    const violations = (await presentationCopy(page)).filter((value) =>
      forbiddenPresentationText.test(value),
    );
    expect(violations).toEqual([]);
  });

  test("custom semester listbox supports selection, keyboard use, URL hash, and focus restore", async ({
    page,
  }) => {
    await page.goto(`/?term=${currentTerm}#projects`);

    const header = page.locator("header.public-site-header:not(.public-navigation-fallback)");
    await expect(header).toHaveAttribute("data-public-shell-ready", "true");
    const trigger = header.locator(".term-selector").getByRole("button", { name: /semester/i });
    await expect(trigger).toHaveAttribute("aria-haspopup", "listbox");
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    const triggerBox = await trigger.boundingBox();
    expect(triggerBox?.width ?? 0).toBeGreaterThanOrEqual(44 - 0.01);
    expect(triggerBox?.height ?? 0).toBeGreaterThanOrEqual(44 - 0.01);

    await trigger.click();
    const listbox = page.getByRole("listbox", { name: /semester/i });
    await expect(listbox).toBeVisible();
    const options = listbox.getByRole("option");
    await expect(options).toHaveCount(3);
    const selected = listbox.locator("[aria-selected='true']");
    await expect(selected).toHaveCount(1);
    await expect(selected.locator("[data-selection-indicator]")).toBeVisible();

    await page.keyboard.press("Home");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(new RegExp(`/\\?term=${midyearTerm}#projects$`));
    await expect(page.locator("#documents")).toHaveAttribute("data-term", midyearTerm);

    const restoredTrigger = header
      .locator(".term-selector")
      .getByRole("button", { name: /semester/i });
    await restoredTrigger.click();
    await expect(page.getByRole("listbox", { name: /semester/i })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("listbox", { name: /semester/i })).toBeHidden();
    await expect(restoredTrigger).toBeFocused();
  });

  test("wired sign-in stays truthful with the feedback entry present", async ({ page }) => {
    await page.goto(`/?term=${historicalTerm}`);
    await expect(page.locator("#documents")).toHaveAttribute("data-term", historicalTerm);
    // Round 6: approved footer keeps a text-first feedback trigger on every public page.
    // Source: src/components/public/public-shell.tsx:488-492 + feedback-dialog.tsx:37-48.
    await expect(
      page.getByRole("button", { name: "Suggestions & feedback", exact: true }),
    ).toHaveCount(1);
    await page.goto("/access");
    const submit = page.getByRole("button", { name: "Sign in", exact: true });
    await expect(submit).toBeEnabled();
    await submit.click();
    const entry = page.locator(".public-access-entry");
    await expect(entry.locator("input[autocomplete='username']")).toBeFocused();
    await expect(entry.locator("input[autocomplete='username']")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    await expect(entry.getByLabel("Password", { exact: true })).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    await expect(page).toHaveURL(/\/access$/);
  });

  test("rich-term projects expose published stories and gate unpublished statuses", async ({
    page,
    request,
  }) => {
    await page.goto(`/projects?term=${currentTerm}`);
    const projects = page.locator(".all-projects-page");
    for (const status of ["Completed", "Ongoing", "Proposed"]) {
      const card = projects.locator(".all-projects-card").filter({ hasText: status }).first();
      await expect(card).toBeVisible();
      if (status === "Completed") {
        const storyLink = card.locator("a");
        await expect(storyLink).toBeVisible();
        const href = await storyLink.getAttribute("href");
        expect(href).toMatch(new RegExp(`^/projects/[^?]+\\?term=${currentTerm}$`));
        expect((await request.get(href!)).status()).toBe(200);
      } else {
        await expect(card.locator("a")).toHaveCount(0);
        await expect(card).toContainText("Story published after completion");
      }
    }
  });

  test("project Goal 4 alignment uses an authentic accessible SVG icon", async ({ page }) => {
    await page.goto(`/projects/project-basa?term=${currentTerm}`);
    const card = page.locator(".public-project-sdg-card");
    await expect(card).toBeVisible();
    await expect(card.locator(".public-project-sdg-badge, .public-project-sdg-copy")).toHaveCount(
      0,
    );
    await expect(card).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(card).toHaveCSS("border-top-width", "0px");
    const inlineIcon = card.locator("svg").first();
    if (await inlineIcon.count()) {
      await expect(inlineIcon).toBeVisible();
      await expect(inlineIcon).toHaveAttribute("viewBox", /\S+/);
      await expect(inlineIcon.locator("path, circle, rect, polygon").first()).toBeVisible();
      const sourceMarker =
        (await inlineIcon.getAttribute("data-asset-source")) ??
        (await inlineIcon.getAttribute("data-source"));
      expect(sourceMarker).toBe("/brand/sdg/goal-04.svg");
    } else {
      const image = card.locator("img").first();
      await expect(image).toBeVisible();
      const assetUrl = (await image.getAttribute("src")) ?? (await image.getAttribute("data-src"));
      expect(assetUrl).toMatch(/\/brand\/sdg\/goal-04\.svg(?:$|[?#&])/i);
      await expect(image).toHaveAttribute("alt", /sdg 4|goal 4|quality education/i);
    }
  });

  test("project cards use only the official SDG artwork without a duplicate badge label", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1024, height: 900 });
    await page.goto(`/?term=${currentTerm}#projects`);

    const projects = page.locator("#projects");
    await expect(projects.locator(".public-project-sdg-badge")).toHaveCount(0);
    const icons = projects.locator("img.public-project-sdg-icon");
    expect(await icons.count()).toBeGreaterThanOrEqual(
      await projects.locator("[data-project-story]").count(),
    );
    for (const icon of await icons.all()) {
      await expect(icon).toHaveAttribute("alt", /Sustainable Development Goal (?:[1-9]|1[0-7]):/);
      await expect(icon).toHaveAttribute("src", /\/brand\/sdg\/goal-(?:0[1-9]|1[0-7])\.svg/);
    }
    await expect(projects).not.toContainText("SDG 4");
  });

  test("footer remains visible, restrained, and keeps approved links plus feedback", async ({
    page,
  }) => {
    for (const width of [320, 393, 768, 1280]) {
      await page.setViewportSize({ width, height: 852 });
      await page.goto(`/?term=${currentTerm}`);
      const footer = page.locator(".public-footer");
      await footer.scrollIntoViewIfNeeded();
      await expect(footer).toBeVisible();
      // Footer offers term-aware brand/legal/contact routes; feedback opens from the compact menu or desktop launcher.
      // Source: src/components/public/public-shell.tsx + feedback-dialog.tsx.
      const brand = footer.getByRole("link", { name: "FTE SSC Student Portal home" });
      await expect(brand).toHaveAttribute("href", `/?term=${currentTerm}`);
      const navigation = footer.getByRole("navigation", { name: "Legal and contact links" });
      await expect(navigation.getByRole("link")).toHaveCount(3);
      for (const [label, pathname] of [
        ["Privacy", "/privacy"],
        ["Terms", "/terms"],
        ["Contact", "/contact"],
      ] as const) {
        const link = navigation.getByRole("link", { name: label, exact: true });
        await expect(link).toBeVisible();
        const href = await link.getAttribute("href");
        expect(href).toBeTruthy();
        const destination = new URL(href!, page.url());
        expect(destination.pathname).toBe(pathname);
        expect(destination.searchParams.get("term")).toBe(currentTerm);
      }
      await expect(footer.getByRole("link", { name: "Feedback", exact: true })).toHaveAttribute(
        "href",
        `/feedback?term=${currentTerm}`,
      );
      // The floating launcher parks while the footer overlaps its corner, and
      // on phones while the service tiles (one of them is Feedback) are on
      // screen. It is back once the tiles have scrolled past.
      const feedback = page.locator("#feedback");
      await page.evaluate(() => window.scrollTo({ top: 0 }));
      if (width < 768) await expect(feedback).toBeHidden();
      await showFeedbackLauncher(page);
      await expect(feedback).toBeVisible();
      await expect(feedback).toBeEnabled();
      await expect(feedback).toHaveAttribute("aria-haspopup", "dialog");
      await expect(feedback).toHaveAttribute("aria-controls", "public-feedback-dialog");
      await feedback.click();
      const feedbackDialog = page.locator("#public-feedback-dialog");
      await expect(feedbackDialog).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(feedbackDialog).not.toBeVisible();
    }
  });
});

test.describe("officer accountability", () => {
  test("officers remain visible in appointment order without selecting a profile", async ({
    page,
  }) => {
    await page.goto(`/?term=${currentTerm}#officers`);
    const cards = page.locator("#officers [data-officer-card]");
    await expect(cards).toHaveCount(4);
    await expect(cards.locator("h3")).toHaveText([
      "Mara Calder",
      "Nico Solis",
      "Rhea Quill",
      "Tomas Vale",
    ]);
    await expect(cards.locator(".role")).toHaveText([
      "President",
      "Vice President",
      "Secretary",
      "Treasurer",
    ]);
    await expect(page.locator("[data-officer-selector], [data-officer-detail]")).toHaveCount(0);
  });

  test("officer names, roles and controls fit phone, tablet and desktop layouts", async ({
    page,
  }) => {
    for (const width of [320, 393, 768, 1024, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/?term=${currentTerm}#officers`);
      await expect(page.locator("header.public-site-header")).toHaveAttribute(
        "data-public-shell-ready",
        "true",
      );
      const cards = page.locator("#officers [data-officer-card]");
      await expect(cards).toHaveCount(4);
      for (const card of await cards.all()) {
        await card.scrollIntoViewIfNeeded();
        await expect(card.locator("h3")).toBeVisible();
        const dimensions = await card.evaluate((element) => ({
          width: element.clientWidth,
          scroll: element.scrollWidth,
        }));
        expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.width + 1);
        await expect
          .poll(async () => (await card.locator(".officer-name-link").boundingBox())?.height ?? 0)
          .toBeGreaterThanOrEqual(44);
      }
    }
  });

  test("contact disclosure works by keyboard without opening attendance", async ({ page }) => {
    await page.goto(`/?term=${currentTerm}`);
    await expect(page.locator("[data-public-shell-ready='true']")).toBeVisible();
    const card = page.locator("[data-officer-card]").first();
    const contact = card.locator(".officer-name-link");
    await contact.scrollIntoViewIfNeeded();
    await contact.focus();
    await contact.press("Enter");
    const dialog = page.locator("#profileDialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("link", { name: "mara.calder@fte-ssc.example" })).toHaveAttribute(
      "href",
      "mailto:mara.calder@fte-ssc.example",
    );
    await expect(dialog).toContainText("Mon 1–3 PM");
    await expect(dialog.locator("#attendancePanel")).toBeHidden();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(contact).toBeFocused();
  });

  test("attendance dialog lists every meeting, explains the percentage, and restores focus", async ({
    page,
  }) => {
    await page.goto(`/?term=${currentTerm}#officers`);
    const card = page.locator("[data-officer-card]").nth(1);
    await expect(card).toContainText("90%");
    const { trigger, dialog } = await openOfficer(page, 1);
    await dialog.locator("#dialogMetricToggle").click();
    await expect(dialog.locator("#attendanceList > li")).toHaveCount(10);
    await expect(dialog.locator("#attendanceList .status-pill.late")).toHaveCount(1);
    await expect(dialog).toContainText("Excused");
    await expect(
      dialog.locator('.attendance-legend [data-attendance-category="present"]'),
    ).toHaveText("Present 9 · 90%");
    await expect(dialog).toContainText("10 held meetings");
    const close = dialog.getByRole("button", { name: "Close", exact: true });
    await close.focus();
    await expect(close).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(dialog.locator("#dialogMetricToggle")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(close).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
  });

  test("historical and midyear rosters use their own people and meeting records", async ({
    page,
  }) => {
    await page.goto(`/?term=${historicalTerm}#officers`);
    const cards = page.locator("[data-officer-card]");
    await expect(cards.first()).toContainText("Liora Vale");
    await expect(cards.first()).toContainText("Chairperson");
    await expect(cards.nth(1)).toContainText("Vice Chairperson");
    await expect(page.locator("#officers")).not.toContainText("Rhea Quill");
    await expect(cards.first().locator("img")).toHaveCount(0);
    await expect(cards.first().locator(".officer-initials")).toHaveText("LV");
    const { dialog } = await openOfficer(page, 0);
    await dialog.locator("#dialogMetricToggle").click();
    await expect(dialog.locator("#attendanceList > li")).toHaveCount(9);
    await page.keyboard.press("Escape");
    await page.goto(`/?term=${midyearTerm}#officers`);
    await expect(cards).toHaveCount(5);
    await expect(cards.last()).toContainText("Kira Santos");
    await expect(cards.last().locator(".officer-initials")).toHaveText("KS");
  });

  test("server-rendered and print views preserve the roster without profile selection", async ({
    browser,
    page,
  }) => {
    await page.goto(`/?term=${currentTerm}#officers`);
    await page.emulateMedia({ media: "print" });
    await expect(page.locator("[data-officer-card]")).toHaveCount(4);
    await expect(page.locator("[data-officer-card]").first()).toContainText("100%");
    const context = await browser.newContext({ javaScriptEnabled: false });
    const noJsPage = await context.newPage();
    try {
      await noJsPage.goto(`/?term=${currentTerm}#officers`);
      const cards = noJsPage.locator("[data-officer-card]");
      await expect(cards).toHaveCount(4);
      await expect(cards.first()).toContainText("Mara Calder");
      const contacts = noJsPage.getByRole("region", { name: "Officer contact details" });
      await expect(contacts.getByRole("listitem")).toHaveCount(4);
      const contact = contacts.getByRole("listitem").first();
      await expect(contact.locator("summary")).toContainText("Contact Mara Calder");
      await contact.locator("summary").press("Enter");
      await expect(contact.locator("a[href^='mailto:']")).toBeVisible();
      await expect(contact.locator("a[href^='mailto:']")).toHaveAttribute(
        "href",
        "mailto:mara.calder@fte-ssc.example",
      );
      await expect(contact).toContainText("Mon 1–3 PM");
    } finally {
      await context.close();
    }
  });
});

test.describe("documents and layout flow", () => {
  test("footer never overlays the document library", async ({ page }) => {
    for (const width of [1024, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/?term=${currentTerm}#documents`);
      const row = page.locator("#records [data-public-document]:visible").last();
      await row.scrollIntoViewIfNeeded();
      await expect(row).toBeInViewport();
      const footer = page.locator(".public-footer");
      await expect(footer).not.toHaveCSS("position", /fixed|absolute/);
      const rowBox = await row.boundingBox();
      const footerBox = await footer.boundingBox();
      expect(footerBox?.y ?? 0).toBeGreaterThan((rowBox?.y ?? 0) + (rowBox?.height ?? 0));
    }
  });

  test("mobile footer follows the evidence instead of covering actions", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto(`/?term=${currentTerm}`);
    const footer = page.locator(".public-footer");
    const officers = page.locator("#officers");
    const footerBox = await footer.boundingBox();
    const officerBox = await officers.boundingBox();
    expect(footerBox?.y ?? 0).toBeGreaterThanOrEqual(
      (officerBox?.y ?? 0) + (officerBox?.height ?? 0),
    );
    await expect(footer).not.toHaveCSS("position", /fixed|absolute/);
  });

  test("selected publication supplies officers and document-library entries", async ({ page }) => {
    await page.goto(`/?term=${currentTerm}`);
    await expect(page.locator("header.public-site-header")).toHaveAttribute(
      "data-public-shell-ready",
      "true",
    );
    await expect(page.locator("#officers")).toHaveAttribute("data-term", currentTerm);
    const documents = page.locator("#documents");
    await expect(documents).toHaveAttribute("data-term", currentTerm);
    const scope = documents.getByRole("combobox", { name: "Filter documents" });
    const rows = documents.locator('#docTable [data-public-document="true"]');
    await expect(documents.locator(".public-documents-results-count")).toHaveText(
      "37 of 37 documents",
    );
    await expect(scope).toHaveValue("all");
    await expect(rows).toHaveCount(37);

    await scope.selectOption("reports");
    await expect(page).toHaveURL(/#reports$/);
    await expect(rows).toHaveCount(5);
    await expect(rows).toContainText(["Annual Financial Report AY 2026–2027"]);
    await scope.selectOption("all");
    await expect(page).toHaveURL(/#records$/);
    await expect(rows).toContainText(["Resolution RS-CUR-001: Reading Corner Allocation"]);
  });

  test("historical publication replaces current document-library evidence", async ({ page }) => {
    await page.goto(`/?term=${historicalTerm}`);
    await expect(page.locator("header.public-site-header")).toHaveAttribute(
      "data-public-shell-ready",
      "true",
    );
    const documents = page.locator("#documents");
    await expect(documents).toHaveAttribute("data-term", historicalTerm);
    const scope = documents.getByRole("combobox", { name: "Filter documents" });
    const rows = documents.locator('#docTable [data-public-document="true"]');
    await expect(scope).toHaveValue("all");
    await expect(documents.locator(".public-documents-results-count")).toHaveText(
      "23 of 23 documents",
    );
    await scope.selectOption("reports");
    await expect(rows).toHaveCount(5);
    await expect(rows).toContainText(["Annual Accomplishment Report AY 2025–2026"]);
    await scope.selectOption("all");
    await expect(rows).toContainText(["Resolution: Peer Tutoring Circles"]);
    await expect(rows).not.toContainText(["Annual Financial Report AY 2026–2027"]);
  });
});

test.describe("funds and editorial project experience", () => {
  test("funds reads as one continuous product demonstration", async ({ page }) => {
    await page.goto(`/?term=${currentTerm}#funds`);
    const section = page.locator("#funds");
    await expect(section).toHaveAttribute("data-chapter-theme", "light");
    const demo = section.locator("[data-funds-product]");
    await expect(demo).toHaveCount(1);
    await expect(demo.getByText("Available balance", { exact: true })).toBeVisible();
    await expect(demo.locator(".balance-strip")).toBeVisible();
    await expect(
      demo.getByRole("heading", { name: "Spending by category", exact: true }),
    ).toBeVisible();
    await expect(demo.locator(".spending-by-category")).toBeVisible();
    await expect(demo.locator('[data-funds-category="all"]')).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(
      demo.getByRole("button", { name: "Download all published expenses as CSV", exact: true }),
    ).toBeVisible();
  });

  test("desktop project index forms a scannable image-led gallery", async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 0) < 1024, "desktop composition");
    await page.goto(`/projects?term=${currentTerm}`);
    const section = page.locator(".all-projects-page");
    await expect(section.getByRole("heading", { name: "Projects", exact: true })).toBeVisible();
    await expect(section.locator(".all-projects-grid")).toHaveCSS("display", "grid");
    await expect(section.locator(".all-projects-card")).toHaveCount(8);
    await expect(section.locator(".all-projects-image img")).toHaveCount(8);
  });

  test("funds use one exact publication snapshot with a scannable ledger", async ({ page }) => {
    await page.goto(`/?term=${currentTerm}#funds`);
    const funds = page.locator("#funds");

    await expect(funds.getByRole("heading", { name: "Public Finance", exact: true })).toBeVisible();
    await expect(funds.getByText("₱8,***.**", { exact: true }).first()).toBeVisible();
    for (const value of ["₱1**,***.**", "₱1*,***.**", "₱1**,***.**", "₱1*,***.**"]) {
      await expect(funds.getByText(value, { exact: true }).first()).toBeVisible();
    }
    await funds.locator(".reconcile-toggle").click();
    await expect(funds.locator("#reconcileBody")).toContainText("Spent");
    await expect(funds.locator("#reconcileBody")).toContainText("Semestral Budget");
    await expect(funds.locator("#reconcileBody")).toContainText("Opening funds");
    await funds.locator(".funds-view-all").click();
    const explorer = page.locator("#funds-explorer-dialog");
    await expect(
      explorer.getByText("Reading corner learning materials", { exact: true }),
    ).toBeVisible();
    await expect(explorer.getByText(/OR-2026-040/).first()).toBeVisible();
    await expect(explorer.getByRole("link", { name: /View document/i }).first()).toHaveAttribute(
      "href",
      /#receipts-/,
    );
    expect(
      (await presentationCopy(page)).filter((value) => forbiddenPresentationText.test(value)),
    ).toEqual([]);
  });

  test("historical publication replaces all fund and project facts", async ({ page }) => {
    await page.goto(`/?term=${historicalTerm}#funds`);
    const funds = page.locator("#funds");
    await expect(
      page
        .locator("header.public-site-header:not(.public-navigation-fallback) .term-context")
        .getByText("Past term", { exact: true }),
    ).toBeVisible();
    await expect(funds.getByText("₱5*,***.**", { exact: true }).first()).toBeVisible();
    // The opening and incoming amounts are part of how the balance works.
    await funds.locator("#reconcileToggle").click();
    await expect(funds.getByText("₱8*,***.**", { exact: true }).first()).toBeVisible();
    await expect(funds.getByText("₱2*,***.**", { exact: true }).first()).toBeVisible();
    await expect(funds.getByText("₱4*,***.**", { exact: true }).first()).toBeVisible();
    await expect(funds.getByText("₱3,***.**", { exact: true }).first()).toBeVisible();
    await expect(funds.getByText("Peer Tutoring Circles", { exact: true })).toHaveCount(0);

    await page.locator("#projects").scrollIntoViewIfNeeded();
    const projects = page.locator("#projects");
    await expect(
      projects.getByText("Peer Tutoring Circles", { exact: true }).first(),
    ).toBeVisible();
    await expect(projects.getByText("Project Basa", { exact: true })).toHaveCount(0);
    await expect(page.locator("#projects")).toHaveAttribute("data-term", historicalTerm);
  });

  test("project cards expose status filters, truthful availability, and term-aware stories", async ({
    page,
  }) => {
    await page.goto(`/?term=${currentTerm}#projects`);
    await expect(page.locator("header.public-site-header")).toHaveAttribute(
      "data-public-shell-ready",
      "true",
    );
    const projects = page.locator("#projects");
    const expectedProjectCounts = { Completed: 3, Ongoing: 3, Proposed: 2 } as const;
    for (const status of Object.keys(expectedProjectCounts) as Array<
      keyof typeof expectedProjectCounts
    >) {
      const statusFilter = projects.getByRole("button", { name: status, exact: true });
      await expect(statusFilter).toHaveAccessibleName(status);
      await statusFilter.click();
      await expect(statusFilter).toHaveAttribute("aria-pressed", "true");
      const statusCards = projects.locator(
        `.project-showcase-card[data-status="${status.toLowerCase()}"]:not([aria-hidden])`,
      );
      await expect(statusCards.first()).toBeVisible();
      await expect(projects.locator(".project-showcase-card:not([aria-hidden])")).toHaveCount(
        expectedProjectCounts[status],
      );
    }
    await projects.getByRole("button", { name: "All", exact: true }).click();
    const basa = projects
      .locator(".project-showcase-card:not([aria-hidden])")
      .filter({ has: page.locator(`a[href="/projects/project-basa?term=${currentTerm}"]`) });
    await basa.evaluate((element) => (element as HTMLElement).click());
    await expect(basa).toHaveAttribute("aria-current", "true");
    await expect(page.locator("#projectRail")).not.toHaveAttribute("data-moving", "true");
    const storyLink = basa.locator(".project-card-title-link");
    await expect(storyLink).toHaveAccessibleName(/^Read the project story for Project Basa/);
    await expect(storyLink).toBeVisible();
    await expect(storyLink).toHaveAttribute("href", `/projects/project-basa?term=${currentTerm}`);
    await expect(projects.locator(".project-showcase-card:not([aria-hidden])")).toHaveCount(8);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
    ).toBe(true);
  });

  test("completed project opens a term-aware editorial story", async ({ page }) => {
    await page.goto(`/?term=${currentTerm}#projects`);
    await expect(page.locator("header.public-site-header")).toHaveAttribute(
      "data-public-shell-ready",
      "true",
    );
    const card = page.locator("#projects .project-showcase-card:not([aria-hidden])").filter({
      has: page.locator(`a[href="/projects/project-basa?term=${currentTerm}"]`),
    });
    await card.evaluate((element) => (element as HTMLElement).click());
    await expect(card).toHaveAttribute("data-active", "true");
    await expect(page.locator("#projectRail")).not.toHaveAttribute("data-moving", "true");
    await card.locator(".project-card-title-link").click();
    await expect(page).toHaveURL(new RegExp(`projects/project-basa\\?term=${currentTerm}$`));
    await expect(page.locator("[data-project-story-page]")).toHaveAttribute(
      "data-term",
      currentTerm,
    );
    for (const heading of [
      "Rationale",
      "Objectives",
      "Status",
      "Timeline",
      "Budget",
      "Reported results",
      "Evidence",
    ])
      await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
    const verification = page.locator(".public-project-verification-disclosure");
    await verification.locator("summary").click();
    await expect(verification).toHaveAttribute("open", "");
    const viewerNote = page.getByText(/in-site viewer|in-site review/i).first();
    await viewerNote.evaluate((element) =>
      element.scrollIntoView({ behavior: "instant", block: "center" }),
    );
    await expect(viewerNote).toBeVisible();
    await expect(page.locator(".public-project-story-term")).toContainText("2026");
  });

  test("valid project terms do not show an invalid-semester fallback", async ({ page }) => {
    await page.goto(`/projects/project-basa?term=${currentTerm}`);
    await expect(page.getByRole("heading", { name: "Objectives", exact: true })).toBeVisible();
    await expect(page.locator(".public-term-status")).toHaveCount(0);

    await page.goto(`/projects/peer-tutoring-circles?term=${historicalTerm}`);
    await expect(page.getByRole("heading", { name: "Objectives", exact: true })).toBeVisible();
    await expect(page.locator(".public-term-status")).toHaveCount(0);

    await page.goto(`/projects/project-basa?term=${midyearTerm}`);
    await expect(page.getByRole("heading", { name: /No story for this semester/i })).toBeVisible();
    await expect(page.locator(".public-term-status")).toHaveCount(0);
  });

  test("unknown and multiple project terms explain their fallback", async ({ page }) => {
    const response = await page.goto(`/projects/project-basa?term=unknown`);
    expect(response?.status()).toBe(404);
    await expect(page.locator("[data-project-story-page]")).toHaveCount(0);

    await page.goto(`/projects/project-basa?term=${historicalTerm}&term=${currentTerm}`);
    await expect(page.locator(".public-term-status")).toContainText(
      "That link names more than one semester",
    );
  });

  test("known unavailable and unknown project stories stay term-scoped", async ({
    page,
    request,
  }) => {
    await page.goto(`/projects/project-basa?term=${midyearTerm}`);
    await expect(page.getByRole("heading", { name: /No story for this semester/i })).toBeVisible();
    await expect(page.getByRole("link", { name: /Back to Projects/i })).toHaveAttribute(
      "href",
      `/?term=${midyearTerm}#projects`,
    );
    await expect(page.getByText(/Historical peer tutoring materials/i)).toHaveCount(0);

    await expect((await request.get(`/projects/not-a-project?term=${currentTerm}`)).status()).toBe(
      404,
    );
  });
});

test("administrator access remains truthful and wired", async ({ page }) => {
  await page.goto("/access");
  await expect(page).toHaveTitle(/^Council Access · FTE SSC Student Portal/);
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    "content",
    "Council sign-in doorway for the authorized FTE-SSC administrator.",
  );
  await expect(page.getByRole("heading", { name: /admin sign in/i })).toBeVisible();
  await expect(page.getByRole("group", { name: "Choose access role" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Officer", exact: true })).toHaveCount(0);
  if ((page.viewportSize()?.width ?? 0) < 768) {
    const header = page.locator("header.public-site-header:not(.public-navigation-fallback)");
    await header.getByRole("button", { name: "Menu", exact: true }).click();
    const menu = header.locator("[data-public-menu]");
    const menuTrigger = menu.getByRole("button", { name: "Admin login", exact: true });
    await expect(menuTrigger).toHaveCount(1);
    await expect(
      menu.getByRole("link", { name: "Officer / Admin login", exact: true }),
    ).toHaveCount(0);
    // Round 2 lane F: "Admin login" is a popup trigger, not a page link — it opens
    // the sign-in dialog (same form + server action as /access) and closes on Escape.
    await menuTrigger.click();
    const adminDialog = page.getByRole("dialog", { name: /admin sign in/i });
    await expect(adminDialog).toBeVisible();
    await expect(adminDialog.locator('input[name="username"]')).toBeVisible();
    await expect(adminDialog.locator('input[name="password"]')).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(adminDialog).toBeHidden();
  } else {
    const adminTrigger = page.getByRole("button", { name: "Admin login", exact: true }).first();
    await expect(adminTrigger).toBeVisible();
    await adminTrigger.click();
    const adminDialog = page.getByRole("dialog", { name: /admin sign in/i });
    await expect(adminDialog).toBeVisible();
    await expect(adminDialog.locator('input[name="username"]')).toBeVisible();
    await expect(adminDialog.locator('input[name="password"]')).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(adminDialog).toBeHidden();
    await expect(adminTrigger).toBeFocused();
  }
  await expect(page.locator(".public-access-entry-panel")).toContainText("Admin sign in");
  await expect(page.locator(".public-access-entry-panel-heading p")).toHaveCount(0);
  await expect(page.locator(".public-access-entry input[autocomplete='username']")).toBeVisible();
  await expect(
    page.locator(".public-access-entry").getByLabel("Password", { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /show password/i })).toBeVisible();
  await expect(page.getByRole("button", { name: /sign in/i })).toBeEnabled();
  await expect(page.locator(".public-access-form-notice")).toContainText(
    "Forgot your password? Ask your council's tech lead.",
  );
  await expect(page.getByRole("status")).toHaveCount(0);
  await page.locator(".public-access-entry input[autocomplete='username']").fill("admin");
  await page
    .locator(".public-access-entry")
    .getByLabel("Password", { exact: true })
    .fill("not-a-real-password");
  await expect(page.getByRole("button", { name: /sign in/i })).toBeEnabled();
  await expect(page).not.toHaveURL(/\/admin/);
});

for (const width of [320, 393] as const) {
  test(`${width}px admin access entry keeps every visible control touch-sized`, async ({
    page,
  }) => {
    const height = width === 320 ? 720 : 852;
    await page.setViewportSize({ width, height });
    await page.goto("/access");
    await expect(page.locator(".public-access-entry input[autocomplete='username']")).toBeVisible();
    const undersized = await page
      .locator(".public-access-entry a, .public-access-entry button, .public-access-entry input")
      .evaluateAll((elements) =>
        elements
          .filter((element) => {
            const style = getComputedStyle(element);
            const rect = element.getBoundingClientRect();
            return style.display !== "none" && style.visibility !== "hidden" && rect.width > 0;
          })
          .map((element) => {
            const rect = element.getBoundingClientRect();
            return {
              label: element.getAttribute("aria-label") ?? element.textContent?.trim(),
              width: rect.width,
              height: rect.height,
            };
          })
          .filter(({ width: elementWidth, height }) => elementWidth < 44 || height < 44),
      );
    expect(undersized).toEqual([]);
    expect(
      await page.evaluate(() => {
        window.scrollTo(100, window.scrollY);
        const horizontalScroll = window.scrollX;
        window.scrollTo(0, window.scrollY);
        return horizontalScroll;
      }),
    ).toBe(0);
    const firstField = await page
      .locator(".public-access-entry input[autocomplete='username']")
      .boundingBox();
    expect(firstField?.y ?? Number.POSITIVE_INFINITY).toBeLessThan(height * 0.8);
  });
}

test("admin access keeps password visibility and a concise sign-in heading", async ({ page }) => {
  await page.goto("/access");
  const password = page.locator(".public-access-entry").getByLabel("Password", { exact: true });
  const toggle = page.getByRole("button", { name: "Show password" });
  await expect(password).toHaveAttribute("type", "password");
  await toggle.click();
  await expect(password).toHaveAttribute("type", "text");
  await expect(page.getByRole("button", { name: "Hide password" })).toBeVisible();
  await expect(page.locator(".public-access-entry-panel")).toContainText("Admin sign in");
  await expect(page.locator(".public-access-entry-panel-heading p")).toHaveCount(0);
});

test("1024px server navigation fallback keeps the path to all public sections", async ({
  browser,
}) => {
  const context = await browser.newContext({
    javaScriptEnabled: false,
    viewport: { width: 1024, height: 900 },
  });
  const page = await context.newPage();
  await page.goto(`/?term=${currentTerm}`);
  const fallback = page.locator("header.public-navigation-fallback");
  await expect(fallback).toBeVisible();
  const links = fallback.locator('.public-navigation-fallback-links a[href^="/?term="]');
  await expect(fallback.getByRole("link", { name: "Admin login", exact: true })).toHaveAttribute(
    "href",
    "/access",
  );
  await expect(links).toHaveCount(4);
  for (const link of await links.all()) {
    await expect(link).toHaveAttribute(
      "href",
      /^\/\?term=ay-2026-2027-first-semester#(projects|funds|documents|officers)$/,
    );
  }
  const headerBox = await fallback.boundingBox();
  expect(headerBox?.height ?? 0).toBeGreaterThanOrEqual(72);
  expect(headerBox?.height ?? 0).toBeLessThanOrEqual(73);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    await page.evaluate(() => window.innerWidth),
  );
  const geometry = await fallback
    .locator(
      ".public-brand, .public-navigation-fallback-links > a, .public-navigation-fallback-context",
    )
    .evaluateAll((elements) =>
      elements.map((element) => {
        const rect = element.getBoundingClientRect();
        return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
      }),
    );
  const intersections = geometry.flatMap((left, index) =>
    geometry.slice(index + 1).flatMap((right) => {
      const intersects =
        left.left < right.right &&
        left.right > right.left &&
        left.top < right.bottom &&
        left.bottom > right.top;
      return intersects ? [true] : [];
    }),
  );
  expect(intersections).toEqual([]);
  await context.close();
});

test("wired admin access rejects bad credentials without persisting a session", async ({
  page,
  context,
}) => {
  await page.goto("/access");
  await expect(page.locator("header.public-site-header")).toHaveAttribute(
    "data-public-shell-ready",
    "true",
  );
  const initialUrl = page.url();
  const initialCookies = await context.cookies();
  const initialStorage = await page.evaluate(() => ({
    local: Object.fromEntries(Object.entries(localStorage)),
    session: Object.fromEntries(Object.entries(sessionStorage)),
  }));
  // Residual r33: sign-in is wired (access-entry.tsx + app/(public)/access/actions.ts) — a bad
  // password round-trips to the server, surfaces a server message, and sets no session cookie.
  // The exact message varies with server config (unavailable vs. wrong credentials), so assert presence.
  await page.locator(".public-access-entry input[autocomplete='username']").fill("admin");
  const password = page.locator(".public-access-entry").getByLabel("Password", { exact: true });
  await password.fill("not-a-real-password");
  await page
    .locator(".public-access-entry form")
    .evaluate((form) => (form as HTMLFormElement).requestSubmit());
  await expect(page.locator(".public-access-entry").getByRole("status")).toBeVisible();
  await expect(page).toHaveURL(initialUrl);
  expect(
    await page.evaluate(() => ({
      local: Object.fromEntries(Object.entries(localStorage)),
      session: Object.fromEntries(Object.entries(sessionStorage)),
    })),
  ).toEqual(initialStorage);
  expect(await context.cookies()).toEqual(initialCookies);
});

test("unavailable project story keeps its selected term without evidence leakage", async ({
  page,
}) => {
  await page.goto(`/projects/project-basa?term=${midyearTerm}`);
  const story = page.locator("[data-project-story-page]");
  await expect(story).toHaveAttribute("data-term", midyearTerm);
  await expect(story.getByRole("heading", { name: /No story for this semester/i })).toBeVisible();
  await expect(story.locator("[data-story-evidence]")).toHaveCount(0);
  await expect(story).not.toContainText("Historical peer tutoring materials");
});

test("1024px public header keeps brand, navigation, term, and access controls usable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 900 });
  await page.goto(`/?term=${currentTerm}`);

  const header = page.locator("header.public-site-header:not(.public-navigation-fallback)");
  await expect(header).toBeVisible();
  const visibleControls = await header
    .locator(".public-brand, .public-nav a:visible, .public-header-actions > *:visible")
    .evaluateAll((elements) =>
      elements
        .map((element) => {
          const rect = element.getBoundingClientRect();
          return {
            name:
              element.getAttribute("aria-label") ?? element.textContent?.trim() ?? element.tagName,
            left: rect.left,
            right: rect.right,
            top: rect.top,
            bottom: rect.bottom,
            width: rect.width,
            height: rect.height,
          };
        })
        .filter((rect) => rect.width > 0 && rect.height > 0),
    );
  const intersections = visibleControls.flatMap((left, index) =>
    visibleControls.slice(index + 1).flatMap((right) => {
      const intersects =
        left.left < right.right &&
        left.right > right.left &&
        left.top < right.bottom &&
        left.bottom > right.top;
      return intersects ? [`${left.name} intersects ${right.name}`] : [];
    }),
  );
  expect(intersections).toEqual([]);
  await expect(header.locator(".term-selector")).toBeVisible();
  await expect(header.locator(".public-access-link")).toBeVisible();
  await expect(header.locator(".public-menu-trigger")).toBeVisible();

  await header.locator(".public-menu-trigger").click();
  const menu = header.locator("[data-public-menu]");
  await expect(menu).toBeVisible();
  for (const name of ["Finance", "Projects", "Officers", "Documents"]) {
    await expect(menu.getByRole("link", { name, exact: true })).toBeVisible();
  }
});

async function openPublicNavigation(page: Page) {
  const hydratedHeader = page.locator("header.public-site-header:not(.public-navigation-fallback)");
  await expect(hydratedHeader).toBeVisible();
  await expect(hydratedHeader).toHaveAttribute("data-public-shell-ready", "true");
  const menuTrigger = hydratedHeader.locator(".public-menu-trigger");
  if (await menuTrigger.isVisible()) {
    await expect(menuTrigger).toBeEnabled();
    const menu = hydratedHeader.locator("[data-public-menu]");
    if ((await menuTrigger.getAttribute("aria-expanded")) !== "true") await menuTrigger.click();
    await expect(menuTrigger).toHaveAttribute("aria-expanded", "true");
    await expect(menu).toBeVisible();
    return menu.locator("nav[aria-label='Public']");
  }
  return hydratedHeader.locator("nav.public-nav");
}

test("one-page navigation exposes stable anchors and council access", async ({ page }) => {
  await page.goto("/");

  const publicNavigation = await openPublicNavigation(page);
  for (const name of ["Finance", "Projects", "Officers", "Documents"]) {
    await expect(publicNavigation.getByRole("link", { name, exact: true })).toBeVisible();
  }
  // Round 2 lane F: council access is a popup trigger, not a page navigation.
  const adminLogin = page.getByRole("button", { name: "Admin login", exact: true }).first();
  await expect(adminLogin).toHaveAttribute("aria-haspopup", "dialog");
  await adminLogin.click();
  const adminLoginDialog = page.getByRole("dialog", { name: /admin sign in/i });
  await expect(adminLoginDialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(adminLoginDialog).toBeHidden();

  await expect(
    page.getByRole("heading", { name: "What your council is working on", exact: true }),
  ).toBeVisible();
  // The footer statement carries the motto in two lines; assert each one.
  await expect(page.getByText("Transparency creates trust.", { exact: true })).toBeVisible();
  await expect(page.getByText("Accountability builds leadership.", { exact: true })).toBeVisible();
  expect(
    (await presentationCopy(page)).filter((value) => forbiddenPresentationText.test(value)),
  ).toEqual([]);
  await expect(page.locator("svg[data-fte-mark='decorative']").first()).toBeVisible();
  await expect(page.locator("svg[data-fte-mark='named']").first()).toHaveAttribute("role", "img");
  await expect(page.locator("svg[data-fte-mark='named'] title").first()).toHaveText("FTE-SSC");

  const semesterTrigger = page
    .locator("header.public-site-header:not(.public-navigation-fallback) .term-selector")
    .getByRole("button", { name: /semester/i });
  await expect(semesterTrigger).toHaveAccessibleName(/2026-2027|first semester/i);
  for (const id of sectionIds) {
    await expect(page.locator(`#${id}`).first()).toHaveAttribute("data-term", currentTerm);
  }
});

test("skip link focuses the public main content", async ({ page }) => {
  await page.goto("/");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to main content" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("main#main-content")).toBeFocused();
});

test("historical term selection controls every section", async ({ page }) => {
  await page.goto(`/?term=${historicalTerm}#projects`);
  await expect(page).toHaveURL(new RegExp(`term=${historicalTerm}#projects$`));
  await expect(
    page
      .locator("header.public-site-header:not(.public-navigation-fallback) .term-selector")
      .getByRole("button", { name: /2025-2026|second semester/i }),
  ).toBeVisible();
  await expect(
    page
      .locator("header.public-site-header:not(.public-navigation-fallback) .term-context")
      .getByText("Past term", { exact: true }),
  ).toBeVisible();
  for (const id of sectionIds) {
    await expect(page.locator(`#${id}`).first()).toHaveAttribute("data-term", historicalTerm);
  }

  const navigation = await openPublicNavigation(page);
  await navigation.getByRole("link", { name: "Finance", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`term=${historicalTerm}#funds$`));
});

test("public links return to the canonical root while preserving the resolved term", async ({
  page,
}) => {
  await page.goto(`/funds?term=${historicalTerm}`);
  await expect(page).toHaveURL(new RegExp(`\\/?term=${historicalTerm}#funds$`));
  const fundsLink = (await openPublicNavigation(page)).getByRole("link", {
    name: "Finance",
    exact: true,
  });
  await expect(fundsLink).toHaveAttribute("href", `/?term=${historicalTerm}#funds`);

  await page.goto(`/?term=${historicalTerm}#projects`);
  const projectsLink = (await openPublicNavigation(page)).getByRole("link", {
    name: "Projects",
    exact: true,
  });
  await expect(projectsLink).toHaveAttribute("href", `/?term=${historicalTerm}#projects`);
});

test("section navigation exposes active location for initial and changed hashes", async ({
  page,
}) => {
  await page.goto(`/?term=${historicalTerm}#projects`);
  const navigation = await openPublicNavigation(page);
  const documentsLink = navigation.getByRole("link", { name: "Documents", exact: true });
  await documentsLink.click();
  await expect(page).toHaveURL(/#documents$/);
  const activeNavigation = await openPublicNavigation(page);
  await expect(
    activeNavigation.getByRole("link", { name: "Documents", exact: true }),
  ).toHaveAttribute("aria-current", "location");
  await expect(
    activeNavigation.getByRole("link", { name: "Projects", exact: true }),
  ).not.toHaveAttribute("aria-current", "location");
});

test("unknown terms return 404 and multi-valued terms explain the current publication", async ({
  page,
}) => {
  const response = await page.goto("/?term=unknown");
  expect(response?.status()).toBe(404);
  await expect(page.locator("#hero[data-term]")).toHaveCount(0);
  for (const query of [`?term=${historicalTerm}&term=${currentTerm}`]) {
    await page.goto(`/${query}`);
    await expect(page.locator(".public-term-status")).toContainText(
      "That link names more than one semester",
    );
    await expect(
      page
        .locator("header.public-site-header:not(.public-navigation-fallback) .term-selector")
        .getByRole("button", { name: /2026-2027|first semester/i }),
    ).toBeVisible();
    for (const id of sectionIds) {
      await expect(page.locator(`#${id}`).first()).toHaveAttribute("data-term", currentTerm);
    }
  }
});

test("semester selector listbox is labeled and preserves the current hash", async ({ page }) => {
  await page.goto(`/?term=${historicalTerm}#documents`);
  const selector = page
    .locator("header.public-site-header:not(.public-navigation-fallback) .term-selector")
    .getByRole("button", { name: /semester/i });
  await expect(selector).toBeVisible();
  await expect(selector).toHaveAttribute("aria-haspopup", "listbox");
  await selector.click();
  const listbox = page.getByRole("listbox", { name: /semester/i });
  await expect(listbox).toBeVisible();
  await expect(listbox.getByRole("option")).toHaveCount(3);
  await expect(listbox.locator("[aria-selected='true']")).toHaveCount(1);
  await listbox.getByRole("option", { name: /first semester/i }).click();
  await expect(page).toHaveURL(new RegExp(`term=${currentTerm}#documents$`));
  await expect(selector).toHaveAccessibleName(/2026-2027|first semester/i);
});

test("Escape with the mobile menu closed preserves the current focus", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/");
  const menuTrigger = page.locator(".public-menu-trigger");
  const actionButton = page.getByRole("link", {
    name: "All events",
    exact: true,
  });
  await expect(menuTrigger).toHaveAttribute("aria-expanded", "false");
  await actionButton.focus();
  await page.keyboard.press("Escape");
  await expect(actionButton).toBeFocused();
  await expect(menuTrigger).not.toBeFocused();
});

test("semester selector exposes a labelled trigger and controlled listbox", async ({ page }) => {
  await page.goto("/");
  const selector = page
    .locator("header.public-site-header:not(.public-navigation-fallback) .term-selector")
    .getByRole("button", { name: /semester/i });
  await expect(selector).toHaveAccessibleName(/2026-2027|first semester/i);
  await expect(selector).toHaveAttribute("aria-haspopup", "listbox");
  const listboxId = await selector.getAttribute("aria-controls");
  expect(listboxId).toBeTruthy();

  await selector.click();
  const listbox = page.locator(`#${listboxId}`);
  await expect(listbox).toHaveAttribute("role", "listbox");
  await expect(listbox).toBeVisible();
  await expect(listbox).toHaveAccessibleName(/semester/i);
  await expect(listbox.getByRole("option")).toHaveCount(3);
});

test("SSR navigation fallback is branded, stable, and keeps canonical root section links", async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  try {
    for (const url of ["/", `/?term=${historicalTerm}#projects`]) {
      await page.goto(url);
      const fallback = page.locator("header.public-navigation-fallback");
      await expect(fallback).toBeVisible();
      await expect(fallback).toHaveAttribute("aria-busy", "true");
      await expect(fallback.locator("svg[data-fte-mark='decorative']")).toBeVisible();
      await expect(
        fallback.getByRole("link", { name: "FTE SSC Student Portal home" }),
      ).toBeVisible();
      await expect(fallback).toContainText("Loading portal navigation");
      await expect(fallback.locator("select")).toHaveCount(0);
      await expect(
        fallback.getByRole("link", { name: "Admin login", exact: true }),
      ).toHaveAttribute("href", "/access");
      const fallbackNavigation = fallback.locator("nav[aria-label='Public']");
      await expect(fallbackNavigation).toBeVisible();
      for (const id of sectionIds) {
        const label =
          id === "funds"
            ? "Finance"
            : id === "officers"
              ? "Officers"
              : id[0].toUpperCase() + id.slice(1);
        const link = fallbackNavigation.getByRole("link", {
          name: label,
          exact: true,
        });
        await expect(link).toBeVisible();
        await expect(link).toHaveAttribute(
          "href",
          `/?term=${url.includes(historicalTerm) ? historicalTerm : currentTerm}#${id}`,
        );
      }
      const box = await fallback.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(72);
      expect(box?.height ?? 0).toBeLessThanOrEqual(73);
    }
  } finally {
    await context.close();
  }
});

test("motto is visibly rendered as part of the footer hierarchy", async ({ page }) => {
  await page.goto("/");
  const motto = page.locator(".public-footer-statement");
  await expect(motto).toBeVisible();
  const box = await motto.boundingBox();
  expect(box?.width ?? 0).toBeGreaterThan(120);
  expect(box?.height ?? 0).toBeGreaterThan(12);
});

test("footer motto resets inherited pill styling and preserves authored casing", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto(`/?term=${currentTerm}`);
  const motto = page.locator(".public-footer-statement");
  // The statement has one sentence per line, so assert each line.
  await expect(motto).toContainText("Transparency creates trust.");
  await expect(motto).toContainText("Accountability builds leadership.");
  await expect(motto).toHaveCSS("text-transform", "none");
  await expect(motto).toHaveCSS("border-radius", "0px");
  await expect(motto).toHaveCSS("border-top-width", "0px");
  await expect(motto).toHaveCSS("border-right-width", "0px");
  await expect(motto).toHaveCSS("border-bottom-width", "0px");
  await expect(motto).toHaveCSS("border-left-width", "0px");
  const verticalPadding = await motto.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      top: parseFloat(style.paddingTop),
      bottom: parseFloat(style.paddingBottom),
    };
  });
  expect(verticalPadding.top).toBe(0);
  // Nothing clips the lines, so they need no spare room for descenders.
  expect(verticalPadding.bottom).toBe(0);
  for (const line of [motto, ...(await motto.locator(":scope > span").all())])
    await expect(line).toHaveCSS("overflow", "visible");
  await expect(motto).toHaveCSS("padding-right", "0px");
  await expect(motto).toHaveCSS("padding-left", "0px");
});

test("public hero keeps the official Strong Blue token", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto(`/?term=${currentTerm}`);
  await expect(page.locator("[data-hero-section]")).toBeVisible();
  const strongBlue = await page
    .locator("html")
    .evaluate((element) => getComputedStyle(element).getPropertyValue("--public-electric").trim());
  expect(strongBlue).toBe("#005ad4");
});

test.describe("Hero and access contract", () => {
  // Residual r33: access is wired (access-entry.tsx:178-185), administrator-only, with no role tabs.
  test("access remains wired and administrator-only", async ({ page }) => {
    await page.goto("/access");

    await expect(
      page.getByRole("heading", { name: "Admin sign in", exact: true, level: 1 }),
    ).toBeVisible();
    await expect(page.locator(".public-access-form-notice")).toContainText(
      "Forgot your password? Ask your council's tech lead.",
    );
    await expect(page.getByRole("tab", { name: "Officer", exact: true })).toHaveCount(0);
    await expect(page.getByText(/officer workspace/i)).toHaveCount(0);
    await expect(page.getByText(/feu|feutech/i)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeEnabled();
  });
});

test.describe("Editorial chapters spending explorer", () => {
  test("mobile spending explorer exposes every receipt and filters categories", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 393, height: 800 });
    await page.goto(`/?term=${currentTerm}#funds`);
    await page.getByRole("button", { name: "All spending (13)", exact: true }).click();
    const evidence = page.locator("#funds-explorer-transactions-list");
    await expect(page.locator("#funds-explorer-dialog")).toBeVisible();
    await expect(evidence.locator("[data-funds-transaction]")).toHaveCount(13);
    await page
      .locator("#funds-explorer-dialog")
      .getByRole("combobox", { name: "Filter spending by category" })
      .selectOption("Student support");
    await expect(evidence.locator("[data-funds-transaction]")).toHaveCount(3);
  });
});

test("public loading and error boundaries do not nest a second main landmark", () => {
  for (const file of ["app/(public)/loading.tsx", "app/(public)/error.tsx"]) {
    const source = readFileSync(resolve(process.cwd(), file), "utf8");
    expect(source).not.toMatch(/<main\b/);
    if (file.endsWith("loading.tsx")) {
      expect(source).toContain("<RouteLoadingFallback />");
      const fallback = readFileSync(
        resolve(process.cwd(), "src/components/public/route-pending-overlay.tsx"),
        "utf8",
      );
      expect(fallback).not.toMatch(/<main\b/);
    } else {
      expect(source).toMatch(/<div className="main-content"/);
    }
  }
});

test("legacy redirects and admin pages keep the viewport width", async ({ page }) => {
  await page.goto("/funds");
  await expect(page).toHaveURL(/\/#funds$/);
  await expect(page.locator("#funds")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    await page.evaluate(() => window.innerWidth),
  );

  expect(await adminLogin(page)).toBe(true);
  await expect(page.getByRole("heading", { name: "Dashboard", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    await page.evaluate(() => window.innerWidth),
  );
});

test("mobile disclosure closes on Escape, link activation, and desktop resize", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/");
  const trigger = page.getByRole("button", { name: "Menu", exact: true });
  const menuPanel = page.locator("[data-public-menu]");

  await trigger.click();
  await expect(menuPanel).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menuPanel).toBeHidden();
  await expect(trigger).toBeFocused();

  await trigger.click();
  await menuPanel.getByRole("link", { name: "Documents", exact: true }).click();
  await expect(menuPanel).toBeHidden();

  await page.goto("/");
  await trigger.click();
  await expect(menuPanel).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 800 });
  await expect(menuPanel).toBeHidden();
});

test.describe("responsive public shell", () => {
  for (const project of ["mobile-320", "mobile-393"]) {
    test(`${project} keeps the public page within the viewport`, async ({ page }) => {
      await page.setViewportSize({ width: project === "mobile-320" ? 320 : 393, height: 800 });
      await page.goto("/");
      await expect(
        page
          .locator("header.public-site-header:not(.public-navigation-fallback) .term-selector")
          .getByRole("button", { name: /semester/i }),
      ).toBeVisible();
      await expect(page.getByRole("button", { name: "Menu", exact: true })).toBeVisible();
      const menu = page.getByRole("button", { name: "Menu", exact: true });
      await menu.click();
      const menuPanel = page.locator("[data-public-menu]");
      await expect(menuPanel).toBeVisible();
      for (const name of ["Finance", "Projects", "Officers", "Documents"]) {
        await expect(menuPanel.getByRole("link", { name, exact: true })).toBeVisible();
      }
      // Round 2 lane F: council access is a popup button, not a section link.
      await expect(
        menuPanel.getByRole("button", { name: "Admin login", exact: true }),
      ).toBeVisible();
      await expect(page.locator("html")).toHaveCSS("overflow-x", "hidden");
      const overflowing = await page.evaluate(() =>
        Array.from(document.querySelectorAll("body *"))
          .map((element) => {
            const rect = element.getBoundingClientRect();
            let right = rect.right;
            for (
              let parent = element.parentElement;
              parent && parent !== document.body;
              parent = parent.parentElement
            ) {
              if (/hidden|clip|auto|scroll/.test(getComputedStyle(parent).overflowX)) {
                right = Math.min(right, parent.getBoundingClientRect().right);
              }
            }
            return { name: element.tagName + "." + element.className, right, width: rect.width };
          })
          .filter((element) => element.width > 0 && element.right > innerWidth + 1)
          .slice(0, 10),
      );
      expect(overflowing).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        await page.evaluate(() => window.innerWidth),
      );
      // Round 2 lane F: the admin entry is a popup button — include it in the
      // 44px touch-target sweep with the menu links.
      for (const target of await menuPanel.locator("a, button").all()) {
        await expect
          .poll(async () => (await target.boundingBox())?.width ?? 0)
          .toBeGreaterThanOrEqual(44);
        await expect
          .poll(async () => (await target.boundingBox())?.height ?? 0)
          .toBeGreaterThanOrEqual(44);
      }
    });
  }
});

test("desktop header stays fixed and reduced motion keeps the hero static", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(
    page.locator("header.public-site-header:not(.public-navigation-fallback)"),
  ).toHaveCSS("position", "fixed");
  await expect(page.locator(".project-showcase-image img").first()).toHaveCSS(
    "transition-duration",
    "0s",
  );
  await expect(page.locator("html")).toHaveCSS("scroll-behavior", "auto");
});

test("print keeps header term context while removing floating public controls", async ({
  page,
}) => {
  await page.goto(`/?term=${historicalTerm}`);
  await page.emulateMedia({ media: "print" });
  await expect(
    page.locator("header.public-site-header:not(.public-navigation-fallback)"),
  ).toHaveCSS("position", "static");
  await expect(
    page
      .locator("header.public-site-header:not(.public-navigation-fallback) .term-context")
      .getByText("Past term", { exact: true }),
  ).toBeVisible();
  await expect(page.locator(".public-menu-trigger")).toHaveCSS("display", "none");
  await expect(page.locator("[data-hero-section]")).toBeVisible();
});
