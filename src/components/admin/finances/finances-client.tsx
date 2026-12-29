"use client";
import { useOptionSettings } from "@/components/admin/settings/lists-context";
import { allOptions, optionLabel } from "@/domain/site-settings";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { PlusIcon } from "@/components/ui/icons";
import { formatMoney } from "@/domain/fixture";
import type { AdminExpense, AdminFundsSummary } from "@/domain/admin-data";
import {
  Button,
  FilterMenu,
  HelpTip,
  PageToolbar,
  PaginationBar,
  ScrollTable,
  SortMenu,
  StatusChip,
  Surface,
  usePageTitle,
  useToast,
  type FilterMenuGroup,
} from "@/components/admin/ui";
import { buildExpenseCsv } from "./spending-preview";
import { ExpenseDetailDialog, ExpenseFormDialog, ExpenseVoidDialog } from "./expense-sheets";
import { ScrollTableEmpty, ScrollTableNoMatches } from "@/components/admin/ui/scroll-table";
import { LoadError } from "@/components/admin/ui/states";
import type { PublicFundsEditor } from "@/domain/public-funds";
import { PublicFundsPanel } from "./public-funds-panel";
import { DocumentList } from "@/components/admin/shared/document-list";
import {
  EXPENSE_SORTS,
  EXPENSE_STATUS_OPTIONS,
  FINANCE_PAGE_SIZE,
  STATUS_LABEL,
  STATUS_TONE,
  buildExpenseProjectMap,
  categoryCounts,
  clampPage,
  expenseMatchesReceipt,
  filterExpenses,
  financePageSizeForWidth,
  formatExpenseDate,
  formatExpenseDateShort,
  nextReceiptNumber,
  normalizeExpenseSort,
  normalizeExpenseStatus,
  projectLinksWithExpenses,
  type ExpenseProject,
  readMultiParam,
  readRawMultiParam,
  sortExpenses,
  summarizeSelectedValues,
  todayIso,
  writeCategorySelection,
} from "./finances-lib";

type FormState = { kind: "log" } | { kind: "edit"; receipt: string } | null;

export function FinancesLoadError() {
  usePageTitle({ title: "Finances" });
  const router = useRouter();
  return <LoadError what="finances" onRetry={() => router.refresh()} />;
}

export function FinancesClient({
  expenses,
  summary,
  publicFunds,
  termLabel,
  termId,
  projects,
  allowCorrections,
  dataDegraded = null,
  legacyDocuments,
}: {
  expenses: readonly AdminExpense[];
  summary: AdminFundsSummary;
  publicFunds: PublicFundsEditor | null;
  termLabel: string;
  termId?: string;
  categories: readonly string[];
  projects: readonly ExpenseProject[];
  allowCorrections: boolean;
  /** Non-blocking load-failure notice from the server (adversary F4); null when all reads succeed. */
  dataDegraded?: string | null;
  legacyDocuments?: ReactNode;
}) {
  const optionSettings = useOptionSettings();
  const categories = useMemo(
    () => [
      ...new Set([
        ...allOptions(optionSettings, "financeCategories").map((option) => option.value),
        ...expenses.map((expense) => expense.category),
      ]),
    ],
    [optionSettings, expenses],
  );
  usePageTitle({ title: "Finances" });
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const notify = useToast();
  const currentQuery = useRef(searchParams.toString());
  // Council V2-M2: the figures fade follows metrics, never a static mask.
  const figuresRef = useRef<HTMLDivElement | null>(null);
  const syncFiguresFade = useCallback(() => {
    const el = figuresRef.current;
    if (!el) return;
    const canScroll = el.scrollWidth > el.clientWidth + 1;
    const pastStart = el.scrollLeft > 1;
    const beforeEnd = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    el.dataset.scrollStart = canScroll && pastStart ? "true" : "false";
    el.dataset.scrollEnd = canScroll && beforeEnd ? "true" : "false";
  }, []);

  useEffect(() => {
    currentQuery.current = searchParams.toString();
  }, [searchParams]);

  const queryParam = searchParams.get("q") ?? "";
  const statusParam = normalizeExpenseStatus(searchParams.get("status"));
  const sortParam = normalizeExpenseSort(searchParams.get("sort"));
  const receiptParam = searchParams.get("receipt");
  const selectedCategories = useMemo(
    () => readMultiParam(searchParams, "category", categories),
    [searchParams, categories],
  );
  const projectLinks = useMemo(
    () => projectLinksWithExpenses(projects, expenses),
    [projects, expenses],
  );
  const knownProjectSlugs = useMemo(() => projectLinks.map((link) => link.slug), [projectLinks]);
  const selectedProjects = useMemo(
    () => readMultiParam(searchParams, "project", knownProjectSlugs),
    [searchParams, knownProjectSlugs],
  );
  const rawSelectedCategories = useMemo(
    () => readRawMultiParam(searchParams, "category", categories),
    [searchParams, categories],
  );
  const rawSelectedProjects = useMemo(
    () => readRawMultiParam(searchParams, "project", knownProjectSlugs),
    [searchParams, knownProjectSlugs],
  );

  const writeUrl = useCallback(
    (query: string, push: boolean) => {
      currentQuery.current = query;
      const url = query === "" ? pathname : `${pathname}?${query}`;
      if (push) router.push(url, { scroll: false });
      else router.replace(url, { scroll: false });
    },
    [router, pathname],
  );

  const updateFilters = useCallback(
    (patch: Record<string, string | string[] | null>) => {
      const next = new URLSearchParams(currentQuery.current);
      for (const [key, value] of Object.entries(patch)) {
        if (key === "category") {
          const values =
            value === null || value === "__all__" ? [] : Array.isArray(value) ? value : [value];
          writeCategorySelection(next, values);
          continue;
        }
        next.delete(key);
        if (value === null || value === "__all__") continue;
        if (Array.isArray(value) && value.some((entry) => entry.includes(","))) {
          for (const entry of value) next.append(key, entry);
          continue;
        }
        const joined = Array.isArray(value) ? value.join(",") : value;
        if (joined !== "") next.set(key, joined);
      }
      if (!("receipt" in patch)) next.delete("page");
      // Deliberate: filter/search/sort commits use replace so Back skips
      // intermediate filter steps (v3 lesson 8); only pagination pushes and
      // is step-restorable. The e2e "Back and forward restore the filtered
      // view" plus the two-step Back assertion lock this. (Adversary F6.)
      writeUrl(next.toString(), false);
    },
    [writeUrl],
  );

  const setPage = useCallback(
    (page: number) => {
      const next = new URLSearchParams(currentQuery.current);
      if (page <= 1) next.delete("page");
      else next.set("page", String(page));
      writeUrl(next.toString(), true);
    },
    [writeUrl],
  );

  const openReceipt = useCallback(
    (receipt: string | null) => {
      const next = new URLSearchParams(currentQuery.current);
      if (receipt === null) next.delete("receipt");
      else next.set("receipt", receipt);
      writeUrl(next.toString(), false);
    },
    [writeUrl],
  );

  const projectByReceipt = useMemo(() => buildExpenseProjectMap(projects), [projects]);

  function projectTitleOf(receipt: string): string | null {
    return projectByReceipt.get(receipt)?.title ?? null;
  }

  const baseForCounts = useMemo(
    () =>
      filterExpenses(expenses, {
        q: queryParam,
        category: "all",
        status: statusParam,
        projectSlugs: rawSelectedProjects,
        projectOf: (row) => projectByReceipt.get(row.receipt)?.slug ?? null,
      }),
    [expenses, queryParam, statusParam, rawSelectedProjects, projectByReceipt],
  );
  const categoryCountRows = useMemo(() => categoryCounts(baseForCounts), [baseForCounts]);
  const projectCountRows = useMemo(
    () =>
      filterExpenses(expenses, {
        q: queryParam,
        category: "all",
        status: statusParam,
        categories: selectedCategories,
      }),
    [expenses, queryParam, statusParam, selectedCategories],
  );
  const sorted = useMemo(() => {
    const filtered = filterExpenses(expenses, {
      q: queryParam,
      category: "all",
      status: statusParam,
      categories: selectedCategories,
      // Explicit project ticks only: an absent project param must not hide
      // expenses that no project links to (their projectOf is null).
      projectSlugs: rawSelectedProjects,
      projectOf: (row) => projectByReceipt.get(row.receipt)?.slug ?? null,
    });
    return sortExpenses(filtered, sortParam);
  }, [
    expenses,
    queryParam,
    statusParam,
    selectedCategories,
    rawSelectedProjects,
    sortParam,
    projectByReceipt,
  ]);
  const [viewport, setViewport] = useState<{ width: number; short: boolean } | null>(null);
  useEffect(() => {
    const update = () =>
      setViewport({ width: window.innerWidth, short: window.innerHeight <= 800 });
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  const pageSize = viewport?.short
    ? FINANCE_PAGE_SIZE
    : financePageSizeForWidth(viewport?.width ?? 1440);
  const pageCount = Math.max(1, Math.ceil(sorted.length / pageSize));
  const page = clampPage(Number(searchParams.get("page") ?? "1"), pageCount);
  const pageRows = sorted.slice((page - 1) * pageSize, page * pageSize);

  const setDraftQuery = useCallback(
    (value: string) => updateFilters({ q: value.trim() || null }),
    [updateFilters],
  );

  const groups: readonly FilterMenuGroup[] = useMemo(
    () => [
      {
        id: "status",
        label: "Status",
        type: "radio",
        options: EXPENSE_STATUS_OPTIONS,
        value: statusParam,
        defaultValue: "all",
        onChange: (value) => {
          const next = Array.isArray(value) ? value[0] : value;
          updateFilters({ status: next === "all" ? null : next });
        },
        helpId: "finances.filter-status",
      },
      {
        id: "category",
        label: "Category",
        type: "checkbox",
        options: categories.map((value) => ({
          value,
          label: optionLabel(optionSettings, "financeCategories", value),
          count: categoryCountRows.find((row) => row.value === value)?.count ?? 0,
        })),
        value: rawSelectedCategories,
        defaultValue: [],
        onChange: (value) => {
          const next = Array.isArray(value) ? value : [value];
          updateFilters({ category: next });
        },
        helpId: "finances.filter-category",
      },
      ...(projectLinks.length > 0
        ? [
            {
              id: "project",
              label: "Project",
              type: "checkbox",
              options: projectLinks.map((option) => ({
                value: option.slug,
                label: option.title,
                count: projectCountRows.filter(
                  (row) => projectByReceipt.get(row.receipt)?.slug === option.slug,
                ).length,
              })),
              value: rawSelectedProjects,
              defaultValue: [],
              onChange: (nextValue: string | string[]) => {
                const next = Array.isArray(nextValue) ? nextValue : [nextValue];
                updateFilters(
                  next.length === 0 ? { project: "__all__" } : { project: next.join(",") },
                );
              },
              helpId: "finances.filter-project",
            } as FilterMenuGroup,
          ]
        : []),
    ],
    [
      optionSettings,
      statusParam,
      categories,
      categoryCountRows,
      rawSelectedCategories,
      projectLinks,
      projectCountRows,
      projectByReceipt,
      rawSelectedProjects,
      updateFilters,
    ],
  );

  const clearGroup = useCallback((key: string) => updateFilters({ [key]: null }), [updateFilters]);

  // Single-value token removal: dropping the last ticked value clears the
  // group param (empty selection means "all" per readMultiParam).
  const removeCategoryToken = useCallback(
    (value: string) => {
      const remaining = selectedCategories.filter((entry) => entry !== value);
      updateFilters({ category: remaining.length === 0 ? null : remaining });
    },
    [selectedCategories, updateFilters],
  );
  const removeProjectToken = useCallback(
    (slug: string) => {
      const remaining = selectedProjects.filter((entry) => entry !== slug);
      updateFilters({ project: remaining.length === 0 ? null : remaining });
    },
    [selectedProjects, updateFilters],
  );

  const activeFilters = useMemo(() => {
    const statusLabel =
      statusParam === "Approved"
        ? "Approved (Not public yet)"
        : statusParam === "Published"
          ? "Published"
          : "Voided";
    // Visual F1: one short token per selected value (never a joined list),
    // collapsing to "N selected" past two values so the tokens row stays
    // within two rows at 390px. Token width is additionally capped with
    // ellipsis in the page CSS.
    const categoryTokens =
      rawSelectedCategories.length === 0
        ? []
        : summarizeSelectedValues(selectedCategories, 2).map((entry) =>
            entry.kind === "collapsed"
              ? {
                  key: "category",
                  label: `Category: ${entry.count} selected`,
                  onRemove: () => clearGroup("category"),
                }
              : {
                  key: `category-${entry.value}`,
                  label: optionLabel(optionSettings, "financeCategories", entry.value),
                  onRemove: () => removeCategoryToken(entry.value),
                },
          );
    const chosenProjects = projectLinks.filter((link) => rawSelectedProjects.includes(link.slug));
    const projectTokens =
      rawSelectedProjects.length === 0
        ? []
        : summarizeSelectedValues(
            chosenProjects.map((link) => link.slug),
            2,
          ).map((entry) =>
            entry.kind === "collapsed"
              ? {
                  key: "project",
                  label: `Project: ${entry.count} selected`,
                  onRemove: () => clearGroup("project"),
                }
              : {
                  key: `project-${entry.value}`,
                  label:
                    chosenProjects.find((link) => link.slug === entry.value)?.title ?? entry.value,
                  onRemove: () => removeProjectToken(entry.value),
                },
          );
    return [
      ...(statusParam !== "all"
        ? [{ key: "status", label: `Status: ${statusLabel}`, onRemove: () => clearGroup("status") }]
        : []),
      ...categoryTokens,
      ...projectTokens,
    ];
  }, [
    optionSettings,
    statusParam,
    selectedCategories,
    projectLinks,
    rawSelectedCategories,
    rawSelectedProjects,
    clearGroup,
    removeCategoryToken,
    removeProjectToken,
  ]);
  const activeCount =
    Number(statusParam !== "all") +
    Number(rawSelectedCategories.length > 0) +
    Number(rawSelectedProjects.length > 0);
  const clearFilters = useCallback(() => {
    updateFilters({ q: null, status: null, category: null, project: null });
  }, [updateFilters]);
  const hasActiveFilters =
    queryParam !== "" ||
    statusParam !== "all" ||
    rawSelectedCategories.length > 0 ||
    rawSelectedProjects.length > 0;

  const [form, setForm] = useState<FormState>(null);
  const [formKey, setFormKey] = useState(0);
  const detailExpense = expenseMatchesReceipt(expenses, receiptParam);
  // Adversary FIN-A: the void dialog derives its expense from the live list
  // by receipt (never a state snapshot), so a router.refresh() after a
  // version conflict delivers the fresh stamp and the armed retry can fire.
  const [voidReceipt, setVoidReceipt] = useState<string | null>(null);
  const voidExpense = expenseMatchesReceipt(expenses, voidReceipt);

  function openForm(next: Exclude<FormState, null>) {
    setForm(next);
    setFormKey((key) => key + 1);
  }

  function downloadCsv() {
    if (!sorted.length) return;
    try {
      const csv = buildExpenseCsv(
        sorted.map((expense) => ({
          receipt: expense.receipt,
          description: expense.description,
          category: optionLabel(optionSettings, "financeCategories", expense.category),
          amountCents: expense.amountCents,
          date: expense.transactedOn,
          status: expense.status,
        })),
      );
      const term =
        termLabel
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "") || "term";
      const anchor = document.createElement("a");
      anchor.download = `fte-ssc-admin-expenses-${term}-${hasActiveFilters ? "filtered" : "all"}.csv`;
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      try {
        anchor.href = url;
        document.body.appendChild(anchor);
        anchor.click();
      } finally {
        anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      notify(`CSV download started for ${resultText}.`);
    } catch {
      notify("Could not start the CSV download. Check your browser settings and try again.", {
        tone: "danger",
      });
    }
  }

  const resultText = `${sorted.length} ${sorted.length === 1 ? "expense" : "expenses"}`;
  const negativeBalance = summary.availableCents < 0;
  const figures = [
    {
      label: "Balance",
      value: summary.availableCents,
      danger: negativeBalance,
      help: "finances.balance",
      scope: "Funds still available",
    },
    {
      label: "Spent",
      value: summary.spentCents,
      help: "finances.spent",
      scope: "This term, including “Not yet public” expenses",
    },
    {
      label: "Semestral Budget",
      value: summary.committedCents,
      help: "finances.committed",
      scope: "Funds reserved this term",
    },
  ];
  useEffect(() => {
    syncFiguresFade();
    window.addEventListener("resize", syncFiguresFade);
    return () => window.removeEventListener("resize", syncFiguresFade);
  }, [syncFiguresFade, summary]);

  return (
    <div className="adm-list-page fin-page">
      <div className="fin-top-grid">
        <PublicFundsPanel
          funds={termId && publicFunds?.termId !== termId ? null : publicFunds}
          termLabel={termLabel}
          termId={termId}
          retryFunds={() => router.refresh()}
        />
        {termId && (
          <DocumentList
            key={`documents-${termId}`}
            parent={{ section: "finances", id: termId }}
            allowCorrections={allowCorrections}
          />
        )}
      </div>
      {legacyDocuments}
      <PageToolbar
        label="Finances filters"
        search={{
          label: "Search expenses",
          placeholder:
            viewport && viewport.width < 480 ? "Search finances" : "Description or receipt",
          value: queryParam,
          debounceMs: 300,
          onChange: setDraftQuery,
        }}
        filter={
          <FilterMenu
            groups={groups}
            activeCount={activeCount}
            onClear={clearFilters}
            dataTour="finances-filter"
          />
        }
        sort={
          <SortMenu
            options={EXPENSE_SORTS.map((option) => ({ value: option.value, label: option.label }))}
            value={sortParam}
            onChange={(value) => updateFilters({ sort: value === "date-desc" ? null : value })}
          />
        }
        secondary={
          <Button
            type="button"
            className="fin-download"
            onClick={downloadCsv}
            disabled={sorted.length === 0}
            title={
              sorted.length ? `Export all ${resultText} across pages` : "No expenses to export"
            }
          >
            Download CSV
          </Button>
        }
        primary={
          <span data-tour="finances-log">
            <Button
              variant="primary"
              size="sm"
              icon={<PlusIcon aria-hidden="true" />}
              onClick={() => openForm({ kind: "log" })}
            >
              Log expense
            </Button>
          </span>
        }
        activeFilters={activeFilters}
        onClearAll={clearFilters}
      />

      {/* Visual F3: phone lock-in — .fin-surface stacks the Surface header
          (result text over KeyFigures, 8px gap, left-aligned) below 768px.
          Locked by the 390px geometry e2e. */}
      {/* Adversary F4: surface a non-blocking notice when the project list or
          admin settings fell back (the PROJECT filter group / Correct menu
          silently disappear otherwise). Funds/expense load failures still
          propagate to the shared admin error boundary with Retry. */}
      {dataDegraded ? (
        // Audit B: this note is server-rendered with its text already inside
        // the region, so role="status" could never announce it. Plain content
        // is announced when the officer lands on the page.
        // The notice promises a reload, so it carries the control that does it
        // (server-rendered, so it works before hydration).
        <p className="fin-degraded-note">
          {dataDegraded}{" "}
          <a
            className="fin-degraded-retry"
            href={`${pathname}${searchParams.toString() ? `?${searchParams.toString()}` : ""}`}
          >
            Reload
          </a>
        </p>
      ) : null}
      <div className="fin-surface">
        <Surface
          variant="list"
          label="Expenses"
          tourTarget="finances-list"
          header={{
            // Audit A: the count changes on filter, sort and page changes, so it
            // is a polite live region; a bare <p> announced nothing.
            start: <p role="status">{resultText}</p>,
            end: (
              <div
                data-tour="finances-balance"
                ref={figuresRef}
                className="fin-figures-scroll"
                onScroll={syncFiguresFade}
              >
                <div className="adm-key-figures">
                  {figures.map(({ label, value, help, scope, danger }) => (
                    <span className="adm-key-figures__item" key={label}>
                      <span className="adm-key-figures__label">
                        {label}
                        <HelpTip id={help} />
                      </span>
                      <strong
                        className={`adm-key-figures__value${danger ? " adm-key-figures__danger" : ""}`}
                      >
                        {formatMoney(value)}
                      </strong>
                      <span className="fin-figure-scope">{scope}</span>
                    </span>
                  ))}
                </div>
              </div>
            ),
          }}
          footer={
            viewport !== null && pageCount > 1 ? (
              <PaginationBar
                page={page}
                pageCount={pageCount}
                total={sorted.length}
                pageSize={pageSize}
                onPageChange={(next) => setPage(next)}
              />
            ) : undefined
          }
        >
          <ScrollTable<AdminExpense>
            caption="Expenses"
            loading={viewport === null}
            loadingLabel="Loading expenses"
            columns={[
              {
                key: "date",
                header: "Date",
                // Council V2-M3: the date never wraps to three lines.
                render: (row) => (
                  <span className="fin-date">{formatExpenseDate(row.transactedOn)}</span>
                ),
              },
              {
                key: "description",
                header: "Description",
                render: (row) => (
                  <span className="fin-desc">
                    <span className="fin-desc__text" title={row.description}>
                      {row.description}
                    </span>
                    <span className="fin-desc__receipt">{row.receipt}</span>
                  </span>
                ),
              },
              {
                key: "category",
                header: "Category",
                render: (row) => (
                  <span
                    className="fin-desc__text fin-category"
                    title={optionLabel(optionSettings, "financeCategories", row.category)}
                  >
                    {optionLabel(optionSettings, "financeCategories", row.category)}
                  </span>
                ),
              },
              {
                key: "project",
                header: "Project",
                // Visual F7: the unlinked-project em-dash is an absence, not a
                // value — render it in the existing muted receipt style so it
                // never competes with real project names.
                render: (row) => {
                  const title = projectTitleOf(row.receipt);
                  if (title)
                    return (
                      <span className="fin-desc__text" title={title}>
                        {title}
                      </span>
                    );
                  return (
                    <>
                      <span className="fin-desc__receipt" aria-hidden="true">
                        —
                      </span>
                      <span className="admin-kit-sr-only">No linked project</span>
                    </>
                  );
                },
              },
              {
                key: "amount",
                header: "Amount",
                align: "end",
                render: (row) => (
                  <span
                    className={
                      row.status === "Voided" ? "fin-amount fin-amount--voided" : "fin-amount"
                    }
                  >
                    {formatMoney(row.amountCents)}
                  </span>
                ),
              },
              {
                key: "status",
                header: "Status",
                render: (row) => (
                  <StatusChip tone={STATUS_TONE[row.status]}>{STATUS_LABEL[row.status]}</StatusChip>
                ),
              },
            ]}
            rows={pageRows}
            rowKey={(row) => row.receipt}
            onRowOpen={(row) => openReceipt(row.receipt)}
            // WCAG 2.5.3: the opener's accessible name must contain the
            // visible cell text, and the date is the first cell, so it comes
            // first in the name too.
            rowLabel={(row) =>
              `${formatExpenseDateShort(row.transactedOn)}, ${row.description}, ${row.receipt}`
            }
            mobile={{
              primary: (row) => row.description,
              meta: (row) => {
                const project = projectTitleOf(row.receipt);
                return (
                  <>
                    {row.receipt} ·{" "}
                    <span className="fin-date">{formatExpenseDateShort(row.transactedOn)}</span> ·{" "}
                    {optionLabel(optionSettings, "financeCategories", row.category)}
                    {project && <span className="fin-mobile-project">Project: {project}</span>}
                  </>
                );
              },
              trailing: (row) => (
                <span className="fin-mobile-trailing">
                  <span
                    className={
                      row.status === "Voided" ? "fin-amount fin-amount--voided" : "fin-amount"
                    }
                  >
                    {formatMoney(row.amountCents)}
                  </span>
                  <StatusChip tone={STATUS_TONE[row.status]}>{STATUS_LABEL[row.status]}</StatusChip>
                </span>
              ),
            }}
            emptyState={
              hasActiveFilters ? (
                <ScrollTableNoMatches onReset={clearFilters} />
              ) : (
                <ScrollTableEmpty
                  title="No expenses yet"
                  description="Log an expense to start the ledger."
                />
              )
            }
            tourTarget="finances-row"
          />
        </Surface>
      </div>

      {form ? (
        <ExpenseFormDialog
          key={`fin-form-${formKey}`}
          open
          onOpenChange={(next) => {
            if (!next) setForm(null);
          }}
          mode={form.kind === "edit" ? { kind: "edit", receipt: form.receipt } : { kind: "log" }}
          term={termId ? { id: termId, label: termLabel } : undefined}
          expense={
            form.kind === "edit" ? (expenseMatchesReceipt(expenses, form.receipt) ?? null) : null
          }
          categories={categories}
          suggestedReceipt={nextReceiptNumber(expenses.map((expense) => expense.receipt))}
          today={todayIso()}
        />
      ) : null}

      {detailExpense && !voidExpense && !form ? (
        <ExpenseDetailDialog
          key={detailExpense.receipt}
          expense={detailExpense}
          termId={termId}
          projectTitle={projectTitleOf(detailExpense.receipt)}
          categories={categories}
          allowCorrections={allowCorrections}
          onClose={() => openReceipt(null)}
          onEdit={(receipt) => {
            openReceipt(null);
            openForm({ kind: "edit", receipt });
          }}
          onVoidRequest={(expense) => setVoidReceipt(expense.receipt)}
        />
      ) : null}

      {voidExpense ? (
        <ExpenseVoidDialog
          expense={voidExpense}
          open
          onOpenChange={(next) => {
            if (!next) setVoidReceipt(null);
          }}
          onVoided={() => {
            setVoidReceipt(null);
            openReceipt(null);
          }}
        />
      ) : null}
    </div>
  );
}
