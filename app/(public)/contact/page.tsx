import type { Metadata } from "next";
import Link from "next/link";
import { ActionArrow } from "@/components/public/action-arrow";
import { publicRouteQuery, type PublicRouteProps } from "@/server/public/route-params";

export const revalidate = 300;
export const dynamic = "force-static";

export const metadata: Metadata = {
  title: "Contact",
  description: "How to reach the FTE Supreme Student Council.",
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
        <h1>Contact</h1>
        <p>
          Open an officer’s card to see the email and office hours they have posted, or send the
          council a message.
        </p>
      </header>
      <Link className="public-information-action" href={`/${termQuery}#officers`}>
        See the officers <ActionArrow />
      </Link>
      <p className="public-information-note">
        Messages sent with the <a href={`/feedback${termQuery}`}>Suggestions &amp; feedback form</a>{" "}
        go to the council’s admin inbox and are not posted publicly.
      </p>
    </div>
  );
}
