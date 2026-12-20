"use client";

import { formatPublicDate, formatPublicIsoDate } from "@/lib/public-format";
import { useEffect, useMemo, useRef, useState } from "react";
import type { AcademicTerm, TermDocumentRecord, TermPublication } from "@/domain/public-board";
import { DocumentViewerDialog } from "@/components/public/document-viewer-dialog";
import { RecordsIcon } from "@/components/ui/icons";

type RecordsArchiveProps = Readonly<{
  publication: TermPublication;
  term: AcademicTerm;
}>;

type RecordGroup = Readonly<{
  id: string;
  label: string;
  shortLabel: string;
  description: string;
  records: readonly TermDocumentRecord[];
}>;

const GROUP_DEFINITIONS = [
  {
    id: "resolutions",
    label: "Resolutions",
    shortLabel: "Resolutions",
    description: "Council decisions and adopted allocations named in the publication.",
    types: ["resolution"],
  },
  {
    id: "directives",
    label: "Executive orders & memoranda",
    shortLabel: "Executive Orders",
    description: "Directions and memoranda named in the publication.",
    types: ["executive order", "executive orders", "memorandum", "memoranda"],
  },
  {
    id: "minutes",
    label: "Meeting minutes",
    shortLabel: "Meeting Minutes",
    description: "Dated meeting records named in the publication.",
    types: ["minutes", "meeting minutes", "meeting minute"],
  },
] as const;

function groupRecords(records: readonly TermDocumentRecord[]): readonly RecordGroup[] {
  const assigned = new Set<string>();
  const groups = GROUP_DEFINITIONS.map((definition) => {
    const recordsForGroup = records.filter((record) => {
      const normalizedType = record.type.trim().toLocaleLowerCase();
      const matches = definition.types.some((type) => type === normalizedType);
      if (matches) assigned.add(record.id);
      return matches;
    });
    return { ...definition, records: recordsForGroup };
  }).filter((group) => group.records.length > 0);
  const otherRecords = records.filter((record) => !assigned.has(record.id));
  return otherRecords.length
    ? [
        ...groups,
        {
          id: "other",
          label: "Other published records",
          shortLabel: "Other Records",
          description: "Additional record types named in this publication.",
          records: otherRecords,
        },
      ]
    : groups;
}

function ChevronRightIcon({ className }: { className?: string }) {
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

function RecordPreviewModal({
  record,
  open,
  onOpenChange,
}: {
  record: TermDocumentRecord | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <DocumentViewerDialog
      open={open && record !== null}
      onOpenChange={onOpenChange}
      title="Record metadata"
      description={record?.title ?? ""}
      closeLabel="Close record preview"
      className="public-record-preview-dialog"
      document={
        record
          ? {
              id: record.id,
              title: record.title,
              type: record.type,
              date: record.date,
              status: record.status,
              format: "PDF",
              filePath: record.filePath,
            }
          : null
      }
    />
  );
}

function RecordRow({
  record,
  onPreview,
}: {
  record: TermDocumentRecord;
  onPreview: (record: TermDocumentRecord) => void;
}) {
  const recordIsoDate = formatPublicIsoDate(record.date);
  const recordDateLabel = formatPublicDate(record.date);
  return (
    <button
      type="button"
      className="public-record-row"
      id={`records-${record.id}`}
      data-public-record
      data-record-id={record.id}
      data-record-actionable="false"
      data-record-status={record.status.toLocaleLowerCase()}
      aria-label={`Preview metadata for ${record.title}`}
      onClick={() => onPreview(record)}
    >
      <div className="public-record-row-leading" aria-hidden="true">
        <RecordsIcon className="public-record-row-glyph" />
      </div>
      <div className="public-record-row-content">
        <div className="public-record-row-main">
          <span className="public-record-row-title" role="heading" aria-level={4}>
            {record.title}
          </span>
          <div className="public-record-row-meta">
            <span className="public-record-meta-type">{record.type}</span>
            <span className="public-record-meta-sep" aria-hidden="true">
              ·
            </span>
            {recordIsoDate ? (
              <time dateTime={recordIsoDate} className="public-record-meta-date">
                {recordDateLabel}
              </time>
            ) : (
              <span className="public-record-meta-date">{recordDateLabel}</span>
            )}
          </div>
        </div>
        <div className="public-record-row-status">
          <span
            className={`public-record-status-dot public-record-status-dot-${record.status.toLocaleLowerCase()}`}
            aria-hidden="true"
          />
          <span className="public-record-status-text">{record.status}</span>
        </div>
      </div>
      <div className="public-record-row-trailing" aria-hidden="true">
        <ChevronRightIcon className="public-record-row-chevron" />
      </div>
    </button>
  );
}

export function RecordsArchive({ publication, term }: RecordsArchiveProps) {
  const records = publication.records;
  const groups = groupRecords(records);
  const [activeTab, setActiveTab] = useState<string>("all");
  const [previewRecord, setPreviewRecord] = useState<TermDocumentRecord | null>(null);
  const publicationKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const publicationKey = `${publication.id}:${publication.termId}:${term.slug}`;
    if (publicationKeyRef.current === null) {
      publicationKeyRef.current = publicationKey;
      return;
    }
    if (publicationKeyRef.current === publicationKey) return;
    publicationKeyRef.current = publicationKey;

    // Tabs and previews are publication-scoped; never carry a record from a
    // prior semester into the newly selected archive.
    setActiveTab("all");
    setPreviewRecord(null);
  }, [publication.id, publication.termId, term.slug]);

  const visibleGroups = useMemo(() => {
    if (activeTab === "all") return groups;
    return groups.filter((group) => group.id === activeTab);
  }, [groups, activeTab]);

  return (
    <section
      id="records"
      className="public-section public-records-section"
      data-term={term.slug}
      data-chapter-theme="light"
      aria-labelledby="records-title"
    >
      <div className="public-section-heading">
        <h2 id="records-title">Records</h2>
        <p>Find published decisions and meeting documents.</p>
      </div>

      <div className="public-records-panel" data-records-archive>
        <header className="public-records-header">
          <div>
            <h3>
              {records.length
                ? `${records.length} record${records.length === 1 ? "" : "s"}`
                : "No records"}
            </h3>
          </div>
        </header>

        {records.length > 0 && (
          <div
            className="public-records-tabs-bar"
            role="group"
            aria-label="Published records filter"
          >
            <button
              type="button"
              aria-pressed={activeTab === "all"}
              className={`public-records-tab ${activeTab === "all" ? "is-active" : ""}`}
              onClick={() => setActiveTab("all")}
            >
              <span>All Records</span>
              <span className="public-records-tab-count">{records.length}</span>
            </button>
            {groups.map((group) => (
              <button
                key={group.id}
                type="button"
                aria-pressed={activeTab === group.id}
                className={`public-records-tab ${activeTab === group.id ? "is-active" : ""}`}
                onClick={() => setActiveTab(group.id)}
              >
                <span>{group.shortLabel}</span>
                <span className="public-records-tab-count">{group.records.length}</span>
              </button>
            ))}
          </div>
        )}

        {!records.length ? (
          <div className="public-record-empty" role="note">
            <strong>No records are published for this term.</strong>
            <p>The council has not named a public record in this publication.</p>
          </div>
        ) : null}

        <div className="public-record-groups">
          {visibleGroups.map((group) => {
            return (
              <section className="public-record-group" key={group.id} data-record-group={group.id}>
                <header className="public-record-group-heading">
                  <div className="public-record-group-title-wrap">
                    <h3 className="public-record-group-title">
                      {group.label}
                      <span className="public-record-group-count">
                        {group.records.length}
                        <span className="sr-only">
                          {group.records.length === 1 ? " record" : " records"}
                        </span>
                      </span>
                    </h3>
                  </div>
                </header>
                {group.records.length ? (
                  <div className="public-record-row-list">
                    {group.records.map((record) => (
                      <RecordRow key={record.id} record={record} onPreview={setPreviewRecord} />
                    ))}
                  </div>
                ) : null}
              </section>
            );
          })}
        </div>
      </div>

      <RecordPreviewModal
        record={previewRecord}
        open={previewRecord !== null}
        onOpenChange={(open) => {
          if (!open) setPreviewRecord(null);
        }}
      />
    </section>
  );
}
