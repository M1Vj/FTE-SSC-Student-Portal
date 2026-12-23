import { STUDENT_DETAIL_PLACEHOLDER_EXAMPLES } from "./student-detail-placeholders";

export const STUDENT_ID_EXAMPLE = STUDENT_DETAIL_PLACEHOLDER_EXAMPLES.studentId;
export const STUDENT_ID_PROBLEM = `Use the format ${STUDENT_ID_EXAMPLE}: year, semester, number.`;

/**
 * The one place that knows a school ID: two-digit enrolment year, one-digit semester and
 * five-digit number. Separators are optional but may only sit between those parts, so
 * 2020-0241 or a date is never read as someone else's ID.
 */
export function readStudentId(text: string): string | null {
  const parts = text
    .trim()
    .match(/^([0-9]{2})[\s\p{Pd}\u2212._/,]*([0-9])[\s\p{Pd}\u2212._/,]*([0-9]{5})$/u);
  return parts && parts.slice(1).join("-");
}
