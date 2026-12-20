import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EditorDraft } from "@/components/admin/projects/project-editor-helpers";

const mocks = vi.hoisted(() => ({
  slots: [] as unknown[],
  index: 0,
  guard: vi.fn(),
  notify: vi.fn(),
  refresh: vi.fn(),
  replace: vi.fn(),
  guardMutation: vi.fn(async () => ({
    ok: true as const,
    mode: "sandbox" as const,
    data: { actor: "admin@example.test", requestId: "vis02-req" },
  })),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  updateTag: vi.fn(),
}));
vi.mock("@/server/admin/guard", () => ({ guardMutation: mocks.guardMutation }));
vi.mock("@/server/admin/permissions", () => ({
  requireAdminSection: vi.fn(async () => ({
    isSuperAdmin: true,
    sections: ["projects", "officers", "finances"],
    email: "admin@example.test",
    displayName: "Admin",
  })),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mocks.refresh, replace: mocks.replace }),
  notFound: () => {
    throw new Error("not-found");
  },
}));
vi.mock("@/components/admin/ui/admin-identity", () => ({
  useAdminIdentity: () => ({ isSuperAdmin: true }),
}));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  startTransition: (callback: () => void) => callback(),
  useState: (initial: unknown) => {
    const index = mocks.index++;
    if (!(index in mocks.slots)) {
      mocks.slots[index] = typeof initial === "function" ? initial() : initial;
    }
    return [
      mocks.slots[index],
      (next: unknown) => {
        mocks.slots[index] = typeof next === "function" ? next(mocks.slots[index]) : next;
      },
    ];
  },
  useRef: (initial: unknown) => (mocks.slots[mocks.index++] ??= { current: initial }),
  useMemo: (callback: () => unknown) => callback(),
  useCallback: (callback: unknown) => callback,
  useActionState: (
    action: (previous: unknown, form: FormData) => Promise<unknown>,
    initial: unknown,
  ) => {
    const index = mocks.index++;
    if (!(index in mocks.slots)) mocks.slots[index] = initial;
    return [
      mocks.slots[index],
      async (form: FormData) => {
        mocks.slots[index] = await action(mocks.slots[index], form);
      },
      false,
    ];
  },
}));
vi.mock("@/components/admin/ui", () => ({
  Button: "button",
  CorrectionBanner: "banner",
  DateField: "date-field",
  Dialog: "dialog",
  ErrorSummary: "errors",
  HelpTip: "help-tip",
  HistoryButton: "history-button",
  IconButton: "icon-button",
  NumberField: "number-field",
  ReviewCorrection: "review",
  Surface: "surface",
  TextField: "text-field",
  TextareaField: "textarea",
  usePageTitle: vi.fn(),
  useToast: () => mocks.notify,
  useUnsavedChangesGuard: mocks.guard,
}));

type Tree = ReactElement<{ children?: unknown; [key: string]: unknown }>;

function findNode(node: unknown, predicate: (el: Tree) => boolean): Tree | undefined {
  if (Array.isArray(node)) {
    for (const child of node) {
      const hit = findNode(child, predicate);
      if (hit) return hit;
    }
    return undefined;
  }
  if (!node || typeof node !== "object" || !("props" in node)) return undefined;
  const el = node as Tree;
  if (predicate(el)) return el;
  return findNode(el.props.children, predicate);
}

function collectFormData(form: Tree): FormData {
  const fields = new FormData();
  const visit = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!node || typeof node !== "object" || !("props" in node)) return;
    const el = node as Tree;
    if (
      (el.type === "input" || el.type === "textarea") &&
      typeof el.props.name === "string" &&
      el.props.value !== undefined
    ) {
      fields.set(el.props.name, String(el.props.value));
    }
    visit(el.props.children);
  };
  visit(form);
  return fields;
}

function resetMount() {
  mocks.slots = [];
  mocks.index = 0;
}

describe("admin project visibility editor", () => {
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
    Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
    resetMount();
    mocks.guard.mockReset();
    mocks.notify.mockReset();
    mocks.refresh.mockReset();
    mocks.replace.mockReset();
    mocks.guardMutation.mockReset();
    mocks.guardMutation.mockResolvedValue({
      ok: true,
      mode: "sandbox",
      data: { actor: "admin@example.test", requestId: "vis02-req" },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function setupHarness(
    opts: { multilineObjectives?: boolean; detailsPublic?: boolean } = {},
  ) {
    const { getAdminStore } = await import("@/server/admin/get-store");
    const store = getAdminStore();
    const { PATCH } = await import("../app/api/admin/projects/route");
    const { ProjectEditorClient } =
      await import("@/components/admin/projects/project-editor-client");
    const { BasicsSection } = await import("@/components/admin/projects/editor/basics-section");
    const { TimelineSection } = await import("@/components/admin/projects/editor/timeline-section");
    const { PublicSections, VisibilitySection } =
      await import("@/components/admin/projects/editor/visibility-sections");
    const { EditorToolbar } = await import("@/components/admin/projects/editor/editor-toolbar");
    const { PermanentDeleteButton } = await import("@/components/admin/ui/permanent-delete-button");
    vi.stubGlobal("window", {
      requestAnimationFrame: vi.fn(),
      location: { reload: vi.fn() },
    });
    vi.stubGlobal("document", {
      getElementById: () => null,
      activeElement: null,
      querySelector: () => null,
    });

    const ctx = { actor: "admin@example.test", requestId: "vis02-seed" };
    const created = await store.createProject(
      {
        name: "Literacy Corner Initiative",
        status: "Completed",
        summary: "Community reading corners across classrooms.",
        published: false,
      },
      ctx,
    );
    if (!created.ok || !created.data.updatedAt) throw new Error("Expected created project");
    const objectives =
      opts.multilineObjectives === false
        ? ["Deliver reading kits to classrooms", "Track semester book checkouts"]
        : [
            "Deliver reading kits\nTrack semester book checkouts",
            "Go\nExpand student tutor participation",
          ];
    const seeded = await store.updateProject(
      created.data.id,
      {
        published: true,
        description: "Full story description with exact punctuation.",
        owner: "Learning Access Committee",
        objectives,
        sdgs: [4, 10],
        timeline: "1 Sep 2026 – 30 Nov 2026",
        budgetPlannedCents: 250_000,
        budgetSpentCents: 120_000,
        milestones: [{ label: "Orientation", date: "2026-09-15" }],
        publicSections: { overview: true, results: true, evidence: false, documents: true },
      },
      { ...ctx, expectedUpdatedAt: created.data.updatedAt },
    );
    if (!seeded.ok || !seeded.data.updatedAt) throw new Error("Expected seeded project");
    const initialDetailsPublic = opts.detailsPublic ?? true;
    const visSeed = await store.updateProjectVisibility(
      seeded.data.id,
      { detailsPublic: initialDetailsPublic, cardMetaPublic: true },
      {
        ...ctx,
        expectedUpdatedAt: seeded.data.updatedAt,
        ...(initialDetailsPublic ? {} : { reason: "Seed hidden published story for testing." }),
      },
    );
    if (!visSeed.ok) throw new Error("Expected visibility seed");
    const loaded = await store.getAdminProject(seeded.data.slug);
    if (!loaded || !loaded.updatedAt) throw new Error("Expected loaded admin project");

    const buildProps = (
      project: typeof loaded,
      overrides: {
        version?: string;
        published?: boolean;
        detailsPublic?: boolean;
        cardMetaPublic?: boolean;
        publicPageReady?: boolean;
        allowCorrections?: boolean;
      } = {},
    ) => ({
      project: {
        id: project.id,
        name: project.name,
        slug: project.slug,
        status: project.status,
        published: overrides.published ?? project.published,
        version: overrides.version !== undefined ? overrides.version : project.updatedAt,
      },
      source: {
        name: project.name,
        slug: project.slug,
        status: project.status,
        summary: project.summary,
        detailsPublic: overrides.detailsPublic ?? project.detailsPublic ?? true,
        cardMetaPublic: overrides.cardMetaPublic ?? project.cardMetaPublic ?? true,
        description: project.details.description ?? "",
        objectives: project.details.objectives ?? [],
        owner: project.details.owner ?? "",
        budgetPlannedCents: project.details.budgetPlannedCents ?? null,
        budgetSpentCents: project.details.budgetSpentCents ?? null,
        linkedReceipts: project.details.linkedReceipts ?? [],
        timeline: project.details.timeline ?? "",
        sdgsText: (project.details.sdgs ?? []).map((n) => `SDG ${n}`).join(" "),
        milestones: project.details.milestones ?? [],
        currentStatus: project.details.currentStatus ?? "",
        publicSections: project.details.publicSections ?? null,
        photos: [],
        documents: [],
      },
      committees: ["Learning Access Committee"],
      expenses: [],
      records: [],
      coverSrc: "",
      allowCorrections: overrides.allowCorrections ?? true,
      ...(overrides.publicPageReady !== undefined
        ? { publicPageReady: overrides.publicPageReady }
        : {}),
    });

    const renderWith = (props: ReturnType<typeof buildProps>): Tree => {
      mocks.index = 0;
      return ProjectEditorClient(props as never) as Tree;
    };

    const changeSection = (tree: Tree, section: unknown, patch: Partial<EditorDraft>) => {
      const node = findNode(tree, (el) => el.type === section);
      if (!node) throw new Error("Expected section");
      (node.props.onChange as (p: Partial<EditorDraft>) => void)(patch);
    };

    const setReason = (tree: Tree, value: string) => {
      const node = findNode(tree, (el) => el.props.id === "edit-visibility-reason");
      if (!node) throw new Error("Expected visibility reason field");
      (node.props.onChange as (event: { currentTarget: { value: string } }) => void)({
        currentTarget: { value },
      });
    };

    const submitForm = async (tree: Tree, opts: { directAction?: boolean } = {}) => {
      const form = findNode(tree, (el) => el.type === "form");
      if (!form) throw new Error("Expected form");
      const preventDefault = vi.fn();
      if (!opts.directAction) {
        (form.props.onSubmit as (event: { preventDefault: () => void }) => void)({
          preventDefault,
        });
      }
      const fields = collectFormData(form);
      if (opts.directAction || preventDefault.mock.calls.length === 0) {
        await (form.props.action as (submission: FormData) => Promise<void>)(fields);
      }
      return { prevented: preventDefault.mock.calls.length > 0, fields };
    };

    const wireRealPatchFetch = () => {
      const bodies: unknown[] = [];
      const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
        bodies.push(init?.body ? JSON.parse(String(init.body)) : null);
        return PATCH(
          new Request(new URL(String(url), "http://localhost"), {
            method: init?.method ?? "PATCH",
            headers: init?.headers as HeadersInit | undefined,
            body: init?.body,
          }),
        );
      });
      vi.stubGlobal("fetch", fetchMock);
      return { fetchMock, bodies };
    };

    const toolbarPublicHref = (tree: Tree) =>
      findNode(tree, (el) => el.type === EditorToolbar)?.props.publicHref as string | undefined;

    const submitDisabled = (tree: Tree) =>
      findNode(tree, (el) => el.type === "button" && el.props.type === "submit")?.props
        .disabled as boolean;

    const deleteDisabled = (tree: Tree) =>
      findNode(tree, (el) => el.type === PermanentDeleteButton)?.props.disabled as boolean;

    const alertText = (tree: Tree) =>
      String(
        findNode(
          tree,
          (el) => el.props.role === "alert" && el.props.className === "project-editor-notice",
        )?.props.children ?? "",
      );

    const reloadButtons = (tree: Tree) => {
      const hits: Tree[] = [];
      const visit = (node: unknown) => {
        if (Array.isArray(node)) return node.forEach(visit);
        if (!node || typeof node !== "object" || !("props" in node)) return;
        const el = node as Tree;
        if (el.props.children === "Reload") hits.push(el);
        visit(el.props.children);
        visit(el.props.footer);
      };
      visit(tree);
      return hits;
    };

    const hiddenValue = (tree: Tree, name: string) =>
      findNode(tree, (el) => el.type === "input" && el.props.name === name)?.props.value as
        string | undefined;

    return {
      store,
      PATCH,
      BasicsSection,
      TimelineSection,
      PublicSections,
      VisibilitySection,
      EditorToolbar,
      loaded,
      ctx,
      buildProps,
      renderWith,
      changeSection,
      setReason,
      submitForm,
      wireRealPatchFetch,
      toolbarPublicHref,
      submitDisabled,
      deleteDisabled,
      alertText,
      reloadButtons,
      hiddenValue,
    };
  }

  it("shows public link strictly from saved visibility and server readiness, never unsaved drafts", async () => {
    const h = await setupHarness();

    // Saved hidden published story: link absent before and after unsaved toggle on.
    const hiddenProps = h.buildProps(h.loaded, { published: true, detailsPublic: false });
    const hiddenTree = h.renderWith(hiddenProps);
    expect(h.toolbarPublicHref(hiddenTree)).toBeUndefined();
    h.changeSection(hiddenTree, h.VisibilitySection, { detailsPublic: true });
    expect(h.toolbarPublicHref(h.renderWith(hiddenProps))).toBeUndefined();

    // Saved public published story: link stays visible during unsaved toggle off.
    resetMount();
    const publicProps = h.buildProps(h.loaded, { published: true, detailsPublic: true });
    const publicTree = h.renderWith(publicProps);
    expect(h.toolbarPublicHref(publicTree)).toBe(`/projects/${h.loaded.slug}`);
    h.changeSection(publicTree, h.VisibilitySection, { detailsPublic: false });
    expect(h.toolbarPublicHref(h.renderWith(publicProps))).toBe(`/projects/${h.loaded.slug}`);

    // Negative controls: unpublished project or unready term never shows speculative link.
    resetMount();
    expect(
      h.toolbarPublicHref(
        h.renderWith(h.buildProps(h.loaded, { published: false, detailsPublic: true })),
      ),
    ).toBeUndefined();
    resetMount();
    expect(
      h.toolbarPublicHref(
        h.renderWith(
          h.buildProps(h.loaded, { published: true, detailsPublic: true, publicPageReady: false }),
        ),
      ),
    ).toBeUndefined();

    // Server page readiness check: passes publicPageReady from current term + details validity.
    const { default: AdminProjectEditPage } =
      await import("../app/(admin)/admin/projects/[slug]/edit/page");
    const readyPage = (await AdminProjectEditPage({
      params: Promise.resolve({ slug: h.loaded.slug }),
    })) as ReactElement<{ publicPageReady?: boolean }>;
    expect(readyPage.props.publicPageReady).toBe(true);

    const termSpy = vi.spyOn(h.store, "getCurrentTerm");
    termSpy.mockResolvedValueOnce({
      ...(await h.store.getCurrentTerm()),
      publicationStatus: "draft",
      isPublished: false,
    });
    const draftTermPage = (await AdminProjectEditPage({
      params: Promise.resolve({ slug: h.loaded.slug }),
    })) as ReactElement<{ publicPageReady?: boolean }>;
    expect(draftTermPage.props.publicPageReady).toBe(false);

    termSpy.mockRejectedValueOnce(new Error("term unavailable"));
    const unavailableTermPage = (await AdminProjectEditPage({
      params: Promise.resolve({ slug: h.loaded.slug }),
    })) as ReactElement<{ publicPageReady?: boolean }>;
    expect(unavailableTermPage.props.publicPageReady).toBe(false);
  });

  it("hides a published story with a multiline objective and #364 card toggle via visibility-only PATCH with zero content write and exact stored bytes", async () => {
    const h = await setupHarness({ multilineObjectives: true, detailsPublic: true });
    const updateSpy = vi.spyOn(h.store, "updateProject");
    const { fetchMock, bodies } = h.wireRealPatchFetch();
    const beforeContentBytes = JSON.stringify({
      name: h.loaded.name,
      slug: h.loaded.slug,
      status: h.loaded.status,
      summary: h.loaded.summary,
      published: h.loaded.published,
      details: h.loaded.details,
    });

    const props = h.buildProps(h.loaded);
    const tree1 = h.renderWith(props);
    expect(findNode(tree1, (el) => el.type === h.BasicsSection)?.props.locked).toBe(true);

    // Negative control: locked published story blocks ordinary content edits without Correct…
    h.changeSection(tree1, h.BasicsSection, { summary: "Direct edit on locked story." });
    const blockedLock = await h.submitForm(h.renderWith(props));
    expect(blockedLock.prevented).toBe(true);
    expect(h.alertText(h.renderWith(props))).toContain("Choose Correct…");
    expect(h.alertText(h.renderWith(props))).not.toContain("Choose More");
    // Direct formAction also emits the visible Correct… guidance (or super-admin notice when disabled).
    await h.submitForm(h.renderWith(props), { directAction: true });
    expect(h.alertText(h.renderWith(props))).toContain("Choose Correct…");
    expect(h.alertText(h.renderWith(props))).not.toContain("Choose More");
    const noCorrectionsProps = h.buildProps(h.loaded, { allowCorrections: false });
    const blockedNoCorrections = await h.submitForm(h.renderWith(noCorrectionsProps));
    expect(blockedNoCorrections.prevented).toBe(true);
    expect(h.alertText(h.renderWith(noCorrectionsProps))).toContain("Ask a super admin");
    expect(h.alertText(h.renderWith(noCorrectionsProps))).not.toContain("Choose More");
    expect(updateSpy).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    h.changeSection(h.renderWith(props), h.BasicsSection, { summary: h.loaded.summary });

    // Negative control: hiding without required reason fails closed before any write.
    h.changeSection(h.renderWith(props), h.VisibilitySection, { detailsPublic: false });
    const missingReason = await h.submitForm(h.renderWith(props));
    expect(missingReason.prevented).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(updateSpy).not.toHaveBeenCalled();

    // Hide published story containing multiline objective: ONLY versioned visibility PATCH fires.
    const reason = "Temporarily hiding published story pending document audit.";
    h.setReason(h.renderWith(props), reason);
    const saved = await h.submitForm(h.renderWith(props));
    expect(saved.prevented).toBe(false);
    expect(updateSpy).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(bodies[0]).toEqual({
      id: h.loaded.id,
      expectedUpdatedAt: h.loaded.updatedAt,
      detailsPublic: false,
      reason,
    });

    const afterHide = await h.store.getAdminProject(h.loaded.slug);
    expect(afterHide?.detailsPublic).toBe(false);
    expect(afterHide?.cardMetaPublic).toBe(true);
    expect(afterHide?.updatedAt).not.toBe(h.loaded.updatedAt);
    expect(
      JSON.stringify({
        name: afterHide?.name,
        slug: afterHide?.slug,
        status: afterHide?.status,
        summary: afterHide?.summary,
        published: afterHide?.published,
        details: afterHide?.details,
      }),
    ).toBe(beforeContentBytes);
    expect((await h.store.listAudit(5)).some((a) => a.action === "project.visibility")).toBe(true);

    // Post-save UI reflects saved hidden visibility (link removed, story unlocked for ordinary edits).
    const postSaveTree = h.renderWith(props);
    expect(h.toolbarPublicHref(postSaveTree)).toBeUndefined();
    expect(findNode(postSaveTree, (el) => el.type === h.BasicsSection)?.props.locked).toBe(false);

    // #364 cardMetaPublic-only toggle on hidden story with fresh stamp: zero content write!
    const refreshedProps = h.buildProps(afterHide!);
    const refreshedTree = h.renderWith(refreshedProps);
    h.changeSection(refreshedTree, h.VisibilitySection, { cardMetaPublic: false });
    const cardReason = "Hiding card metadata while figures are reconciled.";
    h.setReason(h.renderWith(refreshedProps), cardReason);
    const savedCard = await h.submitForm(h.renderWith(refreshedProps));
    expect(savedCard.prevented).toBe(false);
    expect(updateSpy).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(bodies[1]).toEqual({
      id: h.loaded.id,
      expectedUpdatedAt: afterHide?.updatedAt,
      cardMetaPublic: false,
      reason: cardReason,
    });
    const afterCard = await h.store.getAdminProject(h.loaded.slug);
    expect(afterCard?.cardMetaPublic).toBe(false);
    expect(
      JSON.stringify({
        name: afterCard?.name,
        slug: afterCard?.slug,
        status: afterCard?.status,
        summary: afterCard?.summary,
        published: afterCard?.published,
        details: afterCard?.details,
      }),
    ).toBe(beforeContentBytes);
  });

  it("fails closed on unknown version and guards stale writes on 409 while preserving dirty values and stored bytes", async () => {
    const h = await setupHarness();
    const updateSpy = vi.spyOn(h.store, "updateProject");
    const { fetchMock } = h.wireRealPatchFetch();

    // 1. Unknown/blank version fails closed on submit AND direct formAction with zero requests.
    for (const blank of ["", "   "]) {
      resetMount();
      const blankProps = h.buildProps(h.loaded, { version: blank });
      const t0 = h.renderWith(blankProps);
      expect(h.deleteDisabled(t0)).toBe(true);
      h.changeSection(t0, h.VisibilitySection, { detailsPublic: false });
      h.setReason(h.renderWith(blankProps), "Valid hiding reason with unknown version.");
      const t1 = h.renderWith(blankProps);
      expect(h.submitDisabled(t1)).toBe(true);
      expect(h.deleteDisabled(t1)).toBe(true);
      const res = await h.submitForm(t1);
      expect(res.prevented).toBe(true);
      await h.submitForm(t1, { directAction: true });
      expect(fetchMock).not.toHaveBeenCalled();
      expect(updateSpy).not.toHaveBeenCalled();
    }

    // 2. Real 409 conflict after concurrent store update.
    resetMount();
    const staleProps = h.buildProps(h.loaded);
    await h.store.saveAdminSettings({ allowCorrections: true }, h.ctx);
    const concurrent = await h.store.correctEntity(
      "project",
      h.loaded.id,
      { summary: "Updated concurrently by another officer." },
      {
        ...h.ctx,
        expectedUpdatedAt: h.loaded.updatedAt,
        reason: "Concurrent officer correction before hide.",
      },
    );
    expect(concurrent.ok).toBe(true);
    const storedAfterConcurrent = JSON.stringify(await h.store.getAdminProject(h.loaded.slug));

    h.changeSection(h.renderWith(staleProps), h.VisibilitySection, { detailsPublic: false });
    const reason = "Trying to hide with stale loaded stamp.";
    h.setReason(h.renderWith(staleProps), reason);
    await h.submitForm(h.renderWith(staleProps));

    expect(updateSpy).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(await h.store.getAdminProject(h.loaded.slug))).toBe(
      storedAfterConcurrent,
    );

    // Dirty values preserved, stale write guarded even after another edit, retry sends zero requests.
    const conflictedTree = h.renderWith(staleProps);
    const draftAfter409 = findNode(conflictedTree, (el) => el.type === h.VisibilitySection)?.props
      .draft as EditorDraft;
    expect(draftAfter409.detailsPublic).toBe(false);
    expect(
      findNode(conflictedTree, (el) => el.props.id === "edit-visibility-reason")?.props.value,
    ).toBe(reason);
    expect(h.submitDisabled(conflictedTree)).toBe(true);
    expect(h.deleteDisabled(conflictedTree)).toBe(true);
    expect(h.alertText(conflictedTree)).toMatch(/changed|reload/i);

    const blockedRetry = await h.submitForm(conflictedTree);
    expect(blockedRetry.prevented).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("distinguishes definite failure, uncertain network/503/unconfirmed outcomes, combined edits, and refresh transitions", async () => {
    const h = await setupHarness({ multilineObjectives: true, detailsPublic: true });
    const props = h.buildProps(h.loaded);

    // 1. Definite failure (429): dirty values kept, save stays enabled for retry (NOT stuck!).
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async () => Response.json({ error: "rate_limited" }, { status: 429 })),
    );
    h.changeSection(h.renderWith(props), h.VisibilitySection, { detailsPublic: false });
    h.setReason(h.renderWith(props), "Rate-limited hiding attempt with valid reason.");
    await h.submitForm(h.renderWith(props));
    const after429 = h.renderWith(props);
    expect(h.submitDisabled(after429)).toBe(false);
    expect(h.toolbarPublicHref(after429)).toBe(`/projects/${h.loaded.slug}`);
    expect(h.alertText(after429)).toMatch(/Too many changes/i);

    // 2. Uncertain outcomes: unavailable network (fetch rejects), 503, and unconfirmed 200 {}
    for (const stub of [
      async () => {
        throw new TypeError("Failed to fetch");
      },
      async () => Response.json({ error: "upstream_error" }, { status: 503 }),
      async () => Response.json({}, { status: 200 }),
    ]) {
      resetMount();
      const beforeBytes = JSON.stringify(await h.store.getAdminProject(h.loaded.slug));
      vi.stubGlobal("fetch", vi.fn<typeof fetch>(stub));
      h.changeSection(h.renderWith(props), h.VisibilitySection, { detailsPublic: false });
      h.setReason(h.renderWith(props), "Uncertain visibility hide attempt.");
      await h.submitForm(h.renderWith(props));
      const afterUncertain = h.renderWith(props);
      expect(h.submitDisabled(afterUncertain)).toBe(true);
      expect(h.deleteDisabled(afterUncertain)).toBe(true);
      expect(h.toolbarPublicHref(afterUncertain)).toBeUndefined();
      expect(h.alertText(afterUncertain)).toMatch(/may not have saved/i);
      const draftAfter = findNode(afterUncertain, (el) => el.type === h.VisibilitySection)?.props
        .draft as EditorDraft;
      expect(draftAfter.detailsPublic).toBe(false);
      expect(JSON.stringify(await h.store.getAdminProject(h.loaded.slug))).toBe(beforeBytes);
    }

    // 3. Unchanged refresh transitions after successful visibility PATCH:
    //    (a) unchanged version with matching server state -> ready (no indefinite disabled state)
    //    (b) unchanged version with stale server state -> stale + Reload, recovers on fresh v2
    //    (c) fresh v2 arriving while user already typed a dirty edit -> adopts v2, keeps dirty edit
    resetMount();
    const { fetchMock } = h.wireRealPatchFetch();
    const stableProps = h.buildProps(h.loaded);
    h.changeSection(h.renderWith(stableProps), h.VisibilitySection, { detailsPublic: false });
    h.setReason(h.renderWith(stableProps), "Hiding story to verify refresh transitions.");
    await h.submitForm(h.renderWith(stableProps));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const midRefresh = h.renderWith(stableProps);
    expect(h.deleteDisabled(midRefresh)).toBe(true);

    // (b) Stale unchanged refresh (old v1 + old detailsPublic: true) clears refreshing -> stale + Reload.
    const staleUnchanged = h.buildProps(h.loaded, {
      version: h.loaded.updatedAt,
      detailsPublic: true,
    });
    const afterStaleRefresh = h.renderWith(staleUnchanged);
    expect(h.alertText(afterStaleRefresh)).toMatch(/Reload/i);
    expect(h.deleteDisabled(afterStaleRefresh)).toBe(true);

    // (c) User starts a follow-up edit, then fresh v2 matching saved baseline arrives -> recovers ready & keeps dirty edit!
    h.changeSection(afterStaleRefresh, h.BasicsSection, { summary: "Follow-up ordinary edit." });
    const afterHideStore = await h.store.getAdminProject(h.loaded.slug);
    const freshRefresh = h.buildProps(afterHideStore!);
    const recoveredTree = h.renderWith(freshRefresh);
    expect(h.submitDisabled(recoveredTree)).toBe(false);
    expect(
      (findNode(recoveredTree, (el) => el.type === h.BasicsSection)?.props.draft as EditorDraft)
        .summary,
    ).toBe("Follow-up ordinary edit.");

    // (a) Unchanged version whose server state matches saved baseline -> ready immediately!
    resetMount();
    const matchProps = h.buildProps(afterHideStore!);
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async () =>
        Response.json({ saved: true, project: { detailsPublic: true } }),
      ),
    );
    h.changeSection(h.renderWith(matchProps), h.VisibilitySection, { detailsPublic: true });
    await h.submitForm(h.renderWith(matchProps));
    const unchangedMatching = h.buildProps(afterHideStore!, {
      version: afterHideStore!.updatedAt,
      detailsPublic: true,
    });
    const afterMatch = h.renderWith(unchangedMatching);
    expect(h.deleteDisabled(afterMatch)).toBe(false);
  });

  it("handles combined content and visibility edits on a hidden published story across 429, 409, unavailable network and retry", async () => {
    const h = await setupHarness({ multilineObjectives: false, detailsPublic: false });
    const updateSpy = vi.spyOn(h.store, "updateProject");

    // Ordinary edit on hidden published story works unchanged + combined with visibility 429 -> visibility-only retry.
    const combinedProps = h.buildProps(h.loaded);
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async () => Response.json({ error: "rate_limited" }, { status: 429 })),
    );
    h.changeSection(h.renderWith(combinedProps), h.BasicsSection, {
      summary: "  Updated summary for combined edit.  ",
    });
    h.changeSection(h.renderWith(combinedProps), h.VisibilitySection, { detailsPublic: true });
    await h.submitForm(h.renderWith(combinedProps));
    expect(updateSpy).toHaveBeenCalledTimes(1);

    const afterPartial429 = h.renderWith(combinedProps);
    expect(h.submitDisabled(afterPartial429)).toBe(false);
    expect(h.toolbarPublicHref(afterPartial429)).toBeUndefined();
    expect(h.alertText(afterPartial429)).toMatch(/Project details were saved.*not saved/i);
    // Trimmed summary adopted while unsaved visibility switch is preserved.
    expect(
      (findNode(afterPartial429, (el) => el.type === h.BasicsSection)?.props.draft as EditorDraft)
        .summary,
    ).toBe("Updated summary for combined edit.");

    // Retry with real PATCH sends ONLY visibility PATCH (zero 2nd updateProjectAction write!).
    const { fetchMock: retryFetch, bodies: retryBodies } = h.wireRealPatchFetch();
    const afterContent = await h.store.getAdminProject(h.loaded.slug);
    await h.submitForm(afterPartial429);
    expect(updateSpy).toHaveBeenCalledTimes(1);
    expect(retryFetch).toHaveBeenCalledTimes(1);
    expect(retryBodies[0]).toEqual({
      id: h.loaded.id,
      expectedUpdatedAt: afterContent?.updatedAt,
      detailsPublic: true,
    });
    const afterRetry = await h.store.getAdminProject(h.loaded.slug);
    expect(afterRetry?.detailsPublic).toBe(true);
    expect(afterRetry?.summary).toBe("Updated summary for combined edit.");

    // Combined edit where content succeeds and visibility hits 409 with real concurrent v3 -> stays stale!
    const hideAgain = await h.store.updateProjectVisibility(
      h.loaded.id,
      { detailsPublic: false },
      { ...h.ctx, expectedUpdatedAt: afterRetry!.updatedAt, reason: "Reset hidden for 409 test." },
    );
    expect(hideAgain.ok).toBe(true);
    const hiddenAgain = (await h.store.getAdminProject(h.loaded.slug))!;
    resetMount();
    const p409 = h.buildProps(hiddenAgain);
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async () =>
        Response.json({ error: "project_conflict" }, { status: 409 }),
      ),
    );
    h.changeSection(h.renderWith(p409), h.BasicsSection, { summary: "Combined before 409." });
    h.changeSection(h.renderWith(p409), h.VisibilitySection, { detailsPublic: true });
    await h.submitForm(h.renderWith(p409));
    // Simulate concurrent officer write v3 arriving on refresh -> stale guard stays active!
    const afterContent409 = (await h.store.getAdminProject(h.loaded.slug))!;
    const otherWrite = await h.store.updateProject(
      h.loaded.id,
      { summary: "Concurrent officer change." },
      { ...h.ctx, expectedUpdatedAt: afterContent409.updatedAt },
    );
    expect(otherWrite.ok).toBe(true);
    const concurrentProps = h.buildProps((await h.store.getAdminProject(h.loaded.slug))!);
    const afterConcurrentRefresh = h.renderWith(concurrentProps);
    expect(h.submitDisabled(afterConcurrentRefresh)).toBe(true);
    expect(h.alertText(afterConcurrentRefresh)).toMatch(/could not be saved.*Reload/i);

    // Combined edit where content succeeds and visibility hits unavailable network -> uncertain!
    resetMount();
    const pNet = h.buildProps((await h.store.getAdminProject(h.loaded.slug))!);
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    h.changeSection(h.renderWith(pNet), h.BasicsSection, { summary: "Combined before offline." });
    h.changeSection(h.renderWith(pNet), h.VisibilitySection, { detailsPublic: true });
    await h.submitForm(h.renderWith(pNet));
    const afterCombinedNet = h.renderWith(pNet);
    expect(h.submitDisabled(afterCombinedNet)).toBe(true);
    expect(h.toolbarPublicHref(afterCombinedNet)).toBeUndefined();
    expect(h.alertText(afterCombinedNet)).toMatch(
      /Project details were saved.*may not have saved/i,
    );
  });

  it("handles combined-conflict seeded V2 then conflicting V3 as stale (disabling Delete and hiding stale publicHref) and allows clean synthetic retry without Reload instructions", async () => {
    const h = await setupHarness({ multilineObjectives: false, detailsPublic: false });
    const updateSpy = vi.spyOn(h.store, "updateProject");

    // 1. Real concurrent conflict with Next.js seeded V2 commit BEFORE router.refresh() V3:
    const p1 = h.buildProps(h.loaded);
    const events: string[] = [];
    updateSpy.mockImplementationOnce(async (...args) => {
      events.push("content-post");
      return Object.getPrototypeOf(h.store).updateProject.apply(h.store, args);
    });
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async () => {
        events.push("visibility-patch-409");
        return Response.json({ error: "project_conflict" }, { status: 409 });
      }),
    );

    h.changeSection(h.renderWith(p1), h.BasicsSection, { summary: "Saved V2 summary." });
    h.changeSection(h.renderWith(p1), h.VisibilitySection, { detailsPublic: true });
    await h.submitForm(h.renderWith(p1));
    expect(events).toEqual(["content-post", "visibility-patch-409"]);

    const v2Project = (await h.store.getAdminProject(h.loaded.slug))!;
    expect(v2Project.updatedAt).not.toBe(h.loaded.updatedAt);

    // Commit 1: seeded RSC V2 matching saved baseline arrives first.
    const seededV2Tree = h.renderWith(h.buildProps(v2Project));
    expect(h.hiddenValue(seededV2Tree, "_stampState")).toBe("ready");
    expect(h.hiddenValue(seededV2Tree, "version")).toBe(v2Project.updatedAt);
    expect(h.reloadButtons(seededV2Tree)).toHaveLength(0);
    expect(h.alertText(seededV2Tree)).not.toMatch(/reload/i);

    // Concurrent officer writes V3 (different baseline).
    const v3Write = await h.store.updateProject(
      h.loaded.id,
      { summary: "Concurrent V3 summary." },
      { ...h.ctx, expectedUpdatedAt: v2Project.updatedAt },
    );
    expect(v3Write.ok).toBe(true);
    const v3Project = (await h.store.getAdminProject(h.loaded.slug))!;

    // Commit 2: router.refresh() delivers conflicting V3 -> MUST transition to stale on V2!
    const afterV3 = h.renderWith(h.buildProps(v3Project));
    expect(h.hiddenValue(afterV3, "_stampState")).toBe("stale");
    expect(h.hiddenValue(afterV3, "version")).toBe(v2Project.updatedAt);
    expect(h.submitDisabled(afterV3)).toBe(true);
    expect(h.deleteDisabled(afterV3)).toBe(true);
    expect(h.toolbarPublicHref(afterV3)).toBeUndefined();
    expect(h.alertText(afterV3)).toMatch(/could not be saved.*Reload/i);
    expect(h.reloadButtons(afterV3).length).toBeGreaterThanOrEqual(2);
    // Draft visibility switch is retained.
    expect(
      (findNode(afterV3, (el) => el.type === h.VisibilitySection)?.props.draft as EditorDraft)
        .detailsPublic,
    ).toBe(true);

    // Even after discarding local edits, stale guard keeps Delete disabled.
    const discardBtn = findNode(
      afterV3,
      (el) => el.type === "button" && el.props.children === "Discard",
    );
    expect(discardBtn).toBeDefined();
    (discardBtn!.props.onClick as () => void)();
    const withDiscardDialog = h.renderWith(h.buildProps(v3Project));
    const confirmDiscard = findNode(
      withDiscardDialog,
      (el) => el.type === "dialog" && el.props.open === true,
    );
    const confirmBtn = findNode(
      confirmDiscard?.props.footer,
      (el) => el.type === "button" && el.props.children === "Discard",
    );
    (confirmBtn!.props.onClick as () => void)();
    const afterDiscard = h.renderWith(h.buildProps(v3Project));
    expect(h.deleteDisabled(afterDiscard)).toBe(true);
    expect(h.toolbarPublicHref(afterDiscard)).toBeUndefined();

    // 2. Stale published public project hides stale publicHref when conflicting V3 arrives!
    resetMount();
    const pubWrite = await h.store.updateProjectVisibility(
      h.loaded.id,
      { detailsPublic: true },
      { ...h.ctx, expectedUpdatedAt: v3Project.updatedAt },
    );
    expect(pubWrite.ok).toBe(true);
    const pubProject = (await h.store.getAdminProject(h.loaded.slug))!;
    const pubTree = h.renderWith(h.buildProps(pubProject));
    expect(h.toolbarPublicHref(pubTree)).toBe(`/projects/${pubProject.slug}`);

    const hideConcurrently = await h.store.updateProjectVisibility(
      h.loaded.id,
      { detailsPublic: false },
      {
        ...h.ctx,
        expectedUpdatedAt: pubProject.updatedAt,
        reason: "Concurrent officer hid public story.",
      },
    );
    expect(hideConcurrently.ok).toBe(true);
    const hiddenByOther = (await h.store.getAdminProject(h.loaded.slug))!;
    const afterConcurrentHide = h.renderWith(h.buildProps(hiddenByOther));
    expect(h.hiddenValue(afterConcurrentHide, "_stampState")).toBe("stale");
    expect(h.toolbarPublicHref(afterConcurrentHide)).toBeUndefined();
    expect(h.deleteDisabled(afterConcurrentHide)).toBe(true);

    // 3. Unchanged confirmed synthetic 409 (seeded V2 + router.refresh V2) allows visibility-only retry without Reload instructions.
    resetMount();
    const synthProps = h.buildProps(hiddenByOther);
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async () =>
        Response.json({ error: "project_conflict" }, { status: 409 }),
      ),
    );
    h.changeSection(h.renderWith(synthProps), h.BasicsSection, {
      summary: "Synthetic conflict details saved.",
    });
    h.changeSection(h.renderWith(synthProps), h.VisibilitySection, { detailsPublic: true });
    await h.submitForm(h.renderWith(synthProps));
    const synthV2 = (await h.store.getAdminProject(h.loaded.slug))!;
    // Seeded V2, then confirmed unchanged router.refresh V2.
    h.renderWith(h.buildProps(synthV2));
    const afterSynthRefresh = h.renderWith(h.buildProps(synthV2));
    expect(h.hiddenValue(afterSynthRefresh, "_stampState")).toBe("ready");
    expect(h.submitDisabled(afterSynthRefresh)).toBe(false);
    expect(h.alertText(afterSynthRefresh)).toMatch(/page visibility could not be saved/i);
    expect(h.alertText(afterSynthRefresh)).not.toMatch(/reload/i);
    expect(h.reloadButtons(afterSynthRefresh)).toHaveLength(0);

    // Retry fires ONLY visibility PATCH with saved V2 stamp and zero content POST.
    const updateCallsBeforeRetry = updateSpy.mock.calls.length;
    const { fetchMock: retryPatch, bodies: retryBodies } = h.wireRealPatchFetch();
    await h.submitForm(afterSynthRefresh);
    expect(updateSpy.mock.calls.length).toBe(updateCallsBeforeRetry);
    expect(retryPatch).toHaveBeenCalledTimes(1);
    expect(retryBodies[0]).toEqual({
      id: h.loaded.id,
      expectedUpdatedAt: synthV2.updatedAt,
      detailsPublic: true,
    });
  });

  it("blocks silently overwriting malformed timeline '2027-02-29−1 Mar 2027' on end-only edit until intentionally replaced or cleared", async () => {
    const h = await setupHarness({ multilineObjectives: false, detailsPublic: false });
    const legacy = "2027-02-29−1 Mar 2027";
    const created = await h.store.createProject(
      {
        name: "Malformed timeline project",
        status: "Proposed",
        summary: "Initial.",
        published: false,
      },
      h.ctx,
    );
    if (!created.ok || !created.data.updatedAt) throw new Error("Expected created project");
    const seeded = await h.store.updateProject(
      created.data.id,
      { timeline: legacy },
      { ...h.ctx, expectedUpdatedAt: created.data.updatedAt },
    );
    if (!seeded.ok) throw new Error("Expected seeded timeline");
    const loaded = (await h.store.getAdminProject(created.data.slug))!;
    const props = h.buildProps(loaded);

    // 1. Untouched summary-only edit preserves exact malformed timeline bytes.
    const t0 = h.renderWith(props);
    h.changeSection(t0, h.BasicsSection, { summary: "Updated summary only." });
    const summarySave = await h.submitForm(h.renderWith(props));
    expect(summarySave.prevented).toBe(false);
    expect(summarySave.fields.has("timeline")).toBe(false);
    const afterSummary = (await h.store.getAdminProject(created.data.slug))!;
    expect(afterSummary.details.timeline).toBe(legacy);

    // 2. Changing ONLY End date to 2027-03-02 without replacing/clearing is blocked and never writes 'End date: 2 Mar 2027'.
    resetMount();
    const p2 = h.buildProps(afterSummary);
    h.changeSection(h.renderWith(p2), h.TimelineSection, { endDate: "2027-03-02" });
    const blockedEndOnly = await h.submitForm(h.renderWith(p2));
    expect(blockedEndOnly.prevented).toBe(true);
    expect(blockedEndOnly.fields.has("timeline")).toBe(false);
    const timelineErrors = findNode(h.renderWith(p2), (el) => el.type === h.TimelineSection)?.props
      .errors as Record<string, string>;
    expect(timelineErrors["edit-start"]).toMatch(/start date|replace|clear/i);
    expect((await h.store.getAdminProject(created.data.slug))?.details.timeline).toBe(legacy);

    // 3. Intentional replacement via TimelineSection 'Replace timeline' action allows writing 'End date: 2 Mar 2027'.
    const sectionProps = findNode(h.renderWith(p2), (el) => el.type === h.TimelineSection)!.props;
    const sectionTree = h.TimelineSection(sectionProps as never) as Tree;
    const replaceBtn = findNode(
      sectionTree,
      (el) => el.type === "button" && el.props.children === "Replace timeline",
    );
    expect(replaceBtn).toBeDefined();
    (replaceBtn!.props.onClick as () => void)();
    const replacedSave = await h.submitForm(h.renderWith(p2));
    expect(replacedSave.prevented).toBe(false);
    expect(replacedSave.fields.get("timeline")).toBe("End date: 2 Mar 2027");
    const afterReplace = (await h.store.getAdminProject(created.data.slug))!;
    expect(afterReplace.details.timeline).toBe("End date: 2 Mar 2027");

    // 4. Intentional 'Clear timeline' on 'TBD − pending' writes empty string.
    const tbdSeed = await h.store.updateProject(
      created.data.id,
      { timeline: "TBD − pending" },
      { ...h.ctx, expectedUpdatedAt: afterReplace.updatedAt },
    );
    if (!tbdSeed.ok) throw new Error("Expected TBD seed");
    const tbdLoaded = (await h.store.getAdminProject(created.data.slug))!;
    resetMount();
    const pTbd = h.buildProps(tbdLoaded);
    const tbdSectionProps = findNode(
      h.renderWith(pTbd),
      (el) => el.type === h.TimelineSection,
    )!.props;
    const tbdSectionTree = h.TimelineSection(tbdSectionProps as never) as Tree;
    const clearBtn = findNode(
      tbdSectionTree,
      (el) => el.type === "button" && el.props.children === "Clear timeline",
    );
    expect(clearBtn).toBeDefined();
    (clearBtn!.props.onClick as () => void)();
    const clearedSave = await h.submitForm(h.renderWith(pTbd));
    expect(clearedSave.prevented).toBe(false);
    expect(clearedSave.fields.get("timeline")).toBe("");
    expect((await h.store.getAdminProject(created.data.slug))?.details.timeline).toBe("");

    // 5. Strict correction contract on a locked published project with malformed timeline '2027-02-29−1 Mar 2027'.
    const pubCreated = await h.store.createProject(
      {
        name: "Published malformed timeline project",
        status: "Completed",
        summary: "Initial public.",
        published: false,
      },
      h.ctx,
    );
    if (!pubCreated.ok || !pubCreated.data.updatedAt) throw new Error("Expected published project");
    const pubSeeded = await h.store.updateProject(
      pubCreated.data.id,
      { published: true, timeline: legacy },
      { ...h.ctx, expectedUpdatedAt: pubCreated.data.updatedAt },
    );
    if (!pubSeeded.ok) throw new Error("Expected published timeline seed");
    const pubLoaded = (await h.store.getAdminProject(pubCreated.data.slug))!;
    resetMount();
    const pubProps = h.buildProps(pubLoaded, { published: true, detailsPublic: true });
    const correctBtn = findNode(
      h.renderWith(pubProps),
      (el) => el.type === "button" && el.props.children === "Correct…",
    );
    expect(correctBtn).toBeDefined();
    (correctBtn!.props.onClick as () => void)();
    // Unchanged malformed timeline is refused in strict correction mode.
    h.changeSection(h.renderWith(pubProps), h.BasicsSection, { summary: "Corrected public text." });
    const strictUnchanged = await h.submitForm(h.renderWith(pubProps));
    expect(strictUnchanged.prevented).toBe(true);
    expect(
      (
        findNode(h.renderWith(pubProps), (el) => el.type === h.TimelineSection)?.props
          .errors as Record<string, string>
      )["edit-start"],
    ).toMatch(/start date|replace|clear/i);
    // Partial end-only edit without replacing start is also refused in strict correction mode.
    h.changeSection(h.renderWith(pubProps), h.TimelineSection, { endDate: "2027-03-02" });
    const strictEndOnly = await h.submitForm(h.renderWith(pubProps));
    expect(strictEndOnly.prevented).toBe(true);
    // Providing a valid replacement start date opens ReviewCorrection with the original malformed 'from' value.
    h.changeSection(h.renderWith(pubProps), h.TimelineSection, { startDate: "2027-02-28" });
    const strictFixed = await h.submitForm(h.renderWith(pubProps));
    expect(strictFixed.prevented).toBe(true); // opens review dialog
    const review = findNode(h.renderWith(pubProps), (el) => el.type === "review");
    const changes = review?.props.changes as Array<{ label: string; from: string; to: string }>;
    expect(changes).toContainEqual({
      label: "Start date",
      from: legacy,
      to: "28 Feb 2027 – 2 Mar 2027",
    });
  });

  it("keeps locked saved timeline visible across published Clear and Replace->Cancel, retains draft on Correct, restores on Discard with zero writes, and preserves unrelated and public sections submit semantics", async () => {
    const h = await setupHarness({ multilineObjectives: false, detailsPublic: true });
    const { EditorReadOnlyValue } = await import("@/components/admin/projects/editor/section");
    const legacy = "2027-02-29−1 Mar 2027";
    const pubCreated = await h.store.createProject(
      {
        name: "Published cancel timeline project",
        status: "Completed",
        summary: "Initial public.",
        published: false,
      },
      h.ctx,
    );
    if (!pubCreated.ok || !pubCreated.data.updatedAt) throw new Error("Expected published project");
    const pubSeeded = await h.store.updateProject(
      pubCreated.data.id,
      { published: true, timeline: legacy },
      { ...h.ctx, expectedUpdatedAt: pubCreated.data.updatedAt },
    );
    if (!pubSeeded.ok) throw new Error("Expected published timeline seed");
    const pubLoaded = (await h.store.getAdminProject(pubCreated.data.slug))!;
    const storedBefore = JSON.stringify(pubLoaded);

    const updateSpy = vi.spyOn(h.store, "updateProject");
    const correctSpy = vi.spyOn(h.store, "correctEntity");
    const visibilitySpy = vi.spyOn(h.store, "updateProjectVisibility");
    const fetchSpy = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchSpy);
    const assertZeroWrites = async () => {
      expect(updateSpy).not.toHaveBeenCalled();
      expect(correctSpy).not.toHaveBeenCalled();
      expect(visibilitySpy).not.toHaveBeenCalled();
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(JSON.stringify(await h.store.getAdminProject(pubCreated.data.slug))).toBe(
        storedBefore,
      );
    };

    const readTimeline = (tree: Tree) => {
      const node = findNode(tree, (el) => el.type === h.TimelineSection)!;
      const section = h.TimelineSection(node.props as never) as Tree;
      const fields: Record<string, string> = {};
      let pending = "";
      const visit = (item: unknown) => {
        if (Array.isArray(item)) return item.forEach(visit);
        if (!item || typeof item !== "object" || !("props" in item)) return;
        const el = item as Tree;
        if (el.type === EditorReadOnlyValue && typeof el.props.label === "string") {
          fields[el.props.label] = String(el.props.children || "—");
        }
        if (
          el.type === "p" &&
          el.props.role === "status" &&
          typeof el.props.children === "string"
        ) {
          pending = el.props.children;
        }
        visit(el.props.children);
      };
      visit(section);
      const draft = node.props.draft as EditorDraft;
      const hasAction = (label: string) =>
        Boolean(findNode(section, (el) => el.type === "button" && el.props.children === label));
      return {
        node,
        section,
        draft,
        tuple: [draft.startDate, draft.endDate, draft.unparsedTimeline] as const,
        fields,
        pending,
        actions: [hasAction("Replace timeline"), hasAction("Clear timeline")] as const,
      };
    };
    const clickButton = (root: unknown, label: string) => {
      const btn = findNode(root, (el) => el.type === "button" && el.props.children === label);
      if (!btn) throw new Error(`Expected ${label} button`);
      (btn.props.onClick as () => void)();
    };
    const clickCancel = (tree: Tree) =>
      (findNode(tree, (el) => el.type === "banner")!.props.onCancel as () => void)();
    const runDiscard = (
      props: ReturnType<typeof h.buildProps>,
      choice: "Discard" | "Keep editing",
    ) => {
      clickButton(h.renderWith(props), "Discard");
      const dialog = findNode(
        h.renderWith(props),
        (el) => el.type === "dialog" && el.props.open === true,
      );
      clickButton(dialog?.props.footer, choice);
    };

    const savedFields = { "Saved timeline": legacy, "Start date": "—", "End date": "1 Mar 2027" };
    const savedTuple = ["", "2027-03-01", legacy] as const;

    resetMount();
    const pubProps = h.buildProps(pubLoaded, { published: true, detailsPublic: true });
    const initial = readTimeline(h.renderWith(pubProps));
    expect(initial.fields).toEqual(savedFields);
    expect(initial.pending).toBe("");
    expect(initial.actions).toEqual([false, false]);

    // 1. Correct -> Clear timeline -> Cancel keeps saved raw/dates with concise pending label.
    clickButton(h.renderWith(pubProps), "Correct…");
    clickButton(readTimeline(h.renderWith(pubProps)).section, "Clear timeline");
    clickCancel(h.renderWith(pubProps));
    const clearedLocked = readTimeline(h.renderWith(pubProps));
    expect(clearedLocked.fields).toEqual(savedFields);
    expect(clearedLocked.pending).toBe("Pending timeline clear (not saved).");
    expect(clearedLocked.actions).toEqual([false, false]);
    expect(clearedLocked.tuple).toEqual(["", "", ""]);
    expect((await h.submitForm(h.renderWith(pubProps))).prevented).toBe(true);
    expect(h.alertText(h.renderWith(pubProps))).toContain("Choose Correct…");

    // Re-entering Correct preserves cleared draft & ReviewCorrection diffs against saved raw text.
    clickButton(h.renderWith(pubProps), "Correct…");
    expect(readTimeline(h.renderWith(pubProps)).tuple).toEqual(["", "", ""]);
    expect((await h.submitForm(h.renderWith(pubProps))).prevented).toBe(true);
    expect(
      findNode(h.renderWith(pubProps), (el) => el.type === "review")?.props.changes,
    ).toContainEqual({ label: "Start date", from: legacy, to: "None" });

    // Keep editing preserves pending clear; Discard restores raw text, dates, and actions.
    clickCancel(h.renderWith(pubProps));
    runDiscard(pubProps, "Keep editing");
    expect(readTimeline(h.renderWith(pubProps)).pending).toBe(
      "Pending timeline clear (not saved).",
    );
    runDiscard(pubProps, "Discard");
    const afterClearDiscard = readTimeline(h.renderWith(pubProps));
    expect(afterClearDiscard.tuple).toEqual(savedTuple);
    expect(afterClearDiscard.fields).toEqual(savedFields);
    expect(afterClearDiscard.pending).toBe("");
    clickButton(h.renderWith(pubProps), "Correct…");
    expect(readTimeline(h.renderWith(pubProps)).actions).toEqual([true, true]);
    clickCancel(h.renderWith(pubProps));
    await assertZeroWrites();

    // 2. Replace -> Cancel (both keeping saved end date and editing end date) keeps saved baseline.
    clickButton(h.renderWith(pubProps), "Correct…");
    clickButton(readTimeline(h.renderWith(pubProps)).section, "Replace timeline");
    clickCancel(h.renderWith(pubProps));
    const replacedSame = readTimeline(h.renderWith(pubProps));
    expect(replacedSame.fields).toEqual(savedFields);
    expect(replacedSame.pending).toBe("Pending timeline replacement (not saved).");
    runDiscard(pubProps, "Discard");

    clickButton(h.renderWith(pubProps), "Correct…");
    h.changeSection(h.renderWith(pubProps), h.TimelineSection, { endDate: "2027-03-02" });
    clickButton(readTimeline(h.renderWith(pubProps)).section, "Replace timeline");
    clickCancel(h.renderWith(pubProps));
    const replacedEdited = readTimeline(h.renderWith(pubProps));
    expect(replacedEdited.fields).toEqual(savedFields);
    expect(replacedEdited.pending).toBe("Pending timeline replacement (not saved).");
    expect(replacedEdited.actions).toEqual([false, false]);
    expect((await h.submitForm(h.renderWith(pubProps))).prevented).toBe(true);
    expect(h.alertText(h.renderWith(pubProps))).toContain("Choose Correct…");
    clickButton(h.renderWith(pubProps), "Correct…");
    expect(readTimeline(h.renderWith(pubProps)).tuple).toEqual(["", "2027-03-02", ""]);
    clickCancel(h.renderWith(pubProps));
    runDiscard(pubProps, "Discard");
    expect(readTimeline(h.renderWith(pubProps)).tuple).toEqual(savedTuple);
    expect(readTimeline(h.renderWith(pubProps)).pending).toBe("");
    await assertZeroWrites();

    // 3. Partial date edit without Replace/Clear keeps existing submit validation & direct guard.
    clickButton(h.renderWith(pubProps), "Correct…");
    h.changeSection(h.renderWith(pubProps), h.TimelineSection, { endDate: "2027-03-02" });
    clickCancel(h.renderWith(pubProps));
    const partialLocked = readTimeline(h.renderWith(pubProps));
    expect(partialLocked.fields).toEqual(savedFields);
    expect(partialLocked.pending).toBe("Pending timeline change (not saved).");
    expect((await h.submitForm(h.renderWith(pubProps))).prevented).toBe(true);
    expect(
      (readTimeline(h.renderWith(pubProps)).node.props.errors as Record<string, string>)[
        "edit-start"
      ],
    ).toMatch(/start date|replace|clear/i);
    await h.submitForm(h.renderWith(pubProps), { directAction: true });
    expect(h.alertText(h.renderWith(pubProps))).toContain("Choose Correct…");
    runDiscard(pubProps, "Discard");
    await assertZeroWrites();

    // 4. Public sections regression: no false timeline label, review & discard stay intact.
    resetMount();
    const normalProps = h.buildProps(h.loaded, { published: true, detailsPublic: true });
    clickButton(h.renderWith(normalProps), "Correct…");
    h.changeSection(h.renderWith(normalProps), h.PublicSections, {
      publicSections: { overview: true, results: true, evidence: true, documents: true },
    });
    clickCancel(h.renderWith(normalProps));
    expect(readTimeline(h.renderWith(normalProps)).pending).toBe("");
    expect((await h.submitForm(h.renderWith(normalProps))).prevented).toBe(true);
    expect(h.alertText(h.renderWith(normalProps))).toContain("Choose Correct…");
    clickButton(h.renderWith(normalProps), "Correct…");
    expect((await h.submitForm(h.renderWith(normalProps))).prevented).toBe(true);
    expect(
      findNode(h.renderWith(normalProps), (el) => el.type === "review")?.props.changes,
    ).toContainEqual({
      label: "Public page sections",
      from: "overview: Shown, results: Shown, evidence: Hidden, documents: Shown",
      to: "overview: Shown, results: Shown, evidence: Shown, documents: Shown",
    });
    clickCancel(h.renderWith(normalProps));
    runDiscard(normalProps, "Discard");
    expect(
      (
        findNode(h.renderWith(normalProps), (el) => el.type === h.PublicSections)?.props
          .draft as EditorDraft
      ).publicSections.evidence,
    ).toBe(false);
    await assertZeroWrites();
  });
});
