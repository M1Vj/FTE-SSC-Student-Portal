import { formatPublicDate } from "@/lib/public-format";
import type { DocumentRecord, FinanceDocument } from "@/domain/fixture";
import { DocumentActions } from "../ui/document-actions";
import { StatusText } from "../ui/primitives";
import { previewKindForType } from "../ui/sample-preview-record";

type RecordLike = DocumentRecord | FinanceDocument;
export function DocumentList({
  documents,
  title = "Published documents",
}: {
  documents: readonly RecordLike[];
  title?: string;
}) {
  return (
    <section
      className="surface"
      aria-labelledby={`${title.toLowerCase().replaceAll(" ", "-")}-title`}
    >
      <div className="surface-pad">
        <div className="section-heading">
          <h2 id={`${title.toLowerCase().replaceAll(" ", "-")}-title`}>{title}</h2>
          <p className="section-note">
            Preview published documents and verified council records in-site.
          </p>
        </div>
        {documents.map((document) => (
          <article className="record-row" key={document.id}>
            <div className="evidence-main">
              <p className="evidence-title">{document.title}</p>
              <div className="evidence-meta">
                <span>{document.id}</span>
                <span>{"format" in document ? document.format : document.type}</span>
                <span>{formatPublicDate(document.date)}</span>
                <StatusText status={document.status} />
              </div>
            </div>
            <DocumentActions
              record={{
                title: document.title,
                kind: previewKindForType("format" in document ? document.title : document.type),
                id: document.id,
                date: document.date,
                status: document.status,
                format: "format" in document ? document.format : undefined,
                filePath: document.filePath,
              }}
            />
          </article>
        ))}
      </div>
    </section>
  );
}
