import "../../../styles/reference-officers.css";
import Link from "next/link";
import { cache } from "react";
import { PublicDataUnavailable } from "@/components/public/public-data-unavailable";
import { publicPublication } from "@/domain/amount-masking";
import { AbstractHero } from "@/components/public/abstract-hero";
import { DocumentsLibrary } from "@/components/public/documents-library";
import { FundsOverview } from "@/components/public/funds-overview";
import { OfficerDirectory } from "@/components/public/officer-directory";
import { ReferenceProjectsCarousel } from "@/components/public/reference-projects-carousel";
import { projectCardsWithCovers } from "@/server/public/project-artwork";
import {
  getPublicBoardWithSettings,
  publicBoardRepository,
} from "@/domain/supabase-board-repository";
import { getRenderedSiteSettings } from "@/components/public/public-site-settings";
import { hasCustomAnnouncement, homeSectionOrder } from "@/domain/home-sections";
import type { SiteSectionKey, SiteSettings } from "@/domain/site-settings";
import type { Metadata } from "next";
import { publicRouteQuery, type PublicRouteProps } from "@/server/public/route-params";
import { publicCanonical } from "@/domain/public-metadata";
import { storyTermLabel } from "@/domain/project-story-label";
import type { AcademicTerm } from "@/domain/public-board";
import { StudentServices } from "@/components/public/student-services";
import { studentServices } from "@/server/public/student-services";
import { publicUploadedDocuments } from "@/server/admin/document-uploads";
import { PublishedDocuments } from "@/components/public/published-document-uploads";

export const revalidate = 300;
export const dynamic = "force-static";

function UploadsUnavailable({
  section,
  termSlug,
  alternateTerm,
}: {
  section: "finances" | "meetings";
  termSlug: string;
  alternateTerm?: AcademicTerm;
}) {
  const finances = section === "finances";
  return (
    <div className="public-documents-status">
      <p role="status">{`${finances ? "Finance" : "Meeting"} uploads are temporarily unavailable.`}</p>
      <form method="get" action={finances ? "/#funds" : "/#documents"}>
        <input type="hidden" name="term" value={termSlug} />
        <button className="ds-button ds-button--quiet" type="submit">
          Reload {finances ? "finances" : "documents"}
        </button>
      </form>
      {alternateTerm && (
        <Link
          className="ds-button ds-button--quiet"
          href={`/?term=${encodeURIComponent(alternateTerm.slug)}#records`}
        >
          Browse documents for {storyTermLabel(alternateTerm)}
        </Link>
      )}
      <Link
        className="ds-button ds-button--quiet"
        href={`/contact?term=${encodeURIComponent(termSlug)}`}
      >
        Contact the council
      </Link>
    </div>
  );
}

const getHomePageData = cache(async (requestedTerm: string | undefined) => {
  const [settings, board] = await Promise.all([
    getRenderedSiteSettings(),
    typeof publicBoardRepository.getPublicEvents === "function"
      ? publicBoardRepository.getPublicEvents(requestedTerm)
      : getPublicBoardWithSettings(requestedTerm).then((result) => result.board),
  ]);
  return { settings, board };
});

export async function generateMetadata(props: PublicRouteProps): Promise<Metadata> {
  const query = await publicRouteQuery(props);
  const { settings, board } = await getHomePageData(
    typeof query.term === "string" ? query.term : undefined,
  );
  if (board.state === "unavailable")
    return { title: "Public records unavailable", robots: { index: false } };
  return {
    title: { absolute: `Open governance · ${settings.boardTitle}` },
    description:
      settings.tagline.trim() ||
      "Projects, spending, documents, reports, and council records for the selected academic term.",
    alternates: {
      canonical: publicCanonical("/", board.state === "ready" ? board.term : undefined),
    },
  };
}

export default async function HomePage(props: PublicRouteProps) {
  const params = await publicRouteQuery(props);
  const rawTerm = params.term;
  const termValues = Array.isArray(rawTerm) ? rawTerm : rawTerm === undefined ? [] : [rawTerm];
  const hasMultipleTerms = termValues.length > 1;
  const requestedTerm = termValues.length === 1 ? termValues[0] : undefined;
  const { board, settings } = await getHomePageData(requestedTerm);

  if (board.state === "unavailable") return <PublicDataUnavailable />;
  if (board.state !== "ready") {
    const published = board.terms.filter((term) => term.publicationStatus === "published");
    return (
      <div className="public-information-page public-empty-publication">
        <header className="public-information-hero">
          <h1>
            {published.length ? "No current semester is available." : "No semesters are published."}
          </h1>
          <p>
            {published.length
              ? "Choose a semester to see its published records."
              : "Check back later or ask the council when records will be available."}
          </p>
        </header>
        {published.length > 0 && (
          <nav aria-label="Published semesters">
            {published.map((term) => (
              <p key={term.id} className="public-information-note">
                <Link href={`/?term=${encodeURIComponent(term.slug)}`} prefetch={false}>
                  {storyTermLabel(term)}
                </Link>
              </p>
            ))}
          </nav>
        )}
        <p className="public-information-note">
          <Link href="/contact">Contact the council</Link>
        </p>
      </div>
    );
  }

  const alternateTerms = board.terms.filter(
    (term) => term.id !== board.term.id && term.publicationStatus === "published",
  );
  const alternateDocumentsTerm = alternateTerms.find((term) => term.isCurrent) ?? alternateTerms[0];
  const documentScope = { termId: board.term.id };
  const events = (board.publication.events ?? []).filter((event) => event.published !== false);
  const publicEventIds = events.map((event) => event.id);
  // The event-only read determines the semester and hero. Pin all slower
  // reads to that semester so a concurrent rollover cannot mix publications.
  const publication = settings.sections.some(isPublicationSection)
    ? typeof publicBoardRepository.getPublicBoard === "function"
      ? publicBoardRepository.getPublicBoard(board.term.slug).then(
          (result) =>
            result.state === "ready" && result.term.id === board.term.id
              ? publicPublication(result.publication, settings.amountMasking)
              : null,
          () => null,
        )
      : Promise.resolve(
          publicPublication(
            board.publication as Parameters<typeof publicPublication>[0],
            settings.amountMasking,
          ),
        )
    : Promise.resolve(null);
  const financeUploads = settings.sections.includes("funds")
    ? publicUploadedDocuments("finances", documentScope).catch(() => null)
    : Promise.resolve([]);
  const meetingUploads = settings.sections.includes("documents")
    ? publicUploadedDocuments("meetings", documentScope).catch(() => null)
    : Promise.resolve([]);
  const services =
    settings.sections.includes("services") && (settings.showPayments || settings.showAttendance)
      ? studentServices(settings, publicEventIds).catch(() => ({
          showPayments: settings.showPayments,
          showAttendance: settings.showAttendance,
          paymentOpen: false,
          paymentAvailability: "unknown" as const,
          attendanceUnavailable: true,
          attendanceHref: null,
        }))
      : null;
  const [publicationValue, financeUploadsValue, meetingUploadsValue, servicesValue] =
    await Promise.all([publication, financeUploads, meetingUploads, services]);

  const invalidTerm =
    hasMultipleTerms || (requestedTerm !== undefined && !board.requestedTermFound);
  const fallbackMessage = hasMultipleTerms
    ? "Multiple publication selections were provided. Showing the header selection."
    : "The requested publication is not available. Showing the header selection.";

  function renderSection(section: SiteSectionKey) {
    if (board.state !== "ready") return null;
    switch (section) {
      case "hero":
        return (
          <AbstractHero
            key="hero"
            historical={!board.term.isCurrent}
            publication={{ events }}
            services={servicesValue}
            term={board.term}
            headline={settings.heroHeadline}
            lede={settings.heroCopy}
            showEvents={settings.showEvents}
          />
        );
      case "announcements":
        return hasCustomAnnouncement(settings) ? (
          <section
            key="announcements"
            className="public-announcement"
            aria-labelledby="public-announcement-title"
          >
            <h2 id="public-announcement-title">{settings.announcementTitle}</h2>
            <p>{settings.announcementBody}</p>
          </section>
        ) : null;
      case "services":
        if (!servicesValue) return null;
        return (
          <StudentServices
            key="services"
            state={servicesValue}
            attendanceHref={publicCanonical("/attendance", board.term)}
          />
        );
      case "projects":
      case "funds":
      case "documents":
      case "officers": {
        return (
          <PublicationSection
            key={section}
            section={section}
            settings={settings}
            term={board.term}
            alternateDocumentsTerm={alternateDocumentsTerm}
            publication={publicationValue}
            uploads={section === "funds" ? financeUploadsValue : meetingUploadsValue}
          />
        );
      }
      default:
        return null;
    }
  }

  const order = homeSectionOrder(settings.sections);
  const heroIndex = order.indexOf("hero");

  return (
    <div className="public-board-story">
      {invalidTerm ? (
        <p className="public-term-status" role="status">
          {fallbackMessage}
        </p>
      ) : null}
      {order.slice(0, heroIndex).length ? (
        <div className="public-sections public-sections--leading">
          {order.slice(0, heroIndex).map(renderSection)}
        </div>
      ) : null}
      {renderSection("hero")}
      <div className="public-sections">{order.slice(heroIndex + 1).map(renderSection)}</div>
    </div>
  );
}

type PublicationKey = "projects" | "funds" | "documents" | "officers";

function isPublicationSection(section: SiteSectionKey): section is PublicationKey {
  return (
    section === "projects" ||
    section === "funds" ||
    section === "documents" ||
    section === "officers"
  );
}

function PublicationSection({
  section,
  settings,
  term,
  alternateDocumentsTerm,
  publication,
  uploads,
}: {
  section: PublicationKey;
  settings: SiteSettings;
  term: AcademicTerm;
  alternateDocumentsTerm?: AcademicTerm;
  publication: ReturnType<typeof publicPublication> | null;
  uploads: Awaited<ReturnType<typeof publicUploadedDocuments>> | null;
}) {
  if (!publication) {
    return (
      <section id={section} className="public-section">
        <h2>{settings[`${section}Title`]}</h2>
        <p id={section === "documents" ? "records" : undefined} role="status">
          These records are temporarily unavailable.
        </p>
        <a href={`/?term=${encodeURIComponent(term.slug)}#${section}`}>
          Reload {settings[`${section}Title`]}
        </a>
      </section>
    );
  }
  switch (section) {
    case "projects":
      return (
        <ReferenceProjectsCarousel
          key="projects"
          publication={{
            projects: projectCardsWithCovers(term.id, publication, publication.projects),
          }}
          term={term}
        />
      );
    case "funds": {
      return (
        <FundsOverview
          key="funds"
          publication={{
            id: publication.id,
            termId: publication.termId,
            funds: publication.funds,
            expenses: publication.expenses,
            finance: publication.finance,
          }}
          term={term}
        >
          {uploads === null ? (
            <UploadsUnavailable section="finances" termSlug={term.slug} />
          ) : (
            <PublishedDocuments documents={uploads} section="finances" />
          )}
        </FundsOverview>
      );
    }
    case "documents": {
      const meetingStatus =
        uploads === null ? (
          <UploadsUnavailable
            section="meetings"
            termSlug={term.slug}
            alternateTerm={alternateDocumentsTerm}
          />
        ) : (
          <PublishedDocuments documents={uploads} section="meetings" />
        );
      // Without any library rows, the upload read is the only remaining source.
      // Keep both section anchors without announcing a successful empty result.
      if (
        uploads === null &&
        !publication.records.length &&
        !publication.reports.length &&
        !publication.financeDocuments.length &&
        !publication.expenses.length
      ) {
        return (
          <section
            key="documents"
            id="documents"
            className="public-section public-documents-section documents-section"
            data-term={term.slug}
            data-chapter-theme="light"
            aria-labelledby="documents-title"
          >
            <div className="docs-section-head public-documents-heading">
              <h2 id="documents-title">{settings.documentsTitle}</h2>
            </div>
            <div id="records">{meetingStatus}</div>
          </section>
        );
      }
      return (
        <DocumentsLibrary
          key="documents"
          publication={{
            id: publication.id,
            expenses: publication.expenses,
            records: publication.records,
            reports: publication.reports,
            financeDocuments: publication.financeDocuments,
            projectDocumentLinks: publication.projectDocumentLinks,
          }}
          term={term}
          alternateTerm={alternateDocumentsTerm}
          hasMeetingUploads={uploads !== null && uploads.length > 0}
        >
          {meetingStatus}
        </DocumentsLibrary>
      );
    }
    case "officers":
      return (
        <OfficerDirectory
          key="officers"
          publication={{
            id: publication.id,
            termId: publication.termId,
            people: publication.people,
            appointments: publication.appointments,
            meetings: publication.meetings,
            attendance: publication.attendance,
            officerAttendance: publication.officerAttendance,
            officerAttendanceDetailsAvailable: publication.officerAttendanceDetailsAvailable,
          }}
          term={term}
        />
      );
  }
}
