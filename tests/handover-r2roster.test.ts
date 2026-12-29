import { act, createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StudentRosterSection } from "@/components/admin/settings/student-roster-section";

vi.mock("next/navigation", () => ({
  usePathname: () => "/admin/roster",
  useRouter: () => ({ prefetch() {}, push() {} }),
  useSearchParams: () => new URLSearchParams(),
}));

const jsdomModule = process.env.CLEARANCE_JSDOM_MODULE;
const first = "23-1-00001";
const second = "23-1-00002";
const handle = "00000000-0000-4000-8000-000000000011";

describe.skipIf(!jsdomModule)("student directory exports", () => {
  let win: Window & typeof globalThis;
  let root: import("react-dom/client").Root;
  let blob: Blob | undefined;
  let filename: string | undefined;
  afterEach(async () => {
    await act(async () => root?.unmount());
    win?.close();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function mount({ phone = false, archived = false, pending = false } = {}) {
    blob = undefined;
    filename = undefined;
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
    vi.spyOn(URL, "createObjectURL").mockImplementation((value) => {
      blob = value as Blob;
      return "blob:test";
    });
    vi.spyOn(win.HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      filename = this.download;
    });
    const { createRoot } = await import("react-dom/client");
    root = createRoot(document.querySelector("#root")!);
    const client = async (action: string) => ({
      sessionKey: "b".repeat(64),
      result:
        action === "inspect_roster"
          ? { status: "applied", receipt: { revision: 2 } }
          : {
              termId: "term",
              termLabel: "Term",
              pendingHandles: pending && action === "bootstrap" ? [handle] : [],
              roster: {
                revision: action === "reload" ? 2 : 1,
                identities: [
                  { studentId: first, name: "Anna" },
                  { studentId: second, name: "Beth" },
                ],
                profiles: { [second]: { name: "Beth", program: "Arts", year: "2", archived } },
                memberships: [],
              },
            },
    });
    await act(async () => root.render(createElement(StudentRosterSection, { client })));
  }

  const click = (label: string) =>
    act(async () => {
      const scope = document.querySelector("dialog[open]") ?? document;
      const item = [...scope.querySelectorAll("button")].find(
        (el) => el.textContent?.trim() === label || el.getAttribute("aria-label") === label,
      );
      expect(item, label).toBeDefined();
      item!.click();
    });
  async function download(label: string) {
    blob = undefined;
    filename = undefined;
    await click("More actions");
    await click(label);
    return downloadedText();
  }
  function downloadedText() {
    expect(filename).toBeTruthy();
    return blob!.text();
  }
  async function paste(text: string) {
    const event = new win.Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: { getData: () => text } });
    await act(async () => {
      document.querySelector('[role="grid"]')!.dispatchEvent(event);
    });
  }
  it("offers only the selected phone rows as selectable text and CSV after denial, then retries", async () => {
    await mount({ phone: true });
    const writeText = vi.fn().mockRejectedValueOnce(Error("denied")).mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText } });
    expect(document.querySelector('[role="grid"]')).toBeNull();
    await act(async () =>
      document.querySelector<HTMLInputElement>(`[aria-label="Select ${second}"]`)!.click(),
    );
    await click("More for selected students");
    await click("Copy");
    expect(writeText).toHaveBeenCalledWith(second + "\tBeth\tArts\t2");
    expect(document.body.textContent).not.toContain("in the grid");
    const area = document.querySelector<HTMLTextAreaElement>("dialog[open] textarea")!;
    expect(area.readOnly).toBe(true);
    expect(area.value).toBe(second + "\tBeth\tArts\t2");
    area.focus();
    expect(area.selectionEnd - area.selectionStart).toBe(area.value.length);
    await click("Download selected CSV");
    expect(await downloadedText()).toBe(
      "Student ID,Name,Program,Year\r\n" + second + ",Beth,Arts,2",
    );
    await click("Done");
    await click("More for selected students");
    await click("Copy");
    expect(document.querySelector("dialog[open]")).toBeNull();
    expect(document.body.textContent).toContain("Copied 1 row.");
  });

  it("ignores late clipboard denial after the phone selection is cleared", async () => {
    await mount({ phone: true });
    let deny!: () => void;
    const pending = new Promise<void>((_, reject) => {
      deny = () => reject(Error("denied"));
    });
    Object.defineProperty(navigator, "clipboard", { value: { writeText: () => pending } });
    await click("More actions");
    await click("Select all");
    await click("More for selected students");
    await click("Copy");
    await click("More for selected students");
    await click("Clear selection");
    await act(async () => deny());
    expect(document.querySelector("dialog[open]")).toBeNull();
    expect(document.body.textContent).not.toContain("Clipboard unavailable");
  });

  it("orders the saved CSV by saved values even when a draft reverses the sort", async () => {
    await mount();
    await paste(first + "\tZoe");
    await click("Name");
    expect(await download("Download saved CSV")).toBe(
      "Student ID,Name,Program,Year\r\n" + first + ",Anna,,\r\n" + second + ",Beth,Arts,2",
    );
    const draft = await download("Download draft CSV");
    expect(draft).toBe(
      "Student ID,Name,Program,Year\r\n" + second + ",Beth,Arts,2\r\n" + first + ",Zoe,,",
    );
    await click("Name");
    const descending = await download("Download saved CSV");
    expect(descending).toBe(draft.replace("Zoe", "Anna"));
  });

  it("distinguishes active and archived students in saved and draft all-student CSVs", async () => {
    await mount({ archived: true });
    await paste(first + "\t=Name");
    await click("Filter");
    const option = [...document.querySelectorAll("label")].find(
      (el) => el.textContent === "All students",
    )!;
    await act(async () => option.control!.click());
    const saved = await download("Download saved CSV");
    expect(saved).toBe(
      "Student ID,Name,Program,Year,Status\r\n" +
        first +
        ",Anna,,,Active\r\n" +
        second +
        ",Beth,Arts,2,Archived",
    );
    expect(await download("Download draft CSV")).toBe(saved.replace("Anna", "'=Name"));
    await act(async () => {
      document
        .querySelector('[role="grid"]')!
        .dispatchEvent(new win.KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    });
    await click("Archive");
    expect(await download("Download draft CSV")).toContain(first + ",'=Name,,,Archived");
    expect(await download("Download saved CSV")).toBe(saved);
  });

  it("keeps the keyboard shortcut available on a grid when the clipboard API is missing", async () => {
    await mount();
    await click("More actions");
    await click("Select all");
    await click("More for selected students");
    await click("Copy");
    expect(document.querySelector('[role="grid"]')).not.toBeNull();
    expect(document.body.textContent).toContain("Use Ctrl or ⌘ + C in the grid");
    expect(document.querySelector("dialog[open]")).toBeNull();
  });

  it("labels an unverified snapshot until the save is checked and refreshed", async () => {
    await mount({ pending: true });
    expect(document.body.textContent).toContain("may be out of date");
    await download("Download unverified snapshot CSV");
    expect(filename).toBe("student-roster-unverified-snapshot-active.csv");
    await click("Check save result");
    await click("Done");
    expect(document.body.textContent).not.toContain("may be out of date");
    await download("Download saved CSV");
    expect(filename).toBe("student-roster-saved-active.csv");
  });
});
