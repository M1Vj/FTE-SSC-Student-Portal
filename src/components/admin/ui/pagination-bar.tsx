"use client";

import { Button } from "./buttons";
import { GuardedLink } from "./guarded-link";

export type PaginationBarProps = {
  page: number;
  pageCount: number;
  total: number;
  pageSize: number;
  onPageChange?: (page: number) => void;
  hrefFor?: (page: number) => string;
  /** Optional callback fired when a hrefFor link navigation is accepted. */
  onPageNavigate?: (page: number, href: string) => void;
};

export function PaginationBar({
  page,
  pageCount,
  onPageChange,
  hrefFor,
  onPageNavigate,
}: PaginationBarProps) {
  const safeCount = Math.max(pageCount, 1);
  if (safeCount === 1) return null;
  const safePage = Math.min(Math.max(page, 1), safeCount);
  const prevDisabled = safePage <= 1;
  const nextDisabled = safePage >= safeCount;
  const pageLinkProps = (targetPage: number, href: string) => ({
    href,
    ...(onPageNavigate
      ? { onNavigationAccepted: () => onPageNavigate(targetPage, href) }
      : undefined),
  });

  const prev = prevDisabled ? null : hrefFor && !onPageChange ? (
    <GuardedLink
      className="admin-kit-button admin-kit-button--secondary"
      {...pageLinkProps(safePage - 1, hrefFor(safePage - 1))}
      aria-label="Go to previous page"
    >
      Previous
    </GuardedLink>
  ) : (
    <Button
      type="button"
      variant="secondary"
      disabled={prevDisabled}
      onClick={() => onPageChange?.(safePage - 1)}
      aria-label="Go to previous page"
    >
      Previous
    </Button>
  );
  const next = nextDisabled ? null : hrefFor && !onPageChange ? (
    <GuardedLink
      className="admin-kit-button admin-kit-button--secondary"
      {...pageLinkProps(safePage + 1, hrefFor(safePage + 1))}
      aria-label="Go to next page"
    >
      Next
    </GuardedLink>
  ) : (
    <Button
      type="button"
      variant="secondary"
      disabled={nextDisabled}
      onClick={() => onPageChange?.(safePage + 1)}
      aria-label="Go to next page"
    >
      Next
    </Button>
  );

  return (
    <nav className="adm-pagination" aria-label="List pages">
      <div className="adm-pagination__controls">
        {prev ?? (
          <Button type="button" variant="secondary" disabled aria-label="Go to previous page">
            Previous
          </Button>
        )}
        <span className="adm-pagination__page" aria-live="polite">
          Page {safePage} of {safeCount}
        </span>
        {next ?? (
          <Button type="button" variant="secondary" disabled aria-label="Go to next page">
            Next
          </Button>
        )}
      </div>
    </nav>
  );
}
