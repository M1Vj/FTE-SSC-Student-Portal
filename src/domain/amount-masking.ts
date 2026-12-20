import type { TermExpense, TermProjectPublication, TermPublication } from "./public-board";
import { resolveProjectCardMetaPublic, resolveProjectDetailsPublic } from "./public-board";
import { readProjectReceipts } from "./project-receipts";
import { projectWithPublicSections } from "./project-public-details";

export const AMOUNT_MASKING_MODES = ["leading", "thousands", "all", "off"] as const;
export type AmountMasking = (typeof AMOUNT_MASKING_MODES)[number];
export type PublicAmount = Readonly<{
  text: string;
  accessible: string;
  masked: boolean;
  /** Present only when officers explicitly allow full public amounts. */
  cents?: number;
}>;

export function resolveAmountMasking(value: unknown): AmountMasking {
  return AMOUNT_MASKING_MODES.some((mode) => mode === value) ? (value as AmountMasking) : "leading";
}

const formatter = new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function publicAmount(cents: number, mode: unknown = "leading"): PublicAmount {
  const masking = resolveAmountMasking(mode);
  const full = formatter.format(cents / 100);
  if (masking === "off") return { text: full, accessible: full, masked: false, cents };
  const [whole] = full.split(".");
  const digits = whole.replace(/\D/g, "");
  let index = 0;
  const text =
    masking === "thousands" && digits.length <= 3
      ? `${cents < 0 ? "-" : ""}₱***.**`
      : whole.replace(/\d/g, (digit) => {
          const keep =
            masking === "leading"
              ? index === 0
              : masking === "thousands" && index < digits.length - 3;
          index += 1;
          return keep ? digit : "*";
        }) + ".**";
  const figures = [
    "",
    "one",
    "two",
    "three",
    "four",
    "five",
    "six",
    "seven",
    "eight",
    "nine",
    "ten",
    "eleven",
    "twelve",
    "thirteen",
    "fourteen",
    "fifteen",
    "sixteen",
  ];
  const accessible =
    masking === "leading"
      ? `Amount hidden, ${figures[digits.length] ?? digits.length}-figure amount starting with ${digits[0]}`
      : masking === "thousands" && digits.length > 3
        ? `Amount hidden, about ${Math.floor(Math.abs(cents) / 100000).toLocaleString("en-PH")} thousand pesos`
        : "Amount hidden";
  return {
    text,
    accessible: cents < 0 ? `${accessible}, negative amount` : accessible,
    masked: true,
  };
}

export type PublicExpense = Omit<TermExpense, "amountCents"> & { amountCents: PublicAmount };
export type PublicProject = Omit<TermProjectPublication, "details" | "cardBudgetSpentCents"> & {
  details?: Omit<
    NonNullable<TermProjectPublication["details"]>,
    "budgetPlannedCents" | "budgetSpentCents"
  > & {
    budgetPlannedCents: PublicAmount;
    budgetSpentCents: PublicAmount;
    budgetVariance: PublicAmount;
    spendShare: string | null;
    isOverBudget: boolean;
  };
};
export type PublicProjectCard = Omit<TermProjectPublication, "details" | "cardBudgetSpentCents"> & {
  details?: {
    // SDG badges appear independently of the amount, timeline and committee toggle.
    sdgs: string;
    budgetSpentCents?: PublicAmount;
    timeline?: string;
    owner?: string;
  };
};
export type PublicCategory = {
  category: string;
  amountCents: PublicAmount;
  count: number;
  share: number;
};
export type PublicPublication = Omit<TermPublication, "funds" | "expenses" | "projects"> & {
  funds: { currency: "PHP"; termId: string; spentNote?: string } & Record<
    "openingCents" | "inflowCents" | "outflowCents" | "committedCents" | "availableCents",
    PublicAmount | null
  >;
  expenses: readonly PublicExpense[];
  projects: readonly PublicProjectCard[];
  projectDocumentLinks: readonly {
    receipts: readonly string[];
    documentIds: readonly string[];
  }[];
  finance: {
    categories: readonly PublicCategory[];
    total: PublicAmount;
    sourcePool: PublicAmount | null;
    comparable: boolean;
    complete: boolean;
    availablePct: number | null;
    outflowPct: number | null;
    committedPct: number | null;
    sourcePct: number | null;
  };
};

export function publicProject(
  project: TermProjectPublication,
  mode: unknown = "leading",
): PublicProject {
  const { details, ...restProject } = projectWithPublicSections(project);
  const identity = Object.fromEntries(
    Object.entries(restProject).filter(([key]) => key !== "cardBudgetSpentCents"),
  ) as Omit<TermProjectPublication, "details" | "cardBudgetSpentCents">;
  if (!details) return identity;
  const { budgetPlannedCents: planned, budgetSpentCents: spent, ...rest } = details;
  return {
    ...identity,
    details: {
      ...rest,
      budgetPlannedCents: publicAmount(planned, mode),
      budgetSpentCents: publicAmount(spent, mode),
      budgetVariance: publicAmount(Math.abs(planned - spent), mode),
      spendShare:
        planned > 0 && spent >= 0
          ? `${(Math.round((spent / planned) * 1000) / 10).toFixed(1)}%`
          : null,
      isOverBudget: spent > planned,
    },
  };
}

/** Only fields used by the public project lists may cross their client boundaries. */
export function publicProjectCard(
  project: TermProjectPublication,
  mode: unknown = "leading",
): PublicProjectCard {
  const { id, slug, name, title, status, published, summary, termId, details } = project;
  const detailsPublic = resolveProjectDetailsPublic(status, project.detailsPublic);
  const cardMetaPublic = resolveProjectCardMetaPublic(project.cardMetaPublic);
  const cardSpentCents =
    details && readProjectReceipts(details).length
      ? details.budgetSpentCents
      : !detailsPublic &&
          cardMetaPublic &&
          typeof project.cardBudgetSpentCents === "number" &&
          Number.isSafeInteger(project.cardBudgetSpentCents) &&
          project.cardBudgetSpentCents >= 0
        ? project.cardBudgetSpentCents
        : 0;
  return {
    id,
    slug,
    name,
    title,
    status,
    published,
    summary,
    termId,
    detailsPublic,
    cardMetaPublic,
    ...(published && details
      ? {
          details: {
            sdgs: details.sdgs,
            ...(detailsPublic || cardMetaPublic
              ? {
                  budgetSpentCents: publicAmount(cardSpentCents, mode),
                  timeline: details.timeline,
                  owner: details.owner,
                }
              : {}),
          },
        }
      : {}),
  };
}

/** Apply on the server before a publication is passed across an RSC boundary. */
export function publicPublication(
  publication: TermPublication,
  mode: unknown = "leading",
): PublicPublication {
  const { funds, expenses, projects, ...rest } = publication;
  const total = expenses.reduce((sum, expense) => sum + expense.amountCents, 0);
  const source =
    funds.openingCents !== null && funds.inflowCents !== null
      ? funds.openingCents + funds.inflowCents
      : null;
  const roundShare = (value: number) => Math.round(value * 10) / 10;
  const percentage = (value: number | null) =>
    source !== null && source > 0 && value !== null ? roundShare((value / source) * 100) : null;
  const grouped = new Map<string, { category: string; cents: number; count: number }>();
  for (const expense of expenses) {
    const current = grouped.get(expense.category) ?? {
      category: expense.category,
      cents: 0,
      count: 0,
    };
    current.cents += expense.amountCents;
    current.count += 1;
    grouped.set(expense.category, current);
  }
  const amount = (value: number | null) => (value === null ? null : publicAmount(value, mode));
  return {
    ...rest,
    funds: {
      currency: funds.currency,
      termId: funds.termId,
      openingCents: amount(funds.openingCents),
      inflowCents: amount(funds.inflowCents),
      outflowCents: amount(funds.outflowCents),
      ...(funds.spentNote === undefined ? {} : { spentNote: funds.spentNote }),
      committedCents: amount(funds.committedCents),
      availableCents: amount(funds.availableCents),
    },
    expenses: expenses.map(({ amountCents, ...expense }) => ({
      ...expense,
      amountCents: publicAmount(amountCents, mode),
    })),
    projects: projects.map((project) => publicProjectCard(project, mode)),
    projectDocumentLinks: projects.flatMap((project) => {
      if (!project.published || !resolveProjectDetailsPublic(project.status, project.detailsPublic))
        return [];
      const { details } = projectWithPublicSections(project);
      const receipts = readProjectReceipts(details);
      const documentIds = details?.documents.map(({ id }) => id) ?? [];
      return receipts.length && documentIds.length ? [{ receipts, documentIds }] : [];
    }),
    finance: {
      categories: Array.from(grouped.values())
        .sort(
          (a, b) =>
            b.cents - a.cents || (a.category < b.category ? -1 : a.category > b.category ? 1 : 0),
        )
        .map(({ category, cents, count }) => ({
          category,
          amountCents: publicAmount(cents, mode),
          count,
          share: total > 0 ? roundShare((cents / total) * 100) : 0,
        })),
      total: publicAmount(total, mode),
      sourcePool: amount(source),
      comparable:
        total > 0 && Array.from(grouped.values()).every((category) => category.cents >= 0),
      complete: [
        funds.openingCents,
        funds.inflowCents,
        funds.outflowCents,
        funds.committedCents,
        funds.availableCents,
      ].every((value) => value !== null),
      availablePct: percentage(funds.availableCents),
      outflowPct: percentage(funds.outflowCents),
      committedPct: percentage(funds.committedCents),
      sourcePct: source !== null && source > 0 ? 100 : null,
    },
  };
}
