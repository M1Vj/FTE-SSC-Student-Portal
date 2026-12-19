import type { ReactElement } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import type { AdminAccess } from "@/server/admin/permissions";

const state = vi.hoisted(() => ({
  access: {
    isSuperAdmin: false,
    sections: ["messages"],
    email: "",
    displayName: "",
  } as AdminAccess,
  settings: vi.fn(),
  messages: vi.fn(),
  contact: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/server/admin/permissions", () => ({
  requireAdminSection: async (section: string) => {
    if (!state.access.sections.includes(section as never)) throw new Error("forbidden");
    return state.access;
  },
}));
vi.mock("@/server/admin/get-store", () => ({
  getAdminStore: () => ({
    getAdminSettings: state.settings,
    listMessages: state.messages,
  }),
}));
vi.mock("@/server/admin/email", () => ({
  getEmailSettings: async () => ({ allowEmailReplies: true }),
}));
vi.mock("@/server/admin/message-contacts", () => ({ getMessageContact: state.contact }));
vi.mock("@/components/admin/messages/messages-view", () => ({ MessagesView: "message-view" }));
vi.mock("@/components/admin/messages/message-load-error", () => ({
  MessagesLoadError: "load-error",
}));
vi.mock("@/components/admin/ui", () => ({ LoadingRegion: "loading-region" }));

beforeEach(() => {
  vi.clearAllMocks();
  state.access = { isSuperAdmin: false, sections: ["messages"], email: "", displayName: "" };
  state.settings.mockResolvedValue({ allowCorrections: true, privateCanary: "PRIVATE_SETTINGS" });
  state.messages.mockResolvedValue([
    { id: "FB-001", status: "Resolved", updatedAt: "v1", internalNotes: [] },
  ]);
});

async function load() {
  const { default: page } = await import("../app/(admin)/admin/messages/page");
  const outer = page({ searchParams: Promise.resolve({ id: "FB-001" }) }) as ReactElement<{
    children: ReactElement<{ children: ReactElement }>;
  }>;
  const loader = outer.props.children.props.children;
  return await (
    loader.type as (props: unknown) => Promise<
      ReactElement<{
        allowCorrections: boolean;
        allowEmailReplies: boolean;
        senderEmails: unknown;
        versions: unknown;
      }>
    >
  )(loader.props);
}

it.each([true, false, "true", null, undefined])(
  "normalizes Messages officer correction flag=%s",
  async (flag) => {
    state.settings.mockResolvedValue({ allowCorrections: flag, privateCanary: "PRIVATE_SETTINGS" });
    const result = await load();
    expect(result.props.allowCorrections).toBe(flag === true);
    expect(JSON.stringify(result)).not.toContain("PRIVATE_SETTINGS");
    expect(result.props.allowEmailReplies).toBe(false);
    expect(result.props.senderEmails).toEqual({});
    expect(state.contact).not.toHaveBeenCalled();
  },
);
it.each([false, true])("preserves full-settings privacy for super=%s", async (superAdmin) => {
  state.access.isSuperAdmin = superAdmin;
  const { scopedReader } = await import("@/server/admin/reader");
  const reader = scopedReader(state.access);
  if (superAdmin) expect(await reader.getAdminSettings()).toHaveProperty("privateCanary");
  else expect(() => reader.getAdminSettings()).toThrow("Forbidden");
  expect((await load()).props.allowCorrections).toBe(true);
});
it("retains the genuine settings-failure fallback", async () => {
  state.settings.mockRejectedValue(new Error("private upstream failure"));
  const result = await load();
  expect(result.props.allowCorrections).toBe(false);
  expect(JSON.stringify(result)).not.toContain("private upstream");
});
it("keeps missing versions absent", async () => {
  state.messages.mockResolvedValue([{ id: "FB-001", status: "Resolved", internalNotes: [] }]);
  expect((await load()).props.versions).toEqual({});
});
it("rejects wrong-section and signed-out access before reading settings", async () => {
  for (const sections of [["projects"], []]) {
    state.access.sections = sections as AdminAccess["sections"];
    await expect(load()).rejects.toThrow("forbidden");
  }
  expect(state.settings).not.toHaveBeenCalled();
});
it.each([[], ["projects"], ["settings"]].map((sections) => ({ sections })))(
  "guards the Messages projection for $sections",
  async ({ sections }) => {
    state.access.sections = sections as AdminAccess["sections"];
    const { scopedReader } = await import("@/server/admin/reader");
    await expect(scopedReader(state.access).getMessageCorrectionSettings()).rejects.toThrow(
      "Forbidden",
    );
    expect(state.settings).not.toHaveBeenCalled();
  },
);
it.each(
  [["messages"], ["messages", "settings"], ["messages", "projects", "settings"]].map(
    (sections) => ({ sections }),
  ),
)("composes both projections without exposing settings for $sections", async ({ sections }) => {
  state.access.sections = sections as AdminAccess["sections"];
  const { scopedReader } = await import("@/server/admin/reader");
  const reader = scopedReader(state.access);
  expect(await reader.getMessageCorrectionSettings()).toEqual({ allowCorrections: true });
  if (sections.includes("projects"))
    expect(await reader.getProjectCorrectionSettings()).toEqual({ allowCorrections: true });
  expect(() => reader.getAdminSettings()).toThrow("Forbidden");
});
