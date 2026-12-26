import Link from "next/link";
import type { AcademicTerm, TermPublication } from "@/domain/public-board";
import { publicCanonical } from "@/domain/public-metadata";
import type { StudentServicesState } from "@/domain/student-services";
import { BrandMark } from "./brand-mark";
import { EventHero } from "./event-hero";

export function splitHeroHeadline(headline: string): [string, string] {
  const text = headline.trim().replace(/\s+/g, " ");
  const match = text.match(/^(.+?[.!?])\s+(.+)$/);
  if (match) return [match[1], match[2]];
  const words = text.split(" ");
  if (words.length < 2) return [text, ""];
  const middle = Math.ceil(words.length / 2);
  return [words.slice(0, middle).join(" "), words.slice(middle).join(" ")];
}

function HeadlineLine({ text, blue, index }: { text: string; blue?: boolean; index: number }) {
  const [first, ...rest] = text.split(" ");
  return (
    <span
      className={blue ? "line blue" : "line"}
      style={{ "--line-index": index } as React.CSSProperties}
    >
      <span className="word">{first}</span>
      {rest.length ? (
        <>
          {" "}
          <span className="continuation">{rest.join(" ")}</span>
        </>
      ) : null}
    </span>
  );
}

export type HeroStats = Readonly<{
  spendCents: number | null;
  projects: number;
  documents: number;
}>;

export function heroStatsFor(publication: TermPublication): HeroStats {
  const amounts = publication.expenses.map((expense) => expense.amountCents);
  const comparable = amounts.length > 0 && amounts.every((amount) => amount >= 0);
  return {
    spendCents: comparable ? amounts.reduce((total, amount) => total + amount, 0) : null,
    projects: publication.projects.length,
    documents:
      publication.records.length + publication.reports.length + publication.financeDocuments.length,
  };
}

export function AbstractHero({
  historical,
  publication,
  term,
  headline,
  lede,
  showEvents = true,
  services,
}: Readonly<{
  historical: boolean;
  publication: Pick<TermPublication, "events">;
  term: AcademicTerm;
  headline?: string;
  lede?: string;
  showEvents?: boolean;
  services?: StudentServicesState | null;
}>) {
  const custom = headline?.trim() ? splitHeroHeadline(headline) : null;
  const lines: [string, string] = custom ?? ["Open governance.", "Informed students."];
  const accessibleHeadline = lines.join(" ");
  const events = publication.events ?? [];
  const eventsVisible = showEvents && events.length > 0;
  const linkToEvents = showEvents && !eventsVisible;

  const copy = (
    <div className="declaration council-opening-copy home-hero-copy" data-hero-copy>
      <h1 id="hero-title" aria-label={accessibleHeadline}>
        <HeadlineLine text={lines[0]} index={0} />
        {lines[1] ? <HeadlineLine text={lines[1]} blue index={1} /> : null}
      </h1>
      <p className="home-hero-lede">
        {lede?.trim() || "Follow your council’s projects, spending, documents, and events."}
      </p>
      {services?.showPayments || services?.showAttendance || linkToEvents ? (
        <nav className="home-hero-actions" aria-label="Quick links">
          {services?.showPayments && (
            <Link className="home-hero-cta" href="/pay" prefetch={false}>
              {services.paymentOpen ? "Pay fees" : "Fee collections"}
            </Link>
          )}
          {services?.showPayments && (
            <Link className="home-hero-cta" href="/pay/status" prefetch={false}>
              Payment status
            </Link>
          )}
          {services?.showAttendance && (
            <Link
              className="home-hero-cta"
              href={publicCanonical("/attendance", term)}
              prefetch={false}
            >
              Attendance
            </Link>
          )}
          {linkToEvents && (
            <Link
              className="home-hero-cta"
              href={`/events?term=${encodeURIComponent(term.slug)}`}
              prefetch={false}
            >
              All events
            </Link>
          )}
        </nav>
      ) : null}
    </div>
  );

  return (
    <section
      className="council-opening hero home-hero"
      id="hero"
      data-term={term.slug}
      aria-labelledby="hero-title"
      data-hero-section
      data-events={eventsVisible ? "on" : "off"}
      data-publication-state="published"
      data-term-context={historical ? "past" : "current"}
    >
      {eventsVisible ? (
        <EventHero key={term.slug} events={events} termSlug={term.slug}>
          {copy}
        </EventHero>
      ) : (
        <div className="event-hero home-hero-solo">
          <div className="hero-inner">
            <div className="declaration event-hero-content">{copy}</div>
            <div className="home-hero-emblem" aria-hidden="true">
              <BrandMark className="home-hero-emblem-art" tone="light" animated />
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
