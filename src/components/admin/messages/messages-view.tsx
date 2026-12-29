"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { AdminMessage } from "@/domain/admin-data";
import {
  Button,
  EmptyState,
  FilterMenu,
  PageToolbar,
  PaginationBar,
  ScrollTable,
  SortMenu,
  StatusChip,
  Surface,
  usePageTitle,
} from "@/components/admin/ui";
import { MessageDetailDialog } from "./message-detail";
import {
  clampMessagePage,
  clampQuery,
  MESSAGE_QUERY_MAX,
  countByTopic,
  describeActiveFilters,
  excerpt,
  canCorrectMessage,
  filterMessagesView,
  formatReceived,
  listTopics,
  messagePageSizeForWidth,
  messagePreview,
  messagesPageHref,
  paginateMessages,
  parseMessageId,
  parseMessagePage,
  parseMessageSort,
  parseMessageTopics,
  parseStatusFilter,
  sortMessages,
  type MessageSort,
  type MessageStatusFilter,
} from "./helpers";

function statusTone(status: AdminMessage["status"]): "success" | "warning" | "info" {
  if (status === "Resolved") return "success";
  if (status === "In review") return "warning";
  return "info";
}

const SORT_OPTIONS = [
  { value: "newest", label: "Newest" },
  { value: "oldest", label: "Oldest" },
];

const LINE_ICON = {
  viewBox: "0 0 20 20",
  width: 20,
  height: 20,
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.6,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

function EnvelopeIcon() {
  return (
    <svg {...LINE_ICON} aria-hidden="true">
      <rect x="2.5" y="4.5" width="15" height="11" rx="2" />
      <path d="M3 6l7 5 7-5" />
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg {...LINE_ICON} aria-hidden="true">
      <circle cx="9" cy="9" r="5.5" />
      <path d="M13.5 13.5L17.5 17.5" />
    </svg>
  );
}

export function MessagesView({
  messages,
  allowCorrections = false,
  allowEmailReplies = false,
  correctionsUnavailable = false,
  repliesUnavailable = false,
  isSuperAdmin = false,
  senderEmails = {},
  // DAL4 stamps message DTOs with updatedAt; the page maps those stamps here
  // so ordinary writes and corrections send expectedUpdatedAt (lessons 3/17).
  // An empty version still hides the correction escape hatch and refuses the
  // write instead of overwriting blind.
  versions = {},
}: {
  messages: readonly AdminMessage[];
  allowCorrections?: boolean;
  allowEmailReplies?: boolean;
  correctionsUnavailable?: boolean;
  repliesUnavailable?: boolean;
  isSuperAdmin?: boolean;
  senderEmails?: Readonly<Record<string, string | null>>;
  versions?: Readonly<Record<string, string>>;
}) {
  usePageTitle({ title: "Messages" });
  const router = useRouter();
  const searchParams = useSearchParams();
  const searchInputRef = useRef<HTMLInputElement>(null);
  const paramsKey = searchParams.toString();
  const query = searchParams.get("q") ?? "";
  const [emptyClear, setEmptyClear] = useState({
    generation: 0,
    from: null as string | null,
    target: "",
    preserveDraft: false,
    matchFallback: false,
    timedOut: false,
  });
  if (emptyClear.from !== null && emptyClear.from !== paramsKey) {
    const before = new URLSearchParams(emptyClear.from);
    const after = new URLSearchParams(paramsKey);
    const statusChanged = before.get("status") !== after.get("status");
    for (const params of [before, after]) {
      params.delete("status");
      params.delete("page");
      params.sort();
    }
    const preserveDraft =
      emptyClear.target === paramsKey || (statusChanged && before.toString() === after.toString());
    const expected = new URLSearchParams(emptyClear.target);
    const landed = new URLSearchParams(paramsKey);
    for (const params of [expected, landed]) {
      params.delete("q");
      params.delete("page");
      params.sort();
    }
    setEmptyClear({
      ...emptyClear,
      from: null,
      preserveDraft,
      matchFallback: emptyClear.timedOut && expected.toString() === landed.toString(),
      timedOut: false,
    });
  }
  useEffect(() => {
    if (emptyClear.from === null || emptyClear.timedOut) return;
    const { generation } = emptyClear;
    const timer = window.setTimeout(() => {
      setEmptyClear((current) =>
        current.generation === generation && current.from !== null
          ? { ...current, timedOut: true }
          : current,
      );
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [emptyClear]);
  const allTopics = useMemo(() => listTopics(messages), [messages]);
  const selectedTopics = useMemo(
    () => parseMessageTopics(searchParams.get("topic"), allTopics),
    [searchParams, allTopics],
  );
  const statusFilter = parseStatusFilter(searchParams.get("status"));
  const sort: MessageSort = parseMessageSort(searchParams.get("sort"));
  const requestedPage = parseMessagePage(searchParams.get("page"));
  const selectedId = parseMessageId(searchParams.get("id"));
  const searchText = query;
  // If Clear never settles, a fresh search can still proceed on the intended clear URL.
  const fallbackSearchParams =
    emptyClear.timedOut && emptyClear.from !== null ? emptyClear.target : null;
  const setSearchText = useCallback(
    (value: string) => {
      const params =
        fallbackSearchParams === null ? searchParams : new URLSearchParams(fallbackSearchParams);
      router.replace(messagesPageHref(params, { q: clampQuery(value), page: 1 }), {
        scroll: false,
      });
    },
    [router, searchParams, fallbackSearchParams],
  );

  const filtered = useMemo(
    () =>
      sortMessages(
        filterMessagesView(messages, { q: query, status: statusFilter, topics: selectedTopics }),
        sort,
      ),
    [messages, query, sort, statusFilter, selectedTopics],
  );
  // Status counts stay contextual: search + topic apply, the status group does not.
  const statusBase = useMemo(
    () => filterMessagesView(messages, { q: query, status: "All", topics: selectedTopics }),
    [messages, query, selectedTopics],
  );
  // Topic counts stay contextual: search + status apply, the topic group does not.
  const topicBase = useMemo(
    () => filterMessagesView(messages, { q: query, status: statusFilter, topics: [] }),
    [messages, query, statusFilter],
  );
  const topicCounts = useMemo(() => countByTopic(topicBase), [topicBase]);
  const statusCounts = useMemo(() => {
    const counts = { New: 0, "In review": 0, Resolved: 0 } as Record<
      AdminMessage["status"],
      number
    >;
    for (const message of statusBase) counts[message.status] += 1;
    return counts;
  }, [statusBase]);

  const [viewportWidth, setViewportWidth] = useState<number | null>(null);
  useEffect(() => {
    const update = () => setViewportWidth(window.innerWidth);
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  const pageSize =
    viewportWidth === null ? messagePageSizeForWidth(1440) : messagePageSizeForWidth(viewportWidth);
  const page = clampMessagePage(requestedPage, filtered.length, pageSize);
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const visible = paginateMessages(filtered, page, pageSize);
  const selected = selectedId
    ? (messages.find((message) => message.id === selectedId) ?? null)
    : null;
  const visibleTopicOptions = allTopics
    .filter((topic) => (topicCounts[topic] ?? 0) > 0 || selectedTopics.includes(topic))
    .map((topic) => ({ value: topic, label: topic, count: topicCounts[topic] ?? 0 }));

  const replaceView = useCallback(
    (next: {
      q?: string;
      status?: MessageStatusFilter;
      topics?: readonly string[];
      sort?: MessageSort;
      page?: number;
      id?: string | null;
    }) => {
      // Search and filter edits replace history; explicit pagination uses
      // real links (push) via PaginationBar hrefs below.
      router.replace(messagesPageHref(searchParams, next), { scroll: false });
    },
    [router, searchParams],
  );

  useEffect(() => {
    if (requestedPage !== page) replaceView({ page });
  }, [page, replaceView, requestedPage]);

  const closeDetail = useCallback(() => replaceView({ id: null }), [replaceView]);
  const refreshMessages = useCallback(() => router.refresh(), [router]);

  // A ?id= that names no message would leave the URL pointing at nothing, so
  // Back would keep reopening a dialog that is not there. Drop it once.
  const staleId = searchParams.has("id") && selected === null;
  useEffect(() => {
    if (staleId) replaceView({ id: null });
  }, [replaceView, staleId]);

  const activeFilters = useMemo(() => {
    const tokens: Array<{ key: string; label: string; onRemove: () => void }> = [];
    if (statusFilter !== "All") {
      tokens.push({
        key: "status",
        label: `Status: ${statusFilter}`,
        onRemove: () => replaceView({ status: "All", page: 1 }),
      });
    }
    if (selectedTopics.length > 0) {
      tokens.push({
        key: "topic",
        label: `Topic: ${selectedTopics.join(", ")}`,
        onRemove: () => replaceView({ topics: [], page: 1 }),
      });
    }
    if (sort !== "newest") {
      tokens.push({
        key: "sort",
        label: `Sort: ${sort === "oldest" ? "Oldest" : "Newest"} first`,
        onRemove: () => replaceView({ sort: "newest", page: 1 }),
      });
    }
    if (query.trim() !== "") {
      tokens.push({
        key: "q",
        label: `Search: “${query.trim()}”`,
        onRemove: () => {
          replaceView({ q: "", page: 1 });
        },
      });
    }
    return tokens;
  }, [query, replaceView, selectedTopics, sort, statusFilter]);

  const filtersActive = statusFilter !== "All" || selectedTopics.length > 0 || query.trim() !== "";
  const total = `${messages.length} ${messages.length === 1 ? "message" : "messages"}`;
  const resultText = filtersActive ? `${filtered.length} of ${total}` : total;

  const clearHref = messagesPageHref(searchParams, { q: "", status: "All", topics: [], page: 1 });
  const clearAll = useCallback(() => {
    router.replace(clearHref, { scroll: false });
  }, [router, clearHref]);

  return (
    <div className="adm-list-page">
      <PageToolbar
        label="Message filters"
        tourTarget="messages-toolbar"
        searchInputRef={searchInputRef}
        searchClear={{
          generation: emptyClear.generation,
          pending: emptyClear.from !== null,
          preserveDraft: emptyClear.preserveDraft,
          matchFallback: emptyClear.matchFallback,
          timedOut: emptyClear.timedOut,
        }}
        search={{
          label: "Search messages",
          placeholder: "Name, topic or words",
          value: searchText,
          debounceMs: 300,
          maxLength: MESSAGE_QUERY_MAX,
          onChange: setSearchText,
          tourTarget: "messages-search",
        }}
        filter={
          <FilterMenu
            dataTour="messages-filter"
            activeCount={(statusFilter !== "All" ? 1 : 0) + (selectedTopics.length > 0 ? 1 : 0)}
            onClear={() => replaceView({ status: "All", topics: [], page: 1 })}
            groups={[
              {
                id: "status",
                label: "Status",
                type: "radio",
                options: (["All", "New", "In review", "Resolved"] as const).map((status) => ({
                  value: status,
                  label: status,
                  count: status === "All" ? statusBase.length : statusCounts[status],
                })),
                value: statusFilter,
                defaultValue: "All",
                onChange: (value) =>
                  replaceView({
                    status: parseStatusFilter(Array.isArray(value) ? value[0] : value),
                    page: 1,
                  }),
              },
              {
                id: "topic",
                label: "Topic",
                type: "checkbox",
                options: visibleTopicOptions,
                value: selectedTopics,
                defaultValue: [],
                onChange: (value) => {
                  const toggled = (Array.isArray(value) ? value : [value]).filter((entry) =>
                    allTopics.includes(entry),
                  );
                  const next = [...toggled].sort(
                    (left, right) => allTopics.indexOf(left) - allTopics.indexOf(right),
                  );
                  replaceView({ topics: next, page: 1 });
                },
              },
            ]}
          />
        }
        sort={
          <SortMenu
            options={SORT_OPTIONS}
            value={sort}
            onChange={(value) => replaceView({ sort: parseMessageSort(value), page: 1 })}
          />
        }
        activeFilters={activeFilters}
        onClearAll={filtersActive && filtered.length > 0 ? clearAll : undefined}
      />
      <Surface
        variant="list"
        header={{
          start: (
            <span role="status" aria-live="polite">
              {resultText}
            </span>
          ),
        }}
        tourTarget="messages-list"
      >
        <ScrollTable
          caption="Messages"
          tourTarget="messages-table"
          columns={[
            {
              key: "received",
              header: "Received",
              width: "140px",
              render: (message: AdminMessage) => (
                <span className="msg-received">{formatReceived(message.date)}</span>
              ),
            },
            {
              key: "from",
              header: "From",
              width: "200px",
              render: (message: AdminMessage) => (
                <span className={message.status === "New" ? "msg-from msg-from--new" : "msg-from"}>
                  {message.status === "New" ? (
                    <span className="msg-new-dot" aria-hidden="true" />
                  ) : null}
                  {message.sender}
                </span>
              ),
            },
            {
              key: "topic",
              header: "Topic",
              width: "160px",
              render: (message: AdminMessage) => message.topic,
            },
            {
              key: "message",
              header: "Message",
              render: (message: AdminMessage) => (
                <span className="msg-ellipsis">{excerpt(message.message)}</span>
              ),
            },
            {
              key: "status",
              header: "Status",
              width: "120px",
              render: (message: AdminMessage) => (
                <StatusChip tone={statusTone(message.status)}>{message.status}</StatusChip>
              ),
            },
          ]}
          rows={visible}
          rowKey={(message) => message.id}
          rowHref={(message) => messagesPageHref(searchParams, { page, id: message.id })}
          rowLabel={(message) =>
            `Open message from ${message.sender} about ${message.topic}: ${excerpt(message.message)}`
          }
          mobile={{
            primary: (message: AdminMessage) => `${message.sender} · ${message.topic}`,
            meta: (message: AdminMessage) => messagePreview(message.message),
            trailing: (message: AdminMessage) => (
              <span className="msg-trailing">
                <StatusChip tone={statusTone(message.status)}>{message.status}</StatusChip>
                <span className="msg-trailing__time">{formatReceived(message.date)}</span>
              </span>
            ),
          }}
          emptyState={
            <EmptyState
              title={messages.length === 0 ? "No messages yet" : "No messages match these filters"}
              description={
                messages.length === 0
                  ? "Messages sent through the public feedback form appear here."
                  : describeActiveFilters(query, statusFilter, selectedTopics)
              }
              icon={messages.length === 0 ? <EnvelopeIcon /> : <SearchIcon />}
              variant={messages.length === 0 ? "true-empty" : "no-matches"}
              embedded
            >
              {messages.length === 0 ? null : (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={(event) => {
                    const target = clearHref.split("?")[1] ?? "";
                    setEmptyClear((current) => ({
                      generation: current.generation + 1,
                      from: target === paramsKey ? null : paramsKey,
                      target,
                      preserveDraft: false,
                      matchFallback: false,
                      timedOut: false,
                    }));
                    if (event.detail === 0) searchInputRef.current?.focus();
                    clearAll();
                  }}
                >
                  Clear search and filters
                </Button>
              )}
            </EmptyState>
          }
        />
        {pageCount > 1 ? (
          <PaginationBar
            page={page}
            pageCount={pageCount}
            total={filtered.length}
            pageSize={pageSize}
            hrefFor={(next) => messagesPageHref(searchParams, { page: next })}
          />
        ) : null}
      </Surface>
      <MessageDetailDialog
        key={selected ? `message-${selected.id}` : "message-none"}
        message={selected}
        open={selected !== null}
        onOpenChange={(next) => {
          if (!next) closeDetail();
        }}
        onChanged={refreshMessages}
        allowCorrections={allowCorrections}
        allowEmailReplies={allowEmailReplies}
        correctionsUnavailable={correctionsUnavailable}
        repliesUnavailable={repliesUnavailable}
        isSuperAdmin={isSuperAdmin}
        senderEmail={selected ? (senderEmails[selected.id] ?? null) : null}
        canCorrectStatus={
          selected !== null &&
          canCorrectMessage({
            allowCorrections,
            isMessageLocked: selected.status === "Resolved",
            version: versions[selected.id] ?? "",
          })
        }
        version={selected ? (versions[selected.id] ?? "") : ""}
      />
    </div>
  );
}
