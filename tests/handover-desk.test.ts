import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import {
  ClearanceWorkspace,
  type ClearanceWorkspaceProps,
} from "../src/components/admin/clearance/clearance-workspace";
import type { ClearanceCase } from "../src/domain/clearance-workspace";
import { HttpOfficerClearanceApplication } from "../src/components/admin/clearance/http-officer-application";
import { InstalledClearancePrint } from "../src/components/admin/clearance/installed-print";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

// Exercise client handlers without browser dependencies, like clearance-resolution-view.
const hooks = vi.hoisted(() => ({ slots: [] as unknown[], index: 0, effects: true }));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useState: (initial: unknown) => {
    const i = hooks.index++;
    if (!(i in hooks.slots)) hooks.slots[i] = typeof initial === "function" ? initial() : initial;
    return [
      hooks.slots[i],
      (v: unknown) => {
        hooks.slots[i] = typeof v === "function" ? v(hooks.slots[i]) : v;
      },
    ];
  },
  useRef: (initial: unknown) => (hooks.slots[hooks.index++] ??= { current: initial }),
  useMemo: (fn: () => unknown) => fn(),
  useEffect: (effect: () => unknown) => {
    if (hooks.effects) effect();
  },
}));

function student(id: string): ClearanceCase {
  return {
    id,
    studentId: id,
    name: id,
    program: "BSED",
    year: "1",
    revision: 1,
    canRevoke: true,
    revocableRoles: ["Dean"],
    canResolveRequests: true,
    authorizedRole: "Finance",
    evaluation: {
      scope: { studentId: id, templateId: "template", templateRevision: 1, termId: "term" },
      eligibleForSignoff: true,
      cleared: false,
      evaluationToken: "synthetic",
      requirements: [],
      missingSignoffRoles: ["Finance"],
      staleSignoffRoles: [],
    },
  };
}
type Control = ReactElement<{
  children?: unknown;
  onClick?: () => unknown;
  onChange?: (event: unknown) => void;
  value?: string;
  type?: string;
  disabled?: boolean;
  checked?: boolean;
  "aria-current"?: string;
}>;
let props: ClearanceWorkspaceProps;
const confirm = vi.fn(() => false);
beforeEach(() => {
  hooks.slots = [];
  hooks.index = 0;
  hooks.effects = true;
  confirm.mockReset();
  vi.stubGlobal("window", { confirm });
  vi.stubGlobal("requestAnimationFrame", vi.fn());
  props = {
    initialCases: [student("First"), student("Second")],
    termLabel: "Term",
    templateLabel: "Template",
    onSign: vi.fn(),
    onRevoke: vi.fn(),
    onRefresh: vi.fn(async () => student("First")),
    printHrefForCase: (id) => "/print/" + id,
  };
});
afterEach(() => {
  vi.unstubAllGlobals();
});
function controls(tag: string) {
  hooks.index = 0;
  function visit(node: unknown): Control[] {
    if (Array.isArray(node)) return node.flatMap(visit);
    if (!node || typeof node !== "object") return [];
    const element = node as Control;
    return [...(element.type === tag ? [element] : []), ...visit(element.props?.children)];
  }
  return visit(ClearanceWorkspace(props)).map((e) => e.props);
}
function button(label: string) {
  return controls("button").find((b) => b.children === label)!;
}
function fillRevocation() {
  controls("select")[1].onChange!({ target: { value: "Dean" } });
  controls("textarea")[0].onChange!({ target: { value: "Correction" } });
  controls("input").find((e) => e.type === "checkbox")!.onChange!({ target: { checked: true } });
  expect(button("Revoke signature").disabled).toBe(false);
}
it("preserves a draft on reselect and requires new confirmation after a refresh", async () => {
  fillRevocation();
  controls("button").find((b) => b["aria-current"])!.onClick!();
  expect(controls("textarea")[0].value).toBe("Correction");
  expect(confirm).not.toHaveBeenCalled();
  await button("Refresh status").onClick!();
  expect(controls("textarea")[0].value).toBe("Correction");
  expect(button("Revoke signature").disabled).toBe(true);
});
it("invalidates a reviewed revocation even when the status check fails", async () => {
  props.onRefresh = vi.fn().mockRejectedValue(Error("offline"));
  fillRevocation();
  await button("Refresh status").onClick!();
  expect(button("Revoke signature").disabled).toBe(true);
  expect(controls("textarea")[0].value).toBe("Correction");
});
it("does not offer actions or printing for a student excluded by search", () => {
  const search = () => controls("input").find((e) => e.type === "search")!;
  fillRevocation();
  search().onChange!({ target: { value: "Second" } });
  expect(button("Sign off")).toBeUndefined();
  expect(controls("a")).toHaveLength(0);
  search().onChange!({ target: { value: "" } });
  expect(controls("textarea")[0].value).toBe("Correction");
  expect(button("Revoke signature").disabled).toBe(true);
});
it("protects cancellation drafts on switch and never carries reasons to a replacement request", async () => {
  let requestId = "original";
  props.blockedCaseIds = ["First"];
  props.onInspectResolution = async () => ({
    caseId: "First",
    status: "pending",
    requestId,
    expectedVersion: 1,
    observedVersion: 1,
    createdAt: "2026-11-09T00:00:00Z",
  });
  props.onCancelPending = vi.fn();
  await button("Inspect pending save").onClick!();
  controls("textarea")[0].onChange!({ target: { value: "Old request only" } });
  button("Skip for now").onClick!();
  expect(confirm).toHaveBeenCalledTimes(1);
  expect(controls("textarea")[0].value).toBe("Old request only");
  await button("Inspect pending save").onClick!();
  expect(controls("textarea")[0].value).toBe("Old request only");
  requestId = "replacement";
  await button("Inspect pending save").onClick!();
  expect(controls("textarea")[0].value).toBe("");
  expect(props.onCancelPending).not.toHaveBeenCalled();
});
it("does not leave the previous student's status notice on the next record", async () => {
  await button("Refresh status").onClick!();
  const notice = () =>
    controls("div").find((e) => String(e.children).includes("Current save status checked"));
  expect(notice()).toBeDefined();
  button("Skip for now").onClick!();
  expect(notice()).toBeUndefined();
});
function renderHost(unavailableCaseCount = 0) {
  const page = HttpOfficerClearanceApplication({
    endpoint: "/desk",
    bootstrap: {
      sessionKey: "a".repeat(64),
      initialCases: props.initialCases,
      termLabel: "Term",
      templateLabel: "Template",
      afterCaseId: null,
      unavailableCaseCount,
      pageInfo: { pageSize: 25, hasMore: true, nextCursor: "00000000-0000-4000-8000-000000000001" },
    },
  });
  hooks.index = 0;
  const host = (page.type as (p: unknown) => ReactElement)(page.props);
  const nav = (host.props as { children: Control[] }).children.find((e) => e?.type === "nav")!;
  return (nav.props.children as Control[]).filter(Boolean).map((e) => e.props);
}
it("rechecks a partial roster on the same page, sends no save and allows retry after failure", async () => {
  const send = vi.fn().mockRejectedValue(Error("offline"));
  vi.stubGlobal("fetch", send);
  const retry = () => renderHost(1).find((b) => b.children === "Reload current page")!;
  expect(retry()).toBeDefined();
  const click = retry().onClick!;
  const loading = click();
  click();
  expect(retry().disabled).toBe(true);
  expect(send).toHaveBeenCalledTimes(1);
  expect(JSON.parse(send.mock.calls[0][1].body)).toEqual({
    action: "page",
    afterCaseId: null,
    sessionKey: "a".repeat(64),
  });
  await loading;
  expect(retry().disabled).toBe(false);
});
it("routes print users to the explicit signing desk without a record in the return URL", () => {
  hooks.effects = false;
  const html = renderToStaticMarkup(
    createElement(InstalledClearancePrint, {
      caseId: "11111111-1111-4111-8111-111111111111",
      afterCaseId: null,
    }),
  );
  expect(html).toContain('href="/admin/clearance?view=desk"');
  expect(html).not.toContain("11111111-");
});
it("allows paging while a background check is unavailable, keeping that student's actions locked", () => {
  expect(renderHost()[1].disabled).toBe(false);
  hooks.slots = [];
  props.blockedCaseIds = ["First"];
  const blocked = vi.fn();
  props.onRecoveryBlockedChange = blocked;
  expect(button("Sign off").disabled).toBe(true);
  expect(controls("a")).toHaveLength(0);
  expect(blocked).toHaveBeenLastCalledWith(false);
});
it("keeps paging locked after a lost local save until read-only recovery, even across students", async () => {
  const blocked = vi.fn();
  props.onRecoveryBlockedChange = blocked;
  props.onSign = vi.fn().mockRejectedValue(Error("lost response"));
  props.onRestore = vi.fn(async () => student("First"));
  controls("input")
    .filter((e) => e.type === "checkbox")
    .at(-1)!.onChange!({ target: { checked: true } });
  button("Sign off").onClick!();
  await Promise.resolve();
  button("Skip for now").onClick!();
  expect(controls("a")).toHaveLength(1);
  expect(blocked).toHaveBeenLastCalledWith(true);
  controls("input").find((e) => e.type === "search")!.onChange!({ target: { value: "Second" } });
  controls("button").find((b) => String(b.children).startsWith("Review unconfirmed save"))!
    .onClick!();
  await button("Check original save").onClick!();
  expect(button("Sign off").disabled).toBe(true);
  expect(blocked).toHaveBeenLastCalledWith(false);
  expect(props.onSign).toHaveBeenCalledTimes(1);
  expect(props.onRestore).toHaveBeenCalledTimes(1);
});
it("keeps a hidden draft when a switch is declined, clears it on an explicit discard", () => {
  fillRevocation();
  controls("select")[0].onChange!({ target: { value: "signed" } });
  expect(controls("a")).toHaveLength(0);
  expect(button("Sign off")).toBeUndefined();
  button("Clear search and filter").onClick!();
  button("Skip for now").onClick!();
  expect(controls("textarea")[0].value).toBe("Correction");
  confirm.mockReturnValueOnce(true);
  button("Skip for now").onClick!();
  expect(controls("textarea")[0].value).toBe("");
  expect(props.onRevoke).not.toHaveBeenCalled();
});
it("shows no decision or print action for an empty page", () => {
  props.initialCases = [];
  expect(controls("a")).toHaveLength(0);
  expect(button("Sign off")).toBeUndefined();
  expect(controls("p").some((e) => String(e.children).includes("No student records"))).toBe(true);
});
