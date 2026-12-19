"use client";

import { useRouter } from "next/navigation";
import { LoadError, usePageTitle } from "@/components/admin/ui";

export function ProjectsLoadError({ editor = false }: { editor?: boolean }) {
  const router = useRouter();
  usePageTitle({ title: editor ? "Project" : "Projects" });
  return <LoadError what={editor ? "this project" : "projects"} onRetry={() => router.refresh()} />;
}
