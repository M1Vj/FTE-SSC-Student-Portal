type ServiceIconProps = { className?: string };

function ServiceIcon({ className, children }: ServiceIconProps & { children: React.ReactNode }) {
  return (
    <svg
      className={className}
      viewBox="0 0 48 48"
      width="48"
      height="48"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.25"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

/** A receipt with a torn edge, and the peso coin that paid for it. */
export function PaymentsIcon({ className }: ServiceIconProps) {
  return (
    <ServiceIcon className={className}>
      <path d="M8 41V8.5A2.5 2.5 0 0 1 10.5 6h20A2.5 2.5 0 0 1 33 8.500V21" />
      <path d="m8 41 4.2-2.800L16.4 41l4.2-2.8" />
      <path d="M14 14h13M14 20.500h8M14 27h5" />
      <g className="service-icon-accent">
        <circle cx="33" cy="33.5" r="10" fill="var(--service-icon-accent)" stroke="none" />
        <path
          d="M30.5 39v-11h3.300a3.3 3.3 0 0 1 0 6.600h-3.300M28 30h10.500M28 32.700h10.5"
          stroke="var(--service-icon-on-accent)"
          strokeWidth="1.9"
        />
      </g>
    </ServiceIcon>
  );
}

/** An event pass on a lanyard, ticked at the door. */
export function AttendanceIcon({ className }: ServiceIconProps) {
  return (
    <ServiceIcon className={className}>
      <path d="m15 4 6 9M27 4l-6 9" />
      <path d="M33 21v-5.500a2.5 2.5 0 0 0-2.5-2.500h-19A2.5 2.5 0 0 0 9 15.500v24a2.5 2.5 0 0 0 2.5 2.500H22" />
      <circle cx="21" cy="23" r="3.5" />
      <path d="M15 34.500c.7-3.3 3-5 6-5" />
      <g className="service-icon-accent">
        <circle cx="33" cy="33.5" r="10" fill="var(--service-icon-accent)" stroke="none" />
        <path
          d="m28.5 33.8 3.2 3.2 6-6.5"
          stroke="var(--service-icon-on-accent)"
          strokeWidth="2.4"
        />
      </g>
    </ServiceIcon>
  );
}

/** A file under the magnifying glass. */
export function DocumentsIcon({ className }: ServiceIconProps) {
  return (
    <ServiceIcon className={className}>
      <path d="M21 42H11.500A2.5 2.5 0 0 1 9 39.500v-31A2.5 2.5 0 0 1 11.5 6H25l9 9v5" />
      <path d="M25 6v6.500a2.5 2.5 0 0 0 2.5 2.500H34" />
      <path d="M15.5 20.500H24M15.5 27H19" />
      <g className="service-icon-accent">
        <path d="m37.5 38 5 5" stroke="var(--service-icon-accent)" strokeWidth="4" />
        <circle cx="31.5" cy="32" r="8.5" fill="var(--service-icon-accent)" stroke="none" />
        <path d="M27.8 32a3.7 3.7 0 0 1 3.7-3.7" stroke="var(--service-icon-on-accent)" />
      </g>
    </ServiceIcon>
  );
}

/** A message, and the council's reply to it. */
export function FeedbackIcon({ className }: ServiceIconProps) {
  return (
    <ServiceIcon className={className}>
      <path d="M17 31h-1.500L8 37v-7.500A5 5 0 0 1 5 25V12a5 5 0 0 1 5-5h22a5 5 0 0 1 5 5v4.5" />
      <path d="M13 15h15M13 21.500h6" />
      <g className="service-icon-accent">
        <path
          d="M27 21h12a4.5 4.5 0 0 1 4.5 4.500v8A4.5 4.5 0 0 1 40 37.900V43l-6-5h-7a4.5 4.5 0 0 1-4.5-4.500v-8A4.5 4.5 0 0 1 27 21Z"
          fill="var(--service-icon-accent)"
          stroke="none"
        />
        <path d="M28 27h10M28 32h6" stroke="var(--service-icon-on-accent)" strokeWidth="2.1" />
      </g>
    </ServiceIcon>
  );
}
