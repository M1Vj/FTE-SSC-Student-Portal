import type { Metadata } from "next";
import Link from "next/link";
import { FteSscMark } from "@/components/brand/fte-ssc-mark";

export const metadata: Metadata = {
  title: "Page not found",
  description: "The requested page is not published on the FTE SSC Student Portal.",
  robots: { index: false, follow: true },
};

export default function NotFound() {
  return (
    <main className="main-content not-found-page">
      <Link className="not-found-brand" href="/">
        <FteSscMark decorative />
        <span>FTE-SSC Student Portal</span>
      </Link>
      <h1>We can’t find that page.</h1>
      <p className="page-summary">
        The link may be old, or the council may have taken the page down. Try one of these instead.
      </p>
      <p className="not-found-actions">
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
