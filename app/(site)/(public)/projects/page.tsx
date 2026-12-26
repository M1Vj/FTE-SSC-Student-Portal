import { PublicDataUnavailable } from "@/components/public/public-data-unavailable";
import { publicProjectCard } from "@/domain/amount-masking";
import { getRenderedSiteSettings } from "@/components/public/public-site-settings";
import Link from "next/link";
import { AllProjects } from "@/components/public/all-projects";
import { publicBoardRepository } from "@/domain/supabase-board-repository";
import { projectCardsWithCovers } from "@/server/public/project-artwork";
import { publicRouteQuery, type PublicRouteProps } from "@/server/public/route-params";

export const revalidate = 300;
export const dynamic = "force-static";

export const metadata = { title: "All projects" };

export default async function ProjectsPage(props: PublicRouteProps) {
  const params = await publicRouteQuery(props);
  const term = Array.isArray(params.term) ? undefined : params.term;
  const board = await publicBoardRepository.getPublicBoard(term);
  if (board.state === "unavailable") return <PublicDataUnavailable />;
  if (board.state !== "ready") {
    return (
      <div className="all-projects-page">
        <h1>Projects</h1>
        <p>No publication is available.</p>
      </div>
    );
  }

  const { amountMasking } = await getRenderedSiteSettings();
  return (
    <div className="all-projects-page">
      <nav className="all-projects-crumb" aria-label="Breadcrumb">
        <Link href={`/?term=${encodeURIComponent(board.term.slug)}`}>Home</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">Projects</span>
      </nav>
      {params.term !== undefined && (Array.isArray(params.term) || !board.requestedTermFound) ? (
        <p className="public-term-status" role="status">
          The selected publication is unavailable. Showing the header selection.
        </p>
      ) : null}
      <AllProjects
        key={board.term.id}
        projects={projectCardsWithCovers(
          board.term.id,
          board.publication,
          board.publication.projects.map((project) => publicProjectCard(project, amountMasking)),
        )}
        term={board.term}
      />
    </div>
  );
}
