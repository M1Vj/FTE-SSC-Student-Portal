import type { AcademicTerm } from "./public-board";

export function storyTermLabel(term: Pick<AcademicTerm, "academicYear" | "name">): string {
  return `${term.name} · AY ${academicYearLabel(term.academicYear)}`;
}

export function academicYearLabel(value: string): string {
  return value.replace(
    /^(\d{4})[-–](\d{4})$/,
    (_, start: string, end: string) =>
      `${start}–${start.slice(0, 2) === end.slice(0, 2) ? end.slice(2) : end}`,
  );
}
