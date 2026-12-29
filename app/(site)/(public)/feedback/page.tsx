// Root decision (D5): KEEP /feedback as the consolidation point for suggestions
// & feedback instead of deleting it or bouncing to home content. Feedback entry
// is dialog-driven (the global #feedback FAB owns the form), so this route
// renders that same entry inline: one honest heading, a short note, and an
// open-dialog CTA that clicks the global trigger. When the FAB is absent the
// CTA says so visibly and offers a plain <a> to /contact (term preserved)
// instead of failing silently. Term query is resolved on the server so both
// initial portal links preserve a valid selected semester even before
// hydration or with JavaScript disabled.
import Link from "next/link";
import { publicBoardRepository } from "@/domain/supabase-board-repository";
import { getPublicDataMode } from "@/lib/supabase/env";
import { FeedbackDialogTrigger } from "./feedback-client";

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
      // An outage cannot establish that a saved semester is invalid.
      // Preserve it as we do when configuration is unavailable.
    }
  }
  return `?term=${encodeURIComponent(candidate)}`;
}

export default async function FeedbackPage({ searchParams }: FeedbackPageProps = {}) {
  const query = await searchParams;
  const termQuery = await resolveFeedbackTermQuery(query?.term);

  return (
    <div className="public-information-page">
      <Link className="event-back" href={`/${termQuery}`}>
        ← Student Portal
      </Link>
      <header className="public-information-hero">
        <h1>Suggestions &amp; feedback</h1>
        <p>Send a suggestion, concern, or question privately to the student council.</p>
      </header>
      <FeedbackDialogTrigger termQuery={termQuery} />
      <noscript>
        <p className="public-information-note">
          The form needs JavaScript. Use Contact above to find council officers.
        </p>
      </noscript>
      <p className="public-information-note">
        Prefer browsing first? <Link href={`/${termQuery}`}>Return to the Student Portal</Link>.
      </p>
    </div>
  );
}
