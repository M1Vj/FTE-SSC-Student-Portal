"use client";

import { useEffect, useRef, useState } from "react";
import type { PublicAmount } from "@/domain/amount-masking";
import type { ProjectDetails as FixtureProjectDetails } from "@/domain/fixture";
import { readProjectReceipts } from "@/domain/project-receipts";
import { PublicMoney } from "./public-money";
import Link from "./intent-link";
import Image from "next/image";
import { normalizeDocumentOriginalUrl } from "@/domain/document-url";
import { isWithheldDocumentUrl } from "@/domain/withheld-documents";
import { DocumentActions } from "../ui/document-actions";
import { previewKindForType, type SamplePreviewRecord } from "../ui/sample-preview-record";
import { PublicResponsiveDialog as ResponsiveDialog } from "./morph-dialog";
import { PublicTitleDisclosure } from "./public-title-disclosure";
import { parseSdgGoalNumbers, SdgGoalIcon } from "./sdg-goal-icon";
import { formatPublicDateRange } from "@/lib/public-format";
import { canOptimizePublicImage } from "@/lib/public-image";
import { visibleProjectStorySections } from "./project-story-sections";
import { PublishedDocumentRows } from "./published-document-uploads";
import type { PublishedDocument } from "@/domain/document-uploads";

type ProjectStatusValue = "Completed" | "Ongoing" | "Proposed";

export type ProjectPhotoReference =
  | string
  | Readonly<{
      label: string;
      src?: string;
    }>;

type ProjectDetailsData = Readonly<{
  publicSections?: FixtureProjectDetails["publicSections"];
  description: string;
  objectives: readonly string[];
  owner: string;
  budgetPlannedCents: number | PublicAmount;
  budgetSpentCents: number | PublicAmount;
  budgetVariance?: PublicAmount;
  spendShare?: string | null;
  isOverBudget?: boolean;
  linkedReceipt?: string;
  linkedReceipts?: readonly string[];
  timeline: string;
  sdgs: string;
  currentStatus: string;
  accomplishment: readonly { value: string; label: string }[];
  photos: readonly ProjectPhotoReference[];
  documents: readonly { id: string; label: string; filePath?: string }[];
}>;

type ProjectRecord = Readonly<{
  id: string;
  slug: string;
  name: string;
  title?: string;
  status: ProjectStatusValue;
  details?: ProjectDetailsData;
}>;

type ProjectDetailsProps = Readonly<{
  project: ProjectRecord;
  termSlug?: string;
  relatedProjects?: readonly ProjectRecord[];
  publicationId?: string;
  uploadedDocuments?: readonly PublishedDocument[] | null;
  numberedPhotoIndices?: readonly number[];
}>;

const moneyFormatter = new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

// Cover artwork can illustrate a project, but is not caption-specific evidence.
const PROJECT_PHOTO_ASSET_COUNTS: Readonly<Record<string, number>> = {
  "community-teaching-clinic": 3,
  "digital-portfolio-lab": 3,
  "learning-access-toolkit": 3,
  "peer-mentoring-hub": 1,
  "practice-teaching-exchange": 3,
  "project-basa": 6,
  "student-accessibility-wayfinding": 3,
  "teaching-laboratory-revitalization": 2,
};

export function projectPhotoSrc(
  projectSlug: string,
  index: number,
  photo?: ProjectPhotoReference,
): string {
  const explicitSrc = photo && typeof photo !== "string" ? photo.src?.trim() : undefined;
  if (explicitSrc) {
    return explicitSrc;
  }

  const numberedCount = PROJECT_PHOTO_ASSET_COUNTS[projectSlug] ?? 0;
  return index < numberedCount
    ? `/images/projects/${projectSlug}-${index + 1}.jpg`
    : `/images/projects/${projectSlug}-cover.jpg`;
}

export function relatedProjectCoverSrc(
  projectSlug: string,
  photos?: readonly ProjectPhotoReference[],
): string {
  const explicitPhoto = photos?.find(
    (photo): photo is Readonly<{ label: string; src: string }> =>
      typeof photo !== "string" && Boolean(photo.src?.trim()),
  );
  return explicitPhoto?.src.trim() || `/images/projects/${projectSlug}-cover.jpg`;
}

function projectPhotoLabel(photo: ProjectPhotoReference): string {
  return typeof photo === "string" ? photo : photo.label;
}

// Keep withheld references as metadata so the viewer can explain their absence.
// Every actual file action is independently normalized by the viewer.
// A bare id never becomes a /documents/{id}.pdf URL here, so records without
// a real file stay metadata-only behind the viewer guard.
export function projectDocumentPreviewRecord(document: {
  id: string;
  label: string;
  filePath?: string;
}): SamplePreviewRecord {
  return {
    title: document.label,
    kind: previewKindForType(`${document.id} ${document.label}`),
    id: document.id,
    filePath: isWithheldDocumentUrl(document.filePath)
      ? document.filePath
      : (normalizeDocumentOriginalUrl(document.filePath) ?? undefined),
  };
}

function formatMoney(cents: number | PublicAmount) {
  return typeof cents === "number" ? (
    moneyFormatter.format(cents / 100)
  ) : (
    <PublicMoney amount={cents} />
  );
}

function statusCopy(status: ProjectStatusValue): {
  resultHeading: string;
  budgetLabel: string;
} {
  if (status === "Completed") {
    return {
      resultHeading: "Reported results",
      budgetLabel: "Reported spend",
    };
  }
  if (status === "Ongoing") {
    return {
      resultHeading: "Progress reported",
      budgetLabel: "Progress spend",
    };
  }
  return {
    resultHeading: "Expected results",
    budgetLabel: "Planning spend",
  };
}

const STATUS_DATE_PATTERN =
  /\b(?:\d{1,2}(?:st|nd|rd|th)?\s+(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{4}|\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4})\b/gi;

const DATE_ONLY_STATUS_MARKER =
  /^(?:reported|update(?:d)?|last\s+(?:updated|changed|change)|date)(?:\s+on)?$/i;

/**
 * Keep the useful status and progress copy while hiding publication/update
 * dates that duplicate the term context shown in the page header.
 *
 * Status records use middots as field separators. A date is removed from its
 * field; fields that only become a date marker (for example, "Reported") are
 * dropped entirely. Other notes retain their meaningful text (for example,
 * "Committee review 16 May 2026" becomes "Committee review").
 */
export function formatCurrentStatus(currentStatus: string): string {
  const normalized = currentStatus.replace(/\s+/g, " ").trim();
  if (!normalized) return "Status details are not published.";

  const cleanedSegments = normalized
    .split(/\s*·\s*/)
    .map((segment) => {
      const hadDate = STATUS_DATE_PATTERN.test(segment);
      STATUS_DATE_PATTERN.lastIndex = 0;
      if (!hadDate) return segment.trim();

      const withoutDate = segment
        .replace(STATUS_DATE_PATTERN, "")
        .replace(/\s{2,}/g, " ")
        .replace(/\s*[,;:]\s*$/g, "")
        .replace(/^\s*[,;:\-–—]+\s*|\s*[,;:\-–—]+\s*$/g, "")
        .trim();
      return DATE_ONLY_STATUS_MARKER.test(withoutDate) ? "" : withoutDate;
    })
    .filter(Boolean);

  return cleanedSegments.join(" · ") || "Status details are not published.";
}

function budgetSummary(status: ProjectStatusValue): string {
  if (status === "Proposed") {
    return "The figures below are the planning allocation and planning spend recorded in this publication.";
  }
  if (status === "Ongoing") {
    return "The figures below describe spend reported while the project remains in progress.";
  }
  return "The figures below describe the reported allocation and spend for the completed project.";
}

export function formatPercent(
  numerator: number | PublicAmount,
  denominator: number | PublicAmount,
  share?: string | null,
): string | null {
  if (typeof numerator !== "number" || typeof denominator !== "number") return share ?? null;
  if (denominator <= 0 || numerator < 0) return null;
  return `${(Math.round((numerator / denominator) * 1000) / 10).toFixed(1)}%`;
}

export function formatBudgetVariance(
  plannedCents: number | PublicAmount,
  spentCents: number | PublicAmount,
  variance?: PublicAmount,
  overBudget = false,
) {
  if (typeof plannedCents !== "number" || typeof spentCents !== "number") {
    return (
      <>
        {variance ? formatMoney(variance) : "Unavailable"}
        {overBudget ? " over planned allocation" : ""}
      </>
    );
  }
  const varianceCents = spentCents - plannedCents;
  if (varianceCents > 0) return `${formatMoney(varianceCents)} over planned allocation`;
  return formatMoney(Math.abs(varianceCents));
}

function PublishedProjectImage({
  src,
  index,
  alt,
  sizes,
}: Readonly<{
  src: string;
  index: number;
  alt: string;
  sizes: string;
}>) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  if (failedSrc === src) {
    return <span role="status">Photograph unavailable</span>;
  }

  return (
    <Image
      src={src}
      alt={alt}
      fill
      unoptimized={!canOptimizePublicImage(src)}
      sizes={sizes}
      priority={index === 0}
      fetchPriority={index === 0 ? "high" : undefined}
      onError={() => setFailedSrc(src)}
    />
  );
}

function RelatedProjectCover({
  projectSlug,
  title,
  photos,
}: Readonly<{
  projectSlug: string;
  title: string;
  photos?: readonly ProjectPhotoReference[];
}>) {
  const primarySrc = relatedProjectCoverSrc(projectSlug, photos);
  const fallbackCoverSrc = `/images/projects/${projectSlug}-cover.jpg`;
  const currentKey = `${projectSlug}:${primarySrc}`;
  const [stage, setStage] = useState<{ key: string; step: 0 | 1 | 2 }>({
    key: currentKey,
    step: 0,
  });
  const step = stage.key === currentKey ? stage.step : 0;

  if (step === 2) {
    return <span className="public-project-related-image-fallback" aria-hidden="true" />;
  }

  const src = step === 0 ? primarySrc : fallbackCoverSrc;

  return (
    <Image
      src={src}
      alt={`${title} project photograph`}
      fill
      unoptimized={!canOptimizePublicImage(src)}
      sizes="(max-width: 700px) 100vw, 45vw"
      onError={() => {
        if (step === 0 && primarySrc !== fallbackCoverSrc) {
          setStage({ key: currentKey, step: 1 });
        } else {
          setStage({ key: currentKey, step: 2 });
        }
      }}
    />
  );
}

export function ProjectDetails({
  project,
  termSlug,
  relatedProjects = [],
  publicationId,
  uploadedDocuments: uploads = [],
  numberedPhotoIndices = [],
}: ProjectDetailsProps) {
  const uploadedDocuments = uploads ?? [];
  const [activePhoto, setActivePhoto] = useState<{
    title: string;
    index: number;
    src: string;
  } | null>(null);
  const storyRef = useRef<HTMLDivElement>(null);

  // Reveal safety net: after a client-side navigation the shared scroll-reveal
  // arming can leave the story body gated behind an observer that never fires,
  // and scroll-driven section animations can stick at their entry state until
  // the user scrolls. Reveal intersecting content on mount and settle
  // everything on a short timeout so no card stays hidden.
  useEffect(() => {
    const node = storyRef.current;
    const story = node?.closest(".public-project-story");
    if (!node || !(story instanceof HTMLElement)) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      story.setAttribute("data-story-settled", "true");
      return;
    }
    let settled = false;
    const settle = () => {
      if (settled) return;
      settled = true;
      for (const target of story.querySelectorAll("[data-reveal]:not([data-revealed])")) {
        target.setAttribute("data-revealed", "true");
      }
      story.setAttribute("data-story-settled", "true");
    };
    let observer: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) settle();
        },
        { threshold: 0.05 },
      );
      observer.observe(node);
    }
    const attrObserver = new MutationObserver(() => {
      if (settled) {
        for (const target of story.querySelectorAll("[data-reveal]:not([data-revealed])")) {
          target.setAttribute("data-revealed", "true");
        }
      }
    });
    attrObserver.observe(story, {
      attributes: true,
      subtree: true,
      attributeFilter: ["data-reveal"],
    });
    const timer = window.setTimeout(settle, 450);
    return () => {
      window.clearTimeout(timer);
      observer?.disconnect();
      attrObserver.disconnect();
    };
  }, [project.slug]);
  const details = project.details;
  if (!details) {
    return (
      <p className="public-project-detail-note">Project details are not published for this term.</p>
    );
  }

  const projectTitle = project.title ?? project.name;
  const copy = statusCopy(project.status);
  const projectLink = (slug: string) =>
    termSlug ? `/projects/${slug}?term=${encodeURIComponent(termSlug)}` : `/projects/${slug}`;
  const utilization = formatPercent(
    details.budgetSpentCents,
    details.budgetPlannedCents,
    details.spendShare,
  );
  // With Results off, Status shows only the public stage. The server already
  // redacts these fields; this guard keeps unredacted data off the page too.
  const resultsPublic = details.publicSections?.results !== false;
  const progressMatch = resultsPublic
    ? details.currentStatus.match(/(?:^|·)\s*(\d+(?:\.\d+)?)%\s*(?:·|$)/)
    : null;
  const reportedProgress = progressMatch ? Number(progressMatch[1]) : null;
  const progress =
    reportedProgress !== null && reportedProgress >= 0 && reportedProgress <= 100
      ? reportedProgress
      : null;
  const isOverBudget =
    details.isOverBudget ??
    (typeof details.budgetSpentCents === "number" &&
      typeof details.budgetPlannedCents === "number" &&
      details.budgetSpentCents > details.budgetPlannedCents);
  const budgetVarianceLabel = isOverBudget
    ? "Over planned allocation"
    : project.status === "Proposed"
      ? "Planning balance"
      : "Unspent planned balance";
  // Normalize hyphen/en-dash/em-dash separators so hyphenated timelines render the two-node rail.
  const timeline = formatPublicDateRange(details.timeline);
  const timelineParts = timeline.split("–");
  const sections = visibleProjectStorySections(details);
  const hasSection = (href: string) => sections.some((section) => section.href === href);
  const evidenceVisible = hasSection("#project-evidence-title");
  const photoReferences = details.photos.length;
  const documentReferences = details.documents.length;
  const visibleUploadedDocuments = evidenceVisible ? uploadedDocuments.length : 0;

  return (
    <div
      className="public-project-details"
      data-project-detail-story
      data-story-content
      ref={storyRef}
    >
      <nav className="public-project-mobile-sections" aria-label="Project sections">
        {sections.map((section) => (
          <a key={section.href} href={section.href}>
            {section.label}
          </a>
        ))}
      </nav>
      {hasSection("#project-challenge-title") ? (
        <section
          className="public-project-detail-section public-project-story-narrative"
          data-story-narrative="challenge"
          aria-labelledby="project-challenge-title"
        >
          <h2 id="project-challenge-title">Rationale</h2>
          <div className="public-project-story-prose">
            <p>{details.description}</p>
          </div>
        </section>
      ) : null}

      {hasSection("#project-objectives-title") ? (
        <section
          className="public-project-detail-section"
          aria-labelledby="project-objectives-title"
        >
          <h2 id="project-objectives-title">Objectives</h2>
          {details.objectives.length ? (
            <ol className="public-project-objectives-list">
              {details.objectives.map((objective, index) => (
                <li key={objective} className="public-project-objective-item">
                  <span className="public-project-objective-num" aria-hidden="true">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span>{objective}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="public-project-detail-note">
              No objectives are published for this project.
            </p>
          )}
        </section>
      ) : null}

      {hasSection("#project-implementation-title") ? (
        <section
          className="public-project-detail-section public-project-story-narrative"
          data-story-narrative="implementation"
          aria-labelledby="project-implementation-title"
        >
          <h2 id="project-implementation-title">Status</h2>
          <p className="public-project-pull-line">
            {resultsPublic ? formatCurrentStatus(details.currentStatus) : project.status}
          </p>
          <div className="public-project-progress-summary">
            {progress !== null ? (
              <div
                className="public-project-progress-ring"
                role="img"
                aria-label={`${progress}% reported progress`}
              >
                <svg viewBox="0 0 100 100" aria-hidden="true">
                  <circle className="public-project-progress-track" cx="50" cy="50" r="42" />
                  <circle
                    className="public-project-progress-value"
                    cx="50"
                    cy="50"
                    r="42"
                    pathLength="100"
                    strokeDasharray={`${progress} 100`}
                  />
                </svg>
                <strong>{progress}%</strong>
              </div>
            ) : resultsPublic ? (
              <p className="public-project-detail-note">Progress percentage not published.</p>
            ) : null}
            <dl className="public-project-progress-facts">
              <div>
                <dt>Owner</dt>
                <dd>{details.owner}</dd>
              </div>
            </dl>
          </div>
        </section>
      ) : null}

      <section className="public-project-detail-section" aria-labelledby="project-timeline-title">
        <h2 id="project-timeline-title">Timeline</h2>
        {timelineParts.length === 2 ? (
          <div className="public-project-timeline-rail">
            <span className="public-project-timeline-node">{timelineParts[0]}</span>
            <span className="public-project-timeline-line" aria-hidden="true" />
            <span className="public-project-timeline-node">{timelineParts[1]}</span>
          </div>
        ) : (
          <p className="public-project-timeline-date">{timeline}</p>
        )}
      </section>

      <section className="public-project-detail-section" aria-labelledby="project-budget-title">
        <h2 id="project-budget-title">Budget</h2>
        <dl className="public-project-fact-rows">
          <div className="public-project-fact-row">
            <dt>Budget planned</dt>
            <dd>{formatMoney(details.budgetPlannedCents)}</dd>
          </div>
          <div className="public-project-fact-row">
            <dt>{copy.budgetLabel}</dt>
            <dd>{formatMoney(details.budgetSpentCents)}</dd>
          </div>
          <div className="public-project-fact-row">
            <dt>{project.status === "Proposed" ? "Planning spend share" : "Spend share"}</dt>
            <dd>{utilization ?? "Not published"}</dd>
          </div>
          <div className="public-project-fact-row">
            <dt>{budgetVarianceLabel}</dt>
            <dd data-budget-variance={isOverBudget ? "over" : "within-plan"}>
              {formatBudgetVariance(
                details.budgetPlannedCents,
                details.budgetSpentCents,
                details.budgetVariance,
                isOverBudget,
              )}
            </dd>
          </div>
          <div className="public-project-fact-row">
            <dt>Linked receipts</dt>
            <dd>{readProjectReceipts(details).join(", ") || "Not published"}</dd>
          </div>
        </dl>
        <PublicTitleDisclosure
          title="How these figures are derived"
          ariaLabel="More about how these figures are derived"
        >
          <p>{budgetSummary(project.status)}</p>
        </PublicTitleDisclosure>
      </section>

      {hasSection("#project-results-title") ? (
        <section className="public-project-detail-section" aria-labelledby="project-results-title">
          <h2 id="project-results-title">{copy.resultHeading}</h2>
          {details.accomplishment.length ? (
            <dl className="public-project-fact-rows">
              {details.accomplishment.map((item) => (
                <div className="public-project-fact-row" key={item.label}>
                  <dt>{item.label}</dt>
                  <dd>{item.value}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="public-project-detail-note">
              No indicators are published for this project.
            </p>
          )}
          <div className="public-project-sdg-card">
            {parseSdgGoalNumbers(details.sdgs).map((goal) => (
              <SdgGoalIcon
                key={goal}
                goal={goal}
                width={64}
                height={64}
                sizes="64px"
                className="public-project-sdg-icon"
              />
            ))}
          </div>
        </section>
      ) : null}

      {hasSection("#project-evidence-title") ? (
        <section
          className="public-project-detail-section public-project-story-evidence"
          data-story-evidence
          aria-labelledby="project-evidence-title"
        >
          <h2 id="project-evidence-title">Evidence</h2>
          <p className="public-project-evidence-note">
            Supporting references published for this project appear below.
          </p>
          {uploads === null ? (
            <p className="public-project-detail-note" role="status">
              Uploaded documents are temporarily unavailable.{" "}
              <button
                className="ds-button ds-button--quiet"
                type="button"
                onClick={() => window.location.reload()}
              >
                Reload project
              </button>
            </p>
          ) : !details.photos.length && !details.documents.length && !uploadedDocuments.length ? (
            <p className="public-project-detail-note">No supporting files are published.</p>
          ) : null}
          {details.photos.length ? <h3>Photos</h3> : null}
          {details.photos.length ? (
            <div className="public-project-photo-grid">
              {details.photos.map((photo, index) => {
                const photoLabel = projectPhotoLabel(photo);
                const src =
                  (typeof photo !== "string" && photo.src?.trim()) ||
                  (numberedPhotoIndices.includes(index) &&
                  index < (PROJECT_PHOTO_ASSET_COUNTS[project.slug] ?? 0)
                    ? projectPhotoSrc(project.slug, index)
                    : undefined);
                if (!src) {
                  return (
                    <figure className="public-project-photo-figure" key={index}>
                      <figcaption>{photoLabel} · Photo reference only</figcaption>
                    </figure>
                  );
                }
                return (
                  <figure className="public-project-photo-figure" key={`${project.slug}-${index}`}>
                    <button
                      type="button"
                      className="public-project-photo-trigger"
                      aria-label={`View larger: ${photoLabel}`}
                      onClick={() => setActivePhoto({ title: photoLabel, index, src })}
                    >
                      <div className="public-project-photo-frame">
                        <PublishedProjectImage
                          src={src}
                          index={index}
                          alt={photoLabel}
                          sizes="(max-width: 767px) 100vw, (max-width: 1079px) 50vw, 340px"
                        />
                      </div>
                    </button>
                    <figcaption>{photoLabel}</figcaption>
                  </figure>
                );
              })}
            </div>
          ) : null}

          {details.documents.length || uploadedDocuments.length ? <h3>Documents</h3> : null}
          <PublishedDocumentRows documents={uploadedDocuments} section="projects" />
          {details.documents.length ? (
            <div className="public-project-doc-list">
              {details.documents.map((document) => (
                <div className="public-project-doc" key={document.id}>
                  <div>
                    <strong>{document.label}</strong>
                  </div>
                  <DocumentActions record={projectDocumentPreviewRecord(document)} />
                </div>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}

      <section
        className="public-project-detail-section public-project-verification"
        aria-labelledby="project-verification-title"
      >
        <h2 id="project-verification-title">Record details</h2>
        <details className="public-project-verification-disclosure">
          <summary>Verification details</summary>
          <dl className="public-project-fact-rows">
            <div className="public-project-fact-row">
              <dt>Project ID</dt>
              <dd>{project.id}</dd>
            </div>
            {publicationId ? (
              <div className="public-project-fact-row">
                <dt>Publication</dt>
                <dd>{publicationId}</dd>
              </div>
            ) : null}
            <div className="public-project-fact-row">
              <dt>References</dt>
              <dd>
                {photoReferences} photo {photoReferences === 1 ? "reference" : "references"} ·{" "}
                {documentReferences} document{" "}
                {documentReferences === 1 ? "reference" : "references"}
                {visibleUploadedDocuments > 0
                  ? ` · ${visibleUploadedDocuments} uploaded ${visibleUploadedDocuments === 1 ? "document" : "documents"}`
                  : evidenceVisible && uploads === null
                    ? " · Uploaded document count unavailable"
                    : ""}
                .
              </dd>
            </div>
            {details.documents.length ? (
              <div className="public-project-fact-row">
                <dt>Evidence</dt>
                <dd>
                  Under Evidence, choose View document for details and any available file links.
                </dd>
              </div>
            ) : null}
            {details.documents.map((document) => (
              <div className="public-project-fact-row" key={document.id}>
                <dt>{document.label}</dt>
                <dd>{document.id}</dd>
              </div>
            ))}
          </dl>
        </details>
      </section>

      {relatedProjects.length ? (
        <section
          className="public-project-detail-section public-project-story-related"
          data-story-related
          aria-labelledby="related-projects-title"
        >
          <h2 id="related-projects-title">Related projects</h2>
          <ul className="public-project-related-list">
            {relatedProjects.map((relatedProject) => {
              const relatedTitle = relatedProject.title ?? relatedProject.name;
              return (
                <li key={relatedProject.slug}>
                  <Link
                    className="public-project-related-card"
                    href={projectLink(relatedProject.slug)}
                  >
                    <span className="public-project-related-image">
                      <RelatedProjectCover
                        projectSlug={relatedProject.slug}
                        title={relatedTitle}
                        photos={relatedProject.details?.photos}
                      />
                    </span>
                    <span className="public-project-related-copy">
                      <span className="public-project-related-status">{relatedProject.status}</span>
                      <strong className="public-project-related-title">{relatedTitle}</strong>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      <a
        className="public-project-story-back-link public-project-mobile-back"
        href={termSlug ? `/projects?term=${encodeURIComponent(termSlug)}` : "/projects"}
      >
        ← All projects
      </a>

      <ResponsiveDialog
        open={activePhoto !== null}
        onOpenChange={(open) => {
          if (!open) setActivePhoto(null);
        }}
        title={activePhoto?.title ?? "Published photo"}
        description="Published photo documentation"
        className="public-project-photo-dialog"
      >
        {activePhoto ? (
          <>
            <div className="public-project-photo-dialog-frame">
              <PublishedProjectImage
                src={activePhoto.src}
                index={activePhoto.index}
                alt={activePhoto.title}
                sizes="(max-width: 767px) 100vw, 800px"
              />
            </div>
            <p className="public-project-photo-dialog-context">
              {activePhoto.title} — documented for {projectTitle} in publication{" "}
              {publicationId ?? "the publication index"}.
            </p>
          </>
        ) : null}
      </ResponsiveDialog>
    </div>
  );
}
