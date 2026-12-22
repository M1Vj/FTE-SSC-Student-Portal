import { expect, test } from "@playwright/test";
import { fixturePublicBoardRepository } from "../../src/domain/public-board-fixture";
import { formatPublicDate } from "../../src/lib/public-format";
import { attendanceBreakdown } from "../../src/components/public/officers/attendance-breakdown";

test("fixture profiles preserve dated attendance, disclosure and reopening", async ({ page }) => {
  const board = await fixturePublicBoardRepository.getPublicBoard();
  if (board.state !== "ready") throw new Error("Expected fixture board");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/#officers");
  const card = page.locator("#officersRail .officer-card[data-index='0']");
  const personId = await card.getAttribute("data-officer-id");
  const records = board.publication.attendance.filter((row) => row.personId === personId);
  const meetings = board.publication.meetings;
  const breakdown = attendanceBreakdown(
    meetings.map((meeting) => records.find((record) => record.meetingId === meeting.id)?.status),
  );
  const labels = breakdown.categories
    .filter((category) => category.count > 0)
    .map((category) => `${category.label} ${category.count} · ${category.percentage}%`);
  await expect(card.locator(".attendance-label")).toHaveText(
    `${breakdown.categories[0].percentage}% present`,
  );
  await expect(card.locator(".attendance-legend > span")).toHaveText(labels);
  await card.locator(".officer-name-link").click();
  const dialog = page.locator("#profileDialog");
  const toggle = dialog.locator("#dialogMetricToggle");
  await expect(toggle).toBeEnabled();
  await expect(dialog.locator(".attendance-legend > span")).toHaveText(labels);
  await expect(dialog.locator("#dialogAttendanceCount")).toHaveText(
    `${meetings.length} held meetings`,
  );
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(dialog.locator("#attendancePanel")).toBeHidden();
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(dialog.locator("#metricCtaText")).toHaveText("Hide meeting log");
  await expect(dialog.locator("#attendanceList > li")).toHaveCount(meetings.length);
  for (const meeting of meetings) {
    const row = dialog.locator("#attendanceList > li").filter({
      has: page.getByText(meeting.id, { exact: true }),
    });
    await expect(row).toContainText(formatPublicDate(meeting.date));
    await expect(row.locator(".status-pill")).toHaveText(
      records.find((record) => record.meetingId === meeting.id)?.status ?? "Not recorded",
    );
  }
  await toggle.click();
  await expect(dialog.locator("#attendancePanel")).toBeHidden();
  await expect(dialog.locator("#metricCtaText")).toHaveText("Open meeting log");
  await dialog.locator("#dialogClose").click();
  await card.locator(".officer-name-link").click();
  await expect(toggle).toBeEnabled();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(dialog.locator("#attendanceList > li")).toHaveCount(meetings.length);
});
