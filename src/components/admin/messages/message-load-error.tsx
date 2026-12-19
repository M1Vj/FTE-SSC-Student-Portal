"use client";

import { useRouter } from "next/navigation";
import { LoadError, usePageTitle } from "@/components/admin/ui";

/** Shared load-error state with Retry for the messages register. */
export function MessagesLoadError() {
  usePageTitle({ title: "Messages" });
  const router = useRouter();
  return (
    <div className="msg-load-error">
      <LoadError what="messages" onRetry={() => router.refresh()} />
    </div>
  );
}
