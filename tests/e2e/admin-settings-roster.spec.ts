import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import {
  previewRosterImport,
  type RosterImportRow,
  type RosterReference,
} from "../../src/domain/student-roster-import";
import { adminLogin, sandboxOrigin } from "./helpers/admin-login.mjs";

test.use({ trace: "off", screenshot: "off", video: "off" });

async function expectSingleActiveRoster(page: Page) {
  const activeRoster = page
    .getByRole("tabpanel", { name: "Student roster", exact: true })
    .getByRole("region", { name: "Student roster", exact: true });
  // Hidden streamed markup can coexist with the active roster.
  await expect(activeRoster).toBeVisible();
  await expect(page.getByRole("region", { name: "Student roster", exact: true })).toHaveCount(1);
  await expect(page.locator('section[aria-label="Student roster"]:visible')).toHaveCount(1);
  return activeRoster;
}

test("unauthenticated roster page redirects to access gate and roster API fails closed", async ({
  page,
  request,
}) => {
  await page.goto("/admin/settings/roster");
  await expect(page).not.toHaveURL(/\/admin\/settings\/roster/);
  await expect(page.locator(".admin-shell")).toHaveCount(0);
  await expect(page.locator('section[aria-label="Student roster"]')).toHaveCount(0);
  await expect(page.getByText("Verify and import students")).toHaveCount(0);
  await expect(
    page
      .getByRole("dialog", { name: "Admin sign in" })
      .or(page.locator("main .public-access-entry")),
  ).toBeVisible();

  const apiResponse = await request.post("/api/admin/settings/roster", {
    data: { action: "bootstrap" },
  });
  expect(apiResponse.status()).toBe(503);
  const headers = apiResponse.headers();
  expect(headers["cache-control"]).toContain("no-store");
  expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(await apiResponse.json()).toEqual({ error: "Student roster is unavailable." });
});

test("authenticated admin navigates from Settings to Student roster cleanly across desktop and mobile light/dark themes", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  expect(await adminLogin(page, sandboxOrigin)).toBe(true);
  await page.setViewportSize({ width: 1440, height: 900 });

  await page.goto("/admin/settings");
  await page.locator(".admin-shell").waitFor();
  await expect(
    page.getByRole("group", { name: "Public site settings", includeHidden: true }),
  ).toBeEnabled();

  const rosterTab = page.getByRole("tab", { name: "Student roster", exact: true });
  await rosterTab.click();
  await page.waitForURL(
    (url) => url.pathname === "/admin/settings" && url.searchParams.get("tab") === "roster",
  );
  await expect(rosterTab).toHaveAttribute("aria-selected", "true");
  const activeRoster = await expectSingleActiveRoster(page);
  await expect(
    page.getByRole("heading", { level: 2, name: "Student roster", exact: true }),
  ).toBeVisible();

  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  await expect(
    page.getByRole("heading", { level: 1, name: "Settings", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Open clearance setup", exact: true })).toHaveCount(
    0,
  );

  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await page.evaluate((value) => {
      localStorage.setItem("fte-ssc-theme", value);
      document.documentElement.dataset.theme = value;
      document.documentElement.style.colorScheme = value;
    }, theme);
    await page.reload();
    await expectSingleActiveRoster(page);
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);

    for (const viewport of [
      { label: "desktop", width: 1440, height: 900 },
      { label: "mobile", width: 393, height: 852 },
      { label: "narrow-mobile", width: 320, height: 800 },
    ] as const) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.evaluate(() => document.fonts.ready);
      await expectSingleActiveRoster(page);

      await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
      await expect(
        page.getByRole("heading", { level: 1, name: "Settings", exact: true }),
      ).toBeVisible();

      const backLink = page.getByRole("link", { name: "Back to settings", exact: true });
      await expect(backLink).toBeVisible();
      await expect(backLink).toHaveAttribute("href", "/admin/settings");

      const status = activeRoster.getByRole("status");
      await expect(status).toBeVisible();
      await expect(status).toContainText("Student roster management is not connected yet");

      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(
        overflow.scrollWidth,
        `horizontal overflow at ${viewport.label} (${viewport.width}x${viewport.height}) in ${theme} mode`,
      ).toBeLessThanOrEqual(overflow.innerWidth);

      const audit = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();
      expect(
        audit.violations,
        `axe violations at ${viewport.label} in ${theme} mode: ${JSON.stringify(
          audit.violations.map(
            (violation) =>
              `${violation.id}(${violation.impact}): ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`,
          ),
        )}`,
      ).toEqual([]);
    }
  }

  expect(errors).toEqual([]);
});

test("legacy settings subroutes land on their canonical Settings tab", async ({ page }) => {
  expect(await adminLogin(page, sandboxOrigin)).toBe(true);
  await page.setViewportSize({ width: 1440, height: 900 });

  const legacyRoutes = [
    {
      path: "/admin/settings/roster",
      tab: "Student roster",
      query: "roster",
    },
    {
      path: "/admin/settings/email",
      tab: "Email (SMTP)",
      query: "email",
      panel: () => page.locator("section#email-smtp"),
    },
    {
      path: "/admin/settings/accounts",
      tab: "Officer accounts",
      query: "accounts",
      panel: () => page.locator(".admin-accounts"),
    },
  ] as const;

  for (const route of legacyRoutes) {
    await page.goto(route.path);
    await page.waitForURL(
      (url) => url.pathname === "/admin/settings" && url.searchParams.get("tab") === route.query,
    );
    await expect(page).toHaveURL(
      (url) => url.pathname === "/admin/settings" && url.search === `?tab=${route.query}`,
    );
    await expect(page.getByRole("tab", { name: route.tab, exact: true })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    if (route.query === "roster") {
      await expectSingleActiveRoster(page);
    } else {
      await expect(route.panel()).toBeVisible();
    }
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(
      page.getByRole("heading", { level: 1, name: "Settings", exact: true }),
    ).toBeVisible();
  }
});

for (const width of [1440, 480]) {
  test(`legacy Settings hashes activate the roster, accounts, and SMTP tabs at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    expect(await adminLogin(page, sandboxOrigin)).toBe(true);
    await page.goto("/admin/settings");
    await expect(page.getByRole("tab", { name: "Homepage", exact: true })).toBeVisible();

    for (const [hash, query, label] of [
      ["terms", "terms", "Terms"],
      ["student-roster", "roster", "Student roster"],
      ["officer-accounts", "accounts", "Officer accounts"],
      ["email-smtp", "email", "Email (SMTP)"],
    ]) {
      await page.goto(`/admin/settings#${hash}`);
      await expect(page).toHaveURL(new RegExp(`\\?tab=${query}(#|$)`));
      await expect(page.getByRole("tab", { name: label, exact: true })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(page.locator(`#${hash}`)).toBeVisible();
      if (query === "roster") await expectSingleActiveRoster(page);
    }
  });
}

test("a retained Settings bookmark expires after leaving the page before initialization", async ({
  page,
  request,
}) => {
  const home = await request.get(sandboxOrigin);
  expect(home.ok()).toBe(true);
  const bootstrap = await page.evaluate(
    (html) => {
      const parsed = new DOMParser().parseFromString(html, "text/html");
      return Array.from(parsed.scripts)
        .map((script) => script.textContent)
        .find((content) => content?.includes("__fteSettingsHashBootstrap"));
    },
    await home.text(),
  );
  expect(bootstrap).toBeTruthy();

  // Serve the emitted bootstrap alone, without React consuming it first.
  const fixture = `${sandboxOrigin}/admin/settings?bootstrap-fixture=1`;
  await page.route(fixture, (route) =>
    route.fulfill({ contentType: "text/html", body: `<script>${bootstrap}</script>` }),
  );
  await page.goto(`${fixture}#terms`);
  const outcome = await page.evaluate(() => {
    const browser = window as Window & {
      __fteSettingsHashBootstrap?: { take(): string };
    };
    const captured = Boolean(browser.__fteSettingsHashBootstrap);
    history.replaceState({}, "", "/admin/settings");
    history.pushState({}, "", "/bootstrap-fixture-other");
    history.pushState({}, "", "/admin/settings");
    return { captured, retained: browser.__fteSettingsHashBootstrap?.take() ?? null };
  });
  expect(outcome).toEqual({ captured: true, retained: null });
});

type MockResolution = {
  row: number;
  action: "correct_id" | "exclude";
  studentId?: string;
  reason: string;
  evidenceReference: string;
};

type MockPreviewInput = {
  termId: string;
  rows: RosterImportRow[];
  resolutions: MockResolution[];
  expectedSourceDigest?: string;
};

function previewScopedRoster(
  input: MockPreviewInput,
  references: readonly RosterReference[],
  revision: number,
) {
  const baseline = previewRosterImport(input.rows, references);
  const sourceDigest = createHash("sha256")
    .update(JSON.stringify({ termId: input.termId, revision, references, rows: input.rows }))
    .digest("hex");
  if (
    (input.resolutions.length > 0 || input.expectedSourceDigest !== undefined) &&
    input.expectedSourceDigest !== sourceDigest
  ) {
    return { status: 409 as const };
  }
  const byRow = new Map(input.resolutions.map((d) => [d.row, d]));
  const retained = input.rows.flatMap((row, index) => {
    const decision = byRow.get(index + 1);
    if (decision?.action === "exclude") return [];
    return [
      {
        sourceRow: index + 1,
        row: decision?.action === "correct_id" ? { ...row, studentId: decision.studentId } : row,
      },
    ];
  });
  const reviewed = previewRosterImport(
    retained.map((r) => r.row),
    references,
  ).map((row, index) => ({ ...row, row: retained[index].sourceRow }));
  return {
    status: 200 as const,
    result: {
      mode: "preview_only" as const,
      termId: input.termId,
      sourceDigest,
      directoryRevision: String(revision),
      baseline,
      reviewed,
      excludedRows: input.resolutions.filter((d) => d.action === "exclude").map((d) => d.row),
      unresolvedCount: reviewed.filter((row) => row.status === "needs_review").length,
      candidateCount: reviewed.filter((row) => row.status !== "needs_review").length,
      retained,
    },
  };
}

async function applyTheme(page: Page, theme: "light" | "dark", reloadPage: boolean) {
  await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
  await page.evaluate((value) => {
    localStorage.setItem("fte-ssc-theme", value);
    document.documentElement.dataset.theme = value;
    document.documentElement.style.colorScheme = value;
  }, theme);
  if (reloadPage) {
    await page.reload();
    const section = page.locator('section[aria-label="Student roster"]');
    await section.waitFor();
    await expect(section.getByText(/Roster revision:\s*\d+/)).toBeVisible();
  }
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
}

async function assertViewportLayoutAndA11y(
  page: Page,
  contextLabel: string,
  viewports: ReadonlyArray<{ label: string; width: number; height: number }>,
  themes: ReadonlyArray<"light" | "dark">,
  reloadOnThemeChange: boolean,
) {
  for (const theme of themes) {
    await applyTheme(page, theme, reloadOnThemeChange);
    for (const viewport of viewports) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.evaluate(() => document.fonts.ready);

      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(
        overflow.scrollWidth,
        `${contextLabel}: horizontal overflow at ${viewport.label} (${viewport.width}x${viewport.height}) in ${theme} mode`,
      ).toBeLessThanOrEqual(overflow.innerWidth);

      const audit = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();
      expect(
        audit.violations,
        `${contextLabel}: axe violations at ${viewport.label} in ${theme} mode: ${JSON.stringify(
          audit.violations.map(
            (violation) =>
              `${violation.id}(${violation.impact}): ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`,
          ),
        )}`,
      ).toEqual([]);
    }
  }
}

async function installRosterHarness(page: Page) {
  const sessionKey = "a".repeat(64);
  const termId = "term-e2e";
  const templateId = "template-e2e";
  const termLabel = "First Semester AY 2026-2027 (Sandbox)";
  let revision = 1;
  const identities: RosterReference[] = [];
  const memberships: Array<{ termId: string; studentId: string }> = [];
  let failNextConfirmWith503 = false;
  let lastPendingHandle = "";

  type StagedEntry = {
    status: "review" | "pending" | "expired" | "applied";
    handle: string;
    digest: string;
    expiresAt: string;
    rows: Array<{ sourceRow: number; studentId: string; name: string }>;
    newIdentities: number;
    newMemberships: number;
    receipt?: {
      status: "applied";
      requestId: string;
      planId: string;
      digest: string;
      revision: number;
      insertedIdentities: number;
      insertedMemberships: number;
      historicalReceipt: true;
    };
  };
  const handles = new Map<string, StagedEntry>();

  const pendingHandlesList = () =>
    [...handles.values()]
      .filter((entry) => entry.status === "review" || entry.status === "pending")
      .map((entry) => entry.handle);

  await page.route("**/api/admin/settings/roster", async (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown>;
    const action = String(body?.action ?? "");
    const respond = (payload: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(payload),
      });

    if (action === "bootstrap" || action === "reload") {
      return respond({
        sessionKey,
        result: {
          termId,
          templateId,
          termLabel,
          roster: {
            revision,
            identities: [...identities],
            memberships: [...memberships],
          },
          pendingHandles: pendingHandlesList(),
        },
      });
    }

    if (action === "preview_roster") {
      const preview = previewScopedRoster(body.input as MockPreviewInput, identities, revision);
      if (preview.status === 409) {
        return respond(
          { error: "Roster source or directory changed. Preview again before staging." },
          409,
        );
      }
      const { retained: _retained, ...publicResult } = preview.result;
      void _retained;
      return respond({ sessionKey, result: publicResult });
    }

    if (action === "stage_roster") {
      const handle = String(body.handle);
      const preview = previewScopedRoster(body.input as MockPreviewInput, identities, revision);
      if (preview.status === 409) {
        return respond(
          { error: "Roster source or directory changed. Preview again before staging." },
          409,
        );
      }
      if (preview.result.unresolvedCount > 0 || preview.result.reviewed.length === 0) {
        return respond(
          {
            error:
              "Roster request failed validation. Review the student rows, corrections, and reasons.",
          },
          400,
        );
      }
      const rows = preview.result.reviewed.map((r) => ({
        sourceRow: r.row,
        studentId: r.normalizedId!,
        name: String(r.input.name ?? "").trim(),
      }));
      const digest = createHash("sha256")
        .update(JSON.stringify({ handle, revision, rows }))
        .digest("hex");
      const newIdentities = rows.filter(
        (r) => !identities.some((existing) => existing.studentId === r.studentId),
      ).length;
      const newMemberships = rows.filter(
        (r) => !memberships.some((existing) => existing.studentId === r.studentId),
      ).length;
      const entry: StagedEntry = {
        status: "review",
        handle,
        digest,
        expiresAt: "2026-11-19T00:00:00.000Z",
        rows,
        newIdentities,
        newMemberships,
      };
      handles.set(handle, entry);
      return respond({
        sessionKey,
        result: {
          status: entry.status,
          handle: entry.handle,
          digest: entry.digest,
          expiresAt: entry.expiresAt,
          rows: entry.rows,
          newIdentities: entry.newIdentities,
          newMemberships: entry.newMemberships,
          confirmationAllowed: true,
        },
      });
    }

    if (action === "inspect_roster") {
      const handle = String(body.handle);
      const entry = handles.get(handle);
      if (!entry) {
        return respond({
          sessionKey,
          result: { status: "unknown", automaticRetryAllowed: false, confirmationAllowed: false },
        });
      }
      if (entry.status === "expired") {
        return respond({
          sessionKey,
          result: { status: "expired", automaticRetryAllowed: false, confirmationAllowed: false },
        });
      }
      if (entry.status === "pending") {
        return respond({
          sessionKey,
          result: {
            status: "pending",
            handle,
            receipt: { status: "unknown", automaticRetryAllowed: false },
            automaticRetryAllowed: false,
            confirmationAllowed: false,
          },
        });
      }
      if (entry.status === "applied") {
        return respond({
          sessionKey,
          result: {
            status: "applied",
            handle,
            receipt: entry.receipt,
            automaticRetryAllowed: false,
            confirmationAllowed: false,
          },
        });
      }
      return respond({
        sessionKey,
        result: {
          status: "review",
          handle: entry.handle,
          digest: entry.digest,
          expiresAt: entry.expiresAt,
          rows: entry.rows,
          newIdentities: entry.newIdentities,
          newMemberships: entry.newMemberships,
          confirmationAllowed: true,
        },
      });
    }

    if (action === "confirm_roster") {
      const handle = String(body.handle);
      const entry = handles.get(handle);
      if (
        !entry ||
        body.digest !== entry.digest ||
        body.reviewedExactIds !== true ||
        body.confirmedImport !== true
      ) {
        return respond(
          {
            error:
              "Roster request could not be confirmed. Reload or check the original operation before making another change.",
          },
          403,
        );
      }
      if (failNextConfirmWith503) {
        failNextConfirmWith503 = false;
        entry.status = "pending";
        lastPendingHandle = handle;
        return respond(
          {
            error:
              "Roster request could not be confirmed. Reload or check the original operation before making another change.",
          },
          503,
        );
      }
      if (entry.status !== "review") {
        return respond({
          sessionKey,
          result: {
            status: entry.status,
            handle,
            ...(entry.receipt ? { receipt: entry.receipt } : {}),
            automaticRetryAllowed: false,
            confirmationAllowed: false,
          },
        });
      }
      let insertedIdentities = 0;
      let insertedMemberships = 0;
      for (const row of entry.rows) {
        if (!identities.some((existing) => existing.studentId === row.studentId)) {
          identities.push({ studentId: row.studentId, name: row.name });
          insertedIdentities++;
        }
        if (!memberships.some((existing) => existing.studentId === row.studentId)) {
          memberships.push({ termId, studentId: row.studentId });
          insertedMemberships++;
        }
      }
      revision += 1;
      entry.status = "applied";
      entry.receipt = {
        status: "applied",
        requestId: `00000000-0000-4000-8000-${String(revision).padStart(12, "0")}`,
        planId: `00000000-0000-4000-9000-${String(revision).padStart(12, "0")}`,
        digest: entry.digest,
        revision,
        insertedIdentities,
        insertedMemberships,
        historicalReceipt: true,
      };
      return respond({
        sessionKey,
        result: {
          status: "applied",
          handle,
          receipt: entry.receipt,
          automaticRetryAllowed: false,
          confirmationAllowed: false,
        },
      });
    }

    return respond({ error: "Unsupported mock action." }, 400);
  });
  return {
    sessionKey,
    loseNextConfirmation() {
      failNextConfirmWith503 = true;
    },
    expirePendingDraft() {
      const pendingEntry = handles.get(lastPendingHandle);
      expect(pendingEntry).toBeDefined();
      pendingEntry!.status = "expired";
    },
  };
}

test("connected student roster harness supports keyboard workflow, preview/correction/exclusion, non-dismissible pending lock, expired dismissal, receipt focus, and malformed legacy storage refusal across 320px/393px/1440px light/dark", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  expect(await adminLogin(page, sandboxOrigin)).toBe(true);
  await page.setViewportSize({ width: 1440, height: 900 });
  const { sessionKey, loseNextConfirmation, expirePendingDraft } = await installRosterHarness(page);

  await page.goto("/admin/ui-kit?rosterHarness=1");
  const section = page.locator('section[aria-label="Student roster"]');
  await section.waitFor();
  await expect(section.getByText(/Roster revision:\s*1/)).toBeVisible();

  const allViewports = [
    { label: "desktop", width: 1440, height: 900 },
    { label: "mobile", width: 393, height: 852 },
    { label: "narrow-mobile", width: 320, height: 800 },
  ] as const;

  await assertViewportLayoutAndA11y(page, "initial harness", allViewports, ["light", "dark"], true);
  await applyTheme(page, "light", true);
  await page.setViewportSize({ width: 1440, height: 900 });

  // a. Editable rows + keyboard workflow + Preview + Correction + Mutual-exclusion Exclusion
  // Playwright does not treat FIELDSET itself as natively disabled; verify its DOM property.
  const rowsFieldset = page
    .getByRole("group", { name: "Student rows", exact: true })
    .and(page.locator("fieldset"));
  const addRowBtn = page.getByRole("button", { name: "Add student row", exact: true });
  await addRowBtn.focus();
  await page.keyboard.press("Enter");

  const row1 = page.getByRole("group", { name: "Source row 1", exact: true });
  const row2 = page.getByRole("group", { name: "Source row 2", exact: true });
  await expect(row2).toBeVisible();

  await row1.getByLabel("Name", { exact: true }).fill("Synthetic One");
  await row1.getByLabel("Student ID", { exact: true }).fill("26-1001");
  await section.getByLabel("Source note (optional)", { exact: true }).fill("REG-E2E-1");

  await row2.getByLabel("Name", { exact: true }).fill("Synthetic Two");
  await row2.getByLabel("Student ID", { exact: true }).fill("bad id");

  const previewBtn = page.getByRole("button", { name: "Preview roster", exact: true });
  await previewBtn.focus();
  await page.keyboard.press("Enter");

  await expect(row2.getByText("Needs review", { exact: true })).toBeVisible();
  await expect(row2).toContainText("Invalid student ID format");

  await assertViewportLayoutAndA11y(
    page,
    "preview problems and resolution fields",
    allViewports,
    ["light", "dark"],
    false,
  );
  await applyTheme(page, "light", false);
  await page.setViewportSize({ width: 1440, height: 900 });

  const row2Correction = row2.getByLabel("Corrected student ID", { exact: true });
  await row2Correction.fill("26-1002");
  const row2Exclude = row2.getByLabel("Exclude this row", { exact: true });
  await row2Exclude.focus();
  await page.keyboard.press("Space");
  await expect(row2Exclude).toBeChecked();
  await expect(row2Correction).toHaveValue("");
  await expect(row2Correction).toBeDisabled();

  await row2
    .getByLabel("Reason (for correction or exclusion)", { exact: true })
    .fill("Withdrawn before term");

  const previewCorrectionsBtn = page.getByRole("button", {
    name: "Preview roster corrections",
    exact: true,
  });
  await previewCorrectionsBtn.click();

  const stageBtn = page.getByRole("button", {
    name: "Stage roster for review",
    exact: true,
  });
  await expect(stageBtn).toBeEnabled();

  await section.getByLabel("Source note (optional)", { exact: true }).fill("REG-E2E-1B");
  await expect(stageBtn).toBeDisabled();
  await expect(
    section.getByText(/Click Preview roster corrections to apply your edits\./),
  ).toBeVisible();

  await previewCorrectionsBtn.click();
  await expect(stageBtn).toBeEnabled();

  // b. Stage + Lost-Response "pending" Non-Dismissible Lock (Scenario 4)
  loseNextConfirmation();
  await stageBtn.click();

  const confirmationSection = section.locator('section[aria-label="Roster confirmation"]');
  await expect(confirmationSection).toContainText("Status: review");
  const approveConfirmCheckbox = confirmationSection.getByLabel(
    "I reviewed the student list and confirm importing these rows",
    { exact: true },
  );
  await approveConfirmCheckbox.focus();
  await page.keyboard.press("Space");
  await expect(approveConfirmCheckbox).toBeChecked();

  await confirmationSection
    .getByRole("button", { name: "Confirm roster import", exact: true })
    .click();
  await expect(section.getByRole("alert")).toContainText("This request could not be confirmed.");

  await confirmationSection
    .getByRole("button", { name: "Check original roster result", exact: true })
    .click();
  await expect(confirmationSection).toContainText(
    "Still waiting on the server. Click Check original roster result before trying again.",
  );
  await expect(page.getByRole("button", { name: /clear unconfirmed handle/i })).toHaveCount(0);
  await page.waitForLoadState("networkidle");
  await expect(rowsFieldset).toHaveJSProperty("disabled", true);

  await assertViewportLayoutAndA11y(
    page,
    "locked pending state",
    [{ label: "narrow-mobile", width: 320, height: 800 }],
    ["light", "dark"],
    false,
  );
  await applyTheme(page, "light", false);
  await page.setViewportSize({ width: 1440, height: 900 });

  await page.reload();
  await section.waitFor();
  await expect(section.getByText(/Mutation controls are locked/)).toBeVisible();
  await page.waitForLoadState("networkidle");
  await expect(rowsFieldset).toHaveJSProperty("disabled", true);
  await expect(page.getByRole("button", { name: /clear unconfirmed handle/i })).toHaveCount(0);

  // c. Authoritative "expired" Dismissal + Clean Confirm + Receipt Focus
  expirePendingDraft();

  await confirmationSection
    .getByRole("button", { name: "Check original roster result", exact: true })
    .click();
  const dismissExpiredBtn = confirmationSection.getByRole("button", {
    name: "Dismiss expired draft",
    exact: true,
  });
  await expect(dismissExpiredBtn).toBeVisible();
  await dismissExpiredBtn.click();
  await expect(rowsFieldset).toHaveJSProperty("disabled", false);

  await row1.getByLabel("Name", { exact: true }).fill("Synthetic One");
  await row1.getByLabel("Student ID", { exact: true }).fill("26-1001");
  await section.getByLabel("Source note (optional)", { exact: true }).fill("REG-E2E-1");

  await page.getByRole("button", { name: "Preview roster", exact: true }).click();
  await stageBtn.click();
  await confirmationSection
    .getByLabel("I reviewed the student list and confirm importing these rows", {
      exact: true,
    })
    .check();
  await confirmationSection
    .getByRole("button", { name: "Confirm roster import", exact: true })
    .click();

  const receiptSection = section.locator('section[aria-label="Applied roster import"]');
  await expect(receiptSection).toBeVisible();
  await expect(receiptSection).toContainText("Roster import applied");
  await expect(receiptSection).toContainText("Revision: 2");

  const row1Name = row1.getByLabel("Name", { exact: true });
  await row1Name.click();
  await page.keyboard.type("Synthetic Two");
  await expect(receiptSection).toHaveCount(0);
  await expect(row1Name).toBeFocused();

  await row1.getByLabel("Student ID", { exact: true }).fill("26-1002");
  await section.getByLabel("Source note (optional)", { exact: true }).fill("REG-E2E-2");
  await page.getByRole("button", { name: "Preview roster", exact: true }).click();
  await stageBtn.click();
  await confirmationSection
    .getByLabel("I reviewed the student list and confirm importing these rows", {
      exact: true,
    })
    .check();
  await confirmationSection
    .getByRole("button", { name: "Confirm roster import", exact: true })
    .click();
  await expect(receiptSection).toContainText("Revision: 3");

  await receiptSection.getByRole("button", { name: "Start another import", exact: true }).click();
  await expect(receiptSection).toHaveCount(0);
  await expect(
    section.getByRole("heading", { level: 2, name: "Verify and import students", exact: true }),
  ).toBeFocused();

  // d. Malformed Legacy sessionStorage Refusal (Scenario 5)
  const legacyKey = `fte-clearance-setup:${sessionKey}`;
  await page.evaluate((key) => {
    sessionStorage.setItem(key, "{truncated-json");
  }, legacyKey);
  await page.reload();
  await section.waitFor();

  await expect(section.getByRole("alert")).toContainText("Browser storage is unavailable");
  await page.waitForLoadState("networkidle");
  await expect(rowsFieldset).toHaveJSProperty("disabled", true);
  const preservedLegacy = await page.evaluate((key) => sessionStorage.getItem(key), legacyKey);
  expect(preservedLegacy).toBe("{truncated-json");

  expect(errors).toEqual([]);
});

function bulkRosterWorkbook(count: number) {
  const ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const relationships = "http://schemas.openxmlformats.org/package/2006/relationships";
  const office = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const rows = [
    ["Student ID", "Last Name", "First Name"],
    ...Array.from({ length: count }, (_, i) => [
      i === count - 1 ? "bad id" : `26-${i + 1}`,
      "Student",
      `Number ${i + 1}`,
    ]),
  ];
  const worksheet = rows
    .map(
      (cells, index) =>
        `<row r="${index + 1}">${cells
          .map(
            (text, column) =>
              `<c r="${"ABC"[column]}${index + 1}" t="inlineStr"><is><t>${text}</t></is></c>`,
          )
          .join("")}</row>`,
    )
    .join("");
  return execFileSync(
    "python3",
    [
      "-c",
      [
        "import json, sys, zipfile",
        "with zipfile.ZipFile(sys.stdout.buffer, 'w', zipfile.ZIP_DEFLATED) as archive:",
        "    for path, text in json.load(sys.stdin).items(): archive.writestr(path, text)",
      ].join("\n"),
    ],
    {
      input: JSON.stringify({
        "[Content_Types].xml":
          '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
          '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
          '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
          '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
        "_rels/.rels": `<Relationships xmlns="${relationships}"><Relationship Id="rId1" Type="${office}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
        "xl/workbook.xml": `<workbook xmlns="${ns}" xmlns:r="${office}"><sheets><sheet name="Students" sheetId="1" r:id="rId1"/></sheets></workbook>`,
        "xl/_rels/workbook.xml.rels": `<Relationships xmlns="${relationships}"><Relationship Id="rId1" Type="${office}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
        "xl/worksheets/sheet1.xml": `<worksheet xmlns="${ns}"><sheetData>${worksheet}</sheetData></worksheet>`,
      }),
    },
  );
}

test("uploads CSV and a 1,200-student Excel roster, then previews, stages and confirms the import", async ({
  page,
}) => {
  test.setTimeout(120_000);
  expect(await adminLogin(page, sandboxOrigin)).toBe(true);
  await installRosterHarness(page);
  await page.goto("/admin/ui-kit?rosterHarness=1");
  const section = page.locator('section[aria-label="Student roster"]');
  const file = section.getByLabel("Import Excel (.xlsx) or CSV file", { exact: true });
  const row = (n: number) => section.getByRole("group", { name: `Source row ${n}`, exact: true });

  await file.setInputFiles({
    name: "students.csv",
    mimeType: "text/csv",
    buffer: Buffer.from('Student ID,Name\r\n26-0000,"Dela Cruz, Juan"'),
  });
  await section.getByRole("button", { name: "Load 1 student", exact: true }).click();
  await expect(row(1).getByLabel("Name", { exact: true })).toHaveValue("Dela Cruz, Juan");

  await file.setInputFiles({
    name: "term-students.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: bulkRosterWorkbook(1200),
  });
  await section.getByRole("button", { name: "Replace current list", exact: true }).click();
  await section.getByRole("button", { name: "Load 1,200 students", exact: true }).click();
  await expect(section.getByText(/Page 1 of 24/)).toBeVisible();
  await section.getByRole("button", { name: "Next page", exact: true }).click();
  await expect(row(51).getByLabel("Name", { exact: true })).toHaveValue("Student, Number 51");
  const search = section.getByLabel("Search loaded rows", { exact: true });
  await search.fill("26-1199");
  await expect(row(1199).getByLabel("Name", { exact: true })).toHaveValue("Student, Number 1199");
  await expect(row(51)).toHaveCount(0);

  await section.getByRole("button", { name: "Preview roster", exact: true }).click();
  await expect(
    section.getByRole("button", { name: "Needs review (1)", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(search).toHaveValue("");
  await row(1200).getByLabel("Corrected student ID", { exact: true }).fill("26-1200");
  await row(1200)
    .getByLabel("Reason (for correction or exclusion)", { exact: true })
    .fill("Enrollment record checked");
  await section.getByRole("button", { name: "Preview roster corrections", exact: true }).click();
  const stage = section.getByRole("button", { name: "Stage roster for review", exact: true });
  await expect(stage).toBeEnabled();
  const stageRequest = page.waitForRequest(
    (request) =>
      request.url().endsWith("/api/admin/settings/roster") &&
      request.postDataJSON()?.action === "stage_roster",
  );
  await stage.click();
  const stagedBody = (await stageRequest).postDataJSON();
  expect(stagedBody.attestations).toHaveLength(1200);
  expect(stagedBody.attestations.at(-1)).toEqual({
    row: 1200,
    studentId: "26-1200",
    evidenceReference: "term-students.xlsx",
  });
  const confirmation = section.getByRole("region", { name: "Roster confirmation" });
  await confirmation.getByLabel("Search staged rows", { exact: true }).fill("26-1200");
  await expect(confirmation.getByText("Row 1200: Student, Number 1200 · 26-1200")).toBeVisible();
  await confirmation
    .getByLabel("I reviewed the student list and confirm importing these rows", { exact: true })
    .check();
  await confirmation.getByRole("button", { name: "Confirm roster import", exact: true }).click();
  await expect(section.getByRole("region", { name: "Applied roster import" })).toContainText(
    "Inserted memberships: 1,200",
  );
  await expect(section.getByText(/Roster revision: 2 · Verified students: 1,200/)).toBeVisible();
});
