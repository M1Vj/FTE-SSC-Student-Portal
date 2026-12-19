import type { Metadata } from "next";
import Link from "next/link";
import { publicRouteQuery, type PublicRouteProps } from "@/server/public/route-params";

export const revalidate = 300;
export const dynamic = "force-static";

export const metadata: Metadata = {
  title: "Terms of use",
  description: "How to read and use the FTE SSC Student Portal publications.",
};

export default async function TermsPage(props: PublicRouteProps) {
  const rawTerm = (await publicRouteQuery(props)).term;
  const term = typeof rawTerm === "string" ? rawTerm : undefined;
  const termQuery = term ? `?term=${encodeURIComponent(term)}` : "";

  return (
    <div className="public-information-page">
      <Link className="event-back" href={`/${termQuery}`}>
        ← Student Portal
      </Link>
      <header className="public-information-hero">
        <span className="public-information-kicker">About the Student Portal / 02</span>
        <h1>Terms of use</h1>
        <p>A short guide to reading the council’s published information.</p>
      </header>
      <section className="public-information-section">
        <h2>Portal sections</h2>
        <p>
          This interface displays projects, spending, documents, reports, and officer information
          for the selected academic term. The term selector in the header determines which
          publication is shown. Projects, Spending, Documents, and Council are sections of the
          single public portal. Older publication routes redirect to the matching portal section and
          keep the selected term.
        </p>
      </section>
      <section className="public-information-section">
        <h2>Feedback and sign-in</h2>
        <p>
          Suggestions and feedback go to the council&rsquo;s admin inbox and are never published on
          the Student Portal. Council sign-in is for authorised officers only; see the Privacy page
          for how sign-in and messages are handled.
        </p>
      </section>
    </div>
  );
}
