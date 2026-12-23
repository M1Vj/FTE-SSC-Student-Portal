import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_SITE_SETTINGS,
  parseSiteSettings,
  siteSettingsToRow,
  validateSiteSettings,
} from "@/domain/site-settings";
import {
  DEFAULT_STUDENT_DETAIL_PLACEHOLDERS,
  MAX_STUDENT_PLACEHOLDER_LENGTH,
  STUDENT_DETAIL_PLACEHOLDER_FIELDS,
  describePlaceholderValidation,
  normalizeStudentDetailPlaceholders,
  validateStudentDetailAgainstPlaceholder,
  validateStudentDetailPlaceholders,
  validateStudentDetailsAgainstPlaceholders,
} from "@/domain/student-detail-placeholders";
import { StudentPlaceholdersSection } from "@/components/admin/settings/student-placeholders-section";
import {
  describeSettingsChange,
  hasUnsavedSettingsEdits,
  validateSettingsDraft,
} from "@/components/admin/settings/settings-helpers";
import {
  dirtySettingsTabs,
  settingsFieldTab,
  settingsHashTab,
} from "@/components/admin/settings/settings-tab-state";
import { PaymentForm } from "@/components/payments/payment-form";
import { paymentFixtures } from "@/domain/payments-fixture";
import { IdentityFields } from "@/components/event-attendance/attendance-ui";

vi.mock("server-only", () => ({}));

describe("student detail placeholder validation derivation", () => {
  it("enforces exact digit/letter/separator templates for studentId", () => {
    expect(validateStudentDetailAgainstPlaceholder("studentId", "24-2-12345", "23-1-00241")).toBe(
      null,
    );
    expect(validateStudentDetailAgainstPlaceholder("studentId", "2024-0001", "23-1-00241")).toBe(
      "Student ID must follow the format: 23-1-00241.",
    );
    // Saved with its dashes, so it meets the format.
    expect(
      validateStudentDetailAgainstPlaceholder("studentId", "23100241", "23-1-00241"),
    ).toBeNull();
    expect(validateStudentDetailAgainstPlaceholder("studentId", "23100241", "VSU-2026-001")).toBe(
      "Student ID must follow the format: VSU-2026-001.",
    );
    expect(validateStudentDetailAgainstPlaceholder("studentId", "23-1-0024", "23-1-00241")).toBe(
      "Student ID must follow the format: 23-1-00241.",
    );

    expect(
      validateStudentDetailAgainstPlaceholder("studentId", "VSU-2026-001", "VSU-2026-001"),
    ).toBe(null);
    expect(
      validateStudentDetailAgainstPlaceholder("studentId", "fte-2025-999", "VSU-2026-001"),
    ).toBe(null);
    expect(validateStudentDetailAgainstPlaceholder("studentId", "2026-001", "VSU-2026-001")).toBe(
      "Student ID must follow the format: VSU-2026-001.",
    );
    expect(validateStudentDetailAgainstPlaceholder("studentId", "VSU-26-001", "VSU-2026-001")).toBe(
      "Student ID must follow the format: VSU-2026-001.",
    );
  });

  it("enforces exact templates for mobile numbers including spaces and plus prefixes", () => {
    expect(
      validateStudentDetailAgainstPlaceholder("mobile", "0999-888-7777", "0917-123-4567"),
    ).toBe(null);
    expect(validateStudentDetailAgainstPlaceholder("mobile", "09171234567", "0917-123-4567")).toBe(
      "Mobile number must follow the format: 0917-123-4567.",
    );

    expect(
      validateStudentDetailAgainstPlaceholder("mobile", "+63 999 111 2222", "+63 917 123 4567"),
    ).toBe(null);
    expect(
      validateStudentDetailAgainstPlaceholder("mobile", "0917 123 4567", "+63 917 123 4567"),
    ).toBe("Mobile number must follow the format: +63 917 123 4567.");
    expect(
      validateStudentDetailAgainstPlaceholder("mobile", "+639171234567", "+63 917 123 4567"),
    ).toBe("Mobile number must follow the format: +63 917 123 4567.");
  });

  it("derives year level rules for digits, ordinals, prefixed numbers, and Roman numerals", () => {
    expect(validateStudentDetailAgainstPlaceholder("year", "1", "3")).toBe(null);
    expect(validateStudentDetailAgainstPlaceholder("year", "4", "3")).toBe(null);
    expect(validateStudentDetailAgainstPlaceholder("year", "3rd Year", "3")).toBe(
      "Year level must follow the format: 3.",
    );
    expect(validateStudentDetailAgainstPlaceholder("year", "12", "3")).toBe(
      "Year level must follow the format: 3.",
    );

    expect(validateStudentDetailAgainstPlaceholder("year", "1st Year", "3rd Year")).toBe(null);
    expect(validateStudentDetailAgainstPlaceholder("year", "4th year", "3rd Year")).toBe(null);
    expect(validateStudentDetailAgainstPlaceholder("year", "3", "3rd Year")).toBe(
      "Year level must follow the format: 3rd Year.",
    );
    expect(validateStudentDetailAgainstPlaceholder("year", "3rd Yr", "3rd Year")).toBe(
      "Year level must follow the format: 3rd Year.",
    );

    expect(validateStudentDetailAgainstPlaceholder("year", "Year 4", "Year 2")).toBe(null);
    expect(validateStudentDetailAgainstPlaceholder("year", "year 1", "Year 2")).toBe(null);
    expect(validateStudentDetailAgainstPlaceholder("year", "2", "Year 2")).toBe(
      "Year level must follow the format: Year 2.",
    );
    expect(validateStudentDetailAgainstPlaceholder("year", "Year 12", "Year 2")).toBe(
      "Year level must follow the format: Year 2.",
    );

    expect(validateStudentDetailAgainstPlaceholder("year", "I", "III")).toBe(null);
    expect(validateStudentDetailAgainstPlaceholder("year", "iv", "III")).toBe(null);
    expect(validateStudentDetailAgainstPlaceholder("year", "3", "III")).toBe(
      "Year level must follow the format: III.",
    );
    expect(validateStudentDetailAgainstPlaceholder("year", "VII", "III")).toBe(
      "Year level must follow the format: III.",
    );
  });

  it("enforces name ordering, comma rules, and uppercase conventions without locking word lengths", () => {
    expect(
      validateStudentDetailAgainstPlaceholder("name", "Santos, Maria Clara", "Dela Cruz, Juan"),
    ).toBe(null);
    expect(
      validateStudentDetailAgainstPlaceholder("name", "Juan Dela Cruz", "Dela Cruz, Juan"),
    ).toBe("Full name must follow the format: Dela Cruz, Juan.");
    expect(
      validateStudentDetailAgainstPlaceholder("name", "Dela Cruz,Juan", "Dela Cruz, Juan"),
    ).toBe("Full name must follow the format: Dela Cruz, Juan.");
    expect(
      validateStudentDetailAgainstPlaceholder("name", "Dela, Cruz, Juan", "Dela Cruz, Juan"),
    ).toBe("Full name must follow the format: Dela Cruz, Juan.");

    expect(
      validateStudentDetailAgainstPlaceholder("name", "SANTOS, MARIA", "DELA CRUZ, JUAN"),
    ).toBe(null);
    expect(
      validateStudentDetailAgainstPlaceholder("name", "Santos, Maria", "DELA CRUZ, JUAN"),
    ).toBe("Full name must follow the format: DELA CRUZ, JUAN.");
    expect(describePlaceholderValidation("name", "DELA CRUZ, JUAN")?.summary).toContain(
      "Uppercase Last, First format",
    );

    expect(
      validateStudentDetailAgainstPlaceholder("name", "Maria Clara Santos", "Juan Dela Cruz"),
    ).toBe(null);
    expect(
      validateStudentDetailAgainstPlaceholder("name", "Dela Cruz, Juan", "Juan Dela Cruz"),
    ).toBe("Full name must follow the format: Juan Dela Cruz.");
    expect(validateStudentDetailAgainstPlaceholder("name", "Madonna", "Juan Dela Cruz")).toBe(
      "Full name must follow the format: Juan Dela Cruz.",
    );

    expect(
      validateStudentDetailAgainstPlaceholder("name", "Dela Cruz, Juan", "Dela Cruz, Juan M."),
    ).toBe(null);
    expect(
      validateStudentDetailAgainstPlaceholder("name", "Dela Cruz, Juan M.", "Dela Cruz, Juan M."),
    ).toBe(null);
    expect(
      validateStudentDetailAgainstPlaceholder(
        "name",
        "Dela Cruz, Juan Miguel",
        "Dela Cruz, Juan M.",
      ),
    ).toBe(null);
    expect(
      validateStudentDetailAgainstPlaceholder("name", "Juan Dela Cruz", "Dela Cruz, Juan M."),
    ).toBe("Full name must follow the format: Dela Cruz, Juan M.");
  });

  it("validates program structures without locking acronym lengths", () => {
    expect(validateStudentDetailAgainstPlaceholder("program", "BSIT", "BSIT")).toBe(null);
    expect(validateStudentDetailAgainstPlaceholder("program", "BSEd", "BSIT")).toBe(null);
    expect(validateStudentDetailAgainstPlaceholder("program", "BEEd", "BSIT")).toBe(null);
    expect(validateStudentDetailAgainstPlaceholder("program", "BTVTEd", "BSIT")).toBe(null);
    expect(
      validateStudentDetailAgainstPlaceholder("program", "Bachelor of Science in IT", "BSIT"),
    ).toBe("Program / course must follow the format: BSIT.");

    expect(validateStudentDetailAgainstPlaceholder("program", "BSEd-Math", "BSEd-English")).toBe(
      null,
    );
    expect(validateStudentDetailAgainstPlaceholder("program", "BTVTEd - FSM", "BSEd-English")).toBe(
      null,
    );
    expect(validateStudentDetailAgainstPlaceholder("program", "BSEd", "BSEd-English")).toBe(
      "Program / course must follow the format: BSEd-English.",
    );
    expect(validateStudentDetailAgainstPlaceholder("program", "BSEd English", "BSEd-English")).toBe(
      "Program / course must follow the format: BSEd-English.",
    );

    expect(
      validateStudentDetailAgainstPlaceholder(
        "program",
        "Bachelor of Elementary Education",
        "Bachelor of Secondary Education",
      ),
    ).toBe(null);
    expect(
      validateStudentDetailAgainstPlaceholder("program", "BEEd", "Bachelor of Secondary Education"),
    ).toBe("Program / course must follow the format: Bachelor of Secondary Education.");

    expect(
      validateStudentDetailAgainstPlaceholder(
        "program",
        "BSEd (Mathematics)",
        "BSIT (Major in Web Dev)",
      ),
    ).toBe(null);
    expect(
      validateStudentDetailAgainstPlaceholder("program", "BSEd", "BSIT (Major in Web Dev)"),
    ).toBe("Program / course must follow the format: BSIT (Major in Web Dev).");
  });

  it("enforces institutional email domains while keeping generic placeholder domains open", () => {
    expect(
      validateStudentDetailAgainstPlaceholder("email", "maria@vsu.edu.ph", "juan@vsu.edu.ph"),
    ).toBe(null);
    expect(
      validateStudentDetailAgainstPlaceholder("email", "MARIA@VSU.EDU.PH", "juan@vsu.edu.ph"),
    ).toBe(null);
    expect(
      validateStudentDetailAgainstPlaceholder("email", "maria@gmail.com", "juan@vsu.edu.ph"),
    ).toBe("Email must follow the format: juan@vsu.edu.ph.");
    expect(describePlaceholderValidation("email", "juan@vsu.edu.ph")?.summary).toBe(
      "Valid email ending in @vsu.edu.ph",
    );

    expect(
      validateStudentDetailAgainstPlaceholder("email", "maria@gmail.com", "user@example.com"),
    ).toBe(null);
    expect(
      validateStudentDetailAgainstPlaceholder("email", "not-an-email", "user@example.com"),
    ).toBe("Email must follow the format: user@example.com.");
  });

  it("strips optional e.g./example prefixes for derivation while preserving displayed example", () => {
    expect(
      validateStudentDetailAgainstPlaceholder("studentId", "24-2-54321", "e.g. 23-1-00241"),
    ).toBe(null);
    expect(validateStudentDetailAgainstPlaceholder("studentId", "bad", "e.g. 23-1-00241")).toBe(
      "Student ID must follow the format: e.g. 23-1-00241.",
    );
    expect(
      validateStudentDetailAgainstPlaceholder("mobile", "0918-555-0199", "eg. 0917-123-4567"),
    ).toBe(null);
    expect(
      validateStudentDetailAgainstPlaceholder(
        "email",
        "ana@vsu.edu.ph",
        "Example: juan@vsu.edu.ph",
      ),
    ).toBe(null);
    expect(describePlaceholderValidation("studentId", "e.g. 23-1-00241")).toEqual({
      summary: "Matches exact pattern e.g. 23-1-00241",
      example: "e.g. 23-1-00241",
    });
  });

  it("treats blank placeholders and blank optional values as unrestricted", () => {
    expect(describePlaceholderValidation("studentId", "")).toBeNull();
    expect(describePlaceholderValidation("studentId", "   ")).toBeNull();
    expect(validateStudentDetailAgainstPlaceholder("studentId", "anything", "")).toBeNull();
    expect(validateStudentDetailAgainstPlaceholder("mobile", "", "0917-123-4567")).toBeNull();
    expect(validateStudentDetailAgainstPlaceholder("mobile", "   ", "0917-123-4567")).toBeNull();
  });

  it("returns the first failing field from validateStudentDetailsAgainstPlaceholders", () => {
    const mismatch = validateStudentDetailsAgainstPlaceholders(
      {
        studentId: "24-1-12345",
        name: "Juan Dela Cruz",
        program: "BSEd-English",
      },
      {
        studentId: "23-1-00241",
        name: "Dela Cruz, Juan",
        program: "BSEd-English",
      },
    );
    expect(mismatch).toEqual({
      field: "name",
      message: "Full name must follow the format: Dela Cruz, Juan.",
    });
  });
});

describe("student detail placeholder schema, persistence, and migration", () => {
  it("rejects markup, scripts, control chars, oversized values, and unknown keys", () => {
    expect(validateStudentDetailPlaceholders(null)).toEqual([
      "studentDetailPlaceholders must be a JSON object.",
    ]);
    expect(validateStudentDetailPlaceholders([])).toEqual([
      "studentDetailPlaceholders must be a JSON object.",
    ]);
    expect(validateStudentDetailPlaceholders({ studentId: "<script>alert(1)</script>" })).toEqual([
      "studentDetailPlaceholders.studentId must use plain text without markup, scripts, or control characters.",
    ]);
    expect(validateStudentDetailPlaceholders({ email: "javascript:alert(1)" })).toEqual([
      "studentDetailPlaceholders.email must use plain text without markup, scripts, or control characters.",
    ]);
    expect(validateStudentDetailPlaceholders({ name: "Line 1\nLine 2" })).toEqual([
      "studentDetailPlaceholders.name must use plain text without markup, scripts, or control characters.",
    ]);
    expect(
      validateStudentDetailPlaceholders({
        program: "x".repeat(MAX_STUDENT_PLACEHOLDER_LENGTH + 1),
      }),
    ).toEqual([
      `studentDetailPlaceholders.program must be at most ${MAX_STUDENT_PLACEHOLDER_LENGTH} characters.`,
    ]);
    expect(validateStudentDetailPlaceholders({ section: "A" })).toEqual([
      'studentDetailPlaceholders contains unsupported field "section".',
    ]);
    expect(validateStudentDetailPlaceholders({ studentId: 123 })).toEqual([
      "studentDetailPlaceholders.studentId must be a string.",
    ]);
    expect(validateStudentDetailPlaceholders({})).toEqual([]);
    expect(validateStudentDetailPlaceholders(DEFAULT_STUDENT_DETAIL_PLACEHOLDERS)).toEqual([]);
  });

  it("normalizes leniently and ignores legacy section keys", () => {
    expect(
      normalizeStudentDetailPlaceholders({
        studentId: " 23-1-00241 ",
        name: "<b>bad</b>",
        section: "A",
      }),
    ).toEqual({
      ...DEFAULT_STUDENT_DETAIL_PLACEHOLDERS,
      studentId: "23-1-00241",
    });
    expect(normalizeStudentDetailPlaceholders(undefined)).toEqual(
      DEFAULT_STUDENT_DETAIL_PLACEHOLDERS,
    );
  });

  it("round-trips through SiteSettings validate, siteSettingsToRow, and parseSiteSettings", () => {
    const custom = {
      studentId: "23-1-00241",
      name: "Dela Cruz, Juan",
      program: "BSEd-English",
      year: "3",
      email: "juan@vsu.edu.ph",
      mobile: "0917-123-4567",
    };
    const checked = validateSiteSettings({
      ...DEFAULT_SITE_SETTINGS,
      studentDetailPlaceholders: custom,
    });
    expect(checked.ok).toBe(true);
    expect(checked.value?.studentDetailPlaceholders).toEqual(custom);
    const row = siteSettingsToRow(checked.value!);
    expect(row.student_detail_placeholders).toEqual(custom);
    expect(parseSiteSettings(row).studentDetailPlaceholders).toEqual(custom);

    const preMigrationRow = siteSettingsToRow({
      ...checked.value!,
      studentDetailPlaceholdersAvailable: false,
    });
    expect(preMigrationRow).not.toHaveProperty("student_detail_placeholders");
  });

  it("handles pre-migration Supabase rows cleanly while allowing unrelated settings saves", async () => {
    const { SupabaseAdminStore } = await import("@/server/admin/supabase-store");
    const { student_detail_placeholders: omitted, ...legacyRow } =
      siteSettingsToRow(DEFAULT_SITE_SETTINGS);
    expect(omitted).toBeDefined();
    const version = "2026-12-04T00:00:00Z";
    const nextVersion = "2026-12-04T00:00:01Z";
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json([{ ...legacyRow, updated_at: version }]))
      .mockResolvedValueOnce(
        Response.json([{ ...legacyRow, tagline: "Updated tagline", updated_at: nextVersion }]),
      )
      .mockResolvedValueOnce(Response.json([{ ...legacyRow, updated_at: nextVersion }]));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const store = new SupabaseAdminStore("https://example.invalid", "fixture-only-key");
      const okResult = await store.saveSiteSettings(
        { ...DEFAULT_SITE_SETTINGS, tagline: "Updated tagline", version },
        { actor: "test", requestId: "req-1" },
      );
      expect(okResult).toMatchObject({
        ok: true,
        data: { studentDetailPlaceholdersAvailable: false, tagline: "Updated tagline" },
      });
      const patchBody = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body));
      expect(patchBody).not.toHaveProperty("student_detail_placeholders");

      const blockedResult = await store.saveSiteSettings(
        {
          ...DEFAULT_SITE_SETTINGS,
          studentDetailPlaceholders: {
            ...DEFAULT_STUDENT_DETAIL_PLACEHOLDERS,
            studentId: "23-1-00241",
          },
          version: nextVersion,
        },
        { actor: "test", requestId: "req-2" },
      );
      expect(blockedResult).toMatchObject({
        ok: false,
        error: {
          code: "invalid_input",
          fieldErrors: { studentDetailPlaceholders: expect.any(String) },
        },
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("ships an additive SQL migration with check constraint for the 6 fields", () => {
    const sqlPath = join(
      process.cwd(),
      "supabase",
      "migrations",
      "20261204000002_site_settings_student_placeholders.sql",
    );
    const sql = readFileSync(sqlPath, "utf8");
    expect(sql).toMatch(/alter table public\.site_settings/i);
    expect(sql).toMatch(
      /add column if not exists student_detail_placeholders jsonb not null default '\{\}'::jsonb/i,
    );
    expect(sql).toMatch(/valid_student_detail_placeholders/);
    expect(sql).toMatch(/site_settings_student_detail_placeholders_valid/);
    for (const field of STUDENT_DETAIL_PLACEHOLDER_FIELDS) {
      expect(sql).toContain(`'${field}'`);
    }
    expect(sql).not.toContain("'section'");
  });

  it("wires admin settings tabs, draft helpers, and student form placeholder attributes", () => {
    expect(settingsHashTab("student-detail-placeholders")).toBe("lists");
    expect(settingsFieldTab("studentDetailPlaceholders")).toBe("lists");
    expect(settingsFieldTab("studentDetailPlaceholders.studentId")).toBe("lists");
    expect(settingsFieldTab("studentDetailPlaceholders-studentId")).toBe("lists");

    const custom = {
      ...DEFAULT_STUDENT_DETAIL_PLACEHOLDERS,
      studentId: "23-1-00241",
      name: "Dela Cruz, Juan",
    };
    const updated = { ...DEFAULT_SITE_SETTINGS, studentDetailPlaceholders: custom };
    expect(hasUnsavedSettingsEdits(updated, DEFAULT_SITE_SETTINGS)).toBe(true);
    expect(dirtySettingsTabs(updated, DEFAULT_SITE_SETTINGS, false).lists).toBe(true);
    expect(describeSettingsChange(DEFAULT_SITE_SETTINGS, updated)).toBe(
      "admin changed Student detail placeholders",
    );
    expect(
      validateSettingsDraft({
        ...DEFAULT_SITE_SETTINGS,
        studentDetailPlaceholders: {
          ...DEFAULT_STUDENT_DETAIL_PLACEHOLDERS,
          studentId: "<b>x</b>",
        },
      }),
    ).toMatchObject({
      "studentDetailPlaceholders.studentId": expect.stringContaining("plain text"),
    });

    const unavailableHtml = renderToStaticMarkup(
      createElement(StudentPlaceholdersSection, {
        value: custom,
        available: false,
        onChange: () => {},
      }),
    );
    expect(unavailableHtml).toContain("unavailable until the settings update is applied");
    expect(unavailableHtml).not.toContain('name="studentDetailPlaceholders"');

    const availableHtml = renderToStaticMarkup(
      createElement(StudentPlaceholdersSection, {
        value: custom,
        available: true,
        onChange: () => {},
      }),
    );
    expect(availableHtml).toContain('id="settings-studentDetailPlaceholders-studentId"');
    expect(availableHtml).toContain("Matches exact pattern 23-1-00241");

    const paymentHtml = renderToStaticMarkup(
      createElement(PaymentForm, {
        payable: paymentFixtures()[0]!,
        studentPlaceholders: custom,
      }),
    );
    expect(paymentHtml).toContain('name="identity-studentId"');
    expect(paymentHtml).toContain('placeholder="23-1-00241"');
    expect(paymentHtml).toContain('placeholder="Dela Cruz, Juan"');

    const attendanceHtml = renderToStaticMarkup(
      createElement(IdentityFields, {
        fields: ["studentId", "name"],
        placeholders: custom,
      }),
    );
    expect(attendanceHtml).toContain('id="ea-field-studentId"');
    expect(attendanceHtml).toContain('placeholder="23-1-00241"');
    expect(attendanceHtml).toContain('placeholder="Dela Cruz, Juan"');
  });
});
