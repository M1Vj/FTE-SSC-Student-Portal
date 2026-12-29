import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidateTag: vi.fn() }));
import {
  absenteeCaption,
  attendanceSummary,
  matchesAbsence,
  parseAttendanceEvent,
  sessionCounts,
  type AttendanceEvent,
  type PublicAttendanceEvent,
} from "@/domain/event-attendance";
import { excuseHistory, shortExcuseRef, type EventExcuse } from "@/domain/event-excuses";
import { ExcuseAttachment } from "@/components/admin/event-attendance/excuse-detail";
import { FinesTab } from "@/components/admin/event-attendance/fines-tab";
import { ExcusesTab, selectReviewQueue } from "@/components/admin/event-attendance/excuses-tab";
import { PolicySettings } from "@/components/admin/event-attendance/required-attendees";
import { StudentCheckIn } from "@/components/event-attendance/student-check-in";
import {
  formatAdminSessionWindow,
  formatSessionWindow,
} from "@/components/event-attendance/format";

const read = (file: string) => readFileSync(file, "utf8");
const sessionId = randomUUID();
const event: AttendanceEvent = {
  ...parseAttendanceEvent({
    title: "Synthetic UI fixes",
    date: "2026-10-24",
    venue: "",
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
      { studentId: "S-1", name: "One", program: "BSEd" },
      { studentId: "S-2", name: "Two", program: "BSEd" },
      { studentId: "S-3", name: "Three", program: "BSEd" },
      { studentId: "S-4", name: "Four", program: "BSCS" },
    ],
    requiredAttendees: { mode: "filter", program: ["BSEd"] },
    authorityReference: "Synthetic policy",
    finePerAbsenceCentavos: 5000,
  }),
  id: randomUUID(),
  code: "u".repeat(32),
  revision: 1,
};
const approved: EventExcuse = {
  id: randomUUID(),
  eventId: event.id,
  reference: `FTEEX1:${"a".repeat(37)}Zq9xY2`,
  student: { studentId: "S-2", name: "Two" },
  sessionIds: [sessionId],
  reason: "r",
  status: "Approved",
  createdAt: "2026-10-24T02:00:00Z",
  revision: 2,
  decision: { actor: "o@x", reason: "ok", approved: true, at: "2026-10-24T03:00:00Z" },
};
const records = [
  {
    id: randomUUID(),
    eventId: event.id,
    sessionId,
    student: { studentId: "S-1", name: "One" },
    checkedAt: "2026-10-24T00:10:00Z",
    source: "self" as const,
  },
];

describe("F-16 absentee caption, Absence filter and excuse reference", () => {
  it("counts present, absent, excused and not required for the session", () => {
    const summary = attendanceSummary(event, records, [approved]);
    expect(sessionCounts(event, summary, records, sessionId)).toEqual({
      present: 1,
      absent: 1,
      excused: 1,
      notRequired: 1,
    });
    expect(
      absenteeCaption("AM In", { present: 1, absent: 1, excused: 1, notRequired: 1 }, false),
    ).toBe("AM In: 1 present · 1 absent · 1 excused · 1 not required");
    expect(
      absenteeCaption("AM In", { present: 1, absent: 2, excused: 0, notRequired: 0 }, true),
    ).toBe("AM In: 1 present · 2 not recorded (provisional) · 0 excused");
  });
  it("filters absentees by All / Unexcused only / Excused only", () => {
    expect(["Absent", "Excused", "Present"].map((s) => matchesAbsence(s, ""))).toEqual([
      true,
      true,
      false,
    ]);
    expect(["Absent", "Excused"].map((s) => matchesAbsence(s, "unexcused"))).toEqual([true, false]);
    expect(["Absent", "Excused"].map((s) => matchesAbsence(s, "excused"))).toEqual([false, true]);
  });
  it("carries only a short excuse reference on an excused cell", () => {
    const summary = attendanceSummary(event, records, [approved]);
    const cell = summary.find((r) => r.student.studentId === "S-2")!.sessions[0]!;
    expect(cell).toMatchObject({ status: "Excused", excuseRef: "…Zq9xY2" });
    expect(shortExcuseRef(approved.reference)).toBe("…Zq9xY2");
    expect(JSON.stringify(summary)).not.toContain(approved.reference);
    const admin = read("src/components/admin/event-attendance/event-attendance-admin.tsx");
    expect(admin).toContain('label: "Absence"');
    expect(admin).toContain('{ value: "unexcused", label: "Unexcused only" }');
    expect(admin).toContain("Absence: ");
    const route = read("app/api/admin/event-attendance/route.ts");
    expect(route).toContain('searchParams.get("absence")');
  });
});

describe("F-17 expired file message and purge confirmation", () => {
  it("Given a decided excuse past retention, the panel explains the file was removed", () => {
    const html = renderToStaticMarkup(
      createElement(ExcuseAttachment, {
        code: event.code,
        excuse: {
          ...approved,
          attachment: { key: "k", contentType: "image/png", size: 10 },
        },
        expiredAfterDays: 30,
      }),
    );
    expect(html).toContain("This file was removed after the 30-day retention period.");
    expect(html).not.toContain("Couldn&#x27;t load the file.");
  });
  it("confirms the purge with a count before deleting", () => {
    const upgrade = read("src/components/admin/event-attendance/attendance-upgrade.tsx");
    expect(upgrade).toContain("<ConfirmDialog");
    expect(upgrade).toMatch(/Remove \$\{expiredFiles\} expired/);
    expect(upgrade).toContain("This can't be undone.");
  });
});

describe("F-11 / F-12 fines tab", () => {
  const props = {
    event,
    fines: {
      status: "PROVISIONAL" as const,
      generatedAt: "2026-10-25T00:00:00Z",
      reasons: [],
      authorityReference: "Synthetic policy",
      rows: [],
    },
    excuses: [],
    preparedDevices: 2,
    serverNow: Date.parse("2026-10-25T00:00:00Z"),
    refreshing: false,
    onRefresh: () => {},
    onReviewExcuses: () => {},
    onEditSettings: () => {},
    onManageDevices: () => {},
  };
  it("explains why a closed session can still have provisional fines", () => {
    const html = renderToStaticMarkup(
      createElement(FinesTab, {
        ...props,
        preparedDevices: 0,
        fines: { ...props.fines, reasons: ["Students can still submit excuses."] },
      }),
    );
    expect(html).toContain("Students can still submit excuses.");
  });
  it("points the device blocker at Manage devices with tightened copy", () => {
    const html = renderToStaticMarkup(createElement(FinesTab, props));
    expect(html).toContain("Devices prepared for offline scanning that aren&#x27;t reconciled: 2");
    expect(html).toContain("Manage devices");
    expect(html).toContain("Open officer scanner");
  });
  it("Given detail exists and a refresh failed, shows an inline alert with Retry", () => {
    const html = renderToStaticMarkup(createElement(FinesTab, { ...props, refreshFailed: true }));
    expect(html).toMatch(
      /role="alert"[^>]*>.*Couldn&#x27;t refresh\. The status above may be out of date\./,
    );
    expect(html).toContain("Retry");
    expect(renderToStaticMarkup(createElement(FinesTab, props))).not.toContain(
      "Couldn&#x27;t refresh",
    );
  });
  it("Given a draft with a prepared device, hides the unavailable scanner but keeps Manage devices", () => {
    const draft = { ...event, status: "draft" as const };
    const html = renderToStaticMarkup(createElement(FinesTab, { ...props, event: draft }));
    expect(html).toContain("Devices prepared for offline scanning that aren&#x27;t reconciled: 2");
    expect(html).toContain("Manage devices");
    expect(html).not.toContain("Open officer scanner");
  });
});

describe("Excuse links for draft and published events", () => {
  const draft = { ...event, status: "draft" as const };
  const publish = "set Event status to Open and save";
  const excusesTab = (e: AttendanceEvent, excuses: EventExcuse[]) =>
    renderToStaticMarkup(
      createElement(ExcusesTab, {
        event: e,
        allowCorrections: false,
        records,
        excuses,
        deadline: "2026-10-31T15:59:00Z",
        onChange: () => {},
        onRemove: () => {},
        onCopyLink: () => {},
      }),
    );
  const rules = (e: AttendanceEvent) =>
    renderToStaticMarkup(
      createElement(PolicySettings, { event: e, onSaved: () => {}, onSave: async (n) => n }),
    );
  it("Given a draft with no excuses, the Excuses tab explains how to publish instead of copying a link", () => {
    const html = excusesTab(draft, []);
    expect(html).not.toContain("Copy excuse link");
    expect(html).toContain(publish);
  });
  it("Given an open or closed event with no excuses, the Excuses tab still offers Copy excuse link", () => {
    for (const status of ["open", "closed"] as const) {
      const html = excusesTab({ ...event, status }, []);
      expect(html).toContain("Copy excuse link");
      expect(html).not.toContain(publish);
    }
  });
  it("Given a draft that still has excuses, Review next stays available", () => {
    const waiting: EventExcuse = { ...approved, status: "Submitted", decision: undefined };
    const html = excusesTab(draft, [waiting]);
    expect(html).toContain("Review next");
    expect(html).not.toContain("Copy excuse link");
  });
  it("Review next queue respects the active Status filter and disables when no pending excuses are in scope", () => {
    const submitted: EventExcuse = {
      ...approved,
      id: randomUUID(),
      reference: `FTEEX1:${"b".repeat(37)}Sub001`,
      student: { studentId: "S-1", name: "One" },
      status: "Submitted",
      createdAt: "2026-10-24T01:00:00Z",
      decision: undefined,
    };
    const appealed: EventExcuse = {
      ...approved,
      id: randomUUID(),
      reference: `FTEEX1:${"c".repeat(37)}App002`,
      student: { studentId: "S-3", name: "Three" },
      status: "Appealed",
      createdAt: "2026-10-24T02:30:00Z",
      decision: undefined,
    };
    const base = { search: "", session: "any", file: "any" };
    expect(selectReviewQueue([approved, submitted], { ...base, statuses: ["Approved"] })).toEqual(
      [],
    );
    expect(
      selectReviewQueue([approved, submitted], {
        ...base,
        statuses: ["Submitted", "Appealed"],
      }).map((e) => e.id),
    ).toEqual([submitted.id]);
    expect(
      selectReviewQueue([approved, submitted, appealed], {
        ...base,
        statuses: ["Appealed"],
      }).map((e) => e.id),
    ).toEqual([appealed.id]);
    expect(
      selectReviewQueue([approved, submitted, appealed], {
        ...base,
        statuses: ["Submitted", "Appealed"],
        exclude: [submitted.id],
      }).map((e) => e.id),
    ).toEqual([appealed.id]);

    const onlyApprovedHtml = excusesTab(event, [approved]);
    expect(onlyApprovedHtml).toMatch(/class="[^"]*ea-review-next[^"]*"[^>]*disabled/);
    expect(onlyApprovedHtml).toContain('aria-describedby="ea-review-none"');
    expect(onlyApprovedHtml).toContain("Nothing to review");

    const source = read("src/components/admin/event-attendance/excuses-tab.tsx");
    expect(source).toContain("disabled={inScopeOpen === 0}");
    expect(source).toContain("Nothing to review in this view");
  });
  it("Given a draft, the Rules tab keeps rules editable and replaces the student link with publish steps", () => {
    const html = rules(draft);
    expect(html).not.toContain("Students submit at");
    expect(html).not.toContain("Copy excuse link");
    expect(html).toContain(publish);
    expect(html).toContain("Save rules");
    expect(rules(event)).toContain(`Students submit at <code>/attend/${event.code}/excuse</code>`);
    expect(rules(event)).toContain("Copy excuse link");
  });
});

describe("Student standalone excuse navigation and review hint", () => {
  it("renders event heading before mode links, marks Submit an excuse current, and wires the review hint", () => {
    const publicEvent: PublicAttendanceEvent = {
      title: "Synthetic Assembly",
      date: "2026-10-24",
      venue: "Main Hall",
      description: "",
      status: "open",
      fields: ["name"],
      sessions: event.sessions,
      code: event.code,
      selfCheckIn: true,
      registrationOpensAt: "2026-10-23T00:00:00Z",
      registrationClosesAt: "2026-10-24T01:00:00Z",
      requiredAttendees: { mode: "all" },
    };
    const html = renderToStaticMarkup(
      createElement(StudentCheckIn, {
        event: publicEvent,
        initialTime: Date.parse("2026-10-24T00:30:00Z"),
        requestedMode: "excuse",
        focusOnLoad: false,
      }),
    );
    const h1At = html.indexOf("<h1>Synthetic Assembly</h1>");
    const navAt = html.indexOf('<nav class="ea-mode-choices"');
    expect(h1At).toBeGreaterThan(0);
    expect(navAt).toBeGreaterThan(h1At);
    expect(html).toContain('aria-label="Breadcrumb"');
    expect(html).toContain('href="/attendance"');
    expect(html).toContain(`href="/attend/${event.code}?mode=registration"`);
    expect(html).toContain(`href="/attend/${event.code}?mode=pin"`);
    expect(html).toContain(
      `<a aria-current="page" aria-label="Submit an excuse" href="/attend/${event.code}?mode=excuse">`,
    );
    expect(html).toContain('<h2 tabindex="-1" data-ea-heading="true">Submit an excuse</h2>');
    expect(html).toContain('id="ea-excuse-review-hint"');
    expect(html).toContain(
      "An attendance officer reviews your excuse. Save your excuse code after you submit. Use it with your student ID to check the decision on the status page.",
    );
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*aria-describedby="ea-excuse-review-hint"/);
    expect(html).toContain(`href="/attend/${event.code}/excuse/status"`);
    expect(read("app/(site)/attend/[code]/excuse/page.tsx")).toContain(
      'requestedMode="excuse" focusOnLoad={false}',
    );
    expect(read("app/(site)/attend/[code]/page.tsx")).not.toContain("focusOnLoad={false}");
  });
});

describe("F-06 excuse history", () => {
  it("builds history from the submission and audit entries without evidence", () => {
    const events = excuseHistory({ ...approved, appeal: undefined }, [
      {
        actor: "o@x",
        action: "excuse-decision",
        reason: "ok",
        at: "2026-10-24T03:00:00Z",
      },
    ]);
    expect(events.map((e) => e.label)).toEqual(["Approved", "Submitted"]);
    expect(events[1]).toMatchObject({ actorDisplayName: "the student" });
  });
  it("renders the kit HistoryButton (event-excuse) in the dialog history slot and keeps the name title", () => {
    const detail = read("src/components/admin/event-attendance/excuse-detail.tsx");
    expect(detail).toContain('entityKind="event-excuse"');
    expect(detail).toMatch(/history=\{[\s\S]*<HistoryButton/);
    expect(detail).toContain(
      "title={`Excuse from ${excuse.student.name ?? excuse.student.studentId}`}",
    );
  });
});

describe("F-01 / F-13 / F-15 / F-19 / F-21 focus, naming and anchors", () => {
  it("F-01 keeps a persistent status region and focuses the queue end panel", () => {
    const tab = read("src/components/admin/event-attendance/excuses-tab.tsx");
    expect(tab).toContain("queueEndRef.current?.focus()");
    expect(tab).toMatch(/<p role="status"[^>]*className="ea-queue-announce/);
    expect(tab).toMatch(
      /className="ea-queue-end"[^>]*tabIndex=\{-1\}|tabIndex=\{-1\}[^>]*className="ea-queue-end"/,
    );
  });
  it("F-13 focuses the fines switch after Edit fine settings", () => {
    const upgrade = read("src/components/admin/event-attendance/attendance-upgrade.tsx");
    expect(upgrade).toMatch(/getElementById\("ea-fines-switch"\)[\s\S]{0,120}\.focus\(/);
  });
  it("F-15 shows the waiting count on the event card and uses one name, rules", () => {
    const admin = read("src/components/admin/event-attendance/event-attendance-admin.tsx");
    expect(admin).toContain("Excuses, rules and fines (${waitingExcuses} waiting)");
    expect(admin).not.toContain("Excuses, policy and fines");
    const rules = read("src/components/admin/event-attendance/required-attendees.tsx");
    expect(rules).toContain("Save rules");
    expect(rules).not.toMatch(/Save policy|"Attendance policy"/);
  });
  it("F-19 every error summary link targets an existing id", () => {
    const rules = read("src/components/admin/event-attendance/required-attendees.tsx");
    for (const key of ["required", "authority", "deadline", "retention", "fines"])
      expect(rules).toContain(`id="policy-${key}"`);
    expect(rules).toMatch(/fine: "fines"/);
    expect(rules).toMatch(/cap: "fines"/);
    // ErrorSummary calls focus() on the target itself, so its group must accept focus.
    expect(rules).toMatch(/id="policy-fines"\s+tabIndex=\{-1\}/);
  });
  it("F-21 dark provisional banners use warning tokens, not late/danger tokens", () => {
    const css = read("styles/admin-event-attendance.css");
    const dark = css.slice(css.indexOf('[data-theme="dark"] .ea-provisional'));
    expect(dark.slice(0, dark.indexOf("}"))).not.toContain("status-late");
  });
});

describe("F-06 excuse history endpoint (sandbox)", () => {
  it("returns submission and decision events for one excuse, with no evidence", async () => {
    const { saveAttendanceEvent } = await import("@/server/event-attendance/store");
    const { submitExcuse, decideExcuse, listEventExcuses, listExcuseHistory } =
      await import("@/server/event-attendance/excuses");
    const { attendanceNotice } = await import("./fixtures/attendance-privacy");
    const now = Date.now();
    const saved = await saveAttendanceEvent(
      {
        ...event,
        status: "open",
        privacyNotice: attendanceNotice,
        roster: [{ studentId: "H-1", name: "History Student" }],
        requiredAttendees: { mode: "all" },
        sessions: [
          {
            id: randomUUID(),
            title: "AM In",
            opensAt: new Date(now - 3600_000).toISOString(),
            closesAt: new Date(now + 3600_000).toISOString(),
          },
        ],
      },
      "officer@example.edu",
    );
    await submitExcuse(saved.code, {
      student: { studentId: "H-1", name: "History Student" },
      sessionIds: [saved.sessions[0]!.id],
      reason: "Synthetic private reason",
      noticeVersion: attendanceNotice.version,
      consent: true,
      attachmentRetentionDays: 30,
    });
    const excuse = (await listEventExcuses(saved.id))[0]!;
    await decideExcuse(
      saved.code,
      { excuseId: excuse.id, revision: 1, approved: false, reason: "Needs a date." },
      "officer@example.edu",
    );
    const history = await listExcuseHistory(saved.code, excuse.id);
    expect(history.map((e) => [e.label, e.reason])).toEqual([
      ["Rejected", "Needs a date."],
      ["Submitted", null],
    ]);
    expect(JSON.stringify(history)).not.toContain("Synthetic private reason");
  });
});

describe("F-10 / F-18 small fixes", () => {
  it("F-10 a failed conflict reload keeps the notice and says so", () => {
    const tab = read("src/components/admin/event-attendance/excuses-tab.tsx");
    expect(tab).toContain("const fresh = readOfficerExcuse(result?.excuse, current);");
    expect(tab).toMatch(/if \(!fresh\) throw new Error\([\s\S]{0,80}onChange\(fresh\)/);
    const detail = read("src/components/admin/event-attendance/excuse-detail.tsx");
    expect(detail).toMatch(
      /await onReload\(excuse\.id\);[\s\S]+?setConflict\(false\);[\s\S]{0,130}catch/,
    );
  });
  it("F-18 the no-roster hint points to Edit event", () => {
    const rules = read("src/components/admin/event-attendance/required-attendees.tsx");
    expect(rules).toContain("Import a roster in Edit event to choose who must attend.");
  });
});

describe("admin attendance mobile", () => {
  it("keeps the public session window output unchanged", () => {
    expect(formatSessionWindow("2026-10-23T00:00:00Z", "2026-10-23T02:00:00Z")).toBe(
      "Oct 23, 8:00 AM–10:00 AM",
    );
  });
  it("renders admin session windows day-first with a shared meridiem", () => {
    expect(formatAdminSessionWindow("2026-10-23T00:00:00Z", "2026-10-23T02:00:00Z")).toBe(
      "23 Oct 2026 · 8:00–10:00 AM",
    );
    expect(formatAdminSessionWindow("2026-10-23T00:00:00Z", "2026-10-23T05:00:00Z")).toBe(
      "23 Oct 2026 · 8:00 AM–1:00 PM",
    );
    expect(formatAdminSessionWindow("2026-10-23T15:30:00Z", "2026-10-24T01:00:00Z")).toBe(
      "23 Oct 2026 · 11:30 PM–24 Oct 2026 · 9:00 AM",
    );
    expect(formatAdminSessionWindow("nope", "2026-10-23T02:00:00Z")).toBe("");
  });
  it("renders admin session and check-in times through those helpers, not raw stamps", () => {
    const admin = read("src/components/admin/event-attendance/event-attendance-admin.tsx");
    expect(admin).not.toContain('toLocaleString("en-PH"');
    expect(admin).not.toContain("stamp(");
    expect(admin).toContain("formatAdminSessionWindow(session.opensAt, session.closesAt)");
    expect(admin).toContain("formatManila(r.checkedAt)");
    expect(admin).not.toContain("Manila`");
  });
  it("keeps detail actions and pagination on their mobile contracts", () => {
    const admin = read("src/components/admin/event-attendance/event-attendance-admin.tsx");
    expect(admin).toContain('aria-label="Previous page"');
    expect(admin).toContain('aria-label="Next page"');
    expect(admin).toContain("← All attendance events");
    expect(admin).not.toContain("formatSessionWindow(session.opensAt");
    const css = read("styles/admin-event-attendance.css");
    expect(css).toContain(".ea-detail-actions");
    expect(css).toContain("overflow-wrap: anywhere");
    expect(css).toContain("margin: 0 auto");
  });
});

describe("R27 officer02 draft attendance & mobile payment label fixes", () => {
  it("omits dangling venue separator and resets detail view on back-link click", () => {
    const admin = read("src/components/admin/event-attendance/event-attendance-admin.tsx");
    expect(admin).toContain(
      '[formatAdminDate(event.date), event.venue.trim()]\n              .filter(Boolean)\n              .join(" · ")',
    );
    expect(admin).not.toContain("`${formatAdminDate(event.date)} · ${event.venue}`");
    expect(admin).toContain("setDetail(null);");
  });

  it("avoids duplicate Who must attend headings and 'All 0 roster students.' on empty roster", () => {
    const emptyEvent: AttendanceEvent = {
      ...event,
      status: "draft",
      venue: "",
      roster: [],
      requiredAttendees: { mode: "all" },
    };
    const emptyHtml = renderToStaticMarkup(
      createElement(PolicySettings, {
        event: emptyEvent,
        onSaved: () => undefined,
        onSave: async (next) => next,
      }),
    );
    expect(emptyHtml).toContain("Who must attend");
    expect(emptyHtml).not.toContain("Who must attend?");
    expect(emptyHtml).toContain("Roster coverage");
    expect(emptyHtml).not.toContain("All 0 roster students.");
    expect(emptyHtml).toContain("No roster imported yet.");

    const singleEvent: AttendanceEvent = {
      ...emptyEvent,
      roster: [{ studentId: "S-1", name: "One", program: "BSEd" }],
    };
    const singleHtml = renderToStaticMarkup(
      createElement(PolicySettings, {
        event: singleEvent,
        onSaved: () => undefined,
        onSave: async (next) => next,
      }),
    );
    expect(singleHtml).toContain("All 1 roster student.");

    const multiHtml = renderToStaticMarkup(
      createElement(PolicySettings, {
        event,
        onSaved: () => undefined,
        onSave: async (next) => next,
      }),
    );
    expect(multiHtml).toContain("All 4 roster students.");
  });

  it("keeps mobile payment identity table labels visible and tappable at narrow widths", () => {
    const css = read("styles/admin-payments.css");
    expect(css).toContain(".admin-shell .pay-identity-table tbody td::before");
    expect(css).toContain(
      ".admin-shell .pay-identity-table .pay-table-check .admin-kit-field__label-row",
    );
    expect(css).toContain("min-height: 44px;");
  });
});
