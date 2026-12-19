import { GuardedLink } from "./ui";

const CRUMB_LABELS: Record<string, string> = {
  admin: "Dashboard",
  projects: "Projects",
  finances: "Finances",
  records: "Records",
  meetings: "Meetings",
  officers: "Officers",
  settings: "Settings",
  messages: "Messages",
  approvals: "Approvals",
  trash: "Trash",
  "ui-kit": "UI kit",
  edit: "Edit",
};

function prettifySegment(segment: string): string {
  const labeled = CRUMB_LABELS[segment.toLowerCase()];
  if (labeled) return labeled;
  const words = decodeURIComponent(segment).replaceAll("-", " ").trim();
  return words.length > 0 ? words : segment;
}

export function AdminBreadcrumb({ pathname }: { pathname: string }) {
  const segments = pathname.split("/").filter((part) => part.length > 0);
  if (segments.length < 1 || segments[0] !== "admin") return null;

  const crumbs = segments.map((segment, index) => {
    const href = `/${segments.slice(0, index + 1).join("/")}`;
    return { href, label: prettifySegment(segment), isCurrent: index === segments.length - 1 };
  });

  return (
    <nav className="admin-breadcrumb" aria-label="Breadcrumb">
      <ol>
        {crumbs.map((crumb) =>
          crumb.isCurrent ? (
            <li key={crumb.href}>
              <span aria-current="page">{crumb.label}</span>
            </li>
          ) : (
            <li key={crumb.href}>
              <GuardedLink href={crumb.href}>{crumb.label}</GuardedLink>
            </li>
          ),
        )}
      </ol>
    </nav>
  );
}
