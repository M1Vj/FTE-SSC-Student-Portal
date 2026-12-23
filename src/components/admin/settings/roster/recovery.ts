export type RosterSetupRecovery = {
  rosterHandle?: string;
  pending?: "roster";
  dismissedHandles?: string[];
};

export const MAX_DISMISSED_HANDLES = 50;
export const validId = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);

export class RecoveryStorageError extends Error {
  constructor() {
    super("Recovery storage unavailable.");
    this.name = "RecoveryStorageError";
  }
}

export function readRosterSetupRecovery(
  storage: Pick<Storage, "getItem">,
  key: string,
): RosterSetupRecovery {
  const raw = storage.getItem(key);
  if (raw === null) return {};
  const value: unknown = JSON.parse(raw);
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw Error("Invalid recovery record.");
  }
  const v = value as RosterSetupRecovery;
  if (
    Object.keys(v).some((k) => !["rosterHandle", "pending", "dismissedHandles"].includes(k)) ||
    (v.rosterHandle !== undefined && !validId(v.rosterHandle)) ||
    (v.pending !== undefined && v.pending !== "roster") ||
    (v.pending === "roster" && !v.rosterHandle) ||
    (v.dismissedHandles !== undefined &&
      (!Array.isArray(v.dismissedHandles) ||
        v.dismissedHandles.length > MAX_DISMISSED_HANDLES ||
        new Set(v.dismissedHandles).size !== v.dismissedHandles.length ||
        v.dismissedHandles.some((h) => !validId(h))))
  ) {
    throw Error("Invalid recovery record.");
  }
  return v;
}

export function writeRosterSetupRecovery(
  storage: Pick<Storage, "getItem" | "setItem">,
  key: string,
  value: RosterSetupRecovery,
) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw Error("Invalid recovery record.");
  }
  if (
    Object.keys(value).some((k) => !["rosterHandle", "pending", "dismissedHandles"].includes(k)) ||
    (value.rosterHandle !== undefined && !validId(value.rosterHandle)) ||
    (value.pending !== undefined && value.pending !== "roster") ||
    (value.pending === "roster" && !value.rosterHandle) ||
    (value.dismissedHandles !== undefined &&
      (!Array.isArray(value.dismissedHandles) || value.dismissedHandles.some((h) => !validId(h))))
  ) {
    throw Error("Invalid recovery record.");
  }
  const normalized: RosterSetupRecovery = {
    ...(value.rosterHandle !== undefined ? { rosterHandle: value.rosterHandle } : {}),
    ...(value.pending !== undefined ? { pending: value.pending } : {}),
    ...(value.dismissedHandles !== undefined
      ? {
          dismissedHandles: [...new Set(value.dismissedHandles)].slice(-MAX_DISMISSED_HANDLES),
        }
      : {}),
  };
  const raw = JSON.stringify(normalized);
  try {
    storage.setItem(key, raw);
    if (storage.getItem(key) !== raw) throw new RecoveryStorageError();
  } catch {
    throw new RecoveryStorageError();
  }
}

export function migrateLegacyClearanceRosterRecovery(
  storage: Pick<Storage, "getItem" | "setItem"> & Partial<Pick<Storage, "removeItem">>,
  sessionKey: string,
): RosterSetupRecovery {
  const rosterKey = `fte-roster-setup:${sessionKey}`;
  const current = readRosterSetupRecovery(storage, rosterKey);
  const legacyKey = `fte-clearance-setup:${sessionKey}`;
  const legacyRaw = storage.getItem(legacyKey);
  if (legacyRaw === null) return current;

  let parsed: unknown;
  try {
    parsed = JSON.parse(legacyRaw);
  } catch {
    throw new RecoveryStorageError();
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new RecoveryStorageError();
  }
  const legacyRecord = parsed as Record<string, unknown>;
  if (
    Object.keys(legacyRecord).some((k) => !["rosterHandle", "initId", "pending"].includes(k)) ||
    (legacyRecord.rosterHandle !== undefined && !validId(legacyRecord.rosterHandle)) ||
    (legacyRecord.initId !== undefined && !validId(legacyRecord.initId)) ||
    (legacyRecord.pending !== undefined &&
      (typeof legacyRecord.pending !== "string" ||
        !["roster", "initialization", "configuration"].includes(legacyRecord.pending))) ||
    (legacyRecord.pending === "roster" && !validId(legacyRecord.rosterHandle)) ||
    (legacyRecord.pending === "initialization" && !validId(legacyRecord.initId))
  ) {
    throw new RecoveryStorageError();
  }

  if (current.rosterHandle) return current;
  if (!validId(legacyRecord.rosterHandle)) return current;

  const migrated: RosterSetupRecovery = {
    ...(current.dismissedHandles?.length ? { dismissedHandles: current.dismissedHandles } : {}),
    rosterHandle: legacyRecord.rosterHandle,
    pending: "roster",
  };
  writeRosterSetupRecovery(storage, rosterKey, migrated);

  const nextLegacy: Record<string, unknown> = { ...legacyRecord };
  delete nextLegacy.rosterHandle;
  if (nextLegacy.pending === "roster") {
    delete nextLegacy.pending;
  }
  try {
    if (Object.keys(nextLegacy).length === 0 && typeof storage.removeItem === "function") {
      storage.removeItem(legacyKey);
      if (storage.getItem(legacyKey) !== null) throw new RecoveryStorageError();
    } else {
      const nextRaw = JSON.stringify(nextLegacy);
      storage.setItem(legacyKey, nextRaw);
      if (storage.getItem(legacyKey) !== nextRaw) throw new RecoveryStorageError();
    }
  } catch {
    throw new RecoveryStorageError();
  }

  return migrated;
}

export function rosterRecoveryResolved(
  value: { status: string; confirmationAllowed?: boolean } & { handle?: string },
) {
  return (
    value.status === "applied" || (value.status === "review" && value.confirmationAllowed === true)
  );
}

export function recoveryWithDismissed(
  base: RosterSetupRecovery,
  extra?: Partial<RosterSetupRecovery>,
): RosterSetupRecovery {
  const dismissed = base.dismissedHandles?.length
    ? { dismissedHandles: base.dismissedHandles }
    : {};
  return { ...dismissed, ...extra };
}
