import { isValidElement, type ReactElement } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { parseRoster, sectionReport, type ReportStudent } from "@/domain/payments-up1";

const runtime = vi.hoisted(() => ({
  slots: [] as unknown[],
  index: 0,
  refs: [] as { current: unknown }[],
  refIndex: 0,
  rosterEmpty: false,
  review: vi.fn(),
}));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useState: (initial: unknown) => {
    const index = runtime.index++;
    if (!(index in runtime.slots)) runtime.slots[index] = initial;
    return [
      runtime.slots[index],
      (value: unknown) => {
        runtime.slots[index] = value;
      },
    ];
  },
  useRef: (initial: unknown) => {
    const index = runtime.refIndex++;
    return (runtime.refs[index] ??= { current: initial });
  },
  useMemo: (callback: () => unknown) => callback(),
}));
vi.mock("@/components/admin/ui", () => ({
  ...Object.fromEntries(
    [
      "Button",
      "ButtonLink",
      "Card",
      "ConfirmDialog",
      "Dialog",
      "FilterMenu",
      "InlineHint",
      "KeyFigures",
      "KitEmptyState",
      "LoadError",
      "LoadingRegion",
      "PageToolbar",
      "PaginationBar",
      "RadioGroupField",
      "ScrollTable",
      "SortMenu",
      "StatusChip",
      "Surface",
    ].map((name) => [name, name]),
  ),
  useAnnounce: () => vi.fn(),
}));
vi.mock("@/components/admin/payments/roster-import", () => ({ RosterImport: "RosterImport" }));
vi.mock("@/server/admin/actions/payment-settings-roster", () => ({
  importSettingsRoster: vi.fn(),
}));
vi.mock("@/components/admin/payments/collection-data", () => ({
  collectionEndpoint: () => "/api/admin/payments/upgrade?payableId=synthetic",
  collectionAction: vi.fn(),
  useCollection: () => ({
    data: { payable: {}, version: 1, roster: runtime.rosterEmpty ? [] : roster, audit: [], report },
    error: false,
    reload: vi.fn(),
  }),
}));
import { SectionReport } from "@/components/admin/payments/section-report";

const roster = parseRoster("S-1,Ana,BSIT,3,A\nS-2,Ben,BSIT,3,A").students;
const report = sectionReport(roster, [
  {
    id: "synthetic-submission",
    reference: "PAY-0000-0001",
    identity: roster[0],
    paymentStatus: "verified",
    totalCents: 10000,
  },
]);
type Tree = ReactElement<Record<string, unknown> & { children?: unknown }>;
function find(node: unknown, predicate: (node: Tree) => boolean): Tree | undefined {
  if (Array.isArray(node)) return node.map((child) => find(child, predicate)).find(Boolean);
  if (!isValidElement(node)) return;
  const tree = node as Tree;
  return predicate(tree) ? tree : find(tree.props.children, predicate);
}
function render() {
  runtime.index = 0;
  runtime.refIndex = 0;
  return SectionReport({ payableId: "synthetic", onReview: runtime.review });
}
beforeEach(() => {
  runtime.slots = [];
  runtime.refs = [];
  runtime.rosterEmpty = false;
  runtime.review.mockReset();
});

it("Scenario: Given a removed roster, When the native confirmation finishes closing, Then Import roster receives focus", async () => {
  const tree = render();
  const card = find(tree, (n) => n.type === "Card" && n.props.title === "Expected payer roster")!;
  const opener = find(
    card.props.actions,
    (n) => n.type === "Button" && n.props.children === "Replace roster",
  )!;
  const focus = vi.fn();
  (opener.props.ref as { current: unknown }).current = { focus };
  const remove = find(
    card.props.actions,
    (n) => n.type === "Button" && n.props.children === "Remove roster",
  )!;
  (remove.props.onClick as () => void)();
  const confirm = find(render(), (n) => n.type === "ConfirmDialog")!;
  vi.stubGlobal("requestAnimationFrame", (callback: () => void) => callback());
  try {
    await (confirm.props.onConfirm as () => Promise<void>)();
    runtime.rosterEmpty = true;
    const closed = find(render(), (n) => n.type === "ConfirmDialog") ?? confirm;
    // Native dialog restoration runs after the mutation's first focus request.
    focus.mockClear();
    (closed.props.onOpenChange as (open: boolean) => void)(false);
    expect(focus).toHaveBeenCalledOnce();
  } finally {
    vi.unstubAllGlobals();
  }
});

it("Scenario: Given Everyone with paid and unpaid students, Then the paid row still opens review and unpaid rows stay static", () => {
  const table = find(render(), (n) => n.type === "ScrollTable")!;
  (table.props.onRowOpen as (row: unknown) => void)((table.props.rows as unknown[])[0]);
  const dialog = find(render(), (n) => n.type === "Dialog")!;
  const show = find(dialog, (n) => n.type === "RadioGroupField")!;
  (show.props.onChange as (event: unknown) => void)({ target: { value: "all" } });
  const mixed = find(render(), (n) => n.type === "Dialog")!;
  const students = find(mixed, (n) => n.type === "ScrollTable")!;
  const rows = students.props.rows as ReportStudent[];
  expect(rows.map((s) => s.studentId)).toEqual(["S-1", "S-2"]);
  const idColumn = (
    students.props.columns as { key: string; render: (s: ReportStudent) => unknown }[]
  ).find((column) => column.key === "id")!;
  const opener = find(
    idColumn.render(rows[0]),
    (n) => n.props["aria-label"] === "Review PAY-0000-0001",
  );
  expect(opener, "Paid row needs a review button even in the mixed Everyone view").toBeDefined();
  expect(
    find(idColumn.render(rows[1]), (n) => typeof n.props.onClick === "function"),
  ).toBeUndefined();
  (opener!.props.onClick as () => void)();
  expect(runtime.review).toHaveBeenCalledWith("synthetic-submission");
  expect(find(render(), (n) => n.type === "Dialog")).toBeUndefined();
});

it("Scenario: report UI groups by Program & year with no Section column or search label", () => {
  const tree = render();
  const toolbar = find(tree, (n) => n.type === "PageToolbar")!;
  expect((toolbar.props.search as { label: string }).label).toBe("Search programs and years");
  const table = find(tree, (n) => n.type === "ScrollTable")!;
  const headers = (table.props.columns as { header: string }[]).map((c) => c.header);
  expect(headers).toContain("Program & year");
  expect(headers).not.toContain("Section");
});
