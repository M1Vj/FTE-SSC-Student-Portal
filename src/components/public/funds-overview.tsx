"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import {
  type PublicPublication,
  type PublicExpense,
  type PublicAmount,
} from "@/domain/amount-masking";
import { PublicMoney } from "./public-money";
import type { AcademicTerm, TermExpense } from "@/domain/public-board";
import { optionLabel } from "@/domain/site-settings";
import { usePublicCopy } from "@/components/public/public-copy";
import {
  morphPublicDialog,
  disposePublicDialogMotion,
  usePublicPopoverMotion,
} from "./morph-dialog";
import "../../design-system/reference-spending.css";
import { useSectionArrival } from "./section-arrival";
import { useToast } from "@/components/ui/toast";
import { MOBILE_RENDERING_QUERY } from "./mobile-rendering";
export { fixedHostOffset } from "./fixed-host-offset";
import {
  ALL_FUNDS_CATEGORIES,
  SEMESTRAL_BUDGET_EXPLANATION,
  accessibleMetricButtonLabel,
  buildFundsCategorySelectEventDetail,
  buildMetricDetails,
  explorerCsvAriaLabel,
  filterExplorerExpenses,
  formatCategoryShareLabel,
  formatOverviewCategoryCaption,
  formatSplitPhpCurrency,
  isSameFundsCategorySelection,
  itemizedSpendNoteText,
  normalizeFundsCategorySelection,
  overviewCategoryAriaLabel,
  positiveShareCategories,
  resolveSelectedCategory,
  selectFundsCategory,
  type FundsCategorySelection,
  type FundsMetricKey,
} from "./funds-helpers";

type FundsOverviewProps = Readonly<{
  publication: Pick<PublicPublication, "id" | "termId" | "funds" | "expenses" | "finance">;
  term: AcademicTerm;
  /** @deprecated The Spending Explorer now opens with all matching published rows. */
  recentLimit?: number;
  children?: ReactNode;
}>;

export type ExpenseCategorySummary = Readonly<{
  category: string;
  amountCents: number;
  count: number;
}>;

function formatMoney(cents: PublicAmount | null): React.ReactNode {
  return <PublicMoney amount={cents} />;
}

function Money({ cents }: { cents: PublicAmount | null }) {
  return <PublicMoney amount={cents} splitCents />;
}

/**
 * Declarative count-up display for unmasked Available balance. Keeps React in
 * full ownership of PublicMoney's `.{fraction}` text nodes so term switches,
 * zero transitions, masked transitions, reduced motion, and interruptions never
 * leave stale or hidden digits behind.
 */
function AvailableBalanceFigure({ amount }: { amount: PublicAmount | null }) {
  const figureRef = useRef<HTMLSpanElement>(null);
  const [counterFrame, setCounterFrame] = useState<{
    source: PublicAmount;
    value: PublicAmount;
  } | null>(null);

  useEffect(() => {
    const el = figureRef.current;
    if (!el || amount?.cents === undefined || amount.cents === 0) return;
    if (typeof IntersectionObserver === "undefined") return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const mobile = window.matchMedia(MOBILE_RENDERING_QUERY);
    if (reduced.matches || mobile.matches) return;

    const target = amount.cents / 100;
    const dur = 850;
    let start = 0;
    let rafId = 0;
    let started = false;
    let cancelled = false;
    let lastText = "";

    const clearOwnFrame = () => {
      setCounterFrame((current) => (current?.source === amount ? null : current));
    };

    const stopIfMotionDisabled = () => {
      if (!reduced.matches && !mobile.matches) return;
      cancelled = true;
      observer.disconnect();
      cancelAnimationFrame(rafId);
      clearOwnFrame();
    };

    const tick = (now: number) => {
      if (cancelled) return;
      const elapsed = Math.max(0, now - start);
      const t = reduced.matches || mobile.matches ? 1 : Math.min(1, elapsed / dur);
      if (t >= 1) {
        clearOwnFrame();
        return;
      }
      const e = 1 - Math.pow(1 - t, 4);
      const v = target * e;
      const { whole, fraction } = formatSplitPhpCurrency(v);
      const nextText = `${whole}${fraction}`;
      if (nextText !== lastText) {
        lastText = nextText;
        setCounterFrame({
          source: amount,
          value: {
            text: nextText,
            accessible: amount.accessible,
            masked: false,
            cents: Math.round(v * 100),
          },
        });
      }
      rafId = requestAnimationFrame(tick);
    };

    const observer = new IntersectionObserver((entries) => {
      if (cancelled) return;
      const entry = entries[0];
      if (!entry) return;
      if (entry.isIntersecting && !started) {
        started = true;
        start = performance.now();
        rafId = requestAnimationFrame(tick);
      } else if (!entry.isIntersecting && started) {
        cancelAnimationFrame(rafId);
        clearOwnFrame();
      }
    });
    observer.observe(el);
    reduced.addEventListener?.("change", stopIfMotionDisabled);
    mobile.addEventListener?.("change", stopIfMotionDisabled);

    return () => {
      cancelled = true;
      observer.disconnect();
      cancelAnimationFrame(rafId);
      reduced.removeEventListener?.("change", stopIfMotionDisabled);
      mobile.removeEventListener?.("change", stopIfMotionDisabled);
      clearOwnFrame();
    };
  }, [amount]);

  const displayedAmount =
    amount?.cents !== undefined && counterFrame?.source === amount ? counterFrame.value : amount;

  return (
    <span
      ref={figureRef}
      className="balance-figure"
      data-counter={amount?.cents !== undefined ? (amount.cents / 100).toFixed(2) : undefined}
    >
      <Money cents={displayedAmount} />
    </span>
  );
}

/** Viewport origin of an absolute-position containing block's padding box. */
export function anchoredHostOffset(host: HTMLElement | null): { x: number; y: number } {
  if (!host) return { x: 0, y: 0 };
  const rect = host.getBoundingClientRect();
  return { x: rect.left + host.clientLeft, y: rect.top + host.clientTop };
}

/** Compute host-relative coordinates for a document-anchored popover so it
 *  clamps cleanly within the viewport on open/resize and scrolls 1:1 with its
 *  trigger inside `#funds` without fixed-viewport drift. */
export function computeAnchoredPopoverPosition(args: {
  triggerRect: Pick<DOMRect, "left" | "right" | "top" | "bottom" | "width">;
  hostOrigin: { x: number; y: number };
  viewport: { width: number; height: number };
  popoverSize: { width: number; height: number };
  align: "center" | "end";
  paddingX: number;
  paddingY: number;
  gap: number;
  minTop?: number;
}): { left: number; top: number } {
  const { triggerRect, hostOrigin, viewport, popoverSize, align, paddingX, paddingY, gap } = args;
  const minTop = args.minTop ?? paddingY;
  const idealViewportLeft =
    align === "center"
      ? triggerRect.left + triggerRect.width / 2 - popoverSize.width / 2
      : triggerRect.right - popoverSize.width;
  const clampedViewportLeft = Math.max(
    paddingX,
    Math.min(viewport.width - popoverSize.width - paddingX, idealViewportLeft),
  );
  let viewportTop = triggerRect.bottom + gap;
  if (viewportTop + popoverSize.height > viewport.height - paddingY) {
    viewportTop = Math.max(minTop, triggerRect.top - popoverSize.height - gap);
  }
  return {
    left: Math.round(clampedViewportLeft - hostOrigin.x),
    top: Math.round(viewportTop - hostOrigin.y),
  };
}

function stickyHeaderBottom(): number {
  const header = document.querySelector<HTMLElement>(".site-header, .public-site-header");
  if (!header) return 0;
  const rect = header.getBoundingClientRect();
  return rect.height > 0 && rect.bottom > 0 ? rect.bottom : 0;
}

/** Return deterministic category totals derived from the published expense rows. */
export function expenseCategorySummaries(
  expenses: readonly TermExpense[],
): readonly ExpenseCategorySummary[] {
  const totals = new Map<string, ExpenseCategorySummary>();
  for (const expense of expenses) {
    const current = totals.get(expense.category);
    totals.set(
      expense.category,
      current
        ? {
            category: current.category,
            amountCents: current.amountCents + expense.amountCents,
            count: current.count + 1,
          }
        : { category: expense.category, amountCents: expense.amountCents, count: 1 },
    );
  }
  return Array.from(totals.values()).sort((left, right) => {
    if (right.amountCents !== left.amountCents) return right.amountCents - left.amountCents;
    return left.category < right.category ? -1 : left.category > right.category ? 1 : 0;
  });
}

export function filterExpensesByCategory<T extends { category: string }>(
  expenses: readonly T[],
  category: FundsCategorySelection | string,
): readonly T[] {
  const selection = normalizeFundsCategorySelection(category);
  return selection.scope === "all"
    ? expenses
    : expenses.filter((expense) => expense.category === selection.category);
}

function csvCell(value: string | number, formulaSafe = true): string {
  // A leading =, +, - or @ after any whitespace opens a formula in Excel and
  // Sheets; TAB and CR do the same in some parsers, so they are guarded too.
  const normalized = String(value).replace(/\r\n|\r/g, "\n");
  const shouldGuardFormula =
    formulaSafe &&
    typeof value === "string" &&
    (/^[\s]*[=+\-@|%]/u.test(normalized) || /^[\t\r\n]/u.test(normalized));
  const safeValue = shouldGuardFormula ? `'${normalized}` : normalized;
  return `"${safeValue.replaceAll('"', '""')}"`;
}

function hasMaskedAmounts(expenses: readonly (TermExpense | PublicExpense)[]): boolean {
  return expenses.some(({ amountCents }) => typeof amountCents !== "number" && amountCents.masked);
}

function csvAmountCell(amount: number | PublicAmount): string {
  if (typeof amount !== "number" && amount.masked) return csvCell(amount.text);
  const cents = typeof amount === "number" ? amount : amount.cents;
  if (cents === undefined || !Number.isSafeInteger(cents)) return csvCell("Unavailable");
  return csvCell((cents / 100).toFixed(2), false);
}

export function buildExpensesCsv(expenses: readonly (TermExpense | PublicExpense)[]): string {
  const headers = [
    "Receipt",
    "Description",
    "Category",
    "Transaction date",
    "Posted date",
    hasMaskedAmounts(expenses) ? "Amount (PHP - masked)" : "Amount (PHP)",
    "Status",
  ];
  const header = headers.join(",");
  const rows = expenses.map((expense) =>
    [
      csvCell(expense.receipt),
      csvCell(expense.description),
      csvCell(expense.category),
      csvCell(expense.transacted),
      csvCell(expense.posted),
      csvAmountCell(expense.amountCents),
      csvCell(expense.status),
    ].join(","),
  );
  // The BOM belongs to the header, not to its own record: joining it as a
  // separate row would give Excel an empty first line and push the header to
  // row 2.
  return ["\uFEFF" + header, ...rows, ""].join("\r\n");
}

function filenameToken(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Transliteration can collapse two different slugs onto one filename, so a
 * dropped-character guard is appended whenever the token is not a faithful
 * match for the input. The digest keeps distinct inputs distinct without
 * putting raw characters in a filename.
 */
function collisionGuard(token: string, source: string): string {
  // Faithful means "the token still identifies this exact input": nothing was
  // transliterated away. Any dropped character (an en dash, an apostrophe, an
  // accented letter) is a collision risk, so the digest is appended.
  // Faithful means the token still identifies this exact input: the source is
  // already ASCII lowercase apart from separators. Anything else (an en dash,
  // an apostrophe, an accented letter) was transliterated away and can collide
  // with a different source, so the digest is appended.
  const faithful = /^[a-z0-9]+(?:[- ][a-z0-9]+)*$/.test(source.trim().toLowerCase());
  if (faithful || token.length === 0) return "";
  let hash = 0;
  for (const character of source) hash = (hash * 31 + character.codePointAt(0)!) % 0xffff;
  return `-${hash.toString(16)}`;
}

export type ExpensesCsvScope = "all" | "category";

export type ExpensesCsvFilenameOptions = Readonly<{
  scope?: ExpensesCsvScope;
  filtered?: boolean;
  masked?: boolean;
}>;

export function expensesCsvFilename(
  termSlug: string,
  category?: string,
  options?: ExpensesCsvFilenameOptions,
): string {
  const termToken = filenameToken(termSlug) || "publication";
  const scope: ExpensesCsvScope =
    options?.scope ?? (category === undefined || category === "all" ? "all" : "category");
  const isAll = scope === "all";
  const categoryLabel = category ?? "";
  const rawCategoryToken = isAll ? "" : filenameToken(categoryLabel);
  const categoryToken = isAll ? "" : rawCategoryToken || "category";
  const collidesWithFilteredSuffix =
    !isAll && (categoryToken === "filtered" || categoryToken.endsWith("-filtered"));
  const categoryGuard = isAll ? "" : collisionGuard(categoryToken, categoryLabel);
  const categorySegment = isAll
    ? ""
    : `-${categoryToken}${collidesWithFilteredSuffix ? "--category" : ""}${categoryGuard}`;
  const filteredToken = options?.filtered ? "-filtered" : "";
  const guard = collisionGuard(termToken, termSlug);
  const prefix = options?.masked ? "fte-ssc-masked-expenses" : "fte-ssc-expenses";
  return `${prefix}-${termToken}${categorySegment}${filteredToken}${guard}.csv`;
}

export type CsvDownloadEnvironment = Readonly<{
  createAnchor: () => HTMLAnchorElement;
  appendAnchor: (anchor: HTMLAnchorElement) => void;
  createObjectURL: (blob: Blob) => string;
  revokeObjectURL: (url: string) => void;
  scheduleRevoke: (callback: () => void) => void;
}>;

function browserCsvDownloadEnvironment(): CsvDownloadEnvironment {
  return {
    createAnchor: () => document.createElement("a"),
    appendAnchor: (anchor) => document.body.appendChild(anchor),
    createObjectURL: (blob) => URL.createObjectURL(blob),
    revokeObjectURL: (url) => URL.revokeObjectURL(url),
    scheduleRevoke: (callback) => {
      window.setTimeout(callback, 1000);
    },
  };
}

export function downloadExpensesCsv(
  expenses: readonly (TermExpense | PublicExpense)[],
  termSlug: string,
  category?: string,
  environment: CsvDownloadEnvironment = browserCsvDownloadEnvironment(),
  options?: ExpensesCsvFilenameOptions,
): void {
  const blob = new Blob([buildExpensesCsv(expenses)], { type: "text/csv;charset=utf-8" });
  const url = environment.createObjectURL(blob);
  let anchor: HTMLAnchorElement | undefined;
  try {
    anchor = environment.createAnchor();
    anchor.href = url;
    anchor.download = expensesCsvFilename(termSlug, category, {
      ...options,
      masked: hasMaskedAmounts(expenses),
    });
    anchor.rel = "noopener noreferrer";
    anchor.referrerPolicy = "no-referrer";
    environment.appendAnchor(anchor);
    anchor.click();
  } finally {
    anchor?.remove();
    environment.scheduleRevoke(() => environment.revokeObjectURL(url));
  }
}

function animateWindowScrollTo(
  targetY: number,
  duration: number,
  signal: AbortSignal,
): Promise<boolean> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve(false);
      return;
    }

    const startY = window.scrollY;
    const startTime = performance.now();
    let frame = 0;
    const finish = (completed: boolean) => {
      cancelAnimationFrame(frame);
      signal.removeEventListener("abort", abort);
      resolve(completed);
    };
    const abort = () => finish(false);
    signal.addEventListener("abort", abort, { once: true });

    const tick = (now: number) => {
      if (signal.aborted) {
        finish(false);
        return;
      }
      const progress = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      window.scrollTo(0, startY + (targetY - startY) * eased);
      if (progress < 1) {
        frame = requestAnimationFrame(tick);
      } else {
        window.scrollTo(0, targetY);
        finish(true);
      }
    };

    frame = requestAnimationFrame(tick);
  });
}

function waitForJourneyStage(duration: number, signal: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve(false);
      return;
    }
    const timeout = window.setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve(true);
    }, duration);
    const abort = () => {
      window.clearTimeout(timeout);
      resolve(false);
    };
    signal.addEventListener("abort", abort, { once: true });
  });
}

// Keep each swatch paired with readable percentage text, even when reordered.
const CATEGORY_COLORS = [
  ["#0c5df4", "#fff"],
  ["#0d38c8", "#fff"],
  ["#287fee", "#071630"],
  ["#45a7ed", "#071630"],
  ["#19477f", "#fff"],
  ["#1457be", "#fff"],
  ["#78a5f7", "#071630"],
  ["#647188", "#fff"],
] as const;

function categorySwatch(index: number) {
  return CATEGORY_COLORS[Math.max(0, index) % CATEGORY_COLORS.length];
}

function getCategoryColor(index: number): string {
  return categorySwatch(index)[0];
}

export function FundsOverview({ publication, term, children }: FundsOverviewProps) {
  const settings = usePublicCopy();
  const interactive = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const showToast = useToast();
  const fundsId = useId();
  const [ExplorerContent, setExplorerContent] = useState<
    typeof import("./funds-explorer-content").default | null
  >(null);
  const [selectedExpenseCategory, setSelectedExpenseCategory] =
    useState<FundsCategorySelection>(ALL_FUNDS_CATEGORIES);
  const [explorerCategory, setExplorerCategory] =
    useState<FundsCategorySelection>(ALL_FUNDS_CATEGORIES);
  const [explorerOpen, setExplorerOpen] = useState(false);
  const [explorerMountedKey, setExplorerMountedKey] = useState<string | null>(null);
  const [transactionSearch, setTransactionSearch] = useState("");
  const [categoryJourneyActive, setCategoryJourneyActive] = useState(false);
  const [canPreview, setCanPreview] = useState(false);
  const [previewEnabled, setPreviewEnabled] = useState(false);
  const [csvError, setCsvError] = useState<"overview" | "explorer" | null>(null);
  const [reconcileOpen, setReconcileOpen] = useState(false);
  const [activeMetricKey, setActiveMetricKey] = useState<FundsMetricKey | null>(null);
  const [metricPopoverStyle, setMetricPopoverStyle] = useState<CSSProperties>({});
  const [commitPopoverOpen, setCommitPopoverOpen] = useState(false);
  const [commitPopoverStyle, setCommitPopoverStyle] = useState<CSSProperties>({});

  const publicationKey = `${publication.id}:${publication.termId}:${term.slug}`;
  const publicationKeyRef = useRef<string | null>(null);
  const fundsSectionRef = useRef<HTMLElement>(null);
  const explorerDialogRef = useRef<HTMLDialogElement>(null);
  const categorySelectRef = useRef<HTMLSelectElement>(null);
  const explorerTriggerRef = useRef<HTMLButtonElement>(null);
  const metricPopoverRef = useRef<HTMLDivElement>(null);
  const metricTriggerRef = useRef<HTMLElement | null>(null);
  const commitPopoverRef = useRef<HTMLDivElement>(null);
  const commitTriggerRef = useRef<HTMLElement | null>(null);
  usePublicPopoverMotion(metricPopoverRef, metricTriggerRef, activeMetricKey !== null);
  usePublicPopoverMotion(commitPopoverRef, commitTriggerRef, commitPopoverOpen);
  const bodyOverflowBeforeExplorerRef = useRef<string | null>(null);
  const pendingDocumentHashRef = useRef<string | null>(null);
  const journeyActiveRef = useRef(false);
  const journeyReturnTopRef = useRef<number | null>(null);
  const journeyAbortRef = useRef<AbortController | null>(null);
  const componentMountedRef = useRef(false);
  const transactionsListRef = useRef<HTMLDivElement>(null);
  const focusLayoutRef = useRef<HTMLDivElement>(null);
  const reconcileToggleRef = useRef<HTMLButtonElement>(null);
  const reconcileBodyRef = useRef<HTMLDivElement>(null);
  const connectorSvgRef = useRef<SVGSVGElement>(null);
  const connectorPathRef = useRef<SVGPathElement>(null);
  const connectorDotRef = useRef<SVGCircleElement>(null);
  const connectorRafRef = useRef<number>(0);
  const lastConnectorDRef = useRef<string>("");
  const lastConnectorCxRef = useRef<string>("");
  const lastConnectorCyRef = useRef<string>("");
  const lastConnectorColorRef = useRef<string>("");
  useSectionArrival(focusLayoutRef, ".stack > .folder, .bar", publication.id);
  const commitInfoBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (publicationKeyRef.current === null) {
      publicationKeyRef.current = publicationKey;
      return;
    }
    if (publicationKeyRef.current === publicationKey) return;
    publicationKeyRef.current = publicationKey;
    pendingDocumentHashRef.current = null;
    setSelectedExpenseCategory(ALL_FUNDS_CATEGORIES);
    setExplorerCategory(ALL_FUNDS_CATEGORIES);
    setTransactionSearch("");
    setExplorerOpen(false);
    setCsvError(null);
    setPreviewEnabled(false);
    setReconcileOpen(false);
    setActiveMetricKey(null);
    setCommitPopoverOpen(false);
    journeyAbortRef.current?.abort();
  }, [publicationKey]);

  const { funds, expenses } = publication;
  const categorySummaries = publication.finance.categories;
  const hasCategories = categorySummaries.length > 0;
  const explorerMounted = explorerMountedKey === publicationKey && hasCategories;
  const categoryTotalId = (index: number) => `${fundsId}-category-total-${index}`;
  const effectiveSelectedCategory = resolveSelectedCategory(
    selectedExpenseCategory,
    categorySummaries,
  );
  const effectiveExplorerCategory = resolveSelectedCategory(explorerCategory, categorySummaries);
  const isAllSelected = effectiveSelectedCategory.scope === "all";
  const visibleExpenses = useMemo(
    () => filterExpensesByCategory(expenses, effectiveSelectedCategory),
    [expenses, effectiveSelectedCategory],
  );
  const explorerExpenses = useMemo(
    () => filterExpensesByCategory(expenses, effectiveExplorerCategory),
    [expenses, effectiveExplorerCategory],
  );
  const displayedExpenses = useMemo(
    () => filterExplorerExpenses(expenses, effectiveExplorerCategory, transactionSearch, settings),
    [expenses, effectiveExplorerCategory, transactionSearch, settings],
  );
  const activeMetric = useMemo(
    () => (activeMetricKey ? buildMetricDetails(activeMetricKey, publication) : null),
    [activeMetricKey, publication],
  );

  useEffect(() => {
    const clearCategory = () => setSelectedExpenseCategory(ALL_FUNDS_CATEGORIES);
    window.addEventListener("fte-ssc:selection-clear", clearCategory);
    return () => window.removeEventListener("fte-ssc:selection-clear", clearCategory);
  }, []);
  const publishedExpensesCents = publication.finance.total;
  const hasComparableAmounts = publication.finance.comparable;
  const barCategories = useMemo(
    () => positiveShareCategories(categorySummaries),
    [categorySummaries],
  );
  const showShareBar = hasComparableAmounts && barCategories.length > 0;
  const sourcePoolCents = publication.finance.sourcePool;
  const hasCompleteReconciliation = publication.finance.complete;
  const availablePct = publication.finance.availablePct;
  const publishedSpendPct = publication.finance.outflowPct;
  const committedPct = publication.finance.committedPct;
  const sourcePoolPct = publication.finance.sourcePct;
  const itemizedSpendNote = itemizedSpendNoteText(funds, publishedExpensesCents);
  const overviewMasked = hasMaskedAmounts(visibleExpenses);
  const explorerMasked = explorerMounted && hasMaskedAmounts(displayedExpenses);
  const csvPolicy = "CSV files keep amounts masked. You cannot total them in a spreadsheet.";
  const csvFailure = "Could not start the CSV download. Check your browser settings and try again.";

  function exportRows(
    rows: readonly PublicExpense[],
    selection: FundsCategorySelection,
    filtered = false,
  ) {
    if (!rows.length) return;
    setCsvError(null);
    try {
      downloadExpensesCsv(
        rows.map((expense) => ({
          ...expense,
          category: optionLabel(settings, "financeCategories", expense.category),
        })),
        term.slug,
        selection.scope === "category"
          ? optionLabel(settings, "financeCategories", selection.category)
          : undefined,
        undefined,
        { scope: selection.scope, filtered },
      );
    } catch {
      setCsvError(explorerOpen ? "explorer" : "overview");
    }
  }

  const runCategoryJourney = (): void => {
    if (
      journeyActiveRef.current ||
      !previewEnabled ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    const documents = document.getElementById("documents");
    if (!documents) return;

    const header = document.querySelector<HTMLElement>(".site-header");
    const headerBounds = header?.getBoundingClientRect();
    const headerOffset = Math.max(headerBounds?.bottom ?? 0, headerBounds?.height ?? 0, 74);
    const returnTop = window.scrollY;
    journeyReturnTopRef.current = returnTop;
    journeyActiveRef.current = true;
    const controller = new AbortController();
    journeyAbortRef.current = controller;
    setCategoryJourneyActive(true);

    void (async () => {
      try {
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        );
        if (controller.signal.aborted) return;
        const list = documents.querySelector<HTMLElement>(".public-documents-list-region");
        const linked = list?.querySelector<HTMLElement>(".record-row.linked");
        if (list && linked) {
          list.scrollTop +=
            linked.getBoundingClientRect().top - list.getBoundingClientRect().top - 48;
          await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        }
        if (controller.signal.aborted) return;
        const anchor = linked ?? list ?? documents;
        const usable = window.innerHeight - headerOffset;
        const documentsTop = Math.max(
          0,
          anchor.getBoundingClientRect().top +
            window.scrollY -
            headerOffset -
            (linked ? usable * 0.34 : 24),
        );
        if (!(await animateWindowScrollTo(documentsTop, 420, controller.signal))) return;
        if (linked?.isConnected && typeof linked.animate === "function") {
          linked.animate(
            [
              { boxShadow: "0 0 0 0 rgb(9 75 201 / 0)", backgroundColor: "rgb(9 75 201 / 4%)" },
              {
                boxShadow: "0 0 0 6px rgb(9 75 201 / 18%)",
                backgroundColor: "rgb(9 75 201 / 14%)",
                offset: 0.35,
              },
              { boxShadow: "0 0 0 0 rgb(9 75 201 / 0)", backgroundColor: "rgb(9 75 201 / 9%)" },
            ],
            { duration: 650, easing: "cubic-bezier(0.16, 1, 0.3, 1)" },
          );
        }
        if (!(await waitForJourneyStage(900, controller.signal))) return;
        if (!(await animateWindowScrollTo(returnTop, 420, controller.signal))) return;
        window.scrollTo(0, returnTop);
      } finally {
        if (journeyAbortRef.current === controller) journeyAbortRef.current = null;
        journeyReturnTopRef.current = null;
        journeyActiveRef.current = false;
        if (componentMountedRef.current) setCategoryJourneyActive(false);
      }
    })();
  };

  const selectExpenseCategory = (
    selection: FundsCategorySelection,
    previewDocuments = false,
  ): void => {
    setCsvError(null);
    setSelectedExpenseCategory((current) =>
      isSameFundsCategorySelection(current, selection) ? current : selection,
    );
    if (transactionsListRef.current) {
      transactionsListRef.current.scrollTop = 0;
    }
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("fte-ssc:category-select", {
          detail: buildFundsCategorySelectEventDetail(selection, previewDocuments),
        }),
      );
    }
    if (previewDocuments) runCategoryJourney();
  };

  useLayoutEffect(() => {
    if (transactionsListRef.current) transactionsListRef.current.scrollTop = 0;
  }, [explorerOpen, effectiveExplorerCategory, publication.id, term.slug]);

  useLayoutEffect(() => {
    const dialog = explorerDialogRef.current;
    if (!dialog) {
      if (bodyOverflowBeforeExplorerRef.current !== null) {
        document.body.style.overflow = bodyOverflowBeforeExplorerRef.current;
        bodyOverflowBeforeExplorerRef.current = null;
      }
      pendingDocumentHashRef.current = null;
      return;
    }

    if (explorerOpen && !dialog.open) {
      bodyOverflowBeforeExplorerRef.current = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      dialog.showModal();
      morphPublicDialog(dialog, explorerTriggerRef.current, true);
      dialog
        .querySelector<HTMLInputElement>(".funds-explorer-search")
        ?.focus({ preventScroll: true });
      return;
    }

    if (explorerOpen && dialog.dataset.morphPhase === "closing") {
      morphPublicDialog(dialog, explorerTriggerRef.current, true);
      return;
    }

    if (!explorerOpen && dialog.open) {
      const closingKey = publicationKeyRef.current;
      morphPublicDialog(dialog, explorerTriggerRef.current, false, () => {
        dialog.close();
        setExplorerMountedKey(null);
        document.body.style.overflow = bodyOverflowBeforeExplorerRef.current ?? "";
        bodyOverflowBeforeExplorerRef.current = null;

        const pendingHash = pendingDocumentHashRef.current;
        pendingDocumentHashRef.current = null;
        if (pendingHash && publicationKeyRef.current === closingKey) {
          if (!document.getElementById("documents")) {
            showToast("Documents section is unavailable on this page.");
            explorerTriggerRef.current?.focus({ preventScroll: true });
            return;
          }
          if (window.location.hash !== `#${pendingHash}`) {
            window.location.hash = pendingHash;
          } else {
            window.dispatchEvent(new HashChangeEvent("hashchange"));
          }
        } else {
          explorerTriggerRef.current?.focus({ preventScroll: true });
        }
      });
    }
  }, [explorerOpen, hasCategories, showToast]);

  useEffect(
    () => () => {
      if (explorerDialogRef.current) disposePublicDialogMotion(explorerDialogRef.current);
      if (explorerDialogRef.current?.open) explorerDialogRef.current.close();
      if (bodyOverflowBeforeExplorerRef.current !== null) {
        document.body.style.overflow = bodyOverflowBeforeExplorerRef.current;
        bodyOverflowBeforeExplorerRef.current = null;
      }
    },
    [],
  );

  useLayoutEffect(() => {
    if (!categoryJourneyActive) return;

    const previousScrollBehavior = document.documentElement.style.scrollBehavior;
    const cancelJourney = (event: Event) => {
      const returnTop = journeyReturnTopRef.current;
      journeyAbortRef.current?.abort();
      if (event instanceof KeyboardEvent && event.key === "Escape" && returnTop !== null) {
        window.scrollTo(0, returnTop);
      }
    };

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const stopForReducedMotion = () => {
      if (reducedMotion.matches) journeyAbortRef.current?.abort();
    };
    reducedMotion.addEventListener("change", stopForReducedMotion);
    document.documentElement.style.scrollBehavior = "auto";
    window.addEventListener("wheel", cancelJourney, { capture: true, passive: true });
    window.addEventListener("touchstart", cancelJourney, { capture: true, passive: true });
    window.addEventListener("keydown", cancelJourney, true);
    window.addEventListener("pointerdown", cancelJourney, { capture: true });
    window.addEventListener("hashchange", cancelJourney);
    window.addEventListener("popstate", cancelJourney);

    return () => {
      reducedMotion.removeEventListener("change", stopForReducedMotion);
      document.documentElement.style.scrollBehavior = previousScrollBehavior;
      window.removeEventListener("wheel", cancelJourney, true);
      window.removeEventListener("touchstart", cancelJourney, true);
      window.removeEventListener("keydown", cancelJourney, true);
      window.removeEventListener("pointerdown", cancelJourney, true);
      window.removeEventListener("hashchange", cancelJourney);
      window.removeEventListener("popstate", cancelJourney);
    };
  }, [categoryJourneyActive]);

  useEffect(() => {
    componentMountedRef.current = true;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const syncPreview = () => {
      setCanPreview(!motion.matches && Boolean(document.getElementById("documents")));
      if (motion.matches) setPreviewEnabled(false);
    };
    syncPreview();
    motion.addEventListener("change", syncPreview);
    return () => {
      componentMountedRef.current = false;
      motion.removeEventListener("change", syncPreview);
      journeyAbortRef.current?.abort();
      journeyAbortRef.current = null;
    };
  }, []);

  // SVG Bezier connector curve
  const drawConnector = useCallback(() => {
    const layout = focusLayoutRef.current;
    if (!layout) return;

    const clearConnector = () => {
      if (connectorPathRef.current && lastConnectorDRef.current !== "") {
        lastConnectorDRef.current = "";
        connectorPathRef.current.setAttribute("d", "");
      }
      if (connectorDotRef.current) {
        connectorDotRef.current.style.opacity = "0";
      }
    };

    const isTotal = effectiveSelectedCategory.scope === "all";
    const targetFolder =
      (isTotal
        ? layout.querySelector<HTMLElement>(".folder.total-row")
        : Array.from(layout.querySelectorAll<HTMLElement>(".folder:not(.total-row)")).find(
            (folder) => folder.getAttribute("data-category") === effectiveSelectedCategory.category,
          )
      )?.querySelector<HTMLElement>(".folder-toggle") ?? null;
    const barWrap = layout.querySelector(".bar-wrap");
    if (!targetFolder || !barWrap) {
      clearConnector();
      return;
    }

    const seg = isTotal
      ? null
      : (Array.from(layout.querySelectorAll<HTMLElement>(".seg")).find(
          (element) => element.getAttribute("data-category") === effectiveSelectedCategory.category,
        ) ?? null);

    if (!isTotal && !seg) {
      clearConnector();
      return;
    }

    if (connectorDotRef.current) {
      connectorDotRef.current.style.opacity = "";
    }

    // Batch all bounding rect reads together before any DOM writes to prevent forced synchronous reflow
    const r = layout.getBoundingClientRect();
    const b = targetFolder.getBoundingClientRect();
    const a = seg ? seg.getBoundingClientRect() : null;
    const wrapRect = barWrap.getBoundingClientRect();

    const color = isTotal
      ? "#0b4bc8"
      : getCategoryColor(
          categorySummaries.findIndex((c) => c.category === effectiveSelectedCategory.category),
        );

    const x1 = wrapRect.right - r.left + 1;
    const y1 = isTotal
      ? wrapRect.top - r.top + wrapRect.height / 2
      : a
        ? a.top - r.top + a.height / 2
        : wrapRect.top - r.top + wrapRect.height / 2;
    const x2 = b.left - r.left + 1;
    const y2 = b.top - r.top + b.height / 2;
    const dx = Math.max(18, (x2 - x1) * 0.28);

    const dStr = `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${(x1 + dx).toFixed(1)} ${y1.toFixed(1)}, ${(x2 - dx).toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
    const cxStr = x1.toFixed(1);
    const cyStr = y1.toFixed(1);

    // Perform DOM writes only after all layout reads, avoiding redundant updates
    if (connectorSvgRef.current && lastConnectorColorRef.current !== color) {
      lastConnectorColorRef.current = color;
      connectorSvgRef.current.style.setProperty("--connector-color", color);
    }

    if (connectorPathRef.current && lastConnectorDRef.current !== dStr) {
      lastConnectorDRef.current = dStr;
      connectorPathRef.current.setAttribute("d", dStr);
    }
    if (
      connectorDotRef.current &&
      (lastConnectorCxRef.current !== cxStr || lastConnectorCyRef.current !== cyStr)
    ) {
      lastConnectorCxRef.current = cxStr;
      lastConnectorCyRef.current = cyStr;
      connectorDotRef.current.setAttribute("cx", cxStr);
      connectorDotRef.current.setAttribute("cy", cyStr);
    }
  }, [categorySummaries, effectiveSelectedCategory]);

  const fundsVisibleRef = useRef(true);

  const animateConnector = useCallback(
    (duration = 300) => {
      if (typeof window === "undefined") return;
      if (connectorRafRef.current) {
        cancelAnimationFrame(connectorRafRef.current);
        connectorRafRef.current = 0;
      }
      if (!fundsVisibleRef.current) return;
      const path = connectorPathRef.current;
      if (path) {
        path.classList.remove("trace");
        requestAnimationFrame(() => {
          if (connectorPathRef.current) {
            connectorPathRef.current.classList.add("trace");
          }
        });
      }
      drawConnector();
      const start = performance.now();
      const frame = (now: number) => {
        if (!fundsVisibleRef.current) {
          connectorRafRef.current = 0;
          return;
        }
        drawConnector();
        if (now - start < duration) {
          connectorRafRef.current = requestAnimationFrame(frame);
        } else {
          connectorRafRef.current = 0;
        }
      };
      connectorRafRef.current = requestAnimationFrame(frame);
    },
    [drawConnector],
  );

  useLayoutEffect(() => {
    if (!showShareBar) return;
    drawConnector();
  }, [showShareBar, drawConnector]);

  useEffect(() => {
    if (!showShareBar) return;
    const section = fundsSectionRef.current;
    let observer: IntersectionObserver | undefined;
    if (section && typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver(
        (entries) => {
          const isVisible = entries.some((entry) => entry.isIntersecting);
          const wasVisible = fundsVisibleRef.current;
          fundsVisibleRef.current = isVisible;
          if (!isVisible && connectorRafRef.current) {
            cancelAnimationFrame(connectorRafRef.current);
            connectorRafRef.current = 0;
          } else if (isVisible && !wasVisible) {
            drawConnector();
          }
        },
        { rootMargin: "120px 0px" },
      );
      observer.observe(section);
    }
    animateConnector(260);
    let lastWidth = window.innerWidth;
    const handleResize = () => {
      const nextWidth = window.innerWidth;
      if (nextWidth === lastWidth) return;
      lastWidth = nextWidth;
      if (!fundsVisibleRef.current) return;
      animateConnector(160);
    };
    window.addEventListener("resize", handleResize, { passive: true });
    return () => {
      observer?.disconnect();
      if (connectorRafRef.current) {
        cancelAnimationFrame(connectorRafRef.current);
        connectorRafRef.current = 0;
      }
      window.removeEventListener("resize", handleResize);
    };
  }, [showShareBar, animateConnector, drawConnector]);

  // Click outside and escape listeners for popovers
  useEffect(() => {
    function handleDocumentClick(e: MouseEvent) {
      const target = e.target as HTMLElement | null;
      if (
        activeMetricKey &&
        !target?.closest(".metric-trigger") &&
        !target?.closest("#metricPopover")
      ) {
        setActiveMetricKey(null);
      }
      if (
        commitPopoverOpen &&
        !target?.closest("#commitInfoBtn") &&
        !target?.closest("#commitPopover")
      ) {
        setCommitPopoverOpen(false);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        if (activeMetricKey && metricPopoverRef.current?.contains(document.activeElement)) {
          metricTriggerRef.current?.focus({ preventScroll: true });
        }
        if (commitPopoverOpen && commitPopoverRef.current?.contains(document.activeElement)) {
          commitTriggerRef.current?.focus({ preventScroll: true });
        }
        setActiveMetricKey(null);
        setCommitPopoverOpen(false);
      }
    }
    document.addEventListener("click", handleDocumentClick);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("click", handleDocumentClick);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [activeMetricKey, commitPopoverOpen]);

  const computeMetricStyle = useCallback((trigger: HTMLElement): CSSProperties => {
    const viewportWidth = Math.min(
      window.innerWidth,
      document.documentElement.clientWidth || window.innerWidth,
    );
    const padX = 10;
    const padY = 12;
    const width = metricPopoverRef.current?.offsetWidth || Math.min(188, viewportWidth - padX * 2);
    const height = metricPopoverRef.current?.offsetHeight || 86;
    const pos = computeAnchoredPopoverPosition({
      triggerRect: trigger.getBoundingClientRect(),
      hostOrigin: anchoredHostOffset(fundsSectionRef.current),
      viewport: { width: viewportWidth, height: window.innerHeight },
      popoverSize: { width, height },
      align: "center",
      paddingX: padX,
      paddingY: padY,
      gap: 10,
      minTop: Math.max(10, stickyHeaderBottom() + 8),
    });
    return { left: `${pos.left}px`, top: `${pos.top}px` };
  }, []);

  const computeCommitStyle = useCallback((trigger: HTMLElement): CSSProperties => {
    const viewportWidth = Math.min(
      window.innerWidth,
      document.documentElement.clientWidth || window.innerWidth,
    );
    const pad = 14;
    const width = commitPopoverRef.current?.offsetWidth || Math.min(236, viewportWidth - pad * 2);
    const height = commitPopoverRef.current?.offsetHeight || 118;
    const pos = computeAnchoredPopoverPosition({
      triggerRect: trigger.getBoundingClientRect(),
      hostOrigin: anchoredHostOffset(fundsSectionRef.current),
      viewport: { width: viewportWidth, height: window.innerHeight },
      popoverSize: { width, height },
      align: "end",
      paddingX: pad,
      paddingY: pad,
      gap: 10,
      minTop: Math.max(pad, stickyHeaderBottom() + 8),
    });
    return { left: `${pos.left}px`, top: `${pos.top}px` };
  }, []);

  // Re-anchor open Finance popovers after content updates and on viewport resize
  // (not scroll — CSS position:absolute inside #funds locks them 1:1 to their page position).
  useEffect(() => {
    if (!activeMetricKey && !commitPopoverOpen) return;
    const handleResize = () => {
      if (activeMetricKey && metricTriggerRef.current?.isConnected) {
        setMetricPopoverStyle(computeMetricStyle(metricTriggerRef.current));
      }
      if (commitPopoverOpen && commitInfoBtnRef.current?.isConnected) {
        setCommitPopoverStyle(computeCommitStyle(commitInfoBtnRef.current));
      }
    };
    const frame = window.requestAnimationFrame(handleResize);
    window.addEventListener("resize", handleResize, { passive: true });
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", handleResize);
    };
  }, [activeMetricKey, commitPopoverOpen, computeMetricStyle, computeCommitStyle]);

  const toggleMetric = (trigger: HTMLElement, key: FundsMetricKey) => {
    metricTriggerRef.current = trigger;
    if (activeMetricKey === key) {
      setActiveMetricKey(null);
      return;
    }
    setCommitPopoverOpen(false);
    setMetricPopoverStyle(computeMetricStyle(trigger));
    setActiveMetricKey(key);
  };

  const toggleCommitPopover = (e: React.MouseEvent) => {
    commitTriggerRef.current = e.currentTarget as HTMLElement;
    e.stopPropagation();
    if (commitPopoverOpen) {
      setCommitPopoverOpen(false);
      return;
    }
    setActiveMetricKey(null);
    if (commitInfoBtnRef.current) {
      setCommitPopoverStyle(computeCommitStyle(commitInfoBtnRef.current));
    }
    setCommitPopoverOpen(true);
  };

  return (
    <section
      id="funds"
      ref={fundsSectionRef}
      className="public-section public-funds-section"
      data-term={term.slug}
      data-chapter-theme="light"
      data-funds-category-journey={categoryJourneyActive ? "active" : undefined}
      aria-labelledby="funds-title"
    >
      <div className="public-section-heading funds-section-heading">
        <h2 id="funds-title">{settings.fundsTitle}</h2>
        <p>{settings.fundsSubtitle}</p>
      </div>

      <article
        className="funds-overview-panel finance-panel"
        data-funds-product
        aria-label={hasCategories ? "Fund position and spending explorer" : "Fund position"}
      >
        {/* 1. Available balance strip */}
        {!hasCompleteReconciliation ? (
          <div style={{ padding: "18px 24px", color: "var(--ds-ink)", fontSize: 15 }}>
            <p role="status">
              {[
                funds.openingCents,
                funds.inflowCents,
                funds.outflowCents,
                funds.committedCents,
                funds.availableCents,
              ].every((amount) => amount === null)
                ? "Fund totals are unavailable for this term."
                : "Some fund totals are unavailable for this term."}{" "}
              Missing amounts do not mean zero.{" "}
              {hasCategories
                ? "You can still review the published expenses below."
                : "Check back later if the totals are still missing."}
            </p>
            <button
              type="button"
              className="ds-button ds-button--secondary"
              onClick={() => window.location.reload()}
            >
              Retry loading funds
            </button>
          </div>
        ) : null}
        <div className="balance-strip">
          <div className="balance-main">
            <div className="available-label">Available balance</div>
            <button
              className="balance-trigger metric-trigger"
              disabled={!interactive}
              type="button"
              data-metric="Available balance"
              data-percent={availablePct?.toFixed(1) ?? "unavailable"}
              aria-label={accessibleMetricButtonLabel("Available balance", funds.availableCents)}
              aria-expanded={activeMetricKey === "available"}
              aria-controls="metricPopover"
              onClick={(e) => toggleMetric(e.currentTarget, "available")}
            >
              <AvailableBalanceFigure amount={funds.availableCents} />
            </button>
          </div>
          <div className="summary-line" role="group" aria-label="Fund summary">
            <button
              className="summary-item metric-trigger"
              type="button"
              data-metric="Starting Balance"
              disabled={!interactive}
              data-percent={sourcePoolPct?.toFixed(1) ?? "unavailable"}
              aria-label={accessibleMetricButtonLabel("Starting Balance", sourcePoolCents)}
              aria-expanded={activeMetricKey === "starting"}
              aria-controls="metricPopover"
              onClick={(e) => toggleMetric(e.currentTarget, "starting")}
            >
              <span>Starting Balance</span>{" "}
              <strong>
                <Money cents={sourcePoolCents} />
              </strong>
            </button>
            <button
              className="summary-item primary metric-trigger"
              type="button"
              data-metric="Expenditure"
              disabled={!interactive}
              data-percent={publishedSpendPct?.toFixed(1) ?? "unavailable"}
              aria-label={accessibleMetricButtonLabel("Expenditure", funds.outflowCents)}
              aria-expanded={activeMetricKey === "expenditure"}
              aria-controls="metricPopover"
              onClick={(e) => toggleMetric(e.currentTarget, "expenditure")}
            >
              <span>Expenditure</span>{" "}
              <strong>
                <Money cents={funds.outflowCents} />
              </strong>
            </button>
            <button
              className="summary-item metric-trigger"
              type="button"
              data-metric="Semestral Budget"
              disabled={!interactive}
              data-percent={committedPct?.toFixed(1) ?? "unavailable"}
              aria-label={accessibleMetricButtonLabel("Semestral Budget", funds.committedCents)}
              aria-expanded={activeMetricKey === "budget"}
              aria-controls="metricPopover"
              onClick={(e) => toggleMetric(e.currentTarget, "budget")}
            >
              <span>Semestral Budget</span>{" "}
              <strong>
                <Money cents={funds.committedCents} />
              </strong>
            </button>
          </div>
        </div>

        {/* 2. Expandable 9-part reconciliation math equation ("How the balance works") */}
        {hasCompleteReconciliation ? (
          <>
            <button
              className="reconcile-toggle"
              id="reconcileToggle"
              disabled={!interactive}
              ref={reconcileToggleRef}
              type="button"
              aria-expanded={reconcileOpen}
              aria-controls="reconcileBody"
              onClick={() => {
                const nextOpen = !reconcileOpen;
                if (!nextOpen && reconcileBodyRef.current?.contains(document.activeElement)) {
                  reconcileToggleRef.current?.focus({ preventScroll: true });
                }
                setReconcileOpen(nextOpen);
                if (!nextOpen) setCommitPopoverOpen(false);
              }}
            >
              <em aria-hidden="true">
                <svg viewBox="0 0 16 16" width="12" height="12" fill="none">
                  <path d="M3 8h10" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                  <path
                    className="reconcile-plus-stem"
                    d="M8 3v10"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                  />
                </svg>
              </em>
              <b>How the balance works</b>
            </button>
            <div
              className={`reconcile-body${reconcileOpen ? " open" : ""}`}
              id="reconcileBody"
              ref={reconcileBodyRef}
              role="region"
              aria-labelledby="reconcileToggle"
              aria-hidden={!reconcileOpen}
              inert={!reconcileOpen}
            >
              <div className="reconcile-inner">
                <div className="math-box opening">
                  <span>Opening funds</span>
                  <strong>
                    <Money cents={funds.openingCents} />
                  </strong>
                </div>
                <div className="math-op plus">
                  <span aria-hidden="true">+</span>
                  <span className="sr-only">plus</span>
                </div>
                <div className="math-box inflow">
                  <span>Published inflow</span>
                  <strong>
                    <Money cents={funds.inflowCents} />
                  </strong>
                </div>
                <div
                  className="source-merge"
                  role="note"
                  aria-label={`Starting Balance (Opening funds plus Published inflow) equals ${sourcePoolCents?.accessible ?? "Unavailable"}`}
                >
                  <span>Starting Balance</span>
                  <strong>
                    <Money cents={sourcePoolCents} />
                  </strong>
                </div>
                <div className="math-op minus first">
                  <span aria-hidden="true">−</span>
                  <span className="sr-only">minus</span>
                </div>
                <div className="math-box spent">
                  <span className="math-label">
                    Spent
                    {hasCategories && (
                      <button
                        className="spent-route"
                        id="spentRoute"
                        type="button"
                        aria-label="Go to Categorical Spending"
                        onClick={() => {
                          setActiveMetricKey(null);
                          setCommitPopoverOpen(false);
                          const target = document.getElementById("categoricalSpendingTitle");
                          if (target) {
                            const reducedMotion = window.matchMedia(
                              "(prefers-reduced-motion: reduce)",
                            ).matches;
                            const headerBottom = stickyHeaderBottom();
                            if (headerBottom > 0 && typeof window.scrollTo === "function") {
                              const targetTop = Math.max(
                                0,
                                target.getBoundingClientRect().top +
                                  window.scrollY -
                                  headerBottom -
                                  16,
                              );
                              window.scrollTo({
                                top: targetTop,
                                behavior: reducedMotion ? "auto" : "smooth",
                              });
                            } else {
                              target.scrollIntoView({
                                behavior: reducedMotion ? "auto" : "smooth",
                                block: "start",
                              });
                            }
                            target.focus({ preventScroll: true });
                            if (typeof target.animate === "function" && !reducedMotion) {
                              target.animate(
                                [
                                  { opacity: 0.55, transform: "translateY(3px)" },
                                  { opacity: 1, transform: "none" },
                                ],
                                { duration: 420, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" },
                              );
                            }
                          }
                        }}
                      >
                        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                          <path
                            d="M12 5v12m0 0 5-5m-5 5-5-5"
                            stroke="currentColor"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      </button>
                    )}
                  </span>
                  <strong>
                    <Money cents={funds.outflowCents} />
                  </strong>
                  {funds.spentNote ? <span className="spent-note">{funds.spentNote}</span> : null}
                </div>
                <div className="math-op minus second">
                  <span aria-hidden="true">−</span>
                  <span className="sr-only">minus</span>
                </div>
                <div className="math-box committed">
                  <span className="math-label">
                    Semestral Budget
                    <button
                      className="commit-info-btn"
                      id="commitInfoBtn"
                      ref={commitInfoBtnRef}
                      type="button"
                      aria-label="Explain Semestral Budget"
                      aria-expanded={commitPopoverOpen}
                      aria-controls="commitPopover"
                      onClick={toggleCommitPopover}
                    >
                      ?
                    </button>
                  </span>
                  <strong>
                    <Money cents={funds.committedCents} />
                  </strong>
                </div>
                <div className="math-op equals">
                  <span aria-hidden="true">=</span>
                  <span className="sr-only">equals</span>
                </div>
                <div className="math-box result">
                  <span>Available</span>
                  <strong>
                    <Money cents={funds.availableCents} />
                  </strong>
                </div>
              </div>
            </div>
          </>
        ) : null}

        {!hasCategories && funds.spentNote?.trim() ? (
          <p
            className="funds-detail-note"
            data-funds-spend-note="true"
            style={{ color: "var(--ds-ink-subtle)", padding: "0 30px 18px" }}
          >
            {funds.spentNote.trim()}
          </p>
        ) : null}

        {/* 3. Categorical Spending & Spending Explorer */}
        {hasCategories && (
          <section
            className="funds-explorer"
            data-funds-expense-explorer="true"
            aria-labelledby="categoricalSpendingTitle"
          >
            <div className="spending-shell">
              <div className="spend-head">
                <div>
                  <h3
                    id="categoricalSpendingTitle"
                    className="funds-categorical-title"
                    tabIndex={-1}
                  >
                    Categorical Spending
                  </h3>
                  <p>Choose a category to highlight its receipts and filter the CSV.</p>
                  {overviewMasked ? <p id={`${fundsId}-csv-policy`}>{csvPolicy}</p> : null}
                  {canPreview ? (
                    <p>
                      <label
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 8,
                          minHeight: 44,
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={previewEnabled}
                          onChange={(event) => setPreviewEnabled(event.currentTarget.checked)}
                        />{" "}
                        Scroll to documents and back when I select a category
                      </label>
                    </p>
                  ) : null}
                  {csvError === "overview" ? <p role="alert">{csvFailure}</p> : null}
                  {itemizedSpendNote ? (
                    <p
                      className="funds-detail-note"
                      data-funds-spend-note="true"
                      style={{ color: "var(--ds-ink-subtle)" }}
                    >
                      {itemizedSpendNote}
                    </p>
                  ) : null}
                </div>
                <div className="spend-actions">
                  <button
                    type="button"
                    className="funds-csv-trigger ds-button ds-button--secondary outline-btn"
                    onClick={() => exportRows(visibleExpenses, effectiveSelectedCategory)}
                    disabled={!interactive || !visibleExpenses.length}
                    aria-describedby={overviewMasked ? `${fundsId}-csv-policy` : undefined}
                    aria-label={explorerCsvAriaLabel({
                      displayedCount: visibleExpenses.length,
                      category: effectiveSelectedCategory,
                      categoryLabel:
                        effectiveSelectedCategory.scope === "all"
                          ? "All categories"
                          : optionLabel(
                              settings,
                              "financeCategories",
                              effectiveSelectedCategory.category,
                            ),
                      hasSearch: false,
                    })}
                  >
                    Download CSV
                  </button>
                  <button
                    ref={explorerTriggerRef}
                    type="button"
                    className="funds-view-all ds-button ds-button--secondary"
                    aria-haspopup="dialog"
                    aria-controls="funds-explorer-dialog"
                    disabled={!interactive}
                    onClick={() => {
                      const openingKey = publicationKey;
                      setActiveMetricKey(null);
                      setCommitPopoverOpen(false);
                      void import("./funds-explorer-content")
                        .then(({ default: Content }) => {
                          if (!componentMountedRef.current) return;
                          if (publicationKeyRef.current !== openingKey) return;
                          setExplorerContent(() => Content);
                          setCsvError(null);
                          setTransactionSearch("");
                          setExplorerCategory(ALL_FUNDS_CATEGORIES);
                          setExplorerMountedKey(openingKey);
                          setExplorerOpen(true);
                        })
                        .catch(() =>
                          showToast("Could not open spending records. Please try again."),
                        );
                    }}
                  >
                    All spending ({expenses.length})
                  </button>
                </div>
              </div>

              <div className="funds-explorer-layout">
                <div
                  className="funds-explorer-allocation focus-layout"
                  id="focusLayout"
                  ref={focusLayoutRef}
                >
                  {showShareBar ? (
                    <svg
                      className="connector-layer"
                      id="connectorSvg"
                      ref={connectorSvgRef}
                      aria-hidden="true"
                    >
                      <path className="connector-path" id="connectorPath" ref={connectorPathRef} />
                      <circle
                        className="connector-dot"
                        id="connectorDot"
                        ref={connectorDotRef}
                        r={4}
                      />
                    </svg>
                  ) : null}

                  {showShareBar ? (
                    <div
                      className="bar-side"
                      role="group"
                      aria-label="Share of spending by category"
                    >
                      <div className="bar-kicker">Share</div>
                      <div className="bar-wrap">
                        <div
                          className={`bar ${isAllSelected ? "total-selected" : "has-active"}`}
                          id="bar"
                        >
                          {barCategories.map((summary, index) => {
                            const pct = summary.share;
                            const isSelected =
                              effectiveSelectedCategory.scope === "category" &&
                              effectiveSelectedCategory.category === summary.category;
                            const summaryIndex = categorySummaries.findIndex(
                              (c) => c.category === summary.category,
                            );
                            const [color, ink] = categorySwatch(summaryIndex);
                            const segShare =
                              formatCategoryShareLabel(summary, true) ?? `${pct.toFixed(1)}%`;
                            const segAriaShare =
                              segShare === "<0.1%"
                                ? "less than 0.1 percent"
                                : `${pct.toFixed(1)} percent`;
                            return (
                              <div
                                key={summary.category}
                                className="bar-segment"
                                style={
                                  {
                                    "--c": color,
                                    "--share-ink": ink,
                                    "--w": pct,
                                    "--i": index,
                                  } as CSSProperties
                                }
                              >
                                <button
                                  type="button"
                                  className={isSelected ? "seg active" : "seg"}
                                  data-category={summary.category}
                                  aria-pressed={isSelected}
                                  aria-label={`${formatOverviewCategoryCaption(optionLabel(settings, "financeCategories", summary.category))}, ${segAriaShare}`}
                                  aria-describedby={
                                    summaryIndex >= 0 ? categoryTotalId(summaryIndex) : undefined
                                  }
                                  onClick={() =>
                                    selectExpenseCategory(
                                      selectFundsCategory(summary.category),
                                      true,
                                    )
                                  }
                                >
                                  <span className="pct">{segShare}</span>
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                      <div className="bar-base">
                        <span>Total</span>
                        <strong>100%</strong>
                      </div>
                    </div>
                  ) : null}

                  <div className="stack-side">
                    <div className="stack-labels">
                      <span>Category</span>
                      <span>Amount</span>
                    </div>
                    <div
                      className="funds-explorer-categories"
                      data-funds-category-filter="true"
                      role="group"
                      aria-label="Expense categories"
                    >
                      <div className="stack" id="stack">
                        {categorySummaries.map((summary, index) => {
                          const share = formatCategoryShareLabel(summary, hasComparableAmounts);
                          const categoryLabel = optionLabel(
                            settings,
                            "financeCategories",
                            summary.category,
                          );
                          const isSelected =
                            effectiveSelectedCategory.scope === "category" &&
                            effectiveSelectedCategory.category === summary.category;
                          const color = getCategoryColor(index);
                          const totalId = categoryTotalId(index);
                          return (
                            <article
                              key={summary.category}
                              className={`folder ${isSelected ? "active" : ""}`}
                              style={{ "--c": color } as CSSProperties}
                              data-category={summary.category}
                            >
                              <button
                                type="button"
                                className={`folder-toggle funds-category-option ${isSelected ? "active is-active" : ""}`}
                                aria-pressed={isSelected}
                                data-funds-category={summary.category}
                                data-category={summary.category}
                                data-motion="selection"
                                aria-label={overviewCategoryAriaLabel(categoryLabel, share)}
                                aria-describedby={totalId}
                                onClick={() =>
                                  selectExpenseCategory(selectFundsCategory(summary.category), true)
                                }
                              >
                                <div className="folder-main">
                                  <span className="folder-mark" />
                                  <div className="folder-name">
                                    <span className="funds-category-name">
                                      {formatOverviewCategoryCaption(categoryLabel)}
                                    </span>
                                  </div>
                                </div>{" "}
                                <div
                                  id={totalId}
                                  className="folder-amount funds-category-option-total"
                                >
                                  <strong>{formatMoney(summary.amountCents)}</strong>
                                </div>
                              </button>
                            </article>
                          );
                        })}

                        <article
                          className={`folder total-row ${isAllSelected ? "active" : ""}`}
                          data-category="Total"
                        >
                          <button
                            type="button"
                            className={`folder-toggle funds-category-option ${isAllSelected ? "active is-active" : ""}`}
                            aria-pressed={isAllSelected}
                            data-funds-category="all"
                            data-category="Total"
                            aria-label={
                              publishedExpensesCents?.masked
                                ? `Total ${publishedExpensesCents.text}. ${publishedExpensesCents.accessible}`
                                : undefined
                            }
                            data-motion="selection"
                            onClick={() => selectExpenseCategory(ALL_FUNDS_CATEGORIES, true)}
                          >
                            <div className="folder-main">
                              <span className="folder-mark" />
                              <div className="folder-name">
                                <span className="funds-category-name">Total</span>
                              </div>
                            </div>{" "}
                            <div className="folder-amount funds-category-option-total">
                              <strong>{formatMoney(publishedExpensesCents)}</strong>
                            </div>
                          </button>
                        </article>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>
        )}
      </article>

      {hasCategories && (
        <dialog
          ref={explorerDialogRef}
          id="funds-explorer-dialog"
          className="funds-explorer-dialog"
          aria-labelledby="funds-explorer-title"
          aria-describedby={explorerMasked ? `${fundsId}-dialog-policy` : undefined}
          // The dialog element IS the visible panel here (the surface fills the
          // box). Dismissal waits for the full click, which a drag inside the
          // panel cannot produce, and it must start on the panel itself, so a
          // press that begins on a control and ends outside cannot close it. This
          // matches the sign-in dialog's backdrop rule exactly.
          onClick={(event) => {
            if (event.target !== event.currentTarget) return;
            setExplorerOpen(false);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              setExplorerOpen(false);
              return;
            }
            if (event.key !== "Tab") return;
            const dialog = event.currentTarget;
            const focusable = Array.from(
              dialog.querySelectorAll<HTMLElement>(
                'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
              ),
            ).filter(
              (element) =>
                element.getClientRects().length > 0 &&
                element.getAttribute("aria-disabled") !== "true" &&
                !element.closest('[aria-hidden="true"], [inert]') &&
                (typeof element.checkVisibility !== "function" ||
                  element.checkVisibility({ checkVisibilityCSS: true })),
            );
            const first = focusable[0];
            const last = focusable.at(-1);
            if (!first || !last) return;
            if (event.shiftKey && document.activeElement === first) {
              event.preventDefault();
              last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
              event.preventDefault();
              first.focus();
            }
          }}
          onCancel={(event) => {
            event.preventDefault();
            setExplorerOpen(false);
          }}
        >
          {ExplorerContent && (explorerOpen || explorerMounted) ? (
            <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
              {explorerMasked ? (
                <p id={`${fundsId}-dialog-policy`} style={{ margin: "12px 20px 0", fontSize: 14 }}>
                  {csvPolicy}
                </p>
              ) : null}
              {csvError === "explorer" ? (
                <p role="alert" style={{ margin: "12px 20px 0" }}>
                  {csvFailure}
                </p>
              ) : null}
              <ExplorerContent
                active={explorerOpen}
                displayedExpenses={displayedExpenses}
                visibleExpenses={explorerExpenses}
                categorySummaries={categorySummaries}
                selectedExpenseCategory={effectiveExplorerCategory}
                transactionSearch={transactionSearch}
                publicationKey={`${publication.id}:${publication.termId}`}
                transactionsListRef={transactionsListRef}
                categorySelectRef={categorySelectRef}
                onClose={() => setExplorerOpen(false)}
                onSearch={(query) => {
                  setCsvError(null);
                  setTransactionSearch(query);
                }}
                onCategory={(nextCategory) => {
                  setCsvError(null);
                  setExplorerCategory((current) =>
                    isSameFundsCategorySelection(current, nextCategory) ? current : nextCategory,
                  );
                }}
                onDownloadCsv={() =>
                  exportRows(
                    displayedExpenses,
                    effectiveExplorerCategory,
                    transactionSearch.trim().length > 0,
                  )
                }
                onFindDocument={(selectedExpense) => {
                  pendingDocumentHashRef.current = `receipts-${encodeURIComponent(selectedExpense.receipt)}`;
                  setTransactionSearch("");
                  setSelectedExpenseCategory(ALL_FUNDS_CATEGORIES);
                  setExplorerOpen(false);
                }}
              />
            </div>
          ) : null}
        </dialog>
      )}

      {categoryJourneyActive
        ? createPortal(
            <div className="funds-travel-lock active" style={{ pointerEvents: "none" }}>
              <div className="funds-travel-status" role="status" aria-live="polite">
                Showing category documents, then returning to spending.
              </div>
            </div>,
            document.body,
          )
        : null}

      {/* Document-anchored Metric Popover */}
      <div
        className={`metric-popover${activeMetric ? " show" : ""}`}
        id="metricPopover"
        ref={metricPopoverRef}
        role="status"
        aria-live="polite"
        aria-hidden={!activeMetric}
        style={metricPopoverStyle}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="metric-popover-label" id="metricPopoverLabel">
          {activeMetric?.label ?? ""}
        </div>
        <div className="metric-popover-value">
          <strong id="metricPopoverValue">{activeMetric?.percentText ?? ""}</strong>
          <span>
            {activeMetric
              ? activeMetric.percent === null
                ? "percentage unavailable"
                : "of Starting Balance"
              : ""}
          </span>
        </div>
        <div className="metric-popover-track">
          <i
            id="metricPopoverFill"
            style={{ width: `${Math.max(0, Math.min(100, activeMetric?.percent ?? 0))}%` }}
          />
        </div>
        {activeMetric ? (
          <p
            id="metricPopoverDescription"
            style={{
              margin: "6px 0 0",
              color: "var(--ds-ink-subtle)",
            }}
          >
            {activeMetric.description}
          </p>
        ) : null}
      </div>

      {/* Document-anchored Commit Info Popover */}
      {hasCompleteReconciliation ? (
        <div
          className={`commit-popover${commitPopoverOpen ? " show" : ""}`}
          id="commitPopover"
          ref={commitPopoverRef}
          role="status"
          aria-live="polite"
          aria-hidden={!commitPopoverOpen}
          style={commitPopoverStyle}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="commit-popover-head">
            <strong>Semestral Budget</strong>
            <span>{formatMoney(funds.committedCents)}</span>
          </div>
          <p>{SEMESTRAL_BUDGET_EXPLANATION}</p>
          <div className="commit-facts">
            <div>
              <small>Status</small>
              <b>Reserved</b>
            </div>
            <div>
              <small>Effect</small>
              <b>Reduces available funds</b>
            </div>
          </div>
        </div>
      ) : null}
      {children}
    </section>
  );
}
