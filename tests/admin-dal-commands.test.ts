import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CreateMeetingInput, CreateProjectInput } from "@/server/admin/validation";
import { CURRENT_TERM_ID } from "@/domain/public-board-fixture";

const actionMocks = vi.hoisted(() => ({
  guardMutation: vi.fn(async () => ({
    ok: true as const,
    mode: "sandbox" as const,
    data: { actor: "admin@example.test", requestId: "request-action" },
  })),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  updateTag: vi.fn(),
}));
vi.mock("@/server/admin/guard", () => ({ guardMutation: actionMocks.guardMutation }));

const ctx = { actor: "admin@example.test", requestId: "request-test" };
// M3 fix round 2: live direct edits carry the version they loaded (mandatory
// CAS at the Supabase store boundary; server actions supply the loaded stamp).
const versionedCtx = { ...ctx, expectedUpdatedAt: "2026-10-01T00:00:00.000Z" };
// Lane DAL2 items R3/E1: record and expense writes carry the rendered version too.
const transportCtx = { ...ctx, expectedUpdatedAt: "2026-09-30T00:00:00.000Z" };

function today(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const read = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${read("year")}-${read("month")}-${read("day")}`;
}

function dateAfter(days: number): string {
  const date = new Date(`${today()}T12:00:00+08:00`);
  date.setDate(date.getDate() + days);
  return date.toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });
}

function expenseInput(overrides: Record<string, unknown> = {}) {
  return {
    receipt: "OR-2026-900",
    description: "New laboratory materials",
    category: "Learning facilities",
    transactedOn: today(),
    amountCents: 1_245_050,
    ...overrides,
  };
}

function expenseForm(amount: string, receipt = "OR-2026-901"): FormData {
  const form = new FormData();
  form.set("expectedTermId", CURRENT_TERM_ID);
  form.set("receipt", receipt);
  form.set("description", "New laboratory materials");
  form.set("category", "Learning facilities");
  form.set("transactedOn", today());
  form.set("amount", amount);
  return form;
}

function meetingInput(): CreateMeetingInput {
  return {
    title: "Council planning meeting",
    date: dateAfter(3),
    timeLabel: "4:00 PM – 6:00 PM",
    location: "FTE Conference Room",
    meetingType: "Regular",
  };
}

function resetSandbox(): void {
  Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
}

async function getStore() {
  const { getAdminStore } = await import("@/server/admin/get-store");
  return getAdminStore();
}

describe("DAL-2 admin commands", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.stubEnv("SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_ANON_KEY", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    resetSandbox();
    actionMocks.guardMutation.mockReset();
    actionMocks.guardMutation.mockResolvedValue({
      ok: true,
      mode: "sandbox",
      data: { actor: "admin@example.test", requestId: "request-action" },
    });
  });

  it("generates sequential project ids and a unique slug", async () => {
    const store = await getStore();
    const input: CreateProjectInput = {
      name: "Library Nook Refresh",
      status: "Ongoing",
      summary: "",
      published: false,
    };

    const first = await store.createProject(input, ctx);
    const second = await store.createProject(input, ctx);

    expect(first).toMatchObject({
      ok: true,
      data: { id: `PROJ-${today().slice(0, 4)}-009`, slug: "library-nook-refresh" },
    });
    expect(second).toMatchObject({
      ok: true,
      data: { id: `PROJ-${today().slice(0, 4)}-010`, slug: "library-nook-refresh-2" },
    });
    const { parseCreateProject } = await import("@/server/admin/validation");
    expect(parseCreateProject({ ...input, slug: "   " })).toMatchObject({
      ok: true,
      value: { slug: "library-nook-refresh" },
    });
  });

  it("rejects update-only project details during creation instead of dropping them", async () => {
    const store = await getStore();
    const createSpy = vi.spyOn(store, "createProject");
    const { createProjectAction } = await import("@/server/admin/actions/projects");
    const { parseCreateProject } = await import("@/server/admin/validation");
    const form = new FormData();
    form.set("name", "Project with details");
    form.set("expectedTermId", CURRENT_TERM_ID);
    form.set("creationKey", crypto.randomUUID());
    form.set("status", "Ongoing");
    form.set("summary", "");
    form.set("published", "false");
    form.set("description", "This belongs in an update.");

    const result = await createProjectAction(null, form);

    expect(result).toMatchObject({ ok: false, error: { code: "invalid_input" } });
    expect(createSpy).not.toHaveBeenCalled();
    expect(
      parseCreateProject({
        name: "Project with details",
        status: "Ongoing",
        summary: "",
        published: false,
        description: "This belongs in an update.",
      }),
    ).toMatchObject({ ok: false, fieldErrors: { description: expect.any(String) } });
  });

  it("rejects repeated SDGs and separately rejects an out-of-range SDG", async () => {
    const store = await getStore();

    const duplicate = await store.updateProject("PROJ-2026-001", { sdgs: [4, 4] }, ctx);
    const outOfRange = await store.updateProject("PROJ-2026-001", { sdgs: [18] }, ctx);

    expect(duplicate).toMatchObject({
      ok: false,
      error: { code: "invalid_input", fieldErrors: { sdgs: expect.any(String) } },
    });
    expect(outOfRange).toMatchObject({
      ok: false,
      error: { code: "invalid_input", fieldErrors: { sdgs: expect.any(String) } },
    });
    expect(await store.listAudit(1)).toEqual([]);
  });

  it("clears all project SDGs when the update form is empty", async () => {
    const { updateProjectAction } = await import("@/server/admin/actions/projects");
    const store = await getStore();
    const project = (await store.getAdminProject("project-basa"))!;
    const hidden = await store.updateProjectVisibility(
      project.id,
      { detailsPublic: false },
      { ...ctx, expectedUpdatedAt: project.updatedAt, reason: "Hide details while revising SDGs." },
    );
    if (!hidden.ok) throw new Error(hidden.error.message);
    const form = new FormData();
    form.set("id", project.id);
    form.set("sdgs", "");
    form.set("version", hidden.data.updatedAt!);
    const result = await updateProjectAction(null, form);

    expect(result).toMatchObject({ ok: true, data: { details: { sdgs: [] } } });
  });

  it("preserves an untouched raw project timeline until an explicit current clear", async () => {
    const store = await getStore();
    const { updateProjectAction } = await import("@/server/admin/actions/projects");
    const { buildProjectFormData, initialDraft } =
      await import("@/components/admin/projects/project-editor-helpers");

    const summary = "Fictional project notes.";
    const created = await store.createProject(
      { name: "Fictional timeline check", status: "Proposed", summary, published: false },
      ctx,
    );
    if (!created.ok || !created.data.updatedAt) throw new Error("Expected a stamped project");
    const { id, slug, name } = created.data;
    const write = (timeline: string, expectedUpdatedAt: string) =>
      store.updateProject(id, { timeline }, { ...ctx, expectedUpdatedAt });
    const legacy = "2027-02-29−1 Mar 2027";
    const seeded = await write(legacy, created.data.updatedAt);
    if (!seeded.ok || !seeded.data.updatedAt) throw new Error("Expected a stamped seed");
    expect(await store.getAdminProject(slug)).toMatchObject({
      published: false,
      details: { timeline: legacy },
    });

    const draftFor = (timeline: string, text: string) =>
      initialDraft(
        {
          name,
          slug,
          status: "Proposed",
          summary: text,
          detailsPublic: false,
          cardMetaPublic: false,
          description: "",
          objectives: [],
          owner: "",
          budgetPlannedCents: null,
          budgetSpentCents: null,
          linkedReceipts: [],
          timeline,
          sdgsText: "",
          milestones: [],
          currentStatus: "",
          publicSections: null,
          photos: [],
          documents: [],
        },
        [],
      );

    const baseline = draftFor(legacy, summary);
    expect([baseline.startDate, baseline.endDate]).toEqual(["", "2027-03-01"]);
    const revisedSummary = "Edited fictional project notes.";
    const ordinary = buildProjectFormData(
      id,
      { ...baseline, summary: revisedSummary },
      seeded.data.updatedAt,
      baseline,
    );
    expect(ordinary.has("linkedReceipts")).toBe(false);
    const saved = await updateProjectAction(null, ordinary);
    expect(saved).toMatchObject({ ok: true });
    if (!saved.ok || !saved.data.updatedAt) throw new Error("Expected a stamped summary save");
    expect(saved.data.updatedAt).not.toBe(seeded.data.updatedAt);
    expect(await store.getAdminProject(slug)).toMatchObject({
      published: false,
      summary: revisedSummary,
      details: { timeline: legacy },
    });

    const newer = "2 Mar 2027 – 8 Mar 2027";
    const concurrent = await write(newer, saved.data.updatedAt);
    if (!concurrent.ok || !concurrent.data.updatedAt) throw new Error("Expected a newer stamp");
    expect(concurrent.data.updatedAt).not.toBe(saved.data.updatedAt);
    const stale = buildProjectFormData(
      id,
      { ...baseline, startDate: "", endDate: "", unparsedTimeline: "", summary: "Stale draft." },
      saved.data.updatedAt,
      baseline,
    );
    expect(stale.get("timeline")).toBe("");
    expect(await updateProjectAction(null, stale)).toMatchObject({
      ok: false,
      error: { code: "conflict" },
    });
    expect(await store.getAdminProject(slug)).toMatchObject({
      updatedAt: concurrent.data.updatedAt,
      summary: revisedSummary,
      details: { timeline: newer },
    });

    const current = draftFor(newer, revisedSummary);
    expect([current.startDate, current.endDate]).toEqual(["2027-03-02", "2027-03-08"]);
    const clear = buildProjectFormData(
      id,
      { ...current, startDate: "", endDate: "" },
      concurrent.data.updatedAt,
      current,
    );
    expect(clear.get("timeline")).toBe("");
    const cleared = await updateProjectAction(null, clear);
    expect(cleared).toMatchObject({ ok: true });
    expect(await store.getAdminProject(slug)).toMatchObject({ details: { timeline: "" } });
  });

  it("preserves an untouched reversed project timeline through editor validation and action while keeping strict paths enforced", async () => {
    const store = await getStore();
    const legacy = "2027-03-02−2027-03-01";
    const summary = "Initial reversed-timeline notes.";
    const created = await store.createProject(
      { name: "Reversed timeline regression", status: "Proposed", summary, published: false },
      ctx,
    );
    if (!created.ok || !created.data.updatedAt) throw new Error("Expected a stamped project");
    const { id, slug, name } = created.data;
    const seedTimeline = (timeline: string, expectedUpdatedAt: string) =>
      store.updateProject(id, { timeline }, { ...ctx, expectedUpdatedAt });
    const seeded = await seedTimeline(legacy, created.data.updatedAt);
    if (!seeded.ok || !seeded.data.updatedAt) throw new Error("Expected a stamped seed");
    expect(await store.getAdminProject(slug)).toMatchObject({
      published: false,
      summary,
      details: { timeline: legacy },
    });

    type Tree = ReactElement<{ children?: unknown; [key: string]: unknown }>;
    const findNode = (node: unknown, predicate: (element: Tree) => boolean): Tree | undefined => {
      if (Array.isArray(node)) {
        for (const child of node) {
          const hit = findNode(child, predicate);
          if (hit) return hit;
        }
        return undefined;
      }
      if (!node || typeof node !== "object" || !("props" in node)) return undefined;
      const element = node as Tree;
      if (predicate(element)) return element;
      return findNode(element.props.children, predicate);
    };
    const collectFormData = (form: Tree): FormData => {
      const fields = new FormData();
      const visit = (node: unknown) => {
        if (Array.isArray(node)) {
          node.forEach(visit);
          return;
        }
        if (!node || typeof node !== "object" || !("props" in node)) return;
        const element = node as Tree;
        if (element.type === "input" && typeof element.props.name === "string") {
          fields.set(element.props.name, String(element.props.value));
        }
        visit(element.props.children);
      };
      visit(form);
      return fields;
    };

    const runtime = {
      slots: [] as unknown[],
      index: 0,
      guard: vi.fn(),
      notify: vi.fn(),
      refresh: vi.fn(),
      replace: vi.fn(),
    };
    const resetEditorMount = () => {
      runtime.slots = [];
      runtime.index = 0;
    };

    try {
      vi.doMock("react", async (original) => ({
        ...(await original<typeof import("react")>()),
        startTransition: (callback: () => void) => callback(),
        useState: (initial: unknown) => {
          const index = runtime.index++;
          if (!(index in runtime.slots)) {
            runtime.slots[index] = typeof initial === "function" ? initial() : initial;
          }
          return [
            runtime.slots[index],
            (next: unknown) => {
              runtime.slots[index] = typeof next === "function" ? next(runtime.slots[index]) : next;
            },
          ];
        },
        useRef: (initial: unknown) => (runtime.slots[runtime.index++] ??= { current: initial }),
        useMemo: (callback: () => unknown) => callback(),
        useCallback: (callback: unknown) => callback,
        useActionState: (
          action: (previous: unknown, form: FormData) => Promise<unknown>,
          initial: unknown,
        ) => {
          const index = runtime.index++;
          if (!(index in runtime.slots)) runtime.slots[index] = initial;
          return [
            runtime.slots[index],
            async (form: FormData) => {
              runtime.slots[index] = await action(runtime.slots[index], form);
            },
            false,
          ];
        },
      }));
      vi.doMock("next/navigation", () => ({
        useRouter: () => ({ refresh: runtime.refresh, replace: runtime.replace }),
      }));
      vi.doMock("@/components/admin/ui/admin-identity", () => ({
        useAdminIdentity: () => ({ isSuperAdmin: false }),
      }));
      vi.doMock("@/components/admin/ui", () => ({
        Button: "button",
        CorrectionBanner: "banner",
        Dialog: "dialog",
        ErrorSummary: "errors",
        HistoryButton: "history-button",
        ReviewCorrection: "review",
        Surface: "surface",
        TextareaField: "textarea",
        usePageTitle: vi.fn(),
        useToast: () => runtime.notify,
        useUnsavedChangesGuard: runtime.guard,
      }));

      const { ProjectEditorClient } =
        await import("@/components/admin/projects/project-editor-client");
      const { BasicsSection } = await import("@/components/admin/projects/editor/basics-section");
      const { TimelineSection } =
        await import("@/components/admin/projects/editor/timeline-section");
      const { VisibilitySection } =
        await import("@/components/admin/projects/editor/visibility-sections");
      const { updateProjectAction } = await import("@/server/admin/actions/projects");
      type Draft = import("@/components/admin/projects/project-editor-helpers").EditorDraft;

      vi.stubGlobal("window", {
        requestAnimationFrame: vi.fn(),
        location: { reload: vi.fn() },
      });
      vi.stubGlobal("document", {
        getElementById: () => null,
        activeElement: null,
        querySelector: () => null,
      });

      const renderEditor = (opts: {
        published: boolean;
        detailsPublic?: boolean;
        version?: string;
        timeline: string;
        summary: string;
        allowCorrections?: boolean;
      }): Tree => {
        runtime.index = 0;
        return ProjectEditorClient({
          project: {
            id,
            name,
            slug,
            status: "Proposed",
            published: opts.published,
            version: opts.version,
          },
          source: {
            name,
            slug,
            status: "Proposed",
            summary: opts.summary,
            detailsPublic: opts.detailsPublic ?? false,
            cardMetaPublic: false,
            description: "",
            objectives: [],
            owner: "",
            budgetPlannedCents: null,
            budgetSpentCents: null,
            linkedReceipts: [],
            timeline: opts.timeline,
            sdgsText: "",
            milestones: [],
            currentStatus: "",
            publicSections: null,
            photos: [],
            documents: [],
          },
          committees: [],
          expenses: [],
          records: [],
          coverSrc: "",
          allowCorrections: opts.allowCorrections ?? false,
        }) as Tree;
      };

      const changeSection = (tree: Tree, section: unknown, patch: Partial<Draft>) => {
        const element = findNode(tree, (node) => node.type === section);
        if (!element) throw new Error("Expected editor section");
        (element.props.onChange as (next: Partial<Draft>) => void)(patch);
      };

      const submitForm = async (tree: Tree) => {
        const form = findNode(tree, (node) => node.type === "form");
        if (!form) throw new Error("Expected project editor form");
        const preventDefault = vi.fn();
        (form.props.onSubmit as (event: { preventDefault: () => void }) => void)({
          preventDefault,
        });
        const fields = collectFormData(form);
        if (preventDefault.mock.calls.length === 0) {
          await (form.props.action as (submission: FormData) => Promise<void>)(fields);
        }
        return { prevented: preventDefault.mock.calls.length > 0, fields };
      };

      const readTimelineErrors = (tree: Tree): Record<string, string> => {
        const timeline = findNode(tree, (node) => node.type === TimelineSection);
        if (!timeline) throw new Error("Expected timeline section");
        return timeline.props.errors as Record<string, string>;
      };

      const orderError = "End date must be on or after the start date";

      // 1. Ordinary unpublished summary-only save: validation passes, timeline key is omitted,
      // actual updateProjectAction succeeds, and fresh store read retains exact reversed timeline.
      resetEditorMount();
      const ordinaryProps = {
        published: false,
        version: seeded.data.updatedAt,
        timeline: legacy,
        summary,
      };
      const initialTree = renderEditor(ordinaryProps);
      const initialTimelineDraft = findNode(initialTree, (node) => node.type === TimelineSection)
        ?.props.draft as Draft;
      expect([initialTimelineDraft.startDate, initialTimelineDraft.endDate]).toEqual([
        "2027-03-02",
        "2027-03-01",
      ]);

      const revisedSummary = "Revised reversed-timeline notes.";
      changeSection(initialTree, BasicsSection, { summary: revisedSummary });
      const dirtyTree = renderEditor(ordinaryProps);
      const ordinarySubmission = await submitForm(dirtyTree);
      expect(ordinarySubmission.prevented).toBe(false);
      expect(ordinarySubmission.fields.has("timeline")).toBe(false);
      expect(ordinarySubmission.fields.has("linkedReceipts")).toBe(false);
      expect(ordinarySubmission.fields.get("summary")).toBe(revisedSummary);
      expect(ordinarySubmission.fields.get("version")).toBe(seeded.data.updatedAt);

      const afterSummarySave = await store.getAdminProject(slug);
      expect(afterSummarySave).toMatchObject({
        published: false,
        summary: revisedSummary,
        details: { timeline: legacy },
      });
      if (!afterSummarySave?.updatedAt) throw new Error("Expected stamped project after save");
      expect(afterSummarySave.updatedAt).not.toBe(seeded.data.updatedAt);

      const postSaveTree = renderEditor(ordinaryProps);
      expect(runtime.guard).toHaveBeenLastCalledWith(false);
      const postSaveDraft = findNode(postSaveTree, (node) => node.type === TimelineSection)?.props
        .draft as Draft;
      expect([postSaveDraft.startDate, postSaveDraft.endDate]).toEqual([
        "2027-03-02",
        "2027-03-01",
      ]);

      // 2. Rejected stale save after a concurrent store write.
      const concurrentSummary = "Concurrent officer summary.";
      const concurrent = await store.updateProject(
        id,
        { summary: concurrentSummary },
        { ...ctx, expectedUpdatedAt: afterSummarySave.updatedAt },
      );
      if (!concurrent.ok || !concurrent.data.updatedAt) {
        throw new Error("Expected a concurrent stamp");
      }
      expect(concurrent.data.updatedAt).not.toBe(afterSummarySave.updatedAt);

      changeSection(postSaveTree, BasicsSection, { summary: "Stale editor summary." });
      const staleTree = renderEditor(ordinaryProps);
      const staleSubmission = await submitForm(staleTree);
      expect(staleSubmission.prevented).toBe(false);
      expect(staleSubmission.fields.has("timeline")).toBe(false);
      expect(staleSubmission.fields.get("version")).toBe(afterSummarySave.updatedAt);
      expect(runtime.notify).toHaveBeenLastCalledWith(
        expect.stringMatching(/changed|reload|conflict/i),
        { tone: "danger" },
      );
      const staleProjectFields = new FormData();
      for (const [key, value] of staleSubmission.fields.entries()) {
        if (!key.startsWith("_")) staleProjectFields.set(key, value);
      }
      expect(await updateProjectAction(null, staleProjectFields)).toMatchObject({
        ok: false,
        error: { code: "conflict" },
      });
      expect(await store.getAdminProject(slug)).toMatchObject({
        updatedAt: concurrent.data.updatedAt,
        summary: concurrentSummary,
        details: { timeline: legacy },
      });

      // 3. Intentional altered reversals and invalid calendar dates are rejected before action.
      resetEditorMount();
      const currentProps = {
        published: false,
        version: concurrent.data.updatedAt,
        timeline: legacy,
        summary: concurrentSummary,
      };
      changeSection(renderEditor(currentProps), TimelineSection, { startDate: "2027-03-04" });
      const alteredStartTree = renderEditor(currentProps);
      const alteredStart = await submitForm(alteredStartTree);
      expect(alteredStart.prevented).toBe(true);
      expect(alteredStart.fields.has("timeline")).toBe(true);
      expect(readTimelineErrors(renderEditor(currentProps))["edit-end"]).toBe(orderError);

      changeSection(renderEditor(currentProps), TimelineSection, { startDate: " 2027-03-04" });
      const paddedStart = await submitForm(renderEditor(currentProps));
      expect(paddedStart.prevented).toBe(true);
      expect(readTimelineErrors(renderEditor(currentProps))["edit-end"]).toBe(orderError);

      changeSection(renderEditor(currentProps), TimelineSection, {
        startDate: "2027-03-02",
        endDate: "2027-02-28",
      });
      const alteredEnd = await submitForm(renderEditor(currentProps));
      expect(alteredEnd.prevented).toBe(true);
      expect(readTimelineErrors(renderEditor(currentProps))["edit-end"]).toBe(orderError);

      changeSection(renderEditor(currentProps), TimelineSection, {
        startDate: "2027-03-02",
        endDate: "2027-02-29",
      });
      const invalidEnd = await submitForm(renderEditor(currentProps));
      expect(invalidEnd.prevented).toBe(true);
      expect(readTimelineErrors(renderEditor(currentProps))["edit-end"]).toBe("Use a valid date.");

      changeSection(renderEditor(currentProps), TimelineSection, {
        startDate: "2027-02-29",
        endDate: "2027-03-01",
      });
      const invalidStart = await submitForm(renderEditor(currentProps));
      expect(invalidStart.prevented).toBe(true);
      expect(readTimelineErrors(renderEditor(currentProps))["edit-start"]).toBe(
        "Use a valid date.",
      );
      expect(await store.getAdminProject(slug)).toMatchObject({
        updatedAt: concurrent.data.updatedAt,
        details: { timeline: legacy },
      });

      // 4. Corrected dates save and persist cleanly.
      changeSection(renderEditor(currentProps), TimelineSection, {
        startDate: "2027-03-04",
        endDate: "2027-03-05",
      });
      const corrected = await submitForm(renderEditor(currentProps));
      expect(corrected.prevented).toBe(false);
      expect(corrected.fields.get("timeline")).toBe("4 Mar 2027 – 5 Mar 2027");
      const afterCorrected = await store.getAdminProject(slug);
      expect(afterCorrected).toMatchObject({
        details: { timeline: "4 Mar 2027 – 5 Mar 2027" },
      });
      if (!afterCorrected?.updatedAt) throw new Error("Expected corrected stamp");

      // 5. Explicit clear from corrected dates AND direct clear straight from reversed legacy.
      changeSection(renderEditor(currentProps), TimelineSection, { startDate: "", endDate: "" });
      const cleared = await submitForm(renderEditor(currentProps));
      expect(cleared.prevented).toBe(false);
      expect(cleared.fields.get("timeline")).toBe("");
      const afterClear = await store.getAdminProject(slug);
      expect(afterClear).toMatchObject({ details: { timeline: "" } });
      if (!afterClear?.updatedAt) throw new Error("Expected cleared stamp");

      const reseeded = await seedTimeline(legacy, afterClear.updatedAt);
      if (!reseeded.ok || !reseeded.data.updatedAt) throw new Error("Expected reseeded stamp");
      resetEditorMount();
      const reseededProps = {
        published: false,
        version: reseeded.data.updatedAt,
        timeline: legacy,
        summary: concurrentSummary,
      };
      changeSection(renderEditor(reseededProps), TimelineSection, { startDate: "", endDate: "" });
      const directClear = await submitForm(renderEditor(reseededProps));
      expect(directClear.prevented).toBe(false);
      expect(directClear.fields.get("timeline")).toBe("");
      const afterDirectClear = await store.getAdminProject(slug);
      expect(afterDirectClear).toMatchObject({ details: { timeline: "" } });
      if (!afterDirectClear?.updatedAt) throw new Error("Expected direct-clear stamp");

      // 6. Keep strict content validation. Hiding alone never writes the timeline.
      const strictSeed = await seedTimeline(legacy, afterDirectClear.updatedAt);
      if (!strictSeed.ok || !strictSeed.data.updatedAt) throw new Error("Expected strict stamp");

      for (const unknownVersion of ["", "   "]) {
        resetEditorMount();
        const unknownProps = {
          published: false,
          version: unknownVersion,
          timeline: legacy,
          summary: concurrentSummary,
        };
        changeSection(renderEditor(unknownProps), BasicsSection, {
          summary: "Summary without version.",
        });
        const unknownTree = renderEditor(unknownProps);
        const submitButton = findNode(
          unknownTree,
          (node) => node.type === "button" && node.props.type === "submit",
        );
        expect(submitButton?.props.disabled).toBe(true);
        const blocked = await submitForm(unknownTree);
        expect(blocked.prevented).toBe(true);
        expect(readTimelineErrors(renderEditor(unknownProps))["edit-end"]).toBe(orderError);
      }

      resetEditorMount();
      const publishedUnlockedProps = {
        published: true,
        detailsPublic: false,
        version: strictSeed.data.updatedAt,
        timeline: legacy,
        summary: concurrentSummary,
      };
      changeSection(renderEditor(publishedUnlockedProps), BasicsSection, {
        summary: "Published summary edit.",
      });
      const publishedUnlocked = await submitForm(renderEditor(publishedUnlockedProps));
      expect(publishedUnlocked.prevented).toBe(true);
      expect(readTimelineErrors(renderEditor(publishedUnlockedProps))["edit-end"]).toBe(orderError);

      resetEditorMount();
      const lockedProps = {
        published: true,
        detailsPublic: true,
        version: strictSeed.data.updatedAt,
        timeline: legacy,
        summary: concurrentSummary,
        allowCorrections: true,
      };
      changeSection(renderEditor(lockedProps), VisibilitySection, { detailsPublic: false });
      const withReasonTree = renderEditor(lockedProps);
      const reasonField = findNode(
        withReasonTree,
        (node) => node.props.id === "edit-visibility-reason",
      );
      if (!reasonField) throw new Error("Expected visibility reason field");
      (reasonField.props.onChange as (event: { currentTarget: { value: string } }) => void)({
        currentTarget: { value: "Temporarily hiding public details pending review." },
      });
      const patch = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(Response.json({ error: "Conflict" }, { status: 409 }));
      try {
        const lockedVisibility = await submitForm(renderEditor(lockedProps));
        expect(lockedVisibility.prevented).toBe(false);
        expect(patch).toHaveBeenCalledTimes(1);
        const [url, init] = patch.mock.calls[0]!;
        expect(url).toBe("/api/admin/projects");
        expect(init?.method).toBe("PATCH");
        expect(JSON.parse(String(init?.body))).toEqual({
          id: expect.any(String),
          expectedUpdatedAt: strictSeed.data.updatedAt,
          detailsPublic: false,
          reason: "Temporarily hiding public details pending review.",
        });
      } finally {
        patch.mockRestore();
      }

      resetEditorMount();
      const lockedCorrectionTree = renderEditor(lockedProps);
      const correctButton = findNode(
        lockedCorrectionTree,
        (node) => node.props.children === "Correct…",
      );
      if (!correctButton) throw new Error("Expected Correct button");
      (correctButton.props.onClick as () => void)();
      changeSection(renderEditor(lockedProps), BasicsSection, {
        summary: "Locked correction summary.",
      });
      const lockedCorrection = await submitForm(renderEditor(lockedProps));
      expect(lockedCorrection.prevented).toBe(true);
      expect(readTimelineErrors(renderEditor(lockedProps))["edit-end"]).toBe(orderError);

      expect(await store.getAdminProject(slug)).toMatchObject({
        updatedAt: strictSeed.data.updatedAt,
        details: { timeline: legacy },
      });
    } finally {
      vi.doUnmock("react");
      vi.doUnmock("next/navigation");
      vi.doUnmock("@/components/admin/ui");
      vi.doUnmock("@/components/admin/ui/admin-identity");
      vi.resetModules();
    }
  });

  it("does not allow editing a Published expense", async () => {
    const store = await getStore();
    // Lane DAL2 item E1: publishing carries the rendered version.
    const listed = await store.listExpenses();
    const stamp = listed.find((entry) => entry.receipt === "OR-2026-041")?.updatedAt;
    if (!stamp) throw new Error("Expected an expense version.");
    await store.publishExpense("OR-2026-041", { ...ctx, expectedUpdatedAt: stamp });

    const result = await store.updateExpense("OR-2026-041", { amountCents: 2_000_000 }, ctx);

    expect(result).toMatchObject({
      ok: false,
      error: {
        code: "conflict",
        message: "Published expenses can't be edited; void and re-enter instead.",
      },
    });
  });

  it("removes a voided expense from the funds summary", async () => {
    const store = await getStore();
    const before = await store.getFundsSummary();
    const expense = (await store.listExpenses()).find((entry) => entry.receipt === "OR-2026-041");
    if (!expense) throw new Error("Expected the first fixture expense.");

    const result = await store.voidExpense(expense.receipt, "Duplicate entry", {
      ...ctx,
      // Lane DAL2 item E1: voiding carries the rendered version.
      expectedUpdatedAt: expense.updatedAt,
    });
    const after = await store.getFundsSummary();
    const voided = (await store.listExpenses()).find((entry) => entry.receipt === expense.receipt);

    expect(result.ok).toBe(true);
    expect(after.spentCents).toBe(before.spentCents - expense.amountCents);
    expect(voided).toMatchObject({ status: "Voided", voidReason: "Duplicate entry" });
  });

  it("requires a 10 to 200 character expense void reason", async () => {
    const store = await getStore();

    const result = await store.voidExpense("OR-2026-041", "No", ctx);

    expect(result).toMatchObject({
      ok: false,
      error: { code: "invalid_input", fieldErrors: { reason: "Write at least 10 characters." } },
    });
  });

  it("does not return a plausible live funds balance when expenses cannot be read", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const table = new URL(String(input)).pathname.split("/").at(-1);
      if (table === "academic_terms")
        return new Response(
          JSON.stringify([
            {
              id: "TERM-2026-2027-FIRST",
              starts_on: "2000-01-01",
              ends_on: "2100-12-31",
              is_current: true,
              publication_status: "published",
            },
          ]),
          { status: 200 },
        );
      if (table === "expenses") return new Response("{}", { status: 503 });
      return new Response("[]", { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { SupabaseAdminStore } = await import("@/server/admin/supabase-store");
    const store = new SupabaseAdminStore("https://example.supabase.co", "service-role-test-key");

    await expect(store.getFundsSummary()).rejects.toThrow("Expenses are unavailable.");
  });

  it("does not treat failed live attendance reads as Not recorded", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const table = new URL(String(input)).pathname.split("/").at(-1);
      if (table === "academic_terms")
        return new Response(
          JSON.stringify([
            {
              id: "TERM-2026-2027-FIRST",
              starts_on: "2000-01-01",
              ends_on: "2100-12-31",
              is_current: true,
              publication_status: "published",
            },
          ]),
          { status: 200 },
        );
      if (table === "meetings")
        return new Response(
          JSON.stringify([
            {
              id: "MEET-2026-001",
              title: "Council planning meeting",
              meeting_date: dateAfter(3),
              time_label: "4:00 PM – 6:00 PM",
              location: "FTE Conference Room",
              meeting_type: "Regular",
              agenda: [],
            },
          ]),
          { status: 200 },
        );
      if (table === "officers")
        return new Response(
          JSON.stringify([
            {
              id: "OFF-2026-001",
              name: "Taylor Reyes",
              position: "Chair",
              committee: "Student Support",
              email: "taylor@example.test",
              office_hours: "Tuesday afternoons",
              active: true,
            },
          ]),
          { status: 200 },
        );
      if (table === "meeting_attendance") return new Response("{}", { status: 503 });
      return new Response("[]", { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { SupabaseAdminStore } = await import("@/server/admin/supabase-store");
    const store = new SupabaseAdminStore("https://example.supabase.co", "service-role-test-key");

    await expect(store.listMeetings()).rejects.toThrow("Meeting attendance is unavailable.");
    await expect(store.listOfficers()).rejects.toThrow("Officer attendance is unavailable.");
  });

  it("parses pesos from the expense action and rejects invalid decimal forms", async () => {
    const store = await getStore();
    const { createExpenseAction } = await import("@/server/admin/actions/expenses");

    const valid = await createExpenseAction(null, expenseForm("12,450.50"));
    const tooPrecise = await createExpenseAction(null, expenseForm("12.345", "OR-2026-902"));
    const negative = await createExpenseAction(null, expenseForm("-5", "OR-2026-903"));

    expect(valid).toMatchObject({ ok: true, mode: "sandbox", data: { amountCents: 1_245_050 } });
    expect(tooPrecise).toMatchObject({ ok: false, error: { code: "invalid_input" } });
    expect(negative).toMatchObject({ ok: false, error: { code: "invalid_input" } });
    expect(
      (await store.listExpenses()).some(
        (entry) => entry.receipt === "OR-2026-902" || entry.receipt === "OR-2026-903",
      ),
    ).toBe(false);
  });

  it("trims expense enum and date values before validating", async () => {
    const store = await getStore();

    const result = await store.createExpense(
      expenseInput({
        receipt: "OR-2026-904",
        category: " Learning facilities ",
        transactedOn: ` ${today()} `,
      }),
      ctx,
    );

    expect(result).toMatchObject({
      ok: true,
      data: { category: "Learning facilities", transactedOn: today() },
    });
  });

  it("rejects oversized money text before converting it to cents", async () => {
    const { parseMoneyText } = await import("@/server/admin/validation");

    expect(parseMoneyText("9".repeat(200))).toMatchObject({
      ok: false,
      fieldErrors: { amount: expect.any(String) },
    });
    expect(parseMoneyText(`${"0".repeat(100)}1`)).toMatchObject({
      ok: false,
      fieldErrors: { amount: expect.any(String) },
    });
  });

  it("accepts valid Unicode text up to its code-point limit", async () => {
    const { parseMessageNote } = await import("@/server/admin/validation");

    expect(parseMessageNote("🙂".repeat(1_000))).toMatchObject({
      ok: true,
      value: "🙂".repeat(1_000),
    });
  });

  it("rejects an oversized raw form field before action validation", async () => {
    const { parseFormData } = await import("@/server/admin/validation");
    const form = new FormData();
    form.set("amount", " ".repeat(16_385));

    expect(parseFormData(form, ["amount"])).toMatchObject({
      ok: false,
      fieldErrors: { amount: expect.any(String) },
    });
  });

  it("unpublishes a Published record to Draft with a reason", async () => {
    const store = await getStore();
    const target = (await store.listRecords()).find((entry) => entry.id === "EO-2026-08-01");
    if (!target) throw new Error("Expected the fixture record.");
    expect(target.status).toBe("Published");

    // Lane DAL2 item R2: unpublishing needs a 10-500 character reason.
    const short = await store.setRecordStatus(target.id, "Draft", {
      ...ctx,
      reason: "oops",
      expectedUpdatedAt: target.updatedAt,
    });
    expect(short).toMatchObject({
      ok: false,
      error: { code: "invalid_input", fieldErrors: { reason: "Write at least 10 characters." } },
    });

    const unpublished = await store.setRecordStatus(target.id, "Draft", {
      ...ctx,
      reason: "The minutes need another review pass",
      expectedUpdatedAt: target.updatedAt,
    });
    expect(unpublished.ok).toBe(true);
    expect(unpublished.ok && unpublished.data.status).toBe("Draft");

    const history = await store.listEntityHistory("record", target.id);
    const entry = history.find((item) => item.label === "Status: Published → Draft");
    expect(entry).toMatchObject({ reason: "The minutes need another review pass" });
  });

  it("live updateRecord pins the observed status and maps a status race to conflict", async () => {
    // Fix round 1 item 2.1: the live updateRecord pre-read observes the
    // status, so the PATCH must predicate on it (mirroring setRecordStatus).
    // A concurrent Draft->Published between GET and PATCH yields zero rows,
    // which maps to conflict -- never a silent write or not_found.
    const stamp = "2026-09-30T00:00:00.000Z";
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(String(input));
      const table = url.pathname.split("/").at(-1) ?? "";
      if (table === "academic_terms")
        return new Response(
          JSON.stringify([
            {
              id: "TERM-2026-2027-FIRST",
              starts_on: "2000-01-01",
              ends_on: "2100-12-31",
              is_current: true,
              publication_status: "published",
            },
          ]),
          {
            status: 200,
          },
        );
      if (table === "official_records" && (init?.method ?? "GET") === "GET")
        return new Response(
          JSON.stringify([
            {
              id: "REC-2026-001",
              title: "Council minutes",
              type: "Minutes",
              doc_date: today(),
              status: "Draft",
              file_path: null,
              updated_at: stamp,
            },
          ]),
          { status: 200 },
        );
      if (table === "official_records")
        // Concurrent status change: the version+status predicate matches
        // nothing, so PostgREST returns zero rows.
        return new Response(JSON.stringify([]), { status: 200 });
      return new Response(JSON.stringify([]), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { SupabaseAdminStore } = await import("@/server/admin/supabase-store");
    const store = new SupabaseAdminStore("https://example.supabase.co", "service-role-test-key");

    const result = await store.updateRecord(
      "REC-2026-001",
      { title: "Council minutes, revised" },
      { ...ctx, expectedUpdatedAt: stamp },
    );

    const patchCall = fetchMock.mock.calls.find(
      ([input, init]) => String(input).includes("/official_records") && init?.method === "PATCH",
    );
    expect(patchCall).toBeDefined();
    const patchUrl = String(patchCall?.[0]);
    expect(patchUrl).toContain(`status=eq.${encodeURIComponent("Draft")}`);
    expect(patchUrl).toContain("updated_at=eq.");
    expect(result).toMatchObject({ ok: false, error: { code: "conflict" } });
  });

  it("live updateProject sends the normalized version stamp to the RPC", async () => {
    // Fix round 1 item 2.3: the gate trims the stamp, so the RPC must
    // receive the trimmed value -- never the raw padded string.
    const stamp = "2026-10-01T00:00:00.000Z";
    let rpcStamp: unknown = "unset";
    let reasonHeader: string | null | undefined;
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(String(input));
      const table = url.pathname.split("/").at(-1) ?? "";
      if (table === "academic_terms")
        return new Response(
          JSON.stringify([
            {
              id: "TERM-2026-2027-FIRST",
              starts_on: "2000-01-01",
              ends_on: "2100-12-31",
              is_current: true,
              publication_status: "published",
            },
          ]),
          {
            status: 200,
          },
        );
      if (table === "admin_update_project") {
        const body =
          typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};
        rpcStamp = body.p_expected_updated_at;
        reasonHeader = new Headers(init?.headers).get("x-admin-reason-b64");
        return new Response(
          JSON.stringify([
            {
              id: "PROJ-2026-001",
              slug: "project-basa",
              name: "Project Basa",
              status: "Completed",
              published: true,
              summary: "Fixture project",
              details: {},
              details_public: true,
              card_meta_public: true,
            },
          ]),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify([]), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { SupabaseAdminStore } = await import("@/server/admin/supabase-store");
    const store = new SupabaseAdminStore("https://example.supabase.co", "service-role-test-key");

    const result = await store.updateProject(
      "PROJ-2026-001",
      { name: "Project Basa v2" },
      { ...ctx, expectedUpdatedAt: `  ${stamp}  `, reason: "A reason for a different action." },
    );

    expect(result.ok).toBe(true);
    expect(rpcStamp).toBe(stamp);
    expect(reasonHeader).toBeNull();
  });

  it("derives meeting status from the meeting date and current day", async () => {
    const { meetingStatus } = await import("@/server/admin/reader");
    const now = new Date("2026-09-28T12:00:00+08:00");

    expect(meetingStatus("2026-09-28", now)).toBe("Today");
    expect(meetingStatus("2026-10-05", now)).toBe("Upcoming");
    expect(meetingStatus("2026-09-21", now)).toBe("Held");
  });

  it("reports every unmarked officer as Not recorded for a new meeting", async () => {
    const store = await getStore();
    const created = await store.createMeeting(meetingInput(), ctx);
    if (!created.ok) throw new Error("Expected a new meeting.");

    const meeting = (await store.listMeetings()).find((entry) => entry.id === created.data.id);

    expect(meeting?.attendance.length).toBeGreaterThan(0);
    expect(meeting?.attendance.every((entry) => entry.status === "Not recorded")).toBe(true);
  });

  it("maps legacy Absent attendance to Unexcused in live meeting and officer reads", async () => {
    const meetingRow = {
      id: "MEET-2026-001",
      title: "Council planning meeting",
      meeting_date: dateAfter(3),
      time_label: "4:00 PM – 6:00 PM",
      location: "FTE Conference Room",
      meeting_type: "Regular",
      agenda: [],
    };
    const officerRow = {
      id: "OFF-2026-001",
      name: "Taylor Reyes",
      position: "Chair",
      committee: "Student Support",
      email: "taylor@example.test",
      office_hours: "Tuesday afternoons",
      active: true,
    };
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      const table = url.pathname.split("/").at(-1);
      const rows =
        table === "academic_terms"
          ? [
              {
                id: "TERM-2026-2027-FIRST",
                starts_on: "2000-01-01",
                ends_on: "2100-12-31",
                is_current: true,
                publication_status: "published",
              },
            ]
          : table === "meetings"
            ? [meetingRow]
            : table === "officers"
              ? [officerRow]
              : table === "meeting_attendance"
                ? url.searchParams.has("or")
                  ? []
                  : [{ meeting_id: meetingRow.id, officer_id: officerRow.id, status: "Absent" }]
                : [];
      return new Response(JSON.stringify(rows), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { SupabaseAdminStore } = await import("@/server/admin/supabase-store");
    const store = new SupabaseAdminStore("https://example.supabase.co", "service-role-test-key");

    const [meetings, officers] = await Promise.all([store.listMeetings(), store.listOfficers()]);

    expect(meetings[0]?.attendance[0]?.status).toBe("Unexcused");
    expect(officers[0]).toMatchObject({ unexcused: 1, total: 1, attended: 0 });
  });

  it("surfaces failed live preflight reads as unavailable instead of missing", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/academic_terms"))
        return new Response(
          JSON.stringify([
            {
              id: "TERM-2026-2027-FIRST",
              starts_on: "2000-01-01",
              ends_on: "2100-12-31",
              is_current: true,
              publication_status: "published",
            },
          ]),
          { status: 200 },
        );
      return new Response(JSON.stringify({ message: "Unavailable" }), { status: 503 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { SupabaseAdminStore } = await import("@/server/admin/supabase-store");
    const store = new SupabaseAdminStore("https://example.supabase.co", "service-role-test-key");
    const results = await Promise.all([
      store.updateExpense("OR-2026-900", { amountCents: 1_300_000 }, ctx),
      store.voidExpense("OR-2026-900", "Duplicate entry", ctx),
      store.setRecordStatus("REC-2026-001", "Archived", ctx),
    ]);

    expect(results).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ok: false,
          error: expect.objectContaining({ code: "upstream_error" }),
        }),
      ]),
    );
    expect(results).toHaveLength(3);
    for (const result of results)
      expect(result).toMatchObject({ ok: false, error: { code: "upstream_error" } });
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method !== "GET")).toHaveLength(0);
  });

  it("does not report successful meeting writes with an incomplete attendance roster", async () => {
    const { SupabaseAdminStore } = await import("@/server/admin/supabase-store");
    const operations = [
      (store: InstanceType<typeof SupabaseAdminStore>) => store.createMeeting(meetingInput(), ctx),
      (store: InstanceType<typeof SupabaseAdminStore>) =>
        store.updateMeeting("MEET-2026-001", { location: "Room 2" }, versionedCtx),
      (store: InstanceType<typeof SupabaseAdminStore>) =>
        store.setAttendance("MEET-2026-001", "OFF-2026-001", "Present", ctx),
    ];

    for (const operation of operations) {
      const savedMeeting: Record<string, unknown> = {
        id: "MEET-2026-001",
        title: "Council planning meeting",
        meeting_date: dateAfter(3),
        time_label: "4:00 PM – 6:00 PM",
        location: "FTE Conference Room",
        meeting_type: "Regular",
        agenda: [],
      };
      const officerRow = {
        id: "OFF-2026-001",
        name: "Taylor Reyes",
        position: "Chair",
        committee: "Student Support",
        email: "taylor@example.test",
        office_hours: "Tuesday afternoons",
        active: true,
      };
      const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
        const url = new URL(String(input));
        const table = url.pathname.split("/").at(-1);
        const method = init?.method ?? "GET";
        if (table === "academic_terms")
          return new Response(
            JSON.stringify([
              {
                id: "TERM-2026-2027-FIRST",
                starts_on: "2000-01-01",
                ends_on: "2100-12-31",
                is_current: true,
                publication_status: "published",
              },
            ]),
            { status: 200 },
          );
        if (table === "meeting_attendance" && method === "GET")
          return new Response(JSON.stringify({ message: "Unavailable" }), { status: 503 });
        if (table === "meetings" && method === "GET")
          return new Response(JSON.stringify([savedMeeting]), { status: 200 });
        if (table === "officers" && method === "GET")
          return new Response(JSON.stringify([officerRow]), { status: 200 });
        let body: Record<string, unknown> = {};
        if (typeof init?.body === "string") {
          const parsed: unknown = JSON.parse(init.body);
          if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed))
            body = parsed as Record<string, unknown>;
        }
        if (table === "admin_set_meeting_attendance") {
          return new Response(
            JSON.stringify([
              {
                meeting_id: body.p_meeting_id,
                officer_id: body.p_officer_id,
                status: body.p_status,
              },
            ]),
            { status: 200 },
          );
        }
        savedMeeting.id = body.id ?? savedMeeting.id;
        savedMeeting.title = body.title ?? savedMeeting.title;
        return new Response(JSON.stringify([savedMeeting]), {
          status: method === "POST" ? 201 : 200,
        });
      });
      vi.stubGlobal("fetch", fetchMock);
      const store = new SupabaseAdminStore("https://example.supabase.co", "service-role-test-key");
      const result = await operation(store);

      expect(result).toMatchObject({
        ok: false,
        error: { code: "upstream_error", mutationApplied: true },
      });
      if (!result.ok) expect(result.error.message).toContain("was saved");
    }
  });

  it("marks successful meeting writes applied when their representations cannot be read", async () => {
    const { SupabaseAdminStore } = await import("@/server/admin/supabase-store");
    const meetingRow = {
      id: "MEET-2026-001",
      title: "Council planning meeting",
      meeting_date: dateAfter(3),
      time_label: "4:00 PM – 6:00 PM",
      location: "FTE Conference Room",
      meeting_type: "Regular",
      agenda: [],
    };
    const officerRow = {
      id: "OFF-2026-001",
      name: "Taylor Reyes",
      position: "Chair",
      committee: "Student Support",
      email: "taylor@example.test",
      office_hours: "Tuesday afternoons",
      active: true,
    };
    const operations = [
      (store: InstanceType<typeof SupabaseAdminStore>) => store.createMeeting(meetingInput(), ctx),
      (store: InstanceType<typeof SupabaseAdminStore>) =>
        store.updateMeeting("MEET-2026-001", { location: "Room 2" }, versionedCtx),
      (store: InstanceType<typeof SupabaseAdminStore>) =>
        store.setAttendance("MEET-2026-001", "OFF-2026-001", "Present", ctx),
    ];

    for (const operation of operations) {
      const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
        const url = new URL(String(input));
        const table = url.pathname.split("/").at(-1);
        if (table === "academic_terms")
          return new Response(
            JSON.stringify([
              {
                id: "TERM-2026-2027-FIRST",
                starts_on: "2000-01-01",
                ends_on: "2100-12-31",
                is_current: true,
                publication_status: "published",
              },
            ]),
            { status: 200 },
          );
        if (table === "meetings" && (init?.method ?? "GET") === "GET")
          return new Response(JSON.stringify([meetingRow]), { status: 200 });
        if (table === "officers" && (init?.method ?? "GET") === "GET")
          return new Response(JSON.stringify([officerRow]), { status: 200 });
        return new Response("not-json", { status: 200 });
      });
      vi.stubGlobal("fetch", fetchMock);
      const store = new SupabaseAdminStore("https://example.supabase.co", "service-role-test-key");

      const result = await operation(store);

      expect(result).toMatchObject({
        ok: false,
        error: { code: "upstream_error", mutationApplied: true },
      });
      expect(fetchMock.mock.calls.filter(([, init]) => init?.method !== "GET")).toHaveLength(1);
    }
  });

  it("keeps the recording term and creation key on the guarded meeting write", async () => {
    const store = await getStore();
    const create = vi.spyOn(store, "createMeeting");
    const { createMeetingAction } = await import("@/server/admin/actions/meetings");
    const meeting = { ...meetingInput(), date: today(), timeLabel: "" };
    const form = new FormData();
    for (const [name, value] of Object.entries(meeting)) form.set(name, value);
    form.set("expectedTermId", CURRENT_TERM_ID);
    form.set("creationKey", "invalid");
    await expect(createMeetingAction(null, form)).resolves.toMatchObject({
      ok: false,
      error: { code: "invalid_input" },
    });
    expect(create).not.toHaveBeenCalled();

    const creationKey = crypto.randomUUID();
    form.set("creationKey", creationKey);
    await expect(createMeetingAction(null, form)).resolves.toMatchObject({
      ok: true,
      data: { ...meeting, status: "Today" },
    });
    expect(actionMocks.guardMutation).toHaveBeenCalledWith("admin-meetings");
    expect(create).toHaveBeenCalledExactlyOnceWith(
      meeting,
      expect.objectContaining({ expectedTermId: CURRENT_TERM_ID, creationKey }),
    );
  });

  it("revalidates meeting routes when a saved write cannot refresh the roster", async () => {
    const store = await getStore();
    const { failAfterMutation } = await import("@/server/admin/result");
    const { revalidatePath } = await import("next/cache");
    vi.mocked(revalidatePath).mockClear();
    const savedFailure = failAfterMutation(
      "upstream_error",
      "The meeting was saved, but attendance could not be refreshed.",
    );
    vi.spyOn(store, "createMeeting").mockResolvedValue(savedFailure);
    const { createMeetingAction } = await import("@/server/admin/actions/meetings");
    const form = new FormData();
    form.set("title", "Council planning meeting");
    form.set("date", dateAfter(3));
    form.set("timeLabel", "4:00 PM – 6:00 PM");
    form.set("location", "FTE Conference Room");
    form.set("meetingType", "Regular");

    const result = await createMeetingAction(null, form);

    expect(result).toEqual(savedFailure);
    expect(revalidatePath).toHaveBeenNthCalledWith(1, "/admin/meetings");
    expect(revalidatePath).toHaveBeenNthCalledWith(2, "/admin");
  });

  it("rejects malformed live internal note arrays instead of hiding entries", async () => {
    const fetchMock = vi.fn<typeof fetch>(
      async () =>
        new Response(
          JSON.stringify([
            {
              id: "FB-001",
              sender: "Sender",
              topic: "Question",
              message: "Please follow up.",
              status: "New",
              created_at: "2026-09-28T00:00:00.000Z",
              internal_notes: ["Recorded note", 42],
            },
          ]),
          { status: 200 },
        ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const { SupabaseAdminStore } = await import("@/server/admin/supabase-store");
    const store = new SupabaseAdminStore("https://example.supabase.co", "service-role-test-key");

    await expect(store.listMessages()).rejects.toThrow("Messages are unavailable.");
  });

  it("returns an error when the live note RPC rejects malformed stored notes", async () => {
    const fetchMock = vi.fn<typeof fetch>(
      async () =>
        new Response(
          JSON.stringify({
            code: "22023",
            message: "Message internal notes must be a JSON array of strings.",
          }),
          { status: 400 },
        ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const { SupabaseAdminStore } = await import("@/server/admin/supabase-store");
    const store = new SupabaseAdminStore("https://example.supabase.co", "service-role-test-key");

    const result = await store.addMessageNote("FB-001", "Follow up with the sender", ctx);

    expect(result).toMatchObject({ ok: false, error: { code: "upstream_error" } });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toMatch(/\/rpc\/admin_add_message_note$/);
  });

  it("excludes inactive officers from new attendance options", async () => {
    const store = await getStore();
    const officer = (await store.listOfficers())[0];
    if (!officer) throw new Error("Expected a fixture officer.");

    const changed = await store.setOfficerActive(officer.id, false, {
      ...ctx,
      reason: "Role ended at the term close",
    });
    const options = await store.listAttendanceOptions();

    expect(changed).toMatchObject({ ok: true, data: { active: false } });
    expect(options.some((entry) => entry.id === officer.id)).toBe(false);
  });

  it("rejects prototype-polluting action fields before calling the store", async () => {
    const store = await getStore();
    const createSpy = vi.spyOn(store, "createProject");
    const { createProjectAction } = await import("@/server/admin/actions/projects");
    const form = new FormData();
    form.set("name", "Safe project name");
    form.set("expectedTermId", CURRENT_TERM_ID);
    form.set("creationKey", crypto.randomUUID());
    form.set("status", "Ongoing");
    form.set("summary", "");
    form.set("published", "false");
    form.set("__proto__", "polluted");

    const result = await createProjectAction(null, form);

    expect(result).toMatchObject({ ok: false, error: { code: "invalid_input" } });
    expect(createSpy).not.toHaveBeenCalled();
  });

  it("rejects repeated form keys and nested prototype-sensitive keys", async () => {
    const { parseFormData, parseProjectPatch } = await import("@/server/admin/validation");
    const repeated = new FormData();
    repeated.append("name", "First value");
    repeated.append("name", "Second value");
    const nested: unknown = JSON.parse(
      '{"milestones":[{"label":"Kickoff","date":"2026-10-01","__proto__":{"polluted":true}}]}',
    );

    expect(parseFormData(repeated, ["name"])).toMatchObject({
      ok: false,
      fieldErrors: { name: expect.any(String) },
    });
    expect(parseProjectPatch(nested)).toMatchObject({
      ok: false,
      fieldErrors: { milestones: expect.any(String) },
    });
  });

  it("returns saved internal message notes from the admin reader", async () => {
    const store = await getStore();

    const added = await store.addMessageNote("FB-001", "Follow up with the sender", ctx);
    const message = (await store.listMessages()).find((entry) => entry.id === "FB-001");

    expect(added).toMatchObject({
      ok: true,
      data: { internalNotes: ["Follow up with the sender"] },
    });
    expect(message?.internalNotes).toEqual(["Follow up with the sender"]);
  });

  it("audits each successful mutation with its entity and verb in the sandbox", async () => {
    const store = await getStore();
    async function audited<T extends { ok: boolean }>(
      expected: string,
      operation: () => Promise<T>,
    ): Promise<T> {
      const result = await operation();
      expect(result.ok).toBe(true);
      expect((await store.listAudit(1))[0]?.action).toBe(expected);
      expect((await store.listAudit(1))[0]?.before).not.toBeUndefined();
      expect((await store.listAudit(1))[0]?.after).not.toBeUndefined();
      return result;
    }

    const project = await audited("project.create", () =>
      store.createProject(
        { name: "Audit project", status: "Proposed", summary: "", published: false },
        ctx,
      ),
    );
    if (!project.ok) throw new Error("Expected a new project.");
    await audited("project.update", () =>
      store.updateProject(
        project.data.id,
        { summary: "Updated summary" },
        {
          ...ctx,
          // Lane DAL2 item V4: direct edits carry the rendered version.
          expectedUpdatedAt: project.data.updatedAt,
        },
      ),
    );

    const expense = await audited("expense.create", () => store.createExpense(expenseInput(), ctx));
    if (!expense.ok) throw new Error("Expected a new expense.");
    const editedExpense = await audited("expense.update", () =>
      store.updateExpense(
        expense.data.receipt,
        { description: "Updated laboratory materials" },
        // Lane DAL2 item E1: edits carry the rendered version.
        { ...ctx, expectedUpdatedAt: expense.data.updatedAt },
      ),
    );
    if (!editedExpense.ok) throw new Error("Expected the expense edit.");
    const publishedExpense = await audited("expense.publish", () =>
      store.publishExpense(expense.data.receipt, {
        ...ctx,
        expectedUpdatedAt: editedExpense.data.updatedAt,
      }),
    );
    if (!publishedExpense.ok) throw new Error("Expected the expense publish.");
    await audited("expense.void", () =>
      store.voidExpense(expense.data.receipt, "Duplicate entry", {
        ...ctx,
        expectedUpdatedAt: publishedExpense.data.updatedAt,
      }),
    );

    const record = await audited("record.create", () =>
      store.createRecord({ title: "Draft minutes", type: "Minutes", docDate: today() }, ctx),
    );
    if (!record.ok) throw new Error("Expected a new record.");
    const editedRecord = await audited("record.update", () =>
      store.updateRecord(
        record.data.id,
        { title: "Edited minutes" },
        {
          ...ctx,
          // Lane DAL2 item R3: edits carry the rendered version.
          expectedUpdatedAt: record.data.updatedAt,
        },
      ),
    );
    if (!editedRecord.ok) throw new Error("Expected the record edit.");
    await audited("record.status", () =>
      store.setRecordStatus(record.data.id, "Needs review", {
        ...ctx,
        expectedUpdatedAt: editedRecord.data.updatedAt,
      }),
    );

    const meeting = await audited("meeting.create", () => store.createMeeting(meetingInput(), ctx));
    if (!meeting.ok) throw new Error("Expected a new meeting.");
    await audited("meeting.update", () =>
      store.updateMeeting(
        meeting.data.id,
        { agenda: [{ time: "4:00 PM", label: "Review plans" }] },
        // Lane DAL2 item V4: direct edits carry the rendered version.
        { ...ctx, expectedUpdatedAt: meeting.data.updatedAt },
      ),
    );
    const officer = await audited("officer.create", () =>
      store.createOfficer(
        {
          name: "Taylor Reyes",
          position: "Chair",
          committee: "Student Support",
          email: "taylor@example.test",
          officeHours: "Tuesday afternoons",
        },
        ctx,
      ),
    );
    if (!officer.ok) throw new Error("Expected a new officer.");
    await audited("attendance.set", () =>
      store.setAttendance(meeting.data.id, officer.data.id, "Present", ctx),
    );
    await audited("officer.update", () =>
      store.updateOfficer(officer.data.id, { position: "Committee chair" }, ctx),
    );
    await audited("officer.active", () =>
      store.setOfficerActive(officer.data.id, false, {
        ...ctx,
        reason: "Role ended at the term close",
      }),
    );
    await audited("message.note", () =>
      store.addMessageNote("FB-001", "Follow up with the sender", ctx),
    );
  });

  it("sends actor and request ids on exactly one live write for each command", async () => {
    const key = "service-role-test-key";
    let lastMeetingRow: Record<string, unknown> | null = null;
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(String(input));
      const table = url.pathname.split("/").at(-1) ?? "";
      const method = init?.method ?? "GET";
      let body: Record<string, unknown> = {};
      if (typeof init?.body === "string") {
        const parsed: unknown = JSON.parse(init.body);
        if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed))
          body = parsed as Record<string, unknown>;
      }
      if (method === "GET") {
        let rows: readonly Record<string, unknown>[] = [];
        if (table === "academic_terms")
          rows = [
            {
              id: "TERM-2026-2027-FIRST",
              starts_on: "2000-01-01",
              ends_on: "2100-12-31",
              is_current: true,
              publication_status: "published",
            },
          ];
        if (table === "projects" && url.searchParams.get("select") === "id") rows = [];
        if (table === "projects" && url.searchParams.get("select") === "slug") rows = [];
        if (table === "projects" && url.searchParams.get("select") === "*")
          rows = [
            {
              id: "PROJ-2026-001",
              slug: "project-basa",
              name: "Project Basa",
              status: "Completed",
              published: true,
              summary: "Fixture project",
              details: {},
            },
          ];
        if (table === "expenses")
          rows = [
            {
              receipt: "OR-2026-900",
              description: "New laboratory materials",
              category: "Learning facilities",
              transacted_on: today(),
              posted_on: null,
              amount_cents: 1_245_050,
              status: "Approved",
              file_path: null,
              void_reason: null,
              voided_at: null,
            },
          ];
        if (table === "official_records")
          rows = [
            {
              id: "REC-2026-001",
              title: "Council minutes",
              type: "Minutes",
              doc_date: today(),
              // Lane DAL2 item R1: the transport update targets an unlocked
              // record so the write reaches the actor/request-id assertions.
              status: "Draft",
              file_path: null,
            },
          ];
        if (table === "meetings")
          rows = [
            lastMeetingRow ?? {
              id: "MEET-2026-001",
              title: "Council planning meeting",
              meeting_date: dateAfter(3),
              time_label: "4:00 PM – 6:00 PM",
              location: "FTE Conference Room",
              meeting_type: "Regular",
              agenda: [],
            },
          ];
        if (table === "officers" && url.searchParams.get("select") === "id,active")
          rows = [{ id: "OFF-2026-001", active: true }];
        if (table === "officers" && url.searchParams.get("select") !== "id,active")
          rows = [
            {
              id: "OFF-2026-001",
              name: "Taylor Reyes",
              position: "Chair",
              committee: "Student Support",
              email: "taylor@example.test",
              office_hours: "Tuesday afternoons",
              active: true,
              sort_order: 1,
            },
          ];
        if (table === "messages")
          rows = [
            {
              id: "FB-001",
              sender: "Sender",
              topic: "Question",
              message: "Please follow up.",
              status: "New",
              created_at: "2026-09-28T00:00:00.000Z",
              internal_notes: [],
            },
          ];
        return new Response(JSON.stringify(rows), { status: 200 });
      }
      if (table === "admin_add_message_note") {
        return new Response(
          JSON.stringify([
            {
              id: "FB-001",
              sender: "Sender",
              topic: "Question",
              message: "Please follow up.",
              status: "New",
              created_at: "2026-09-28T00:00:00.000Z",
              internal_notes: [body.p_note],
            },
          ]),
          { status: 200 },
        );
      }
      if (table === "admin_update_project") {
        const patchValue = body.p_patch;
        const projectPatch =
          typeof patchValue === "object" && patchValue !== null && !Array.isArray(patchValue)
            ? (patchValue as Record<string, unknown>)
            : {};
        const detailsValue = projectPatch.details;
        const details =
          typeof detailsValue === "object" && detailsValue !== null && !Array.isArray(detailsValue)
            ? (detailsValue as Record<string, unknown>)
            : {};
        return new Response(
          JSON.stringify([
            {
              id: body.p_project_id,
              slug: "project-basa",
              name: "Project Basa",
              status: "Completed",
              published: true,
              summary: "Fixture project",
              details,
              details_public: true,
              card_meta_public: true,
            },
          ]),
          { status: 200 },
        );
      }
      if (table === "admin_set_meeting_attendance") {
        return new Response(
          JSON.stringify([
            {
              meeting_id: body.p_meeting_id,
              term_id: body.p_term_id,
              officer_id: body.p_officer_id,
              status: body.p_status,
            },
          ]),
          { status: 200 },
        );
      }
      let row: Record<string, unknown> = {};
      if (table === "projects")
        row = {
          id: "PROJ-2026-001",
          slug: "project-basa",
          name: "Project Basa",
          status: "Completed",
          published: true,
          summary: "Fixture project",
          details: {},
          details_public: true,
          card_meta_public: true,
          ...body,
        };
      if (table === "expenses")
        row = {
          receipt: "OR-2026-900",
          description: "New laboratory materials",
          category: "Learning facilities",
          transacted_on: today(),
          posted_on: null,
          amount_cents: 1_245_050,
          status: "Approved",
          file_path: null,
          void_reason: null,
          voided_at: null,
          ...body,
        };
      if (table === "official_records")
        row = {
          id: "REC-2026-001",
          title: "Council minutes",
          type: "Minutes",
          doc_date: today(),
          status: "Draft",
          file_path: null,
          ...body,
        };
      if (table === "meetings")
        row = {
          id: "MEET-2026-001",
          title: "Council planning meeting",
          label: "Council planning meeting",
          meeting_date: dateAfter(3),
          time_label: "4:00 PM – 6:00 PM",
          location: "FTE Conference Room",
          meeting_type: "Regular",
          agenda: [],
          ...body,
        };
      if (table === "meetings") lastMeetingRow = row;
      if (table === "meeting_attendance")
        row = {
          meeting_id: "MEET-2026-001",
          term_id: "TERM-2026-2027-FIRST",
          officer_id: "OFF-2026-001",
          status: "Present",
          ...body,
        };
      if (table === "officers")
        row = {
          id: "OFF-2026-001",
          name: "Taylor Reyes",
          position: "Chair",
          committee: "Student Support",
          email: "taylor@example.test",
          office_hours: "Tuesday afternoons",
          active: true,
          ...body,
        };
      if (table === "messages")
        row = {
          id: "FB-001",
          sender: "Sender",
          topic: "Question",
          message: "Please follow up.",
          status: "New",
          created_at: "2026-09-28T00:00:00.000Z",
          internal_notes: [],
          ...body,
        };
      return new Response(JSON.stringify([row]), { status: method === "POST" ? 201 : 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { SupabaseAdminStore } = await import("@/server/admin/supabase-store");
    const store = new SupabaseAdminStore("https://example.supabase.co", key);
    const project = {
      name: "Live project",
      status: "Ongoing" as const,
      summary: "",
      published: false,
    };
    const meeting = meetingInput();
    const officer = {
      name: "Taylor Reyes",
      position: "Chair",
      committee: "Student Support",
      email: "taylor@example.test",
      officeHours: "Tuesday afternoons",
    };
    const operations: readonly [string, () => Promise<{ ok: boolean }>][] = [
      ["project.create", () => store.createProject(project, ctx)],
      [
        "project.update",
        () => store.updateProject("PROJ-2026-001", { summary: "Updated" }, versionedCtx),
      ],
      ["expense.create", () => store.createExpense(expenseInput(), ctx)],
      // Lane DAL2 items R3/E1/V4: writes carry the rendered version.
      [
        "expense.update",
        () => store.updateExpense("OR-2026-900", { amountCents: 1_300_000 }, transportCtx),
      ],
      ["expense.publish", () => store.publishExpense("OR-2026-900", transportCtx)],
      ["expense.void", () => store.voidExpense("OR-2026-900", "Duplicate entry", transportCtx)],
      [
        "record.create",
        () =>
          store.createRecord({ title: "Draft minutes", type: "Minutes", docDate: today() }, ctx),
      ],
      [
        "record.update",
        () => store.updateRecord("REC-2026-001", { title: "Updated minutes" }, transportCtx),
      ],
      [
        "record.status",
        () =>
          store.setRecordStatus("REC-2026-001", "Archived", {
            ...transportCtx,
            reason: "Superseded by the signed minutes",
          }),
      ],
      ["meeting.create", () => store.createMeeting(meeting, ctx)],
      [
        "meeting.update",
        () => store.updateMeeting("MEET-2026-001", { location: "Room 2" }, versionedCtx),
      ],
      [
        "attendance.set",
        () => store.setAttendance("MEET-2026-001", "OFF-2026-001", "Present", ctx),
      ],
      ["officer.create", () => store.createOfficer(officer, ctx)],
      [
        "officer.update",
        () => store.updateOfficer("OFF-2026-001", { position: "Vice Chair" }, ctx),
      ],
      [
        "officer.active",
        () =>
          store.setOfficerActive("OFF-2026-001", false, {
            ...ctx,
            reason: "Role ended at the term close",
          }),
      ],
      // Lane DAL4: message status writes carry the rendered version.
      ["message.status", () => store.setMessageStatus("FB-001", "In review", transportCtx)],
      ["message.note", () => store.addMessageNote("FB-001", "Follow up with the sender", ctx)],
    ];

    for (const [action, operation] of operations) {
      fetchMock.mockClear();
      const result = await operation();
      expect(result.ok, action).toBe(true);
      if (action === "project.create") {
        const termLookup = fetchMock.mock.calls.find(([input]) =>
          new URL(String(input)).pathname.endsWith("/academic_terms"),
        );
        if (!termLookup) throw new Error("Expected a current-term lookup.");
        const termUrl = new URL(String(termLookup[0]));
        expect(termUrl.searchParams.has("starts_on")).toBe(false);
        expect(termUrl.searchParams.has("ends_on")).toBe(false);
        const projectLookups = fetchMock.mock.calls.filter(
          ([input, init]) =>
            new URL(String(input)).pathname.endsWith("/projects") && init?.method === "GET",
        );
        expect(projectLookups).toHaveLength(2);
        const idLookup = projectLookups
          .map(([input]) => new URL(String(input)))
          .find((url) => url.searchParams.get("select") === "id");
        const slugLookup = projectLookups
          .map(([input]) => new URL(String(input)))
          .find((url) => url.searchParams.get("select") === "slug");
        expect(idLookup?.searchParams.get("id")).toBe(`like.PROJ-${today().slice(0, 4)}-*`);
        expect(idLookup?.searchParams.has("term_id")).toBe(false);
        expect(slugLookup?.searchParams.get("term_id")).toBe("eq.TERM-2026-2027-FIRST");
      }
      if (action === "message.note") {
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(String(fetchMock.mock.calls[0]?.[0])).toMatch(/\/rpc\/admin_add_message_note$/);
      }
      if (action === "message.status") {
        const messageUrl = new URL(
          String(
            fetchMock.mock.calls.find(([input]) =>
              new URL(String(input)).pathname.endsWith("/messages"),
            )?.[0],
          ),
        );
        expect(messageUrl.searchParams.get("council_id")).toBe("eq.fte-ssc");
      }
      const writes = fetchMock.mock.calls.filter(([, init]) => init?.method !== "GET");
      expect(writes, action).toHaveLength(1);
      const write = writes[0];
      if (!write) throw new Error(`Expected one live write for ${action}.`);
      const headers = new Headers(write[1]?.headers);
      expect(headers.get("x-admin-actor"), action).toBe(ctx.actor);
      expect(headers.get("x-request-id"), action).toBe(ctx.requestId);
      expect(headers.get("authorization"), action).toBe(`Bearer ${key}`);
    }

    fetchMock.mockClear();
    await store.listProjects();
    const projectListUrl = new URL(
      String(
        fetchMock.mock.calls.find(([input]) =>
          new URL(String(input)).pathname.endsWith("/projects"),
        )?.[0],
      ),
    );
    expect(projectListUrl.searchParams.get("term_id")).toBe("eq.TERM-2026-2027-FIRST");

    fetchMock.mockClear();
    await store.listMessages();
    const messageReadUrl = new URL(String(fetchMock.mock.calls[0]?.[0]));
    expect(messageReadUrl.searchParams.get("council_id")).toBe("eq.fte-ssc");
  });
});
