import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const mock = vi.hoisted(() => ({
  access: vi.fn(),
  terms: vi.fn(),
  current: vi.fn(),
  event: vi.fn(),
  settings: vi.fn(),
  list: vi.fn(),
}));
vi.mock("@/server/admin/permissions", () => ({ requireAdminSection: mock.access }));
vi.mock("@/server/admin/reader", () => ({
  adminReader: {
    for: () => ({
      listTerms: mock.terms,
      getCurrentTerm: mock.current,
      getEvent: mock.event,
      listEvents: mock.list,
    }),
  },
}));
vi.mock("@/server/admin/get-store", () => ({
  getAdminStore: () => ({ getAdminSettings: mock.settings }),
}));
vi.mock("@/components/admin/events/event-editor-client", () => ({ EventEditorClient: () => null }));
vi.mock("@/components/admin/events/events-explorer", () => ({ EventsExplorer: () => null }));
vi.mock("@/components/admin/events/events-load-error", () => ({ EventsLoadError: () => null }));
beforeEach(() => {
  vi.clearAllMocks();
  mock.access.mockResolvedValue({ sections: ["events"] });
  mock.terms.mockResolvedValue([{ id: "TERM-draft" }]);
  mock.current.mockResolvedValue({ id: "TERM-current" });
  mock.settings.mockResolvedValue({
    allowCorrections: false,
    internalOnly: "must not reach client",
  });
});
describe("Events route access and scoped editor data", () => {
  it("allows drafting when terms exist but there is no published current term", async () => {
    mock.current.mockRejectedValueOnce(new Error("No current term"));
    const { default: page } = await import("../app/(admin)/admin/events/new/page");
    const result = await page();
    expect(result.props).toMatchObject({
      event: null,
      currentTermId: "TERM-draft",
      allowCorrections: false,
    });
    expect(JSON.stringify(result.props)).not.toContain("internalOnly");
    expect(mock.access).toHaveBeenCalledWith("events");
  });
  it("passes the authorized reader version for draft and published events", async () => {
    const event = {
      id: "EVT-one",
      termId: "TERM-draft",
      updatedAt: "2026-10-04T00:00:00.123456Z",
      published: false,
    };
    mock.event.mockResolvedValue(event);
    const { default: page } = await import("../app/(admin)/admin/events/[id]/edit/page");
    const result = await page({ params: Promise.resolve({ id: event.id }) });
    expect(result.props).toMatchObject({ event });
    mock.event.mockResolvedValue({ ...event, published: true });
    expect((await page({ params: Promise.resolve({ id: event.id }) })).props).toMatchObject({
      event: { ...event, published: true },
    });
    expect(mock.event).toHaveBeenCalledWith(event.id);
  });
  it("checks access before any list, editor or settings read", async () => {
    mock.access.mockRejectedValue(new Error("forbidden"));
    const [list, create, edit] = await Promise.all([
      import("../app/(admin)/admin/events/page"),
      import("../app/(admin)/admin/events/new/page"),
      import("../app/(admin)/admin/events/[id]/edit/page"),
    ]);
    await expect(list.default()).rejects.toThrow("forbidden");
    await expect(create.default()).rejects.toThrow("forbidden");
    await expect(edit.default({ params: Promise.resolve({ id: "EVT-one" }) })).rejects.toThrow(
      "forbidden",
    );
    for (const read of [mock.terms, mock.current, mock.event, mock.settings, mock.list])
      expect(read).not.toHaveBeenCalled();
  });
});
