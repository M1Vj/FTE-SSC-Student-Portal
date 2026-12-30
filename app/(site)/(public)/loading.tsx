"use client";

import { Suspense, useContext } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { usePublicCopy } from "@/components/public/public-copy";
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
  const settings = usePublicCopy();
  const showQuickLinks = settings.showPayments || settings.showAttendance;

  return (
    <>
      <RouteLoadingFallback />
      <noscript>
        <div className="public-board-story">
          <section className="event-hero home-hero-solo">
            <div className="hero-inner">
              <div className="declaration event-hero-content">
                {showQuickLinks ? (
                  <nav className="home-hero-actions" aria-label="Quick links">
                    {settings.showPayments ? (
                      <>
                        <Link className="home-hero-cta" href="/pay">
                          Pay fees
                        </Link>
                        <Link className="home-hero-cta" href="/pay/status">
                          Payment status
                        </Link>
                      </>
                    ) : null}
                    {settings.showAttendance ? (
                      <Link className="home-hero-cta" href="/attendance">
                        Attendance
                      </Link>
                    ) : null}
                  </nav>
                ) : null}
              </div>
            </div>
          </section>
          <section id="funds">
            <h2>Public Finance</h2>
          </section>
          <section id="documents">
            <h2>Documents</h2>
          </section>
          <section id="records">
            <h2>Records</h2>
          </section>
        </div>
      </noscript>
      <Suspense fallback={null}>
        <StaticContactHelp />
      </Suspense>
    </>
  );
}
