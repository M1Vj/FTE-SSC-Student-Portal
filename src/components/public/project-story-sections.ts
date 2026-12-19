import type { ProjectDetails } from "@/domain/fixture";

export const projectStorySections = [
  { href: "#project-challenge-title", label: "Rationale" },
  { href: "#project-objectives-title", label: "Objectives" },
  { href: "#project-implementation-title", label: "Status" },
  { href: "#project-timeline-title", label: "Timeline" },
  { href: "#project-budget-title", label: "Budget" },
  { href: "#project-results-title", label: "Results" },
  { href: "#project-evidence-title", label: "Evidence" },
] as const;

export function visibleProjectStorySections(details: Pick<ProjectDetails, "publicSections">) {
  const sections = details.publicSections;
  // Status, Timeline and Budget always show. Hiding Results removes status
  // notes and progress from Status, not the chapter itself.
  const visible = [
    sections?.overview !== false,
    sections?.overview !== false,
    true,
    true,
    true,
    sections?.results !== false,
    sections?.evidence !== false || sections?.documents !== false,
  ];
  return projectStorySections.filter((_, index) => visible[index]);
}
