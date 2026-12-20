import { expect, test, type Request } from "@playwright/test";
import { adminLogin } from "./helpers/admin-login.mjs";

function isFlightNavigation(request: Request) {
  const headers = request.headers();
  return (
    request.method() === "GET" &&
    headers.rsc === "1" &&
    (!headers["next-router-prefetch"] || headers["next-router-prefetch"] === "0") &&
    !headers["next-router-segment-prefetch"]
  );
}

for (const width of [393, 1440]) {
  test(`Messages clear focus by input method at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    expect(await adminLogin(page)).toBe(true);

    const search = page.getByRole("searchbox", { name: "Search messages" });
    const clear = page.getByRole("button", { name: "Clear search and filters", exact: true });
    const row = page
      .locator('[data-tour="messages-list"]')
      .getByRole("link", { name: /^Open message from / })
      .first();

    for (const input of ["Enter", "Space", "pointer"] as const) {
      await page.goto("/admin/messages?campaign=MSG&q=__no_match__");
      await expect(page.getByText("No messages match these filters")).toBeVisible();
      await expect(clear).toHaveCount(1);
      if (input === "pointer") {
        await clear.click();
      } else {
        await page.getByRole("button", { name: /Remove filter Search:/ }).focus();
        await page.keyboard.press("Tab");
        await expect(clear).toBeFocused();
        await page.keyboard.press(input);
      }

      await expect(page).toHaveURL(/\/admin\/messages\?campaign=MSG$/);
      await expect(clear).toHaveCount(0);
      await expect(row).toBeVisible();
      await expect(search).toHaveValue("");
      if (input === "pointer") await expect(search).not.toBeFocused();
      else await expect(search).toBeFocused();
    }
  });
}

for (const outcome of ["settles", "stalls", "status change", "same query retry"] as const) {
  test(`Messages clear keeps typing when navigation ${outcome}`, async ({ page }) => {
    await page.setViewportSize({ width: 393, height: 900 });
    expect(await adminLogin(page)).toBe(true);

    const campaign = "MSG";
    await page.clock.install();
    await page.goto(`/admin/messages?campaign=${campaign}&status=New&q=__no_match__`);
    const search = page.getByRole("searchbox", { name: "Search messages" });
    const clear = page.getByRole("button", { name: "Clear search and filters", exact: true });
    await expect(page.getByText("No messages match these filters")).toBeVisible();

    const typed = "fresh query during clear";
    const oldQuery = "__no_match__";
    const clockStart = await page.evaluate(() => Date.now());
    await page.clock.pauseAt(new Date(clockStart + 1000));
    const origin = new URL(page.url()).origin;
    const typedRequests: { url: URL; from: URL }[] = [];
    page.on("request", (request) => {
      if (!isFlightNavigation(request)) return;
      const url = new URL(request.url());
      if (
        url.origin === origin &&
        url.pathname === "/admin/messages" &&
        url.searchParams.get("q") === typed
      ) {
        typedRequests.push({ url, from: new URL(page.url()) });
      }
    });

    const committed = (q: string | null, status: string | null = null) =>
      expect(page).toHaveURL(
        (url) =>
          url.pathname === "/admin/messages" &&
          url.searchParams.get("campaign") === campaign &&
          url.searchParams.get("q") === q &&
          url.searchParams.get("status") === status,
      );
    let seenClear = false;
    let retryCount = 0;
    let deleteCount = 0;
    let allowEmpty = false;
    let finishRetry: (go: boolean) => void = () => {};
    const firstRetry = new Promise<boolean>((resolve) => {
      finishRetry = resolve;
    });

    let finishClear: (proceed: boolean) => void = () => {};
    const hold = new Promise<boolean>((resolve) => {
      finishClear = resolve;
    });
    await page.route(
      (url) =>
        url.origin === origin &&
        url.pathname === "/admin/messages" &&
        url.searchParams.get("campaign") === campaign &&
        !url.searchParams.has("status"),
      async (route) => {
        const request = route.request();
        if (!isFlightNavigation(request)) {
          await route.continue();
          return;
        }
        const q = new URL(request.url()).searchParams.get("q");
        if (outcome === "same query retry" && q === oldQuery && !allowEmpty) {
          retryCount++;
          if (await firstRetry) await route.continue();
          else await route.abort();
          return;
        }
        if (outcome === "same query retry" && q === oldQuery) {
          retryCount++;
          await route.continue();
          return;
        }
        if (q !== null || allowEmpty) {
          if (allowEmpty && q === null) deleteCount++;
          await route.continue();
          return;
        }
        seenClear = true;
        if (await hold) await route.continue();
        else await route.abort();
      },
    );
    try {
      await page.getByRole("button", { name: /Remove filter Search:/ }).focus();
      await page.keyboard.press("Tab");
      await expect(clear).toBeFocused();
      await page.keyboard.press("Enter");
      await expect.poll(() => seenClear).toBe(true);
      await expect(search).toBeFocused();
      await expect(search).toHaveValue("");

      if (outcome === "same query retry") {
        await page.clock.runFor(2000);
        await expect(search).toHaveValue(oldQuery);
        await committed(oldQuery, "New");
        await expect(page.getByText("No messages match these filters")).toBeVisible();
        await search.fill("");
        await search.fill(oldQuery);
        await page.clock.runFor(300);
        await expect.poll(() => retryCount).toBe(1);
        // The first retry is still held. Deletion must supersede it.
        finishClear(false);
        allowEmpty = true;
        await search.fill("");
        await page.clock.runFor(300);
        await committed(null);
        expect(deleteCount).toBeGreaterThan(0);
        finishRetry(false);
        await expect(search).toHaveValue("");
        await expect(page.getByText("No messages match these filters")).toHaveCount(0);
        await search.fill(oldQuery);
        await page.clock.runFor(300);
        await committed(oldQuery);
        expect(retryCount).toBeGreaterThan(1);
        return;
      }

      await search.fill(typed);
      await page.clock.runFor(400);
      expect(typedRequests).toHaveLength(0);
      await expect(search).toHaveValue(typed);
      if (outcome === "settles") {
        finishClear(true);
        // Confirm URL and row state while the app clock is below the fallback.
        await committed(null);
        await expect(page.getByText("No messages match these filters")).toHaveCount(0);
      } else if (outcome === "status change") {
        await page.getByRole("button", { name: /Remove filter Status:/ }).click();
        await committed(oldQuery);
      } else {
        await page.clock.runFor(1601);
        await committed(oldQuery, "New");
      }
      await expect(search).toHaveValue(typed);
      expect(typedRequests).toHaveLength(0);
      await page.clock.runFor(301);
      await committed(typed);
      await expect(search).toHaveValue(typed);
      if (outcome !== "status change") await expect(search).toBeFocused();
      const firstRequest = typedRequests[0];
      if (!firstRequest) throw new Error("Expected a request for the newly typed search");
      for (const { url } of typedRequests) {
        expect(url.searchParams.get("campaign")).toBe(campaign);
        expect(url.searchParams.has("status")).toBe(false);
      }
      const firstFrom = firstRequest.from.searchParams;
      expect(firstFrom.get("campaign")).toBe(campaign);
      if (outcome === "settles") {
        expect(firstFrom.has("status")).toBe(false);
        expect(firstFrom.has("q")).toBe(false);
      } else if (outcome === "status change") {
        expect(firstFrom.has("status")).toBe(false);
        expect(firstFrom.get("q")).toBe(oldQuery);
      } else {
        expect(firstFrom.get("status")).toBe("New");
        expect(firstFrom.get("q")).toBe("__no_match__");
      }
    } finally {
      finishClear(false);
      finishRetry(false);
    }
  });
}
