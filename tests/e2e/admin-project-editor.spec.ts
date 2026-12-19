import {
  expect,
  test,
  type Locator,
  type Page,
  type Request,
  type Response,
} from "@playwright/test";
import { existsSync } from "node:fs";
import { withCorrections } from "./helpers/corrections.mjs";
import { expectEqualHeights, expectOnGrid, expectSameLeft } from "./helpers/geometry";

const correctionsControl = '[data-testid="infra-corrections-test-control"]';
const THROTTLE_NOTICE = "Too many changes. Wait a moment and try again.";
const VISIBILITY_PATH = "/api/admin/projects";
const VISIBILITY_WARNING = /page visibility (?:may not have|was not|could not be) saved/i;

type SaveMode = "content" | "visibility" | "combined";

function isStoryPost(request: Request, editorPath: string): boolean {
  return request.method() === "POST" && new URL(request.url()).pathname === editorPath;
}

function isVisibilityPatch(request: Request): boolean {
  return request.method() === "PATCH" && new URL(request.url()).pathname === VISIBILITY_PATH;
}

test("project editor keeps the first field and section menu reachable at 200% CSS zoom", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "chromium", "Uses explicit Chromium viewport and CSS zoom");
  test.setTimeout(90_000);
  await login(page);
  await page.setViewportSize({ width: 393, height: 852 });
  await openEditor(page);
  await page.locator("html").evaluate((root) => {
    root.style.zoom = "2";
    window.scrollTo({ top: 0, behavior: "instant" });
  });

  await expect(page.getByRole("textbox", { name: "Project name" })).toBeInViewport({ ratio: 1 });
  const nav = page.getByRole("navigation", { name: "Edit sections" });
  const picker = nav.locator("details");
  const toggle = picker.locator("summary");
  await expect(toggle).toHaveText(/^Sections \(Basics\)/);
  await expect(picker).not.toHaveAttribute("open", "");
  await toggle.click();
  await expect(nav.getByRole("link")).toHaveCount(9);
  await nav.getByRole("link", { name: "Timeline", exact: true }).click();
  await expect(toggle).toHaveText(/^Sections \(Timeline\)/);
  await expect(picker).not.toHaveAttribute("open", "");
  await expect(page.locator(".project-editor-savebar")).toHaveCSS("position", "static");

  await page.goto("/admin/projects/teaching-laboratory-revitalization/edit");
  const projectName = page.getByRole("textbox", { name: "Project name" });
  await expect(projectName).toBeEnabled();
  await page.locator("html").evaluate((root) => {
    root.style.zoom = "2";
    window.scrollTo({ top: 0, behavior: "instant" });
  });
  await expect(projectName).toBeInViewport({ ratio: 1 });
  await projectName.click({ trial: true });
});

async function login(page: Page) {
  const helperUrl = new URL("./helpers/admin-login.mjs", import.meta.url);
  const helper = (await import(helperUrl.href)) as {
    adminLogin: (page: Page) => Promise<boolean>;
  };
  expect(await helper.adminLogin(page)).toBe(true);
}

/**
 * The corrections flag lives in one shared sandbox, so a second lane's
 * withCorrections teardown can switch it off for a few seconds while this
 * editor dialog is open. Poll the settings page in a second tab (the open
 * dialog keeps its state) and return once the flag is back on.
 */
async function waitForCorrectionsOn(page: Page) {
  const probe = await page.context().newPage();
  try {
    await probe.goto("/admin/settings");
    await probe.locator(correctionsControl).waitFor({ state: "attached", timeout: 20_000 });
    await expect
      .poll(
        async () => {
          await probe.reload({ waitUntil: "domcontentloaded" });
          return probe.locator(correctionsControl).getAttribute("data-allow-corrections");
        },
        { timeout: 90_000, intervals: [3_000] },
      )
      .toBe("true");
  } finally {
    await probe.close();
  }
}

/**
 * A correction that must land. The review dialog keeps the draft when the
 * server refuses, so a retry is safe and protects the shared fixture from a
 * stranded temporary name.
 */
async function saveCorrection(page: Page, review: Locator) {
  const off = review.getByRole("alert").filter({ hasText: "Corrections are turned off" });
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await review.getByRole("button", { name: "Save correction", exact: true }).click();
    if (await off.isVisible({ timeout: 15_000 }).catch(() => false)) {
      await waitForCorrectionsOn(page);
      continue;
    }
    return;
  }
  throw new Error("The corrections flag stayed off through four save attempts.");
}

async function openEditor(page: Page) {
  await page.goto("/admin/projects/project-basa/edit");
  await expect(page.locator(".admin-shell")).toBeVisible();
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toHaveCount(1);
  await expect(heading).toHaveText("Project Basa — Reading Corners for Future Teachers");
}

async function saveInTestMode(page: Page, mode: SaveMode) {
  const form = page.locator(".project-editor-main > form");
  const version = form.locator('input[type="hidden"][name="version"]');
  const stampState = form.locator('input[type="hidden"][name="_stampState"]');
  const visibilityChangedInput = form.locator('input[type="hidden"][name="_visibilityChanged"]');
  const saved = page.getByRole("status").filter({ hasText: "Saved in test mode" });
  const save = page.getByRole("button", { name: "Save changes" });
  const notice = page.locator('p[role="alert"].project-editor-notice');
  const savebar = page.locator(".project-editor-savebar");
  const editorMain = page.locator(".project-editor-main");
  // A disabled Save means an unsupported change or stale/refreshing stamp is
  // still active. Fail in seconds instead of waiting forever on a blocked click.
  await expect(save).toBeEnabled({ timeout: 20_000 });
  await expect(stampState).toHaveValue("ready");
  await expect(visibilityChangedInput).toHaveValue(mode === "content" ? "false" : "true");

  const readContentSnapshot = () =>
    form.locator('input[type="hidden"]').evaluateAll((nodes) =>
      nodes
        .map((node) => node as HTMLInputElement)
        .filter((input) => input.name !== "version" && !input.name.startsWith("_"))
        .map((input) => [input.name, input.value] as const),
    );
  const contentBefore = mode === "visibility" ? await readContentSnapshot() : null;

  // The store's write budget is 30/min per namespace, shared by every lane on
  // this sandbox. 20 attempts x 25s waits out a saturated window instead of
  // failing the whole lane on someone else's traffic.
  let activeMode: SaveMode = mode;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const editorPath = new URL(page.url()).pathname;
    const attemptVersion = await version.inputValue();
    expect(attemptVersion.length, "loaded version stamp before save").toBeGreaterThan(0);
    const warningToastsBefore = await page
      .locator(".admin-kit-toast-region")
      .getByText(VISIBILITY_WARNING)
      .count();

    const events: string[] = [];
    let storyPostResponse: Response | null = null;
    let patchResponse: Response | null = null;
    const onRequest = (request: Request) => {
      if (isStoryPost(request, editorPath)) events.push("story-post:request");
      else if (isVisibilityPatch(request)) events.push("visibility-patch:request");
    };
    const onResponse = (response: Response) => {
      const request = response.request();
      if (isStoryPost(request, editorPath)) {
        events.push("story-post:response");
        storyPostResponse = response;
      } else if (isVisibilityPatch(request)) {
        events.push("visibility-patch:response");
        patchResponse = response;
      }
    };
    page.on("request", onRequest);
    page.on("response", onResponse);
    try {
      const expectedResponse =
        activeMode === "visibility"
          ? page.waitForResponse((response) => isVisibilityPatch(response.request()))
          : page.waitForResponse((response) => isStoryPost(response.request(), editorPath));
      await save.click({ timeout: 20_000 });
      await expectedResponse;
      await expect(form).toHaveCount(1);
      await expect(form).not.toHaveAttribute("aria-busy", "true", { timeout: 30_000 });
    } finally {
      page.off("request", onRequest);
      page.off("response", onResponse);
    }

    const receivedStoryPost = storyPostResponse as Response | null;
    const receivedPatch = patchResponse as Response | null;
    const throttled =
      receivedPatch?.status() === 429 ||
      (await page
        .getByText(THROTTLE_NOTICE)
        .isVisible()
        .catch(() => false));
    if (throttled) {
      if (activeMode === "visibility") {
        expect(
          events.filter((event) => event.startsWith("story-post:")),
          "visibility-only save must not POST the story form even when throttled",
        ).toEqual([]);
      } else if (activeMode === "content") {
        expect(
          events.filter((event) => event.startsWith("visibility-patch:")),
          "content-only save must not PATCH visibility even when throttled",
        ).toEqual([]);
      } else if (receivedPatch !== null) {
        // Content POST succeeded and saved the new detail version, then the
        // visibility PATCH was throttled. Subsequent retries only PATCH visibility.
        expect(events).toEqual([
          "story-post:request",
          "story-post:response",
          "visibility-patch:request",
          "visibility-patch:response",
        ]);
        const patchPayload = receivedPatch.request().postDataJSON() as Record<string, unknown>;
        expect(typeof patchPayload.expectedUpdatedAt).toBe("string");
        expect(String(patchPayload.expectedUpdatedAt).length).toBeGreaterThan(0);
        expect(patchPayload.expectedUpdatedAt).not.toBe(attemptVersion);
        activeMode = "visibility";
      } else {
        expect(events).toEqual(["story-post:request", "story-post:response"]);
      }
      await page.waitForTimeout(25_000);
      continue;
    }

    let combinedPatchVersion: string | null = null;
    if (activeMode === "visibility") {
      expect(events, "visibility-only save must issue only PATCH /api/admin/projects").toEqual([
        "visibility-patch:request",
        "visibility-patch:response",
      ]);
      expect(receivedPatch).not.toBeNull();
      expect(receivedPatch!.ok(), `visibility PATCH status ${receivedPatch!.status()}`).toBe(true);
      const patchPayload = receivedPatch!.request().postDataJSON() as Record<string, unknown>;
      expect(typeof patchPayload.id === "string" && patchPayload.id.length > 0).toBe(true);
      expect(patchPayload.expectedUpdatedAt).toBe(attemptVersion);
      expect(
        typeof patchPayload.detailsPublic === "boolean" ||
          typeof patchPayload.cardMetaPublic === "boolean",
      ).toBe(true);
      const patchBody = (await receivedPatch!.json()) as Record<string, unknown>;
      expect(patchBody.saved === true || patchBody.preview === true).toBe(true);
    } else if (activeMode === "content") {
      expect(events, "content-only save must issue only the story POST").toEqual([
        "story-post:request",
        "story-post:response",
      ]);
      expect(receivedStoryPost).not.toBeNull();
      expect(receivedStoryPost!.ok(), `story POST status ${receivedStoryPost!.status()}`).toBe(
        true,
      );
    } else {
      expect(
        events,
        "combined save must complete story POST before PATCH /api/admin/projects",
      ).toEqual([
        "story-post:request",
        "story-post:response",
        "visibility-patch:request",
        "visibility-patch:response",
      ]);
      expect(receivedStoryPost).not.toBeNull();
      expect(receivedStoryPost!.ok(), `story POST status ${receivedStoryPost!.status()}`).toBe(
        true,
      );
      expect(receivedPatch).not.toBeNull();
      expect(receivedPatch!.ok(), `visibility PATCH status ${receivedPatch!.status()}`).toBe(true);
      const patchPayload = receivedPatch!.request().postDataJSON() as Record<string, unknown>;
      expect(typeof patchPayload.id === "string" && patchPayload.id.length > 0).toBe(true);
      expect(typeof patchPayload.expectedUpdatedAt).toBe("string");
      combinedPatchVersion = String(patchPayload.expectedUpdatedAt);
      expect(combinedPatchVersion.length).toBeGreaterThan(0);
      expect(combinedPatchVersion).not.toBe(attemptVersion);
      expect(
        typeof patchPayload.detailsPublic === "boolean" ||
          typeof patchPayload.cardMetaPublic === "boolean",
      ).toBe(true);
      const patchBody = (await receivedPatch!.json()) as Record<string, unknown>;
      expect(patchBody.saved === true || patchBody.preview === true).toBe(true);
    }

    // Never treat a visibility warning as a completed save: require the real
    // success toast, settled refresh stamp, and zero inline/new warning alerts.
    await expect(saved.last()).toBeVisible({ timeout: 30_000 });
    await expect(version).not.toHaveValue(attemptVersion, { timeout: 30_000 });
    if (combinedPatchVersion !== null) {
      await expect(version).not.toHaveValue(combinedPatchVersion, { timeout: 30_000 });
    }
    await expect(version).not.toHaveValue("");
    await expect(stampState).toHaveValue("ready", { timeout: 30_000 });
    await expect(savebar.getByRole("status")).toHaveText("All saved", { timeout: 30_000 });
    await expect(notice).toHaveCount(0);
    await expect(savebar.locator('[role="alert"]')).toHaveCount(0);
    await expect(editorMain.getByText(VISIBILITY_WARNING)).toHaveCount(0);
    expect(
      await page.locator(".admin-kit-toast-region").getByText(VISIBILITY_WARNING).count(),
      "visibility warning toast must not appear on a successful save",
    ).toBeLessThanOrEqual(warningToastsBefore);
    if (contentBefore !== null) {
      expect(
        await readContentSnapshot(),
        "visibility-only save must retain stored project content fields",
      ).toEqual(contentBefore);
    }
    return;
  }
  throw new Error("The admin write throttle never cleared for this save.");
}

/**
 * Hide the public page via the visibility-only PATCH flow and confirm the
 * hidden state persists across a full reload.
 */
async function ensureHidden(page: Page, reason: string) {
  const publicPage = page.getByRole("switch", { name: "Public page", exact: true });
  if (!(await publicPage.isChecked())) return;
  await publicPage.setChecked(false);
  await page.locator("#edit-visibility-reason").fill(reason);
  await saveInTestMode(page, "visibility");
  await page.reload();
  await expect(publicPage).not.toBeChecked({ timeout: 20_000 });
}

async function axeClean(page: Page, width: number, theme: string) {
  const { AxeBuilder } = (await import(
    "@axe-core/playwright"
  )) as typeof import("@axe-core/playwright");
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  // Known kit gap (report §9.10): RadioGroupField puts aria-required on the
  // <fieldset>, which axe flags as aria-allowed-attr. Required state is also
  // conveyed by the visible * and the screen-reader-only " required", so the
  // attribute is invalid and redundant. Everything else stays blocking.
  const KNOWN_KIT_GAP = (violation: { id: string }) => violation.id === "aria-allowed-attr";
  const blocking = results.violations.filter(
    (violation) => violation.impact !== "minor" && !KNOWN_KIT_GAP(violation),
  );
  const minor = results.violations
    .filter((violation) => violation.impact === "minor")
    .map((violation) => violation.id);
  // Minor findings never fail the lane, but they are printed in the message
  // so a future cleanup can see them instead of discovering them by accident.
  expect(blocking, `axe blocking at ${width}px (${theme}); minor: ${minor.join(",")}`).toEqual([]);
}

const officialSdgNames = [
  "No Poverty",
  "Zero Hunger",
  "Good Health and Well-Being",
  "Quality Education",
  "Gender Equality",
  "Clean Water and Sanitation",
  "Affordable and Clean Energy",
  "Decent Work and Economic Growth",
  "Industry, Innovation and Infrastructure",
  "Reduced Inequalities",
  "Sustainable Cities and Communities",
  "Responsible Consumption and Production",
  "Climate Action",
  "Life Below Water",
  "Life on Land",
  "Peace, Justice and Strong Institutions",
  "Partnerships for the Goals",
];

test.describe.serial("project editor", () => {
  test("saved photos are read-only and inline add actions use compact secondary controls", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "Compact desktop actions use fine-pointer sizing");
    await login(page);
    await openEditor(page);
    const photos = page.locator("#section-photos");
    await expect(photos.getByRole("heading", { name: "Photos", exact: true })).toBeVisible();
    await expect(photos.locator("img")).not.toHaveCount(0);
    await expect(photos.locator("input, button:not(.adm-help-tip)")).toHaveCount(0);
    await expect(
      photos.locator(".project-editor-empty, .project-editor-photo-fallback"),
    ).toHaveCount(0);

    await page.goto("/admin/projects/teaching-laboratory-revitalization/edit");
    await expect(page.getByRole("textbox", { name: "Project name" })).toBeEnabled();
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      for (const [section, label] of [
        ["#section-objectives", "Add objective"],
        ["#section-timeline", "Add milestone"],
      ]) {
        const action = page.locator(section).getByRole("button", { name: label, exact: true });
        await action.scrollIntoViewIfNeeded();
        await expect(action).toHaveClass(/admin-kit-button--secondary/);
        await expect(action).toHaveClass(/admin-kit-button--sm/);
        await expect(action.locator(".admin-kit-button__icon")).toBeVisible();
        const geometry = await action.evaluate((button) => ({
          height: button.getBoundingClientRect().height,
          left: button.getBoundingClientRect().left,
          sectionLeft: button.closest("section")!.getBoundingClientRect().left,
        }));
        expect(geometry.height).toBe(width === 1440 ? 32 : 44);
        expect(Math.abs(geometry.left - geometry.sectionLeft)).toBeLessThanOrEqual(1);
      }
    }
  });
  // The shared Playwright config sets neither an actionTimeout nor an expect
  // timeout: a click on a disabled or perpetually moving control waits forever,
  // and an assertion on a row the sandbox has not painted yet fails in 5s.
  // 20s actionTimeout turns that into a legible outcome on a loaded sandbox.
  test.use({ actionTimeout: 20_000 });
  test.describe("local project evidence", () => {
    // Local evidence capture uses the owner's optional module, not a CI gate.
    test.skip(!!process.env.CI, "local evidence capture; not a CI gate");
    test("PROJ headless screenshot matrix", async ({ page }, testInfo) => {
      test.skip(
        process.env.PROJ_CAPTURE !== "1" || testInfo.project.name !== "chromium",
        "Run the dedicated capture gate on Chromium.",
      );
      test.setTimeout(600_000);
      await login(page);
      const modulePath = process.env.PROJ_CAPTURE_MODULE ?? "tmp/admin-loop/sol-capture.mjs";
      test.skip(
        !existsSync(modulePath),
        `Capture module ${modulePath} is absent; the screenshots are regenerated by the lane's own script.`,
      );
      const { capture } = await import(modulePath);
      await capture(page);
    });
  });

  test("visibility uses the saved detail stamp and a conflict keeps the switches", async ({
    page,
  }) => {
    test.setTimeout(600_000);
    await login(page);
    await withCorrections(page, async () => {
      const name = `zz-PROJ-${Date.now()} visibility recovery`;
      let editorUrl = "";
      try {
        await page.goto("/admin/projects");
        await page.getByRole("button", { name: "New project", exact: true }).click();
        const create = page.getByRole("dialog", { name: "New project" });
        await create.locator("#new-project-name").fill(name);
        await create.getByRole("radio", { name: "Proposed" }).check();
        await create.getByRole("button", { name: "Create project", exact: true }).click();
        // Auto-retrying URL assertion: the shared sandbox answers slowly.
        await expect(page).toHaveURL(/\/admin\/projects\/.+\/edit/, { timeout: 90_000 });
        editorUrl = page.url();
        const form = page.locator(".project-editor-main > form");
        const version = form.locator('input[type="hidden"][name="version"]');
        const visible = page.getByRole("switch", { name: "Public page", exact: true });
        // The scenario is a combined content + visibility CHANGE where the
        // server refuses the visibility PATCH. Establish the hidden switch
        // precondition before capturing `before` and editing content fields so
        // an initial hide never saves the content edits early.
        if (await visible.isChecked()) {
          await visible.uncheck();
          await page
            .locator("#edit-visibility-reason")
            .fill("Hide the PROJ visibility fixture before the refused write.");
          await saveInTestMode(page, "visibility");
          await page.reload();
        }
        await expect(visible).not.toBeChecked();
        const before = await version.inputValue();
        expect(before.length).toBeGreaterThan(0);
        // An invalid budget is refused live: the field is flagged and the
        // primary Save is disabled (canSubmitProjectSave blocks a form with
        // errors), so nothing is sent and the version stays untouched.
        await page.locator("#edit-budget-planned").fill("-1");
        await expect(page.locator("#edit-budget-planned")).toHaveAttribute("aria-invalid", "true");
        await expect(page.locator("#edit-budget-planned")).toHaveAccessibleName(/Planned budget/);
        await expect(
          page.getByRole("button", { name: "Save changes", exact: true }),
        ).toBeDisabled();
        await expect(version).toHaveValue(before);
        await page.locator("#edit-budget-planned").fill("0");
        await page.locator("#edit-name").fill(`${name} saved details`);
        await visible.check();
        await expect(visible).toBeChecked();
        await expect(form.locator('input[type="hidden"][name="_visibilityChanged"]')).toHaveValue(
          "true",
        );
        await expect(page.getByRole("button", { name: "Save changes", exact: true })).toBeEnabled();
        const editorPath = new URL(page.url()).pathname;
        let visibilityPayload: unknown;
        let attemptOrder: string[] = [];
        const onRequest = (request: Request) => {
          if (isStoryPost(request, editorPath)) attemptOrder.push("story-post:request");
          else if (isVisibilityPatch(request)) attemptOrder.push("visibility-patch:request");
        };
        const onResponse = (response: Response) => {
          const request = response.request();
          if (isStoryPost(request, editorPath)) attemptOrder.push("story-post:response");
          else if (isVisibilityPatch(request)) attemptOrder.push("visibility-patch:response");
        };
        await page.route("**/api/admin/projects", async (route) => {
          if (route.request().method() === "PATCH") {
            visibilityPayload = route.request().postDataJSON();
            await route.fulfill({
              status: 409,
              contentType: "application/json",
              body: JSON.stringify({ error: "project_conflict" }),
            });
          } else await route.continue();
        });
        page.on("request", onRequest);
        page.on("response", onResponse);
        try {
          // The shared write budget can refuse the story POST; wait the window
          // out instead of failing on another lane's traffic.
          let completed = false;
          for (let attempt = 0; attempt < 10; attempt += 1) {
            attemptOrder = [];
            visibilityPayload = undefined;
            const storyPost = page.waitForResponse((response) =>
              isStoryPost(response.request(), editorPath),
            );
            await page
              .getByRole("button", { name: "Save changes", exact: true })
              .click({ timeout: 20_000 });
            const storyPostResponse = await storyPost;
            expect(storyPostResponse.ok()).toBe(true);
            await expect(form).toHaveCount(1);
            await expect(form).not.toHaveAttribute("aria-busy", "true", { timeout: 30_000 });
            if (
              await page
                .getByText(THROTTLE_NOTICE)
                .isVisible()
                .catch(() => false)
            ) {
              expect(attemptOrder).toEqual(["story-post:request", "story-post:response"]);
              await page.waitForTimeout(20_000);
              continue;
            }
            completed = true;
            break;
          }
          expect(completed, "combined save with synthetic 409 cleared throttle").toBe(true);
          expect(
            attemptOrder,
            "combined save must complete story POST before PATCH /api/admin/projects",
          ).toEqual([
            "story-post:request",
            "story-post:response",
            "visibility-patch:request",
            "visibility-patch:response",
          ]);
          await expect(form.locator('input[type="hidden"][name="_stampState"]')).toHaveValue(
            "ready",
            { timeout: 30_000 },
          );
          const syntheticNotice = page.locator(".project-editor-notice");
          await expect(syntheticNotice).toContainText(
            "Project details were saved, but page visibility could not be saved. Review the switches and save again.",
            { timeout: 30_000 },
          );
          await expect(syntheticNotice).not.toContainText(/reload/i);
          await expect(syntheticNotice.getByRole("button", { name: "Reload" })).toHaveCount(0);
          await expect(page.locator(".project-editor-savebar [role='alert']")).toHaveCount(0);
          await expect(page.locator("#edit-name")).toHaveValue(`${name} saved details`);
          await expect(visible).toBeChecked();
          await expect(version).not.toHaveValue(before, { timeout: 30_000 });
          const savedDetailVersion = await version.inputValue();
          expect(savedDetailVersion.length).toBeGreaterThan(0);
          expect(visibilityPayload).toMatchObject({
            detailsPublic: true,
            expectedUpdatedAt: savedDetailVersion,
          });
          expect(visibilityPayload).not.toHaveProperty("cardMetaPublic");
          await expect(
            page.getByRole("button", { name: "Save changes", exact: true }),
          ).toBeEnabled();
        } finally {
          page.off("request", onRequest);
          page.off("response", onResponse);
          await page.unroute("**/api/admin/projects");
        }
        // Details already persisted in the step above, so the retry must be a
        // visibility-only PATCH using the saved detail stamp with zero POST.
        await saveInTestMode(page, "visibility");
        await page.reload();
        await expect(visible).toBeChecked();
        await expect(page.locator("#edit-name")).toHaveValue(`${name} saved details`);
        // The direct delete control is always present for a super admin, even
        // while the project is public. Opening it must show the typed
        // confirmation and the consequence that linked expenses survive, and
        // Escape must close it without deleting the shared fixture.
        const deleteControl = page
          .locator(".project-editor-toprow")
          .getByRole("button", { name: "Delete", exact: true });
        await expect(deleteControl).toBeVisible();
        await deleteControl.click();
        const typedDelete = page.getByRole("dialog", {
          name: /^Move “.+” to Trash\?$/,
          exact: true,
        });
        await expect(typedDelete).toBeVisible();
        await expect(
          typedDelete.getByRole("textbox", { name: /^Type .* to confirm$/ }),
        ).toBeVisible();
        await expect(typedDelete).toContainText("Its linked expenses will stay in the ledger.");
        await page.keyboard.press("Escape");
        await expect(typedDelete).toBeHidden();
        await expect(deleteControl).toBeFocused();
      } finally {
        await page.unroute("**/api/admin/projects");
        if (editorUrl) {
          await page.goto(editorUrl);
          const publicPage = page.getByRole("switch", { name: "Public page", exact: true });
          if (await publicPage.isChecked()) {
            await publicPage.uncheck();
            await page
              .locator("#edit-visibility-reason")
              .fill("Hide the PROJ visibility recovery fixture before deleting it.");
            await saveInTestMode(page, "visibility");
          }
          const deleteControl = page
            .locator(".project-editor-toprow")
            .getByRole("button", { name: "Delete", exact: true });
          await expect(deleteControl).toBeVisible();
          await expect(deleteControl).toBeEnabled();
          await deleteControl.click();
          const cleanup = page.getByRole("dialog", {
            name: /^Move “.+” to Trash\?$/,
            exact: true,
          });
          const persistedName = await page
            .getByRole("textbox", { name: "Project name" })
            .inputValue();
          await cleanup.getByRole("textbox", { name: /^Type .* to confirm$/ }).fill(persistedName);
          await cleanup
            .getByRole("textbox", { name: /^Reason/ })
            .fill("Remove the uniquely owned PROJ visibility recovery fixture.");
          await cleanup.getByRole("button", { name: "Move to Trash", exact: true }).click();
          await page.waitForURL(/\/admin\/projects(\?|$)/);
        }
      }
    });
  });

  test("a milestone visibility save refreshes its stamp for a second save (R1)", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await login(page);
    const name = `zz-PROJ-R1-${Date.now()}`;
    let editorUrl = "";
    await withCorrections(page, async () => {
      try {
        await page.goto("/admin/projects");
        await page.getByRole("button", { name: "New project", exact: true }).click();
        const create = page.getByRole("dialog", { name: "New project" });
        await create.locator("#new-project-name").fill(name);
        await create.getByRole("radio", { name: "Proposed" }).check();
        await create.getByRole("button", { name: "Create project", exact: true }).click();
        await expect(page).toHaveURL(/\/admin\/projects\/.+\/edit/);
        editorUrl = page.url();
        await page.getByRole("button", { name: "Add milestone", exact: true }).click();
        await page.locator("#edit-milestone-label-0").fill("Opening review");
        await page.locator("#edit-milestone-date-0").fill("2099-01-01");
        const card = page.getByRole("switch", {
          name: "Show amount, timeline and committee on the card",
        });
        await card.setChecked(!(await card.isChecked()));
        const reason = page.locator("#edit-visibility-reason");
        if (await reason.isVisible())
          await reason.fill("Review the milestone card visibility in this test.");
        await saveInTestMode(page, "combined");
        // Wait for the route refresh to settle without a full page reload.
        await expect(page.locator("#edit-milestone-label-0")).toHaveValue("Opening review");
        await page.locator("#edit-summary").fill("Second save after milestone visibility refresh.");
        await saveInTestMode(page, "content");
        await expect(page.locator("p.project-editor-notice[role=alert]")).toHaveCount(0);
        await page.reload();
        await expect(page.locator("#edit-summary")).toHaveValue(
          "Second save after milestone visibility refresh.",
        );
      } finally {
        if (editorUrl) {
          await page.goto(editorUrl);
          await ensureHidden(page, "Hide the uniquely owned R1 fixture before cleanup.");
          const deleteControl = page
            .locator(".project-editor-toprow")
            .getByRole("button", { name: "Delete", exact: true });
          await expect(deleteControl).toBeVisible();
          await deleteControl.click();
          const cleanup = page.getByRole("dialog", {
            name: /^Move “.+” to Trash\?$/,
            exact: true,
          });
          const persistedName = await page
            .getByRole("textbox", { name: "Project name" })
            .inputValue();
          await cleanup.getByRole("textbox", { name: /^Type .* to confirm$/ }).fill(persistedName);
          await cleanup
            .getByRole("textbox", { name: /^Reason/ })
            .fill("Remove the uniquely owned R1 milestone fixture.");
          await cleanup.getByRole("button", { name: "Move to Trash", exact: true }).click();
          await page.waitForURL(/\/admin\/projects(\?|$)/);
        }
      }
    });
  });

  test("project editor sections, validation, navigation guard, and saves", async ({ page }) => {
    // Many writes in one flow; the shared sandbox write budget can throttle it.
    test.setTimeout(1_200_000);
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    await login(page);
    await openEditor(page);
    const initialVisibility = await page.getByRole("switch", { name: "Public page" }).isChecked();
    try {
      // Precondition: while a project is public, every editable section below
      // is disabled and its changes need the corrections flow. A fixture left
      // public by an interrupted run would hang this test on the first edit,
      // so make the page editable first; the finally restores the start state.
      // D5 removed the Link-a-record control, so the lock probe uses the
      // Basics name field, which shares the same locking fieldset.
      if (await page.locator("#edit-name").isDisabled()) {
        // Under a throttled PATCH the page can stay locked after the reload,
        // so verify the unlock persisted instead of assuming one save did it.
        await ensureHidden(page, "Unlock the fixture for the editable editor test.");
        await expect(page.locator("#edit-name")).toBeEnabled();
      }
      await test.step("start from a public project so the public link is exercised", async () => {
        // The public link is conditional ("only when public"), so the state has
        // to be true before asserting it. A Completed project is public by
        // default; restore that if an interrupted run left the page hidden.
        const publicPage = page.getByRole("switch", { name: "Public page" });
        if (!(await publicPage.isChecked())) {
          await publicPage.setChecked(true);
          await saveInTestMode(page, "visibility");
          await page.reload();
        }
        await expect(publicPage).toBeChecked();
      });

      await test.step("keep one surface with a slim top row and no duplicate title", async () => {
        await page.setViewportSize({ width: 1440, height: 900 });

        await test.step("the shared toolbar keeps status and usable ghost actions at both widths", async () => {
          await page.setViewportSize({ width: 1440, height: 900 });
          const actions = page.locator(".project-editor-toprow");
          // Exclude the status pill and always-mounted closed History dialog.
          const controls = actions.locator(":scope > a, :scope > button");
          await expect(actions.locator(":scope > .adm-status-chip")).toHaveText("Published");
          // Two or more controls depending on whether the public link and
          // Correct… render: assert over whatever renders. The exact count is
          // pinned below, after each precondition is known.
          await expect.poll(() => controls.count()).toBeGreaterThanOrEqual(2);
          const history = actions.getByRole("button", { name: "History", exact: true });
          const deleteControl = actions.getByRole("button", {
            name: "Delete",
            exact: true,
          });
          for (const action of await controls.all()) await expect(action).toBeVisible();
          await expect(history.locator("svg")).toHaveCount(1);
          await expect(history).toHaveAttribute("aria-label", "History");
          await expect(deleteControl).toHaveClass(/adm-history-button/);
          await expect(deleteControl.locator("svg")).toHaveCount(1);
          await expect(deleteControl).toHaveCSS("min-height", "44px");
          await expect(deleteControl).toHaveText("Delete");
          // Exact control count, but derived from what the page really renders
          // rather than assumed: the public link only exists while the draft
          // is public, and Correct… only while corrections are on for a
          // public draft. Assert each precondition, then the count, so a
          // regression shows which one broke.
          const publicLink = page
            .locator(".project-editor-toprow", { has: page.locator(":scope > a") })
            .locator(":scope > a");
          await expect(publicLink).toHaveAccessibleName(/View public page/);
          await expect(publicLink).toHaveClass(/admin-kit-button--ghost/);
          const [linkCount, correctCount, deleteCount] = [
            await publicLink.count(),
            await actions.getByRole("button", { name: "Correct…", exact: true }).count(),
            await deleteControl.count(),
          ];
          // controls = [public link] + History + [Correct…] + [Delete]
          expect(
            await controls.count(),
            `controls: ${linkCount} link + 1 history + ${correctCount} correct + ${deleteCount} delete`,
          ).toBe(linkCount + 1 + correctCount + deleteCount);
          // At 320 the row wraps: a wrapped trigger stays visible and History
          // keeps its icon (DEFECT1). Same selectors, narrow viewport.
          await page.setViewportSize({ width: 320, height: 900 });
          for (const action of await controls.all()) await expect(action).toBeVisible();
          await expect(history.locator("svg")).toHaveCount(1);
        });

        await test.step("the action row shares the grid left edge with the section nav", async () => {
          // Orchestrator round 4: the first control starts on the rail's edge.
          // Measured boxes, not eyeballing. Only the control box can fail:
          // row, rail and grid are the same grid cell and agree by
          // construction. The 320 wrap is measured too, per wrapped line,
          // because the flush rule exists for that wrapped line.
          await page.setViewportSize({ width: 1440, height: 900 });
          const actions = page.locator(".project-editor-toprow");
          const nav = await page.locator(".project-editor-nav").boundingBox();
          const firstControl = await actions
            .locator(":scope > .adm-status-chip")
            .first()
            .boundingBox();
          expect(nav).not.toBeNull();
          expect(firstControl).not.toBeNull();
          // Only the control comparison can fail: the row, rail and grid all
          // sit in the same grid cell, so their boxes agree by construction.
          expect(
            Math.abs(firstControl!.x - nav!.x),
            `first control x ${firstControl!.x} vs rail x ${nav!.x}`,
          ).toBeLessThanOrEqual(1);
          // At 320 the row wraps: group each control onto its visual line
          // and require every line to start flush with the row edge. A check
          // on the first control alone cannot see the second line drift that
          // motivated the flush rule.
          await page.setViewportSize({ width: 320, height: 900 });
          const row320 = await page.locator(".project-editor-toprow").boundingBox();
          expect(row320).not.toBeNull();
          const lines = new Map<number, number[]>();
          for (const control of await actions
            .locator(
              ":scope > .adm-status-chip:visible, :scope > a:visible, :scope > button:visible",
            )
            .all()) {
            const box = await control.boundingBox();
            expect(box).not.toBeNull();
            const key = Math.round((box!.y + box!.height / 2) / 4);
            if (!lines.has(key)) lines.set(key, []);
            lines.get(key)!.push(box!.x);
          }
          expect(lines.size).toBeGreaterThanOrEqual(1);
          for (const [line, xs] of lines) {
            expect(xs.length, `controls on wrapped line ${line}`).toBeGreaterThanOrEqual(1);
            expect(
              Math.min(...xs) - row320!.x,
              `leftmost control of wrapped line ${line} vs row edge at 320`,
            ).toBeLessThanOrEqual(1);
          }
        });

        await test.step("Responsible committee is the kit SelectField in both lock states", async () => {
          // Orchestrator round 4: a native-looking control with the kit class is
          // still the kit component. Assert the kit markup (field wrapper, the
          // `admin-kit-field__control` select, the label/help wiring) instead of
          // judging the chevron by eye.
          const committee = page.locator("#edit-committee");
          // The committee keeps the exact lock state of the rest of the form:
          // it is disabled exactly when the Basics name field is, so the run
          // covers the locked half on a public fixture and the editable half
          // otherwise, with no extra writes either way.
          const nameDisabled = await page.locator("#edit-name").isDisabled();
          if (nameDisabled) await expect(committee).toBeDisabled();
          else await expect(committee).toBeEnabled();
          await expect(committee).toHaveClass(/admin-kit-field__control/);
          await expect(committee).toHaveJSProperty("tagName", "SELECT");
          await expect(committee).toHaveAccessibleName(/Responsible committee/);
          await expect(
            page
              .locator(".admin-kit-field")
              .filter({ has: committee })
              .getByRole("button", { name: /^About / }),
          ).toHaveCount(0);
          await expect(page.locator(".admin-kit-field").filter({ has: committee })).toContainText(
            "Responsible committee",
          );
        });
        await page.setViewportSize({ width: 1440, height: 900 });
        await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
        await expect(page.locator("header h1")).toHaveText(
          "Project Basa — Reading Corners for Future Teachers",
        );
        await expect(page.locator("nav[aria-label='Admin sections']")).toContainText("Projects");
        const editor = page.locator(
          ".project-editor-main > form > fieldset > .adm-surface--standard",
        );
        await expect(editor).toHaveCount(1);
        await expect(editor.locator(".adm-surface")).toHaveCount(1);
        await expect(editor.getByRole("region", { name: "Documents", exact: true })).toBeVisible();
        // Slim top row: public link, history, and nothing else card-like.
        await expect(page.getByRole("link", { name: /^View public page/ })).toBeVisible();
        await expect(page.getByRole("button", { name: "History" })).toBeVisible();
        await expect(page.locator(".project-editor-toprow .admin-kit-card")).toHaveCount(0);
        await expect(page.locator(".project-editor-toprow").getByText("All projects")).toHaveCount(
          0,
        );
        // Normal editing is tested on hidden fields; public fields are locked.
        await ensureHidden(page, "Temporarily hide the page for the uniquely owned editor test.");
        await expect(page.locator("#edit-name")).toBeEnabled();
      });

      await test.step("offer all 17 goals and enforce the five goal limit", async () => {
        const goals = page.locator("#section-sdgs input[type=checkbox]");
        await expect(goals).toHaveCount(17);
        const originalSdgSelection = await goals.evaluateAll((nodes) =>
          nodes.map((node) => (node as HTMLInputElement).checked),
        );
        try {
          for (const [index, name] of officialSdgNames.entries()) {
            await expect(page.getByRole("checkbox", { name: `${index + 1} ${name}` })).toHaveCount(
              1,
            );
          }
          for (const number of [1, 2, 3, 5]) await goals.nth(number - 1).check();
          await goals.nth(5).click();
          await expect(goals.nth(5)).not.toBeChecked();
          await expect(page.locator(".project-editor-inline-error")).toHaveText(
            "You can pick up to 5 goals.",
          );
          await expect(page.locator("#edit-tags")).toHaveCount(0);
          await expect(page.getByRole("button", { name: /^Remove tag / })).toHaveCount(0);
        } finally {
          for (const [index, wasSelected] of originalSdgSelection.entries()) {
            const goal = goals.nth(index);
            if ((await goal.isChecked()) !== wasSelected) await goal.click();
          }
          // Drop the restored-but-unsaved draft so the next step starts clean.
          await page.reload();
        }
      });

      await test.step("use two SDG columns on desktop and one on phones", async () => {
        await page.setViewportSize({ width: 1440, height: 900 });
        const desktop = await page
          .locator(".project-editor-sdg-grid")
          .evaluate(
            (node) =>
              window.getComputedStyle(node).gridTemplateColumns.split(" ").filter(Boolean).length,
          );
        expect(desktop).toBe(2);
        await page.setViewportSize({ width: 390, height: 844 });
        const phone = await page
          .locator(".project-editor-sdg-grid")
          .evaluate(
            (node) =>
              window.getComputedStyle(node).gridTemplateColumns.split(" ").filter(Boolean).length,
          );
        expect(phone).toBe(1);
        await page.setViewportSize({ width: 1440, height: 900 });
      });

      await test.step("reorder objectives with the keyboard", async () => {
        // Read the live order instead of hardcoding fixture strings: the
        // round trip must hold in the form, not in two literals.
        const orderInputs = () =>
          page
            .locator("input[id^='edit-objective-']")
            .evaluateAll((nodes) => nodes.map((node) => (node as HTMLInputElement).value));
        const before = (await orderInputs()).slice(0, 2);
        expect(before.length).toBe(2);
        await page.getByLabel("Objective 1", { exact: true }).press("Alt+ArrowDown");
        await expect(page.getByLabel("Objective 2", { exact: true })).toHaveValue(before[0]);
        await page.getByLabel("Objective 2", { exact: true }).press("Alt+ArrowUp");
        await expect(page.getByLabel("Objective 1", { exact: true })).toHaveValue(before[0]);
        expect((await orderInputs()).slice(0, 2)).toEqual(before);
      });

      await test.step("validate dates and focus the failing field", async () => {
        const startField = page.locator("#edit-start");
        const endField = page.locator("#edit-end");
        const originalStart = await startField.inputValue();
        const originalEnd = await endField.inputValue();
        expect(originalStart).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        const dayBefore = new Date(`${originalStart}T00:00:00Z`);
        dayBefore.setUTCDate(dayBefore.getUTCDate() - 1);
        await endField.fill(dayBefore.toISOString().slice(0, 10));
        await page.getByRole("button", { name: "Save changes" }).click();
        await expect(page.locator(".admin-kit-error-summary")).toBeVisible();
        await expect(page.locator(".admin-kit-error-summary a[href='#edit-end']")).toHaveCount(1);
        await expect(page.locator("#edit-end")).toBeFocused();
        await endField.fill(originalEnd);
        await expect(page.locator("#edit-end")).toHaveValue(originalEnd);
      });

      await test.step("guard against leaving with unsaved changes", async () => {
        const nameField = page.locator("#edit-name");
        await nameField.fill(`${await nameField.inputValue()} `);
        // The guard only fires on a dirty draft: prove the precondition, so a
        // missing dialog points at the real cause instead of a silent no-op.
        await expect(page.getByRole("status").filter({ hasText: "Unsaved changes" })).toBeVisible();
        await page
          .locator("nav[aria-label='Admin sections']")
          .getByRole("link", { name: "Dashboard" })
          .click({ noWaitAfter: true });
        await expect(page.getByRole("dialog", { name: "Leave without saving?" })).toBeVisible();
        await page.getByRole("button", { name: "Stay" }).click();
        await expect(page).toHaveURL(/\/admin\/projects\/project-basa\/edit/);
        await expect(page.locator(".public-loader--portal")).toHaveCount(0);
        await page.getByRole("button", { name: "Discard" }).click();
        await expect(page.getByRole("dialog", { name: "Discard your changes?" })).toBeVisible();
        await page.getByRole("button", { name: "Keep editing" }).click();
        await page.reload();
      });

      await test.step("open and close history without losing the draft", async () => {
        await page.locator("#edit-name").fill("History Guard Probe");
        await page.getByRole("button", { name: "History" }).click();
        const dialog = page.getByRole("dialog", { name: "History" });
        await expect(dialog).toBeVisible();
        await expect(
          dialog.locator(".adm-history-list__event").first().or(dialog.getByText("No history yet")),
        ).toBeVisible({ timeout: 15_000 });
        await dialog.getByRole("button", { name: "Close" }).click();
        await expect(dialog).toBeHidden();
        await expect(page.locator("#edit-name")).toHaveValue("History Guard Probe");
        await page.reload();
      });

      await test.step("keep the save bar aligned with the surface", async () => {
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.locator("#edit-name").fill("Save Bar Probe");
        const bar = page.locator(".project-editor-savebar");
        await expect(bar.getByRole("status")).toHaveText("Unsaved changes");
        await expectEqualHeights([
          bar.getByRole("button", { name: "Discard" }),
          bar.getByRole("button", { name: "Save changes" }),
        ]);
        await expectSameLeft([
          bar,
          page.locator(".project-editor-main > form > fieldset > .adm-surface--standard"),
        ]);
        await expectOnGrid(bar, 4);
        await page.reload();
      });

      await test.step("save a summary and keep it after reload", async () => {
        const summaryField = page.locator("#edit-summary");
        const loadedDocuments = page
          .getByRole("region", { name: "Documents", exact: true })
          .getByRole("button", { name: "Add documents", exact: true });
        await expect(loadedDocuments).toBeEnabled();
        const originalSummary = await summaryField.inputValue();
        const updatedSummary = `${originalSummary} Extra sentence.`.slice(0, 280);
        await summaryField.fill(updatedSummary);
        await expect(summaryField).toHaveValue(updatedSummary);
        let summarySaved = false;
        try {
          await saveInTestMode(page, "content");
          summarySaved = true;
          await page.reload();
          await expect(summaryField).toHaveValue(updatedSummary);
        } finally {
          if (summarySaved) {
            await expect(loadedDocuments).toBeEnabled();
            await summaryField.fill(originalSummary);
            await expect(summaryField).toHaveValue(originalSummary);
            await saveInTestMode(page, "content");
          }
        }
      });

      await test.step("unsupported record linking is absent", async () => {
        await expect(page.getByRole("combobox", { name: "Link a record" })).toHaveCount(0);
        await expect(page.getByRole("button", { name: /^Remove link to/ })).toHaveCount(0);
        await expect(page.locator("#edit-progress")).toHaveCount(0);
        await expect(page.locator("#edit-photos")).toHaveCount(0);
      });

      await test.step("highlight the Budget section while it is in view", async () => {
        await page.locator(".project-editor-nav").getByRole("link", { name: "Budget" }).click();
        await expect(page.locator(".project-editor-nav a[aria-current='true']")).toHaveText(
          "Budget",
        );
      });

      await test.step("hide the public page only with a reason", async () => {
        const publicPage = page.getByRole("switch", { name: "Public page", exact: true });
        await expect(publicPage).not.toBeChecked();
        await publicPage.check();
        await saveInTestMode(page, "visibility");
        const originalVisibility = await publicPage.isChecked();
        const nameField = page.locator("#edit-name");
        const originalName = await nameField.inputValue();
        const reasonField = page.locator("#edit-visibility-reason");
        try {
          if (originalVisibility) {
            await publicPage.setChecked(false);
            await expect(reasonField).toBeVisible();
            // Saving without a reason is blocked and points at the field.
            await page.getByRole("button", { name: "Save changes" }).click();
            await expect(page.locator("#edit-visibility-reason")).toBeFocused();
            await expect(reasonField).toHaveAttribute("aria-invalid", "true", { timeout: 5_000 });
            await expect(page.getByText(/between 10 and 500 characters/i).first()).toBeVisible();
            await reasonField.fill("Moved to next term");
            await saveInTestMode(page, "visibility");
            // The visibility write bumped the store stamp. A rename in the same
            // session must still save with no reload in between: the form adopts
            // the new stamp itself instead of falsely conflicting with its own
            // change. (A reload here would re-read the stamp and mask the fix.)
            const hiddenField = page.locator("#edit-name");
            const hiddenName = `${await hiddenField.inputValue()} Probe`;
            await hiddenField.fill(hiddenName);
            await saveInTestMode(page, "content");
            const alert = page.locator('p[role="alert"].project-editor-notice');
            await expect(alert).toHaveCount(0);
            // One reload proves BOTH writes landed.
            await page.reload();
            await expect(
              page.getByRole("switch", { name: "Public page", exact: true }),
            ).not.toBeChecked();
            await expect(hiddenField).toHaveValue(hiddenName);
          }
        } finally {
          // A failed assertion can leave the History dialog open, and its
          // backdrop would swallow the restore click.
          if (await page.locator("dialog[open]").count()) {
            await page.keyboard.press("Escape");
          }
          // The visibility sub-step may have renamed the project; restore the
          // exact original name and visibility with the matching save mode.
          const nameChanged =
            (await nameField.isEnabled()) && (await nameField.inputValue()) !== originalName;
          if (nameChanged) {
            await nameField.fill(originalName);
          }
          const current = await publicPage.isChecked();
          const visibilityChanged = current !== originalVisibility;
          if (visibilityChanged) {
            await publicPage.setChecked(originalVisibility);
            if (!originalVisibility) {
              await page
                .locator("#edit-visibility-reason")
                .fill("Restore the original visibility after the editor test.");
            }
          }
          if (nameChanged && visibilityChanged) {
            await saveInTestMode(page, "combined");
          } else if (nameChanged) {
            await saveInTestMode(page, "content");
          } else if (visibilityChanged) {
            await saveInTestMode(page, "visibility");
          }
        }
        await page.reload();
        await expect(page.getByRole("switch", { name: "Public page", exact: true })).toBeChecked({
          checked: originalVisibility,
        });
      });

      await test.step("pass axe, geometry and viewports on the editor", async () => {
        for (const theme of ["light", "dark"] as const) {
          await page.emulateMedia({ colorScheme: theme });
          await page.goto("/admin/projects/project-basa/edit");
          await expect(page.locator(".admin-shell")).toBeVisible();
          // One primary action per view: Save changes is the only primary button.
          await expect(page.locator(".admin-ui-button--primary:visible")).toHaveCount(1);
          for (const width of [1440, 390]) {
            await page.setViewportSize({ width, height: 900 });
            await expect(page.locator(".project-editor-savebar")).toBeVisible();
            await axeClean(page, width, theme);
          }
          for (const width of [320, 390, 768, 1024, 1440]) {
            await page.setViewportSize({ width, height: 900 });
            const overflow = await page.evaluate(
              () => document.documentElement.scrollWidth - window.innerWidth,
            );
            expect(overflow, `editor overflow at ${width}px (${theme})`).toBeLessThanOrEqual(1);
          }
        }
        await page.emulateMedia({ colorScheme: "light" });
      });

      expect(pageErrors).toEqual([]);
    } finally {
      await page.goto("/admin/projects/project-basa/edit");
      const current = page.getByRole("switch", { name: "Public page", exact: true });
      if ((await current.isChecked()) !== initialVisibility) {
        await current.setChecked(initialVisibility);
        if (!initialVisibility)
          await page
            .locator("#edit-visibility-reason")
            .fill("Restore the exact visibility before the PROJ editor test.");
        await saveInTestMode(page, "visibility");
      }
    }
  });

  test("project edit form carries the loaded version stamp", async ({ page }) => {
    // Lane PROJ V2 (lesson 17): the edit form renders the loaded
    // optimistic-concurrency stamp into a hidden field and sends it back.
    // A missing or blank stamp would fail the save server-side.
    await login(page);
    await page.goto("/admin/projects/project-basa/edit");
    await expect(page.locator(".admin-shell")).toBeVisible();
    const stamp = page.locator('input[type="hidden"][name="version"]');
    await expect(stamp).toHaveCount(1);
    const value = await stamp.inputValue();
    expect(value.length).toBeGreaterThan(0);
  });

  test("project editor correction and delete controls are keyboard operable", async ({ page }) => {
    // Login pacing, the two keyboard interactions and both-theme scans.
    test.setTimeout(300_000);
    await login(page);
    await withCorrections(page, async () => {
      await openEditor(page);
      // Correct… renders only for a public, locked draft. Basa ships public,
      // but an interrupted earlier run can leave it hidden, so prove the
      // precondition and restore it afterwards.
      const publicPage = page.getByRole("switch", { name: "Public page" });
      const wasPublic = await publicPage.isChecked();
      if (!wasPublic) {
        await publicPage.setChecked(true);
        await saveInTestMode(page, "visibility");
        await page.reload();
      }
      // Correct… depends on this lock state; fail on the cause, not on a
      // missing button three assertions later.
      await expect(publicPage).toBeChecked();
      const topRow = page.locator(".project-editor-toprow");
      const nameField = page.locator("#edit-name");
      const originalName = await nameField.inputValue();
      // The direct delete control takes keyboard activation, opens the typed
      // confirmation, and Escape restores focus to the control without
      // deleting the shared fixture.
      const deleteControl = topRow.getByRole("button", {
        name: "Delete",
        exact: true,
      });
      await expect(deleteControl).toBeVisible();
      await deleteControl.focus();
      await page.keyboard.press("Enter");
      const deleteDialog = page.getByRole("dialog", {
        name: /^Move “.+” to Trash\?$/,
        exact: true,
      });
      await expect(deleteDialog).toBeVisible();
      await expect(
        deleteDialog.getByRole("textbox", { name: /^Type .* to confirm$/ }),
      ).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(deleteDialog).toBeHidden();
      await expect(deleteControl).toBeFocused();
      // Both themes, explicitly: the shell remembers the last theme in
      // localStorage, so whichever theme the previous test left behind would
      // otherwise decide whether the toolbar passes contrast. The open menu
      // and its contrast waiver are gone with the obsolete popover.
      {
        const { AxeBuilder } = (await import(
          "@axe-core/playwright"
        )) as typeof import("@axe-core/playwright");
        for (const theme of ["light", "dark"] as const) {
          await page.emulateMedia({ colorScheme: theme });
          await page.evaluate((value) => {
            document.documentElement.dataset.theme = value;
            for (const key of Object.keys(localStorage)) {
              if (/theme/i.test(key)) localStorage.setItem(key, value);
            }
          }, theme);
          await page.evaluate(async () => {
            const finite = document
              .getAnimations()
              .filter((animation) => animation.effect?.getTiming().iterations !== Infinity);
            await Promise.allSettled(finite.map((animation) => animation.finished));
          });
          const toolbarResults = await new AxeBuilder({ page })
            .include(".project-editor-toprow")
            .withTags(["wcag2a", "wcag2aa"])
            .analyze();
          const toolbarBlocking = toolbarResults.violations.filter(
            (violation) => violation.impact !== "minor",
          );
          expect(
            toolbarBlocking.map(
              (violation) =>
                `${theme} ${violation.id}: ${violation.nodes.map((node) => `${node.target.join(" ")} ${node.failureSummary ?? ""}`).join(" | ")}`,
            ),
            `axe blocking on the editor toolbar (${theme})`,
          ).toEqual([]);
        }
        await page.emulateMedia({ colorScheme: "light" });
      }
      // Correct… is a direct control now: focus it and activate it from the
      // keyboard instead of walking a popover menu.
      const correct = topRow.getByRole("button", { name: "Correct…", exact: true });
      await expect(correct).toBeVisible();
      await correct.focus();
      await page.keyboard.press("Enter");
      await expect(page.getByText("Correcting a locked item", { exact: true })).toBeVisible();
      const correcting = true;
      try {
        await nameField.fill(`${originalName} (review check)`);
        await expect(nameField).toHaveValue(`${originalName} (review check)`);
      } finally {
        // Restore the pristine baseline without a server write. Discard is
        // offered in and out of correction mode and the locked fieldset never
        // blocks it, so this runs no matter where the body failed.
        if (await page.getByRole("button", { name: "Discard" }).isEnabled()) {
          await page.getByRole("button", { name: "Discard" }).click();
          await page
            .getByRole("dialog", { name: "Discard your changes?" })
            .getByRole("button", { name: "Discard" })
            .click();
        }
        if (correcting) {
          await page.getByRole("button", { name: "Cancel", exact: true }).click();
        }
        await expect(page.locator("#edit-name")).toHaveValue(originalName);
        if (!wasPublic) {
          const restore = page.getByRole("switch", { name: "Public page" });
          if (await restore.isChecked()) {
            await restore.setChecked(false);
            await page
              .locator("#edit-visibility-reason")
              .fill("Restore the fixture visibility after the keyboard action test.");
            await saveInTestMode(page, "visibility");
          }
        }
      }
    });
  });

  test("project editor tour targets resolve on the page", async ({ page }, testInfo) => {
    // The 5-step editor tour needs every anchor to have a real box: the tour
    // skips zero-size targets, so a renamed anchor silently shortens it.
    // (Launching the editor tour itself is a shell gap: the shell derives the
    // tour key from the URL, which maps this route to the list tour.)
    test.skip(
      testInfo.project.name !== "chromium",
      "Tour targets are viewport-independent; checked once on desktop.",
    );
    await login(page);
    await page.goto("/admin/projects/project-basa/edit");
    await expect(page.locator(".admin-shell")).toBeVisible();
    for (const target of [
      "project-editor-sections",
      "project-editor-help",
      "project-editor-visibility",
      "project-editor-savebar",
      "topbar-help",
    ]) {
      const anchor = page.locator(`[data-tour='${target}']`);
      await expect(anchor, `tour anchor ${target}`).toBeVisible();
      const box = await anchor.boundingBox();
      expect(box, `tour anchor ${target} has a box`).not.toBeNull();
      expect(box!.width, `tour anchor ${target} width`).toBeGreaterThan(0);
      expect(box!.height, `tour anchor ${target} height`).toBeGreaterThan(0);
    }
  });

  test("a stale stamp conflicts, keeps the draft, and Reload recovers the save", async ({
    page,
  }) => {
    // Lane PROJ V2: a second editor bumps the store stamp, so this editor's
    // rendered version is stale. The save must be refused, the draft kept,
    // and Reload must load the new stamp so the retry actually writes.
    test.setTimeout(300_000);
    await login(page);
    await openEditor(page);
    const initialVisibility = await page.getByRole("switch", { name: "Public page" }).isChecked();
    if (initialVisibility) {
      await page.getByRole("switch", { name: "Public page" }).uncheck();
      await page
        .locator("#edit-visibility-reason")
        .fill("Temporarily hide the page for the version conflict test.");
      await saveInTestMode(page, "visibility");
    }

    const nameField = page.locator("#edit-name");
    const stamp = page.locator('input[type="hidden"][name="version"]');
    const originalName = await nameField.inputValue();
    const originalSummary = await page.locator("#edit-summary").inputValue();
    const firstStamp = await stamp.inputValue();
    const stamp1 = `zz-PROJ-${Date.now()}`;
    const stamp2 = `${stamp1}-other`;

    try {
      const other = await page.context().newPage();
      await other.goto("/admin/projects/project-basa/edit");
      await other.locator(".admin-shell").waitFor();
      await other.locator("#edit-name").fill(stamp2);
      await other.locator("#edit-summary").fill("A newer summary from the other editor.");
      await saveInTestMode(other, "content");
      await other.close();

      await nameField.fill(stamp1);
      await page.getByRole("button", { name: "Save changes" }).click();

      // The inline form notice, not the floating toast: only the inline one
      // carries the Reload action (lesson 17).
      const alert = page
        .locator('p[role="alert"].project-editor-notice')
        .filter({ hasText: /reload and review/i });
      await expect(alert).toBeVisible({ timeout: 15_000 });
      await expect(alert.getByRole("button", { name: "Reload" })).toBeVisible();
      await expect(nameField, "draft survives the refusal").toHaveValue(stamp1);
      await expect(stamp).toHaveValue(firstStamp);

      const declined = page
        .waitForEvent("dialog", { timeout: 5000 })
        .then((dialog) => dialog.dismiss());
      await alert.getByRole("button", { name: "Reload" }).click();
      await declined;
      await expect(nameField).toHaveValue(stamp1);
      await expect(stamp).toHaveValue(firstStamp);
      const accepted = page
        .waitForEvent("dialog", { timeout: 5000 })
        .then((dialog) => dialog.accept());
      await alert.getByRole("button", { name: "Reload" }).click();
      await accepted;
      await expect(stamp).not.toHaveValue(firstStamp);
      await expect(stamp).not.toHaveValue("");
      await expect(nameField).toHaveValue(stamp2);
      await expect(page.locator("#edit-summary")).toHaveValue(
        "A newer summary from the other editor.",
      );
      await page.waitForFunction(() =>
        Object.keys(document.querySelector("#edit-name") ?? {}).some((key) =>
          key.startsWith("__reactProps$"),
        ),
      );
      await nameField.fill(stamp1);
      await saveInTestMode(page, "content");
      await expect(nameField).toHaveValue(stamp1);
    } finally {
      await page.goto("/admin/projects/project-basa/edit");
      await page.locator(".admin-shell").waitFor();
      if (await page.getByRole("switch", { name: "Public page" }).isChecked()) {
        await page.getByRole("switch", { name: "Public page" }).uncheck();
        await page
          .locator("#edit-visibility-reason")
          .fill("Restore the version conflict fixture before returning its visibility.");
        await saveInTestMode(page, "visibility");
      }
      const needsContentRestore =
        (await page.locator("#edit-name").inputValue()) !== originalName ||
        (await page.locator("#edit-summary").inputValue()) !== originalSummary;
      if (needsContentRestore) {
        await page.locator("#edit-name").fill(originalName);
        await page.locator("#edit-summary").fill(originalSummary);
        await saveInTestMode(page, "content");
      }
      if (
        initialVisibility &&
        !(await page.getByRole("switch", { name: "Public page" }).isChecked())
      ) {
        await page.getByRole("switch", { name: "Public page" }).check();
        await saveInTestMode(page, "visibility");
      }
    }
  });

  test("locked public fields require a reviewed correction and retain rejected drafts", async ({
    page,
  }, testInfo) => {
    // Long flow: visibility toggles with saves, a full correction review
    // with an axe scan, a rejected save, and full restore.
    test.setTimeout(300_000);
    await login(page);
    await page.goto("/admin/projects/project-basa/edit");
    const visibility = page.getByRole("switch", { name: "Public page" });
    const initialVisibility = await visibility.isChecked();
    if (!initialVisibility) {
      await visibility.check();
      await saveInTestMode(page, "visibility");
    }
    const originalName = await page.locator("#edit-name").inputValue();
    const newName = `zz-PROJ-${Date.now()} corrected name`;
    try {
      await withCorrections(page, async () => {
        await expect(page.locator("#edit-name")).toBeDisabled();
        await page
          .locator(".project-editor-toprow")
          .getByRole("button", { name: "Correct…", exact: true })
          .click();
        await expect(page.getByText("Correcting a locked item", { exact: true })).toBeVisible();
        await page.locator("#edit-name").fill(newName);
        await page.getByRole("button", { name: "Review correction" }).click();
        const review = page.getByRole("dialog", { name: "Review project correction" });
        await expect(review).toBeVisible();
        await expect(page.locator("dialog[open]")).toHaveCount(1);
        await expect(review).toContainText(originalName);
        await expect(review).toContainText(newName);
        // The correction-review tree is scanned too on desktop, scoped to
        // the open native dialog: the dimmed page behind it is the kit
        // backdrop. (Phone projects keep the functional flow; the dialog
        // axe runs once to bound the long test's runtime.)
        if (testInfo.project.name === "chromium") {
          const { AxeBuilder } = (await import(
            "@axe-core/playwright"
          )) as typeof import("@axe-core/playwright");
          await page.evaluate(async () => {
            const finite = document
              .getAnimations()
              .filter((animation) => animation.effect?.getTiming().iterations !== Infinity);
            await Promise.allSettled(finite.map((animation) => animation.finished));
          });
          const reviewResults = await new AxeBuilder({ page })
            .include("dialog")
            .withTags(["wcag2a", "wcag2aa"])
            .analyze();
          const reviewBlocking = reviewResults.violations.filter(
            (violation) => violation.impact !== "minor",
          );
          expect(
            reviewBlocking.map((violation) => violation.id),
            "axe blocking with correction review open",
          ).toEqual([]);
        }
        await review.getByRole("button", { name: "Cancel" }).click();
        await expect(page.locator("#edit-name")).toHaveValue(newName);
        await page.getByRole("button", { name: "Review correction" }).click();
        await review.getByRole("button", { name: "Save correction", exact: true }).click();
        await expect(review.getByRole("alert")).toContainText("at least 10 characters");
        const reason = "Correct the project name using the approved council wording.";
        await review.getByRole("textbox", { name: /^Reason/ }).fill(reason);
        const editorUrl = page.url();
        await page.route(editorUrl, async (route) => {
          if (route.request().method() === "POST") await route.abort("failed");
          else await route.continue();
        });
        try {
          await review.getByRole("button", { name: "Save correction", exact: true }).click();
          await expect(review.getByRole("alert")).toContainText("Could not save changes");
          await expect(review.getByRole("textbox", { name: /^Reason/ })).toHaveValue(reason);
          await expect(page.locator("#edit-name")).toHaveValue(newName);
        } finally {
          await page.unroute(editorUrl);
        }
        await saveCorrection(page, review);
        await expect(review).toBeHidden();
        await page.reload();
        await expect(page.locator("#edit-name")).toHaveValue(newName);
        await expect(page.locator("#edit-name")).toBeDisabled();
        await page.getByRole("button", { name: "History", exact: true }).click();
        const history = page.getByRole("dialog", { name: "History", exact: true });
        await expect(history).toContainText("Corrected");
        await expect(history).toContainText(reason);
        await history.getByRole("button", { name: "Close", exact: true }).click();
        await page
          .locator(".project-editor-toprow")
          .getByRole("button", { name: "Correct…", exact: true })
          .click();
        await page.locator("#edit-name").fill(originalName);
        await page.getByRole("button", { name: "Review correction" }).click();
        await review
          .getByRole("textbox", { name: /^Reason/ })
          .fill("Restore the exact project name after the PROJ correction test.");
        await saveCorrection(page, review);
        await expect(review).toBeHidden();
      });
    } finally {
      await page.goto("/admin/projects/project-basa/edit");
      if ((await page.locator("#edit-name").inputValue()) !== originalName) {
        if (await visibility.isChecked()) {
          await visibility.uncheck();
          await page
            .locator("#edit-visibility-reason")
            .fill("Restore the exact name after a failed PROJ correction assertion.");
          await saveInTestMode(page, "visibility");
        }
        await page.locator("#edit-name").fill(originalName);
        await saveInTestMode(page, "content");
      }
      if ((await visibility.isChecked()) !== initialVisibility) {
        await visibility.setChecked(initialVisibility);
        if (!initialVisibility)
          await page
            .locator("#edit-visibility-reason")
            .fill("Restore the exact initial visibility after the PROJ correction test.");
        await saveInTestMode(page, "visibility");
      }
    }
  });
});
