import { publicProject } from "@/domain/amount-masking";
import { PublicMoney } from "@/components/public/public-money";
import { getRenderedSiteSettings } from "@/components/public/public-site-settings";
import type { Metadata } from "next";
import { formatPublicDateRange } from "@/lib/public-format";
import { notFound } from "next/navigation";
import Link from "next/link";
import { ProjectDetails } from "@/components/public/project-details";
import { DURABLE_PROJECT_IDENTITIES } from "@/domain/public-board-fixture";
import { projectArtwork } from "@/server/public/project-artwork";
import { publicBoardRepository } from "@/domain/supabase-board-repository";
import { canUsePublicFixtures, getPublicDataMode } from "@/lib/supabase/env";
import { PublicDataUnavailable } from "@/components/public/public-data-unavailable";
import { storyTermLabel } from "@/domain/project-story-label";
import { PageHeading } from "@/components/ui/primitives";
import { ProjectStoryRail } from "@/components/public/project-story-rail";
import { visibleProjectStorySections } from "@/components/public/project-story-sections";
import { publicCanonical, storySocialMetadata } from "@/domain/public-metadata";
import { parseSdgGoalNumbers, SdgGoalIcon } from "@/components/public/sdg-goal-icon";
import { ProjectImage } from "@/design-system/project-image";
import "../../../../../src/design-system/stories.css";
import "../../../../../styles/reference-projects.css";
import { publicRouteQuery, publishedStoryParams } from "@/server/public/route-params";
import { publicUploadedDocuments } from "@/server/admin/document-uploads";

export function generateStaticParams() {
  if (!canUsePublicFixtures()) return publishedStoryParams("projects");
  return DURABLE_PROJECT_IDENTITIES.filter((project) => project.detailsPublic).map((project) => ({
    slug: project.slug,
  }));
}

export const dynamicParams = true;
export const revalidate = 300;
export const dynamic = "force-static";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string; term?: string }>;
}): Promise<Metadata> {
  if (getPublicDataMode() === "unavailable")
    return { title: "Public records unavailable", robots: { index: false } };
  const { slug } = await params;
  const query = await publicRouteQuery({ params });
  const story = await publicBoardRepository.getProjectStory(
    slug,
    typeof query.term === "string" ? query.term : undefined,
  );
  const identity = story
    ? {
        slug: story.project.slug,
        title: story.project.title ?? ("name" in story.project ? story.project.name : "Project"),
        detailsPublic: story.project.detailsPublic,
      }
    : undefined;
  if (!identity) return { title: "Project not found" };
  if (!identity.detailsPublic) {
    return {
      title: `${identity.title} — details not yet public`,
      description: `The full story for ${identity.title} is not public yet.`,
      robots: { index: false, follow: true },
    };
  }
  const description = `Project story, budget, timeline, and evidence for ${identity.title}.`;
  return {
    title: identity.title,
    description,
    alternates: { canonical: publicCanonical(`/projects/${identity.slug}`, story?.term) },
    ...storySocialMetadata(identity.title, description),
  };
}

function termRequest(searchParams: Record<string, string | string[] | undefined>) {
  const rawTerm = searchParams.term;
  const values = Array.isArray(rawTerm) ? rawTerm : rawTerm === undefined ? [] : [rawTerm];
  return {
    values,
    requestedTerm: values.length === 1 ? values[0] : undefined,
    hasMultipleTerms: values.length > 1,
  };
}

function invalidTermMessage(
  requestedTerm: string | undefined,
  hasMultipleTerms: boolean,
  resolvedTermSlug: string,
): string | undefined {
  if (hasMultipleTerms) {
    return "Multiple publication selections were provided. Showing the header selection.";
  }
  if (requestedTerm !== undefined && requestedTerm !== resolvedTermSlug) {
    return `The requested publication “${requestedTerm}” is not available. Showing the header selection.`;
  }
  return undefined;
}

export default async function ProjectDetailPage({
  params,
}: {
  params: Promise<{ slug: string; term?: string }>;
}) {
  if (getPublicDataMode() === "unavailable") return <PublicDataUnavailable />;
  const { slug } = await params;

  const rawSearchParams = await publicRouteQuery({ params });
  const { requestedTerm, hasMultipleTerms } = termRequest(rawSearchParams);
  const story = await publicBoardRepository.getProjectStory(slug, requestedTerm);
  if (!story) notFound();

  const fallbackMessage = invalidTermMessage(requestedTerm, hasMultipleTerms, story.term.slug);
  const backHref = `/?term=${encodeURIComponent(story.term.slug)}#projects`;
  const indexHref = `/projects?term=${encodeURIComponent(story.term.slug)}`;

  if (story.state === "ready" && story.project.detailsPublic === false) {
    return (
      <div
        className="main-content public-project-story"
        data-project-story-page
        data-term={story.term.slug}
      >
        {fallbackMessage ? (
          <p className="public-term-status" role="status">
            {fallbackMessage}
          </p>
        ) : null}
        <PageHeading
          eyebrow={story.project.id}
          title={story.project.title ?? story.project.name}
          summary="The full story for this project is not public yet."
        />
        <section
          className="public-project-story-unavailable"
          aria-labelledby="project-story-hidden-title"
        >
          <h2 id="project-story-hidden-title">Details not yet public</h2>
          <p>
            {story.project.title ?? story.project.name} is currently listed as{" "}
            {story.project.status}. Its full story, budget, timeline, and evidence will appear here
            once the council publishes them.
          </p>
          <a className="public-project-story-back-link" href={indexHref}>
            Back to Projects
          </a>
        </section>
      </div>
    );
  }

  if (story.state === "unavailable-for-term") {
    return (
      <div
        className="main-content public-project-story"
        data-project-story-page
        data-term={story.term.slug}
      >
        {fallbackMessage ? (
          <p className="public-term-status" role="status">
            {fallbackMessage}
          </p>
        ) : null}
        <PageHeading
          eyebrow={story.project.id}
          title={story.project.title}
          summary="This project is known to the publication index, but its supporting evidence is not published for the selected publication."
        />
        <section
          className="public-project-story-unavailable"
          aria-labelledby="project-story-unavailable-title"
        >
          <h2 id="project-story-unavailable-title">Story not published for this selection</h2>
          <p>
            No project story is available for the selected publication. The Student Portal does not
            substitute evidence from another term.
          </p>
          <a className="public-project-story-back-link" href={backHref}>
            Back to Projects
          </a>
        </section>
      </div>
    );
  }

  const resolvedBoard = await publicBoardRepository.getPublicBoard(story.term.slug);
  const relatedProjects =
    resolvedBoard.state === "ready" &&
    resolvedBoard.term.id === story.term.id &&
    resolvedBoard.publication.id === story.publicationId &&
    resolvedBoard.publication.revision === story.publicationRevision &&
    resolvedBoard.publication.termId === story.term.id
      ? resolvedBoard.publication.projects
          .filter(
            (project) =>
              project.slug !== story.project.slug &&
              project.termId === story.term.id &&
              project.published &&
              project.detailsPublic &&
              Boolean(project.details),
          )
          .slice(0, 2)
      : [];
  const masking = (await getRenderedSiteSettings()).amountMasking;
  const publicStoryProject = publicProject(story.project, masking);
  const details = publicStoryProject.details;
  if (!details) notFound();
  const sections = visibleProjectStorySections(details);
  const uploadedDocuments = sections.some(({ href }) => href === "#project-evidence-title")
    ? await publicUploadedDocuments("projects", {
        termId: story.term.id,
        parentId: story.project.id,
      }).catch(() => null)
    : [];
  const artwork = projectArtwork(story.term.id, {
    id: story.publicationId,
    revision: story.publicationRevision,
    termId: story.project.termId,
  });
  const projectImages = artwork(story.project);

  return (
    <div
      className="main-content public-project-story"
      data-project-story-page
      data-term={story.term.slug}
    >
      {fallbackMessage ? (
        <p className="public-term-status" role="status">
          {fallbackMessage}
        </p>
      ) : null}
      <nav
        className="public-project-story-topline public-project-story-breadcrumb"
        aria-label="Breadcrumb"
      >
        <Link href={`/?term=${encodeURIComponent(story.term.slug)}`}>Home</Link>
        <span aria-hidden="true">/</span>
        <Link href={indexHref}>Projects</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{story.project.title ?? story.project.name}</span>
      </nav>
      <header className="public-project-story-masthead">
        <div className="public-project-story-lead">
          <div className="public-project-story-meta">
            <span className="public-project-story-state">{story.project.status}</span>
            <span className="public-project-story-term">{storyTermLabel(story.term)}</span>
          </div>
          <h1 style={{ viewTransitionName: `project-title-${story.project.slug}` }}>
            {(story.project.title ?? story.project.name).replaceAll("— ", "—\u00a0")}
          </h1>
          <p className="page-summary">{story.project.summary}</p>
          <dl className="public-project-story-hero-facts">
            <div>
              <dt>Timeline</dt>
              <dd>{formatPublicDateRange(details.timeline)}</dd>
            </div>
            <div>
              <dt>Planned budget</dt>
              <dd>
                <PublicMoney amount={details.budgetPlannedCents} />
              </dd>
            </div>
            <div>
              <dt>Reported spend</dt>
              <dd>
                <PublicMoney amount={details.budgetSpentCents} />
              </dd>
            </div>
          </dl>
          <div className="public-project-story-goals">
            {parseSdgGoalNumbers(details.sdgs).map((goal) => (
              <SdgGoalIcon key={goal} goal={goal} width={56} height={56} sizes="56px" />
            ))}
          </div>
        </div>
        <div className="public-project-story-cover fte-story-cover">
          <ProjectImage
            src={projectImages?.coverSrc}
            title={story.project.title ?? story.project.name}
            fill
            sizes="(max-width: 899px) 100vw, 56vw"
            priority
          />
        </div>
      </header>
      <div className="public-project-story-layout">
        <ProjectStoryRail sections={sections} backHref={backHref} />
        <div className="public-project-story-body">
          <ProjectDetails
            key={JSON.stringify([
              story.term.id,
              story.publicationId,
              story.publicationRevision,
              story.project.id,
            ])}
            project={{
              ...publicStoryProject,
              details: {
                ...details,
                photos: projectImages ? details.photos.map(projectImages.photo) : details.photos,
              },
            }}
            termSlug={story.term.slug}
            relatedProjects={relatedProjects.map((project) => ({
              ...publicProject(project, masking),
              coverSrc: artwork(project)?.coverSrc,
            }))}
            publicationId={story.publicationId}
            uploadedDocuments={uploadedDocuments}
          />
        </div>
      </div>
    </div>
  );
}
