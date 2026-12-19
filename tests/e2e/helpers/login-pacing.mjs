import { readFile, writeFile } from "node:fs/promises";
import { setTimeout } from "node:timers/promises";

const pending = new Map();

// All browser projects share the real sandbox's five-attempt/60s limit.
// Persist the last reservation so replacing a failed worker cannot reset it.
export function loginPacingIntervalFromHealth(health) {
  const limit = health?.e2eLoginLimit;
  return Number.isInteger(limit) && limit >= 6 && limit <= 1000 ? 1_000 : 13_000;
}

export function reserveLoginAttempt(
  path,
  { now = Date.now, sleep = setTimeout, intervalMs = 13_000 } = {},
) {
  if (!path) return Promise.reject(new Error("Browser login pacing state is missing."));
  const interval = Number.isInteger(intervalMs) && intervalMs >= 1 ? intervalMs : 13_000;
  const previous = pending.get(path) ?? Promise.resolve();
  const next = previous
    .catch(() => {})
    .then(async () => {
      const state = JSON.parse(await readFile(path, "utf8"));
      if (!Number.isFinite(state.lastAttempt) || state.lastAttempt < 0)
        throw new Error("Invalid browser login pacing state");
      const wait = Math.max(0, state.lastAttempt + interval - now());
      if (wait) await sleep(wait);
      await writeFile(path, JSON.stringify({ lastAttempt: now() }));
    });
  pending.set(path, next);
  void next.then(
    () => {
      if (pending.get(path) === next) pending.delete(path);
    },
    () => {
      if (pending.get(path) === next) pending.delete(path);
    },
  );
  return next;
}
