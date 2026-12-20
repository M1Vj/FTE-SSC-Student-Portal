import { expect as baseExpect, test, type Locator, type Page } from "@playwright/test";
import {
  expectEqualHeights,
  expectOnGrid,
  expectSameLeft,
  expectSameTop,
} from "./helpers/geometry";

const expect = baseExpect.configure({ timeout: 15_000 });

test.describe.serial("messages v3", () => {
  // One sandbox serves every lane, so a re-render after a write can take
  // seconds when five suites share the dev server. Assertions wait longer; the
  // synchronisation is still on the write's own response.

  async function login(page: Page) {
    const helperUrl = new URL("./helpers/admin-login.mjs", import.meta.url);
    const helper = (await import(helperUrl.href)) as {
      adminLogin: (page: Page, base?: string, options?: { tours?: boolean }) => Promise<boolean>;
    };
    const signedIn = await helper.adminLogin(page, "http://localhost:3002", { tours: false });
    expect(signedIn).toBe(true);
    await expect(page.locator(".admin-shell")).toBeVisible();
  }

  const PROBE_TEXT = "zz-MSG history probe";
  /**
   * The store has no delete for a message, so the probe row created here stays.
   * Its name and text say which lane owns it, and every status, note and
   * history assertion runs against it instead of a shared fixture row. The
   * returned text carries the timestamp that makes this run's row unique.
   */
  async function createProbeMessage(page: Page): Promise<{ status: number; text: string }> {
    return page.evaluate(async (text) => {
      const stamp = `${text} ${Date.now()}`;
      const response = await fetch("/api/feedback", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "zz-MSG history probe",
          email: "",
          topic: "History probe",
          message: stamp,
        }),
      });
      return { status: response.status, text: stamp };
    }, PROBE_TEXT);
  }

  /**
   * The product allows 30 writes per rolling minute per admin namespace
   * (WRITE_ATTEMPTS_PER_WINDOW in src/lib/auth/local-auth.ts), and this suite
   * writes far more than an officer would. Pacing to the documented budget is
   * not synchronisation: every wait still ends on the write's own response.
   */
  let lastWriteAt = 0;
  async function paceWrite() {
    const wait = 2100 - (Date.now() - lastWriteAt);
    if (wait > 0) await waitMs(wait);
    lastWriteAt = Date.now();
  }
  function waitMs(ms: number) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * One audited status write: pace, click, wait for the POST, wait for the
   * control. A status the row already carries is a no-op by design, so it is
   * skipped rather than clicked, and a disabled control is never clicked.
   *
   * The action response and cleared pending feedback establish completion.
   * The displayed value can precede refreshed server props, so repeated reads
   * alone would not establish server synchronization.
   */
  async function shownStatus(_page: Page, dialog: Locator): Promise<string> {
    const checked = dialog.locator('.msg-status-seg input[name="status"]:checked');
    // Resolved intentionally stays disabled after the request finishes.
    // Pending feedback, rather than enabled state, distinguishes that lock.
    await expect(dialog.locator(".msg-saving")).toHaveCount(0);
    return checked.inputValue();
  }

  async function saveAndReopen(page: Page, dialog: Locator) {
    const href = page.url();
    await paceWrite();
    const post = messagesPost(page);
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await post;
    await expect(dialog).toBeHidden();
    await expect(page.locator(".admin-kit-toast-region")).toContainText("Saved");
    await page.goto(href, { waitUntil: "domcontentloaded" });
    await expect(dialog).toBeVisible();
  }
  async function setStatus(page: Page, dialog: Locator, status: string) {
    const radio = dialog.getByRole("radio", { name: status, exact: true });
    await expect(radio).toBeEnabled({ timeout: 20_000 });
    if ((await shownStatus(page, dialog)) === status) return;
    await radio.click();
    await expect(radio).toBeChecked();
    await saveAndReopen(page, dialog);
    await expect(radio).toBeChecked({ timeout: 20_000 });
    await shownStatus(page, dialog);
  }

  function messagesPost(page: Page) {
    // Bounded so a stalled shared dev server fails the step with a clear
    // message instead of consuming the whole test budget.
    return page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        new URL(response.request().url()).pathname === "/admin/messages",
      { timeout: 60_000 },
    );
  }

  /**
   * The toolbar is a client component, and a click that lands before hydration
   * is simply lost with no error. On a dev server shared with every other lane
   * hydration can take seconds, so the open is retried a bounded number of
   * times until the popover is really on screen.
   */
  async function openMenu(
    page: Page,
    button: Locator,
    panelSelector: string,
    ready: Locator,
  ): Promise<Locator> {
    await expect
      .poll(async () => {
        // Closing panels remain visible during their exit animation but are
        // inert. Visibility alone can return a panel that is about to detach.
        const expanded = await button.getAttribute("aria-expanded");
        const active =
          (await ready.isVisible()) &&
          (await ready.evaluate((node) => node.closest("[inert], .admin-fade-out") === null));
        // Phone FilterMenu uses a modal trigger without aria-expanded; its
        // active dialog body is authoritative. Popover triggers do expose it.
        if (active && expanded !== "false") return true;
        if (expanded !== "true") {
          await button.click({ timeout: 5_000 });
        }
        return false;
      })
      .toBe(true);
    return page.locator(panelSelector);
  }

  async function openFilter(page: Page): Promise<Locator> {
    return openMenu(
      page,
      page.getByRole("button", { name: /^Filter/ }),
      ".adm-filter-menu",
      page.locator(".adm-filter-menu").getByRole("group", { name: "Status" }),
    );
  }

  async function openSort(page: Page): Promise<Locator> {
    return openMenu(
      page,
      page.getByRole("button", { name: /^Sort/ }),
      ".adm-sort-menu",
      page.locator(".adm-sort-menu").getByRole("menuitemradio").first(),
    );
  }

  /**
   * On phones the filter menu is a modal sheet that swallows taps aimed at the
   * list behind it, so every interaction closes it before touching the page.
   */
  async function closeFilterSheet(page: Page) {
    const close = page
      .locator(".adm-filter-menu")
      .getByRole("button", { name: "Done", exact: true });
    if (await close.isVisible().catch(() => false)) {
      await close.click();
      await expect(page.locator(".adm-filter-menu")).toBeHidden();
    }
  }

  async function openDetail(page: Page, id: string, name: string, viaRow = true) {
    if (viaRow) {
      await page.locator(`a[href*="id=${id}"]:visible`).first().click();
    } else {
      await page.goto(`/admin/messages?id=${id}`, { waitUntil: "domcontentloaded" });
    }
    const detail = page.getByRole("dialog", { name });
    await expect(detail).toBeVisible();
    await rest(detail);
    return detail;
  }

  /**
   * The kit enters a dialog with `adm-dialog-in` and `admin-fade-in`, a 0.98 to
   * 1 scale, so a box read inside that window is fractional: a 44px touch target
   * measures 43.12px and the geometry check fails for a reason no reader would
   * ever see. Wait for that dialog's own animations to finish rather than
   * sleeping, so geometry measures the resting layout. The wait is scoped to
   * the dialog under test on purpose: the stack keeps closed `<dialog>` shells
   * in the DOM, so a document-wide or positional pick lands on one that is not
   * animating and resolves instantly. A dialog with nothing running returns at
   * once.
   */
  async function rest(dialog: Locator) {
    await dialog.evaluate(async (node) => {
      // A re-mount can start a fresh scale the instant the previous one
      // finishes, so a single snapshot of the animation list is not enough:
      // keep draining until the subtree is genuinely still. Infinite animations
      // (a shimmer or a spinner) are skipped so they cannot stall the wait, and
      // the frame budget stops a stalled animation from hanging the spec.
      for (let frame = 0; frame < 120; frame += 1) {
        const running = node
          .getAnimations({ subtree: true })
          .filter(
            (animation) =>
              animation.playState === "running" &&
              animation.effect?.getComputedTiming().iterations !== Infinity,
          );
        if (running.length === 0) return;
        await Promise.all(running.map((animation) => animation.finished.catch(() => undefined)));
      }
    });
  }

  /**
   * The theme resolves in a mount effect, so an audit can otherwise run while
   * the document still shows the server-rendered light palette. Store the
   * choice, reload, and wait until the applied theme really is this one.
   */
  /**
   * Contrast is only meaningful once the dialog or popover has finished
   * entering: mid-transition the text is still blended toward the backdrop, and
   * axe then reports a colour that is not on screen.
   */
  async function settled(page: Page) {
    await page.waitForFunction(
      () =>
        [
          ...document.querySelectorAll<HTMLElement>(
            ".adm-dialog, .adm-filter-menu, .adm-sort-menu",
          ),
        ].every((node) => Number(getComputedStyle(node).opacity) === 1),
      undefined,
      { timeout: 10_000 },
    );
  }

  async function openWithTheme(page: Page, theme: "light" | "dark", path = "/admin/messages") {
    await page.emulateMedia({ colorScheme: theme });
    await page.evaluate((value) => window.localStorage.setItem("fte-ssc-theme", value), theme);
    await page.goto(path, { waitUntil: "domcontentloaded" });
    await page.waitForFunction((value) => document.documentElement.dataset.theme === value, theme, {
      timeout: 15_000,
    });
    await expect(page.locator(".admin-shell")).toBeVisible();
  }

  test("message list, search, filters and URL state", async ({ page }, testInfo) => {
    test.setTimeout(300_000);
    // Lesson 13: the interaction flow runs on the phone projects too; only the
    // table-geometry assertions need the desktop layout.
    const desktop = testInfo.project.name === "chromium";
    await login(page);
    await page.goto("/admin/messages");
    // The in-app title is the top-bar h1 that usePageTitle sets (the browser
    // tab title is the site's own title on every admin route).
    await expect(page.locator("h1")).toHaveText("Messages");
    if (desktop) {
      await expect(
        page.getByRole("heading", { level: 1, name: "Messages", exact: true }),
      ).toBeVisible();
    }

    // Title lives in the top bar only: no second page title in the body.
    await expect(page.locator("h1")).toHaveCount(1);

    // Removed elements stay removed: no stat tiles, no chip rows, no native
    // selects, no list/detail split with its empty pane.
    await expect(page.locator(".admin-kit-stat__value")).toHaveCount(0);
    await expect(page.locator(".admin-kit-filter-chip")).toHaveCount(0);
    await expect(page.locator(".msg-filters")).toHaveCount(0);
    await expect(page.locator(".msg-detail-pane")).toHaveCount(0);
    await expect(page.locator("select:visible")).toHaveCount(0);
    await expect(page.getByText("Choose a message to read it.")).toHaveCount(0);

    // Toolbar follows the contract.
    const search = page.getByRole("searchbox", { name: "Search messages" });
    await expect(search).toHaveAttribute("placeholder", "Name, topic or words");
    await expect(page.getByRole("button", { name: /^Filter/ })).toBeVisible();
    // The sort button reads "Sort: Newest" wide and "Sort, current: Newest" in
    // the compact toolbar, so match the stem and assert the current value.
    const sortButton = page.getByRole("button", { name: /^Sort/ });
    await expect(sortButton).toBeVisible();
    await expect(sortButton).toHaveAccessibleName(/Newest/);
    // No primary action: messages arrive through the public feedback form.
    // Only visible controls count: the closed filter popover is a dialog that
    // keeps a footer button in the DOM.
    await expect(page.locator(".adm-page-toolbar .adm-btn--primary:visible")).toHaveCount(0);

    // Table columns follow the contract (desktop table; phones get the row list).
    if (desktop) {
      for (const heading of ["Received", "From", "Topic", "Message", "Status"]) {
        await expect(page.getByRole("columnheader", { name: heading })).toBeVisible();
      }
      // Every row whose chip says New carries the unread dot, and no other row
      // does (the dot is decorative, so the rule is checked in geometry).
      const dotAudit = await page.evaluate(() => {
        const out: Array<{ id: string; isNew: boolean; dot: number }> = [];
        for (const row of document.querySelectorAll("tbody tr")) {
          const id = /id=([^&]+)/.exec(
            row.querySelector("a[href*='id=']")?.getAttribute("href") ?? "",
          )?.[1];
          if (!id) continue;
          const dot = row.querySelector(".msg-new-dot");
          out.push({
            id,
            isNew: row.textContent?.includes("New") ?? false,
            dot: dot ? Number(getComputedStyle(dot).width.replace("px", "")) || 1 : 0,
          });
        }
        return out;
      });
      expect(dotAudit.length).toBeGreaterThan(0);
      for (const row of dotAudit) {
        expect(row.dot, `row ${row.id} dot`).toBe(row.isNew ? 6 : 0);
      }
    }
    // Phone rows: "From · Topic" as primary, the message excerpt as the meta
    // line, and the status chip plus the time as the trailing block.
    if (!desktop) {
      // Phones show ten rows a page, so a fixture row can sit on page two once
      // the sandbox has collected other traffic. The anatomy is what matters
      // here, so the first visible row carries the assertion.
      const phoneRow = page.locator(".adm-scroll-list__button:visible").first();
      await expect(phoneRow.locator(".adm-scroll-list__primary")).toHaveText(/\S.+ · \S/);
      await expect(phoneRow.locator(".adm-scroll-list__meta")).not.toBeEmpty();
      // The chip carries whatever status the row really has, so this checks the
      // anatomy instead of a value another run may have changed.
      await expect(phoneRow.locator(".adm-scroll-list__trailing .adm-status-chip")).toHaveText(
        /^(New|In review|Resolved)$/,
      );
      await expect(phoneRow.locator(".msg-trailing__time")).toHaveText(
        /^\d{1,2} [A-Za-z]{3} \d{4}, \d{1,2}:\d{2} (AM|PM)$/,
      );
      await expect(page.getByRole("columnheader", { name: "Received" })).toHaveCount(0);
    }

    // Sort flips the URL and the order.
    await openSort(page);
    await page.getByRole("menuitemradio", { name: "Oldest" }).click();
    await expect(page).toHaveURL(/sort=oldest/);
    await expect(sortButton).toHaveAccessibleName(/Oldest/);
    await openSort(page);
    await page.getByRole("menuitemradio", { name: "Newest" }).click();
    await expect(page).not.toHaveURL(/sort=/);
    await expect(sortButton).toHaveAccessibleName(/Newest/);

    // Filter groups: STATUS radio, TOPIC multi-select checkboxes.
    const panel = await openFilter(page);
    await expect(panel.getByRole("group", { name: "Topic" })).toBeVisible();
    await panel.locator("label", { hasText: "Funds" }).click();
    await expect(page).toHaveURL(/topic=Funds/);
    await panel.locator("label", { hasText: "Projects" }).click();
    await expect(page).toHaveURL(/topic=.*Projects/);
    const topicValue = new URL(page.url()).searchParams.get("topic") ?? "";
    expect(topicValue.split(",").sort()).toEqual(["Funds", "Projects"]);
    // Multi-select is a union: the Funds and Projects rows stay, Records leaves.
    await expect(page.locator('a[href*="id=FB-001"]:visible')).toHaveCount(1);
    await expect(page.locator('a[href*="id=FB-002"]:visible')).toHaveCount(1);
    await expect(page.locator('a[href*="id=FB-003"]:visible')).toHaveCount(0);
    // Narrowing by status keeps the selected topics visible with contextual
    // counts. The survivor is whichever row the list itself marks In review,
    // so the rule is checked without depending on another run's leftovers.
    const expectedInReview = await page.evaluate(() => {
      const wanted = new Set(["FB-001", "FB-002"]);
      const found: string[] = [];
      for (const row of document.querySelectorAll("tbody tr, .adm-scroll-list__button")) {
        const id = row.matches("a")
          ? (row.getAttribute("href") ?? "")
          : (row.querySelector("a[href*='id=']")?.getAttribute("href") ?? "");
        const match = /id=([^&]+)/.exec(id)?.[1];
        if (match && wanted.has(match) && row.textContent?.includes("In review")) {
          found.push(match);
        }
      }
      return found.sort();
    });
    await panel.locator("label", { hasText: "In review" }).click();
    await expect(page).toHaveURL(/status=In/);
    for (const id of ["FB-001", "FB-002"]) {
      const wanted = expectedInReview.includes(id) ? 1 : 0;
      await expect(page.locator(`a[href*="id=${id}"]:visible`)).toHaveCount(wanted);
    }
    // Active filter tokens with removal.
    await expect(page.getByRole("button", { name: /Remove filter Status/ })).toBeVisible();
    await panel.getByRole("button", { name: "Reset", exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/messages$/);
    await page.goto("/admin/messages?campaign=MSG&id=" + "x".repeat(129));
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page).toHaveURL(/\/admin\/messages\?campaign=MSG$/);
    // On a phone the filter popover is a full-screen sheet, so it must be
    // dismissed before the search box can be typed into.
    await closeFilterSheet(page);

    // Search narrows the list, survives reload, and clears cleanly.
    await search.fill("download button");
    await expect(page).toHaveURL(/q=download/);
    await expect(page.locator('a[href*="id=FB-001"]:visible')).toHaveCount(1);
    await expect(page.locator('a[href*="id=FB-002"]:visible')).toHaveCount(0);
    await page.reload();
    await expect(
      page.getByRole("heading", { level: 1, name: "Messages", exact: true }),
    ).toBeVisible({
      timeout: 10_000,
    });
    await expect(page.getByRole("searchbox", { name: "Search messages" })).toHaveValue(
      "download button",
    );
    await page.goto("/admin/messages?campaign=MSG&q=__no_match__");
    await expect(page.getByText("No messages match these filters")).toBeVisible();
    const clearNoMatches = page.getByRole("button", { name: "Clear search and filters" });
    await page.getByRole("button", { name: /Remove filter Search:/ }).focus();
    await page.keyboard.press("Tab");
    await expect(clearNoMatches).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/admin\/messages\?campaign=MSG$/);
    // The whole list is back. The rows themselves are not asserted here: probe
    // rows from this lane's own runs sort first, so a phone's first page can be
    // all probes and the fixture rows sit on page two.
    const cleared = page.locator('a[href*="id="]:visible');
    await expect(cleared.first()).toBeVisible();
    expect(await cleared.count()).toBeGreaterThan(0);
    await expect(search).toHaveValue("");
    await expect(search).toBeFocused();

    // Detail dialog: topic title, history entry point, divided sections. The
    // list is narrowed to this one row first, because a phone's first page can
    // be all of this lane's own probe rows.
    await page.goto("/admin/messages?q=correspondent", { waitUntil: "domcontentloaded" });
    await expect(page.locator('a[href*="id=FB-002"]:visible')).toHaveCount(1);
    const detail = await openDetail(page, "FB-002", "Projects");
    await expect(detail.getByRole("button", { name: "History" })).toBeVisible();
    await expect(detail.getByText("When will the next project update be published?")).toBeVisible();
    // Back and Forward move with the dialog.
    await page.goBack();
    await expect(detail).toBeHidden();
    await page.goForward();
    await expect(page.getByRole("dialog", { name: "Projects" })).toBeVisible();
    // A filter change replaces the URL, so Back returns to the unfiltered list
    // with the dialog closed, and Forward reopens it. The narrowing above has
    // served its purpose, so the list goes back to plain.
    await detail
      .locator(".adm-dialog__head")
      .getByRole("button", { name: "Close", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.goto("/admin/messages", { waitUntil: "domcontentloaded" });
    await closeFilterSheet(page);
    const filterButton = page.getByRole("button", { name: /^Filter/ });
    const filterPanel = await openMenu(
      page,
      filterButton,
      ".adm-filter-menu",
      page.locator(".adm-filter-menu").getByRole("group", { name: "Status" }),
    );
    await filterPanel.locator("label", { hasText: "New" }).click();
    await expect(page).toHaveURL(/status=New/);
    await closeFilterSheet(page);
    await page.goBack();
    // Back undoes the filter change. The exact path depends on the narrowing
    // step above, so the invariant is "no status filter, no dialog".
    await expect(page).not.toHaveURL(/status=New/);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.goForward();
    await expect(page).toHaveURL(/status=New/);
    // The New filter must leave New rows and nothing else, whichever rows
    // another run happened to move. On a phone the row is the link; on a
    // desktop the chip sits in the row's own status cell.
    const newFilterChips = page
      .locator("tbody tr:visible .adm-status-chip")
      .or(page.locator(".adm-scroll-list__button:visible .adm-status-chip"));
    await expect(newFilterChips.first()).toBeVisible();
    const newFilterLabels = await newFilterChips.allInnerTexts();
    expect(newFilterLabels.length).toBeGreaterThan(0);
    for (const label of newFilterLabels) expect(label).toBe("New");
    // A stale ?id= that no longer matches anything must not open an empty dialog.
    await page.goto("/admin/messages?id=FB-DOES-NOT-EXIST");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page).toHaveURL(/\/admin\/messages$/);
  });

  test("detail dialog: status, notes, lock and history", async ({ page }) => {
    // Long by design: twelve audited status writes plus paged history on one
    // shared dev server.
    test.setTimeout(600_000);
    await login(page);
    // Lesson 13: the status, note and history work runs against a row this test
    // owns, created through the public feedback form. Shared fixture rows can be
    // written by another agent at any moment, which would make the history
    // assertions prove nothing. The sandbox store has no delete for messages,
    // so the row is named for this lane and stays; FB-002 is left untouched.
    const probe = await createProbeMessage(page);
    // The public form rate-limits per client, so a 429 must fail loudly here
    // rather than surfacing as a missing row three steps later.
    expect(probe.status, "the probe row was rejected by the public feedback endpoint").toBe(201);
    // The stamp makes this run's row unique, so an older probe row from another
    // run can never be picked up with its own history. The match is on the row,
    // because on a wide screen the link wraps only the Received cell.
    await page.goto("/admin/messages?q=zz-MSG", { waitUntil: "domcontentloaded" });
    const probeRow = page
      .locator("tbody tr:visible, .adm-scroll-list__button:visible", { hasText: probe.text })
      .first();
    await expect(probeRow).toBeVisible();
    // On a phone the row is itself the link; on a desktop the link is inside
    // the row, so the href is read from whichever of the two carries it.
    const probeHref = await probeRow.evaluate((node) => {
      const link = node.matches('a[href*="id="]') ? node : node.querySelector('a[href*="id="]');
      return link?.getAttribute("href") ?? "";
    });
    const probeId = new URL(`http://x${probeHref}`).searchParams.get("id") ?? "";
    expect(probeId).not.toBe("");
    // The probe search must not stay in the URL: the shared-fixture steps below
    // need the whole list.
    await page.goto("/admin/messages", { waitUntil: "domcontentloaded" });
    const target = await openDetail(page, probeId, "History probe", false);
    await expect(target.getByRole("button", { name: "History" })).toBeVisible();
    // openDetail already waited for the enter animation. Wait again here: the
    // dialog re-mounts when the status value lands, which restarts the kit's
    // scale, and this is the first box read of the run. The read itself polls so
    // that a scale restarting between the wait and the read cannot flake it.
    await rest(target);
    await expect
      .poll(() =>
        target
          .locator(".adm-dialog__head h2")
          .evaluate((node) => getComputedStyle(node).outlineStyle),
      )
      .toBe("none");
    await expect
      .poll(
        async () => {
          const boxes = await target.getByRole("radio").evaluateAll((nodes) =>
            nodes.map((node) => {
              const rect = node.getBoundingClientRect();
              return { width: rect.width, height: rect.height };
            }),
          );
          return boxes.length === 3 && boxes.every((b) => b.width >= 44 && b.height >= 44);
        },
        { message: "the three status targets are never at least 44px square" },
      )
      .toBe(true);
    const statusTargets = await target.getByRole("radio").evaluateAll((nodes) =>
      nodes.map((node) => ({
        width: node.getBoundingClientRect().width,
        height: node.getBoundingClientRect().height,
      })),
    );
    expect(statusTargets).toHaveLength(3);
    for (const box of statusTargets) {
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    await expect(
      target.locator(".adm-dialog__head").getByRole("button", { name: "History" }),
    ).toHaveCount(1);
    const headerBox = await target.locator(".adm-dialog__head").boundingBox();
    const historyBox = await target.getByRole("button", { name: "History" }).boundingBox();
    expect(headerBox).not.toBeNull();
    expect(historyBox).not.toBeNull();
    expect(historyBox!.y).toBeGreaterThanOrEqual(headerBox!.y);
    expect(historyBox!.y + historyBox!.height).toBeLessThanOrEqual(
      headerBox!.y + headerBox!.height,
    );

    await target.getByLabel("Add an internal note").fill("zz-MSG unsaved draft");
    await target
      .locator(".adm-dialog__head")
      .getByRole("button", { name: "Close", exact: true })
      .click();
    const discard = page.getByRole("dialog", { name: "Discard changes?", exact: true });
    await expect(discard).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(1);
    await discard.getByRole("button", { name: "Keep editing", exact: true }).click();
    await expect(target.getByLabel("Add an internal note")).toHaveValue("zz-MSG unsaved draft");
    await target.getByLabel("Add an internal note").fill("");

    // Keyboard selection stages the status until Save.
    const checked = target.locator('.msg-status-seg input[name="status"]:checked');
    await expect(checked).toHaveValue("New");
    await checked.focus();
    let statusPosts = 0;
    const countStatus = (request: { method(): string; url(): string }) => {
      if (request.method() === "POST" && new URL(request.url()).pathname === "/admin/messages")
        statusPosts++;
    };
    page.on("request", countStatus);
    await page.keyboard.press("ArrowDown");
    await expect(target.getByRole("radio", { name: "In review", exact: true })).toBeChecked();
    expect(statusPosts).toBe(0);
    await saveAndReopen(page, target);
    expect(statusPosts).toBe(1);
    page.off("request", countStatus);
    await expect(target.getByRole("radio", { name: "In review", exact: true })).toBeChecked();
    await setStatus(page, target, "New");

    // Internal notes: plain text, oldest first, no author and no time.
    const stamp = `zz-MSG note ${Date.now()}`;
    await target.getByLabel("Add an internal note").fill(stamp);
    await saveAndReopen(page, target);
    await expect(target.getByText(stamp)).toBeVisible();
    const noteItems = target.locator(".msg-notes > li");
    await expect(noteItems.last()).toContainText(stamp);
    await expect(noteItems.first().locator("time")).toHaveCount(0);
    // A note bumps the row version without touching the status: the very next
    // save in this same session must send the bumped stamp and succeed, not
    // fail with a spurious conflict on the officer's own write.
    await paceWrite();
    await setStatus(page, target, "In review");
    await paceWrite();
    await setStatus(page, target, "New");

    // Reply by email stays hidden while email replies are off.
    await expect(target.getByRole("button", { name: "Reply by email" })).toHaveCount(0);
    // The probe row is the only history this test may assert on, so the loop
    // below runs on it and not on a shared fixture row.
    await target
      .locator(".adm-dialog__head")
      .getByRole("button", { name: "Close", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // Escape closes the dialog and leaves no ?id= behind.
    await page.goto(`/admin/messages?id=${probeId}`, { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("dialog", { name: "History probe" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "History probe" })).toBeHidden();
    await expect(page).not.toHaveURL(/id=/);

    // A double click cannot double-submit: the busy guard holds one write.
    // Counted by polling, so a late duplicate is caught instead of raced.
    const doubleTarget = await openDetail(page, probeId, "History probe", false);
    let posts = 0;
    const counter = (response: { request(): { method(): string; url(): string } }) => {
      if (
        response.request().method() === "POST" &&
        new URL(response.request().url()).pathname === "/admin/messages"
      ) {
        posts += 1;
      }
    };
    page.on("response", counter);
    // "In review" is a real change from the probe row's "New", so the dblclick
    // really asks for two writes.
    await paceWrite();
    await doubleTarget.getByRole("radio", { name: "In review", exact: true }).click();
    const doubleHref = page.url();
    await doubleTarget.getByRole("button", { name: "Save", exact: true }).evaluate((button) => {
      (button as HTMLButtonElement).click();
      (button as HTMLButtonElement).click();
    });
    await expect.poll(() => posts, { timeout: 8_000, intervals: [250, 500, 1000, 2000] }).toBe(1);
    page.off("response", counter);
    await expect(doubleTarget).toBeHidden();
    await page.goto(doubleHref);
    await expect(doubleTarget).toBeVisible();
    await expect(doubleTarget.getByRole("radio", { name: "In review", exact: true })).toBeChecked();
    await paceWrite();
    await setStatus(page, doubleTarget, "New");
    await doubleTarget
      .locator(".adm-dialog__head")
      .getByRole("button", { name: "Close", exact: true })
      .click();
    // A dialog left open would swallow the next row click.
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // A ?id= that the store does not own must not leave a dialog open.
    await page.goto("/admin/messages?id=FB-999");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    // The list itself is back, without naming a fixture row: probe rows from
    // earlier runs sort first, so a phone's first page can be all probes.
    await expect(page.locator('a[href*="id="]:visible').first()).toBeVisible();

    // History pages: ten per page, on the probe row. The flips are planned
    // first, then trimmed at the front until the plan starts with a real
    // change, so the run ends on "In review" after twelve status events and the
    // first page holds ten of them.
    const historyTarget = await openDetail(page, probeId, "History probe", false);
    const alreadyOn = await historyTarget
      .locator('.msg-status-seg input[name="status"]:checked')
      .evaluate((node) => (node as HTMLInputElement).value);
    const flips = Array.from({ length: 12 }, (_, index) => (index % 2 === 0 ? "New" : "In review"));
    while (flips[0] === alreadyOn) flips.push(flips.shift() ?? "New");
    // Every flip goes through setStatus, so a status the row already carries is
    // skipped instead of clicked (a no-op click would send no write at all).
    for (const status of flips) await setStatus(page, historyTarget, status);
    await historyTarget.getByRole("button", { name: "History" }).click();
    const history = page.getByRole("dialog", { name: "History" });
    await expect(history).toBeVisible();
    const events = history.locator(".adm-history-list__event");
    await expect(events).toHaveCount(10);
    await expect(events.first()).toContainText(/by .*·/);
    const firstPage = await events.allInnerTexts();
    // Older events pages for real: every press adds the next ten, newest
    // first, until the whole ledger is shown.
    const older = history.getByRole("button", { name: "Older events" });
    // Twelve flips plus the row's own creation put more than ten events on the
    // probe row, so the control must be there. Asserted instead of sampled in a
    // loop condition: the button arrives with the page that has something left,
    // and a `count()` taken one tick early reads 0 and skips the paging proof.
    await expect(older).toBeVisible({ timeout: 20_000 });
    let presses = 0;
    let previousTotal = 10;
    while ((await older.count()) > 0) {
      expect(presses).toBeLessThan(20);
      const shown = await events.count();
      await rest(history);
      await expect
        .poll(
          async () => {
            if (!(await history.isVisible()) || !(await older.isEnabled())) return false;
            const box = await older.boundingBox();
            return box !== null && box.width > 0 && box.height > 0;
          },
          { message: "History and Older events must be actionable before paging" },
        )
        .toBe(true);
      await older.click();
      await expect.poll(() => events.count()).toBeGreaterThan(shown);
      const total = await events.count();
      // Each press appends a fresh page: never a repeat, never a skip.
      expect(total - previousTotal).toBeGreaterThan(0);
      expect(total - previousTotal).toBeLessThanOrEqual(10);
      previousTotal = total;
      presses += 1;
    }
    expect(presses).toBeGreaterThanOrEqual(1);
    await expect(older).toHaveCount(0);
    const everyEvent = await events.allInnerTexts();
    // The first page is still the head of the list: paging appends, never
    // re-fetches or reorders what is already shown.
    expect(everyEvent.slice(0, 10)).toEqual(firstPage);
    expect(everyEvent.length).toBe(previousTotal);
    await history.getByRole("button", { name: "Back", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "History probe" })).toBeVisible();
    // Twelve real flips end on the status the row started with. Assert the
    // actual last requested status, rather than assuming a fixture value.
    await expect(
      historyTarget.getByRole("radio", { name: flips.at(-1), exact: true }),
    ).toBeChecked();
    await historyTarget
      .locator(".adm-dialog__head")
      .getByRole("button", { name: "Close", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page).not.toHaveURL(/id=/);

    // A locked resolved message keeps its control visible but disabled, so the
    // value stays discoverable, and never becomes the only thing on screen. The
    // probe row is moved to Resolved through the UI, because a shared fixture row
    // can be resolved by another agent at any moment and then this would prove
    // nothing.
    //
    // The settled lock depends on the corrections setting, which is shared with
    // the other lanes on this sandbox and can flip mid-step: branching on a
    // point-in-time read raced exactly that. The step pins the setting instead —
    // OFF proves the policy lock, ON with the row's version proves the
    // correction reason flow — and restores the previous value in finally.
    const correctionsControl = '[data-testid="infra-corrections-test-control"]';
    // One dev server serves every lane, so a settings navigation can land
    // mid-recompile and take a while; budgets are generous but every wait
    // still ends on the real route, the real form, and its real attribute.
    async function correctionsControlReady(): Promise<Locator> {
      if (!/\/admin\/settings/.test(page.url())) {
        await page.goto("/admin/settings", { waitUntil: "domcontentloaded" });
      }
      // A swallowed navigation would surface later as a missing control, so
      // assert the settings route landed before touching its test form.
      await expect(page).toHaveURL(/\/admin\/settings/, { timeout: 60_000 });
      const control = page.locator(correctionsControl);
      await control.waitFor({ state: "attached", timeout: 60_000 });
      return control;
    }
    async function readCorrectionsFlag(): Promise<"true" | "false"> {
      const control = await correctionsControlReady();
      const value = await control.getAttribute("data-allow-corrections");
      if (value !== "true" && value !== "false") {
        throw new Error(
          "The authenticated settings page did not expose the corrections test control.",
        );
      }
      return value;
    }
    async function setCorrectionsFlag(next: "true" | "false"): Promise<void> {
      const before = await readCorrectionsFlag();
      if (before === next) return;
      const control = page.locator(correctionsControl);
      await control.waitFor({ state: "attached", timeout: 60_000 });
      const [response] = await Promise.all([
        page.waitForResponse(
          (candidate) =>
            candidate.request().method() === "POST" &&
            new URL(candidate.url()).pathname === "/admin/settings",
          { timeout: 60_000 },
        ),
        control.evaluate((form, nextValue) => {
          const field = form.querySelector('input[name="allowCorrections"]');
          if (!(form instanceof HTMLFormElement) || !(field instanceof HTMLInputElement)) {
            throw new Error("The corrections test form is incomplete.");
          }
          field.value = nextValue;
          form.requestSubmit();
        }, next),
      ]);
      if (!response.ok()) throw new Error("The corrections settings action failed.");
      await page.waitForFunction(
        ({ selector, expected }) =>
          document.querySelector(selector)?.getAttribute("data-allow-corrections") === expected,
        { selector: correctionsControl, expected: next },
        { timeout: 60_000 },
      );
    }
    const previousCorrections = await readCorrectionsFlag();
    try {
      await setCorrectionsFlag("false");
      const locked = await openDetail(page, probeId, "History probe", false);
      await setStatus(page, locked, "Resolved");
      await expect(
        locked.getByText("Enable corrections in Settings to reopen this message."),
      ).toBeVisible({ timeout: 20_000 });
      await expect(locked.getByRole("radio", { name: "Resolved", exact: true })).toBeDisabled();
      await expect(locked.getByRole("radio", { name: "New", exact: true })).toBeDisabled();
      await expect(locked.getByRole("radio")).toHaveCount(3);
      // The save that locks the control moves focus to the section itself:
      // a disabled radio never takes focus, and <body> would trap Tab
      // behind the open dialog.
      await expect
        .poll(() => page.evaluate(() => document.activeElement?.tagName ?? ""))
        .not.toBe("BODY");
      await locked
        .locator(".adm-dialog__head")
        .getByRole("button", { name: "Close", exact: true })
        .click();

      await setCorrectionsFlag("true");
      const correctable = await openDetail(page, probeId, "History probe", false);
      await expect(correctable.getByRole("radio", { name: "New" })).toBeEnabled();
      await paceWrite();
      await correctable.getByRole("radio", { name: "New", exact: true }).click();
      await expect(correctable.getByLabel("Reason for reopening")).toBeVisible();
      await correctable.getByLabel("Reason for reopening").fill("Reopening for a follow-up check");
      await saveAndReopen(page, correctable);
      await expect(correctable.getByRole("radio", { name: "New", exact: true })).toBeChecked();
      await correctable
        .locator(".adm-dialog__head")
        .getByRole("button", { name: "Close", exact: true })
        .click();
    } finally {
      await setCorrectionsFlag(previousCorrections);
      await page.goto("/admin/messages", { waitUntil: "domcontentloaded" });
    }
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("manual messages tour walks every step to Close", async ({ page }) => {
    await login(page);
    await page.goto("/admin/messages");
    await expect(page.locator(".adm-tour__pop")).toHaveCount(0);
    const account = page.getByRole("button", { name: /^Account menu/ });
    await openMenu(
      page,
      account,
      ".admin-menu",
      page.getByRole("menuitem", { name: "Take a tour", exact: true }),
    );
    await page.getByRole("menuitem", { name: "Take a tour", exact: true }).click();
    const tour = page.locator(".adm-tour__pop");
    for (let step = 1; step <= 5; step += 1) {
      await expect(tour.getByText(`Step ${step} of 5`, { exact: true })).toBeVisible();
      await tour.getByRole("button", { name: step === 5 ? "Close" : "Next", exact: true }).click();
    }
    await expect(tour).toHaveCount(0);
    await expect(account).toBeFocused();
    await page.reload();
    await expect(tour).toHaveCount(0);
  });

  test("messages geometry, viewports and contrast", async ({ page }, testInfo) => {
    test.setTimeout(360_000);
    const desktop = testInfo.project.name === "chromium";
    // Audit with animation off: a half-faded dialog has no real colours.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await login(page);
    for (const theme of ["light", "dark"] as const) {
      await openWithTheme(page, theme);
      await expect(
        page.getByRole("heading", { level: 1, name: "Messages", exact: true }),
      ).toBeVisible();

      await page.setViewportSize({ width: 1440, height: 900 });
      if (desktop) {
        const search = page.getByRole("searchbox", { name: "Search messages" });
        const filterButton = page.getByRole("button", { name: /^Filter/ });
        const sort = page.getByRole("button", { name: /^Sort/ });
        await expectEqualHeights([search, filterButton, sort]);
        await expectSameTop([search, filterButton, sort]);
        await expectSameLeft([
          page.locator("[data-tour='messages-toolbar']"),
          page.locator(".adm-surface--list"),
        ]);
        await expectOnGrid(page.locator("[data-tour='messages-toolbar']"), 4);
        await expectOnGrid(page.locator(".adm-surface--list"), 4);
      }

      for (const width of [320, 390, 768, 1024, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        );
        expect(overflow, `horizontal overflow at ${width}px (${theme})`).toBeLessThanOrEqual(1);
        // The five briefed columns need 820px before the message reads, so the
        // table appears only above that; every narrower band gets the row
        // layout, which shows the message in full instead of clipping a column
        // or starving the excerpt.
        const rows = page.locator(".adm-scroll-list__button:visible");
        if (width >= 1024) {
          await expect(page.locator("tbody tr:visible").first()).toBeVisible();
          await expect(rows).toHaveCount(0);
        } else {
          await expect(rows.first()).toBeVisible();
          // The table stays in the DOM for the desktop layout, so it must be
          // hidden rather than absent.
          await expect(page.locator("tbody")).toBeHidden();
          // The clipped Status column this replaced: assert it is on screen.
          const chip = rows.first().locator(".adm-status-chip").first();
          await expect(chip).toBeVisible();
          const box = await chip.boundingBox();
          expect(
            box!.x + box!.width,
            `status chip inside the viewport at ${width}px`,
          ).toBeLessThanOrEqual(width);
        }
      }
      await page.setViewportSize({ width: 1440, height: 900 });

      const { AxeBuilder } = (await import(
        "@axe-core/playwright"
      )) as typeof import("@axe-core/playwright");
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: 900 });
        const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
        const blocking = results.violations.filter(
          (violation) => violation.impact === "serious" || violation.impact === "critical",
        );
        expect(
          blocking.map((violation) => `${violation.id}: ${violation.nodes.length}`),
          `axe blocking at ${width}px (${theme})`,
        ).toEqual([]);
      }

      // The detail dialog and the filter popover get their own audit: a modal
      // is where focus, names and contrast usually break. Motion is off for the
      // audit, because a half-faded dialog is measured as low contrast.
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto("/admin/messages?id=FB-001", { waitUntil: "domcontentloaded" });
      const detailDialog = page.getByRole("dialog", { name: "Funds" });
      await expect(detailDialog).toBeVisible();
      await settled(page);
      await settled(page);
      const dialogAudit = await new AxeBuilder({ page })
        .include(".adm-dialog")
        .withTags(["wcag2a", "wcag2aa"])
        .analyze();
      expect(
        dialogAudit.violations
          .filter((violation) => violation.impact === "serious" || violation.impact === "critical")
          .map((violation) => `${violation.id}: ${violation.nodes.length}`),
        `axe blocking in the detail dialog (${theme}): ${JSON.stringify(
          dialogAudit.violations
            .filter(
              (violation) => violation.impact === "serious" || violation.impact === "critical",
            )
            .flatMap((violation) =>
              violation.nodes.map(
                (node) =>
                  `${violation.id} ${node.target.join(" ")} :: ${node.any[0]?.message ?? ""}`,
              ),
            ),
        )}`,
      ).toEqual([]);
      await detailDialog
        .locator(".adm-dialog__head")
        .getByRole("button", { name: "Close", exact: true })
        .click();
      await expect(detailDialog).toBeHidden();

      await page.getByRole("button", { name: /^Filter/ }).click();
      await settled(page);
      const menuAudit = await new AxeBuilder({ page })
        .include(".adm-filter-menu")
        .withTags(["wcag2a", "wcag2aa"])
        .analyze();
      expect(
        menuAudit.violations
          .filter((violation) => violation.impact === "serious" || violation.impact === "critical")
          .map((violation) => `${violation.id}: ${violation.nodes.length}`),
        `axe blocking in the filter popover (${theme})`,
      ).toEqual([]);
      if (menuAudit.violations.length > 0) {
        console.log(
          "POPOVER AXE",
          theme,
          JSON.stringify(
            menuAudit.violations.flatMap((violation) =>
              violation.nodes.map((node) =>
                `${violation.id} | ${node.html.replace(/\s+/g, " ").slice(0, 160)} | ${
                  node.any?.[0]?.message ?? node.failureSummary ?? ""
                }`.replace(/\n/g, " "),
              ),
            ),
            null,
            1,
          ),
        );
      }
      expect(
        menuAudit.violations.flatMap((violation) =>
          violation.nodes
            .slice(0, 3)
            .map((node) =>
              `${violation.id} ${node.html.replace(/\s+/g, " ").slice(0, 120)} :: ${
                node.any?.[0]?.message ?? node.failureSummary ?? ""
              }`.replace(/\n/g, " "),
            ),
        ),
        `axe detail in the filter popover (${theme})`,
      ).toEqual([]);
      await closeFilterSheet(page);

      // The self-explanatory sort menu has no help header. Audit its whole
      // popover so violations outside the inner menu cannot hide.
      await openSort(page);
      await settled(page);
      const sortMenu = page.locator(".adm-sort-menu");
      await expect(sortMenu.locator(".adm-sort-menu__head")).toHaveCount(0);
      await expect(page.locator(".adm-sort-menu__head")).toHaveCount(0);
      const sortAudit = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa"])
        .include(".adm-popover__panel")
        .analyze();
      const sortBlocking = sortAudit.violations.filter(
        (violation) => violation.impact === "serious" || violation.impact === "critical",
      );
      expect(
        sortBlocking,
        `axe blocking in the sort popover (${theme}): ${JSON.stringify(sortAudit.violations)}`,
      ).toEqual([]);
      // The kit owns the menu keyboard contract; pin it through this page so
      // the fixed End key cannot regress unnoticed.
      const sortOptions = sortMenu.getByRole("menuitemradio");
      await sortOptions.first().focus();
      await expect(sortOptions.first()).toBeFocused();
      await page.keyboard.press("End");
      await expect(sortOptions.last()).toBeFocused();
      await page.keyboard.press("Home");
      await expect(sortOptions.first()).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(page.locator(".adm-sort-menu")).toBeHidden();
      await page.setViewportSize({ width: 1440, height: 900 });
    }

    // Phone rows read "From · Topic" with the chip and time trailing.
    await page.emulateMedia({ colorScheme: "light" });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/admin/messages");
    await page.goto("/admin/messages?q=download%20button");
    await expect(page.getByText("Anonymous · Funds").first()).toBeVisible();
    const phoneRow = page.locator(".adm-scroll-list__button:visible").first();
    const trailingTime = phoneRow.locator(".msg-trailing__time");
    const rowBox = await phoneRow.boundingBox();
    const timeBox = await trailingTime.boundingBox();
    expect(rowBox).not.toBeNull();
    expect(timeBox).not.toBeNull();
    expect(
      Math.abs(rowBox!.x + rowBox!.width - 16 - timeBox!.x - timeBox!.width),
    ).toBeLessThanOrEqual(2);

    await page.goto("/admin/messages?q=__MSG_empty_alignment__");
    const emptyState = page.locator(".admin-kit-empty-state");
    await expect(emptyState).toBeVisible();
    const emptyStyle = await emptyState.evaluate((node) => ({
      align: getComputedStyle(node).textAlign,
      padding: getComputedStyle(node).paddingTop,
    }));
    expect(emptyStyle).toEqual({ align: "center", padding: "40px" });
    await page.goto("/admin/messages?q=download%20button");

    // Every interaction path works on small screens too.
    const small = await openDetail(page, "FB-001", "Funds");
    await expect(small.getByRole("button", { name: "History" })).toBeVisible();
    // The dialog body owns the scroll, so the last action is reachable rather
    // than sitting under the sticky footer once the content is scrolled.
    await small.getByRole("button", { name: "Add note", exact: true }).scrollIntoViewIfNeeded();
    const smallGeometry = await small.evaluate((node) => {
      const body = node.querySelector(".adm-dialog__body");
      const foot = node.querySelector(".adm-dialog__foot");
      const note = [...node.querySelectorAll("button")].find(
        (button) => button.textContent?.trim() === "Add note",
      );
      return {
        scrollable: body ? body.scrollHeight > body.clientHeight : false,
        bodyOverflowY: body ? getComputedStyle(body).overflowY : "",
        noteBottom: note?.getBoundingClientRect().bottom ?? null,
        footTop: foot?.getBoundingClientRect().top ?? null,
      };
    });
    expect(["auto", "scroll"]).toContain(smallGeometry.bodyOverflowY);
    if (smallGeometry.scrollable) {
      expect(smallGeometry.noteBottom).toBeLessThanOrEqual(smallGeometry.footTop ?? 0);
    }
    await small
      .locator(".adm-dialog__head")
      .getByRole("button", { name: "Close", exact: true })
      .click();
    await expect(small).toBeHidden();
  });
});
