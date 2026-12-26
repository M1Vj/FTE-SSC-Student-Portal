import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// Owner P24 (2026-10-04): the header entry, the no-JS navigation fallback and
// the mobile menu each render an AdminLoginTrigger. When every trigger owned its
// own <dialog>, /access shipped two CLOSED dialogs, so the document carried
// duplicate input[name="username"] fields, duplicate ids and a second hidden
// role="dialog". One shared AdminLoginDialogHost now owns the only dialog.
//
// Every assertion below is about the live document, so it fails on the old
// per-trigger dialogs and passes on the shared host.

async function dialogCensus(page: Page) {
  return page.evaluate(() => {
    const nodes = Array.from(document.querySelectorAll("dialog.public-admin-login-dialog"));
    const ids = nodes.map((node) => node.id);
    // Fields inside the portal dialog, and the same fields in the page itself
    // (/access renders its own real sign-in form, which is not a duplicate).
    const inDialog = document.querySelectorAll(
      'dialog.public-admin-login-dialog input[name="username"]',
    ).length;
    const allUsernames = document.querySelectorAll('input[name="username"]').length;
    const seen = new Map<string, number>();
    for (const element of Array.from(document.querySelectorAll("[id]"))) {
      seen.set(element.id, (seen.get(element.id) ?? 0) + 1);
    }
    return {
      dialogs: nodes.length,
      openDialogs: nodes.filter((node) => (node as HTMLDialogElement).open).length,
      dialogUsernames: inDialog,
      dialogPasswords: document.querySelectorAll(
        'dialog.public-admin-login-dialog input[name="password"]',
      ).length,
      pageUsernames: allUsernames - inDialog,
      visibleUsernames: Array.from(
        document.querySelectorAll<HTMLInputElement>('input[name="username"]'),
      ).filter((input) => input.offsetParent !== null).length,
      duplicateIds: Array.from(seen.entries())
        .filter(([, count]) => count > 1)
        .map(([id]) => id),
      dialogIds: ids,
      totalUsernames: allUsernames,
    };
  });
}

async function revealMobileMenuTrigger(page: Page) {
  const menu = page.getByRole("button", { name: "Menu", exact: true });
  if (!(await page.locator(".public-admin-login-trigger:visible").count())) await menu.click();
  const triggers = page.locator(".public-admin-login-trigger:visible");
  expect(await triggers.count()).toBeGreaterThan(0);
  return triggers.first();
}

async function ready(page: Page, route: string) {
  // networkidle + fonts mirrors the other public-motion specs: a bare
  // domcontentloaded click can land before hydration binds the trigger.
  await page.goto(route, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
}

async function openFromHeader(page: Page) {
  // On phones the trigger lives inside the collapsed mobile menu, so open the
  // menu first. The assertion proves the trigger exists before it is clicked.
  const trigger = await revealMobileMenuTrigger(page);
  await trigger.evaluate((button: HTMLButtonElement) => button.click());
  const dialog = page.locator("dialog.public-admin-login-dialog[open]");
  await dialog.waitFor({ state: "attached" });
  // Synchronise on the morph timeline, never on a sleep: the reveal is done
  // exactly when the shared helper publishes its open phase.
  await expect(dialog).toHaveAttribute("data-morph-phase", "open");
  return dialog;
}

async function closed(page: Page) {
  const dialog = page.locator("dialog.public-admin-login-dialog");
  await expect(dialog).not.toHaveAttribute("data-morph-phase", "closing");
  await expect(dialog).not.toHaveAttribute("data-morph-phase", "opening");
  expect(await dialogCensus(page)).toMatchObject({ openDialogs: 0 });
}

test.describe("single shared admin login dialog", () => {
  for (const path of ["/", "/board-team"]) {
    test(`${path} mounts exactly one closed dialog while at rest`, async ({ page }) => {
      await ready(page, path);
      // Hydration can swap the navigation fallback for the interactive header;
      // wait for the shell to settle so the census measures the final tree.
      // Hydration can swap the navigation fallback for the interactive header.
      // The trigger only reports aria-expanded once the client store is live, so
      // that attribute is the hydration signal, not a sleep.
      await expect(
        page.locator("[data-public-shell] .public-admin-login-trigger").first(),
      ).toHaveAttribute("aria-expanded", "false");
      const census = await dialogCensus(page);
      expect(census.dialogs).toBe(1);
      expect(census.openDialogs).toBe(0);
      // Exactly one sign-in form inside the shared dialog, and no duplicate id.
      expect(census.dialogUsernames).toBe(1);
      expect(census.dialogPasswords).toBe(1);
      expect(census.visibleUsernames).toBe(census.pageUsernames);
      expect(census.duplicateIds).toEqual([]);
      expect(census.dialogIds).toEqual(["public-admin-login-dialog"]);
    });
  }

  test("/access opens exactly one shared dialog on the homepage", async ({ page }) => {
    await ready(page, "/access");
    await expect(page).toHaveURL("/");
    const dialog = page.getByRole("dialog", { name: "Admin sign in" });
    await expect(dialog).toBeVisible();
    const trigger = page.locator(".public-header-admin");
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(await dialogCensus(page)).toMatchObject({
      dialogs: 1,
      openDialogs: 1,
      dialogUsernames: 1,
      dialogPasswords: 1,
      pageUsernames: 0,
      visibleUsernames: 1,
      duplicateIds: [],
      dialogIds: ["public-admin-login-dialog"],
    });

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
  });

  test("every trigger opens the same single dialog and returns focus", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await ready(page, "/board-team");
    const trigger = page.locator(".public-header-admin");
    await expect(trigger).toHaveAttribute("aria-haspopup", "dialog");
    await expect(trigger).toHaveAttribute("aria-controls", "public-admin-login-dialog");
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await trigger.click();
    const dialog = page.locator("dialog.public-admin-login-dialog[open]");
    await dialog.waitFor({ state: "attached" });
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    const census = await dialogCensus(page);
    expect(census.dialogs).toBe(1);
    expect(census.openDialogs).toBe(1);
    expect(census.visibleUsernames).toBe(census.pageUsernames + 1);
    // The shared dialog keeps its identity and label across open/close.
    expect(await dialog.getAttribute("id")).toBe("public-admin-login-dialog");
    await expect(dialog).toHaveAttribute("aria-modal", "true");
    await expect(dialog).toHaveAccessibleDescription(
      "Need account access? Contact your SSC administrator.",
    );
    await expect(dialog.locator(".feedback-description")).toHaveCount(0);
    await expect(dialog).toHaveAccessibleName("Admin sign in");
    // Escape closes it and focus returns to the trigger that opened it.
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await expect(trigger).toBeFocused();

    // On mobile the opener lives in a menu that closes when the dialog opens.
    await page.setViewportSize({ width: 390, height: 844 });
    const menu = page.getByRole("button", { name: "Menu", exact: true });
    await menu.click();
    const menuTrigger = page.locator(".public-mobile-admin-trigger");
    await expect(menuTrigger).toHaveAttribute("aria-haspopup", "dialog");
    await expect(menuTrigger).toHaveAttribute("aria-controls", "public-admin-login-dialog");
    await expect(menuTrigger).toHaveAttribute("aria-expanded", "false");
    await menuTrigger.click();
    await dialog.waitFor({ state: "attached" });
    await expect(menuTrigger).toHaveAttribute("aria-expanded", "true");
    const reopened = await dialogCensus(page);
    expect(reopened.dialogs).toBe(1);
    expect(reopened.openDialogs).toBe(1);
    expect(reopened.dialogUsernames).toBe(1);
    expect(reopened.duplicateIds).toEqual([]);

    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(menuTrigger).toHaveAttribute("aria-expanded", "false");
    await expect(menu).toBeFocused();
  });

  test("the shared dialog keeps focus inside and closes on Escape", async ({ page }) => {
    await ready(page, "/");
    const dialog = await openFromHeader(page);
    const focused = await page.evaluate(() => ({
      tag: document.activeElement?.tagName ?? null,
      name: (document.activeElement as HTMLInputElement | null)?.name ?? null,
      insideDialog: Boolean(document.activeElement?.closest("dialog.public-admin-login-dialog")),
    }));
    expect(focused.insideDialog).toBe(true);
    expect(focused.name).toBe("username");
    expect(focused.tag).toBe("INPUT");
    // Tab cycles inside the dialog instead of escaping to the page behind it.
    await page.keyboard.press("Tab");
    expect(
      await page.evaluate(() =>
        Boolean(document.activeElement?.closest("dialog.public-admin-login-dialog")),
      ),
    ).toBe(true);
    await dialog.evaluate((node: HTMLDialogElement) =>
      node.dispatchEvent(new Event("cancel", { cancelable: true, bubbles: false })),
    );
    await closed(page);
    expect((await dialogCensus(page)).openDialogs).toBe(0);
    // Focus returns to a real control: the opening trigger on desktop, and the
    // menu button on a phone where the trigger lived inside the menu that closed
    // when the dialog opened. It must never land on the document body.
    const returned = await page.evaluate(() => ({
      inTrigger: Boolean(document.activeElement?.closest(".public-admin-login-trigger")),
      inMenuButton: Boolean(document.activeElement?.closest(".public-menu-trigger")),
      tag: document.activeElement?.tagName ?? null,
    }));
    expect(returned.inTrigger || returned.inMenuButton).toBe(true);
    expect(returned.tag).toBe("BUTTON");
  });

  test("Shift+Tab wraps to the last control instead of escaping", async ({ page }) => {
    await ready(page, "/");
    const dialog = await openFromHeader(page);
    // Shift+Tab from the FIRST control must wrap to the LAST one instead of
    // escaping to the page behind the dialog. Focus is placed on the first
    // control explicitly because the dialog opens with focus on the username
    // field, which is the second control in DOM order.
    await page.evaluate(() => {
      const surface = document.querySelector("dialog.public-admin-login-dialog[open]")!;
      const first = Array.from(
        surface.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter(
        (node) =>
          node.offsetWidth > 0 &&
          node.offsetHeight > 0 &&
          node.checkVisibility({ checkVisibilityCSS: true }),
      )[0];
      first?.focus();
    });
    await page.keyboard.press("Shift+Tab");
    const inside = await page.evaluate(() => {
      const surface = document.querySelector("dialog.public-admin-login-dialog[open]")!;
      const focusable = Array.from(
        surface.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
        // The component's own focusable predicate, so "first" and "last" here
        // are the same nodes the trap wraps between.
        // The component's own predicate (round-8 finding): laid-out boxes plus
        // checkVisibility, so "first" and "last" are the nodes the trap wraps.
      ).filter(
        (node) =>
          node.getClientRects().length > 0 &&
          (typeof node.checkVisibility !== "function" ||
            node.checkVisibility({ checkVisibilityCSS: true })),
      );
      const last = focusable[focusable.length - 1];
      return {
        inside: Boolean(document.activeElement?.closest("dialog.public-admin-login-dialog")),
        isLast: document.activeElement === last,
        lastLabel: (last?.getAttribute("aria-label") ?? last?.textContent ?? "").trim(),
      };
    });
    expect(inside.inside).toBe(true);
    expect(inside.isLast).toBe(true);
    expect(inside.lastLabel.length).toBeGreaterThan(0);
    await dialog.dispatchEvent("cancel");
    await closed(page);
  });

  test("a backdrop click closes the shared dialog", async ({ page }) => {
    await ready(page, "/");
    const dialog = await openFromHeader(page);
    // A real click on the backdrop: the dialog element itself is the target, the
    // same condition the handler uses, so the pointer path is exercised and not
    // a synthetic shortcut.
    const box = (await dialog.boundingBox())!;
    await page.mouse.click(box.x + 4, box.y + 4);
    await closed(page);
  });

  test("only the trigger that opened the dialog reports it expanded", async ({ page }) => {
    await ready(page, "/");
    await openFromHeader(page);
    const states = await page.evaluate(() =>
      Array.from(document.querySelectorAll(".public-admin-login-trigger")).map((node) => ({
        expanded: node.getAttribute("aria-expanded"),
        controls: node.getAttribute("aria-controls"),
      })),
    );
    // Both triggers point at the one shared dialog, but only the opening one
    // advertises it as expanded.
    expect(new Set(states.map((entry) => entry.controls))).toEqual(
      new Set(["public-admin-login-dialog"]),
    );
    expect(states.filter((entry) => entry.expanded === "true")).toHaveLength(1);
    await page.locator("dialog.public-admin-login-dialog[open]").dispatchEvent("cancel");
    await closed(page);
  });

  test("reopening while the close runs keeps the dialog open", async ({ page }) => {
    await ready(page, "/");
    const dialog = await openFromHeader(page);
    await dialog.dispatchEvent("cancel");
    await expect(dialog).toHaveAttribute("data-morph-phase", "closing");
    // Reopen DURING the exit: the close callback that is already queued must not
    // shut the dialog the user just asked for again.
    const trigger = await revealMobileMenuTrigger(page);
    await trigger.evaluate((button: HTMLButtonElement) => button.click());
    await expect(dialog).toHaveAttribute("data-morph-phase", "open");
    expect((await dialogCensus(page)).openDialogs).toBe(1);
    // Wait until the reopen's morph has finished, not for a fixed delay: the
    // superseded exit callback lands at the end of that window, which is
    // exactly when it would slam the dialog shut. Asserting straight after the
    // reopen passed with the epoch guard removed.
    await page.locator("dialog.public-admin-login-dialog").evaluate(
      (node) =>
        new Promise<void>((resolve) => {
          const check = () => {
            const running = node
              .getAnimations({ subtree: true })
              .some((animation) => animation.playState === "running");
            if (running) requestAnimationFrame(check);
            else resolve();
          };
          requestAnimationFrame(check);
        }),
    );
    await expect(dialog).toHaveAttribute("data-morph-phase", "open");
    expect((await dialogCensus(page)).openDialogs).toBe(1);
    await dialog.dispatchEvent("cancel");
    await closed(page);
  });

  test("a phone rotation with the dialog open keeps it open with focus inside", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await ready(page, "/");
    const initialUrl = page.url();
    const dialog = await openFromHeader(page);
    // Rotating to desktop rebuilds the header and moves the trigger; the shared
    // dialog must survive it and keep focus on a field, not on the body.
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForLoadState("domcontentloaded");
    const state = await page.evaluate(() => ({
      open:
        document.querySelector("dialog.public-admin-login-dialog")?.hasAttribute("open") ?? false,
      focusInside: Boolean(document.activeElement?.closest("dialog.public-admin-login-dialog")),
      dialogs: document.querySelectorAll("dialog.public-admin-login-dialog").length,
      focusTag: document.activeElement?.tagName ?? null,
    }));
    expect(state.dialogs).toBe(1);
    expect(state.open).toBe(true);
    expect(state.focusInside).toBe(true);
    expect(state.focusTag).not.toBe("BODY");
    await dialog.dispatchEvent("cancel");
    await closed(page);
    expect(page.url()).toBe(initialUrl);
    const desktopTrigger = page.locator(
      "header.public-site-header:not(.public-navigation-fallback) .public-header-admin",
    );
    await expect(desktopTrigger).toBeVisible();
    await expect(desktopTrigger).toBeFocused();
  });

  test("a failing sign-in request leaves the dialog usable with its fields intact", async ({
    page,
  }, info) => {
    await ready(page, "/");
    const dialog = await openFromHeader(page);
    const origin = new URL(page.url()).origin;
    let interceptedCount = 0;
    const unexpectedMutations: string[] = [];
    // Cut the same-origin Server Action POST off before it reaches the app, and
    // fail closed on any unexpected mutation so a missed interceptor fails loudly.
    await page.route("**/*", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== origin || request.method() === "GET" || request.method() === "HEAD") {
        await route.continue();
        return;
      }
      const isSignInServerAction =
        request.method() === "POST" &&
        Boolean(request.headers()["next-action"]) &&
        (url.pathname === "/" || url.pathname === "/access");
      if (isSignInServerAction) {
        interceptedCount += 1;
        await route.abort("failed");
        return;
      }
      unexpectedMutations.push(`${request.method()} ${url.pathname}`);
      await route.abort("blockedbyclient");
    });
    await page.locator('dialog.public-admin-login-dialog input[name="username"]').fill("officer");
    await page
      .locator('dialog.public-admin-login-dialog input[name="password"]')
      .fill("not-a-real-password");
    await page.locator("dialog.public-admin-login-dialog button[type=submit]").click();
    await expect.poll(() => interceptedCount, { timeout: 20_000 }).toBe(1);
    // Wait for the submit button to leave its pending state instead of a fixed
    // sleep: that is the state the failed request ends in.
    await expect(page.locator("dialog.public-admin-login-dialog button[type=submit]")).toBeEnabled({
      timeout: 20_000,
    });
    await expect(dialog).toHaveAttribute("data-morph-phase", "open");
    const state = await page.evaluate(() => ({
      open:
        document.querySelector("dialog.public-admin-login-dialog")?.hasAttribute("open") ?? false,
      dialogs: document.querySelectorAll("dialog.public-admin-login-dialog").length,
      username: (
        document.querySelector(
          'dialog.public-admin-login-dialog input[name="username"]',
        ) as HTMLInputElement
      )?.value,
      passwordPreserved:
        (
          document.querySelector(
            'dialog.public-admin-login-dialog input[name="password"]',
          ) as HTMLInputElement
        )?.value === "not-a-real-password",
      messages: Array.from(
        document.querySelectorAll(
          'dialog.public-admin-login-dialog [role="alert"], dialog.public-admin-login-dialog [role="status"], dialog.public-admin-login-dialog .public-access-form-error',
        ),
      ).map((node) => node.textContent?.trim() ?? ""),
      focusInside: Boolean(document.activeElement?.closest("dialog.public-admin-login-dialog")),
    }));
    expect(unexpectedMutations).toEqual([]);
    expect(interceptedCount).toBe(1);
    expect(state.dialogs).toBe(1);
    expect(state.open).toBe(true);
    expect(state.username).toBe("officer");
    expect(state.passwordPreserved).toBe(true);
    await expect(dialog.getByRole("status")).toContainText("Check your connection and try again.");
    await expect
      .poll(() => dialog.evaluate((element) => element.contains(document.activeElement)))
      .toBe(true);
    // A retry must be deliberate. A second dropped reply must be handled too.
    await dialog.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect.poll(() => interceptedCount).toBe(2);
    await expect(dialog.getByRole("button", { name: "Sign in", exact: true })).toBeEnabled();
    await expect(dialog.getByRole("status")).toContainText("Check your connection and try again.");
    expect(unexpectedMutations).toEqual([]);
    mkdirSync("tmp/admin-loop/shots-PUBM/owner-additions", { recursive: true });
    writeFileSync(
      `tmp/admin-loop/shots-PUBM/owner-additions/server-failure-${info.project.name}.json`,
      JSON.stringify({ ...state, interceptedCount }, null, 2),
    );
    await dialog.dispatchEvent("cancel");
    await closed(page);
  });
});
