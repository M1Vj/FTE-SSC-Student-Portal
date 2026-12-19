"use client";

import { Button, Card, TextField } from "@/components/admin/ui";
import {
  MAX_STUDENT_PLACEHOLDER_LENGTH,
  STUDENT_DETAIL_PLACEHOLDER_EXAMPLES,
  STUDENT_DETAIL_PLACEHOLDER_FIELDS,
  STUDENT_DETAIL_PLACEHOLDER_LABELS,
  describePlaceholderValidation,
  type StudentDetailPlaceholders,
} from "@/domain/student-detail-placeholders";

export function StudentPlaceholdersSection({
  value,
  available,
  errors,
  onChange,
}: {
  value: StudentDetailPlaceholders;
  available: boolean;
  errors?: Readonly<Record<string, string | undefined>>;
  onChange: (value: StudentDetailPlaceholders) => void;
}) {
  return (
    <Card id="student-detail-placeholders" title="Student detail placeholders">
      <p className="admin-settings-hint">
        Set example placeholder text for student detail inputs on Payment and Event Attendance
        forms. Student entries are validated to follow the same format as each placeholder; leave a
        field blank to accept any valid input.
      </p>
      {!available ? (
        <p role="status">
          Student detail placeholders are unavailable until the settings update is applied.
        </p>
      ) : (
        <>
          <input type="hidden" name="studentDetailPlaceholders" value={JSON.stringify(value)} />
          <div className="admin-settings-fields">
            {STUDENT_DETAIL_PLACEHOLDER_FIELDS.map((field) => {
              const current = value[field] ?? "";
              const preview = describePlaceholderValidation(field, current);
              const error = errors?.[`studentDetailPlaceholders.${field}`];
              const id = `settings-studentDetailPlaceholders-${field}`;
              return (
                <div className="admin-settings-field" key={field}>
                  <TextField
                    id={id}
                    label={STUDENT_DETAIL_PLACEHOLDER_LABELS[field]}
                    placeholder={`e.g. ${STUDENT_DETAIL_PLACEHOLDER_EXAMPLES[field]}`}
                    value={current}
                    maxLength={MAX_STUDENT_PLACEHOLDER_LENGTH}
                    error={error}
                    hint={
                      preview
                        ? `Validation rule: ${preview.summary}`
                        : "No format restriction (accepts any valid input)."
                    }
                    onChange={(event) =>
                      onChange({
                        ...value,
                        [field]: event.currentTarget.value,
                      })
                    }
                  />
                  {current !== "" ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="admin-settings-reset-field"
                      aria-label={`Clear ${STUDENT_DETAIL_PLACEHOLDER_LABELS[field]} placeholder`}
                      onClick={() => onChange({ ...value, [field]: "" })}
                    >
                      Clear
                    </Button>
                  ) : null}
                </div>
              );
            })}
          </div>
        </>
      )}
    </Card>
  );
}
