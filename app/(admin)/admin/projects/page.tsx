import { Suspense } from "react";
import { requireAdminSection } from "@/server/admin/permissions";
import { adminReader } from "@/server/admin/reader";
import { Skeleton } from "@/components/admin/ui";
import { ProjectsExplorer } from "@/components/admin/projects/list/projects-explorer";
import { ProjectsLoadError } from "@/components/admin/projects/projects-load-error";
import "../../../../styles/admin-page-projects.css";

export default async function AdminProjectsPage() {
  const access = await requireAdminSection("projects");
  const reader = adminReader.for(access);
  const loaded = await Promise.all([reader.listProjects(), reader.getCurrentTerm()]).catch(
    () => null,
  );
  if (!loaded) return <ProjectsLoadError />;
  const [projects, term] = loaded;
  return (
    <Suspense
      fallback={
        <div aria-label="Loading projects">
          <Skeleton label="Loading projects" />
        </div>
      }
    >
      <ProjectsExplorer
        projects={structuredClone(projects)}
        term={{ id: term.id, label: `${term.label || term.semester} · AY ${term.academicYear}` }}
      />
    </Suspense>
  );
}
