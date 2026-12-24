"use client";
import { clearancePrintHref } from "../../../domain/clearance-print";
import { useEffect, useMemo, useRef, useState } from "react";
import { OfficerClearanceApplication } from "./officer-application";
import { createOfficerHttpClient } from "./officer-http-client";
import type { OfficerBootstrap } from "../../../server/clearance/officer-http-host";
/** Every page is freshly authorized. Cursor navigation never replays a save. */
export function HttpOfficerClearanceApplication(props: {
  endpoint: string;
  bootstrap: OfficerBootstrap;
}) {
  return <PagedApplication key={`${props.endpoint}:${props.bootstrap.sessionKey}`} {...props} />;
}
function PagedApplication({
  endpoint,
  bootstrap,
}: {
  endpoint: string;
  bootstrap: OfficerBootstrap;
}) {
  const [page, setPage] = useState(bootstrap);
  const [history, setHistory] = useState<(string | null)[]>([bootstrap.afterCaseId]);
  const [index, setIndex] = useState(0);
  const [reload, setReload] = useState(0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const locked = useRef(false);
  const unsaved = useRef(false);
  const recoveryBlocked = useRef(false);
  const [navigationBlocked, setNavigationBlocked] = useState(false);
  const onRecoveryBlockedChange = useMemo(
    () => (blocked: boolean) => {
      recoveryBlocked.current = blocked;
      setNavigationBlocked(blocked);
    },
    [],
  );
  const onUnsavedChange = useMemo(
    () => (dirty: boolean) => {
      unsaved.current = dirty;
    },
    [],
  );
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const client = useMemo(() => createOfficerHttpClient(endpoint, page), [endpoint, page]);
  const guarded = useMemo(() => {
    const run = async <T,>(work: () => Promise<T>) => {
      if (locked.current) throw Error("Wait for the current clearance request.");
      locked.current = true;
      setPending(true);
      try {
        return await work();
      } finally {
        locked.current = false;
        if (live.current) setPending(false);
      }
    };
    return {
      ...client,
      onInspectResolution: (caseId: string) => run(() => client.onInspectResolution!(caseId)),
      onCancelPending: (request: Parameters<NonNullable<typeof client.onCancelPending>>[0]) =>
        run(() => client.onCancelPending!(request)),
      onSign: (request: Parameters<typeof client.onSign>[0]) => run(() => client.onSign(request)),
      onVerifyManual: (request: Parameters<NonNullable<typeof client.onVerifyManual>>[0]) =>
        run(() => client.onVerifyManual!(request)),
      onRevoke: (request: Parameters<NonNullable<typeof client.onRevoke>>[0]) =>
        run(() => client.onRevoke!(request)),
    };
  }, [client]);
  const navigate = async (direction: "next" | "previous" | "reload") => {
    if (locked.current || recoveryBlocked.current) return;
    const cursor =
      direction === "next"
        ? page.pageInfo.nextCursor
        : direction === "reload"
          ? page.afterCaseId
          : history[index - 1];
    if (
      (direction === "next" && !page.pageInfo.hasMore) ||
      (direction === "previous" && index === 0) ||
      cursor === undefined
    )
      return;
    if (
      unsaved.current &&
      !window.confirm(
        direction === "reload"
          ? "Discard unsaved clearance details and reload this page?"
          : "Discard unsaved clearance details and change pages?",
      )
    )
      return;
    locked.current = true;
    setPending(true);
    setError("");
    try {
      const next = await client.loadPage(cursor);
      if (!live.current) return;
      setPage(next);
      if (direction === "next") {
        setHistory([...history.slice(0, index + 1), cursor]);
        setIndex(index + 1);
      } else if (direction === "previous") setIndex(index - 1);
      else setReload((value) => value + 1);
    } catch {
      if (live.current)
        setError(
          "Could not load the requested students. Your current page is unchanged. Try loading the page again.",
        );
    } finally {
      locked.current = false;
      if (live.current) setPending(false);
    }
  };
  return (
    <section className="clearance-officer-host" aria-label="Paged officer clearance">
      <p role="status">
        Page {index + 1}: up to 25 students. Search applies to this page.
        {page.pageInfo.hasMore
          ? " More students are available on the next page."
          : " This is the last currently available page."}
      </p>
      <nav className="clearance-officer-host__pages" aria-label="Clearance student pages">
        <button
          className="admin-ui-button admin-ui-button--secondary"
          type="button"
          disabled={pending || navigationBlocked || index === 0}
          onClick={() => void navigate("previous")}
        >
          Previous students
        </button>
        <button
          className="admin-ui-button admin-ui-button--secondary"
          type="button"
          disabled={pending || navigationBlocked || !page.pageInfo.hasMore}
          onClick={() => void navigate("next")}
        >
          Next students
        </button>
        {page.unavailableCaseCount > 0 && (
          <button
            className="admin-ui-button admin-ui-button--secondary"
            type="button"
            disabled={pending || navigationBlocked}
            onClick={() => navigate("reload")}
          >
            Reload current page
          </button>
        )}
      </nav>
      {pending && <p role="status">Please wait for the current request.</p>}
      {!pending && navigationBlocked && (
        <p role="status">
          Finish the current check or review unconfirmed saves before changing pages.
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <fieldset disabled={pending} style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="sr-only">Current student page</legend>
        <OfficerClearanceApplication
          key={`${page.sessionKey}:${page.afterCaseId ?? "first"}:${reload}`}
          {...guarded}
          onUnsavedChange={onUnsavedChange}
          onRecoveryBlockedChange={onRecoveryBlockedChange}
          printHrefForCase={
            !pending && endpoint === "/api/admin/clearance/desk"
              ? (caseId) => clearancePrintHref(caseId, page.afterCaseId)
              : undefined
          }
        />
      </fieldset>
    </section>
  );
}
