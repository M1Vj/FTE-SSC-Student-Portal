import Link from "next/link";
import "@/../styles/clearance-print.css";

export default function ClearancePrintNotFound() {
  return (
    <main className="clearance-print-unavailable">
      <h1>Clearance print view unavailable</h1>
      <p>Return to Clearance to check another record, or ask a clearance officer for assistance.</p>
      <nav aria-label="Clearance print navigation">
        <Link
          className="clearance-print-unavailable__primary"
          href="/admin/clearance"
          prefetch={false}
        >
          Return to Clearance
        </Link>
        <Link href="/" prefetch={false}>
          Back to home
        </Link>
      </nav>
    </main>
  );
}
