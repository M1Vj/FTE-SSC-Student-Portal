/**
 * Pure domain contract for admin-configured student detail input placeholders
 * and placeholder-driven validation.
 *
 * Shared across domain validators, server API routes, admin settings UI, and
 * student-facing forms (Payments and Event Attendance). No `server-only` or DOM APIs.
 *
 * All derived matchers execute in strictly linear time (anchored fixed-quantifier
 * expressions or single-pass string checks — zero catastrophic backtracking / ReDoS).
 */

import { readStudentId, STUDENT_ID_EXAMPLE } from "./student-id";

export const STUDENT_DETAIL_PLACEHOLDER_FIELDS = [
  "studentId",
  "name",
  "program",
  "year",
  "email",
  "mobile",
] as const;

export type StudentDetailPlaceholderField = (typeof STUDENT_DETAIL_PLACEHOLDER_FIELDS)[number];
export type StudentDetailPlaceholders = Record<StudentDetailPlaceholderField, string>;

export const DEFAULT_STUDENT_DETAIL_PLACEHOLDERS: StudentDetailPlaceholders = {
  studentId: "",
  name: "",
  program: "",
  year: "",
  email: "",
  mobile: "",
};

export const STUDENT_DETAIL_PLACEHOLDER_LABELS: Readonly<
  Record<StudentDetailPlaceholderField, string>
> = {
  studentId: "Student ID",
  name: "Full name",
  program: "Program / course",
  year: "Year level",
  email: "Email",
  mobile: "Mobile number",
};

export const STUDENT_DETAIL_PLACEHOLDER_EXAMPLES: Readonly<
  Record<StudentDetailPlaceholderField, string>
> = {
  studentId: STUDENT_ID_EXAMPLE,
  name: "Dela Cruz, Juan",
  program: "BSEd-English",
  year: "3",
  email: "juan@vsu.edu.ph",
  mobile: "0917-123-4567",
};

export const MAX_STUDENT_PLACEHOLDER_LENGTH = 80;

const ALLOWED_FIELD_SET = new Set<string>(STUDENT_DETAIL_PLACEHOLDER_FIELDS);
const GENERIC_EMAIL_DOMAINS = new Set([
  "example.com",
  "example.org",
  "example.net",
  "email.com",
  "domain.com",
]);
const EMAIL_SYNTAX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ROMAN_YEAR = /^(?:I|II|III|IV|V|VI)$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasControlChars(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    if (value.charCodeAt(index) < 32) return true;
  }
  return false;
}

function isCleanPlaceholder(value: string): boolean {
  return (
    value.length <= MAX_STUDENT_PLACEHOLDER_LENGTH &&
    !/[<>]/.test(value) &&
    !hasControlChars(value) &&
    !/javascript:/i.test(value)
  );
}

export function validateStudentDetailPlaceholders(input: unknown): string[] {
  if (!isRecord(input)) {
    return ["studentDetailPlaceholders must be a JSON object."];
  }
  const errors: string[] = [];
  for (const [key, raw] of Object.entries(input)) {
    if (!ALLOWED_FIELD_SET.has(key)) {
      errors.push(`studentDetailPlaceholders contains unsupported field "${key}".`);
      continue;
    }
    if (typeof raw !== "string") {
      errors.push(`studentDetailPlaceholders.${key} must be a string.`);
      continue;
    }
    if (raw.length > MAX_STUDENT_PLACEHOLDER_LENGTH) {
      errors.push(
        `studentDetailPlaceholders.${key} must be at most ${MAX_STUDENT_PLACEHOLDER_LENGTH} characters.`,
      );
      continue;
    }
    if (/[<>]/.test(raw) || hasControlChars(raw) || /javascript:/i.test(raw)) {
      errors.push(
        `studentDetailPlaceholders.${key} must use plain text without markup, scripts, or control characters.`,
      );
    }
  }
  return errors;
}

export function normalizeStudentDetailPlaceholders(input: unknown): StudentDetailPlaceholders {
  const result: StudentDetailPlaceholders = { ...DEFAULT_STUDENT_DETAIL_PLACEHOLDERS };
  if (!isRecord(input)) return result;
  for (const field of STUDENT_DETAIL_PLACEHOLDER_FIELDS) {
    const raw = input[field];
    if (typeof raw !== "string") continue;
    const trimmed = raw.trim();
    if (isCleanPlaceholder(trimmed)) {
      result[field] = trimmed;
    }
  }
  return result;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function stripExamplePrefix(raw: string): { displayExample: string; template: string } {
  const displayExample = raw.trim();
  const stripped = displayExample.replace(/^(?:e\.g\.?:?\s*|eg\.\s*|example:\s*)/i, "").trim();
  return {
    displayExample,
    template: stripped || displayExample,
  };
}

function hasLetter(value: string): boolean {
  return /\p{L}/u.test(value);
}

function isAllCapsTemplate(template: string): boolean {
  const letters = template.match(/\p{L}/gu) ?? [];
  return (
    letters.length >= 4 &&
    template === template.toUpperCase() &&
    template !== template.toLowerCase()
  );
}

type DerivedRule = {
  summary: string;
  example: string;
  test: (trimmedValue: string) => boolean;
};

function buildStructuredRule(displayExample: string, template: string): DerivedRule | null {
  if (!/[A-Za-z0-9]/.test(template)) return null;
  const tokens = template.match(/\d+|[A-Za-z]+|\s+|[^\dA-Za-z\s]/g);
  if (!tokens) return null;
  const parts: string[] = [];
  for (const token of tokens) {
    if (/^\d+$/.test(token)) {
      parts.push(`\\d{${token.length}}`);
    } else if (/^[A-Za-z]+$/.test(token)) {
      parts.push(`[A-Za-z]{${token.length}}`);
    } else if (/^\s+$/.test(token)) {
      parts.push(" ");
    } else {
      parts.push(escapeRegex(token));
    }
  }
  const regex = new RegExp(`^${parts.join("")}$`);
  return {
    summary: `Matches exact pattern ${displayExample}`,
    example: displayExample,
    test: (value) => regex.test(value),
  };
}

function deriveYearRule(displayExample: string, template: string): DerivedRule | null {
  if (/^\d+$/.test(template)) {
    const digits = template.length;
    const regex = new RegExp(`^\\d{${digits}}$`);
    return {
      summary:
        digits === 1
          ? `Single-digit year level, e.g. ${displayExample}`
          : `${digits}-digit year level, e.g. ${displayExample}`,
      example: displayExample,
      test: (value) => regex.test(value),
    };
  }
  const ordinalMatch = /^\d+(?:st|nd|rd|th)\s+([A-Za-z]+)$/i.exec(template);
  if (ordinalMatch) {
    const suffix = ordinalMatch[1]!;
    const regex = new RegExp(`^\\d+(?:st|nd|rd|th)\\s+${escapeRegex(suffix)}$`, "i");
    return {
      summary: `Ordinal number followed by "${suffix}", e.g. ${displayExample}`,
      example: displayExample,
      test: (value) => regex.test(value),
    };
  }
  const prefixMatch = /^([A-Za-z]+)\s+(\d+)$/.exec(template);
  if (prefixMatch) {
    const prefix = prefixMatch[1]!;
    const digits = prefixMatch[2]!.length;
    const regex = new RegExp(`^${escapeRegex(prefix)}\\s+\\d{${digits}}$`, "i");
    return {
      summary: `"${prefix}" followed by a ${digits === 1 ? "single digit" : `${digits}-digit number`}, e.g. ${displayExample}`,
      example: displayExample,
      test: (value) => regex.test(value),
    };
  }
  if (ROMAN_YEAR.test(template)) {
    return {
      summary: `Roman numeral (I–VI), e.g. ${displayExample}`,
      example: displayExample,
      test: (value) => ROMAN_YEAR.test(value),
    };
  }
  return buildStructuredRule(displayExample, template);
}

function deriveNameRule(displayExample: string, template: string): DerivedRule | null {
  if (!hasLetter(template)) return null;
  const allCaps = isAllCapsTemplate(template);
  if (template.includes(",")) {
    const hasInitialHint = /\s\p{L}\.$/u.test(template);
    return {
      summary: allCaps
        ? `Uppercase Last, First format, e.g. ${displayExample}`
        : hasInitialHint
          ? `Last, First format (middle initial optional), e.g. ${displayExample}`
          : `Last, First format, e.g. ${displayExample}`,
      example: displayExample,
      test: (value) => {
        const parts = value.split(",");
        if (parts.length !== 2) return false;
        const [last, rest] = parts;
        if (!last || !rest) return false;
        if (!hasLetter(last.trim())) return false;
        if (!/^\s+\S/.test(rest) || !hasLetter(rest.trim())) return false;
        if (allCaps && value !== value.toUpperCase()) return false;
        return true;
      },
    };
  }
  const words = template.split(/\s+/).filter((word) => hasLetter(word));
  if (words.length >= 2) {
    return {
      summary: allCaps
        ? `Uppercase First Last format (no comma), e.g. ${displayExample}`
        : `First Last format (no comma, at least 2 words), e.g. ${displayExample}`,
      example: displayExample,
      test: (value) => {
        if (value.includes(",")) return false;
        const valueWords = value.split(/\s+/).filter((word) => hasLetter(word));
        if (valueWords.length < 2) return false;
        if (allCaps && value !== value.toUpperCase()) return false;
        return true;
      },
    };
  }
  return {
    summary: allCaps ? `Uppercase name, e.g. ${displayExample}` : `Name, e.g. ${displayExample}`,
    example: displayExample,
    test: (value) => {
      if (!hasLetter(value)) return false;
      if (allCaps && value !== value.toUpperCase()) return false;
      return true;
    },
  };
}

function deriveProgramRule(displayExample: string, template: string): DerivedRule | null {
  if (!/[A-Za-z]/.test(template)) return null;
  const openParen = template.indexOf("(");
  const closeParen = template.lastIndexOf(")");
  if (
    openParen > 0 &&
    closeParen === template.length - 1 &&
    template.indexOf("(", openParen + 1) === -1 &&
    template.indexOf(")") === closeParen
  ) {
    const left = template.slice(0, openParen).trim();
    const inside = template.slice(openParen + 1, closeParen).trim();
    if (/[A-Za-z]/.test(left) && /[A-Za-z0-9]/.test(inside)) {
      return {
        summary: `Program with parenthesized detail, e.g. ${displayExample}`,
        example: displayExample,
        test: (value) => {
          const open = value.indexOf("(");
          const close = value.lastIndexOf(")");
          if (
            open <= 0 ||
            close !== value.length - 1 ||
            value.indexOf("(", open + 1) !== -1 ||
            value.indexOf(")") !== close
          ) {
            return false;
          }
          const valueLeft = value.slice(0, open).trim();
          const valueInside = value.slice(open + 1, close).trim();
          return /[A-Za-z]/.test(valueLeft) && /[A-Za-z0-9]/.test(valueInside);
        },
      };
    }
  }

  for (const separator of ["-", "/"] as const) {
    const idx = template.indexOf(separator);
    if (idx > 0 && idx < template.length - 1) {
      const left = template.slice(0, idx).trim();
      const right = template.slice(idx + 1).trim();
      if (/[A-Za-z]/.test(left) && /[A-Za-z0-9]/.test(right)) {
        return {
          summary: `Program and major separated by "${separator}", e.g. ${displayExample}`,
          example: displayExample,
          test: (value) => {
            const pos = value.indexOf(separator);
            if (pos <= 0 || pos >= value.length - 1) return false;
            const valueLeft = value.slice(0, pos).trim();
            const valueRight = value.slice(pos + 1).trim();
            return /[A-Za-z]/.test(valueLeft) && /[A-Za-z0-9]/.test(valueRight);
          },
        };
      }
    }
  }

  if (!/[\s()/-]/.test(template)) {
    const singleCode = /^[A-Za-z][A-Za-z0-9./-]{1,24}$/;
    return {
      summary: `Single program code without spaces, e.g. ${displayExample}`,
      example: displayExample,
      test: (value) => singleCode.test(value),
    };
  }

  const words = template.split(/\s+/).filter((word) => /[A-Za-z]/.test(word));
  if (words.length >= 2) {
    return {
      summary: `Full program name (at least 2 words), e.g. ${displayExample}`,
      example: displayExample,
      test: (value) => value.split(/\s+/).filter((word) => /[A-Za-z]/.test(word)).length >= 2,
    };
  }

  return {
    summary: `Program name, e.g. ${displayExample}`,
    example: displayExample,
    test: (value) => /[A-Za-z]/.test(value),
  };
}

function deriveEmailRule(displayExample: string, template: string): DerivedRule {
  const domainMatch = /^[^\s@]+@([^\s@]+\.[^\s@]+)$/.exec(template);
  const domain = domainMatch?.[1]?.toLowerCase();
  if (domain && !GENERIC_EMAIL_DOMAINS.has(domain)) {
    return {
      summary: `Valid email ending in @${domain}`,
      example: displayExample,
      test: (value) => EMAIL_SYNTAX.test(value) && value.toLowerCase().endsWith(`@${domain}`),
    };
  }
  return {
    summary: `Valid email address, e.g. ${displayExample}`,
    example: displayExample,
    test: (value) => EMAIL_SYNTAX.test(value),
  };
}

function derivePlaceholderRule(
  field: StudentDetailPlaceholderField,
  rawPlaceholder: string,
): DerivedRule | null {
  const trimmed = rawPlaceholder.trim();
  if (!trimmed) return null;
  const { displayExample, template } = stripExamplePrefix(trimmed);
  if (!template) return null;
  switch (field) {
    case "studentId":
    case "mobile":
      return buildStructuredRule(displayExample, template);
    case "year":
      return deriveYearRule(displayExample, template);
    case "name":
      return deriveNameRule(displayExample, template);
    case "program":
      return deriveProgramRule(displayExample, template);
    case "email":
      return deriveEmailRule(displayExample, template);
  }
}

export function describePlaceholderValidation(
  field: StudentDetailPlaceholderField,
  rawPlaceholder: string,
): { summary: string; example: string } | null {
  const rule = derivePlaceholderRule(field, rawPlaceholder);
  if (!rule) return null;
  return { summary: rule.summary, example: rule.example };
}

export function validateStudentDetailAgainstPlaceholder(
  field: StudentDetailPlaceholderField,
  value: string,
  rawPlaceholder: string,
): string | null {
  const trimmedValue = value.trim();
  const trimmedPlaceholder = rawPlaceholder.trim();
  if (!trimmedPlaceholder || !trimmedValue) return null;
  const rule = derivePlaceholderRule(field, trimmedPlaceholder);
  if (!rule) return null;
  if (rule.test(trimmedValue)) return null;
  // Forms save an ID typed as 23100241 with its dashes, so check the form that is saved.
  const savedId = field === "studentId" ? readStudentId(trimmedValue) : null;
  if (savedId && rule.test(savedId)) return null;
  const suffix = rule.example.endsWith(".") ? "" : ".";
  return `${STUDENT_DETAIL_PLACEHOLDER_LABELS[field]} must follow the format: ${rule.example}${suffix}`;
}

export function validateStudentDetailsAgainstPlaceholders(
  values: Partial<Record<StudentDetailPlaceholderField, string | undefined>>,
  placeholders?: Partial<StudentDetailPlaceholders>,
): { field: StudentDetailPlaceholderField; message: string } | null {
  if (!placeholders) return null;
  for (const field of STUDENT_DETAIL_PLACEHOLDER_FIELDS) {
    const rawValue = values[field];
    const rawPlaceholder = placeholders[field];
    if (typeof rawValue !== "string" || typeof rawPlaceholder !== "string") continue;
    const message = validateStudentDetailAgainstPlaceholder(field, rawValue, rawPlaceholder);
    if (message) return { field, message };
  }
  return null;
}
