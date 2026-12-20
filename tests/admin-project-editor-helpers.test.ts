import { describe, expect, it } from "vitest";
import {
  buildProjectDeletePayload,
  buildProjectCorrectionPatch,
  buildProjectFormData,
  buildProjectVisibilityPatch,
  canAllowUnchangedLegacyTimeline,
  canSubmitProjectSave,
  classifyVisibilityPatchResponse,
  budgetUsage,
  formatTimeline,
  initialDraft,
  isImagePath,
  isProjectTermPublished,
  nextMenuIndex,
  parseSdgNumbers,
  parseTimelineRange,
  projectContentPersistenceSnapshot,
  projectPhotoSource,
  projectPersistenceSnapshot,
  projectPublicHref,
  reconcileProjectStampRefresh,
  sortMilestonesByDate,
  unsupportedProjectChanges,
  validateDraft,
  type EditorSource,
} from "@/components/admin/projects/project-editor-helpers";
import { pickActiveSection } from "@/components/admin/projects/editor/section-nav";
import { SDG_GOALS } from "@/components/admin/projects/sdgs";

function makeDraft(timeline = "11 Aug 2026–04 Sep 2026") {
  const source: EditorSource = {
    name: "Project Basa",
    slug: "project-basa",
    status: "Completed",
    summary: "Reading corners support learning.",
    detailsPublic: true,
    cardMetaPublic: true,
    description: "A project description.",
    objectives: ["Build reading corners"],
    owner: "Learning Access Committee",
    budgetPlannedCents: 100_000,
    budgetSpentCents: 100_000,
    linkedReceipt: "OR-2026-040",
    timeline,
    sdgsText: "SDG 4 · Quality Education",
    milestones: [],
    currentStatus: "Ongoing · 73% · Update 04 Sep 2026",
    publicSections: null,
    photos: [{ src: "/images/projects/project-basa-1.jpg", caption: "Reading corner setup" }],
    documents: [],
  };
  return initialDraft(source, []);
}

describe("project editor data helpers", () => {
  it("prefills a legacy receipt and submits three selections or an explicit empty list", () => {
    const original = makeDraft();
    expect(original.linkedReceipts).toEqual(["OR-2026-040"]);
    const receipts = [...original.linkedReceipts, "OR-2026-038", "OR-2026-037"];
    const changed = { ...original, linkedReceipts: receipts };
    const form = buildProjectFormData("project", changed, "version", original);
    expect(form.has("linkedReceipt")).toBe(false);
    expect(JSON.parse(String(form.get("linkedReceipts")))).toEqual(receipts);
    expect(
      buildProjectFormData("project", original, "version", original).has("linkedReceipts"),
    ).toBe(false);
    expect(
      buildProjectFormData("project", { ...changed, linkedReceipts: [] }, "version", changed).get(
        "linkedReceipts",
      ),
    ).toBe("[]");
  });

  it("matches refreshed milestones despite new UI keys, while detecting persisted edits (R1)", () => {
    const draft = {
      ...makeDraft(),
      milestones: [{ key: "loaded-1", label: "Opening", date: "2026-09-01" }],
    };
    const refreshed = {
      ...draft,
      milestones: [{ key: "refreshed-2", label: "Opening", date: "2026-09-01" }],
    };
    expect(projectPersistenceSnapshot(draft)).toBe(projectPersistenceSnapshot(refreshed));
    expect(
      projectPersistenceSnapshot({
        ...draft,
        milestones: [{ ...draft.milestones[0], label: "Changed" }],
      }),
    ).not.toBe(projectPersistenceSnapshot(refreshed));
  });

  it("moves through a multi-item menu with End, Home and wrapping arrows", () => {
    expect(nextMenuIndex("End", 0, 2)).toBe(1);
    expect(nextMenuIndex("Home", 1, 2)).toBe(0);
    expect(nextMenuIndex("ArrowDown", 1, 2)).toBe(0);
    expect(nextMenuIndex("ArrowUp", 0, 2)).toBe(1);
    expect(nextMenuIndex("ArrowDown", -1, 2)).toBe(0);
    expect(nextMenuIndex("Escape", 0, 2)).toBeNull();
    expect(nextMenuIndex("End", 0, 0)).toBeNull();
  });

  it("rejects image paths that escape the permitted local directories", () => {
    for (const path of [
      "/images/../private/photo.jpg",
      "/images/%2e%2e/private/photo.jpg",
      "/documents/a/../../private/photo.png",
      "/images/a\\..\\..\\private\\photo.jpg",
      "/images/%252e%252e/private/photo.jpg",
    ])
      expect(isImagePath(path), path).toBe(false);
    expect(isImagePath("/images/projects/photo.jpg?size=large")).toBe(true);
  });
  it("lists all 17 official SDG short names and colors", () => {
    const officialNames = [
      "No Poverty",
      "Zero Hunger",
      "Good Health and Well-Being",
      "Quality Education",
      "Gender Equality",
      "Clean Water and Sanitation",
      "Affordable and Clean Energy",
      "Decent Work and Economic Growth",
      "Industry, Innovation and Infrastructure",
      "Reduced Inequalities",
      "Sustainable Cities and Communities",
      "Responsible Consumption and Production",
      "Climate Action",
      "Life Below Water",
      "Life on Land",
      "Peace, Justice and Strong Institutions",
      "Partnerships for the Goals",
    ];
    expect(SDG_GOALS).toHaveLength(17);
    expect(SDG_GOALS.map((goal) => goal.number)).toEqual(
      Array.from({ length: 17 }, (_, index) => index + 1),
    );
    expect(SDG_GOALS.map((goal) => goal.shortName)).toEqual(officialNames);
    expect(SDG_GOALS[0]).toEqual({ number: 1, shortName: "No Poverty", color: "#E5243B" });
    expect(SDG_GOALS[16]).toEqual({
      number: 17,
      shortName: "Partnerships for the Goals",
      color: "#19486A",
    });
  });

  it("deduplicates SDGs and caps imported values at the five-goal limit", () => {
    expect(parseSdgNumbers("SDG 3, SDG 3, SDG 4, SDG 9, SDG 10, SDG 17, SDG 18")).toEqual([
      3, 4, 9, 10, 17,
    ]);
  });

  it.each(["11 Aug 2026-04 Sep 2026", "11 Aug 2026 -04 Sep 2026", "11 Aug 2026- 04 Sep 2026"])(
    "keeps both dates from %s when an officer edits only the summary",
    (timeline) => {
      const original = makeDraft(timeline);
      expect([original.startDate, original.endDate]).toEqual(["2026-08-11", "2026-09-04"]);
      const changed = { ...original, summary: "New summary." };
      const form = buildProjectFormData("project", changed, "version", original);
      expect(form.has("timeline")).toBe(false);
    },
  );

  it.each(["2027-02-29−1 Mar 2027", "TBD − pending"])(
    "does not rewrite legacy timeline %s on a summary-only edit",
    (timeline) => {
      const original = makeDraft(timeline);
      const changed = { ...original, summary: "New summary." };
      const form = buildProjectFormData("project", changed, "version", original);
      expect(form.has("timeline")).toBe(false);
      expect(form.get("summary")).toBe("New summary.");
      expect(form.get("version")).toBe("version");
    },
  );

  it("submits a deliberate date edit or clear without resubmitting reverted dates", () => {
    const original = makeDraft("2027-02-29−1 Mar 2027");
    const edited = { ...original, startDate: "2027-02-28" };
    const cleared = { ...original, startDate: "", endDate: "", unparsedTimeline: "" };
    const reverted = { ...edited, startDate: original.startDate, summary: "New summary." };
    expect(buildProjectFormData("project", edited, "version", original).get("timeline")).toBe(
      "28 Feb 2027 – 1 Mar 2027",
    );
    expect(buildProjectFormData("project", cleared, "version", original).get("timeline")).toBe("");
    expect(buildProjectFormData("project", reverted, "version", original).has("timeline")).toBe(
      false,
    );
  });

  it("blocks silently overwriting an unreadable malformed timeline portion on partial date edits while preserving normal single end dates", () => {
    const ordinary = { allowUnchangedLegacyOrder: true };

    // Malformed start + valid end: changing ONLY End must fail validation and never synthesize 'End date: 2 Mar 2027'.
    const malformedStart = makeDraft("2027-02-29−1 Mar 2027");
    expect(
      validateDraft({ ...malformedStart, summary: "Summary edit." }, malformedStart, ordinary),
    ).toEqual({});
    expect(
      validateDraft({ ...malformedStart, summary: "Summary edit." }, malformedStart)["edit-start"],
    ).toBeTruthy();

    const endOnlyEdit = { ...malformedStart, endDate: "2027-03-02" };
    expect(validateDraft(endOnlyEdit, malformedStart, ordinary)["edit-start"]).toMatch(
      /start date|replace|clear/i,
    );
    expect(
      buildProjectFormData("project", endOnlyEdit, "version", malformedStart).has("timeline"),
    ).toBe(false);

    // Replacing unreadable start with a valid date passes validation and writes the full range.
    const replacedStart = { ...malformedStart, startDate: "2027-02-28", endDate: "2027-03-02" };
    expect(validateDraft(replacedStart, malformedStart, ordinary)).toEqual({});
    expect(
      buildProjectFormData("project", replacedStart, "version", malformedStart).get("timeline"),
    ).toBe("28 Feb 2027 – 2 Mar 2027");

    // Deleting the only readable date must not discard the unparsed one.
    const erasedEnd = { ...malformedStart, endDate: "" };
    expect(validateDraft(erasedEnd, malformedStart, ordinary)["edit-start"]).toBeTruthy();
    expect(
      buildProjectFormData("project", erasedEnd, "version", malformedStart).has("timeline"),
    ).toBe(false);
    expect(buildProjectCorrectionPatch(malformedStart, erasedEnd)).toEqual({});

    const deliberateClear = { ...erasedEnd, unparsedTimeline: "" };
    expect(validateDraft(deliberateClear, malformedStart)).toEqual({});
    expect(
      buildProjectFormData("project", deliberateClear, "version", malformedStart).get("timeline"),
    ).toBe("");

    // Correction fields preserve the original malformed raw value as baseline.
    expect(buildProjectCorrectionPatch(malformedStart, replacedStart)).toEqual({
      timeline: "28 Feb 2027 – 2 Mar 2027",
    });
    expect(buildProjectCorrectionPatch(malformedStart, deliberateClear)).toEqual({
      timeline: "",
    });
    expect(
      buildProjectCorrectionPatch(malformedStart, {
        ...malformedStart,
        summary: "Corrected summary.",
      }),
    ).toEqual({ summary: "Corrected summary." });

    // Malformed end + valid start: changing ONLY Start must fail validation on edit-end and never drop end.
    const malformedEnd = makeDraft("1 Mar 2027−2027-02-29");
    const erasedStart = { ...malformedEnd, startDate: "" };
    expect(validateDraft(erasedStart, malformedEnd, ordinary)["edit-end"]).toBeTruthy();
    expect(
      buildProjectFormData("project", erasedStart, "version", malformedEnd).has("timeline"),
    ).toBe(false);
    expect(buildProjectCorrectionPatch(malformedEnd, erasedStart)).toEqual({});
    const startOnlyEdit = { ...malformedEnd, startDate: "2027-03-02" };
    expect(validateDraft(startOnlyEdit, malformedEnd, ordinary)["edit-end"]).toMatch(
      /end date|replace|clear/i,
    );
    expect(
      buildProjectFormData("project", startOnlyEdit, "version", malformedEnd).has("timeline"),
    ).toBe(false);

    // Both sides unreadable ('TBD − pending'): partial single-side edit is blocked; untouched summary-only passes.
    const bothMalformed = makeDraft("TBD − pending");
    expect(validateDraft({ ...bothMalformed, summary: "Notes." }, bothMalformed, ordinary)).toEqual(
      {},
    );
    expect(
      validateDraft({ ...bothMalformed, endDate: "2027-03-02" }, bothMalformed, ordinary)[
        "edit-start"
      ],
    ).toMatch(/start date|replace|clear/i);
    expect(
      buildProjectFormData(
        "project",
        { ...bothMalformed, endDate: "2027-03-02" },
        "version",
        bothMalformed,
      ).has("timeline"),
    ).toBe(false);

    // Normal single end date still edits and serializes cleanly to 'End date: 2 Mar 2027'.
    const normalEndOnly = makeDraft("End date: 1 Mar 2027");
    const normalEndEdited = { ...normalEndOnly, endDate: "2027-03-02" };
    expect(validateDraft(normalEndEdited, normalEndOnly)).toEqual({});
    expect(
      buildProjectFormData("project", normalEndEdited, "version", normalEndOnly).get("timeline"),
    ).toBe("End date: 2 Mar 2027");
  });

  it("treats unrecognized month suffixes like Sepjunk as unreadable while keeping valid month names (#463)", () => {
    const ordinary = { allowUnchangedLegacyOrder: true };

    for (const [timeline, validSide, invalidField] of [
      ["03 Sepjunk 2026−05 Sep 2026", "endDate", "edit-start"],
      ["03 Sep 2026−05 Sepjunk 2026", "startDate", "edit-end"],
    ] as const) {
      const original = makeDraft(timeline);
      expect(original.unparsedTimeline).toBe(timeline);
      expect(original[validSide]).toBe(validSide === "endDate" ? "2026-09-05" : "2026-09-03");
      expect(original[validSide === "endDate" ? "startDate" : "endDate"]).toBe("");

      // Summary-only save omits timeline and preserves the stored legacy label.
      const summaryOnly = { ...original, summary: "Updated summary." };
      expect(validateDraft(summaryOnly, original, ordinary)).toEqual({});
      expect(
        buildProjectFormData("project", summaryOnly, "version", original).has("timeline"),
      ).toBe(false);
      expect(buildProjectCorrectionPatch(original, summaryOnly)).toEqual({
        summary: "Updated summary.",
      });

      // Editing or clearing only the readable side flags the unreadable side and emits no timeline.
      const partialEdit = { ...original, [validSide]: "2026-09-06" };
      expect(validateDraft(partialEdit, original, ordinary)[invalidField]).toBeTruthy();
      expect(
        buildProjectFormData("project", partialEdit, "version", original).has("timeline"),
      ).toBe(false);
      expect(buildProjectCorrectionPatch(original, partialEdit)).toEqual({});

      const erasedReadable = { ...original, [validSide]: "" };
      expect(validateDraft(erasedReadable, original, ordinary)[invalidField]).toBeTruthy();
      expect(
        buildProjectFormData("project", erasedReadable, "version", original).has("timeline"),
      ).toBe(false);
      expect(buildProjectCorrectionPatch(original, erasedReadable)).toEqual({});

      // Valid replacement emits full range; deliberate clear emits empty string.
      const replaced = { ...original, startDate: "2026-09-03", endDate: "2026-09-05" };
      expect(validateDraft(replaced, original, ordinary)).toEqual({});
      expect(buildProjectFormData("project", replaced, "version", original).get("timeline")).toBe(
        "3 Sep 2026 – 5 Sep 2026",
      );

      const cleared = { ...original, startDate: "", endDate: "", unparsedTimeline: "" };
      expect(validateDraft(cleared, original, ordinary)).toEqual({});
      expect(buildProjectFormData("project", cleared, "version", original).get("timeline")).toBe(
        "",
      );
    }

    expect(parseTimelineRange("End date: 03 Sepjunk 2026")).toEqual({ start: "", end: "" });
    expect(parseTimelineRange("2026-09-03 − 05 Decjunk 2026")).toEqual({
      start: "2026-09-03",
      end: "",
    });
    expect(parseTimelineRange("03 sEpT 2026−05 September 2026")).toEqual({
      start: "2026-09-03",
      end: "2026-09-05",
    });
  });

  it("permits an unchanged legacy range only for an explicit ordinary save", () => {
    const original = makeDraft("2027-03-02−2027-03-01");
    expect([original.startDate, original.endDate]).toEqual(["2027-03-02", "2027-03-01"]);

    const unchanged = { ...original, summary: "Edited summary." };
    const edited = { ...unchanged, startDate: "2027-03-04" };
    const reverted = { ...edited, startDate: original.startDate };
    const fixed = { ...edited, endDate: "2027-03-05" };
    const invalid = { ...original, startDate: "2027-02-29" };
    const ordinary = { allowUnchangedLegacyOrder: true };
    const error = "End date must be on or after the start date";

    expect(validateDraft(unchanged, original)["edit-end"]).toBe(error);
    expect(validateDraft(unchanged, undefined, ordinary)["edit-end"]).toBe(error);
    expect(validateDraft(unchanged, original, ordinary)["edit-end"]).toBeUndefined();
    expect(validateDraft(edited, original, ordinary)["edit-end"]).toBe(error);
    expect(validateDraft(reverted, original, ordinary)["edit-end"]).toBeUndefined();
    expect(buildProjectFormData("project", reverted, "version", original).has("timeline")).toBe(
      false,
    );
    expect(validateDraft(fixed, original, ordinary)["edit-end"]).toBeUndefined();
    expect(buildProjectFormData("project", fixed, "version", original).get("timeline")).toBe(
      "4 Mar 2027 – 5 Mar 2027",
    );
    expect(validateDraft(invalid, invalid, ordinary)["edit-start"]).toBe("Use a valid date.");
  });

  it("enforces date validity and trimmed ordering across altered reversals, fixes, and clears", () => {
    const original = makeDraft("2027-03-02−2027-03-01");
    const ordinary = { allowUnchangedLegacyOrder: true };
    const orderError = "End date must be on or after the start date";

    expect(
      validateDraft({ ...original, endDate: "2027-02-28" }, original, ordinary)["edit-end"],
    ).toBe(orderError);
    expect(
      validateDraft({ ...original, startDate: " 2027-03-04" }, original, ordinary)["edit-end"],
    ).toBe(orderError);

    const cleared = { ...original, startDate: "", endDate: "" };
    expect(validateDraft(cleared, original)["edit-end"]).toBeUndefined();
    expect(buildProjectFormData("project", cleared, "version", original).get("timeline")).toBe("");

    const startOnly = { ...original, endDate: "" };
    expect(validateDraft(startOnly, original)["edit-end"]).toBeUndefined();
    expect(buildProjectFormData("project", startOnly, "version", original).get("timeline")).toBe(
      "2 Mar 2027",
    );

    const invalidEnd = { ...original, endDate: "2027-02-29" };
    expect(validateDraft(invalidEnd, original, ordinary)["edit-end"]).toBe("Use a valid date.");
    expect(validateDraft(invalidEnd, invalidEnd, ordinary)["edit-end"]).toBe("Use a valid date.");

    const invalidStartBeforeEnd = { ...original, startDate: "2027-02-29", endDate: "2027-02-01" };
    const invalidStartErrors = validateDraft(invalidStartBeforeEnd, original, ordinary);
    expect(invalidStartErrors["edit-start"]).toBe("Use a valid date.");
    expect(invalidStartErrors["edit-end"]).toBeUndefined();

    expect(
      validateDraft({ ...original, endDate: "2027-13-01" }, original, ordinary)["edit-end"],
    ).toBe("Use a valid date.");
  });

  it("restricts unchanged legacy timeline order to stamped, dirty, unlocked unpublished saves", () => {
    const ordinary = {
      published: false,
      publicLocked: false,
      correcting: false,
      version: "2026-10-01T00:00:00.000Z",
      supportedDirty: true,
      formHasTimeline: false,
    };

    expect(canAllowUnchangedLegacyTimeline(ordinary)).toBe(true);
    expect(canAllowUnchangedLegacyTimeline({ ...ordinary, published: true })).toBe(false);
    expect(
      canAllowUnchangedLegacyTimeline({ ...ordinary, published: true, publicLocked: true }),
    ).toBe(false);
    expect(canAllowUnchangedLegacyTimeline({ ...ordinary, publicLocked: true })).toBe(false);
    expect(canAllowUnchangedLegacyTimeline({ ...ordinary, correcting: true })).toBe(false);
    expect(canAllowUnchangedLegacyTimeline({ ...ordinary, version: "" })).toBe(false);
    expect(canAllowUnchangedLegacyTimeline({ ...ordinary, version: "   " })).toBe(false);
    expect(canAllowUnchangedLegacyTimeline({ ...ordinary, supportedDirty: false })).toBe(false);
    expect(canAllowUnchangedLegacyTimeline({ ...ordinary, formHasTimeline: true })).toBe(false);
  });

  it("parses fixture, ISO and spaced timeline ranges without splitting date hyphens", () => {
    expect(parseTimelineRange("11 Aug 2026–04 Sep 2026")).toEqual({
      start: "2026-08-11",
      end: "2026-09-04",
    });
    expect(parseTimelineRange("2026-08-11")).toEqual({ start: "2026-08-11", end: "" });
    expect(parseTimelineRange("2026-08-11 – 2026-09-04")).toEqual({
      start: "2026-08-11",
      end: "2026-09-04",
    });
    expect(parseTimelineRange("31 Aug 2026 – 15 Sep 2026")).toEqual({
      start: "2026-08-31",
      end: "2026-09-15",
    });
    expect(formatTimeline("2026-08-31", "2026-09-15")).toBe("31 Aug 2026 – 15 Sep 2026");
    expect(formatTimeline("", "2026-09-04")).toBe("End date: 4 Sep 2026");
    expect(parseTimelineRange(formatTimeline("", "2026-09-04"))).toEqual({
      start: "",
      end: "2026-09-04",
    });
  });

  it("keeps budget bar width in range while reporting usage above 100 percent", () => {
    expect(budgetUsage(125_000, 100_000)).toEqual({
      planned: 100_000,
      percent: 125,
      over: true,
      barWidth: 100,
    });
    expect(budgetUsage(0, 0)).toEqual({ planned: 0, percent: 0, over: false, barWidth: 0 });
  });

  it("initializes progress from the project status detail", () => {
    expect(makeDraft().progress).toBe("73");
  });

  it("treats image paths as images and captions or documents as neutral placeholders", () => {
    expect(isImagePath("/images/projects/project-basa-cover.jpg")).toBe(true);
    expect(isImagePath("https://www.vsu.edu.ph/evidence/photo.webp?size=large")).toBe(true);
    expect(isImagePath("https://example.org/evidence/photo.webp")).toBe(false);
    expect(isImagePath("Reading corner setup")).toBe(false);
    expect(isImagePath("/documents/RS-CUR-001.pdf")).toBe(false);
  });

  it("resolves caption-only fixture photos to the same project assets shown publicly", () => {
    expect(projectPhotoSource("project-basa", 0, "Reading corner setup")).toBe(
      "/images/projects/project-basa-1.jpg",
    );
    expect(projectPhotoSource("project-basa", 6, "A final caption")).toBe(
      "/images/projects/project-basa-cover.jpg",
    );
    expect(projectPhotoSource("other-project", 0, "/images/projects/custom-evidence.jpg")).toBe(
      "/images/projects/custom-evidence.jpg",
    );
    expect(projectPhotoSource("other-project", 0, "Missing path caption")).toBe(
      "/images/projects/other-project-cover.jpg",
    );
  });

  it("reports the exact end-date error for a reversed date range", () => {
    const draft = makeDraft();
    const errors = validateDraft({ ...draft, startDate: "2026-09-05", endDate: "2026-09-04" });
    expect(errors["edit-end"]).toBe("End date must be on or after the start date");
  });

  it("requires a complete label and date for every added milestone", () => {
    const draft = makeDraft();
    const errors = validateDraft({
      ...draft,
      milestones: [{ key: "new", label: "", date: "" }],
    });
    expect(errors["edit-milestone-label-0"]).toBe(
      "Milestone 1 needs a label of 3 to 120 characters.",
    );
    expect(errors["edit-milestone-date-0"]).toBe("Milestone 1 needs a valid date.");
  });

  it("sorts dated milestones chronologically and keeps blank dates last", () => {
    const milestones = [
      { key: "later", label: "Later", date: "2026-09-20" },
      { key: "blank", label: "Unscheduled", date: "" },
      { key: "earlier", label: "Earlier", date: "2026-09-01" },
    ];
    expect(sortMilestonesByDate(milestones).map(({ key }) => key)).toEqual([
      "earlier",
      "later",
      "blank",
    ]);
  });

  it("requires an explicit zero when a previously set budget amount is cleared", () => {
    const draft = makeDraft();
    const cleared = { ...draft, budgetPlannedCents: null };
    expect(validateDraft(cleared, draft)["edit-budget-planned"]).toBe(
      "Enter ₱0.00 to clear this amount.",
    );
    expect(validateDraft({ ...cleared, budgetPlannedCents: 0 }, draft)).not.toHaveProperty(
      "edit-budget-planned",
    );
  });

  it("counts field length in the same units as the shared HTML maxLength controls", () => {
    const draft = makeDraft();
    expect(validateDraft({ ...draft, name: "😀".repeat(60) })).not.toHaveProperty("edit-name");
    expect(validateDraft({ ...draft, name: "😀".repeat(61) })).toHaveProperty("edit-name");
  });

  it("keeps unsupported edits dirty while separating fields the DAL can save", () => {
    const baseline = makeDraft();
    const changed = {
      ...baseline,
      summary: "Updated summary",
      tags: ["Access"],
      progress: "74",
      linkedDocs: [
        { id: "RS-CUR-001", title: "Resolution", type: "Resolution", date: "1 Sep 2026" },
      ],
    };
    expect(projectPersistenceSnapshot(changed)).not.toBe(projectPersistenceSnapshot(baseline));
    expect(unsupportedProjectChanges(baseline, changed)).toEqual([
      "tags",
      "progress",
      "linked records",
    ]);
  });

  it("serializes the DAL-supported project fields and omits unchanged web addresses", () => {
    const draft = makeDraft();
    const data = buildProjectFormData("PROJ-2026-001", draft, "2026-10-01T00:00:00.000Z");
    expect(data.get("id")).toBe("PROJ-2026-001");
    expect(data.get("summary")).toBe("Reading corners support learning.");
    expect(data.get("timeline")).toBe("11 Aug 2026 – 4 Sep 2026");
    expect(data.get("budgetPlanned")).toBe("1000.00");
    expect(data.get("slug")).toBeNull();
    expect(data.get("version")).toBe("2026-10-01T00:00:00.000Z");
  });

  it("carries an empty version stamp as-is so the server rejects a blind overwrite", () => {
    const draft = makeDraft();
    const data = buildProjectFormData("PROJ-2026-001", draft, "");
    expect(data.get("version")).toBe("");
  });

  it("omits null budget values so unrelated edits preserve amounts that were not set", () => {
    const draft = makeDraft();
    const unconfigured = buildProjectFormData("PROJ-2026-001", {
      ...draft,
      budgetPlannedCents: null,
      budgetSpentCents: null,
    });
    expect(unconfigured.get("budgetPlanned")).toBeNull();
    expect(unconfigured.get("budgetSpent")).toBeNull();
  });
});

describe("project delete payload", () => {
  it("sends only the accepted fields and the stamp the form loaded", () => {
    const payload = buildProjectDeletePayload(
      "PROJ-2026-001",
      "  Created in error by a council officer  ",
      "2026-10-01T00:00:00.000Z",
    );
    expect(Object.keys(payload).sort()).toEqual(["expectedUpdatedAt", "id", "kind", "reason"]);
    expect(payload.kind).toBe("project");
    expect(payload.id).toBe("PROJ-2026-001");
    expect(payload.reason).toBe("Created in error by a council officer");
    expect(payload.expectedUpdatedAt).toBe("2026-10-01T00:00:00.000Z");
  });

  it("keeps an absent stamp empty so the server refuses a blind delete", () => {
    // A delete without the stamp would silently win a race against another
    // officer's change, so the payload must not invent one.
    const payload = buildProjectDeletePayload("PROJ-2026-001", "Created in error", "");
    expect(payload.expectedUpdatedAt).toBe("");
  });
});

describe("project correction patch", () => {
  it("sends only the changed server-supported fields", () => {
    const baseline = makeDraft();
    expect(
      buildProjectCorrectionPatch(baseline, {
        ...baseline,
        name: "Corrected project",
        tags: ["local"],
        detailsPublic: false,
      }),
    ).toEqual({ name: "Corrected project" });
  });

  it("preserves zero money and explicit cleared lists", () => {
    const baseline = { ...makeDraft(), linkedReceipts: [] };
    expect(
      buildProjectCorrectionPatch(baseline, {
        ...baseline,
        budgetSpentCents: 0,
        objectives: [],
        sdgs: [],
      }),
    ).toEqual({ budgetSpentCents: 0, objectives: [], sdgs: [] });
  });

  it("does not turn whitespace normalization into an extra correction", () => {
    const baseline = makeDraft();
    expect(
      buildProjectCorrectionPatch(baseline, { ...baseline, name: ` ${baseline.name} ` }),
    ).toEqual({});
  });
});

describe("project save gate", () => {
  const open = {
    supportedDirty: true,
    hasErrors: false,
    pending: false,
    versionKnown: true,
    stampRefreshing: false,
  };

  it("arms the write only when dirty, valid, idle, stamped and settled", () => {
    expect(canSubmitProjectSave(open)).toBe(true);
  });

  it("blocks a clean form, an invalid form and an in-flight save", () => {
    expect(canSubmitProjectSave({ ...open, supportedDirty: false })).toBe(false);
    expect(canSubmitProjectSave({ ...open, hasErrors: true })).toBe(false);
    expect(canSubmitProjectSave({ ...open, pending: true })).toBe(false);
  });

  it("blocks an unstamped form and a stamp mid-refresh", () => {
    // Both cases would otherwise send a stale or empty stamp and falsely
    // conflict or blindly overwrite.
    expect(canSubmitProjectSave({ ...open, versionKnown: false })).toBe(false);
    expect(canSubmitProjectSave({ ...open, stampRefreshing: true })).toBe(false);
    expect(canSubmitProjectSave({ ...open, stampBlocked: true })).toBe(false);
  });
});

describe("project visibility and refresh helpers", () => {
  it("computes public project href only from saved public visibility and readiness", () => {
    expect(isProjectTermPublished({ publicationStatus: "published", isPublished: false })).toBe(
      true,
    );
    expect(isProjectTermPublished({ publicationStatus: "draft", isPublished: true })).toBe(false);
    expect(isProjectTermPublished({ publicationStatus: "archived", isPublished: true })).toBe(
      false,
    );
    expect(isProjectTermPublished({ isPublished: true })).toBe(true);
    expect(isProjectTermPublished(null)).toBe(false);

    expect(
      projectPublicHref({
        published: true,
        savedDetailsPublic: true,
        savedSlug: "project-basa",
        publicPageReady: true,
      }),
    ).toBe("/projects/project-basa");
    expect(
      projectPublicHref({
        published: false,
        savedDetailsPublic: true,
        savedSlug: "project-basa",
      }),
    ).toBeUndefined();
    expect(
      projectPublicHref({
        published: true,
        savedDetailsPublic: false,
        savedSlug: "project-basa",
      }),
    ).toBeUndefined();
    expect(
      projectPublicHref({
        published: true,
        savedDetailsPublic: true,
        savedSlug: "project-basa",
        publicPageReady: false,
      }),
    ).toBeUndefined();
    expect(
      projectPublicHref({
        published: true,
        savedDetailsPublic: true,
        savedSlug: "project-basa",
        visibilityUncertain: true,
      }),
    ).toBeUndefined();
    expect(
      projectPublicHref({
        published: true,
        savedDetailsPublic: true,
        savedSlug: "project-basa",
        stampStale: true,
      }),
    ).toBeUndefined();
  });

  it("builds versioned visibility-only PATCH payloads and separates content snapshots", () => {
    const base = makeDraft();
    const visibilityOnly = { ...base, detailsPublic: false };
    expect(projectContentPersistenceSnapshot(visibilityOnly)).toBe(
      projectContentPersistenceSnapshot(base),
    );
    expect(projectPersistenceSnapshot(visibilityOnly)).not.toBe(projectPersistenceSnapshot(base));

    expect(
      buildProjectVisibilityPatch({
        id: "PROJ-1",
        baseline: base,
        draft: visibilityOnly,
        expectedUpdatedAt: "  2026-10-01T00:00:00Z  ",
        reason: "  Hidden pending audit review.  ",
      }),
    ).toEqual({
      id: "PROJ-1",
      expectedUpdatedAt: "2026-10-01T00:00:00Z",
      detailsPublic: false,
      reason: "Hidden pending audit review.",
    });
    expect(
      buildProjectVisibilityPatch({
        id: "PROJ-1",
        baseline: base,
        draft: visibilityOnly,
        expectedUpdatedAt: "   ",
      }),
    ).toBeNull();
    expect(
      buildProjectVisibilityPatch({
        id: "PROJ-1",
        baseline: base,
        draft: base,
        expectedUpdatedAt: "2026-10-01T00:00:00Z",
      }),
    ).toBeNull();
  });

  it("classifies visibility PATCH responses into success, conflict, failed and uncertain", () => {
    const req = { detailsPublic: false };
    expect(
      classifyVisibilityPatchResponse(
        200,
        { saved: true, project: { detailsPublic: false, cardMetaPublic: true } },
        req,
        true,
      ),
    ).toEqual({ kind: "success", mode: "live", detailsPublic: false, cardMetaPublic: true });
    expect(classifyVisibilityPatchResponse(200, { preview: true }, req, true)).toEqual({
      kind: "success",
      mode: "sandbox",
      detailsPublic: false,
    });
    expect(
      classifyVisibilityPatchResponse(
        200,
        { saved: true, project: { detailsPublic: true } },
        req,
        true,
      ),
    ).toEqual({ kind: "uncertain" });
    expect(classifyVisibilityPatchResponse(200, {}, req, true)).toEqual({ kind: "uncertain" });
    expect(classifyVisibilityPatchResponse(503, { error: "upstream_error" }, req, true)).toEqual({
      kind: "uncertain",
    });
    expect(classifyVisibilityPatchResponse(409, { error: "project_conflict" }, req, true)).toEqual({
      kind: "conflict",
    });
    expect(
      classifyVisibilityPatchResponse(
        400,
        { error: "invalid_payload", errors: ["Write at least 10 characters."] },
        req,
        true,
      ),
    ).toEqual({
      kind: "failed",
      message: "Write at least 10 characters.",
      versionInvalid: false,
      reasonError: "Write at least 10 characters.",
    });
    expect(
      classifyVisibilityPatchResponse(
        400,
        { error: "invalid_payload", errors: ["Reload and review before saving."] },
        req,
        true,
      ),
    ).toEqual({
      kind: "failed",
      message: "Reload and review before saving.",
      versionInvalid: true,
    });
    expect(classifyVisibilityPatchResponse(429, { error: "rate_limited" }, req, true)).toEqual({
      kind: "failed",
      message: "Too many changes. Wait a moment and try again.",
      versionInvalid: false,
    });
  });

  it("reconciles stamp refresh transitions without trapping unchanged refreshes", () => {
    // Unchanged matching refresh clears refreshing to ready.
    expect(
      reconcileProjectStampRefresh({
        stampState: { kind: "refreshing", previousVersion: "v1", reason: "visibility-saved" },
        currentVersion: "v1",
        loadedServerVersion: "v1",
        serverVersion: "v1",
        baselineMatchesServer: true,
        currentNotice: "",
      }),
    ).toEqual({ stampState: { kind: "ready" }, version: "v1", notice: "" });

    // Unchanged stale refresh clears refreshing into stale with reload guidance.
    const staleRefresh = reconcileProjectStampRefresh({
      stampState: { kind: "refreshing", previousVersion: "v1", reason: "visibility-saved" },
      currentVersion: "v1",
      loadedServerVersion: "v1",
      serverVersion: "v1",
      baselineMatchesServer: false,
      currentNotice: "",
    });
    expect(staleRefresh.stampState).toEqual({ kind: "stale" });
    expect(staleRefresh.notice).toMatch(/Reload/i);

    // Later fresh matching refresh recovers from stale to ready.
    expect(
      reconcileProjectStampRefresh({
        stampState: { kind: "stale" },
        currentVersion: "v1",
        loadedServerVersion: "v1",
        serverVersion: "v2",
        baselineMatchesServer: true,
        currentNotice: staleRefresh.notice,
      }),
    ).toEqual({ stampState: { kind: "ready" }, version: "v2", notice: "" });

    // Uncertain state stays fail-closed across refreshes until full reload.
    expect(
      reconcileProjectStampRefresh({
        stampState: { kind: "uncertain" },
        currentVersion: "v1",
        loadedServerVersion: "v1",
        serverVersion: "v2",
        baselineMatchesServer: true,
        currentNotice: "May not have saved.",
      }),
    ).toEqual({
      stampState: { kind: "uncertain" },
      version: "v1",
      notice: "May not have saved.",
    });
  });

  it("marks combined-conflict stale when seeded V2 is followed by newer conflicting V3 and allows clean retry on unchanged synthetic V2", () => {
    const initialReloadNotice =
      "Project details were saved, but page visibility could not be saved because the project changed. Reload to get the latest version, then review the switches.";

    // Seeded V2 matching saved detail baseline clears refreshing to ready with retry-only notice (no Reload instructions).
    const afterSeededV2 = reconcileProjectStampRefresh({
      stampState: { kind: "refreshing", previousVersion: "v2", reason: "combined-conflict" },
      currentVersion: "v2",
      loadedServerVersion: "v1",
      serverVersion: "v2",
      baselineMatchesServer: true,
      currentNotice: initialReloadNotice,
    });
    expect(afterSeededV2.stampState).toEqual({ kind: "ready" });
    expect(afterSeededV2.version).toBe("v2");
    expect(afterSeededV2.notice).toMatch(/page visibility could not be saved/i);
    expect(afterSeededV2.notice).not.toMatch(/reload|changed|conflict|version/i);

    // Unchanged confirmed synthetic conflict (router.refresh also returns V2 matching baseline) stays ready without Reload instructions.
    const afterConfirmedSyntheticV2 = reconcileProjectStampRefresh({
      stampState: afterSeededV2.stampState,
      currentVersion: afterSeededV2.version,
      loadedServerVersion: "v2",
      serverVersion: "v2",
      baselineMatchesServer: true,
      currentNotice: afterSeededV2.notice,
    });
    expect(afterConfirmedSyntheticV2).toEqual(afterSeededV2);

    // Real concurrent conflict: newer V3 with different baseline arrives after seeded V2 -> MUST become stale on V2 with Reload guidance!
    const afterConflictingV3 = reconcileProjectStampRefresh({
      stampState: afterSeededV2.stampState,
      currentVersion: afterSeededV2.version,
      loadedServerVersion: "v2",
      serverVersion: "v3",
      baselineMatchesServer: false,
      currentNotice: afterSeededV2.notice,
    });
    expect(afterConflictingV3.stampState).toEqual({ kind: "stale" });
    expect(afterConflictingV3.version).toBe("v2");
    expect(afterConflictingV3.notice).toMatch(/could not be saved.*Reload/i);

    // Even from a normal ready state, a newer conflicting server version marks the editor stale instead of remaining ready.
    const readyThenConflictingV3 = reconcileProjectStampRefresh({
      stampState: { kind: "ready" },
      currentVersion: "v2",
      loadedServerVersion: "v2",
      serverVersion: "v3",
      baselineMatchesServer: false,
      currentNotice: "",
    });
    expect(readyThenConflictingV3.stampState).toEqual({ kind: "stale" });
    expect(readyThenConflictingV3.version).toBe("v2");
    expect(readyThenConflictingV3.notice).toMatch(/Reload/i);
  });
});

describe("pickActiveSection", () => {
  const sections = [{ id: "a" }, { id: "b" }, { id: "c" }];
  it("prefers the last visible section, like the scroll spy", () => {
    expect(pickActiveSection(["a", "b"], false, sections)).toBe("b");
  });
  it("pins the final section at the bottom of the document", () => {
    // Short tail sections never intersect down there; without the fallback
    // the highlight stalls on an earlier section. Fails on the old
    // last-visible-only observer.
    expect(pickActiveSection([], true, sections)).toBe("c");
    expect(pickActiveSection(["a"], true, sections)).toBe("c");
  });
  it("keeps the current highlight when nothing new is visible", () => {
    expect(pickActiveSection([], false, sections)).toBe(null);
  });
});
