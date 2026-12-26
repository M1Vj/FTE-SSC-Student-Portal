"use client";

import { useEffect, useState } from "react";
import { opaqueAccountKey, useAdminIdentity } from "./ui/admin-identity";

type Attempt = Readonly<{ termId: string; key: string }>;

// The account owns one unresolved creation per section in this tab, across terms.
// Keep the same reference across dialog remounts even if tab storage is blocked.
const memory = new Map<string, Attempt>();

function readAttempt(slot: string): Attempt | null {
  const pending = memory.get(slot);
  if (pending) return pending;
  try {
    const raw = window.sessionStorage.getItem(slot);
    if (!raw) return null;
    const { termId, key } = JSON.parse(raw);
    if (
      typeof termId === "string" &&
      /^[A-Za-z0-9._:-]{1,128}$/.test(termId) &&
      typeof key === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(key)
    )
      return { termId, key };
  } catch {
    // Invalid or unavailable tab storage.
  }
  return null;
}

export function useCreationAttempt(
  kind: "expense" | "record" | "meeting" | "officer",
  enabled: boolean,
) {
  const { accountId } = useAdminIdentity();
  const [snapshot, setSnapshot] = useState<{ slot: string | null; restored: Attempt | null }>();
  const [temporary, setTemporary] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void opaqueAccountKey(accountId)
      .catch(() => null)
      .then((owner) => {
        if (!active) return;
        const slot = owner ? `admin:${kind}-create:v2:${owner}` : null;
        setSnapshot({ slot, restored: slot ? readAttempt(slot) : null });
      });
    return () => {
      active = false;
    };
  }, [accountId, enabled, kind]);

  const slot = snapshot?.slot;
  function remember(attempt: Attempt) {
    if (slot) {
      try {
        window.sessionStorage.setItem(slot, JSON.stringify(attempt));
        return;
      } catch {
        memory.set(slot, attempt);
      }
    }
    setTemporary(true);
  }

  function resolve(key: string) {
    if (!slot || readAttempt(slot)?.key !== key) return;
    memory.delete(slot);
    try {
      window.sessionStorage.removeItem(slot);
    } catch {
      // A stale marker can only trigger another check.
    }
  }

  return {
    ready: !enabled || !!snapshot,
    restored: snapshot?.restored,
    remember,
    resolve,
    temporary,
  };
}
