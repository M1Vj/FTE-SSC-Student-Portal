import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DeletionApproval } from "@/domain/deletion-approvals";
import { ApprovalCard } from "@/components/admin/approvals/approval-card";
import { ApprovalDecisionDialog } from "@/components/admin/approvals/approval-decision-dialog";
import { ApprovalsClient } from "@/components/admin/approvals/approvals-client";

const actions = vi.hoisted(() => ({
  listDeletionApprovals: vi.fn(),
  decideDeletionAction: vi.fn(),
  reconcileDeletionAction: vi.fn(),
}));
vi.mock("@/server/admin/actions/deletion-approvals", () => actions);
vi.mock("server-only", () => ({}));

const request: DeletionApproval = {
  id: "request-1",
  target: { kind: "meeting", label: "Assembly", id: "shared", version: "stamp-1" },
  termId: "previous",
  requestedBy: "Officer",
  requestedAt: "2026-12-20T10:00:00Z",
  reason: "Duplicate",
  status: "pending",
};

function card(overrides: Partial<DeletionApproval>) {
  return renderToStaticMarkup(
    createElement(ApprovalCard, {
      request: { ...request, ...overrides },
      onDecision: vi.fn(),
      busy: false,
    }),
  );
}

it("previews the captured identity before a decision without resolving a current-term ID", () => {
  const html = card({});
  expect(html).toContain("stamp-1");
  expect(html).toContain("previous");
  expect(html).not.toContain("<details");
  expect(html).toContain('href="/admin/meetings?when=all"');
  expect(html).not.toContain("meeting=shared");
  expect(html).toContain("current term");
  for (const verb of ["Approve", "Decline"]) {
    expect(html).toContain(`aria-label="${verb} Assembly, Meeting shared, term previous"`);
  }
});

it.each([
  ["project", "/admin/projects"],
  ["expense", "/admin/finances"],
  ["record", "/admin/records"],
  ["officer", "/admin/officers?former=1"],
] as const)("never deep links a term-scoped %s regardless of term availability", (kind, href) => {
  for (const termId of ["previous", undefined]) {
    const html = card({ target: { kind, id: "reused", label: "Same" }, termId });
    expect(html).toContain(`href="${href}"`);
    expect(html).toContain(`aria-label="Approve Same, `);
  }
});

it("keeps the same captured identity and term warning in the final confirmation", () => {
  const html = renderToStaticMarkup(
    createElement(ApprovalDecisionDialog, {
      request,
      decision: "approve",
      open: true,
      pending: false,
      onClose: vi.fn(),
      onConfirm: vi.fn(),
      returnFocus: () => null,
    }),
  );
  for (const value of ["previous", "shared", "stamp-1", "request-1", "current term"]) {
    expect(html).toContain(value);
  }
  expect(html).not.toContain("href=");
});

it("keeps uploads and legacy documents bound to the captured parent and term", () => {
  const upload = card({
    target: {
      kind: "uploaded-document",
      label: "Minutes.pdf",
      id: "file-id",
      parent: { section: "projects", id: "parent-id" },
    },
  });
  expect(upload).toContain("<dd>parent-id</dd>");
  expect(upload).toContain("<dd>file-id</dd>");
  expect(upload).toContain('href="/admin/projects"');
  expect(upload).not.toContain("/edit");
  const legacy = card({
    termId: undefined,
    target: { kind: "legacy-document", section: "records", termId: "old", id: "id", label: "Doc" },
  });
  expect(legacy).toContain("<dd>old</dd>");
  expect(legacy).toContain('href="/admin/records"');
});

it("never guesses a scoped deep link when a term is missing, even for reconciliation", () => {
  const html = card({ termId: undefined, status: "processing", canReconcile: true });
  expect(html).not.toContain("meeting=shared");
  expect(html).toContain("Term ID unavailable");
  expect(html).toContain('aria-label="Reconcile request for Assembly, Meeting shared"');
  expect(html).not.toContain(">Approve<");
});

it("limits exact source links to stable routes and keeps reviewed requests read-only", () => {
  const target = { kind: "event", id: "event:1", label: "Event <private>" } as const;
  const html = card({ target, termId: undefined });
  expect(html).toContain('href="/admin/events/event%3A1/edit"');
  expect(html).toContain('rel="noopener noreferrer"');
  expect(html).not.toContain("<private>");
  expect(card({ target: { ...target, id: ".." }, termId: undefined })).not.toContain("/../");
  const reviewed = card({ status: "approved", canReconcile: true });
  expect(reviewed).not.toContain("href=");
  expect(reviewed).not.toContain("<button");
  expect(reviewed).toContain(
    'aria-label="Item details for Assembly, Meeting shared, term previous',
  );
});

const jsdom = process.env.FTE_JSDOM_MODULE;
describe.skipIf(!jsdom)("request queue", () => {
  let root: Root;
  beforeEach(async () => {
    vi.clearAllMocks();
    const { JSDOM } = await import(/* @vite-ignore */ jsdom!);
    const dom = new JSDOM("<main></main>", { url: "https://example.invalid/admin/approvals" });
    for (const key of ["window", "document", "HTMLElement", "HTMLInputElement", "Node", "Element"])
      vi.stubGlobal(key, dom.window[key]);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const { createRoot } = await import("react-dom/client");
    root = createRoot(document.querySelector("main")!);
    const initialRequests: DeletionApproval[] = [
      request,
      { ...request, id: "request-2", termId: "current", status: "processing" },
      {
        ...request,
        id: "request-3",
        termId: "current",
        status: "declined",
        target: { kind: "officer", label: "Member", id: "person" },
      },
    ];
    await act(async () => root.render(createElement(ApprovalsClient, { initialRequests })));
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    window.close();
    vi.unstubAllGlobals();
  });

  it("combines term search with status, counts processing as waiting and resets filters", async () => {
    const input = document.querySelector<HTMLInputElement>('input[type="search"]')!;
    expect(document.body.textContent).toContain("1 pending · 1 processing · 1 reviewed");
    await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!.call(
        input,
        " CURRENT ",
      );
      input.dispatchEvent(new window.Event("input", { bubbles: true }));
    });
    expect(document.body.textContent).toContain("Showing 2 of 3");
    const status = document.querySelector<HTMLSelectElement>("select")!;
    await act(async () => {
      status.value = "pending";
      status.dispatchEvent(new window.Event("change", { bubbles: true }));
    });
    expect(document.querySelectorAll("article")).toHaveLength(0);
    expect(document.body.textContent).toContain("Showing 0 of 3");
    const clear = [...document.querySelectorAll("button")].find(
      (b) => b.textContent === "Clear filters",
    )!;
    await act(async () => clear.click());
    expect(document.querySelectorAll("article")).toHaveLength(3);
    expect(input.value).toBe("");
    expect(document.activeElement).toBe(input);
    const type = document.querySelectorAll("select")[1];
    await act(async () => {
      type.value = "Officer";
      type.dispatchEvent(new window.Event("change", { bubbles: true }));
    });
    expect(document.body.textContent).toContain("Showing 1 of 3");
    expect(document.querySelector("article")?.textContent).toContain("Member");
    expect(actions.listDeletionApprovals).not.toHaveBeenCalled();
    expect(actions.decideDeletionAction).not.toHaveBeenCalled();
  });

  it("locks decisions during refresh, hides stale data on failure and supports retry", async () => {
    let finish!: (result: { ok: false }) => void;
    actions.listDeletionApprovals.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const refresh = [...document.querySelectorAll("button")].find(
      (b) => b.textContent === "Refresh requests",
    )!;
    await act(async () => {
      refresh.click();
      refresh.click();
    });
    expect(actions.listDeletionApprovals).toHaveBeenCalledTimes(1);
    expect(
      document.querySelector<HTMLButtonElement>('button[aria-label^="Approve "]')?.disabled,
    ).toBe(true);
    await act(async () => finish({ ok: false }));
    expect(document.querySelectorAll("article")).toHaveLength(0);
    expect(document.body.textContent).not.toContain("Assembly");
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("Could not load");
    actions.listDeletionApprovals.mockResolvedValueOnce({ ok: true, data: [] });
    await act(async () => refresh.click());
    expect(document.body.textContent).toContain("Showing 0 of 0");
    expect(document.body.textContent).toContain("No pending requests");
    expect(document.querySelector('[role="alert"]')).toBeNull();
  });
});
