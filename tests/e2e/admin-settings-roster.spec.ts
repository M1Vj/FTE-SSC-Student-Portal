import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import {
  previewRosterImport,
  type RosterImportRow,
  type RosterReference,
} from "../../src/domain/student-roster-import";
import { checkRosterProfiles, type RosterProfile } from "../../src/domain/student-roster-profile";
import { adminLogin, sandboxOrigin } from "./helpers/admin-login.mjs";

test.use({ trace: "off", screenshot: "off", video: "off" });

test("unauthenticated roster page redirects to access gate and roster API fails closed", async ({
  page,
  request,
}) => {
  await page.goto("/admin/roster");
  await expect(page).not.toHaveURL(/\/admin\/roster/);
  await expect(page.locator(".admin-shell")).toHaveCount(0);
  await expect(page.locator('section[aria-label="Student roster"]')).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Student list" })).toHaveCount(0);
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

test("Student roster opens from the menu below Officers on desktop and phone", async ({ page }) => {
  expect(await adminLogin(page, sandboxOrigin)).toBe(true);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/admin/officers");
  const menu = page.getByRole("navigation", { name: "Admin sections" });
  const names = await menu.getByRole("link").allTextContents();
  expect(names[names.indexOf("Officers") + 1]).toBe("Student roster");
  await menu.getByRole("link", { name: "Student roster", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/roster$/);
  await expect(menu.locator('[aria-current="page"]')).toHaveText(["Student roster"]);
  await expect(
    page.getByRole("heading", { level: 1, name: "Student roster", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("grid", { name: "Student roster" })).toBeVisible();
  const practice = page.getByText(/Practice roster\. Use sample details only\./);
  await expect(practice).toBeInViewport();
  await expect(practice).toContainText("Changes reset when you reload or leave this page.");
  await expect(practice).toContainText("Practice entries never reach the signing desk.");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin/officers");
  await page
    .getByRole("navigation", { name: "Admin mobile navigation" })
    .getByRole("button", { name: "More" })
    .click();
  await page
    .getByRole("dialog", { name: "More", exact: true })
    .getByRole("link", { name: "Student roster", exact: true })
    .click();
  await expect(page).toHaveURL(/\/admin\/roster$/);
  await expect(page.getByRole("button", { name: "Add student", exact: true })).toBeVisible();
  await expect(practice).toBeInViewport();
});

test("a disconnected roster explains itself on desktop and mobile in both themes", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  expect(await adminLogin(page, sandboxOrigin)).toBe(true);
  await page.goto("/admin/ui-kit?rosterHarness=1&transport=off");
  const roster = page.getByRole("region", { name: "Student roster", exact: true });

  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await page.evaluate((value) => {
      localStorage.setItem("fte-ssc-theme", value);
      document.documentElement.dataset.theme = value;
      document.documentElement.style.colorScheme = value;
    }, theme);
    await page.reload();
    await expect(roster).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);

    for (const viewport of [
      { label: "desktop", width: 1440, height: 900 },
      { label: "mobile", width: 393, height: 852 },
      { label: "narrow-mobile", width: 320, height: 800 },
    ] as const) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.evaluate(() => document.fonts.ready);
      await expect(roster).toBeVisible();

      await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
      await expect(
        page.getByRole("heading", { level: 1, name: "Student roster", exact: true }),
      ).toBeVisible();
      await expect(roster.getByRole("link", { name: "Officer accounts" })).toHaveAttribute(
        "href",
        "/admin/settings?tab=accounts",
      );

      const status = roster.getByRole("status");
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
    await expect(route.panel()).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(
      page.getByRole("heading", { level: 1, name: "Settings", exact: true }),
    ).toBeVisible();
  }
});

for (const width of [1440, 480]) {
  test(`legacy Settings hashes activate the accounts and SMTP tabs at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    expect(await adminLogin(page, sandboxOrigin)).toBe(true);
    await page.goto("/admin/settings");
    await expect(page.getByRole("tab", { name: "Homepage", exact: true })).toBeVisible();

    for (const [hash, query, label] of [
      ["terms", "terms", "Terms"],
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
    }
  });
}

test("old student roster addresses open the new page", async ({ page }) => {
  expect(await adminLogin(page, sandboxOrigin)).toBe(true);
  for (const path of [
    "/admin/settings/roster",
    "/admin/settings?tab=roster",
    "/admin/settings#student-roster",
  ]) {
    await page.goto("/admin");
    await page.goto(path);
    await expect(page, path).toHaveURL(/\/admin\/roster$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Student roster", exact: true }),
    ).toBeVisible();
  }
});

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
    await expect(section).toHaveAttribute("data-revision", /\d+/);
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

async function pasteGrid(page: Page, text: string) {
  await page.getByRole("grid", { name: "Student roster" }).evaluate((grid, value) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", value);
    grid.dispatchEvent(
      new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData }),
    );
  }, text);
}
async function saveReviewed(page: Page) {
  const dialog = page.getByRole("dialog", { name: "Review and save" });
  await dialog.getByLabel("Source note").fill("Synthetic register");
  await dialog.getByLabel(/I checked the exact student IDs/).check();
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
}

test("connected student roster harness supports keyboard workflow, preview/correction/exclusion, non-dismissible pending lock, expired dismissal, receipt focus, and malformed legacy storage refusal across 320px/390px/1440px light/dark", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  expect(await adminLogin(page, sandboxOrigin)).toBe(true);
  await page.setViewportSize({ width: 1440, height: 900 });
  const { sessionKey, loseNextConfirmation, expirePendingDraft } = await installRosterHarness(page);

  await page.goto("/admin/ui-kit?rosterHarness=1&transport=http");
  const section = page.locator('section[aria-label="Student roster"]');
  await section.waitFor();
  await expect(section).toHaveAttribute("data-revision", "1");

  const allViewports = [
    { label: "desktop", width: 1440, height: 900 },
    { label: "mobile", width: 390, height: 852 },
    { label: "tablet", width: 768, height: 900 },
    { label: "narrow-mobile", width: 320, height: 800 },
  ] as const;

  await assertViewportLayoutAndA11y(page, "initial harness", allViewports, ["light", "dark"], true);
  await applyTheme(page, "light", true);
  await page.setViewportSize({ width: 1440, height: 900 });

  const grid = page.getByRole("grid", { name: "Student roster" });
  await grid.focus();
  await pasteGrid(page, "Student ID\tName\n23-1-90001\tMira\n\tEna\nBAD ID\tLio");
  await expect(grid.locator("[aria-invalid=true]")).toHaveCount(2);
  await page.getByRole("button", { name: "Next problem (2)" }).click();
  await expect(grid).toBeFocused();
  await page.getByRole("button", { name: "Review and save (3)" }).click();
  const dialog = page.getByRole("dialog", { name: "Review and save" });
  await expect(dialog.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  await dialog.getByLabel("Source note").fill("Synthetic register");
  await dialog.getByLabel("Correct student ID").first().fill("23190002");
  await dialog.getByLabel("Exclude from this save").last().check();
  await expect(dialog.getByRole("button", { name: "Check corrections" })).toBeDisabled();
  for (const reason of await dialog.getByLabel("Reason", { exact: true }).all())
    await reason.fill("Checked register");
  await dialog.getByRole("button", { name: "Back to roster" }).click();
  await section.getByRole("button", { name: "Review and save (3)" }).click();
  await expect(dialog.getByLabel("Exclude from this save").last()).toBeChecked();
  await expect(dialog.getByLabel("Correct student ID").first()).toHaveValue("23190002");
  await expect(dialog.getByLabel("Reason", { exact: true }).first()).toHaveValue(
    "Checked register",
  );
  await dialog.getByRole("button", { name: "Check corrections" }).click();
  await expect(dialog.getByLabel("Correct student ID").first()).toHaveValue("23-1-90002");
  await saveReviewed(page);
  const receipt = section.locator('[aria-label="Saved changes"]');
  await expect(receipt).toContainText("2 students added");
  await expect(receipt.getByRole("heading")).toBeFocused();
  await receipt.getByRole("button", { name: "Done" }).click();
  await expect(section.getByRole("heading", { name: "Student list" })).toBeFocused();
  await pasteGrid(page, "23-1-90003\tPeña");
  loseNextConfirmation();
  await section.getByRole("button", { name: "Review and save (1)" }).click();
  await saveReviewed(page);
  const inspect = section.getByRole("button", { name: "Check save result" });
  await inspect.click();
  await expect(section.getByText("Still saving", { exact: true })).toBeVisible();
  await expect(section.getByRole("button", { name: /Dismiss/ })).toHaveCount(0);
  await expect(grid.locator("[data-row=insertion]")).toHaveCount(0);
  await section.getByRole("button", { name: "More actions" }).click();
  await section.getByRole("button", { name: "Refresh list" }).click();
  await expect(grid.locator("[data-row=insertion]")).toHaveCount(0);
  expirePendingDraft();
  await inspect.click();
  await section.getByRole("button", { name: "Dismiss expired save" }).click();
  await expect(grid.locator("[data-state=Added]")).toContainText("Peña");
  await section.getByRole("button", { name: "Review and save (1)" }).click();
  await saveReviewed(page);
  await expect(receipt).toHaveAttribute("data-revision", "3");
  const legacyKey = "fte-clearance-setup:" + sessionKey;
  await page.evaluate((key) => sessionStorage.setItem(key, "{truncated-json"), legacyKey);
  await page.reload();
  await expect(section.getByRole("alert")).toContainText("Browser storage is unavailable");
  await expect(grid.locator("[data-row=insertion]")).toHaveCount(0);
  expect(await page.evaluate((key) => sessionStorage.getItem(key), legacyKey)).toBe(
    "{truncated-json",
  );
  expect(errors).toEqual([]);
});

function bulkRosterWorkbook(count: number) {
  const ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const relationships = "http://schemas.openxmlformats.org/package/2006/relationships";
  const office = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const rows = [
    ["Student ID", "Last Name", "First Name"],
    ...Array.from({ length: count }, (_, i) => [
      i === count - 1 ? "bad id" : `26-1-${90001 + i}`,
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
  await page.goto("/admin/ui-kit?rosterHarness=1&transport=http");
  const section = page.locator('section[aria-label="Student roster"]');
  await section.getByRole("button", { name: "Import list" }).click();
  const file = section.getByLabel("Import Excel (.xlsx) or CSV file", { exact: true });

  await file.setInputFiles({
    name: "students.csv",
    mimeType: "text/csv",
    buffer: Buffer.from('Student ID,Name\r\n26-1-90000,"Dela Cruz, Juan"'),
  });
  await section.getByRole("button", { name: "Load 1 change", exact: true }).click();
  await expect(section.locator("[data-state=Added] [data-column=name]")).toHaveText(
    "Dela Cruz, Juan",
  );
  await section.getByRole("button", { name: "Undo", exact: true }).click();

  await section.getByRole("button", { name: "Import list" }).click();
  await file.setInputFiles({
    name: "term-students.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: bulkRosterWorkbook(1200),
  });
  await expect(
    section.getByRole("status").filter({ hasText: "1,199 added, 1 to fix." }),
  ).toBeVisible();
  await expect(section.locator(".rg-preview tbody tr").first()).toContainText("bad id");
  await section.getByRole("button", { name: "Load 1,200 changes", exact: true }).click();
  const grid = page.getByRole("grid");
  await expect(grid).toHaveAttribute("aria-rowcount", "1202");
  const search = section.getByLabel("Search students", { exact: true });
  await search.fill("26191199");
  await expect(grid.locator("[data-state=Added]")).toContainText("Student, Number 1199");
  await section.getByRole("button", { name: "Next problem (1)" }).click();
  await expect(grid.locator("[data-active=true]")).toContainText("bad id");
  await section.getByRole("button", { name: "Review and save (1,200)" }).click();
  const review = page.getByRole("dialog", { name: "Review and save" });
  await review.getByRole("button", { name: "Next flagged page" }).click();
  await review.getByLabel("Source note").fill("Synthetic register");
  await review.getByLabel("Correct student ID").fill("26-1-91200");
  await review.getByLabel("Reason", { exact: true }).fill("Enrollment record checked");
  await review.getByRole("button", { name: "Check corrections" }).click();
  const staged = page.waitForRequest(
    (request) =>
      request.url().endsWith("/api/admin/settings/roster") &&
      request.postDataJSON().action === "stage_roster",
  );
  await saveReviewed(page);
  const request = (await staged).postDataJSON();
  expect(request.attestations).toHaveLength(1200);
  expect(request.attestations.at(-1)).toMatchObject({ row: 1200, studentId: "26-1-91200" });
  await expect(section.locator('[aria-label="Saved changes"]')).toContainText(
    "1,200 students added",
  );
});

test("previews a file with details, takes a dropped file and fits phones in both themes", async ({
  page,
}) => {
  test.setTimeout(120_000);
  expect(await adminLogin(page, sandboxOrigin)).toBe(true);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/admin/ui-kit?rosterHarness=1");
  await page.getByRole("button", { name: "Import list", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Import list", exact: true });
  await dialog.locator(".admin-kit-file-dropzone").evaluate((zone) => {
    const dataTransfer = new DataTransfer();
    const text =
      "Student No.,Full Name,Degree Program,Yr Level,Section\n" +
      "22190001,Mira Solano 1,BSEd,4,A\n23190999,Ana Go,BEEd,1,B\n3100241,Leo Uy,BEEd,1,B";
    dataTransfer.items.add(new File([text], "dropped.csv", { type: "text/csv" }));
    for (const type of ["dragover", "drop"])
      zone.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }));
  });
  await expect(dialog.locator(".rg-result")).toBeFocused();
  await expect(dialog).toContainText("1 added, 1 edited, 1 to fix.");
  await expect(dialog).toContainText("Not used: Section.");
  const rows = dialog.locator(".rg-preview tbody tr");
  await expect(rows.nth(0)).toContainText("Use the format 23-1-00241");
  await expect(rows.nth(1)).toContainText("22-1-90001");
  await expect(rows.nth(1)).toContainText("Edited");
  await dialog.getByText("Adjust sheet or columns", { exact: true }).click();
  await expect(dialog.getByLabel("Program column", { exact: true })).toHaveValue("2");
  await expect(dialog.getByLabel("Year column", { exact: true })).toHaveValue("3");
  await assertViewportLayoutAndA11y(
    page,
    "import preview",
    [320, 390, 1440].map((width) => ({ label: String(width), width, height: 900 })),
    ["light", "dark"],
    false,
  );
  await dialog.getByRole("button", { name: "Load 3 changes", exact: true }).click();
  await expect(page.getByRole("button", { name: "Review and save (3)" })).toBeVisible();
});

test("edits in one windowed grid, fills visible rows, undoes, archives and confirms a mixed batch", async ({
  page,
}) => {
  expect(await adminLogin(page, sandboxOrigin)).toBe(true);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/admin/ui-kit?rosterHarness=1");
  const grid = page.getByRole("grid", { name: "Student roster" });
  const cell = (id: string, field: string) =>
    grid.locator('[data-row="saved-' + id + '"] [data-column="' + field + '"]');
  await cell("22-1-90001", "name").dblclick();
  await grid.getByRole("textbox").fill("Canceled");
  await page.keyboard.press("Escape");
  await expect(cell("22-1-90001", "name")).toHaveText("Mira Solano 1");
  await page.keyboard.press("F2");
  await grid.getByRole("textbox").fill("Mira Ñ");
  await page.keyboard.press("Enter");
  await expect(cell("22-1-90001", "name")).toHaveText("Mira Ñ");
  await cell("22-1-90001", "year").click();
  await pasteGrid(page, "4\n3\n2");
  await expect(cell("23-2-90002", "year")).toHaveText("3");
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Control+d");
  await expect(cell("23-2-90002", "year")).toHaveText("4");
  await page.keyboard.press("Control+z");
  await expect(cell("23-2-90002", "year")).toHaveText("3");
  await page.keyboard.press("Control+z");
  await cell("23-2-90002", "name").click();
  await page.getByRole("button", { name: "Archive", exact: true }).click();
  await grid.locator("[data-row=insertion] [data-column=studentId]").click();
  await pasteGrid(page, "Year\tStudent ID\tName\tProgram\n3\t23190999\tJosé Peña\tBEEd");
  await page.getByRole("button", { name: "Review and save (3)" }).click();
  const review = page.getByRole("dialog", { name: "Review and save" });
  await expect(review).toContainText("1 added, 1 edited, 1 archived");
  await expect(review).toContainText("Mira Solano 1 → Mira Ñ");
  await saveReviewed(page);
  await expect(page.getByText("Changes saved", { exact: true })).toBeVisible();
  await expect(cell("22-1-90001", "name")).toHaveText("Mira Ñ");
  await expect(cell("23-2-90002", "name")).toHaveCount(0);
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await page.getByRole("radio", { name: "Archived", exact: true }).check();
  await expect(cell("23-2-90002", "name")).toBeVisible();
});

test("selects every filtered row, keeps focus offscreen and adds successive students from the keyboard", async ({
  page,
}) => {
  expect(await adminLogin(page, sandboxOrigin)).toBe(true);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/admin/ui-kit?rosterHarness=1&sample=5000");
  const grid = page.getByRole("grid");
  await expect(grid).toHaveAttribute("aria-rowcount", "5002");
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await page.getByRole("radio", { name: "BEEd", exact: true }).check();
  await grid.focus();
  await page.keyboard.press("Control+a");
  await expect(page.getByText("1,250 selected", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Edit details" }).click();
  await page.getByLabel("Set", { exact: true }).selectOption("program");
  await page.getByLabel("New program").fill("Edited");
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(page.getByText("1,250 selected", { exact: true })).toBeVisible();
  await expect(grid.locator('[data-row="saved-23-2-90002"] [data-column="program"]')).toHaveText(
    "Edited",
  );
  await page.getByRole("button", { name: "Edit details" }).click();
  await page.getByLabel("Set", { exact: true }).selectOption("year");
  await page.getByLabel("New year").fill("5");
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(page.getByRole("button", { name: "Review and save (1,250)" })).toBeVisible();
  await expect(grid.locator('[data-row="saved-23-2-90002"] [data-column="year"]')).toHaveText("5");
  await grid.focus();
  await page.keyboard.press("Control+z");
  await expect(page.getByText("1,250 selected", { exact: true })).toBeVisible();
  await grid.focus();
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+Home");
  await grid.evaluate((element) => (element.scrollTop = element.scrollHeight));
  await expect(grid).toBeFocused();
  await expect(grid.locator("[data-active=true]")).toHaveCount(1);
  await page.keyboard.press("Control+Home");
  await page.getByRole("button", { name: "Clear all", exact: true }).click();
  await grid.focus();
  await page.keyboard.type("23190123");
  await page.keyboard.press("Tab");
  await page.keyboard.type("First Student");
  await page.keyboard.press("Enter");
  await expect(grid.locator("[data-row=insertion] [data-active=true]")).toHaveAttribute(
    "data-column",
    "studentId",
  );
  await expect(grid.locator("[data-state=Added]")).toContainText("23-1-90123");
  await page.getByRole("link", { name: "Open clearance setup" }).click();
  await page.getByRole("button", { name: "Stay", exact: true }).click();
  await expect(grid.locator("[data-state=Added]")).toContainText("First Student");
});

test("phone list adds another and edits in a sheet without horizontal scrolling", async ({
  page,
}) => {
  expect(await adminLogin(page, sandboxOrigin)).toBe(true);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin/ui-kit?rosterHarness=1");
  await expect(page.getByRole("grid")).toHaveCount(0);
  await page.getByRole("button", { name: "Add student", exact: true }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("Student ID", { exact: true }).fill("23190990");
  await sheet.getByLabel("Name", { exact: true }).fill("Lia Ñ");
  await sheet.getByRole("button", { name: "Add another" }).click();
  await expect(sheet.getByLabel("Student ID", { exact: true })).toHaveValue("");
  await sheet.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: /Lia Ñ/ }).click();
  await sheet.getByLabel("Year", { exact: true }).fill("3");
  await sheet.getByRole("button", { name: "Keep changes" }).click();
  await expect(page.getByRole("button", { name: /Lia Ñ/ })).toContainText("23-1-90990 · 3");
  await assertViewportLayoutAndA11y(
    page,
    "pending records",
    [320, 390, 768, 1440].map((width) => ({ label: String(width), width, height: 900 })),
    ["light", "dark"],
    false,
  );
});

test("ranges follow the visible sort, match reordered IDs, fill and clear atomically", async ({
  page,
}) => {
  expect(await adminLogin(page, sandboxOrigin)).toBe(true);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/admin/ui-kit?rosterHarness=1");
  const grid = page.getByRole("grid", { name: "Student roster" });
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await page.getByRole("radio", { name: "BEEd", exact: true }).check();
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await grid.getByRole("columnheader", { name: "Name", exact: true }).getByRole("button").click();
  const rows = grid.locator('[data-row^="saved-"]');
  const cell = (index: number, field: string) =>
    rows.nth(index).locator('[data-column="' + field + '"]');
  const first = await rows.nth(0).getAttribute("data-row");
  const second = await rows.nth(1).getAttribute("data-row");
  await cell(0, "studentId").click();
  await pasteGrid(page, second!.slice(6) + "\tAlpha\n" + first!.slice(6) + "\tZulu");
  await expect(page.getByText(/^2 updated, \d+ not in this list/)).toBeVisible();
  await expect(rows.nth(0)).toHaveAttribute("data-row", first!);
  await expect(rows.nth(1)).toHaveAttribute("data-row", second!);
  await expect(cell(0, "name")).toHaveText("Zulu");
  await expect(cell(1, "name")).toHaveText("Alpha");
  await cell(0, "year").click();
  await cell(2, "year").click({ modifiers: ["Shift"] });
  await expect(grid.locator("[aria-selected=true]")).toHaveCount(3);
  await pasteGrid(page, "7");
  await expect(cell(2, "year")).toHaveText("7");
  await page.keyboard.press("Delete");
  await expect(cell(0, "year")).toHaveText("—");
  await page.keyboard.press("Control+z");
  await expect(cell(0, "year")).toHaveText("7");
  await cell(0, "name").dragTo(cell(1, "year"));
  await expect(grid.locator("[aria-selected=true]")).toHaveCount(6);
  const copied = await grid.evaluate((element) => {
    const clipboardData = new DataTransfer();
    element.dispatchEvent(
      new ClipboardEvent("copy", { bubbles: true, cancelable: true, clipboardData }),
    );
    return clipboardData.getData("text/plain");
  });
  expect(copied.replaceAll("\r\n", "\n")).toBe("Zulu\tBEEd\t7\nAlpha\tBEEd\t7");
});

test("flags a prior-term mismatch and a bad program on their own rows", async ({ page }) => {
  expect(await adminLogin(page, sandboxOrigin)).toBe(true);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/admin/ui-kit?rosterHarness=1");
  await pasteGrid(
    page,
    "ID\tName\tProgram\n21-2-90777\tCorrected Ñ\tBEEd\n23-1-90778\tNew\t" + "x".repeat(81),
  );
  await page.getByRole("button", { name: "Review and save (2)" }).click();
  const dialog = page.getByRole("dialog", { name: "Review and save" });
  await expect(dialog).toContainText(
    "This ID was verified earlier under a different name. Check the ID.",
  );
  await expect(dialog).not.toContainText("Sample Earlier");
  await expect(dialog.getByLabel("Exclude from this save")).toHaveCount(2);
  await dialog.getByLabel("Source note").fill("Synthetic register");
  await dialog.getByLabel("Same student, use this name").check();
  await dialog.getByLabel("Exclude from this save").last().check();
  for (const input of await dialog.getByLabel("Reason", { exact: true }).all())
    await input.fill("Registrar checked");
  await dialog.getByRole("button", { name: "Check corrections" }).click();
  await saveReviewed(page);
  await expect(page.getByText("Changes saved", { exact: true })).toBeVisible();
  await page.getByLabel("Search students").fill("21-2-90777");
  await expect(page.getByRole("grid")).toContainText("Corrected Ñ");
});
test("reads school IDs in any spelling, keeps older saved IDs and flags the wrong shape", async ({
  page,
}) => {
  expect(await adminLogin(page, sandboxOrigin)).toBe(true);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/admin/ui-kit?rosterHarness=1");
  const grid = page.getByRole("grid", { name: "Student roster" });
  await page.getByRole("button", { name: "Add student", exact: true }).click();
  const input = grid.getByRole("textbox");
  await expect(input).toBeFocused();
  await expect(input).toHaveAttribute("placeholder", "23-1-00241");
  await page.keyboard.type("23 1 90999");
  await expect(input).toHaveValue("23 1 90999");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Ana Go");
  await page.keyboard.press("Enter");
  await expect(grid.locator("[data-state=Added] [data-column=studentId]")).toContainText(
    "23-1-90999",
  );
  await expect(page.getByRole("button", { name: /Next problem/ })).toHaveCount(0);
  await grid.locator("[data-row=insertion] [data-column=studentId]").click();
  await pasteGrid(page, "ID\tName\n22190001\tMira New\n2019-0457\tIna New\n3100241\tLeo");
  await expect(grid.locator('[data-row="saved-22-1-90001"] [data-column=name]')).toHaveText(
    "Mira New",
  );
  await expect(grid.locator('[data-row="saved-2019-0457"] [data-column=name]')).toHaveText(
    "Ina New",
  );
  await page.getByRole("button", { name: "Next problem (1)" }).click();
  await expect(grid.locator("[data-active=true]")).toContainText("3100241");
  await expect(page.getByText("Use the format 23-1-00241: year, semester, number.")).toBeVisible();
  await page.getByRole("button", { name: "Clear all", exact: true }).click();
  await page.getByLabel("Search students").fill("23190999");
  await expect(grid.locator("[data-row]:not([data-row=insertion])")).toHaveCount(1);
});
test.describe("coarse primary pointer", () => {
  test.use({ hasTouch: true });
  test("opens a sheet on a wide touch screen", async ({ page }) => {
    expect(await adminLogin(page, sandboxOrigin)).toBe(true);
    await page.setViewportSize({ width: 1024, height: 900 });
    await page.goto("/admin/ui-kit?rosterHarness=1");
    await expect(page.getByRole("grid")).toHaveCount(0);
    await page
      .getByRole("button", { name: /Mira Solano 1 / })
      .first()
      .tap();
    await expect(page.getByRole("dialog", { name: "Edit student" })).toBeVisible();
  });
});
test("read-only sample exposes search without write controls", async ({ page }) => {
  expect(await adminLogin(page, sandboxOrigin)).toBe(true);
  await page.goto("/admin/ui-kit?rosterHarness=1&readOnly=1");
  await expect(page.getByText("Read only", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Review and save/ })).toHaveCount(0);
  await page.getByLabel("Search students").fill("22-1-90001");
  await expect(page.locator("[data-row]")).toHaveCount(1);
  await expect(page.getByRole("grid")).toHaveAttribute("aria-readonly", "true");
});

test("direct /admin/settings/roster -> /admin/roster completes a mixed import, archives a student, and separates saved vs draft CSV exports", async ({
  page,
}) => {
  test.setTimeout(90_000);
  expect(await adminLogin(page, sandboxOrigin)).toBe(true);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/admin/settings/roster");
  await expect(page).toHaveURL(/\/admin\/roster$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Student roster", exact: true }),
  ).toBeVisible();

  const section = page.locator('section[aria-label="Student roster"]');
  const grid = page.getByRole("grid", { name: "Student roster" });
  const cell = (id: string, field: string) =>
    grid.locator('[data-row="saved-' + id + '"] [data-column="' + field + '"]');

  await cell("23-2-90002", "name").click();
  await section.getByRole("button", { name: "Archive", exact: true }).click();
  await grid.locator("[data-row=insertion] [data-column=studentId]").click();
  await pasteGrid(
    page,
    [
      "Student ID\tName\tProgram\tYear",
      "26-1-95001\tRosa Mendoza\tBEEd\t2",
      "BAD-ID\tInvalid Student\tBSEd\t1",
      "21-2-90777\tCorrected Prior Student\tBEEd\t3",
    ].join("\n"),
  );

  const parseCsvRows = (csv: string) =>
    csv
      .replace(/^\ufeff/, "")
      .trim()
      .split(/\r?\n/)
      .map((line) => line.split(",").map((cell) => cell.replace(/^"|"$/g, "")));

  await section.getByRole("button", { name: "More actions", exact: true }).click();
  const [savedDownload] = await Promise.all([
    page.waitForEvent("download"),
    section.getByRole("button", { name: "Download saved CSV", exact: true }).click(),
  ]);
  expect(savedDownload.suggestedFilename()).toBe("student-roster-saved-active.csv");
  const savedRows = parseCsvRows(readFileSync((await savedDownload.path())!, "utf8"));
  expect(savedRows[0]).toEqual(["Student ID", "Name", "Program", "Year"]);
  expect(savedRows.slice(1)).toHaveLength(240);
  const savedIds = new Set(savedRows.slice(1).map((row) => row[0]));
  expect(savedIds.has("22-1-90001")).toBe(true);
  expect(savedIds.has("23-2-90002")).toBe(true);
  expect(savedIds.has("26-1-95001")).toBe(false);
  expect(savedIds.has("21-2-90777")).toBe(false);
  expect(savedIds.has("BAD-ID")).toBe(false);

  await section.getByRole("button", { name: "More actions", exact: true }).click();
  const [draftDownload] = await Promise.all([
    page.waitForEvent("download"),
    section.getByRole("button", { name: "Download draft CSV", exact: true }).click(),
  ]);
  expect(draftDownload.suggestedFilename()).toBe("student-roster-draft-active.csv");
  const draftRows = parseCsvRows(readFileSync((await draftDownload.path())!, "utf8"));
  expect(draftRows[0]).toEqual(["Student ID", "Name", "Program", "Year"]);
  expect(draftRows.slice(1)).toHaveLength(242);
  const draftById = new Map(draftRows.slice(1).map((row) => [row[0], row]));
  expect(draftById.get("26-1-95001")).toEqual(["26-1-95001", "Rosa Mendoza", "BEEd", "2"]);
  expect(draftById.get("21-2-90777")).toEqual([
    "21-2-90777",
    "Corrected Prior Student",
    "BEEd",
    "3",
  ]);
  expect(draftById.has("23-2-90002")).toBe(false);

  await section.getByRole("button", { name: "Review and save (4)", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Review and save" });
  await expect(dialog).toContainText(
    "This ID was verified earlier under a different name. Check the ID.",
  );
  await dialog.getByLabel("Source note").fill("Registrar semester master list");
  await dialog.locator("li", { hasText: "BAD-ID" }).getByLabel("Exclude from this save").check();
  await dialog
    .locator("li", { hasText: "21-2-90777" })
    .getByLabel("Same student, use this name")
    .check();
  for (const reason of await dialog.getByLabel("Reason", { exact: true }).all()) {
    await reason.fill("Verified against registrar list");
  }
  await dialog.getByRole("button", { name: "Check corrections", exact: true }).click();
  await expect(dialog.locator(".rg-total")).toContainText("2 added");
  await expect(dialog.locator(".rg-total")).toContainText("1 archived");
  await expect(dialog.locator(".rg-total")).toContainText("1 excluded");
  await dialog.getByLabel(/I checked the exact student IDs/).check();
  await dialog.getByRole("button", { name: "Save", exact: true }).click();

  const receipt = section.locator('[aria-label="Saved changes"]');
  await expect(receipt).toContainText("Changes saved");
  await expect(receipt).toContainText("2 students added");
  await expect(receipt).toContainText("1 row excluded");
  await receipt.getByRole("button", { name: "Done", exact: true }).click();

  await section.getByLabel("Search students", { exact: true }).fill("26-1-95001");
  await expect(grid).toContainText("Rosa Mendoza");
  await section.getByLabel("Search students", { exact: true }).fill("21-2-90777");
  await expect(grid).toContainText("Corrected Prior Student");
  await section.getByLabel("Search students", { exact: true }).fill("BAD-ID");
  await expect(grid.locator('[data-row^="saved-"]')).toHaveCount(0);
  await section.getByLabel("Search students", { exact: true }).fill("");
  await expect(cell("23-2-90002", "name")).toHaveCount(0);

  await section.getByRole("button", { name: "More actions", exact: true }).click();
  const [postSaveDownload] = await Promise.all([
    page.waitForEvent("download"),
    section.getByRole("button", { name: "Download saved CSV", exact: true }).click(),
  ]);
  const postSaveRows = parseCsvRows(readFileSync((await postSaveDownload.path())!, "utf8"));
  expect(postSaveRows.slice(1)).toHaveLength(241);
  const postSaveById = new Map(postSaveRows.slice(1).map((row) => [row[0], row]));
  expect(postSaveById.get("26-1-95001")).toEqual(["26-1-95001", "Rosa Mendoza", "BEEd", "2"]);
  expect(postSaveById.get("21-2-90777")).toEqual([
    "21-2-90777",
    "Corrected Prior Student",
    "BEEd",
    "3",
  ]);
  expect(postSaveById.has("23-2-90002")).toBe(false);
  expect(postSaveById.has("BAD-ID")).toBe(false);

  await section.getByRole("button", { name: "Filter", exact: true }).click();
  await page.getByRole("radio", { name: "Archived", exact: true }).check();
  await expect(cell("23-2-90002", "name")).toBeVisible();
});

test("HTTP roster harness handles 409 revision compare, failed post-apply reload blocking CSV, separate draft banner, and unverified CSV exports", async ({
  page,
}) => {
  test.setTimeout(120_000);
  expect(await adminLogin(page, sandboxOrigin)).toBe(true);
  await page.setViewportSize({ width: 1440, height: 900 });

  const sessionKey = "e".repeat(64);
  const termId = "term-edge";
  const templateId = "template-edge";
  const termLabel = "First Semester AY 2026-2027 (HTTP Edge)";
  const otherHandle = "00000000-0000-4000-8000-000000000777";
  let revision = 1;
  const identities: RosterReference[] = [{ studentId: "23-1-90001", name: "Mira Original" }];
  const profiles: Record<string, RosterProfile> = {
    "23-1-90001": { name: "Mira Original", program: "BSEd", year: "2", archived: false },
  };
  const memberships: Array<{ termId: string; studentId: string }> = [
    { termId, studentId: "23-1-90001" },
  ];
  let failNextReload = false;
  let exposeOtherPending = false;
  let confirmCalls = 0;

  type ExtendedStaged = {
    status: "review" | "applied";
    handle: string;
    digest: string;
    rows: Array<{ sourceRow: number; studentId: string; name: string; profile?: RosterProfile }>;
    newMemberships: number;
    receipt?: {
      status: "applied";
      revision: number;
      insertedIdentities: number;
      insertedMemberships: number;
      historicalReceipt: true;
    };
  };
  const stagedMap = new Map<string, ExtendedStaged>([
    [
      otherHandle,
      {
        status: "review",
        handle: otherHandle,
        digest: "f".repeat(64),
        rows: [
          {
            sourceRow: 1,
            studentId: "23-1-90088",
            name: "Other Session Student",
            profile: {
              name: "Other Session Student",
              program: "BEEd",
              year: "1",
              archived: false,
            },
          },
        ],
        newMemberships: 1,
      },
    ],
  ]);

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
      if (action === "reload" && failNextReload) {
        failNextReload = false;
        return respond({ error: "Temporary reload failure." }, 503);
      }
      return respond({
        sessionKey,
        result: {
          termId,
          templateId,
          termLabel,
          roster: {
            revision,
            identities: structuredClone(identities),
            profiles: structuredClone(profiles),
            memberships: structuredClone(memberships),
          },
          pendingHandles: exposeOtherPending ? [otherHandle] : [],
        },
      });
    }

    if (action === "preview_roster" || action === "stage_roster") {
      const input = body.input as MockPreviewInput & {
        details?: { editing: boolean[]; profiles: (RosterProfile | null)[]; revision: number };
      };
      if (input.details && input.details.revision !== revision) {
        return respond(
          { error: "Roster source or directory changed. Preview again before staging." },
          409,
        );
      }
      const digest = createHash("sha256")
        .update(JSON.stringify({ termId, revision, rows: input.rows, details: input.details }))
        .digest("hex");
      if (action === "stage_roster" && input.expectedSourceDigest !== digest) {
        return respond(
          { error: "Roster source or directory changed. Preview again before staging." },
          409,
        );
      }
      const retained = input.rows.map((row, index) => ({
        ...row,
        name: String(row.name ?? "").trim(),
        studentId: String(row.studentId ?? "").trim(),
        sourceRow: index + 1,
        profile: input.details?.profiles[index] ?? undefined,
      }));
      const reviewed = previewRosterImport(retained, identities).map((row, index) => ({
        ...row,
        row: retained[index].sourceRow,
      }));
      checkRosterProfiles(reviewed, identities, input.details, new Set());
      const unresolvedCount = reviewed.filter((row) => row.problems.length > 0).length;
      if (action === "preview_roster") {
        return respond({
          sessionKey,
          result: {
            sourceDigest: digest,
            reviewed,
            excludedRows: [],
            candidateCount: reviewed.length - unresolvedCount,
            unresolvedCount,
          },
        });
      }
      const handle = String(body.handle);
      const entry: ExtendedStaged = {
        status: "review",
        handle,
        digest,
        rows: retained.map((row) => ({
          sourceRow: row.sourceRow,
          studentId: row.studentId.toUpperCase(),
          name: row.name,
          ...(row.profile ? { profile: row.profile } : {}),
        })),
        newMemberships: reviewed.filter((row) => row.status === "new_id_candidate").length,
      };
      stagedMap.set(handle, entry);
      return respond({
        sessionKey,
        result: {
          status: entry.status,
          handle: entry.handle,
          digest: entry.digest,
          rows: entry.rows,
          newMemberships: entry.newMemberships,
          confirmationAllowed: true,
        },
      });
    }

    if (action === "confirm_roster") {
      confirmCalls += 1;
      const handle = String(body.handle);
      const entry = stagedMap.get(handle);
      if (!entry || body.digest !== entry.digest) {
        return respond({ error: "Invalid confirmation." }, 403);
      }
      let inserted = 0;
      for (const row of entry.rows) {
        if (!identities.some((item) => item.studentId === row.studentId)) {
          identities.push({ studentId: row.studentId, name: row.name });
          memberships.push({ termId, studentId: row.studentId });
          inserted += 1;
        }
        if (row.profile) profiles[row.studentId] = row.profile;
      }
      revision += 1;
      entry.status = "applied";
      entry.receipt = {
        status: "applied",
        revision,
        insertedIdentities: inserted,
        insertedMemberships: inserted,
        historicalReceipt: true,
      };
      return respond({
        sessionKey,
        result: {
          status: "applied",
          handle,
          receipt: entry.receipt,
          confirmationAllowed: false,
        },
      });
    }

    if (action === "inspect_roster") {
      const handle = String(body.handle);
      const entry = stagedMap.get(handle);
      if (!entry) return respond({ sessionKey, result: { status: "unknown" } });
      return respond({
        sessionKey,
        result: {
          status: entry.status,
          handle: entry.handle,
          digest: entry.digest,
          rows: entry.rows,
          newMemberships: entry.newMemberships,
          confirmationAllowed: entry.status === "review",
        },
      });
    }

    return respond({ error: "Unsupported mock action." }, 400);
  });

  await page.goto("/admin/ui-kit?rosterHarness=1&transport=http");
  const section = page.locator('section[aria-label="Student roster"]');
  const grid = page.getByRole("grid", { name: "Student roster" });
  await expect(section).toHaveAttribute("data-revision", "1");

  const nameCell = grid.locator('[data-row="saved-23-1-90001"] [data-column="name"]');
  await nameCell.dblclick();
  await grid.getByRole("textbox").fill("Mira Local");
  await page.keyboard.press("Enter");
  await expect(nameCell).toHaveText("Mira Local");

  // Simulate another operator updating the saved roster concurrently.
  revision = 2;
  profiles["23-1-90001"] = { name: "Mira Server", program: "BSEd", year: "2", archived: false };

  await section.getByRole("button", { name: "Review and save (1)", exact: true }).click();
  await expect(section.getByRole("alert")).toContainText(
    "Open More actions and choose Refresh list, then compare your changes.",
  );

  await section.getByRole("button", { name: "More actions", exact: true }).click();
  await section.getByRole("button", { name: "Refresh list", exact: true }).click();
  await expect(section).toHaveAttribute("data-revision", "2");
  await section.getByRole("button", { name: "Compare with latest list", exact: true }).click();
  const compareDialog = page.getByRole("dialog", { name: "Compare changes" });
  await expect(compareDialog).toContainText("Latest · Mira Server");
  await expect(compareDialog).toContainText("Mine · Mira Local");
  await compareDialog.getByRole("button", { name: "Keep mine", exact: true }).click();

  // Fail the post-apply reload once so refreshRequired blocks CSV downloads until retried.
  failNextReload = true;
  await section.getByRole("button", { name: "Review and save (1)", exact: true }).click();
  await saveReviewed(page);
  await expect(section.getByRole("alert")).toContainText(
    "Your changes were saved, but the list could not refresh.",
  );
  await expect(section).toContainText("Refresh the list before downloading.");
  await section.getByRole("button", { name: "More actions", exact: true }).click();
  await expect(
    section.getByRole("button", { name: "Download saved CSV", exact: true }),
  ).toBeDisabled();
  await expect(
    section.getByRole("button", { name: "Download draft CSV", exact: true }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  expect(confirmCalls).toBe(1);

  await section.getByRole("button", { name: "Retry refresh", exact: true }).click();
  await expect(section).toHaveAttribute("data-revision", "3");
  await expect(section.getByRole("button", { name: "Retry refresh", exact: true })).toHaveCount(0);
  await section
    .locator('[aria-label="Saved changes"]')
    .getByRole("button", { name: "Done" })
    .click();

  // Add a local draft while another session has a pending review, then check unverified CSVs + banner.
  await grid.locator("[data-row=insertion] [data-column=studentId]").click();
  await pasteGrid(
    page,
    "Student ID\tName\tProgram\tYear\n23-1-90099\tLocal Draft Student\tBEEd\t1",
  );
  exposeOtherPending = true;
  await section.getByRole("button", { name: "More actions", exact: true }).click();
  await section.getByRole("button", { name: "Refresh list", exact: true }).click();
  await expect(section.locator('[aria-label="Unfinished save"]')).toBeVisible();

  const parseCsvTable = (csv: string) =>
    csv
      .replace(/^\ufeff/, "")
      .trim()
      .split(/\r?\n/)
      .map((line) => line.split(",").map((cell) => cell.replace(/^"|"$/g, "")));

  await section.getByRole("button", { name: "More actions", exact: true }).click();
  const [unverifiedSnapshot] = await Promise.all([
    page.waitForEvent("download"),
    section.getByRole("button", { name: "Download unverified snapshot CSV", exact: true }).click(),
  ]);
  expect(unverifiedSnapshot.suggestedFilename()).toBe(
    "student-roster-unverified-snapshot-active.csv",
  );
  const unverifiedSnapshotTable = parseCsvTable(
    readFileSync((await unverifiedSnapshot.path())!, "utf8"),
  );
  expect(unverifiedSnapshotTable).toEqual([
    ["Student ID", "Name", "Program", "Year"],
    ["23-1-90001", "Mira Local", "BSEd", "2"],
  ]);

  await section.getByRole("button", { name: "More actions", exact: true }).click();
  const [unverifiedDraft] = await Promise.all([
    page.waitForEvent("download"),
    section.getByRole("button", { name: "Download unverified draft CSV", exact: true }).click(),
  ]);
  expect(unverifiedDraft.suggestedFilename()).toBe("student-roster-unverified-draft-active.csv");
  const unverifiedDraftTable = parseCsvTable(readFileSync((await unverifiedDraft.path())!, "utf8"));
  expect(unverifiedDraftTable[0]).toEqual(["Student ID", "Name", "Program", "Year"]);
  expect(
    unverifiedDraftTable.slice(1).sort((left, right) => left[0]!.localeCompare(right[0]!)),
  ).toEqual([
    ["23-1-90001", "Mira Local", "BSEd", "2"],
    ["23-1-90099", "Local Draft Student", "BEEd", "1"],
  ]);

  await section.getByRole("button", { name: "Check save result", exact: true }).click();
  await expect(section.locator('[aria-label="Unfinished save"]')).toContainText(
    "You have a separate draft in this tab. It will stay here while you check this save.",
  );
  await expect(grid.locator('[data-row="saved-23-1-90001"] [data-column="name"]')).toHaveText(
    "Mira Local",
  );
  await expect(grid.locator("[data-state=Added] [data-column=studentId]")).toContainText(
    "23-1-90099",
  );
  expect(confirmCalls).toBe(1);

  // Reload against the HTTP mock to confirm persisted state independently of optimistic UI.
  exposeOtherPending = false;
  page.once("dialog", (dialog) => void dialog.accept());
  await page.reload();
  await expect(section).toHaveAttribute("data-revision", "3");
  await expect(grid.locator('[data-row^="saved-"]')).toHaveCount(1);
  await expect(grid.locator('[data-row="saved-23-1-90001"] [data-column="name"]')).toHaveText(
    "Mira Local",
  );
  await expect(grid).not.toContainText("23-1-90088");
  await expect(grid).not.toContainText("23-1-90099");
});
if (process.env.ROSTER_MEASURE === "1") {
  test("measures 5000 sample students", async ({ page }) => {
    test.setTimeout(120000);
    expect(await adminLogin(page, sandboxOrigin)).toBe(true);
    const script = "../../tmp/polish/roster/measure.mjs";
    const { measure } = await import(script);
    await measure(page);
  });
}
