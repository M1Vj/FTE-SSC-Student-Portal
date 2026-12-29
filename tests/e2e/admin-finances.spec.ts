import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { prepareAdmin } from "./helpers/admin";
import { withCorrections } from "./helpers/corrections.mjs";
import {
  expectEqualHeights,
  expectOnGrid,
  expectSameLeft,
  expectSameTop,
} from "./helpers/geometry";

test.describe.serial("admin finances", () => {
  // The one sandbox serializes writes across every lane, and the store
  // answers a burst with a refusal, so a case that performs several
  // guarded writes can spend most of the 30s default waiting. The
  // heavier cases set their own budget above; every assertion still
  // waits on a response or a locator with its own bound, so a real stall
  // fails rather than being absorbed.
  test.describe.configure({ timeout: 90_000 });
  // Shared sandbox: 5 logins per rolling 60s across all lanes. A warm
  // storageState (minted by tmp/admin-loop/fin-auth-state.mjs, 1 login)
  // lets adminLogin() land on /admin with zero POSTs. Without the env var
  // every test logs in fresh (slow, throttles).
  if (process.env.FIN_AUTH_STATE) test.use({ storageState: process.env.FIN_AUTH_STATE });
  const ownedReceipts = new Set<string>();
  let nextWriteAt = 0;
  test.beforeEach(async ({ context }) => {
    ownedReceipts.clear();
    await context.route(
      (url) => url.pathname === "/admin/finances",
      async (route) => {
        const request = route.request();
        if (
          request.method() === "POST" &&
          (await request.headerValue("content-type"))?.startsWith("multipart/form-data")
        ) {
          // Keep fixture writes, including cleanup and other tabs, below the real 30/min guard.
          const scheduled = Math.max(Date.now(), nextWriteAt);
          nextWriteAt = scheduled + 2200;
          await new Promise((resolve) => setTimeout(resolve, scheduled - Date.now()));
        }
        await route.fallback();
      },
    );
  });
  // Best-effort cleanup: void the receipts this test created so a long-lived
  // sandbox stays readable. It must never decide a test's verdict. The store's
  // write limit is shared across lanes, so a refused cleanup write is expected
  // under load, and the orchestrator's scheduled sandbox restart is what
  // actually clears the remaining zz-FIN rows (inbox 12:29). Every failure here
  // is therefore recorded and swallowed rather than failing the suite.
  test.afterEach(async ({ page }) => {
    test.setTimeout(120_000);
    if (ownedReceipts.size === 0) return;
    const cleanup = await page.context().newPage();
    try {
      for (const receipt of ownedReceipts) {
        await cleanup
          .goto(`/admin/finances?receipt=${encodeURIComponent(receipt)}`)
          .catch(() => undefined);
        const detail = cleanup.getByRole("dialog", { name: `Expense ${receipt}`, exact: true });
        if ((await detail.count().catch(() => 0)) === 0) continue;
        const voidButton = detail.getByRole("button", { name: "Void…", exact: true });
        if ((await voidButton.count().catch(() => 0)) === 0) continue;
        await voidExpenseByReceipt(
          cleanup,
          receipt,
          "FIN test fixture cleanup after verification",
        ).catch((error: unknown) => {
          console.log(
            "FIN_CLEANUP_DEFERRED",
            JSON.stringify({ receipt, reason: String(error).slice(0, 120) }),
          );
        });
      }
    } finally {
      await cleanup.close().catch(() => undefined);
    }
  });

  async function login(page: Page, tours = false) {
    await prepareAdmin(page);
    // Warm storageState (FIN_AUTH_STATE): cookies already hold a session,
    // so landing on /admin needs zero login POSTs. Cold contexts fall
    // through to the form login below (1 POST, paced by the helper).
    await page.goto("/admin/finances");
    if (new URL(page.url()).pathname.startsWith("/admin")) {
      await expect(page.locator(".admin-shell")).toBeVisible();
      if (!tours) return;
    }
    const helperUrl = new URL("./helpers/admin-login.mjs", import.meta.url);
    const helper = (await import(helperUrl.href)) as {
      adminLogin: (page: Page, base?: string, options?: { tours?: boolean }) => Promise<boolean>;
    };
    expect(await helper.adminLogin(page, undefined, { tours })).toBe(true);
    await expect(page.locator(".admin-shell")).toBeVisible();
    // A cold login lands on Dashboard; every FIN test starts on its own route.
    await page.goto("/admin/finances");
  }

  function pesoNumber(value: string | null): number {
    const amount = Number((value ?? "").replace(/[₱,\s]/g, ""));
    return Number.isFinite(amount) ? amount : 0;
  }

  function uniqueDescription(): string {
    return `zz-FIN-${randomUUID()}`;
  }

  function table(page: Page) {
    return page.locator('section[aria-label="Expenses"] table');
  }

  function expenseCount(page: Page) {
    return page
      .getByRole("region", { name: "Expenses", exact: true })
      .locator(".adm-surface__header-start");
  }

  async function openLogDialog(page: Page) {
    await page.getByRole("button", { name: "Log expense", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Log expense" });
    await expect(dialog).toBeVisible();
    return dialog;
  }

  async function logExpense(
    page: Page,
    input: { description: string; amount: string; publish?: boolean },
  ): Promise<string> {
    const dialog = await openLogDialog(page);
    await dialog.getByLabel(/^Description/).fill(input.description);
    await dialog.getByLabel(/^Category/).selectOption({ index: 1 });
    await dialog.getByLabel(/^Amount/).fill(input.amount);
    if (input.publish) {
      await dialog.getByLabel(/^Publish to the public ledger now/).check();
    }
    const receipt = (await dialog.getByLabel(/^Receipt number/).inputValue()).trim();
    expect(receipt).toMatch(/^OR-\d{4}-\d{3}$/);
    const saved = page.getByRole("status").filter({ hasText: "in test mode" });
    await waitForSaveOrRetry(page, dialog, saved);
    await expect(dialog).toHaveCount(0);
    return receipt;
  }

  async function expectSingleFooterBand(dialog: Locator) {
    const actions = dialog.locator(".adm-dialog__foot .admin-kit-form-actions");
    await expect(actions).toHaveCSS("border-top-width", "0px");
    await expect(actions).toHaveCSS("margin-top", "0px");
    await expect(actions).toHaveCSS("padding-top", "0px");
    const box = await actions.boundingBox();
    // FormActions keeps its own discard-confirm Dialog inside the outer one, so
    // the outer dialog also contains that hidden footer. Measure against the
    // footer that owns this action band.
    const foot = await actions
      .locator(
        "xpath=ancestor::footer[contains(concat(' ', normalize-space(@class), ' '), ' adm-dialog__foot ')]",
      )
      .boundingBox();
    expect(box, "the dialog footer actions are laid out").not.toBeNull();
    expect(foot, "the dialog footer is laid out").not.toBeNull();
    if (!box || !foot) return;
    expect(box.x).toBeGreaterThanOrEqual(foot.x - 1);
    expect(box.x + box.width).toBeLessThanOrEqual(foot.x + foot.width + 1);
  }

  // One click owns the write. Synchronize on its response AND on the dialog
  // closing; a previous toast cannot complete the save, and an uncertain write
  // is never replayed. A refused write (the sandbox answers "Too many changes.
  // Wait a moment and try again." inside a normal HTTP 200 action result) is
  // the one safe case to re-click, because the store refused before mutating.
  async function waitForSaveOrRetry(page: Page, dialog: Locator, saved: Locator) {
    const receipt = (await dialog.getByLabel(/^Receipt number/).inputValue()).trim();
    const summary = dialog.locator(".admin-kit-error-summary");
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const response = page.waitForResponse(
        (r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/admin/finances",
      );
      await dialog
        .getByRole("button", { name: /^(Log|Save)/ })
        .first()
        .click();
      expect((await response).ok()).toBe(true);
      const outcome = await Promise.race([
        expect(dialog)
          .toBeHidden({ timeout: 15000 })
          .then(() => "saved")
          .catch(() => "still-open"),
        summary
          .waitFor({ state: "visible", timeout: 15000 })
          .then(() => "refused")
          .catch(() => "still-open"),
      ]);
      if (outcome === "saved") break;
      // Neither the close nor a refusal arrived: capture what the dialog
      // actually shows, so a stuck-pending bug is diagnosable from the run.
      await page
        .screenshot({ path: `tmp/admin-loop/shots-FIN/save-stuck-${attempt}.png` })
        .catch(() => undefined);
      const message = await summary.innerText().catch(() => "(no error summary)");
      if (/too many changes/i.test(message)) {
        // The store refused before writing, so a single re-click is safe.
        console.log("FIN_SAVE_RATE_LIMITED", JSON.stringify({ attempt: attempt + 1 }));
        await page.waitForTimeout(3000);
        continue;
      }
      throw new Error(`Save was refused and the draft kept: ${message}`);
    }
    await expect(dialog).toBeHidden({ timeout: 15000 });
    ownedReceipts.add(receipt);
    await expect(saved.first()).toBeVisible();
  }

  async function voidExpenseByReceipt(page: Page, receipt: string, reason: string) {
    await page.goto(`/admin/finances?receipt=${encodeURIComponent(receipt)}`);
    const detail = page.getByRole("dialog", { name: `Expense ${receipt}` });
    await expect(detail).toBeVisible();
    await detail.getByRole("button", { name: "Void…", exact: true }).click();
    const voidDialog = page.getByRole("dialog", { name: `Void ${receipt}?` });
    await expect(voidDialog).toBeVisible();
    await voidDialog.getByLabel(/^Reason/).fill(reason);
    const voided = page.getByRole("status").filter({ hasText: "Expense voided" });
    const voidResponse = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        new URL(response.url()).pathname.endsWith("/admin/finances"),
      { timeout: 15000 },
    );
    await voidDialog.getByRole("button", { name: "Void expense", exact: true }).click();
    expect((await voidResponse).ok()).toBe(true);
    // A refused write answers 200 with "Too many changes" and keeps the
    // dialog open with the draft, so retry only that case; anything else must
    // fail loudly rather than be replayed.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await expect
        .poll(
          async () =>
            (await voidDialog.isHidden()) ||
            (await voidDialog.getByText(/too many changes/i).count()) > 0,
          { timeout: 15000 },
        )
        .toBe(true);
      if (await voidDialog.isHidden()) break;
      await expect(
        voidDialog.getByRole("button", { name: "Void expense", exact: true }),
      ).toBeEnabled();
      console.log("FIN_VOID_RATE_LIMITED", JSON.stringify({ attempt: attempt + 1 }));
      const retry = page.waitForResponse(
        (response) =>
          response.request().method() === "POST" &&
          new URL(response.url()).pathname.endsWith("/admin/finances"),
        { timeout: 15000 },
      );
      await voidDialog.getByRole("button", { name: "Void expense", exact: true }).click();
      expect((await retry).ok()).toBe(true);
    }
    await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 15000 });
    await expect(voided.first()).toBeVisible();
  }

  test("toolbar, surface and table share edges, heights and the grid", async ({ page }) => {
    await login(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/admin/finances");
    await expect(page.locator("h1")).toHaveCount(1);
    await expect(page.locator("h1")).toHaveText("Finances");
    const toolbar = page.locator(".adm-page-toolbar");
    const controls = [
      toolbar.getByPlaceholder("Description or receipt"),
      toolbar.getByRole("button", { name: /^Filter/ }),
      toolbar.getByRole("button", { name: /^Sort:/ }),
      toolbar.getByRole("button", { name: "Download CSV" }),
      toolbar.getByRole("button", { name: "Log expense" }),
    ];
    await expect(toolbar).toBeVisible();
    await expectEqualHeights(controls);
    await expectSameTop(controls);
    const surface = page.locator("section[aria-label='Expenses']");
    await expectSameLeft([toolbar, surface]);
    const headerText = surface.locator(".adm-surface__header-start").first();
    const firstCell = surface.locator("tbody tr").first().locator("td").first();
    const textLeft = (target: Locator): Promise<number> =>
      target.evaluate((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return range.getBoundingClientRect().left;
      });
    expect(
      Math.abs((await textLeft(headerText)) - (await textLeft(firstCell))),
    ).toBeLessThanOrEqual(1);
    await expectOnGrid(toolbar);
    await expectOnGrid(surface.locator(".adm-surface__header"));
  });

  test("every width fits its viewport and the phone list stays a divided-row list", async ({
    page,
  }) => {
    await login(page);
    for (const width of [320, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto("/admin/finances");
      await expect(page.getByRole("search", { name: "Finances filters" })).toBeVisible();
      const widths = await page.evaluate(() => ({
        document: document.documentElement.scrollWidth,
        viewport: window.innerWidth,
      }));
      expect(widths.document).toBeLessThanOrEqual(widths.viewport);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/admin/finances");
    await expect(page.locator(".fin-amount-grid")).toHaveCount(0);
    const firstRow = page.locator(".adm-scroll-list > li").first();
    await expect(firstRow).toBeVisible();
    await expect(firstRow.locator(".adm-scroll-list__meta")).toContainText(/OR-\d{4}-\d{3}/);
  });

  test("desktop status has symmetric edge padding and short project names fit", async ({
    page,
  }) => {
    await login(page);
    for (const width of [1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/admin/finances");
      await expect(table(page).locator("tbody tr").first()).toBeVisible();
      const metrics = await table(page)
        .locator("tbody tr")
        .evaluateAll((rows) =>
          rows.map((row) => {
            const first = row.querySelector("td:first-child")!;
            const last = row.querySelector("td:last-child")!;
            const chip = last.firstElementChild!;
            const project = row.querySelector(
              "td:nth-child(4) .fin-desc__text",
            ) as HTMLElement | null;
            return {
              start: parseFloat(getComputedStyle(first).paddingLeft),
              end: last.getBoundingClientRect().right - chip.getBoundingClientRect().right,
              project: project
                ? {
                    text: project.textContent ?? "",
                    client: project.clientWidth,
                    scroll: project.scrollWidth,
                  }
                : null,
            };
          }),
        );
      for (const m of metrics) expect(m.end).toBeGreaterThanOrEqual(m.start - 1);
      const shortProjects = metrics.filter((m) => m.project && m.project.text.length <= 28);
      expect(shortProjects.length).toBeGreaterThan(0);
      for (const m of shortProjects)
        expect(m.project!.scroll).toBeLessThanOrEqual(m.project!.client + 1);
    }
  });

  test("typical categories fit one line at 1440 and long categories wrap without clipping", async ({
    page,
  }) => {
    await login(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/admin/finances");
    const cell = table(page).locator("tbody td:nth-child(3) .fin-desc__text").first();
    await expect(cell).toBeVisible();
    const widths = await cell.evaluate((element) => {
      const original = element.textContent;
      const measure = (name: string) => {
        element.textContent = name;
        const range = document.createRange();
        range.selectNodeContents(element);
        return {
          name,
          lines: range.getClientRects().length,
          horizontalOverflow: element.scrollWidth - element.clientWidth,
          verticalOverflow: element.scrollHeight - element.clientHeight,
        };
      };
      const results = ["Community engagement", "Learning facilities", "Communications"].map(
        measure,
      );
      const long = measure("An unusually long category name that should wrap across lines");
      element.textContent = original;
      return { results, long };
    });
    for (const category of widths.results) {
      expect(category.lines, category.name).toBe(1);
      expect(category.horizontalOverflow, category.name).toBe(0);
    }
    expect(widths.long.lines).toBeGreaterThan(1);
    expect(widths.long.horizontalOverflow).toBe(0);
    expect(widths.long.verticalOverflow).toBe(0);
    await expect(cell).toHaveAttribute("title", (await cell.textContent())!);
  });

  test("phone first paint never exposes a desktop page of rows", async ({ page, browser }) => {
    // Multi-width sweep: each iteration reloads the page, so the budget
    // tracks the workload, not a behaviour bound.
    test.setTimeout(120_000);
    // Multi-width sweep: each iteration reloads the page, so the budget
    // tracks the workload, not a behaviour bound.
    test.setTimeout(120_000);
    await login(page);
    const context = await browser.newContext({
      storageState: await page.context().storageState(),
      javaScriptEnabled: false,
      viewport: { width: 390, height: 844 },
    });
    try {
      const initial = await context.newPage();
      await initial.goto("http://localhost:3002/admin/finances");
      // Next streams the Suspense content in a hidden container until its
      // activation script runs; inspect the SSR DOM without claiming it painted.
      await expect(initial.locator('.adm-state[aria-label="Loading expenses"]')).toBeAttached();
      expect(await initial.locator(".adm-scroll-list > li").count()).toBe(0);
    } finally {
      await context.close();
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
      const samples: number[] = [];
      const shifts: number[] = [];
      Object.assign(window, { finPaintSamples: samples, finLayoutShifts: shifts });
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const shift = entry as PerformanceEntry & { hadRecentInput: boolean; value: number };
          if (!shift.hadRecentInput) shifts.push(shift.value);
        }
      }).observe({ type: "layout-shift", buffered: true });
      const sample = () => {
        const list = document.querySelector(".adm-scroll-list");
        if (list) samples.push(list.children.length);
        if (samples.length < 60) requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    });
    await page.goto("/admin/finances");
    await expect(page.locator(".adm-scroll-list > li")).toHaveCount(10);
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    const samples = await page.evaluate(
      () => (window as unknown as { finPaintSamples: number[] }).finPaintSamples,
    );
    expect(samples.length).toBeGreaterThan(0);
    expect(Math.max(...samples)).toBeLessThanOrEqual(10);
    const shifts = await page.evaluate(
      () => (window as unknown as { finLayoutShifts: number[] }).finLayoutShifts,
    );
    console.log(
      "FIN_FIRST_PAINT",
      JSON.stringify({
        maxRows: Math.max(...samples),
        shiftSum: shifts.reduce((sum, value) => sum + value, 0),
      }),
    );
    await expect(page.locator(".adm-pagination__range")).toHaveCount(0);
  });

  // Council N1: KeyFigures labels are nowrap so "Balance ?" holds one line, and
  // white-space inherits into the popover, so every HelpTip line used to run
  // 684px wide inside a 294px card (unreadable, and off-screen at 320).
  test("every HelpTip wraps inside its own popover card", async ({ page }) => {
    // Multi-width sweep: each iteration reloads the page, so the budget
    // tracks the workload, not a behaviour bound.
    test.setTimeout(120_000);
    await login(page);
    for (const width of [320, 390, 834, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/admin/finances");
      const tip = page.locator('button[aria-label="About Balance"]').first();
      await expect(tip).toBeVisible();
      await tip.click();
      const panel = page.locator(".adm-popover__panel").first();
      await expect(panel).toBeVisible();
      const fit = await page.evaluate(() => {
        const card = document.querySelector(".adm-popover__panel");
        if (!card) return { rows: 0, widest: 0, cardRight: 0, body: "" };
        const cardRight = card.getBoundingClientRect().right;
        const rows = [...card.querySelectorAll(".adm-help-pop > *")];
        return {
          rows: rows.length,
          widest: Math.max(0, ...rows.map((el) => el.getBoundingClientRect().right)),
          cardRight,
          body: card.querySelector(".adm-help-pop__body")?.textContent ?? "",
        };
      });
      // UX round D3: the Balance tip is one concise body under its title, so a
      // card with real short copy (not the old What-it-is headings) passes.
      expect(fit.rows).toBe(2);
      expect(fit.body.trim().length).toBeGreaterThan(20);
      expect(fit.widest).toBeLessThanOrEqual(fit.cardRight + 1);
      await page.keyboard.press("Escape");
    }
  });

  // Council N2: the filter card grew taller than the viewport with
  // overflow-y:visible, so "Reset filters" sat below the fold and could not be
  // scrolled to at any width where the filter is a popover.
  test("the filter footer can always be scrolled into view", async ({ page }) => {
    // Four widths, each with a page load, a popover open and a scroll
    // measurement: the 30s default is spent before the last width is checked.
    test.setTimeout(90_000);
    await login(page);
    for (const width of [320, 390, 834, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/admin/finances");
      await page
        .getByRole("button", { name: /^Filter/ })
        .first()
        .click();
      const menu = page.getByRole("group", { name: "Filter options" });
      // The popover opens through a kit animation; under a contended sandbox
      // the first frame can arrive well after the click.
      await expect(menu).toBeVisible({ timeout: 15000 });
      const reset = menu.getByRole("button", { name: "Reset", exact: true });
      await expect(reset).toBeAttached();
      const placed = await reset.evaluate(async (el) => {
        let scroller: HTMLElement | null = el.parentElement;
        while (scroller) {
          const style = getComputedStyle(scroller);
          if (
            /(auto|scroll)/.test(style.overflowY) &&
            scroller.scrollHeight > scroller.clientHeight + 1
          ) {
            break;
          }
          scroller = scroller.parentElement;
        }
        if (scroller) scroller.scrollTop = scroller.scrollHeight;
        el.scrollIntoView({ block: "nearest" });
        await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
        const box = el.getBoundingClientRect();
        return { top: Math.round(box.top), bottom: Math.round(box.bottom), vh: window.innerHeight };
      });
      expect(placed.top).toBeGreaterThanOrEqual(-1);
      expect(placed.bottom).toBeLessThanOrEqual(placed.vh + 1);
    }
  });

  // Council N3: an 840px floor made the scroller lose 110-198px of the table at
  // 768/834/1024 and clipped the Status column; a 0 floor then crushed the
  // description to 66px at 768px. Shipped policy: no horizontal scroll anywhere
  // the table shows, because in the tablet band the table now drops the Project
  // column (the phone list already leaves it out) and gives that width to the
  // description.
  test("the expense table fits its scroller at every width", async ({ page }) => {
    // Multi-width sweep: each iteration reloads the page, so the budget
    // tracks the workload, not a behaviour bound.
    test.setTimeout(120_000);
    await login(page);
    for (const width of [768, 834, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/admin/finances");
      // The loading skeleton has the same scroller class but no column headers.
      const scroller = page
        .getByRole("region", { name: "Expenses", exact: true })
        .locator(".adm-scroll-table");
      await expect(scroller.getByRole("columnheader", { name: "Description" })).toBeVisible();
      const fit = await scroller.evaluate((el) => {
        const cells = [...el.querySelectorAll("th")].filter((cell) => cell.getClientRects().length);
        const description = cells.find((cell) => (cell.textContent ?? "").trim() === "Description");
        return {
          client: el.clientWidth,
          overflow: el.scrollWidth - el.clientWidth,
          description: description ? Math.round(description.getBoundingClientRect().width) : 0,
          headers: cells.map((cell) => (cell.textContent ?? "").trim()),
        };
      });
      expect(fit.client).toBeGreaterThan(400);
      // Every header must resolve, or the widths below prove nothing.
      expect(fit.headers.length).toBeGreaterThanOrEqual(5);
      console.log("FIN_TABLE_FIT", JSON.stringify({ width, ...fit }));
      expect(fit.description).toBeGreaterThanOrEqual(170);
      // No horizontal scroll anywhere the table shows; sub-pixel tolerance.
      expect(fit.overflow).toBeLessThanOrEqual(2);
      // The Project column is the tablet band's sacrifice, and only there.
      expect(fit.headers).toEqual(
        width >= 1024
          ? ["Date", "Description", "Category", "Project", "Amount", "Status"]
          : ["Date", "Description", "Category", "Amount", "Status"],
      );
    }
  });

  // Council R1: onEdit cleared the deep-linked receipt with router.replace while
  // setState opened the edit form, so both dialogs were mounted together for a
  // frame: two backdrops, two focus traps, two Escape handlers (lesson 6).
  test("detail to edit never mounts two dialogs at once", async ({ page }) => {
    await login(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/admin/finances");
    const rows = table(page).locator("tbody tr");
    let reachedEdit = false;
    for (let index = 0; index < 8 && !reachedEdit; index += 1) {
      // The kit makes the first cell a full-width button (row click centre is a
      // plain cell), so drive the real affordance.
      await rows.nth(index).getByRole("button").first().click();
      const dialog = page.getByRole("dialog", { name: /Expense OR-\d{4}-\d{3}/ });
      await expect(dialog).toBeVisible();
      const edit = dialog.getByRole("button", { name: "Edit", exact: true });
      if ((await edit.count()) === 0) {
        await page.keyboard.press("Escape");
        continue;
      }
      await edit.click();
      reachedEdit = true;
      const peak = await page.evaluate(async () => {
        let most = 0;
        for (let frame = 0; frame < 40; frame += 1) {
          most = Math.max(most, document.querySelectorAll("dialog[open]").length);
          await new Promise((done) => requestAnimationFrame(() => done(null)));
        }
        return most;
      });
      // Lesson 6: one dialog at a time, so one backdrop and one focus trap.
      expect(peak).toBeLessThanOrEqual(1);
      // The help button's label joins the dialog name, so match its start.
      await expect(page.getByRole("dialog", { name: /^Edit expense/ })).toBeVisible();
    }
    expect(reachedEdit).toBe(true);
  });

  // FIN-V1: every key figure must be fully visible at phone widths with no
  // clipping and no horizontal strip — fails when the row goes back to a
  // masked scroller.
  test("the phone figures never clip or scroll at any phone width", async ({ page }) => {
    // Multi-width sweep: each iteration reloads the page, so the budget
    // tracks the workload, not a behaviour bound.
    test.setTimeout(120_000);
    await login(page);
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto("/admin/finances");
      const strip = page.locator(".fin-figures-scroll");
      await expect(strip).toBeVisible();
      const metrics = await strip.evaluate((el) => {
        const values = [...el.querySelectorAll(".adm-key-figures__value")];
        return {
          overflow: el.scrollWidth - el.clientWidth,
          visible: values.map((node) => {
            const box = node.getBoundingClientRect();
            const edge = el.getBoundingClientRect();
            return box.left >= edge.left - 1 && box.right <= edge.right + 1;
          }),
          count: values.length,
        };
      });
      expect(metrics.count).toBeGreaterThanOrEqual(3);
      expect(metrics.overflow).toBeLessThanOrEqual(2);
      expect(metrics.visible).toEqual([true, true, true]);
    }
  });

  test("filters, sort, reload, and CSV follow the same rows", async ({ page }) => {
    await login(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/admin/finances");
    const firstDate = await table(page).locator("td").first().textContent();
    expect(firstDate).toMatch(/^[1-9]\d? [A-Z][a-z]{2} 20\d{2}$/);

    const toolbar = page.locator(".adm-page-toolbar");
    await toolbar.getByRole("button", { name: "Filter" }).click();
    const panel = page.getByRole("group", { name: "Filter options" });
    await expect(panel.getByRole("radio", { name: "Published" })).toBeVisible({ timeout: 15000 });
    // Adversary F1: the sandbox seeds every expense as Approved, so filtering
    // on Published matched zero rows and the sort and CSV assertions below were
    // vacuously true. Approved+Training matches the seeded rows and the paging
    // fixtures, and the non-vacuity guard below fails loudly if it ever empties.
    await panel.getByRole("radio", { name: "Approved" }).click();
    await expect(panel.getByRole("checkbox", { name: /Training/ })).toBeVisible();
    await panel.getByRole("checkbox", { name: /Training/ }).click();
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(/status=Approved/);
    await expect(page).toHaveURL(/category=Training/);
    await expect(toolbar.getByRole("button", { name: /Filter, 2 filters active/ })).toBeVisible();

    // Guard against an empty match set: every later assertion is an every() or
    // an equals(), both of which pass on zero rows.
    const filteredRows = table(page).locator("tbody tr");
    await expect(filteredRows.first()).toBeVisible();
    expect(await filteredRows.count()).toBeGreaterThan(1);

    await toolbar.getByRole("button", { name: /^Sort:/ }).click();
    await page.getByRole("menuitemradio", { name: "Amount high–low" }).click();
    await expect(page).toHaveURL(/sort=amount-desc/);
    await page.reload();
    await expect(toolbar.getByRole("button", { name: "Sort: Amount high–low" })).toBeVisible();
    await expect(page.getByText("Status: Approved", { exact: false })).toBeVisible();

    const amounts = await table(page).locator("tbody tr td:nth-child(5)").allTextContents();
    const parsed = amounts.map(pesoNumber);
    expect(parsed).toEqual([...parsed].sort((a, b) => b - a));

    const expectedReceipts = await table(page)
      .locator("tbody tr td:first-child button")
      .evaluateAll((elements: Element[]) =>
        elements.map(
          (element: Element) => (element.getAttribute("aria-label") ?? "").split(", ").pop() ?? "",
        ),
      );
    const downloadPromise = page.waitForEvent("download");
    const inlineDownload = toolbar.getByRole("button", { name: "Download CSV" });
    await expect(inlineDownload).toBeVisible();
    await expect(toolbar.getByRole("button", { name: "More actions", exact: true })).toHaveCount(0);
    await inlineDownload.click();
    const download = await downloadPromise;
    const path = await download.path();
    expect(path).not.toBeNull();
    const csv = await readFile(path as string, "utf8");
    expect(
      csv
        .split("\n")
        .slice(1)
        .filter((line: string) => line.trim() !== "")
        .every((line: string) => line.includes('"Training"')),
    ).toBe(true);
    const csvReceipts = [...csv.matchAll(/"(OR-\d{4}-\d{3})"/g)].map((match) => match[1]);
    // The CSV is the whole FILTERED set, not the page on screen, so with the
    // 26-row backs fixture the filtered set spans two pages. Assert that
    // contract instead of page equality: the visible page is the CSV prefix,
    // in the same order, and the CSV carries the count the header reports.
    expect(csvReceipts.slice(0, expectedReceipts.length)).toEqual(expectedReceipts);
    const headerTotal = Number(
      (/(\d+)\s+expenses?/.exec(await expenseCount(page).innerText()) ?? [])[1],
    );
    expect(Number.isFinite(headerTotal)).toBe(true);
    const csvRows = csv
      .split("\n")
      .slice(1)
      .filter((line: string) => line.trim() !== "");
    // The CSV is the whole filtered set, so its row count must equal the count
    // the surface header reports, and the page on screen is its prefix.
    expect(csvRows).toHaveLength(headerTotal);
    expect(headerTotal).toBeGreaterThanOrEqual(expectedReceipts.length);
  });

  test("back and forward restore the filtered view", async ({ page }) => {
    await login(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/admin/finances?category=Training&sort=amount-desc");
    const expectedUrl = page.url();
    await expect(page).toHaveURL(/category=Training/);
    await page.getByRole("link", { name: "Dashboard" }).first().click();
    await expect(page).toHaveURL(/\/admin$/);
    await page.goBack();
    await expect(page).toHaveURL(expectedUrl);
    await expect(page.getByRole("button", { name: /^Sort:/ })).toContainText("Amount high");
    const active = page.getByRole("group", { name: "Active filters" });
    await expect(active.getByText("Training", { exact: false })).toBeVisible();
  });

  test("rapid typing keeps every keystroke in the search draft", async ({ page }) => {
    // Visual F10: the search syncs a draft with the URL on a debounce. Fails
    // if rapid keystrokes drop characters or the draft goes stale.
    await login(page);
    await page.goto("/admin/finances");
    const search = page.getByRole("searchbox", { name: "Search expenses" });
    await search.click();
    await search.pressSequentially("zz-FIN-rapid", { delay: 0 });
    await expect(search).toHaveValue("zz-FIN-rapid");
    await expect(page).toHaveURL(/q=zz-FIN-rapid/);
    await expect(search).toHaveValue("zz-FIN-rapid");
  });

  test("key figures line up with the result text", async ({ page }, testInfo) => {
    await login(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/admin/finances");
    const resultText = expenseCount(page);
    const figures = page.locator('[data-tour="finances-balance"]');
    await expect(resultText).toBeVisible();
    await expect(figures).toBeVisible();
    // The shared-center-line contract is desktop ("Given 1440"): result text
    // and KeyFigures sit on one vertical center line (KIT3 renders figures
    // stacked label-over-value, so bottoms cannot match — centers must). On
    // the touch-driven mobile project, coarse-pointer control sizing grows
    // the help buttons, so only the figures' presence is asserted there.
    if (testInfo.project.name !== "mobile") {
      const resultBox = await resultText.boundingBox();
      const figuresBox = await figures.boundingBox();
      expect(resultBox).not.toBeNull();
      expect(figuresBox).not.toBeNull();
      const resultCenter = (resultBox?.y ?? 0) + (resultBox?.height ?? 0) / 2;
      const figuresCenter = (figuresBox?.y ?? 0) + (figuresBox?.height ?? 0) / 2;
      expect(Math.abs(resultCenter - figuresCenter)).toBeLessThanOrEqual(1);
    }
    await expect(figures.getByText("Balance")).toBeVisible();
    await expect(figures.getByText("Spent")).toBeVisible();
    await expect(figures.getByText("Semestral Budget")).toBeVisible();
  });

  test("receipt file opens in a new tab and stays unadorned until hover", async ({ page }) => {
    await login(page);
    await page.goto("/admin/finances?receipt=OR-2026-038");

    const detail = page.getByRole("dialog", { name: "Expense OR-2026-038" });
    await expect(detail).toBeVisible();

    const receiptLink = detail.getByRole("link", { name: "Open receipt file" });
    await expect(receiptLink).toHaveAttribute("href", "/documents/OR-2026-038.pdf");
    await expect(receiptLink).toHaveAttribute("target", "_blank");
    // Visual F4: the silent new-tab open is announced (fails if reverted).
    await expect(receiptLink).toHaveAccessibleName(/opens in new tab/i);
    const resting = await receiptLink.evaluate(
      (element) => getComputedStyle(element).textDecorationLine,
    );
    expect(resting).not.toContain("underline");
    await receiptLink.hover();
    await expect
      .poll(() => receiptLink.evaluate((element) => getComputedStyle(element).textDecorationLine))
      .toContain("underline");
  });

  test("editing an expense saves and a reverted amount is not dirty", async ({ page }) => {
    // Log, edit-save and a dirty-revert check, all inside the 30s default
    // on a shared sandbox: give it the same explicit budget as the other
    // write-heavy cases rather than letting contention decide the verdict.
    test.setTimeout(90_000);
    await login(page);
    await page.goto("/admin/finances");
    const description = uniqueDescription();
    const receipt = await logExpense(page, { description, amount: "1240.00" });
    await page.goto(`/admin/finances?receipt=${encodeURIComponent(receipt)}`);
    const detail = page.getByRole("dialog", { name: `Expense ${receipt}` });
    await expect(detail.getByRole("button", { name: "Edit", exact: true })).toBeVisible();
    await detail.getByRole("button", { name: "Edit", exact: true }).click();

    const form = page.getByRole("dialog", { name: "Edit expense" });
    const amount = form.getByLabel(/^Amount/);
    const initialAmount = await amount.inputValue();
    await amount.fill("999.00");
    await amount.fill(initialAmount);
    await form.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Discard unsaved changes?" })).toHaveCount(0);
    await expect(form).toBeHidden();

    await page.goto(`/admin/finances?receipt=${encodeURIComponent(receipt)}`);
    await expect(detail.getByRole("button", { name: "Edit", exact: true })).toBeVisible();
    await detail.getByRole("button", { name: "Edit", exact: true }).click();
    const editForm = page.getByRole("dialog", { name: "Edit expense" });
    const updated = `${description} (edited)`;
    await editForm.getByLabel(/^Description/).fill(updated);
    const editSaved = page.getByRole("status").filter({ hasText: "in test mode" });
    await waitForSaveOrRetry(page, editForm, editSaved);
    await expect(form).toBeHidden();
    await page.goto(`/admin/finances?q=${encodeURIComponent(updated)}`);
    await expect(page.getByRole("button", { name: receipt })).toBeVisible();
  });

  test("expense dialog footers carry one action band at phone and desktop widths", async ({
    page,
  }) => {
    // One write covers both dialogs: log a receipt, then read it back at each
    // width instead of paying the sandbox write budget twice.
    test.setTimeout(90_000);
    await login(page);
    await page.goto("/admin/finances");
    const description = uniqueDescription();
    const receipt = await logExpense(page, { description, amount: "1240.00" });

    for (const [width, height] of [
      [393, 852],
      [1440, 900],
    ] as const) {
      await page.setViewportSize({ width, height });

      await page.goto("/admin/finances");
      const log = await openLogDialog(page);
      await expectSingleFooterBand(log);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
        `the log dialog leaves no horizontal overflow at ${width}px`,
      ).toBeLessThanOrEqual(1);
      await log.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(log).toBeHidden();

      await page.goto(`/admin/finances?receipt=${encodeURIComponent(receipt)}`);
      const detail = page.getByRole("dialog", { name: `Expense ${receipt}` });
      await expect(detail.getByRole("button", { name: "Edit", exact: true })).toBeVisible();
      await detail.getByRole("button", { name: "Edit", exact: true }).click();
      const edit = page.getByRole("dialog", { name: "Edit expense" });
      await expect(edit).toBeVisible();
      await expectSingleFooterBand(edit);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
        `the edit dialog leaves no horizontal overflow at ${width}px`,
      ).toBeLessThanOrEqual(1);
      await edit.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(edit).toBeHidden();
    }
  });

  test("the add remittance dialog carries one action band at phone and desktop widths", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await login(page);
    const { payables } = (await (await page.request.get("/api/admin/payments")).json()) as {
      payables?: { id: string }[];
    };
    const payable = payables?.[0];
    test.skip(!payable, "This sandbox has no payable to open the closeout tab.");
    if (!payable) return;

    for (const [width, height] of [
      [393, 852],
      [1440, 900],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.goto(`/admin/payments/${payable.id}?tab=closeout`);
      await page.getByRole("button", { name: "Add remittance", exact: true }).click();
      const add = page.getByRole("dialog", { name: "Add remittance record", exact: true });
      await expect(add).toBeVisible();
      await expectSingleFooterBand(add);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
        `the remittance dialog leaves no horizontal overflow at ${width}px`,
      ).toBeLessThanOrEqual(1);
      await add.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(add).toBeHidden();
    }
  });

  test("invalid input is summarized and focused, and pending saves lock the form", async ({
    page,
  }) => {
    await login(page);
    await page.goto("/admin/finances");
    await openLogDialog(page);
    const form = page.getByRole("dialog", { name: "Log expense" });
    await form.getByLabel(/^Description/).fill("x");
    await form.getByRole("button", { name: "Log expense", exact: true }).click();
    const summary = form.locator(".admin-kit-error-summary");
    await expect(summary).toContainText(/description/i);
    await expect(summary).toBeFocused();
    await summary.getByRole("link", { name: "Description", exact: true }).click();
    await expect(form.getByLabel(/^Description/)).toBeFocused();
    await summary.focus();
    await summary.getByRole("link", { name: "Description", exact: true }).click();
    await expect(form.getByLabel(/^Description/)).toBeFocused();

    await form.getByLabel(/^Description/).fill(`zz-FIN-pending-${Date.now()}`);
    await form.getByLabel(/^Category/).selectOption("Operations");
    await form.getByLabel(/^Amount/).fill("1250");
    await form.getByLabel(/^Date of purchase/).fill("2026-09-28");
    const pendingReceipt = await form.getByLabel(/^Receipt number/).inputValue();

    let releaseSave: (() => void) | undefined;
    const heldSave = new Promise<void>((resolve) => {
      releaseSave = resolve;
    });
    await page.route("**/admin/finances", async (route) => {
      if (route.request().method() === "POST") await heldSave;
      await route.fallback();
    });
    const pendingSave = page.waitForRequest(
      (request) =>
        request.method() === "POST" && new URL(request.url()).pathname.endsWith("/admin/finances"),
    );
    const submission = form.getByRole("button", { name: "Log expense", exact: true }).click();
    await pendingSave;
    await expect(form.getByLabel(/^Description/)).toBeDisabled();
    await expect(form.getByRole("button", { name: "Log expense", exact: true })).toBeDisabled();
    releaseSave?.();
    await submission;
    await expect(page.getByRole("status").filter({ hasText: "in test mode" })).toBeVisible({
      timeout: 15_000,
    });
    ownedReceipts.add(pendingReceipt);
  });

  test("a same-tick double submit sends exactly one save", async ({ page }) => {
    // Adversary FIN-C1: the disabled button only applies after re-render,
    // so two same-tick clicks would double-submit without the ref guard.
    // Fails if more than one POST leaves the form.
    await login(page);
    await page.goto("/admin/finances");
    const dialog = await openLogDialog(page);
    await dialog.getByLabel(/^Description/).fill(`zz-FIN-double-${Date.now()}`);
    await dialog.getByLabel(/^Category/).selectOption("Operations");
    await dialog.getByLabel(/^Amount/).fill("1250");
    await dialog.getByLabel(/^Date of purchase/).fill("2026-09-28");
    const doubleReceipt = await dialog.getByLabel(/^Receipt number/).inputValue();
    let posts = 0;
    await page.route("**/admin/finances", async (route) => {
      if (route.request().method() === "POST") posts += 1;
      await route.fallback();
    });
    try {
      await dialog.getByRole("button", { name: "Log expense", exact: true }).dblclick();
      await expect(dialog).toHaveCount(0, { timeout: 15000 });
      ownedReceipts.add(doubleReceipt);
      expect(posts).toBe(1);
    } finally {
      await page.unroute("**/admin/finances");
    }
  });

  test("closing a dirty expense dialog asks before discarding it", async ({ page }) => {
    await login(page);
    await page.goto("/admin/finances");
    await openLogDialog(page);
    await page.getByLabel(/^Description/).fill("Keep this draft");
    const form = page.getByRole("dialog", { name: "Log expense" });
    await form.getByRole("button", { name: "Cancel", exact: true }).click();
    let discard = page.getByRole("dialog", { name: "Discard unsaved changes?" });
    await expect(discard).toBeVisible();
    await discard.getByRole("button", { name: "Stay", exact: true }).click();
    await expect(form).toBeVisible();
    await expect(page.getByLabel(/^Description/)).toHaveValue("Keep this draft");

    const closeForm = () =>
      form
        .locator(":scope > .adm-dialog__head")
        .getByRole("button", { name: "Close", exact: true });
    await closeForm().click();
    discard = page.getByRole("dialog", { name: "Discard unsaved changes?" });
    await expect(discard).toBeVisible();
    await discard.getByRole("button", { name: "Stay", exact: true }).click();
    await expect(form).toBeVisible();
    await expect(page.getByLabel(/^Description/)).toHaveValue("Keep this draft");

    await closeForm().click();
    discard = page.getByRole("dialog", { name: "Discard unsaved changes?" });
    await discard.getByRole("button", { name: "Discard", exact: true }).click();
    await expect(form).toBeHidden();
  });

  test("the log dialog footer keeps equal buttons above the body", async ({ page }) => {
    await login(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/admin/finances");
    await openLogDialog(page);
    await page.getByLabel(/^Description/).fill("Printer ink");

    const form = page.getByRole("dialog", { name: "Log expense" });
    const footer = form.locator(":scope > .adm-dialog__foot");
    await expect(footer).toBeVisible();
    await expect(footer.getByRole("button", { name: "Log expense", exact: true })).toBeInViewport();
    const bounds = await form.evaluate((element) => {
      const body = element.querySelector(":scope > .adm-dialog__body")?.getBoundingClientRect();
      const actions = element.querySelector(":scope > .adm-dialog__foot")?.getBoundingClientRect();
      return { bodyBottom: body?.bottom ?? Infinity, actionsTop: actions?.top ?? -Infinity };
    });
    expect(bounds.bodyBottom).toBeLessThanOrEqual(bounds.actionsTop + 1);
    await expectEqualHeights([
      footer.getByRole("button", { name: "Cancel", exact: true }),
      footer.getByRole("button", { name: "Log expense", exact: true }),
    ]);
    await expectOnGrid(form.locator(":scope > .adm-dialog__body"));
  });

  test("publish on create makes the expense public", async ({ page }) => {
    await login(page);
    await page.goto("/admin/finances");
    const description = uniqueDescription();
    const receipt = await logExpense(page, { description, amount: "25.00", publish: true });

    await page.goto(`/admin/finances?q=${encodeURIComponent(description)}`);
    const row = page.locator("table tbody tr").first();
    await expect(row).toContainText("Public");
    await page.getByRole("button", { name: receipt }).click();
    const details = page.getByRole("dialog", { name: `Expense ${receipt}` });
    await expect(details).toContainText("Public expenses can’t be edited.");
    await expect(details.getByRole("button", { name: "Edit", exact: true })).toHaveCount(0);
  });

  test("void needs a reason and shows in history", async ({ page }) => {
    await login(page);
    await page.goto("/admin/finances");
    const description = uniqueDescription();
    const receipt = await logExpense(page, { description, amount: "40.00" });
    const voidedReason = `Duplicate of OR-2026-040 ${Date.now()}`;

    const spent = page
      .locator('[data-tour="finances-balance"] .adm-key-figures__item', { hasText: "Spent" })
      .locator("strong");
    const spentBefore = pesoNumber(await spent.textContent());
    await page.goto(`/admin/finances?receipt=${encodeURIComponent(receipt)}`);
    const detail = page.getByRole("dialog", { name: `Expense ${receipt}` });
    await expect(detail).toBeVisible();
    // Visual F8: absence reads muted in the dialog too. Fails if the
    // "No linked project" fallback loses its muted wrapper.
    await expect(
      detail.locator(".fin-desc__receipt", { hasText: "No linked project" }),
    ).toBeVisible();
    await detail.getByRole("button", { name: "Publish", exact: true }).click();
    const publishDialog = page.getByRole("dialog", { name: `Publish ${receipt}?` });
    await expect(publishDialog).toBeVisible();
    await expect(publishDialog).toContainText("Students will see");
    const publishResponse = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        new URL(response.url()).pathname.endsWith("/admin/finances"),
      { timeout: 15000 },
    );
    await publishDialog.getByRole("button", { name: "Publish", exact: true }).click();
    await publishResponse;
    await expect(detail).toBeHidden();
    await page.goto(`/admin/finances?receipt=${encodeURIComponent(receipt)}`);
    await expect(detail).toBeVisible();
    await expect(detail.getByRole("button", { name: "Void…", exact: true })).toBeVisible();
    await detail.getByRole("button", { name: "Void…", exact: true }).click();
    const voidDialog = page.getByRole("dialog", { name: `Void ${receipt}?` });
    await expect(voidDialog).toBeVisible();
    await voidDialog.getByRole("button", { name: "Void expense", exact: true }).click();
    await expect(voidDialog.getByRole("alert")).toContainText("Write at least 10 characters.");
    const reasonField = voidDialog.getByLabel(/^Reason/);
    await expect(reasonField).toHaveAttribute("aria-invalid", "true");
    await reasonField.fill(voidedReason);
    const voided = page.getByRole("status").filter({ hasText: "Expense voided in test mode" });
    await expect(voided).toHaveCount(0);
    const voidToast = expect(voided.first()).toBeVisible({ timeout: 15000 });
    const voidResponse = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        new URL(response.url()).pathname.endsWith("/admin/finances"),
      { timeout: 15000 },
    );
    await voidDialog.getByRole("button", { name: "Void expense", exact: true }).click();
    await voidResponse;
    await voidToast;
    await expect(page.getByRole("dialog")).toHaveCount(0);

    const reopened = page.getByRole("dialog", { name: `Expense ${receipt}` });
    await page.goto(`/admin/finances?receipt=${encodeURIComponent(receipt)}`);
    await expect(reopened).toBeVisible();
    await expect(reopened).toContainText("Voided");
    await expect(reopened).toContainText(voidedReason);
    await reopened.getByRole("button", { name: "History", exact: true }).click();
    await expect(reopened).toContainText(/Voided by/);
    await expect(reopened).toContainText(voidedReason);
    await expect(
      reopened.locator(".adm-dialog__head").getByRole("button", { name: "Back", exact: true }),
    ).toBeVisible();
    await expect(reopened.locator(".adm-dialog__foot")).toHaveCount(0);
    await reopened.getByRole("button", { name: "Back", exact: true }).click();

    await page.goto("/admin/finances");
    const spentAfter = pesoNumber(await spent.textContent());
    expect(spentAfter).toBeCloseTo(spentBefore - 40, 2);
  });

  // Lesson 6: Detail -> History uses Back and preserves the scroll position.
  // Fails if the return resets the reader to the top of the detail body.
  test("corrections off hides Correct", async ({ page }) => {
    await login(page);
    const receipt = await logExpense(page, {
      description: uniqueDescription(),
      amount: "0.01",
      publish: true,
    });
    // Lesson 13: the corrections flag is shared sandbox state (other lanes
    // toggle it). Save it, force OFF, and restore it in finally — the same
    // save/set/restore contract as the shared withCorrections helper.
    const settingsUrl = "http://localhost:3002/admin/settings";
    const control = '[data-testid="infra-corrections-test-control"]';
    await page.goto(settingsUrl);
    const previous = await page.locator(control).getAttribute("data-allow-corrections");
    async function setCorrections(next: boolean) {
      const target = String(next);
      const current = await page.locator(control).getAttribute("data-allow-corrections");
      if (current === target) return;
      const saved = page.waitForResponse(
        (response) =>
          response.request().method() === "POST" &&
          new URL(response.url()).pathname === "/admin/settings",
        { timeout: 15000 },
      );
      await page.locator(control).evaluate((form, value) => {
        if (!(form instanceof HTMLFormElement)) throw new Error("corrections control is no form");
        const field = form.querySelector('input[name="allowCorrections"]');
        if (!(field instanceof HTMLInputElement)) throw new Error("corrections field missing");
        field.value = value;
        form.requestSubmit();
      }, target);
      await saved;
      await expect(page.locator(control)).toHaveAttribute("data-allow-corrections", target, {
        timeout: 15000,
      });
    }
    try {
      await setCorrections(false);
      await page.goto("/admin/finances?receipt=" + encodeURIComponent(receipt));
      const detail = page.getByRole("dialog", { name: "Expense " + receipt });
      await expect(detail).toBeVisible();
      await expect(detail).toContainText("Published");
      await expect(detail.getByRole("button", { name: "Correct…", exact: true })).toHaveCount(0);
    } finally {
      if (previous === "true" || previous === "false") {
        await page.goto(settingsUrl);
        const current = await page.locator(control).getAttribute("data-allow-corrections");
        if (current !== previous) await setCorrections(previous === "true");
      }
    }
  });

  test("a correction reviews, returns to editing, then saves with a reason", async ({ page }) => {
    // Audit T2: the full corrections-ON path (lesson 7 flow). Fails if any
    // stage breaks, if Back to editing loses the draft, or if the save
    // clears the draft on rejection instead of success.
    await login(page);
    await withCorrections(page, async () => {
      const description = uniqueDescription();
      const receipt = await logExpense(page, { description, amount: "55.00" });
      await page.goto(`/admin/finances?receipt=${encodeURIComponent(receipt)}`);
      const published = page.getByRole("dialog", { name: `Expense ${receipt}` });
      await expect(published).toBeVisible();
      await published.getByRole("button", { name: "Publish", exact: true }).click();
      const publishDialog = page.getByRole("dialog", { name: `Publish ${receipt}?` });
      await expect(publishDialog).toBeVisible();
      const publishedToast = page.getByRole("status").filter({ hasText: "Expense published" });
      const publishDone = expect(publishedToast.first()).toBeVisible({ timeout: 15000 });
      await publishDialog.getByRole("button", { name: "Publish", exact: true }).click();
      await publishDone;
      await page.goto(`/admin/finances?receipt=${encodeURIComponent(receipt)}`);
      const detail = page.getByRole("dialog", { name: `Expense ${receipt}` });
      await expect(detail).toBeVisible();
      await detail.getByRole("button", { name: "Correct…", exact: true }).click();
      const correct = page.getByRole("dialog", { name: `Correct ${receipt}` });
      await expect(correct).toBeVisible();
      await expect(correct.getByRole("button", { name: "Cancel", exact: true })).toHaveCount(1);
      const edited = `${description} corrected`;
      await correct.getByLabel(/^Description/).fill(edited);
      await correct.getByRole("button", { name: /^Review/ }).click();
      const review = page.getByRole("dialog", { name: `Correct ${receipt}` });
      await expect(review.getByText("Description:")).toBeVisible();
      await review.getByRole("button", { name: "Cancel" }).click();
      await expect(correct.getByLabel(/^Description/)).toHaveValue(edited);
      await correct.getByRole("button", { name: /^Review/ }).click();
      const reason = `Wrong category noted ${Date.now()}`;
      await review.getByLabel(/^Reason/).fill(reason);
      const saved = page.getByRole("status").filter({ hasText: "Correction saved" });
      await expect(saved).toHaveCount(0);
      const done = expect(saved.first()).toBeVisible({ timeout: 15000 });
      await review.getByRole("button", { name: "Save correction", exact: true }).click();
      await done;
      // The save closes the dialog (draft cleared only on success). A sandbox
      // refusal arrives inside a normal HTTP 200 result and keeps the dialog
      // open with its draft, so re-click it once the refusal is visible.
      for (let attempt = 0; attempt < 3 && (await review.isVisible()); attempt += 1) {
        const text = await review.innerText();
        if (!/too many changes/i.test(text)) break;
        const refused = page.waitForResponse(
          (r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/admin/finances",
        );
        await review.getByRole("button", { name: "Save correction", exact: true }).click();
        await refused;
      }
      await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 15000 });
      await page.goto(`/admin/finances?receipt=${encodeURIComponent(receipt)}`);
      await expect(detail).toBeVisible();
      await expect(detail).toContainText(edited);
      await voidExpenseByReceipt(page, receipt, "The original expense was reversed");
      await page.goto(`/admin/finances?receipt=${encodeURIComponent(receipt)}`);
      await expect(detail.getByRole("button", { name: "Correct…", exact: true })).toHaveCount(0);
      await expect(
        detail.getByText("Voided expenses can’t be corrected. Log a corrected expense instead."),
      ).toBeVisible();
    });
  });

  test("a stale edit names server changes and keeps the draft", async ({ page }) => {
    await login(page);
    const receipt = await logExpense(page, { description: uniqueDescription(), amount: "55.00" });
    const other = await page.context().newPage();
    await other.goto("/admin/finances?receipt=" + encodeURIComponent(receipt));
    await page.goto("/admin/finances?receipt=" + encodeURIComponent(receipt));
    const detailA = page.getByRole("dialog", { name: "Expense " + receipt });
    const detailB = other.getByRole("dialog", { name: "Expense " + receipt });
    await expect(detailA).toBeVisible();
    await expect(detailB).toBeVisible();
    await detailA.getByRole("button", { name: "Edit", exact: true }).click();
    await detailB.getByRole("button", { name: "Edit", exact: true }).click();
    const editA = page.getByRole("dialog", { name: "Edit expense" });
    const editB = other.getByRole("dialog", { name: "Edit expense" });
    await editB.getByLabel(/^Description/).fill("zz-FIN-other-officer-wins");
    const savedB = other.getByRole("status").filter({ hasText: "in test mode" });
    const doneB = expect(savedB.first()).toBeVisible({ timeout: 15000 });
    await editB.getByRole("button", { name: "Save changes", exact: true }).click();
    await doneB;
    await editA.getByLabel(/^Description/).fill("zz-FIN-stale-draft-kept");
    const failed = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        new URL(response.url()).pathname.endsWith("/admin/finances"),
      { timeout: 15000 },
    );
    await editA.getByRole("button", { name: "Save changes", exact: true }).click();
    await failed;
    const summary = editA.locator(".admin-kit-error-summary");
    await expect(summary).toContainText(/reload and review/i, { timeout: 15000 });
    await expect(summary).toContainText(/Description/);
    await expect(editA.getByLabel(/^Description/)).toHaveValue("zz-FIN-stale-draft-kept");
    // A refresh is comparison data, never consent to overwrite a newer version.
    await expect(editA.getByText("zz-FIN-other-officer-wins", { exact: true })).toBeVisible();
    const retry = page.waitForResponse(
      (r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/admin/finances",
    );
    await editA.getByRole("button", { name: "Save changes", exact: true }).click();
    await retry;
    await expect(editA).toBeVisible();
    await expect(summary).toContainText(/reload and review/i);
    await expect(editA.getByLabel(/^Description/)).toHaveValue("zz-FIN-stale-draft-kept");
    await page.screenshot({
      path: `tmp/admin-loop/shots-FIN/edit-conflict-${test.info().project.name}.png`,
    });
    await editA.getByRole("button", { name: "Use reviewed version", exact: true }).click();
    await waitForSaveOrRetry(
      page,
      editA,
      page.getByRole("status").filter({ hasText: "Expense updated" }),
    );
    await other.close();
  });

  test("a stale correction requires explicit review of the latest version", async ({ page }) => {
    // This case is the write-heaviest in the spec: one log with publish, two
    // correction dialogs, two deliberate conflicts and the reviewed save, so
    // it needs its own budget rather than the 30s default. Same convention as
    // the 26-write backs case below.
    test.setTimeout(150_000);
    await login(page);
    await withCorrections(page, async () => {
      const receipt = await logExpense(page, {
        description: uniqueDescription(),
        amount: "0.01",
        publish: true,
      });
      const other = await page.context().newPage();
      try {
        const begin = async (target: Page) => {
          await target.goto(`/admin/finances?receipt=${encodeURIComponent(receipt)}`);
          const detail = target.getByRole("dialog", { name: `Expense ${receipt}`, exact: true });
          await detail.getByRole("button", { name: "Correct…", exact: true }).click();
          return target.getByRole("dialog", { name: `Correct ${receipt}`, exact: true });
        };
        const correctionA = await begin(page);
        const correctionB = await begin(other);
        const draftA = uniqueDescription() + " draft";
        const savedB = uniqueDescription() + " reviewed";
        await correctionA.getByLabel(/^Description/).fill(draftA);
        await correctionA.getByRole("button", { name: /^Review/ }).click();
        await correctionA
          .getByLabel(/^Reason/)
          .fill("Correct the description after checking the receipt");
        await correctionB.getByLabel(/^Description/).fill(savedB);
        await correctionB.getByRole("button", { name: /^Review/ }).click();
        await correctionB
          .getByLabel(/^Reason/)
          .fill("Other officer verified the receipt description");
        const post = (target: Page) =>
          target.waitForResponse(
            (r) =>
              r.request().method() === "POST" && new URL(r.url()).pathname === "/admin/finances",
            { timeout: 15000 },
          );
        const saveCorrection = async (target: Page, dialog: Locator) => {
          for (let attempt = 0; attempt < 3; attempt += 1) {
            const response = post(target);
            await dialog.getByRole("button", { name: "Save correction", exact: true }).click();
            expect((await response).ok()).toBe(true);
            let outcome = "pending";
            await expect
              .poll(
                async () => {
                  outcome = (await dialog.isHidden())
                    ? "closed"
                    : (await dialog
                          .getByRole("button", { name: "Save correction", exact: true })
                          .and(dialog.locator(":disabled"))
                          .count())
                      ? "pending"
                      : (await dialog.getByText(/too many changes/i).count())
                        ? "refused"
                        : "pending";
                  return outcome;
                },
                { timeout: 15000 },
              )
              .not.toBe("pending");
            if (outcome === "closed") return;
          }
          await expect(dialog).toBeHidden();
        };
        await saveCorrection(other, correctionB);
        for (let attempt = 0; attempt < 2; attempt++) {
          const rejected = post(page);
          await correctionA.getByRole("button", { name: "Save correction", exact: true }).click();
          await rejected;
          await expect(correctionA).toBeVisible();
          await expect(correctionA).toContainText(/reload and review/i);
          await expect(correctionA.getByLabel(/^Reason/)).toHaveValue(
            "Correct the description after checking the receipt",
          );
          await expect(correctionA.getByText(savedB, { exact: true })).toBeVisible();
        }
        await correctionA.locator(".fin-version-actions").scrollIntoViewIfNeeded();
        await page.screenshot({
          path: `tmp/admin-loop/shots-FIN/correct-conflict-${test.info().project.name}.png`,
        });
        await correctionA
          .getByRole("button", { name: "Use reviewed version", exact: true })
          .click();
        await expect(correctionA.getByLabel(/^Description/)).toHaveValue(draftA);
        await correctionA.getByRole("button", { name: /^Review/ }).click();
        await expect(correctionA).toContainText(savedB);
        await expect(correctionA).toContainText(draftA);
        await correctionA
          .getByLabel(/^Reason/)
          .fill("Reviewed both versions and verified the final description");
        await saveCorrection(page, correctionA);
      } finally {
        await other.close();
      }
    });
  });

  test("no empty category tracks remain, and dashboard bars fill", async ({ page }) => {
    await login(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/admin/finances");
    await expect(page.locator(".fin-category-bars__track")).toHaveCount(0);
    await page.goto("/admin");
    const fills = page.locator(".dash-spend-fill");
    const count = await fills.count();
    expect(count).toBeGreaterThan(0);
    // The dashboard bars grow in over ~600ms; wait for the scale to settle
    // (or stay off under reduced motion) before measuring layout widths.
    await page.waitForFunction(() => {
      const nodes = [...document.querySelectorAll(".dash-spend-fill")];
      if (nodes.length === 0) return false;
      return nodes.every((node) => {
        const transform = getComputedStyle(node).transform;
        return transform === "none" || transform.startsWith("matrix(1, 0, 0, 1, 0, 0)");
      });
    });
    for (let i = 0; i < count; i += 1) {
      const box = await fills.nth(i).boundingBox();
      expect(box?.width ?? 0).toBeGreaterThan(0);
    }
  });

  test("the list scrolls to every row at 1440 and paginates at 390", async ({ page }) => {
    await login(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/admin/finances");
    const region = page.getByRole("region", { name: "Expenses table", exact: true });
    await expect(region).toBeVisible();
    await expect(region).toHaveCSS("max-height", "640px");
    await expect(region).toHaveCSS("overflow-y", "auto");
    await region.scrollIntoViewIfNeeded();
    await region.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    await expect.poll(() => region.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    await expect(region.locator("tbody tr").last()).toBeInViewport();
    const headerOffset = await region.evaluate((element) => {
      const row = element.querySelector("thead tr")!;
      return row.getBoundingClientRect().top - element.getBoundingClientRect().top;
    });
    expect(Math.abs(headerOffset)).toBeLessThanOrEqual(1);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/admin/finances");
    const range = page.locator(".adm-pagination__range");
    await expect(range).toHaveCount(0);
    await page.getByRole("button", { name: "Go to next page" }).click();
    await expect(page).toHaveURL(/page=2/);
    await expect(page.locator(".adm-pagination__page")).toContainText(/Page 2 of/);
  });

  test("finances tour starts manually and closes from its header", async ({ page }) => {
    // Warm session (zero login POSTs): enable tours via init script instead
    // of the form login's tours flag. prepareAdmin would default the flag
    // off, so set it on first.
    await page.addInitScript(() => {
      try {
        window.localStorage.setItem("fte-admin-tours-off", "0");
      } catch {
        /* storage may be unavailable */
      }
    });
    await login(page);
    await page.evaluate(() => {
      const doomed: string[] = [];
      for (let i = 0; i < localStorage.length; i += 1) {
        const key = localStorage.key(i);
        if (key && key.startsWith("fte-admin-tour:")) doomed.push(key);
      }
      for (const key of doomed) localStorage.removeItem(key);
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/admin/finances");
    const popover = page.locator(".adm-tour__pop");
    await expect(popover).toHaveCount(0);
    await page.getByRole("button", { name: /^Account menu/ }).click();
    await page.getByRole("menuitem", { name: "Take a tour", exact: true }).click();
    await expect(popover.getByText("Step 1 of 6")).toBeVisible({ timeout: 15000 });
    for (let step = 2; step <= 6; step += 1) {
      // Keyboard path: on coarse-pointer projects the bottom-anchored tour
      // popover is overlapped by the table in the hit-test tree, so pointer
      // clicks never land (kit stacking, filed as a KIT3 need). Enter
      // exercises the same control and locks the keyboard route.
      await popover.getByRole("button", { name: "Next", exact: true }).press("Enter");
      await expect(popover.getByText("Step " + step + " of 6")).toBeVisible();
      if (step === 5) {
        // Visual F6: copy must name the list, never a single row, because
        // the spotlight covers the whole table region. Fails on copy drift.
        await expect(popover.getByText("Expense list", { exact: true })).toBeVisible();
        await expect(
          popover.getByText("Open a row in this list to publish, void or see its history."),
        ).toBeVisible();
      }
    }
    await popover.getByRole("button", { name: "Close", exact: true }).click();
    await expect(popover).toHaveCount(0);
  });

  test("three categories stay readable at 390 with no horizontal overflow", async ({ page }) => {
    // Visual F1: fails if filter values are joined into one long token.
    await login(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/admin/finances");
    await page.getByRole("button", { name: /^Filter/ }).click();
    const panel = page.getByRole("dialog", { name: "Filter", exact: true });
    await expect(panel).toBeVisible();
    for (const name of [/Training/, /Operations/, /Communications/]) {
      const box = panel.getByRole("checkbox", { name });
      await box.scrollIntoViewIfNeeded();
      const applied = page.waitForResponse(
        (response) => new URL(response.url()).pathname.endsWith("/admin/finances"),
        { timeout: 15000 },
      );
      await box.click();
      await applied;
      await expect(box).toBeChecked({ timeout: 15000 });
    }
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(/category=/);
    const active = page.getByRole("group", { name: "Active filters" });
    await expect(active.getByText("Category: 3 selected", { exact: false })).toBeVisible();
    // No joined list leaks into a single token (fails if F1 regresses).
    await expect(active).not.toContainText("Training, Operations");
    const metrics = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      tokensHeight: document.querySelector(".adm-active-tokens")?.getBoundingClientRect().height,
    }));
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
    expect(metrics.tokensHeight ?? Infinity).toBeLessThanOrEqual(64);
  });

  test("an Approved expense voids directly with a disclosed 10-character reason", async ({
    page,
  }) => {
    // Visual F2 + F9: fails if Approved has no void path or the minimum hides.
    await login(page);
    await page.goto("/admin/finances");
    const description = uniqueDescription();
    const receipt = await logExpense(page, { description, amount: "40.00" });
    await page.goto(`/admin/finances?receipt=${encodeURIComponent(receipt)}`);
    const detail = page.getByRole("dialog", { name: `Expense ${receipt}` });
    await expect(detail).toBeVisible();
    await expect(detail.getByRole("button", { name: "Void…", exact: true })).toBeVisible();
    await detail.getByRole("button", { name: "Void…", exact: true }).click();
    const voidDialog = page.getByRole("dialog", { name: `Void ${receipt}?` });
    await expect(voidDialog).toBeVisible();
    await expect(voidDialog).toContainText("Voiding accepts 10 to 200 characters.");
    await expect(voidDialog.getByLabel(/^Reason/)).toHaveAttribute("maxlength", "200");
    await expect(voidDialog.locator(".admin-kit-field__counter")).toHaveCount(0);
    await voidDialog.getByLabel(/^Reason/).fill("x".repeat(159));
    await expect(voidDialog.locator(".admin-kit-field__counter")).toHaveCount(0);
    await voidDialog.getByLabel(/^Reason/).fill("x".repeat(160));
    await expect(voidDialog.locator(".admin-kit-field__counter")).toHaveText("160/200");
    const reason = `Duplicate entry ${Date.now()}`;
    await voidDialog.getByLabel(/^Reason/).fill(reason);
    const voided = page.getByRole("status").filter({ hasText: "Expense voided" });
    await expect(voided).toHaveCount(0);
    const done = expect(voided.first()).toBeVisible({ timeout: 15000 });
    const voidResponse = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        new URL(response.url()).pathname.endsWith("/admin/finances"),
      { timeout: 15000 },
    );
    await voidDialog.getByRole("button", { name: "Void expense", exact: true }).click();
    await voidResponse;
    await done;
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.goto(`/admin/finances?receipt=${encodeURIComponent(receipt)}`);
    await expect(detail).toBeVisible();
    await expect(detail).toContainText("Voided");
    await expect(detail).toContainText(reason);
  });

  test("a second void of the same expense fails loudly without sticking", async ({ page }) => {
    // Adversary F8: void failures must surface (danger toast), keep the
    // dialog open for retry, and never wedge the button on loading. Fails
    // if a double void silently succeeds, closes, or sticks pending.
    await login(page);
    await page.goto("/admin/finances");
    const receipt = await logExpense(page, {
      description: uniqueDescription(),
      amount: "41.00",
    });
    const other = await page.context().newPage();
    try {
      for (const pg of [page, other]) {
        await pg.goto(`/admin/finances?receipt=${encodeURIComponent(receipt)}`);
        const dialog = pg.getByRole("dialog", { name: `Expense ${receipt}` });
        await expect(dialog).toBeVisible();
        await dialog.getByRole("button", { name: "Void…", exact: true }).click();
        const voidDialog = pg.getByRole("dialog", { name: `Void ${receipt}?` });
        await expect(voidDialog).toBeVisible();
        await voidDialog
          .getByLabel(/^Reason/)
          .fill(`Double-void probe ${Date.now()} for ${pg === page ? "first" : "second"}`);
      }
      const firstVoid = other.getByRole("dialog", { name: `Void ${receipt}?` });
      await page
        .getByRole("dialog", { name: `Void ${receipt}?` })
        .getByRole("button", {
          name: "Void expense",
          exact: true,
        })
        .click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      // Adversary A-F8: danger toasts render role=alert (success uses
      // status). Fails if the failure is silent, closes the dialog, or
      // wedges the button on loading.
      const failure = other.getByRole("alert").filter({ hasText: /already been voided/i });
      const failed = expect(failure.first()).toBeVisible({ timeout: 15000 });
      await firstVoid.getByRole("button", { name: "Void expense", exact: true }).click();
      await failed;
      await expect(firstVoid).toBeVisible();
      await expect(
        firstVoid.getByRole("button", { name: "Void expense", exact: true }),
      ).toBeEnabled();
    } finally {
      await other.close();
    }
  });

  test("the surface header stacks left-aligned at 390", async ({ page }) => {
    // Visual F3: fails if the phone header wraps unasserted or misaligns.
    await login(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/admin/finances");
    const header = page.locator('section[aria-label="Expenses"] .adm-surface__header');
    await expect(header).toBeVisible();
    await expect(header.locator(".adm-key-figures__item")).toHaveCount(3);
    const geometry = await header.evaluate((element) => {
      const start = element.querySelector(".adm-surface__header-start")!.getBoundingClientRect();
      const end = element.querySelector(".adm-surface__header-end")!.getBoundingClientRect();
      return {
        leftOffset: end.left - start.left,
        rowGap: end.top - start.bottom,
        spacing: element.getBoundingClientRect().height - start.height - end.height,
      };
    });
    expect(Math.abs(geometry.leftOffset)).toBeLessThanOrEqual(2);
    expect(geometry.rowGap).toBeGreaterThanOrEqual(7);
    expect(geometry.rowGap).toBeLessThanOrEqual(9);
    expect(geometry.spacing).toBeLessThanOrEqual(26);
  });

  test("a duplicate receipt keeps the draft and names the conflict", async ({ page }) => {
    // Adversary F3: fails if a receipt collision loses the draft or degrades
    // to a generic error.
    await login(page);
    await page.goto("/admin/finances");
    const description = uniqueDescription();
    const receipt = await logExpense(page, { description, amount: "25.00" });
    const dialog = await openLogDialog(page);
    const retryDescription = uniqueDescription();
    await dialog.getByLabel(/^Description/).fill(retryDescription);
    await dialog.getByLabel(/^Category/).selectOption({ index: 1 });
    await dialog.getByLabel(/^Amount/).fill("26.00");
    await dialog.getByLabel(/^Receipt number/).fill(receipt);
    await dialog.getByRole("button", { name: /^Log/ }).click();
    await expect(dialog.locator(".admin-kit-error-summary")).toContainText("already in use", {
      timeout: 15000,
    });
    await expect(dialog.getByLabel(/^Description/)).toHaveValue(retryDescription);
    // Lesson 13: leave no debris — discard the conflicted draft, then void
    // the pre-created expense (still Approved) now the conflict is proven.
    await page.keyboard.press("Escape");
    const discardDraft = page.getByRole("dialog", { name: "Discard unsaved changes?" });
    await expect(discardDraft).toBeVisible();
    await discardDraft.getByRole("button", { name: "Discard", exact: true }).click();
    await expect(dialog).toBeHidden();
    await page.goto("/admin/finances");
    await voidExpenseByReceipt(page, receipt, `Fix round 1 duplicate-probe cleanup ${Date.now()}`);
  });

  test("publish recovers when the request fails instead of sticking on loading", async ({
    page,
  }) => {
    // Adversary F7: fails if a thrown publish leaves the button loading.
    await login(page);
    await page.goto("/admin/finances");
    const receipt = await logExpense(page, { description: uniqueDescription(), amount: "30.00" });
    let failNextPost = true;
    await page.route("**/admin/finances**", async (route) => {
      if (failNextPost && route.request().method() === "POST") {
        failNextPost = false;
        await route.abort();
        return;
      }
      await route.fallback();
    });
    try {
      await page.goto(`/admin/finances?receipt=${encodeURIComponent(receipt)}`);
      const detail = page.getByRole("dialog", { name: `Expense ${receipt}` });
      await expect(detail).toBeVisible();
      await detail.getByRole("button", { name: "Publish", exact: true }).click();
      const publishDialog = page.getByRole("dialog", { name: `Publish ${receipt}?` });
      await expect(publishDialog).toBeVisible();
      const confirm = publishDialog.getByRole("button", { name: "Publish", exact: true });
      await confirm.click();
      await expect(publishDialog).toBeVisible({ timeout: 15000 });
      await expect(confirm).toBeEnabled({ timeout: 15000 });
      // FIN-K1: the failed attempt names the failure in the dialog (fails
      // if a thrown publish goes silent behind the re-enabled button).
      await expect(publishDialog).toContainText("could not be completed");
    } finally {
      await page.unroute("**/admin/finances**");
    }
    const publishDialog = page.getByRole("dialog", { name: `Publish ${receipt}?` });
    const published = expect(
      page.getByRole("status").filter({ hasText: "Expense published" }),
    ).toBeVisible({ timeout: 15000 });
    await publishDialog.getByRole("button", { name: "Publish", exact: true }).click();
    await published;
    // Lesson 13: leave no debris — void the published probe so the ledger and
    // the public table return to their exact prior state.
    await voidExpenseByReceipt(page, receipt, `Fix round 1 publish-probe cleanup ${Date.now()}`);
  });

  test("zero amounts and long descriptions behave at the edges", async ({ page }) => {
    // Adversary F5d/e: fails if a zero amount submits or a 160-char
    // description breaks the row.
    await login(page);
    await page.goto("/admin/finances");
    const dialog = await openLogDialog(page);
    await dialog.getByLabel(/^Description/).fill(uniqueDescription());
    await dialog.getByLabel(/^Amount/).fill("0");
    await dialog.getByRole("button", { name: /^Log/ }).click();
    await expect(dialog.locator(".admin-kit-error-summary")).toContainText(
      /greater than|at least/i,
    );
    await expect(dialog).toBeVisible();
    // The zero-amount attempt keeps the form dirty, so Escape asks first.
    await page.keyboard.press("Escape");
    const discard = page.getByRole("dialog", { name: "Discard unsaved changes?" });
    await expect(discard).toBeVisible();
    await discard.getByRole("button", { name: "Discard", exact: true }).click();
    await expect(dialog).toBeHidden();
    const longDescription = `zz-FIN-${"d".repeat(150)}`;
    const receipt = await logExpense(page, {
      description: longDescription.slice(0, 160),
      amount: "12.00",
    });
    await page.goto(`/admin/finances?q=${encodeURIComponent(receipt)}`);
    const visibleRows =
      page.viewportSize()!.width < 768
        ? page.locator(".adm-scroll-list > li")
        : page.locator("table tbody tr");
    await expect(visibleRows.first()).toContainText(longDescription.slice(0, 40));
    // Lesson 13: leave no debris — void the long-description probe.
    await voidExpenseByReceipt(page, receipt, `Fix round 1 edge-probe cleanup ${Date.now()}`);
  });

  test("two consecutive backs skip replaced filter steps", async ({ page }) => {
    // 26 writes on one shared sandbox: when a neighbouring lane is writing too,
    // the cooldown retries push this past the 30s default.
    test.setTimeout(150_000);
    // Adversary F6 documents replace-everywhere: fails if filter commits
    // start pushing history entries.
    // Lesson 13: never depend on global row counts, but this case needs two
    // pages at the 25-row desktop size. Seed only the shortfall so the four
    // project runs share one seeding pass instead of 104 writes, which is
    // what drove the sandbox write throttle into hangs.
    await login(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    const trainingTotal = async () => {
      await page.goto("/admin/finances?category=Training");
      const header = await expenseCount(page).innerText();
      const parsed = Number((/(\d+)\s+expenses?/.exec(header) ?? [])[1] ?? "0");
      expect(Number.isFinite(parsed)).toBe(true);
      return parsed;
    };
    const shortfall = Math.max(0, 26 - (await trainingTotal()));
    for (let i = 0; i < shortfall; i += 1) {
      const dialog = await openLogDialog(page);
      await dialog.getByLabel(/^Description/).fill(`zz-FIN-backs-${Date.now()}-${i}`);
      await dialog.getByLabel(/^Category/).selectOption("Training");
      // Adversary F3: the backs fixture only needs row COUNT, so it carries the
      // smallest allowed amount. It stays in the shared store until the next
      // sandbox reset, and at 12.00 each it inflated every lane's Spent by
      // P312; 26 rows now add P0.26.
      await dialog.getByLabel(/^Amount/).fill("0.01");
      const saved = page.getByRole("status").filter({ hasText: "in test mode" });
      await waitForSaveOrRetry(page, dialog, saved);
      // A cooldown-retried seed can finish just after the toast; allow the
      // dialog's close before the next iteration instead of failing the seed.
      await expect(dialog).toHaveCount(0, { timeout: 15000 });
      // The sandbox refuses bursts of writes; pace the seed loop so the retry
      // path stays a safety net instead of the normal case.
    }
    await page.goto("/admin/finances?category=Training");
    // Visual F7: an unlinked expense renders a muted em-dash, never a
    // full-ink value. Fails if the fallback loses its muted wrapper.
    const unlinked = page.locator("table tbody tr .fin-desc__receipt", { hasText: /^\s*—\s*$/ });
    await expect(unlinked.first()).toBeVisible();
    const dash = await unlinked.first().evaluate((el) => {
      const probe = document.createElement("span");
      probe.style.color = "var(--adm-ink-muted)";
      el.appendChild(probe);
      const muted = getComputedStyle(probe).color;
      const ink = getComputedStyle(el).color;
      probe.remove();
      return { muted, ink };
    });
    expect(dash.ink).toBe(dash.muted);
    const fullInk = await page
      .locator(".fin-desc__text")
      .first()
      .evaluate((el) => {
        const probe = document.createElement("span");
        probe.style.color = "var(--adm-ink)";
        el.appendChild(probe);
        const color = getComputedStyle(probe).color;
        probe.remove();
        return color;
      });
    expect(dash.ink).not.toBe(fullInk);
    await page.getByRole("button", { name: "Go to next page" }).click();
    await expect(page).toHaveURL(/page=2/);
    await page.goBack();
    await expect(page).toHaveURL(/category=Training/);
    await expect(page).not.toHaveURL(/page=2/);
    await page.goBack();
    await expect(page).not.toHaveURL(/category=Training/);
  });

  test("the log form has no file picker until uploads exist", async ({ page }) => {
    // Adversary F1: fails if the picker silently drops its value again. The
    // control is disabled until a real upload path exists, so no file can be
    // picked and discarded; the hint discloses this up front.
    await login(page);
    await page.goto("/admin/finances");
    const dialog = await openLogDialog(page);
    const picker = dialog.locator('input[type="file"]');
    await expect(picker).toHaveCount(0);
  });

  test("finances has no serious axe violations at 1440 and 390", async ({ page }) => {
    // Multi-width sweep: each iteration reloads the page, so the budget
    // tracks the workload, not a behaviour bound.
    test.setTimeout(120_000);
    // Audit F: nine axe passes (page, log dialog, detail dialog at two
    // widths, then the correction review stage) need more than the 30s default.
    test.setTimeout(180_000);
    const { AxeBuilder } =
      (await import("@axe-core/playwright")) as typeof import("@axe-core/playwright");
    const analyze = async () => {
      const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
      const blocking = results.violations.filter(
        (v) => v.impact === "serious" || v.impact === "critical",
      );
      expect(blocking.map((v) => v.id + ": " + v.nodes.length)).toEqual([]);
    };
    await login(page);
    // Audit G2: dialogs fade in over 220ms and axe reads the mid-flight opacity
    // as a colour, which reported phantom contrast failures on the 12px field
    // hints (3.85:1 while animating, 7.57:1 at rest). The ART requires motion to
    // be off under prefers-reduced-motion, so audit that settled path.
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/admin/finances");
      await expect(page.locator(".admin-shell")).toBeVisible();
      await analyze();
      // Audit A1: the dialogs carry the densest interactive content, so
      // they get their own axe pass (log dialog at both widths).
      const dialog = await openLogDialog(page);
      await analyze();
      await dialog
        .locator(":scope > .adm-dialog__head")
        .getByRole("button", { name: "Close", exact: true })
        .click();
      await expect(dialog).toBeHidden();
      // Audit F: the detail dialog carries the densest content of the page, so
      // it gets its own axe pass at both widths.
      await page.goto("/admin/finances?receipt=OR-2026-029");
      const detail = page.getByRole("dialog", { name: /^Expense OR-/ });
      await expect(detail).toBeVisible();
      await analyze();
      await detail
        .locator(":scope > .adm-dialog__head")
        .getByRole("button", { name: "Close", exact: true })
        .click();
      await expect(detail).toBeHidden();
    }
  });

  test("key figures stack at 390px with values aligned beside their labels", async ({ page }) => {
    await login(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/admin/finances");
    const figures = page.locator(".fin-figures-scroll .adm-key-figures");
    await expect(figures).toBeVisible();
    const items = figures.locator(".adm-key-figures__item");
    await expect(items).toHaveCount(3);
    const balance = items.filter({ hasText: "Balance" });
    const spent = items.filter({ hasText: "Spent" });
    await expectEqualHeights([
      balance.locator(".adm-key-figures__label"),
      spent.locator(".adm-key-figures__label"),
    ]);
    const rows = await items.evaluateAll((elements) =>
      elements.map((element) => {
        const row = element.getBoundingClientRect();
        const label = element.querySelector(".adm-key-figures__label")!.getBoundingClientRect();
        const value = element.querySelector(".adm-key-figures__value")!.getBoundingClientRect();
        return {
          top: row.top,
          bottom: row.bottom,
          labelRight: label.right,
          valueLeft: value.left,
          valueRight: value.right,
          centerOffset: value.top + value.height / 2 - (label.top + label.height / 2),
        };
      }),
    );
    for (const row of rows) {
      expect(Math.abs(row.centerOffset)).toBeLessThanOrEqual(1);
      expect(row.valueLeft).toBeGreaterThan(row.labelRight);
      expect(Math.abs(row.valueRight - rows[0].valueRight)).toBeLessThanOrEqual(1);
    }
    for (let index = 1; index < rows.length; index += 1) {
      expect(rows[index].top).toBeGreaterThan(rows[index - 1].bottom);
    }
    const tip = page.locator('button[aria-label="About Balance"]').first();
    await expect(tip).toBeVisible();
    await tip.evaluate((button) => button.scrollIntoView({ block: "center", behavior: "instant" }));
    const hits = await tip.evaluate((button) => {
      const r = button.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      return [
        [cx - 21, cy],
        [cx + 21, cy],
        [cx, cy - 21],
        [cx, cy + 21],
      ].map(([x, y]) => button.contains(document.elementFromPoint(x, y)));
    });
    expect(hits).toEqual([true, true, true, true]);
    await tip.click();
    await expect(page.locator(".adm-popover__panel").first()).toBeVisible();
    await page.keyboard.press("Escape");
  });
});
