import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FeedbackDialog } from "../src/components/public/feedback-dialog";
import { RecordsArchive } from "../src/components/public/records-archive";
import { TransparencyReports } from "../src/components/public/transparency-reports";
import type { AcademicTerm, TermPublication } from "../src/domain/public-board";
import {
  CURRENT_PUBLICATION,
  HISTORICAL_PUBLICATION,
  PUBLIC_TERMS,
} from "../src/domain/public-board-fixture";

const currentTerm: AcademicTerm = { ...PUBLIC_TERMS[0], isCurrent: true };
const historicalTerm: AcademicTerm = { ...PUBLIC_TERMS[1], isCurrent: false };

function renderReports(publication: TermPublication, term: AcademicTerm) {
  return renderToStaticMarkup(createElement(TransparencyReports, { publication, term }));
}

function renderRecords(publication: TermPublication, term: AcademicTerm) {
  return renderToStaticMarkup(createElement(RecordsArchive, { publication, term }));
}

describe("TransparencyReports copy and disclosure contract", () => {
  it("keeps the section heading direct and leaves global term context to the header", () => {
    const markup = renderReports(CURRENT_PUBLICATION, currentTerm);

    expect(markup).toContain("Open published reports and metadata.");
    expect(markup).not.toContain("make the publication legible at a glance");
    expect(markup).not.toContain("revision");
  });

  it("keeps each report fact visible once and puts context behind an accessible title control", () => {
    const markup = renderReports(CURRENT_PUBLICATION, currentTerm);
    const reportCount = CURRENT_PUBLICATION.reports.length;

    expect(markup.match(/public-title-disclosure-trigger/g)?.length).toBe(reportCount);
    expect(markup.match(/class="public-title-disclosure-panel"/g)?.length).toBe(reportCount);
    expect(markup.match(/File not attached/g)?.length ?? 0).toBe(0);
    // Report identifiers stay visible in the index and are not repeated by a
    // legacy labelled metadata sheet inside the preview dialog.
    expect(markup.match(/class="public-report-row-id">AR-2026-27<\/span>/g)?.length).toBe(1);
    expect(markup.match(/Report ID/g)?.length ?? 0).toBe(0);
    expect(markup).toMatch(
      /<h3[^>]*>\s*<button[^>]*class="public-title-disclosure-title"[^>]*aria-controls="[^"]+"[^>]*>Annual Accomplishment Report AY 2026–2027<\/button>\s*<\/h3>/u,
    );
    expect(markup).toMatch(/aria-expanded="false"/u);
    expect(markup).toMatch(/hidden=""/u);
    expect(markup).not.toContain(
      "The file is not attached; this view shows the published metadata only.",
    );
  });

  it("defers the report preview metadata until the dialog opens", () => {
    const markup = renderReports(CURRENT_PUBLICATION, currentTerm);

    expect(markup).not.toContain("Document details &amp; metadata");
    expect(markup.match(/public-document-modal-meta-grid/g)?.length ?? 0).toBe(0);
    expect(markup.match(/document-viewer-id-chip/g)?.length ?? 0).toBe(0);
    expect(markup).not.toContain('src="/documents/AR-2026-27.pdf"');
    expect(markup.match(/public-document-meta-value/g)?.length ?? 0).toBe(0);
  });

  it("defers the record preview metadata until the dialog opens", () => {
    const markup = renderRecords(CURRENT_PUBLICATION, currentTerm);

    expect(markup).not.toContain("Document details &amp; metadata");
    expect(markup.match(/public-document-modal-meta-grid/g)?.length ?? 0).toBe(0);
    expect(markup.match(/document-viewer-id-chip/g)?.length ?? 0).toBe(0);
    expect(markup).not.toContain('src="/documents/RS-CUR-001.pdf"');
    expect(markup.match(/public-document-meta-value/g)?.length ?? 0).toBe(0);
  });

  it("keeps historical report status and title data term-scoped", () => {
    const markup = renderReports(HISTORICAL_PUBLICATION, historicalTerm);

    expect(markup).toContain("Annual Accomplishment Report AY 2025–2026");
    expect(markup).toContain("Archived");
    expect(markup).not.toContain("Annual Accomplishment Report AY 2026–2027");
  });

  it("keeps a four-report index as compact rows", () => {
    const fourReportPublication: TermPublication = {
      ...CURRENT_PUBLICATION,
      reports: CURRENT_PUBLICATION.reports.slice(0, 4),
    };
    const markup = renderReports(fourReportPublication, currentTerm);

    expect(markup).toContain('data-report-count="4"');
    expect(markup.match(/data-transparency-report/g)?.length).toBe(4);
  });

  it("keeps the report index as unnumbered browse rows", () => {
    const markup = renderReports(CURRENT_PUBLICATION, currentTerm);

    expect(markup).not.toContain("public-report-number");
    expect(markup).not.toContain("--public-report-columns");
    expect(markup).not.toContain("is-featured");
  });

  it("renders the empty state without inventing a first-report preview", () => {
    const emptyPublication: TermPublication = { ...CURRENT_PUBLICATION, reports: [] };
    const markup = renderReports(emptyPublication, currentTerm);

    expect(markup).toContain("The publication has no transparency reports.");
    expect(markup).toContain("0 reports");
    expect(markup).not.toContain("data-transparency-report");
  });

  it("renders the empty meetings state without a selected record", () => {
    const emptyMeetings: TermPublication["meetings"] = [];

    expect(emptyMeetings).toHaveLength(0);
    expect(emptyMeetings.at(0)).toBeUndefined();
  });

  it("emits machine-readable ISO datetime values for valid Records and Reports dates (#419)", () => {
    const recordsMarkup = renderRecords(CURRENT_PUBLICATION, currentTerm);
    const reportsMarkup = renderReports(CURRENT_PUBLICATION, currentTerm);

    expect(recordsMarkup).toMatch(
      /<time dateTime="2026-08-20" class="public-record-meta-date">20 Aug 2026<\/time>/i,
    );
    expect(reportsMarkup).toMatch(
      /<time dateTime="2026-09-10" class="public-report-row-date">10 Sep 2026<\/time>/i,
    );
  });

  it("preserves valid ISO dates and falls back to plain spans for yearless or invalid dates (#419)", () => {
    const baseRecord = CURRENT_PUBLICATION.records[0]!;
    const baseReport = CURRENT_PUBLICATION.reports[0]!;
    const publication: TermPublication = {
      ...CURRENT_PUBLICATION,
      records: [
        { ...baseRecord, id: "RS-ISO-1", date: "2026-08-20" },
        { ...baseRecord, id: "RS-YEARLESS-1", date: "15 Sep" },
        { ...baseRecord, id: "RS-INVALID-1", date: "31 Feb 2026" },
      ],
      reports: [
        { ...baseReport, id: "RP-ISO-1", date: "2026-09-10" },
        { ...baseReport, id: "RP-YEARLESS-1", date: "15 Sep" },
        { ...baseReport, id: "RP-INVALID-1", date: "2026-02-30" },
      ],
    };

    const recordsMarkup = renderRecords(publication, currentTerm);
    const reportsMarkup = renderReports(publication, currentTerm);

    expect(recordsMarkup).toMatch(
      /<time dateTime="2026-08-20" class="public-record-meta-date">20 Aug 2026<\/time>/i,
    );
    expect(recordsMarkup).toContain('<span class="public-record-meta-date">15 Sep</span>');
    expect(recordsMarkup).toContain('<span class="public-record-meta-date">31 Feb 2026</span>');
    expect(recordsMarkup).not.toMatch(/datetime="15 Sep"/i);
    expect(recordsMarkup).not.toMatch(/datetime="31 Feb 2026"/i);

    expect(reportsMarkup).toMatch(
      /<time dateTime="2026-09-10" class="public-report-row-date">10 Sep 2026<\/time>/i,
    );
    expect(reportsMarkup).toContain('<span class="public-report-row-date">15 Sep</span>');
    expect(reportsMarkup).toContain('<span class="public-report-row-date">2026-02-30</span>');
    expect(reportsMarkup).not.toMatch(/datetime="15 Sep"/i);
    expect(reportsMarkup).not.toMatch(/datetime="2026-02-30"/i);
  });
});

describe("FeedbackDialog copy and disclosure contract", () => {
  it("keeps the public trigger stable while providing the prototype feedback form", () => {
    const markup = renderToStaticMarkup(createElement(FeedbackDialog));

    expect(markup).toContain('id="feedback"');
    expect(markup).toContain("feedback-fab");
    expect(markup).toContain("feedback-fab-icon");
    expect(markup).toContain("feedback-fab-label");
    expect(markup).toContain('aria-controls="public-feedback-dialog"');
    expect(markup).toContain("Suggestions &amp; feedback");
    expect(markup).toMatch(/<h2[^>]*>[\s\S]*Suggestions[\s\S]*feedback[\s\S]*<\/h2>/u);
    expect(markup).toContain("feedback-submit");
  });
});
