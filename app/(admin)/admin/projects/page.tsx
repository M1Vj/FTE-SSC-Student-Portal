import { Suspense } from "react";
import { requireAdminSection } from "@/server/admin/permissions";
import { adminReader } from "@/server/admin/reader";
import { Skeleton } from "@/components/admin/ui";
import { ProjectsExplorer } from "@/components/admin/projects/list/projects-explorer";
import { ProjectsLoadError } from "@/components/admin/projects/projects-load-error";
import "../../../../styles/admin-page-projects.css";

export default async function AdminProjectsPage() {
  const access = await requireAdminSection("projects");
  const projects = await adminReader
    .for(access)
    .listProjects()
    .catch(() => null);
  if (projects === null) return <ProjectsLoadError />;
  return (
    <Suspense
      fallback={
        <div aria-label="Loading projects">
          <Skeleton label="Loading projects" />
        </div>
      }
    >
      <ProjectsExplorer projects={structuredClone(projects)} />
    </Suspense>
  );
}
