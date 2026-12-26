import {
  documentLabels,
  documentMetadata,
  type DocumentSection,
  type PublishedDocument,
} from "@/domain/document-uploads";
import styles from "./published-document-uploads.module.css";

export function PublishedDocumentRows({
  documents,
  section,
}: {
  documents: readonly PublishedDocument[];
  section: DocumentSection;
}) {
  if (!documents.length) return null;
  const labels = documentLabels(documents.map(({ name }) => name));
  return (
    <ul className={styles.list} aria-label="Documents">
      {documents.map((document, index) => (
        <li key={document.id} className={styles.row}>
          <div>
            <strong>{labels[index]}</strong>
            <p>
              {[document.parentTitle, documentMetadata(document.type, document.bytes)]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
          <a
            className="ds-button ds-button--quiet"
            href={`/api/documents/${section}/${document.id}`}
            aria-label={`Download ${labels[index]}`}
          >
            Download
          </a>
        </li>
      ))}
    </ul>
  );
}

export function PublishedDocuments({
  documents,
  section,
}: {
  documents: readonly PublishedDocument[];
  section: DocumentSection;
}) {
  if (!documents.length) return null;
  return (
    <section className={styles.panel} aria-labelledby={`published-${section}-documents`}>
      <h3 id={`published-${section}-documents`}>Documents</h3>
      <PublishedDocumentRows documents={documents} section={section} />
    </section>
  );
}
