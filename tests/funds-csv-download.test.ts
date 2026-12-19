import { describe, expect, it } from "vitest";
import * as fundsModule from "../src/components/public/funds-overview";
import { CURRENT_PUBLICATION } from "../src/domain/public-board-fixture";

type DownloadBrowser = {
  createAnchor: () => HTMLAnchorElement;
  appendAnchor: (anchor: HTMLAnchorElement) => void;
  createObjectURL: (blob: Blob) => string;
  revokeObjectURL: (url: string) => void;
  scheduleRevoke: (callback: () => void) => void;
};

type DownloadExpensesCsv = (
  expenses: typeof CURRENT_PUBLICATION.expenses,
  termSlug: string,
  category: string,
  browser: DownloadBrowser,
) => void;

function getDownloadExpensesCsv(): DownloadExpensesCsv {
  return (fundsModule as unknown as { downloadExpensesCsv: DownloadExpensesCsv })
    .downloadExpensesCsv;
}

function createBrowserHarness(
  events: string[],
  shouldThrow = false,
): {
  browser: DownloadBrowser;
  anchor: HTMLAnchorElement;
} {
  const anchor = {
    href: "",
    download: "",
    rel: "",
    referrerPolicy: "",
    click: () => {
      events.push("click");
      if (shouldThrow) throw new Error("download blocked");
    },
    remove: () => events.push("remove"),
  } as unknown as HTMLAnchorElement;

  return {
    anchor,
    browser: {
      createObjectURL: () => {
        events.push("create-object-url");
        return "blob:expenses";
      },
      createAnchor: () => {
        events.push("create-anchor");
        return anchor;
      },
      appendAnchor: (node) => {
        expect(node).toBe(anchor);
        events.push("append-anchor");
      },
      scheduleRevoke: (callback) => {
        events.push("schedule-revoke");
        callback();
      },
      revokeObjectURL: (url) => events.push(`revoke:${url}`),
    },
  };
}

function createAppendFailureHarness(events: string[]): {
  browser: DownloadBrowser;
  anchor: HTMLAnchorElement;
} {
  const { browser, anchor } = createBrowserHarness(events);
  return {
    anchor,
    browser: {
      ...browser,
      appendAnchor: () => {
        events.push("append-anchor");
        throw new Error("body unavailable");
      },
    },
  };
}

describe("funds CSV download lifecycle", () => {
  it("appends the configured anchor before clicking and cleans it up after", () => {
    const events: string[] = [];
    const { browser, anchor } = createBrowserHarness(events);

    getDownloadExpensesCsv()(
      CURRENT_PUBLICATION.expenses,
      "ay-2026-2027-first-semester",
      "all",
      browser,
    );

    expect(events).toEqual([
      "create-object-url",
      "create-anchor",
      "append-anchor",
      "click",
      "remove",
      "schedule-revoke",
      "revoke:blob:expenses",
    ]);
    expect(anchor.download).toBe("fte-ssc-expenses-ay-2026-2027-first-semester.csv");
    expect(anchor.rel).toBe("noopener noreferrer");
    expect(anchor.referrerPolicy).toBe("no-referrer");
  });

  it("removes the anchor and schedules URL revocation when click throws", () => {
    const events: string[] = [];
    const { browser } = createBrowserHarness(events, true);

    expect(() =>
      getDownloadExpensesCsv()(CURRENT_PUBLICATION.expenses, "term", "all", browser),
    ).toThrow("download blocked");
    expect(events).toEqual([
      "create-object-url",
      "create-anchor",
      "append-anchor",
      "click",
      "remove",
      "schedule-revoke",
      "revoke:blob:expenses",
    ]);
  });

  it("revokes the object URL when the anchor cannot be appended", () => {
    const events: string[] = [];
    const { browser } = createAppendFailureHarness(events);

    expect(() =>
      getDownloadExpensesCsv()(CURRENT_PUBLICATION.expenses, "term", "all", browser),
    ).toThrow("body unavailable");
    expect(events).toEqual([
      "create-object-url",
      "create-anchor",
      "append-anchor",
      "remove",
      "schedule-revoke",
      "revoke:blob:expenses",
    ]);
  });
});
