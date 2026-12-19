import { beforeEach, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import type { OfficerBootstrap } from "../src/server/clearance/officer-http-host";
const h = vi.hoisted(() => ({
  slots: [] as unknown[],
  index: 0,
  load: vi.fn(),
  sign: vi.fn(),
  cleanup: [] as (() => void)[],
}));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useState: (initial: unknown) => {
    const i = h.index++;
    if (!(i in h.slots)) h.slots[i] = initial;
    return [
      h.slots[i],
      (v: unknown) => {
        h.slots[i] = typeof v === "function" ? v(h.slots[i]) : v;
      },
    ];
  },
  useRef: (initial: unknown) => (h.slots[h.index++] ??= { current: initial }),
  useMemo: (fn: () => unknown) => fn(),
  useEffect: (fn: () => void | (() => void)) => {
    const cleanup = fn();
    if (cleanup) h.cleanup.push(cleanup);
  },
}));
vi.mock("../src/components/admin/clearance/officer-http-client", () => ({
  createOfficerHttpClient: (_endpoint: string, page: OfficerBootstrap) => ({
    ...page,
    loadPage: h.load,
    onSign: h.sign,
    onVerifyManual: h.sign,
  }),
}));
vi.mock("../src/components/admin/clearance/officer-application", () => ({
  OfficerClearanceApplication: "desk",
}));
import { HttpOfficerClearanceApplication } from "../src/components/admin/clearance/http-officer-application";
const cursor = "00000000-0000-4000-8000-000000000001";
const first: OfficerBootstrap = {
  sessionKey: "a".repeat(64),
  termLabel: "Term",
  templateLabel: "Template",
  initialCases: [],
  unavailableCaseCount: 0,
  afterCaseId: null,
  pageInfo: { pageSize: 25, hasMore: true, nextCursor: cursor },
};
const second: OfficerBootstrap = {
  ...first,
  afterCaseId: cursor,
  pageInfo: { pageSize: 25, hasMore: false, nextCursor: null },
};
function render() {
  h.index = 0;
  const el = HttpOfficerClearanceApplication({
    endpoint: "/clearance",
    bootstrap: first,
  }) as ReactElement;
  return (el.type as (p: unknown) => ReactElement)(el.props);
}
function all(el: unknown, type: string): ReactElement[] {
  if (!el || typeof el !== "object") return [];
  const e = el as ReactElement<{ children?: unknown }>;
  return [
    ...(e.type === type ? [e] : []),
    ...[e.props?.children].flat().flatMap((c) => all(c, type)),
  ];
}
function buttons(el: ReactElement) {
  return all(el, "button") as ReactElement<{
    disabled: boolean;
    onClick: () => void;
  }>[];
}
const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
};
beforeEach(() => {
  h.slots = [];
  h.index = 0;
  h.cleanup = [];
  h.load.mockReset();
  h.sign.mockReset();
});
it("duplicate next clicks dispatch once, then previous reloads fresh page", async () => {
  let resolve!: (v: OfficerBootstrap) => void;
  h.load.mockImplementationOnce(() => new Promise((r) => (resolve = r)));
  const b = buttons(render());
  b[1].props.onClick();
  b[1].props.onClick();
  expect(h.load).toHaveBeenCalledTimes(1);
  expect(buttons(render())[1].props.disabled).toBe(true);
  resolve(second);
  await flush();
  expect(buttons(render())[0].props.disabled).toBe(false);
  expect(buttons(render())[1].props.disabled).toBe(true);
  h.load.mockResolvedValueOnce(first);
  buttons(render())[0].props.onClick();
  await flush();
  expect(h.load).toHaveBeenLastCalledWith(null);
  expect(buttons(render())[0].props.disabled).toBe(true);
});
it("failed page load preserves page and provides retry without replaying save", async () => {
  h.load.mockRejectedValueOnce(Error("network"));
  buttons(render())[1].props.onClick();
  await flush();
  const el = render();
  expect(buttons(el)[0].props.disabled).toBe(true);
  expect(buttons(el)[1].props.disabled).toBe(false);
  expect(all(el, "p").some((e) => (e.props as { role?: string }).role === "alert")).toBe(true);
  expect(h.sign).not.toHaveBeenCalled();
});
it("navigation is blocked during a save and late page results ignored after unmount", async () => {
  let finish!: () => void;
  h.sign.mockImplementationOnce(() => new Promise<void>((r) => (finish = r)));
  const el = render();
  const desk = all(el, "desk")[0] as ReactElement<{
    onSign: (r: unknown) => Promise<void>;
  }>;
  const saving = desk.props.onSign({});
  buttons(el)[1].props.onClick();
  expect(h.load).not.toHaveBeenCalled();
  finish();
  await saving;
  let resolve!: (v: OfficerBootstrap) => void;
  h.load.mockImplementationOnce(() => new Promise((r) => (resolve = r)));
  buttons(render())[1].props.onClick();
  h.cleanup.at(-1)!();
  resolve(second);
  await flush();
  expect((h.slots[0] as OfficerBootstrap).afterCaseId).toBeNull();
});
