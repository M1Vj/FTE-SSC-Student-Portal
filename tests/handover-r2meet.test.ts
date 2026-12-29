import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { meetingsPageHref, parseMeetingWhen } from "@/components/admin/meetings/meeting-helpers";
import * as identity from "@/components/admin/ui/admin-identity";

const create = vi.hoisted(() => vi.fn());
vi.mock("@/server/admin/actions/meetings", () => ({ createMeetingAction: create }));
vi.mock("server-only", () => ({}));

describe("legacy Past links", () => {
  const current = new URLSearchParams("status=past&q=hall&page=3");
  it.each([
    { when: "upcoming", page: 1 },
    { when: "upcoming", q: "", types: [], date: null, page: 1, meeting: null },
  ] as const)("resets to Upcoming after %o", (next) => {
    const params = new URL(meetingsPageHref(current, next), "https://example.test").searchParams;
    expect(parseMeetingWhen(params.get("when") ?? params.get("status"))).toBe("upcoming");
    expect(params.has("status")).toBe(false);
    expect(params.get("q")).toBe("q" in next ? null : "hall");
  });

  it("preserves the legacy filter through unrelated navigation", () => {
    const href = meetingsPageHref(current, { page: 2 });
    expect(href).toContain("status=past");
  });
});

const jsdomModule = process.env.FTE_JSDOM_MODULE;
describe.skipIf(!jsdomModule)("meeting creation recovery", () => {
  let dom: { window: Window & typeof globalThis };
  let root: Root;
  const onCreated = vi.fn();
  const today = "2026-12-24";
  beforeAll(async () => {
    const { JSDOM } = (await import(/* @vite-ignore */ jsdomModule!)) as {
      JSDOM: new (html: string, options: { url: string }) => typeof dom;
    };
    dom = new JSDOM("<!doctype html><body></body>", { url: "https://example.test/admin/meetings" });
    for (const key of [
      "window",
      "document",
      "navigator",
      "FormData",
      "HTMLElement",
      "HTMLInputElement",
      "HTMLFormElement",
      "Event",
      "Node",
      "Element",
    ] as const)
      vi.stubGlobal(key, dom.window[key]);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => run(0));
    dom.window.HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    dom.window.HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
    dom.window.HTMLElement.prototype.scrollIntoView = vi.fn();
  });
  beforeEach(async () => {
    create.mockReset();
    onCreated.mockReset();
    const { createRoot } = await import("react-dom/client");
    root = createRoot(document.body.appendChild(document.createElement("div")));
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    vi.restoreAllMocks();
    dom.window.sessionStorage.clear();
    document.body.replaceChildren();
  });
  afterAll(() => {
    dom.window.close();
    vi.unstubAllGlobals();
  });

  async function enterTitle(value: string) {
    const title = document.querySelector<HTMLInputElement>("#meeting-title")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(title, value);
      title.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }

  async function draft(mode: "past" | "schedule", expectedTermId?: string) {
    const { MeetingScheduleDialog } =
      await import("@/components/admin/meetings/meeting-schedule-dialog");
    await act(async () =>
      root.render(
        createElement(MeetingScheduleDialog, {
          open: true,
          today,
          mode,
          expectedTermId,
          initialDate: mode === "past" ? "2026-12-20" : today,
          onOpenChange: vi.fn(),
          onCreated,
        }),
      ),
    );
    await enterTitle("Council");
    return document.querySelector<HTMLFormElement>("#meeting-form")!;
  }

  it.each(["original", "current"])(
    "keeps the meeting key with its %s term until explicit reset",
    async (term) => {
      vi.spyOn(identity, "opaqueAccountKey").mockResolvedValue("test-owner");
      const slot = "admin:meeting-create:v2:test-owner";
      const marker = { termId: "original", key: crypto.randomUUID() };
      const storage = dom.window.sessionStorage;
      storage.setItem(slot, JSON.stringify(marker));
      create.mockResolvedValue({
        ok: false,
        error: { code: "invalid_input", message: "Check title" },
      });
      const form = await draft("schedule", term);
      expect(new FormData(form).get("expectedTermId")).toBe("original");
      expect(new FormData(form).get("creationKey")).toBe(marker.key);
      if (term === "current") {
        await act(async () => form.requestSubmit());
        expect(create).not.toHaveBeenCalled();
        expect(storage.getItem(slot)).toBe(JSON.stringify(marker));
        const reset = form.querySelector<HTMLButtonElement>('[role="status"] button')!;
        expect(reset.textContent).toContain("Start a new meeting in the current term");
        await act(async () => reset.click());
        expect(storage.getItem(slot)).toBeNull();
        expect(new FormData(form).get("creationKey")).not.toBe(marker.key);
      }
      await act(async () => form.requestSubmit());
      expect(create).toHaveBeenCalledTimes(1);
      const sent = create.mock.calls[0]![1] as FormData;
      expect(sent.get("expectedTermId")).toBe(term);
      expect(sent.get("title")).toBe("Council");
      expect(JSON.parse(storage.getItem(slot)!)).toEqual({
        termId: term,
        key: sent.get("creationKey"),
      });
    },
  );

  it("lets a reviewed same-term conflict start a fresh meeting without remounting", async () => {
    vi.spyOn(identity, "opaqueAccountKey").mockResolvedValue("test-owner");
    const slot = "admin:meeting-create:v2:test-owner";
    const marker = { termId: "original", key: crypto.randomUUID() };
    const storage = dom.window.sessionStorage;
    storage.setItem(slot, JSON.stringify(marker));
    create
      .mockResolvedValueOnce({
        ok: false,
        error: { code: "conflict", message: "Another meeting already used this request." },
      })
      .mockResolvedValueOnce({
        ok: true,
        mode: "live",
        data: { id: "MEET-NEW", date: today },
      });

    const form = await draft("schedule", "original");
    await act(async () => form.requestSubmit());
    expect(create).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).toContain("Another meeting already used this request.");
    expect(storage.getItem(slot)).toBe(JSON.stringify(marker));

    const reset = form.querySelector<HTMLButtonElement>('[role="status"] button')!;
    expect(reset.textContent).toContain("Start a new meeting");
    await act(async () => reset.click());
    expect(storage.getItem(slot)).toBeNull();
    expect(document.querySelector(".meetings-form-error")).toBeNull();
    expect(document.activeElement?.id).toBe("meeting-title");
    expect(new FormData(form).get("creationKey")).not.toBe(marker.key);

    await act(async () => form.requestSubmit());
    expect(create).toHaveBeenCalledTimes(2);
    const second = create.mock.calls[1]![1] as FormData;
    expect(second.get("expectedTermId")).toBe("original");
    expect(second.get("creationKey")).not.toBe(marker.key);
    expect(onCreated).toHaveBeenCalledTimes(1);
  });

  it("offers an in-place reset on a fresh first-submit meeting conflict and restores focus", async () => {
    vi.spyOn(identity, "opaqueAccountKey").mockResolvedValue("test-owner");
    const slot = "admin:meeting-create:v2:test-owner";
    const storage = dom.window.sessionStorage;
    expect(storage.getItem(slot)).toBeNull();
    create
      .mockResolvedValueOnce({
        ok: false,
        error: { code: "conflict", message: "The meeting ID is already in use." },
      })
      .mockResolvedValueOnce({
        ok: true,
        mode: "live",
        data: { id: "MEET-FRESH", date: today },
      });

    const form = await draft("schedule", "original");
    const firstKey = String(new FormData(form).get("creationKey"));
    await act(async () => form.requestSubmit());
    expect(create).toHaveBeenCalledTimes(1);
    expect(JSON.parse(storage.getItem(slot)!)).toEqual({ termId: "original", key: firstKey });

    const reset = form.querySelector<HTMLButtonElement>('[role="status"] button')!;
    expect(reset.textContent).toContain("Start a new meeting");
    await act(async () => reset.click());
    expect(storage.getItem(slot)).toBeNull();
    expect(document.querySelector(".meetings-form-error")).toBeNull();
    expect(document.activeElement?.id).toBe("meeting-title");
    expect(document.querySelector<HTMLInputElement>("#meeting-title")!.value).toBe("Council");
    expect(new FormData(form).get("creationKey")).not.toBe(firstKey);

    await act(async () => form.requestSubmit());
    expect(create).toHaveBeenCalledTimes(2);
    const second = create.mock.calls[1]![1] as FormData;
    expect(second.get("creationKey")).not.toBe(firstKey);
    expect(onCreated).toHaveBeenCalledTimes(1);
  });

  it.each(["applied", "upstream", "lost", "malformed"] as const)(
    "stops queued resubmission and offers review on %s",
    async (outcome) => {
      if (outcome === "lost") create.mockRejectedValue(new Error("connection lost"));
      else if (outcome === "malformed") create.mockResolvedValue(undefined);
      else
        create.mockResolvedValue({
          ok: false,
          error: {
            code: outcome === "applied" ? "conflict" : "upstream_error",
            mutationApplied: outcome === "applied",
            message: "Unclear",
          },
        });
      const form = await draft(outcome === "applied" ? "past" : "schedule");
      await act(async () => {
        form.requestSubmit();
        form.requestSubmit();
      });
      expect(create).toHaveBeenCalledTimes(1);
      expect(onCreated).not.toHaveBeenCalled();
      expect(document.querySelector("#meeting-form")).toBeNull();
      expect(document.activeElement?.textContent).toBe(
        outcome === "applied" ? "Meeting saved" : "Meeting save unconfirmed",
      );
      expect(document.querySelector('[role="alert"]')?.textContent).toContain("Council");
      expect(document.body.textContent).toContain("Review meetings");
      expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(true);
      const replace = vi.fn();
      vi.stubGlobal("window", Object.create(dom.window, { location: { value: { replace } } }));
      try {
        if (outcome === "lost") {
          document
            .querySelector("dialog")!
            .dispatchEvent(new Event("cancel", { cancelable: true }));
        } else {
          document.querySelector<HTMLButtonElement>("dialog footer button")!.click();
        }
      } finally {
        vi.stubGlobal("window", dom.window);
      }
      expect(replace).toHaveBeenCalledWith(
        "/admin/meetings?when=all&date=" + (outcome === "applied" ? "2026-12-20" : today),
      );
      expect(create).toHaveBeenCalledTimes(1);
    },
  );

  it("keeps a slow submission busy until its outcome is known", async () => {
    let finish!: () => void;
    create.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
    const form = await draft("schedule");
    await act(async () => form.requestSubmit());
    try {
      expect(form.getAttribute("aria-busy")).toBe("true");
      expect(form.hasAttribute("inert")).toBe(true);
      expect(
        document.querySelector<HTMLButtonElement>('button[form="meeting-form"]')!.disabled,
      ).toBe(true);
      expect(create).toHaveBeenCalledTimes(1);
    } finally {
      await act(async () => finish());
    }
    expect(document.querySelector("#meeting-form")).toBeNull();
    expect(document.body.textContent).toContain("Meeting save unconfirmed");
  });

  it("allows a rejected draft to be corrected and submitted once", async () => {
    create
      .mockResolvedValueOnce({
        ok: false,
        error: { code: "invalid_input", message: "Check the title" },
      })
      .mockResolvedValue({ ok: true, mode: "sandbox", data: { id: "MEET-1", date: today } });
    const form = await draft("schedule");
    await act(async () => form.requestSubmit());
    expect(document.body.textContent).toContain("Check the title");
    await enterTitle("Revised");
    await act(async () => {
      form.requestSubmit();
      form.requestSubmit();
    });
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[1][1].get("title")).toBe("Revised");
    expect(onCreated).toHaveBeenCalledTimes(1);
  });
});
