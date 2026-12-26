import type { OfflineAttempt, OfflineSnapshot, SyncAck } from "@/domain/event-pass";
export type QueuedAttempt = OfflineAttempt & { actor: string; code: string; ack?: SyncAck };
type DeviceTombstone = Pick<OfflineSnapshot, "actor" | "code" | "deviceId">;
type StoredSnapshot = OfflineSnapshot | DeviceTombstone;
const databaseName = "fte-event-attendance-v1";
const metaStoreName = "meta";
const scopeKeyPrefix = "fte-attendance-scope:";
const signOutLockName = "fte-event-attendance-signout";
export const signOutGenerationKey = "fte-attendance-signout-generation";
export const signOutInvalidatedEvent = "fte-attendance-signout-invalidated";
export const signOutChannelName = "fte-attendance-signout";
export const maxPendingDeviceReleases = 16;
export const maxCompensationDeviceReleases = maxPendingDeviceReleases * 2;
const revokedStatePrefix = "fte-signout-v2:";
const maxRevokedAdmissions = 256;
const maxAdmissionIdLength = 256;

let localSignOutEpoch = 0;
let latestLocalGeneration: string | null = null;
let idbOpenSuccessEpoch = 0;
let localLock: Promise<void> = Promise.resolve();
const anchorRevokedAdmissions = new WeakMap<object, Set<string>>();
const fallbackRevokedAdmissions = new Set<string>();

function isValidAdmissionId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= maxAdmissionIdLength &&
    value.trim() === value &&
    !/[\r\n]/.test(value)
  );
}

type ParsedSignOutState = {
  raw: string | null;
  generation: string | null;
  revokedAdmissions: ReadonlySet<string>;
  revokedList: readonly string[];
  corrupted: boolean;
};

const emptyRevokedSet: ReadonlySet<string> = new Set();

function parseSignOutState(raw: string | null): ParsedSignOutState {
  if (raw === null) {
    return {
      raw: null,
      generation: null,
      revokedAdmissions: emptyRevokedSet,
      revokedList: [],
      corrupted: false,
    };
  }
  if (!raw.startsWith(revokedStatePrefix)) {
    return {
      raw,
      generation: raw,
      revokedAdmissions: emptyRevokedSet,
      revokedList: [],
      corrupted: false,
    };
  }
  try {
    const parsed: unknown = JSON.parse(raw.slice(revokedStatePrefix.length));
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return {
        raw,
        generation: null,
        revokedAdmissions: emptyRevokedSet,
        revokedList: [],
        corrupted: true,
      };
    }
    const record = parsed as Record<string, unknown>;
    if (
      typeof record.g !== "string" ||
      record.g.length === 0 ||
      !Array.isArray(record.r) ||
      !record.r.every(isValidAdmissionId)
    ) {
      return {
        raw,
        generation: null,
        revokedAdmissions: emptyRevokedSet,
        revokedList: [],
        corrupted: true,
      };
    }
    const revokedList: string[] = [];
    const revokedAdmissions = new Set<string>();
    for (const entry of record.r) {
      if (!revokedAdmissions.has(entry)) {
        revokedAdmissions.add(entry);
        revokedList.push(entry);
      }
    }
    return {
      raw,
      generation: record.g,
      revokedAdmissions,
      revokedList,
      corrupted: false,
    };
  } catch {
    return {
      raw,
      generation: null,
      revokedAdmissions: emptyRevokedSet,
      revokedList: [],
      corrupted: true,
    };
  }
}

function mergeRevokedAdmissions(
  existing: readonly string[],
  additions: ReadonlyArray<string | null | undefined>,
): string[] {
  const ordered: string[] = [];
  const seen = new Set<string>();
  for (const id of existing) {
    if (isValidAdmissionId(id) && !seen.has(id)) {
      seen.add(id);
      ordered.push(id);
    }
  }
  for (const id of additions) {
    if (!isValidAdmissionId(id)) continue;
    if (seen.has(id)) {
      const idx = ordered.indexOf(id);
      if (idx >= 0) ordered.splice(idx, 1);
    } else {
      seen.add(id);
    }
    ordered.push(id);
  }
  return ordered.length > maxRevokedAdmissions ? ordered.slice(-maxRevokedAdmissions) : ordered;
}

function mergeSignOutRevocationSources(
  durableRevoked: readonly string[],
  storageRevoked: readonly string[],
  liveRevoked: ReadonlyArray<string | null | undefined>,
  currentRevoked?: string,
): string[] {
  const durableSet = new Set(durableRevoked.filter(isValidAdmissionId));
  let firstShared = -1;
  for (let i = 0; i < storageRevoked.length; i++) {
    if (durableSet.has(storageRevoked[i]!)) {
      firstShared = i;
      break;
    }
  }
  const olderStorage: string[] = [];
  const newerStorage: string[] = [];
  for (let i = 0; i < storageRevoked.length; i++) {
    const id = storageRevoked[i]!;
    if (!isValidAdmissionId(id) || durableSet.has(id)) continue;
    if (firstShared >= 0 && i < firstShared) olderStorage.push(id);
    else newerStorage.push(id);
  }
  return mergeRevokedAdmissions(
    [...olderStorage, ...durableRevoked],
    [...newerStorage, ...liveRevoked, currentRevoked],
  );
}

function encodeSignOutState(generation: string, revokedList: readonly string[]): string {
  if (revokedList.length === 0) return generation;
  return `${revokedStatePrefix}${JSON.stringify({ g: generation, r: revokedList })}`;
}

function isAdmissionRevokedInRawState(admissionId: string, raw: string | null): boolean {
  const parsed = parseSignOutState(raw);
  return parsed.corrupted || parsed.revokedAdmissions.has(admissionId);
}

function isExplicitlyRevokedInRawState(admissionId: string, raw: string | null): boolean {
  const parsed = parseSignOutState(raw);
  return !parsed.corrupted && parsed.revokedAdmissions.has(admissionId);
}

function isExplicitlyRevokedInStorage(admissionId: string): boolean {
  const storage = readStorageGeneration();
  return storage.readable && isExplicitlyRevokedInRawState(admissionId, storage.value);
}

function availableStorageAnchors(): { write: object[]; read: object[] } {
  let idbObj: object | null = null;
  let storageObj: object | null = null;
  let windowObj: object | null = null;
  try {
    if (typeof indexedDB !== "undefined" && indexedDB !== null && typeof indexedDB === "object") {
      idbObj = indexedDB;
    }
  } catch {
    // Accessing indexedDB can throw SecurityError when storage is denied.
  }
  try {
    if (
      typeof localStorage !== "undefined" &&
      localStorage !== null &&
      typeof localStorage === "object"
    ) {
      storageObj = localStorage;
    }
  } catch {
    // Accessing localStorage can throw SecurityError when storage is denied.
  }
  try {
    if (typeof window !== "undefined" && window !== null && typeof window === "object") {
      windowObj = window;
    }
  } catch {
    // Non-browser environment.
  }
  const write: object[] = [];
  if (idbObj) write.push(idbObj);
  if (storageObj && !write.includes(storageObj)) write.push(storageObj);
  // Use window as a fallback anchor only when localStorage is absent/denied so environments
  // sharing a window with fresh indexedDB+localStorage instances stay isolated.
  if (!storageObj && windowObj && !write.includes(windowObj)) write.push(windowObj);

  const read: object[] = [];
  if (windowObj) read.push(windowObj);
  if (storageObj && !read.includes(storageObj)) read.push(storageObj);
  if (idbObj && !read.includes(idbObj)) read.push(idbObj);
  return { write, read };
}

function appendBoundedAdmission(set: Set<string>, admissionId: string) {
  set.delete(admissionId);
  set.add(admissionId);
  while (set.size > maxRevokedAdmissions) {
    const oldest = set.values().next().value;
    if (oldest === undefined) break;
    set.delete(oldest);
  }
}

function recordLocalRevokedAdmissions(admissionIds: ReadonlyArray<string | null | undefined>) {
  const valid = admissionIds.filter(isValidAdmissionId);
  if (valid.length === 0) return;
  const { write } = availableStorageAnchors();
  if (write.length > 0) {
    for (const anchor of write) {
      let set = anchorRevokedAdmissions.get(anchor);
      if (!set) {
        set = new Set<string>();
        anchorRevokedAdmissions.set(anchor, set);
      }
      for (const id of valid) appendBoundedAdmission(set, id);
    }
    return;
  }
  for (const id of valid) appendBoundedAdmission(fallbackRevokedAdmissions, id);
}

function isLocallyRevokedAdmission(admissionId: string): boolean {
  const { read } = availableStorageAnchors();
  if (read.length > 0) {
    return read.some((anchor) => anchorRevokedAdmissions.get(anchor)?.has(admissionId) ?? false);
  }
  return fallbackRevokedAdmissions.has(admissionId);
}

function getLocallyRevokedAdmissions(): string[] {
  const { read } = availableStorageAnchors();
  if (read.length > 0) {
    const ordered: string[] = [];
    for (const anchor of read) {
      const set = anchorRevokedAdmissions.get(anchor);
      if (!set) continue;
      for (const id of set) ordered.push(id);
    }
    return mergeRevokedAdmissions([], ordered);
  }
  return [...fallbackRevokedAdmissions];
}

function isDomError(error: unknown, name: string): boolean {
  return (error instanceof DOMException || error instanceof Error) && error.name === name;
}

function readStorageGeneration(): { readable: boolean; value: string | null } {
  try {
    if (typeof localStorage === "undefined") return { readable: false, value: null };
    return { readable: true, value: localStorage.getItem(signOutGenerationKey) };
  } catch {
    return { readable: false, value: null };
  }
}

function broadcastSignOut(generation: string): boolean {
  try {
    if (typeof BroadcastChannel === "undefined") return false;
    const channel = new BroadcastChannel(signOutChannelName);
    try {
      channel.postMessage({ type: "invalidated", generation });
      return true;
    } finally {
      channel.close();
    }
  } catch {
    return false;
  }
}

async function withSignOutLock<T>(mode: "exclusive" | "shared", run: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
  if (locks && typeof locks.request === "function") {
    // Do not fall back to tab-local locking when Web Locks is present and rejects before entry.
    return await locks.request(signOutLockName, { mode }, () => run());
  }
  const previous = localLock;
  let release!: () => void;
  localLock = new Promise<void>((resolve) => {
    release = resolve;
  });
  await previous;
  try {
    return await run();
  } finally {
    release();
  }
}

export class OfflineStorageUnavailable extends Error {}

const pendingOfflineEvidenceMessage =
  "Pending or review evidence must be reconciled before clearing offline data. Sync first or explicitly confirm discard.";

export class PendingOfflineEvidenceError extends Error {
  constructor(message = pendingOfflineEvidenceMessage) {
    super(message);
    this.name = "PendingOfflineEvidenceError";
  }
}

const staleOfflineScopeMessage =
  "Offline scanner data was cleared or replaced on this device. Prepare offline again before saving.";

export class StaleOfflineScopeError extends Error {
  constructor(message = staleOfflineScopeMessage) {
    super(message);
    this.name = "StaleOfflineScopeError";
  }
}

const offlineReleaseQueueFullMessage =
  "Too many cleared offline sessions are waiting to be released on the server. Reconnect and finish clearing before preparing again.";

export class OfflineReleaseQueueFullError extends Error {
  constructor(message = offlineReleaseQueueFullMessage) {
    super(message);
    this.name = "OfflineReleaseQueueFullError";
  }
}

export type PendingDeviceRelease = {
  deviceId: string;
  releaseId: string;
};

export type CompensateRetiredScopeResult =
  | {
      status: "active";
      activeDeviceId: string | null;
      release: null;
      pendingReleases: PendingDeviceRelease[];
    }
  | {
      status: "compensated";
      activeDeviceId: string | null;
      release: PendingDeviceRelease;
      pendingReleases: PendingDeviceRelease[];
    }
  | {
      status: "capacity-full";
      activeDeviceId: string | null;
      release: null;
      pendingReleases: PendingDeviceRelease[];
    };

export type OfflineScopeState = {
  /** Present only for a targeted replay check in the same transaction. */
  replayRecorded?: boolean;
  activeDeviceId: string | null;
  pendingReleases: PendingDeviceRelease[];
  snapshot: OfflineSnapshot | undefined;
  snapshotExpired: boolean;
  hasTombstone: boolean;
  attempts: QueuedAttempt[];
  pendingCount: number;
  reviewCount: number;
};

type StoredScopeRecord = {
  attendanceVersion?: number;
  actor: string;
  code: string;
  activeDeviceId: string | null;
  pendingReleases: PendingDeviceRelease[];
};

type DeviceReleaseTarget = {
  code: string;
  deviceId: string;
};

type ClearDataResult = {
  removed: StoredSnapshot[];
  releaseTargets: DeviceReleaseTarget[];
};

const scopeKey = (actor: string, code: string) =>
  `${scopeKeyPrefix}${JSON.stringify([actor, code])}`;

function isScopeKey(k: unknown): k is string {
  return typeof k === "string" && k.startsWith(scopeKeyPrefix);
}

function isPendingDeviceRelease(item: unknown): item is PendingDeviceRelease {
  if (typeof item !== "object" || item === null) return false;
  const candidate = item as Record<string, unknown>;
  return (
    Object.hasOwn(candidate, "deviceId") &&
    Object.hasOwn(candidate, "releaseId") &&
    typeof candidate.deviceId === "string" &&
    candidate.deviceId.length > 0 &&
    typeof candidate.releaseId === "string" &&
    candidate.releaseId.length > 0
  );
}

function releasePairKey(deviceId: string, releaseId: string): string {
  return JSON.stringify([deviceId, releaseId]);
}

function mintReleaseId(exclude: ReadonlySet<string>): string {
  for (let attempt = 0; attempt < 4; attempt++) {
    const candidate = crypto.randomUUID();
    if (candidate && !exclude.has(candidate)) {
      return candidate;
    }
  }
  return "";
}

function readStoredScope(raw: unknown, actor: string, code: string): StoredScopeRecord {
  if (typeof raw !== "object" || raw === null) {
    return { actor, code, activeDeviceId: null, pendingReleases: [] };
  }
  const record = raw as Partial<StoredScopeRecord>;
  const activeDeviceId =
    typeof record.activeDeviceId === "string" && record.activeDeviceId.length > 0
      ? record.activeDeviceId
      : null;
  const seen = new Map<string, string>();
  if (Array.isArray(record.pendingReleases)) {
    for (const item of record.pendingReleases) {
      if (isPendingDeviceRelease(item)) {
        seen.set(item.deviceId, item.releaseId);
      }
    }
  }
  return {
    actor: typeof record.actor === "string" && record.actor.length > 0 ? record.actor : actor,
    code: typeof record.code === "string" && record.code.length > 0 ? record.code : code,
    activeDeviceId,
    attendanceVersion: Number.isSafeInteger(record.attendanceVersion)
      ? record.attendanceVersion
      : 0,
    pendingReleases: [...seen.entries()].map(([deviceId, releaseId]) => ({ deviceId, releaseId })),
  };
}

type MergePendingReleasesResult =
  | {
      status: "ok";
      pendingReleases: PendingDeviceRelease[];
      updated: PendingDeviceRelease[];
    }
  | {
      status: "capacity-full";
      pendingReleases: PendingDeviceRelease[];
    }
  | {
      status: "release-id-failed";
    };

function storedSnapshotDeviceId(stored: StoredSnapshot | undefined): string | null {
  return typeof stored?.deviceId === "string" && stored.deviceId.length > 0
    ? stored.deviceId
    : null;
}

function effectiveScopeActiveDeviceId(
  scope: StoredScopeRecord,
  storedDeviceId: string | null,
): string | null {
  return (
    scope.activeDeviceId ??
    (storedDeviceId && !scope.pendingReleases.some((p) => p.deviceId === storedDeviceId)
      ? storedDeviceId
      : null)
  );
}

function mergePendingReleases(
  existing: PendingDeviceRelease[],
  idsToAdd: Iterable<string>,
  maxCount?: number,
): MergePendingReleasesResult {
  const next = existing.map((entry) => ({ ...entry }));
  const usedReleaseIds = new Set(next.map((entry) => entry.releaseId));
  const updated: PendingDeviceRelease[] = [];
  for (const rawId of idsToAdd) {
    if (!rawId) continue;
    const found = next.find((entry) => entry.deviceId === rawId);
    if (found) {
      const nextReleaseId = mintReleaseId(usedReleaseIds);
      if (!nextReleaseId) return { status: "release-id-failed" };
      usedReleaseIds.add(nextReleaseId);
      found.releaseId = nextReleaseId;
      updated.push({ ...found });
    } else if (maxCount !== undefined && next.length >= maxCount) {
      return {
        status: "capacity-full",
        pendingReleases: existing.map((entry) => ({ ...entry })),
      };
    } else {
      const nextReleaseId = mintReleaseId(usedReleaseIds);
      if (!nextReleaseId) return { status: "release-id-failed" };
      usedReleaseIds.add(nextReleaseId);
      const added = { deviceId: rawId, releaseId: nextReleaseId };
      next.push(added);
      updated.push({ ...added });
    }
  }
  return { status: "ok", pendingReleases: next, updated };
}

function collectScopeReleaseTargets(
  raw: unknown,
  add: (code: string, deviceId: string | undefined) => void,
) {
  if (typeof raw !== "object" || raw === null) return;
  const record = raw as Partial<StoredScopeRecord>;
  if (typeof record.code !== "string" || !record.code) return;
  if (typeof record.activeDeviceId === "string" && record.activeDeviceId) {
    add(record.code, record.activeDeviceId);
  }
  if (Array.isArray(record.pendingReleases)) {
    for (const item of record.pendingReleases) {
      if (
        typeof item === "object" &&
        item !== null &&
        typeof item.deviceId === "string" &&
        item.deviceId
      ) {
        add(record.code, item.deviceId);
      }
    }
  }
}

type PendingDiscardSnapshot = {
  actor: string | undefined;
  code: string | undefined;
  identities: ReadonlySet<string>;
};

// Private in-memory snapshot bound to each pending-evidence rejection (never exposed or serialized).
const pendingDiscardSnapshots = new WeakMap<PendingOfflineEvidenceError, PendingDiscardSnapshot>();

function unresolvedAttemptIdentity(attempt: QueuedAttempt): string {
  return JSON.stringify([attempt.actor, attempt.code, attempt.attemptId]);
}

function takeDiscardSnapshot(
  confirmedDiscard: unknown,
  actor: string | undefined,
  code: string | undefined,
): ReadonlySet<string> | null {
  if (!(confirmedDiscard instanceof PendingOfflineEvidenceError)) return null;
  const snapshot = pendingDiscardSnapshots.get(confirmedDiscard);
  if (!snapshot) return null;
  pendingDiscardSnapshots.delete(confirmedDiscard);
  return snapshot.actor === actor && snapshot.code === code ? snapshot.identities : null;
}

function hasObjectStore(db: IDBDatabase, name: string): boolean {
  return Boolean(db.objectStoreNames?.contains?.(name));
}

function resolveGenerationStore(db: IDBDatabase): string {
  return hasObjectStore(db, metaStoreName) ? metaStoreName : "markers";
}

function readPersistedGeneration(): Promise<string | null> {
  return open().then(
    (db) =>
      new Promise<string | null>((resolve, reject) => {
        const genStore = resolveGenerationStore(db);
        let settled = false;
        let value: string | null = null;
        try {
          const tx = db.transaction([genStore], "readonly");
          tx.oncomplete = () => {
            if (settled) return;
            settled = true;
            db.close();
            resolve(value);
          };
          tx.onabort = tx.onerror = () => {
            if (settled) return;
            settled = true;
            db.close();
            reject(tx.error ?? new DOMException("Offline transaction aborted.", "AbortError"));
          };
          const req = tx.objectStore(genStore).get(signOutGenerationKey);
          req.onsuccess = () => {
            value = typeof req.result === "string" ? req.result : null;
          };
        } catch (error) {
          if (!settled) {
            settled = true;
            db.close();
            reject(error);
          }
        }
      }),
  );
}

type LiveInvalidationResult = {
  persistedInStorage: boolean;
  storageAbsent: boolean;
  storageError: unknown;
  broadcastSent: boolean;
};

function invalidateLiveChannels(generation: string): LiveInvalidationResult {
  let persistedInStorage = false;
  let storageAbsent = false;
  let storageError: unknown;
  try {
    if (typeof localStorage === "undefined") {
      storageAbsent = true;
    } else {
      localStorage.setItem(signOutGenerationKey, generation);
      persistedInStorage = true;
    }
  } catch (error) {
    storageError = error;
  }
  const broadcastSent = broadcastSignOut(generation);
  return { persistedInStorage, storageAbsent, storageError, broadcastSent };
}

function finalizeSameTabInvalidation(generation: string, revokedAdmissionId?: string) {
  recordLocalRevokedAdmissions([...parseSignOutState(generation).revokedList, revokedAdmissionId]);
  localSignOutEpoch += 1;
  latestLocalGeneration = generation;
  // The storage event only fires in other tabs.
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    window.dispatchEvent(new Event(signOutInvalidatedEvent));
  }
}

export type SessionWriteGuard = {
  canWrite(): boolean;
  verifyUnlocked(): Promise<boolean>;
};
type SessionGuardCheck = {
  prepareUnlocked(): Promise<boolean>;
  canCommit(persistedGeneration: string | null): boolean;
};
const sessionGuardChecks = new WeakMap<SessionWriteGuard, SessionGuardCheck>();
export type WriteGuard = (() => boolean) | SessionWriteGuard;
export type ScannerSession = {
  isCurrent(): boolean;
  initialize(): Promise<boolean>;
  verify(): Promise<boolean>;
  subscribe(onInvalidate: () => void): () => void;
  writeGuard(canWrite?: () => boolean): SessionWriteGuard;
};

export function createScannerSession(admissionId?: string | null): ScannerSession {
  const hasAdmissionBound = admissionId !== undefined;
  const checkedAdmissionId =
    hasAdmissionBound && isValidAdmissionId(admissionId) ? admissionId : null;
  const initialLocalEpoch = localSignOutEpoch;
  const initialLocalGeneration = latestLocalGeneration;
  const initialStorage = readStorageGeneration();
  let invalidated =
    (hasAdmissionBound && checkedAdmissionId === null) ||
    (checkedAdmissionId !== null &&
      (isLocallyRevokedAdmission(checkedAdmissionId) ||
        (initialStorage.readable &&
          isAdmissionRevokedInRawState(checkedAdmissionId, initialStorage.value))));
  type IdbBaselineState =
    | { status: "pending" }
    | { status: "unavailable"; openEpoch: number }
    | { status: "ready"; value: string | null };
  let idbState: IdbBaselineState = { status: "pending" };
  const getIdbState = (): IdbBaselineState => idbState;
  let initPromise: Promise<boolean> | null = null;
  let baselineLoadPromise: Promise<void> | null = null;
  const listeners = new Set<() => void>();

  const markInvalidated = () => {
    if (invalidated) return;
    invalidated = true;
    for (const listener of listeners) listener();
  };

  const isCurrent = () => {
    if (invalidated) return false;
    if (idbState.status === "unavailable" && idbOpenSuccessEpoch !== idbState.openEpoch) {
      markInvalidated();
      return false;
    }
    if (checkedAdmissionId !== null && isLocallyRevokedAdmission(checkedAdmissionId)) {
      markInvalidated();
      return false;
    }
    if (localSignOutEpoch !== initialLocalEpoch) {
      markInvalidated();
      return false;
    }
    if (initialStorage.readable) {
      const currentStorage = readStorageGeneration();
      if (
        currentStorage.readable &&
        (currentStorage.value !== initialStorage.value ||
          (checkedAdmissionId !== null &&
            isAdmissionRevokedInRawState(checkedAdmissionId, currentStorage.value)))
      ) {
        markInvalidated();
        return false;
      }
    } else if (checkedAdmissionId !== null) {
      const currentStorage = readStorageGeneration();
      if (
        currentStorage.readable &&
        isAdmissionRevokedInRawState(checkedAdmissionId, currentStorage.value)
      ) {
        markInvalidated();
        return false;
      }
    }
    return true;
  };

  const loadBaselineUnlocked = async () => {
    if (idbState.status !== "pending") return;
    if (!baselineLoadPromise) {
      baselineLoadPromise = (async () => {
        try {
          const value = await readPersistedGeneration();
          const currentState = getIdbState();
          if (currentState.status !== "pending") {
            if (currentState.status === "unavailable" || value !== currentState.value) {
              markInvalidated();
            }
            return;
          }
          if (
            checkedAdmissionId !== null &&
            isAdmissionRevokedInRawState(checkedAdmissionId, value)
          ) {
            markInvalidated();
            return;
          }
          idbState = { status: "ready", value };
        } catch (error) {
          const currentState = getIdbState();
          if (error instanceof OfflineStorageUnavailable && currentState.status === "pending") {
            idbState = { status: "unavailable", openEpoch: idbOpenSuccessEpoch };
          } else {
            markInvalidated();
          }
        } finally {
          baselineLoadPromise = null;
        }
      })();
    }
    await baselineLoadPromise;
  };

  const initialize = () => {
    if (!initPromise) {
      initPromise = withSignOutLock("shared", async () => {
        if (!isCurrent()) return false;
        await loadBaselineUnlocked();
        return isCurrent();
      }).catch(async (error: unknown) => {
        if (
          idbState.status === "pending" &&
          isDomError(error, "SecurityError") &&
          (await isIndexedDbUnavailable())
        ) {
          idbState = { status: "unavailable", openEpoch: idbOpenSuccessEpoch };
          return isCurrent();
        }
        markInvalidated();
        return false;
      });
    }
    return initPromise;
  };

  const verifyUnlocked = async () => {
    if (!isCurrent()) return false;
    const loadedNow = idbState.status === "pending";
    if (loadedNow) {
      await loadBaselineUnlocked();
      if (!isCurrent()) return false;
    }
    if (idbState.status === "unavailable") {
      if (loadedNow) return isCurrent();
      if (idbOpenSuccessEpoch !== idbState.openEpoch) {
        markInvalidated();
        return false;
      }
      try {
        await readPersistedGeneration();
      } catch (error) {
        if (error instanceof OfflineStorageUnavailable) {
          return isCurrent();
        }
        markInvalidated();
        return false;
      }
      // IndexedDB recovered after this session initialized without a durable baseline.
      // Fail closed so a stale session cannot display, sync, or write recovered storage.
      markInvalidated();
      return false;
    }
    if (idbState.status === "ready") {
      try {
        const current = await readPersistedGeneration();
        if (
          current !== idbState.value ||
          (checkedAdmissionId !== null && isAdmissionRevokedInRawState(checkedAdmissionId, current))
        ) {
          markInvalidated();
          return false;
        }
      } catch {
        markInvalidated();
        return false;
      }
    }
    return isCurrent();
  };

  const verify = async () => {
    if (!isCurrent()) return false;
    try {
      return await withSignOutLock("shared", verifyUnlocked);
    } catch (error) {
      if (
        (idbState.status === "pending" || idbState.status === "unavailable") &&
        isDomError(error, "SecurityError") &&
        (await isIndexedDbUnavailable())
      ) {
        if (idbState.status === "pending") {
          idbState = { status: "unavailable", openEpoch: idbOpenSuccessEpoch };
        }
        return isCurrent();
      }
      markInvalidated();
      return false;
    }
  };

  const subscribe = (onInvalidate: () => void) => {
    let active = true;
    let notified = false;
    const notify = () => {
      if (!active || notified) return;
      notified = true;
      onInvalidate();
    };
    listeners.add(notify);
    const targetWindow = typeof window === "undefined" ? undefined : window;
    const onWindowInvalidated = () => markInvalidated();
    const onStorage = (event: StorageEvent) => {
      if (event.key === signOutGenerationKey || event.key === null) {
        if (event.key === signOutGenerationKey && typeof event.newValue === "string") {
          recordLocalRevokedAdmissions(parseSignOutState(event.newValue).revokedList);
        }
        if (!isCurrent()) return;
        if (
          event.key === signOutGenerationKey &&
          (event.newValue !== initialStorage.value ||
            (checkedAdmissionId !== null &&
              isAdmissionRevokedInRawState(checkedAdmissionId, event.newValue)))
        ) {
          markInvalidated();
        } else if (event.key === null) {
          void verify();
        }
      }
    };
    const onPageshow = () => {
      void verify();
    };
    let channel: BroadcastChannel | undefined;
    try {
      if (typeof BroadcastChannel !== "undefined") {
        channel = new BroadcastChannel(signOutChannelName);
        channel.onmessage = (event: MessageEvent) => {
          const generation =
            typeof event.data === "object" &&
            event.data !== null &&
            "generation" in event.data &&
            typeof (event.data as { generation?: unknown }).generation === "string"
              ? (event.data as { generation: string }).generation
              : null;
          if (!generation) {
            markInvalidated();
            return;
          }
          recordLocalRevokedAdmissions(parseSignOutState(generation).revokedList);
          if (
            checkedAdmissionId !== null &&
            isAdmissionRevokedInRawState(checkedAdmissionId, generation)
          ) {
            markInvalidated();
            return;
          }
          const baseline =
            idbState.status === "ready"
              ? idbState.value
              : (initialLocalGeneration ?? initialStorage.value);
          if (generation !== baseline) markInvalidated();
        };
      }
    } catch {
      channel = undefined;
    }
    targetWindow?.addEventListener("storage", onStorage as EventListener);
    targetWindow?.addEventListener(signOutInvalidatedEvent, onWindowInvalidated);
    targetWindow?.addEventListener("pageshow", onPageshow);
    if (!isCurrent()) notify();
    return () => {
      active = false;
      listeners.delete(notify);
      targetWindow?.removeEventListener("storage", onStorage as EventListener);
      targetWindow?.removeEventListener(signOutInvalidatedEvent, onWindowInvalidated);
      targetWindow?.removeEventListener("pageshow", onPageshow);
      channel?.close();
    };
  };

  const verifyPersistedGeneration = (current: string | null): boolean => {
    if (!isCurrent()) return false;
    if (
      idbState.status !== "ready" ||
      current !== idbState.value ||
      (checkedAdmissionId !== null && isAdmissionRevokedInRawState(checkedAdmissionId, current))
    ) {
      markInvalidated();
      return false;
    }
    return isCurrent();
  };

  const writeGuard = (canWrite?: () => boolean): SessionWriteGuard => {
    const guard: SessionWriteGuard = {
      canWrite: () => isCurrent() && (canWrite ? canWrite() : true),
      verifyUnlocked: async () => {
        if (canWrite && !canWrite()) return false;
        return (await verifyUnlocked()) && (canWrite ? canWrite() : true);
      },
    };
    sessionGuardChecks.set(guard, {
      prepareUnlocked: async () => {
        if (!isCurrent()) return false;
        if (canWrite && !canWrite()) return false;
        if (idbState.status === "pending") {
          await loadBaselineUnlocked();
          if (!isCurrent()) return false;
          if (canWrite && !canWrite()) return false;
        }
        return isCurrent();
      },
      canCommit: (persistedGeneration) => {
        if (canWrite && !canWrite()) return false;
        return verifyPersistedGeneration(persistedGeneration) && (canWrite ? canWrite() : true);
      },
    });
    return guard;
  };

  return { isCurrent, initialize, verify, subscribe, writeGuard };
}

function open(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new OfflineStorageUnavailable("Offline storage is unavailable."));
  }
  return new Promise((resolve, reject) => {
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(databaseName, 1);
    } catch (cause) {
      reject(new OfflineStorageUnavailable("Offline storage could not be opened.", { cause }));
      return;
    }
    request.onupgradeneeded = () => {
      for (const name of ["snapshots", "attempts", "markers", metaStoreName]) {
        if (!request.result.objectStoreNames?.contains?.(name)) {
          request.result.createObjectStore(name);
        }
      }
    };
    request.onerror = () =>
      reject(
        new OfflineStorageUnavailable("Offline storage could not be opened.", {
          cause: request.error,
        }),
      );
    request.onsuccess = () => {
      idbOpenSuccessEpoch += 1;
      resolve(request.result);
    };
  });
}
async function isIndexedDbUnavailable(): Promise<boolean> {
  if (typeof indexedDB === "undefined") return true;
  try {
    const db = await open();
    db.close();
    return false;
  } catch {
    return true;
  }
}
async function transaction<T>(
  stores: string[],
  mode: IDBTransactionMode,
  run: (tx: IDBTransaction, done: (value: T) => void, genStore: string) => void,
  canCommit?: (persistedGeneration: string | null) => boolean,
  options?: { includeGenStore?: boolean; onCommitted?: () => void },
): Promise<T> {
  const db = await open();
  const genStore = resolveGenerationStore(db);
  const needsGenStore = Boolean(canCommit) || Boolean(options?.includeGenStore);
  const txStores = needsGenStore && !stores.includes(genStore) ? [...stores, genStore] : stores;
  return new Promise((resolve, reject) => {
    let settled = false;
    let value!: T;
    try {
      const tx = db.transaction(txStores, mode);
      tx.oncomplete = () => {
        if (settled) return;
        settled = true;
        try {
          options?.onCommitted?.();
        } finally {
          db.close();
        }
        resolve(value);
      };
      tx.onabort = tx.onerror = () => {
        if (settled) return;
        settled = true;
        db.close();
        reject(tx.error ?? new DOMException("Offline transaction aborted.", "AbortError"));
      };
      const start = () =>
        run(
          tx,
          (v) => {
            value = v;
          },
          genStore,
        );
      if (canCommit) {
        // Verify the durable sign-out generation and write guard inside the same transaction
        // as the attendance mutation so stalled opens or queued writes cannot commit after logout.
        const ready = tx.objectStore(genStore).get(signOutGenerationKey);
        ready.onsuccess = () => {
          const persisted = typeof ready.result === "string" ? ready.result : null;
          let allowed = false;
          try {
            allowed = canCommit(persisted);
          } catch {
            allowed = false;
          }
          if (allowed) start();
          else tx.abort();
        };
      } else start();
    } catch (error) {
      if (!settled) {
        settled = true;
        db.close();
        reject(error);
      }
    }
  });
}
async function guardedTransaction<T>(
  stores: string[],
  mode: IDBTransactionMode,
  run: (tx: IDBTransaction, done: (value: T) => void, genStore: string) => void,
  guard?: WriteGuard,
  options?: { includeGenStore?: boolean; onCommitted?: () => void },
): Promise<T> {
  if (!guard) return transaction(stores, mode, run, undefined, options);
  if (typeof guard === "function") return transaction(stores, mode, run, () => guard(), options);
  return withSignOutLock("shared", async () => {
    const sessionCheck = sessionGuardChecks.get(guard);
    if (sessionCheck) {
      if (!(await sessionCheck.prepareUnlocked())) {
        throw new DOMException("Offline transaction aborted.", "AbortError");
      }
      return transaction(stores, mode, run, sessionCheck.canCommit, options);
    }
    if (!(await guard.verifyUnlocked())) {
      throw new DOMException("Offline transaction aborted.", "AbortError");
    }
    return transaction(stores, mode, run, () => guard.canWrite(), options);
  });
}
const key = (actor: string, code: string) => `${actor}:${code}`;
/**
 * Atomically reserves or reuses a single random device UUID per (actor, code) before prepare GET.
 * Reuses any existing active scope token or legacy snapshot/tombstone deviceId; mints a distinct
 * UUID after scoped clear while enforcing bounded pending-release growth.
 */
export async function reserveOfflineScope(actor: string, code: string, guard?: WriteGuard) {
  return (await reserveOfflinePreparation(actor, code, guard)).deviceId;
}

type OfflinePreparation = { deviceId: string; attendanceVersion: number };

/** Capture this before the request and pass it intact to saveSnapshot. */
export function reserveOfflinePreparation(
  actor: string,
  code: string,
  guard?: WriteGuard,
): Promise<OfflinePreparation> {
  let queueFull = false;
  let duplicateId = false;
  return guardedTransaction<OfflinePreparation>(
    ["snapshots"],
    "readwrite",
    (tx, done, metaStore) => {
      const meta = tx.objectStore(metaStore);
      const sKey = scopeKey(actor, code);
      const scopeReq = meta.get(sKey);
      scopeReq.onsuccess = () => {
        const scope = readStoredScope(scopeReq.result, actor, code);
        if (scope.activeDeviceId) {
          done({ deviceId: scope.activeDeviceId, attendanceVersion: scope.attendanceVersion ?? 0 });
          return;
        }
        const snapReq = tx.objectStore("snapshots").get(key(actor, code));
        snapReq.onsuccess = () => {
          const stored = snapReq.result as StoredSnapshot | undefined;
          const legacyId =
            typeof stored?.deviceId === "string" && stored.deviceId.length > 0
              ? stored.deviceId
              : null;
          if (legacyId && !scope.pendingReleases.some((p) => p.deviceId === legacyId)) {
            meta.put(
              {
                actor,
                code,
                activeDeviceId: legacyId,
                pendingReleases: scope.pendingReleases,
              } satisfies StoredScopeRecord,
              sKey,
            );
            done({ deviceId: legacyId, attendanceVersion: 0 });
            return;
          }
          if (scope.pendingReleases.length >= maxPendingDeviceReleases) {
            queueFull = true;
            tx.abort();
            return;
          }
          let nextId = "";
          for (let attempt = 0; attempt < 4; attempt++) {
            const candidate = crypto.randomUUID();
            if (candidate && !scope.pendingReleases.some((p) => p.deviceId === candidate)) {
              nextId = candidate;
              break;
            }
          }
          if (!nextId) {
            duplicateId = true;
            tx.abort();
            return;
          }
          meta.put(
            {
              actor,
              code,
              activeDeviceId: nextId,
              pendingReleases: scope.pendingReleases,
            } satisfies StoredScopeRecord,
            sKey,
          );
          done({ deviceId: nextId, attendanceVersion: 0 });
        };
      };
    },
    guard,
    { includeGenStore: true },
  ).catch((error: unknown) => {
    if (queueFull && isDomError(error, "AbortError")) {
      throw new OfflineReleaseQueueFullError();
    }
    if (duplicateId && isDomError(error, "AbortError")) {
      throw new Error("Unable to allocate a distinct offline device ID.");
    }
    throw error;
  });
}
/**
 * Single-transaction durable read of scope token, retired release queue, snapshot status,
 * and queued/review attempts for peer verification and truthful clear/sync completion.
 */
export function readOfflineScope(
  actor: string,
  code: string,
  guard?: WriteGuard,
  replay?: Pick<QueuedAttempt, "sessionId" | "registrationId">,
): Promise<OfflineScopeState> {
  return guardedTransaction<OfflineScopeState>(
    replay ? ["snapshots", "attempts", "markers"] : ["snapshots", "attempts"],
    "readonly",
    (tx, done, metaStore) => {
      // IndexedDB completes this read before the later attempts read. A peer can
      // remove a queue row by accepting it OR by dismissing a rejection.
      const marker = replay
        ? tx.objectStore("markers").get(markerKey({ ...replay, actor, code }))
        : undefined;
      const scopeReq = tx.objectStore(metaStore).get(scopeKey(actor, code));
      scopeReq.onsuccess = () => {
        const scope = readStoredScope(scopeReq.result, actor, code);
        const snapReq = tx.objectStore("snapshots").get(key(actor, code));
        snapReq.onsuccess = () => {
          const stored = snapReq.result as StoredSnapshot | undefined;
          const rawSnapshot = stored && "expiresAt" in stored ? stored : undefined;
          const snapshotExpired = Boolean(
            rawSnapshot && Date.now() >= Date.parse(rawSnapshot.expiresAt),
          );
          const snapshot = rawSnapshot && !snapshotExpired ? rawSnapshot : undefined;
          const hasTombstone = Boolean(stored && !rawSnapshot);
          const legacyId =
            typeof stored?.deviceId === "string" && stored.deviceId.length > 0
              ? stored.deviceId
              : null;
          const activeDeviceId =
            scope.activeDeviceId ??
            (legacyId && !scope.pendingReleases.some((p) => p.deviceId === legacyId)
              ? legacyId
              : null);
          const attReq = tx.objectStore("attempts").getAll();
          attReq.onsuccess = () => {
            const attempts = (attReq.result as QueuedAttempt[]).filter(
              (a) => a.actor === actor && a.code === code,
            );
            const pendingCount = attempts.filter((a) => !a.ack).length;
            const reviewCount = attempts.filter(
              (a) =>
                Boolean(a.ack) &&
                a.ack!.status !== "accepted" &&
                a.ack!.status !== "already recorded",
            ).length;
            done({
              ...(marker && { replayRecorded: marker.result?.state === "recorded" }),
              activeDeviceId,
              pendingReleases: scope.pendingReleases,
              snapshot,
              snapshotExpired,
              hasTombstone,
              attempts,
              pendingCount,
              reviewCount,
            });
          };
        };
      };
    },
    guard,
    { includeGenStore: true },
  );
}
/**
 * Removes server-confirmed retired device releases matching exact current release incarnations
 * without touching any fresh activeDeviceId, snapshot, attempts, or replay markers.
 */
export function acknowledgeRetiredDevices(
  actor: string,
  code: string,
  releases: ReadonlyArray<PendingDeviceRelease>,
  guard?: WriteGuard,
): Promise<PendingDeviceRelease[]> {
  const acked = new Set<string>();
  for (const item of releases) {
    if (isPendingDeviceRelease(item)) {
      acked.add(releasePairKey(item.deviceId, item.releaseId));
    }
  }
  return guardedTransaction<PendingDeviceRelease[]>(
    [],
    "readwrite",
    (tx, done, metaStore) => {
      const meta = tx.objectStore(metaStore);
      const sKey = scopeKey(actor, code);
      const req = meta.get(sKey);
      req.onsuccess = () => {
        if (req.result === undefined) {
          done([]);
          return;
        }
        const scope = readStoredScope(req.result, actor, code);
        const remaining = scope.pendingReleases.filter(
          (entry) => !acked.has(releasePairKey(entry.deviceId, entry.releaseId)),
        );
        if (scope.activeDeviceId === null && remaining.length === 0) {
          meta.delete(sKey);
        } else if (remaining.length !== scope.pendingReleases.length) {
          meta.put(
            {
              ...scope,
              pendingReleases: remaining,
            } satisfies StoredScopeRecord,
            sKey,
          );
        }
        done(remaining);
      };
    },
    guard,
    { includeGenStore: true },
  );
}
/**
 * Durably records a fresh compensating release incarnation for a previously reserved scopeToken
 * only when the scope is definitely retired inside the same generation-guarded IDB transaction.
 * Never retires an active scope or stored legacy snapshot/tombstone device, never evicts queued
 * releases at capacity, and fails closed with AbortError after committed sign-out.
 */
export function compensateRetiredScope(
  actor: string,
  code: string,
  scopeToken: string,
  guard?: WriteGuard,
): Promise<CompensateRetiredScopeResult> {
  const validToken = typeof scopeToken === "string" && scopeToken.length > 0;
  let releaseAllocationFailed = false;
  return guardedTransaction<CompensateRetiredScopeResult>(
    ["snapshots"],
    "readwrite",
    (tx, done, metaStore) => {
      const meta = tx.objectStore(metaStore);
      const sKey = scopeKey(actor, code);
      const scopeReq = meta.get(sKey);
      scopeReq.onsuccess = () => {
        const scope = readStoredScope(scopeReq.result, actor, code);
        const snapReq = tx.objectStore("snapshots").get(key(actor, code));
        snapReq.onsuccess = () => {
          const stored = snapReq.result as StoredSnapshot | undefined;
          const storedDeviceId = storedSnapshotDeviceId(stored);
          const effectiveActiveId = effectiveScopeActiveDeviceId(scope, storedDeviceId);
          if (
            !validToken ||
            scope.activeDeviceId === scopeToken ||
            storedDeviceId === scopeToken ||
            effectiveActiveId === scopeToken
          ) {
            done({
              status: "active",
              activeDeviceId: effectiveActiveId,
              release: null,
              pendingReleases: scope.pendingReleases,
            });
            return;
          }
          const merged = mergePendingReleases(
            scope.pendingReleases,
            [scopeToken],
            maxCompensationDeviceReleases,
          );
          if (merged.status === "release-id-failed") {
            releaseAllocationFailed = true;
            tx.abort();
            return;
          }
          if (merged.status === "capacity-full") {
            done({
              status: "capacity-full",
              activeDeviceId: effectiveActiveId,
              release: null,
              pendingReleases: merged.pendingReleases,
            });
            return;
          }
          meta.put(
            {
              ...scope,
              activeDeviceId: effectiveActiveId,
              pendingReleases: merged.pendingReleases,
            } satisfies StoredScopeRecord,
            sKey,
          );
          done({
            status: "compensated",
            activeDeviceId: effectiveActiveId,
            release: merged.updated[0]!,
            pendingReleases: merged.pendingReleases,
          });
        };
      };
    },
    guard,
    { includeGenStore: true },
  ).catch((error: unknown) => {
    if (releaseAllocationFailed && isDomError(error, "AbortError")) {
      throw new Error("Unable to allocate a distinct offline release ID.");
    }
    throw error;
  });
}
function isStoredSnapshotRecord(stored: StoredSnapshot | undefined): stored is OfflineSnapshot {
  return Boolean(
    stored &&
    typeof stored === "object" &&
    "expiresAt" in stored &&
    Object.hasOwn(stored, "expiresAt"),
  );
}

function parseTimestampMs(value: unknown): number {
  return typeof value === "string" && value.length > 0 ? Date.parse(value) : Number.NaN;
}

/**
 * Rejects guarded same-device saves whose `preparedAt` is older than, equal to, or unparseable
 * compared to an existing timestamped snapshot for the active device. Equal-millisecond ties
 * fail closed (`<=`) so ambiguous concurrent prepares cannot overwrite committed durable state.
 */
function isStaleForActiveDevice(
  existing: StoredSnapshot | undefined,
  incoming: OfflineSnapshot,
  scopeToken: string,
): boolean {
  if (!isStoredSnapshotRecord(existing)) return false;
  if (existing.actor !== incoming.actor || existing.code !== incoming.code) return false;
  if (existing.deviceId && existing.deviceId !== scopeToken) return false;
  const existingPreparedAtMs = Object.hasOwn(existing, "preparedAt")
    ? parseTimestampMs(existing.preparedAt)
    : Number.NaN;
  if (!Number.isFinite(existingPreparedAtMs)) return false;
  const incomingPreparedAtMs = Object.hasOwn(incoming, "preparedAt")
    ? parseTimestampMs(incoming.preparedAt)
    : Number.NaN;
  return !Number.isFinite(incomingPreparedAtMs) || incomingPreparedAtMs <= existingPreparedAtMs;
}

export function saveSnapshot(
  snapshot: OfflineSnapshot,
  guard?: WriteGuard,
  preparation?: string | OfflinePreparation,
) {
  const scopeToken = typeof preparation === "string" ? preparation : preparation?.deviceId;
  // A device ID alone only proves the initial version. Never infer request order from client time.
  const attendanceVersion = typeof preparation === "object" ? preparation.attendanceVersion : 0;
  const recorded = new Set(snapshot.recordedKeys);
  const checkScope = preparation !== undefined;
  let staleOutcome: "none" | "aborted" | "compensated" | "capacity-full" | "release-id-failed" =
    "none";
  return guardedTransaction<void>(
    ["snapshots", "attempts", "markers"],
    "readwrite",
    (tx, _done, metaStore) => {
      const writeSnapshot = () => {
        const storedSnapshot =
          checkScope && !snapshot.deviceId ? { ...snapshot, deviceId: scopeToken } : snapshot;
        tx.objectStore("snapshots").put(storedSnapshot, key(snapshot.actor, snapshot.code));
        const markers = tx.objectStore("markers");
        const cursor = markers.openCursor();
        cursor.onsuccess = () => {
          const c = cursor.result;
          if (c) {
            if (
              c.key !== signOutGenerationKey &&
              !isScopeKey(c.key) &&
              String(c.key).startsWith(`${key(snapshot.actor, snapshot.code)}:`)
            )
              c.delete();
            c.continue();
            return;
          }
          for (const r of snapshot.registrations)
            for (const s of snapshot.sessions)
              if (recorded.has(`${s.id}:${r.student.studentId}`))
                markers.put(
                  { state: "recorded" },
                  `${key(snapshot.actor, snapshot.code)}:${s.id}:${r.id}`,
                );
          const all = tx.objectStore("attempts").getAll();
          all.onsuccess = () => {
            for (const a of all.result as QueuedAttempt[])
              if (a.actor === snapshot.actor && a.code === snapshot.code)
                markers.put({ state: "queued", attemptId: a.attemptId }, markerKey(a));
          };
        };
      };

      if (!checkScope) {
        writeSnapshot();
        return;
      }

      if (!scopeToken) {
        staleOutcome = "aborted";
        tx.abort();
        return;
      }

      const meta = tx.objectStore(metaStore);
      const sKey = scopeKey(snapshot.actor, snapshot.code);
      const scopeReq = meta.get(sKey);
      scopeReq.onsuccess = () => {
        const scope = readStoredScope(scopeReq.result, snapshot.actor, snapshot.code);
        const tokenMatchesActive = scope.activeDeviceId === scopeToken;
        const snapshotMatchesToken = !snapshot.deviceId || snapshot.deviceId === scopeToken;
        const snapReq = tx.objectStore("snapshots").get(key(snapshot.actor, snapshot.code));
        snapReq.onsuccess = () => {
          const existing = snapReq.result as StoredSnapshot | undefined;
          if (tokenMatchesActive && snapshotMatchesToken) {
            if (
              (scope.attendanceVersion ?? 0) !== attendanceVersion ||
              isStaleForActiveDevice(existing, snapshot, scopeToken)
            ) {
              staleOutcome = "aborted";
              tx.abort();
              return;
            }
            writeSnapshot();
            return;
          }
          // A delayed prepare GET may have recreated a server prepared-device row for the old ID.
          // Durably record a fresh release incarnation for only a definitely retired old ID
          // (never activeDeviceId or a stored legacy snapshot/tombstone device) when valid.
          const storedDeviceId = storedSnapshotDeviceId(existing);
          const effectiveActiveId = effectiveScopeActiveDeviceId(scope, storedDeviceId);
          const staleDeviceId = !tokenMatchesActive && snapshotMatchesToken ? scopeToken : "";
          if (
            staleDeviceId &&
            staleDeviceId !== scope.activeDeviceId &&
            staleDeviceId !== storedDeviceId &&
            staleDeviceId !== effectiveActiveId
          ) {
            const merged = mergePendingReleases(
              scope.pendingReleases,
              [staleDeviceId],
              maxCompensationDeviceReleases,
            );
            if (merged.status === "release-id-failed") {
              staleOutcome = "release-id-failed";
              tx.abort();
              return;
            }
            if (merged.status === "capacity-full") {
              staleOutcome = "capacity-full";
              tx.abort();
              return;
            }
            staleOutcome = "compensated";
            meta.put(
              {
                ...scope,
                activeDeviceId: effectiveActiveId,
                pendingReleases: merged.pendingReleases,
              } satisfies StoredScopeRecord,
              sKey,
            );
            return;
          }
          staleOutcome = "aborted";
          tx.abort();
        };
      };
    },
    guard,
    checkScope ? { includeGenStore: true } : undefined,
  ).then(
    () => {
      if (staleOutcome === "compensated") throw new StaleOfflineScopeError();
    },
    (error: unknown) => {
      if (staleOutcome === "aborted" && isDomError(error, "AbortError")) {
        throw new StaleOfflineScopeError();
      }
      if (staleOutcome === "capacity-full" && isDomError(error, "AbortError")) {
        throw new OfflineReleaseQueueFullError();
      }
      if (staleOutcome === "release-id-failed" && isDomError(error, "AbortError")) {
        throw new Error("Unable to allocate a distinct offline release ID.");
      }
      throw error;
    },
  );
}
export function readSnapshot(actor: string, code: string, guard?: WriteGuard) {
  return guardedTransaction<OfflineSnapshot | undefined>(
    ["snapshots"],
    "readwrite",
    (tx, done) => {
      const r = tx.objectStore("snapshots").get(key(actor, code));
      r.onsuccess = () => {
        const stored = r.result as StoredSnapshot | undefined;
        const snapshot = stored && "expiresAt" in stored ? stored : undefined;
        if (snapshot && Date.now() >= Date.parse(snapshot.expiresAt)) {
          // Keep only the release identity, so expiry cannot strand a server device row.
          tx.objectStore("snapshots").put(
            { actor: snapshot.actor, code: snapshot.code, deviceId: snapshot.deviceId },
            key(actor, code),
          );
          done(undefined);
        } else done(snapshot);
      };
    },
    guard,
  );
}
export function queuedAttempts(actor: string, code: string, guard?: WriteGuard) {
  return guardedTransaction<QueuedAttempt[]>(
    ["attempts"],
    "readonly",
    (tx, done) => {
      const r = tx.objectStore("attempts").getAll();
      r.onsuccess = () =>
        done((r.result as QueuedAttempt[]).filter((a) => a.actor === actor && a.code === code));
    },
    guard,
  );
}
/** Queue and local replay marker commit together, before the UI acknowledges storage. */
const markerKey = (a: Pick<QueuedAttempt, "actor" | "code" | "sessionId" | "registrationId">) =>
  `${key(a.actor, a.code)}:${a.sessionId}:${a.registrationId}`;
function isMatchingCurrentSnapshot(
  stored: StoredSnapshot | undefined,
  attempt: QueuedAttempt,
  scopeToken: string,
): stored is OfflineSnapshot {
  if (!isStoredSnapshotRecord(stored)) {
    return false;
  }
  if (stored.actor !== attempt.actor || stored.code !== attempt.code) return false;
  if (stored.deviceId !== scopeToken) return false;
  if (typeof stored.preparedAt !== "string" || stored.preparedAt.length === 0) return false;
  if (typeof attempt.preparedAt !== "string" || attempt.preparedAt !== stored.preparedAt) {
    return false;
  }
  if (typeof stored.expiresAt !== "string") return false;
  const expiresAtMs = Date.parse(stored.expiresAt);
  return Number.isFinite(expiresAtMs) && Date.now() < expiresAtMs;
}
export function enqueueAttempt(
  attempt: QueuedAttempt,
  guard: WriteGuard,
  scopeToken?: string,
): Promise<"saved" | "queued" | "recorded"> {
  const checkScope = scopeToken !== undefined;
  let staleScope = false;
  return guardedTransaction<"saved" | "queued" | "recorded">(
    checkScope ? ["snapshots", "attempts", "markers"] : ["attempts", "markers"],
    "readwrite",
    (tx, done, metaStore) => {
      const writeAttempt = () => {
        const marker = markerKey(attempt);
        const store = tx.objectStore("markers");
        const r = store.get(marker);
        r.onsuccess = () => {
          if (r.result) {
            done(r.result.state === "recorded" ? "recorded" : "queued");
            return;
          }
          store.put({ state: "queued", attemptId: attempt.attemptId }, marker);
          tx.objectStore("attempts").add(attempt, attempt.attemptId);
          done("saved");
        };
      };

      if (!checkScope) {
        writeAttempt();
        return;
      }
      if (typeof scopeToken !== "string" || !scopeToken) {
        staleScope = true;
        tx.abort();
        return;
      }

      const verifySnapshot = () => {
        const snapReq = tx.objectStore("snapshots").get(key(attempt.actor, attempt.code));
        snapReq.onsuccess = () => {
          const stored = snapReq.result as StoredSnapshot | undefined;
          if (isMatchingCurrentSnapshot(stored, attempt, scopeToken)) {
            writeAttempt();
          } else {
            staleScope = true;
            tx.abort();
          }
        };
      };

      const scopeReq = tx.objectStore(metaStore).get(scopeKey(attempt.actor, attempt.code));
      scopeReq.onsuccess = () => {
        if (scopeReq.result !== undefined) {
          const scope = readStoredScope(scopeReq.result, attempt.actor, attempt.code);
          if (scope.activeDeviceId === scopeToken) {
            verifySnapshot();
          } else {
            staleScope = true;
            tx.abort();
          }
          return;
        }
        // Legacy pre-upgrade fallback: accept a matching active (non-tombstone) snapshot when
        // no scope record has been written yet.
        verifySnapshot();
      };
    },
    guard,
    checkScope ? { includeGenStore: true } : undefined,
  ).catch((error: unknown) => {
    if (staleScope && isDomError(error, "AbortError")) {
      throw new StaleOfflineScopeError();
    }
    throw error;
  });
}
// Serialize the version bump with the marker change in the same transaction, even
// during the first prepare when the device is reserved but no roster exists yet.
function attendanceChanged(
  meta: IDBObjectStore,
  actor: string,
  code: string,
  update?: (deviceId: string) => void,
  expectedDeviceId?: string,
) {
  const id = scopeKey(actor, code);
  const request = meta.get(id);
  request.onsuccess = () => {
    const scope = readStoredScope(request.result, actor, code);
    if (!scope.activeDeviceId || (expectedDeviceId && scope.activeDeviceId !== expectedDeviceId))
      return;
    meta.put({ ...scope, attendanceVersion: (scope.attendanceVersion ?? 0) + 1 }, id);
    update?.(scope.activeDeviceId);
  };
}

/** Mirror a confirmed online result using only an existing roster's replay marker. */
export function confirmAttendance(
  actor: string,
  code: string,
  target: { eventId: string; sessionId: string; studentId: string; deviceId?: string },
  state: "recorded" | "undone",
  guard: WriteGuard,
) {
  return guardedTransaction<void>(
    ["snapshots", "markers"],
    "readwrite",
    (tx, _done, metaStore) => {
      attendanceChanged(
        tx.objectStore(metaStore),
        actor,
        code,
        (deviceId) => {
          const request = tx.objectStore("snapshots").get(key(actor, code));
          request.onsuccess = () => {
            const snapshot = request.result as StoredSnapshot | undefined;
            if (
              !isStoredSnapshotRecord(snapshot) ||
              snapshot.actor !== actor ||
              snapshot.code !== code ||
              snapshot.deviceId !== deviceId ||
              snapshot.eventId !== target.eventId ||
              !(Date.now() < parseTimestampMs(snapshot.expiresAt)) ||
              !snapshot.sessions.some((s) => s.id === target.sessionId)
            )
              return;
            const registration = snapshot.registrations.find(
              (r) => r.student.studentId === target.studentId,
            );
            if (!registration) return;
            const markers = tx.objectStore("markers");
            const id = markerKey({
              actor,
              code,
              sessionId: target.sessionId,
              registrationId: registration.id,
            });
            const marker = markers.get(id);
            marker.onsuccess = () => {
              // Pending and review attempts own their marker until settlement.
              if (marker.result?.state === "queued") return;
              if (state === "recorded") markers.put({ state }, id);
              else markers.delete(id);
            };
          };
        },
        target.deviceId,
      );
    },
    guard,
    { includeGenStore: true },
  );
}

export function acknowledge(actor: string, code: string, acks: SyncAck[], guard?: WriteGuard) {
  return guardedTransaction<void>(
    ["attempts", "markers"],
    "readwrite",
    (tx, _done, metaStore) => {
      const store = tx.objectStore("attempts");
      let changed = false;
      for (const ack of acks) {
        const r = store.get(ack.attemptId);
        r.onsuccess = () => {
          const a = r.result as QueuedAttempt | undefined;
          if (!a || a.actor !== actor || a.code !== code) return;
          if (ack.status === "accepted" || ack.status === "already recorded") {
            if (!changed) attendanceChanged(tx.objectStore(metaStore), actor, code);
            changed = true;
            store.delete(ack.attemptId);
            tx.objectStore("markers").put({ state: "recorded" }, markerKey(a));
          } else store.put({ ...a, ack }, ack.attemptId);
        };
      }
    },
    guard,
    { includeGenStore: true },
  );
}
/** Call only after the server has durably audited the officer's decision. */
export function resolveAttempt(actor: string, code: string, attemptId: string, guard?: WriteGuard) {
  return guardedTransaction<void>(
    ["attempts", "markers"],
    "readwrite",
    (tx, _done, metaStore) => {
      const store = tx.objectStore("attempts");
      const r = store.get(attemptId);
      r.onsuccess = () => {
        const a = r.result as QueuedAttempt | undefined;
        if (!a || a.actor !== actor || a.code !== code || !a.ack) return;
        attendanceChanged(tx.objectStore(metaStore), actor, code);
        store.delete(attemptId);
        tx.objectStore("markers").delete(markerKey(a));
      };
    },
    guard,
    { includeGenStore: true },
  );
}
export function clearOffline(
  actor: string,
  code: string,
  confirmedDiscard?: PendingOfflineEvidenceError,
  guard?: WriteGuard,
) {
  return clearData(
    actor,
    code,
    takeDiscardSnapshot(confirmedDiscard, actor, code),
    undefined,
    undefined,
    guard,
  ).then((result) => result.removed);
}
/**
 * One transaction prevents a queue write racing the pending-evidence check.
 * Unresolved attempts may only be discarded when every current identity matches the approved snapshot.
 */
function clearData(
  actor?: string,
  code?: string,
  approvedDiscard: ReadonlySet<string> | null = null,
  nextGeneration?: string,
  onCommitted?: (committedState: string) => void,
  guard?: WriteGuard,
  revokedAdmissionId?: string,
) {
  let pendingSnapshot: PendingDiscardSnapshot | null = null;
  let releaseAllocationFailed = false;
  let alreadyRevoked = false;
  let committedState = nextGeneration ?? "";
  const runClear = (
    tx: IDBTransaction,
    done: (value: ClearDataResult) => void,
    genStore: string,
  ) => {
    const proceedClear = () => {
      const attempts = tx.objectStore("attempts");
      const request = attempts.getAll();
      request.onsuccess = () => {
        const selected = (request.result as QueuedAttempt[]).filter(
          (a) => actor === undefined || (a.actor === actor && a.code === code),
        );
        const unresolved = selected.filter(
          (a) => !a.ack || (a.ack.status !== "accepted" && a.ack.status !== "already recorded"),
        );
        const discardAllowed =
          approvedDiscard !== null &&
          unresolved.every((a) => approvedDiscard.has(unresolvedAttemptIdentity(a)));
        if (unresolved.length && !discardAllowed) {
          pendingSnapshot = {
            actor,
            code,
            identities: new Set(unresolved.map(unresolvedAttemptIdentity)),
          };
          tx.abort();
          return;
        }
        selected.forEach((a) => attempts.delete(a.attemptId));
        const snapshots = tx.objectStore("snapshots");
        const all = snapshots.getAll();
        all.onsuccess = () => {
          const removed = (all.result as StoredSnapshot[]).filter(
            (s) => actor === undefined || (s.actor === actor && s.code === code),
          );
          removed.forEach((s) => snapshots.delete(key(s.actor, s.code)));

          const releaseTargets: DeviceReleaseTarget[] = [];
          const seenTargets = new Set<string>();
          const addReleaseTarget = (targetCode: string, deviceId: string | undefined) => {
            if (!targetCode || !deviceId) return;
            const dedupeKey = JSON.stringify([targetCode, deviceId]);
            if (seenTargets.has(dedupeKey)) return;
            seenTargets.add(dedupeKey);
            releaseTargets.push({ code: targetCode, deviceId });
          };
          for (const s of removed) addReleaseTarget(s.code, s.deviceId);

          const finalize = () => {
            if (actor !== undefined) {
              const meta = tx.objectStore(genStore);
              const sKey = scopeKey(actor, code!);
              const scopeReq = meta.get(sKey);
              scopeReq.onsuccess = () => {
                const scope = readStoredScope(scopeReq.result, actor, code!);
                const retiredIds = new Set<string>();
                if (scope.activeDeviceId) retiredIds.add(scope.activeDeviceId);
                for (const s of removed) {
                  if (s.deviceId) retiredIds.add(s.deviceId);
                }
                const merged = mergePendingReleases(scope.pendingReleases, retiredIds);
                if (merged.status !== "ok") {
                  releaseAllocationFailed = true;
                  tx.abort();
                  return;
                }
                const nextPending = merged.pendingReleases;
                if (nextPending.length > 0) {
                  meta.put(
                    {
                      actor,
                      code: code!,
                      activeDeviceId: null,
                      pendingReleases: nextPending,
                    } satisfies StoredScopeRecord,
                    sKey,
                  );
                } else if (scopeReq.result !== undefined) {
                  meta.delete(sKey);
                }
                for (const p of nextPending) addReleaseTarget(code!, p.deviceId);
                done({ removed, releaseTargets });
              };
              return;
            }

            const writeGenerationAndFinish = () => {
              if (nextGeneration === undefined) {
                done({ removed, releaseTargets });
                return;
              }
              const genObjStore = tx.objectStore(genStore);
              const existingReq = genObjStore.get(signOutGenerationKey);
              existingReq.onsuccess = () => {
                const existingRaw =
                  typeof existingReq.result === "string" ? existingReq.result : null;
                const existingParsed = parseSignOutState(existingRaw);
                const existingStorage = readStorageGeneration();
                const storageParsed = parseSignOutState(
                  existingStorage.readable ? existingStorage.value : null,
                );
                const mergedRevoked = mergeSignOutRevocationSources(
                  existingParsed.revokedList,
                  storageParsed.revokedList,
                  getLocallyRevokedAdmissions(),
                  revokedAdmissionId,
                );
                const nextState = encodeSignOutState(nextGeneration, mergedRevoked);
                committedState = nextState;
                genObjStore.put(nextState, signOutGenerationKey);
                done({ removed, releaseTargets });
              };
            };

            if (genStore === "markers") {
              writeGenerationAndFinish();
              return;
            }

            const metaCursor = tx.objectStore(genStore).openCursor();
            metaCursor.onsuccess = () => {
              const mc = metaCursor.result;
              if (!mc) {
                writeGenerationAndFinish();
                return;
              }
              if (mc.key !== signOutGenerationKey) {
                if (isScopeKey(mc.key)) {
                  collectScopeReleaseTargets(mc.value, addReleaseTarget);
                }
                mc.delete();
              }
              mc.continue();
            };
          };

          const cursor = tx.objectStore("markers").openCursor();
          cursor.onsuccess = () => {
            const c = cursor.result;
            if (!c) {
              finalize();
              return;
            }
            if (actor === undefined) {
              if (c.key !== signOutGenerationKey) {
                if (genStore === "markers" && isScopeKey(c.key)) {
                  collectScopeReleaseTargets(c.value, addReleaseTarget);
                }
                c.delete();
              }
            } else if (
              c.key !== signOutGenerationKey &&
              !isScopeKey(c.key) &&
              String(c.key).startsWith(`${key(actor, code!)}:`)
            ) {
              c.delete();
            }
            c.continue();
          };
        };
      };
    };

    if (actor === undefined && revokedAdmissionId !== undefined) {
      const existingReq = tx.objectStore(genStore).get(signOutGenerationKey);
      existingReq.onsuccess = () => {
        const existingRaw = typeof existingReq.result === "string" ? existingReq.result : null;
        if (isExplicitlyRevokedInRawState(revokedAdmissionId, existingRaw)) {
          alreadyRevoked = true;
          done({ removed: [], releaseTargets: [] });
          return;
        }
        proceedClear();
      };
      return;
    }

    proceedClear();
  };
  const notifyCommitted = onCommitted
    ? () => {
        if (!alreadyRevoked) onCommitted(committedState);
      }
    : undefined;
  const txPromise = guard
    ? guardedTransaction<ClearDataResult>(
        ["snapshots", "attempts", "markers"],
        "readwrite",
        runClear,
        guard,
        { includeGenStore: true, onCommitted: notifyCommitted },
      )
    : transaction<ClearDataResult>(
        ["snapshots", "attempts", "markers"],
        "readwrite",
        runClear,
        undefined,
        {
          includeGenStore: true,
          onCommitted: notifyCommitted,
        },
      );
  return txPromise.catch((e: unknown) => {
    if (pendingSnapshot && isDomError(e, "AbortError")) {
      const error = new PendingOfflineEvidenceError();
      pendingDiscardSnapshots.set(error, pendingSnapshot);
      throw error;
    }
    if (releaseAllocationFailed && isDomError(e, "AbortError")) {
      throw new Error("Unable to allocate a distinct offline release ID.");
    }
    throw e;
  });
}
function invalidateWithoutIndexedDB(generation: string, revokedAdmissionId?: string) {
  const live = invalidateLiveChannels(generation);
  const storageDeniedOrAbsent =
    live.storageAbsent || isDomError(live.storageError, "SecurityError");
  if (!live.persistedInStorage && !live.broadcastSent && !storageDeniedOrAbsent) {
    throw live.storageError ?? new Error("Unable to invalidate peer scanner sessions.");
  }
  finalizeSameTabInvalidation(generation, revokedAdmissionId);
}

export async function signOutOffline(
  confirmedDiscard?: PendingOfflineEvidenceError,
  admissionId?: string | null,
) {
  const approvedDiscard = takeDiscardSnapshot(confirmedDiscard, undefined, undefined);
  const normalizedAdmissionId = isValidAdmissionId(admissionId) ? admissionId : undefined;
  if (
    normalizedAdmissionId !== undefined &&
    (isLocallyRevokedAdmission(normalizedAdmissionId) ||
      isExplicitlyRevokedInStorage(normalizedAdmissionId))
  ) {
    return;
  }
  const nextGeneration = crypto.randomUUID();
  const buildFallbackState = () => {
    const existingStorage = readStorageGeneration();
    const storageRevoked = parseSignOutState(
      existingStorage.readable ? existingStorage.value : null,
    ).revokedList;
    const mergedRevoked = mergeRevokedAdmissions(storageRevoked, [
      ...getLocallyRevokedAdmissions(),
      normalizedAdmissionId,
    ]);
    return encodeSignOutState(nextGeneration, mergedRevoked);
  };
  // No database means there is no attendance cache on this browser.
  if (typeof indexedDB === "undefined") {
    invalidateWithoutIndexedDB(buildFallbackState(), normalizedAdmissionId);
    return;
  }

  let lockEntered = false;
  let releaseTargets: DeviceReleaseTarget[];
  try {
    releaseTargets = await withSignOutLock("exclusive", async () => {
      lockEntered = true;
      if (
        normalizedAdmissionId !== undefined &&
        (isLocallyRevokedAdmission(normalizedAdmissionId) ||
          isExplicitlyRevokedInStorage(normalizedAdmissionId))
      ) {
        return [] as DeviceReleaseTarget[];
      }
      if (normalizedAdmissionId !== undefined) {
        let persisted: string | null = null;
        try {
          persisted = await readPersistedGeneration();
        } catch (error) {
          if (error instanceof OfflineStorageUnavailable) {
            invalidateWithoutIndexedDB(buildFallbackState(), normalizedAdmissionId);
            return [] as DeviceReleaseTarget[];
          }
          throw error;
        }
        if (isExplicitlyRevokedInRawState(normalizedAdmissionId, persisted)) {
          return [] as DeviceReleaseTarget[];
        }
      }
      let offlineStorageUnavailable = false;
      const cleared = await clearData(
        undefined,
        undefined,
        approvedDiscard,
        nextGeneration,
        (committedState) => {
          // Notify live peer tabs and try localStorage once the atomic clear+generation
          // commit completes while still holding the exclusive sign-out lock.
          invalidateLiveChannels(committedState);
          finalizeSameTabInvalidation(committedState, normalizedAdmissionId);
        },
        undefined,
        normalizedAdmissionId,
      ).catch((error: unknown) => {
        // Opening storage can be disabled for this browser. It must never block logout.
        // Transaction failures (including pending-evidence aborts) still reach the caller.
        if (error instanceof OfflineStorageUnavailable) {
          offlineStorageUnavailable = true;
          return { removed: [] as StoredSnapshot[], releaseTargets: [] as DeviceReleaseTarget[] };
        }
        throw error;
      });

      if (offlineStorageUnavailable) {
        invalidateWithoutIndexedDB(buildFallbackState(), normalizedAdmissionId);
        return cleared.releaseTargets;
      }

      return cleared.releaseTargets;
    });
  } catch (error) {
    if (!lockEntered && isDomError(error, "SecurityError") && (await isIndexedDbUnavailable())) {
      invalidateWithoutIndexedDB(buildFallbackState(), normalizedAdmissionId);
      return;
    }
    throw error;
  }

  await Promise.all(
    releaseTargets.map(async (target) => {
      // Failure leaves the server warning in place; it never declares false finality.
      await fetch("/api/admin/event-attendance/scanner", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(normalizedAdmissionId ? { "X-Admin-Admission": normalizedAdmissionId } : {}),
        },
        body: JSON.stringify({
          action: "clear-device",
          code: target.code,
          deviceId: target.deviceId,
        }),
      }).catch(() => {});
    }),
  );
}
