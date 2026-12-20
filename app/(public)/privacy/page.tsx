import type { Metadata } from "next";
import Link from "next/link";
import { publicRouteQuery, type PublicRouteProps } from "@/server/public/route-params";

export const revalidate = 300;
export const dynamic = "force-static";

export const metadata: Metadata = {
  title: "Privacy",
  description:
    "What the FTE SSC Student Portal displays and how its feedback and sign-in controls behave.",
};

export default async function PrivacyPage(props: PublicRouteProps) {
  const rawTerm = (await publicRouteQuery(props)).term;
  const term = typeof rawTerm === "string" ? rawTerm : undefined;
  const termQuery = term ? `?term=${encodeURIComponent(term)}` : "";

  return (
    <div className="public-information-page">
      <Link className="event-back" href={`/${termQuery}`}>
        ← Student Portal
      </Link>
      <header className="public-information-hero">
        <span className="public-information-kicker">About the Student Portal / 01</span>
        <h1>Privacy</h1>
        <p>What the Student Portal publishes, and how its feedback and sign-in controls behave.</p>
      </header>
      <section className="public-information-section">
        <h2>Portal content</h2>
        <p>
          The Student Portal shows projects, spending records, documents, reports, and officer roles
          for the selected academic term. Officer contact details appear in the Council section when
          they are part of the displayed publication.
        </p>
      </section>
      <section className="public-information-section">
        <h2>Suggestions and feedback</h2>
        <p>
          Messages sent through the Suggestions &amp; feedback form go to the council&rsquo;s admin
          inbox. Only signed-in council officers can read them, and they are never published on this
          board. Submissions are rate-limited to prevent abuse. You can also reach officers through
          the contact details in the Council section.
        </p>
      </section>
      <section className="public-information-section">
        <h2>Council sign-in</h2>
        <p>
          Council sign-in is for authorised officers. Passwords are sent over HTTPS and checked on
          the server against a stored hash; they are never saved in your browser. A successful
          sign-in can last up to one hour through a secure, HttpOnly session cookie. An inactive
          session may end sooner. Repeated failed attempts are temporarily blocked.
        </p>
      </section>
    </div>
  );
}
