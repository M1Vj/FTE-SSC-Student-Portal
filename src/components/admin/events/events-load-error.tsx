"use client";
import { useRouter } from "next/navigation";
import { Button, ButtonLink, EmptyState, LoadError, usePageTitle } from "@/components/admin/ui";

export function NoEventTerms() {
  usePageTitle({ title: "New event", parent: eventsParent });
  const router = useRouter();
  return (
    <EmptyState
      variant="true-empty"
      title="No academic terms yet"
      description="Ask a super admin to add a term before creating an event."
    >
      <Button onClick={() => router.refresh()}>Check again</Button>
      <ButtonLink href="/admin/events">Back to events</ButtonLink>
    </EmptyState>
  );
}

const eventsParent = { label: "Events", href: "/admin/events" };
export function EventsLoadError() {
  usePageTitle({ title: "Events" });
  const router = useRouter();
  return <LoadError what="events" onRetry={() => router.refresh()} />;
}
