// Root decision (D5): /feedback stays its own page. Redesign, 22 December 2026:
// it carries the form itself, so the floating button and its dialog are not
// rendered here. The term query is resolved on the server so both portal links
// keep a valid selected semester even before hydration or without JavaScript.
import Link from "next/link";
import { publicBoardRepository } from "@/domain/supabase-board-repository";
import { getPublicDataMode } from "@/lib/supabase/env";
import { FeedbackPageForm } from "./feedback-client";

type FeedbackPageProps = {
  searchParams?: Promise<Readonly<Record<string, string | readonly string[] | undefined>>>;
};

async function resolveFeedbackTermQuery(
  rawTerm: string | readonly string[] | undefined,
): Promise<string> {
  if (typeof rawTerm !== "string") return "";
  const candidate = rawTerm.trim();
  if (
    !candidate ||
    candidate !== rawTerm ||
    [".", "..", "__multiple", "__unknown"].includes(candidate)
  ) {
    return "";
  }
  if (getPublicDataMode() !== "unavailable") {
    try {
      const terms = await publicBoardRepository.getPublishedTerms();
      if (!terms.some((published) => published.slug === candidate)) return "";
    } catch {
      return "";
    }
  }
  return `?term=${encodeURIComponent(candidate)}`;
}

export default async function FeedbackPage({ searchParams }: FeedbackPageProps = {}) {
  const query = await searchParams;
  const termQuery = await resolveFeedbackTermQuery(query?.term);

  return (
    <div className="public-information-page feedback-page">
      <Link className="event-back" href={`/${termQuery}`}>
        ← Student Portal
      </Link>
      <header className="public-information-hero">
        <h1 id="feedbackTitle">Suggestions &amp; feedback</h1>
        <p>
          Send a suggestion, concern, or question privately to the student council. You don’t have
          to give your name.
        </p>
        <p className="public-information-note">
          Prefer browsing first? <Link href={`/${termQuery}`}>Return to the Student Portal</Link>.
        </p>
      </header>
      <FeedbackPageForm />
    </div>
  );
}
