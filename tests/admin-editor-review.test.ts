import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  initialDraft,
  type EditorSource,
} from "@/components/admin/projects/project-editor-helpers";
import { PhotosSection } from "@/components/admin/projects/editor/photos-section";
import { ObjectivesSection } from "@/components/admin/projects/editor/objectives-section";
import { TimelineSection } from "@/components/admin/projects/editor/timeline-section";
import { Button } from "@/components/admin/ui/buttons";

vi.mock("server-only", () => ({}));

const source: EditorSource = {
  name: "Review fixture",
  slug: "review-fixture",
  status: "Ongoing",
  summary: "",
  detailsPublic: false,
  cardMetaPublic: false,
  description: "",
  objectives: [],
  owner: "",
  budgetPlannedCents: null,
  budgetSpentCents: null,
  linkedReceipt: "",
  timeline: "",
  sdgsText: "",
  milestones: [],
  currentStatus: "",
  publicSections: null,
  photos: [],
  documents: [],
};

describe("admin editor review", () => {
  it.each([
    "Add objective",
    "Add milestone",
    "Add story section",
    "Add image by URL",
    "Add item",
    "Add note",
  ])("gives %s the kit plus icon without changing its label", (label) => {
    const html = renderToStaticMarkup(createElement(Button, {}, label));
    expect(html).toContain('type="button"');
    expect(html).toContain('class="admin-kit-button__icon" aria-hidden="true"');
    expect(html).toContain('d="M10 4v12M4 10h12"');
    expect(html).toContain(`<span>${label}</span>`);
  });
  it("omits the entire Photos section when there are no saved photos", () => {
    const html = renderToStaticMarkup(
      createElement(PhotosSection, {
        draft: initialDraft(source, []),
        projectName: source.name,
        coverSrc: "/images/projects/review-fixture-cover.jpg",
      }),
    );
    expect(html).toBe("");
  });

  it("shows saved photos and captions read-only without empty placeholders", () => {
    const html = renderToStaticMarkup(
      createElement(PhotosSection, {
        draft: initialDraft(
          { ...source, photos: [{ src: "/images/projects/project-basa-1.jpg", caption: "Setup" }] },
          [],
        ),
        projectName: source.name,
        coverSrc: "",
      }),
    );
    expect(html).toContain("Photos");
    expect(html).toContain("project-basa-1.jpg");
    expect(html).toContain("Setup");
    expect(html).not.toContain("project-editor-empty");
    expect(html).not.toContain(">Cover<");
    expect(html).not.toMatch(/<(?:input|button)/);
  });

  it.each([
    [ObjectivesSection, "Add objective"],
    [TimelineSection, "Add milestone"],
  ] as const)("uses a small secondary inline add action in %s", (Section, label) => {
    const html = renderToStaticMarkup(
      createElement(Section, { draft: initialDraft(source, []), errors: {}, onChange: vi.fn() }),
    );
    const button = html.match(new RegExp(`<button[^>]*>[\\s\\S]*?${label}</span></button>`))?.[0];
    expect(button).toContain("admin-kit-button--secondary");
    expect(button).toContain("admin-kit-button--sm");
    expect(button).toContain("admin-kit-inline-add");
    expect(button).toContain("admin-kit-button__icon");
  });

  it("shows an original malformed timeline verbatim with explicit replace and clear actions while leaving normal timelines clean", () => {
    const malformedHtml = renderToStaticMarkup(
      createElement(TimelineSection, {
        draft: initialDraft({ ...source, timeline: "2027-02-29−1 Mar 2027" }, []),
        errors: {},
        onChange: vi.fn(),
      }),
    );
    expect(malformedHtml).toContain("2027-02-29−1 Mar 2027");
    expect(malformedHtml).toContain("Replace timeline");
    expect(malformedHtml).toContain("Clear timeline");

    const lockedMalformedHtml = renderToStaticMarkup(
      createElement(TimelineSection, {
        draft: initialDraft({ ...source, timeline: "2027-02-29−1 Mar 2027" }, []),
        errors: {},
        locked: true,
        onChange: vi.fn(),
      }),
    );
    expect(lockedMalformedHtml).toContain("2027-02-29−1 Mar 2027");
    expect(lockedMalformedHtml).not.toContain("Replace timeline");

    const normalEndHtml = renderToStaticMarkup(
      createElement(TimelineSection, {
        draft: initialDraft({ ...source, timeline: "End date: 1 Mar 2027" }, []),
        errors: {},
        onChange: vi.fn(),
      }),
    );
    expect(normalEndHtml).not.toContain("Saved timeline");
    expect(normalEndHtml).not.toContain("Replace timeline");
  });

  it("keeps locked saved timeline and dates visible with a concise pending label while draft differs from baseline", () => {
    const legacy = "2027-02-29−1 Mar 2027";
    const baseline = initialDraft({ ...source, timeline: legacy }, []);
    const render = (draft: typeof baseline, locked: boolean, base = baseline) =>
      renderToStaticMarkup(
        createElement(TimelineSection, {
          draft,
          baseline: base,
          errors: {},
          locked,
          onChange: vi.fn(),
        }),
      );

    const clearedLocked = render(
      { ...baseline, startDate: "", endDate: "", unparsedTimeline: "" },
      true,
    );
    expect(clearedLocked).toContain("Saved timeline");
    expect(clearedLocked).toContain(legacy);
    expect(clearedLocked).toContain("1 Mar 2027");
    expect(clearedLocked).toContain("Pending timeline clear (not saved).");
    expect(clearedLocked).not.toContain("will be kept unchanged");
    expect(clearedLocked).not.toContain("Replace timeline");
    expect(clearedLocked).not.toContain("Clear timeline");

    const replaced = { ...baseline, endDate: "2027-03-02", unparsedTimeline: "" };
    const replacedLocked = render(replaced, true);
    expect(replacedLocked).toContain(legacy);
    expect(replacedLocked).toContain("1 Mar 2027");
    expect(replacedLocked).not.toContain("2 Mar 2027");
    expect(replacedLocked).toContain("Pending timeline replacement (not saved).");
    expect(replacedLocked).not.toContain("will be kept unchanged");
    expect(replacedLocked).not.toContain("Replace timeline");

    const partialLocked = render({ ...baseline, endDate: "2027-03-02" }, true);
    expect(partialLocked).toContain(legacy);
    expect(partialLocked).toContain("1 Mar 2027");
    expect(partialLocked).not.toContain("2 Mar 2027");
    expect(partialLocked).toContain("Pending timeline change (not saved).");
    expect(partialLocked).not.toContain("will be kept unchanged");

    const tbdBase = initialDraft({ ...source, timeline: "TBD − pending" }, []);
    const tbdCleared = render(
      { ...tbdBase, startDate: "", endDate: "", unparsedTimeline: "" },
      true,
      tbdBase,
    );
    expect(tbdCleared).toContain("Saved timeline");
    expect(tbdCleared).toContain("TBD − pending");
    expect(tbdCleared).toContain("Pending timeline clear (not saved).");

    const unlockedReplaced = render(replaced, false);
    expect(unlockedReplaced).toContain('value="2027-03-02"');
    expect(unlockedReplaced).not.toContain("Saved timeline");
    expect(unlockedReplaced).not.toContain("Pending timeline");

    const cleanLocked = render(baseline, true);
    expect(cleanLocked).toContain(legacy);
    expect(cleanLocked).not.toContain("Pending timeline");
  });
});
