import "./(site)/public-styles";
import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Page not found",
  description: "The requested page is not published on the FTE SSC Student Portal.",
  robots: { index: false, follow: true },
};

export default function NotFound() {
  return (
    <main className="main-content not-found-page">
      <p className="eyebrow">404</p>
      <h1>That page is not published.</h1>
      <p className="page-summary">
        The link may be outdated, or the publication was archived. Start from the Student Portal or
        browse all projects and events.
      </p>
      <p style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
        <Link className="button button-primary" href="/">
          Back to home
        </Link>
        <Link className="button button-quiet" href="/projects">
          All projects
        </Link>
        <Link className="button button-quiet" href="/events">
          All events
        </Link>
      </p>
    </main>
  );
}
