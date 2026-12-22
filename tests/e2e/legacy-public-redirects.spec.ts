import { expect, test } from "@playwright/test";

import { assertSandbox, sandboxOrigin } from "./helpers/admin-login.mjs";

const HISTORICAL_TERM = "ay-2025-2026-second-semester";
const legacyRoutes = [
  ["/funds", "funds"],
  ["/records", "records"],
  ["/reports", "reports"],
  ["/board-team", "officers"],
  // D5: /feedback is no longer a legacy redirect; it renders the inline
  // suggestions & feedback entry (heading + open-dialog CTA).
] as const;

test("legacy public routes preserve the selected term and land on the current board section", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 6 });
  for (const [pathname, section] of legacyRoutes) {
    const source = `${pathname}?term=${HISTORICAL_TERM}`;

    await page.goto(source);
    const targetId = section === "records" || section === "reports" ? "documents" : section;
    const target = page.locator(`#${targetId}`).first();
    await expect(target).toBeVisible();
    await expect
      .poll(
        () =>
          target.evaluate((element) => {
            const box = element.getBoundingClientRect();
            return box.bottom > 76 && box.top < window.innerHeight;
          }),
        { timeout: 30_000 },
      )
      .toBe(true);
    await expect(page).toHaveURL(new RegExp(`\\?term=${HISTORICAL_TERM}#${section}$`, "u"));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);

    const alignment = await page.evaluate((sectionId) => {
      const target = document.getElementById(sectionId);
      const header = document.querySelector("header.public-site-header");
      if (!target || !header) return null;
      return {
        scrollY: window.scrollY,
        targetTop: target.getBoundingClientRect().top,
        headerBottom: header.getBoundingClientRect().bottom,
      };
    }, targetId);
    expect(alignment).not.toBeNull();
    expect(alignment?.scrollY).toBeGreaterThan(0);
    expect(alignment?.targetTop).toBeGreaterThanOrEqual((alignment?.headerBottom ?? 0) - 2);
  }
  await cdp.detach();
});

test("legacy Records preserves duplicate and explicit empty publication selections", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await assertSandbox();
  const health = await page.request.get(`${sandboxOrigin}/api/health`, { maxRedirects: 0 });
  expect(health.ok()).toBe(true);
  expect(await health.json()).toMatchObject({ publicDataMode: "sandbox" });
  await page.emulateMedia({ reducedMotion: "reduce" });

  await page.goto(`/records?term=${HISTORICAL_TERM}&term=${HISTORICAL_TERM}`);
  await expect(page).toHaveURL((url) => {
    const terms = url.searchParams.getAll("term");
    return (
      url.pathname === "/" &&
      url.hash === "#records" &&
      terms.length === 2 &&
      terms.every((term) => term === HISTORICAL_TERM)
    );
  });
  await expect(
    page.getByRole("status").filter({
      hasText:
        "That link names more than one semester. You’re seeing the one shown at the top of the page.",
    }),
  ).toBeVisible({ timeout: 15_000 });
  await expect(page.locator("#hero")).toHaveAttribute("data-term", "ay-2026-2027-first-semester", {
    timeout: 15_000,
  });
  const documents = page.locator("#documents").first();
  await expect(documents).toBeVisible();
  await expect
    .poll(
      () =>
        documents.evaluate((element) => {
          const header = document.querySelector("header.public-site-header");
          if (!header) return false;
          const { top, bottom } = element.getBoundingClientRect();
          return (
            window.scrollY > 0 &&
            top >= header.getBoundingClientRect().bottom - 2 &&
            bottom > 0 &&
            top < innerHeight
          );
        }),
      { timeout: 15_000 },
    )
    .toBe(true);

  for (const path of ["/?term=", "/records?term="]) {
    await page.goto(path);
    await expect(page).toHaveURL((url) => {
      const terms = url.searchParams.getAll("term");
      return (
        url.pathname === "/" &&
        url.hash === (path.startsWith("/records") ? "#records" : "") &&
        terms.length === 1 &&
        terms[0] === ""
      );
    });
    await expect(
      page.getByRole("heading", { name: "We can’t find that page.", exact: true }),
    ).toBeVisible({ timeout: 15_000 });
  }
});

test("projects route opens the selected term's dedicated index", async ({ page }) => {
  await page.goto(`/projects?term=${HISTORICAL_TERM}`);

  await expect(page).toHaveURL(new RegExp(`/projects\\?term=${HISTORICAL_TERM}$`, "u"));
  await expect(page.getByRole("heading", { name: "Projects", exact: true })).toBeVisible();
  await expect(page.locator(".all-projects-heading span")).toHaveText(
    "Second Semester · AY 2025–26",
  );

  const projectStory = page.getByRole("link", { name: /Read the project story for/ }).first();
  await expect(projectStory).toBeVisible();
  await expect(projectStory).toHaveAttribute(
    "href",
    new RegExp(`^/projects/[^?]+\\?term=${HISTORICAL_TERM}$`, "u"),
  );

  await expect(
    page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Home" }),
  ).toHaveAttribute("href", `/?term=${HISTORICAL_TERM}`);
});

test("a public hash waits for a section that streams after five seconds", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.locator('[data-public-shell-ready="true"]')).toBeVisible();
  const completed = page
    .locator("#projects")
    .getByRole("button", { name: "Completed", exact: true });
  await completed.click();
  await expect(completed).toHaveAttribute("aria-pressed", "true");
  await page.evaluate(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
    const section = document.getElementById("projects")!;
    const placeholder = document.createElement("div");
    placeholder.style.height = `${section.getBoundingClientRect().height}px`;
    section.replaceWith(placeholder);
    history.replaceState(history.state, "", "#projects");
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    setTimeout(() => placeholder.replaceWith(section), 6500);
  });
  await expect
    .poll(
      async () => {
        const alignment = await page.locator("#projects").evaluate((section) => ({
          top: section.getBoundingClientRect().top,
          header: document.querySelector(".public-site-header")!.getBoundingClientRect().bottom,
        }));
        return alignment.top >= alignment.header && alignment.top <= alignment.header + 8;
      },
      { timeout: 15_000 },
    )
    .toBe(true);
  await page.addStyleTag({ content: "html, body, main { overflow-anchor: none; }" });
  await page.evaluate(() => {
    const lateContent = document.createElement("div");
    lateContent.style.height = "200px";
    document.getElementById("projects")!.before(lateContent);
  });
  await expect
    .poll(() =>
      page.locator("#projects").evaluate((section) => {
        const top = section.getBoundingClientRect().top;
        const header = document
          .querySelector(".public-site-header")!
          .getBoundingClientRect().bottom;
        return top >= header && top <= header + 8;
      }),
    )
    .toBe(true);
});

test("root hash changes and history traversal re-align sections below the sticky header", async ({
  page,
}) => {
  await page.goto(`/?term=${HISTORICAL_TERM}#projects`);
  // The bootstrap temporarily removes the initial hash while fonts and the
  // page-enter animation settle. Start the next navigation after its restore.
  await expect(page).toHaveURL(new RegExp(`#projects$`, "u"));

  const projects = page.locator("#projects");
  await expect(projects).toBeVisible();
  await expect
    .poll(() => projects.evaluate((element) => element.getBoundingClientRect().top))
    .toBeGreaterThan(40);

  await page.evaluate(() => {
    window.scrollTo({ top: 0, behavior: "auto" });
    window.location.hash = "reports";
  });

  const reports = page.locator("#documents");
  await expect(page).toHaveURL(new RegExp(`#reports$`, "u"));
  await expect(reports).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const target = document.getElementById("documents");
        const header = document.querySelector("header.public-site-header");
        return target && header
          ? target.getBoundingClientRect().top - header.getBoundingClientRect().bottom
          : null;
      }),
    )
    .toBeGreaterThanOrEqual(-2);

  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`#projects$`, "u"));
  await expect
    .poll(() =>
      page.evaluate(() => {
        const target = document.getElementById("projects");
        const header = document.querySelector("header.public-site-header");
        return target && header
          ? target.getBoundingClientRect().top - header.getBoundingClientRect().bottom
          : null;
      }),
    )
    .toBeGreaterThanOrEqual(-2);
});
