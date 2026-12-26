import { Suspense } from "react";
import { MessagesLoadError } from "@/components/admin/messages/message-load-error";
import { MessagesView } from "@/components/admin/messages/messages-view";
import { LoadingRegion } from "@/components/admin/ui";
import { requireAdminSection } from "@/server/admin/permissions";
import { adminReader } from "@/server/admin/reader";
import { getMessageContact } from "@/server/admin/message-contacts";
import { parseMessageId } from "@/components/admin/messages/helpers";
import "../../../../styles/admin-page-messages.css";

type MessagesSearchParams = Promise<Record<string, string | string[] | undefined>>;

async function MessagesLoader({ searchParams }: { searchParams: MessagesSearchParams }) {
  const access = await requireAdminSection("messages");
  const reader = adminReader.for(access);
  let messages: Awaited<ReturnType<typeof reader.listMessages>> = [];
  try {
    messages = await reader.listMessages();
  } catch {
    return <MessagesLoadError />;
  }

  // Read only the Messages correction capability; private settings stay super-only.
  let allowCorrections = false;
  let correctionsUnavailable = false;
  try {
    allowCorrections = (await reader.getMessageCorrectionSettings()).allowCorrections;
  } catch {
    correctionsUnavailable = true;
  }

  // DAL3b gates the reply action on a super admin, so the button follows it.
  let allowEmailReplies = false;
  let repliesUnavailable = false;
  try {
    allowEmailReplies =
      access.isSuperAdmin &&
      (await reader.getEmailSettings({ requireReplyFlag: true })).allowEmailReplies === true;
  } catch {
    repliesUnavailable = true;
  }

  // Sender addresses are personal data and the reply composer is their only
  // consumer, so they are read for the open message alone, and only while
  // replies are possible at all.
  const senderEmails: Record<string, string | null> = {};
  const params = await searchParams;
  const selectedId = parseMessageId(typeof params.id === "string" ? params.id : null);
  const selected = messages.find((message) => message.id === selectedId);
  if (allowEmailReplies && selected) {
    // DAL4 single-row contact reader: sandbox reads the process-local index,
    // live mode reads the sender_email cell, anything else resolves to null.
    try {
      senderEmails[selected.id] = await getMessageContact(selected.id, { reportUnavailable: true });
    } catch {
      repliesUnavailable = true;
      senderEmails[selected.id] = null;
    }
  }

  // DAL4 stamps every message DTO with updatedAt; map it so ordinary status
  // writes and corrections can send it back as expectedUpdatedAt. A message
  // without a stamp keeps an empty version, so compare-and-swap writes stay
  // refused and the reopen escape hatch stays hidden instead of guessing.
  const versions: Record<string, string> = {};
  for (const message of messages) {
    if (message.updatedAt) versions[message.id] = message.updatedAt;
  }
  // Internal notes are officer-only working text: the client only ever reads
  // them for the message whose dialog is open, so every other row ships
  // without them instead of carrying the whole register's notes to the browser.
  const rowsForClient = messages.map((message) =>
    selected && message.id === selected.id
      ? structuredClone(message)
      : { ...message, internalNotes: [] },
  );

  return (
    <MessagesView
      messages={rowsForClient}
      allowCorrections={allowCorrections}
      allowEmailReplies={allowEmailReplies}
      correctionsUnavailable={correctionsUnavailable}
      repliesUnavailable={repliesUnavailable}
      isSuperAdmin={access.isSuperAdmin}
      senderEmails={senderEmails}
      versions={versions}
    />
  );
}

export default function AdminMessagesPage({
  searchParams = Promise.resolve({}),
}: { searchParams?: MessagesSearchParams } = {}) {
  return (
    <div className="msg-page">
      <Suspense fallback={<LoadingRegion label="Messages" message="Loading messages…" />}>
        <MessagesLoader searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
