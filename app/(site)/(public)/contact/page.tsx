import type { Metadata } from "next";
import Link from "next/link";
import { ActionArrow } from "@/components/public/action-arrow";
import { publicRouteQuery, type PublicRouteProps } from "@/server/public/route-params";

export const revalidate = 300;
export const dynamic = "force-static";

export const metadata: Metadata = {
  title: "Contact",
  description: "Find the council contact information in the selected publication.",
};

export default async function ContactPage(props: PublicRouteProps) {
  const rawTerm = (await publicRouteQuery(props)).term;
  const term = typeof rawTerm === "string" ? rawTerm : undefined;
  const termQuery = term ? `?term=${encodeURIComponent(term)}` : "";

  return (
    <div className="public-information-page public-contact-page">
      <Link className="event-back" href={`/${termQuery}`}>
        ← Student Portal
      </Link>
      <header className="public-information-hero">
        <span className="public-information-kicker">About the Student Portal / 03</span>
        <h1>Contact</h1>
        <p>
          Reach the Faculty of Teacher Education Supreme Student Council through the officer details
          published for your semester.
        </p>
      </header>
      <Link className="public-information-action" href={`/${termQuery}#officers`}>
        View the council <ActionArrow />
      </Link>
      <p className="public-information-note">
        Use the <a href={`/feedback${termQuery}`}>Suggestions &amp; feedback form</a> to send a
        message to the council’s admin inbox. Include your email if you’d like a reply.
      </p>
    </div>
  );
}
