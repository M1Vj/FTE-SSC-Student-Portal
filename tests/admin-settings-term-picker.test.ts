import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { AdminTerm } from "@/domain/terms";
import {
  TermCorrectionChanges,
  termMetaLine,
  termPickerLabel,
  termStatus,
} from "@/components/admin/settings/terms-section";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/components/admin/ui", async (original) => ({
  ...(await original<typeof import("@/components/admin/ui")>()),
  useToast: () => vi.fn(),
  useUnsavedChangesGuard: () => undefined,
}));

function term(index: number): AdminTerm {
  return {
    id: `term-${index}`,
    academicYear: `${2020 + index}-${2021 + index}`,
    semester: "First Semester",
    startsOn: `${2020 + index}-08-01`,
    endsOn: `${2020 + index}-12-01`,
    openingCents: 0,
    isCurrent: index === 1,
    isPublished: true,
    publicationStatus: "published",
    updatedAt: "2026-10-13T00:00:00Z",
  };
}

describe("compact Settings terms", () => {
  it("defaults to current and renders the same one-card markup for 3 and 8 terms", async () => {
    const { TermsSection } = await import("@/components/admin/settings/terms-section");
    const render = (count: number) =>
      renderToStaticMarkup(
        createElement(TermsSection, {
          initial: Array.from({ length: count }, (_, index) => term(index)),
          audit: [],
          unavailable: false,
          allowCorrections: false,
          action: vi.fn(),
        }),
      );
    const three = render(3);
    expect(three.match(/data-term-id=/g)).toHaveLength(1);
    expect(three).toContain('data-term-id="term-1"');
    expect(three).toContain("First Semester · AY 2021–2022");
    expect(three).toContain('aria-haspopup="listbox"');
    expect(three).toContain("admin-kit-button--primary");
    expect(three).not.toContain("adm-help-tip");
    // Inbox #2: one status chip — Current replaces Published for the current term.
    expect(three.match(/adm-status-chip/g)?.length).toBe(1);
    expect(three).toContain(">Current<");
    expect(three).not.toContain(">Published<");
    // Inbox #2: meta line uses human dates without repeating the term name.
    expect(three).toContain("AY 2021–2022 · 1 Aug 2021 – 1 Dec 2021");
    expect(three).not.toContain("<p>AY 2021–2022 · First Semester");
    // Inbox #3: Archive is not rendered for the current term (no greyed-out buttons).
    expect(three).not.toContain(">Archive<");
    expect(three).not.toContain("disabled");
    expect(render(8)).toBe(three);
  });
  it("uses semester/year labels and retains fallback publication states", () => {
    expect(termPickerLabel(term(6))).toBe("First Semester · AY 2026–2027");
    expect(termMetaLine(term(6))).toBe("AY 2026–2027 · 1 Aug 2026 – 1 Dec 2026");
    expect(
      termMetaLine({ academicYear: "2026-2027", startsOn: "2026-08-01", endsOn: "2026-12-19" }),
    ).toBe("AY 2026–2027 · 1 Aug 2026 – 19 Dec 2026");
    expect(termStatus({ ...term(1), publicationStatus: undefined, isPublished: false })).toBe(
      "archived",
    );
    expect(termStatus({ ...term(1), publicationStatus: "draft" })).toBe("draft");
  });
});

describe("Term correction preview", () => {
  const base = {
    label: "",
    semester: "First Semester",
    academicYear: "2026-2027",
    startsOn: "2026-08-01",
    endsOn: "2026-12-01",
    reason: "",
  };
  it("shows a legacy absent stored label becoming the proposed fallback", () => {
    const markup = renderToStaticMarkup(
      createElement(TermCorrectionChanges, {
        before: base,
        after: { ...base, label: "AY 2026–2027 · First Semester", endsOn: "2026-12-02" },
      }),
    );
    expect(markup).toContain("Term name / label");
    expect(markup).toContain("<del>Not set</del>");
    expect(markup).toContain("<ins>AY 2026–2027 · First Semester</ins>");
    expect(markup).toContain("End date");
  });
});
