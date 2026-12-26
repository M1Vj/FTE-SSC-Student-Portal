"use client";

import { Suspense, useContext, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import type { AcademicTerm } from "@/domain/public-board";
import { publicCanonical } from "@/domain/public-metadata";
import { PublicServiceTerms } from "./public-service-links";
import "../../../styles/events.css";
import "../../../styles/public-services.css";

function AttendanceHomeLink({ terms }: { terms: readonly AcademicTerm[] }) {
  const values = useSearchParams().getAll("term");
  const selected =
    values.length === 1
      ? terms.find((term) => term.publicationStatus === "published" && term.slug === values[0])
      : undefined;
  return (
    <>
      <Link href={publicCanonical("/", selected)}>Home</Link>
      <span aria-hidden="true">/</span>
    </>
  );
}

export function PublicServiceFrame({
  service,
  homeHref,
  children,
}: {
  service: "payment" | "attendance";
  homeHref?: string;
  children?: ReactNode;
}) {
  const pathname = usePathname();
  const terms = useContext(PublicServiceTerms);
  const payment = service === "payment";
  const href = payment ? "/pay" : "/attendance";
  const label = payment ? "Payment" : "Attendance";
  const detail =
    pathname === href
      ? null
      : payment
        ? pathname === "/pay/status"
          ? "Payment status"
          : pathname.startsWith("/pay/receipt/")
            ? "Receipt"
            : "Payment details"
        : pathname.endsWith("/excuse/status")
          ? "Excuse status"
          : pathname.endsWith("/excuse")
            ? "Submit an excuse"
            : "Registration";
  return (
    <div className={`event-index public-service-page${payment ? " pay-site" : ""}`}>
      <nav className="event-crumb" aria-label="Breadcrumb">
        {homeHref === undefined && pathname === "/attendance" && terms.length > 0 ? (
          <Suspense fallback={null}>
            <AttendanceHomeLink terms={terms} />
          </Suspense>
        ) : (
          <>
            <Link href={homeHref ?? "/"}>Home</Link>
            <span aria-hidden="true">/</span>
          </>
        )}
        {detail ? (
          <>
            <Link href={href}>{label}</Link>
            <span aria-hidden="true">/</span>
            <span aria-current="page">{detail}</span>
          </>
        ) : (
          <span aria-current="page">{label}</span>
        )}
      </nav>
      {children}
    </div>
  );
}
