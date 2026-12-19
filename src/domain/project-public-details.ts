import { SDG_GOALS } from "@/components/admin/projects/sdgs";
import type { Project, ProjectDetails } from "./fixture";
import { readProjectReceipts } from "./project-receipts";

export function normalizePublicProjectDetails(value: unknown): ProjectDetails | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const row = value as Record<string, unknown>;
  const strings = ["description", "owner", "timeline", "currentStatus"] as const;
  const amounts = ["budgetPlannedCents", "budgetSpentCents"] as const;
  const arrays = ["objectives", "photos", "linkedReceipts"] as const;
  if (
    strings.some((key) => row[key] !== undefined && typeof row[key] !== "string") ||
    amounts.some(
      (key) =>
        row[key] !== undefined &&
        (typeof row[key] !== "number" || !Number.isSafeInteger(row[key]) || row[key] < 0),
    ) ||
    arrays.some(
      (key) =>
        row[key] !== undefined &&
        (!Array.isArray(row[key]) || !row[key].every((entry) => typeof entry === "string")),
    )
  )
    return undefined;
  const sdgs = row.sdgs === undefined ? "" : row.sdgs;
  if (
    typeof sdgs !== "string" &&
    (!Array.isArray(sdgs) ||
      sdgs.length > 5 ||
      new Set(sdgs).size !== sdgs.length ||
      sdgs.some(
        (number) => !Number.isInteger(number) || !SDG_GOALS.some((goal) => goal.number === number),
      ))
  )
    return undefined;
  const accomplishment = row.accomplishment === undefined ? [] : row.accomplishment;
  const documents = row.documents === undefined ? [] : row.documents;
  if (
    !Array.isArray(accomplishment) ||
    accomplishment.some(
      (entry) => !entry || typeof entry.value !== "string" || typeof entry.label !== "string",
    ) ||
    !Array.isArray(documents) ||
    documents.some(
      (entry) =>
        !entry ||
        typeof entry.id !== "string" ||
        typeof entry.label !== "string" ||
        (entry.filePath !== undefined && typeof entry.filePath !== "string"),
    )
  )
    return undefined;
  let publicSections: ProjectDetails["publicSections"];
  if (row.publicSections !== undefined) {
    const sections = row.publicSections;
    if (
      !sections ||
      typeof sections !== "object" ||
      Array.isArray(sections) ||
      !["overview", "results", "evidence", "documents"].every(
        (key) => typeof (sections as Record<string, unknown>)[key] === "boolean",
      )
    )
      return undefined;
    publicSections = sections as ProjectDetails["publicSections"];
  }
  return {
    description: (row.description as string | undefined) ?? "",
    objectives: (row.objectives as string[] | undefined) ?? [],
    owner: (row.owner as string | undefined) ?? "",
    budgetPlannedCents: (row.budgetPlannedCents as number | undefined) ?? 0,
    budgetSpentCents: (row.budgetSpentCents as number | undefined) ?? 0,
    linkedReceipts: readProjectReceipts(row),
    timeline: (row.timeline as string | undefined) ?? "",
    sdgs:
      typeof sdgs === "string"
        ? sdgs
        : sdgs
            .map(
              (number) =>
                `SDG ${number} · ${SDG_GOALS.find((goal) => goal.number === number)!.shortName}`,
            )
            .join(" · "),
    currentStatus: (row.currentStatus as string | undefined) ?? "",
    accomplishment: accomplishment.map(({ value, label }) => ({ value, label })),
    photos: (row.photos as string[] | undefined) ?? [],
    documents: documents.map(({ id, label, filePath }) => ({
      id,
      label,
      ...(filePath === undefined ? {} : { filePath }),
    })),
    ...(publicSections ? { publicSections } : {}),
  };
}

export function projectWithPublicSections<T extends Project>(project: T): T {
  if (!project.details) return project;
  const { publicSections, linkedReceipt, ...details } = project.details;
  details.linkedReceipts = readProjectReceipts({ ...details, linkedReceipt });
  if (details.linkedReceipts.length === 0) details.budgetSpentCents = 0;
  if (!publicSections || Object.values(publicSections).every(Boolean))
    return { ...project, details };
  return {
    ...project,
    details: {
      ...details,
      publicSections,
      ...(publicSections.overview ? {} : { description: "", objectives: [] }),
      ...(publicSections.results ? {} : { currentStatus: "", accomplishment: [] }),
      ...(publicSections.evidence ? {} : { photos: [] }),
      ...(publicSections.documents ? {} : { documents: [] }),
    },
  };
}

export function withProjectReceiptSpend(
  details: ProjectDetails,
  amounts: ReadonlyMap<string, number>,
): ProjectDetails {
  const receipts = readProjectReceipts(details);
  if (receipts.length === 0) return details;
  const rest = { ...details };
  delete rest.linkedReceipt;
  const published = receipts.filter((receipt) => amounts.has(receipt));
  const budgetSpentCents = published.reduce((sum, receipt) => sum + (amounts.get(receipt) ?? 0), 0);
  return { ...rest, linkedReceipts: published, budgetSpentCents };
}
