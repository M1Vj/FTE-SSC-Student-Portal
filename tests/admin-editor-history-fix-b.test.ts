import type { ReactElement } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { EditorDraft } from "@/components/admin/projects/project-editor-helpers";
import type { HistoryPage } from "@/components/admin/ui/history";
import type { DialogStackState } from "@/components/admin/ui/dialogs";

const runtime = vi.hoisted(() => ({
  slots: [] as unknown[],
  index: 0,
  save: vi.fn(),
  history: vi.fn(),
  guard: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/components/admin/ui/admin-identity", () => ({
  useAdminIdentity: () => ({ isSuperAdmin: false }),
}));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useState: (initial: unknown) => {
    const index = runtime.index++;
    if (!(index in runtime.slots))
      runtime.slots[index] = typeof initial === "function" ? initial() : initial;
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
  useLayoutEffect: vi.fn(),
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
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/components/admin/ui", () => ({
  Button: "button",
  CorrectionBanner: "banner",
  Dialog: "dialog",
  ErrorSummary: "errors",
  HistoryButton: "history-button",
  HistoryView: "history-view",
  Popover: "popover",
  ReasonDialog: "reason",
  ReviewCorrection: "review",
  Surface: "surface",
  TextareaField: "textarea",
  DialogStack: "stack",
  Tabs: "tabs",
  useDialogStack: () => ({}),
  usePageTitle: vi.fn(),
  usePopoverClose: vi.fn(),
  useToast: () => vi.fn(),
  useUnsavedChangesGuard: runtime.guard,
}));
vi.mock("@/server/admin/actions/projects", () => ({ updateProjectAction: runtime.save }));
vi.mock("@/server/admin/actions/history", () => ({ loadEntityHistoryPageAction: runtime.history }));
vi.mock("@/components/admin/meetings/meeting-detail-forms", () => ({
  MeetingDetailsForm: "details",
  MeetingAgendaEditor: "agenda",
}));
vi.mock("@/components/admin/meetings/meeting-attendance-panel", () => ({
  MeetingAttendancePanel: "attendance",
}));
import { ProjectEditorClient } from "@/components/admin/projects/project-editor-client";
import { BasicsSection } from "@/components/admin/projects/editor/basics-section";
import { VisibilitySection } from "@/components/admin/projects/editor/visibility-sections";
import { MeetingDetailDialog } from "@/components/admin/meetings/meeting-detail-dialog";

type Tree = ReactElement<{ children?: unknown; [key: string]: unknown }>;
function find(node: unknown, type: unknown): Tree | undefined {
  if (Array.isArray(node)) return node.map((child) => find(child, type)).find(Boolean);
  if (!node || typeof node !== "object" || !("props" in node)) return;
  const element = node as Tree;
  return element.type === type ? element : find(element.props.children, type);
}
const source = {
  name: "Garden Reading Corners",
  slug: "garden-reading-corners",
  status: "Proposed",
  summary: "",
  detailsPublic: false,
  cardMetaPublic: true,
  description: "",
  objectives: [],
  owner: "",
  budgetPlannedCents: null,
  budgetSpentCents: null,
  linkedReceipt: "",
  timeline: "",
  sdgsText: "",
  milestones: [],
  currentStatus: "",
  publicSections: null,
  photos: [],
  documents: [],
};
function editor() {
  runtime.index = 0;
  return ProjectEditorClient({
    project: {
      id: "PROJ-test",
      name: source.name,
      slug: source.slug,
      status: "Proposed",
      published: false,
      version: "2026-10-20T01:00:00Z",
    },
    source,
    committees: [],
    expenses: [],
    records: [],
    coverSrc: "",
    allowCorrections: false,
  });
}
function change(
  tree: unknown,
  patch: Partial<EditorDraft>,
  type: typeof BasicsSection | typeof VisibilitySection = BasicsSection,
) {
  (find(tree, type)!.props.onChange as (patch: Partial<EditorDraft>) => void)(patch);
}
async function submitEditor(tree: unknown) {
  const form = find(tree, "form")!;
  const preventDefault = vi.fn();
  (form.props.onSubmit as (event: unknown) => void)({ preventDefault });
  expect(preventDefault).not.toHaveBeenCalled();
  const fields = new FormData();
  function collect(node: unknown) {
    if (Array.isArray(node)) return node.forEach(collect);
    if (!node || typeof node !== "object" || !("props" in node)) return;
    const element = node as Tree;
    if (element.type === "input" && typeof element.props.name === "string")
      fields.set(element.props.name, String(element.props.value));
    collect(element.props.children);
  }
  collect(form);
  await (form.props.action as (fields: FormData) => Promise<void>)(fields);
}
beforeEach(() => {
  runtime.slots = [];
  runtime.index = 0;
  vi.clearAllMocks();
  runtime.save.mockResolvedValue({
    ok: true,
    mode: "sandbox",
    data: {
      id: "PROJ-test",
      ...source,
      details: {
        description: "",
        owner: "",
        budgetPlannedCents: null,
        budgetSpentCents: null,
        linkedReceipt: "",
        objectives: [],
        sdgs: [],
        milestones: [],
        timeline: "",
      },
    },
  });
  vi.stubGlobal("document", { activeElement: null, querySelector: () => null });
  vi.stubGlobal("HTMLElement", class {});
});
afterEach(() => vi.unstubAllGlobals());
it("successful normalized save adopts persisted fields and turns off the unsaved guard", async () => {
  change(editor(), { name: "  Garden Reading Corners  " });
  const tree = editor();
  expect(runtime.guard).toHaveBeenLastCalledWith(true);
  await submitEditor(tree);
  const saved = editor();
  expect((find(saved, BasicsSection)!.props.draft as EditorDraft).name).toBe(source.name);
  expect(runtime.guard).toHaveBeenLastCalledWith(false);
});
it("successful save preserves draft-only fields", async () => {
  change(editor(), { name: "  Garden Reading Corners  ", tagInput: "unsaved local tag" });
  await submitEditor(editor());
  const draft = find(editor(), BasicsSection)!.props.draft as EditorDraft;
  expect(draft.tagInput).toBe("unsaved local tag");
  expect(draft.name).toBe(source.name);
});
it("visibility PATCH sends only the changed flag", async () => {
  const fetchMock = vi.fn<typeof fetch>(
    async () => new Response('{"saved":true}', { status: 200 }),
  );
  vi.stubGlobal("fetch", fetchMock);
  const draft = editor();
  expect(find(draft, VisibilitySection)!.props.published).toBe(false);
  change(draft, { detailsPublic: true }, VisibilitySection);
  await submitEditor(editor());
  expect(find(editor(), VisibilitySection)!.props).toMatchObject({
    published: false,
    draft: { detailsPublic: true, cardMetaPublic: true },
  });
  expect(runtime.guard).toHaveBeenLastCalledWith(false);
  expect(runtime.save).not.toHaveBeenCalled();
  expect(fetchMock).toHaveBeenCalledOnce();
  expect(fetchMock).toHaveBeenCalledWith(
    "/api/admin/projects",
    expect.objectContaining({ method: "PATCH" }),
  );
  expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
    id: "PROJ-test",
    expectedUpdatedAt: "2026-10-20T01:00:00Z",
    detailsPublic: true,
  });
});
it("meeting History reopens with the ten newest of 25 entries", async () => {
  const events = Array.from({ length: 25 }, (_, i) => ({
    id: String(i),
    label: `Event ${i}`,
    actor: "Council",
    at: "2026-10-20T01:00:00Z",
  }));
  runtime.history.mockImplementation(async (_kind, _id, limit, cursor) => {
    const start = Number(cursor ?? 0);
    return {
      ok: true,
      data: {
        events: events.slice(start, start + limit),
        cursor: start + limit < events.length ? String(start + limit) : null,
      },
    };
  });
  function meeting() {
    runtime.index = 0;
    return MeetingDetailDialog({
      meeting: {
        id: "MTG-test",
        title: "Meeting",
        date: "2026-10-20",
        timeLabel: "",
        location: "",
        meetingType: "Regular",
        agenda: [],
        status: "Upcoming",
        attendance: [],
        updatedAt: "2026-10-20T01:00:00Z",
      },
      officers: [],
      allowCorrections: false,
      onClose: vi.fn(),
    }) as ReactElement<{ stack: DialogStackState }>;
  }
  function open() {
    const header = meeting().props.stack.current!.history as ReactElement<{
      children: ReactElement<{ onOpenHistory: () => void }>[];
    }>;
    const button = header.props.children.find(
      (child) => typeof child.props.onOpenHistory === "function",
    );
    expect(button).toBeDefined();
    button!.props.onOpenHistory();
    const body = meeting().props.stack.current!.body as ReactElement<{
      load: (cursor?: string) => Promise<HistoryPage>;
    }>;
    return body.props.load;
  }
  const load = open();
  const first = await load();
  expect(first.events.map((event) => event.id)).toEqual(
    events.slice(0, 10).map((event) => event.id),
  );
  expect((await load(first.nextCursor!)).events[0]?.id).toBe("10");
  meeting().props.stack.pop();
  const reopened = await open()();
  expect(reopened.events.map((event) => event.id)).toEqual(
    events.slice(0, 10).map((event) => event.id),
  );
});
