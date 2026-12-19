import { beforeEach, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import type { ClearanceWorkspaceProps } from "../src/components/admin/clearance/clearance-workspace";
const h = vi.hoisted(() => ({ slots: [] as unknown[], index: 0 }));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useState: (initial: unknown) => {
    const i = h.index++;
    if (!(i in h.slots)) h.slots[i] = typeof initial === "function" ? initial() : initial;
    return [
      h.slots[i],
      (v: unknown) => {
        h.slots[i] = typeof v === "function" ? v(h.slots[i]) : v;
      },
    ];
  },
  useRef: (initial: unknown) => (h.slots[h.index++] ??= { current: initial }),
  useMemo: (fn: () => unknown) => fn(),
  useEffect: () => {},
}));
import { ClearanceWorkspace } from "../src/components/admin/clearance/clearance-workspace";
const item = {
  id: "case",
  revision: 1,
  studentId: "student",
  name: "Student",
  program: "BSED",
  year: "1",
  authorizedRole: "finance",
  canResolveRequests: true,
  evaluation: {
    scope: { studentId: "student", templateId: "template", templateRevision: 1, termId: "term" },
    requirements: [],
    eligibleForSignoff: true,
    cleared: false,
    evaluationToken: "token",
    missingSignoffRoles: ["finance"],
    staleSignoffRoles: [],
  },
};
const pending = {
  caseId: "case",
  status: "pending" as const,
  requestId: "request",
  expectedVersion: 1,
  observedVersion: 1,
  createdAt: "2026-11-09T00:00:00Z",
};
let props: ClearanceWorkspaceProps;
function render() {
  h.index = 0;
  return ClearanceWorkspace(props);
}
type El = ReactElement<{
  children?: unknown;
  onClick?: () => unknown;
  onChange?: (event: unknown) => void;
  disabled?: boolean;
  type?: string;
  checked?: boolean;
}>;
function all(node: unknown, type: string): El[] {
  if (Array.isArray(node)) return node.flatMap((n) => all(n, type));
  if (!node || typeof node !== "object") return [];
  const e = node as El;
  return [...(e.type === type ? [e] : []), ...all(e.props?.children, type)];
}
function button(label: string) {
  const e = all(render(), "button").find((e) => e.props.children === label);
  if (!e) throw Error(label);
  return e;
}
async function inspect() {
  await button("Inspect pending save").props.onClick!();
  await Promise.resolve();
}
function confirm() {
  all(render(), "textarea")[0].props.onChange!({ target: { value: "Interrupted save" } });
  all(render(), "input").find((e) => e.props.type === "checkbox")!.props.onChange!({
    target: { checked: true },
  });
}
beforeEach(() => {
  h.slots = [];
  h.index = 0;
  props = {
    initialCases: [structuredClone(item)],
    termLabel: "Term",
    templateLabel: "Template",
    blockedCaseIds: ["case"],
    onSign: vi.fn(),
    onRefresh: vi.fn(),
    onInspectResolution: vi.fn(async () => pending),
    onCancelPending: vi.fn(async () => ({
      caseId: "case",
      requestId: "request",
      status: "cancelled" as const,
      observedVersion: 1,
      reloadRequired: true as const,
      automaticRetryAllowed: false as const,
    })),
  };
});
it("hides resolution without the dedicated server capability", () => {
  props.initialCases[0].canResolveRequests = false;
  expect(all(render(), "button").some((e) => e.props.children === "Inspect pending save")).toBe(
    false,
  );
});
it("requires inspection, reason and confirmation; locks double clicks and never replays decisions", async () => {
  await inspect();
  expect(button("Cancel pending save").props.disabled).toBe(true);
  confirm();
  expect(button("Cancel pending save").props.disabled).toBe(false);
  const click = button("Cancel pending save").props.onClick!;
  click();
  click();
  await Promise.resolve();
  await Promise.resolve();
  expect(props.onCancelPending).toHaveBeenCalledTimes(1);
  expect(props.onSign).not.toHaveBeenCalled();
  expect(props.onRefresh).not.toHaveBeenCalled();
  expect(button("Sign off").props.disabled).toBe(true);
  expect(all(render(), "button").some((e) => e.props.children === "Cancel pending save")).toBe(
    false,
  );
});
it("lost cancellation discards reviewed inspection and stays locked until read-only reconciliation", async () => {
  props.onCancelPending = vi.fn(async () => {
    throw Error("Lost");
  });
  await inspect();
  confirm();
  button("Cancel pending save").props.onClick!();
  await Promise.resolve();
  await Promise.resolve();
  expect(props.onCancelPending).toHaveBeenCalledTimes(1);
  expect(all(render(), "button").some((e) => e.props.children === "Cancel pending save")).toBe(
    false,
  );
  expect(button("Sign off").props.disabled).toBe(true);
  await inspect();
  expect(button("Cancel pending save").props.disabled).toBe(true);
  expect(props.onCancelPending).toHaveBeenCalledTimes(1);
});
it("already committed cancellation still requires explicit refresh and fresh review", async () => {
  props.onCancelPending = vi.fn(async () => ({
    caseId: "case",
    requestId: "request",
    status: "committed" as const,
    observedVersion: 2,
    reloadRequired: true as const,
    automaticRetryAllowed: false as const,
  }));
  await inspect();
  confirm();
  button("Cancel pending save").props.onClick!();
  await Promise.resolve();
  await Promise.resolve();
  expect(props.onRefresh).not.toHaveBeenCalled();
  expect(props.onSign).not.toHaveBeenCalled();
  expect(button("Sign off").props.disabled).toBe(true);
});
it("consumes inspection before dispatch and blocks inspection/switch races", async () => {
  let finish!: (
    value: Awaited<ReturnType<NonNullable<ClearanceWorkspaceProps["onCancelPending"]>>>,
  ) => void;
  props.onCancelPending = vi.fn(
    () =>
      new Promise<Awaited<ReturnType<NonNullable<ClearanceWorkspaceProps["onCancelPending"]>>>>(
        (resolve) => {
          finish = resolve;
        },
      ),
  );
  await inspect();
  confirm();
  button("Cancel pending save").props.onClick!();
  button("Inspect pending save").props.onClick!();
  expect(props.onInspectResolution).toHaveBeenCalledTimes(1);
  expect(button("Skip for now").props.disabled).toBe(true);
  expect(button("Refresh status").props.disabled).toBe(true);
  expect(all(render(), "button").some((e) => e.props.children === "Cancel pending save")).toBe(
    false,
  );
  finish({
    caseId: "case",
    requestId: "request",
    status: "cancelled",
    observedVersion: 1,
    reloadRequired: true,
    automaticRetryAllowed: false,
  });
  await Promise.resolve();
  await Promise.resolve();
  expect(button("Sign off").props.disabled).toBe(true);
});
