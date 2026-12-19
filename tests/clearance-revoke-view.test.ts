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
  revision: 2,
  studentId: "student",
  name: "Student",
  program: "BSED",
  year: "1",
  authorizedRole: null,
  canRevoke: true,
  revocableRoles: ["dean"],
  evaluation: {
    scope: { studentId: "student", templateId: "template", templateRevision: 1, termId: "term" },
    requirements: [],
    eligibleForSignoff: true,
    cleared: true,
    evaluationToken: "token",
    missingSignoffRoles: [],
    staleSignoffRoles: [],
  },
};
let props: ClearanceWorkspaceProps;
type El = ReactElement<{
  children?: unknown;
  onClick?: () => unknown;
  onChange?: (event: unknown) => void;
  disabled?: boolean;
  type?: string;
  checked?: boolean;
  "aria-label"?: string;
}>;
function all(node: unknown, type: string): El[] {
  if (Array.isArray(node)) return node.flatMap((n) => all(n, type));
  if (!node || typeof node !== "object") return [];
  const e = node as El;
  return [...(e.type === type ? [e] : []), ...all(e.props?.children, type)];
}
function render() {
  h.index = 0;
  return ClearanceWorkspace(props);
}
function button(label: string) {
  const e = all(render(), "button").find((e) => e.props.children === label);
  if (!e) throw Error(label);
  return e;
}
function fill() {
  all(render(), "select").find((e) => e.props["aria-label"] === "Recorded signature")!.props
    .onChange!({ target: { value: "dean" } });
  all(render(), "textarea").find((e) => e.props["aria-label"] === "Revocation reason")!.props
    .onChange!({ target: { value: "Incorrect office review" } });
  all(render(), "input").find((e) => e.props.type === "checkbox")!.props.onChange!({
    target: { checked: true },
  });
}
const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
};
beforeEach(() => {
  h.slots = [];
  h.index = 0;
  props = {
    initialCases: [structuredClone(item)],
    termLabel: "Term",
    templateLabel: "Template",
    onSign: vi.fn(),
    onRefresh: vi.fn(),
    onRevoke: vi.fn(),
  };
});
it("shows revocation only for the dedicated explicit capability and actual signatures", () => {
  props.initialCases[0].canRevoke = false;
  expect(all(render(), "button").some((e) => e.props.children === "Revoke signature")).toBe(false);
  h.slots = [];
  props.initialCases[0].canRevoke = true;
  props.initialCases[0].revocableRoles = [];
  expect(all(render(), "button").some((e) => e.props.children === "Revoke signature")).toBe(false);
});
it("requires target reason and confirmation, freezes one request, and locks unknown outcomes", async () => {
  expect(button("Revoke signature").props.disabled).toBe(true);
  fill();
  expect(button("Revoke signature").props.disabled).toBe(false);
  let reject!: (error: Error) => void;
  const onRevoke = vi.fn<NonNullable<ClearanceWorkspaceProps["onRevoke"]>>(
    () =>
      new Promise((_resolve, r) => {
        reject = r;
      }),
  );
  props.onRevoke = onRevoke;
  const click = button("Revoke signature").props.onClick!;
  click();
  click();
  expect(props.onRevoke).toHaveBeenCalledTimes(1);
  const request = onRevoke.mock.calls[0][0];
  expect(request).toMatchObject({
    action: "revoke",
    caseId: "case",
    role: "dean",
    reason: "Incorrect office review",
    confirmed: true,
    expectedVersion: 2,
    expectedEvaluationToken: "token",
  });
  reject(Error("Lost response"));
  await flush();
  expect(button("Revoke signature").props.disabled).toBe(true);
  button("Revoke signature").props.onClick!();
  expect(props.onRevoke).toHaveBeenCalledTimes(1);
  expect(props.onSign).not.toHaveBeenCalled();
  expect(all(render(), "textarea")[0].props).toHaveProperty("value", "Incorrect office review");
});
it("accepts the matching receipt and does not automatically advance or sign", async () => {
  props.onRevoke = vi.fn(async (request) => ({
    requestId: request.requestId,
    previousVersion: 2,
    previousEvaluationToken: "token",
    revokedRole: "dean",
    item: {
      ...item,
      revision: 3,
      revocableRoles: [],
      evaluation: { ...item.evaluation, cleared: false, missingSignoffRoles: ["dean"] },
    },
  }));
  fill();
  button("Revoke signature").props.onClick!();
  await flush();
  expect(props.onRevoke).toHaveBeenCalledTimes(1);
  expect(props.onSign).not.toHaveBeenCalled();
  expect(props.onRefresh).not.toHaveBeenCalled();
  expect(all(render(), "button").some((e) => e.props.children === "Revoke signature")).toBe(false);
});
