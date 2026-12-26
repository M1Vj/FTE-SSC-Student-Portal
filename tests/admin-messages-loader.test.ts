import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminMessage } from "@/domain/admin-data";

const state = vi.hoisted(() => ({
  superAdmin: true,
  replies: true,
  contact: vi.fn(async () => "sender@example.test"),
  messages: vi.fn(async () => [{ id: "FB-001" }, { id: "FB-002" }]),
  settingsThrows: false,
  emailThrows: false,
}));
vi.mock("server-only", () => ({}));
vi.mock("@/server/admin/permissions", () => ({
  requireAdminSection: vi.fn(async () => ({ isSuperAdmin: state.superAdmin })),
}));
vi.mock("@/server/admin/reader", () => ({
  adminReader: {
    for: () => ({
      listMessages: state.messages,
      getMessageCorrectionSettings: async () => {
        if (state.settingsThrows) throw new Error("settings down");
        return { allowCorrections: false };
      },
      getEmailSettings: async () => {
        if (state.emailThrows) throw new Error("email settings down");
        return { allowEmailReplies: state.replies };
      },
    }),
  },
}));
vi.mock("@/server/admin/message-contacts", () => ({ getMessageContact: state.contact }));
vi.mock("@/components/admin/messages/messages-view", () => ({ MessagesView: "message-view" }));
vi.mock("@/components/admin/messages/message-load-error", () => ({
  MessagesLoadError: "load-error",
}));
vi.mock("@/components/admin/ui", () => ({ LoadingRegion: "loading-region" }));

async function load(id?: string) {
  const { default: page } = await import("../app/(admin)/admin/messages/page");
  const element = Reflect.apply(page, undefined, [
    { searchParams: Promise.resolve({ id }) },
  ]) as ReactElement;
  const suspense = (element.props as { children: ReactElement }).children;
  const loader = (suspense.props as { children: ReactElement }).children;
  const component = loader.type as (props: unknown) => Promise<
    ReactElement<{
      senderEmails?: Record<string, string | null>;
      allowCorrections?: boolean;
      allowEmailReplies?: boolean;
      correctionsUnavailable?: boolean;
      repliesUnavailable?: boolean;
      messages?: readonly AdminMessage[];
    }>
  >;
  return component(loader.props);
}

beforeEach(() => {
  vi.clearAllMocks();
  state.superAdmin = true;
  state.replies = true;
});

describe("message loader contact boundary", () => {
  it("serializes only the contact for the authorized selected message", async () => {
    const result = await load("FB-002");
    expect(state.contact).toHaveBeenCalledExactlyOnceWith("FB-002", { reportUnavailable: true });
    expect(result.props.senderEmails).toEqual({ "FB-002": "sender@example.test" });
  });

  it("ships internal notes only for the message whose dialog is open", async () => {
    state.messages.mockResolvedValue([
      { id: "FB-001", internalNotes: ["Officer note A"] },
      { id: "FB-002", internalNotes: ["Officer note B"] },
    ] as never);
    const selected = await load("FB-002");
    const rows = (selected.props.messages ?? []) as readonly AdminMessage[];
    expect(rows.find((row) => row.id === "FB-002")?.internalNotes).toEqual(["Officer note B"]);
    // Every other row must travel without the register's officer notes.
    expect(rows.find((row) => row.id === "FB-001")?.internalNotes).toEqual([]);
  });

  it.each([undefined, "FB-UNKNOWN", "x".repeat(129)])(
    "does not read contacts for invalid or missing selection %s",
    async (id) => {
      const result = await load(id);
      expect(state.contact).not.toHaveBeenCalled();
      expect(result.props.senderEmails).toEqual({});
    },
  );

  it.each(["off", "officer"])(
    "does not read contacts when replies are unavailable: %s",
    async (mode) => {
      state.replies = mode !== "off";
      state.superAdmin = mode !== "officer";
      const result = await load("FB-002");
      expect(state.contact).not.toHaveBeenCalled();
      expect(result.props.senderEmails).toEqual({});
    },
  );

  it("nulls the contact when the contact read throws", async () => {
    state.contact.mockRejectedValueOnce(new Error("contacts down"));
    const result = await load("FB-002");
    expect(result.props.senderEmails).toEqual({ "FB-002": null });
    expect(result.props.repliesUnavailable).toBe(true);
  });
});

describe("message loader failure branches", () => {
  it("renders the load error when the message list throws", async () => {
    state.messages.mockRejectedValueOnce(new Error("store down"));
    const element = await load("FB-002");
    expect(element.type).toBe("load-error");
  });

  it("fails closed on settings reads: no corrections, no replies, no contacts", async () => {
    state.settingsThrows = true;
    state.emailThrows = true;
    try {
      const result = await load("FB-002");
      expect(result.props.allowCorrections).toBe(false);
      expect(result.props.allowEmailReplies).toBe(false);
      expect(result.props.correctionsUnavailable).toBe(true);
      expect(result.props.repliesUnavailable).toBe(true);
      expect(state.contact).not.toHaveBeenCalled();
      expect(result.props.senderEmails).toEqual({});
    } finally {
      state.settingsThrows = false;
      state.emailThrows = false;
    }
  });
});
