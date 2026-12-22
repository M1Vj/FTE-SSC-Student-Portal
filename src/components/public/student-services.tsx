import { useId, type ComponentType } from "react";
import type { StudentServicesState } from "@/domain/student-services";
import IntentLink from "./intent-link";
import { ActionArrow } from "./action-arrow";
import { ServiceTileGrid } from "./service-tile-grid";
import { AttendanceIcon, DocumentsIcon, FeedbackIcon, PaymentsIcon } from "./service-icons";

type ServiceTile = Readonly<{
  id: "payments" | "attendance" | "documents" | "feedback";
  name: string;
  line: string;
  href: string;
  /** Shown only when the council's own records say so. */
  status?: string;
  open?: boolean;
  Icon: ComponentType<{ className?: string }>;
}>;

function ServiceTileLink({ tile }: { tile: ServiceTile }) {
  const id = useId();
  const { Icon } = tile;
  return (
    <IntentLink
      href={tile.href}
      className="service-tile"
      data-service={tile.id}
      aria-labelledby={`${id}-name`}
      aria-describedby={tile.status ? `${id}-line ${id}-status` : `${id}-line`}
    >
      <Icon className="service-tile-icon" />
      {tile.status ? (
        <span
          className="service-tile-status"
          id={`${id}-status`}
          data-open={tile.open || undefined}
        >
          {tile.status}
        </span>
      ) : null}
      <span className="service-tile-copy">
        <span className="service-tile-name" id={`${id}-name`}>
          {tile.name}
        </span>
        <span className="service-tile-line" id={`${id}-line`}>
          {tile.line}
        </span>
      </span>
      <ActionArrow className="service-tile-arrow" />
    </IntentLink>
  );
}

export function StudentServices({
  state,
  attendanceHref = "/attendance",
  feedbackHref = "/feedback",
  documentCount,
  overlapsHero = false,
}: {
  state: StudentServicesState;
  attendanceHref?: string;
  feedbackHref?: string;
  /** Leave out when the Documents section is not on this page. */
  documentCount?: number;
  overlapsHero?: boolean;
}) {
  if (!state.showPayments && !state.showAttendance) return null;

  const tiles: ServiceTile[] = [];
  if (state.showPayments)
    tiles.push({
      id: "payments",
      name: "Payments",
      line: "Pay a council fee and send your receipt.",
      href: "/pay",
      status:
        state.openPayments === undefined
          ? undefined
          : state.openPayments > 0
            ? `${state.openPayments} open`
            : "None open",
      open: state.paymentOpen,
      Icon: PaymentsIcon,
    });
  if (state.showAttendance)
    tiles.push({
      id: "attendance",
      name: "Attendance",
      line: "Get your event pass or check in.",
      href: attendanceHref,
      status: state.openAttendance > 0 ? `${state.openAttendance} open` : undefined,
      open: state.openAttendance > 0,
      Icon: AttendanceIcon,
    });
  if (documentCount !== undefined)
    tiles.push({
      id: "documents",
      name: "Documents",
      line: "Find a report, receipt or resolution.",
      href: "#documents",
      status: documentCount > 0 ? `${documentCount} posted` : undefined,
      Icon: DocumentsIcon,
    });
  tiles.push({
    id: "feedback",
    name: "Feedback",
    line: "Send the council a private message.",
    href: feedbackHref,
    Icon: FeedbackIcon,
  });

  return (
    <section
      id="services"
      className="student-services"
      data-overlaps-hero={overlapsHero || undefined}
      aria-labelledby="services-title"
    >
      <h2 id="services-title" className={overlapsHero ? "sr-only" : undefined}>
        Student services
      </h2>
      <ServiceTileGrid count={tiles.length}>
        {tiles.map((tile) => (
          <ServiceTileLink key={tile.id} tile={tile} />
        ))}
      </ServiceTileGrid>
      {state.showPayments ? (
        <p className="service-followup">
          Already paid?{" "}
          <IntentLink href="/pay/status" className="service-followup-link">
            Check a payment
          </IntentLink>
        </p>
      ) : null}
    </section>
  );
}
