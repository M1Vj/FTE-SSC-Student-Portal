import { publicPublication } from "../src/domain/amount-masking";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FeedbackDialog } from "../src/components/public/feedback-dialog";
import {
  DocumentsLibrary,
  libraryItemsForPublication,
} from "../src/components/public/documents-library";
import { FundsOverview } from "../src/components/public/funds-overview";
import { OfficerDirectory } from "../src/components/public/officer-directory";
import { ProjectsShowcase } from "../src/components/public/projects-showcase";
import { RecordsArchive } from "../src/components/public/records-archive";
import { AccessEntry } from "../src/components/public/access-entry";
import {
  ResponsiveDialog,
  type ResponsiveDialogProps,
} from "../src/components/ui/responsive-dialog";
import {
  CURRENT_PUBLICATION as RAW_CURRENT_PUBLICATION,
  PUBLIC_TERMS,
} from "../src/domain/public-board-fixture";

const CURRENT_PUBLICATION = publicPublication(RAW_CURRENT_PUBLICATION, "off");

const term = { ...PUBLIC_TERMS[0], isCurrent: true };

describe("public accessibility contracts", () => {
  it("scopes the empty state to the search list, not separately shown meeting uploads", () => {
    const publication = {
      ...CURRENT_PUBLICATION,
      records: [],
      reports: [],
      financeDocuments: [],
      expenses: [],
    };
    const markup = renderToStaticMarkup(
      createElement(
        DocumentsLibrary,
        { publication, term },
        createElement("a", { href: "/test-meeting.pdf" }, "Published meeting upload"),
      ),
    );

    expect(markup).toContain(
      'class="public-documents-results-count sr-only" role="status" aria-live="polite" aria-atomic="true">No documents in this list for the selected semester yet.</p>',
    );
    expect(markup).toContain('class="public-documents-empty" aria-hidden="true"');
    expect(markup).toContain("Published meeting upload");
    expect(markup).not.toContain("No matching documents.");
  });

  it("does not show an empty state when the semester has public documents", () => {
    expect(libraryItemsForPublication(CURRENT_PUBLICATION).length).toBeGreaterThan(0);
    const markup = renderToStaticMarkup(
      createElement(DocumentsLibrary, { publication: CURRENT_PUBLICATION, term }),
    );

    expect(markup).not.toContain("No documents in this list for the selected semester yet.");
    expect(markup).not.toContain("No matching documents.");
  });

  it("uses pressed filter buttons instead of incomplete tab semantics", () => {
    const markup = renderToStaticMarkup(
      createElement(RecordsArchive, { publication: RAW_CURRENT_PUBLICATION, term }),
    );

    expect(markup).not.toContain('role="tablist"');
    expect(markup).not.toContain('role="tab"');
    expect(markup).toContain('role="group"');
    expect(markup).toContain('aria-pressed="true"');
    expect(markup).toContain('aria-pressed="false"');
  });

  it("gives the featured record the same anchor target used by evidence search", () => {
    const markup = renderToStaticMarkup(
      createElement(RecordsArchive, { publication: RAW_CURRENT_PUBLICATION, term }),
    );
    const featured =
      CURRENT_PUBLICATION.records.find((record) => record.status === "Published") ??
      CURRENT_PUBLICATION.records[0];
    expect(featured).toBeTruthy();
    expect(markup).toContain(`id="records-${featured?.id}"`);
  });

  it("uses one compact record row per publication instead of a duplicate featured card", () => {
    const markup = renderToStaticMarkup(
      createElement(RecordsArchive, { publication: RAW_CURRENT_PUBLICATION, term }),
    );

    expect(markup).not.toContain("public-record-feature");
    expect(markup).not.toContain("public-record-group-empty");
  });

  it("keeps the financial pulse and category labels readable", () => {
    const markup = renderToStaticMarkup(
      createElement(FundsOverview, { publication: CURRENT_PUBLICATION, term }),
    );
    expect(markup).toContain("Available balance");
    expect(markup).toContain("Opening funds");
    expect(markup).toContain("Published inflow");
    expect(markup).toContain("Spent");
    expect(markup).toContain("Semestral Budget");
    expect(markup).toContain("Available");
  });

  it("calculates term attendance percentages and places meeting totals in the disclosure", () => {
    const markup = renderToStaticMarkup(
      createElement(OfficerDirectory, { publication: CURRENT_PUBLICATION, term }),
    );

    const meetings = CURRENT_PUBLICATION.meetings.filter(
      (meeting) => meeting.termId === CURRENT_PUBLICATION.termId,
    );
    const expectedPercentages = new Map(
      CURRENT_PUBLICATION.people.map((person) => {
        const statuses = new Map(
          CURRENT_PUBLICATION.attendance
            .filter(
              (record) =>
                record.termId === CURRENT_PUBLICATION.termId && record.personId === person.id,
            )
            .map((record) => [record.meetingId, record.status]),
        );
        const attended = meetings.filter((meeting) => {
          const status = statuses.get(meeting.id);
          return status === "Present" || status === "Late";
        }).length;
        return [
          person.id,
          meetings.length ? `${Math.round((attended / meetings.length) * 100)}%` : "—",
        ] as const;
      }),
    );
    const cards =
      markup.match(/<article class="officer-card(?:\s+[^"]*)?"[\s\S]*?<\/article>/gu) ?? [];

    expect(cards).toHaveLength(CURRENT_PUBLICATION.appointments.length);
    for (const card of cards) {
      const personId = card.match(/data-officer-id="([^"]+)"/u)?.[1];
      const percentage = card.match(/Present \d+ · (\d+%)/u)?.[1];
      expect(personId).toBeTruthy();
      expect(percentage).toBe(expectedPercentages.get(personId ?? ""));
    }

    const disclosure = markup.match(
      /<section class="attendance-disclosure"[\s\S]*?<\/section>/u,
    )?.[0];
    expect(disclosure).toBeDefined();
    expect(disclosure).toContain(
      'id="dialogMetricToggle" type="button" aria-expanded="false" aria-controls="attendancePanel"',
    );
    expect(disclosure).toContain('id="attendancePanel" hidden=""');
    expect(disclosure).toContain(
      'id="dialogBreakdown" role="group" aria-label="Attendance status totals"',
    );
    expect(disclosure).toContain('id="attendanceList" aria-label="Term meeting attendance"');
  });

  it("gives named generic groups a valid grouping role and keeps count labels semantic", () => {
    const fundsMarkup = renderToStaticMarkup(
      createElement(FundsOverview, { publication: CURRENT_PUBLICATION, term }),
    );
    expect(fundsMarkup).toContain('class="funds-explorer"');

    const officerMarkup = renderToStaticMarkup(
      createElement(OfficerDirectory, { publication: CURRENT_PUBLICATION, term }),
    );
    expect(officerMarkup).toContain(
      'id="dialogBreakdown" role="group" aria-label="Attendance status totals"',
    );

    const projectsMarkup = renderToStaticMarkup(
      createElement(ProjectsShowcase, { publication: RAW_CURRENT_PUBLICATION, term }),
    );
    expect(projectsMarkup).toMatch(
      /class="[^"]*\bpublic-project-gallery-filters\b[^"]*" role="group" aria-label="Filter projects by status"/u,
    );

    const recordsMarkup = renderToStaticMarkup(
      createElement(RecordsArchive, { publication: RAW_CURRENT_PUBLICATION, term }),
    );
    expect(recordsMarkup).not.toMatch(/class="public-record-group-count"[^>]*aria-label=/u);
    expect(recordsMarkup).toContain('class="sr-only"> records</span>');
  });

  it("assigns an explicit id to the native responsive dialog", () => {
    const markup = renderToStaticMarkup(
      createElement(
        ResponsiveDialog,
        {
          id: "test-responsive-dialog",
          open: false,
          onOpenChange: () => undefined,
          title: "Test dialog",
        } as unknown as ResponsiveDialogProps,
        createElement("p", null, "Dialog content"),
      ),
    );

    expect(markup).toContain('<dialog id="test-responsive-dialog"');
  });

  it("points feedback and attendance controls at their native dialog ids", () => {
    const feedbackMarkup = renderToStaticMarkup(createElement(FeedbackDialog));
    expect(feedbackMarkup).toContain('aria-controls="public-feedback-dialog"');
    expect(feedbackMarkup).toContain('<dialog id="public-feedback-dialog"');

    const officerMarkup = renderToStaticMarkup(
      createElement(OfficerDirectory, { publication: CURRENT_PUBLICATION, term }),
    );
    expect(officerMarkup).toContain('aria-haspopup="dialog" aria-controls="profileDialog"');
    expect(officerMarkup).toContain('<dialog class="officer-profile-dialog" id="profileDialog"');
    expect(officerMarkup).toContain(
      'id="dialogMetricToggle" type="button" aria-expanded="false" aria-controls="attendancePanel"',
    );
    expect(officerMarkup).toContain(
      '<div class="attendance-panel" id="attendancePanel" hidden="">',
    );
    expect(officerMarkup.match(/id="profileDialog"/gu)?.length).toBe(1);
    expect(officerMarkup.match(/id="attendancePanel"/gu)?.length).toBe(1);
  });

  it("keeps the access entry panel out of nested complementary landmarks", () => {
    const markup = renderToStaticMarkup(createElement(AccessEntry));

    expect(markup).toContain('class="public-access-entry-panel"');
    expect(markup).not.toContain("<aside");
  });

  it("keeps records and reports in one browseable document library", () => {
    const markup = renderToStaticMarkup(
      createElement(DocumentsLibrary, { publication: CURRENT_PUBLICATION, term }),
    );

    expect(markup).toContain('id="documents"');
    expect(markup).toContain('id="records"');
    expect(markup).toContain('id="reports"');
    const items = libraryItemsForPublication(CURRENT_PUBLICATION);
    expect(markup).toContain(
      '<div id="records" class="public-documents-list-region" role="region" aria-label="Document list"',
    );
    expect(markup.replace(/<!-- -->/g, "")).toContain(
      `<p class="public-documents-results-count sr-only" role="status" aria-live="polite" aria-atomic="true">${items.length} of ${items.length} documents</p>`,
    );
    expect(markup).not.toContain("public-documents-count");
    expect(markup).toContain('id="public-documents-search"');
    expect(markup).toContain('id="public-documents-scope"');
    expect(markup).toContain('<option value="reports">Reports</option>');
    expect(markup).toContain('id="docSortTrigger"');
    expect(markup).not.toMatch(/role="tab(list)?"/u);
    expect(markup).not.toContain("data-documents-expand=");
    expect(markup.match(/data-public-document="true"/gu)?.length).toBe(items.length);
    for (const kind of ["records", "reports", "finance"] as const) {
      expect(markup.match(new RegExp(`data-document-kind="${kind}"`, "gu"))?.length).toBe(
        items.filter((item) => item.kind === kind).length,
      );
    }
    expect(markup).toContain('id="reports" class="public-documents-hash-anchor"');
    expect(markup).toContain(`id="records-${CURRENT_PUBLICATION.records[0]?.id}"`);
    expect(markup).toContain(`id="reports-${CURRENT_PUBLICATION.reports[0]?.id}"`);
    expect(markup).not.toContain("document-viewer-iframe");
  });

  it("disambiguates generic action text with screen reader context", () => {
    const markup = renderToStaticMarkup(
      createElement(DocumentsLibrary, { publication: CURRENT_PUBLICATION, term }),
    );
    const actions = markup.match(/<button[^>]*class="record-open[^>]*>[\s\S]*?<\/button>/gu) ?? [];
    expect(actions.length).toBeGreaterThan(0);
    for (const action of actions) {
      expect(action).toMatch(/aria-label="View document for [^"]+"/u);
    }
  });

  it("defines high-contrast --focus token exceeding 8:1 contrast on white", () => {
    const globalsCss = readFileSync(resolve(process.cwd(), "styles/globals.css"), "utf8");
    expect(globalsCss).toMatch(/--focus:\s*#094bc9;/);
  });

  it("sets definition term text token --ds-ink-subtle to #475569 for 5.4:1 contrast", () => {
    const tokensCss = readFileSync(resolve(process.cwd(), "src/design-system/tokens.css"), "utf8");
    expect(tokensCss).toMatch(/--ds-ink-subtle:\s*#475569;/);
    const publicCss = readFileSync(resolve(process.cwd(), "styles/public-experience.css"), "utf8");
    expect(publicCss).toMatch(/\.document-viewer-meta-grid dt\s*\{[^}]*color:\s*#475569;/);
  });

  it("ensures focus rings on finance-link, sort-option, and spending segments without outline: none", () => {
    const docsCss = readFileSync(
      resolve(process.cwd(), "src/design-system/reference-documents.css"),
      "utf8",
    );
    expect(docsCss).toMatch(/\.finance-link button:focus-visible\s*\{[^}]*outline:\s*2px solid/);
    expect(docsCss).not.toMatch(/\.finance-link button:focus-visible\s*\{[^}]*outline:\s*none/);
    expect(docsCss).toMatch(/\.sort-option:focus-visible\s*\{[^}]*outline:\s*2px solid/);
    expect(docsCss).not.toMatch(/\.sort-option:focus-visible\s*\{[^}]*outline:\s*none/);

    const spendingCss = readFileSync(
      resolve(process.cwd(), "src/design-system/reference-spending.css"),
      "utf8",
    );
    expect(spendingCss).toMatch(
      /\.public-experience #funds \.seg:focus-visible\s*\{[^}]*outline:\s*2px solid/,
    );
    expect(spendingCss).not.toMatch(
      /\.public-experience #funds \.seg:focus-visible\s*\{[^}]*outline:\s*none/,
    );
  });

  it("includes summary and iframe in ResponsiveDialog focus trap selector and restores focus on unmount", () => {
    const dialogSource = readFileSync(
      resolve(process.cwd(), "src/components/ui/responsive-dialog.tsx"),
      "utf8",
    );
    expect(dialogSource).toContain("summary");
    expect(dialogSource).toContain("iframe");
    expect(dialogSource).toContain("lastOpenerRef");
    expect(dialogSource).toMatch(/const opener = openerRef\.current \?\? lastOpenerRef\.current;/);
  });
});

describe("public components dropdown/image/landmark contracts (M1b-C)", () => {
  const componentSource = (file: string): string =>
    readFileSync(resolve(process.cwd(), `src/components/public/${file}`), "utf8");

  it("keeps hero event photos prioritized for the active slide with responsive sizes", () => {
    const source = componentSource("event-hero.tsx");
    expect(source).toMatch(/priority=\{index === 0\}/);
    expect(source).toMatch(/sizes="\(max-width: 820px\) 100vw, 50vw"/);
  });

  it("prioritizes featured project imagery and sizes gallery images", () => {
    expect(componentSource("projects-showcase.tsx")).toMatch(/priority=\{featured\}/);
    expect(componentSource("project-details.tsx")).toMatch(/priority=\{index === 0\}/);
  });

  it("uses label-associated native selects for every public filter dropdown", () => {
    const labelled: ReadonlyArray<readonly [string, string]> = [
      ["records-list.tsx", "records-type-filter"],
      ["records-list.tsx", "records-year-filter"],
      ["funds-explorer-content.tsx", "funds-explorer-category"],
    ];
    for (const [file, id] of labelled) {
      const source = componentSource(file);
      expect(source).toContain(`htmlFor="${id}"`);
      expect(source).toContain(`id="${id}"`);
    }
    expect(componentSource("funds-overview.tsx")).not.toContain(
      'aria-label="Filter spending by category"',
    );
  });

  it("names every labelled filter/mobile group with role=group (axe unit-level)", () => {
    for (const file of [
      "all-projects.tsx",
      "records-list.tsx",
      "projects-list.tsx",
      "funds-overview.tsx",
      "reference-projects-carousel.tsx",
    ]) {
      const source = componentSource(file);
      const labelledDivs = source.match(/<div[^>]*aria-label="[^"]*"[^>]*>/g) ?? [];
      expect(labelledDivs.length).toBeGreaterThan(0);
      for (const div of labelledDivs) {
        expect(div).toMatch(/role="(group|region|note|img|status)"/);
      }
    }
  });
});
