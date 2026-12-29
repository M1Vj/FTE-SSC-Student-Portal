import "server-only";

import type { PublicProjectCard } from "@/domain/amount-masking";
import type { TermProjectPublication, TermPublication } from "@/domain/public-board";
import { CURRENT_PUBLICATION, PUBLIC_BOARD_FIXTURE } from "@/domain/public-board-fixture";
import { canUsePublicFixtures } from "@/lib/supabase/env";

const PHOTO_COUNTS: Readonly<Record<string, number>> = {
  "community-teaching-clinic": 3,
  "digital-portfolio-lab": 3,
  "learning-access-toolkit": 3,
  "peer-mentoring-hub": 1,
  "practice-teaching-exchange": 3,
  "project-basa": 6,
  "student-accessibility-wayfinding": 3,
  "teaching-laboratory-revitalization": 2,
};

type Publication = Pick<TermPublication, "id" | "termId" | "revision">;
type ProjectIdentity = Pick<TermProjectPublication, "id" | "slug" | "termId" | "published">;

// Bundled artwork belongs to the original sandbox records. A slug is reusable.
export function projectArtwork(termId: string, publication: Publication) {
  const original =
    publication.termId === termId && canUsePublicFixtures()
      ? PUBLIC_BOARD_FIXTURE.publications.find(
          (entry) =>
            entry.termId === termId &&
            entry.id === publication.id &&
            entry.revision === publication.revision,
        )
      : undefined;

  return (project: ProjectIdentity) => {
    if (!original || !project.published || project.termId !== termId) return undefined;
    const match = original.projects.find(
      (entry) => entry.published && entry.id === project.id && entry.slug === project.slug,
    );
    if (!match) return undefined;
    return {
      coverSrc: `/images/projects/${match.slug}-cover.jpg`,
      // Only the current fixture includes caption-specific photographs.
      photo(label: string, index: number) {
        if (
          original.id !== CURRENT_PUBLICATION.id ||
          index >= (PHOTO_COUNTS[match.slug] ?? 0) ||
          match.details?.photos[index] !== label
        )
          return label;
        return { label, src: `/images/projects/${match.slug}-${index + 1}.jpg` };
      },
    };
  };
}

export function projectCardsWithCovers(
  termId: string,
  publication: Publication,
  projects: readonly PublicProjectCard[],
) {
  const artwork = projectArtwork(termId, publication);
  return projects.map((project) => ({ ...project, coverSrc: artwork(project)?.coverSrc }));
}
