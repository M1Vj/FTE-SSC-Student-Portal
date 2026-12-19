export function ActionArrow({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      data-action-arrow
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 24 24"
      width="1em"
      height="1em"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M5 19 19 5M5 5h14v14" />
    </svg>
  );
}
