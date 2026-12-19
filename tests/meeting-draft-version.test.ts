import { beforeEach, expect, it, vi } from "vitest";
import type { AdminMeeting } from "@/domain/admin-data";

// A deterministic retained-hook-state render model. This exercises the real
// components and handlers; the refreshed-props concurrency case is modeled here.
const hooks = vi.hoisted(() => {
  let slots: unknown[] = [],
    cursor = 0,
    changed = false;
  function state(initial: unknown) {
    const i = cursor++;
    if (!(i in slots)) slots[i] = typeof initial === "function" ? initial() : initial;
    return [
      slots[i],
      (next: unknown) => {
        const value = typeof next === "function" ? next(slots[i]) : next;
        if (value !== slots[i]) changed = true;
        slots[i] = value;
      },
    ];
  }
  return {
    state,
    reset: () => {
      slots = [];
    },
    render: (fn: () => unknown) => {
      let result: unknown;
      for (let i = 0; i < 5; i++) {
        cursor = 0;
        changed = false;
        result = fn();
        if (!changed) return result;
      }
      throw new Error("Unstable render");
    },
  };
});
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useState: hooks.state,
  useRef: (initial: unknown) => hooks.state({ current: initial })[0],
  useActionState: () => [null, vi.fn(), false],
  useMemo: (fn: () => unknown) => fn(),
  useEffect: () => undefined,
  useLayoutEffect: () => undefined,
}));
vi.mock("@/components/admin/ui", async (original) => ({
  ...(await original<typeof import("@/components/admin/ui")>()),
  useToast: () => vi.fn(),
  useUnsavedChangesGuard: () => undefined,
}));
vi.mock("@/components/admin/settings/lists-context", async () => ({
  useOptionSettings: () => undefined,
}));
import {
  MeetingDetailsForm,
  MeetingAgendaEditor,
} from "@/components/admin/meetings/meeting-detail-forms";

type Node = { props: Record<string, unknown> };
function find(tree: unknown, match: (props: Node["props"]) => boolean): Node | undefined {
  if (!tree || typeof tree !== "object") return;
  if (Array.isArray(tree)) return tree.map((node) => find(node, match)).find(Boolean);
  if (!("props" in tree)) return;
  const node = tree as Node;
  return match(node.props) ? node : find(node.props.children, match);
}
beforeEach(() => hooks.reset());
it.each(["details", "agenda"])(
  "lifts an own sibling save's token into a dirty %s draft (R2)",
  (section) => {
    const original = {
      id: "meeting-own-save",
      title: "Original title",
      date: "2099-01-01",
      timeLabel: "",
      location: "Room",
      meetingType: "Regular",
      agenda: [{ label: "Original item", time: "" }],
      status: "Upcoming",
      attendance: [],
      updatedAt: "2026-10-01T00:00:00Z",
    } as AdminMeeting;
    const Component = section === "details" ? MeetingDetailsForm : MeetingAgendaEditor;
    let tree = hooks.render(() => Component({ meeting: original, ownSave: false }));
    const id = section === "details" ? "meeting-detail-title" : "agenda-label-agenda-1";
    const field = find(tree, (props) => props.id === id)!;
    (field.props.onChange as (event: unknown) => void)({ currentTarget: { value: "Local draft" } });
    const saved = { ...original, updatedAt: "2026-10-24T00:00:00Z" };
    // Server Action revalidation can deliver the refreshed page before the
    // successful-save effect marks this stamp as the dialog's own write.
    tree = hooks.render(() => Component({ meeting: saved, ownSave: false }));
    expect(find(tree, (props) => props.name === "version")!.props.value).toBe(original.updatedAt);
    tree = hooks.render(() => Component({ meeting: saved, ownSave: true }));
    expect(find(tree, (props) => props.name === "version")!.props.value).toBe(saved.updatedAt);
    expect(find(tree, (props) => props.id === id)!.props.value).toBe("Local draft");
  },
);
it.each(["details", "agenda"])(
  "adopts a fresh token when %s values still match (#82)",
  (section) => {
    const original = {
      id: "meeting-unit",
      title: "Title",
      date: "2099-01-01",
      timeLabel: "",
      location: "Room",
      meetingType: "Regular",
      agenda: [],
      status: "Upcoming",
      attendance: [],
      updatedAt: "2026-10-01T00:00:00Z",
    } as AdminMeeting;
    const Component = section === "details" ? MeetingDetailsForm : MeetingAgendaEditor;
    hooks.render(() => Component({ meeting: original }));
    const refreshed = { ...original, updatedAt: "2026-10-24T00:00:00Z" };
    const tree = hooks.render(() => Component({ meeting: refreshed }));
    expect(find(tree, (props) => props.name === "version")!.props.value).toBe(refreshed.updatedAt);
  },
);
it.each(["details", "agenda"])(
  "keeps the %s draft's original CAS token after external refresh (#82)",
  (section) => {
    const original = {
      id: "meeting-unit",
      title: "Original title",
      date: "2099-01-01",
      timeLabel: "",
      location: "Original room",
      meetingType: "Regular",
      agenda: [{ label: "Original item", time: "" }],
      status: "Upcoming",
      attendance: [],
      updatedAt: "2026-10-01T00:00:00Z",
    } as AdminMeeting;
    const Component = section === "details" ? MeetingDetailsForm : MeetingAgendaEditor;
    let tree = hooks.render(() => Component({ meeting: original }));
    const field = find(
      tree,
      (props) =>
        props.id === (section === "details" ? "meeting-detail-title" : "agenda-label-agenda-1"),
    )!;
    (field.props.onChange as (event: unknown) => void)({ currentTarget: { value: "Local draft" } });
    const refreshed = {
      ...original,
      location: "New remote room",
      agenda: [...original.agenda, { label: "Remote addition", time: "" }],
      updatedAt: "2026-10-24T00:00:00Z",
    };
    tree = hooks.render(() => Component({ meeting: refreshed }));
    expect(find(tree, (props) => props.name === "version")!.props.value).toBe(original.updatedAt);
  },
);
