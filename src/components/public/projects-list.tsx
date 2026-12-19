"use client";

import { useMemo, useState } from "react";
import { PROJECTS, type Project, type ProjectStatus } from "@/domain/fixture";
import { ProjectCard } from "./project-card";
import { ProjectDetails } from "./project-details";
import { ProjectEvidenceSlot } from "./project-evidence-slot";
import { Button, StatusText } from "../ui/primitives";
import { PublicResponsiveDialog as ResponsiveDialog } from "./morph-dialog";

const filters: Array<"All" | ProjectStatus> = ["All", "Completed", "Ongoing", "Proposed"];

export function ProjectsList() {
  const [filter, setFilter] = useState<(typeof filters)[number]>("All");
  const [selected, setSelected] = useState<Project | null>(null);
  const projects = useMemo(
    () => (filter === "All" ? PROJECTS : PROJECTS.filter((project) => project.status === filter)),
    [filter],
  );
  return (
    <>
      <div className="filter-bar" role="group" aria-label="Project status filters">
        {filters.map((item) => (
          <button
            key={item}
            type="button"
            className="filter-button"
            aria-pressed={filter === item}
            onClick={() => {
              setFilter(item);
              setSelected(null);
            }}
          >
            {item}
          </button>
        ))}
      </div>
      {projects.length ? (
        <div className="stack project-list" aria-live="polite">
          {projects.map((project) =>
            project.published ? (
              <article className="surface" key={project.id}>
                <ProjectEvidenceSlot slug={project.slug} title={project.name} />
                <div className="project-row">
                  <div>
                    <StatusText status={project.status} />
                    <h2>{project.name}</h2>
                    <p className="section-note">{project.id}</p>
                  </div>
                  <div className="hero-actions">
                    <button
                      className="button button-primary"
                      type="button"
                      aria-haspopup="dialog"
                      aria-label={`Quick view ${project.name}`}
                      onClick={() => setSelected(project)}
                    >
                      Quick view
                    </button>
                    <Button href={`/projects/${project.slug}`} variant="quiet">
                      Open full project
                    </Button>
                  </div>
                </div>
              </article>
            ) : (
              <ProjectCard key={project.id} project={project} />
            ),
          )}
        </div>
      ) : (
        <div className="empty-state" role="status">
          <h3>No matching projects.</h3>
          <p>Choose a different status.</p>
        </div>
      )}
      <ResponsiveDialog
        open={selected !== null}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
        title={selected?.name ?? ""}
        description="Published project details"
        closeLabel="Close project"
        className="project-quick-view-dialog"
      >
        {selected ? <ProjectDetails project={selected} /> : null}
      </ResponsiveDialog>
    </>
  );
}
