"use client";

import { Suspense, useContext } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { PublicServiceTerms } from "@/components/public/public-service-links";
import { RouteLoadingFallback } from "@/components/public/route-pending-overlay";

// A streamed response needs a script to reveal the completed page. Without
// that script the contact route must be usable from the initial response.
function StaticContactHelp() {
  const path = usePathname();
  const values = useSearchParams().getAll("term");
  const terms = useContext(PublicServiceTerms);
  if (path !== "/feedback" && path !== "/contact") return null;
  const term = values.length === 1 && terms.find((item) => item.slug === values[0]);
  const query = term ? `?term=${encodeURIComponent(term.slug)}` : "";
  const feedback = path === "/feedback";
  return (
    <noscript className="static-feedback-help">
      <div className="public-information-page">
        <h1>{feedback ? "Suggestions & feedback" : "Contact"}</h1>
        <p>
          {feedback && "The form needs JavaScript. "}
          Find the officers for your semester to get in touch.
        </p>
        <a
          className="public-information-action"
          href={feedback ? `/contact${query}` : `/${query}#officers`}
        >
          {feedback ? "Contact" : "View the council"}
        </a>
        <p className="public-information-note">
          <a href={`/${query}`}>Return to the Student Portal</a>
        </p>
      </div>
    </noscript>
  );
}

export default function PublicLoading() {
  return (
    <>
      <RouteLoadingFallback />
      <Suspense fallback={null}>
        <StaticContactHelp />
      </Suspense>
    </>
  );
}
