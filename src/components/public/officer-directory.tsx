"use client";

import { getImageProps } from "next/image";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type {
  AcademicTerm,
  OfficerAppointment,
  PublicPerson,
  TermAttendance,
  TermMeeting,
  TermPublication,
} from "@/domain/public-board";
import type { OfficerDeckPerson } from "@/components/public/officers/officers.engine";
import { usePublicCopy } from "@/components/public/public-copy";
import { ActionArrow } from "./action-arrow";
import { storyTermLabel } from "@/domain/project-story-label";
import { formatPublicDate } from "@/lib/public-format";
import { isRemoteOfficerPortrait } from "@/lib/public-image";
import { attendanceBreakdown, type AttendanceBreakdown } from "./officers/attendance-breakdown";

type OfficerDirectoryProps = Readonly<{
  publication: Pick<
    TermPublication,
    | "id"
    | "termId"
    | "people"
    | "appointments"
    | "meetings"
    | "attendance"
    | "officerAttendance"
    | "officerAttendanceDetailsAvailable"
  >;
  term: AcademicTerm;
}>;

type OfficerEntry = Readonly<{
  person: PublicPerson;
  appointment: OfficerAppointment;
  sourceIndex: number;
}>;

type MeetingAttendance = Readonly<{
  meeting: TermMeeting;
  status: TermAttendance["status"] | undefined;
}>;

type AttendanceSummary = Readonly<{
  breakdown: AttendanceBreakdown;
  meetings: readonly MeetingAttendance[];
}>;

const ROLE_ORDER: Readonly<Record<string, number>> = {
  president: 0,
  chairperson: 0,
  chair: 0,
  "internal vice president": 1,
  "external vice president": 1.1,
  "executive vice president": 1.2,
  "vice president for internal affairs": 1.3,
  "vice president for external affairs": 1.4,
  "vice president internal": 1.5,
  "vice president external": 1.6,
  "vice president": 1.7,
  "vp internal": 1.8,
  "vp external": 1.9,
  secretary: 2,
  "assistant secretary": 2.5,
  treasurer: 3,
  "assistant treasurer": 3.5,
  auditor: 4,
  "public relations officer": 5,
  "p.r.o.": 5,
  pro: 5,
  "business manager": 6,
  "peace officer": 7,
  "sergeant at arms": 7.5,
  "sergeant-at-arms": 7.5,
  representative: 8,
};

type AppointmentOrderHints = Readonly<{
  order?: unknown;
  rank?: unknown;
  rankOrder?: unknown;
}>;

function optionalAppointmentOrder(appointment: OfficerAppointment): number | undefined {
  const candidate: OfficerAppointment & AppointmentOrderHints = appointment;
  for (const value of [candidate.order, candidate.rank, candidate.rankOrder]) {
    if (typeof value === "number" && Number.isFinite(value)) return value;
  }
  return undefined;
}

function roleRank(position: string): number | undefined {
  const normalized = position.trim().toLocaleLowerCase();
  if (ROLE_ORDER[normalized] !== undefined) return ROLE_ORDER[normalized];
  for (const [key, rank] of Object.entries(ROLE_ORDER)) {
    if (normalized.includes(key)) return rank;
  }
  return undefined;
}

function compareOfficerEntries(left: OfficerEntry, right: OfficerEntry): number {
  const leftRank = left.appointment.sortOrder;
  const rightRank = right.appointment.sortOrder;
  if (leftRank !== undefined && rightRank !== undefined)
    return leftRank - rightRank || left.sourceIndex - right.sourceIndex;
  const leftDataOrder = optionalAppointmentOrder(left.appointment);
  const rightDataOrder = optionalAppointmentOrder(right.appointment);
  if (leftDataOrder !== undefined || rightDataOrder !== undefined) {
    if (leftDataOrder === undefined) return 1;
    if (rightDataOrder === undefined) return -1;
    if (leftDataOrder !== rightDataOrder) return leftDataOrder - rightDataOrder;
  }
  const leftRoleRank = roleRank(left.appointment.position);
  const rightRoleRank = roleRank(right.appointment.position);
  if (leftRoleRank !== undefined || rightRoleRank !== undefined) {
    if (leftRoleRank === undefined) return 1;
    if (rightRoleRank === undefined) return -1;
    if (leftRoleRank !== rightRoleRank) return leftRoleRank - rightRoleRank;
  }
  return left.sourceIndex - right.sourceIndex;
}

function attendanceFor(
  publication: OfficerDirectoryProps["publication"],
  personId: string,
): AttendanceSummary {
  const aggregate = publication.officerAttendance?.find((row) => row.personId === personId);
  const records = new Map(
    publication.attendance
      .filter((record) => record.termId === publication.termId && record.personId === personId)
      .map((record) => [record.meetingId, record.status]),
  );
  const meetings = publication.meetings
    .filter(
      (meeting) =>
        meeting.termId === publication.termId &&
        ((!publication.officerAttendanceDetailsAvailable && !aggregate) || records.has(meeting.id)),
    )
    .map((meeting) => ({ meeting, status: records.get(meeting.id) }));
  return {
    breakdown: attendanceBreakdown(
      meetings.map(({ status }) => status),
      publication.officerAttendanceDetailsAvailable ? undefined : aggregate,
    ),
    meetings,
  };
}

function OfficerCard({
  entry,
  summary,
  index,
}: {
  entry: OfficerEntry;
  summary: AttendanceSummary;
  index: number;
}) {
  const [failedPortrait, setFailedPortrait] = useState<string>();
  const initials = entry.person.name
    .trim()
    .split(/\s+/u)
    .map((part) => part[0] ?? "")
    .filter(Boolean);
  const portrait = entry.person.portraitPath;
  const deferPortrait = index > 1;
  const portraitAttrs = useMemo(() => {
    if (!portrait) return undefined;
    if (!isRemoteOfficerPortrait(portrait)) {
      return { src: portrait, srcSet: undefined, sizes: undefined };
    }
    try {
      const { props } = getImageProps({
        src: portrait,
        alt: `Portrait of ${entry.person.name}`,
        width: 750,
        height: 1000,
        sizes: "(max-width: 700px) 340px, 424px",
        quality: 75,
      });
      return { src: props.src, srcSet: props.srcSet, sizes: props.sizes };
    } catch {
      return { src: portrait, srcSet: undefined, sizes: undefined };
    }
  }, [portrait, entry.person.name]);
  return (
    <article
      className={index === 0 ? "officer-card is-active" : "officer-card"}
      data-officer-card
      data-officer-id={entry.person.id}
      data-index={index}
      aria-current={index === 0 ? "true" : "false"}
      aria-label={`${entry.person.name}, ${entry.appointment.position}`}
      aria-roledescription="officer"
      tabIndex={index === 0 ? 0 : -1}
    >
      <div className="portrait-wrap">
        {portrait && portraitAttrs && failedPortrait !== portrait ? (
          // The morph measures and clones this exact rendered image node.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={deferPortrait ? undefined : portraitAttrs.src}
            srcSet={deferPortrait ? undefined : portraitAttrs.srcSet}
            sizes={portraitAttrs.sizes}
            data-deferred-src={deferPortrait ? portraitAttrs.src : undefined}
            data-deferred-srcset={deferPortrait ? portraitAttrs.srcSet : undefined}
            alt={`Portrait of ${entry.person.name}`}
            draggable={false}
            loading="lazy"
            decoding="async"
            onError={(event) => {
              if (
                !event.currentTarget.getAttribute("src") &&
                !event.currentTarget.getAttribute("srcset")
              )
                return;
              event.currentTarget
                .closest<HTMLElement>("[data-officer-card]")
                ?.setAttribute("data-portrait-failed", "true");
              setFailedPortrait(portrait);
            }}
          />
        ) : (
          <span className="officer-initials" aria-hidden="true">
            {initials.length > 1
              ? `${initials[0] ?? "?"}${initials[initials.length - 1] ?? ""}`
              : (initials[0] ?? "?")}
          </span>
        )}
        <span className="card-glow" aria-hidden="true" />
      </div>
      <div className="card-copy">
        <div className="identity">
          <p className="role">{entry.appointment.position}</p>
          <h3>
            <button
              className="officer-name-link"
              type="button"
              data-person={index}
              aria-haspopup="dialog"
              aria-controls="profileDialog"
              disabled={index !== 0}
            >
              <span>{entry.person.name}</span>
              <ActionArrow className="officer-name-arrow" />
            </button>
          </h3>
        </div>
        {summary.breakdown.total > 0 ? (
          <div className="attendance-row" aria-hidden={index !== 0}>
            <span className="attendance-label">Attendance</span>
            <AttendanceBreakdownView breakdown={summary.breakdown} />
          </div>
        ) : null}
      </div>
    </article>
  );
}

function AttendanceBreakdownView({ breakdown }: { breakdown: AttendanceBreakdown }) {
  if (!breakdown.total) return <span>—</span>;
  return (
    <span className="attendance-breakdown" role="group" aria-label="Attendance status totals">
      <span className="attendance-stacked-bar" aria-hidden="true">
        {breakdown.categories
          .filter((category) => category.count > 0)
          .map((category) => (
            <span
              key={category.key}
              data-attendance-category={category.key}
              style={{ width: `${category.percentage}%` }}
            />
          ))}
      </span>
      <span className="attendance-legend">
        {breakdown.categories
          .filter((category) => category.count > 0)
          .map((category) => (
            <span key={category.key} data-attendance-category={category.key}>
              <i aria-hidden="true" />
              {category.label} {category.count} · {category.percentage}%
            </span>
          ))}
      </span>
    </span>
  );
}

function OfficerProfileDialog({ term }: { term: AcademicTerm }) {
  return (
    <dialog className="officer-profile-dialog" id="profileDialog" aria-labelledby="dialogName">
      <div className="dialog-grid">
        <div className="dialog-photo">
          {/* The portrait morph reads this stable image destination. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            id="dialogImage"
            alt=""
            decoding="async"
            onError={(event) => {
              event.currentTarget.hidden = true;
              const fallback =
                event.currentTarget.parentElement?.querySelector<HTMLElement>(
                  "#dialogImageFallback",
                );
              if (fallback) fallback.hidden = false;
            }}
          />
          <span
            className="dialog-photo-fallback"
            id="dialogImageFallback"
            aria-hidden="true"
            hidden
          >
            ?
          </span>
        </div>
        <button
          className="dialog-close public-dialog-close"
          id="dialogClose"
          type="button"
          aria-label="Close"
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true">
            <path
              d="m6 6 12 12M18 6 6 18"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </svg>
        </button>
        <div className="dialog-panel">
          <p className="dialog-kicker">Officer profile</p>
          <h2 id="dialogName">Officer</h2>
          <p className="dialog-role" id="dialogRole" />
          <dl className="profile-details" aria-label="Officer contact and committee details">
            <div className="detail-row">
              <dt className="detail-label">Committee</dt>
              <dd className="detail-value" id="dialogCommittee" />
            </div>
            <div className="detail-row">
              <dt className="detail-label">Email</dt>
              <dd className="detail-value">
                <a id="dialogEmail" className="dialog-email" />
              </dd>
            </div>
            <div className="detail-row">
              <dt className="detail-label">Office hours</dt>
              <dd className="detail-value" id="dialogHours" />
            </div>
          </dl>
          <p className="dialog-foot dialog-term">
            <strong id="dialogTerm">{storyTermLabel(term)}</strong>
          </p>
          <section
            className="attendance-disclosure"
            id="attendanceDisclosure"
            aria-label="Attendance record"
          >
            <button
              className="dialog-metric metric-toggle"
              id="dialogMetricToggle"
              type="button"
              aria-expanded="false"
              aria-controls="attendancePanel"
            >
              <span className="metric-head">
                <small>Attendance</small>
                <span className="metric-cta">
                  <span id="metricCtaText">Open meeting log</span>
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="m9 6 6 6-6 6" />
                  </svg>
                </span>
              </span>
              <span className="metric-main">
                <span className="meeting-count-pill" id="dialogAttendanceCount">
                  0 held meetings
                </span>
              </span>
              <span id="dialogBreakdown" role="group" aria-label="Attendance status totals" />
            </button>
            <div className="attendance-panel" id="attendancePanel" hidden>
              <div className="attendance-panel-inner">
                <div className="attendance-list-block">
                  <div className="attendance-list-head">
                    <div>
                      <h3>Meeting attendance</h3>
                    </div>
                  </div>
                  <ul
                    className="attendance-list"
                    id="attendanceList"
                    aria-label="Term meeting attendance"
                  />
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </dialog>
  );
}

export function OfficerDirectory({ publication, term }: OfficerDirectoryProps) {
  const settings = usePublicCopy();
  const [failedEntries, setFailedEntries] = useState<readonly OfficerEntry[] | null>(null);
  const restoreFocus = useRef(false);
  const rootRef = useRef<HTMLElement>(null);
  const entries = useMemo<readonly OfficerEntry[]>(() => {
    const people = new Map(publication.people.map((person) => [person.id, person]));
    return publication.appointments
      .filter((appointment) => appointment.termId === publication.termId)
      .map((appointment, sourceIndex) => {
        const person = people.get(appointment.personId);
        return person ? { person, appointment, sourceIndex } : undefined;
      })
      .filter((entry): entry is OfficerEntry => entry !== undefined)
      .sort(compareOfficerEntries);
  }, [publication]);
  const summaries = useMemo(
    () => entries.map((entry) => attendanceFor(publication, entry.person.id)),
    [entries, publication],
  );
  const people = useMemo<readonly OfficerDeckPerson[]>(
    () =>
      entries.map((entry, index) => {
        const summary = summaries[index];
        return {
          name: entry.person.name,
          role: entry.appointment.position,
          committee: entry.appointment.committee?.trim() || undefined,
          email: entry.person.email?.trim() || undefined,
          officeHours: entry.person.officeHours?.trim() || undefined,
          portraitPath: entry.person.portraitPath,
          percentage: summary?.breakdown.categories[0].percentage ?? 0,
          attendanceBreakdown: summary?.breakdown,
          attended: summary?.breakdown.categories[0].count ?? 0,
          aggregateAttendance: publication.officerAttendance?.find(
            (row) => row.personId === entry.person.id,
          ),
          meetings:
            summary?.meetings.map(({ meeting, status }) => ({
              id: meeting.id,
              date: formatPublicDate(meeting.date),
              type: meeting.type,
              title: meeting.title,
              status,
            })) ?? [],
        };
      }),
    [entries, summaries, publication.officerAttendance],
  );
  const termLabel = storyTermLabel(term);
  const unavailable = failedEntries === entries;
  const ContactContainer = unavailable ? "div" : "noscript";

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || entries.length === 0) return;
    const retrying = restoreFocus.current && !unavailable;
    if (restoreFocus.current) {
      restoreFocus.current = false;
      root
        .querySelector<HTMLElement>(unavailable ? "[data-officer-retry]" : "#officersRail")
        ?.focus();
    }
    if (unavailable) return;
    root.dataset.termLabel = termLabel;
    let disposed = false;
    let loaded = false;
    let pendingActivation: HTMLElement | null = null;
    let cleanup: (() => void) | undefined;
    let observer: IntersectionObserver | null = null;

    const recordPendingClick = (event: MouseEvent) => {
      const target =
        event.target instanceof Element
          ? event.target.closest<HTMLElement>(".officer-name-link, .officer-card, .officers-arrow")
          : null;
      if (!target) return;
      pendingActivation = target;
      loadEngine();
    };

    const recordPendingEnter = (event: KeyboardEvent) => {
      if (
        event.key !== "Enter" ||
        event.defaultPrevented ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        !(event.target instanceof HTMLElement) ||
        !event.target.matches("#officersRail, .officer-card")
      )
        return;
      event.preventDefault();
      pendingActivation = root.querySelector(".officer-card.is-active .officer-name-link");
      loadEngine();
    };

    const clearPendingActivation = () => {
      pendingActivation = null;
    };

    const detachPending = () => {
      root.removeEventListener("click", recordPendingClick, true);
      root.removeEventListener("keydown", recordPendingEnter, true);
      root.removeEventListener("focusout", clearPendingActivation);
    };

    const detachTriggers = () => {
      observer?.disconnect();
      observer = null;
      root.removeEventListener("pointerdown", loadEngine, true);
      root.removeEventListener("focusin", loadEngine, true);
      window.removeEventListener("hashchange", onHashChange);
    };

    const loadEngine = () => {
      if (loaded || disposed) return;
      loaded = true;
      detachTriggers();
      void import("./officers/officers.engine")
        .then(({ initOfficersSection }) => {
          if (disposed) return;
          cleanup = initOfficersSection(root, people);
          detachPending();
          const replay = pendingActivation;
          pendingActivation = null;
          if (replay?.isConnected) replay.click();
        })
        .catch(() => {
          if (disposed) return;
          restoreFocus.current = root.contains(document.activeElement);
          setFailedEntries(entries);
        });
    };

    const onHashChange = () => {
      if (window.location.hash === "#officers") loadEngine();
    };

    root.addEventListener("click", recordPendingClick, true);
    root.addEventListener("keydown", recordPendingEnter, true);
    root.addEventListener("focusout", clearPendingActivation);
    if (
      retrying ||
      window.location.hash === "#officers" ||
      typeof IntersectionObserver === "undefined"
    ) {
      loadEngine();
    } else {
      root.addEventListener("pointerdown", loadEngine, true);
      root.addEventListener("focusin", loadEngine, true);
      window.addEventListener("hashchange", onHashChange);
      observer = new IntersectionObserver(
        (observedEntries) => {
          if (observedEntries.some((entry) => entry.isIntersecting)) loadEngine();
        },
        { rootMargin: "600px 0px" },
      );
      observer.observe(root);
    }

    return () => {
      disposed = true;
      pendingActivation = null;
      detachPending();
      detachTriggers();
      cleanup?.();
    };
  }, [entries, people, termLabel, unavailable]);

  return (
    <section
      ref={rootRef}
      id="officers"
      className="public-section public-officers-section officers-section"
      data-term={term.slug}
      aria-labelledby="officers-title"
    >
      <header className="section-head section-head--solo">
        <h2 id="officers-title">{settings.officersTitle}</h2>
        <p>{settings.officersSubtitle}</p>
      </header>
      {entries.length ? (
        <>
          {unavailable ? (
            <div>
              <p role="status">
                Interactive profiles could not load. Officer details are listed below.
              </p>
              <button
                type="button"
                data-officer-retry=""
                onClick={() => {
                  restoreFocus.current = true;
                  setFailedEntries(null);
                }}
              >
                Retry interactive profiles
              </button>
            </div>
          ) : (
            <div className="carousel-wrap">
              <div
                className="officers-rail"
                id="officersRail"
                data-officer-directory
                role="region"
                aria-roledescription="carousel"
                aria-label="Officer directory cards"
                aria-describedby="officer-keyboard-help"
                aria-keyshortcuts={
                  entries.length > 1 ? "ArrowLeft ArrowRight Home End Enter" : "Enter"
                }
                tabIndex={0}
                data-side-scrollable="true"
              >
                {entries.map((entry, index) => (
                  <OfficerCard
                    key={`${term.slug}-${index}-${entry.sourceIndex}`}
                    entry={entry}
                    summary={summaries[index] ?? attendanceFor(publication, entry.person.id)}
                    index={index}
                  />
                ))}
              </div>
              {entries.length > 1 ? (
                <div className="officers-controls">
                  <button
                    type="button"
                    className="officers-arrow"
                    data-officers-previous
                    aria-label="Previous officer"
                    disabled
                  >
                    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                      <path
                        d="m12.5 5-5 5 5 5"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </button>
                  <button
                    type="button"
                    className="officers-arrow"
                    data-officers-next
                    aria-label="Next officer"
                  >
                    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                      <path
                        d="m7.5 5 5 5-5 5"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </button>
                </div>
              ) : null}
              <p className="sr-only" id="officer-keyboard-help">
                {entries.length > 1 ? "Use the left and right arrow keys to browse officers. " : ""}
                Press Enter to open the selected profile.
              </p>
              <p className="sr-only" aria-live="polite" data-officers-status />
            </div>
          )}
          <ContactContainer>
            <section aria-label="Officer contact details" style={{ overflowWrap: "anywhere" }}>
              <ul>
                {entries.map((entry, index) => {
                  const breakdown = summaries[index]!.breakdown;
                  const hasAttendance = breakdown.total > 0;
                  const committee = entry.appointment.committee?.trim() || "";
                  const email = entry.person.email?.trim() || "";
                  const officeHours = entry.person.officeHours?.trim() || "";
                  const hasDetails = Boolean(hasAttendance || committee || email || officeHours);
                  return (
                    <li key={`${entry.person.id}-${entry.sourceIndex}`}>
                      {hasDetails ? (
                        <details>
                          <summary>
                            Contact {entry.person.name} · {entry.appointment.position}
                          </summary>
                          <dl>
                            {hasAttendance ? (
                              <>
                                <dt>Attendance</dt>
                                <dd>
                                  <AttendanceBreakdownView breakdown={breakdown} />
                                </dd>
                              </>
                            ) : null}
                            {committee ? (
                              <>
                                <dt>Committee</dt>
                                <dd>{entry.appointment.committee}</dd>
                              </>
                            ) : null}
                            {email ? (
                              <>
                                <dt>Email</dt>
                                <dd>
                                  <a href={`mailto:${email}`}>{email}</a>
                                </dd>
                              </>
                            ) : null}
                            {officeHours ? (
                              <>
                                <dt>Office hours</dt>
                                <dd>{entry.person.officeHours}</dd>
                              </>
                            ) : null}
                          </dl>
                        </details>
                      ) : (
                        <>
                          {entry.person.name} · {entry.appointment.position}
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          </ContactContainer>
        </>
      ) : (
        <p className="officer-empty">No officers published for this semester.</p>
      )}
      <OfficerProfileDialog term={term} />
    </section>
  );
}
