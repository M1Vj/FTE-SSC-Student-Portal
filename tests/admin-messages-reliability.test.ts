import { act, createElement, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminMessage } from "@/domain/admin-data";

const mocks = vi.hoisted(() => ({
  addNote: vi.fn(),
  setStatus: vi.fn(),
  reply: vi.fn(),
  checkReply: vi.fn(),
  toast: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/server/admin/actions/messages", () => ({
  addMessageNoteAction: mocks.addNote,
  setMessageStatusAction: mocks.setStatus,
}));
vi.mock("@/server/admin/actions/email", () => ({
  replyToMessageAction: mocks.reply,
  checkMessageReplyAction: mocks.checkReply,
}));
vi.mock("@/components/admin/ui/permanent-delete-button", () => ({
  PermanentDeleteButton: () => null,
}));
vi.mock("@/components/admin/ui", async () => {
  const React = await import("react");
  return {
    Button: (props: {
      children: ReactNode;
      disabled?: boolean;
      loading?: boolean;
      onClick?: () => void;
    }) =>
      React.createElement(
        "button",
        { type: "button", disabled: props.disabled || props.loading, onClick: props.onClick },
        props.children,
      ),
    DialogStack: ({
      open,
      onOpenChange,
      stack,
    }: {
      open: boolean;
      onOpenChange: (open: boolean) => void;
      stack: {
        current: { id: string; title: string; body: ReactNode; footer?: ReactNode };
        pop: () => void;
      };
    }) =>
      open
        ? React.createElement(
            "div",
            { role: "dialog", "data-view": stack.current.id },
            stack.current.id !== "detail"
              ? React.createElement(
                  "button",
                  { type: "button", onClick: () => onOpenChange(false) },
                  "Back",
                )
              : null,
            stack.current.body,
            stack.current.footer,
          )
        : null,
    ErrorSummary: ({ title }: { title: string }) =>
      React.createElement("div", { role: "alert" }, title),
    HistoryButton: () => null,
    HistoryView: () => null,
    RadioGroupField: ({
      options,
      value,
      onChange,
    }: {
      options: Array<{ value: string; label: string }>;
      value: string;
      onChange: (event: { currentTarget: { value: string } }) => void;
    }) =>
      React.createElement(
        "fieldset",
        null,
        options.map((option) =>
          React.createElement(
            "label",
            { key: option.value },
            React.createElement("input", {
              type: "radio",
              name: "status",
              value: option.value,
              checked: value === option.value,
              onChange: () => onChange({ currentTarget: { value: option.value } }),
            }),
            option.label,
          ),
        ),
      ),
    TextField: ({
      id,
      label,
      value,
      readOnly,
      onChange,
    }: {
      id: string;
      label: string;
      value: string;
      readOnly?: boolean;
      onChange?: (event: { currentTarget: { value: string } }) => void;
    }) =>
      React.createElement(
        "label",
        { htmlFor: id },
        label,
        React.createElement("input", {
          id,
          value,
          readOnly,
          onChange: (e: Event) =>
            onChange?.({ currentTarget: { value: (e.target as HTMLInputElement).value } }),
        }),
      ),
    TextareaField: ({
      id,
      label,
      value,
      readOnly,
      disabled,
      onChange,
    }: {
      id: string;
      label: string;
      value: string;
      readOnly?: boolean;
      disabled?: boolean;
      onChange?: (event: { currentTarget: { value: string } }) => void;
    }) =>
      React.createElement(
        "label",
        { htmlFor: id },
        label,
        React.createElement("textarea", {
          id,
          value,
          readOnly,
          disabled,
          onChange: (e: Event) =>
            onChange?.({ currentTarget: { value: (e.target as HTMLTextAreaElement).value } }),
        }),
      ),
    useDialogStack: (initial: { id: string; title: string; body: ReactNode }) => {
      const [stack, setStack] = React.useState([initial]);
      return {
        current: stack.at(-1) ?? initial,
        stack,
        push: (next: { id: string; title: string; body: ReactNode }) =>
          setStack((current) => [...current, next]),
        pop: () => setStack((current) => (current.length > 1 ? current.slice(0, -1) : current)),
        reset: () => setStack([initial]),
      };
    },
    useToast: () => mocks.toast,
    useUnsavedChangesGuard: () => undefined,
  };
});

import { MessageDetailDialog } from "@/components/admin/messages/message-detail";

const domModule = process.env.FTE_JSDOM_MODULE;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const baseMessage: AdminMessage = {
  id: "FB-444",
  sender: "Synthetic Student",
  topic: "Clearance question",
  message: "How do I request clearance?",
  status: "New",
  date: "2026-12-08T00:00:00Z",
  internalNotes: [],
};

describe.skipIf(!domModule)(
  "Admin Messages reply and note reliability (#444, #446, #465, #272)",
  () => {
    let window: Window & typeof globalThis & { close(): void };
    let container: HTMLDivElement;
    let root: Root;

    const button = (label: string) =>
      Array.from(container.querySelectorAll("button")).find((b) => b.textContent === label);

    function setInputValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
      const proto =
        el.tagName === "TEXTAREA"
          ? window.HTMLTextAreaElement.prototype
          : window.HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, "value")!.set!;
      setter.call(el, value);
      el.dispatchEvent(new window.Event("input", { bubbles: true }));
      el.dispatchEvent(new window.Event("change", { bubbles: true }));
    }

    beforeEach(async () => {
      vi.clearAllMocks();
      const { JSDOM } = await import(/* @vite-ignore */ domModule!);
      window = new JSDOM("<!doctype html><body></body>", { url: "https://fake.invalid" }).window;
      for (const key of [
        "window",
        "document",
        "HTMLElement",
        "HTMLInputElement",
        "HTMLTextAreaElement",
        "Event",
      ] as const)
        vi.stubGlobal(key, key === "window" ? window : window[key]);
      vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
      const { createRoot } = await import("react-dom/client");
      container = document.body.appendChild(document.createElement("div"));
      root = createRoot(container);
    });

    afterEach(async () => {
      await act(async () => root.unmount());
      window.close();
      vi.unstubAllGlobals();
    });

    async function renderDialog(overrides?: Partial<Parameters<typeof MessageDetailDialog>[0]>) {
      await act(async () => {
        root.render(
          createElement(MessageDetailDialog, {
            message: baseMessage,
            open: true,
            onOpenChange: vi.fn(),
            onChanged: vi.fn(),
            allowCorrections: false,
            allowEmailReplies: true,
            isSuperAdmin: true,
            senderEmail: "student@example.invalid",
            canCorrectStatus: false,
            version: "v1",
            ...overrides,
          }),
        );
      });
    }

    it("locks Subject and Message readOnly while sending and keeps pending Send guard across Back + reopen Reply (#444, #446, #272)", async () => {
      const pendingReply = deferred<{
        ok: true;
        mode: "live";
        data: { testMode: boolean; historyRecorded: boolean };
      }>();
      mocks.reply.mockReturnValueOnce(pendingReply.promise);

      await renderDialog();
      await act(async () => button("Reply by email")!.click());

      const subject = container.querySelector<HTMLInputElement>("#message-reply-subject")!;
      const body = container.querySelector<HTMLTextAreaElement>("#message-reply-body")!;
      await act(async () => {
        setInputValue(subject, "Council reply");
        setInputValue(body, "Original reply payload");
      });

      await act(async () => button("Send reply")!.click());
      expect(mocks.reply).toHaveBeenCalledOnce();
      expect(subject.readOnly).toBe(true);
      expect(body.readOnly).toBe(true);
      expect(button("Send reply")!.disabled).toBe(true);
      expect(container.textContent).toContain("Sending…");

      // Attempted edits while pending must not overwrite the draft or payload.
      await act(async () => {
        setInputValue(subject, "Mutated subject");
        setInputValue(body, "Mutated body");
      });

      // Press Back (unmounts MessageReplySection) and reopen Reply while still pending.
      await act(async () => button("Back")!.click());
      expect(container.querySelector('[data-view="detail"]')).not.toBeNull();
      await act(async () => button("Reply by email")!.click());

      // Reopened Reply still shows Sending… and readOnly fields, blocking duplicate sends.
      const reopenedSubject = container.querySelector<HTMLInputElement>("#message-reply-subject")!;
      const reopenedBody = container.querySelector<HTMLTextAreaElement>("#message-reply-body")!;
      expect(reopenedSubject.readOnly).toBe(true);
      expect(reopenedBody.readOnly).toBe(true);
      expect(button("Send reply")!.disabled).toBe(true);
      expect(container.textContent).toContain("Sending…");
      await act(async () => button("Send reply")!.click());
      expect(mocks.reply).toHaveBeenCalledOnce();

      // Settle with History write failure (#272): confirmation appears once with no Send button.
      await act(async () =>
        pendingReply.resolve({
          ok: true,
          mode: "live",
          data: { testMode: false, historyRecorded: false },
        }),
      );
      expect(container.textContent).toContain("Reply sent to student@example.invalid.");
      expect(container.textContent).toContain(
        "We couldn’t confirm this reply was added to History. Don’t send it again.",
      );
      expect(button("Send reply")).toBeUndefined();
      expect(mocks.reply).toHaveBeenCalledOnce();
      const sentForm = mocks.reply.mock.calls[0][1] as FormData;
      expect(sentForm.get("subject")).toBe("Council reply");
      expect(sentForm.get("body")).toBe("Original reply payload");
    });

    it("restores one editable draft with no auto-retry if pending reply is refused after Back + reopen (#446)", async () => {
      const pendingReply = deferred<{
        ok: false;
        error: { code: string; message: string };
      }>();
      mocks.reply.mockReturnValueOnce(pendingReply.promise);

      await renderDialog();
      await act(async () => button("Reply by email")!.click());
      const body = container.querySelector<HTMLTextAreaElement>("#message-reply-body")!;
      await act(async () => setInputValue(body, "Keep this draft"));
      await act(async () => button("Send reply")!.click());
      await act(async () => button("Back")!.click());
      await act(async () => button("Reply by email")!.click());

      await act(async () =>
        pendingReply.resolve({
          ok: false,
          error: { code: "invalid_input", message: "Provider refused recipient." },
        }),
      );

      const restoredBody = container.querySelector<HTMLTextAreaElement>("#message-reply-body")!;
      expect(restoredBody.readOnly).toBe(false);
      expect(restoredBody.value).toBe("Keep this draft");
      expect(container.textContent).toContain("Reply could not be sent");
      expect(mocks.reply).toHaveBeenCalledOnce();
    });

    it("separates unconfirmed note save from definite refusal, offers read-only recheck, and keeps status-only Save from replaying (#465)", async () => {
      const onChanged = vi.fn();
      mocks.setStatus.mockResolvedValueOnce({
        ok: true,
        data: { ...baseMessage, status: "In review", updatedAt: "v2" },
      });
      mocks.addNote.mockResolvedValueOnce({
        ok: false,
        error: {
          code: "upstream_error",
          message: "The saved message could not be verified.",
          mutationApplied: true,
        },
      });

      await renderDialog({ onChanged });

      // Change status to In review and write an internal note.
      const inReview = container.querySelector<HTMLInputElement>('input[value="In review"]')!;
      await act(async () => inReview.click());
      const noteBox = container.querySelector<HTMLTextAreaElement>("#message-note")!;
      await act(async () => setInputValue(noteBox, "Follow up on payment receipt"));

      await act(async () => button("Save")!.click());
      expect(mocks.setStatus).toHaveBeenCalledOnce();
      expect(mocks.addNote).toHaveBeenCalledOnce();
      expect(container.textContent).toContain(
        "Status saved. Couldn't confirm whether your note was saved.",
      );
      expect(container.textContent).not.toContain("Your note wasn't saved.");
      expect(container.textContent).toContain("Follow up on payment receipt");
      expect(noteBox.value).toBe("");

      // Explicit read-only recheck issues zero writes.
      const callsBeforeRecheck = onChanged.mock.calls.length;
      await act(async () => button("Check saved notes")!.click());
      expect(onChanged).toHaveBeenCalledTimes(callsBeforeRecheck + 1);
      expect(mocks.addNote).toHaveBeenCalledOnce();

      // Even if server refresh returns identical note text, unconfirmed notice remains distinct until dismissed.
      await renderDialog({
        onChanged,
        message: {
          ...baseMessage,
          status: "In review",
          internalNotes: ["Follow up on payment receipt"],
        },
        version: "v2",
      });
      expect(container.textContent).toContain("Unconfirmed note draft");

      // A subsequent status-only Save must NOT replay the uncertain note.
      mocks.setStatus.mockResolvedValueOnce({
        ok: true,
        data: { ...baseMessage, status: "Resolved", updatedAt: "v3" },
      });
      const resolved = container.querySelector<HTMLInputElement>('input[value="Resolved"]')!;
      await act(async () => resolved.click());
      await act(async () => button("Save")!.click());
      expect(mocks.setStatus).toHaveBeenCalledTimes(2);
      expect(mocks.addNote).toHaveBeenCalledOnce();
    });

    it("locks a lost reply across Back and confirms only its own attempt without resending", async () => {
      mocks.reply.mockRejectedValueOnce(new Error("Lost response"));
      mocks.checkReply.mockResolvedValueOnce({
        ok: true,
        data: { confirmed: true, testMode: false },
      });
      await renderDialog();
      await act(async () => button("Reply by email")!.click());
      const body = () => container.querySelector<HTMLTextAreaElement>("#message-reply-body")!;
      await act(async () => setInputValue(body(), "Keep this reply"));
      await act(async () => button("Send reply")!.click());
      await act(async () => button("Back")!.click());
      await act(async () => button("Reply by email")!.click());
      expect(button("Send reply")).toBeUndefined();
      expect(body().readOnly).toBe(true);
      expect(body().value).toBe("Keep this reply");
      const attempt = mocks.reply.mock.calls[0][1].get("attempt");
      expect(attempt).toMatch(/^[a-f0-9-]{36}$/);
      await act(async () => button("Check delivery")!.click());
      expect(mocks.checkReply).toHaveBeenCalledWith(baseMessage.id, attempt);
      expect(mocks.reply).toHaveBeenCalledOnce();
      expect(container.textContent).toContain("Reply sent to");
    });

    it("keeps unknown outcomes locked until a warned retry with the same attempt", async () => {
      mocks.reply.mockResolvedValue({ ok: false, error: { code: "upstream_error" } });
      mocks.checkReply
        .mockRejectedValueOnce(new Error("offline"))
        .mockResolvedValueOnce({ ok: true, data: { confirmed: false } });
      await renderDialog();
      await act(async () => button("Reply by email")!.click());
      await act(async () =>
        setInputValue(
          container.querySelector<HTMLTextAreaElement>("#message-reply-body")!,
          "Question",
        ),
      );
      await act(async () => button("Send reply")!.click());
      await act(async () => button("Check delivery")!.click());
      expect(button("Send again anyway")).toBeUndefined();
      await act(async () => button("Check delivery")!.click());
      expect(mocks.reply).toHaveBeenCalledOnce();
      expect(container.textContent).toContain("duplicate");
      await act(async () => button("Send again anyway")!.click());
      expect(mocks.reply).toHaveBeenCalledTimes(2);
      expect(Object.fromEntries(mocks.reply.mock.calls[1][1])).toEqual({
        ...Object.fromEntries(mocks.reply.mock.calls[0][1]),
        retry: "true",
      });
      expect(button("Send again anyway")).toBeUndefined();
      expect(button("Send reply")).toBeUndefined();
    });

    it("restores an uncertain note without overwriting a new draft or writing again", async () => {
      mocks.addNote.mockRejectedValueOnce(new Error("Offline"));
      await renderDialog();
      const note = container.querySelector<HTMLTextAreaElement>("#message-note")!;
      await act(async () => setInputValue(note, "Recover this"));
      await act(async () => button("Save")!.click());
      await act(async () => setInputValue(note, "Other draft"));
      expect(button("Restore to draft")!.disabled).toBe(true);
      await act(async () => button("Add note")!.click());
      await act(async () => button("Restore to draft")!.click());
      expect(note.value).toBe("Recover this");
      expect(container.textContent).toContain("Other draft");
      expect(button("Restore to draft")).toBeUndefined();
      expect(mocks.addNote).toHaveBeenCalledOnce();
    });

    it("keeps a pre-send outage editable and distinguishes unavailable controls from denied ones", async () => {
      mocks.reply.mockResolvedValueOnce({
        ok: false,
        notAttempted: true,
        error: { code: "upstream_error", message: "Settings unavailable." },
      });
      const onChanged = vi.fn();
      await renderDialog({
        message: { ...baseMessage, status: "Resolved" },
        allowEmailReplies: false,
        repliesUnavailable: true,
        correctionsUnavailable: true,
        onChanged,
      });
      expect(button("Reply by email")).toBeUndefined();
      expect(container.textContent).toContain("Couldn’t check email");
      expect(container.textContent).toContain("Couldn’t check whether");
      expect(container.textContent).not.toContain("Enable corrections");
      expect(container.textContent).not.toContain("turned off");
      await act(async () => button("Retry availability check")!.click());
      expect(onChanged).toHaveBeenCalledOnce();
      expect(mocks.reply).not.toHaveBeenCalled();
      await renderDialog({ version: "v2" });
      await act(async () => button("Reply by email")!.click());
      const body = container.querySelector<HTMLTextAreaElement>("#message-reply-body")!;
      await act(async () => setInputValue(body, "Draft"));
      await act(async () => button("Send reply")!.click());
      expect(body.readOnly).toBe(false);
      expect(body.value).toBe("Draft");
      expect(button("Send reply")!.disabled).toBe(false);
      expect(button("Check delivery")).toBeUndefined();
    });

    it("still labels a definite pre-write refusal as 'Your note wasn't saved' (#465)", async () => {
      mocks.setStatus.mockResolvedValueOnce({
        ok: true,
        data: { ...baseMessage, status: "In review", updatedAt: "v2" },
      });
      mocks.addNote.mockResolvedValueOnce({
        ok: false,
        error: {
          code: "conflict",
          message: "This message already has the maximum number of notes.",
        },
      });

      await renderDialog();
      const inReview = container.querySelector<HTMLInputElement>('input[value="In review"]')!;
      await act(async () => inReview.click());
      const noteBox = container.querySelector<HTMLTextAreaElement>("#message-note")!;
      await act(async () => setInputValue(noteBox, "Refused note"));
      await act(async () => button("Save")!.click());

      expect(container.textContent).toContain("Status saved. Your note wasn't saved.");
      expect(container.textContent).not.toContain("Unconfirmed note draft");
      expect(noteBox.value).toBe("Refused note");
    });
  },
);

describe("SupabaseAdminStore.addMessageNote refusal vs unconfirmed classification (#465)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("marks capacity/404/409 as definite refusals and 5xx/unreadable/unverifiable replies as mutationApplied", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);
    const { SupabaseAdminStore } = await import("@/server/admin/supabase-store");
    const store = new SupabaseAdminStore("https://example.supabase.co", "service-role-test-key");
    const ctx = { actor: "officer@example.invalid", requestId: "req-465" };

    // Definite capacity refusal (SQLSTATE 54000)
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ code: "54000", message: "Note limit reached" }), {
        status: 400,
      }),
    );
    const cap = await store.addMessageNote("FB-001", "Note", ctx);
    expect(cap).toMatchObject({ ok: false, error: { code: "conflict" } });
    expect(!cap.ok && cap.error.mutationApplied).toBeUndefined();

    // Ambiguous 503 after write endpoint called
    fetchMock.mockResolvedValueOnce(new Response("Gateway timeout", { status: 503 }));
    const timeout = await store.addMessageNote("FB-001", "Note", ctx);
    expect(timeout).toMatchObject({
      ok: false,
      error: { code: "upstream_error", mutationApplied: true },
    });

    // Ambiguous 200 with unreadable body
    fetchMock.mockResolvedValueOnce(new Response("not-json", { status: 200 }));
    const unreadable = await store.addMessageNote("FB-001", "Note", ctx);
    expect(unreadable).toMatchObject({
      ok: false,
      error: { code: "upstream_error", mutationApplied: true },
    });

    // Ambiguous 200 with unverifiable row shape
    fetchMock.mockResolvedValueOnce(Response.json([{ id: "FB-001" }], { status: 200 }));
    const unverifiable = await store.addMessageNote("FB-001", "Note", ctx);
    expect(unverifiable).toMatchObject({
      ok: false,
      error: { code: "upstream_error", mutationApplied: true },
    });
  });
});
