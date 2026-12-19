import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { adminLogin } from "./helpers/admin-login.mjs";
import { attendanceNotice } from "../fixtures/attendance-privacy";
import type { AttendanceEvent } from "../../src/domain/event-attendance";

test.describe.configure({ mode: "serial" });
test.setTimeout(180_000);

const shotsEnv = process.env.FTE_ATTENDANCE_MOBILE_SHOTS;
const shots =
  shotsEnv && shotsEnv !== "1"
    ? shotsEnv
    : join(process.cwd(), "test-results", "attendance-mobile-shots");
const widths = [320, 393, 1440];
const endpoint = "/api/admin/event-attendance";
const headers = { Origin: "http://localhost:3002" };
const report: unknown[] = [];
const eventTitle = `Mobile sweep ${randomUUID().slice(0, 6)}`;

type Audit = {
  label: string;
  width: number;
  docOverflow: number;
  wrappedLabels: { text: string; lines: number; width: number }[];
  clipped: { text: string; overflowX: number; overflowY: number }[];
  rawIso: string[];
  sessionLines: string[];
};

let context: BrowserContext;
let admin: Page;
let event: AttendanceEvent;

async function audit(page: Page, label: string): Promise<Audit> {
  return page.evaluate(
    ({ label }) => {
      const roots = [
        document.querySelector(".admin-shell main"),
        document.querySelector("dialog.adm-dialog[open]"),
      ].filter((root): root is Element => Boolean(root));
      const within = (selector: string) =>
        roots.flatMap((root) => [...root.querySelectorAll<HTMLElement>(selector)]);
      const wrappedLabels: { text: string; lines: number; width: number }[] = [];
      const clipped: { text: string; overflowX: number; overflowY: number }[] = [];
      const controls = within("button, a, .adm-btn").filter(
        (el) => el.getBoundingClientRect().width > 0,
      );
      for (const el of controls) {
        const text = (el.textContent ?? "").replace(/\s+/g, " ").trim();
        const overflowX = el.scrollWidth - el.clientWidth;
        const overflowY = el.scrollHeight - el.clientHeight;
        if (overflowX > 1 || overflowY > 1) {
          clipped.push({ text: text.slice(0, 60), overflowX, overflowY });
        }
        if (!text || text.length > 80) continue;
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        const tops = new Set<number>();
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (!(node.textContent ?? "").trim()) continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          for (const rect of range.getClientRects()) {
            if (rect.width > 0 && rect.height > 0) tops.add(Math.round(rect.top));
          }
        }
        if (tops.size > 1) {
          wrappedLabels.push({
            text,
            lines: tops.size,
            width: Math.round(el.getBoundingClientRect().width),
          });
        }
      }
      const textOf = (el: Element) => (el.textContent ?? "").replace(/\s+/g, " ").trim();
      const rawIso = within("p, span, time, td, dt, dd")
        .map(textOf)
        .filter((text) => text.length < 120 && /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(text));
      const sessionLines = within(".ea-session-picker, .ea-session-editor, .ea-session")
        .map(textOf)
        .filter(Boolean);
      return {
        label,
        width: window.innerWidth,
        docOverflow: document.documentElement.scrollWidth - window.innerWidth,
        wrappedLabels,
        clipped,
        rawIso: [...new Set(rawIso)],
        sessionLines,
      };
    },
    { label },
  );
}

async function capture(page: Page, label: string) {
  const result = await audit(page, label);
  report.push(result);
  if (process.env.FTE_ATTENDANCE_MOBILE_SHOTS) {
    mkdirSync(shots, { recursive: true });
    await page.screenshot({ path: `${shots}/${label}.png`, fullPage: true });
    writeFileSync(`${shots}/report.json`, JSON.stringify(report, null, 2));
  }
  return result;
}

test("admin attendance keeps labels, controls and session times readable on phones", async ({
  browser,
}) => {
  context = await browser.newContext({ viewport: { width: 393, height: 900 } });
  admin = await context.newPage();
  await adminLogin(admin);

  const created = await admin.request.post(endpoint, {
    headers,
    data: {
      action: "save",
      event: {
        title: eventTitle,
        date: "2026-10-23",
        venue: "SSC Hall",
        description: "",
        status: "open",
        selfCheckIn: true,
        fields: ["name", "program", "year"],
        sessions: [
          {
            id: randomUUID(),
            title: "AM In",
            opensAt: "2026-10-23T00:00:00Z",
            closesAt: "2026-10-23T02:00:00Z",
          },
          {
            id: randomUUID(),
            title: "PM In",
            opensAt: "2026-10-23T05:00:00Z",
            closesAt: "2026-10-23T07:00:00Z",
          },
        ],
        roster: Array.from({ length: 4 }, (_, i) => ({
          studentId: `MB-${i}`,
          name: `Mobile Student ${i}`,
          program: "BSEd",
          year: "1",
        })),
        privacyNotice: attendanceNotice,
        registrationOpensAt: "2026-10-20T00:00:00Z",
        registrationClosesAt: "2026-10-23T02:00:00Z",
      },
    },
  });
  expect(created.ok()).toBe(true);
  event = (await created.json()).event;

  for (const width of widths) {
    await admin.setViewportSize({ width, height: 900 });
    await admin.goto("/admin/event-attendance");
    await expect(admin.getByRole("button", { name: "New attendance event" })).toBeVisible();
    const list = await capture(admin, `list-${width}`);
    expect(list.docOverflow, `list overflows at ${width}px`).toBeLessThanOrEqual(0);
    expect(list.wrappedLabels, `list button labels wrap at ${width}px`).toEqual([]);

    await admin.getByRole("button", { name: eventTitle }).click();
    await expect(admin.getByRole("tab", { name: "Attendees" })).toBeVisible();
    const rosterToolbar = admin
      .locator(".adm-page-toolbar")
      .filter({ has: admin.getByRole("search", { name: "Students", exact: true }) });
    const rosterFilter = rosterToolbar.getByRole("button", { name: "Filter", exact: true });
    await expect(rosterFilter.getByText("Filter", { exact: true })).toBeVisible();
    const detail = await capture(admin, `detail-${width}`);
    expect(detail.docOverflow, `detail overflows at ${width}px`).toBeLessThanOrEqual(0);
    expect(detail.wrappedLabels, `detail button labels wrap at ${width}px`).toEqual([]);
    expect(detail.clipped, `detail controls clip at ${width}px`).toEqual([]);
    expect(detail.rawIso, `detail shows raw ISO at ${width}px`).toEqual([]);
    await expect(admin.getByText("23 Oct 2026 · 8:00–10:00 AM").first()).toBeVisible();
    await expect(admin.getByRole("link", { name: /All attendance events/ }).first()).toBeVisible();
    const excusesLink = admin.getByRole("link", {
      name: "Excuses, rules and fines (0 waiting)",
    });
    await expect(excusesLink).toBeVisible();
    await expect(excusesLink).toHaveAttribute("aria-label", "Excuses, rules and fines (0 waiting)");
    await expect(excusesLink).toContainText("Excuses & fines");
    await expect(excusesLink.locator(".ea-waiting-badge")).toHaveCount(0);

    const backLink = admin.getByRole("link", { name: /All attendance events/ }).first();
    const eventCard = admin.locator(".ea-admin > .admin-kit-card").first();
    const newEventButton = admin.getByRole("button", { name: "New attendance event" });
    const [arrowLeft, newEventBox, backBox, cardBox] = await Promise.all([
      backLink.evaluate((el) => {
        const textNode = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode();
        if (!textNode) return Number.NaN;
        const range = document.createRange();
        range.selectNodeContents(textNode);
        return range.getBoundingClientRect().left;
      }),
      newEventButton.boundingBox(),
      backLink.boundingBox(),
      eventCard.boundingBox(),
    ]);
    if (backBox && cardBox && newEventBox) {
      // The toolbar's space-between only puts the button on the content edge while it wraps.
      if (Math.abs(newEventBox.x - cardBox.x) <= 1) {
        expect(
          Math.abs(arrowLeft - newEventBox.x),
          `back link arrow aligns with New attendance event at ${width}px`,
        ).toBeLessThanOrEqual(1);
      }
      expect(
        Math.abs(arrowLeft - cardBox.x),
        `back link arrow sits on the content edge at ${width}px`,
      ).toBeLessThanOrEqual(1);
      const gap = cardBox.y - (backBox.y + backBox.height);
      expect(gap, `back link sits 12px above the card at ${width}px`).toBeGreaterThanOrEqual(11);
      expect(gap, `back link sits 12px above the card at ${width}px`).toBeLessThanOrEqual(13);
    }

    const summaryLine = admin.locator("#attendance-session-summary");
    await expect(summaryLine).toBeVisible();
    const summaryMetrics = await summaryLine.evaluate((el) => ({
      overflow: el.scrollWidth - el.clientWidth,
      right: el.getBoundingClientRect().right,
    }));
    expect(summaryMetrics.overflow, `session summary overflows at ${width}px`).toBeLessThanOrEqual(
      1,
    );
    if (cardBox) {
      expect(
        summaryMetrics.right,
        `session summary stays inside the card at ${width}px`,
      ).toBeLessThanOrEqual(cardBox.x + cardBox.width + 1);
    }

    const searchField = admin.getByLabel("Search students");
    const filterButton = admin.getByRole("button", { name: "Filter", exact: true });
    const [summaryBox, searchBox, filterBox] = await Promise.all([
      summaryLine.boundingBox(),
      searchField.boundingBox(),
      filterButton.boundingBox(),
    ]);
    if (summaryBox && searchBox && filterBox) {
      expect(
        Math.abs(summaryBox.x - searchBox.x),
        `session summary aligns with the search field at ${width}px`,
      ).toBeLessThanOrEqual(1);
      expect(
        summaryBox.y - (filterBox.y + filterBox.height),
        `session summary sits 12px below the Filter button at ${width}px`,
      ).toBeGreaterThanOrEqual(10);
    }

    const sessionSelect = admin.getByLabel("Active session");
    const describedBy = await sessionSelect.getAttribute("aria-describedby");
    expect(describedBy, `session select hint is wired at ${width}px`).toBeTruthy();
    const sessionHint = admin.locator(`#${describedBy?.split(" ")[0]}`);
    await expect(sessionHint).toHaveText("23 Oct 2026 · 8:00–10:00 AM");

    for (const tab of [
      "Registrations",
      "Absentees",
      "Student summary",
      "Manual correction",
      "PIN",
    ]) {
      await admin.getByRole("tab", { name: tab }).click();
      await admin.waitForTimeout(200);
      const state = await capture(admin, `tab-${tab.toLowerCase().replace(/\s+/g, "-")}-${width}`);
      expect(state.docOverflow, `${tab} overflows at ${width}px`).toBeLessThanOrEqual(0);
      expect(state.wrappedLabels, `${tab} button labels wrap at ${width}px`).toEqual([]);
      expect(state.clipped, `${tab} controls clip at ${width}px`).toEqual([]);
    }

    const pinDialog = admin.getByRole("dialog");
    await expect(pinDialog).toBeVisible();
    await expect(pinDialog.getByRole("button", { name: "Close PIN display" })).toBeVisible();
    await expect(pinDialog.getByText("Session PIN display").first()).toBeVisible();
    const pinBox = await pinDialog.boundingBox();
    if (width < 560 && pinBox) {
      expect(pinBox.x, `PIN dialog gutter at ${width}px`).toBeGreaterThanOrEqual(15);
      expect(pinBox.x + pinBox.width, `PIN dialog gutter at ${width}px`).toBeLessThanOrEqual(
        width - 15,
      );
    }
    const pinState = await capture(admin, `pin-${width}`);
    expect(pinState.clipped, `PIN dialog controls clip at ${width}px`).toEqual([]);
    await admin.keyboard.press("Escape");
    await expect(admin.getByRole("dialog")).toHaveCount(0);

    await admin.getByRole("button", { name: "New attendance event" }).click();
    await expect(admin.getByRole("region", { name: "New attendance event" })).toBeVisible();
    const dialog = await capture(admin, `dialog-${width}`);
    expect(dialog.docOverflow, `new event dialog overflows at ${width}px`).toBeLessThanOrEqual(0);
    expect(dialog.wrappedLabels, `dialog button labels wrap at ${width}px`).toEqual([]);
    await admin.keyboard.press("Escape");

    await admin.goto(`/admin/event-attendance/${event.code}/scan`);
    await admin.waitForTimeout(400);
    const scan = await capture(admin, `scan-${width}`);
    expect(scan.docOverflow, `scanner overflows at ${width}px`).toBeLessThanOrEqual(0);
    expect(scan.wrappedLabels, `scanner button labels wrap at ${width}px`).toEqual([]);

    await admin.goto(`/admin/event-attendance/${event.code}/upgrade`);
    await admin.waitForTimeout(400);
    const upgrade = await capture(admin, `upgrade-${width}`);
    expect(upgrade.docOverflow, `upgrade overflows at ${width}px`).toBeLessThanOrEqual(0);
    expect(upgrade.wrappedLabels, `upgrade button labels wrap at ${width}px`).toEqual([]);
  }

  await context.close();
  context = await browser.newContext({
    viewport: { width: 393, height: 900 },
    colorScheme: "dark",
  });
  admin = await context.newPage();
  await adminLogin(admin);
  await admin.goto("/admin/event-attendance");
  await admin.getByRole("button", { name: eventTitle }).click();
  await expect(admin.getByRole("tab", { name: "Attendees" })).toBeVisible();
  const dark = await capture(admin, "detail-393-dark");
  expect(dark.docOverflow, "dark detail overflows at 393px").toBeLessThanOrEqual(0);
  expect(dark.wrappedLabels, "dark detail button labels wrap at 393px").toEqual([]);
  await expect(
    admin.getByRole("link", { name: "Excuses, rules and fines (0 waiting)" }),
  ).toBeVisible();
  await admin.getByRole("tab", { name: "PIN" }).click();
  const darkPin = admin.getByRole("dialog");
  await expect(darkPin.getByRole("button", { name: "Close PIN display" })).toBeVisible();
  const darkPinState = await capture(admin, "pin-393-dark");
  expect(darkPinState.clipped, "dark PIN dialog controls clip at 393px").toEqual([]);
  await admin.keyboard.press("Escape");

  if (process.env.FTE_ATTENDANCE_MOBILE_SHOTS) {
    mkdirSync(shots, { recursive: true });
    writeFileSync(`${shots}/report.json`, JSON.stringify(report, null, 2));
  }
  await context.close();
});
