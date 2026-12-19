export type PublicFundsValues = {
  openingCents: number;
  inflowCents: number;
  committedCents: number;
  spentOverrideCents: number | null;
  spentNote: string | null;
};

export type PublicFundsEdit = PublicFundsValues & { termId: string; updatedAt: string };

export type PublicFundsEditor = PublicFundsEdit & { publishedSpentCents: number };

export const MAX_PUBLIC_FUNDS_CENTS = 10_000_000_000;
export const PUBLIC_SPENT_NOTE_LIMIT = 200;
export const NEGATIVE_PUBLIC_BALANCE = "Available balance must be zero or more.";

export function isPublicSpentNote(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    Array.from(value).length <= PUBLIC_SPENT_NOTE_LIMIT &&
    !/\p{Cc}/u.test(value)
  );
}

export function publicAvailableCents(
  openingCents: number,
  inflowCents: number,
  spentCents: number,
  committedCents: number,
): number {
  return openingCents + inflowCents - spentCents - committedCents;
}
