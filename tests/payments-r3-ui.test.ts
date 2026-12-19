import { isValidElement, type ReactElement } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { paymentFixtures } from "@/domain/payments-fixture";

const runtime = vi.hoisted(() => ({
  slots: [] as unknown[],
  index: 0,
  load: null as null | (() => Promise<unknown>),
}));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useState: (initial: unknown) => {
    const index = runtime.index++;
    if (!(index in runtime.slots)) runtime.slots[index] = initial;
    return [runtime.slots[index], (value: unknown) => (runtime.slots[index] = value)];
  },
  useCallback: (callback: () => Promise<unknown>) => (runtime.load = callback),
  useEffect: vi.fn(),
  useRef: (initial: unknown) => ({ current: initial }),
  useMemo: (callback: () => unknown) => callback(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/components/admin/ui", async (original) => ({
  ...(await original<typeof import("@/components/admin/ui")>()),
  useAnnounce: () => vi.fn(),
  usePageTitle: vi.fn(),
}));
vi.mock("@/server/admin/actions/payment-settings-roster", () => ({
  importSettingsRoster: vi.fn(),
  loadSettingsRoster: vi.fn(),
  loadSettingsRosterSummary: vi.fn(),
}));
import { Closeout } from "@/components/admin/payments/closeout";
import { SectionReport } from "@/components/admin/payments/section-report";
import { PayableDetail } from "@/components/admin/payments/payable-detail";

type Tree = ReactElement<Record<string, unknown>>;
function find(node: unknown, predicate: (node: Tree) => boolean): Tree | undefined {
  if (Array.isArray(node)) return node.map((child) => find(child, predicate)).find(Boolean);
  if (!isValidElement(node)) {
    if (node && typeof node === "object")
      return Object.values(node)
        .map((child) => find(child, predicate))
        .find(Boolean);
    return;
  }
  const tree = node as Tree;
  return predicate(tree) ? tree : find(tree.props, predicate);
}
const payable = paymentFixtures()[0];
const data = {
  payable,
  version: 1,
  roster: [],
  remittances: [],
  remittanceCorrections: [],
  audit: [],
  verifiedCents: 10000,
  remittedCents: 0,
  varianceCents: 10000,
  pendingCount: 0,
  report: { groups: [], students: [], offRoster: { paid: 0, pending: 0 } },
};
beforeEach(() => {
  runtime.slots = [];
  runtime.index = 0;
  runtime.load = null;
});
afterEach(() => vi.unstubAllGlobals());

it.each(["closeout", "report"])(
  "SVC2-FLOW-01: Given cached %s data, When refresh fails, Then warning persists through Retry until success",
  async (view) => {
    const fetch = vi.fn().mockResolvedValueOnce(Response.json(data));
    vi.stubGlobal("fetch", fetch);
    const render = () => {
      runtime.index = 0;
      return view === "closeout"
        ? Closeout({
            payableId: payable.id,
            title: payable.title,
            closedOut: false,
            onClosed: vi.fn(),
          })
        : SectionReport({ payableId: payable.id });
    };
    render();
    await runtime.load!();
    fetch.mockRejectedValueOnce(new Error("Synthetic refresh failure"));
    await runtime.load!();
    const alert = find(render(), (node) => node.props.role === "alert");
    expect(alert, "Cached totals must never silently remain stale").toBeDefined();
    expect(JSON.stringify(alert)).toContain("Totals and records may be out of date.");
    const retry = find(alert, (node) => node.props.children === "Retry")!;
    let resolve!: (value: Response) => void;
    fetch.mockReturnValueOnce(new Promise<Response>((done) => (resolve = done)));
    (retry.props.onClick as () => void)();
    expect(find(render(), (node) => node.props.role === "alert")).toBeDefined();
    resolve(Response.json({ ...data, remittedCents: 10000, varianceCents: 0 }));
    await vi.waitFor(() =>
      expect(find(render(), (node) => node.props.role === "alert")).toBeUndefined(),
    );
    expect(fetch).toHaveBeenCalledTimes(3);
  },
);

it.each(["failed", "sent", "not_requested", ""])(
  "SVC2-FLOW-02: Given receipt-email filter %s, Then the rendered CSV link preserves every selected filter",
  (email) => {
    const tree = PayableDetail({
      payable,
      submissions: [],
      totalRows: 0,
      filters: { query: "Synthetic", status: "verified", fulfilment: "ready", email, page: 1 },
    });
    const toolbar = find(tree, (node) => Array.isArray(node.props.secondaryActions))!;
    const csv = (toolbar.props.secondaryActions as { label: string; href?: string }[]).find(
      (action) => action.label === "Download CSV",
    )!;
    const params = new URL(csv.href!, "http://localhost:3002").searchParams;
    expect(Object.fromEntries(params)).toMatchObject({
      payableId: payable.id,
      query: "Synthetic",
      status: "verified",
      fulfilment: "ready",
      email,
    });
  },
);
