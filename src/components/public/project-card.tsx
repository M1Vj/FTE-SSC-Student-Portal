import Link from "next/link";
import type { Project } from "@/domain/fixture";
import { ArrowIcon, LockIcon } from "../ui/icons";
import { StatusText } from "../ui/primitives";
import { ProjectEvidenceSlot } from "./project-evidence-slot";

export function ProjectCard({ project }: { project: Project }) {
  if (!project.published) {
    return (
      <article
        className="project-card project-card-disabled"
        aria-label={`${project.name}, ${project.status}`}
      >
        <ProjectEvidenceSlot slug={project.slug} title={project.name} />
        <div className="project-card-body">
          <StatusText status={project.status} />
          <h3>{project.name}</h3>
          <p>{project.summary}</p>
        </div>
        <div className="project-card-footer">
          <span className="evidence-meta">
            <LockIcon className="icon" />
            Details are not interactive until published.
          </span>
        </div>
      </article>
    );
  }
  return (
    <article className="project-card">
      <ProjectEvidenceSlot slug={project.slug} title={project.name} />
      <div className="project-card-body">
        <StatusText status={project.status} />
        <h3>{project.name}</h3>
        <p>{project.summary}</p>
      </div>
      <div className="project-card-footer">
        <Link className="button button-quiet" href={`/projects/${project.slug}`}>
          <span>View published project</span>
          <ArrowIcon className="icon" />
        </Link>
      </div>
    </article>
  );
}
