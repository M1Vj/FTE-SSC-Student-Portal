import { expect, test } from "@playwright/test";

const term = "ay-2026-2027-first-semester";
const unmatched = "e2e-no-matching-project-446ba9";

for (const width of [320, 1280]) {
  test(`browser Back restores a filtered project list at ${width}px without sharing the query`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 740 });
    await page.goto(`/projects?term=${term}`);
    const originalUrl = page.url();
    const search = page.getByRole("searchbox", { name: "Search all projects" });
    const completed = page.getByRole("button", { name: /^Completed projects/ });
    await completed.click();
    await search.fill("Basa");
    const cards = page.locator(".all-projects-card");
    await expect(cards).toHaveCount(1);
    await cards.getByRole("link", { name: /Read the project story/ }).click();
    await expect(page).toHaveURL(new RegExp(`/projects/project-basa\\?term=${term}$`));
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/Basa/i);
    await page.goBack();
    await expect(page).toHaveURL(originalUrl);
    await expect(search).toHaveValue("Basa");
    await expect(completed).toHaveAttribute("aria-pressed", "true");
    await expect(cards).toHaveCount(1);
    await search.fill(unmatched);
    await page.getByRole("button", { name: "Reset filters", exact: true }).click();
    await expect(search).toHaveValue("");
    await page.reload();
    await expect(search).toHaveValue("");
    await expect(completed).toHaveAttribute("aria-pressed", "false");
  });
}

const surfaces = [
  {
    name: "Projects index",
    href: `/projects?term=${term}`,
    scope: ".all-projects-page",
    searchLabel: "Search all projects",
    statusName: /^Ongoing projects/,
    allName: /^All projects/,
    card: ".all-projects-card",
    emptyCopy: "No projects match these filters.",
    live: "[data-project-results]",
    populatedStatus: /^Showing \d+ of \d+ projects/,
  },
  {
    name: "home Projects section",
    href: `/?term=${term}#projects`,
    scope: "#projects",
    searchLabel: "Search projects",
    clearSearchLabel: "Clear project search",
    statusName: /^Ongoing$/,
    allName: /^All$/,
    card: ".project-showcase-card[data-active='true']:not([aria-hidden])",
    emptyCopy: "No matching projects.",
    live: "[data-project-status]",
    populatedStatus: /^Project \d+ of \d+$/,
  },
] as const;

for (const surface of surfaces) {
  test(`${surface.name} recovers from a search with no results`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(surface.href);

    const region = page.locator(surface.scope);
    const search = region.getByRole("searchbox", { name: surface.searchLabel, exact: true });
    const cards = region.locator(surface.card);
    const reset = region.getByRole("button", { name: "Reset filters", exact: true });

    const statusMessages = region.locator('[role="status"], [aria-live="polite"]');
    const live = region.locator(surface.live).and(statusMessages);
    await expect(cards.first()).toBeVisible();
    await expect(reset).toHaveCount(0);
    await expect(live).toHaveText(surface.populatedStatus);
    const liveNode = await live.elementHandle();
    const firstTitle = await cards.first().getByRole("heading").innerText();

    const status = region.getByRole("button", { name: surface.statusName });
    const all = region.getByRole("button", { name: surface.allName });
    await status.click();
    await expect(status).toHaveAttribute("aria-pressed", "true");
    await expect(cards.first()).toBeVisible();
    await expect(cards.first()).toHaveAttribute("data-status", "ongoing");

    await search.fill(unmatched);
    await expect(cards).toHaveCount(0);
    await expect(region.getByText(surface.emptyCopy, { exact: true })).toBeVisible();
    await expect(statusMessages).toHaveCount(1);
    await expect(live).toHaveText(surface.emptyCopy);
    expect(await live.evaluate((node, initial) => node === initial, liveNode)).toBe(true);
    await expect(live.getByRole("button")).toHaveCount(0);
    await expect(region.getByText("Project 0 of 0", { exact: true })).toHaveCount(0);
    await expect(region.getByText("No projects are listed for this semester yet.")).toHaveCount(0);
    await expect(reset).toBeVisible();

    await expect(search).toBeFocused();
    if ("clearSearchLabel" in surface) {
      await page.keyboard.press("Tab");
      await expect(
        region.getByRole("button", { name: surface.clearSearchLabel, exact: true }),
      ).toBeFocused();
    }
    await page.keyboard.press("Tab");
    await expect(reset).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(search).toHaveValue("");
    await expect(search).toBeFocused();
    await expect(all).toHaveAttribute("aria-pressed", "true");
    await expect(status).toHaveAttribute("aria-pressed", "false");
    await expect(live).toHaveText(surface.populatedStatus);
    expect(await live.evaluate((node, initial) => node === initial, liveNode)).toBe(true);
    await liveNode.dispose();
    await expect(cards.first().getByRole("heading")).toHaveText(firstTitle);
    await expect(reset).toHaveCount(0);
  });
}

const publicSummaries = [
  "Three reading corners now support peer-led learning activities.",
  "A staged refresh of teaching-lab workstations and safety materials.",
];
const visibleStory = [
  "Organize donated and purchased learning materials",
  "Learning materials cataloguing",
];
const hiddenStory = [
  "Refresh 12 shared workstations",
  "Workstation refresh",
  "Safety signage review",
];

for (const variant of ["HTML", "Flight"] as const) {
  test(`project cards limit public response data in ${variant}`, async ({ request }) => {
    const readResponse = async (path: string, requestedTerm = term) => {
      const target = `${path}?term=${requestedTerm}`;
      const headers = variant === "Flight" ? { RSC: "1" } : undefined;
      let response = await request.get(target, { headers, maxRedirects: 0 });
      const original = new URL(response.url());
      expect(original.pathname + original.search).toBe(target);
      let expectedUrl = original.href;
      if (variant === "Flight" && response.status() === 307) {
        // Next's direct Flight request can redirect to the term-scoped rewrite.
        // Follow only that exact destination, with no further redirects.
        expect(await response.text()).toBe("");
        const destination = new URL(response.headers().location ?? "", original);
        const termRoute = `/publication/${encodeURIComponent(requestedTerm)}${path === "/" ? "" : path}`;
        expect(destination.href).toBe(new URL(`${termRoute}?_rsc`, original).href);
        expectedUrl = destination.href;
        response = await request.get(destination.href, { headers, maxRedirects: 0 });
      }
      expect(response.status()).toBe(200);
      expect(response.url()).toBe(expectedUrl);
      expect(response.headers()["content-type"]).toMatch(
        variant === "Flight" ? /^text\/x-component(?:\s*;|$)/i : /^text\/html(?:\s*;|$)/i,
      );
      return response.text();
    };
    for (const list of ["/", "/projects"]) {
      const raw = await readResponse(list);
      for (const summary of publicSummaries) expect(raw).toContain(summary);
      for (const detail of [...visibleStory, ...hiddenStory]) expect(raw).not.toContain(detail);
    }

    const readableStory = await readResponse("/projects/project-basa");
    expect(readableStory).toContain("data-project-story-page");
    expect(readableStory).toContain(visibleStory[0]);
    if (variant === "HTML") expect(readableStory).toContain(`data-term="${term}"`);
    const withheldStory = await readResponse("/projects/teaching-laboratory-revitalization");
    expect(withheldStory).toContain("Details not yet public");
    for (const detail of hiddenStory) expect(withheldStory).not.toContain(detail);

    const historicalTerm = "ay-2025-2026-second-semester";
    const historicalStory = await readResponse("/projects/peer-tutoring-circles", historicalTerm);
    expect(historicalStory).toContain("A peer-led tutoring series for education majors");
    if (variant === "HTML") expect(historicalStory).toContain(`data-term="${historicalTerm}"`);
  });
}
