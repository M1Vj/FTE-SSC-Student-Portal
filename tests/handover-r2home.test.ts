import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import HomePage from "../app/(site)/(public)/page";
import { SamplePreviewProvider } from "@/components/ui/sample-preview";
import {
  CURRENT_TERM_SLUG,
  fixturePublicBoardRepository,
  HISTORICAL_TERM_SLUG,
} from "@/domain/public-board-fixture";
import { DEFAULT_SITE_SETTINGS } from "@/domain/site-settings";

const reads = vi.hoisted(() => ({
  board: vi.fn(),
  services: vi.fn(),
  settings: vi.fn(),
  uploads: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ prefetch: vi.fn() }) }));
vi.mock("@/domain/supabase-board-repository", () => ({
  getPublicBoardWithSettings: reads.board,
  publicBoardRepository: {
    getPublishedTerms: () => fixturePublicBoardRepository.getPublishedTerms(),
  },
}));
vi.mock("@/components/public/public-site-settings", () => ({
  getRenderedSiteSettings: reads.settings,
}));
vi.mock("@/server/public/student-services", () => ({ studentServices: reads.services }));
vi.mock("@/server/admin/document-uploads", () => ({ publicUploadedDocuments: reads.uploads }));

const settings = { ...DEFAULT_SITE_SETTINGS, sections: ["hero", "services", "documents"] };
const services = {
  showPayments: true,
  showAttendance: true,
  paymentOpen: true,
  attendanceHref: null,
};
beforeEach(async () => {
  vi.clearAllMocks();
  const board = await fixturePublicBoardRepository.getPublicBoard(HISTORICAL_TERM_SLUG);
  if (board.state !== "ready") throw Error("Missing historical board");
  reads.board.mockResolvedValue({
    board: {
      ...board,
      publication: {
        ...board.publication,
        events: [],
        records: [],
        reports: [],
        financeDocuments: [],
        expenses: [],
      },
    },
  });
  reads.settings.mockResolvedValue(settings);
  reads.services.mockResolvedValue(services);
  reads.uploads.mockResolvedValue([]);
});

async function home() {
  const page = await HomePage({ params: Promise.resolve({ term: HISTORICAL_TERM_SLUG }) });
  const html = renderToStaticMarkup(createElement(SamplePreviewProvider, null, page));
  return { html, hero: html.split('id="hero"')[1]!.split("</section>")[0] };
}

it("keeps service links and an empty Events index in the selected semester's hero", async () => {
  const { hero, html } = await home();
  expect(hero).toContain(`href="/events?term=${HISTORICAL_TERM_SLUG}"`);
  expect(hero).toContain(`href="/attendance?term=${HISTORICAL_TERM_SLUG}"`);
  expect(hero).toContain('href="/pay"');
  expect(hero).toContain("Pay fees");
  expect(hero).toContain('href="/pay/status"');
  expect(hero).not.toContain("carousel");
  expect(html).toContain("PAY code and student ID");
});

it("offers status without promising open payments when discovery cannot confirm them", async () => {
  reads.services.mockResolvedValue({ ...services, paymentOpen: false, showAttendance: false });
  const { hero, html } = await home();
  expect(hero).toContain("Fee collections");
  expect(hero).toContain('href="/pay/status"');
  expect(hero).not.toMatch(/Pay fees|attendance/i);
  expect(html).toContain("PAY code and student ID");
  expect(html).not.toContain("No open");
});

it("distinguishes a failed collection list from payment lookup in the hero and services", async () => {
  reads.services.mockResolvedValue({
    ...services,
    paymentOpen: false,
    paymentAvailability: "unknown",
    showAttendance: false,
  });
  const { hero, html } = await home();
  expect(hero).toMatch(/href="\/pay"[^>]*>Fee collections unavailable<\/a>/);
  expect(hero).toMatch(/href="\/pay\/status"[^>]*>Payment status<\/a>/);
  expect(html).toContain("PAY code and student ID");
  expect(html).not.toMatch(/Payment status unavailable|Pay fees|event pass/i);
});

it("respects each visibility switch and omits disabled services entirely", async () => {
  reads.services.mockResolvedValue({ ...services, showPayments: false });
  reads.settings.mockResolvedValue({ ...settings, showEvents: false });
  const { hero } = await home();
  expect(hero).toContain('href="/attendance?');
  expect(hero).not.toMatch(/href="\/(pay|events)/);
  reads.settings.mockResolvedValue({ ...settings, sections: ["hero"], showEvents: false });
  expect((await home()).hero).not.toContain("<a ");
  expect(reads.services).toHaveBeenCalledTimes(1);
});

it("retains alternate semester recovery when the last source of meeting records fails", async () => {
  reads.uploads.mockRejectedValueOnce(Error("internal read failure"));
  const { html } = await home();
  expect(html).toContain("Meeting uploads are temporarily unavailable");
  expect(html).toContain(`href="/?term=${CURRENT_TERM_SLUG}#records"`);
  expect(html).toContain(`name="term" value="${HISTORICAL_TERM_SLUG}"`);
  expect(html).not.toMatch(/internal read failure|No documents in this list/);
  expect((await home()).html).not.toContain("Meeting uploads are temporarily unavailable");
});

it("never routes to an archived semester or exposes an unpublished event", async () => {
  const board = await fixturePublicBoardRepository.getPublicBoard(HISTORICAL_TERM_SLUG);
  if (board.state !== "ready") throw Error("Missing historical board");
  reads.board.mockResolvedValueOnce({
    board: {
      ...board,
      terms: [
        board.term,
        { ...board.term, id: "hidden", slug: "hidden", publicationStatus: "archived" },
      ],
      publication: {
        ...board.publication,
        events: [{ id: "hidden", title: "Draft event", published: false }],
      },
    },
  });
  reads.uploads.mockRejectedValueOnce(Error("unavailable"));
  const { html } = await home();
  expect(html).toContain("Meeting uploads are temporarily unavailable");
  expect(html).toContain(`href="/events?term=${HISTORICAL_TERM_SLUG}"`);
  expect(html).not.toMatch(/term=hidden|Browse documents for|Draft event/);
  expect(reads.services).toHaveBeenCalledWith(settings, []);
});
