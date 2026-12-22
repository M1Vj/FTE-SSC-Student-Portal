import { cache } from "react";
import { PublicDataUnavailable } from "@/components/public/public-data-unavailable";
import { publicPublication } from "@/domain/amount-masking";
import { AbstractHero } from "@/components/public/abstract-hero";
import { DocumentsLibrary } from "@/components/public/documents-library";
import { FundsOverview } from "@/components/public/funds-overview";
import { OfficerDirectory } from "@/components/public/officer-directory";
import { ReferenceProjectsCarousel } from "@/components/public/reference-projects-carousel";
import { getPublicBoardWithSettings } from "@/domain/supabase-board-repository";
import { getRenderedSiteSettings } from "@/components/public/public-site-settings";
import { hasCustomAnnouncement, homeSectionOrder } from "@/domain/home-sections";
import type { SiteSectionKey } from "@/domain/site-settings";
import type { Metadata } from "next";
import { publicRouteQuery, type PublicRouteProps } from "@/server/public/route-params";
import { publicCanonical } from "@/domain/public-metadata";
import { StudentServices } from "@/components/public/student-services";
import { studentServices } from "@/server/public/student-services";
import { publicUploadedDocuments } from "@/server/admin/document-uploads";
import { PublishedDocuments } from "@/components/public/published-document-uploads";

export const revalidate = 300;
export const dynamic = "force-static";

const getHomePageData = cache(async (requestedTerm: string | undefined) => {
  const [settings, { board }] = await Promise.all([
    getRenderedSiteSettings(),
    getPublicBoardWithSettings(requestedTerm, "fte-ssc"),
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
    title: { absolute: settings.boardTitle },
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
    return (
      <div className="public-empty-publication">
        <h1>Nothing has been posted yet.</h1>
        <p>
          The council hasn’t published a semester on the Student Portal. Check back later, or ask an
          officer when it will be up.
        </p>
      </div>
    );
  }

  const publication = publicPublication(board.publication, settings.amountMasking);
  const alternateTerms = board.terms.filter(
    (term) => term.id !== board.term.id && term.publicationStatus === "published",
  );
  const alternateDocumentsTerm = alternateTerms.find((term) => term.isCurrent) ?? alternateTerms[0];
  const documentScope = { termId: board.term.id };
  const publicEventIds = (board.publication.events ?? [])
    .filter((event) => event.published !== false)
    .map((event) => event.id);
  const [financeUploads, meetingUploads, services] = await Promise.all([
    publicUploadedDocuments("finances", documentScope).catch(() => []),
    publicUploadedDocuments("meetings", documentScope).catch(() => []),
    settings.sections.includes("services")
      ? studentServices(settings, publicEventIds)
      : Promise.resolve(null),
  ]);

  const invalidTerm =
    hasMultipleTerms || (requestedTerm !== undefined && !board.requestedTermFound);
  const fallbackMessage = hasMultipleTerms
    ? "That link names more than one semester. You’re seeing the one shown at the top of the page."
    : "We couldn’t find that semester. You’re seeing the one shown at the top of the page.";

  const order = homeSectionOrder(settings.sections);
  const heroIndex = order.indexOf("hero");
  // The tiles sit on the hero's lower edge only when nothing renders between the two.
  const servicesFollowHero =
    order
      .slice(heroIndex + 1)
      .find((section) => section !== "announcements" || hasCustomAnnouncement(settings)) ===
    "services";

  function renderSection(section: SiteSectionKey) {
    if (board.state !== "ready") return null;
    switch (section) {
      case "hero":
        return (
          <AbstractHero
            key="hero"
            historical={board.term.publicationStatus === "archived"}
            publication={{ events: board.publication.events }}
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
        return services ? (
          <StudentServices
            key="services"
            state={services}
            attendanceHref={publicCanonical("/attendance", board.term)}
            feedbackHref={publicCanonical("/feedback", board.term)}
            documentCount={
              settings.sections.includes("documents")
                ? publication.records.length +
                  publication.reports.length +
                  publication.financeDocuments.length +
                  publication.expenses.length
                : undefined
            }
            overlapsHero={servicesFollowHero}
          />
        ) : null;
      case "projects":
        return (
          <ReferenceProjectsCarousel
            key="projects"
            publication={{ projects: publication.projects }}
            term={board.term}
          />
        );
      case "funds":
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
            term={board.term}
          >
            <PublishedDocuments documents={financeUploads} section="finances" />
          </FundsOverview>
        );
      case "documents":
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
            term={board.term}
            alternateTerm={alternateDocumentsTerm}
            hasMeetingUploads={meetingUploads.length > 0}
          >
            <PublishedDocuments documents={meetingUploads} section="meetings" />
          </DocumentsLibrary>
        );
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
            term={board.term}
          />
        );
      default:
        return null;
    }
  }

  return (
    <div
      className="public-board-story"
      data-services-overlap={(services && servicesFollowHero) || undefined}
    >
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
