import type { PrivacyNotice } from "@/domain/event-attendance-privacy";
import type { ReactNode } from "react";
import { SelectField, TextField, TextareaField } from "../ui";
import styles from "./privacy-editor.module.css";

export function PrivacyEditor({
  value,
  onChange,
  description,
  fieldPrefix,
  errors,
}: {
  value?: PrivacyNotice;
  onChange: (notice: PrivacyNotice) => void;
  description?: ReactNode;
  fieldPrefix?: string;
  errors?: Readonly<Record<string, string | undefined>>;
}) {
  const notice = value ?? {};
  const labels = {
    version: "Notice version",
    controller: "Data controller",
    contact: "Privacy contact and rights/withdrawal desk",
    purposes: "Processing purposes and fields (including imported roster fields)",
    retention: "Retention, disposal and exceptions (central records, evidence, exports, backups)",
    authority: "Approved basis, sensitive-data authority and participation/withdrawal consequences",
    recipients: "Authorized recipients and hosting/database processors",
  };
  return (
    <fieldset
      className={`ea-privacy-fieldset ${styles.fieldset}`}
      id={fieldPrefix ? `settings-${fieldPrefix}` : undefined}
      tabIndex={fieldPrefix ? -1 : undefined}
    >
      <legend className={`ea-privacy-legend ${styles.legend}`}>
        Approved attendance privacy notice
      </legend>
      {description ? (
        <div className={`ea-privacy-desc ${styles.desc}`}>{description}</div>
      ) : (
        <p className={`ea-privacy-desc ${styles.desc}`}>
          All fields are optional. Share any notice you provide with roster students and the
          exception desk. If the notice has a version, update it when you change the wording.
        </p>
      )}
      <div className={`ea-privacy-fields ${styles.fields}`}>
        <SelectField
          id={fieldPrefix ? `settings-${fieldPrefix}.basis` : undefined}
          error={fieldPrefix ? errors?.[`${fieldPrefix}.basis`] : undefined}
          label="Approved processing basis"
          value={notice.basis ?? ""}
          onChange={(e) => {
            const next = { ...notice };
            const basis = e.target.value;
            if (basis === "consent" || basis === "approved-authority") next.basis = basis;
            else delete next.basis;
            onChange(next);
          }}
        >
          <option value="">Unspecified</option>
          <option value="consent">Consent — genuinely optional participation</option>
          <option value="approved-authority">Approved authority — consent is not the basis</option>
        </SelectField>
        {Object.entries(labels).map(([field, label]) =>
          field === "version" ? (
            <TextField
              key={field}
              id={fieldPrefix ? `settings-${fieldPrefix}.${field}` : undefined}
              error={fieldPrefix ? errors?.[`${fieldPrefix}.${field}`] : undefined}
              label={label}
              required={false}
              maxLength={2000}
              value={notice[field as keyof typeof labels] ?? ""}
              onChange={(e) => onChange({ ...notice, [field]: e.target.value })}
            />
          ) : (
            <TextareaField
              key={field}
              id={fieldPrefix ? `settings-${fieldPrefix}.${field}` : undefined}
              error={fieldPrefix ? errors?.[`${fieldPrefix}.${field}`] : undefined}
              label={label}
              required={false}
              rows={2}
              maxLength={2000}
              value={notice[field as keyof typeof labels] ?? ""}
              onChange={(e) => onChange({ ...notice, [field]: e.target.value })}
            />
          ),
        )}
      </div>
    </fieldset>
  );
}
