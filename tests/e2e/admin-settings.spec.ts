import { expect, test, type Locator, type Page } from "@playwright/test";
import { selectSettingsTab, revealSettingsField } from "./helpers/settings-tabs";

test.use({ trace: "off", screenshot: "off", video: "off" });
test.describe.configure({ retries: 0, mode: "serial" });

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3002";
const defaultSections =
  '["hero","services","projects","funds","documents","officers","announcements"]';

const DEFAULT_STATEMENT = {
  line1: "Transparency creates",
  line2: "trust.",
  line3: "Accountability builds",
  line4: "leadership.",
} as const;

const LINE_LABELS = {
  line1: "Footer statement line 1",
  line2: "Footer statement line 2",
  line3: "Footer statement line 3",
  line4: "Footer statement line 4",
} as const;

type StatementLines = { line1: string; line2: string; line3: string; line4: string };

async function signIn(page: Page) {
  const helperUrl = new URL("./helpers/admin-login.mjs", import.meta.url);
  const helper = (await import(helperUrl.href)) as {
    adminLogin: (page: Page, base: string) => Promise<boolean>;
  };
  expect(await helper.adminLogin(page, baseURL)).toBe(true);
  await page.goto("/admin/settings");
  await expect(
    page.getByRole("heading", { level: 1, name: "Settings", exact: true }),
  ).toBeVisible();
}

async function saveChanges(page: Page) {
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(
    page.locator(".admin-kit-toast").filter({ hasText: "Saved in test mode" }).last(),
  ).toBeVisible();
}

async function readStatementLines(page: Page): Promise<StatementLines> {
  const [line1, line2, line3, line4] = await Promise.all([
    page.getByLabel(LINE_LABELS.line1).inputValue(),
    page.getByLabel(LINE_LABELS.line2).inputValue(),
    page.getByLabel(LINE_LABELS.line3).inputValue(),
    page.getByLabel(LINE_LABELS.line4).inputValue(),
  ]);
  return { line1, line2, line3, line4 };
}

async function restoreStatementLines(page: Page, original: StatementLines) {
  await selectSettingsTab(page, "Footer");
  const current = await readStatementLines(page);
  let dirty = false;
  for (const key of ["line1", "line2", "line3", "line4"] as const) {
    if (current[key] !== original[key]) {
      await page.getByLabel(LINE_LABELS[key]).fill(original[key]);
      dirty = true;
    }
  }
  if (dirty) await saveChanges(page);
}

async function resetAllSettings(page: Page) {
  await page.goto("/admin/settings");
  await expect(
    page.getByRole("heading", { level: 1, name: "Settings", exact: true }),
  ).toBeVisible();
  const [headline, lines, sections, showAnnouncements] = await Promise.all([
    page.getByLabel("Big headline").inputValue(),
    readStatementLines(page),
    page.locator('input[name="sections"]').inputValue(),
    page.locator('input[name="showAnnouncements"]').inputValue(),
  ]);
  if (
    headline === "What your council is working on" &&
    lines.line1 === DEFAULT_STATEMENT.line1 &&
    lines.line2 === DEFAULT_STATEMENT.line2 &&
    lines.line3 === DEFAULT_STATEMENT.line3 &&
    lines.line4 === DEFAULT_STATEMENT.line4 &&
    sections === defaultSections &&
    showAnnouncements === "true"
  )
    return;
  await selectSettingsTab(page, "History");
  await page.getByRole("button", { name: "Reset public homepage & lists", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Reset public homepage & lists?" })
    .getByRole("button", { name: "Reset public homepage & lists", exact: true })
    .click();
  await saveChanges(page);
  await page.reload();
  await selectSettingsTab(page, "Homepage");
}

function announcementsRow(page: Page): Locator {
  return page.locator(".admin-settings-section-row", { hasText: "Change in Announcements" });
}

type SettingsSnapshot = {
  text: Record<string, string>;
  footerQuote: string;
  sections: string[];
  showAnnouncements: boolean;
  showEvents: boolean;
};

async function snapshotSettings(page: Page): Promise<SettingsSnapshot> {
  return page.locator(".admin-settings-form").evaluate((form) => ({
    text: Object.fromEntries(
      Array.from(
        form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
          'input[type="text"][name], textarea[name]',
        ),
      ).map((input) => [input.name, input.value]),
    ),
    footerQuote: form.querySelector<HTMLInputElement>('input[name="footerQuote"]')!.value,
    sections: JSON.parse(form.querySelector<HTMLInputElement>('input[name="sections"]')!.value),
    showAnnouncements: form.querySelector<HTMLInputElement>("#settings-showAnnouncements")!.checked,
    showEvents: form.querySelector<HTMLInputElement>("#settings-showEvents")!.checked,
  }));
}

async function restoreSettings(page: Page, snapshot: SettingsSnapshot) {
  await page.goto("/admin/settings");
  await expect(page.locator(".admin-settings-form")).toBeVisible();
  for (const [name, value] of Object.entries(snapshot.text)) {
    const field = page.locator(`[name="${name}"]`);
    if ((await field.inputValue()) !== value) {
      await revealSettingsField(page, name);
      await field.fill(value);
    }
  }
  await selectSettingsTab(page, "Homepage");
  await page
    .getByLabel("Show the announcement on the homepage")
    .setChecked(snapshot.showAnnouncements);
  await page.getByLabel("Show events in the homepage hero").setChecked(snapshot.showEvents);
  for (const section of ["services", "projects", "funds", "documents", "officers"]) {
    await page
      .locator(`#settings-section-${section}`)
      .setChecked(snapshot.sections.includes(section));
  }
  for (let target = 1; target < snapshot.sections.length; target++) {
    const section = snapshot.sections[target]!;
    let current: string[] = JSON.parse(await page.locator('input[name="sections"]').inputValue());
    while (current.indexOf(section) > target) {
      const labels: Record<string, string> = {
        services: "Student services",
        projects: "Projects",
        funds: "Finances",
        documents: "Documents",
        officers: "Officers",
        announcements: "Announcements",
      };
      await page.getByRole("button", { name: `Move ${labels[section]} up`, exact: true }).click();
      current = JSON.parse(await page.locator('input[name="sections"]').inputValue());
    }
  }
  if (await page.locator(".admin-settings-savebar").count()) await saveChanges(page);
  expect(await snapshotSettings(page)).toEqual(snapshot);
}

async function counterToLabelGap(page: Page, counterId: string, labelFor: string): Promise<number> {
  const counter = page.locator(`#${counterId}`);
  const field = page
    .locator(".admin-settings-field")
    .filter({ has: page.locator(`label[for="${labelFor}"]`) });
  await counter.scrollIntoViewIfNeeded();
  const counterBox = await counter.boundingBox();
  const labelBox = await field.boundingBox();
  expect(counterBox, `counter ${counterId} visible`).not.toBeNull();
  expect(labelBox, `label ${labelFor} visible`).not.toBeNull();
  return (labelBox?.y ?? 0) - ((counterBox?.y ?? 0) + (counterBox?.height ?? 0));
}

async function expectPublicStatement(page: Page, lines: StatementLines) {
  const statement = page.locator("footer.public-footer .public-footer-statement");
  await expect(statement).toBeVisible();
  await expect(statement).toHaveAttribute(
    "aria-label",
    `${lines.line1} ${lines.line2} ${lines.line3} ${lines.line4}`,
  );
  const sentences = statement.locator(":scope > span");
  await expect(sentences).toHaveText([
    `${lines.line1} ${lines.line2}`,
    `${lines.line3} ${lines.line4}`,
  ]);
  await expect(statement.locator("em")).toHaveText([lines.line2, lines.line4]);
  await expect(statement).toHaveCSS("text-align", "start");
  // Each pair of lines is one sentence on its own row.
  const displays = await sentences.evaluateAll((elements) =>
    elements.map((element) => getComputedStyle(element).display),
  );
  expect(displays).toEqual(["block", "block"]);
  const fragments = await statement.evaluate((element) => {
    const rows: { text: string; y: number }[] = [];
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node) {
      const text = (node.textContent ?? "").trim();
      if (text) {
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const rect of Array.from(range.getClientRects())) {
          rows.push({ text, y: rect.y + rect.height / 2 });
        }
      }
      node = walker.nextNode();
    }
    return rows.sort((a, b) => a.y - b.y);
  });
  const visualLines: { text: string; y: number }[] = [];
  for (const row of fragments) {
    if (!visualLines.some((line) => line.text === row.text)) visualLines.push(row);
  }
  expect(
    visualLines.map((line) => line.text),
    "statement shows its four parts in reading order",
  ).toEqual([lines.line1, lines.line2, lines.line3, lines.line4]);
  const [first, second, third, fourth] = visualLines.map((line) => line.y);
  expect(second!, "the second sentence starts below the first").toBeLessThan(third!);
  expect(first!).toBeLessThanOrEqual(second!);
  expect(third!).toBeLessThanOrEqual(fourth!);
}

test("settings announcement control, history, spacing and save flows", async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page);
  const original = await snapshotSettings(page);
  // Reset is tested only against the synthetic fixture's legacy quote; never
  // overwrite a custom quote that this editor no longer exposes for cleanup.
  expect(original.footerQuote).toBe(
    "Transparency Creates Trust. Accountability Builds Leadership.",
  );
  const originalViewport = page.viewportSize()!;
  try {
    await resetAllSettings(page);

    await test.step("page shell: one h1, one announcement switch, no legacy copy", async () => {
      await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
      await expect(page.locator(".admin-settings-savebar")).toHaveCount(0);
      await expect(page.getByLabel("Show the announcement on the homepage")).toBeVisible();
      await expect(page.getByLabel("Show custom announcement")).toHaveCount(0);
      await expect(page.getByLabel("Show Announcements", { exact: true })).toHaveCount(0);
      await expect(page.getByLabel("Footer quote")).toHaveCount(0);
      await expect(page.locator(".admin-settings .adm-help-tip")).toHaveCount(0);
      await expect(page.getByText("Shows this section only when", { exact: false })).toHaveCount(0);
      await expect(
        page.getByText("Includes this section in the homepage order.", { exact: false }),
      ).toHaveCount(0);
      await expect(page.getByText("(preview)", { exact: false })).toHaveCount(0);
      await expect(page.locator('input[name="announcementCount"]')).toHaveCount(0);
      await expect(page.getByLabel("Footer quote")).toHaveCount(0);
      await selectSettingsTab(page, "Footer");
      await expect(page.getByRole("heading", { name: "Footer statement" })).toBeVisible();
    });

    await test.step("footer statement block groups four inputs in two pairs with a live preview", async () => {
      await selectSettingsTab(page, "Footer");
      const card = page.locator(".admin-settings-footer-card");
      await expect(card.getByText("Footer statement", { exact: true })).toBeVisible();
      await expect(card.getByText("First sentence", { exact: true })).toBeVisible();
      await expect(card.getByText("Second sentence", { exact: true })).toBeVisible();
      const preview = card.locator(".admin-settings-footer-preview");
      await expect(preview).toContainText("Transparency creates");
      await expect(preview).toContainText("leadership.");
      await page.getByLabel(LINE_LABELS.line4).fill("service.");
      await expect(preview).toContainText("service.");
      await expect(preview).not.toContainText("leadership.");
      await page.getByRole("button", { name: "Discard", exact: true }).click();
      await page
        .getByRole("dialog", { name: "Discard unsaved changes?" })
        .getByRole("button", { name: "Discard", exact: true })
        .click();
      await expect(page.getByLabel(LINE_LABELS.line4)).toHaveValue(DEFAULT_STATEMENT.line4);
      await expect(preview).toContainText("leadership.");
    });

    await test.step("counter to next-label spacing is the kit field gap at phone and desktop", async () => {
      await selectSettingsTab(page, "Homepage");
      await page.getByLabel("Big headline").fill("x".repeat(224));
      for (const width of [390, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        const gap = await counterToLabelGap(
          page,
          "settings-heroHeadline-count",
          "settings-heroCopy",
        );
        const fieldGap = await page
          .locator("#homepage-hero .admin-settings-fields")
          .evaluate((element) => Number.parseFloat(getComputedStyle(element).rowGap));
        expect(fieldGap).toBe(20);
        const headline = await page.getByLabel("Big headline").boundingBox();
        const introduction = await page.getByLabel("Short introduction").boundingBox();
        expect(headline).not.toBeNull();
        expect(introduction).not.toBeNull();
        expect(Math.abs(headline!.width - introduction!.width)).toBeLessThanOrEqual(1);
        const counter = await page.locator("#settings-heroHeadline-count").boundingBox();
        expect(counter).not.toBeNull();
        expect(
          Math.abs(counter!.x + counter!.width - headline!.x - headline!.width),
        ).toBeLessThanOrEqual(1);
        expect(
          Math.abs(
            gap -
              fieldGap -
              (await page
                .locator("#homepage-hero .admin-settings-reset-field")
                .first()
                .evaluate(
                  (element) =>
                    element.getBoundingClientRect().height +
                    parseFloat(getComputedStyle(element).marginTop),
                )),
          ),
          `counter gap follows the kit field gap at ${width}px`,
        ).toBeLessThanOrEqual(0.5);
      }
      await page.setViewportSize(originalViewport);
    });

    await test.step("waiting note shows for starting text and hides after editing the title", async () => {
      await page.getByLabel("Big headline").fill(original.text.heroHeadline);
      const note = "Add your own announcement title or message to show it.";
      await expect(page.getByLabel("Show the announcement on the homepage")).toBeChecked();
      await expect(page.getByText(note, { exact: true })).toBeVisible();
      await page.getByLabel("Announcement title").fill("Caravan schedule is out");
      await expect(page.getByText(note, { exact: true })).toHaveCount(0);
      await expect(
        page.getByText("Shown on the public homepage after saving.", { exact: true }),
      ).toBeVisible();
      await page.getByRole("button", { name: "Discard", exact: true }).click();
      await page
        .getByRole("dialog", { name: "Discard unsaved changes?" })
        .getByRole("button", { name: "Discard", exact: true })
        .click();
      await expect(page.getByLabel("Announcement title")).toHaveValue("Council announcements");
      await expect(page.getByText(note, { exact: true })).toBeVisible();
      await expect(page.locator(".admin-settings-savebar")).toHaveCount(0);
    });

    await test.step("one switch turns the announcement off and on; sections keep it", async () => {
      const sectionsInput = page.locator('input[name="sections"]');
      const row = announcementsRow(page);
      await expect(row.getByText("Awaiting text", { exact: true })).toBeVisible();
      await page.getByLabel("Show the announcement on the homepage").uncheck();
      await expect(page.locator('input[name="showAnnouncements"]')).toHaveValue("false");
      await expect(sectionsInput).toHaveValue(defaultSections);
      await saveChanges(page);
      await page.reload();
      await expect(page.locator('input[name="showAnnouncements"]')).toHaveValue("false");
      await expect(sectionsInput).toHaveValue(defaultSections);
      await expect(announcementsRow(page).getByText("Hidden", { exact: true })).toBeVisible();
      await expect(announcementsRow(page).getByRole("switch")).toHaveCount(0);
      await page.getByLabel("Show the announcement on the homepage").check();
      await saveChanges(page);
      await page.reload();
      await expect(page.locator('input[name="showAnnouncements"]')).toHaveValue("true");
      await expect(
        announcementsRow(page).getByText("Awaiting text", { exact: true }),
      ).toBeVisible();
      await expect(
        announcementsRow(page).getByRole("button", { name: "Change in Announcements" }),
      ).toBeVisible();
    });

    await test.step("change-in-announcements focuses the single switch", async () => {
      await announcementsRow(page).getByRole("button", { name: "Change in Announcements" }).click();
      await expect(page.getByLabel("Show the announcement on the homepage")).toBeFocused();
    });

    await test.step("history names the changed fields and offers the full list", async () => {
      await page.getByLabel("Big headline").fill("Open governance, for every student.");
      await selectSettingsTab(page, "Footer");
      await page.getByLabel(LINE_LABELS.line4).fill("service.");
      await saveChanges(page);
      await page.reload();
      await selectSettingsTab(page, "History");
      const newest = page.locator(".admin-settings-audit-list > li").first();
      await expect(newest).toContainText("admin changed Big headline, Footer statement line 4");
      const toggle = page.getByRole("button", { name: /^Show all \(\d+\)$/ });
      if ((await toggle.count()) > 0) {
        await expect(toggle).toHaveAttribute("aria-expanded", "false");
        await toggle.click();
        await expect(page.getByRole("button", { name: "Show less" })).toHaveAttribute(
          "aria-expanded",
          "true",
        );
        await expect(page.locator(".admin-settings-audit-list > li").last()).toBeVisible();
        await page.getByRole("button", { name: "Show less" }).click();
        await expect(page.locator(".admin-settings-audit-list > li").nth(5)).toHaveCount(0);
      }
    });

    await test.step("fit the settings form from phone to desktop", async () => {
      for (const width of [320, 390, 768, 1024, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        );
        expect(overflow, `horizontal overflow at ${width}px`).toBeLessThanOrEqual(1);
      }
      await page.setViewportSize(originalViewport);
    });

    await test.step("save once through a single server action with a loading state", async () => {
      await selectSettingsTab(page, "Homepage");
      await page.getByLabel("Projects section heading (homepage)").fill("Council initiatives");
      let actionPosts = 0;
      let signalActionStarted: () => void = () => undefined;
      let continueAction: () => void = () => undefined;
      const actionStarted = new Promise<void>((resolve) => {
        signalActionStarted = resolve;
      });
      const actionGate = new Promise<void>((resolve) => {
        continueAction = resolve;
      });
      page.on("request", (request) => {
        if (request.method() === "POST" && new URL(request.url()).pathname === "/admin/settings")
          actionPosts += 1;
      });
      await page.route("**/admin/settings{,?*}", async (route) => {
        if (route.request().method() === "POST") {
          signalActionStarted();
          await actionGate;
        }
        await route.continue();
      });
      const save = page.getByRole("button", { name: "Save changes", exact: true }).click();
      await actionStarted;
      await expect(page.getByRole("button", { name: "Save changes", exact: true })).toHaveAttribute(
        "aria-busy",
        "true",
      );
      await page.screenshot({ path: "tmp/admin-loop/shots-SET/saving-1440-light.png" });
      continueAction();
      await save;
      await expect(
        page.locator(".admin-kit-toast").filter({ hasText: "Saved in test mode" }).last(),
      ).toBeVisible();
      await page.unroute("**/admin/settings{,?*}");
      expect(actionPosts).toBe(1);
      await page.reload();
      await expect(page.getByLabel("Projects section heading (homepage)")).toHaveValue(
        "Council initiatives",
      );
    });

    await test.step("validation errors summarise and focus the field", async () => {
      await page.getByLabel("Big headline").fill("x".repeat(281));
      await page.getByRole("button", { name: "Save changes", exact: true }).click();
      await expect(
        page.getByText("Use no more than 280 characters.", { exact: true }).first(),
      ).toBeVisible();
      await expect(page.getByLabel("Big headline")).toBeFocused();
      await page.getByRole("button", { name: "Discard", exact: true }).click();
      await page
        .getByRole("dialog", { name: "Discard unsaved changes?" })
        .getByRole("button", { name: "Discard", exact: true })
        .click();
    });

    await test.step("axe passes on the footer statement block at desktop", async () => {
      await selectSettingsTab(page, "Footer");
      const { AxeBuilder } = await import("@axe-core/playwright");
      const audit = await new AxeBuilder({ page })
        .include(".admin-settings-footer-card")
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();
      expect(audit.violations).toEqual([]);
    });

    await test.step("restore the sandbox to defaults", async () => {
      await resetAllSettings(page);
      await selectSettingsTab(page, "History");
      const newest = page.locator(".admin-settings-audit-list > li").first();
      if ((await newest.count()) > 0) {
        await expect(newest).toContainText(
          /admin (reset all settings to their starting values|changed|saved settings)/,
        );
      }
    });
  } finally {
    await restoreSettings(page, original);
  }
});

test("footer statement publishes to the public footer and the audit", async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page);
  const original = await readStatementLines(page);

  try {
    await test.step("default settings show four centred lines with accents", async () => {
      await restoreStatementLines(page, {
        line1: DEFAULT_STATEMENT.line1,
        line2: DEFAULT_STATEMENT.line2,
        line3: DEFAULT_STATEMENT.line3,
        line4: DEFAULT_STATEMENT.line4,
      });
      await page.goto("/");
      await expectPublicStatement(page, { ...DEFAULT_STATEMENT });
    });

    await test.step("no overflow from phone to desktop", async () => {
      for (const width of [320, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await expect(page.locator("footer.public-footer .public-footer-statement")).toBeVisible();
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        );
        expect(overflow, `public footer overflow at ${width}px`).toBeLessThanOrEqual(1);
      }
      await page.setViewportSize({ width: 1440, height: 900 });
    });

    await test.step("axe passes on the public footer at phone width", async () => {
      await page.setViewportSize({ width: 390, height: 900 });
      const { AxeBuilder } = await import("@axe-core/playwright");
      const audit = await new AxeBuilder({ page })
        .include("footer.public-footer")
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();
      expect(audit.violations).toEqual([]);
      await page.setViewportSize({ width: 1440, height: 900 });
    });

    await test.step("changing line 4 updates the public footer and the audit", async () => {
      await page.goto("/admin/settings");
      await expect(
        page.getByRole("heading", { level: 1, name: "Settings", exact: true }),
      ).toBeVisible();
      await selectSettingsTab(page, "Footer");
      await page.getByLabel(LINE_LABELS.line4).fill("service.");
      await saveChanges(page);
      await page.goto("/");
      await expectPublicStatement(page, { ...DEFAULT_STATEMENT, line4: "service." });
      await page.goto("/admin/settings");
      await expect(
        page.getByRole("heading", { level: 1, name: "Settings", exact: true }),
      ).toBeVisible();
      await selectSettingsTab(page, "History");
      const newest = page.locator(".admin-settings-audit-list > li").first();
      await expect(newest).toContainText("Footer statement line 4");
    });
  } finally {
    await page.goto("/admin/settings");
    await expect(
      page.getByRole("heading", { level: 1, name: "Settings", exact: true }),
    ).toBeVisible();
    await restoreStatementLines(page, original);
  }
});

test("footer statement refuses empty lines and stale versions", async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page);
  const original = await readStatementLines(page);

  try {
    await test.step("an empty line is refused with a field error and no save", async () => {
      await selectSettingsTab(page, "Footer");
      let actionPosts = 0;
      page.on("request", (request) => {
        if (request.method() === "POST" && new URL(request.url()).pathname === "/admin/settings")
          actionPosts += 1;
      });
      await page.getByLabel(LINE_LABELS.line4).fill("");
      await page.getByRole("button", { name: "Save changes", exact: true }).click();
      await expect(page.getByText("Enter text for this line.", { exact: true })).toBeVisible();
      expect(actionPosts).toBe(0);
      await expect(page.locator(".admin-settings-savebar")).toHaveCount(1);
      await page.getByRole("button", { name: "Discard", exact: true }).click();
      await page
        .getByRole("dialog", { name: "Discard unsaved changes?" })
        .getByRole("button", { name: "Discard", exact: true })
        .click();
      await expect(page.getByLabel(LINE_LABELS.line4)).toHaveValue(original.line4);
    });

    await test.step("a stale version is refused and the draft is kept", async () => {
      const second = await page.context().newPage();
      try {
        await second.goto("/admin/settings");
        await expect(
          second.getByRole("heading", { level: 1, name: "Settings", exact: true }),
        ).toBeVisible();
        await selectSettingsTab(second, "Footer");
        await second.getByLabel(LINE_LABELS.line1).fill(`${original.line1} edited`);
        await second.getByRole("button", { name: "Save changes", exact: true }).click();
        await expect(
          second.locator(".admin-kit-toast").filter({ hasText: "Saved in test mode" }).last(),
        ).toBeVisible();

        await page.getByLabel(LINE_LABELS.line4).fill("service.");
        await page.getByRole("button", { name: "Save changes", exact: true }).click();
        await expect(
          page.locator(".admin-kit-toast").filter({ hasText: "This item changed" }).last(),
        ).toBeVisible();
        await expect(
          page.getByText("This item changed. Reload and review before saving.", { exact: true }),
        ).toBeVisible();
        await expect(page.getByLabel(LINE_LABELS.line4)).toHaveValue("service.");
        await page.getByRole("button", { name: "Reload", exact: true }).click();
        await expect(
          page.getByRole("heading", { level: 1, name: "Settings", exact: true }),
        ).toBeVisible();
        await expect(page.getByLabel(LINE_LABELS.line1)).toHaveValue(`${original.line1} edited`);
      } finally {
        await second.close();
      }
      // The outer finally restores the edited first line; no extra save here.
    });
  } finally {
    await page.goto("/admin/settings");
    await expect(
      page.getByRole("heading", { level: 1, name: "Settings", exact: true }),
    ).toBeVisible();
    await restoreStatementLines(page, original);
  }
});
