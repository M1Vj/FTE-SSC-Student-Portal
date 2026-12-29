import { expect, test, type Locator, type Page, type Request } from "@playwright/test";
import { withCorrections } from "./helpers/corrections.mjs";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import {
  expectEqualHeights,
  expectOnGrid,
  expectSameLeft,
  expectSameTop,
} from "./helpers/geometry";

async function login(page: Page, tours = false) {
  const helperUrl = new URL("./helpers/admin-login.mjs", import.meta.url);
  const helper = (await import(helperUrl.href)) as {
    adminLogin: (page: Page, base?: string, options?: { tours?: boolean }) => Promise<boolean>;
  };
  const signedIn = await helper.adminLogin(page, "http://localhost:3002", { tours });
  expect(signedIn).toBe(true);
  await expect(page.locator(".admin-shell")).toBeVisible();
  // Respect the real 30 writes/minute guard; these waits pace traffic rather
  // than synchronize assertions or change the sandbox's safety controls.
  await page.route(
    (url) => url.pathname === "/admin/records",
    async (route) => {
      if (isRecordMutationRequest(route.request()) || isPermanentDeleteRequest(route.request())) {
        await new Promise((resolve) => setTimeout(resolve, 2_200));
      }
      await route.fallback();
    },
  );
}

async function filterPanel(page: Page): Promise<Locator> {
  const dialog = page.getByRole("dialog", { name: "Filter" });
  if (await dialog.isVisible()) return dialog;
  return page.locator("body");
}

async function openFilter(page: Page): Promise<Locator> {
  const trigger = page.getByRole("button", { name: /^Filter/ });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Filter" });
  if (await dialog.isVisible().catch(() => false)) {
    await expect(dialog.getByRole("group", { name: "Status" })).toBeVisible();
    return dialog;
  }
  const scope = await filterPanel(page);
  await expect(scope.getByRole("group", { name: "Status" })).toBeVisible();
  return scope;
}

function uniqueTitle(prefix: string): string {
  return `zz-REC-${prefix}-${Date.now().toString(36)}-${Math.floor(Math.random() * 1_000_000)}`;
}

const ownedTitles = new Set<string>();
if (process.env.REC_RECOVERY_TITLES_FILE) {
  const titles: unknown = JSON.parse(readFileSync(process.env.REC_RECOVERY_TITLES_FILE, "utf8"));
  if (
    !Array.isArray(titles) ||
    titles.some((title) => typeof title !== "string" || !/^zz-REC-[\w -]+$/.test(title))
  ) {
    throw new Error("Recovery requires an exact inventory of REC-owned synthetic titles");
  }
  for (const title of titles) ownedTitles.add(title);
}

function isRecordMutationRequest(request: {
  method: () => string;
  url: () => string;
  headers: () => Record<string, string>;
}): boolean {
  // These writes carry FormData. History passes ordinary arguments and is
  // read-only; its POST must neither consume pacing nor satisfy write waits.
  return (
    request.method() === "POST" &&
    new URL(request.url()).pathname === "/admin/records" &&
    request.headers()["content-type"]?.startsWith("multipart/form-data") === true
  );
}

function isPermanentDeleteRequest(request: Request): boolean {
  return (
    request.method() === "POST" &&
    new URL(request.url()).pathname === "/admin/records" &&
    Boolean(request.headers()["next-action"]) &&
    request.postData()?.startsWith('["record",') === true
  );
}

async function permanentDeletePost(page: Page, reason: string) {
  const response = await page.waitForResponse(
    (response) => {
      const request = response.request();
      return isPermanentDeleteRequest(request) && request.postData()?.includes(reason) === true;
    },
    { timeout: 60_000 },
  );
  expect(response.ok()).toBe(true);
  return response;
}

async function recordsPost(page: Page, reason?: string) {
  // Only wait for transport headers here. Next can cancel an action's Flight
  // stream when its successful UI callback refreshes the route. Waiting for
  // response.finished() can then hang after the write and UI update completed.
  // Each caller awaits its rendered result (dialog, status or conflict) below;
  // the reload regression also verifies those results survive a fresh read.
  const response = await page.waitForResponse(
    (response) =>
      isRecordMutationRequest(response.request()) &&
      (reason === undefined || response.request().postData()?.includes(reason) === true),
    { timeout: 60_000 },
  );
  expect(response.ok()).toBe(true);
  return response;
}

async function setCorrectionsOff(page: Page) {
  const returnUrl = page.url();
  // Bound navigation and assert the rendered setting before returning.
  await page.goto("/admin/settings", { timeout: 30000, waitUntil: "load" });
  const control = page.locator('[data-testid="infra-corrections-test-control"]');
  await expect(control).toBeAttached();
  if ((await control.getAttribute("data-allow-corrections")) !== "false") {
    const [response] = await Promise.all([
      page.waitForResponse(
        (response) =>
          response.request().method() === "POST" &&
          new URL(response.url()).pathname === "/admin/settings",
        { timeout: 30000 },
      ),
      control.evaluate((form) => {
        const field = form.querySelector<HTMLInputElement>('input[name="allowCorrections"]');
        if (!(form instanceof HTMLFormElement) || !field) throw new Error("Missing test control");
        field.value = "false";
        form.requestSubmit();
      }),
    ]);
    expect(response.ok()).toBe(true);
    const rendered = expect(control).toHaveAttribute("data-allow-corrections", "false");
    const failure = await Promise.race([response.finished(), rendered.then(() => null)]);
    if (failure) throw new Error(`Settings response stream failed: ${failure.message}`);
    await rendered;
  }
  await page.goto(returnUrl, { timeout: 30000, waitUntil: "load" });
}

async function createDraftRecord(page: Page, title: string, type = "Minutes"): Promise<void> {
  // Corrections toggles navigate away and back; a click while that RSC
  // navigation is still in flight is lost when React replaces the tree, so
  // settle first. Bounded: failure here means the app never settles.
  await page.waitForLoadState("networkidle", { timeout: 20000 });
  await page.getByRole("button", { name: "Add record", exact: true }).click();
  const addDialog = page.getByRole("dialog", { name: "Add record" });
  await expect(addDialog).toBeVisible();
  await addDialog.locator("#record-title").fill(title);
  if (type !== "Minutes") {
    await addDialog.locator("#record-type").selectOption(type);
  }
  const saved = recordsPost(page);
  await addDialog.getByRole("button", { name: "Save record", exact: true }).click();
  await saved;
  await expect(addDialog).toBeHidden();
  ownedTitles.add(title);
  await expect(page.locator(".admin-kit-toast-region")).toContainText("Saved in test mode");
}

async function openRecordDetail(page: Page, title: string): Promise<Locator> {
  // Successful correction resets the view before router.replace removes id.
  // Wait for the list URL to commit before filling its temporarily inert search.
  await expect(page).not.toHaveURL(/[?&]id=/);
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  const search = page.getByRole("searchbox", { name: "Search records" });
  await search.fill(title);
  // Search is debounced; its URL commit is the synchronization boundary.
  await page.waitForURL((url) => url.searchParams.get("q") === title, { timeout: 15000 });
  // The kit keeps a table (desktop) and a divided list (phone) in the DOM and
  // hides one with CSS; the row opener is a link in both.
  const desktop = (page.viewportSize()?.width ?? 1440) >= 768;
  const row = registerRows(page, desktop).filter({ hasText: title }).first();
  await expect(row).toBeVisible();
  const opener = row.getByRole("link", { name: `Open details for ${title}` });
  await opener.click();
  const detail = page.getByRole("dialog", { name: "Record details" });
  await expect(detail).toBeVisible();
  await expect(page).toHaveURL(/[?&]id=/);
  return detail;
}

async function statusOf(detail: Locator): Promise<string | null> {
  for (const status of ["Public", "Draft", "Waiting for review", "Archived"]) {
    if ((await detail.getByText(status, { exact: true }).count()) > 0) return status;
  }
  return null;
}

async function clearSearch(page: Page): Promise<void> {
  const search = page.getByRole("searchbox", { name: "Search records" });
  await search.fill("");
  await page.waitForURL((url) => !url.searchParams.has("q"), { timeout: 15000 });
}

/**
 * Dialog actions on narrow viewports can sit under smooth-scroll containers
 * that never report a stable box to the driver; settle with an instant
 * scroll first, then click the real control. Still a real click, no sleeps.
 */
async function clickSettled(target: Locator): Promise<void> {
  await target.evaluate((node) =>
    node.scrollIntoView({ block: "center", behavior: "instant" as ScrollBehavior }),
  );
  await target.click();
}

/**
 * Rows the user can actually see. The kit keeps both a table (desktop) and a
 * divided list (phone) in the DOM and hides the other one with CSS, so a bare
 * `tbody tr` locator resolves to a hidden row below 768px.
 */
function registerRows(page: Page, desktop: boolean): Locator {
  return desktop
    ? page.locator(".adm-scroll-table tbody tr")
    : page.locator(".adm-scroll-list > li");
}

test.describe.serial("records v3", () => {
  test.beforeEach(async ({ page }, testInfo) => {
    if (!process.env.REC_REQUEST_LOG) return;
    mkdirSync(dirname(process.env.REC_REQUEST_LOG), { recursive: true });
    const log = (event: Record<string, unknown>) =>
      appendFileSync(
        process.env.REC_REQUEST_LOG!,
        JSON.stringify({ at: Date.now(), project: testInfo.project.name, ...event }) + "\n",
      );
    const observe = (observed: Page) => {
      const requests = new Map<object, number>();
      observed.on("request", (request) => {
        const url = new URL(request.url());
        if (!url.pathname.startsWith("/admin")) return;
        requests.set(request, Date.now());
        const versions =
          request.method() === "POST" && url.pathname === "/admin/records"
            ? (request.postData()?.match(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z(?:#\d+)?/g) ??
              [])
            : [];
        log({
          event: "request",
          method: request.method(),
          contentType: request.headers()["content-type"],
          mutation: isRecordMutationRequest(request),
          path: url.pathname,
          queryKeys: [...url.searchParams.keys()],
          document: request.isNavigationRequest(),
          versions,
        });
      });
      observed.on("response", (response) => {
        const request = response.request();
        if (!requests.has(request)) return;
        log({
          event: "response",
          method: request.method(),
          path: new URL(response.url()).pathname,
          status: response.status(),
          contentType: response.headers()["content-type"],
          elapsedMs: Date.now() - requests.get(request)!,
        });
        if (request.method() === "POST" && new URL(response.url()).pathname === "/admin/records") {
          void response
            .text()
            .then((body) => {
              for (const row of body.split("\n")) {
                const raw = row.slice(row.indexOf(":") + 1);
                if (!raw.startsWith("{")) continue;
                try {
                  const result = JSON.parse(raw);
                  if (typeof result.ok !== "boolean") continue;
                  log({
                    event: "action",
                    ok: result.ok,
                    code: result.error?.code,
                    correctionsDisabled:
                      result.error?.message === "Corrections are turned off in Settings.",
                    status: result.data?.status,
                    version: result.data?.updatedAt,
                  });
                } catch {
                  /* Non-JSON Flight rows are not action results. */
                }
              }
            })
            .catch(() => log({ event: "body_unavailable" }));
        } else if (
          request.method() === "GET" &&
          new URL(response.url()).pathname === "/admin/records"
        ) {
          void response
            .text()
            .then((body) => {
              const flags = [
                ...body.replaceAll('\\"', '"').matchAll(/"allowCorrections":(true|false)/g),
              ].map((match) => match[1] === "true");
              if (flags.length > 0)
                log({ event: "records_flags", allowCorrections: [...new Set(flags)] });
            })
            .catch(() => log({ event: "body_unavailable" }));
        }
      });
      observed.on("requestfailed", (request) => {
        if (!requests.has(request)) return;
        log({
          event: "failed",
          method: request.method(),
          path: new URL(request.url()).pathname,
          error: request.failure()?.errorText,
        });
      });
    };
    observe(page);
    page.context().on("page", observe);
  });
  // Bound navigation and missing-control failures below the scenario budget.
  test.use({ navigationTimeout: 30000, actionTimeout: 15000 });
  test.afterEach(async ({ page }) => {
    if (ownedTitles.size === 0) return;
    await page.goto("/admin/records");
    await withCorrections(page, async () => {
      for (const title of ownedTitles) {
        await page.goto(`/admin/records?q=${encodeURIComponent(title)}`);
        const desktop = (page.viewportSize()?.width ?? 1440) >= 768;
        const row = registerRows(page, desktop).filter({ hasText: title }).first();
        if (!(await row.count())) continue;
        const detail = await openRecordDetail(page, title);
        await detail.getByRole("button", { name: "Delete", exact: true }).click();
        const deletion = page.getByRole("dialog", {
          name: /^Move “.+” to Trash\?$/,
          exact: true,
        });
        await deletion.getByRole("textbox", { name: /^Type .* to confirm$/ }).fill(title);
        await deletion
          .getByLabel(/^Reason/)
          .fill("Removed the owned REC test fixture after verification");
        const deleted = permanentDeletePost(
          page,
          "Removed the owned REC test fixture after verification",
        );
        await deletion.getByRole("button", { name: "Move to Trash", exact: true }).click();
        await deleted;
        await expect(deletion).toBeHidden();
        await expect(registerRows(page, desktop).filter({ hasText: title })).toHaveCount(0);
      }
    });
    ownedTitles.clear();
  });
  test("toolbar, multi-type filters, sort, detail, publish and in-dialog edit", async ({
    page,
  }) => {
    // Lesson 13: interaction flows run on every project; desktop-only
    // assertions inside branch on the viewport width.
    test.setTimeout(180_000);
    await login(page);
    await page.goto("/admin/records");

    await expect(page.locator("h1")).toHaveCount(1);
    await expect(page.locator("h1")).toHaveText("Records");
    await expect(page.locator(".admin-kit-stat__value")).toHaveCount(0);
    await expect(page.locator(".admin-kit-filter-chip")).toHaveCount(0);
    await expect(page.locator("select:visible")).toHaveCount(0);
    // Finding 13: no loose toolbar HelpTips; only one primary Add record.
    await expect(page.getByRole("button", { name: "About Search" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "About Sort" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Add record", exact: true })).toHaveCount(1);

    const search = page.getByRole("searchbox", { name: "Search records" });
    await expect(search).toHaveAttribute("placeholder", "Title or record number");

    // Sort selection updates the URL and survives reload. The kit renders a
    // compact trigger below 768px ("Sort" / "Sort, current: …"), so the
    // accessible name differs by viewport; the URL assertion is the
    // behavioural check on both.
    const sortDesktop = (page.viewportSize()?.width ?? 1440) >= 768;
    const sortButton = page.getByRole("button", {
      name: /^(Sort:|Sort, current:|Sort$)/,
    });
    await sortButton.click();
    await page.getByRole("menuitemradio", { name: "Title A–Z" }).click();
    await page.waitForURL(/sort=title/);
    await page.reload();
    if (sortDesktop) {
      await expect(page.getByRole("button", { name: /^Sort:/ })).toContainText("Title A–Z");
    } else {
      await expect(page).toHaveURL(/sort=title/);
    }

    // Multi-select type union: create one fixture per type, then select both.
    // Only fixture-backed types are accepted by the sandbox server (see §9).
    const minutesTitle = uniqueTitle("type-minutes");
    const memoTitle = uniqueTitle("type-memo");
    await createDraftRecord(page, minutesTitle, "Minutes");
    await createDraftRecord(page, memoTitle, "Memorandum");

    // Real users click the option row: kit visuals swallow input-center
    // clicks (kit note in report §9), while row clicks toggle reliably.
    // A reload between selections remounts the kit popover panel, so each
    // toggle starts from committed props instead of racing the exit beat.
    async function selectTypeRow(name: RegExp): Promise<void> {
      const freshScope = await openFilter(page);
      const freshGroup = freshScope.getByRole("group", { name: "Type" });
      await freshGroup.locator("label", { hasText: name }).first().click();
      // Below 768px the filter is a modal dialog that inerts the toolbar, so
      // close it before touching the search box. The desktop popover is
      // non-modal and stays open.
      if ((page.viewportSize()?.width ?? 1440) < 768) {
        const filterDialog = page.getByRole("dialog", { name: "Filter" });
        await filterDialog.getByRole("button", { name: "Close" }).click();
        await expect(filterDialog).toBeHidden();
      }
    }
    await selectTypeRow(/Minutes/);
    await page.waitForURL(/type=Minutes/);
    await expect(page.getByRole("button", { name: "Remove filter Type: Minutes" })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("button", { name: "Remove filter Type: Minutes" })).toBeVisible();
    await selectTypeRow(/Memorandum/);
    await page.waitForURL(/type=Memorandum%2CMinutes/);
    // Finding 7: one group token for the union, not one token per type.
    await expect(
      page.getByRole("button", { name: "Remove filter Type: Memorandum, Minutes" }),
    ).toBeVisible();
    // Narrowing to a single type keeps single-type bookmarks working.
    await page.reload();
    await expect(
      page.getByRole("button", { name: "Remove filter Type: Memorandum, Minutes" }),
    ).toBeVisible();
    await selectTypeRow(/Memorandum/);
    await page.waitForURL((url) => url.searchParams.get("type") === "Minutes");
    // Single-type filter composes with search regardless of sort/pagination.
    const narrowSearch = page.getByRole("searchbox", { name: "Search records" });
    await narrowSearch.fill(minutesTitle);
    await page.waitForURL((url) => url.searchParams.get("q") === minutesTitle);
    const narrowDesktop = (page.viewportSize()?.width ?? 1440) >= 768;
    await expect(registerRows(page, narrowDesktop).first()).toBeVisible();
    await page.getByRole("button", { name: "Remove filter Type: Minutes" }).click();
    await page.waitForURL((url) => !url.searchParams.has("type"));

    // Detail opens from the row link; keyboard Enter opens it too.
    const detail = await openRecordDetail(page, minutesTitle);
    await expect(detail.getByText("Draft", { exact: true })).toBeVisible();
    // R-NEXT: Unpublish is a Published→Draft action, so Draft rows omit it.
    await expect(detail.getByRole("button", { name: "Unpublish", exact: true })).toHaveCount(0);
    // Finding 1: unlocked records keep ordinary editing.
    await expect(detail.getByRole("button", { name: "Edit details", exact: true })).toBeVisible();
    // Corrections-gated visibility is asserted in its own test, which forces the
    // setting OFF first; repeating the toggle here would double the settings
    // round trip and squeeze the fixture teardown's shared-clock budget.
    await detail.getByRole("button", { name: "Close" }).click();
    await expect(detail).toBeHidden();
    await expect(page).not.toHaveURL(/[?&]id=/);

    // Back/Forward restores the detail: row links push history entries.
    const backDesktop = (page.viewportSize()?.width ?? 1440) >= 768;
    const backRow = registerRows(page, backDesktop).filter({ hasText: minutesTitle }).first();
    await backRow.getByRole("link", { name: `Open details for ${minutesTitle}` }).click();
    await expect(page.getByRole("dialog", { name: "Record details" })).toBeVisible();
    // Wait for Next.js to commit the pushed ?id= history entry before traversing Back.
    await expect(page).toHaveURL(/[?&]id=/);
    await page.goBack();
    await expect(page.getByRole("dialog", { name: "Record details" })).toBeHidden();
    await expect(page).not.toHaveURL(/[?&]id=/);
    await page.goForward();
    await expect(page.getByRole("dialog", { name: "Record details" })).toBeVisible();
    await expect(page).toHaveURL(/[?&]id=/);

    const reopened = page.getByRole("dialog", { name: "Record details" });
    // Finding 6: Edit is a stacked step with Back; the draft survives Back.
    await reopened.getByRole("button", { name: "Edit details", exact: true }).click();
    const editTitle = reopened.locator("#record-edit-title");
    await expect(editTitle).toBeVisible();
    await expect(page.getByRole("button", { name: "Back", exact: true })).toBeVisible();
    await editTitle.fill(`${minutesTitle} checked`);
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await expect(page.getByRole("button", { name: "Edit details", exact: true })).toBeVisible();
    await reopened.getByRole("button", { name: "Edit details", exact: true }).click();
    await expect(reopened.locator("#record-edit-title")).toHaveValue(`${minutesTitle} checked`);
    let posts = 0;
    const counter = (request: { method: () => string; url: () => string }) => {
      if (request.method() === "POST" && new URL(request.url()).pathname === "/admin/records") {
        posts += 1;
      }
    };
    page.on("request", counter);
    const savedEdit = recordsPost(page);
    const saveButton = reopened.getByRole("button", { name: "Save record", exact: true });
    // Double-submit locks to a single request. Both events fire
    // synchronously (dispatchEvent never waits on actionability), so the
    // guard sees the second event while the first submit is still busy;
    // awaiting the click would stall past the toast once the view pops.
    await saveButton.evaluate((button) => {
      if (!(button instanceof HTMLButtonElement)) throw new Error("Expected edit save button");
      button.click();
      button.click();
    });
    await savedEdit;
    ownedTitles.delete(minutesTitle);
    ownedTitles.add(`${minutesTitle} checked`);
    page.off("request", counter);
    expect(posts).toBe(1);
    await expect(page.locator(".admin-kit-toast-region")).toContainText("Saved in test mode");
    await expect(reopened.getByText(`${minutesTitle} checked`)).toBeVisible();

    // Officers should hear the visibility consequence and retain their place if they cancel.
    const makePublic = reopened.getByRole("button", { name: "Make public", exact: true });
    await makePublic.click();
    const publishConfirm = page.getByRole("dialog", { name: /Publish '/ });
    await expect(publishConfirm).toBeVisible();
    const publicDescription =
      "This marks the record Public. It can appear in Documents when the term’s publication is visible and Documents is enabled.";
    await expect(publishConfirm.getByText(publicDescription, { exact: true })).toBeVisible();
    await expect(publishConfirm).toHaveAccessibleDescription(publicDescription);
    page.on("request", counter);
    try {
      await publishConfirm.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(publishConfirm).toHaveCount(0);
      await expect(makePublic).toBeFocused();

      await makePublic.press("Enter");
      await expect(publishConfirm).toBeVisible();
      await publishConfirm.getByRole("button", { name: "Back", exact: true }).press("Enter");
      await expect(publishConfirm).toHaveCount(0);
      await expect(makePublic).toBeFocused();

      await makePublic.press("Enter");
      await expect(publishConfirm).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(publishConfirm).toHaveCount(0);
      await expect(makePublic).toBeFocused();
      await expect(reopened).not.toHaveAccessibleDescription(publicDescription);
      expect(posts).toBe(1);
    } finally {
      page.off("request", counter);
    }

    await makePublic.click();
    await expect(publishConfirm).toBeVisible();
    const published = recordsPost(page);
    await publishConfirm.getByRole("button", { name: "Confirm publish", exact: true }).click();
    // Check transport status before asserting the rendered action result.
    expect((await published).ok()).toBe(true);
    await expect(reopened.getByText("Public", { exact: true })).toBeVisible();

    // Locked records lose ordinary editing (finding 1). Correct/Delete visibility
    // is asserted in the corrections-off test, which forces the setting OFF.
    await expect(reopened.getByRole("button", { name: "Edit details", exact: true })).toHaveCount(
      0,
    );
    // R-NEXT: Public rows offer Unpublish (Published→Draft, reasoned).
    await expect(reopened.getByRole("button", { name: "Unpublish", exact: true })).toBeVisible();

    await expect(reopened.getByRole("button", { name: "History" })).toBeVisible();
    // Lesson 1: no loose per-action "?" buttons in the footer; action help
    // lives inside the confirmation view instead.
    await expect(reopened.getByRole("button", { name: "About Archive" })).toHaveCount(0);
    await reopened.getByRole("button", { name: "Archive", exact: true }).click();
    const archiveConfirm = page.getByRole("dialog", { name: /Archive '/ });
    await expect(archiveConfirm).toBeVisible();
    await expect(archiveConfirm.getByRole("button", { name: "About Archive" })).toHaveCount(0);
    // Kit Back pops the reason view without clearing state; the footer keeps
    // exactly one path back to the detail view.
    await archiveConfirm.getByRole("button", { name: "Back", exact: true }).click();
    await expect(archiveConfirm).toBeHidden();
    await expect(reopened).toBeVisible();
    await reopened.getByRole("button", { name: "Close" }).click();
    await expect(reopened).toBeHidden();
    await expect(page).not.toHaveURL(/id=/);

    // Fixture hygiene: unique names only; the published fixture stays Public
    // (Archived/Public debris cannot be deleted through the UI) and no
    // assertion below depends on total row counts.
    await clearSearch(page);
  });

  test("records archive needs a reason, shows it in history (motion: standard)", async ({
    page,
  }) => {
    // Lesson 13: the archive flow is viewport-independent, so it runs
    // on every project. One motion mode per test keeps each test inside its
    // budget on the shared, recompiling sandbox; the reduced-motion twin below
    // covers the same flow with animations off.
    test.setTimeout(240_000);
    await login(page);
    await archiveFlow(page, "normal", Date.now().toString(36));
  });

  test("records archive needs a reason, shows it in history (motion: reduced)", async ({
    page,
  }) => {
    test.setTimeout(240_000);
    await login(page);
    await archiveFlow(page, "reduced", Date.now().toString(36));
  });

  async function archiveFlow(page: Page, mode: "normal" | "reduced", runNonce: string) {
    await page.emulateMedia({ reducedMotion: mode === "reduced" ? "reduce" : "no-preference" });
    if (process.env.REC_UNDO_DIAGNOSTIC_DIR) await setCorrectionsOff(page);
    await page.goto("/admin/records");
    const archiveTitle = uniqueTitle(`archive-${mode}`);
    await createDraftRecord(page, archiveTitle);
    await page.getByRole("searchbox", { name: "Search records" }).fill(archiveTitle);
    await page.waitForURL((url) => url.searchParams.get("q") === archiveTitle);
    const desktopRow = (page.viewportSize()?.width ?? 1440) >= 768;
    const row = registerRows(page, desktopRow).filter({ hasText: archiveTitle }).first();
    await expect(row).toBeVisible();
    if (desktopRow) {
      await row.locator("td").first().getByRole("link").click();
    } else {
      await row.getByRole("link", { name: `Open details for ${archiveTitle}` }).click();
    }
    const detail = page.getByRole("dialog", { name: "Record details" });
    await expect(detail).toBeVisible();
    const originalStatus = await statusOf(detail);
    try {
      if (originalStatus === "Archived") {
        const restored = recordsPost(page);
        await clickSettled(detail.getByRole("button", { name: "Restore as draft", exact: true }));
        await restored;
        await expect(detail.getByText("Draft", { exact: true })).toBeVisible();
      }
      if ((await statusOf(detail)) !== "Public") {
        const makePublic = detail.getByRole("button", {
          name: "Make public",
          exact: true,
        });
        if ((await makePublic.count()) > 0) {
          await clickSettled(makePublic);
          const publishConfirm = page.getByRole("dialog", { name: /Publish '/ });
          const published = recordsPost(page);
          await publishConfirm
            .getByRole("button", { name: "Confirm publish", exact: true })
            .click();
          await published;
        }
      }
      await expect(detail.getByText("Public", { exact: true })).toBeVisible();
      // R-NEXT: Unpublish is back (Published→Draft, 10–500 char reason).
      // Lesson 1: action help lives inside the confirmation view, so the
      // footer carries no per-action "?" button.
      await expect(detail.getByRole("button", { name: "About Unpublish" })).toHaveCount(0);
      const unpublishOption = detail.getByRole("button", {
        name: "Unpublish",
        exact: true,
      });
      await expect(unpublishOption).toBeVisible();
      await unpublishOption.click();
      const unpublishConfirm = page.getByRole("dialog", { name: /Unpublish '/ });
      await expect(unpublishConfirm).toBeVisible();
      await expect(unpublishConfirm.getByRole("button", { name: "About Unpublish" })).toHaveCount(
        0,
      );
      // Short reasons are rejected inline with the dialog staying open.
      const unpublishReason = unpublishConfirm.getByLabel(/^Reason/);
      await unpublishReason.fill("short");
      await unpublishConfirm
        .getByRole("button", { name: "Confirm unpublish", exact: true })
        .click();
      await expect(
        unpublishConfirm.getByText("Write a reason between 10 and 500 characters."),
      ).toBeVisible();
      await expect(unpublishConfirm).toBeVisible();
      // A valid reason unpublishes back to Draft (version attached).
      const unpublishReasonText = `Returned to drafts after review ${mode} ${runNonce}`;
      await unpublishReason.fill(unpublishReasonText);
      const unpublished = recordsPost(page);
      await unpublishConfirm
        .getByRole("button", { name: "Confirm unpublish", exact: true })
        .click();
      await unpublished;
      await expect(detail.getByText("Draft", { exact: true })).toBeVisible();
      // Undo restores Public; history keeps the unpublish reason.
      const undoUnpublish = detail.getByRole("button", { name: "Undo unpublish" });
      await expect(undoUnpublish).toBeVisible();
      if (process.env.REC_UNDO_DIAGNOSTIC_DIR) {
        const geometry = await undoUnpublish.evaluate(async (button) => {
          const samples = [];
          for (let frame = 0; frame < 90; frame += 1) {
            await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
            const rect = button.getBoundingClientRect();
            const dialog = button.closest("dialog");
            samples.push({
              x: rect.x,
              y: rect.y,
              width: rect.width,
              height: rect.height,
              dialogHeight: dialog?.getBoundingClientRect().height,
              dialogY: dialog?.getBoundingClientRect().y,
              dialogScrollTop: dialog?.scrollTop,
              windowScrollY: window.scrollY,
              viewportHeight: window.visualViewport?.height,
              footerHeight: button.closest(".adm-dialog__foot")?.getBoundingClientRect().height,
              transform: getComputedStyle(button).transform,
              hovered: button.matches(":hover"),
              toastPosition: getComputedStyle(document.querySelector(".admin-kit-toast-region")!)
                .position,
              toastInsideShell: Boolean(
                document.querySelector(".admin-kit-toast-region")?.closest(".admin-shell"),
              ),
              animations: dialog?.getAnimations({ subtree: true }).map((animation) => ({
                playState: animation.playState,
                iterations: animation.effect?.getTiming().iterations,
              })),
            });
          }
          return samples;
        });
        mkdirSync(process.env.REC_UNDO_DIAGNOSTIC_DIR, { recursive: true });
        const stem = `${process.env.REC_UNDO_DIAGNOSTIC_DIR}/undo-${mode}-${page.viewportSize()?.width}`;
        writeFileSync(`${stem}.json`, JSON.stringify(geometry, null, 2));
        await page.screenshot({ path: `${stem}.png`, fullPage: true });
        // Diagnostic control: move the pointer away, keeping app CSS intact.
        // This branch is opt-in and does not alter the ordinary regression.
        await page.mouse.move(0, 0);
        const away = await undoUnpublish.evaluate(async (button) => {
          const samples = [];
          for (let frame = 0; frame < 90; frame += 1) {
            await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
            samples.push({
              y: button.getBoundingClientRect().y,
              transform: getComputedStyle(button).transform,
              hovered: button.matches(":hover"),
            });
          }
          return samples;
        });
        writeFileSync(`${stem}-pointer-away.json`, JSON.stringify(away, null, 2));
      }
      const republished = recordsPost(page);
      await undoUnpublish.click();
      await republished;
      await expect(detail.getByText("Public", { exact: true })).toBeVisible();
      await detail.getByRole("button", { name: "History" }).click();
      const unpublishHistory = page.getByRole("dialog", { name: "History" });
      await expect(unpublishHistory.getByText(unpublishReasonText)).toBeVisible();
      await unpublishHistory.getByRole("button", { name: "Back", exact: true }).click();
      await expect(detail.getByText("Public", { exact: true })).toBeVisible();

      await detail.getByRole("button", { name: "Archive", exact: true }).click();
      const archiveConfirm = page.getByRole("dialog", { name: /Archive '/ });
      await expect(archiveConfirm).toBeVisible();
      const reason = archiveConfirm.getByLabel(/^Reason/);
      // Short reasons are rejected inline with the dialog staying open.
      await reason.fill("short");
      await archiveConfirm.getByRole("button", { name: "Confirm archive", exact: true }).click();
      await expect(
        archiveConfirm.getByText("Write a reason between 10 and 500 characters."),
      ).toBeVisible();
      await expect(archiveConfirm).toBeVisible();
      // Escape while pending is ignored: hold the response, press Escape, stay open.
      const archiveReasonText = `Tidied after review ${mode} ${runNonce}`;
      await reason.fill(archiveReasonText);
      let release!: () => void;
      let enteredRoute = false;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      const recordsRoute = (url: URL) =>
        url.origin === "http://localhost:3002" && url.pathname === "/admin/records";
      try {
        await page.route(recordsRoute, async (route) => {
          if (
            route.request().method() !== "POST" ||
            !route.request().postData()?.includes(archiveReasonText)
          )
            return route.fallback();
          enteredRoute = true;
          await held;
          await route.fallback();
        });
        const responseAndClick = Promise.all([
          recordsPost(page, archiveReasonText),
          archiveConfirm.getByRole("button", { name: "Confirm archive", exact: true }).click(),
        ]);
        void responseAndClick.catch(() => undefined);
        try {
          await expect.poll(() => enteredRoute, { timeout: 10_000 }).toBe(true);
          await expect(archiveConfirm.locator("#record-status-confirmation")).toHaveAttribute(
            "aria-busy",
            "true",
          );
          await expect(
            archiveConfirm.getByRole("button", { name: "Confirm archive", exact: true }),
          ).toBeDisabled();
          await page.keyboard.press("Escape");
          await expect(archiveConfirm).toBeVisible();
          await archiveConfirm.getByRole("button", { name: "Back", exact: true }).click();
          await expect(archiveConfirm).toBeVisible();
        } finally {
          release();
        }
        const [response] = await responseAndClick;
        expect(response.status()).toBe(200);
      } finally {
        release();
        await page.unroute(recordsRoute);
      }
      await expect(detail.getByText("Archived", { exact: true })).toBeVisible();
      // Undo is not offered after archiving a Public record: the inverse is
      // Draft -> Archived, a reasoned write the Undo path cannot send, so a
      // reasonless Undo would silently skip the reason requirement. Restore
      // via the explicit reasonless "Restore as draft" transition instead.
      await expect(detail.getByRole("button", { name: "Undo archive" })).toHaveCount(0);
      // Finding 9: history loads the reason (failures would show Retry instead).
      await detail.getByRole("button", { name: "History" }).click();
      const history = page.getByRole("dialog", { name: "History" });
      await expect(history).toBeVisible();
      await expect(history.getByText(archiveReasonText)).toBeVisible();
      await expect(history.getByRole("button", { name: "Retry" })).toHaveCount(0);
      await history.getByRole("button", { name: "Back", exact: true }).click();
      await expect(detail.getByText("Archived", { exact: true })).toBeVisible();

      const restored = recordsPost(page);
      await detail.getByRole("button", { name: "Restore as draft", exact: true }).click();
      await restored;
      await expect(detail.getByText("Draft", { exact: true })).toBeVisible();
    } finally {
      // Restore the shared fixture to its exact original status.
      const visible = await detail.isVisible().catch(() => false);
      const current = visible ? await statusOf(detail) : null;
      if (visible && current !== null && current !== originalStatus) {
        if (current === "Archived") {
          const restored = recordsPost(page);
          await clickSettled(detail.getByRole("button", { name: "Restore as draft", exact: true }));
          await restored;
        }
        if ((await statusOf(detail)) === "Draft" && originalStatus === "Public") {
          await clickSettled(detail.getByRole("button", { name: "Make public", exact: true }));
          const publishConfirm = page.getByRole("dialog", { name: /Publish '/ });
          const published = recordsPost(page);
          await publishConfirm
            .getByRole("button", { name: "Confirm publish", exact: true })
            .click();
          await published;
        }
        // Council adversary: the shared fixture can start Needs review or
        // Archived too, and restoration must return the EXACT status.
        if ((await statusOf(detail)) === "Public" && originalStatus === "Needs review") {
          await clickSettled(detail.getByRole("button", { name: "Unpublish", exact: true }));
          const unpublishBack = page.getByRole("dialog", { name: /Unpublish '/ });
          await unpublishBack
            .locator("#record-status-reason")
            .fill("Returned to the review queue after testing");
          const unpublishedBack = recordsPost(page);
          await unpublishBack.getByRole("button", { name: "Confirm unpublish" }).click();
          await unpublishedBack;
        }
        if ((await statusOf(detail)) === "Draft" && originalStatus === "Needs review") {
          const sent = recordsPost(page);
          await clickSettled(detail.getByRole("button", { name: "Send for review", exact: true }));
          await sent;
        }
        if ((await statusOf(detail)) === "Draft" && originalStatus === "Archived") {
          const rearchived = recordsPost(page);
          await clickSettled(detail.getByRole("button", { name: "Archive", exact: true }));
          const archiveConfirm = page.getByRole("dialog", { name: /Archive '/ });
          await archiveConfirm
            .locator("#record-status-reason")
            .fill("Restored to the archived fixture state after testing");
          await archiveConfirm.getByRole("button", { name: "Confirm archive" }).click();
          await rearchived;
        }
        await detail.getByRole("button", { name: "Close" }).click();
      } else if (visible) {
        await detail.getByRole("button", { name: "Close" }).click();
      }
    }
  }

  test("locked-record corrections stay hidden while corrections are off", async ({ page }) => {
    // Lesson 13: the gating flow is viewport-independent; runs everywhere.
    // login + create + publish + close + clear, all on the shared rate-limited
    // sandbox: 180s matches the other interaction flows in this spec.
    test.setTimeout(180_000);
    await login(page);
    await page.goto("/admin/records");

    // Corrections are set OFF explicitly, never assumed: the shared sandbox can
    // arrive with them on after another lane's run, which would make every
    // "stays hidden" assertion below vacuous.
    await withCorrections(page, async () => {
      const draftTitle = uniqueTitle("correction-gate");
      await createDraftRecord(page, draftTitle);
      // Learn the record id once (any flag state), then verify OFF through a
      // fresh ?id= load per attempt: the dialog reads allowCorrections from
      // that single load, shrinking the flip window to one navigation.
      const probe = await openRecordDetail(page, draftTitle);
      const draftId = new URL(page.url()).searchParams.get("id");
      if (!draftId) throw new Error("record detail did not sync ?id= to the URL");
      await probe.getByRole("button", { name: "Close" }).click();
      await expect(page).not.toHaveURL(/id=/);
      let draftDetail: Locator | null = null;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        await setCorrectionsOff(page);
        await page.goto(`/admin/records?id=${encodeURIComponent(draftId)}`, {
          timeout: 30000,
          waitUntil: "domcontentloaded",
        });
        draftDetail = page.getByRole("dialog", { name: "Record details" });
        await expect(draftDetail).toBeVisible();
        if (
          (await draftDetail.getByRole("button", { name: "Correct…", exact: true }).count()) === 0
        )
          break;
        draftDetail = null;
        if (attempt === 2)
          throw new Error("allowCorrections flipped back on 3x (parallel lane hammering the flag)");
      }
      if (!draftDetail) throw new Error("unreachable");
      // Unlocked records keep ordinary editing, and no gated action shows.
      await expect(
        draftDetail.getByRole("button", { name: "Edit details", exact: true }),
      ).toBeVisible();
      await expect(draftDetail.getByRole("button", { name: "Correct…", exact: true })).toHaveCount(
        0,
      );
      await expect(draftDetail.getByText("Delete…")).toHaveCount(0);
      await expect(draftDetail.getByText("Correct…")).toHaveCount(0);

      // Public records lose ordinary editing too, and the corrections path
      // that replaces it stays hidden. The open detail publishes from here.
      await draftDetail.getByRole("button", { name: "Make public", exact: true }).click();
      const publishConfirm = page.getByRole("dialog", { name: /Publish '/ });
      const published = recordsPost(page);
      await publishConfirm.getByRole("button", { name: "Confirm publish", exact: true }).click();
      await published;
      await expect(draftDetail.getByText("Public", { exact: true })).toBeVisible();
      await expect(
        draftDetail.getByRole("button", { name: "Edit details", exact: true }),
      ).toHaveCount(0);
      await expect(draftDetail.getByRole("button", { name: "Correct…", exact: true })).toHaveCount(
        0,
      );
      await draftDetail.getByRole("button", { name: "Close" }).click();
      // The close is an async router.replace: the still-open modal makes a
      // search fill a no-op (fill loses to the inert subtree), so synchronize
      // on the dialog's URL param leaving before touching the toolbar.
      await expect(page).not.toHaveURL(/id=/);
      await clearSearch(page);
    });
  });

  test("add validation and discard keep one modal and the draft", async ({ page }) => {
    test.setTimeout(180_000);
    await login(page);
    await page.goto("/admin/records");
    await page.getByRole("button", { name: "Add record", exact: true }).click();
    const add = page.getByRole("dialog", { name: "Add record", exact: true });
    await add.getByRole("button", { name: "Save record", exact: true }).click();
    await expect(add.locator("#record-title")).toBeFocused();
    await expect(add.locator("#record-title")).toHaveAttribute("aria-invalid", "true");
    await add.locator("#record-title").fill(uniqueTitle("unsaved"));
    // UX round D5: the Attach-file control is unsupported, so the form renders
    // no file input; validation focuses the title and the draft survives.
    await expect(add.locator("#record-file")).toHaveCount(0);
    await expect(add.getByLabel(/Attach file/)).toHaveCount(0);
    const title = await add.locator("#record-title").inputValue();
    await page.keyboard.press("Escape");
    const discard = page.getByRole("dialog", { name: "Discard changes?", exact: true });
    await expect(discard).toBeVisible();
    await expect(page.locator("dialog[open]")).toHaveCount(1);
    await discard.getByRole("button", { name: "Keep editing" }).click();
    await expect(add.locator("#record-title")).toHaveValue(title);
    await add.getByRole("button", { name: "Cancel", exact: true }).click();
    await discard.getByRole("button", { name: "Discard", exact: true }).click();
    await expect(page.locator("dialog[open]")).toHaveCount(0);
  });

  test("corrections retain reason across Back and conflict, then save and delete with versions", async ({
    page,
  }) => {
    // Includes successful writes, a real stale-version rejection and teardown.
    test.setTimeout(480_000);
    await login(page);
    await page.goto("/admin/records?foreign=preserve");
    await withCorrections(page, async () => {
      const title = uniqueTitle("correct");
      const updatedTitle = `${title} corrected`;
      await createDraftRecord(page, title);
      const detail = await openRecordDetail(page, title);
      await expect(page).toHaveURL(/foreign=preserve/);
      const history = detail.getByRole("button", { name: "History", exact: true });
      await expect(
        detail.locator(".adm-dialog__head").getByRole("button", { name: "History", exact: true }),
      ).toBeVisible();
      await expectEqualHeights([history, detail.getByRole("button", { name: "Close" })]);
      await detail.getByRole("button", { name: "Make public", exact: true }).click();
      let response = recordsPost(page);
      await page.getByRole("button", { name: "Confirm publish", exact: true }).click();
      await response;
      await expect(detail.getByText("Public", { exact: true })).toBeVisible();
      await expect(detail.getByRole("button", { name: "Edit details" })).toHaveCount(0);
      const correct = detail.getByRole("button", { name: "Correct…", exact: true });
      await expect(
        detail.locator("header").getByRole("button", { name: "Delete", exact: true }),
      ).toBeVisible();
      await expect(detail.getByRole("menu")).toHaveCount(0);
      await correct.focus();
      await expect(correct).toBeFocused();
      await correct.press("Enter");
      const correction = page.getByRole("dialog", { name: "Correct record", exact: true });
      const input = correction.locator("#record-correct-title");
      await input.fill("x");
      await correction.getByRole("button", { name: "Review correction", exact: true }).click();
      await expect(input).toBeVisible();
      await expect(input).toHaveAttribute("aria-invalid", "true");
      await input.fill(updatedTitle);
      await correction.getByRole("button", { name: "Review correction", exact: true }).click();
      const reason = correction.getByLabel(/^Reason/);
      await reason.fill("short");
      await correction.getByRole("button", { name: "Save correction", exact: true }).click();
      await expect(reason).toHaveAttribute("aria-invalid", "true");
      const reasonText = `Corrected the document title after checking ${Date.now()}`;
      await reason.fill(reasonText);
      await correction.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(input).toHaveValue(updatedTitle);
      await correction.getByRole("button", { name: "Review correction", exact: true }).click();
      await expect(reason).toHaveValue(reasonText);
      await expect(page.locator("dialog[open]")).toHaveCount(1);

      // A second authenticated tab changes the version through the real action.
      const concurrent = await page.context().newPage();
      try {
        await concurrent.goto(`/admin/records?id=${new URL(page.url()).searchParams.get("id")}`);
        const otherDetail = concurrent.getByRole("dialog", { name: "Record details" });
        await otherDetail.getByRole("button", { name: "Unpublish", exact: true }).click();
        await concurrent
          .getByLabel(/^Reason/)
          .fill("Returned to drafts to reproduce a stale-version conflict");
        const changed = recordsPost(concurrent);
        await concurrent.getByRole("button", { name: "Confirm unpublish" }).click();
        await changed;
        await expect(otherDetail.getByText("Draft", { exact: true })).toBeVisible();
      } finally {
        await concurrent.close();
      }
      response = recordsPost(page);
      await correction.getByRole("button", { name: "Save correction", exact: true }).click();
      await response;
      await expect(correction.getByRole("button", { name: "Reload record" })).toBeVisible();
      await expect(reason).toHaveValue(reasonText);
      await correction.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(input).toHaveValue(updatedTitle);
      await correction.getByRole("button", { name: "Review correction", exact: true }).click();
      await expect(correction.getByRole("button", { name: "Reload record" })).toBeVisible();
      if (process.env.REC_SCREENSHOT_DIR) {
        mkdirSync(process.env.REC_SCREENSHOT_DIR, { recursive: true });
        await page.screenshot({
          path: `${process.env.REC_SCREENSHOT_DIR}/conflict-review-${page.viewportSize()?.width}.png`,
          animations: "disabled",
        });
      }
      const [refreshed] = await Promise.all([
        page.waitForResponse(
          (candidate) =>
            candidate.request().method() === "GET" &&
            new URL(candidate.url()).pathname === "/admin/records",
          { timeout: 15000 },
        ),
        correction.getByRole("button", { name: "Reload record" }).click(),
      ]);
      expect(refreshed.ok()).toBe(true);
      await expect(page.locator(".admin-kit-toast-region")).toContainText(
        "Loaded the latest saved version. Review it before saving.",
      );
      // A refresh read can leave its Flight stream open too. Return to the
      // detail view and observe the concurrently saved status to prove the
      // refreshed record reached React before retrying with its new version.
      await correction
        .locator(".adm-dialog__head")
        .getByRole("button", { name: "Back", exact: true })
        .click();
      await expect(detail.getByText("Draft", { exact: true })).toBeVisible();
      await detail.getByRole("button", { name: "Correct…", exact: true }).click();
      await expect(reason).toHaveValue(reasonText);
      // Reloading shows the new status but cannot silently authorize a stale write.
      const save = correction.getByRole("button", { name: "Save correction", exact: true });
      await expect(save).toBeDisabled();
      await correction.getByRole("button", { name: "Use latest version", exact: true }).click();
      await expect(input).toHaveValue(updatedTitle);
      await correction.getByRole("button", { name: "Review correction", exact: true }).click();
      await expect(reason).toHaveValue(reasonText);
      await expect(save).toBeEnabled();
      const posts: string[] = [];
      const count = (request: { method: () => string; url: () => string }) => {
        if (request.method() === "POST" && new URL(request.url()).pathname === "/admin/records")
          posts.push(request.url());
      };
      page.on("request", count);
      response = recordsPost(page);
      await save.evaluate((button) => {
        if (!(button instanceof HTMLButtonElement))
          throw new Error("Expected correction save button");
        button.click();
        button.click();
      });
      await response;
      await expect(correction).toBeHidden();
      page.off("request", count);
      expect(posts).toHaveLength(1);
      ownedTitles.delete(title);
      ownedTitles.add(updatedTitle);
      const corrected = await openRecordDetail(page, updatedTitle);
      await corrected.getByRole("button", { name: "History" }).click();
      await expect(
        page.getByRole("dialog", { name: "History", exact: true }).getByText(reasonText),
      ).toBeVisible();
      await page.getByRole("button", { name: "Back", exact: true }).click();
      const trigger = corrected.getByRole("button", { name: "Delete", exact: true });
      const deletion = page.getByRole("dialog", {
        name: /^Move “.+” to Trash\?$/,
        exact: true,
      });
      await trigger.click();
      const cancel = deletion.getByRole("button", { name: "Cancel", exact: true });
      await expect(deletion.locator("footer").getByRole("button")).toHaveCount(2);
      await expect(cancel).toBeFocused();
      await deletion.getByLabel(/^Reason/).fill("Typed before going back");
      await cancel.click();
      await expect(deletion).toBeHidden();
      await expect(trigger).toBeFocused();
      await trigger.click();
      await expect(deletion.getByLabel(/^Reason/)).toHaveValue("Typed before going back");
      await deletion.getByRole("textbox", { name: /^Type .* to confirm$/ }).fill(updatedTitle);
      await deletion.getByLabel(/^Reason/).fill("short");
      await expect(
        deletion.getByRole("button", { name: "Move to Trash", exact: true }),
      ).toBeDisabled();
      await deletion
        .getByLabel(/^Reason/)
        .fill("Removed the owned corrected record after verification");
      response = permanentDeletePost(page, "Removed the owned corrected record after verification");
      await deletion.getByRole("button", { name: "Move to Trash", exact: true }).click();
      await response;
      await expect(deletion).toBeHidden();
      await expect(page.getByRole("heading", { name: "No records found" })).toBeVisible();
      ownedTitles.delete(updatedTitle);
    });
  });

  test("records link filters, geometry, viewports and contrast", async ({ page }, testInfo) => {
    // Five overflow widths plus two colour schemes, each a fresh navigation, on
    // the shared sandbox.
    test.setTimeout(240_000);
    const project = testInfo.project.name;
    const desktop = project === "chromium";
    await login(page);

    await page.goto("/admin/records?status=Needs%20review");
    const filterButton = page.getByRole("button", { name: /^Filter/ });
    await expect(filterButton).toContainText("1");
    await expect(
      page.getByRole("button", { name: "Remove filter Status: Waiting for review" }),
    ).toBeVisible();
    const emptyHeading = page.getByRole("heading", { name: "No records found" });
    if ((await emptyHeading.count()) > 0) {
      await expect(emptyHeading).toBeVisible();
    } else {
      const chips = page.getByText("Waiting for review", { exact: true });
      await expect(chips.first()).toBeVisible();
      expect(await chips.count()).toBeGreaterThan(0);
    }

    // No horizontal overflow at every required width.
    for (const width of [320, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/admin/records");
      await expect(page.locator(".admin-shell")).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(overflow).toBeLessThanOrEqual(width + 1);
    }

    // Responsive density: phone pages hold at most 10 rows, desktop up to 25.
    await page.setViewportSize({ width: desktop ? 1440 : 390, height: 900 });
    await page.goto("/admin/records");
    const rows = await registerRows(page, desktop).count();
    expect(rows).toBeLessThanOrEqual(desktop ? 25 : 10);
    expect(rows).toBeGreaterThan(0);

    // Compare the populated register with the empty state in both themes.
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await page.goto("/admin/records");
      await expect(registerRows(page, desktop).first()).toBeVisible();
      if (desktop) {
        const table = page.getByRole("region", { name: "Records table", exact: true });
        const tableBox = await table.evaluate((node) => node.getBoundingClientRect().height);
        expect(tableBox).toBeGreaterThanOrEqual(240);
        await expect(table).toHaveCSS("max-height", "640px");
        await expect(table).toHaveCSS("overflow-y", "auto");
      }
      const fullHeight = await page
        .locator(desktop ? ".adm-scroll-table" : ".adm-scroll-list")
        .evaluate((node) => node.scrollHeight);
      await page.getByRole("searchbox", { name: "Search records" }).fill("zz-no-such-record");
      await expect(page.getByRole("heading", { name: "No records found" })).toBeVisible();
      const emptyHeight = await page
        .locator(".admin-kit-empty-state")
        .evaluate((node) => node.getBoundingClientRect().height);
      expect(fullHeight).toBeGreaterThan(emptyHeight);
    }
    await page.emulateMedia({ colorScheme: "light" });

    await page.goto("/admin/records");
    if (desktop) {
      await page.setViewportSize({ width: 1440, height: 900 });
      const toolbar = page.locator("[data-tour='records-toolbar']");
      const surface = page.locator(".adm-surface--list");
      const search = page.getByRole("searchbox", { name: "Search records" });
      const sort = page.getByRole("button", { name: /^Sort:/ });
      const add = page.getByRole("button", { name: "Add record", exact: true });
      await expectEqualHeights([search, filterButton, sort, add]);
      await expectSameTop([search, filterButton, sort, add]);
      await expectSameLeft([toolbar, surface]);
      for (const control of [search, filterButton, sort, add]) {
        await expectOnGrid(control, 4);
      }
    }

    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/admin/records");
      await expect(registerRows(page, width === 1440).first()).toBeVisible();
      await expect
        .poll(() =>
          page
            .locator(".admin-shell")
            .evaluate(
              (shell) =>
                shell
                  .getAnimations({ subtree: true })
                  .filter(
                    (animation) =>
                      (animation.pending || animation.playState === "running") &&
                      animation.effect?.getComputedTiming().endTime !== Infinity,
                  ).length,
            ),
        )
        .toBe(0);
      const { AxeBuilder } =
        (await import("@axe-core/playwright")) as typeof import("@axe-core/playwright");
      const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
      const blocking = results.violations.filter(
        (violation) =>
          violation.impact === "serious" ||
          violation.impact === "critical" ||
          violation.impact === "moderate",
      );
      expect(
        blocking.map(({ id, nodes }) => ({ id, targets: nodes.map(({ target }) => target) })),
        `Records contrast at ${width}px`,
      ).toEqual([]);
    }
  });

  test("five versus forty owned records grow the list page and paginate phones", async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== "chromium",
      "This geometry case measures desktop and phone widths in one context.",
    );
    test.setTimeout(600_000);
    await login(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/admin/records");
    const prefix = uniqueTitle("density");
    for (let index = 0; index < 40; index += 1) {
      await createDraftRecord(page, `${prefix}-${index < 5 ? "five" : "rest"}-${index}`);
    }
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await page.goto(`/admin/records?q=${encodeURIComponent(`${prefix}-five`)}`);
      await expect(registerRows(page, true)).toHaveCount(5);
      const smallHeight = await page.evaluate(() => document.documentElement.scrollHeight);
      const smallGeometry = await page.evaluate(() => {
        const table = document.querySelector(".adm-scroll-table");
        const toasts = document.querySelector(".admin-kit-toast-region");
        return {
          documentHeight: document.documentElement.scrollHeight,
          tableHeight: table?.getBoundingClientRect().height,
          tableScrollHeight: table?.scrollHeight,
          tableStyleHeight: table ? getComputedStyle(table).height : null,
          phoneDisplay: getComputedStyle(document.querySelector(".adm-scroll-list")!).display,
          toastsInsideShell: Boolean(toasts?.closest(".admin-shell")),
          toastHeight: toasts?.getBoundingClientRect().height,
          toastPosition: toasts ? getComputedStyle(toasts).position : null,
        };
      });
      if (process.env.REC_SCREENSHOT_DIR) {
        mkdirSync(process.env.REC_SCREENSHOT_DIR, { recursive: true });
        await page.screenshot({
          path: `${process.env.REC_SCREENSHOT_DIR}/density-five-${colorScheme}.png`,
          fullPage: true,
        });
      }
      await page.goto(`/admin/records?q=${encodeURIComponent(prefix)}`);
      await expect(registerRows(page, true)).toHaveCount(25);
      const denseHeight = await page.evaluate(() => document.documentElement.scrollHeight);
      if (process.env.REC_SCREENSHOT_DIR) {
        const denseGeometry = await page.evaluate(() => {
          const table = document.querySelector(".adm-scroll-table")!;
          const toasts = document.querySelector(".admin-kit-toast-region")!;
          return {
            documentHeight: document.documentElement.scrollHeight,
            tableHeight: table.getBoundingClientRect().height,
            tableScrollHeight: table.scrollHeight,
            tableStyleHeight: getComputedStyle(table).height,
            phoneDisplay: getComputedStyle(document.querySelector(".adm-scroll-list")!).display,
            toastsInsideShell: Boolean(toasts.closest(".admin-shell")),
            toastHeight: toasts.getBoundingClientRect().height,
            toastPosition: getComputedStyle(toasts).position,
          };
        });
        writeFileSync(
          `${process.env.REC_SCREENSHOT_DIR}/density-${colorScheme}.json`,
          JSON.stringify({ small: smallGeometry, dense: denseGeometry }, null, 2),
        );
        await page.screenshot({
          path: `${process.env.REC_SCREENSHOT_DIR}/density-forty-${colorScheme}.png`,
          fullPage: true,
        });
      }
      expect(denseHeight).toBeGreaterThan(smallHeight);
      const scroller = page.locator(".adm-scroll-table");
      expect(await scroller.evaluate((node) => node.scrollHeight)).toBeGreaterThan(
        await scroller.evaluate((node) => node.clientHeight),
      );
      await page.setViewportSize({ width: 390, height: 900 });
      await expect(registerRows(page, false)).toHaveCount(10);
      await expect(page.getByText("Page 1 of 4", { exact: true })).toBeVisible();
      await page.setViewportSize({ width: 1440, height: 900 });
    }
  });

  test("dialogs, corrections and the archive confirmation pass axe", async ({ page }) => {
    test.setTimeout(180_000);
    await login(page);
    await withCorrections(page, async () => {
      const { AxeBuilder } =
        (await import("@axe-core/playwright")) as typeof import("@axe-core/playwright");
      const scan = async (label: string) => {
        // Contrast measures the revealed view, not a translucent entrance frame.
        await page.locator("dialog[open]").evaluate(async (dialog) => {
          const finite = dialog
            .getAnimations({ subtree: true })
            .filter((animation) => animation.effect?.getTiming().iterations !== Infinity);
          await Promise.all(finite.map((animation) => animation.finished.catch(() => undefined)));
        });
        if (label.startsWith("more menu") && process.env.REC_SCREENSHOT_DIR) {
          mkdirSync(process.env.REC_SCREENSHOT_DIR, { recursive: true });
          const geometry = await page.evaluate(() => {
            const rect = (element: Element | null) => {
              if (!element) return null;
              const r = element.getBoundingClientRect();
              return {
                x: r.x,
                y: r.y,
                width: r.width,
                height: r.height,
                right: r.right,
                bottom: r.bottom,
              };
            };
            return {
              viewport: { width: innerWidth, height: innerHeight },
              theme: document.documentElement.dataset.theme ?? "light",
              dialog: rect(document.querySelector("dialog[open]")),
              panel: rect(
                document.querySelector('[role="menu"]')?.closest(".adm-popover__panel") ?? null,
              ),
            };
          });
          const artifact = `${process.env.REC_SCREENSHOT_DIR}/menu-${test.info().project.name}-${geometry.viewport.width}-${geometry.theme}`;
          await page.screenshot({ path: `${artifact}.png`, animations: "disabled" });
          writeFileSync(`${artifact}.json`, JSON.stringify(geometry, null, 2));
        }
        const results = await new AxeBuilder({ page })
          .include(".adm-dialog")
          .withTags(["wcag2a", "wcag2aa"])
          .analyze();
        const blocking = results.violations.filter(
          (violation) =>
            violation.impact === "serious" ||
            violation.impact === "critical" ||
            violation.impact === "moderate",
        );
        if (blocking.length > 0 && process.env.REC_SCREENSHOT_DIR) {
          mkdirSync(process.env.REC_SCREENSHOT_DIR, { recursive: true });
          const artifact = `${process.env.REC_SCREENSHOT_DIR}/axe-${label.replace(/[^a-z0-9]+/gi, "-")}`;
          await page.screenshot({ path: `${artifact}.png`, animations: "disabled" });
          const settled = await new AxeBuilder({ page })
            .include(".adm-dialog")
            .withTags(["wcag2a", "wcag2aa"])
            .analyze();
          writeFileSync(
            `${artifact}.json`,
            JSON.stringify(
              {
                firstPass: blocking.map((violation) => ({
                  id: violation.id,
                  impact: violation.impact,
                  nodes: violation.nodes.map((node) => ({
                    target: node.target,
                    checks: node.any.map((check) => ({
                      id: check.id,
                      data: check.id === "color-contrast" ? check.data : undefined,
                    })),
                  })),
                })),
                afterAnimations: settled.violations.map((violation) => ({
                  id: violation.id,
                  impact: violation.impact,
                  count: violation.nodes.length,
                })),
              },
              null,
              2,
            ),
          );
        }
        expect(
          blocking.map((violation) => `${violation.id}: ${violation.nodes.length}`),
          label,
        ).toEqual([]);
      };
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto("/admin/records");
        await expect(page.locator(".admin-shell")).toBeVisible();
        const title = uniqueTitle("axe");
        await createDraftRecord(page, title);
        const detail = await openRecordDetail(page, title);
        await scan(`detail dialog at ${width}px`);
        await expect(detail.getByRole("button", { name: "Correct…", exact: true })).toBeVisible();
        await scan(`corrections control at ${width}px`);
        await detail.getByRole("button", { name: "Archive", exact: true }).click();
        const confirmation = page.getByRole("dialog", { name: /Archive '/ });
        await expect(confirmation).toBeVisible();
        await scan(`archive confirmation at ${width}px`);
        await confirmation.getByRole("button", { name: "Back", exact: true }).click();
        await detail.getByRole("button", { name: "Close" }).click();
      }
    });
  });

  if (process.env.REC_RECOVERY_TITLES_FILE) {
    test("REC owned fixtures recovered", async ({ page }) => {
      test.setTimeout(600_000);
      await login(page);
      await page.goto("/admin/records");
      // The normal guarded teardown reconciles only the supplied owned titles.
    });
  }

  test("record mutations persist after route refresh and full reload", async ({ page }) => {
    test.setTimeout(180_000);
    await login(page);
    await page.goto("/admin/records");
    const title = uniqueTitle("reload");
    await createDraftRecord(page, title);
    const detail = await openRecordDetail(page, title);
    const expectPersistedStatus = async (status: string) => {
      // Observe the action's UI result, then read it again from the server.
      // Headers or a success toast alone cannot establish persistence.
      await expect(detail.getByText(status, { exact: true })).toBeVisible();
      await page.reload();
      await expect(detail.getByText(status, { exact: true })).toBeVisible();
    };
    await expectPersistedStatus("Draft");
    await detail.getByRole("button", { name: "Make public", exact: true }).click();
    await page.getByRole("button", { name: "Confirm publish", exact: true }).click();
    await expectPersistedStatus("Public");
    await detail.getByRole("button", { name: "Archive", exact: true }).click();
    const publishedArchive = page.getByRole("dialog", { name: /Archive '/ });
    await expect(publishedArchive).toHaveAccessibleDescription(
      "Students will no longer see this record in Documents. You can restore it as a draft.",
    );
    await publishedArchive.getByRole("button", { name: "Cancel", exact: true }).click();
    await detail.getByRole("button", { name: "Unpublish", exact: true }).click();
    await expect(page.getByRole("dialog", { name: /Unpublish '/ })).toHaveAccessibleDescription(
      "This returns the record to Draft, so it won’t be listed in Documents. Your reason stays in the record history. This doesn’t delete attached files or copies already downloaded.",
    );
    const unpublishReason = "Returned to drafts to verify persistence after refresh";
    await page.getByLabel(/^Reason/).fill(unpublishReason);
    await page.getByRole("button", { name: "Confirm unpublish", exact: true }).click();
    await expectPersistedStatus("Draft");
    await detail.getByRole("button", { name: "Archive", exact: true }).click();
    await expect(page.getByRole("dialog", { name: /Archive '/ })).toHaveAccessibleDescription(
      "This draft is already hidden from students. You can restore it as a draft later.",
    );
    const archiveReason = "Archived the owned record to verify persistence after refresh";
    await page.getByLabel(/^Reason/).fill(archiveReason);
    await page.getByRole("button", { name: "Confirm archive", exact: true }).click();
    await expectPersistedStatus("Archived");
    await detail.getByRole("button", { name: "History", exact: true }).click();
    const history = page.getByRole("dialog", { name: "History", exact: true });
    await expect(history.getByText(unpublishReason, { exact: true })).toBeVisible();
    await expect(history.getByText(archiveReason, { exact: true })).toBeVisible();
    await history.getByRole("button", { name: "Back", exact: true }).click();
    await detail.getByRole("button", { name: "Restore as draft", exact: true }).click();
    await expectPersistedStatus("Draft");
    await withCorrections(page, async () => {
      await page.goto(`/admin/records?q=${encodeURIComponent(title)}`);
      await openRecordDetail(page, title);
      await detail.getByRole("button", { name: "Delete", exact: true }).click();
      const deletion = page.getByRole("dialog", {
        name: /^Move “.+” to Trash\?$/,
        exact: true,
      });
      await deletion.getByRole("textbox", { name: /^Type .* to confirm$/ }).fill(title);
      await deletion.getByLabel(/^Reason/).fill("Removed the owned persistence regression record");
      await deletion.getByRole("button", { name: "Move to Trash", exact: true }).click();
      await expect(deletion).toBeHidden();
      await page.reload();
      await expect(
        page.getByRole("heading", { name: "No records found", exact: true }),
      ).toBeVisible();
      ownedTitles.delete(title);
    });
  });

  test("records tour opens from the account menu and walks to Close", async ({ page }) => {
    // Lesson 13: tour targets run everywhere. The table step targets the
    // desktop table, so phones walk four steps and desktops walk five.
    const tourDesktop = (page.viewportSize()?.width ?? 1440) >= 768;
    const total = tourDesktop ? 5 : 4;
    const titles = tourDesktop
      ? ["Find anything", "Add a record", "Open a record to change who can see it", "Account menu"]
      : ["Find anything", "Add a record", "Account menu"];
    test.setTimeout(120_000);
    await login(page, true);
    await page.goto("/admin/records");
    await expect(page.locator(".adm-tour")).toHaveCount(0);
    await page.getByRole("button", { name: /^Account menu/ }).click();
    await page.getByRole("menuitem", { name: "Take a tour", exact: true }).click();
    await expect(page.getByText(`Step 1 of ${total}`)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("heading", { name: "Your council file" })).toBeVisible();
    for (const title of titles) {
      await page.getByRole("button", { name: "Next", exact: true }).click();
      await expect(
        page.getByRole("dialog").getByRole("heading", { name: title, exact: true }),
      ).toBeVisible();
    }
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await expect(page.getByText(`Step ${total} of ${total}`)).toBeHidden();
  });
});
