"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  validateClearancePrintData,
  type ClearancePrintData,
} from "../../../domain/clearance-print";
import { ClearancePrint } from "./clearance-print";

const REQUEST_TIMEOUT_MS = 15_000;
const PRINT_TIMEOUT_MS = 60_000;
const SESSION_CHANGED =
  "Your session changed. Return to the clearance desk and reopen this private print view.";
const UNAVAILABLE =
  "Clearance print view unavailable. Return to Clearance to check another record, or ask a clearance officer for assistance.";

type PrintPermit = {
  generation: number;
  sessionKey: string;
  snapshot: ClearancePrintData;
  expiresAt: number;
  beforePrintSeen: boolean;
};

/** A new route selection must never render the previous student's snapshot, even for one frame. */
export function InstalledClearancePrint({
  caseId,
  afterCaseId,
}: {
  caseId: string;
  afterCaseId: string | null;
}) {
  return (
    <PrivateClearancePrint
      key={JSON.stringify([caseId, afterCaseId])}
      caseId={caseId}
      afterCaseId={afterCaseId}
    />
  );
}

function PrivateClearancePrint({
  caseId,
  afterCaseId,
}: {
  caseId: string;
  afterCaseId: string | null;
}) {
  const [snapshot, setSnapshot] = useState<ClearancePrintData | null>(null);
  const [busy, setBusy] = useState(true);
  const [printReady, setPrintReady] = useState(false);
  const [sessionBlocked, setSessionBlocked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("Checking access and loading a private preview…");
  const root = useRef<HTMLDivElement>(null);
  const alive = useRef(false);
  const generation = useRef(0);
  const locked = useRef(false);
  const sessionKey = useRef<string | null>(null);
  const sessionChanged = useRef(false);
  const request = useRef<AbortController | null>(null);
  const currentSnapshot = useRef<ClearancePrintData | null>(null);
  const permit = useRef<PrintPermit | null>(null);
  const printTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const revokePrint = useCallback(() => {
    permit.current = null;
    if (printTimer.current !== null) clearTimeout(printTimer.current);
    printTimer.current = null;
    // Browser print and page lifecycle events need a synchronous fail-closed DOM guard.
    root.current?.removeAttribute("data-print-ready");
    setPrintReady(false);
  }, []);

  const invalidate = useCallback(() => {
    generation.current += 1;
    request.current?.abort();
    request.current = null;
    locked.current = false;
    currentSnapshot.current = null;
    revokePrint();
    setSnapshot(null);
    setBusy(false);
  }, [revokePrint]);

  const loadSnapshot = useCallback(
    async (print: boolean) => {
      if (!alive.current || locked.current || sessionChanged.current) return;
      invalidate();
      locked.current = true;
      setBusy(true);
      setError(null);
      setNotice(
        print ? "Checking current access and refreshing before print…" : "Refreshing preview…",
      );
      const ticket = generation.current;
      const controller = new AbortController();
      request.current = controller;
      const isCurrent = () => alive.current && generation.current === ticket;
      const timeout = setTimeout(() => {
        if (!isCurrent()) return;
        invalidate();
        setError(UNAVAILABLE);
        setNotice("");
      }, REQUEST_TIMEOUT_MS);
      try {
        const response = await fetch("/api/admin/clearance/print", {
          method: "POST",
          credentials: "same-origin",
          cache: "no-store",
          referrerPolicy: "no-referrer",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ caseId, afterCaseId }),
          signal: controller.signal,
        });
        if (!isCurrent()) return;
        if (controller.signal.aborted) throw new Error("Expired request");
        if (!response.ok) throw new Error("Unavailable");
        const value: unknown = await response.json();
        if (!isCurrent()) return;
        if (controller.signal.aborted) throw new Error("Expired request");
        if (
          !value ||
          typeof value !== "object" ||
          !("sessionKey" in value) ||
          typeof value.sessionKey !== "string" ||
          !/^[a-f0-9]{64}$/.test(value.sessionKey) ||
          !("result" in value)
        ) {
          throw new Error("Invalid response");
        }
        if (sessionKey.current !== null && sessionKey.current !== value.sessionKey) {
          sessionChanged.current = true;
          setSessionBlocked(true);
          throw new Error("Changed session");
        }
        const data = value.result as ClearancePrintData;
        validateClearancePrintData(data);
        if (data.caseId !== caseId || !data.review) throw new Error("Invalid snapshot");
        sessionKey.current = value.sessionKey;
        currentSnapshot.current = data;
        if (!print) {
          setSnapshot(data);
          setNotice(
            "Preview only. Refresh and print checks current access and loads a new snapshot.",
          );
          return;
        }
        permit.current = {
          generation: ticket,
          sessionKey: value.sessionKey,
          snapshot: data,
          expiresAt: Date.now() + PRINT_TIMEOUT_MS,
          beforePrintSeen: false,
        };
        // Commit the newly authorized snapshot before asking the browser to capture the page.
        flushSync(() => {
          setSnapshot(data);
          setPrintReady(true);
          setNotice("Print preview requested. Each further print requires a new access check.");
        });
        if (!isCurrent() || permit.current?.snapshot !== data || !root.current?.isConnected) return;
        printTimer.current = setTimeout(() => {
          if (!isCurrent()) return;
          revokePrint();
          locked.current = false;
          setBusy(false);
          setNotice("Print authorization expired. Use Refresh and print to check again.");
        }, PRINT_TIMEOUT_MS);
        window.print();
      } catch {
        if (!isCurrent()) return;
        invalidate();
        setError(sessionChanged.current ? SESSION_CHANGED : UNAVAILABLE);
        setNotice("");
      } finally {
        clearTimeout(timeout);
        if (isCurrent()) {
          request.current = null;
          if (permit.current === null) {
            locked.current = false;
            setBusy(false);
          }
        }
      }
    },
    [afterCaseId, caseId, invalidate, revokePrint],
  );

  useEffect(() => {
    alive.current = true;
    const container = root.current;
    const clearRestoredPage = () => {
      flushSync(() => {
        invalidate();
        setError(sessionChanged.current ? SESSION_CHANGED : null);
        setNotice(
          sessionChanged.current
            ? ""
            : "The private preview was cleared. Refresh preview to check access again.",
        );
      });
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) clearRestoredPage();
    };
    const onBeforePrint = () => {
      const active = permit.current;
      if (
        !active ||
        active.beforePrintSeen ||
        active.generation !== generation.current ||
        active.sessionKey !== sessionKey.current ||
        active.snapshot !== currentSnapshot.current ||
        Date.now() >= active.expiresAt
      ) {
        invalidate();
        setNotice("Use Refresh and print to request a freshly authorized draft.");
        return;
      }
      active.beforePrintSeen = true;
    };
    const onAfterPrint = () => {
      if (permit.current === null) return;
      revokePrint();
      locked.current = false;
      setBusy(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "p") {
        // Let the native shortcut print the guard, never an old on-screen preview.
        if (permit.current !== null) {
          revokePrint();
          locked.current = false;
          setBusy(false);
        }
      }
    };
    window.addEventListener("beforeprint", onBeforePrint);
    window.addEventListener("afterprint", onAfterPrint);
    window.addEventListener("pagehide", clearRestoredPage);
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("popstate", clearRestoredPage);
    window.addEventListener("keydown", onKeyDown);
    const initialGeneration = generation.current;
    queueMicrotask(() => {
      if (alive.current && generation.current === initialGeneration) void loadSnapshot(false);
    });
    return () => {
      alive.current = false;
      generation.current += 1;
      request.current?.abort();
      request.current = null;
      currentSnapshot.current = null;
      permit.current = null;
      sessionKey.current = null;
      container?.removeAttribute("data-print-ready");
      if (printTimer.current !== null) clearTimeout(printTimer.current);
      window.removeEventListener("beforeprint", onBeforePrint);
      window.removeEventListener("afterprint", onAfterPrint);
      window.removeEventListener("pagehide", clearRestoredPage);
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("popstate", clearRestoredPage);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [invalidate, loadSnapshot, revokePrint]);

  return (
    <div
      ref={root}
      className="clearance-print-view"
      data-print-ready={printReady ? "true" : undefined}
    >
      <div className="clearance-print-controls">
        {/* A document navigation triggers pagehide to clear the private print snapshot. */}
        <nav aria-label="Clearance navigation">
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a href="/admin/clearance?view=desk">Back to clearance desk</a>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a href="/admin/clearance">Clearance home</a>
        </nav>
        <h1>Private clearance print preview</h1>
        <p>
          To continue with this student, close this preview and return to the original tab. If you
          use Back to clearance desk here, select the student again.
        </p>
        <p>
          This is a draft for authorized internal review, not an issued clearance. Nothing is signed
          or changed here. Use Refresh and print instead of the browser’s print shortcut.
        </p>
        <p>
          Print settings: portrait, custom 8.5 × 13 inch paper, 100% scale. Your browser may use
          extra pages for many roles or long fields.
        </p>
        <div className="clearance-print-controls__actions">
          <button
            type="button"
            disabled={busy || sessionBlocked}
            onClick={() => void loadSnapshot(false)}
          >
            Refresh preview
          </button>
          <button
            type="button"
            className="clearance-print-controls__primary"
            disabled={busy || sessionBlocked}
            onClick={() => void loadSnapshot(true)}
          >
            Refresh and print
          </button>
        </div>
        {notice ? <p role="status">{notice}</p> : null}
        {error ? <p role="alert">{error}</p> : null}
        {snapshot?.review ? (
          <p>
            Snapshot checked at{" "}
            <time dateTime={snapshot.review.checkedAt}>{snapshot.review.checkedAt}</time>. This
            preview does not update automatically.
          </p>
        ) : null}
      </div>
      <p className="clearance-print-guard">
        No current print authorization. Return to the private clearance view and use Refresh and
        print to check access and retrieve a fresh draft. Use Refresh and print, not the browser
        print shortcut.
      </p>
      {snapshot ? <ClearancePrint data={snapshot} /> : null}
    </div>
  );
}
