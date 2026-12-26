import { randomUUID } from "node:crypto";
import { expect, test as base, type Page } from "@playwright/test";
import { adminLogin, assertSandbox, sandboxOrigin } from "./helpers/admin-login.mjs";

type Meeting = { title: string; room: string; href: string };

async function findOwnedMeeting(page: Page, title: string) {
  const query = new URLSearchParams({ when: "all", q: title });
  await page.goto(`${sandboxOrigin}/admin/meetings?${query}`);
  await expect(page.locator(".meetings-view[data-ready='true']")).toBeVisible();
  const link = page.getByRole("link", { name: `Open details for ${title}`, exact: true });
  await expect(link).toHaveCount(1);
  const url = new URL((await link.getAttribute("href"))!, sandboxOrigin);
  expect(url.origin).toBe(sandboxOrigin);
  expect(url.pathname).toBe("/admin/meetings");
  const id = url.searchParams.get("meeting");
  expect(id).toMatch(/^MEET-\d{4}-\d+$/);
  return `/admin/meetings?${new URLSearchParams({ meeting: id! })}`;
}

const test = base.extend<{ meeting: Meeting }>({
  meeting: [
    async ({ page, context, baseURL }, runWithMeeting) => {
      expect(baseURL).toBe(sandboxOrigin);
      await context.route("**/*", (route) =>
        new URL(route.request().url()).origin === sandboxOrigin
          ? route.fallback()
          : route.abort("blockedbyclient"),
      );
      await page.addInitScript(() => localStorage.setItem("fte-admin-meetings-view", "list"));
      // Verifies loopback, no Supabase, fixture settings and clearance isolation before login.
      expect(await adminLogin(page, sandboxOrigin)).toBe(true);
      const tag = randomUUID();
      const title = `Dashboard link test ${tag}`;
      const room = `Practice room ${tag}`;
      await page.goto(`${sandboxOrigin}/admin/meetings`);
      await expect(page.locator(".meetings-view[data-ready='true']")).toBeVisible();
      await page.getByRole("button", { name: "Schedule meeting", exact: true }).first().click();
      const form = page.getByRole("dialog", { name: "Schedule meeting", exact: true });
      await form.locator("#meeting-title").fill(title);
      await form.locator("#meeting-location").fill(room);
      // The form supplies today's Manila date. New sandbox rows come first on a date tie.
      const date = form.locator("#meeting-date");
      await expect(date).toHaveAttribute("min", /^\d{4}-\d{2}-\d{2}$/);
      await date.fill((await date.getAttribute("min"))!);
      let href: string | undefined;
      try {
        await form.getByRole("button", { name: "Schedule meeting", exact: true }).click();
        await expect(form).toBeHidden();
        // Get the ID from the meetings register, not from the dashboard under test.
        href = await findOwnedMeeting(page, title);
        await runWithMeeting({ title, room, href });
      } finally {
        // Reconcile even if the original save's response was lost. Never repeat the save.
        await assertSandbox(sandboxOrigin);
        const cleanup = await context.newPage();
        try {
          const saved = await findOwnedMeeting(cleanup, title);
          if (href) expect(saved).toBe(href);
          await cleanup.goto(sandboxOrigin + saved);
          const details = cleanup.getByRole("dialog", { name: title, exact: true });
          await expect(details.locator("#meeting-detail-location")).toHaveValue(room);
          await details.getByRole("button", { name: "Delete", exact: true }).click();
          const trash = cleanup.getByRole("dialog", {
            name: `Move “${title}” to Trash?`,
            exact: true,
          });
          await expect(trash.locator("code")).toHaveText(title);
          await trash
            .getByLabel("Reason (at least 10 characters)")
            .fill("Remove this fictional test meeting.");
          await trash.getByRole("textbox", { name: /^Type .* to confirm$/ }).fill(title);
          await trash.getByRole("button", { name: "Move to Trash", exact: true }).click();
          await expect(trash).toBeHidden();
          await cleanup.goto(sandboxOrigin + saved);
          await expect(cleanup.locator(".meetings-view[data-ready='true']")).toBeVisible();
          await expect(cleanup.getByRole("dialog", { name: title, exact: true })).toHaveCount(0);
        } finally {
          await cleanup.close();
        }
      }
    },
    { timeout: 120_000 },
  ],
});

test.use({ serviceWorkers: "block" });

test("an officer opens the right upcoming meeting from the dashboard and can return", async ({
  page,
  meeting,
}) => {
  await page.goto(`${sandboxOrigin}/admin`);
  const card = page.getByRole("region", { name: "Next meetings", exact: true });
  const link = card.getByRole("link", { name: new RegExp(meeting.title) });
  await expect(link).toHaveAccessibleName(new RegExp(meeting.room + "$"));
  await expect(link).toHaveAttribute("href", meeting.href);
  await link.focus();
  await expect(link).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(sandboxOrigin + meeting.href);
  const details = page.getByRole("dialog", { name: meeting.title, exact: true });
  await expect(details.locator("#meeting-detail-location")).toHaveValue(meeting.room);
  await details.getByRole("button", { name: "Close", exact: true }).click();
  await expect(details).toBeHidden();
  await expect(page).toHaveURL(sandboxOrigin + "/admin/meetings");
  await page.goBack();
  await expect(page).toHaveURL(sandboxOrigin + "/admin");
  await expect(page.locator("#admin-page-title")).toBeFocused();
  await expect(link).toBeVisible();
  await card.getByRole("link", { name: "All meetings", exact: true }).click();
  await expect(page).toHaveURL(sandboxOrigin + "/admin/meetings");
  await expect(page.getByRole("searchbox", { name: "Search meetings" })).toBeVisible();
});
