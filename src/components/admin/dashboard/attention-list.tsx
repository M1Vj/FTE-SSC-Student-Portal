import Link from "next/link";
import { Surface } from "@/components/admin/ui/surface";
import { FundsIcon, InboxIcon, RecordsIcon } from "@/components/ui/icons";
import { ScrollRegion } from "./scroll-region";
import type { AttentionItem, AttentionKind } from "./dashboard-data";

const KIND_ICON: Record<AttentionKind, (props: { className?: string }) => React.ReactNode> = {
  message: (props) => <InboxIcon {...props} />,
  record: (props) => <RecordsIcon {...props} />,
  expense: (props) => <FundsIcon {...props} />,
};

function AttentionRow({ item }: { item: AttentionItem }) {
  const Icon = KIND_ICON[item.kind];
  return (
    <li>
      <Link className="dash-todo-row" href={item.href}>
        <span className="dash-todo-icon" aria-hidden="true">
          <Icon className="icon" />
        </span>
        <span className="dash-todo-text">
          <span className="dash-todo-title">
            {item.kind === "message"
              ? item.key === "messages-summary"
                ? "Review messages: "
                : "Review message: "
              : null}
            {item.title}
          </span>
          {item.meta ? <span className="dash-todo-meta">{item.meta}</span> : null}
        </span>
        <span className="dash-todo-chevron" aria-hidden="true">
          ›
        </span>
      </Link>
    </li>
  );
}

export function AttentionList({
  items,
  dashboardOnly = false,
  missing = [],
}: {
  items: readonly AttentionItem[];
  dashboardOnly?: boolean;
  missing?: readonly string[];
}) {
  return (
    <Surface
      header={{ title: "To do", help: "dashboard.todo" }}
      tourTarget="dashboard-todo"
      label="To do"
    >
      {missing.length > 0 ? (
        <p className="dash-quiet" role="status">
          Could not check {missing.join(", ")}. The task list may be incomplete.
        </p>
      ) : null}
      {items.length === 0 ? (
        missing.length === 0 && (
          <p className="dash-quiet" role="status">
            {dashboardOnly
              ? "Your account only has access to the Dashboard. Ask a council administrator if you need another section."
              : "Nothing needs your attention."}
          </p>
        )
      ) : (
        <ScrollRegion label="To do items">
          <ul className="dash-todo-list">
            {items.map((item) => (
              <AttentionRow key={item.key} item={item} />
            ))}
          </ul>
        </ScrollRegion>
      )}
    </Surface>
  );
}
