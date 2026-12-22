import type { Metadata } from "next";
import Link from "next/link";
import { publicRouteQuery, type PublicRouteProps } from "@/server/public/route-params";

export const revalidate = 300;
export const dynamic = "force-static";

export const metadata: Metadata = {
  title: "Privacy",
  description:
    "What the FTE SSC Student Portal shows publicly and what happens to the messages you send.",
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
        <h1>Privacy</h1>
        <p>What the Student Portal shows publicly, and what happens to the messages you send.</p>
      </header>
      <section className="public-information-section">
        <h2>What everyone can see</h2>
        <p>
          Anyone can see the projects, spending records, documents, reports, and officer roles for
          each semester the council has published. An officer’s contact details show in the Officers
          section only if they were published for that semester.
        </p>
      </section>
      <section className="public-information-section">
        <h2>Suggestions and feedback</h2>
        <p>
          Messages sent through the Suggestions &amp; feedback form go to the council&rsquo;s admin
          inbox. Only signed-in council officers can read them, and they are never published on this
          site. To stop spam, there is a limit on how many messages can be sent in a short time. You
          can also reach officers through the contact details in the Officers section.
        </p>
      </section>
      <section className="public-information-section">
        <h2>Officer sign-in</h2>
        <p>
          Students don’t need an account. Sign-in is only for authorised officers. Their passwords
          are sent over an encrypted connection and are never saved in the browser. The site uses a
          cookie to keep an officer signed in for up to one hour, or less if they stop using it. Too
          many wrong passwords will block sign-in for a while.
        </p>
      </section>
    </div>
  );
}
