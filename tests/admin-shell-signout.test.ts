import { act, createElement, type ComponentType, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminShellProps } from "@/components/admin/admin-shell";
import { ADMIN_MOTION } from "@/components/admin/admin-motion";
import { PendingOfflineEvidenceError } from "@/components/admin/event-attendance/offline-store";

const mockActions = vi.hoisted(() => ({
  logout: vi.fn<(expectedAdmissionId?: unknown) => Promise<void>>(async () => undefined),
  signOutOffline: vi.fn<
    (confirmedDiscard?: PendingOfflineEvidenceError, admissionId?: string | null) => Promise<void>
  >(async () => undefined),
  actualSignOutOffline: undefined as
    | ((
        confirmedDiscard?: PendingOfflineEvidenceError,
        admissionId?: string | null,
      ) => Promise<void>)
    | undefined,
}));

vi.mock("next/navigation", () => ({
  usePathname: () => "/admin",
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
    prefetch: vi.fn(),
  }),
}));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href?: string; children?: ReactNode }) =>
    createElement("a", { href }, children),
}));
vi.mock("../app/(site)/(public)/access/actions", () => ({
  logout: mockActions.logout,
}));
vi.mock("@/components/public/theme-provider", () => ({
  usePublicTheme: () => ({ resolved: "light", toggle: vi.fn() }),
}));
vi.mock("@/components/admin/help/tour", () => ({
  TourProvider: ({ children }: { children: ReactNode }) => createElement("div", null, children),
  useTour: () => ({ start: vi.fn(), available: false }),
  TOURS_OFF_KEY: "fte-admin-tours-off",
}));
vi.mock("@/components/admin/event-attendance/offline-store", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/components/admin/event-attendance/offline-store")>();
  mockActions.actualSignOutOffline = actual.signOutOffline;
  return {
    ...actual,
    signOutOffline: mockActions.signOutOffline,
  };
});

const jsdomModule = process.env.FTE_JSDOM_MODULE;
const safeRetryAlert =
  "Offline data could not be cleared. Keep this device secure and try again before signing out.";
const discardConfirmPrompt =
  "Unsynced or needs-review attendance may remain on this device. Cancel to sync first. Discard this evidence and sign out? This cannot be undone.";
const renewedDiscardPrompt =
  "New unsynced or needs-review attendance was saved on this device before sign-out finished. Cancel to sync first. Discard all remaining evidence and sign out? This cannot be undone.";
const importFailureAlert = "Sign out didn’t finish. Please try again.";

type RequestSubmitRecord = {
  form: HTMLFormElement;
  connected: boolean;
  isLogoutForm: boolean;
  defaultPrevented: boolean;
};

async function flushMicrotasks(rounds = 8) {
  for (let i = 0; i < rounds; i++) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

async function flushUi(rounds = 8) {
  await flushMicrotasks(rounds);
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe.skipIf(!jsdomModule)("AdminShell SignOutForm", () => {
  let dom: { window: Window & typeof globalThis };
  let root: Root | null = null;
  let container: HTMLDivElement;
  let createRoot: typeof import("react-dom/client").createRoot;
  let AdminShell: typeof import("@/components/admin/admin-shell").AdminShell;
  let reducedMotion = true;
  let requestSubmitCalls: RequestSubmitRecord[] = [];

  function installDomGlobals() {
    for (const key of [
      "window",
      "self",
      "document",
      "navigator",
      "history",
      "FormData",
      "HTMLElement",
      "HTMLFormElement",
      "HTMLButtonElement",
      "HTMLDialogElement",
      "Element",
      "Node",
      "Event",
      "MouseEvent",
      "KeyboardEvent",
      "StorageEvent",
      "MutationObserver",
    ] as const) {
      vi.stubGlobal(key, key === "window" || key === "self" ? dom.window : dom.window[key]);
    }
    vi.stubGlobal("getComputedStyle", dom.window.getComputedStyle.bind(dom.window));
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(0);
      return 0;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {});
    vi.stubGlobal(
      "ResizeObserver",
      class ResizeObserver {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  }

  beforeAll(async () => {
    const { JSDOM } = (await import(/* @vite-ignore */ jsdomModule!)) as {
      JSDOM: new (html: string, options: { url: string }) => typeof dom;
    };
    dom = new JSDOM("<!doctype html><html><body></body></html>", {
      url: "https://synthetic.invalid/admin",
    });
    dom.window.matchMedia = (query: string) =>
      ({
        matches: query.includes("prefers-reduced-motion: reduce") ? reducedMotion : false,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }) as unknown as MediaQueryList;
    dom.window.HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
      this.open = true;
    };
    dom.window.HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
      if (!this.open) return;
      this.open = false;
      this.dispatchEvent(new dom.window.Event("close"));
    };
    dom.window.HTMLFormElement.prototype.requestSubmit = function (
      this: HTMLFormElement,
      submitter?: HTMLElement | null,
    ) {
      const record: RequestSubmitRecord = {
        form: this,
        connected: this.isConnected,
        isLogoutForm: this.hasAttribute("data-admin-logout-form"),
        defaultPrevented: false,
      };
      requestSubmitCalls.push(record);
      // HTML Standard §4.10.21.3: a disconnected form cannot be submitted.
      if (!this.isConnected) return;
      const event = new dom.window.Event("submit", { bubbles: true, cancelable: true });
      if (submitter) Object.defineProperty(event, "submitter", { value: submitter });
      this.dispatchEvent(event);
      record.defaultPrevented = event.defaultPrevented;
    };

    installDomGlobals();
    ({ createRoot } = await import("react-dom/client"));
    ({ AdminShell } = await import("@/components/admin/admin-shell"));
  });

  beforeEach(() => {
    reducedMotion = true;
    requestSubmitCalls = [];
    mockActions.logout.mockReset().mockResolvedValue(undefined);
    mockActions.signOutOffline.mockReset().mockResolvedValue(undefined);
    installDomGlobals();
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  afterEach(async () => {
    vi.useRealTimers();
    if (root) {
      await act(async () => root!.unmount());
      root = null;
    }
    container?.remove();
    vi.unstubAllGlobals();
  });

  afterAll(() => {
    dom.window.close();
  });

  async function mountShell(extraProps: Partial<Omit<AdminShellProps, "children">> = {}) {
    root = createRoot(container);
    const Shell = AdminShell as ComponentType<Omit<AdminShellProps, "children">>;
    await act(async () => {
      root!.render(
        createElement(
          Shell,
          {
            identity: { displayName: "Synthetic Officer", email: "officer@synthetic.invalid" },
            ...extraProps,
          },
          createElement("p", null, "Body"),
        ),
      );
    });
    await flushUi(4);
  }

  function accountMenuTrigger() {
    const button = container.querySelector<HTMLButtonElement>("button.admin-account-button");
    if (!button) throw new Error("Missing Account menu trigger");
    return button;
  }

  function isAccountMenuOpen() {
    return accountMenuTrigger().getAttribute("aria-expanded") === "true";
  }

  async function openAccountMenu() {
    if (!isAccountMenuOpen()) {
      await act(async () => {
        accountMenuTrigger().click();
      });
      await flushUi(4);
    }
  }

  function signOutButton() {
    const button = container.querySelector<HTMLButtonElement>(
      'button[role="menuitem"].admin-menu-item--signout',
    );
    if (!button) throw new Error("Missing Sign out menu item");
    return button;
  }

  function mobileMenuTrigger() {
    const button = container.querySelector<HTMLButtonElement>("button.admin-topbar-menu");
    if (!button) throw new Error("Missing mobile Menu trigger");
    return button;
  }

  function mobileMoreSheet() {
    const dialog = container.querySelector<HTMLDialogElement>("dialog.adm-dialog--menu");
    if (!dialog) throw new Error("Missing mobile More sheet");
    return dialog;
  }

  function mobileSignOutButton() {
    const button = mobileMoreSheet().querySelector<HTMLButtonElement>(
      "button.admin-menu-item--signout",
    );
    if (!button) throw new Error("Missing mobile Sign out button");
    return button;
  }

  function persistentLogoutForm() {
    const form = container.querySelector<HTMLFormElement>("form[data-admin-logout-form]");
    if (!form) throw new Error("Missing persistent logout form");
    return form;
  }

  function connectedLogoutRequestSubmits() {
    return requestSubmitCalls.filter((call) => call.isLogoutForm && call.connected);
  }

  function disconnectedRequestSubmits() {
    return requestSubmitCalls.filter((call) => !call.connected);
  }

  async function clickSignOut() {
    await openAccountMenu();
    const button = signOutButton();
    await act(async () => {
      button.click();
    });
    await flushUi();
  }

  function listenSignOutEvents() {
    const events: string[] = [];
    const onStart = () => events.push("start");
    const onCancel = () => events.push("cancel");
    dom.window.addEventListener("fte-attendance-signout-start", onStart);
    dom.window.addEventListener("fte-attendance-signout-cancel", onCancel);
    return {
      events,
      dispose() {
        dom.window.removeEventListener("fte-attendance-signout-start", onStart);
        dom.window.removeEventListener("fte-attendance-signout-cancel", onCancel);
      },
    };
  }

  it("stops with safe retry guidance on generic QuotaExceededError without confirm, forced clear, or logout, then allows retry", async () => {
    mockActions.signOutOffline
      .mockRejectedValueOnce(new DOMException("Storage quota exceeded", "QuotaExceededError"))
      .mockResolvedValueOnce(undefined);

    const confirm = vi.fn(() => true);
    const alert = vi.fn();
    dom.window.confirm = confirm;
    dom.window.alert = alert;

    const listener = listenSignOutEvents();
    try {
      await mountShell();
      await clickSignOut();

      expect(confirm).not.toHaveBeenCalled();
      expect(alert).toHaveBeenCalledExactlyOnceWith(safeRetryAlert);
      expect(mockActions.signOutOffline.mock.calls).toEqual([[]]);
      expect(mockActions.logout).not.toHaveBeenCalled();
      expect(connectedLogoutRequestSubmits()).toHaveLength(0);
      expect(disconnectedRequestSubmits()).toHaveLength(0);
      expect(isAccountMenuOpen()).toBe(true);
      expect(listener.events).toEqual(["start", "cancel"]);
      expect(signOutButton().disabled).toBe(false);
      expect(signOutButton().getAttribute("aria-busy")).toBeNull();
      expect(signOutButton().textContent?.trim()).toBe("Sign out");

      // Busy flag reset allows a clean retry once offline sign-out succeeds.
      await clickSignOut();

      expect(confirm).not.toHaveBeenCalled();
      expect(alert).toHaveBeenCalledOnce();
      expect(mockActions.signOutOffline.mock.calls).toEqual([[], []]);
      expect(mockActions.logout).toHaveBeenCalledOnce();
      expect(connectedLogoutRequestSubmits()).toHaveLength(1);
      expect(disconnectedRequestSubmits()).toHaveLength(0);
      expect(isAccountMenuOpen()).toBe(false);
      expect(listener.events).toEqual(["start", "cancel", "start"]);
    } finally {
      listener.dispose();
    }
  });

  it("rejects unrelated errors whose message resembles pending evidence and lock errors without offering discard", async () => {
    const spoofedPendingError = Object.assign(
      new Error(
        "Pending or review evidence must be reconciled before clearing offline data. Sync first or explicitly confirm discard.",
      ),
      { name: "PendingOfflineEvidenceError" },
    );
    expect(spoofedPendingError).not.toBeInstanceOf(PendingOfflineEvidenceError);
    mockActions.signOutOffline
      .mockRejectedValueOnce(spoofedPendingError)
      .mockRejectedValueOnce(new DOMException("Lock broken", "AbortError"));

    const confirm = vi.fn(() => true);
    const alert = vi.fn();
    dom.window.confirm = confirm;
    dom.window.alert = alert;

    const listener = listenSignOutEvents();
    try {
      await mountShell();
      await clickSignOut();

      expect(confirm).not.toHaveBeenCalled();
      expect(alert).toHaveBeenCalledExactlyOnceWith(safeRetryAlert);
      expect(mockActions.signOutOffline.mock.calls).toEqual([[]]);
      expect(mockActions.logout).not.toHaveBeenCalled();
      expect(connectedLogoutRequestSubmits()).toHaveLength(0);
      expect(isAccountMenuOpen()).toBe(true);
      expect(listener.events).toEqual(["start", "cancel"]);
      expect(signOutButton().disabled).toBe(false);
      expect(signOutButton().getAttribute("aria-busy")).toBeNull();

      // Lock error while acquiring/holding sign-out lock also stops safely without confirm.
      await clickSignOut();

      expect(confirm).not.toHaveBeenCalled();
      expect(alert).toHaveBeenCalledTimes(2);
      expect(alert).toHaveBeenLastCalledWith(safeRetryAlert);
      expect(mockActions.signOutOffline.mock.calls).toEqual([[], []]);
      expect(mockActions.logout).not.toHaveBeenCalled();
      expect(connectedLogoutRequestSubmits()).toHaveLength(0);
      expect(isAccountMenuOpen()).toBe(true);
      expect(listener.events).toEqual(["start", "cancel", "start", "cancel"]);
      expect(signOutButton().disabled).toBe(false);
    } finally {
      listener.dispose();
    }
  });

  it("preserves pending evidence and resets busy state on Cancel for real pending evidence", async () => {
    mockActions.signOutOffline.mockRejectedValueOnce(new PendingOfflineEvidenceError());

    const confirm = vi.fn(() => false);
    const alert = vi.fn();
    dom.window.confirm = confirm;
    dom.window.alert = alert;

    const listener = listenSignOutEvents();
    try {
      await mountShell();
      await clickSignOut();

      expect(confirm).toHaveBeenCalledExactlyOnceWith(discardConfirmPrompt);
      expect(alert).not.toHaveBeenCalled();
      expect(mockActions.signOutOffline.mock.calls).toEqual([[]]);
      expect(mockActions.logout).not.toHaveBeenCalled();
      expect(connectedLogoutRequestSubmits()).toHaveLength(0);
      expect(isAccountMenuOpen()).toBe(true);
      expect(listener.events).toEqual(["start", "cancel"]);
      expect(signOutButton().disabled).toBe(false);
      expect(signOutButton().getAttribute("aria-busy")).toBeNull();
      expect(signOutButton().textContent?.trim()).toBe("Sign out");
    } finally {
      listener.dispose();
    }
  });

  it("clears pending evidence and submits logout on explicit discard confirmation", async () => {
    const pendingError = new PendingOfflineEvidenceError();
    mockActions.signOutOffline.mockRejectedValueOnce(pendingError).mockResolvedValueOnce(undefined);

    const confirm = vi.fn(() => true);
    const alert = vi.fn();
    dom.window.confirm = confirm;
    dom.window.alert = alert;

    const listener = listenSignOutEvents();
    try {
      await mountShell();
      await clickSignOut();

      expect(confirm).toHaveBeenCalledExactlyOnceWith(discardConfirmPrompt);
      expect(alert).not.toHaveBeenCalled();
      expect(mockActions.signOutOffline.mock.calls).toEqual([[], [pendingError]]);
      expect(mockActions.logout).toHaveBeenCalledOnce();
      expect(connectedLogoutRequestSubmits()).toHaveLength(1);
      expect(disconnectedRequestSubmits()).toHaveLength(0);
      expect(isAccountMenuOpen()).toBe(false);
      expect(listener.events).toEqual(["start"]);
    } finally {
      listener.dispose();
    }
  });

  it("stops safely when explicit discard clear fails after confirmation", async () => {
    const pendingError = new PendingOfflineEvidenceError();
    mockActions.signOutOffline
      .mockRejectedValueOnce(pendingError)
      .mockRejectedValueOnce(new DOMException("IndexedDB quota exceeded", "QuotaExceededError"));

    const confirm = vi.fn(() => true);
    const alert = vi.fn();
    dom.window.confirm = confirm;
    dom.window.alert = alert;

    const listener = listenSignOutEvents();
    try {
      await mountShell();
      await clickSignOut();

      expect(confirm).toHaveBeenCalledExactlyOnceWith(discardConfirmPrompt);
      expect(mockActions.signOutOffline.mock.calls).toEqual([[], [pendingError]]);
      expect(alert).toHaveBeenCalledExactlyOnceWith(safeRetryAlert);
      expect(mockActions.logout).not.toHaveBeenCalled();
      expect(connectedLogoutRequestSubmits()).toHaveLength(0);
      expect(isAccountMenuOpen()).toBe(true);
      expect(listener.events).toEqual(["start", "cancel"]);
      expect(signOutButton().disabled).toBe(false);
      expect(signOutButton().getAttribute("aria-busy")).toBeNull();
    } finally {
      listener.dispose();
    }
  });

  it("asks for renewed confirmation with each pending error when new evidence arrives before discard finishes", async () => {
    const firstError = new PendingOfflineEvidenceError();
    const secondError = new PendingOfflineEvidenceError();
    mockActions.signOutOffline
      .mockRejectedValueOnce(firstError)
      .mockRejectedValueOnce(secondError)
      .mockResolvedValueOnce(undefined);

    const confirm = vi.fn(() => true);
    const alert = vi.fn();
    dom.window.confirm = confirm;
    dom.window.alert = alert;

    const listener = listenSignOutEvents();
    try {
      await mountShell();
      await clickSignOut();

      expect(confirm.mock.calls).toEqual([[discardConfirmPrompt], [renewedDiscardPrompt]]);
      expect(alert).not.toHaveBeenCalled();
      expect(mockActions.signOutOffline.mock.calls).toEqual([[], [firstError], [secondError]]);
      expect(mockActions.logout).toHaveBeenCalledOnce();
      expect(connectedLogoutRequestSubmits()).toHaveLength(1);
      expect(disconnectedRequestSubmits()).toHaveLength(0);
      expect(isAccountMenuOpen()).toBe(false);
      expect(listener.events).toEqual(["start"]);
    } finally {
      listener.dispose();
    }
  });

  it("preserves newly saved evidence and resets busy state when renewed confirmation is cancelled", async () => {
    const firstError = new PendingOfflineEvidenceError();
    const secondError = new PendingOfflineEvidenceError();
    mockActions.signOutOffline.mockRejectedValueOnce(firstError).mockRejectedValueOnce(secondError);

    const confirm = vi.fn().mockReturnValueOnce(true).mockReturnValueOnce(false);
    const alert = vi.fn();
    dom.window.confirm = confirm;
    dom.window.alert = alert;

    const listener = listenSignOutEvents();
    try {
      await mountShell();
      await clickSignOut();

      expect(confirm.mock.calls).toEqual([[discardConfirmPrompt], [renewedDiscardPrompt]]);
      expect(alert).not.toHaveBeenCalled();
      expect(mockActions.signOutOffline.mock.calls).toEqual([[], [firstError]]);
      expect(mockActions.logout).not.toHaveBeenCalled();
      expect(connectedLogoutRequestSubmits()).toHaveLength(0);
      expect(isAccountMenuOpen()).toBe(true);
      expect(listener.events).toEqual(["start", "cancel"]);
      expect(signOutButton().disabled).toBe(false);
      expect(signOutButton().getAttribute("aria-busy")).toBeNull();
    } finally {
      listener.dispose();
    }
  });

  it("forwards real snapshot-bound pending errors to signOutOffline for transaction-time re-verification", async () => {
    vi.stubGlobal("indexedDB", {
      open() {
        const request: { result?: unknown; onsuccess?: () => void } = {};
        queueMicrotask(() => {
          request.result = {
            close() {},
            transaction() {
              const tx: {
                error: unknown;
                onabort?: () => void;
                abort: () => void;
                objectStore: () => unknown;
              } = {
                error: null,
                abort() {
                  queueMicrotask(() => tx.onabort?.());
                },
                objectStore() {
                  return {
                    getAll() {
                      const req: { result?: unknown[]; onsuccess?: () => void } = {};
                      queueMicrotask(() => {
                        req.result = [
                          {
                            actor: "actor-1",
                            code: "EV1",
                            attemptId: "pending-snapshot-1",
                            eventId: "event-1",
                            sessionId: "session-1",
                            registrationId: "reg-1",
                            passHash: "hash-1",
                            capturedAt: new Date().toISOString(),
                            preparedAt: new Date().toISOString(),
                          },
                        ];
                        req.onsuccess?.();
                      });
                      return req;
                    },
                  };
                },
              };
              return tx;
            },
          };
          request.onsuccess?.();
        });
        return request;
      },
    });
    const snapshotError = await mockActions.actualSignOutOffline!().catch(
      (error: unknown) => error,
    );
    expect(snapshotError).toBeInstanceOf(PendingOfflineEvidenceError);

    mockActions.signOutOffline
      .mockRejectedValueOnce(snapshotError)
      .mockResolvedValueOnce(undefined);

    const confirm = vi.fn(() => true);
    const alert = vi.fn();
    dom.window.confirm = confirm;
    dom.window.alert = alert;

    const listener = listenSignOutEvents();
    try {
      await mountShell();
      await clickSignOut();

      expect(confirm).toHaveBeenCalledExactlyOnceWith(discardConfirmPrompt);
      expect(alert).not.toHaveBeenCalled();
      expect(mockActions.signOutOffline.mock.calls).toEqual([[], [snapshotError]]);
      expect(mockActions.logout).toHaveBeenCalledOnce();
      expect(connectedLogoutRequestSubmits()).toHaveLength(1);
      expect(disconnectedRequestSubmits()).toHaveLength(0);
      expect(isAccountMenuOpen()).toBe(false);
      expect(listener.events).toEqual(["start"]);
    } finally {
      listener.dispose();
    }
  });

  it("completes sign-out without confirmation when no pending evidence exists and guards duplicate submits", async () => {
    const deferred = Promise.withResolvers<void>();
    mockActions.signOutOffline.mockImplementationOnce(() => deferred.promise);

    const confirm = vi.fn(() => true);
    const alert = vi.fn();
    dom.window.confirm = confirm;
    dom.window.alert = alert;

    const listener = listenSignOutEvents();
    try {
      await mountShell();
      await openAccountMenu();
      const button = signOutButton();
      const form = button.closest("form");
      if (!form) throw new Error("Missing sign-out form");

      await act(async () => {
        button.click();
      });
      await flushUi(4);

      expect(button.disabled).toBe(true);
      expect(button.getAttribute("aria-busy")).toBe("true");
      expect(button.textContent?.trim()).toBe("Signing out…");
      expect(listener.events).toEqual(["start"]);
      expect(mockActions.signOutOffline).toHaveBeenCalledOnce();
      expect(mockActions.logout).not.toHaveBeenCalled();

      // A duplicate submit while in-flight is ignored.
      await act(async () => {
        form.requestSubmit();
      });
      await flushUi(4);
      expect(mockActions.signOutOffline).toHaveBeenCalledOnce();
      expect(listener.events).toEqual(["start"]);

      deferred.resolve();
      await flushUi();

      expect(confirm).not.toHaveBeenCalled();
      expect(alert).not.toHaveBeenCalled();
      expect(mockActions.signOutOffline.mock.calls).toEqual([[]]);
      expect(mockActions.logout).toHaveBeenCalledOnce();
      expect(connectedLogoutRequestSubmits()).toHaveLength(1);
      expect(disconnectedRequestSubmits()).toHaveLength(0);
      expect(isAccountMenuOpen()).toBe(false);
      expect(listener.events).toEqual(["start"]);
    } finally {
      listener.dispose();
    }
  });

  it("preserves import failure handling when offline-store cannot be loaded", async () => {
    const confirm = vi.fn(() => true);
    const alert = vi.fn();
    dom.window.confirm = confirm;
    dom.window.alert = alert;

    const listener = listenSignOutEvents();
    let isolatedRoot: Root | null = null;
    let isolatedAct: typeof act | undefined;
    try {
      vi.resetModules();
      vi.doMock("@/components/admin/event-attendance/offline-store", async () => {
        throw new Error("Offline store chunk failed to load");
      });
      const isolatedReact = await import("react");
      const { createRoot: isolatedCreateRoot } = await import("react-dom/client");
      const { AdminShell: IsolatedAdminShell } = await import("@/components/admin/admin-shell");
      isolatedAct = isolatedReact.act;
      isolatedRoot = isolatedCreateRoot(container);
      const Shell = IsolatedAdminShell as ComponentType<Omit<AdminShellProps, "children">>;

      await isolatedAct(async () => {
        isolatedRoot!.render(
          isolatedReact.createElement(
            Shell,
            {
              identity: { displayName: "Synthetic Officer", email: "officer@synthetic.invalid" },
            },
            isolatedReact.createElement("p", null, "Body"),
          ),
        );
      });
      for (let i = 0; i < 4; i++) {
        await isolatedAct(async () => {
          await Promise.resolve();
        });
      }

      const trigger = accountMenuTrigger();
      await isolatedAct(async () => {
        trigger.click();
      });
      for (let i = 0; i < 4; i++) {
        await isolatedAct(async () => {
          await Promise.resolve();
        });
      }

      const button = signOutButton();
      await isolatedAct(async () => {
        button.click();
      });
      for (let i = 0; i < 8; i++) {
        await isolatedAct(async () => {
          await Promise.resolve();
        });
      }
      await isolatedAct(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      expect(confirm).not.toHaveBeenCalled();
      expect(alert).toHaveBeenCalledExactlyOnceWith(importFailureAlert);
      expect(mockActions.logout).not.toHaveBeenCalled();
      expect(connectedLogoutRequestSubmits()).toHaveLength(0);
      expect(isAccountMenuOpen()).toBe(true);
      expect(listener.events).toEqual(["start", "cancel"]);
      expect(signOutButton().disabled).toBe(false);
      expect(signOutButton().getAttribute("aria-busy")).toBeNull();
    } finally {
      if (isolatedRoot && isolatedAct) {
        await isolatedAct(async () => isolatedRoot!.unmount());
      }
      vi.doMock("@/components/admin/event-attendance/offline-store", async (importOriginal) => {
        const actual =
          await importOriginal<
            typeof import("@/components/admin/event-attendance/offline-store")
          >();
        return {
          ...actual,
          PendingOfflineEvidenceError,
          signOutOffline: mockActions.signOutOffline,
        };
      });
      vi.resetModules();
      listener.dispose();
    }
  });

  it("completes exactly one connected logout submission after Escape dismisses and unmounts the genuine account popover", async () => {
    const deferred = Promise.withResolvers<void>();
    mockActions.signOutOffline.mockImplementationOnce(() => deferred.promise);

    const alert = vi.fn();
    const confirm = vi.fn(() => true);
    dom.window.alert = alert;
    dom.window.confirm = confirm;

    const listener = listenSignOutEvents();
    try {
      await mountShell();
      await openAccountMenu();

      const menuButton = signOutButton();
      const menuForm = menuButton.closest("form");
      if (!menuForm) throw new Error("Missing account menu sign-out form");

      await act(async () => {
        menuButton.click();
      });
      await flushUi(4);

      expect(mockActions.signOutOffline).toHaveBeenCalledOnce();
      expect(mockActions.logout).not.toHaveBeenCalled();

      // Escape dismisses the genuine Popover and unmounts SignOutForm before cleanup completes.
      await act(async () => {
        document.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
        );
      });
      await flushUi(4);

      expect(isAccountMenuOpen()).toBe(false);
      expect(container.querySelector(".adm-popover__panel")).toBeNull();
      expect(menuForm.isConnected).toBe(false);

      deferred.resolve();
      await flushUi();

      expect(alert).not.toHaveBeenCalled();
      expect(confirm).not.toHaveBeenCalled();
      expect(mockActions.signOutOffline).toHaveBeenCalledOnce();
      expect(mockActions.logout).toHaveBeenCalledOnce();
      expect(persistentLogoutForm().isConnected).toBe(true);
      expect(connectedLogoutRequestSubmits()).toHaveLength(1);
      expect(disconnectedRequestSubmits()).toHaveLength(0);
      expect(listener.events).toEqual(["start"]);
    } finally {
      listener.dispose();
    }
  });

  it("preserves single-flight ownership across outside-click dismissal (including timed exit beat), unmount, and re-open", async () => {
    reducedMotion = false;
    vi.useFakeTimers();

    const deferred = Promise.withResolvers<void>();
    mockActions.signOutOffline.mockImplementationOnce(() => deferred.promise);

    const alert = vi.fn();
    const confirm = vi.fn(() => true);
    dom.window.alert = alert;
    dom.window.confirm = confirm;

    const listener = listenSignOutEvents();
    try {
      root = createRoot(container);
      const Shell = AdminShell as ComponentType<Omit<AdminShellProps, "children">>;
      await act(async () => {
        root!.render(
          createElement(
            Shell,
            {
              identity: { displayName: "Synthetic Officer", email: "officer@synthetic.invalid" },
            },
            createElement("p", null, "Body"),
          ),
        );
      });
      await flushMicrotasks(4);

      await act(async () => {
        accountMenuTrigger().click();
      });
      await flushMicrotasks(4);

      const originalButton = signOutButton();
      const originalForm = originalButton.closest("form");
      if (!originalForm) throw new Error("Missing original menu form");

      await act(async () => {
        originalButton.click();
      });
      await flushMicrotasks(4);

      // Outside pointerdown starts the genuine Popover's timed exit beat.
      const mainContent = container.querySelector<HTMLElement>("#admin-content");
      if (!mainContent) throw new Error("Missing #admin-content");
      await act(async () => {
        mainContent.dispatchEvent(new Event("pointerdown", { bubbles: true }));
      });
      await flushMicrotasks(4);

      const closingPanel = container.querySelector<HTMLElement>(".adm-popover__panel");
      expect(closingPanel).not.toBeNull();
      expect(closingPanel?.getAttribute("aria-hidden")).toBe("true");

      // After the exit beat elapses, the Popover unmounts the original SignOutForm.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(ADMIN_MOTION.exitMs);
      });
      await flushMicrotasks(4);

      expect(container.querySelector(".adm-popover__panel")).toBeNull();
      expect(originalForm.isConnected).toBe(false);

      // Re-opening the menu while cleanup is still in flight preserves disabled/busy single-flight state.
      await act(async () => {
        accountMenuTrigger().click();
      });
      await flushMicrotasks(4);

      const reopenedButton = signOutButton();
      const reopenedForm = reopenedButton.closest("form");
      if (!reopenedForm) throw new Error("Missing re-opened menu form");
      expect(reopenedForm).not.toBe(originalForm);
      expect(reopenedButton.disabled).toBe(true);
      expect(reopenedButton.getAttribute("aria-busy")).toBe("true");
      expect(reopenedButton.textContent?.trim()).toBe("Signing out…");

      // Duplicate click and requestSubmit on the re-opened form cannot start a second cleanup.
      await act(async () => {
        reopenedButton.click();
        reopenedForm.requestSubmit();
      });
      await flushMicrotasks(4);
      expect(mockActions.signOutOffline).toHaveBeenCalledOnce();
      expect(mockActions.logout).not.toHaveBeenCalled();
      expect(listener.events).toEqual(["start"]);

      deferred.resolve();
      await flushMicrotasks(8);

      expect(alert).not.toHaveBeenCalled();
      expect(confirm).not.toHaveBeenCalled();
      expect(mockActions.signOutOffline).toHaveBeenCalledOnce();
      expect(mockActions.logout).toHaveBeenCalledOnce();
      expect(connectedLogoutRequestSubmits()).toHaveLength(1);
      expect(disconnectedRequestSubmits()).toHaveLength(0);
      expect(isAccountMenuOpen()).toBe(false);
      expect(listener.events).toEqual(["start"]);

      // Re-opening again while server navigation is pending still prevents duplicate sign-out.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(ADMIN_MOTION.exitMs);
        accountMenuTrigger().click();
      });
      await flushMicrotasks(4);

      const postSubmitButton = signOutButton();
      const postSubmitForm = postSubmitButton.closest("form");
      if (!postSubmitForm) throw new Error("Missing post-submit menu form");
      expect(postSubmitButton.disabled).toBe(true);
      expect(postSubmitButton.textContent?.trim()).toBe("Signing out…");

      await act(async () => {
        postSubmitForm.requestSubmit();
      });
      await flushMicrotasks(4);
      expect(mockActions.signOutOffline).toHaveBeenCalledOnce();
      expect(mockActions.logout).toHaveBeenCalledOnce();
      expect(connectedLogoutRequestSubmits()).toHaveLength(1);
    } finally {
      vi.useRealTimers();
      listener.dispose();
    }
  });

  it("preserves single-flight ownership and submits one connected logout form when switching between account popover and mobile More sheet", async () => {
    // Direction 1: start in Account menu Popover -> switch to mobile More Sheet.
    {
      const deferred = Promise.withResolvers<void>();
      mockActions.signOutOffline.mockImplementationOnce(() => deferred.promise);
      const alert = vi.fn();
      dom.window.alert = alert;
      const listener = listenSignOutEvents();

      try {
        await mountShell();
        await openAccountMenu();

        const popoverButton = signOutButton();
        const popoverForm = popoverButton.closest("form");
        if (!popoverForm) throw new Error("Missing popover sign-out form");

        await act(async () => {
          popoverButton.click();
        });
        await flushUi(4);

        // Switching to the mobile More menu closes/unmounts the Popover and opens the Sheet.
        const menuTrigger = mobileMenuTrigger();
        await act(async () => {
          menuTrigger.dispatchEvent(new Event("pointerdown", { bubbles: true }));
          menuTrigger.click();
        });
        await flushUi(4);

        expect(popoverForm.isConnected).toBe(false);
        expect(isAccountMenuOpen()).toBe(false);
        expect(mobileMoreSheet().open).toBe(true);

        const sheetButton = mobileSignOutButton();
        const sheetForm = sheetButton.closest("form");
        if (!sheetForm) throw new Error("Missing sheet sign-out form");
        expect(sheetButton.disabled).toBe(true);
        expect(sheetButton.getAttribute("aria-busy")).toBe("true");
        expect(sheetButton.textContent?.trim()).toBe("Signing out…");

        await act(async () => {
          sheetForm.requestSubmit();
        });
        await flushUi(4);
        expect(mockActions.signOutOffline).toHaveBeenCalledOnce();
        expect(listener.events).toEqual(["start"]);

        deferred.resolve();
        await flushUi();

        expect(alert).not.toHaveBeenCalled();
        expect(mockActions.signOutOffline).toHaveBeenCalledOnce();
        expect(mockActions.logout).toHaveBeenCalledOnce();
        expect(connectedLogoutRequestSubmits()).toHaveLength(1);
        expect(disconnectedRequestSubmits()).toHaveLength(0);
        expect(mobileMoreSheet().open).toBe(false);
        expect(listener.events).toEqual(["start"]);
      } finally {
        listener.dispose();
        if (root) {
          await act(async () => root!.unmount());
          root = null;
        }
      }
    }

    // Direction 2: start in mobile More Sheet -> dismiss Sheet -> open Account menu Popover.
    {
      requestSubmitCalls = [];
      mockActions.logout.mockReset().mockResolvedValue(undefined);
      mockActions.signOutOffline.mockReset();
      const deferred = Promise.withResolvers<void>();
      mockActions.signOutOffline.mockImplementationOnce(() => deferred.promise);
      const alert = vi.fn();
      dom.window.alert = alert;
      const listener = listenSignOutEvents();

      try {
        await mountShell();
        await act(async () => {
          mobileMenuTrigger().click();
        });
        await flushUi(4);
        expect(mobileMoreSheet().open).toBe(true);

        await act(async () => {
          mobileSignOutButton().click();
        });
        await flushUi(4);

        // Dismiss the mobile Sheet via Escape/cancel, then open the Account menu Popover.
        await act(async () => {
          mobileMoreSheet().dispatchEvent(new Event("cancel", { cancelable: true }));
        });
        await flushUi(4);
        expect(mobileMoreSheet().open).toBe(false);

        await openAccountMenu();
        const popoverButton = signOutButton();
        const popoverForm = popoverButton.closest("form");
        if (!popoverForm) throw new Error("Missing popover sign-out form");
        expect(popoverButton.disabled).toBe(true);
        expect(popoverButton.getAttribute("aria-busy")).toBe("true");
        expect(popoverButton.textContent?.trim()).toBe("Signing out…");

        await act(async () => {
          popoverForm.requestSubmit();
        });
        await flushUi(4);
        expect(mockActions.signOutOffline).toHaveBeenCalledOnce();
        expect(listener.events).toEqual(["start"]);

        deferred.resolve();
        await flushUi();

        expect(alert).not.toHaveBeenCalled();
        expect(mockActions.signOutOffline).toHaveBeenCalledOnce();
        expect(mockActions.logout).toHaveBeenCalledOnce();
        expect(connectedLogoutRequestSubmits()).toHaveLength(1);
        expect(disconnectedRequestSubmits()).toHaveLength(0);
        expect(isAccountMenuOpen()).toBe(false);
        expect(listener.events).toEqual(["start"]);
      } finally {
        listener.dispose();
      }
    }
  });

  it("preserves discard confirmation, cancellation, and error recovery after menu dismissal with zero logout submissions on cancel or error", async () => {
    const firstPending = Promise.withResolvers<void>();
    const retryPending = Promise.withResolvers<void>();
    const pendingError = new PendingOfflineEvidenceError();
    mockActions.signOutOffline
      .mockImplementationOnce(() => firstPending.promise)
      .mockImplementationOnce(() => retryPending.promise)
      .mockResolvedValueOnce(undefined);

    const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
    const alert = vi.fn();
    dom.window.confirm = confirm;
    dom.window.alert = alert;

    const listener = listenSignOutEvents();
    try {
      await mountShell();
      await openAccountMenu();

      await act(async () => {
        signOutButton().click();
      });
      await flushUi(4);

      // Dismiss Popover via Escape before pending-evidence error arrives.
      await act(async () => {
        document.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
        );
      });
      await flushUi(4);
      expect(container.querySelector(".adm-popover__panel")).toBeNull();

      // User cancels discard -> zero logout submissions, busy state resets across both layouts.
      firstPending.reject(pendingError);
      await flushUi();

      expect(confirm).toHaveBeenCalledExactlyOnceWith(discardConfirmPrompt);
      expect(alert).not.toHaveBeenCalled();
      expect(mockActions.logout).not.toHaveBeenCalled();
      expect(connectedLogoutRequestSubmits()).toHaveLength(0);
      expect(disconnectedRequestSubmits()).toHaveLength(0);
      expect(listener.events).toEqual(["start", "cancel"]);

      // Re-open Account menu: button is ready to retry; mobile Sheet button is also re-enabled.
      expect(mobileSignOutButton().disabled).toBe(false);
      await openAccountMenu();
      expect(signOutButton().disabled).toBe(false);
      expect(signOutButton().textContent?.trim()).toBe("Sign out");

      // Retry sign-out, dismiss again via outside click, confirm discard -> exactly one connected logout.
      await act(async () => {
        signOutButton().click();
      });
      await flushUi(4);
      const mainContent = container.querySelector<HTMLElement>("#admin-content");
      if (!mainContent) throw new Error("Missing #admin-content");
      await act(async () => {
        mainContent.dispatchEvent(new Event("pointerdown", { bubbles: true }));
      });
      await flushUi(4);
      expect(container.querySelector(".adm-popover__panel")).toBeNull();

      retryPending.reject(pendingError);
      await flushUi();

      expect(confirm.mock.calls).toEqual([[discardConfirmPrompt], [discardConfirmPrompt]]);
      expect(alert).not.toHaveBeenCalled();
      expect(mockActions.signOutOffline.mock.calls).toEqual([[], [], [pendingError]]);
      expect(mockActions.logout).toHaveBeenCalledOnce();
      expect(connectedLogoutRequestSubmits()).toHaveLength(1);
      expect(disconnectedRequestSubmits()).toHaveLength(0);
      expect(listener.events).toEqual(["start", "cancel", "start"]);
    } finally {
      listener.dispose();
    }
  });

  it("resets busy state across layouts on cleanup error after dismissal without submitting logout", async () => {
    const deferred = Promise.withResolvers<void>();
    mockActions.signOutOffline.mockImplementationOnce(() => deferred.promise);

    const confirm = vi.fn(() => true);
    const alert = vi.fn();
    dom.window.confirm = confirm;
    dom.window.alert = alert;

    const listener = listenSignOutEvents();
    try {
      await mountShell();
      await openAccountMenu();
      await act(async () => {
        signOutButton().click();
      });
      await flushUi(4);

      await act(async () => {
        document.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
        );
      });
      await flushUi(4);
      expect(container.querySelector(".adm-popover__panel")).toBeNull();

      deferred.reject(new DOMException("Storage error", "QuotaExceededError"));
      await flushUi();

      expect(confirm).not.toHaveBeenCalled();
      expect(alert).toHaveBeenCalledExactlyOnceWith(safeRetryAlert);
      expect(mockActions.logout).not.toHaveBeenCalled();
      expect(connectedLogoutRequestSubmits()).toHaveLength(0);
      expect(disconnectedRequestSubmits()).toHaveLength(0);
      expect(listener.events).toEqual(["start", "cancel"]);

      await openAccountMenu();
      expect(signOutButton().disabled).toBe(false);
      expect(signOutButton().getAttribute("aria-busy")).toBeNull();
      expect(mobileSignOutButton().disabled).toBe(false);
    } finally {
      listener.dispose();
    }
  });

  it("gates direct submission of the persistent logout form and cancels safely without detached submit if AdminShell unmounts mid-cleanup", async () => {
    const deferred = Promise.withResolvers<void>();
    mockActions.signOutOffline.mockImplementationOnce(() => deferred.promise);

    const confirm = vi.fn(() => true);
    const alert = vi.fn();
    dom.window.confirm = confirm;
    dom.window.alert = alert;

    const listener = listenSignOutEvents();
    try {
      await mountShell();

      // An ungated direct requestSubmit on the persistent logout form cannot bypass offline cleanup.
      await act(async () => {
        persistentLogoutForm().requestSubmit();
      });
      await flushUi(4);
      expect(requestSubmitCalls).toHaveLength(1);
      expect(requestSubmitCalls[0]?.defaultPrevented).toBe(true);
      expect(mockActions.signOutOffline).not.toHaveBeenCalled();
      expect(mockActions.logout).not.toHaveBeenCalled();

      requestSubmitCalls = [];
      await openAccountMenu();
      await act(async () => {
        signOutButton().click();
      });
      await flushUi(4);
      expect(listener.events).toEqual(["start"]);

      // Unmounting the entire AdminShell while cleanup is in-flight cancels safely.
      await act(async () => {
        root!.unmount();
        root = null;
      });
      await flushUi(4);
      expect(listener.events).toEqual(["start", "cancel"]);

      // Late cleanup resolution after full shell unmount must not attempt a detached submit.
      deferred.resolve();
      await flushUi();

      expect(alert).not.toHaveBeenCalled();
      expect(confirm).not.toHaveBeenCalled();
      expect(mockActions.logout).not.toHaveBeenCalled();
      expect(requestSubmitCalls).toHaveLength(0);
      expect(listener.events).toEqual(["start", "cancel"]);
    } finally {
      listener.dispose();
    }
  });

  it("forwards opaque admissionId through discard confirmation and allows retrying sign-out after a failed server logout", async () => {
    const admissionId = "a".repeat(64);
    const pendingError = new PendingOfflineEvidenceError();
    mockActions.signOutOffline
      .mockRejectedValueOnce(pendingError)
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined);
    mockActions.logout
      .mockRejectedValueOnce(new Error("Synthetic network failure"))
      .mockResolvedValueOnce(undefined);

    const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
    const alert = vi.fn();
    dom.window.confirm = confirm;
    dom.window.alert = alert;

    const listener = listenSignOutEvents();
    try {
      await mountShell({ admissionId });

      // Cancel preserves pending evidence and forwards admissionId without committing logout.
      await clickSignOut();
      expect(confirm).toHaveBeenCalledExactlyOnceWith(discardConfirmPrompt);
      expect(mockActions.signOutOffline.mock.calls).toEqual([[undefined, admissionId]]);
      expect(mockActions.logout).not.toHaveBeenCalled();
      expect(listener.events).toEqual(["start", "cancel"]);

      // Confirm discard commits local sign-out, then server logout rejects:
      // alert is shown, no bogus cancel event fires, and Sign out re-enables for retry.
      mockActions.signOutOffline
        .mockReset()
        .mockRejectedValueOnce(pendingError)
        .mockResolvedValueOnce(undefined)
        .mockResolvedValueOnce(undefined);
      confirm.mockReset().mockReturnValue(true);

      await clickSignOut();
      expect(mockActions.signOutOffline.mock.calls).toEqual([
        [undefined, admissionId],
        [pendingError, admissionId],
      ]);
      expect(mockActions.logout).toHaveBeenCalledExactlyOnceWith(admissionId);
      expect(alert).toHaveBeenCalledExactlyOnceWith(importFailureAlert);
      expect(listener.events).toEqual(["start", "cancel", "start"]);

      // User can retry sign-out and finish server logout cleanly.
      await openAccountMenu();
      expect(signOutButton().disabled).toBe(false);
      expect(signOutButton().textContent?.trim()).toBe("Sign out");
      await clickSignOut();

      expect(mockActions.signOutOffline.mock.calls).toEqual([
        [undefined, admissionId],
        [pendingError, admissionId],
        [undefined, admissionId],
      ]);
      expect(mockActions.logout.mock.calls).toEqual([[admissionId], [admissionId]]);
      expect(connectedLogoutRequestSubmits()).toHaveLength(2);
      expect(isAccountMenuOpen()).toBe(false);
      expect(listener.events).toEqual(["start", "cancel", "start", "start"]);
    } finally {
      listener.dispose();
    }
  });

  it("refuses silent unbound signOutOffline when admissionId is explicitly null/empty/whitespace, and recovers once a valid admissionId is supplied", async () => {
    const confirm = vi.fn(() => true);
    const alert = vi.fn();
    dom.window.confirm = confirm;
    dom.window.alert = alert;

    const listener = listenSignOutEvents();
    try {
      for (const badAdmissionId of [null, "", "   ", ` ${"a".repeat(64)} `] as const) {
        alert.mockClear();
        mockActions.signOutOffline.mockClear();
        mockActions.logout.mockClear();
        requestSubmitCalls = [];

        await mountShell({ admissionId: badAdmissionId });
        await clickSignOut();

        expect(mockActions.signOutOffline).not.toHaveBeenCalled();
        expect(mockActions.logout).not.toHaveBeenCalled();
        expect(connectedLogoutRequestSubmits()).toHaveLength(0);
        expect(confirm).not.toHaveBeenCalled();
        expect(alert).toHaveBeenCalledExactlyOnceWith(importFailureAlert);
        expect(listener.events).toEqual([]);
        expect(signOutButton().disabled).toBe(false);

        await act(async () => root!.unmount());
        root = null;
      }

      // Recovery: once mounted with a valid opaque admissionId, bound sign-out succeeds.
      const validAdmissionId = "b".repeat(64);
      alert.mockClear();
      mockActions.signOutOffline.mockReset().mockResolvedValueOnce(undefined);
      mockActions.logout.mockReset().mockResolvedValueOnce(undefined);
      requestSubmitCalls = [];

      await mountShell({ admissionId: validAdmissionId });
      await clickSignOut();

      expect(mockActions.signOutOffline.mock.calls).toEqual([[undefined, validAdmissionId]]);
      expect(mockActions.logout).toHaveBeenCalledExactlyOnceWith(validAdmissionId);
      expect(connectedLogoutRequestSubmits()).toHaveLength(1);
      expect(alert).not.toHaveBeenCalled();
    } finally {
      listener.dispose();
    }
  });

  it("refuses silent unbound signOutOffline when admissionId is omitted in production", async () => {
    const env = process.env as Record<string, string | undefined>;
    const previousNodeEnv = env.NODE_ENV;
    env.NODE_ENV = "production";
    const confirm = vi.fn(() => true);
    const alert = vi.fn();
    dom.window.confirm = confirm;
    dom.window.alert = alert;

    const listener = listenSignOutEvents();
    try {
      await mountShell();
      await clickSignOut();

      expect(mockActions.signOutOffline).not.toHaveBeenCalled();
      expect(mockActions.logout).not.toHaveBeenCalled();
      expect(connectedLogoutRequestSubmits()).toHaveLength(0);
      expect(confirm).not.toHaveBeenCalled();
      expect(alert).toHaveBeenCalledExactlyOnceWith(importFailureAlert);
      expect(listener.events).toEqual([]);
    } finally {
      if (previousNodeEnv === undefined) delete env.NODE_ENV;
      else env.NODE_ENV = previousNodeEnv;
      listener.dispose();
    }
  });

  it("preserves authenticated logout with bound admissionId when browser storage is denied", async () => {
    const admissionId = "c".repeat(64);
    vi.stubGlobal("indexedDB", undefined);
    vi.stubGlobal("BroadcastChannel", undefined);
    vi.stubGlobal("localStorage", {
      getItem() {
        throw new DOMException("Denied", "SecurityError");
      },
      setItem() {
        throw new DOMException("Denied", "SecurityError");
      },
    });
    mockActions.signOutOffline.mockImplementation(async (confirmed, id) => {
      await mockActions.actualSignOutOffline!(confirmed, id);
    });
    const confirm = vi.fn(() => true);
    const alert = vi.fn();
    dom.window.confirm = confirm;
    dom.window.alert = alert;

    await mountShell({ admissionId });
    await clickSignOut();

    expect(mockActions.signOutOffline.mock.calls).toEqual([[undefined, admissionId]]);
    expect(mockActions.logout).toHaveBeenCalledExactlyOnceWith(admissionId);
    expect(connectedLogoutRequestSubmits()).toHaveLength(1);
    expect(alert).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();
  });
});
