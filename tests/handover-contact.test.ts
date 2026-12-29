import { act, createElement, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FeedbackDialog } from "@/components/public/feedback-dialog";
import { MessageDetailDialog } from "@/components/admin/messages/message-detail";

const mocks = vi.hoisted(() => ({ reply: vi.fn(), toast: vi.fn(), status: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => mocks.toast }));
vi.mock("@/components/public/morph-dialog", () => ({
  morphPublicDialog: (_d: unknown, _t: unknown, _o: boolean, done?: () => void) => done?.(),
  disposePublicDialogMotion: vi.fn(),
  usePublicPickerMotion: vi.fn(),
}));
vi.mock("@/server/admin/actions/messages", () => ({
  addMessageNoteAction: vi.fn(),
  setMessageStatusAction: mocks.status,
}));
vi.mock("@/server/admin/actions/email", () => ({ replyToMessageAction: mocks.reply }));
vi.mock("@/components/admin/ui/permanent-delete-button", () => ({
  PermanentDeleteButton: () => null,
}));
vi.mock("@/components/admin/ui/reason-dialog", () => ({ isReasonValid: () => true }));
vi.mock("@/components/admin/ui", async () => {
  const { useState, createElement: h } = await import("react");
  type View = { id: string; body: ReactNode; footer?: ReactNode };
  return {
    useToast: () => mocks.toast,
    useUnsavedChangesGuard: vi.fn(),
    useDialogStack: (initial: View) => {
      const [current, push] = useState(initial);
      return { current, push, pop: () => push(initial) };
    },
    DialogStack: ({ stack }: { stack: { current: View; pop: () => void } }) =>
      h(
        "div",
        null,
        h("button", { onClick: stack.pop }, "Back"),
        stack.current.body,
        stack.current.footer,
      ),
    Button: ({ children, onClick, disabled }: React.ComponentProps<"button">) =>
      h("button", { onClick, disabled }, children),
    ErrorSummary: ({ title }: { title: string }) => h("div", { role: "alert" }, title),
    HistoryButton: () => null,
    HistoryView: () => null,
    RadioGroupField: ({ value, onChange, disabled }: React.ComponentProps<"select">) =>
      h(
        "select",
        { value, onChange, disabled },
        ["New", "In review", "Resolved"].map((status) =>
          h("option", { key: status, value: status }, status),
        ),
      ),
    TextField: ({ id, value, readOnly, onChange }: React.ComponentProps<"input">) =>
      h("input", { id, value, readOnly, onChange }),
    TextareaField: ({ id, value, onChange }: React.ComponentProps<"textarea">) =>
      h("textarea", { id, value, onChange }),
  };
});

const jsdomModule = process.env.FTE_JSDOM_MODULE;
describe.skipIf(!jsdomModule)("feedback from contact to the officer inbox", () => {
  let root: Root;
  let win: Window & typeof globalThis;
  const post = vi.fn<typeof fetch>();
  const field = (selector: string) => document.querySelector<HTMLTextAreaElement>(selector)!;
  const button = (label: string) =>
    [...document.querySelectorAll("button")].find((node) => node.textContent === label)!;
  const click = async (node: HTMLElement) => act(async () => node.click());
  async function type(selector: string, value: string) {
    await act(async () => {
      const input = field(selector);
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")!.set!.call(
        input,
        value,
      );
      input.dispatchEvent(new win.Event("input", { bubbles: true }));
    });
  }
  beforeEach(async () => {
    const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
    win = new JSDOM("<!doctype html><div id='app'></div>").window;
    for (const key of ["window", "document", "HTMLElement", "Event"] as const)
      vi.stubGlobal(key, key === "window" ? win : win[key]);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("requestAnimationFrame", () => 1);
    vi.stubGlobal("cancelAnimationFrame", () => {});
    vi.stubGlobal("fetch", post.mockReset());
    vi.clearAllMocks();
    win.matchMedia = () =>
      ({
        matches: false,
        addEventListener() {},
        removeEventListener() {},
      }) as unknown as MediaQueryList;
    win.HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    win.HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
    const { createRoot } = await import("react-dom/client");
    root = createRoot(document.getElementById("app")!);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    win.close();
    vi.unstubAllGlobals();
  });

  async function publicDraft(message = "Please review this proposal") {
    await act(async () => root.render(createElement(FeedbackDialog)));
    await click(field("#feedback"));
    await type("#feedbackMessage", message);
  }
  it("keeps duplicate risk and a private contact link beside the retry action after a 503", async () => {
    post.mockResolvedValueOnce(Response.json({ ok: false }, { status: 503 }));
    const contact = document.createElement("a");
    contact.dataset.feedbackContact = "";
    contact.href = "https://example.test/contact?term=fall&private=draft";
    document.body.append(contact);
    await publicDraft();
    await click(button("Send feedback"));
    const retry = button("Send again");
    const warning = retry.closest(".feedback-actions")?.querySelector("#feedbackRetry");
    expect(warning?.textContent).toContain("duplicate");
    expect(retry.getAttribute("aria-describedby")).toBe(warning?.id);
    expect(warning?.querySelector("a")?.getAttribute("href")).toBe("/contact?term=fall");
    expect(field("#feedbackMessage").value).toBe("Please review this proposal");
    expect(post).toHaveBeenCalledOnce();
  });
  it.each([
    new Response("<html>Offline</html>", { status: 200 }),
    Response.json({ ok: false }, { status: 201 }),
    new Response(null, { status: 204 }),
  ])("keeps the original draft after an unconfirmed 2xx receipt %#", async (response) => {
    post.mockResolvedValueOnce(response);
    await publicDraft();
    await click(button("Send feedback"));
    expect(field("#feedbackMessage").value).toBe("Please review this proposal");
    expect(document.querySelector("dialog")!.open).toBe(true);
    expect(document.body.textContent).toContain("duplicate");
    expect(mocks.toast).not.toHaveBeenCalled();
    expect(post).toHaveBeenCalledOnce();
  });
  it.each(["    ", "🌱".repeat(8001)])(
    "keeps invalid text intact and focuses it before sending %#",
    async (value) => {
      await publicDraft(value);
      await click(button("Send feedback"));
      expect(post).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(field("#feedbackMessage"));
      expect(field("#feedbackMessage").value).toBe(value);
    },
  );
  it("warns before leaving a closed draft and releases the warning after a receipt", async () => {
    const canLeave = () => win.dispatchEvent(new win.Event("beforeunload", { cancelable: true }));
    await publicDraft("🌱".repeat(8000));
    await click(field("#feedbackClose"));
    expect(canLeave()).toBe(false);
    await click(field("#feedback"));
    post.mockResolvedValueOnce(Response.json({ ok: true }, { status: 201 }));
    await click(button("Send feedback"));
    expect(canLeave()).toBe(true);
    expect(post).toHaveBeenCalledOnce();
  });
  it("keeps an optional invalid email editable and sends no invalid request", async () => {
    await publicDraft();
    await type("#feedbackEmail", "student@campus");
    await click(button("Send feedback"));
    expect(post).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(field("#feedbackEmail"));
    expect(field("#feedbackEmail").value).toBe("student@campus");
  });
  it("excludes identity on anonymous submission and never replays on timeout", async () => {
    post.mockRejectedValueOnce(new DOMException("Timeout", "TimeoutError"));
    await publicDraft();
    await type("#feedbackName", "Example");
    await type("#feedbackEmail", "example@example.test");
    await click(field("#anonymousFeedback"));
    await click(button("Send feedback"));
    const options = post.mock.calls[0][1]!;
    expect(JSON.parse(String(options.body))).toMatchObject({ name: "", email: "" });
    expect(options.signal).toBeDefined();
    expect(options.redirect).toBe("error");
    await click(field("#feedbackClose"));
    await click(field("#feedback"));
    expect(field("#feedbackMessage").value).toBe("Please review this proposal");
    expect(post).toHaveBeenCalledOnce();
    post.mockResolvedValueOnce(Response.json({ ok: true }, { status: 201 }));
    await click(field('[type="submit"]'));
    expect(post).toHaveBeenCalledTimes(2);
    expect(field("#feedbackMessage").value).toBe("");
  });

  it.each([true, false])("announces a response after closing, sent=%s", async (sent) => {
    const pending = Promise.withResolvers<Response>();
    post.mockReturnValueOnce(pending.promise);
    await publicDraft();
    await click(button("Send feedback"));
    await act(async () => {
      document
        .querySelector("dialog")!
        .dispatchEvent(
          new win.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
        );
    });
    expect(document.querySelector("dialog")!.open).toBe(false);
    await act(async () =>
      pending.resolve(Response.json({ ok: sent }, { status: sent ? 201 : 503 })),
    );
    expect(mocks.toast).toHaveBeenCalledWith(
      expect.stringContaining(sent ? "was sent" : "confirm"),
    );
    await click(field("#feedback"));
    expect(field("#feedbackMessage").value).toBe(sent ? "" : "Please review this proposal");
    expect(post).toHaveBeenCalledOnce();
  });
  async function officer(isSuperAdmin = true, version = "v1", status: "New" | "Resolved" = "New") {
    await act(async () =>
      root.render(
        createElement(MessageDetailDialog, {
          message: {
            id: "FB-1",
            sender: "Anonymous",
            topic: "Question",
            message: "Hello",
            date: "2026-10-01T00:00:00Z",
            status,
            internalNotes: [],
          },
          open: true,
          onOpenChange: vi.fn(),
          onChanged: vi.fn(),
          allowCorrections: false,
          allowEmailReplies: true,
          isSuperAdmin,
          senderEmail: "example@example.test",
          canCorrectStatus: false,
          version,
        }),
      ),
    );
  }
  it("keeps the note but drops a stale status choice when a refresh reveals a resolution", async () => {
    mocks.status.mockResolvedValueOnce({
      ok: false,
      error: { code: "conflict", message: "Reload for changes." },
    });
    await officer();
    await type("#message-note", "Follow up");
    const radio = document.querySelector("select")!;
    await act(async () => {
      radio.value = "In review";
      radio.dispatchEvent(new win.Event("change", { bubbles: true }));
    });
    await click(button("Save"));
    await click(button("Reload"));
    expect(button("Save").disabled).toBe(true);
    await officer(true, "v2", "Resolved");
    expect(radio.value).toBe("Resolved");
    expect(radio.disabled).toBe(true);
    expect(field("#message-note").value).toBe("Follow up");
    expect(button("Save").disabled).toBe(false);
    expect(mocks.status).toHaveBeenCalledOnce();
  });
  it("disallows unversioned status changes", async () => {
    await officer(true, "");
    expect(document.querySelector("select")!.disabled).toBe(true);
  });
  it("keeps the address out of an officer view without reply access", async () => {
    await officer(false);
    expect(document.querySelector("a[href^='mailto:']")).toBeNull();
    expect(button("Reply by email")).toBeUndefined();
  });
  it("distinguishes an email-only submission from an anonymous message", async () => {
    await officer();
    expect(document.querySelector("a[href^='mailto:']")?.textContent).toBe(
      "Email provided without a name",
    );
  });
  it.each(["throw", "upstream"])(
    "preserves a reply and warns on Back after %s",
    async (failure) => {
      if (failure === "throw") mocks.reply.mockRejectedValueOnce(new Error("Offline"));
      else
        mocks.reply.mockResolvedValueOnce({
          ok: false,
          error: { code: "upstream_error", message: "Try again." },
        });
      await officer();
      await click(button("Reply by email"));
      await type("#message-reply-body", "Council update");
      await click(button("Send reply"));
      expect(document.querySelector('[role="alert"]')?.textContent).toContain("unconfirmed");
      await click(button("Back"));
      expect(document.body.textContent).toContain("unconfirmed");
      await click(button("Reply by email"));
      expect(field("#message-reply-body").value).toBe("Council update");
      expect(mocks.reply).toHaveBeenCalledOnce();
    },
  );
  it("surfaces a missing reply history entry when the officer went Back during send", async () => {
    const pending = Promise.withResolvers<unknown>();
    mocks.reply.mockReturnValueOnce(pending.promise);
    await officer();
    await click(button("Reply by email"));
    await type("#message-reply-body", "Council update");
    await click(button("Send reply"));
    await click(button("Back"));
    expect(document.body.textContent).toContain("Sending reply");
    await act(async () =>
      pending.resolve({ ok: true, data: { testMode: false, historyRecorded: false } }),
    );
    expect(document.body.textContent).toContain("Don’t send it again");
    await click(button("Reply by email"));
    expect(button("Send reply")).toBeUndefined();
    expect(mocks.reply).toHaveBeenCalledOnce();
  });
  it("marks staged notes as unsaved until Save", async () => {
    await officer();
    await type("#message-note", "Follow up");
    await click(button("Add note"));
    expect(document.querySelector(".msg-note")?.textContent).toContain("Unsaved");
  });
  it("keeps overlong notes and replies intact and accepts exact Unicode limits", async () => {
    await officer();
    await type("#message-note", "🌱".repeat(1001));
    expect(button("Add note").disabled).toBe(true);
    expect(button("Save").disabled).toBe(true);
    await type("#message-note", "🌱".repeat(1000));
    expect(button("Add note").disabled).toBe(false);
    await click(button("Reply by email"));
    await type("#message-reply-body", "🌱".repeat(5001));
    expect(button("Send reply").disabled).toBe(true);
    expect(field("#message-reply-body").value).toBe("🌱".repeat(5001));
    await type("#message-reply-body", "🌱".repeat(5000));
    expect(button("Send reply").disabled).toBe(false);
    await type("#message-reply-subject", "🌱".repeat(121));
    expect(button("Send reply").disabled).toBe(true);
    expect(mocks.reply).not.toHaveBeenCalled();
  });
});
