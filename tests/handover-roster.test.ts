import { act, createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeRow, issues } from "@/components/admin/settings/roster/draft";
import { reconcile, single, transform } from "@/components/admin/settings/roster/grid-state";
import { StudentRosterSection } from "@/components/admin/settings/student-roster-section";

vi.mock("next/navigation", () => ({
  usePathname: () => "/admin/roster",
  useRouter: () => ({ prefetch() {}, push() {} }),
  useSearchParams: () => new URLSearchParams(),
}));

const studentId = "23-1-00001";
const saved = (id: string) => {
  const original = {
    studentId: id,
    name: "Original",
    ledgerName: "Original",
    year: "1",
    program: "",
    archived: false,
  };
  return makeRow("saved-" + id, { ...original, original, revision: 1 });
};

it("never picks the first of two possible school IDs for a non-exact import", () => {
  const directory = [saved("23100001"), saved("23-100001")];
  for (const rows of [directory, [...directory].reverse(), [...directory, saved(studentId)]]) {
    const incoming = [{ studentId: "23 1 00001", name: "Other" }];
    const result = reconcile(rows, incoming, true);
    expect(result.updated).toBe(0);
    expect(result.updates[0].original).toBeUndefined();
    expect(issues(result.updates, new Set()).get("")?.studentId).toMatch(/multiple/i);
    const exact = reconcile(rows, [{ studentId: "23100001", name: "Other" }], true);
    expect(exact.updates[0].id).toBe("saved-23100001");
  }
});

it("keeps edited and deliberately cleared fields on ID paste while filling untouched fields", () => {
  const row = { ...saved(studentId), year: "", name: "Mine", evidence: "My source" };
  const result = transform(
    [row],
    single({ row: 0, column: 0 }),
    "paste",
    true,
    () => makeRow("new"),
    "23100001\tOther\tProgram\t2",
  );
  expect(result.updates).toMatchObject([{ name: "Mine", year: "", program: "Program" }]);
  expect(result.notice).toContain("Import list");
});

const jsdomModule = process.env.CLEARANCE_JSDOM_MODULE;
const handle = "00000000-0000-4000-8000-000000000011";
const pending = {
  status: "review",
  digest: "a".repeat(64),
  confirmationAllowed: true,
  rows: [{ studentId: "23-1-00002", name: "Separate", sourceRow: 1 }],
};

describe.skipIf(!jsdomModule)("mounted roster transitions", () => {
  let win: Window & typeof globalThis;
  let root: import("react-dom/client").Root;
  afterEach(async () => {
    await act(async () => root?.unmount());
    win?.close();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  async function mount(
    respond: (action: string, payload: Record<string, unknown>) => unknown,
    phone = false,
  ) {
    const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
    win = new JSDOM("<div id='root'></div>", { url: "https://example.test" }).window;
    for (const key of [
      "HTMLElement",
      "HTMLDialogElement",
      "Node",
      "Element",
      "document",
      "navigator",
      "sessionStorage",
    ] as const)
      vi.stubGlobal(key, win[key]);
    vi.stubGlobal("window", win);
    vi.stubGlobal("self", win);
    vi.stubGlobal("getComputedStyle", win.getComputedStyle.bind(win));
    vi.stubGlobal("requestAnimationFrame", (run: () => void) => setTimeout(run, 0));
    vi.stubGlobal("cancelAnimationFrame", clearTimeout);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    Object.defineProperty(win, "matchMedia", {
      value: () => ({ matches: phone, addEventListener() {}, removeEventListener() {} }),
    });
    win.HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    win.HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
    const { createRoot } = await import("react-dom/client");
    root = createRoot(document.querySelector("#root")!);
    const client = async (
      action: string,
      _session?: string,
      payload: Record<string, unknown> = {},
    ) => ({
      sessionKey: "b".repeat(64),
      result: await respond(action, payload),
    });
    await act(async () => root.render(createElement(StudentRosterSection, { client })));
  }
  const boot = (revision = 1, name = "Original", pendingHandles: string[] = []) => ({
    termId: "term",
    termLabel: "Term",
    pendingHandles,
    roster: { revision, identities: [{ studentId, name }], profiles: {}, memberships: [] },
  });
  const button = (label: string) =>
    [...document.querySelectorAll("button")].find((el) => el.textContent?.trim() === label);
  const click = (label: string) => act(async () => button(label)!.click());
  async function type(input: HTMLInputElement, value: string) {
    await act(async () => {
      input.focus();
      Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, "value")!.set!.call(
        input,
        value,
      );
      input.dispatchEvent(new win.Event("input", { bubbles: true }));
    });
  }
  async function escape() {
    await act(async () => {
      document
        .querySelector("dialog[open]")!
        .dispatchEvent(new win.Event("cancel", { cancelable: true }));
    });
  }
  async function paste(text: string) {
    const event = new win.Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: { getData: () => text } });
    await act(async () => {
      document.querySelector('[role="grid"]')!.dispatchEvent(event);
    });
  }
  async function refresh() {
    await act(async () =>
      document.querySelector<HTMLElement>('[aria-label="More actions"]')!.click(),
    );
    await click("Refresh list");
  }
  it("separates draft and saved CSVs and removes a pending archive from the active view only", async () => {
    await mount(() => boot());
    await paste(studentId + "\tDraft name\n23100003\tNew student");
    const downloads: string[] = [];
    const blobs: Blob[] = [];
    vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
      blobs.push(blob as Blob);
      return "blob:test";
    });
    vi.spyOn(win.HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloads.push(this.download);
    });
    async function download(label: string) {
      await act(async () =>
        document.querySelector<HTMLElement>('[aria-label="More actions"]')!.click(),
      );
      await click(label);
      return blobs.at(-1)!.text();
    }
    expect(await download("Download saved CSV")).toBe(
      "Student ID,Name,Program,Year\r\n23-1-00001,Original,,",
    );
    const draft = await download("Download draft CSV");
    expect(draft).toContain("New student");
    expect(draft).toContain("Draft name");
    expect(downloads).toEqual([
      "student-roster-saved-active.csv",
      "student-roster-draft-active.csv",
    ]);
    const grid = document.querySelector('[role="grid"]')!;
    for (const key of ["ArrowDown", "ArrowDown"])
      await act(async () => {
        grid.dispatchEvent(new win.KeyboardEvent("keydown", { key, bubbles: true }));
      });
    await click("Archive");
    expect(grid.textContent).not.toContain("Draft name");
    expect(await download("Download draft CSV")).not.toContain(studentId);
    expect(await download("Download saved CSV")).toContain("Original");
    await act(async () => document.querySelector<HTMLElement>('[aria-label="Undo"]')!.click());
    expect(grid.textContent).toContain("Draft name");
  });
  it("finds an archived student from an empty active view and moves a restored student out of Archived", async () => {
    const snapshot = boot();
    snapshot.roster.profiles = {
      [studentId]: { name: "Original", archived: true, program: "", year: "" },
    };
    await mount(() => snapshot);
    const grid = () => document.querySelector('[role="grid"]')!;
    expect(grid().textContent).not.toContain("Original");
    expect(button("Show all students")).toBeDefined();
    await click("Filter");
    const archived = [...document.querySelectorAll("label")].find(
      (el) => el.textContent === "Archived",
    )!;
    await act(async () => archived.control!.click());
    expect(grid().textContent).toContain("Original");
    await act(async () => {
      grid().dispatchEvent(new win.KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    });
    await click("Restore");
    expect(grid().textContent).not.toContain("Original");
    await click("Show all students");
    expect(grid().textContent).toContain("Original");
    expect(grid().querySelector('[data-state="Restored"]')).not.toBeNull();
  });
  it("shows both conflicting values, cancels without changes and applies the chosen value with undo", async () => {
    await mount((action) => (action === "reload" ? boot(2, "Latest") : boot()));
    await paste(studentId + "\tMine\tEngineering");
    await refresh();
    await click("Compare with latest list");
    const dialog = document.querySelector("dialog");
    expect(dialog?.textContent).toContain("Latest");
    expect(dialog?.textContent).toContain("Mine");
    await click("Cancel");
    expect(button("Review and save (1)")?.disabled).toBe(true);
    await click("Compare with latest list");
    await click("Use latest");
    expect(document.querySelector('[role="grid"]')?.textContent).toContain("Latest");
    expect(document.querySelector('[role="grid"]')?.textContent).toContain("Engineering");
    expect(button("Review and save (1)")?.disabled).toBe(false);
    await act(async () => document.querySelector<HTMLElement>('[aria-label="Undo"]')!.click());
    expect(document.querySelector('[role="grid"]')?.textContent).toContain("Mine");
    expect(button("Review and save (1)")?.disabled).toBe(true);
  });
  it("does not abandon another review into an occupied draft or replay after a failed recheck", async () => {
    let checks = 0;
    await mount((action) => {
      if (action === "reload") return boot(1, "Original", [handle]);
      if (action === "inspect_roster") {
        if (++checks === 2) throw Error("offline");
        if (checks === 3) return { status: "expired" };
        return pending;
      }
      return boot();
    });
    await paste(studentId + "\tMine");
    await refresh();
    await click("Check save result");
    expect(button("Go back to editing")).toBeUndefined();
    expect(document.body.textContent).toContain("separate draft");
    await act(async () =>
      document.querySelector<HTMLInputElement>(".rg-panel input[type=checkbox]")!.click(),
    );
    await click("Check save result");
    expect(button("Save these changes")?.disabled ?? true).toBe(true);
    await click("Check save result");
    await click("Dismiss expired save");
    expect(document.querySelector('[role="grid"]')?.textContent).toContain("Mine");
  });
  it("ignores a file that finishes reading after Cancel and reopen", async () => {
    await mount(() => boot());
    await click("Import list");
    let finish!: (value: ArrayBuffer) => void;
    const bytes = new Promise<ArrayBuffer>((resolve) => {
      finish = resolve;
    });
    const input = document.querySelector<HTMLInputElement>("input[type=file]")!;
    const file = new win.File([], "slow.csv");
    Object.defineProperty(file, "arrayBuffer", { value: () => bytes });
    Object.defineProperty(input, "files", { value: [file] });
    await act(async () => {
      input.dispatchEvent(new win.Event("change", { bubbles: true }));
    });
    expect(document.body.textContent).toContain("Reading the file");
    await click("Cancel");
    await click("Import list");
    await act(async () => finish(new TextEncoder().encode("ID,Name\n23100001,Other").buffer));
    expect(document.body.textContent).not.toContain("slow.csv");
    expect(document.querySelector("textarea")?.disabled).toBe(false);
  });
  it("keeps a phone edit through accidental dismissal and lets the officer deliberately discard it", async () => {
    await mount(() => boot(), true);
    await act(async () => document.querySelector<HTMLElement>(".rg-people button")!.click());
    const name = () => document.querySelector<HTMLInputElement>('[data-phone-field="name"]')!;
    await type(name(), "Typed");
    await escape();
    expect(document.querySelector("dialog[open]")?.textContent).toContain("Keep editing");
    await click("Keep editing");
    expect(name().value).toBe("Typed");
    await click("Cancel");
    await click("Discard changes");
    expect(document.querySelector("dialog[open]")).toBeNull();
    expect(document.querySelector(".rg-people")?.textContent).toContain("Original");
    expect(button("Review and save (1)")).toBeUndefined();
  });
  it("retains an open keyboard edit on multi-cell paste until committed", async () => {
    await mount(() => boot());
    const grid = document.querySelector('[role="grid"]')!;
    await act(async () => {
      grid.dispatchEvent(new win.KeyboardEvent("keydown", { key: "F2", bubbles: true }));
    });
    const editor = () => grid.querySelector("input");
    await type(editor()!, "23-1-00003");
    await paste("23100004\tOther");
    expect(editor()?.value).toBe("23-1-00003");
    expect(document.body.textContent).toContain("Finish editing");
    expect(grid.textContent).not.toContain("Other");
  });
  it("locks a stale list after an applied save until a successful refresh, without replaying", async () => {
    let reloads = 0;
    const calls: string[] = [];
    await mount((action) => {
      calls.push(action);
      if (action === "bootstrap") return boot(1, "Original", [handle]);
      if (action === "inspect_roster") return { status: "applied", receipt: { revision: 2 } };
      if (++reloads === 1) throw Error("offline");
      return boot(2, "Latest");
    });
    await click("Check save result");
    expect(document.body.textContent).toContain("Changes saved");
    expect(button("Add student")).toBeUndefined();
    await click("Done");
    expect(button("Add student")).toBeUndefined();
    await refresh();
    expect(button("Add student")).toBeDefined();
    expect(document.querySelector('[role="grid"]')?.textContent).toContain("Latest");
    expect(calls).toEqual(["bootstrap", "inspect_roster", "reload", "reload"]);
  });
  it("can recover excluded rows after Done without restoring already saved students", async () => {
    await mount((action, payload) => {
      if (action === "preview_roster") {
        const resolved = (payload.input as { resolutions: unknown[] }).resolutions.length;
        return {
          candidateCount: 1,
          sourceDigest: "a".repeat(64),
          unresolvedCount: resolved ? 0 : 1,
          reviewed: resolved ? [] : [{ row: 2, status: "needs_review", problems: ["missing_id"] }],
        };
      }
      if (action === "stage_roster") return { ...pending, handle: payload.handle };
      if (action === "confirm_roster") return { status: "applied", receipt: { revision: 2 } };
      return boot(action === "reload" ? 2 : 1);
    });
    await paste("23100002\tSeparate\n\tExcluded student");
    await click("Review and save (2)");
    const control = (text: string) =>
      [...document.querySelectorAll("label")].find((label) => label.textContent?.includes(text))!
        .control as HTMLInputElement;
    await act(async () => control("Exclude from this save").click());
    await type(control("Reason"), "Check later");
    await type(control("Source note"), "Register");
    await click("Check corrections");
    await act(async () => control("I checked the exact").click());
    await click("Save");
    expect(document.body.textContent).toContain("Changes saved");
    expect(document.body.textContent).toContain("Undo");
    await click("Done");
    await act(async () => document.querySelector<HTMLElement>('[aria-label="Undo"]')!.click());
    const grid = document.querySelector('[role="grid"]');
    expect(grid?.textContent).toContain("Excluded student");
    expect(grid?.textContent).not.toContain("Separate");
    expect(button("Review and save (1)")).toBeDefined();
  });
});
