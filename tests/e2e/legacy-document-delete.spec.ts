import { expect, test } from "@playwright/test";
import { adminLogin, sandboxOrigin } from "./helpers/admin-login.mjs";

const financeFixtureTitle = "Accessibility Wayfinding completion ledger";

test("Given legacy finance documents, Records links to their Finances catalog", async ({
  page,
}) => {
  expect(await adminLogin(page)).toBe(true);
  const recordsUrl = `${sandboxOrigin}/admin/records`;
  // This journey needs the document and actionable link, not every page asset.
  const response = await page.goto(recordsUrl, { waitUntil: "domcontentloaded" });
  expect(response?.status(), "Records document must return 200").toBe(200);
  expect(response?.request().redirectedFrom(), "Records document must not redirect").toBeNull();
  await expect(page).toHaveURL(recordsUrl);
  await page.getByRole("link", { name: "Manage legacy finance documents" }).click();
  await expect(page).toHaveURL(`${sandboxOrigin}/admin/finances#legacy-finance-documents`);
  const catalog = page.getByRole("region", { name: "Legacy finance documents", exact: true });
  await expect(catalog).toBeInViewport();
  await catalog.getByRole("button", { name: "Show entries", exact: true }).click();
  const expandedToggle = catalog.getByRole("button", {
    name: "Hide entries",
    exact: true,
    expanded: true,
  });
  const entry = catalog
    .getByRole("listitem")
    .filter({ has: page.getByText(financeFixtureTitle, { exact: true }) })
    .first();

  // Keep the original five-second budget for all post-click states. Only report
  // the stage/action, not the catalog text, entry identifiers, or signed-in identity.
  await expect
    .poll(
      async () => {
        if (!(await expandedToggle.isVisible())) return "catalog-not-expanded";
        if (!(await entry.isVisible())) return "fixture-row-not-visible";
        const deleteButton = entry
          .getByRole("button", { name: `Delete entry for ${financeFixtureTitle}`, exact: true })
          .first();
        if (await deleteButton.isVisible()) return "delete-entry";
        const requestButton = entry
          .getByRole("button", { name: "Request deletion", exact: true })
          .first();
        return (await requestButton.isVisible()) ? "request-deletion" : "no-row-action";
      },
      { timeout: 5_000, message: "Legacy Finance catalog stage/action" },
    )
    .toBe("delete-entry");
});

test("Records links to their Finances catalog and waits for the toggle to be ready", async ({
  page,
}) => {
  expect(await adminLogin(page)).toBe(true);
  const financesUrl = `${sandboxOrigin}/admin/finances#legacy-finance-documents`;
  let releaseScripts = () => {};
  const scriptsReady = new Promise<void>((resolve) => {
    releaseScripts = resolve;
  });
  const staticAssets = "**/_next/static/**";
  await page.route(staticAssets, async (route) => {
    if (route.request().resourceType() === "script") await scriptsReady;
    await route.continue();
  });
  const catalog = page.getByRole("region", { name: "Legacy finance documents", exact: true });
  const toggle = catalog.getByRole("button", { name: "Show entries", exact: true });
  try {
    await page.goto(financesUrl, { waitUntil: "commit" });
    await expect(toggle).toBeVisible();
    await expect(toggle).toBeDisabled();
  } finally {
    releaseScripts();
  }
  await expect(toggle).toBeEnabled();
  await page.unroute(staticAssets);
  await toggle.focus();
  await expect(toggle).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(
    catalog.getByRole("button", { name: "Hide entries", exact: true, expanded: true }),
  ).toBeVisible();
  await expect(catalog.getByText(financeFixtureTitle, { exact: true })).toBeVisible();
});

const cases = [
  {
    path: "/admin/finances",
    region: "Legacy finance documents",
    title: financeFixtureTitle,
    bundled: true,
    project: {
      slug: "student-accessibility-wayfinding",
      label: "Accessibility Wayfinding completion ledger LIQ-2026-030",
      retainedLabel: "Receipt OR-2026-030",
    },
  },
  {
    path: "/admin/records",
    region: "Reports",
    title: "Semester evidence index",
    bundled: false,
    project: null,
  },
] as const;

for (const { path, region, title, bundled, project } of cases) {
  test(`Given a legacy entry in ${region}, a super admin can move it to Trash`, async ({
    page,
    request,
  }, testInfo) => {
    test.skip(process.env.FTE_E2E_LEGACY_DELETE !== "1", "Run on its own sandbox fixture set.");
    // All Playwright projects share one sandbox. Exercise both widths before consuming the fixture.
    test.skip(testInfo.project.name !== "chromium", "The Chromium case covers both widths.");
    test.setTimeout(90_000);
    expect(await adminLogin(page)).toBe(true);
    const publication = "/publication/ay-2026-2027-first-semester";
    for (const publicPath of ["/", publication]) {
      const response = await request.get(publicPath);
      expect(response.status()).toBe(200);
      expect(await response.text()).toContain(title);
    }
    if (project) {
      await page.goto(`/projects/${project.slug}`);
      await expect(page.getByText(project.label, { exact: true }).first()).toBeVisible();
    }
    await page.goto(path);
    const catalog = page.getByRole("region", { name: region, exact: true });
    const expand = catalog.getByRole("button", { name: "Show entries", exact: true });
    await expand.click();
    const entry = catalog.getByRole("listitem").filter({
      has: page.getByText(title, { exact: true }),
    });
    await entry.getByRole("button", { name: `Delete entry for ${title}`, exact: true }).click();
    const dialog = page.getByRole("dialog", {
      name: "Move entry to Trash?",
      exact: true,
    });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(title, { exact: true })).toBeVisible();
    await expect(dialog).toContainText("Project links that identify this entry are removed.");
    if (bundled) {
      await expect(dialog).toContainText("The file URL is unchanged.");
    }
    await dialog.screenshot({
      path: testInfo.outputPath("confirmation-desktop.png"),
      animations: "disabled",
    });
    await page.setViewportSize({ width: 320, height: 800 });
    await expect(dialog).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      320,
    );
    const confirmation = dialog.getByRole("textbox", { name: /^Type .* to confirm$/ });
    const submit = dialog.getByRole("button", { name: "Move to Trash", exact: true });
    await expect(submit).toBeInViewport({ ratio: 1 });
    await dialog.screenshot({
      path: testInfo.outputPath("confirmation-320.png"),
      animations: "disabled",
    });
    await dialog.getByLabel("Reason (at least 10 characters)").fill("Remove this sandbox entry.");
    await confirmation.fill("Wrong document");
    await expect(submit).toBeDisabled();
    await confirmation.fill(title);
    await submit.click();
    await expect(dialog).toBeHidden();
    await expect(entry).toHaveCount(0);
    await page.reload();
    await expand.click();
    await expect(entry).toHaveCount(0);
    for (const publicPath of ["/", publication]) {
      const response = await request.get(publicPath);
      expect(response.status()).toBe(200);
      expect(await response.text()).not.toContain(title);
    }
    if (project) {
      await page.goto(`/projects/${project.slug}`);
      await expect(page.getByText(project.retainedLabel, { exact: true }).first()).toBeVisible();
      await expect(page.getByText(project.label, { exact: true })).toHaveCount(0);
      await page.locator(".public-project-doc-list").screenshot({
        path: testInfo.outputPath("public-project-after-deletion-320.png"),
        animations: "disabled",
      });
      await page.goto(`/admin/projects/${project.slug}/edit`);
      const docs = page.getByRole("region", { name: "Documents", exact: true });
      await expect(docs.getByText(project.retainedLabel, { exact: true })).toBeVisible();
      await expect(docs.getByText(project.label, { exact: true })).toHaveCount(0);
    }
  });
}

test("Given a linked council record, a super admin can open its deletion control", async ({
  page,
}) => {
  expect(await adminLogin(page)).toBe(true);
  await page.goto("/admin/projects/project-basa/edit");
  const docs = page.getByRole("region", { name: "Documents", exact: true });
  await docs.getByRole("link", { name: "Open Project Basa Completion Report in Records" }).click();
  await expect(page).toHaveURL(/\/admin\/records\?id=PR-CUR-001$/);
  const record = page.getByRole("dialog", { name: "Record details", exact: true });
  await expect(record.getByText("Project Basa Completion Report", { exact: true })).toBeVisible();
  await expect(record.getByRole("button", { name: "Delete", exact: true })).toBeVisible();
});

test("Given a published official record, deleting it removes its catalog and project entries", async ({
  page,
  request,
}, testInfo) => {
  test.skip(process.env.FTE_E2E_LEGACY_DELETE !== "1", "Run on its own sandbox fixture set.");
  test.skip(testInfo.project.name !== "chromium", "The fixture is shared across browser projects.");
  test.setTimeout(90_000);
  const title = "Resolution RS-CUR-001: Reading Corner Allocation";
  const label = "Resolution RS-CUR-001";
  const routes = [
    ["/", title],
    ["/publication/ay-2026-2027-first-semester", title],
    ["/projects/project-basa", label],
    ["/publication/ay-2026-2027-first-semester/projects/project-basa", label],
  ];
  for (const [path, text] of routes) {
    const response = await request.get(path);
    expect(response.status()).toBe(200);
    expect(await response.text()).toContain(text);
  }

  expect(await adminLogin(page)).toBe(true);
  await page.goto("/admin/records?id=RS-CUR-001");
  const record = page.getByRole("dialog", { name: "Record details", exact: true });
  await expect(record.getByText(title, { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 320, height: 800 });
  await record.getByRole("button", { name: "Delete", exact: true }).click();
  const confirmation = page.getByRole("dialog", { name: `Move “${title}” to Trash?` });
  await confirmation.getByLabel("Type the exact name to confirm").fill(title);
  await confirmation.getByLabel("Reason (at least 10 characters)").fill("Remove the test record.");
  await confirmation.getByRole("button", { name: "Move to Trash", exact: true }).click();
  await expect(confirmation).toBeHidden();
  for (const [path, text] of routes) {
    const response = await request.get(path);
    expect(response.status()).toBe(200);
    expect(await response.text()).not.toContain(text);
  }
});
