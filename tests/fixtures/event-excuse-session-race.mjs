// Native ESM keeps the dynamic-import scheduling that Vite transforms in unit tests.
import { register } from "node:module";
import { randomUUID } from "node:crypto";

process.env.NODE_ENV = "test";
globalThis.fetch = async () => {
  throw new Error("Network forbidden in race regression");
};
// Node 22.14 supports loader-thread hooks through register(), not registerHooks().
register(new URL("./event-excuse-session-race-loader.mjs", import.meta.url));
const store = await import("../../src/server/event-attendance/store.ts");
const excuses = await import("../../src/server/event-attendance/excuses.ts");
const { attendanceNotice } = await import("./attendance-privacy.ts");
const later = async (yields, operation) => {
  // Yield through native imports so the loader thread can also make progress.
  for (let i = 0; i < yields; i++) await import("node:crypto");
  return operation();
};
let schedules = 0;
const winners = new Set();
for (let submitDelay = 0; submitDelay < 16; submitDelay++) {
  for (let editDelay = 0; editDelay < 16; editDelay++) {
    const event = await store.saveAttendanceEvent(
      {
        title: "Synthetic race",
        date: "2026-10-24",
        venue: "",
        description: "",
        status: "closed",
        fields: ["name"],
        privacyNotice: attendanceNotice,
        roster: [{ studentId: "S-01", name: "Synthetic Student" }],
        sessions: [
          {
            id: randomUUID(),
            title: "AM In",
            opensAt: new Date(Date.now() - 7200000).toISOString(),
            closesAt: new Date(Date.now() - 3600000).toISOString(),
          },
        ],
      },
      "synthetic-officer",
    );
    const results = await Promise.allSettled([
      later(submitDelay, () =>
        excuses.submitExcuse(event.code, {
          student: event.roster[0],
          sessionIds: [event.sessions[0].id],
          reason: "Synthetic reason",
          noticeVersion: attendanceNotice.version,
          consent: true,
          attachmentRetentionDays: 30,
        }),
      ),
      later(editDelay, () =>
        store.saveAttendanceEvent(
          {
            ...event,
            sessions: [{ ...event.sessions[0], id: randomUUID() }],
          },
          "synthetic-officer",
          event,
        ),
      ),
    ]);
    const current = await store.getAttendanceEvent(event.code);
    const saved = await excuses.listEventExcuses(event.id);
    if (
      results.filter((r) => r.status === "fulfilled").length !== 1 ||
      saved.some((e) => e.sessionIds.some((id) => !current.sessions.some((s) => s.id === id)))
    ) {
      throw new Error(
        JSON.stringify({
          submitDelay,
          editDelay,
          outcomes: results.map((r) => r.status),
          orphanExcuses: saved.length,
        }),
      );
    }
    const winner = results[0].status === "fulfilled" ? "submit" : "edit";
    if (
      winner === "submit" &&
      !String(results[1].reason).includes("Sessions with excuses cannot be removed")
    )
      throw results[1].reason;
    if (winner === "edit" && !String(results[0].reason).includes("Choose valid event sessions"))
      throw results[0].reason;
    winners.add(winner);
    schedules++;
  }
}
console.log(JSON.stringify({ schedules, winners: [...winners].sort() }));
