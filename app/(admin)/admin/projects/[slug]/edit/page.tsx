import { notFound } from "next/navigation";
import "../../../../../../styles/admin-page-project-editor.css";
import { formatDateInput } from "@/components/admin/shared/date";
import { ProjectEditorClient } from "@/components/admin/projects/project-editor-client";
import { ProjectsLoadError } from "@/components/admin/projects/projects-load-error";
import {
  committeesFrom,
  isImagePath,
  isProjectTermPublished,
  projectPhotoSource,
  type EditorSource,
  type RecordOption,
} from "@/components/admin/projects/project-editor-helpers";
import type { ExpenseOption } from "@/components/admin/projects/editor/budget-section";
import { requireAdminSection } from "@/server/admin/permissions";
import { resolveProjectCardMetaPublic, resolveProjectDetailsPublic } from "@/domain/public-board";
import { normalizePublicProjectDetails } from "@/domain/project-public-details";
import { adminReader } from "@/server/admin/reader";
import { readProjectReceipts } from "@/domain/project-receipts";

export const dynamicParams = true;

export default async function AdminProjectEditPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const access = await requireAdminSection("projects");
  const scoped = adminReader.for(access);
  const { slug } = await params;
  // H3: editor pickers use explicitly authorized minimal DTOs. Records need
  // only {id,title,date} (projects section, always present here). Expenses
  // need the finances section; without it the picker is hidden (empty).
  const loaded = await Promise.all([
    scoped.getProject(slug),
    scoped.listProjects(),
    access.sections.includes("officers") ? scoped.listOfficers() : Promise.resolve([]),
    access.sections.includes("finances") ? scoped.listExpenses() : Promise.resolve(null),
    scoped.listRecordPicker(),
    scoped.getProjectCorrectionSettings(),
    Promise.resolve()
      .then(() => scoped.getCurrentTerm())
      .catch(() => null),
  ]).catch(() => null);
  if (loaded === null) return <ProjectsLoadError editor />;
  const [project, projects, officers, expenseLedger, records, settings, currentTerm] = loaded;
  const expenses = expenseLedger ?? [];

  if (!project) notFound();

  const publicPageReady =
    isProjectTermPublished(currentTerm) &&
    normalizePublicProjectDetails(project.details) !== undefined;

  const details = project.details;
  const source: EditorSource = {
    name: project.name,
    slug: project.slug,
    status: project.status,
    summary: project.summary,
    detailsPublic: resolveProjectDetailsPublic(project.status, project.detailsPublic),
    cardMetaPublic: resolveProjectCardMetaPublic(project.cardMetaPublic),
    description: details.description ?? "",
    objectives: details.objectives ?? [],
    owner: details.owner ?? "",
    budgetPlannedCents: details.budgetPlannedCents ?? null,
    budgetSpentCents: details.budgetSpentCents ?? null,
    linkedReceipts: readProjectReceipts(details),
    timeline: details.timeline ?? "",
    sdgsText: (details.sdgs ?? []).map((number) => `SDG ${number}`).join(" "),
    milestones: details.milestones ?? [],
    currentStatus: details.currentStatus ?? "",
    publicSections: details.publicSections ?? null,
    photos: (details.photos ?? []).map((photo, index) => ({
      src: projectPhotoSource(project.slug, index, photo),
      caption: isImagePath(photo) ? "" : photo,
    })),
    documents: (details.documents ?? []).map(({ id, label }) => ({ id, label })),
  };
  const committees = committeesFrom(
    officers.map((officer) => officer.committee),
    projects.map((entry) => entry.details?.owner ?? ""),
  );
  const expenseOptions: ExpenseOption[] = expenses.map((expense) => ({
    receipt: expense.receipt,
    description: expense.description,
    amountCents: expense.amountCents,
  }));
  const recordOptions: RecordOption[] = records.map((record) => ({
    id: record.id,
    title: record.title,
    type: "Council record",
    date: formatDateInput(record.date),
  }));
  const recordOptionsById = new Map(recordOptions.map((record) => [record.id, record]));
  const linkedRecordTypes: Record<string, string> = {
    LIQ: "Liquidation report",
    OR: "Receipt",
    PR: "Project report",
    RS: "Resolution",
  };
  for (const entry of projects) {
    for (const document of entry.details?.documents ?? []) {
      if (recordOptionsById.has(document.id)) continue;
      const prefix = document.id.split("-")[0] ?? "";
      recordOptionsById.set(document.id, {
        id: document.id,
        title: document.label,
        type: linkedRecordTypes[prefix] ?? "Council record",
        date: "",
      });
    }
  }
  const allRecordOptions = [...recordOptionsById.values()].sort((a, b) =>
    a.title.localeCompare(b.title, "en"),
  );
  const projectHeading = {
    id: project.id,
    name: project.name,
    slug: project.slug,
    status: project.status,
    published: project.published,
    // Lane PROJ V2 (lesson 17): the edit form carries the loaded
    // optimistic-concurrency stamp and sends it back unchanged.
    version: project.updatedAt ?? "",
  };
  return (
    <ProjectEditorClient
      key={project.id}
      termId={currentTerm?.id ?? null}
      project={projectHeading}
      source={source}
      committees={committees}
      expenses={expenseOptions}
      canSelectReceipts={expenseLedger !== null}
      records={allRecordOptions}
      canonicalRecordIds={recordOptions.map(({ id }) => id)}
      coverSrc={`/images/projects/${project.slug}-cover.jpg`}
      allowCorrections={settings.allowCorrections}
      publicPageReady={publicPageReady}
    />
  );
}
