import { randomUUID } from "node:crypto";
import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  parseAttendanceEvent,
  type AttendanceEvent,
  type PublicAttendanceEvent,
} from "@/domain/event-attendance";
import type { EventExcuse } from "@/domain/event-excuses";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/admin/event-attendance",
}));

const jsdomModule = process.env.FTE_JSDOM_MODULE;

const sessionId = randomUUID();
const baseEvent: AttendanceEvent = {
  ...parseAttendanceEvent({
    title: "Synthetic Excuse Flow",
    date: "2026-10-24",
    venue: "Synthetic Hall",
    description: "",
    status: "closed",
    fields: ["name"],
    sessions: [
      {
        id: sessionId,
        title: "AM In",
        opensAt: "2026-10-24T00:00:00Z",
        closesAt: "2026-10-24T01:00:00Z",
      },
    ],
    roster: [
      { studentId: "UP-0", name: "Synthetic Zero", program: "BSEd" },
      { studentId: "UP-01", name: "Synthetic One", program: "BSEd" },
    ],
    requiredAttendees: { mode: "all" },
    authorityReference: "Synthetic policy",
    finePerAbsenceCentavos: 2500,
  }),
  id: randomUUID(),
  code: "e".repeat(32),
  revision: 1,
};

const publicEvent: PublicAttendanceEvent = {
  title: baseEvent.title,
  date: baseEvent.date,
  venue: baseEvent.venue,
  description: baseEvent.description,
  status: baseEvent.status,
  fields: baseEvent.fields,
  sessions: baseEvent.sessions,
  code: baseEvent.code,
  selfCheckIn: false,
  requiredAttendees: baseEvent.requiredAttendees,
};

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => body,
  };
}

describe.skipIf(!jsdomModule)("ExcuseStatusLookup and ExcusesTab interactive flows", () => {
  type JsdomInstance = { window: Window & typeof globalThis };
  let createRootFn: typeof import("react-dom/client").createRoot;
  let ExcuseStatusLookupComp: typeof import("@/components/event-attendance/excuse-status").ExcuseStatusLookup;
  let ExcusesTabComp: typeof import("@/components/admin/event-attendance/excuses-tab").ExcusesTab;
  let AdminIdentityProviderComp: typeof import("@/components/admin/ui").AdminIdentityProvider;
  let dom: JsdomInstance;
  let container: HTMLDivElement;
  let root: Root | null = null;

  function installDomGlobals() {
    for (const key of [
      "window",
      "self",
      "document",
      "navigator",
      "HTMLElement",
      "HTMLInputElement",
      "HTMLTextAreaElement",
      "HTMLDialogElement",
      "Element",
      "Node",
      "Event",
      "MouseEvent",
      "KeyboardEvent",
      "FormData",
    ] as const) {
      vi.stubGlobal(key, key === "window" || key === "self" ? dom.window : dom.window[key]);
    }
    vi.stubGlobal("getComputedStyle", dom.window.getComputedStyle.bind(dom.window));
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(0);
      return 1;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {});
    if (!dom.window.matchMedia) {
      Object.defineProperty(dom.window, "matchMedia", {
        configurable: true,
        value: () => ({
          matches: false,
          media: "",
          onchange: null,
          addListener: () => {},
          removeListener: () => {},
          addEventListener: () => {},
          removeEventListener: () => {},
          dispatchEvent: () => false,
        }),
      });
    }
    dom.window.HTMLElement.prototype.scrollIntoView = () => {};
    if (dom.window.HTMLDialogElement && !dom.window.HTMLDialogElement.prototype.showModal) {
      dom.window.HTMLDialogElement.prototype.showModal = function showModal() {
        this.setAttribute("open", "");
      };
      dom.window.HTMLDialogElement.prototype.close = function close() {
        this.removeAttribute("open");
      };
    }
  }

  beforeAll(async () => {
    const mod = (await import(jsdomModule!)) as {
      JSDOM: new (html: string, options: { url: string }) => JsdomInstance;
    };
    dom = new mod.JSDOM("<!doctype html><html><body><div id='root'></div></body></html>", {
      url: "https://synthetic.invalid/attend/excuse/status",
    });
    installDomGlobals();
    ({ createRoot: createRootFn } = await import("react-dom/client"));
    ({ ExcuseStatusLookup: ExcuseStatusLookupComp } = await import(
      "@/components/event-attendance/excuse-status"
    ));
    ({ ExcusesTab: ExcusesTabComp } = await import(
      "@/components/admin/event-attendance/excuses-tab"
    ));
    ({ AdminIdentityProvider: AdminIdentityProviderComp } = await import("@/components/admin/ui"));
  });

  beforeEach(() => {
    installDomGlobals();
    dom.window.document.body.innerHTML = "<div id='root'></div>";
    container = dom.window.document.getElementById("root") as HTMLDivElement;
  });

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root!.unmount();
      });
      root = null;
    }
    vi.unstubAllGlobals();
  });

  afterAll(() => {
    dom.window.close();
  });

  async function flush() {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }

  function setInputValue(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
    const proto =
      input instanceof dom.window.HTMLTextAreaElement
        ? dom.window.HTMLTextAreaElement.prototype
        : dom.window.HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")!.set!;
    setter.call(input, value);
    input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    input.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  }

  it("PR #321/#320: keeps focus on Check status on error, ignores busy duplicate submits, and preserves moved focus", async () => {
    const hold = Promise.withResolvers<ReturnType<typeof jsonResponse>>();
    const holdMoved = Promise.withResolvers<ReturnType<typeof jsonResponse>>();
    let calls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        calls += 1;
        if (calls === 1) return hold.promise;
        if (calls === 2) {
          return jsonResponse({
            reference: "REF-1",
            status: "Submitted",
            student: { studentId: "Masked" },
            sessionIds: [sessionId],
            canAppeal: false,
          });
        }
        return holdMoved.promise;
      }),
    );

    await act(async () => {
      root = createRootFn(container);
      root.render(createElement(ExcuseStatusLookupComp, { event: publicEvent }));
    });

    const form = container.querySelector(
      'form[aria-label="Check excuse status"]',
    ) as HTMLFormElement;
    const codeInput = form.querySelector('input[name="reference"]') as HTMLInputElement;
    const idInput = form.querySelector('input[name="studentId"]') as HTMLInputElement;
    const submitBtn = form.querySelector('button[type="submit"]') as HTMLButtonElement;

    await act(async () => {
      setInputValue(codeInput, "REF-1");
      setInputValue(idInput, "UP-0");
      submitBtn.focus();
      form.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(calls).toBe(1);
    expect(submitBtn.disabled).toBe(false);
    expect(submitBtn.getAttribute("aria-disabled")).toBe("true");
    expect(dom.window.document.activeElement).toBe(submitBtn);

    // Duplicate submit while busy is ignored.
    await act(async () => {
      form.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(calls).toBe(1);

    // Temporary error keeps focus on Check status button.
    await act(async () => {
      hold.resolve(jsonResponse({ error: "Temporary outage" }, 503));
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(form.querySelector('[role="alert"]')?.textContent).toContain("Temporary outage");
    expect(dom.window.document.activeElement).toBe(submitBtn);

    // Retry succeeds and focuses the result heading.
    await act(async () => {
      form.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(calls).toBe(2);
    expect(dom.window.document.activeElement?.textContent).toBe("Waiting for a decision");

    // Moving focus to Student ID while a lookup is pending keeps focus on Student ID when result arrives.
    await act(async () => {
      setInputValue(idInput, "UP-0");
      submitBtn.focus();
      form.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
    });
    await act(async () => {
      idInput.focus();
      setInputValue(idInput, "NEWER-ID");
    });
    await act(async () => {
      holdMoved.resolve(
        jsonResponse({
          reference: "REF-1",
          status: "Submitted",
          student: { studentId: "Masked" },
          sessionIds: [sessionId],
          canAppeal: false,
        }),
      );
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(dom.window.document.activeElement).toBe(idInput);
    expect(idInput.value).toBe("NEWER-ID");
  });

  it("PR #367/#357 and PR #373/#358: explains unconfirmed appeals on transport loss and preserves draft only for the same identity across failed recheck", async () => {
    let statusCalls = 0;
    let nextStatusFail = false;
    let nextStatusResponse = {
      reference: "FICTIONAL-001",
      status: "Rejected",
      student: { studentId: "Masked" },
      sessionIds: [sessionId],
      canAppeal: true,
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: { body?: string }) => {
        const body = JSON.parse(init?.body ?? "{}") as { action?: string };
        if (body.action === "appeal") {
          throw new TypeError("Failed to fetch");
        }
        statusCalls += 1;
        if (nextStatusFail) {
          return jsonResponse({ error: "Recheck timed out" }, 503);
        }
        return jsonResponse(nextStatusResponse);
      }),
    );

    await act(async () => {
      root = createRootFn(container);
      root.render(createElement(ExcuseStatusLookupComp, { event: publicEvent }));
    });

    const lookupForm = container.querySelector(
      'form[aria-label="Check excuse status"]',
    ) as HTMLFormElement;
    const codeInput = lookupForm.querySelector('input[name="reference"]') as HTMLInputElement;
    const idInput = lookupForm.querySelector('input[name="studentId"]') as HTMLInputElement;

    // 1. Initial lookup returns Rejected with canAppeal: true.
    await act(async () => {
      setInputValue(codeInput, "FICTIONAL-001");
      setInputValue(idInput, "UP-01");
      lookupForm.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
    });
    await flush();
    expect(idInput.value).toBe("");

    // 2. Open appeal, type draft, and trigger transport failure -> unconfirmed message + draft kept.
    const appealBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Appeal this decision"),
    )!;
    await act(async () => {
      appealBtn.click();
    });
    const appealForm = container.querySelector(
      'form[aria-label="Appeal this decision"]',
    ) as HTMLFormElement;
    const statement = appealForm.querySelector('textarea[name="statement"]') as HTMLTextAreaElement;
    const draftText = "Synthetic appeal evidence that must survive a failed recheck";
    await act(async () => {
      setInputValue(statement, draftText);
    });
    await act(async () => {
      appealForm.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
    });
    await flush();

    const appealAlert = appealForm.querySelector('[role="alert"]')!;
    expect(appealAlert.textContent).toBe(
      "We couldn't confirm your appeal. Check your excuse status before trying again.",
    );
    expect(statement.value).toBe(draftText);

    // 3. Re-enter same ID, run a failing status recheck, then succeed -> draft restored on reopen.
    nextStatusFail = true;
    await act(async () => {
      setInputValue(idInput, "UP-01");
    });
    await act(async () => {
      lookupForm.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
    });
    await flush();
    expect(lookupForm.querySelector('[role="alert"]')?.textContent).toContain("Recheck timed out");

    nextStatusFail = false;
    await act(async () => {
      lookupForm.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
    });
    await flush();

    const reopenSame = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Appeal this decision"),
    )!;
    await act(async () => {
      reopenSame.click();
    });
    const restoredStatement = container.querySelector(
      'textarea[name="statement"]',
    ) as HTMLTextAreaElement;
    expect(restoredStatement.value).toBe(draftText);

    // 4. Failed recheck with a DIFFERENT student ID discards the held draft.
    nextStatusFail = true;
    await act(async () => {
      setInputValue(idInput, "UP-0");
    });
    await act(async () => {
      lookupForm.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
    });
    await flush();

    nextStatusFail = false;
    await act(async () => {
      setInputValue(idInput, "UP-01");
    });
    await act(async () => {
      lookupForm.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
    });
    await flush();

    const reopenAfterDifferent = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Appeal this decision"),
    )!;
    await act(async () => {
      reopenAfterDifferent.click();
    });
    expect(
      (container.querySelector('textarea[name="statement"]') as HTMLTextAreaElement).value,
    ).toBe("");

    // 5. Recheck showing appeal already recorded removes resubmission button.
    nextStatusResponse = {
      ...nextStatusResponse,
      status: "Appealed",
      canAppeal: false,
    };
    await act(async () => {
      setInputValue(idInput, "UP-01");
    });
    await act(async () => {
      lookupForm.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
    });
    await flush();
    expect(statusCalls).toBe(6);
    expect(
      Array.from(container.querySelectorAll("button")).some((b) =>
        b.textContent?.includes("Appeal this decision"),
      ),
    ).toBe(false);
  });

  it("Issue #433: ExcusesTab Review next disables when Status filter hides all pending excuses and opens visible Submitted row once restored", async () => {
    const approvedExcuse: EventExcuse = {
      id: randomUUID(),
      eventId: baseEvent.id,
      reference: `FTEEX1:${"a".repeat(37)}App001`,
      student: { studentId: "UP-0", name: "Synthetic Zero" },
      sessionIds: [sessionId],
      reason: "Approved reason",
      status: "Approved",
      createdAt: "2026-10-24T01:00:00Z",
      revision: 2,
      decision: {
        actor: "officer@example.edu",
        reason: "Verified",
        approved: true,
        at: "2026-10-24T02:00:00Z",
      },
    };
    const submittedExcuse: EventExcuse = {
      id: randomUUID(),
      eventId: baseEvent.id,
      reference: `FTEEX1:${"b".repeat(37)}Sub002`,
      student: { studentId: "UP-01", name: "Synthetic One" },
      sessionIds: [sessionId],
      reason: "Submitted reason",
      status: "Submitted",
      createdAt: "2026-10-24T01:30:00Z",
      revision: 1,
    };

    await act(async () => {
      root = createRootFn(container);
      root.render(
        createElement(
          AdminIdentityProviderComp,
          { identity: { email: "officer@example.edu", displayName: "Officer" } },
          createElement(ExcusesTabComp, {
            event: baseEvent,
            allowCorrections: false,
            records: [],
            excuses: [approvedExcuse, submittedExcuse],
            deadline: "2026-10-31T15:59:00Z",
            onChange: () => {},
            onRemove: () => {},
            onCopyLink: () => {},
          }),
        ),
      );
    });

    const getReviewNext = () =>
      Array.from(container.querySelectorAll("button")).find((b) =>
        b.textContent?.includes("Review next"),
      ) as HTMLButtonElement;

    // Default filter shows Submitted and enables Review next.
    expect(container.textContent).toContain("UP-01");
    expect(getReviewNext().disabled).toBe(false);

    // Open Filter menu and select Approved only (uncheck Submitted & Appealed, check Approved).
    const filterBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Filter"),
    ) as HTMLButtonElement;
    await act(async () => {
      filterBtn.click();
    });

    const toggleCheckbox = async (labelText: string) => {
      const label = Array.from(container.querySelectorAll("label")).find((l) =>
        l.textContent?.trim().startsWith(labelText),
      )!;
      const input = label.querySelector('input[type="checkbox"]') as HTMLInputElement;
      await act(async () => {
        input.click();
      });
    };

    await toggleCheckbox("Submitted");
    await toggleCheckbox("Appealed");
    await toggleCheckbox("Approved");

    // Submitted row is hidden; Review next is disabled with accessible reason.
    const tableText = container.querySelector("table")?.textContent ?? "";
    expect(tableText).toContain("UP-0");
    expect(tableText).not.toContain("UP-01");
    expect(getReviewNext().disabled).toBe(true);
    expect(getReviewNext().getAttribute("aria-describedby")).toBe("ea-review-none");
    expect(container.querySelector("#ea-review-none")?.textContent).toBe(
      "Nothing to review in this view",
    );

    // Restore default filter via Clear all / Reset; Review next becomes enabled and opens UP-01.
    const clearBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Clear all"),
    ) as HTMLButtonElement;
    await act(async () => {
      clearBtn.click();
    });
    expect(getReviewNext().disabled).toBe(false);
    expect(container.querySelector("#ea-review-none")).toBeNull();

    await act(async () => {
      getReviewNext().click();
    });
    expect(container.textContent).toContain("Excuse from Synthetic One");
  });
});
