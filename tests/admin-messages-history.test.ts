import type { ReactElement } from "react";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminMessage } from "@/domain/admin-data";
import type { HistoryPage } from "@/components/admin/ui/history";

// Exercise the dialog's real loader across server-prop replacements. The hook
// harness models dependency equality and ref persistence, not DOM rendering;
// the page spec separately exercises the real React/HistoryView lifecycle.
const runtime = vi.hoisted(() => ({
  slots: [] as unknown[],
  index: 0,
  view: "history",
  fetch: vi.fn(),
  addNote: vi.fn(),
  setStatus: vi.fn(),
  reply: vi.fn(),
}));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useRef: (value: unknown) => {
    const index = runtime.index++;
    return (runtime.slots[index] ??= { current: value });
  },
  useState: (value: unknown) => {
    const index = runtime.index++;
    if (!(index in runtime.slots)) {
      runtime.slots[index] = typeof value === "function" ? value() : value;
    }
    return [
      runtime.slots[index],
      (next: unknown) => {
        runtime.slots[index] = typeof next === "function" ? next(runtime.slots[index]) : next;
      },
    ];
  },
  useCallback: (callback: unknown, deps: unknown[]) => {
    const index = runtime.index++;
    const prior = runtime.slots[index] as { callback: unknown; deps: unknown[] } | undefined;
    if (!prior || deps.some((dep, i) => !Object.is(dep, prior.deps[i]))) {
      runtime.slots[index] = { callback, deps };
    }
    return (runtime.slots[index] as { callback: unknown }).callback;
  },
}));
vi.mock("@/components/admin/ui", () => ({
  Button: "button",
  DialogStack: "stack",
  ErrorSummary: "errors",
  HistoryButton: "history-button",
  HistoryView: "history-view",
  RadioGroupField: "radio",
  TextareaField: "textarea",
  TextField: "input",
  useToast: () => vi.fn(),
  useUnsavedChangesGuard: vi.fn(),
  useDialogStack: () => ({
    current: { id: runtime.view },
    stack: [],
    push: (view: { id: string }) => {
      runtime.view = view.id;
    },
    pop: () => {
      runtime.view = "detail";
    },
    reset: vi.fn(),
  }),
}));
vi.mock("@/components/admin/help/help-tip", () => ({ HelpTip: "help" }));
vi.mock("@/server/admin/actions/messages", () => ({
  addMessageNoteAction: runtime.addNote,
  setMessageStatusAction: runtime.setStatus,
}));
vi.mock("@/server/admin/actions/email", () => ({ replyToMessageAction: runtime.reply }));
vi.mock("@/server/admin/actions/history", () => ({ loadEntityHistoryPageAction: runtime.fetch }));

// MSG_DETAIL_SOURCE exists so a mutation run can point this suite at a scratch
// copy of the component. It must only ever name a real file: a typo would
// silently import nothing and leave the suite green, so the default path is
// resolved here and a non-existent override fails loudly.
const source = process.env.MSG_DETAIL_SOURCE ?? "../src/components/admin/messages/message-detail";
// The override names a module path without its extension, so every resolution
// the bundler would try is checked before the import runs.
const sourceCandidates = ["", ".ts", ".tsx"];
if (
  !sourceCandidates.some((extension) =>
    existsSync(resolve(new URL(source + extension, import.meta.url).pathname)),
  )
) {
  throw new Error(`MSG_DETAIL_SOURCE does not resolve to a file: ${source}`);
}
const {
  MessageDetailDialog,
  MessageNotesSection,
  MessageReplySection,
  MessageStatusSection,
  useMessageNotes,
} = await import(/* @vite-ignore */ source);
const message: AdminMessage = {
  id: "FB-MSG",
  topic: "History",
  sender: "Anonymous",
  message: "Test message",
  status: "New",
  date: "2026-10-01T00:00:00Z",
  internalNotes: [],
};
type StackElement = ReactElement<{
  stack: {
    current: { body: ReactElement<{ load: () => Promise<HistoryPage> }> };
    stack: Array<{
      history: ReactElement<{ children: ReactElement<{ onOpenHistory?: () => void }>[] }>;
    }>;
  };
}>;
function render(row = message) {
  runtime.index = 0;
  return MessageDetailDialog({
    message: row,
    open: true,
    onOpenChange: vi.fn(),
    onChanged: vi.fn(),
    allowCorrections: false,
    allowEmailReplies: false,
    isSuperAdmin: true,
    senderEmail: null,
    canCorrectStatus: false,
    version: "",
  }) as StackElement;
}
type Tree = ReactElement<{
  children?: unknown;
  disabled?: boolean;
  value?: unknown;
  onClick?: () => void;
  onChange?: (value: unknown) => void;
  onDraftChange?: (value: string) => void;
  onAddNote?: () => void;
  onBodyChange?: (value: string) => void;
}>;
function findType(node: Tree, type: unknown): Tree | undefined {
  if (!node || typeof node !== "object" || !("props" in node)) return;
  if (node.type === type) return node;
  const children = node.props.children;
  for (const child of Array.isArray(children) ? children.flat(Infinity) : [children]) {
    const found = findType(child as Tree, type);
    if (found) return found;
  }
}
function findText(node: Tree, text: string): Tree | undefined {
  if (!node || typeof node !== "object" || !("props" in node)) return;
  if (node.props.children === text) return node;
  const children = node.props.children;
  for (const child of Array.isArray(children) ? children.flat(Infinity) : [children]) {
    const found = findText(child as Tree, text);
    if (found) return found;
  }
}
function renderEditor(
  onChanged = vi.fn(),
  onOpenChange = vi.fn(),
  options: {
    allowEmailReplies?: boolean;
    isSuperAdmin?: boolean;
    senderEmail?: string | null;
  } = {},
) {
  runtime.index = 0;
  return MessageDetailDialog({
    message,
    open: true,
    onChanged,
    onOpenChange,
    allowCorrections: false,
    allowEmailReplies: false,
    isSuperAdmin: true,
    senderEmail: null,
    canCorrectStatus: false,
    version: "original-stamp",
    ...options,
  }) as ReactElement<{
    onOpenChange: (open: boolean) => void;
    stack: { current: { body: Tree; footer: Tree } };
  }>;
}
function events(count: number, prefix = "event") {
  return Array.from({ length: count }, (_, i) => ({
    id: `${prefix}-${i}`,
    label: `Event ${i}`,
    actor: "Council",
    at: "2026-10-01T00:00:00Z",
  }));
}
function loader(element: StackElement): () => Promise<HistoryPage> {
  const body = element.props.stack.current.body;
  const props = body.props as {
    load?: () => Promise<HistoryPage>;
    children?: ReactElement<{ load: () => Promise<HistoryPage> }>[];
  };
  return props.load ?? props.children!.at(-1)!.props.load;
}
beforeEach(() => {
  runtime.slots = [];
  runtime.index = 0;
  runtime.view = "history";
  runtime.fetch.mockReset().mockResolvedValue({
    ok: true,
    data: { events: events(10), hasOlder: true, cursor: "cursor-1" },
  });
  runtime.addNote.mockReset();
  runtime.setStatus.mockReset();
  runtime.reply.mockReset();
  vi.stubGlobal("window", { requestAnimationFrame: (callback: () => void) => callback() });
  vi.stubGlobal("document", { querySelector: () => null });
});
describe("message history lifecycle", () => {
  it("keeps the loader identity when refresh replaces the same message object", () => {
    const first = loader(render());
    const refreshed = loader(render({ ...message, internalNotes: ["New note"] }));
    expect(refreshed).toBe(first);
  });
  it("threads the server cursor across pages without duplicates", async () => {
    const load = loader(render());
    const first = await load();
    expect(first.events.map((event) => event.id)).toEqual(events(10).map((event) => event.id));
    expect(first.nextCursor).toBe("cursor-1");
    expect(runtime.fetch).toHaveBeenCalledTimes(1);
    expect(runtime.fetch).toHaveBeenCalledWith("message", "FB-MSG", 10, undefined);
    runtime.fetch.mockResolvedValue({
      ok: true,
      data: { events: events(3, "older"), hasOlder: false, cursor: null },
    });
    const second = await load();
    expect(second.events.map((event) => event.id)).toEqual(["older-0", "older-1", "older-2"]);
    expect(second.nextCursor).toBeNull();
    expect(runtime.fetch).toHaveBeenCalledTimes(2);
    expect(runtime.fetch).toHaveBeenLastCalledWith("message", "FB-MSG", 10, "cursor-1");
  });
  it("deduplicates StrictMode loads without refetching the first page", async () => {
    const load = loader(render());
    const [first, replay] = await Promise.all([load(), load()]);
    expect(first).toEqual(replay);
    expect(first.events.map((event) => event.id)).toEqual(events(10).map((event) => event.id));
    expect(runtime.fetch).toHaveBeenCalledTimes(1);
    runtime.fetch.mockResolvedValue({
      ok: true,
      data: { events: events(3, "older"), hasOlder: false, cursor: null },
    });
    expect((await load()).events[0].id).toBe("older-0");
  });
  it("retries a failed fetch at page one", async () => {
    runtime.fetch.mockRejectedValueOnce(new Error("Unavailable"));
    const load = loader(render());
    await expect(load()).rejects.toThrow("Unavailable");
    expect((await load()).events[0].id).toBe("event-0");
  });
  it("reopening history resets the snapshot and ignores an older pending request", async () => {
    let complete!: (value: unknown) => void;
    runtime.fetch.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
    );
    const firstRender = render();
    const oldLoad = loader(firstRender);
    const oldRequest = oldLoad();
    await vi.waitFor(() => expect(runtime.fetch).toHaveBeenCalledTimes(1));
    const history = firstRender.props.stack.stack[0].history.props.children.find(
      (child) => typeof child.props.onOpenHistory === "function",
    );
    expect(history).toBeDefined();
    history!.props.onOpenHistory!();
    runtime.fetch.mockResolvedValue({
      ok: true,
      data: { events: events(10, "fresh"), hasOlder: true, cursor: "fresh-cursor" },
    });
    const freshRequest = loader(render())();
    await vi.waitFor(() => expect(runtime.fetch).toHaveBeenCalledTimes(2));
    expect(runtime.fetch).toHaveBeenLastCalledWith("message", "FB-MSG", 10, undefined);
    const fresh = await freshRequest;
    expect(fresh.events[0].id).toBe("fresh-0");
    expect(fresh.nextCursor).toBe("fresh-cursor");
    complete({ ok: true, data: { events: events(10, "stale"), hasOlder: false, cursor: null } });
    await oldRequest;
    runtime.fetch.mockResolvedValueOnce({
      ok: true,
      data: { events: events(4, "older"), hasOlder: false, cursor: null },
    });
    const next = await loader(render())();
    expect(runtime.fetch).toHaveBeenLastCalledWith("message", "FB-MSG", 10, "fresh-cursor");
    expect(next.events.map((event) => event.id)).toEqual([
      "older-0",
      "older-1",
      "older-2",
      "older-3",
    ]);
    expect(next.nextCursor).toBeNull();
  });
  it("keeps the inline Add note action local until Save", () => {
    const onAddNote = vi.fn();
    const section = MessageNotesSection({
      messageId: message.id,
      notes: ["Concurrent note"],
      draft: "My note",
      onDraftChange: vi.fn(),
      onAddNote,
    });
    expect(JSON.stringify(section)).toContain("Concurrent note");
    const add = findText(section as Tree, "Add note")!;
    expect(add.props).toMatchObject({ className: "admin-kit-inline-add", disabled: false });
    add.props.onClick!();
    expect(onAddNote).toHaveBeenCalledOnce();
    expect(runtime.addNote).not.toHaveBeenCalled();
  });
  it("changes the status locally without a request or locking the draft", () => {
    const onChange = vi.fn();
    const section = MessageStatusSection({
      message,
      value: "New",
      pending: false,
      allowCorrections: false,
      canCorrect: false,
      onChange,
    });
    const control = findType(section as Tree, "radio")!;
    control.props.onChange!({ currentTarget: { value: "Resolved" } });
    expect(onChange).toHaveBeenCalledWith("Resolved");
    expect(runtime.setStatus).not.toHaveBeenCalled();
    const draft = MessageStatusSection({
      message,
      value: "Resolved",
      pending: false,
      allowCorrections: false,
      canCorrect: false,
      onChange,
    });
    expect(findType(draft as Tree, "radio")!.props.disabled).toBe(false);
  });
  it("sends the rendered version and note on Save, then closes", async () => {
    runtime.view = "detail";
    runtime.setStatus.mockResolvedValue({
      ok: true,
      data: { ...message, status: "In review", updatedAt: "next" },
    });
    runtime.addNote.mockResolvedValue({
      ok: true,
      data: {
        ...message,
        status: "In review",
        internalNotes: ["Concurrent note", "My note"],
        updatedAt: "note-stamp",
      },
    });
    const changed = vi.fn(),
      closed = vi.fn();
    let element = renderEditor(changed, closed);
    expect(findText(element.props.stack.current.footer, "Save")!.props.disabled).toBe(true);
    findType(element.props.stack.current.body, MessageStatusSection)!.props.onChange!("In review");
    findType(element.props.stack.current.body, MessageNotesSection)!.props.onDraftChange!(
      "My note",
    );
    element = renderEditor(changed, closed);
    const save = findText(element.props.stack.current.footer, "Save")!;
    expect(save.props.disabled).toBe(false);
    save.props.onClick!();
    await vi.waitFor(() => expect(closed).toHaveBeenCalledWith(false));
    expect(runtime.setStatus).toHaveBeenCalledOnce();
    expect(runtime.addNote).toHaveBeenCalledOnce();
    expect(runtime.setStatus.mock.calls[0][1].get("expectedUpdatedAt")).toBe("original-stamp");
    expect(runtime.addNote.mock.calls[0][1].get("note")).toBe("My note");
    expect(runtime.setStatus.mock.invocationCallOrder[0]).toBeLessThan(
      runtime.addNote.mock.invocationCallOrder[0],
    );
    expect(changed).toHaveBeenCalledOnce();
  });
  it("stages multiple notes and retries only the remaining notes after failure", async () => {
    runtime.view = "detail";
    runtime.addNote
      .mockResolvedValueOnce({ ok: true, data: { ...message, internalNotes: ["First note"] } })
      .mockResolvedValueOnce({ ok: false, error: { code: "unavailable", message: "Unavailable" } })
      .mockResolvedValueOnce({
        ok: true,
        data: { ...message, internalNotes: ["First note", "Second note"] },
      });
    const closed = vi.fn();
    for (const note of ["First note", "Second note"]) {
      let element = renderEditor(undefined, closed);
      findType(element.props.stack.current.body, MessageNotesSection)!.props.onDraftChange!(note);
      element = renderEditor(undefined, closed);
      findType(element.props.stack.current.body, MessageNotesSection)!.props.onAddNote!();
    }
    expect(runtime.addNote).not.toHaveBeenCalled();
    let element = renderEditor(undefined, closed);
    expect(JSON.stringify(element)).toContain("First note");
    expect(JSON.stringify(element)).toContain("Second note");
    findText(element.props.stack.current.footer, "Save")!.props.onClick!();
    await vi.waitFor(() =>
      expect(JSON.stringify(renderEditor(undefined, closed))).toContain('"Unavailable"'),
    );
    expect(closed).not.toHaveBeenCalled();
    element = renderEditor(undefined, closed);
    findText(element.props.stack.current.footer, "Save")!.props.onClick!();
    await vi.waitFor(() => expect(closed).toHaveBeenCalledWith(false));
    expect(runtime.addNote.mock.calls.map((call) => call[1].get("note"))).toEqual([
      "First note",
      "Second note",
      "Second note",
    ]);
  });
  it("preserves gated email replies and guards an unsent reply without enabling Save", async () => {
    runtime.view = "detail";
    expect(findText(renderEditor().props.stack.current.footer, "Reply by email")).toBeUndefined();
    const options = { allowEmailReplies: true, senderEmail: "sender@example.test" };
    const closed = vi.fn();
    let element = renderEditor(undefined, closed, options);
    findText(element.props.stack.current.footer, "Reply by email")!.props.onClick!();
    element = renderEditor(undefined, undefined, options);
    const reply = findType(element.props.stack.current.body, MessageReplySection)!;
    reply.props.onBodyChange!("Unsent reply");
    runtime.view = "detail";
    element = renderEditor(undefined, undefined, options);
    expect(findText(element.props.stack.current.footer, "Save")!.props.disabled).toBe(true);
    element.props.onOpenChange(false);
    expect(runtime.view).toBe("discard");
    expect(runtime.reply).not.toHaveBeenCalled();
    expect(runtime.addNote).not.toHaveBeenCalled();
    expect(runtime.setStatus).not.toHaveBeenCalled();
    runtime.view = "detail";
    runtime.setStatus.mockResolvedValue({ ok: true, data: { ...message, status: "In review" } });
    element = renderEditor(undefined, closed, options);
    findType(element.props.stack.current.body, MessageStatusSection)!.props.onChange!("In review");
    element = renderEditor(undefined, closed, options);
    findText(element.props.stack.current.footer, "Save")!.props.onClick!();
    await vi.waitFor(() => expect(runtime.setStatus).toHaveBeenCalledOnce());
    await vi.waitFor(() =>
      expect(
        findText(renderEditor(undefined, closed, options).props.stack.current.footer, "Save")!.props
          .disabled,
      ).toBe(true),
    );
    expect(closed).not.toHaveBeenCalled();
    runtime.view = "reply";
    expect(
      findType(
        renderEditor(undefined, closed, options).props.stack.current.body,
        MessageReplySection,
      )!.props,
    ).toMatchObject({ body: "Unsent reply" });
  });
  it("keeps the draft on conflict and Reload clears the error", async () => {
    runtime.view = "detail";
    runtime.setStatus.mockResolvedValue({
      ok: false,
      error: { code: "conflict", message: "Someone changed this item. Reload and review." },
    });
    const changed = vi.fn(),
      closed = vi.fn();
    let element = renderEditor(changed, closed);
    findType(element.props.stack.current.body, MessageStatusSection)!.props.onChange!("In review");
    element = renderEditor(changed, closed);
    findText(element.props.stack.current.footer, "Save")!.props.onClick!();
    await vi.waitFor(() => expect(runtime.setStatus).toHaveBeenCalledOnce());
    await vi.waitFor(() =>
      expect(JSON.stringify(renderEditor(changed, closed))).toContain("Someone changed this item."),
    );
    expect(changed).not.toHaveBeenCalled();
    expect(closed).not.toHaveBeenCalled();
    element = renderEditor(changed, closed);
    expect(findType(element.props.stack.current.body, MessageStatusSection)!.props.value).toBe(
      "In review",
    );
    findText(element.props.stack.current.body, "Reload")!.props.onClick!();
    expect(changed).toHaveBeenCalledOnce();
    expect(JSON.stringify(renderEditor(changed, closed))).not.toContain(
      "Someone changed this item.",
    );
  });
  it("retries only the unsaved note after a partial save", async () => {
    runtime.view = "detail";
    runtime.setStatus.mockResolvedValue({
      ok: true,
      data: { ...message, status: "In review", updatedAt: "status-stamp" },
    });
    runtime.addNote
      .mockResolvedValueOnce({ ok: false, error: { code: "unavailable", message: "Unavailable" } })
      .mockResolvedValueOnce({
        ok: true,
        data: { ...message, status: "In review", internalNotes: ["My note"] },
      });
    const changed = vi.fn(),
      closed = vi.fn();
    let element = renderEditor(changed, closed);
    findType(element.props.stack.current.body, MessageStatusSection)!.props.onChange!("In review");
    findType(element.props.stack.current.body, MessageNotesSection)!.props.onDraftChange!(
      "My note",
    );
    element = renderEditor(changed, closed);
    findText(element.props.stack.current.footer, "Save")!.props.onClick!();
    await vi.waitFor(() =>
      expect(JSON.stringify(renderEditor(changed, closed))).toContain("Status saved."),
    );
    expect(closed).not.toHaveBeenCalled();
    expect(changed).toHaveBeenCalledOnce();
    element = renderEditor(changed, closed);
    findText(element.props.stack.current.footer, "Save")!.props.onClick!();
    await vi.waitFor(() => expect(closed).toHaveBeenCalledWith(false));
    expect(changed).toHaveBeenCalledTimes(2);
    expect(runtime.setStatus).toHaveBeenCalledOnce();
    expect(runtime.addNote).toHaveBeenCalledTimes(2);
  });
  it("asks to discard an unsaved status without sending it", () => {
    runtime.view = "detail";
    let element = renderEditor();
    findType(element.props.stack.current.body, MessageStatusSection)!.props.onChange!("In review");
    element = renderEditor();
    element.props.onOpenChange(false);
    expect(runtime.view).toBe("discard");
    expect(runtime.setStatus).not.toHaveBeenCalled();
  });
  it("adopts changed note boundaries even when their joined text is identical", () => {
    runtime.index = 0;
    expect(useMessageNotes({ ...message, internalNotes: ["First\nSecond"] }).notes).toEqual([
      "First\nSecond",
    ]);
    runtime.index = 0;
    expect(useMessageNotes({ ...message, internalNotes: ["First", "Second"] }));
    runtime.index = 0;
    expect(useMessageNotes({ ...message, internalNotes: ["First", "Second"] }).notes).toEqual([
      "First",
      "Second",
    ]);
  });

  it("sends the exact subject and body, then shows the sent confirmation", async () => {
    runtime.reply.mockResolvedValue({
      ok: true,
      data: { testMode: true, to: "sender@example.test" },
    });
    const onSent = vi.fn();
    const props = {
      message,
      senderEmail: "sender@example.test",
      subject: "Re: Funds",
      body: "Thanks for writing.",
      onSubjectChange: vi.fn(),
      onBodyChange: vi.fn(),
      onSent,
    };
    type Tree = ReactElement<{ children?: Tree | Tree[] | string; onClick?: () => void }>;
    function byText(node: Tree, text: string): Tree | undefined {
      if (node.props.children === text) return node;
      const children = node.props.children;
      for (const child of Array.isArray(children) ? children : [children]) {
        if (child && typeof child === "object" && "props" in child) {
          const found = byText(child as Tree, text);
          if (found) return found;
        }
      }
      return undefined;
    }
    runtime.index = 0;
    const send = byText(MessageReplySection(props) as Tree, "Send reply")!;
    send.props.onClick!();
    await vi.waitFor(() => expect(onSent).toHaveBeenCalledOnce());
    expect(runtime.reply).toHaveBeenCalledOnce();
    const sent = runtime.reply.mock.calls[0][1] as FormData;
    expect(sent.get("subject")).toBe("Re: Funds");
    expect(sent.get("body")).toBe("Thanks for writing.");
    runtime.index = 0;
    expect(JSON.stringify(MessageReplySection(props))).toContain("Test mode: email not sent.");
  });

  it("disables Send while the body is empty and reports a failed send", async () => {
    runtime.reply.mockResolvedValue({
      ok: false,
      error: { code: "invalid_input", message: "The reply was rejected." },
    });
    const onSent = vi.fn();
    const props = {
      message,
      senderEmail: "sender@example.test",
      subject: "Re: Funds",
      body: "   ",
      onSubjectChange: vi.fn(),
      onBodyChange: vi.fn(),
      onSent,
    };
    type Tree = ReactElement<{ children?: Tree | Tree[] | string; onClick?: () => void }>;
    function byText(node: Tree, text: string): Tree | undefined {
      if (node.props.children === text) return node;
      const children = node.props.children;
      for (const child of Array.isArray(children) ? children : [children]) {
        if (child && typeof child === "object" && "props" in child) {
          const found = byText(child as Tree, text);
          if (found) return found;
        }
      }
      return undefined;
    }
    runtime.index = 0;
    const send = byText(MessageReplySection(props) as Tree, "Send reply")!;
    expect(send.props).toMatchObject({ disabled: true });
    send.props.onClick!();
    await vi.waitFor(() => expect(runtime.reply).toHaveBeenCalledOnce());
    runtime.index = 0;
    expect(JSON.stringify(MessageReplySection(props))).toContain("Reply could not be sent");
    expect(onSent).not.toHaveBeenCalled();
  });
});
