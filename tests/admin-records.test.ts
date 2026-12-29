import { describe, expect, it } from "vitest";
import type { AdminRecord } from "@/domain/admin-data";
import {
  RECORD_PAGE_SIZE,
  RECORD_PAGE_SIZE_DESKTOP,
  RECORD_TYPE_OPTIONS,
  buildRecordDeletePayload,
  buildRecordsHref,
  canDeleteRecord,
  canEditRecordDetails,
  clampRecordPage,
  countRecordsByStatus,
  countRecordsByType,
  correctionVisibility,
  diffRecordFields,
  filterRecords,
  formatRecordDate,
  isValidIsoDate,
  isVersionConflictError,
  manilaToday,
  paginateRecords,
  parseRecordPage,
  parseRecordSort,
  parseRecordStatusFilter,
  parseRecordTypes,
  recordPageSizeForWidth,
  recordReasonHelp,
  recordStatusLabel,
  recordTransitions,
  recordTypeOptions,
  transitionVariant,
  recordsPageHref,
  safeRecordFileHref,
  sortRecords,
  validateRecordForm,
  validateRecordFile,
  validateStatusReason,
} from "@/components/admin/records/records-helpers";

function record(overrides: Partial<AdminRecord> & Pick<AdminRecord, "id" | "title">): AdminRecord {
  return {
    type: "Minutes",
    docDate: "2026-09-20",
    status: "Published",
    ...overrides,
  };
}

const RECORDS: readonly AdminRecord[] = [
  record({
    id: "REC-001",
    title: "Annual report",
    type: "Report",
    docDate: "2026-09-18",
    status: "Published",
  }),
  record({
    id: "REC-002",
    title: "Attendance log",
    type: "Attendance",
    docDate: "2026-09-25",
    status: "Draft",
  }),
  record({
    id: "REC-003",
    title: "Minutes of the meeting",
    type: "Minutes",
    docDate: "2026-09-22",
    status: "Needs review",
  }),
  record({
    id: "REC-004",
    title: "Archived report",
    type: "Report",
    docDate: "2026-09-12",
    status: "Archived",
  }),
];

describe("record status summaries", () => {
  it("counts only records and the four tiles sum to the total", () => {
    const counts = countRecordsByStatus(RECORDS);
    expect(counts).toEqual({ Public: 1, Draft: 1, "Waiting for review": 1, Archived: 1 });
    expect(Object.values(counts).reduce((total, count) => total + count, 0)).toBe(RECORDS.length);
    expect(countRecordsByStatus([])).toEqual({
      Public: 0,
      Draft: 0,
      "Waiting for review": 0,
      Archived: 0,
    });
  });

  it("uses the council's plain status labels", () => {
    expect(RECORDS.map((entry) => recordStatusLabel(entry.status))).toEqual([
      "Public",
      "Draft",
      "Waiting for review",
      "Archived",
    ]);
  });
});

describe("record status filter aliases", () => {
  it("maps stored status names to their filter labels for old bookmarks", () => {
    expect(parseRecordStatusFilter("Needs review")).toBe("Waiting for review");
    expect(parseRecordStatusFilter("Published")).toBe("Public");
  });

  it("keeps the filter labels and falls back to All", () => {
    expect(parseRecordStatusFilter("Waiting for review")).toBe("Waiting for review");
    expect(parseRecordStatusFilter("Public")).toBe("Public");
    expect(parseRecordStatusFilter("Draft")).toBe("Draft");
    expect(parseRecordStatusFilter("Archived")).toBe("Archived");
    expect(parseRecordStatusFilter(null)).toBe("All");
    expect(parseRecordStatusFilter("Needs%20review")).toBe("All");
  });
});

describe("record types", () => {
  it("starts with All and the accepted types, then adds unique data types", () => {
    expect(RECORD_TYPE_OPTIONS[0]).toBe("All");
    expect(RECORD_TYPE_OPTIONS.slice(1)).toEqual(["Executive Order", "Memorandum", "Minutes"]);
    expect(
      recordTypeOptions([
        ...RECORDS,
        record({ id: "REC-005", title: "New", type: "Student guide" }),
      ]),
    ).toEqual([...RECORD_TYPE_OPTIONS.slice(1), "Attendance", "Report", "Student guide"]);
  });
});

describe("record filtering", () => {
  it("searches the ID, title, and type without case sensitivity", () => {
    expect(
      filterRecords(RECORDS, { q: "rec-001", types: [], status: "All" }).map((entry) => entry.id),
    ).toEqual(["REC-001"]);
    expect(
      filterRecords(RECORDS, { q: "MINUTES", types: [], status: "All" }).map((entry) => entry.id),
    ).toEqual(["REC-003"]);
  });

  it("combines type and status filters", () => {
    expect(
      filterRecords(RECORDS, { q: "", types: ["Report"], status: "Archived" }).map(
        (entry) => entry.id,
      ),
    ).toEqual(["REC-004"]);
    expect(filterRecords(RECORDS, { q: "", types: ["Attendance"], status: "Public" })).toEqual([]);
  });

  it("matches the union of several selected types", () => {
    expect(
      filterRecords(RECORDS, { q: "", types: ["Report", "Attendance"], status: "All" }).map(
        (entry) => entry.id,
      ),
    ).toEqual(["REC-001", "REC-002", "REC-004"]);
  });

  it("ignores unknown types in the selection", () => {
    expect(
      filterRecords(RECORDS, { q: "", types: ["Nope", "Minutes"], status: "All" }).map(
        (entry) => entry.id,
      ),
    ).toEqual(["REC-003"]);
  });

  it("uses All as the default for unknown query values", () => {
    expect(parseRecordStatusFilter("public")).toBe("All");
    expect(parseRecordStatusFilter("Public")).toBe("Public");
  });
});

describe("record sorting and pagination", () => {
  it("sorts newest and oldest by document date and titles alphabetically", () => {
    expect(sortRecords(RECORDS, "newest").map((entry) => entry.id)).toEqual([
      "REC-002",
      "REC-003",
      "REC-001",
      "REC-004",
    ]);
    expect(sortRecords(RECORDS, "oldest").map((entry) => entry.id)).toEqual([
      "REC-004",
      "REC-001",
      "REC-003",
      "REC-002",
    ]);
    expect(sortRecords(RECORDS, "title").map((entry) => entry.title)).toEqual([
      "Annual report",
      "Archived report",
      "Attendance log",
      "Minutes of the meeting",
    ]);
  });

  it("breaks document-date ties by record id so newest/oldest never flip-flop", () => {
    const tied = [
      record({ id: "REC-010", title: "Later id", docDate: "2026-09-20" }),
      record({ id: "REC-002", title: "Earlier id", docDate: "2026-09-20" }),
    ];
    expect(sortRecords(tied, "newest").map((entry) => entry.id)).toEqual(["REC-002", "REC-010"]);
    expect(sortRecords(tied, "oldest").map((entry) => entry.id)).toEqual(["REC-002", "REC-010"]);
  });

  it("defaults unknown sort and unsafe page values", () => {
    expect(parseRecordSort("oldest")).toBe("oldest");
    expect(parseRecordSort("random")).toBe("newest");
    expect(parseRecordPage(null)).toBe(1);
    expect(parseRecordPage("2")).toBe(2);
    for (const value of ["0", "-2", "2.5", "4tail", "9007199254740992"]) {
      expect(parseRecordPage(value)).toBe(1);
    }
  });

  it("shows ten records per page and clamps the current page", () => {
    const many = Array.from({ length: 23 }, (_, index) =>
      record({
        id: `REC-${String(index + 1).padStart(3, "0")}`,
        title: `Record ${index + 1}`,
      }),
    );
    expect(RECORD_PAGE_SIZE).toBe(10);
    expect(paginateRecords(many, 1)).toHaveLength(10);
    expect(paginateRecords(many, 3)).toHaveLength(3);
    expect(paginateRecords(many, 4)).toHaveLength(3);
  });
});

describe("record dates and forms", () => {
  it("formats valid ISO dates without changing their day", () => {
    expect(formatRecordDate("2026-08-12")).toBe("12 Aug 2026");
    expect(formatRecordDate("bad-date")).toBe("bad-date");
    expect(isValidIsoDate("2026-09-28")).toBe(true);
    expect(isValidIsoDate("2026-02-29")).toBe(false);
  });

  it("uses the Asia/Manila calendar day for the new record default", () => {
    expect(manilaToday(new Date("2026-09-27T16:30:00.000Z"))).toBe("2026-09-28");
  });

  it("validates a new or edited record and preserves Unicode titles", () => {
    expect(validateRecordForm({ title: "", type: "", docDate: "" }, ["Minutes"])).toEqual({
      title: "Use 3 to 160 characters.",
      type: "Choose a record type.",
      docDate: "Choose a document date.",
    });
    expect(
      validateRecordForm(
        { title: "  Minutes — sesión № 11  ", type: "Minutes", docDate: "2026-09-28" },
        ["Minutes"],
      ),
    ).toEqual({});
    expect(
      validateRecordForm({ title: "ok", type: "Unknown", docDate: "2026-09-28" }, ["Minutes"]),
    ).toEqual({
      title: "Use 3 to 160 characters.",
      type: "Choose a record type.",
    });
    expect(
      validateRecordForm({ title: "x".repeat(161), type: "Minutes", docDate: "2026-09-28" }, [
        "Minutes",
      ]),
    ).toEqual({
      title: "Use 3 to 160 characters.",
    });
  });

  it("validates PDF and image attachments at the 20 MB limit", () => {
    expect(
      validateRecordFile({ name: "minutes.pdf", type: "application/pdf", size: 20 * 1024 * 1024 }),
    ).toBeUndefined();
    expect(
      validateRecordFile({ name: "photo.webp", type: "image/webp", size: 1024 }),
    ).toBeUndefined();
    expect(validateRecordFile({ name: "minutes.pdf", type: "", size: 1 })).toBeUndefined();
    expect(
      validateRecordFile({
        name: "minutes.pdf",
        type: "application/pdf",
        size: 20 * 1024 * 1024 + 1,
      }),
    ).toContain("20 MB");
    expect(validateRecordFile({ name: "notes.txt", type: "text/plain", size: 1 })).toContain(
      "PDF or image",
    );
    // SVG is a script container, not a photo: it can never be attached.
    expect(validateRecordFile({ name: "logo.svg", type: "image/svg+xml", size: 1024 })).toContain(
      "SVG files are not allowed",
    );
    expect(validateRecordFile({ name: "logo.svg", type: "", size: 1024 })).toContain(
      "SVG files are not allowed",
    );
    expect(validateRecordFile({ name: "logo.SVG", type: "", size: 1024 })).toContain("SVG");
  });

  it("keeps file links on the same site or HTTP(S)", () => {
    expect(safeRecordFileHref("/records/minutes.pdf")).toBe("/records/minutes.pdf");
    expect(safeRecordFileHref("https://files.example/minutes.pdf")).toBe(
      "https://files.example/minutes.pdf",
    );
    expect(safeRecordFileHref("javascript:alert(1)")).toBeNull();
    // Plain-http assets leak the public document link onto an insecure origin;
    // only https:// and root-relative attachments render as links.
    expect(safeRecordFileHref("http://files.example/minutes.pdf")).toBeNull();
    expect(safeRecordFileHref("//example.test/file.pdf")).toBeNull();
    // Control characters can smuggle a second line into a rendered link.
    expect(safeRecordFileHref("/records/minutes.pdf\njavascript:alert(1)")).toBeNull();
    expect(safeRecordFileHref("/records/mi\u0000nutes.pdf")).toBeNull();
  });
});

describe("record status transitions", () => {
  it("offers only transitions supported by the data layer", () => {
    expect(recordTransitions("Draft").map((transition) => transition.label)).toEqual([
      "Send for review",
      "Publish",
      "Archive",
    ]);
    expect(recordTransitions("Needs review").map((transition) => transition.label)).toEqual([
      "Publish",
      "Move back to draft",
    ]);
    expect(recordTransitions("Published").map((transition) => transition.label)).toEqual([
      "Unpublish",
      "Archive",
    ]);
    expect(recordTransitions("Archived").map((transition) => transition.label)).toEqual([
      "Restore as draft",
    ]);
    expect(recordTransitions("Published").map((transition) => transition.status)).toEqual([
      "Draft",
      "Archived",
    ]);
    expect(
      recordTransitions("Draft").find((transition) => transition.label === "Publish")?.undoTo,
    ).toBeUndefined();
    expect(
      recordTransitions("Published").find((transition) => transition.label === "Archive")?.undoTo,
    ).toBeUndefined();
    expect(
      recordTransitions("Published").find((transition) => transition.label === "Unpublish"),
    ).toMatchObject({ status: "Draft", confirm: "unpublish", undoTo: "Published" });
    // Council regression: restoring an Archived record as draft offers no Undo,
    // because the inverse (Draft -> Archived) requires a reasoned store write
    // and the Undo path sends no reason, so it could never succeed.
    expect(
      recordTransitions("Archived").find((transition) => transition.label === "Restore as draft")
        ?.undoTo,
    ).toBeUndefined();
  });

  it("wires each reasoned action to its help entry inside the reason dialog", () => {
    // Lesson 1: action help lives inside the confirmation, not beside the button.
    expect(recordReasonHelp("publish")).toBe("records.action-publish");
    expect(recordReasonHelp("archive")).toBe("records.action-archive");
    expect(recordReasonHelp("unpublish")).toBe("records.action-unpublish");
    expect(recordReasonHelp(undefined)).toBeUndefined();
    for (const status of ["Draft", "Needs review", "Published"] as const) {
      for (const transition of recordTransitions(status)) {
        if (transition.confirm) {
          expect(recordReasonHelp(transition.confirm)).toMatch(/^records\.action-/);
        }
      }
    }
  });

  it("keeps removal actions secondary and gives other statuses one primary", () => {
    const statuses = ["Draft", "Needs review", "Published", "Archived"] as const;
    for (const status of statuses) {
      const variants = recordTransitions(status).map((transition) =>
        transitionVariant(status, transition),
      );
      // Art section 8: never two primary buttons in one view.
      expect(variants.filter((variant) => variant === "primary")).toHaveLength(
        status === "Published" ? 0 : 1,
      );
      expect(variants).not.toContain("danger");
      expect(variants[0]).toBe(status === "Published" ? "secondary" : "primary");
    }
    // The reversible action leads a Public record; Archive stays quiet.
    expect(
      recordTransitions("Published").map((transition) => [
        transition.label,
        transitionVariant("Published", transition),
      ]),
    ).toEqual([
      ["Unpublish", "secondary"],
      ["Archive", "secondary"],
    ]);
    expect(transitionVariant("Draft", recordTransitions("Draft")[2])).toBe("secondary");
  });

  it("validates a reason for every reason-bearing transition kind", () => {
    expect(validateStatusReason("short", "archive")).toContain("10");
    expect(validateStatusReason("Tidied after review", "archive")).toBeUndefined();
    expect(validateStatusReason("short", "unpublish")).toContain("10");
    expect(validateStatusReason("Returned to drafts after review", "unpublish")).toBeUndefined();
    expect(validateStatusReason("", "publish")).toBeUndefined();
  });

  it("detects version conflicts for Reload offers (lesson 17)", () => {
    // Stale stamps conflict; missing stamps fail invalid_input with the
    // version field error. Both keep the draft and offer Reload.
    expect(
      isVersionConflictError({ code: "conflict", message: "Someone changed this item." }),
    ).toBe(true);
    expect(
      isVersionConflictError({
        code: "invalid_input",
        message: "This item changed.",
        fieldErrors: { version: "Reload and review before saving." },
      }),
    ).toBe(true);
    // Ordinary validation failures are user-fixable, not Reload cases.
    expect(
      isVersionConflictError({
        code: "invalid_input",
        message: "Record status input is invalid.",
        fieldErrors: { reason: "Write a reason between 10 and 500 characters." },
      }),
    ).toBe(false);
    expect(isVersionConflictError({ code: "not_found", message: "Gone." })).toBe(false);
    expect(isVersionConflictError(null)).toBe(false);
    expect(isVersionConflictError(undefined)).toBe(false);
  });

  it("gates correction affordances on the setting and the version (finding 3)", () => {
    expect(
      correctionVisibility({ allowCorrections: true, updatedAt: "2026-10-01T00:00:00Z" }),
    ).toBe(true);
    // Corrections off: hidden even with a version.
    expect(
      correctionVisibility({ allowCorrections: false, updatedAt: "2026-10-01T00:00:00Z" }),
    ).toBe(false);
    // Version missing from the DTO: hidden even when corrections are on, so
    // the UI never submits a versionless correction the store rejects.
    expect(correctionVisibility({ allowCorrections: true, updatedAt: undefined })).toBe(false);
    expect(correctionVisibility({ allowCorrections: true, updatedAt: "" })).toBe(false);
  });
});

describe("record URL state", () => {
  it("keeps non-default filters in a stable URL and omits default state", () => {
    expect(buildRecordsHref({})).toBe("/admin/records");
    expect(
      buildRecordsHref({
        q: "minutes",
        types: ["Minutes"],
        status: "Draft",
        sort: "oldest",
        page: 2,
        id: "REC 2026",
      }),
    ).toBe("/admin/records?q=minutes&type=Minutes&status=Draft&sort=oldest&page=2&id=REC+2026");
    expect(buildRecordsHref({ types: ["Minutes", "Report"] })).toBe(
      "/admin/records?type=Minutes%2CReport&typeEncoding=list",
    );
  });

  it("builds page updates from the current parameters and keeps unrelated keys", () => {
    const current = new URLSearchParams("q=minutes&type=Minutes&status=Draft&foo=bar");
    expect(recordsPageHref(current, { page: 2 })).toBe(
      "/admin/records?q=minutes&type=Minutes&status=Draft&foo=bar&page=2",
    );
    expect(recordsPageHref(current, { types: [], page: 1 })).toBe(
      "/admin/records?q=minutes&status=Draft&foo=bar",
    );
    expect(recordsPageHref(new URLSearchParams("foo=bar"), { q: "", page: 1 })).toBe(
      "/admin/records?foo=bar",
    );
  });
});

describe("record type multi-select", () => {
  it("parses comma-separated types and drops unknown values", () => {
    const known = ["Minutes", "Report"];
    expect(parseRecordTypes(null, known)).toEqual([]);
    expect(parseRecordTypes("All", known)).toEqual([]);
    expect(parseRecordTypes("Minutes", known)).toEqual(["Minutes"]);
    expect(parseRecordTypes("Report,Minutes", known)).toEqual(["Minutes", "Report"]);
    expect(parseRecordTypes("Minutes,Unknown", known)).toEqual(["Minutes"]);
  });

  it("filters by the union of selected types and keeps single-type bookmarks working", () => {
    expect(
      filterRecords(RECORDS, { q: "", types: ["Report", "Minutes"], status: "All" }).map(
        (entry) => entry.id,
      ),
    ).toEqual(["REC-001", "REC-003", "REC-004"]);
    expect(
      filterRecords(RECORDS, { q: "", types: ["Report"], status: "All" }).map((entry) => entry.id),
    ).toEqual(["REC-001", "REC-004"]);
  });

  it("computes type counts after search and status filtering but before the type group", () => {
    const base = filterRecords(RECORDS, { q: "", types: [], status: "All" });
    expect(countRecordsByType(base)).toEqual({ Report: 2, Attendance: 1, Minutes: 1 });
    const searched = filterRecords(RECORDS, { q: "annual", types: [], status: "All" });
    expect(countRecordsByType(searched)).toEqual({ Report: 1 });
  });
});

describe("record responsive page size", () => {
  it("uses 25 rows on desktop and 10 rows on phones", () => {
    expect(RECORD_PAGE_SIZE).toBe(10);
    expect(RECORD_PAGE_SIZE_DESKTOP).toBe(25);
    expect(recordPageSizeForWidth(390)).toBe(10);
    expect(recordPageSizeForWidth(767)).toBe(10);
    expect(recordPageSizeForWidth(768)).toBe(25);
    expect(recordPageSizeForWidth(1440)).toBe(25);
  });

  it("clamps, slices and counts with the same page size", () => {
    const rows = Array.from({ length: 30 }, (_, index) =>
      record({ id: `REC-${index}`, title: `Row ${index}`, status: "Draft" }),
    );
    expect(clampRecordPage(9, rows.length, 25)).toBe(2);
    expect(paginateRecords(rows, 2, 25)).toHaveLength(5);
    expect(paginateRecords(rows, 1, 10)).toHaveLength(10);
  });
});

describe("record detail gating", () => {
  it("offers ordinary editing only for unlocked statuses", () => {
    expect(canEditRecordDetails("Draft")).toBe(true);
    expect(canEditRecordDetails("Needs review")).toBe(true);
    expect(canEditRecordDetails("Published")).toBe(false);
    expect(canEditRecordDetails("Archived")).toBe(false);
  });

  it("allows deletion only for draft records, matching the server delete policy", () => {
    expect(canDeleteRecord("Draft")).toBe(true);
    expect(canDeleteRecord("Needs review")).toBe(false);
    expect(canDeleteRecord("Published")).toBe(false);
    expect(canDeleteRecord("Archived")).toBe(false);
  });
});

describe("record status reasons", () => {
  it("requires a 10 to 500 character reason for archive and unpublish alike", () => {
    expect(validateStatusReason("Tidied after review", "archive")).toBeUndefined();
    expect(validateStatusReason("short", "archive")).toBeDefined();
    expect(validateStatusReason("Tidied after review", "unpublish")).toBeUndefined();
    expect(validateStatusReason("short", "unpublish")).toBeDefined();
    expect(validateStatusReason("", "publish")).toBeUndefined();
  });
});

describe("record correction changes", () => {
  it("lists only the fields that changed", () => {
    const base = record({ id: "REC-001", title: "Annual report" });
    expect(
      diffRecordFields(base, { title: "Annual report", type: "Minutes", docDate: "2026-09-20" }),
    ).toEqual([]);
    expect(
      diffRecordFields(base, { title: "Annual report v2", type: "Minutes", docDate: "2026-09-21" }),
    ).toEqual([
      { label: "Title", from: "Annual report", to: "Annual report v2" },
      { label: "Document date", from: "2026-09-20", to: "2026-09-21" },
    ]);
  });
});

describe("record delete payload", () => {
  it("sends only the fields the delete action accepts", () => {
    expect(buildRecordDeletePayload("REC-001", "Duplicate entry kept elsewhere")).toEqual({
      kind: "record",
      id: "REC-001",
      reason: "Duplicate entry kept elsewhere",
    });
  });

  it("carries the rendered version so the server can reject stale deletes", () => {
    expect(
      buildRecordDeletePayload("REC-001", "Duplicate entry kept elsewhere", {
        expectedUpdatedAt: "2026-10-01T00:00:00.000Z",
      }),
    ).toEqual({
      kind: "record",
      id: "REC-001",
      reason: "Duplicate entry kept elsewhere",
      expectedUpdatedAt: "2026-10-01T00:00:00.000Z",
    });
    const payload = buildRecordDeletePayload("REC-001", "Duplicate entry kept elsewhere", {
      expectedUpdatedAt: "",
    });
    expect(payload).not.toHaveProperty("patch");
    expect(payload).not.toHaveProperty("expectedUpdatedAt");
  });
});
