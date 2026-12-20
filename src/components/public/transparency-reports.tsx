"use client";

import { formatPublicDate, formatPublicIsoDate } from "@/lib/public-format";
import { useEffect, useRef, useState } from "react";
import type { AcademicTerm, TermDocumentRecord, TermPublication } from "@/domain/public-board";
import { DocumentViewerDialog } from "@/components/public/document-viewer-dialog";
import { PublicTitleDisclosure } from "@/components/public/public-title-disclosure";

type TransparencyReportsProps = Readonly<{
  publication: TermPublication;
  term: AcademicTerm;
}>;

type ReportProfile = Readonly<{
  explanation: string;
}>;

function getReportProfile(report: TermDocumentRecord): ReportProfile {
  const explanationByType: Record<string, string> = {
    "Annual Report": "Summarizes the council's work and published outcomes.",
    "Financial Report": "Summarizes the published financial position and recorded spending.",
    "Strategic Plan": "Sets out the council's priorities and planned work.",
    "Transparency Report": "Explains how the publication presents its evidence and decisions.",
    "Evidence Index": "Lists the records published with this semester.",
  };

  return {
    explanation:
      explanationByType[report.type] ??
      `Identifies the ${report.type.toLocaleLowerCase()} listed in this publication.`,
  };
}

function ArrowRightIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6 3.5 10.5 8 6 12.5" />
    </svg>
  );
}

function ReportPreviewModal({
  report,
  profile,
  open,
  onOpenChange,
}: {
  report: TermDocumentRecord | null;
  profile: ReportProfile | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <DocumentViewerDialog
      open={open && report !== null}
      onOpenChange={onOpenChange}
      title="Report metadata"
      description={report?.title ?? ""}
      closeLabel="Close report preview"
      className="public-report-preview-dialog"
      document={
        report
          ? {
              id: report.id,
              title: report.title,
              type: report.type,
              date: report.date,
              status: report.status,
              format: "PDF",
              filePath: report.filePath,
              // Intent: reports-only profile explanation surfaced as Summary metadata (no behavior change).
              extraMetadata: profile?.explanation
                ? [{ label: "Summary", value: profile.explanation }]
                : undefined,
            }
          : null
      }
    />
  );
}

export function TransparencyReports({ publication, term }: TransparencyReportsProps) {
  const reports = publication.reports;
  const reportCountLabel = `${reports.length} report${reports.length === 1 ? "" : "s"}`;

  const [previewItem, setPreviewItem] = useState<{
    report: TermDocumentRecord;
    profile: ReportProfile;
  } | null>(null);
  // r53 unsafe-index (MED): report ?? reports[0] typed non-null and hid the
  // empty set. reports.at(0) stays TermDocumentRecord|undefined so an empty
  // publication keeps previewReport/previewProfile null (modal is gated by
  // previewItem !== null) and renders the honest "no transparency reports"
  // empty state below.
  const previewReport: TermDocumentRecord | null = previewItem?.report ?? reports.at(0) ?? null;
  const previewProfile =
    previewItem?.profile ?? (previewReport ? getReportProfile(previewReport) : null);
  const publicationKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const publicationKey = `${publication.id}:${publication.termId}:${term.slug}`;
    if (publicationKeyRef.current === null) {
      publicationKeyRef.current = publicationKey;
      return;
    }
    if (publicationKeyRef.current === publicationKey) return;
    publicationKeyRef.current = publicationKey;

    // A report preview must never survive a publication switch. The next
    // publication owns a different report set and metadata context.
    setPreviewItem(null);
  }, [publication.id, publication.termId, term.slug]);

  return (
    <section
      id="reports"
      className="public-section public-reports-section"
      data-term={term.slug}
      data-chapter-theme="light"
      aria-labelledby="reports-title"
    >
      <div className="public-section-heading">
        <h2 id="reports-title">Reports</h2>
        <p>Open published reports and metadata.</p>
      </div>

      <div className="public-reports-stage" data-reports-stage>
        <header className="public-reports-stage-header">
          <div className="public-reports-stage-header-title-group">
            <div className="public-reports-stage-title-wrap">
              <h3>Published reports</h3>
              <p className="public-reports-count-label">{reportCountLabel}</p>
            </div>
          </div>
          <div className="public-reports-legend" role="note" aria-label="Reports notice">
            <span className="public-reports-legend-dot" aria-hidden="true" />
            <span className="public-reports-legend-text">Metadata only</span>
          </div>
        </header>

        {reports.length ? (
          <div className="public-reports-list" data-report-count={reports.length}>
            {reports.map((report) => {
              const profile = getReportProfile(report);
              const reportIsoDate = formatPublicIsoDate(report.date);
              const reportDateLabel = formatPublicDate(report.date);
              // Intent: actionable=false describes row action state, not preview availability (Metadata button still opens).
              return (
                <article
                  className="public-report-row"
                  key={report.id}
                  id={`reports-${report.id}`}
                  data-transparency-report
                  data-report-id={report.id}
                  data-report-actionable="false"
                  data-report-status={report.status.toLocaleLowerCase()}
                >
                  <div className="public-report-row-content">
                    <div className="public-report-row-main public-report-tile-copy">
                      <div className="public-report-row-eyebrow">
                        <span className="public-report-row-type">{report.type}</span>
                      </div>
                      <PublicTitleDisclosure title={report.title}>
                        <p className="public-report-title-disclosure-copy">{profile.explanation}</p>
                      </PublicTitleDisclosure>
                      <div className="public-report-row-meta">
                        {reportIsoDate ? (
                          <time dateTime={reportIsoDate} className="public-report-row-date">
                            {reportDateLabel}
                          </time>
                        ) : (
                          <span className="public-report-row-date">{reportDateLabel}</span>
                        )}
                        <span className="public-report-row-sep" aria-hidden="true">
                          ·
                        </span>
                        <span className="public-report-row-id">{report.id}</span>
                      </div>
                    </div>

                    <div
                      className="public-report-row-status"
                      data-status={report.status.toLocaleLowerCase()}
                    >
                      <span
                        className={`public-report-status-dot public-report-status-dot-${report.status.toLocaleLowerCase()}`}
                        aria-hidden="true"
                      />
                      <span className="public-report-status-text">{report.status}</span>
                    </div>
                  </div>

                  <div className="public-report-row-actions public-report-tile-actions">
                    <button
                      type="button"
                      className="public-report-action-btn public-report-action-preview"
                      aria-label={`Preview metadata for ${report.title}`}
                      onClick={() => setPreviewItem({ report, profile })}
                    >
                      <span className="public-report-action-label">Metadata</span>
                      <ArrowRightIcon className="public-report-action-arrow" />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="public-report-empty" role="note">
            <strong>The publication has no transparency reports.</strong>
          </div>
        )}
      </div>

      <ReportPreviewModal
        report={previewReport}
        profile={previewProfile}
        open={previewItem !== null}
        onOpenChange={(open) => {
          if (!open) setPreviewItem(null);
        }}
      />
    </section>
  );
}
