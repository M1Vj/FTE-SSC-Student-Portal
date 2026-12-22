"use client";

import {
  allOptions,
  optionLabel,
  DEFAULT_OPTION_LISTS,
  type SiteSettings,
} from "@/domain/site-settings";
import { formatPublicDate } from "@/lib/public-format";
import { storyTermLabel } from "@/domain/project-story-label";
import Link from "next/link";
import { DocumentActionLabel } from "../ui/document-action-label";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import type { AcademicTerm, TermDocumentRecord, TermFinanceDocument } from "@/domain/public-board";
import type {
  PublicAmount,
  PublicExpense as TermExpense,
  PublicPublication,
} from "@/domain/amount-masking";
import { DocumentViewerDialog } from "@/components/public/document-viewer-dialog";
import { usePublicPopoverMotion, usePublicPickerMotion } from "./morph-dialog";
import { usePublicCopy } from "@/components/public/public-copy";
import { fixedHostOffset } from "@/components/public/fixed-host-offset";
import {
  linkedFinanceCategoryAriaLabel,
  normalizeDocumentCategorySelection,
  parseFundsCategorySelectEvent,
  type FundsCategorySelectEventDetail,
  type FundsCategorySelection,
} from "./funds-helpers";
import { normalizeDocumentOriginalUrl } from "@/domain/document-url";
import { isWithheldDocumentUrl } from "@/domain/withheld-documents";
import { useDocumentOrigin } from "@/components/public/use-document-origin";
import {
  BUILTIN_RECORD_TYPE_SCOPES,
  canonicalDocumentScopeForCustomType,
  computeSortPopoverPosition,
  decodeCustomDocumentTypeScope,
  measureSortPopoverHeight,
  nextDocumentSortFocusIndex,
  parseDocumentDate,
  resolveEffectiveDocumentScope,
} from "./documents-library-helpers";
import { useToast } from "@/components/ui/toast";
import "@/design-system/reference-documents.css";

type TermPublication = Pick<
  PublicPublication,
  "id" | "expenses" | "records" | "reports" | "financeDocuments" | "projectDocumentLinks"
>;

type DocumentsLibraryProps = Readonly<{
  publication: TermPublication;
  term: AcademicTerm;
  alternateTerm?: Pick<AcademicTerm, "slug" | "name" | "academicYear">;
  hasMeetingUploads?: boolean;
  children?: ReactNode;
}>;

type PreviewSource = "hash" | "trigger" | null;

export type DocumentKind = "records" | "reports" | "finance";
export type DocumentHashPrefix = "records" | "reports" | "finance" | "receipts";
export type DocumentScope =
  | `type:${string}`
  | "all"
  | "financial-records"
  | "reports"
  | "executive-orders"
  | "minutes"
  | "memoranda"
  | "projects";

export type LibraryDocument = Readonly<{
  kind: DocumentKind;
  prefix: DocumentHashPrefix;
  id: string;
  title: string;
  type: string;
  storedType?: string;
  date: string;
  status: string;
  format?: string;
  amountCents?: PublicAmount;
  filePath?: string;
  transacted?: string;
  posted?: string;
}>;

export type DocumentHashSelection = Readonly<{
  kind: DocumentKind;
  prefix: DocumentHashPrefix;
  id?: string;
  scope?: DocumentScope;
}>;

export const DOCUMENT_SCOPE_OPTIONS: readonly { value: DocumentScope; label: string }[] = [
  { value: "all", label: "All documents" },
  { value: "financial-records", label: "Financial records" },
  { value: "reports", label: "Reports" },
  { value: "executive-orders", label: "Executive orders" },
  { value: "minutes", label: "Minutes" },
  { value: "memoranda", label: "Memoranda" },
  { value: "projects", label: "Projects" },
];

const scopeHashSegments: Record<DocumentScope, string> = {
  all: "records",
  "financial-records": "finance",
  reports: "reports",
  "executive-orders": "executive-orders",
  minutes: "minutes",
  memoranda: "memoranda",
  projects: "document-scope-projects",
};

function kindForScope(scope: DocumentScope): DocumentKind {
  if (scope === "financial-records") return "finance";
  if (scope === "reports") return "reports";
  return "records";
}

function scopeForKind(kind: DocumentKind): DocumentScope {
  return kind === "finance" ? "financial-records" : kind === "reports" ? "reports" : "all";
}

function prefixForScope(scope: DocumentScope): DocumentHashPrefix {
  if (scope === "financial-records") return "finance";
  if (scope === "reports") return "reports";
  return "records";
}

export function hashForDocumentScope(scope: DocumentScope): string {
  return scope.startsWith("type:") ? `#${scope}` : `#${scopeHashSegments[scope]}`;
}

export const CATEGORY_COLORS: Record<string, string> = {
  "Student support": "#0c5df4",
  "Learning facilities": "#0d38c8",
  Training: "#287fee",
  "Student services": "#45a7ed",
  "Community engagement": "#19477f",
  "Student engagement": "#1457be",
  Communications: "#78a5f7",
  Operations: "#647188",
  Total: "#0b4bc8",
};

function recordItem(
  kind: "records" | "reports",
  record: TermDocumentRecord,
  settings?: SiteSettings,
): LibraryDocument {
  return {
    kind,
    prefix: kind,
    id: record.id,
    title: record.title,
    type: optionLabel(settings, "documentTypes", record.type),
    storedType: record.type,
    date: record.date,
    status: record.status,
    format: "PDF",
    filePath: record.filePath,
  };
}

function financeDocumentItem(document: TermFinanceDocument): LibraryDocument {
  return {
    kind: "finance",
    prefix: "finance",
    id: document.id,
    title: document.title,
    type: "Finance document",
    date: document.date,
    status: document.status,
    format: document.format,
    filePath: document.filePath,
  };
}

function receiptItem(expense: TermExpense, settings?: SiteSettings): LibraryDocument {
  return {
    kind: "finance",
    prefix: "receipts",
    id: expense.receipt,
    title: expense.description,
    type: optionLabel(settings, "financeCategories", expense.category),
    storedType: expense.category,
    date: expense.posted,
    status: expense.status,
    format: "PDF",
    amountCents: expense.amountCents,
    filePath: expense.filePath,
    transacted: expense.transacted,
    posted: expense.posted,
  };
}

export function libraryItemsForPublication(
  publication: TermPublication,
  settings?: SiteSettings,
): readonly LibraryDocument[] {
  return [
    ...publication.records.map((record) => recordItem("records", record, settings)),
    ...publication.reports.map((report) => recordItem("reports", report, settings)),
    ...publication.financeDocuments.map(financeDocumentItem),
    ...publication.expenses.map((expense) => receiptItem(expense, settings)),
  ];
}

export type DocumentSort =
  "date-desc" | "date-asc" | "title-asc" | "title-desc" | "type-asc" | "newest" | "oldest" | "type";

export const sortOptions: readonly {
  value: DocumentSort;
  dataSort: string;
  label: string;
  shortLabel: string;
  description: string;
  icon: string;
}[] = [
  {
    value: "date-desc",
    dataSort: "date-desc",
    label: "Newest first",
    shortLabel: "Newest",
    description: "Most recent publication date",
    icon: "↓",
  },
  {
    value: "date-asc",
    dataSort: "date-asc",
    label: "Oldest first",
    shortLabel: "Oldest",
    description: "Earliest publication date",
    icon: "↑",
  },
  {
    value: "title-asc",
    dataSort: "title-asc",
    label: "Alphabetical",
    shortLabel: "A–Z",
    description: "Title A–Z",
    icon: "A",
  },
  {
    value: "title-desc",
    dataSort: "title-desc",
    label: "Reverse alphabetical",
    shortLabel: "Z–A",
    description: "Title Z–A",
    icon: "Z",
  },
  {
    value: "type-asc",
    dataSort: "type-asc",
    label: "Document type",
    shortLabel: "Type",
    description: "Group similar records together",
    icon: "T",
  },
];

function termStartYear(term?: Pick<AcademicTerm, "startsOn">): number | undefined {
  const match = term?.startsOn.match(/^(\d{4})-\d{2}-\d{2}$/);
  if (!match) return undefined;
  const iso = match[0];
  const parsed = new Date(`${iso}T00:00:00Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== iso) {
    return undefined;
  }
  return Number(match[1]);
}

export function sortLibraryDocuments(
  items: readonly LibraryDocument[],
  sort: DocumentSort,
  term?: Pick<AcademicTerm, "startsOn">,
): LibraryDocument[] {
  const startYear = termStartYear(term);
  return [...items].sort((left, right) => {
    const leftDate = parseDocumentDate(left.date, startYear);
    const rightDate = parseDocumentDate(right.date, startYear);
    const order =
      sort === "oldest" || sort === "date-asc"
        ? leftDate - rightDate || left.title.localeCompare(right.title)
        : sort === "title-asc"
          ? left.title.localeCompare(right.title) || rightDate - leftDate
          : sort === "title-desc"
            ? right.title.localeCompare(left.title) || rightDate - leftDate
            : sort === "type" || sort === "type-asc"
              ? left.type.localeCompare(right.type) ||
                rightDate - leftDate ||
                left.title.localeCompare(right.title)
              : rightDate - leftDate || left.title.localeCompare(right.title);
    return order || left.id.localeCompare(right.id) || left.prefix.localeCompare(right.prefix);
  });
}

export function documentItemsForView(
  items: readonly LibraryDocument[],
  query: string,
  scope: DocumentScope,
): readonly LibraryDocument[] {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const customType = scope.startsWith("type:") ? decodeCustomDocumentTypeScope(scope) : null;
  return items.filter((item) => {
    const matchesScope =
      scope === "all" ||
      (scope === "financial-records" && item.kind === "finance") ||
      (scope === "reports" && item.kind === "reports") ||
      (scope === "executive-orders" && (item.storedType ?? item.type) === "Executive Order") ||
      (scope === "minutes" && (item.storedType ?? item.type) === "Minutes") ||
      (scope === "memoranda" && (item.storedType ?? item.type) === "Memorandum") ||
      (scope === "projects" && (item.storedType ?? item.type) === "Project") ||
      (customType !== null &&
        item.kind === "records" &&
        (item.storedType ?? item.type) === customType);
    if (!matchesScope) return false;
    if (!normalizedQuery) return true;
    return `${item.id} ${item.title} ${item.type}`.toLocaleLowerCase().includes(normalizedQuery);
  });
}

function kindForPrefix(prefix: DocumentHashPrefix): DocumentKind {
  return prefix === "receipts" || prefix === "finance" ? "finance" : prefix;
}

function isDocumentHashPrefix(value: unknown): value is DocumentHashPrefix {
  return value === "records" || value === "reports" || value === "finance" || value === "receipts";
}

export function parseDocumentHash(value: string): DocumentHashSelection | null {
  const hash = value.startsWith("#") ? value.slice(1) : value;
  if (hash.startsWith("type:")) {
    const decoded = decodeCustomDocumentTypeScope(hash);
    if (!decoded) return null;
    const scope = canonicalDocumentScopeForCustomType(decoded) as DocumentScope;
    return { kind: kindForScope(scope), prefix: prefixForScope(scope), scope };
  }
  const extraScope = DOCUMENT_SCOPE_OPTIONS.find(
    (option) => scopeHashSegments[option.value] === hash,
  )?.value;
  const scope = hash === "receipts" ? "financial-records" : extraScope;
  if (scope) {
    return {
      kind: kindForScope(scope),
      prefix: prefixForScope(scope),
      scope,
    };
  }

  const match = /^(records|reports|finance|receipts)(?:-(.*))?$/u.exec(hash);
  if (!match) return null;

  const rawPrefix: unknown = match[1];
  if (!isDocumentHashPrefix(rawPrefix)) return null;
  const prefix = rawPrefix;
  try {
    const id = decodeURIComponent(match[2]);
    return id
      ? { kind: kindForPrefix(prefix), prefix, id }
      : {
          kind: kindForPrefix(prefix),
          prefix,
          scope:
            prefix === "reports" ? "reports" : prefix === "records" ? "all" : "financial-records",
        };
  } catch {
    return null;
  }
}

export function hashAfterClearingSelection(
  currentHash: string,
  scope: DocumentScope,
): string | null {
  const parsed = parseDocumentHash(currentHash);
  return parsed?.id ? hashForDocumentScope(scope) : null;
}

export function resolveDocumentHashSelection(
  publication: TermPublication,
  hash: string,
  settings?: SiteSettings,
): LibraryDocument | null {
  const selection = parseDocumentHash(hash);
  if (!selection?.id) return null;
  return (
    libraryItemsForPublication(publication, settings).find(
      (item) =>
        item.kind === selection.kind &&
        item.prefix === selection.prefix &&
        item.id === selection.id,
    ) ?? null
  );
}

function itemAnchor(item: Pick<LibraryDocument, "prefix" | "id">): string {
  return `${item.prefix}-${encodeURIComponent(item.id)}`;
}

export function documentShareUrl(
  href: string,
  termSlug: string,
  item: Pick<LibraryDocument, "prefix" | "id">,
): string {
  const url = new URL(href);
  url.searchParams.set("term", termSlug);
  url.hash = itemAnchor(item);
  return url.href;
}

function availableFilePath(
  filePath: string | undefined,
  currentOrigin?: string,
): string | undefined {
  return normalizeDocumentOriginalUrl(filePath, currentOrigin) ?? undefined;
}

function formatMoney(cents: PublicAmount | null | undefined): string {
  return cents?.accessible ?? cents?.text ?? "";
}

export function getLinkedDocumentsForCategory(
  publication: TermPublication,
  category: FundsCategorySelection | string | null,
): Set<string> {
  const selection = normalizeDocumentCategorySelection(category);
  if (!selection) return new Set();
  const matchingReceipts = new Set(
    publication.expenses
      .filter((e) => selection.scope === "all" || e.category === selection.category)
      .map((e) => e.receipt),
  );

  const linkedIds = new Set<string>();
  for (const r of matchingReceipts) {
    linkedIds.add(r);
  }

  for (const { receipts, documentIds } of publication.projectDocumentLinks) {
    if (receipts.some((receipt) => matchingReceipts.has(receipt))) {
      for (const id of documentIds) linkedIds.add(id);
    }
  }

  return linkedIds;
}

/** Marks the first match of the search inside a title. */
export function titleMatch(title: string, query: string): readonly [string, string, string] | null {
  const needle = query.trim().toLocaleLowerCase();
  if (needle.length < 2) return null;
  const at = title.toLocaleLowerCase().indexOf(needle);
  if (at < 0) return null;
  const end = at + needle.length;
  return [title.slice(0, at), title.slice(at, end), title.slice(end)];
}

/** A page with a folded corner that names the published file format, when it is one word. */
function DocumentMark({ format }: { format: string }) {
  const label = format.trim().toUpperCase();
  const short = /^[A-Z0-9]{2,4}$/u.test(label) ? label : null;
  return (
    <svg
      className="document-mark"
      data-format={short ?? undefined}
      viewBox="0 0 32 38"
      width="32"
      height="38"
      fill="none"
      aria-hidden="true"
    >
      <path
        className="document-mark-page"
        d="M4 1.500h16.500L28 9v24.500a3 3 0 0 1-3 3H4a3 3 0 0 1-3-3v-29a3 3 0 0 1 3-3Z"
      />
      <path className="document-mark-fold" d="M20.5 1.500V6a3 3 0 0 0 3 3H28" />
      {short ? (
        <text className="document-mark-format" x="14.5" y="26.5" textAnchor="middle">
          {short}
        </text>
      ) : (
        <path className="document-mark-lines" d="M7.5 17h14M7.5 22.500h14M7.5 28h8" />
      )}
    </svg>
  );
}

function DocumentRow({
  item,
  query,
  selected,
  isLinked,
  linkColor,
  financeLinkLabel,
  flashed,
  currentOrigin,
  onPreview,
  rowRef,
}: {
  item: LibraryDocument;
  query: string;
  selected: boolean;
  isLinked: boolean;
  linkColor?: string;
  financeLinkLabel?: string | null;
  flashed: boolean;
  currentOrigin?: string;
  onPreview: (item: LibraryDocument) => void;
  rowRef: (element: HTMLElement | null) => void;
}) {
  const safeFilePath = availableFilePath(item.filePath, currentOrigin);
  const match = titleMatch(item.title, query);
  const linkedLabel = financeLinkLabel || "Linked to finance";
  return (
    <article
      id={itemAnchor(item)}
      className={`record-row public-document-library-row${selected ? " is-selected spotlight" : ""}${isLinked ? " linked" : ""}${flashed ? " public-document-flash" : ""}`}
      data-public-document="true"
      data-document-kind={item.kind}
      data-document-reference={item.prefix === "receipts" ? "receipt" : item.prefix}
      data-document-id={item.id}
      data-document-status={item.status.toLocaleLowerCase()}
      data-document-file={
        isWithheldDocumentUrl(item.filePath, currentOrigin)
          ? "withheld"
          : safeFilePath
            ? "available"
            : "metadata-only"
      }
      data-selected={selected ? "true" : undefined}
      data-doc-title={item.title}
      style={{ "--link-color": linkColor } as CSSProperties}
      tabIndex={-1}
      ref={rowRef}
    >
      <DocumentMark format={item.format ?? ""} />
      <div className="record-copy public-document-library-row-copy">
        <div className="record-title">
          <strong title={item.title}>
            {match ? (
              <>
                {match[0]}
                <mark>{match[1]}</mark>
                {match[2]}
              </>
            ) : (
              item.title
            )}
          </strong>
          {isLinked ? (
            <span className="linked-mark" role="img" title={linkedLabel} aria-label={linkedLabel}>
              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path
                  d="M9.5 14.5 14.5 9.5M8.2 17.6 6.4 19.4a3.4 3.4 0 0 1-4.8-4.8l3.5-3.5a3.4 3.4 0 0 1 4.8 0M15.8 6.4l1.8-1.8a3.4 3.4 0 1 1 4.8 4.8l-3.5 3.5a3.4 3.4 0 0 1-4.8 0"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
              </svg>
            </span>
          ) : null}
        </div>
        <p className="record-meta sr-only">
          {[
            item.type,
            formatPublicDate(item.date),
            item.format,
            item.amountCents !== undefined ? formatMoney(item.amountCents) : undefined,
            item.status,
          ]
            .filter(Boolean)
            .join(" ")}
        </p>
      </div>
      <span className="record-type public-document-library-row-type">{item.type}</span>
      <time className="record-date public-document-library-row-date">
        {formatPublicDate(item.date)}
      </time>
      <button
        type="button"
        className="record-open public-document-library-row-action ds-button ds-button--quiet public-document-action"
        data-arrow
        data-title={item.title}
        data-type={item.type}
        onClick={() => onPreview(item)}
        aria-label={`View document for ${item.title}`}
      >
        <DocumentActionLabel />
      </button>
    </article>
  );
}

const subscribeToHydration = () => () => undefined;
const getHydratedSnapshot = () => true;
const getServerHydrationSnapshot = () => false;

export function DocumentsLibrary({
  publication,
  term,
  alternateTerm,
  hasMeetingUploads = false,
  children,
}: DocumentsLibraryProps) {
  const settings = usePublicCopy();
  const showToast = useToast();
  const currentOrigin = useDocumentOrigin();
  const [scope, setScope] = useState<DocumentScope>("all");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<DocumentSort>("date-desc");
  const [sortOpen, setSortOpen] = useState(false);
  const mounted = useSyncExternalStore(
    subscribeToHydration,
    getHydratedSnapshot,
    getServerHydrationSnapshot,
  );

  const sortRef = useRef<HTMLDivElement>(null);
  const sortTriggerRef = useRef<HTMLButtonElement>(null);
  const sortInitialFocusRef = useRef<"active" | "last">("active");
  const updateSortPopoverPosition = useCallback(() => {
    const trigger = sortTriggerRef.current;
    const popover = sortRef.current;
    if (!trigger || !popover) return;
    const hostOffset = fixedHostOffset(popover);
    const position = computeSortPopoverPosition({
      triggerRect: trigger.getBoundingClientRect(),
      hostOffset,
      viewport: { width: window.innerWidth, height: window.innerHeight },
      popoverHeight: measureSortPopoverHeight(popover),
    });
    popover.style.position = "fixed";
    popover.style.top = `${position.top}px`;
    popover.style.left = `${position.left}px`;
    popover.style.maxHeight = `${position.maxHeight}px`;
    popover.style.overflowY = "auto";
  }, []);
  useLayoutEffect(() => {
    if (!sortOpen) return;
    if (sortRef.current) sortRef.current.hidden = false;
    updateSortPopoverPosition();
  }, [sortOpen, updateSortPopoverPosition]);
  usePublicPopoverMotion(sortRef, sortTriggerRef, sortOpen);
  const searchRef = useRef<HTMLInputElement>(null);
  const emptyRecoveryRef = useRef<HTMLParagraphElement>(null);
  const meetingUploadsRef = useRef<HTMLDivElement>(null);
  const [showEmptyRecovery, setShowEmptyRecovery] = useState(false);
  const scopeTriggerRef = useRef<HTMLSelectElement>(null);
  usePublicPickerMotion(scopeTriggerRef);
  const listRef = useRef<HTMLDivElement>(null);
  const publicationKeyRef = useRef(`${publication.id}:${term.slug}`);
  const [selection, setSelection] = useState<LibraryDocument | null>(null);
  const [selectedDocument, setSelectedDocument] = useState<LibraryDocument | null>(null);
  const copyLinkKey = selectedDocument
    ? JSON.stringify([term.slug, selectedDocument.prefix, selectedDocument.id])
    : null;
  const copyContextVersionRef = useRef(0);
  // Clipboard writes cannot be cancelled. Invalidate their later UI and URL
  // feedback whenever the committed viewer context changes or unmounts.
  useLayoutEffect(() => {
    copyContextVersionRef.current += 1;
    return () => {
      copyContextVersionRef.current += 1;
    };
  }, [copyLinkKey]);
  const [previewSource, setPreviewSource] = useState<PreviewSource>(null);
  const [missingHashSelection, setMissingHashSelection] = useState(false);
  const [financeCategory, setFinanceCategory] = useState<FundsCategorySelection | null>(null);
  const [clearLeaving, setClearLeaving] = useState(false);
  const clearTimerRef = useRef<number | null>(null);
  const selectionUserInitiatedRef = useRef(false);
  const [linkPulse, setLinkPulse] = useState(false);
  const [highlightAnchor, setHighlightAnchor] = useState<string | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const rowRefs = useRef<Record<string, HTMLElement | null>>({});
  const reorderFocusRef = useRef<HTMLElement | null>(null);

  const items = useMemo(
    () => libraryItemsForPublication(publication, settings),
    [publication, settings],
  );
  const documentScopes = useMemo(() => {
    const fixedTypes: Record<string, string> = {
      "executive-orders": "Executive Order",
      minutes: "Minutes",
      memoranda: "Memorandum",
    };
    const options = allOptions(settings, "documentTypes");
    const fixed = DOCUMENT_SCOPE_OPTIONS.flatMap((option) => {
      const value = fixedTypes[option.value];
      if (!value) return [option];
      const stored = options.find((item) => item.value === value);
      if (!stored && !publication.records.some((record) => record.type === value)) return [];
      const defaultLabel = DEFAULT_OPTION_LISTS.documentTypes.find(
        (item) => item.value === value,
      )?.label;
      return [
        { ...option, label: stored && stored.label !== defaultLabel ? stored.label : option.label },
      ];
    });
    const custom = options
      .filter(
        (option) =>
          !Object.values(fixedTypes).includes(option.value) &&
          option.value !== "Project" &&
          publication.records.some((record) => record.type === option.value),
      )
      .map((option) => ({
        value: `type:${encodeURIComponent(option.value)}` as DocumentScope,
        label: option.label,
      }));
    return [...fixed, ...custom];
  }, [publication, settings]);
  const activeCustomRecordScope = useMemo(() => {
    const decoded = decodeCustomDocumentTypeScope(scope);
    if (!decoded || BUILTIN_RECORD_TYPE_SCOPES.has(decoded)) return null;
    const canonical = canonicalDocumentScopeForCustomType(decoded) as DocumentScope;
    if (documentScopes.some((option) => option.value === canonical)) return null;
    if (!publication.records.some((record) => record.type === decoded)) return null;
    return {
      value: canonical,
      label: optionLabel(settings, "documentTypes", decoded),
    };
  }, [scope, documentScopes, publication.records, settings]);
  const selectableScopes = useMemo(
    () => (activeCustomRecordScope ? [...documentScopes, activeCustomRecordScope] : documentScopes),
    [documentScopes, activeCustomRecordScope],
  );
  const effectiveScope = useMemo(
    () => resolveEffectiveDocumentScope(scope, selectableScopes, "all"),
    [scope, selectableScopes],
  );
  const scopedItems = useMemo(
    () => documentItemsForView(items, "", effectiveScope),
    [items, effectiveScope],
  );
  const activeItems = useMemo(
    () => sortLibraryDocuments(scopedItems, sort, term),
    [scopedItems, sort, term],
  );

  const activeCategoryColor = useMemo(() => {
    if (financeCategory === null) return "#9aa8ba";
    if (financeCategory.scope === "all") return CATEGORY_COLORS.Total;
    return financeCategory.category !== "Total" &&
      Object.prototype.hasOwnProperty.call(CATEGORY_COLORS, financeCategory.category)
      ? CATEGORY_COLORS[financeCategory.category]
      : "#0c5df4";
  }, [financeCategory]);
  const activeFinanceLinkLabel = useMemo(() => {
    if (financeCategory === null) return null;
    const categoryLabel =
      financeCategory.scope === "all"
        ? "Total"
        : optionLabel(settings, "financeCategories", financeCategory.category);
    return linkedFinanceCategoryAriaLabel(financeCategory, categoryLabel);
  }, [financeCategory, settings]);

  const linkedDocumentIds = useMemo(
    () => getLinkedDocumentsForCategory(publication, financeCategory),
    [publication, financeCategory],
  );
  const isLinkedDocument = (item: LibraryDocument) =>
    financeCategory !== null && linkedDocumentIds.has(item.id);
  const isSelectedDocument = (item: LibraryDocument) =>
    selection?.prefix === item.prefix && selection.id === item.id;
  const filteredItems = useMemo(
    () => documentItemsForView(activeItems, query, "all"),
    [activeItems, query],
  );
  const filteredAnchorSet = useMemo(
    () => new Set(filteredItems.map((visible) => itemAnchor(visible))),
    [filteredItems],
  );
  const hiddenAnchorItems = useMemo(
    () => activeItems.filter((item) => !filteredAnchorSet.has(itemAnchor(item))),
    [activeItems, filteredAnchorSet],
  );
  const emptyMessage =
    filteredItems.length > 0
      ? null
      : items.length === 0
        ? "No documents in this list for the selected semester yet."
        : "No matching documents. Try another search or filter.";
  const orderedItems = [...filteredItems].sort(
    (left, right) =>
      Number(isLinkedDocument(right) || isSelectedDocument(right)) -
      Number(isLinkedDocument(left) || isSelectedDocument(left)),
  );
  const selectedCount =
    financeCategory !== null ? items.filter(isLinkedDocument).length : selection ? 1 : 0;
  const shownSelectedCount = filteredItems.filter(
    (item) => isLinkedDocument(item) || isSelectedDocument(item),
  ).length;

  useLayoutEffect(() => {
    const focused = reorderFocusRef.current;
    reorderFocusRef.current = null;
    if (focused?.isConnected) focused.focus({ preventScroll: true });
  }, [financeCategory, selection]);

  const currentSortOption = useMemo(
    () =>
      sortOptions.find(
        (option) =>
          option.value === sort ||
          (sort === "newest" && option.dataSort === "date-desc") ||
          (sort === "oldest" && option.dataSort === "date-asc") ||
          (sort === "type" && option.dataSort === "type-asc"),
      ) ?? sortOptions[0],
    [sort],
  );

  const resetLibrary = useCallback(() => {
    if (clearTimerRef.current !== null) {
      window.clearTimeout(clearTimerRef.current);
      clearTimerRef.current = null;
    }
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = null;
    }
    setScope("all");
    setQuery("");
    setSelection(null);
    setSelectedDocument(null);
    setPreviewSource(null);
    setMissingHashSelection(false);
    setShowEmptyRecovery(false);
    setFinanceCategory(null);
    setClearLeaving(false);
    setHighlightAnchor(null);
    setSortOpen(false);
    setLinkPulse(false);
  }, []);

  const activateScope = useCallback((nextScope: DocumentScope, focus = false) => {
    setScope(nextScope);
    setSelection(null);
    setSelectedDocument(null);
    setPreviewSource(null);
    setMissingHashSelection(false);
    window.history.replaceState(
      window.history.state,
      "",
      `${window.location.pathname}${window.location.search}${hashForDocumentScope(nextScope)}`,
    );
    if (focus) {
      window.requestAnimationFrame(() => scopeTriggerRef.current?.focus({ preventScroll: true }));
    }
  }, []);

  useLayoutEffect(() => {
    if (showEmptyRecovery) emptyRecoveryRef.current?.focus();
  }, [showEmptyRecovery]);

  const flashDocumentRow = useCallback((item: LibraryDocument) => {
    const anchor = itemAnchor(item);
    if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
    setHighlightAnchor(anchor);
    highlightTimerRef.current = window.setTimeout(() => {
      highlightTimerRef.current = null;
      setHighlightAnchor((current) => (current === anchor ? null : current));
    }, 1600);
  }, []);

  const copyDocumentLink = useCallback(
    async (item: LibraryDocument) => {
      const contextVersion = copyContextVersionRef.current;
      const startUrl = window.location.href;
      const isCurrent = () =>
        contextVersion === copyContextVersionRef.current && window.location.href === startUrl;
      const deepLink = documentShareUrl(startUrl, term.slug, item);
      try {
        await navigator.clipboard.writeText(deepLink);
        if (isCurrent()) showToast("Document link copied.");
        return true;
      } catch {
        if (!isCurrent()) return false;
        // Only a failed copy changes the URL, so the existing manual-copy
        // guidance points at this document without adding a history entry.
        window.history.replaceState(window.history.state, "", deepLink);
        showToast("Could not copy. You can copy the link from your address bar.");
        return false;
      }
    },
    [showToast, term.slug],
  );

  const syncFromHash = useCallback(
    (preserveSelection = false) => {
      if (typeof window === "undefined") return;
      const parsed = parseDocumentHash(window.location.hash);
      if (!parsed) {
        if (!preserveSelection) {
          setSelectedDocument(null);
          setPreviewSource(null);
          setMissingHashSelection(false);
          setShowEmptyRecovery(false);
          setSelection(null);
          setSortOpen(false);
        }
        return;
      }
      if (parsed.id) setShowEmptyRecovery(false);

      const item = resolveDocumentHashSelection(publication, window.location.hash, settings);
      setScope(item ? "all" : (parsed.scope ?? scopeForKind(parsed.kind)));
      setQuery("");
      setSelection((current) =>
        item?.kind === "finance"
          ? item
          : preserveSelection && !parsed.id && parsed.scope === "all"
            ? current
            : null,
      );
      setFinanceCategory(null);
      setSortOpen(false);
      if (clearTimerRef.current !== null) {
        window.clearTimeout(clearTimerRef.current);
        clearTimerRef.current = null;
      }
      setClearLeaving(false);
      // Fixture-truth (FR-2026-08-001.pdf exists): hash deep-links to records or
      // reports auto-open the viewer; trigger click opens it for finance items.
      setSelectedDocument(item && item.kind !== "finance" ? item : null);
      setPreviewSource(item && item.kind !== "finance" ? "hash" : null);
      setMissingHashSelection(Boolean(parsed.id && !item));

      if (item && item.kind === "finance") {
        window.dispatchEvent(new CustomEvent("fte-ssc:selection-clear"));
        flashDocumentRow(item);
        window.history.replaceState(
          window.history.state,
          "",
          `${window.location.pathname}${window.location.search}${hashForDocumentScope("all")}`,
        );
      }
    },
    [publication, settings, flashDocumentRow],
  );

  useEffect(() => {
    const publicationKey = `${publication.id}:${term.slug}`;
    const syncFromHashUserInitiated = (event: Event) => {
      if (
        event instanceof HashChangeEvent &&
        event.newURL &&
        new URL(event.newURL).hash !== window.location.hash
      )
        return;
      selectionUserInitiatedRef.current = true;
      syncFromHash();
    };
    const syncFromSectionLanding = () => syncFromHash(true);
    let initialSyncFrame: number | undefined = window.requestAnimationFrame(() => {
      initialSyncFrame = undefined;
      if (publicationKeyRef.current !== publicationKey) {
        publicationKeyRef.current = publicationKey;
        resetLibrary();
      }
      syncFromHash(true);
    });
    window.addEventListener("hashchange", syncFromHashUserInitiated);
    window.addEventListener("popstate", syncFromHashUserInitiated);
    window.addEventListener("public-section-landed", syncFromSectionLanding);
    return () => {
      if (initialSyncFrame !== undefined) window.cancelAnimationFrame(initialSyncFrame);
      window.removeEventListener("hashchange", syncFromHashUserInitiated);
      window.removeEventListener("popstate", syncFromHashUserInitiated);
      window.removeEventListener("public-section-landed", syncFromSectionLanding);
    };
  }, [publication.id, term.slug, syncFromHash, resetLibrary]);

  useLayoutEffect(() => {
    if (listRef.current) listRef.current.scrollTop = 0;
  }, [query, effectiveScope, sort, financeCategory, selection]);

  const showClearSelection = financeCategory !== null || selection !== null || clearLeaving;

  const clearFinanceSelection = useCallback(() => {
    if ((financeCategory === null && selection === null) || clearLeaving) return;
    const finishClear = () => {
      if (document.activeElement?.classList.contains("public-documents-clear-selection")) {
        listRef.current?.focus({ preventScroll: true });
      }
      reorderFocusRef.current =
        document.activeElement instanceof HTMLElement &&
        listRef.current?.contains(document.activeElement)
          ? document.activeElement
          : null;
      setFinanceCategory(null);
      setSelection(null);
      setClearLeaving(false);
      window.dispatchEvent(new CustomEvent("fte-ssc:selection-clear"));
    };
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      finishClear();
      return;
    }
    setClearLeaving(true);
    if (clearTimerRef.current !== null) window.clearTimeout(clearTimerRef.current);
    clearTimerRef.current = window.setTimeout(() => {
      clearTimerRef.current = null;
      finishClear();
    }, 190);
  }, [financeCategory, selection, clearLeaving]);

  useEffect(
    () => () => {
      if (clearTimerRef.current !== null) window.clearTimeout(clearTimerRef.current);
    },
    [],
  );

  useEffect(() => {
    let pulseTimer: ReturnType<typeof setTimeout> | undefined;
    const handleCategorySelect = (event: Event) => {
      const customEvent = event as CustomEvent<FundsCategorySelectEventDetail>;
      const parsed = parseFundsCategorySelectEvent(customEvent.detail);
      if (parsed) {
        reorderFocusRef.current =
          document.activeElement instanceof HTMLElement &&
          listRef.current?.contains(document.activeElement)
            ? document.activeElement
            : null;
        setSelection(null);
        setMissingHashSelection(false);
        setShowEmptyRecovery(false);
        if (parsed.previewDocuments) {
          setQuery("");
          setScope("all");
        }
        if (clearTimerRef.current !== null) {
          window.clearTimeout(clearTimerRef.current);
          clearTimerRef.current = null;
        }
        setClearLeaving(false);
        setFinanceCategory(parsed.selection);
        setLinkPulse(true);
        clearTimeout(pulseTimer);
        pulseTimer = setTimeout(() => setLinkPulse(false), 520);
      }
    };
    const handleCategoryClear = () => setFinanceCategory(null);
    window.addEventListener("fte-ssc:category-select", handleCategorySelect);
    window.addEventListener("fte-ssc:category-clear", handleCategoryClear);
    return () => {
      window.removeEventListener("fte-ssc:category-clear", handleCategoryClear);
      window.removeEventListener("fte-ssc:category-select", handleCategorySelect);
      clearTimeout(pulseTimer);
    };
  }, []);

  useEffect(() => {
    if (!highlightAnchor && !missingHashSelection) return;
    const target = document.getElementById(highlightAnchor ?? "document-unavailable");
    if (!(target instanceof HTMLElement)) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const frame = window.requestAnimationFrame(() => {
      const userInitiated = selectionUserInitiatedRef.current;
      selectionUserInitiatedRef.current = false;
      // The unavailable-document recovery message always takes focus (direct
      // arrival and in-page navigation alike); highlighted rows scroll and
      // take focus only on user-initiated navigation.
      const isRecovery = !highlightAnchor && missingHashSelection;
      if (!userInitiated && !isRecovery) return;
      target.scrollIntoView({ block: "center", behavior: reducedMotion ? "auto" : "smooth" });
      target.focus({ preventScroll: true });
    });
    const cancelPendingScroll = () => {
      selectionUserInitiatedRef.current = false;
    };
    window.addEventListener("wheel", cancelPendingScroll, { capture: true, passive: true });
    window.addEventListener("touchstart", cancelPendingScroll, { capture: true, passive: true });
    window.addEventListener("keydown", cancelPendingScroll, true);
    window.addEventListener("pointerdown", cancelPendingScroll, { capture: true });
    return () => {
      window.cancelAnimationFrame(frame);
      selectionUserInitiatedRef.current = false;
      window.removeEventListener("wheel", cancelPendingScroll, true);
      window.removeEventListener("touchstart", cancelPendingScroll, true);
      window.removeEventListener("keydown", cancelPendingScroll, true);
      window.removeEventListener("pointerdown", cancelPendingScroll, true);
    };
  }, [highlightAnchor, missingHashSelection]);

  useEffect(() => {
    if (!sortOpen) return;
    const frame = window.requestAnimationFrame(() => {
      updateSortPopoverPosition();
      const target =
        sortInitialFocusRef.current === "last"
          ? sortRef.current?.querySelector<HTMLButtonElement>(".sort-option:last-of-type")
          : sortRef.current?.querySelector<HTMLButtonElement>(".sort-option.active");
      sortInitialFocusRef.current = "active";
      target?.focus({ preventScroll: true });
    });
    window.addEventListener("resize", updateSortPopoverPosition, { passive: true });
    window.addEventListener("scroll", updateSortPopoverPosition, { passive: true, capture: true });
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", updateSortPopoverPosition);
      window.removeEventListener("scroll", updateSortPopoverPosition, { capture: true });
    };
  }, [sortOpen, updateSortPopoverPosition]);

  useEffect(() => {
    if (!sortOpen) return;
    const isInsideSortControl = (target: EventTarget | null) =>
      target instanceof Node &&
      (Boolean(sortRef.current?.contains(target)) ||
        Boolean(sortTriggerRef.current?.contains(target)));
    const dismiss = (event: PointerEvent) => {
      if (!isInsideSortControl(event.target)) {
        setSortOpen(false);
      }
    };
    const dismissOnFocusOutside = (event: FocusEvent) => {
      if (!isInsideSortControl(event.target)) {
        setSortOpen(false);
      }
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setSortOpen(false);
      sortTriggerRef.current?.focus({ preventScroll: true });
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismissOnFocusOutside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismissOnFocusOutside);
      document.removeEventListener("keydown", escape);
    };
  }, [sortOpen]);

  const preview = selectedDocument;

  const focusRow = useCallback((item: LibraryDocument, afterDialog = false) => {
    const rowId = itemAnchor(item);
    const focus = () => rowRefs.current[rowId]?.focus({ preventScroll: true });
    if (afterDialog) {
      window.requestAnimationFrame(() => window.requestAnimationFrame(focus));
    } else {
      window.requestAnimationFrame(focus);
    }
  }, []);

  const clearSelection = useCallback(() => {
    setSelection(null);
    if (typeof window === "undefined") return;
    const nextHash = hashAfterClearingSelection(window.location.hash, effectiveScope);
    if (!nextHash) return;
    window.history.replaceState(
      window.history.state,
      "",
      `${window.location.pathname}${window.location.search}${nextHash}`,
    );
  }, [effectiveScope]);

  useEffect(
    () => () => {
      if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
    },
    [],
  );
  const previewItem = useCallback(
    (item: LibraryDocument) => {
      if (selection && (selection.prefix !== item.prefix || selection.id !== item.id)) {
        clearSelection();
      }
      setSelectedDocument(item);
      setPreviewSource("trigger");
    },
    [clearSelection, selection],
  );

  const handleSortKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key === "Tab") {
      setSortOpen(false);
      sortTriggerRef.current?.focus({ preventScroll: true });
      return;
    }
    const nextIndex = nextDocumentSortFocusIndex(event.key, index, sortOptions.length);
    if (nextIndex === null) return;
    event.preventDefault();
    const buttons = sortRef.current?.querySelectorAll<HTMLButtonElement>(".sort-option");
    buttons?.[nextIndex]?.focus({ preventScroll: true });
  };

  return (
    <section
      id="documents"
      className={`public-section public-documents-section documents-section${linkPulse ? " link-pulse" : ""}`}
      data-term={term.slug}
      data-chapter-theme="light"
      aria-labelledby="documents-title"
    >
      <div className="docs-section-head public-documents-heading">
        <div>
          <h2 id="documents-title">{settings.documentsTitle}</h2>
          <p>{settings.documentsSubtitle}</p>
        </div>
      </div>

      <div className="documents public-documents-panel">
        <div className="docs-tools public-documents-filters">
          <div className="field search-field public-documents-search-field">
            <label htmlFor="public-documents-search">Search documents</label>
            <svg
              className="public-documents-search-icon"
              aria-hidden="true"
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            >
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.8-3.8" />
            </svg>
            <input
              id="public-documents-search"
              ref={searchRef}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search documents"
            />
          </div>
          <div className="field scope-field public-documents-type-field">
            <label htmlFor="public-documents-scope">Filter documents</label>
            <select
              id="public-documents-scope"
              ref={scopeTriggerRef}
              value={effectiveScope}
              onChange={(event) => activateScope(event.target.value as DocumentScope)}
            >
              {selectableScopes.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          <div className="public-documents-sort">
            <button
              ref={sortTriggerRef}
              id="docSortTrigger"
              type="button"
              className="sort-trigger public-documents-sort-trigger"
              aria-haspopup="menu"
              aria-expanded={sortOpen}
              aria-controls="docSortPopover"
              aria-label={`Arrange documents: ${currentSortOption.label}`}
              onClick={() => {
                sortInitialFocusRef.current = "active";
                setSortOpen((open) => !open);
              }}
              onKeyDown={(event) => {
                if (!sortOpen && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
                  event.preventDefault();
                  sortInitialFocusRef.current = event.key === "ArrowUp" ? "last" : "active";
                  setSortOpen(true);
                }
              }}
            >
              <span className="sort-copy">
                <span className="sort-icon" aria-hidden="true">
                  <svg viewBox="0 0 20 20" fill="none">
                    <path
                      d="M6 4v11m0 0-3-3m3 3 3-3M14 16V5m0 0-3 3m3-3 3 3"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>
                <span className="sort-current" id="docSortLabel">
                  {currentSortOption.shortLabel}
                </span>
              </span>
              <span className="sort-caret" aria-hidden="true">
                ⌄
              </span>
            </button>
            {mounted && typeof document !== "undefined"
              ? createPortal(
                  <div
                    id="docSortPopover"
                    ref={sortRef}
                    className={`sort-popover public-documents-sort-menu${sortOpen ? " show" : ""}`}
                    role="menu"
                    aria-label="Arrange documents"
                    aria-hidden={!sortOpen}
                    inert={!sortOpen}
                  >
                    <div className="sort-popover-head">Arrange documents</div>
                    {sortOptions.map((option, index) => {
                      const isActive =
                        sort === option.value ||
                        (sort === "date-desc" && option.dataSort === "date-desc") ||
                        (sort === "newest" && option.dataSort === "date-desc") ||
                        (sort === "oldest" && option.dataSort === "date-asc") ||
                        (sort === "type" && option.dataSort === "type-asc");
                      return (
                        <button
                          key={option.value}
                          type="button"
                          className={`sort-option${isActive ? " active" : ""}`}
                          data-sort={option.dataSort}
                          role="menuitemradio"
                          aria-checked={isActive}
                          onClick={() => {
                            setSort(option.value);
                            setSortOpen(false);
                            sortTriggerRef.current?.focus({ preventScroll: true });
                          }}
                          onKeyDown={(e) => handleSortKeyDown(e, index)}
                        >
                          <span className="option-ico" aria-hidden="true">
                            {option.icon}
                          </span>
                          <span>
                            <strong>{option.label}</strong>
                            <span>{option.description}</span>
                          </span>
                          <span className="option-check" aria-hidden="true">
                            ✓
                          </span>
                        </button>
                      );
                    })}
                  </div>,
                  document.body,
                )
              : null}
          </div>
          {showClearSelection ? (
            <button
              type="button"
              className={`ds-button ds-button--quiet public-documents-clear-selection${clearLeaving ? " is-leaving" : ""}`}
              onClick={clearFinanceSelection}
              aria-label={`Clear selection (${selectedCount} document${selectedCount === 1 ? "" : "s"})`}
            >
              Clear selection
            </button>
          ) : null}
        </div>

        <p
          className="public-documents-results-count sr-only"
          role="status"
          aria-live="polite"
          aria-atomic="true"
        >
          {items.length === 0
            ? emptyMessage
            : `${filteredItems.length} of ${activeItems.length} documents${emptyMessage ? `. ${emptyMessage}` : ""}`}
          {shownSelectedCount > 0
            ? ` · Showing ${shownSelectedCount} linked ${shownSelectedCount === 1 ? "document" : "documents"} first`
            : ""}
        </p>

        {missingHashSelection ? (
          <div className="public-documents-status">
            <p id="document-unavailable" tabIndex={-1} role="status">
              This document is not available for this semester.
            </p>
            <button
              type="button"
              className="ds-button ds-button--quiet"
              onClick={() => {
                setQuery("");
                activateScope("all");
                if (items.length > 0) searchRef.current?.focus();
                else if (hasMeetingUploads) meetingUploadsRef.current?.focus();
                else setShowEmptyRecovery(true);
              }}
            >
              {items.length > 0
                ? "Back to Documents"
                : hasMeetingUploads
                  ? "Browse published meeting uploads"
                  : "Find another way to get this document"}
            </button>
          </div>
        ) : null}

        {showEmptyRecovery && !missingHashSelection && items.length === 0 && !hasMeetingUploads && (
          <div className="public-documents-status">
            <p id="document-recovery-options" ref={emptyRecoveryRef} tabIndex={-1}>
              No documents in this list for the selected semester yet.{" "}
              {alternateTerm
                ? "Try a different semester or ask the council about the missing document."
                : "Ask the council about the missing document."}
            </p>
            {alternateTerm && (
              <Link
                className="ds-button ds-button--quiet"
                href={`/?term=${encodeURIComponent(alternateTerm.slug)}#records`}
              >
                Browse documents for {storyTermLabel(alternateTerm)}
              </Link>
            )}
            <Link
              className="ds-button ds-button--quiet"
              href={`/contact?term=${encodeURIComponent(term.slug)}`}
            >
              Contact the council
            </Link>
          </div>
        )}

        <div
          id="records"
          ref={listRef}
          className="public-documents-list-region"
          role="region"
          aria-label="Document list"
          tabIndex={0}
          data-documents-scroll="true"
          data-document-scope={effectiveScope}
          onKeyDown={(event) => {
            if (event.key === "Escape" && (financeCategory !== null || selection !== null)) {
              event.stopPropagation();
              clearFinanceSelection();
            }
          }}
        >
          <span id="reports" className="public-documents-hash-anchor" aria-hidden="true" />
          <span id="finance" className="public-documents-hash-anchor" aria-hidden="true" />
          <span id="receipts" className="public-documents-hash-anchor" aria-hidden="true" />
          {filteredItems.length ? (
            <div className="record-list public-document-library-list" id="docTable">
              <div className="public-documents-column-headings" aria-hidden="true">
                <span className="public-documents-column-title">
                  {filteredItems.length === activeItems.length
                    ? `${activeItems.length} ${activeItems.length === 1 ? "document" : "documents"}`
                    : `${filteredItems.length} of ${activeItems.length}`}
                </span>
                <span>Type</span>
                <span>Date</span>
                <span className="public-documents-column-action">File</span>
              </div>
              {orderedItems.map((item) => {
                return (
                  <DocumentRow
                    key={`${item.prefix}-${item.id}`}
                    item={item}
                    query={query}
                    selected={isSelectedDocument(item)}
                    isLinked={isLinkedDocument(item)}
                    linkColor={activeCategoryColor}
                    financeLinkLabel={activeFinanceLinkLabel}
                    flashed={highlightAnchor === itemAnchor(item)}
                    currentOrigin={currentOrigin}
                    onPreview={previewItem}
                    rowRef={(element) => {
                      rowRefs.current[itemAnchor(item)] = element;
                    }}
                  />
                );
              })}
              {hiddenAnchorItems.map((item) => (
                <span
                  key={`${item.prefix}-${item.id}-anchor`}
                  id={itemAnchor(item)}
                  data-document-id={item.id}
                  data-document-kind={item.kind}
                  aria-hidden="true"
                  hidden
                />
              ))}
            </div>
          ) : (
            <>
              <p className="public-documents-empty" aria-hidden="true">
                {emptyMessage}
              </p>
              {items.length > 0 ? (
                <button
                  type="button"
                  className="ds-button ds-button--secondary public-documents-reset"
                  onClick={() => {
                    setQuery("");
                    activateScope("all");
                    searchRef.current?.focus({ preventScroll: true });
                  }}
                >
                  {query.trim() ? "Clear search" : "Show all documents"}
                </button>
              ) : null}
            </>
          )}
        </div>
      </div>

      <DocumentViewerDialog
        open={selectedDocument !== null}
        onOpenChange={(open) => {
          if (!open) {
            const closingDocument = selectedDocument;
            const shouldFocusRow = previewSource === "hash";
            setSelectedDocument(null);
            setPreviewSource(null);
            if (closingDocument && shouldFocusRow) focusRow(closingDocument, true);
          }
        }}
        title={
          selectedDocument
            ? `${selectedDocument.kind === "records" ? "Record" : selectedDocument.kind === "reports" ? "Report" : "Finance"} metadata`
            : "Document metadata"
        }
        description={preview?.title ?? ""}
        closeLabel="Close document preview"
        onCopyLink={preview ? () => copyDocumentLink(preview) : undefined}
        copyLinkKey={copyLinkKey ?? undefined}
        document={
          preview
            ? {
                id: preview.id,
                title: preview.title,
                type: preview.type,
                date: preview.date,
                status: preview.status,
                format: preview.format,
                amountCents: preview.amountCents,
                receipt: preview.prefix === "receipts" ? preview.id : undefined,
                category: preview.prefix === "receipts" ? preview.type : undefined,
                transacted: preview.transacted,
                posted: preview.posted,
                filePath: preview.filePath,
              }
            : null
        }
      />
      {hasMeetingUploads ? (
        <div
          id="documents-meeting-uploads"
          ref={meetingUploadsRef}
          role="region"
          aria-label="Published meeting uploads"
          tabIndex={-1}
        >
          {children}
        </div>
      ) : (
        children
      )}
    </section>
  );
}
