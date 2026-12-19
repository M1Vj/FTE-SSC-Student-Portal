"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import "../../../styles/events.css";
import "../../../styles/public-services.css";

export function PublicServiceFrame({
  service,
  children,
}: {
  service: "payment" | "attendance";
  children?: ReactNode;
}) {
  const pathname = usePathname();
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
        <Link href="/">Home</Link>
        <span aria-hidden="true">/</span>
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
