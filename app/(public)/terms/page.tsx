import type { Metadata } from "next";
import Link from "next/link";
import { publicRouteQuery, type PublicRouteProps } from "@/server/public/route-params";

export const revalidate = 300;
export const dynamic = "force-static";

export const metadata: Metadata = {
  title: "Terms of use",
  description: "How the FTE SSC Student Portal is organised and what happens to messages you send.",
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
        <h1>Terms of use</h1>
        <p>How this site is organised and who can use its forms.</p>
      </header>
      <section className="public-information-section">
        <h2>Finding your semester</h2>
        <p>
          Projects, finances, documents, and officers are shown one semester at a time. Use the
          semester menu at the top of the page to switch. Old links still work and open the matching
          section for the same semester.
        </p>
      </section>
      <section className="public-information-section">
        <h2>Feedback and sign-in</h2>
        <p>
          Suggestions and feedback go to the council&rsquo;s admin inbox and are never published on
          the Student Portal. Sign-in is for authorised officers only. The Privacy page explains how
          messages and sign-in are handled.
        </p>
      </section>
    </div>
  );
}
