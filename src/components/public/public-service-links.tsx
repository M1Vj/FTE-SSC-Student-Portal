"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { usePublicCopy } from "./public-copy";

/** Shared by desktop, mobile and the server-rendered navigation fallback. */
export function PublicServiceLinks({ onNavigate }: { onNavigate?: () => void }) {
  const settings = usePublicCopy();
  const pathname = usePathname();
  return (
    <>
      {settings.showPayments ? (
        <Link
          href="/pay"
          className={pathname.startsWith("/pay") ? "is-active" : undefined}
          aria-current={pathname.startsWith("/pay") ? "page" : undefined}
          onClick={onNavigate}
        >
          Payment
        </Link>
      ) : null}
      {settings.showAttendance ? (
        <Link
          href="/attendance"
          className={pathname.startsWith("/attend") ? "is-active" : undefined}
          aria-current={pathname.startsWith("/attend") ? "page" : undefined}
          onClick={onNavigate}
        >
          Attendance
        </Link>
      ) : null}
    </>
  );
}
