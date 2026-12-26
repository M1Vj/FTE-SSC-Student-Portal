import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import type { AdminMeeting, AdminOfficer } from "@/domain/admin-data";
import type { DeletionApproval } from "@/domain/deletion-approvals";
import type { TrashItem } from "@/server/admin/trash-types";

// Retain component state between callbacks. The real dialogs and server writes
// are outside this Node test, as in meeting-draft-version.test.ts.
const runtime = vi.hoisted(() => ({
  slots: [] as unknown[],
  index: 0,
  decide: vi.fn(),
  reconcile: vi.fn(),
  list: vi.fn(),
  purge: vi.fn(),
  more: vi.fn(),
  refresh: vi.fn(),
  restore: vi.fn(),
  notify: vi.fn(),
  show: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useState: (initial: unknown) => {
    const i = runtime.index++;
    if (!(i in runtime.slots))
      runtime.slots[i] = typeof initial === "function" ? initial() : initial;
    return [
      runtime.slots[i],
      (next: unknown) => {
        runtime.slots[i] = typeof next === "function" ? next(runtime.slots[i]) : next;
      },
    ];
  },
  useRef: (initial: unknown) => (runtime.slots[runtime.index++] ??= { current: initial }),
  useMemo: (fn: () => unknown) => fn(),
  useActionState: () => [null, vi.fn(), false],
  useCallback: (fn: unknown) => fn,
  useEffect: vi.fn(),
  useLayoutEffect: vi.fn(),
  useId: () => "test-id",
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: runtime.refresh }) }));
vi.mock("@/components/admin/ui/admin-identity", async (original) => ({
  ...(await original<typeof import("@/components/admin/ui/admin-identity")>()),
  useAdminIdentity: () => ({ isSuperAdmin: true }),
}));
vi.mock("@/components/admin/ui/dialogs", async (original) => ({
  ...(await original<typeof import("@/components/admin/ui/dialogs")>()),
  useDialogSubview: () => ({ show: runtime.show, back: vi.fn() }),
}));
vi.mock("@/components/admin/ui/toast", async (original) => ({
  ...(await original<typeof import("@/components/admin/ui/toast")>()),
  useToast: () => runtime.notify,
}));
vi.mock("@/components/admin/ui", async (original) => ({
  ...(await original<typeof import("@/components/admin/ui")>()),
  useUnsavedChangesGuard: vi.fn(),
  usePageTitle: vi.fn(),
  useToast: () => vi.fn(),
}));
vi.mock("@/server/admin/actions/deletion-approvals", () => ({
  decideDeletionAction: runtime.decide,
  reconcileDeletionAction: runtime.reconcile,
  listDeletionApprovals: runtime.list,
}));
vi.mock("@/server/admin/actions/trash", () => ({
  listTrash: runtime.more,
  purgeTrashAction: runtime.purge,
  restoreTrashAction: runtime.restore,
}));

import { OfficerSheet } from "@/components/admin/officers/officer-sheet";
import { MeetingDetailDialog } from "@/components/admin/meetings/meeting-detail-dialog";
import { MeetingAgendaEditor } from "@/components/admin/meetings/meeting-detail-forms";
import { MeetingAttendancePanel } from "@/components/admin/meetings/meeting-attendance-panel";
import { ApprovalsClient } from "@/components/admin/approvals/approvals-client";
import { ApprovalCard } from "@/components/admin/approvals/approval-card";
import { TrashClient } from "@/components/admin/trash/trash-client";
import { PermanentDeleteButton } from "@/components/admin/ui/permanent-delete-button";

type Tree = ReactElement<Record<string, unknown>>;
function render<T>(component: () => T) {
  runtime.index = 0;
  return component();
}
function nodes(tree: unknown): Tree[] {
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  if (!tree || typeof tree !== "object" || !("props" in tree)) return [];
  const element = tree as Tree;
  return [element, ...nodes(element.props.children)];
}
function control(tree: unknown, text: string) {
  const button = nodes(tree).find(({ props }) => props.children === text);
  if (!button) throw new Error(`Missing control: ${text}`);
  return button.props as { onClick: () => void; disabled?: boolean };
}
beforeEach(() => {
  vi.clearAllMocks();
  runtime.slots = [];
  vi.stubGlobal("requestAnimationFrame", vi.fn());
  vi.stubGlobal("document", { querySelector: () => null, activeElement: null });
  vi.stubGlobal("HTMLElement", class {});
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const meeting: AdminMeeting = {
  id: "meeting",
  title: "Session",
  status: "Held",
  date: "2026-10-10",
  timeLabel: "",
  location: "",
  meetingType: "Regular",
  agenda: [],
  updatedAt: "2026-10-10T00:00:00Z",
  attendance: [{ officerId: "a", name: "Member", status: "Late" }],
};

it("keeps a former-officer reason after Back and guards both deletion and closing", () => {
  const onClose = vi.fn();
  const sheet = () =>
    render(() =>
      OfficerSheet({
        officer: { id: "a", name: "Member", active: true } as AdminOfficer,
        meetings: [],
        canViewMeetings: false,
        committees: [],
        positions: [],
        lastStatusChange: null,
        onStatusChange: vi.fn(),
        onClose,
      })!,
    );
  const current = () => sheet().props.stack.current;
  const mark = () =>
    (nodes(current().footer).find((n) => n.props.onMarkFormer)!.props.onMarkFormer as () => void)();
  mark();
  current().body.props.onReasonChange("The term has ended.");
  sheet().props.stack.pop();
  expect(current().id).toBe("detail");
  expect(nodes(current().history).find((n) => n.props.target)?.props.disabled).toBe(true);
  sheet().props.onOpenChange(false);
  expect(onClose).not.toHaveBeenCalled();
  expect(current().id).toBe("discard");
  control(current().footer, "Keep editing").onClick();
  mark();
  expect(current().body.props.reason).toBe("The term has ended.");
});

it("blocks meeting deletion for hidden drafts and prevents discard during a save", () => {
  const onClose = vi.fn();
  const detail = () =>
    render(() =>
      MeetingDetailDialog({
        meeting: { ...meeting, status: "Upcoming" },
        officers: [],
        allowCorrections: false,
        onClose,
      }),
    );
  const view = () => detail().props.stack.current;
  const form = nodes(view().body).find((n) => n.props.items)!.props.items as {
    content: ReactElement<{ onDirtyChange: (dirty: boolean, pending: boolean) => void }>;
  }[];
  const change = form[0].content.props.onDirtyChange;
  change(true, false);
  expect(nodes(view().history).find((n) => n.props.target)?.props.disabled).toBe(true);
  change(true, true);
  detail().props.onOpenChange(false);
  expect(view().id).toBe("detail");
  expect(onClose).not.toHaveBeenCalled();
  change(true, false);
  detail().props.onOpenChange(false);
  expect(view().id).toBe("discard");
});

it("does not block deletion for an unchanged agenda with server keys in a different order", () => {
  const form = render(() =>
    MeetingAgendaEditor({
      meeting: { ...meeting, status: "Upcoming", agenda: [{ label: "Budget", time: "16:00" }] },
    }),
  );
  expect(nodes(form).find((n) => n.props.formId === "meeting-agenda-form")!.props.dirty).toBe(
    false,
  );
});

it("never treats a repeated correction Cancel as consent to discard", () => {
  const panel = () =>
    render(() =>
      MeetingAttendancePanel({
        meeting,
        officers: [{ id: "a", name: "Member", position: "Member", committee: "" }],
        version: meeting.updatedAt!,
        correctionAllowed: true,
        onSaved: vi.fn(),
      }),
    );
  control(panel(), "Correct attendance…").onClick();
  const present = nodes(panel()).find((n) => n.props.id === "meeting-attendance-a-Present")!;
  (present.props.onClick as () => void)();
  const cancel = () =>
    (nodes(panel()).find((n) => n.props.onCancel)?.props.onCancel as (() => void) | undefined)?.();
  cancel();
  cancel();
  control(panel(), "Keep editing").onClick();
  expect(nodes(panel()).some((n) => n.props["data-staged"] === "true")).toBe(true);
  cancel();
  control(panel(), "Discard draft").onClick();
  expect(nodes(panel()).some((n) => n.props["data-staged"] === "true")).toBe(false);
});

const request: DeletionApproval = {
  id: "approval",
  target: { kind: "officer", id: "a", label: "Member" },
  termId: "old",
  status: "pending",
  requestedAt: "2026-10-10T00:00:00Z",
  requestedBy: "Admin",
  reason: "Duplicate",
};
function decisions() {
  const tree = render(() => ApprovalsClient({ initialRequests: [request] }));
  const card = nodes(tree).find((n) => n.type === ApprovalCard);
  const dialog = nodes(tree).find((n) => n.props.onConfirm);
  return {
    open: card?.props.onDecision as (item: DeletionApproval, action: string) => void,
    dialog: dialog?.props as {
      open: boolean;
      error?: string;
      onConfirm: (name: string, note?: string, disposition?: string) => Promise<void>;
    },
    key: dialog?.key,
    messages: nodes(tree)
      .filter((n) => n.props.role === "alert" || n.props.role === "status")
      .map((n) => n.props.children)
      .join(" "),
  };
}
it("retains the decline dialog and its note on validation failure", async () => {
  runtime.decide.mockResolvedValue({
    ok: false,
    error: { code: "invalid_input", message: "Use one line." },
  });
  runtime.list.mockResolvedValue({ ok: true, data: [request] });
  decisions().open(request, "decline");
  const key = decisions().key;
  await decisions().dialog.onConfirm("", "Please revise.");
  expect(decisions().key).toBe(key);
  expect(decisions().dialog.open).toBe(true);
  expect(decisions().dialog.error).toBe("Use one line.");
});
it("keeps a rejected reconciliation mounted, then rereads the queue on success", async () => {
  runtime.reconcile
    .mockResolvedValueOnce({
      ok: false,
      error: { code: "invalid_input", message: "Edit your note." },
    })
    .mockResolvedValueOnce({ ok: true, data: { id: request.id } });
  runtime.list.mockResolvedValue({ ok: true, data: [] });
  decisions().open({ ...request, status: "processing", canReconcile: true }, "reconcile");
  const key = decisions().key;
  await decisions().dialog.onConfirm("Member", "Invalid", "unresolved");
  expect(decisions().key).toBe(key);
  expect(decisions().dialog.open).toBe(true);
  expect(decisions().dialog.error).toBe("Edit your note.");
  await decisions().dialog.onConfirm("Member", "Corrected", "unresolved");
  expect(runtime.list).toHaveBeenCalledTimes(1);
  expect(decisions().dialog.open).toBe(false);
});
it("surfaces incomplete storage cleanup even if the approval list cannot refresh", async () => {
  runtime.decide.mockResolvedValue({
    ok: true,
    data: { id: request.id, storageCleanupIncomplete: true },
  });
  runtime.list.mockRejectedValue(new Error("offline"));
  decisions().open(request, "approve");
  await decisions().dialog.onConfirm("Member");
  expect(decisions().messages).toMatch(/files|storage/i);
  expect(decisions().open).toBeUndefined();
});
it("does not open another term's same-ID officer as a reconciliation source", () => {
  const card = ApprovalCard({
    request: { ...request, status: "processing", canReconcile: true },
    busy: false,
    onDecision: vi.fn(),
  });
  expect(nodes(card).some((n) => String(n.props.href).includes("id=a"))).toBe(false);
});

const item = {
  id: "trash-1",
  label: "Member",
  kind: "officer",
  reason: "Duplicate",
  actor: "Admin",
  deletedAt: "2026-10-10T00:00:00Z",
  termId: "old",
  status: "trashed",
} as TrashItem;
it("loads older trash for search and retains the current list on a failed read", async () => {
  const initialItems = Array.from({ length: 200 }, (_, i) => ({ ...item, id: String(i) }));
  const trash = () => render(() => TrashClient({ initialItems }));
  runtime.more
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce([initialItems[199], { ...item, id: "older" }]);
  await control(trash(), "Load more items").onClick();
  expect(nodes(trash()).filter((n) => n.props.item)).toHaveLength(200);
  await control(trash(), "Load more items").onClick();
  expect(runtime.more).toHaveBeenCalledWith({ offset: 199, limit: 200 });
  expect(nodes(trash()).filter((n) => n.props.item)).toHaveLength(201);
});

it("gives a failed initial Trash read a page retry", () => {
  const failed = render(() => TrashClient({ initialItems: null }));
  expect(failed.props.onRetry).toBeTypeOf("function");
  failed.props.onRetry();
  expect(runtime.refresh).toHaveBeenCalledTimes(1);
});

it("drops an older Trash page that arrives after a fresh list", async () => {
  let initialItems = Array.from({ length: 200 }, (_, i) => ({ ...item, id: String(i) }));
  const trash = () => render(() => TrashClient({ initialItems }));
  let done!: (items: TrashItem[]) => void;
  runtime.more.mockReturnValueOnce(
    new Promise<TrashItem[]>((resolve) => {
      done = resolve;
    }),
  );
  const loading = control(trash(), "Load more items").onClick();
  initialItems = [item];
  trash();
  done([
    { ...item, id: "199" },
    { ...item, id: "stale" },
  ]);
  await loading;
  expect(
    nodes(trash())
      .filter((n) => n.props.item)
      .map((n) => n.props.item),
  ).toEqual([item]);
});

it("reports skipped links, unavailable files and pending storage when Undo partially restores", async () => {
  const trigger = render(() => PermanentDeleteButton({ target: request.target }));
  const button = nodes(trigger).find((n) => n.props["aria-label"] === "Delete")!;
  (button.props.onClick as () => void)();
  runtime.show.mock.calls[0][0].body.props.onSuccess(false, "trash-1");
  runtime.restore.mockResolvedValue({
    ok: true,
    data: {
      trashId: "trash-1",
      skippedLinks: [{}],
      unavailableFiles: 2,
      storageCleanupIncomplete: true,
    },
  });
  await runtime.notify.mock.calls[0][1].action.onAction();
  await vi.dynamicImportSettled();
  expect(runtime.restore).toHaveBeenCalledWith("trash-1");
  expect(runtime.notify).toHaveBeenLastCalledWith(
    expect.stringMatching(/^“Member” restored\. Some links.*2 files.*still being moved back/),
    { tone: "warning" },
  );
});

function trashDialog(operation: "empty" | "purge") {
  const initialItems = [item];
  const trash = () => render(() => TrashClient({ initialItems }));
  if (operation === "empty") {
    const search = nodes(trash()).find((n) => n.props.search)!.props.search as {
      onChange: (query: string) => void;
    };
    search.onChange("no matches");
    expect(nodes(trash()).some((n) => n.props.item)).toBe(false);
    const toolbar = nodes(trash()).find((n) => n.props.secondaryActions)!;
    (toolbar.props.secondaryActions as { onSelect: () => void }[])[0].onSelect();
  } else (nodes(trash()).find((n) => n.props.onPurge)!.props.onPurge as () => void)();
  const dialog = nodes(trash()).find((n) => n.props.onDone)!;
  runtime.slots = [];
  return () => render(() => (dialog.type as (props: Tree["props"]) => Tree)(dialog.props));
}
it("states global Empty Trash scope even with a narrowed list", () => {
  const dialog = trashDialog("empty");
  expect(
    nodes(dialog()).some((n) => String(n.props.children).includes("hidden by search or filters")),
  ).toBe(true);
});

it("locks an uncertain purge until review without exposing thrown transport errors", async () => {
  const dialog = trashDialog("purge");
  const input = nodes(dialog()).find((n) => n.type === "input")!;
  (input.props.onChange as (event: unknown) => void)({ target: { value: "Member" } });
  runtime.purge.mockRejectedValueOnce(new Error("private transport detail"));
  const submit = () =>
    (
      nodes(dialog()).find((n) => n.type === "form")!.props.onSubmit as (
        event: unknown,
      ) => Promise<void>
    )({ preventDefault: vi.fn() });
  await submit();
  await submit();
  expect(runtime.purge).toHaveBeenCalledTimes(1);
  expect(runtime.refresh).toHaveBeenCalledTimes(1);
  expect(nodes(dialog()).find((n) => n.props.role === "alert")!.props.children).toMatch(
    /could not be confirmed/,
  );
});
