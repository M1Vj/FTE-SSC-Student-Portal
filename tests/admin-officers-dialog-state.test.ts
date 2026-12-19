import type { ReactElement } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import type { AdminOfficer } from "@/domain/admin-data";
import type { DialogStackState, DialogStackView } from "@/components/admin/ui/dialogs";
import type { OfficerStatusChange } from "@/components/admin/officers/officer-status-controls";

// Models hook state/callback identity and inspects real view props. Browser
// tests own DOM focus, mounting, scroll restoration and native modal semantics.
const runtime = vi.hoisted(() => ({
  slots: [] as unknown[],
  index: 0,
  views: [] as DialogStackView[],
  history: vi.fn(),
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
  useEffect: vi.fn(),
  useCallback: (callback: unknown, deps: unknown[]) => {
    const index = runtime.index++;
    const old = runtime.slots[index] as { callback: unknown; deps: unknown[] } | undefined;
    if (!old || deps.some((dep, i) => !Object.is(dep, old.deps[i])))
      runtime.slots[index] = { callback, deps };
    return (runtime.slots[index] as { callback: unknown }).callback;
  },
}));
vi.mock("@/components/admin/ui", () => ({
  Button: "button",
  DialogStack: "stack",
  Sheet: "sheet",
  EmptyState: "empty",
  FormActions: "actions",
  GuardedLink: "link",
  HistoryButton: "history-button",
  HistoryView: "history-view",
  StatusChip: "chip",
  HelpTip: "help",
  useUnsavedChangesGuard: vi.fn(),
  useDialogStack: (initial: DialogStackView | null) => {
    if (!runtime.views.length && initial) runtime.views = [initial];
    return {
      stack: runtime.views,
      current: runtime.views.at(-1) ?? null,
      depth: runtime.views.length,
      push: (view: DialogStackView) => {
        runtime.views = [...runtime.views, view];
      },
      pop: () => {
        if (runtime.views.length > 1) runtime.views = runtime.views.slice(0, -1);
      },
      reset: (view?: DialogStackView | null) => {
        runtime.views = view ? [view] : [];
      },
    };
  },
}));
vi.mock("@/server/admin/actions/history", () => ({ loadEntityHistoryPageAction: runtime.history }));
vi.mock("@/components/admin/officers/officer-editor-form", () => ({
  OfficerEditorForm: "editor",
  OfficerFormActions: "actions",
}));
vi.mock("@/components/admin/officers/officer-photo", () => ({ OfficerPhoto: "photo" }));
vi.mock("@/components/admin/officers/officer-status-controls", () => ({
  OfficerStatusButtons: "status-buttons",
  OfficerStatusReasonForm: "reason-form",
}));
if (process.env.OFF_SHEET_SOURCE) {
  const directory = process.env.OFF_SHEET_SOURCE.slice(
    0,
    process.env.OFF_SHEET_SOURCE.lastIndexOf("/"),
  );
  vi.doMock(`${directory}/officer-editor-dialog.tsx`, () => ({
    OfficerEditorDialog: "editor-dialog",
  }));
  vi.doMock(`${directory}/officer-status-controls.tsx`, () => ({
    OfficerStatusForm: "status-form",
  }));
}

const { OfficerSheet } = await import(
  process.env.OFF_SHEET_SOURCE ?? "../src/components/admin/officers/officer-sheet"
);
const officer: AdminOfficer = {
  id: "OFF-test",
  name: "Test officer",
  position: "Member",
  committee: "Executive",
  officeHours: "",
  active: true,
  sortOrder: 1,
  present: 0,
  late: 0,
  excused: 0,
  unexcused: 0,
  attended: 0,
  total: 0,
  percentage: 0,
};
let lastChange: OfficerStatusChange | null = null;
function render(canViewMeetings = true) {
  runtime.index = 0;
  return OfficerSheet({
    officer,
    meetings: [],
    canViewMeetings,
    committees: ["Executive"],
    positions: ["Member"],
    lastStatusChange: lastChange,
    onStatusChange: (change: OfficerStatusChange | null) => {
      lastChange = change;
    },
    onClose: vi.fn(),
  }) as ReactElement<{ stack: DialogStackState }>;
}
function body<T>(element: ReactElement<{ stack: DialogStackState }>) {
  return element.props.stack.current!.body as ReactElement<T>;
}
beforeEach(() => {
  runtime.index = 0;
  runtime.slots = [];
  runtime.views = [];
  lastChange = null;
  runtime.history
    .mockReset()
    .mockResolvedValue({ ok: true, data: { events: [], hasOlder: false, cursor: null } });
});

it("reason and footer read changed state, pending Back is ignored and Back keeps the reason", () => {
  render();
  runtime.views.push({ id: "status", title: "Status", body: null });
  const first = body<{
    onReasonChange: (value: string) => void;
    onPendingChange: (value: boolean) => void;
  }>(render());
  first.props.onReasonChange("A completed council term.");
  first.props.onPendingChange(true);
  let element = render();
  expect(body<{ reason: string }>(element).props.reason).toBe("A completed council term.");
  const actions = element.props.stack.current!.footer as ReactElement<{
    saving: boolean;
    secondary: ReactElement<{ disabled: boolean }>;
    children: ReactElement<{ loading: boolean }>;
  }>;
  expect(actions.props.saving).toBe(true);
  expect(actions.props.secondary.props.disabled).toBe(true);
  expect(actions.props.children.props.loading).toBe(true);
  element.props.stack.pop();
  expect(runtime.views.at(-1)?.id).toBe("status");
  first.props.onPendingChange(false);
  element = render();
  element.props.stack.pop();
  expect(runtime.views.at(-1)?.id).toBe("detail");
  runtime.views.push({ id: "status", title: "Status", body: null });
  expect(body<{ reason: string }>(render()).props.reason).toBe("A completed council term.");
});

it("status success renders returned officer and live Undo metadata", () => {
  render();
  runtime.views.push({ id: "status", title: "Status", body: null });
  body<{ onSubmitted: (officer: AdminOfficer) => void }>(render()).props.onSubmitted({
    ...officer,
    active: false,
  });
  const element = render();
  expect(element.props.stack.current!.id).toBe("detail");
  expect(body<{ officer: AdminOfficer }>(element).props.officer.active).toBe(false);
  const footer = element.props.stack.current!.footer as ReactElement<{ children: ReactElement[] }>;
  const status = footer.props.children[0] as ReactElement<{
    officer: AdminOfficer;
    lastChange: OfficerStatusChange;
  }>;
  expect(status.props.officer.active).toBe(false);
  expect(status.props.lastChange).toEqual({ officerId: officer.id, active: false, canUndo: true });
  expect((footer.props.children.at(-1) as ReactElement<{ variant: string }>).props.variant).toBe(
    "primary",
  );
});

it("uses a stable loader and threads the ten-event server cursor; a failed load stays an error", async () => {
  render();
  runtime.views.push({ id: "history", title: "History", body: null });
  const load = body<{ load: (cursor?: string | null) => Promise<{ nextCursor: string | null }> }>(
    render(),
  ).props.load;
  expect(body<{ load: unknown }>(render()).props.load).toBe(load);
  runtime.history.mockResolvedValueOnce({
    ok: true,
    data: { events: [], hasOlder: true, cursor: "next-OFF" },
  });
  expect((await load()).nextCursor).toBe("next-OFF");
  await load("next-OFF");
  expect(runtime.history.mock.calls).toEqual([
    ["officer", officer.id, 10, undefined],
    ["officer", officer.id, 10, "next-OFF"],
  ]);
  runtime.history.mockResolvedValueOnce({ ok: false, error: { message: "Unavailable" } });
  await expect(load()).rejects.toThrow("Unavailable");
});

it("omits the Meetings link without authorized Meetings access", () => {
  function hrefs(node: unknown): string[] {
    if (Array.isArray(node)) return node.flatMap(hrefs);
    if (!node || typeof node !== "object" || !("props" in node)) return [];
    const props = (node as ReactElement<{ href?: string; children?: unknown }>).props;
    return [...(props.href ? [props.href] : []), ...hrefs(props.children)];
  }
  function detailHrefs(allowed: boolean) {
    const detail = body<Record<string, unknown>>(render(allowed));
    return hrefs((detail.type as (props: Record<string, unknown>) => ReactElement)(detail.props));
  }
  expect(detailHrefs(false)).not.toContain("/admin/meetings");
  expect(detailHrefs(true)).toContain("/admin/meetings");
});
