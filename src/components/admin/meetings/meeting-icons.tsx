export function MeetingIcon({
  name,
}: {
  name: "calendar" | "list" | "plus" | "previous" | "next";
}) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {name === "calendar" ? (
        <>
          <rect x="3" y="4" width="14" height="13" rx="2" />
          <path d="M6 2v4m8-4v4M3 8h14" />
        </>
      ) : null}
      {name === "list" ? <path d="M7 5h10M7 10h10M7 15h10M3 5h.5M3 10h.5M3 15h.5" /> : null}
      {name === "plus" ? <path d="M10 4v12M4 10h12" /> : null}
      {name === "previous" ? <path d="m12 5-5 5 5 5" /> : null}
      {name === "next" ? <path d="m8 5 5 5-5 5" /> : null}
    </svg>
  );
}
