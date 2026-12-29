"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext } from "react";
import type { AcademicTerm } from "@/domain/public-board";
import { usePublicCopy } from "./public-copy";

export const PublicServiceTerms = createContext<readonly AcademicTerm[]>([]);

/** Shared by desktop, mobile and the server-rendered navigation fallback. */
export function PublicServiceLinks({
  attendanceHref = "/attendance",
  onNavigate,
}: {
  attendanceHref?: string;
  onNavigate?: () => void;
}) {
  const settings = usePublicCopy();
  const pathname = usePathname();
  const payment = /^\/pay(?:\/|$)/.test(pathname);
  const attendance = /^\/(?:attend|attendance)(?:\/|$)/.test(pathname);
  return (
    <>
      {settings.showPayments ? (
        <Link
          href="/pay"
          data-public-service="payment"
          className={payment ? "is-active" : undefined}
          aria-current={pathname === "/pay" ? "page" : payment ? "location" : undefined}
          onNavigate={onNavigate}
        >
          Payment
        </Link>
      ) : null}
      {settings.showAttendance ? (
        <Link
          href={attendanceHref}
          data-public-service="attendance"
          className={attendance ? "is-active" : undefined}
          aria-current={pathname === "/attendance" ? "page" : attendance ? "location" : undefined}
          onNavigate={onNavigate}
        >
          Attendance
        </Link>
      ) : null}
    </>
  );
}
