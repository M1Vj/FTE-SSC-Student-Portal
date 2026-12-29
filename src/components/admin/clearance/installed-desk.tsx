"use client";
import { useEffect, useState } from "react";
import { Button, ButtonLink } from "../ui/buttons";
import { HttpOfficerClearanceApplication } from "./http-officer-application";
import type { OfficerBootstrap } from "../../../server/clearance/officer-http-host";
const REQUEST_TIMEOUT_MS = 15_000;
/** Pass setupAvailable only when the signed-in account holds operator setup authorization. */
export function InstalledClearanceDesk({ setupAvailable = false }: { setupAvailable?: boolean }) {
  const [bootstrap, setBootstrap] = useState<OfficerBootstrap | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    const controller = new AbortController();
    const timeout = setTimeout(() => {
      if (!current) return;
      // Retire this attempt before aborting: a transport may ignore cancellation
      // or settle late, but it must not replace a newer explicit access check.
      current = false;
      controller.abort();
      setError(true);
    }, REQUEST_TIMEOUT_MS);
    void (async () => {
      try {
        const response = await fetch("/api/admin/clearance/desk", {
          method: "POST",
          credentials: "same-origin",
          cache: "no-store",
          referrerPolicy: "no-referrer",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "bootstrap" }),
          signal: controller.signal,
        });
        if (!current) return;
        if (!response.ok) throw Error();
        const value = await response.json();
        if (!current) return;
        const b = value?.result;
        if (
          !b ||
          b.sessionKey !== value.sessionKey ||
          typeof b.sessionKey !== "string" ||
          !Array.isArray(b.initialCases) ||
          !b.pageInfo ||
          b.pageInfo.pageSize !== 25 ||
          typeof b.termLabel !== "string" ||
          typeof b.templateLabel !== "string"
        )
          throw Error();
        current = false;
        setBootstrap(b);
      } catch {
        if (!current) return;
        current = false;
        controller.abort();
        setError(true);
      } finally {
        clearTimeout(timeout);
      }
    })();
    return () => {
      current = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, [attempt]);
  if (!bootstrap)
    return (
      <div>
        <p role={error ? "alert" : "status"}>
          {error
            ? "Clearance desk unavailable or this account lacks permission. No save was attempted."
            : "Checking clearance access…"}
        </p>
        {error && (
          <Button
            variant="secondary"
            onClick={() => {
              setError(false);
              setAttempt((value) => value + 1);
            }}
          >
            Retry clearance access
          </Button>
        )}
      </div>
    );
  return (
    <>
      {setupAvailable && <ButtonLink href="/admin/clearance/setup">Clearance setup</ButtonLink>}
      <HttpOfficerClearanceApplication endpoint="/api/admin/clearance/desk" bootstrap={bootstrap} />
    </>
  );
}
