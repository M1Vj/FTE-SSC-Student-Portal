import { isValidElement, type ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EventEditorClient } from "@/components/admin/events/event-editor-client";
import { ProjectEditorClient } from "@/components/admin/projects/project-editor-client";
import { NewProjectDialog } from "@/components/admin/projects/list/new-project-dialog";
import { ProjectsExplorer } from "@/components/admin/projects/list/projects-explorer";
import { BasicsSection } from "@/components/admin/projects/editor/basics-section";
import { EditorToolbar } from "@/components/admin/projects/editor/editor-toolbar";
import { CorrectionBanner } from "@/components/admin/ui";
import { NoEventTerms } from "@/components/admin/events/events-load-error";
import { SandboxAdminStore } from "@/server/admin/sandbox-store";
import { sandboxPublicBoardRepository } from "@/domain/sandbox-public-board";
import { VisibilitySection } from "@/components/admin/projects/editor/visibility-sections";
import NewEventPage from "../app/(admin)/admin/events/new/page";

// Render just the editor frame. Invoke its real handlers, leaving the kit and network inert.
const h = vi.hoisted(() => ({
  slots: [] as unknown[],
  index: 0,
  pending: false,
  guard: vi.fn(),
  replace: vi.fn(),
  publish: vi.fn(),
  store: vi.fn(),
  terms: vi.fn(),
  current: vi.fn(),
  refresh: vi.fn(),
  transition: Promise.resolve(),
  effects: [] as (() => void)[],
}));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: h.replace, refresh: h.refresh }),
  useSearchParams: () => new URLSearchParams("q=missing&page=2"),
}));
vi.mock("@/server/admin/actions/events", () => ({ setEventPublishedAction: h.publish }));
vi.mock("@/server/admin/permissions", () => ({ requireAdminSection: vi.fn() }));
vi.mock("@/server/admin/reader", () => ({
  adminReader: { for: () => ({ listTerms: h.terms, getCurrentTerm: h.current }) },
}));
vi.mock("@/server/admin/get-store", () => ({ getAdminStore: h.store }));
vi.mock("@/server/admin/guard", () => ({
  guardMutation: async () => ({ ok: true, data: { actor: "test", requestId: "test" } }),
}));
vi.mock("@/server/admin/revalidate", () => ({ revalidateAfterAdminChange: vi.fn() }));
vi.mock("@/components/admin/public-image-upload", () => ({
  useImageUploads: () => ({ uploading: false, isUploading: () => false }),
}));
vi.mock("@/components/admin/ui", async (original) => ({
  ...(await original<typeof import("@/components/admin/ui")>()),
  usePageTitle: vi.fn(),
  useToast: () => vi.fn(),
  useUnsavedChangesGuard: h.guard,
  useDialogStack: () => ({ stack: [], current: null }),
}));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useMemo: (fn: () => unknown) => fn(),
  useCallback: (fn: unknown) => fn,
  useEffect: (fn: () => void) => h.effects.push(fn),
  useRef: (value: unknown) => (h.slots[h.index++] ??= { current: value }),
  useActionState: (_fn: unknown, initial: unknown) => [initial, vi.fn(), h.pending],
  useTransition: () => [h.pending, (fn: () => Promise<void>) => (h.transition = fn())],
  useState: (initial: unknown) => {
    const index = h.index++;
    if (!(index in h.slots)) h.slots[index] = typeof initial === "function" ? initial() : initial;
    return [
      h.slots[index],
      (next: unknown) => {
        h.slots[index] = typeof next === "function" ? next(h.slots[index]) : next;
      },
    ];
  },
}));

type Element = ReactElement<Record<string, unknown>>;
function nodes(tree: unknown): Element[] {
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  if (!isValidElement<Element["props"]>(tree)) return [];
  return [tree, ...nodes(tree.props.children)];
}
function render(fn: () => unknown) {
  h.index = 0;
  const elements = nodes(fn());
  return (match: (element: Element) => boolean) => elements.find(match)?.props;
}
function click(props?: Element["props"]) {
  (props?.onClick as () => void)();
}

beforeEach(() => {
  vi.clearAllMocks();
  h.slots = [];
  h.effects = [];
  h.pending = false;
  h.store.mockReturnValue({ getAdminSettings: async () => ({ allowCorrections: false }) });
  vi.stubGlobal("window", {
    requestAnimationFrame: vi.fn(),
    innerWidth: 390,
    addEventListener: vi.fn(),
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
  Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
});

function projectView(published = true, id = "PROJ-1", version = "v1", timeline = "") {
  const project = {
    id,
    name: "Library",
    slug: "library",
    status: "Ongoing" as const,
    published,
    version,
  };
  const source = {
    ...project,
    summary: "Original",
    detailsPublic: published,
    cardMetaPublic: true,
    description: "",
    objectives: [],
    owner: "",
    budgetPlannedCents: null,
    budgetSpentCents: null,
    timeline,
    sdgsText: "",
    milestones: [],
    currentStatus: "",
    publicSections: null,
    photos: [],
    documents: [],
  };
  return () =>
    render(() =>
      ProjectEditorClient({
        project,
        source,
        committees: [],
        expenses: [],
        records: [],
        coverSrc: "",
        allowCorrections: true,
      }),
    );
}

describe("officer editing and navigation", () => {
  it("accepts just one project save before pending state renders", () => {
    const view = projectView(false);
    const basics = view()((el) => el.type === BasicsSection)!;
    (basics.onChange as (patch: object) => void)({ summary: "Revised" });
    const submit = view()((el) => el.type === "form")!.onSubmit as (event: object) => void;
    const preventDefault = vi.fn();
    submit({ preventDefault });
    expect(preventDefault).not.toHaveBeenCalled();
    submit({ preventDefault });
    expect(preventDefault).toHaveBeenCalledOnce();
  });
  it("keeps a rename from navigating away with a second visibility write still unresolved", () => {
    const view = projectView(false);
    const basics = () => view()((el) => el.type === BasicsSection)!;
    (basics().onChange as (patch: object) => void)({ slug: "new-address", slugChanged: true });
    const visibility = view()((el) => el.type === VisibilitySection)!;
    (visibility.onChange as (patch: object) => void)({ detailsPublic: true });
    const preventDefault = vi.fn();
    (view()((el) => el.type === "form")!.onSubmit as (event: object) => void)({ preventDefault });
    expect(preventDefault).toHaveBeenCalledOnce();
    expect(view()((el) => el.props.children === "Save changes")?.disabled).toBe(true);
    click(view()((el) => el.props.children === "Restore saved address"));
    expect(basics().draft).toMatchObject({ slug: "library", detailsPublic: true });
    expect(view()((el) => el.props.children === "Save changes")?.disabled).toBe(false);
  });

  it("keeps a paused correction separate from visibility changes until resumed or discarded", () => {
    const view = projectView();
    click(view()((el) => el.props.children === "Correct…"));
    const basics = () => view()((el) => el.type === BasicsSection)!;
    (basics().onChange as (edit: object) => void)({ summary: "Changed" });
    (view()((el) => el.type === CorrectionBanner)!.onCancel as () => void)();
    const dialog = () => view()((el) => el.props.title === "Discard your changes?")!;
    expect(basics().locked).toBe(true);
    expect(view()((el) => el.props.children === "Save changes")).toBeUndefined();
    click(view()((el) => el.props.children === "Resume correction"));
    expect(basics().locked).toBe(false);
    expect(basics().draft).toMatchObject({ summary: "Changed" });
    expect(h.guard).toHaveBeenLastCalledWith(true);
    (view()((el) => el.type === CorrectionBanner)!.onCancel as () => void)();
    click(view()((el) => el.props.children === "Discard"));
    expect(dialog().open).toBe(true);
    click(nodes(dialog().footer).find((el) => el.props.children === "Discard")?.props);
    expect(basics().locked).toBe(true);
    expect(basics().draft).toMatchObject({ summary: "Original" });
    expect(h.guard).toHaveBeenLastCalledWith(false);
  });

  it("reopens a collapsed invalid address so the error target can receive focus", () => {
    const view = projectView(false);
    const basics = () => view()((el) => el.type === BasicsSection)!;
    (basics().onChange as (patch: object) => void)({
      slug: "bad url",
      slugChanged: true,
      showSlugField: false,
    });
    const preventDefault = vi.fn();
    (view()((el) => el.type === "form")!.onSubmit as (event: object) => void)({ preventDefault });
    expect(preventDefault).toHaveBeenCalledOnce();
    expect(basics().draft).toMatchObject({ showSlugField: true });
    expect(basics().errors).toHaveProperty("edit-slug");
  });

  it("guards a new draft during navigation and freezes its submitted fields while creating", () => {
    const view = () => render(() => NewProjectDialog({ open: true, onOpenChange: vi.fn() }));
    const name = () => view()((el) => el.props.id === "new-project-name")!;
    (name().onChange as (e: object) => void)({ currentTarget: { value: "Library" } });
    const status = view()((el) => el.props.id === "new-project-status")!;
    (status.onChange as (e: object) => void)({ currentTarget: { value: "Ongoing" } });
    const submit = view()((el) => el.props.id === "new-project-form")!.onSubmit as (
      e: object,
    ) => void;
    const preventDefault = vi.fn();
    submit({ preventDefault });
    expect(preventDefault).not.toHaveBeenCalled();
    submit({ preventDefault });
    expect(preventDefault).toHaveBeenCalledOnce();
    h.pending = true;
    expect(name().disabled).toBe(true);
    expect(h.guard).toHaveBeenLastCalledWith(true);
    expect(view()((el) => el.props.id === "new-project-form")?.["aria-busy"]).toBe(true);
    h.pending = false;
    expect(name()).toMatchObject({ value: "Library", disabled: false });
  });

  it("publishes only a confirmed clean draft with one versioned action and no content rewrite", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-21T00:00:00Z"));
    const store = new SandboxAdminStore();
    const created = await store.createProject(
      {
        name: "Library",
        slug: "library",
        summary: "Original",
        status: "Ongoing",
        published: false,
      },
      { actor: "test", requestId: "test" },
    );
    if (!created.ok || !created.data.updatedAt) throw new Error("Expected draft");
    const draft = created.data;
    async function visible() {
      const board = await sandboxPublicBoardRepository.getPublicBoard();
      if (board.state !== "ready") throw new Error("Expected a ready board");
      return board.publication.projects.some((project) => project.id === draft.id);
    }
    expect(await visible()).toBe(false);
    const update = vi.spyOn(store, "updateProject");
    h.store.mockReturnValue(store);
    const view = projectView(false, draft.id, draft.updatedAt);
    const publish = () => view()((el) => el.props.children === "Publish project");
    const edit = (summary: string) =>
      (view()((el) => el.type === BasicsSection)!.onChange as (patch: object) => void)({ summary });
    edit("Changed");
    expect(publish()?.disabled).toBe(true);
    edit("Original");
    expect(publish()?.disabled).toBe(false);
    click(publish());
    expect(update).not.toHaveBeenCalled();
    const dialog = view()((el) => el.props.title === "Publish this project?")!;
    const confirm = nodes(dialog.footer).find((el) => el.props.children === "Publish project")!
      .props.onClick as () => Promise<void>;
    await Promise.all([confirm(), confirm()]);
    expect(update).toHaveBeenCalledOnce();
    expect(update).toHaveBeenCalledWith(
      draft.id,
      { published: true },
      expect.objectContaining({ expectedUpdatedAt: draft.updatedAt }),
    );
    expect(await store.getAdminProject(draft.slug)).toMatchObject({
      published: true,
      summary: "Original",
    });
    expect(view()((el) => el.type === EditorToolbar)?.published).toBe(true);
    expect(publish()).toBeUndefined();
    expect(h.refresh).toHaveBeenCalledOnce();
    expect(await visible()).toBe(true);
  });

  it("requires a reload when publication could not be confirmed", async () => {
    h.store.mockReturnValue({ updateProject: vi.fn().mockRejectedValue(new Error("offline")) });
    const view = projectView(false, "PROJ-1", "2026-10-21T00:00:00.000Z");
    const publish = () => view()((el) => el.props.children === "Publish project");
    click(publish());
    const dialog = view()((el) => el.props.title === "Publish this project?")!;
    const confirm = nodes(dialog.footer).find((el) => el.props.children === "Publish project")!
      .props.onClick as () => Promise<void>;
    await confirm();
    expect(publish()?.disabled).toBe(true);
    expect(view()((el) => el.type === EditorToolbar)?.publicationPending).toBe(true);
    expect(view()((el) => el.props.children === "Reload")).toBeDefined();
  });

  it("lets an officer hide a story without rewriting the locked legacy dates", () => {
    const view = projectView(true, "PROJ-1", "v1", "2027-02-29−1 Mar 2027");
    const visibility = view()((el) => el.type === VisibilitySection)!;
    (visibility.onChange as (patch: object) => void)({ detailsPublic: false });
    const reason = view()((el) => el.props.id === "edit-visibility-reason")!;
    (reason.onChange as (event: object) => void)({
      currentTarget: { value: "Pending verification." },
    });
    const preventDefault = vi.fn();
    (view()((el) => el.type === "form")!.onSubmit as (event: object) => void)({ preventDefault });
    expect(preventDefault).not.toHaveBeenCalled();
  });

  it("requires a term choice when lookup fails and offers recovery with no terms", async () => {
    h.current.mockRejectedValue(new Error("Unavailable"));
    h.terms.mockResolvedValue([{ id: "old", publicationStatus: "archived" }, { id: "new" }]);
    expect((await NewEventPage()).props.currentTermId).toBe("");
    h.terms.mockResolvedValue([{ id: "old" }, { id: "new", isCurrent: true, isPublished: true }]);
    expect((await NewEventPage()).props.currentTermId).toBe("new");
    h.terms.mockResolvedValue([]);
    expect((await NewEventPage()).type).toBe(NoEventTerms);
    const empty = render(NoEventTerms);
    click(empty((el) => el.props.children === "Check again"));
    expect(h.refresh).toHaveBeenCalledOnce();
    expect(empty((el) => el.props.href === "/admin/events")).toBeDefined();
  });

  it("blocks stale publication and deletion after a conflict, including a retained callback", async () => {
    const event = {
      id: "EVT-1",
      title: "Library week",
      slug: "library-week",
      termId: "term",
      location: "Library",
      date: "2026-11-01",
      summary: "Reading",
      article: [],
      images: [],
      imageDescription: "",
      cover: "",
      published: false,
      updatedAt: "v1",
    };
    const view = () =>
      render(() =>
        EventEditorClient({
          event,
          currentTermId: "term",
          terms: [],
          allowCorrections: true,
        }),
      );
    const publish = () => view()((el) => el.props.children === "Publish event");
    const original = publish();
    expect(original?.disabled).toBe(false);
    h.publish.mockResolvedValue({
      ok: false,
      error: { code: "conflict", message: "Reload and review." },
    });
    click(original);
    await h.transition;
    expect(publish()?.disabled).toBe(true);
    expect(view()((el) => el.props.returnHref === "/admin/events")?.disabled).toBe(true);
    expect(view()((el) => el.type === EditorToolbar)?.publicationPending).toBe(true);
    expect(view()((el) => el.props.children === "All saved")).toBeUndefined();
    click(original);
    await h.transition;
    expect(h.publish).toHaveBeenCalledTimes(1);
  });

  it("returns keyboard focus to search before removing the last project filter", () => {
    const inner = ProjectsExplorer({ projects: [] }).props.children;
    const focus = vi.fn();
    const list = { querySelector: () => ({ focus }) };
    const listView = () => render(() => inner.type(inner.props));
    listView();
    h.effects.forEach((effect) => effect());
    const view = listView();
    const empty = view((el) => !!el.props.emptyState)?.emptyState;
    const clear = nodes(empty).find((el) => el.props.children === "Clear filters")!;
    const clearFilters = clear.props.onClick as (e: object) => void;
    clearFilters({ detail: 0, currentTarget: { closest: () => list } });
    expect(focus).toHaveBeenCalledOnce();
    expect(h.replace).toHaveBeenCalledWith("/admin/projects", { scroll: false });
    clearFilters({ detail: 1 });
    expect(focus).toHaveBeenCalledOnce();
  });
});
