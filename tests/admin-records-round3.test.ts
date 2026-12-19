import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RECORD_TYPES } from "@/server/admin/validation";
import { readFileSync } from "node:fs";
import type { HelpEntry } from "@/components/admin/help/help-entry";

const harness = vi.hoisted(() => ({
  discard: false,
}));
vi.mock("react", async (original) => {
  const actual = await original<typeof import("react")>();
  return {
    ...actual,
    useState: (initial: unknown) => {
      const [value, setValue] = actual.useState(
        harness.discard && initial === false ? true : initial,
      );
      return [
        value,
        (next: unknown) => {
          setValue(next);
        },
      ];
    },
  };
});
vi.mock("@/server/admin/actions/records", () => ({
  createRecordAction: vi.fn(),
  updateRecordAction: vi.fn(),
  setRecordStatusAction: vi.fn(),
}));
vi.mock("@/server/admin/actions/corrections", () => ({
  correctEntityAction: vi.fn(),
}));
vi.mock("@/server/admin/actions/history", () => ({ loadEntityHistoryAction: vi.fn() }));
vi.mock("@/server/admin/actions/hard-delete", () => ({ hardDeleteAction: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams("foreign=preserve&q=Sample"),
}));
vi.mock("@/components/admin/ui", () => {
  const wrap = ({ children }: { children?: ReactNode }) => createElement("div", null, children);
  const dialog = ({
    open,
    title,
    children,
    footer,
    history,
  }: {
    open: boolean;
    title: string;
    children?: ReactNode;
    footer?: ReactNode;
    history?: ReactNode;
  }) =>
    open
      ? createElement(
          "section",
          { role: "dialog", "aria-label": title },
          createElement("header", null, history),
          children,
          footer,
        )
      : null;
  return {
    Button: ({
      variant,
      children,
      ...rest
    }: {
      variant?: string;
      children?: ReactNode;
      [key: string]: unknown;
    }) => {
      return createElement("button", { "data-variant": variant ?? "unstyled", ...rest }, children);
    },
    DateField: () => null,
    ErrorSummary: () => null,
    FileField: () => null,
    FormActions: wrap,
    SelectField: () => null,
    TextField: () => null,
    TextareaField: () => null,
    Dialog: dialog,
    DialogStack: ({
      open,
      stack,
    }: {
      open: boolean;
      stack: {
        current: { title: string; body: ReactNode; footer?: ReactNode; history?: ReactNode };
      };
    }) => dialog({ open, ...stack.current, children: stack.current.body }),
    useToast: () => vi.fn(),
    usePageTitle: vi.fn(),
    useUnsavedChangesGuard: vi.fn(),
    useDialogStack: (initial: { id: string }) => ({
      current: harness.discard && initial.id === "form" ? { id: "discard" } : initial,
      stack: [initial],
      depth: 1,
      push: vi.fn(),
      pop: vi.fn(),
      reset: vi.fn(),
    }),
    PageToolbar: () => null,
    FilterMenu: () => null,
    SortMenu: () => null,
    PaginationBar: () => null,
    EmptyState: () => null,
    Surface: wrap,
    StatusChip: wrap,
    HistoryButton: () => createElement("button", null, "History"),
    HistoryView: () => null,
    ScrollTable: ({
      rows,
      rowHref,
    }: {
      rows: { id: string }[];
      rowHref: (row: { id: string }) => string;
    }) => createElement("a", { href: rowHref(rows[0]) }, "Open row"),
  };
});

const sourceRoot =
  process.env.REC_PREIMAGE_DIRECTORY ?? `${process.cwd()}/src/components/admin/records`;
const helpers = await import(`${sourceRoot}/records-helpers.ts`);
const { RecordsExplorer } = await import(`${sourceRoot}/records-explorer.tsx`);
const { RecordFormDialog } = await import(`${sourceRoot}/record-form-dialog.tsx`);
const { RecordDetailDialog } = await import(`${sourceRoot}/record-detail-dialog.tsx`);
const { content: recordsHelp }: { content: Record<string, HelpEntry> } = await import(
  process.env.REC_HELP_PREIMAGE ?? `${process.cwd()}/src/components/admin/help/content/records.ts`
);
const sample = {
  id: "REC-test",
  title: "Sample",
  type: "Minutes",
  docDate: "2026-10-02",
  status: "Draft",
  updatedAt: "2026-10-02T00:00:00.000Z",
};

beforeEach(() => {
  harness.discard = false;
});
describe("REC round 3 output regressions", () => {
  it("keeps record page CSS free of bespoke typography", () => {
    const css = readFileSync(
      process.env.REC_CSS_PREIMAGE ?? "styles/admin-page-records.css",
      "utf8",
    );
    expect(css).not.toMatch(/font-(?:size|weight)\s*:/);
  });
  it("explains the effect of every records help entry", () => {
    for (const [id, entry] of Object.entries(recordsHelp)) {
      expect(entry.what, id).toBeTruthy();
      expect(entry.changes?.length, id).toBeGreaterThan(0);
      expect(entry.publicSees, id).toBeTruthy();
    }
  });
  it("offers an authorized officer a request on a published record with corrections off", async () => {
    const { AdminIdentityProvider } = await import("@/components/admin/ui/admin-identity");
    const markup = renderToStaticMarkup(
      createElement(
        AdminIdentityProvider,
        {
          identity: {
            displayName: "Officer",
            email: "",
            accountId: "officer:records",
            isSuperAdmin: false,
          },
        },
        createElement(RecordDetailDialog, {
          open: true,
          record: { ...sample, status: "Published" },
          allowCorrections: false,
          onOpenChange: vi.fn(),
          onChanged: vi.fn(),
        }),
      ),
    );
    expect(markup).toContain('aria-label="Request deletion"');
    expect(markup).not.toContain('aria-label="Delete"');
  });
  it("offers exactly the types accepted by the server", () => {
    expect([...helpers.RECORD_TYPE_OPTIONS.slice(1)].sort()).toEqual([...RECORD_TYPES].sort());
  });
  it("keeps foreign query parameters when opening an actual rendered row", () => {
    const output = renderToStaticMarkup(
      createElement(RecordsExplorer, { records: [sample], today: "2026-10-02" }),
    );
    expect(output).toContain("foreign=preserve");
    expect(output).toContain("id=REC-test");
  });
  it("renders a single modal when the add form enters discard confirmation", () => {
    harness.discard = true;
    const output = renderToStaticMarkup(
      createElement(RecordFormDialog, {
        open: true,
        record: null,
        today: "2026-10-02",
        types: ["Minutes"],
        onOpenChange: vi.fn(),
        onSaved: vi.fn(),
      }),
    );
    expect(output.match(/role="dialog"/g)).toHaveLength(1);
    expect(output).toContain("Discard changes?");
  });
  it("renders History in the detail header", () => {
    const output = renderToStaticMarkup(
      createElement(RecordDetailDialog, {
        open: true,
        record: sample,
        onOpenChange: vi.fn(),
        onChanged: vi.fn(),
      }),
    );
    expect(output).toMatch(/<header><button>History<\/button><\/header>/);
  });
  it("names the corrections action for assistive tech", () => {
    const output = renderToStaticMarkup(
      createElement(RecordDetailDialog, {
        open: true,
        record: sample,
        onOpenChange: vi.fn(),
        onChanged: vi.fn(),
        allowCorrections: true,
        types: ["Minutes"],
      }),
    );
    expect(output).toContain(">Correct…</button>");
  });
  it("puts the recommended action last and keeps public-record removal secondary", () => {
    const recommended = {
      Draft: "Send for review",
      "Needs review": "Make public",
      Published: null,
      Archived: "Restore as draft",
    } as const;
    for (const status of ["Draft", "Needs review", "Published", "Archived"] as const) {
      const output = renderToStaticMarkup(
        createElement(RecordDetailDialog, {
          open: true,
          record: { ...sample, status },
          onOpenChange: vi.fn(),
          onChanged: vi.fn(),
          types: ["Minutes"],
        }),
      );
      const footer = output.slice(output.indexOf("Record status actions"));
      expect(footer.match(/data-variant="primary"/g) ?? []).toHaveLength(
        status === "Published" ? 0 : 1,
      );
      expect(footer).not.toContain('data-variant="danger"');
      if (recommended[status]) {
        expect(footer).toMatch(new RegExp(`data-variant="primary"[^>]*>${recommended[status]}<`));
        const lastButton = [...footer.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].at(-1);
        expect(lastButton?.[1]).toBe(recommended[status]);
      } else {
        expect(footer).toMatch(/data-variant="secondary"[^>]*>Unpublish</);
        expect(footer).toMatch(/data-variant="secondary"[^>]*>Archive</);
      }
    }
  });
  it("pages authorized history in tens with no duplicate events", async () => {
    const snapshot = Array.from({ length: 23 }, (_, index) => ({ id: `event-${index}` }));
    const load = vi.fn(async () => snapshot);
    const page = helpers.createRecordHistoryPager(load);
    expect(await page()).toEqual({ events: snapshot.slice(0, 10), nextCursor: "10" });
    expect(await page()).toEqual({ events: snapshot.slice(10, 20), nextCursor: "20" });
    expect(await page()).toEqual({ events: snapshot.slice(20), nextCursor: null });
    expect(load).toHaveBeenCalledTimes(1);
  });
  it("repeats page one when the view mounts twice, and still pages older events", async () => {
    const snapshot: { id: string }[] = Array.from({ length: 23 }, (_, index) => ({
      id: `event-${index}`,
    }));
    const load = vi.fn(async () => snapshot);
    // React StrictMode runs the mount effect twice and discards the first
    // result, so the surviving render must still be page one.
    const page: {
      (): Promise<{ events: { id: string }[]; nextCursor: string | null }>;
      reset: () => void;
    } = helpers.createRecordHistoryPager(load);
    const [first, repeated] = await Promise.all([page(), page()]);
    expect(first.events.map((entry) => entry.id)).toEqual(repeated.events.map((entry) => entry.id));
    expect(repeated.events).toHaveLength(10);
    expect(load).toHaveBeenCalledTimes(1);
    const second = await page();
    expect(second.events.map((entry) => entry.id)).toEqual(
      snapshot.slice(10, 20).map((entry) => entry.id),
    );
  });
  it("retries history at the same position after a reader rejection", async () => {
    const load = vi
      .fn()
      .mockRejectedValueOnce(new Error("reader unavailable"))
      .mockResolvedValueOnce([{ id: "retry-event" }]);
    const page = helpers.createRecordHistoryPager(load);
    await expect(page()).rejects.toThrow("reader unavailable");
    expect(await page()).toEqual({ events: [{ id: "retry-event" }], nextCursor: null });
  });
  it("requires Reload after transport rejection without leaking internal errors", async () => {
    const result = await helpers.runRecordWrite(async () => {
      throw new Error("internal storage detail");
    });
    expect(result.ok).toBe(false);
    expect(result.error.code).toBe("upstream_error");
    expect(result.error.fieldErrors.version).toContain("Reload");
    expect(result.error.message).not.toContain("internal storage detail");
  });
  it("preserves genuine action success and rejection results", async () => {
    const saved = { ok: true, mode: "sandbox", data: sample };
    const rejected = { ok: false, error: { code: "conflict", message: "Newer version" } };
    expect(await helpers.runRecordWrite(async () => saved)).toBe(saved);
    expect(await helpers.runRecordWrite(async () => rejected)).toBe(rejected);
  });
});
