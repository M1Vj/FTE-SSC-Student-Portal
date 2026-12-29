import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const reads = vi.hoisted(() => ({
  board: vi.fn(),
  publicBoard: vi.fn(),
  publicEvents: vi.fn(),
  links: vi.fn(),
  safeAttendance: vi.fn(),
  settings: vi.fn(),
  navigation: { showPayments: true, showAttendance: true },
  pathname: "/attendance",
}));
vi.mock("@/components/public/event-context", () => ({ resolveEventBoard: reads.board }));
vi.mock("@/domain/supabase-board-repository", () => ({
  publicBoardRepository: {
    getPublicBoard: reads.publicBoard,
    getPublicEvents: reads.publicEvents,
  },
}));
vi.mock("@/server/admin/get-store", () => ({ getWriteCapability: () => ({ mode: "live" }) }));
vi.mock("@/lib/supabase/env", () => ({ canUsePublicFixtures: () => false }));
vi.mock("@/server/event-attendance/store", () => ({ listPublicAttendanceLinks: reads.links }));
vi.mock("@/server/event-attendance/public-metadata", () => ({
  cachedPublicAttendance: reads.safeAttendance,
  cachedPublicAttendanceLinks: reads.links,
}));
vi.mock("@/components/public/public-site-settings", () => ({
  getRenderedSiteSettings: reads.settings,
}));
vi.mock("@/components/public/intent-link", () => ({ default: "a" }));
vi.mock("next/navigation", () => ({ usePathname: () => reads.pathname }));
vi.mock("@/components/public/public-copy", () => ({
  usePublicCopy: () => reads.navigation,
}));
vi.mock("../app/(site)/(public)/layout", () => ({
  default: ({ children }: { children?: import("react").ReactNode }) =>
    createElement("main", { "data-public-shell": true }, children),
}));

import AttendancePage from "../app/(site)/(public-attendance)/attendance/page";
import PaymentLayout, { metadata as paymentMetadata } from "../app/(site)/pay/layout";
import AttendanceLayout from "../app/(site)/attend/layout";
import { PublicServiceLinks } from "@/components/public/public-service-links";
import { PublicServiceFrame } from "@/components/public/public-service-frame";

const { resolveEventBoard } = await vi.importActual<
  typeof import("@/components/public/event-context")
>("@/components/public/event-context");

const code = "a".repeat(32);
const published = { id: "published", title: "Public assembly", published: true };
const link = {
  code,
  publicEventId: "published",
  status: "open",
  registrationOpensAt: "2020-01-01T00:00:00Z",
  registrationClosesAt: "2099-01-01T00:00:00Z",
};
beforeEach(() => {
  vi.resetAllMocks();
  reads.pathname = "/attendance";
  reads.navigation = { showPayments: true, showAttendance: true };
  reads.settings.mockResolvedValue({ showAttendance: true });
  reads.board.mockImplementation(resolveEventBoard);
  reads.publicEvents.mockResolvedValue({
    state: "ready",
    term: { slug: "current" },
    publication: { events: [published] },
  });
  reads.links.mockResolvedValue([link]);
  reads.safeAttendance.mockResolvedValue(null);
});
const html = async () => renderToStaticMarkup(await AttendancePage({}));

describe("public attendance discovery", () => {
  it.each([
    ["historical", "historical", undefined],
    ["current", "current", undefined],
    [undefined, "current", undefined],
    [
      "unknown",
      "current",
      "The requested publication is not available. Showing the header selection.",
    ],
    [
      ["historical", "current"],
      "current",
      "Multiple publication selections were provided. Showing the header selection.",
    ],
    [
      ["historical", "historical"],
      "current",
      "Multiple publication selections were provided. Showing the header selection.",
    ],
  ] as const)(
    "resolves query %j through the real resolver to the %s publication",
    async (term, selected, notice) => {
      const historicalCode = "h".repeat(32);
      reads.publicEvents.mockImplementation(async (requested?: string) => {
        const slug = requested === "historical" ? "historical" : "current";
        return {
          state: "ready",
          term: { slug, isCurrent: slug === "current", publicationStatus: "published" },
          requestedTermFound:
            requested === undefined || requested === "historical" || requested === "current",
          publication: { events: [{ ...published, id: slug, title: `${slug} assembly` }] },
        };
      });
      reads.links.mockResolvedValue([
        { ...link, publicEventId: "current" },
        { ...link, publicEventId: "historical", code: historicalCode },
      ]);
      const query: Record<string, string | string[] | undefined> =
        term === undefined ? {} : { term: typeof term === "string" ? term : [...term] };
      const result = renderToStaticMarkup(
        await AttendancePage({ searchParams: Promise.resolve(query) }),
      );
      expect(result).toContain(`${selected} assembly`);
      expect(result).toContain(
        selected === "historical" ? 'href="/?term=historical">Home</a>' : 'href="/">Home</a>',
      );
      expect(result).toContain(`/attend/${selected === "historical" ? historicalCode : code}`);
      expect(result).not.toContain(`/attend/${selected === "historical" ? code : historicalCode}`);
      if (notice) expect(result).toContain(notice);
      else expect(result).not.toContain("Showing the header selection.");
      expect(reads.board).toHaveBeenCalledExactlyOnceWith(query);
      expect(reads.publicEvents).toHaveBeenCalledExactlyOnceWith(
        typeof term === "string" ? term : undefined,
      );
      expect(reads.publicBoard).not.toHaveBeenCalled();
    },
  );
  it("links only published, explicitly associated events with open registration", async () => {
    reads.links.mockResolvedValue([
      link,
      { ...link, code: "b".repeat(32), publicEventId: "private" },
      { ...link, code: "c".repeat(32), status: "draft" },
      { ...link, code: "d".repeat(32), status: "closed" },
      { ...link, code: "e".repeat(32), registrationOpensAt: "2098-01-01T00:00:00Z" },
    ]);
    const result = await html();
    expect(result).toContain(`/attend/${code}`);
    for (const letter of ["b", "c", "d", "e"]) expect(result).not.toContain(letter.repeat(32));
    expect(result).toContain("Public assembly");
  });
  it("does not expose explicitly unpublished public event records", async () => {
    reads.board.mockResolvedValue({
      board: { state: "ready", publication: { events: [{ ...published, published: false }] } },
    });
    expect(await html()).not.toContain(`/attend/${code}`);
  });
  it("renders an ordinary page and helpful empty state when registration is closed", async () => {
    reads.links.mockResolvedValue([{ ...link, status: "closed" }]);
    const result = await html();
    expect(result).toContain("<h1>Attendance</h1>");
    expect(result).toContain("No attendance or excuse forms open");
    expect(result).not.toContain(`/attend/${code}`);
  });
  it("distinguishes closed forms from available attendance records", async () => {
    const past = new Date(Date.now() - 60_000).toISOString();
    reads.links.mockResolvedValue([{ ...link, status: "closed", registrationClosesAt: past }]);
    reads.safeAttendance.mockResolvedValue({
      code,
      status: "closed",
      registrationClosesAt: past,
      sessions: [{ opensAt: past, closesAt: past }],
      excuseDeadline: past,
    });
    const result = await html();
    expect(result).toContain("No attendance or excuse forms open");
    expect(result).toContain("Check attendance or excuse status");
    expect(result).toContain(`href="/attend/${code}?mode=registration"`);
    expect(result).not.toContain("Attendance and excuses");
  });
  it.each([
    ["PIN", "open", true, -1],
    ["excuse", "closed", false, 1],
  ] as const)(
    "keeps the associated link for an available %s after registration closes",
    async (_, status, selfCheckIn, deadline) => {
      const now = Date.now();
      const past = new Date(now - 60_000).toISOString();
      const future = new Date(now + 60_000).toISOString();
      reads.links.mockResolvedValue([{ ...link, status, registrationClosesAt: past }]);
      reads.safeAttendance.mockResolvedValue({
        code,
        status,
        selfCheckIn,
        registrationClosesAt: past,
        sessions: [{ opensAt: past, closesAt: future }],
        excuseDeadline: deadline < 0 ? past : future,
      });
      const result = await html();
      expect(result).toContain(`href="/attend/${code}"`);
      expect(result).toContain("Attendance and excuses");
      expect(reads.safeAttendance).toHaveBeenCalledExactlyOnceWith(code);
    },
  );
  it("keeps unavailable distinct from empty", async () => {
    reads.links.mockRejectedValue(new Error("private diagnostic"));
    const result = await html();
    expect(result).toContain("Attendance is unavailable");
    expect(result).not.toContain("private diagnostic");
    expect(result).not.toContain("No attendance or excuse forms open");
  });
  it("respects the attendance switch without reading registration data", async () => {
    reads.settings.mockResolvedValue({ showAttendance: false });
    expect(await html()).toContain("Attendance is unavailable");
    expect(reads.links).not.toHaveBeenCalled();
  });
  it("does not discover registrations without a ready public publication", async () => {
    reads.board.mockResolvedValue({ board: { state: "unavailable" } });
    expect(await html()).not.toContain(`/attend/${code}`);
    expect(reads.links).not.toHaveBeenCalled();
  });
  it("offers stable service links independently of open data", () => {
    const result = renderToStaticMarkup(createElement(PublicServiceLinks));
    expect(result).toContain('href="/pay"');
    expect(result).toContain('href="/attendance"');
    expect(result).toContain('aria-current="page"');
  });
  it("hides only the services disabled by actual settings", () => {
    reads.navigation.showAttendance = false;
    let result = renderToStaticMarkup(createElement(PublicServiceLinks));
    expect(result).toContain('href="/pay"');
    expect(result).not.toContain('href="/attendance"');
    reads.navigation.showPayments = false;
    result = renderToStaticMarkup(createElement(PublicServiceLinks));
    expect(result).toBe("");
  });
  it.each([
    [PaymentLayout, "/pay"],
    [AttendanceLayout, "/attendance"],
  ] as const)(
    "wraps service routes in the reference public layout with one main landmark",
    (Layout, path) => {
      reads.pathname = path;
      const result = renderToStaticMarkup(Layout({ children: "Existing flow" }));
      expect(result.match(/<main/g)).toHaveLength(1);
      expect(result).toContain('data-public-shell="true"');
      expect(result).toContain("Existing flow");
      expect(result).not.toMatch(/pay-header|pay-footer|pay-theme/);
    },
  );
  it("retains the payment privacy metadata", () => {
    expect(paymentMetadata.robots).toEqual({ index: false, follow: false });
    expect(paymentMetadata.referrer).toBe("no-referrer");
  });
  it.each([
    ["/pay", "payment", "Payment"],
    ["/pay/status", "payment", "Payment status"],
    ["/pay/receipt/PAY-0000-0001", "payment", "Receipt"],
    ["/pay/example", "payment", "Payment details"],
    [`/attend/${code}`, "attendance", "Registration"],
    [`/attend/${code}/excuse`, "attendance", "Submit an excuse"],
    [`/attend/${code}/excuse/status`, "attendance", "Excuse status"],
  ] as const)(
    "gives %s a public breadcrumb and preserves child content",
    (path, service, title) => {
      reads.pathname = path;
      const result = renderToStaticMarkup(
        createElement(PublicServiceFrame, { service }, "Existing form"),
      );
      expect(result).toContain('aria-label="Breadcrumb"');
      expect(result).toContain(`aria-current="page">${title}`);
      expect(result).toContain("Existing form");
      expect(result).not.toContain("<main");
    },
  );
});
