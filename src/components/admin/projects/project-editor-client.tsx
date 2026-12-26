"use client";

import { PermanentDeleteButton } from "@/components/admin/ui/permanent-delete-button";

import {
  startTransition,
  useActionState,
  useCallback,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useRouter } from "next/navigation";
import {
  Button,
  CorrectionBanner,
  Dialog,
  ErrorSummary,
  HistoryButton,
  ReviewCorrection,
  Surface,
  TextareaField,
  usePageTitle,
  useUnsavedChangesGuard,
  useToast,
} from "@/components/admin/ui";
import { correctEntityAction } from "@/server/admin/actions/corrections";
import { loadEntityHistoryAction } from "@/server/admin/actions/history";
import { isReasonValid } from "@/components/admin/ui/reason-dialog";
import type { AdminProject } from "@/domain/admin-data";
import { resolveProjectDetailsPublic } from "@/domain/public-board";
import { updateProjectAction } from "@/server/admin/actions/projects";
import {
  COMBINED_CONFLICT_RELOAD_NOTICE,
  STALE_PROJECT_NOTICE,
  buildProjectCorrectionPatch,
  buildProjectVisibilityPatch,
  classifyVisibilityPatchResponse,
  inspectTimeline,
  projectCorrectionFields,
  projectContentPersistenceSnapshot,
  projectPublicHref,
  buildProjectFormData,
  canAllowUnchangedLegacyTimeline,
  canSubmitProjectSave,
  initialDraft,
  projectPersistenceSnapshot,
  reconcileProjectStampRefresh,
  snapshotDraft,
  unsupportedProjectChanges,
  validateDraft,
  type EditorDraft,
  type EditorSection,
  type EditorSource,
  type FieldErrors,
  type ProjectStampState,
  type RecordOption,
} from "./project-editor-helpers";
import { BasicsSection } from "./editor/basics-section";
import { EditorToolbar } from "./editor/editor-toolbar";
import { BudgetSection, type ExpenseOption } from "./editor/budget-section";
import { readProjectReceipts } from "@/domain/project-receipts";
import { DocumentsSection } from "./editor/documents-section";
import { ObjectivesSection } from "./editor/objectives-section";
import { PhotosSection } from "./editor/photos-section";
import { SectionNav } from "./editor/section-nav";
import { SdgSection } from "./editor/sdg-section";
import { TimelineSection } from "./editor/timeline-section";
import { PublicSections, VisibilitySection } from "./editor/visibility-sections";

export const PROJECT_EDITOR_SECTIONS: readonly EditorSection[] = [
  { id: "section-basics", label: "Basics" },
  { id: "section-visibility", label: "Who can see it" },
  { id: "section-sdgs", label: "SDGs" },
  { id: "section-objectives", label: "Objectives" },
  { id: "section-timeline", label: "Timeline" },
  { id: "section-budget", label: "Budget" },
  { id: "section-photos", label: "Photos" },
  { id: "section-documents", label: "Documents" },
  { id: "section-public-sections", label: "Public page sections" },
];
const PROJECT_EDITOR_SECTIONS_WITHOUT_PHOTOS = PROJECT_EDITOR_SECTIONS.filter(
  (section) => section.id !== "section-photos",
);

type ProjectHeading = Pick<AdminProject, "id" | "name" | "slug" | "status" | "published"> & {
  /** Optimistic-concurrency stamp loaded from the authorized reader (lesson 17). */
  version?: string;
};
type SaveActionState = { baseline: EditorDraft };

function useProjectSave(
  action: (previous: SaveActionState, submission: FormData) => Promise<SaveActionState>,
  initial: SaveActionState,
) {
  const submittingRef = useRef(false);
  const [state, dispatch, pending] = useActionState(
    async (previous: SaveActionState, data: FormData) => {
      try {
        return await action(previous, data);
      } finally {
        submittingRef.current = false;
      }
    },
    initial,
  );
  return [state, dispatch, pending, submittingRef] as const;
}

const PROJECT_FORM_FIELDS = [
  "id",
  "name",
  "slug",
  "status",
  "summary",
  "description",
  "owner",
  "objectives",
  "sdgs",
  "milestones",
  "publicSections",
  "timeline",
  "budgetPlanned",
  "budgetSpent",
  "linkedReceipts",
  "version",
] as const;

const SERVER_FIELD_IDS: Record<string, string> = {
  version: "project-editor-savebar-version-error",
  name: "edit-name",
  slug: "edit-slug",
  status: "edit-status",
  summary: "edit-summary",
  description: "edit-description",
  owner: "edit-committee",
  budgetPlanned: "edit-budget-planned",
  budgetPlannedCents: "edit-budget-planned",
  budgetSpent: "edit-budget-spent",
  budgetSpentCents: "edit-budget-spent",
  linkedReceipts: "edit-receipt",
  objectives: "section-objectives",
  sdgs: "section-sdgs",
  milestones: "section-timeline",
  timeline: "edit-start",
  publicSections: "section-public-sections",
};

const FIELD_LABELS: Record<string, string> = {
  "project-editor-savebar-version-error": "Project version",
  "edit-visibility-reason": "Reason for hiding public details",
  "edit-name": "Project name",
  "edit-slug": "Web address",
  "edit-status": "Status",
  "edit-committee": "Responsible committee",
  "edit-summary": "Card summary",
  "edit-description": "Full description",
  "edit-start": "Start date",
  "edit-end": "End date",
  "edit-progress": "Progress",
  "edit-budget-planned": "Planned budget",
  "edit-budget-spent": "Spent so far",
  "edit-receipt": "Linked receipts",
  "edit-tags": "Custom tags",
  "edit-sdgs": "UN Sustainable Development Goals (SDGs)",
  "edit-objectives": "Objectives",
  "edit-milestones": "Milestones",
  "edit-cover": "Cover photo",
  "edit-evidence-add": "Evidence photos",
  "edit-link-record": "Link a record",
  "section-timeline": "Timeline",
  "section-objectives": "Objectives",
  "section-sdgs": "UN Sustainable Development Goals (SDGs)",
  "section-public-sections": "Public page sections",
};

function mapFieldErrors(fields: Record<string, string>): FieldErrors {
  const mapped: FieldErrors = {};
  for (const [field, message] of Object.entries(fields)) {
    const fieldId = SERVER_FIELD_IDS[field] ?? field;
    mapped[fieldId] = message;
  }
  return mapped;
}

function fieldLabel(fieldId: string): string {
  const objective = /^edit-objective-(\d+)$/.exec(fieldId);
  if (objective?.[1] !== undefined) return `Objective ${Number(objective[1]) + 1}`;
  const milestoneLabel = /^edit-milestone-label-(\d+)$/.exec(fieldId);
  if (milestoneLabel?.[1] !== undefined) return `Milestone ${Number(milestoneLabel[1]) + 1} label`;
  const milestoneDate = /^edit-milestone-date-(\d+)$/.exec(fieldId);
  if (milestoneDate?.[1] !== undefined) return `Milestone ${Number(milestoneDate[1]) + 1} date`;
  const photoCaption = /^edit-photo-caption-(\d+)$/.exec(fieldId);
  if (photoCaption?.[1] !== undefined) return `Caption for photo ${Number(photoCaption[1]) + 1}`;
  return FIELD_LABELS[fieldId] ?? fieldId;
}

function correctionValue(value: unknown): string {
  if (value === undefined || value === "") return "None";
  if (Array.isArray(value)) return value.map(correctionValue).join("; ") || "None";
  if (typeof value === "object" && value !== null)
    return Object.entries(value)
      .map(([key, item]) => `${key}: ${correctionValue(item)}`)
      .join(", ");
  return typeof value === "boolean" ? (value ? "Shown" : "Hidden") : String(value);
}

function focusFirstError(errors: FieldErrors) {
  const firstId = Object.keys(errors)[0];
  if (!firstId) return;
  window.requestAnimationFrame(() => document.getElementById(firstId)?.focus());
}

export function mergeSavedProjectFields(
  baseline: EditorDraft,
  submitted: EditorDraft,
  saved: AdminProject,
): EditorDraft {
  // Prefer the stored values over the submitted draft: the store may trim,
  // sort or otherwise normalize, and the baseline must be what a reload would
  // show, not what the officer typed.
  const savedRange = inspectTimeline(saved.details.timeline);
  return {
    ...submitted,
    name: saved.name,
    slug: saved.slug,
    slugChanged: false,
    showSlugField: false,
    status: saved.status,
    detailsPublic: resolveProjectDetailsPublic(saved.status, saved.detailsPublic),
    summary: saved.summary,
    description: saved.details.description ?? "",
    committee: saved.details.owner ?? "",
    budgetPlannedCents: saved.details.budgetPlannedCents ?? null,
    budgetSpentCents: saved.details.budgetSpentCents ?? null,
    linkedReceipts: readProjectReceipts(saved.details),
    objectives: saved.details.objectives ? [...saved.details.objectives] : submitted.objectives,
    sdgs: saved.details.sdgs ? [...saved.details.sdgs] : submitted.sdgs,
    startDate: saved.details.timeline !== undefined ? savedRange.start : submitted.startDate,
    endDate: saved.details.timeline !== undefined ? savedRange.end : submitted.endDate,
    unparsedTimeline:
      saved.details.timeline !== undefined
        ? savedRange.malformed
          ? savedRange.raw
          : ""
        : submitted.unparsedTimeline,
    milestones: saved.details.milestones
      ? saved.details.milestones.map((milestone, index) => ({
          // Keep the officer's row key when the stored milestone is the one at
          // that index: re-keying made the draft read as "Unsaved changes"
          // forever after a successful save, with no way to clear the bar.
          key: submitted.milestones[index]?.key ?? `saved-${index}`,
          label: milestone.label,
          date: milestone.date,
        }))
      : submitted.milestones,
    publicSections: saved.details.publicSections ?? submitted.publicSections,
    tags: baseline.tags,
    tagInput: baseline.tagInput,
    progress: baseline.progress,
    photos: baseline.photos,
    coverFileName: baseline.coverFileName,
    evidenceFileName: baseline.evidenceFileName,
    linkedDocs: baseline.linkedDocs,
    linkCandidate: baseline.linkCandidate,
  };
}

function clearErrorsForPatch(errors: FieldErrors, patch: Partial<EditorDraft>): FieldErrors {
  const next = { ...errors };
  const keys: Partial<Record<keyof EditorDraft, readonly string[]>> = {
    name: ["edit-name"],
    slug: ["edit-slug"],
    status: ["edit-status"],
    committee: ["edit-committee"],
    summary: ["edit-summary"],
    description: ["edit-description"],
    detailsPublic: ["edit-details-public", "edit-visibility-reason"],
    cardMetaPublic: ["edit-card-meta-public", "edit-visibility-reason"],
    sdgs: ["edit-sdgs", "section-sdgs"],
    objectives: [
      "edit-objectives",
      "section-objectives",
      ...Object.keys(errors).filter((id) => id.startsWith("edit-objective-")),
    ],
    startDate: ["edit-start", "edit-end"],
    endDate: ["edit-start", "edit-end"],
    unparsedTimeline: ["edit-start", "edit-end"],
    milestones: [
      "edit-milestones",
      "section-timeline",
      ...Object.keys(errors).filter((id) => id.startsWith("edit-milestone-")),
    ],
    progress: ["edit-progress"],
    budgetPlannedCents: ["edit-budget-planned"],
    budgetSpentCents: ["edit-budget-spent"],
    linkedReceipts: ["edit-receipt", "edit-budget-spent"],
    tags: ["edit-tags"],
    photos: [
      "edit-photos",
      ...Object.keys(errors).filter((id) => id.startsWith("edit-photo-caption-")),
    ],
    coverFileName: ["edit-cover"],
    evidenceFileName: ["edit-evidence-add"],
    linkedDocs: ["edit-link-record", "section-documents"],
    publicSections: [
      "section-public-sections",
      ...Object.keys(errors).filter((id) => id.startsWith("edit-public-section-")),
    ],
  };
  for (const key of Object.keys(patch) as (keyof EditorDraft)[]) {
    for (const id of keys[key] ?? []) delete next[id];
  }
  return next;
}

export function ProjectEditorClient({
  project,
  termId = null,
  source,
  committees,
  expenses,
  canSelectReceipts = true,
  records,
  canonicalRecordIds = [],
  coverSrc,
  allowCorrections,
  publicPageReady = true,
}: {
  project: ProjectHeading;
  termId?: string | null;
  source: EditorSource;
  committees: readonly string[];
  expenses: readonly ExpenseOption[];
  canSelectReceipts?: boolean;
  records: readonly RecordOption[];
  canonicalRecordIds?: readonly string[];
  coverSrc: string;
  allowCorrections: boolean;
  publicPageReady?: boolean;
}) {
  const router = useRouter();
  const notify = useToast();
  const initial = useMemo(() => initialDraft(source, records), [records, source]);
  const [draft, setDraft] = useState(initial);
  const submittedDraft = useRef(initial);
  const submittedVisibilityReason = useRef("");
  const [clientErrors, setClientErrors] = useState<FieldErrors>({});
  const [actionNotice, setActionNotice] = useState("");
  const [visibilityReason, setVisibilityReason] = useState("");
  // Lane PROJ V2 (lesson 17): the stamp the form loaded. It is rendered
  // into a hidden field and sent back unchanged; refreshed after each save.
  const serverVersion = project.version ?? "";
  const [publishedFrom, setPublishedFrom] = useState<string | null>(null);
  const published = project.published || publishedFrom === serverVersion;
  const [publishVersion, setPublishVersion] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const publishingRef = useRef(false);
  const initialSnapshot = projectPersistenceSnapshot(initial);
  const [version, setVersion] = useState(serverVersion);
  const [loadedServer, setLoadedServer] = useState({
    project,
    version: serverVersion,
    snapshot: initialSnapshot,
  });
  const [stampState, setStampState] = useState<ProjectStampState>({ kind: "ready" });
  const [resetKey, setResetKey] = useState(0);
  const [openDialog, setOpenDialog] = useState<"none" | "discard">("none");
  const [correcting, setCorrecting] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const correctionInFlight = useRef(false);
  // The kit CorrectionReview keeps the officer's reason only when onSave
  // rejects, but the server verdict arrives inside the useActionState
  // updater. This deferred bridges the two so a refused correction no
  // longer looks successful and wipes the reason.
  const correctionOutcomeRef = useRef<{
    resolve: () => void;
    reject: (error: Error) => void;
  } | null>(null);
  function settleCorrectionOutcome(error: Error | null) {
    const pending = correctionOutcomeRef.current;
    correctionOutcomeRef.current = null;
    if (!pending) return;
    if (error) pending.reject(error);
    else pending.resolve();
  }
  const [saveState, formAction, isPending, submittingRef] = useProjectSave(
    useCallback(
      async (previous: SaveActionState, submission: FormData): Promise<SaveActionState> => {
        const correctionReason = submission.get("_correctionReason");
        const correctingSave = typeof correctionReason === "string";
        const submitted = submittedDraft.current;
        const loadedVersion = String(submission.get("version") ?? "").trim();
        const submittedStampKind = submission.get("_stampState");
        const activeStampKind =
          typeof submittedStampKind === "string" ? submittedStampKind : stampState.kind;

        if (
          activeStampKind === "refreshing" ||
          activeStampKind === "stale" ||
          activeStampKind === "uncertain"
        ) {
          correctionInFlight.current = false;
          const blockedMessage =
            activeStampKind === "refreshing"
              ? "Finishing the visibility update. Your edits are kept; save again shortly."
              : activeStampKind === "uncertain"
                ? "Page visibility may not have saved. Reload to get the latest version, then review the switches."
                : "Someone changed this item. Reload and review.";
          setActionNotice(blockedMessage);
          if (correctingSave) settleCorrectionOutcome(new Error(blockedMessage));
          return previous;
        }

        if (!loadedVersion) {
          correctionInFlight.current = false;
          const missingVersionMessage =
            "This project arrived without its version. Reload to load it before saving.";
          setActionNotice(missingVersionMessage);
          if (correctingSave) settleCorrectionOutcome(new Error(missingVersionMessage));
          return previous;
        }

        const contentChanged =
          projectContentPersistenceSnapshot(submitted) !==
          projectContentPersistenceSnapshot(previous.baseline);
        const visibilityChanged =
          !correctingSave &&
          (submitted.detailsPublic !== previous.baseline.detailsPublic ||
            submitted.cardMetaPublic !== previous.baseline.cardMetaPublic);

        if (!correctingSave && !contentChanged && !visibilityChanged) {
          return previous;
        }

        const baselineLocked = published && previous.baseline.detailsPublic;
        if (!correctingSave && baselineLocked && contentChanged) {
          setActionNotice(
            allowCorrections
              ? "Choose Correct… to review your changes to public details."
              : "Public details are locked. Ask a super admin to enable corrections.",
          );
          return previous;
        }

        const hiding =
          (!submitted.detailsPublic && previous.baseline.detailsPublic) ||
          (!submitted.cardMetaPublic && previous.baseline.cardMetaPublic);
        const rawVisibilityReason = submission.get("_visibilityReason");
        const visibilityReasonText =
          typeof rawVisibilityReason === "string"
            ? rawVisibilityReason.trim()
            : submittedVisibilityReason.current.trim();

        // Visibility-only save: send ONLY the versioned visibility PATCH using
        // the loaded stamp, with zero updateProjectAction content write so
        // every stored content field (including multiline objectives) stays untouched.
        if (!correctingSave && !contentChanged && visibilityChanged) {
          if (hiding && !isReasonValid(visibilityReasonText)) {
            const fieldErrors: FieldErrors = {
              "edit-visibility-reason": "Write a reason between 10 and 500 characters.",
            };
            setClientErrors(fieldErrors);
            setActionNotice("");
            focusFirstError(fieldErrors);
            return previous;
          }
          const visibilityPatch = buildProjectVisibilityPatch({
            id: project.id,
            baseline: previous.baseline,
            draft: submitted,
            expectedUpdatedAt: loadedVersion,
            reason: hiding ? visibilityReasonText : undefined,
          });
          if (!visibilityPatch) {
            setActionNotice(
              "This project arrived without its version. Reload to load it before saving.",
            );
            return previous;
          }
          let outcome;
          try {
            const response = await fetch("/api/admin/projects", {
              method: "PATCH",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(visibilityPatch),
            });
            const payload: unknown = await response.json().catch(() => null);
            outcome = classifyVisibilityPatchResponse(
              response.status,
              payload,
              visibilityPatch,
              hiding,
            );
          } catch {
            outcome = { kind: "uncertain" as const };
          }

          if (outcome.kind === "success") {
            const nextDetailsPublic = outcome.detailsPublic ?? submitted.detailsPublic;
            const nextCardMetaPublic = outcome.cardMetaPublic ?? submitted.cardMetaPublic;
            const nextBaseline: EditorDraft = {
              ...previous.baseline,
              detailsPublic: nextDetailsPublic,
              cardMetaPublic: nextCardMetaPublic,
            };
            setDraft((current) => ({
              ...current,
              detailsPublic: nextDetailsPublic,
              cardMetaPublic: nextCardMetaPublic,
            }));
            setClientErrors({});
            setActionNotice("");
            setVisibilityReason("");
            submittedVisibilityReason.current = "";
            setStampState({
              kind: "refreshing",
              previousVersion: loadedVersion,
              reason: "visibility-saved",
            });
            router.refresh();
            notify(outcome.mode === "sandbox" ? "Saved in test mode" : "Saved", {
              tone: "success",
            });
            return { baseline: nextBaseline };
          }

          if (outcome.kind === "conflict") {
            setStampState({ kind: "stale" });
            setClientErrors({});
            setActionNotice(STALE_PROJECT_NOTICE);
            notify(`Could not save changes. ${STALE_PROJECT_NOTICE}`, {
              tone: "danger",
            });
            return previous;
          }

          if (outcome.kind === "failed") {
            if (outcome.versionInvalid) setStampState({ kind: "stale" });
            const nextFieldErrors: FieldErrors = outcome.reasonError
              ? { "edit-visibility-reason": outcome.reasonError }
              : {};
            setClientErrors(nextFieldErrors);
            setActionNotice(outcome.message);
            notify(`Could not save changes. ${outcome.message}`, { tone: "danger" });
            focusFirstError(nextFieldErrors);
            return previous;
          }

          // Uncertain outcome (5xx, unavailable network, or unconfirmed 2xx body):
          // preserve dirty switches and reason, suppress speculative links, and
          // guard stale writes until an explicit reload confirms server state.
          setStampState({ kind: "uncertain" });
          setClientErrors({});
          setActionNotice(
            "Page visibility may not have saved. Reload to get the latest version, then review the switches.",
          );
          notify("Page visibility may not have saved. Reload to check the latest version.", {
            tone: "danger",
          });
          return previous;
        }

        const projectFields = new FormData();
        for (const field of PROJECT_FORM_FIELDS) {
          const value = submission.get(field);
          if (typeof value === "string") projectFields.set(field, value);
        }

        const correctionData = new FormData();
        if (correctingSave) {
          correctionData.set("kind", "project");
          correctionData.set("id", project.id);
          correctionData.set("reason", correctionReason);
          correctionData.set("expectedUpdatedAt", String(submission.get("version") ?? ""));
          correctionData.set(
            "patch",
            JSON.stringify(buildProjectCorrectionPatch(previous.baseline, submitted)),
          );
        }
        let result;
        try {
          result = correctingSave
            ? await correctEntityAction(null, correctionData)
            : await updateProjectAction(null, projectFields);
        } catch (error) {
          // Server actions never redirect here, but a framework redirect
          // must never be swallowed as a save failure: rethrow it untouched.
          if (
            typeof error === "object" &&
            error !== null &&
            "digest" in error &&
            typeof (error as { digest?: unknown }).digest === "string" &&
            (error as { digest: string }).digest.startsWith("NEXT_REDIRECT")
          ) {
            if (correctingSave) settleCorrectionOutcome(new Error("Could not save changes."));
            throw error;
          }
          setActionNotice("Could not save changes. Check your connection and try again.");
          correctionInFlight.current = false;
          if (correctingSave) {
            settleCorrectionOutcome(
              new Error("Could not save changes. Check your connection and try again."),
            );
          }
          return previous;
        }
        correctionInFlight.current = false;
        if (!result.ok) {
          // A name collision can be corrected in this draft with the same version.
          if (
            result.error.code === "conflict" &&
            !/name or slug is already in use/i.test(result.error.message)
          )
            setStampState({ kind: "stale" });
          const fieldErrors = mapFieldErrors(result.error.fieldErrors ?? {});
          if (fieldErrors["edit-slug"])
            setDraft((current) => ({ ...current, showSlugField: true }));
          setClientErrors(fieldErrors);
          setActionNotice(result.error.message);
          notify(`Could not save changes. ${result.error.message}`, { tone: "danger" });
          focusFirstError(fieldErrors);
          if (correctingSave) {
            settleCorrectionOutcome(new Error(fieldErrors["edit-receipt"] ?? result.error.message));
          }
          return previous;
        }

        const savedProject = result.data as AdminProject;
        const nextBaseline = mergeSavedProjectFields(previous.baseline, submitted, savedProject);
        const savedVersion =
          typeof savedProject.updatedAt === "string" ? savedProject.updatedAt.trim() : "";
        if (savedVersion.length > 0) {
          setVersion(savedVersion);
        }
        if (visibilityChanged) {
          const visibilityPatch = buildProjectVisibilityPatch({
            id: project.id,
            baseline: previous.baseline,
            draft: submitted,
            expectedUpdatedAt: savedVersion,
            reason: hiding ? visibilityReasonText : undefined,
          });
          let outcome;
          if (!visibilityPatch) {
            outcome = { kind: "uncertain" as const };
          } else {
            try {
              const response = await fetch("/api/admin/projects", {
                method: "PATCH",
                headers: { "content-type": "application/json" },
                body: JSON.stringify(visibilityPatch),
              });
              const payload: unknown = await response.json().catch(() => null);
              outcome = classifyVisibilityPatchResponse(
                response.status,
                payload,
                visibilityPatch,
                hiding,
              );
            } catch {
              outcome = { kind: "uncertain" as const };
            }
          }

          if (outcome.kind !== "success") {
            nextBaseline.detailsPublic = previous.baseline.detailsPublic;
            nextBaseline.cardMetaPublic = previous.baseline.cardMetaPublic;
            setDraft((current) => ({
              ...mergeSavedProjectFields(current, current, savedProject),
              detailsPublic: submitted.detailsPublic,
              cardMetaPublic: submitted.cardMetaPublic,
            }));
            if (outcome.kind === "failed") {
              if (outcome.versionInvalid) setStampState({ kind: "stale" });
              const nextFieldErrors: FieldErrors = outcome.reasonError
                ? { "edit-visibility-reason": outcome.reasonError }
                : {};
              setClientErrors(nextFieldErrors);
              setActionNotice(
                `Project details were saved, but page visibility was not saved. ${outcome.message}`,
              );
              notify(`Project details were saved, but page visibility was not saved.`, {
                tone: "danger",
              });
              focusFirstError(nextFieldErrors);
              router.refresh();
            } else if (outcome.kind === "conflict") {
              setClientErrors({});
              setActionNotice(COMBINED_CONFLICT_RELOAD_NOTICE);
              notify("Project details were saved, but page visibility could not be saved.", {
                tone: "danger",
              });
              setStampState({
                kind: "refreshing",
                previousVersion: savedVersion,
                reason: "combined-conflict",
              });
              router.refresh();
            } else {
              setClientErrors({});
              setActionNotice(
                "Project details were saved, but page visibility may not have saved. Reload to get the latest version, then review the switches.",
              );
              notify("Project details were saved, but page visibility may not have saved.", {
                tone: "danger",
              });
              setStampState({ kind: "uncertain" });
              router.refresh();
            }
            if (savedProject.slug !== project.slug)
              router.replace(`/admin/projects/${encodeURIComponent(savedProject.slug)}/edit`);
            return { baseline: nextBaseline };
          }

          nextBaseline.detailsPublic = outcome.detailsPublic ?? submitted.detailsPublic;
          nextBaseline.cardMetaPublic = outcome.cardMetaPublic ?? submitted.cardMetaPublic;
        }

        setDraft((current) => ({
          ...mergeSavedProjectFields(current, current, savedProject),
          detailsPublic: nextBaseline.detailsPublic,
          cardMetaPublic: nextBaseline.cardMetaPublic,
        }));
        setClientErrors({});
        setActionNotice("");
        setVisibilityReason("");
        submittedVisibilityReason.current = "";
        if (correctingSave) {
          setReviewOpen(false);
          setCorrecting(false);
        }
        // The visibility route bumps the store stamp too. Re-read the page
        // so the form carries the stamp the visibility write produced; without
        // this the officer's next save or delete falsely conflicts because the
        // draft still holds the older save's stamp.
        if (visibilityChanged) {
          setStampState({
            kind: "refreshing",
            previousVersion: savedVersion || loadedVersion,
            reason: "visibility-saved",
          });
          router.refresh();
        }
        notify(result.mode === "sandbox" ? "Saved in test mode" : "Saved", { tone: "success" });
        if (savedProject.slug !== project.slug)
          router.replace(`/admin/projects/${encodeURIComponent(savedProject.slug)}/edit`);
        if (correctingSave) settleCorrectionOutcome(null);
        return { baseline: nextBaseline };
      },
      [allowCorrections, notify, project.id, published, project.slug, router, stampState.kind],
    ),
    { baseline: initial },
  );

  const baselineSnapshot = projectPersistenceSnapshot(saveState.baseline);
  const serverPropChanged =
    loadedServer.version !== serverVersion ||
    loadedServer.snapshot !== initialSnapshot ||
    loadedServer.project !== project;
  const reconciled = serverPropChanged
    ? reconcileProjectStampRefresh({
        stampState,
        currentVersion: version,
        loadedServerVersion: loadedServer.version,
        serverVersion,
        baselineMatchesServer: initialSnapshot === baselineSnapshot,
        currentNotice: actionNotice,
      })
    : null;
  if (reconciled) {
    setLoadedServer({ project, version: serverVersion, snapshot: initialSnapshot });
    if (reconciled.version !== version) setVersion(reconciled.version);
    if (reconciled.stampState !== stampState) setStampState(reconciled.stampState);
    if (reconciled.notice !== actionNotice) setActionNotice(reconciled.notice);
  }
  const effectiveVersion = reconciled ? reconciled.version : version;
  const effectiveStampState = reconciled ? reconciled.stampState : stampState;
  const effectiveNotice = reconciled ? reconciled.notice : actionNotice;

  const publicLocked = published && saveState.baseline.detailsPublic;
  const stampRefreshing = effectiveStampState.kind === "refreshing";
  const stampBlocked =
    effectiveStampState.kind === "stale" || effectiveStampState.kind === "uncertain";

  const dirty = snapshotDraft(draft) !== snapshotDraft(saveState.baseline);
  useUnsavedChangesGuard(dirty);
  const supportedDirty = projectPersistenceSnapshot(draft) !== baselineSnapshot;
  const unsupportedChanges = unsupportedProjectChanges(saveState.baseline, draft);
  const errors = { ...clientErrors };
  const lockedTimelineError =
    publicLocked && !correcting && !!(errors["edit-start"] || errors["edit-end"]);
  const errorItems = Object.entries(errors).map(([fieldId, message]) => ({
    fieldId:
      lockedTimelineError && (fieldId === "edit-start" || fieldId === "edit-end")
        ? "section-timeline"
        : fieldId,
    label: fieldLabel(fieldId),
    message,
  }));

  const serialized = useMemo(
    () =>
      Array.from(
        buildProjectFormData(project.id, draft, effectiveVersion, saveState.baseline).entries(),
      ),
    [draft, project.id, effectiveVersion, saveState.baseline],
  );
  const visibilityChanged =
    draft.detailsPublic !== saveState.baseline.detailsPublic ||
    draft.cardMetaPublic !== saveState.baseline.cardMetaPublic;
  // Cancel leaves the officer's draft intact. Mixing it with a visibility edit
  // would block both normal saving and re-entry into correction mode.
  const pausedCorrection = publicLocked && !correcting && dirty && !visibilityChanged;
  // A successful rename moves the editor to a new route. A failed second
  // (visibility) write would leave the switches and reason on the old route.
  const renameWithVisibility = draft.slugChanged && visibilityChanged;
  const hidingPublicDetails =
    (!draft.detailsPublic && saveState.baseline.detailsPublic) ||
    (!draft.cardMetaPublic && saveState.baseline.cardMetaPublic);

  const changeDraft = useCallback(
    (patch: Partial<EditorDraft>) => {
      setDraft((current) => ({ ...current, ...patch }));
      setClientErrors((current) => clearErrorsForPatch(current, patch));
      if (!stampBlocked) setActionNotice("");
    },
    [stampBlocked],
  );

  function submit(event: FormEvent<HTMLFormElement>) {
    if (
      isPending ||
      submittingRef.current ||
      correctionInFlight.current ||
      stampRefreshing ||
      renameWithVisibility ||
      publishVersion !== null
    ) {
      event.preventDefault();
      // The save control is disabled while the stamp refreshes, but an Enter
      // key can still submit: say so in place instead of swallowing it.
      if (stampRefreshing) {
        setActionNotice(
          "Finishing the visibility update. Your edits are kept; save again shortly.",
        );
      }
      return;
    }
    if (
      publicLocked &&
      !correcting &&
      Object.keys(buildProjectCorrectionPatch(saveState.baseline, draft)).length > 0
    ) {
      event.preventDefault();
      setActionNotice(
        allowCorrections
          ? "Choose Correct… to review your changes to public details."
          : "Public details are locked. Ask a super admin to enable corrections.",
      );
      return;
    }
    const allowUnchangedLegacyOrder = canAllowUnchangedLegacyTimeline({
      published,
      publicLocked,
      correcting,
      version: effectiveVersion,
      supportedDirty,
      formHasTimeline: serialized.some(([name]) => name === "timeline"),
    });
    // A hide-only PATCH sends no content. Bad legacy dates must not force
    // officers to keep a story public while they wait for a correction.
    const hideOnly =
      !correcting &&
      hidingPublicDetails &&
      (!draft.detailsPublic || saveState.baseline.detailsPublic) &&
      (!draft.cardMetaPublic || saveState.baseline.cardMetaPublic) &&
      projectContentPersistenceSnapshot(draft) ===
        projectContentPersistenceSnapshot(saveState.baseline);
    const nextErrors: FieldErrors = hideOnly
      ? {}
      : validateDraft(draft, saveState.baseline, { allowUnchangedLegacyOrder });
    if (hidingPublicDetails && !isReasonValid(visibilityReason)) {
      nextErrors["edit-visibility-reason"] = "Write a reason between 10 and 500 characters.";
    }
    if (Object.keys(nextErrors).length > 0) {
      event.preventDefault();
      if (nextErrors["edit-slug"]) setDraft((current) => ({ ...current, showSlugField: true }));
      setClientErrors(nextErrors);
      if (!stampBlocked) setActionNotice("");
      if (publicLocked && !correcting && (nextErrors["edit-start"] || nextErrors["edit-end"])) {
        focusFirstError({ "section-timeline": "Timeline" });
      } else focusFirstError(nextErrors);
      return;
    }
    if (!versionKnown || stampBlocked) {
      event.preventDefault();
      if (!versionKnown) {
        setActionNotice(
          "This project arrived without its version. Reload to load it before saving.",
        );
      } else if (!effectiveNotice) {
        setActionNotice(
          effectiveStampState.kind === "uncertain"
            ? "Page visibility may not have saved. Reload to get the latest version, then review the switches."
            : "Someone changed this item. Reload and review.",
        );
      }
      return;
    }
    if (!supportedDirty) {
      event.preventDefault();
      setActionNotice("Change a project detail that can be saved before continuing.");
      return;
    }
    setClientErrors({});
    setActionNotice("");
    submittedDraft.current = draft;
    submittedVisibilityReason.current = hidingPublicDetails ? visibilityReason : "";
    if (correcting) {
      event.preventDefault();
      setReviewOpen(true);
    } else {
      // Two submissions can reach this handler before React paints pending.
      submittingRef.current = true;
    }
  }

  async function saveCorrection(reason: string): Promise<void> {
    if (
      isPending ||
      correctionInFlight.current ||
      !effectiveVersion.trim() ||
      stampRefreshing ||
      stampBlocked
    )
      return;
    const failures = validateDraft(draft, saveState.baseline);
    if (Object.keys(failures).length) {
      setClientErrors(failures);
      setReviewOpen(false);
      focusFirstError(failures);
      return;
    }
    correctionInFlight.current = true;
    submittedDraft.current = draft;
    submittedVisibilityReason.current = "";
    const data = buildProjectFormData(project.id, draft, effectiveVersion, saveState.baseline);
    data.set("_correctionReason", reason);
    const outcome = new Promise<void>((resolve, reject) => {
      correctionOutcomeRef.current = { resolve, reject };
    });
    startTransition(() => formAction(data));
    await outcome;
  }

  // Memoized: PageTitle compares the parent by reference, so an inline
  // literal would re-trigger the title effect on every render.
  const titleParent = useMemo(() => ({ label: "Projects", href: "/admin/projects" }), []);
  usePageTitle({ title: project.name, parent: titleParent });

  async function loadHistory() {
    const result = await loadEntityHistoryAction("project", project.id);
    if (!result.ok) throw new Error(result.error.message);
    return [...result.data];
  }

  function discardChanges() {
    setDraft(saveState.baseline);
    setReviewOpen(false);
    setClientErrors({});
    if (!stampBlocked) setActionNotice("");
    setVisibilityReason("");
    submittedVisibilityReason.current = "";
    setResetKey((current) => current + 1);
    setOpenDialog("none");
  }

  // Declared before the actions that read it so the data flow reads top-down.
  const versionKnown = effectiveVersion.trim() !== "";
  const publishDisabled =
    dirty || isPending || !versionKnown || stampRefreshing || stampBlocked || publishing;
  async function publishProject() {
    if (
      published ||
      publishDisabled ||
      publishVersion !== effectiveVersion ||
      publishingRef.current
    )
      return;
    const failures = validateDraft(saveState.baseline, saveState.baseline);
    if (Object.keys(failures).length) {
      setPublishVersion(null);
      setClientErrors(failures);
      setActionNotice("Fix the highlighted project details before publishing.");
      focusFirstError(failures);
      return;
    }
    // Publication is a separate versioned mutation. Never serialize content or
    // visibility switches into a write that could make them public.
    const fields = new FormData();
    fields.set("id", project.id);
    fields.set("version", publishVersion);
    fields.set("published", "true");
    publishingRef.current = true;
    setPublishing(true);
    const unknownOutcome = () => {
      setStampState({ kind: "uncertain" });
      setActionNotice("Publication could not be confirmed. Reload to check the saved project.");
    };
    try {
      const result = await updateProjectAction(null, fields);
      if (!result.ok) {
        if (result.error.code === "upstream_error" || result.error.mutationApplied)
          unknownOutcome();
        else {
          if (result.error.code === "conflict") setStampState({ kind: "stale" });
          setActionNotice(result.error.message);
        }
        return;
      }
      if (
        result.data.id !== project.id ||
        result.data.published !== true ||
        !result.data.updatedAt?.trim()
      ) {
        unknownOutcome();
        return;
      }
      setVersion(result.data.updatedAt);
      setPublishedFrom(serverVersion);
      setActionNotice("");
      notify(result.mode === "sandbox" ? "Project published in test mode" : "Project published", {
        tone: "success",
      });
      router.refresh();
    } catch (error) {
      if (
        error &&
        typeof error === "object" &&
        "digest" in error &&
        String(error.digest).startsWith("NEXT_REDIRECT")
      )
        throw error;
      unknownOutcome();
    } finally {
      setPublishVersion(null);
      setPublishing(false);
      publishingRef.current = false;
    }
  }

  const saveDisabled = !canSubmitProjectSave({
    supportedDirty,
    hasErrors: errorItems.length > 0 || renameWithVisibility,
    pending: isPending,
    versionKnown,
    stampRefreshing,
    stampBlocked,
  });
  const displayNotice =
    effectiveNotice ||
    (effectiveStampState.kind === "uncertain"
      ? "Page visibility may not have saved. Reload to get the latest version, then review the switches."
      : effectiveStampState.kind === "stale"
        ? STALE_PROJECT_NOTICE
        : "");
  const reloadRequired = stampBlocked || /reload|changed|conflict|version/i.test(displayNotice);
  const footerConflictMessage =
    errors["project-editor-savebar-version-error"] ||
    (reloadRequired ? displayNotice : "") ||
    (!versionKnown
      ? "This project arrived without its version. Reload to load it before saving."
      : "");
  const publicHref = projectPublicHref({
    published,
    savedDetailsPublic: saveState.baseline.detailsPublic,
    savedSlug: saveState.baseline.slug,
    publicPageReady,
    visibilityUncertain:
      effectiveStampState.kind === "uncertain" ||
      (effectiveStampState.kind === "refreshing" &&
        effectiveStampState.reason === "combined-conflict"),
    stampStale: effectiveStampState.kind === "stale",
  });

  return (
    <div className="project-editor">
      <EditorToolbar
        published={published}
        publicationPending={stampBlocked}
        publicHref={publicHref}
        history={<HistoryButton entityKind="project" entityId={project.id} load={loadHistory} />}
      >
        {allowCorrections && publicLocked && !correcting ? (
          <Button
            type="button"
            variant="ghost"
            disabled={isPending || !versionKnown || stampRefreshing || stampBlocked}
            onClick={() => {
              if (visibilityChanged) {
                setActionNotice(
                  "Save or discard your visibility changes before correcting public details.",
                );
                return;
              }
              setCorrecting(true);
            }}
          >
            Correct…
          </Button>
        ) : null}
        <PermanentDeleteButton
          target={{
            kind: "project",
            id: project.id,
            label: project.name,
            version: effectiveVersion.trim() || undefined,
          }}
          disabled={
            dirty || correcting || isPending || !versionKnown || stampRefreshing || stampBlocked
          }
          returnHref="/admin/projects"
        />
      </EditorToolbar>

      <div className="project-editor-layout">
        <aside className="project-editor-sidebar">
          <SectionNav
            sections={
              source.photos.length > 0
                ? PROJECT_EDITOR_SECTIONS
                : PROJECT_EDITOR_SECTIONS_WITHOUT_PHOTOS
            }
          />
        </aside>

        <div className="project-editor-main">
          <form
            action={formAction}
            noValidate
            onSubmit={submit}
            onReset={(event) => event.preventDefault()}
            aria-busy={isPending || publishing || undefined}
          >
            {correcting ? (
              <CorrectionBanner
                onCancel={
                  isPending
                    ? undefined
                    : () => {
                        setCorrecting(false);
                        setReviewOpen(false);
                      }
                }
              />
            ) : null}
            {serialized.map(([name, value], index) =>
              typeof value === "string" ? (
                <input key={`${name}-${index}`} type="hidden" name={name} value={value} />
              ) : null,
            )}
            <input type="hidden" name="_visibilityChanged" value={String(visibilityChanged)} />
            <input type="hidden" name="_detailsPublic" value={String(draft.detailsPublic)} />
            <input type="hidden" name="_cardMetaPublic" value={String(draft.cardMetaPublic)} />
            <input type="hidden" name="_stampState" value={effectiveStampState.kind} />

            {errorItems.length > 0 ? <ErrorSummary errors={errorItems} /> : null}
            {lockedTimelineError && visibilityChanged && !displayNotice && (
              <p className="project-editor-notice" role="alert">
                {allowCorrections
                  ? "The saved timeline needs a correction. Discard the switch changes first. Choose Correct… to fix the timeline, then change visibility."
                  : "The saved timeline needs a correction. Ask a super admin to enable corrections before changing visibility."}
              </p>
            )}
            {displayNotice ? (
              <p className="project-editor-notice" role="alert">
                {displayNotice}
                {reloadRequired ? (
                  <>
                    {" "}
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => window.location.reload()}
                    >
                      Reload
                    </Button>
                  </>
                ) : null}
              </p>
            ) : null}
            {!versionKnown ? (
              <p className="project-editor-notice" role="alert">
                This project arrived without its version. Reload to load it before saving.{" "}
                <Button type="button" variant="secondary" onClick={() => window.location.reload()}>
                  Reload
                </Button>
              </p>
            ) : null}
            {unsupportedChanges.length > 0 ? (
              <p className="project-editor-notice project-editor-notice--caution" role="status">
                Changes to {unsupportedChanges.join(", ")} cannot be saved yet. Other project
                details can still be saved.
              </p>
            ) : null}

            <fieldset className="project-editor-fieldset" disabled={isPending || publishing}>
              <Surface>
                <div key={resetKey} className="project-editor-section-list">
                  <fieldset className="project-editor-fieldset">
                    <BasicsSection
                      draft={draft}
                      errors={errors}
                      initialSlug={source.slug}
                      committees={committees}
                      locked={publicLocked && !correcting}
                      onChange={changeDraft}
                      notice={
                        publicLocked && !correcting ? (
                          <div className="project-editor-lock-notice" role="status">
                            <svg
                              width="20"
                              height="20"
                              viewBox="0 0 20 20"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.5"
                              aria-hidden="true"
                            >
                              <circle cx="10" cy="10" r="7.5" />
                              <path d="M10 9v5M10 6v1" />
                            </svg>
                            <p>
                              {pausedCorrection && allowCorrections
                                ? "Your correction is paused. Resume or discard it before changing visibility."
                                : allowCorrections
                                  ? "Public details are locked. Choose Correct."
                                  : "Public details are locked. Ask a super admin to enable corrections."}
                            </p>
                          </div>
                        ) : undefined
                      }
                    />
                  </fieldset>
                  <fieldset
                    className="project-editor-fieldset"
                    disabled={correcting || pausedCorrection}
                  >
                    <VisibilitySection
                      draft={draft}
                      errors={errors}
                      onChange={changeDraft}
                      published={published}
                    >
                      {hidingPublicDetails ? (
                        <TextareaField
                          id="edit-visibility-reason"
                          name="_visibilityReason"
                          label="Reason for hiding public details"
                          helpId="project-editor.visibility-reason"
                          hint="Saved in the project history."
                          required
                          rows={3}
                          value={visibilityReason}
                          error={errors["edit-visibility-reason"]}
                          onChange={(event) => {
                            setVisibilityReason(event.currentTarget.value);
                            if (isReasonValid(event.currentTarget.value)) {
                              setClientErrors((current) => {
                                const next = { ...current };
                                delete next["edit-visibility-reason"];
                                return next;
                              });
                            }
                          }}
                        />
                      ) : null}
                      {!published && (
                        <div>
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={publishDisabled}
                            aria-describedby={dirty ? "project-publish-prerequisite" : undefined}
                            onClick={() => setPublishVersion(effectiveVersion)}
                          >
                            Publish project
                          </Button>
                          {dirty && (
                            <p id="project-publish-prerequisite" className="project-editor-empty">
                              Save or discard your changes before publishing.
                            </p>
                          )}
                        </div>
                      )}
                    </VisibilitySection>
                  </fieldset>
                  <fieldset
                    className="project-editor-fieldset project-editor-public-fields"
                    disabled={publicLocked && !correcting}
                  >
                    <SdgSection draft={draft} onChange={changeDraft} />
                    <ObjectivesSection
                      draft={draft}
                      errors={errors}
                      locked={publicLocked && !correcting}
                      onChange={changeDraft}
                    />
                    <TimelineSection
                      draft={draft}
                      baseline={saveState.baseline}
                      errors={errors}
                      locked={publicLocked && !correcting}
                      onChange={changeDraft}
                    />
                    <BudgetSection
                      draft={draft}
                      errors={errors}
                      expenses={expenses}
                      canSelectReceipts={canSelectReceipts}
                      receiptSelectionChanged={
                        JSON.stringify(draft.linkedReceipts) !==
                        JSON.stringify(saveState.baseline.linkedReceipts)
                      }
                      locked={publicLocked && !correcting}
                      onChange={changeDraft}
                    />
                    <PhotosSection draft={draft} projectName={project.name} coverSrc={coverSrc} />
                  </fieldset>
                  <DocumentsSection
                    projectId={project.id}
                    termId={termId}
                    projectSlug={project.slug}
                    allowCorrections={allowCorrections}
                    removalLocked={publicLocked}
                    linkedRecords={draft.linkedDocs}
                    canonicalRecordIds={canonicalRecordIds}
                  />
                  <fieldset
                    className="project-editor-fieldset project-editor-public-fields"
                    disabled={publicLocked && !correcting}
                  >
                    <PublicSections draft={draft} errors={errors} onChange={changeDraft} />
                  </fieldset>
                </div>
              </Surface>
            </fieldset>

            <div
              id="project-editor-save-bar"
              className="project-editor-savebar"
              data-dirty={dirty ? "true" : undefined}
              data-tour="project-editor-savebar"
              // Version and save-time errors focus the inline error below, so
              // the bar itself takes programmatic focus; both stay out of the
              // tab order.
              tabIndex={-1}
            >
              <p className="project-editor-savebar__status" role="status">
                {dirty
                  ? "Unsaved changes"
                  : footerConflictMessage
                    ? "Reload required"
                    : stampRefreshing
                      ? "Checking visibility…"
                      : "All saved"}
              </p>
              {footerConflictMessage ? (
                <div className="project-editor-savebar__error" role="alert">
                  <p id="project-editor-savebar-version-error" tabIndex={-1}>
                    {footerConflictMessage}
                  </p>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => window.location.reload()}
                  >
                    Reload
                  </Button>
                </div>
              ) : null}
              <div className="project-editor-savebar__buttons">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={!dirty || isPending}
                  onClick={() => {
                    if (dirty) setOpenDialog("discard");
                  }}
                >
                  Discard
                </Button>
                {pausedCorrection && allowCorrections ? (
                  <Button
                    type="button"
                    variant="primary"
                    disabled={isPending || !versionKnown || stampRefreshing || stampBlocked}
                    onClick={() => setCorrecting(true)}
                  >
                    Resume correction
                  </Button>
                ) : (
                  <Button
                    type="submit"
                    variant="primary"
                    disabled={saveDisabled}
                    aria-describedby={renameWithVisibility ? "project-rename-notice" : undefined}
                  >
                    {isPending ? "Saving…" : correcting ? "Review correction" : "Save changes"}
                  </Button>
                )}
              </div>
              {renameWithVisibility && (
                <div className="project-editor-savebar__error" role="status">
                  <p id="project-rename-notice">
                    A new web address moves this editor. Save the address and visibility separately.
                  </p>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() =>
                      changeDraft({ slug: saveState.baseline.slug, slugChanged: false })
                    }
                  >
                    Restore saved address
                  </Button>
                </div>
              )}
            </div>
          </form>
          {publishVersion !== null && (
            <Dialog
              open
              title="Publish this project?"
              initialFocus="cancel"
              size="sm"
              onOpenChange={(open) => {
                if (!open && !publishingRef.current) setPublishVersion(null);
              }}
              footer={
                <>
                  <Button
                    type="button"
                    variant="secondary"
                    data-dialog-cancel=""
                    disabled={publishing}
                    onClick={() => setPublishVersion(null)}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    variant="primary"
                    disabled={publishDisabled || published || publishVersion !== effectiveVersion}
                    loading={publishing}
                    onClick={publishProject}
                  >
                    Publish project
                  </Button>
                </>
              }
            >
              <p>
                Publishing “{saveState.baseline.name}” makes its card available to students when the
                term is public.
                {saveState.baseline.detailsPublic
                  ? " The separate page is enabled."
                  : " The separate page stays hidden."}{" "}
                Review the saved details and linked records before publishing.
              </p>
              {(published || stampBlocked || publishVersion !== effectiveVersion) && (
                <p role="alert">The project changed. Cancel and review the latest version.</p>
              )}
            </Dialog>
          )}
          <Dialog
            open={reviewOpen}
            onOpenChange={(open) => {
              if (!isPending) setReviewOpen(open);
            }}
            title="Review project correction"
            size="md"
            footer={
              <>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={isPending}
                  onClick={() => setReviewOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  form="project-correction-review"
                  variant="primary"
                  disabled={!versionKnown || stampRefreshing || stampBlocked}
                  loading={isPending}
                  data-testid="kit-correction-save"
                >
                  Save correction
                </Button>
              </>
            }
          >
            {/* The kit dialog already renders the failure itself; echo it
                  here only when the Reload recovery applies, never twice. */}
            {reloadRequired ? (
              <p role="alert">
                {displayNotice}{" "}
                <Button type="button" variant="secondary" onClick={() => window.location.reload()}>
                  Reload
                </Button>
              </p>
            ) : null}
            <ReviewCorrection
              formId="project-correction-review"
              changes={Object.entries(buildProjectCorrectionPatch(saveState.baseline, draft)).map(
                ([key, value]) => ({
                  label: fieldLabel(SERVER_FIELD_IDS[key] ?? key),
                  from: correctionValue(projectCorrectionFields(saveState.baseline)[key]),
                  to: correctionValue(value),
                }),
              )}
              onSave={saveCorrection}
              pending={isPending}
            />
          </Dialog>
          <Dialog
            open={openDialog === "discard"}
            onOpenChange={(open) => setOpenDialog(open ? "discard" : "none")}
            title="Discard your changes?"
            size="sm"
            initialFocus="cancel"
            footer={
              <>
                <Button
                  type="button"
                  variant="secondary"
                  data-dialog-cancel=""
                  onClick={() => setOpenDialog("none")}
                >
                  Keep editing
                </Button>
                <Button type="button" variant="danger" onClick={discardChanges}>
                  Discard
                </Button>
              </>
            }
          >
            <p className="project-editor-discard-copy">
              Every unsaved edit on this page will be thrown away, and this cannot be undone.
            </p>
          </Dialog>
        </div>
      </div>
    </div>
  );
}
