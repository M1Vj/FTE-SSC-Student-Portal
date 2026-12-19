"use client";

import {
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FocusEvent,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";

type FieldCopy = {
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  helpId?: string;
};
type InputProps = InputHTMLAttributes<HTMLInputElement> & FieldCopy;
type TextFieldProps = InputProps & { prefix?: ReactNode; preview?: ReactNode };
type TextLengthValue = string | number | readonly string[] | undefined;

function readableLength(value: TextLengthValue) {
  // Count code points, not UTF-16 units, so one emoji or accented grapheme is
  // one character. This matches isReasonValid, so a counter and a validator
  // can never disagree about the same text.
  if (typeof value === "string") return Array.from(value).length;
  if (typeof value === "number") return Array.from(String(value)).length;
  return Array.from(value ?? "").length;
}

import { HelpTip } from "../help/help-tip";

function FieldLabel({
  id,
  label,
  required,
  helpId,
}: {
  id: string;
  label: string;
  required?: boolean;
  helpId?: string;
}) {
  return (
    <span className="admin-kit-field__label-row">
      <Label htmlFor={id} required={required}>
        {label}
      </Label>
      {helpId ? <HelpTip id={helpId} /> : null}
    </span>
  );
}

function describedBy(
  id: string,
  hint: string | undefined,
  error: string | undefined,
  external: string | undefined,
  counter = false,
) {
  return (
    [external, hint && `${id}-hint`, error && `${id}-error`, counter && `${id}-count`]
      .filter(Boolean)
      .join(" ") || undefined
  );
}

function fieldClassName(className: string | undefined) {
  return ["admin-ui-field", "admin-kit-field", className].filter(Boolean).join(" ");
}

export function Label({
  htmlFor,
  children,
  required = false,
}: {
  htmlFor: string;
  children: ReactNode;
  required?: boolean;
}) {
  return (
    <label className="admin-ui-label admin-kit-field__label" htmlFor={htmlFor}>
      {children}
      {required ? (
        <>
          <span className="admin-kit-field__required" aria-hidden="true">
            *
          </span>
        </>
      ) : null}
    </label>
  );
}

export function Hint({ id, children }: { id: string; children: ReactNode }) {
  return (
    <small className="admin-ui-hint admin-kit-field__hint" id={id}>
      {children}
    </small>
  );
}

export function Error({ id, children }: { id: string; children: ReactNode }) {
  return (
    // role="alert" so an error that appears AFTER interaction (a rejected
    // file, a server failure) is announced; a server-rendered error is simply
    // already present when the page loads.
    <small className="admin-ui-error admin-kit-field__error" id={id} role="alert">
      <svg
        className="admin-kit-field__error-icon"
        viewBox="0 0 16 16"
        aria-hidden="true"
        focusable="false"
      >
        <circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path
          d="M8 4.5v4.2M8 11.3v.2"
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeWidth="1.5"
        />
      </svg>
      <span>{children}</span>
    </small>
  );
}

function CopyAndCounter({
  id,
  hint,
  error,
  count,
  maxLength,
}: {
  id: string;
  hint?: string;
  error?: string;
  count?: number;
  maxLength?: number;
}) {
  return (
    <>
      {hint ? <Hint id={`${id}-hint`}>{hint}</Hint> : null}
      {error ? <Error id={`${id}-error`}>{error}</Error> : null}
      {maxLength !== undefined && (count ?? 0) >= maxLength * 0.8 ? (
        // Not a live region: a character counter that announced every keystroke
        // made screen-reader users listen to the field instead of their input.
        // The field's own hint and error carry the state that matters.
        <small className="admin-kit-field__counter" id={`${id}-count`}>
          {count ?? 0}/{maxLength}
        </small>
      ) : null}
    </>
  );
}

function useCharacterCount(value: TextLengthValue, defaultValue: TextLengthValue) {
  const [uncontrolledCount, setUncontrolledCount] = useState(() =>
    readableLength(value ?? defaultValue),
  );
  return [
    value === undefined ? uncontrolledCount : readableLength(value),
    setUncontrolledCount,
  ] as const;
}

export function TextField({
  label,
  hint,
  error,
  id: suppliedId,
  type = "text",
  required = false,
  maxLength,
  prefix,
  preview,
  helpId,
  value,
  defaultValue,
  className,
  "aria-describedby": external,
  "aria-required": ariaRequired,
  onChange,
  ...props
}: TextFieldProps) {
  const generated = useId();
  const id = suppliedId ?? generated;
  const [count, setCount] = useCharacterCount(value, defaultValue);
  const handleChange: InputHTMLAttributes<HTMLInputElement>["onChange"] = (event) => {
    setCount(Array.from(event.currentTarget.value).length);
    onChange?.(event);
  };
  return (
    <div className={fieldClassName(className)}>
      <FieldLabel id={id} label={label} required={required} helpId={helpId} />
      {prefix ? (
        <div className="admin-kit-field__money">
          <span className="admin-kit-field__money-prefix" aria-hidden="true">
            {prefix}
          </span>
          {/* The peso sign is decorative for sighted users, so the currency is
              announced once in text instead. */}
          <span className="admin-kit-sr-only">{prefix}</span>
          <input
            {...props}
            className="admin-kit-field__control admin-kit-field__control--prefixed"
            id={id}
            type={type}
            required={required || undefined}
            aria-required={required || ariaRequired || undefined}
            aria-invalid={error ? true : props["aria-invalid"]}
            aria-describedby={describedBy(
              id,
              hint,
              error,
              external,
              maxLength !== undefined && count >= maxLength * 0.8,
            )}
            maxLength={maxLength}
            value={value}
            defaultValue={value === undefined ? defaultValue : undefined}
            onChange={handleChange}
          />
        </div>
      ) : (
        <input
          {...props}
          className="admin-kit-field__control"
          id={id}
          type={type}
          required={required || undefined}
          aria-required={required || ariaRequired || undefined}
          aria-invalid={error ? true : props["aria-invalid"]}
          aria-describedby={describedBy(
            id,
            hint,
            error,
            external,
            maxLength !== undefined && count >= maxLength * 0.8,
          )}
          maxLength={maxLength}
          value={value}
          defaultValue={value === undefined ? defaultValue : undefined}
          onChange={handleChange}
        />
      )}
      {preview}
      <CopyAndCounter id={id} hint={hint} error={error} count={count} maxLength={maxLength} />
    </div>
  );
}

export function TextareaField({
  label,
  hint,
  error,
  id: suppliedId,
  required = false,
  maxLength,
  helpId,
  value,
  defaultValue,
  className,
  "aria-describedby": external,
  "aria-required": ariaRequired,
  onChange,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & FieldCopy) {
  const generated = useId();
  const id = suppliedId ?? generated;
  const [count, setCount] = useCharacterCount(value, defaultValue);
  const handleChange: TextareaHTMLAttributes<HTMLTextAreaElement>["onChange"] = (event) => {
    setCount(Array.from(event.currentTarget.value).length);
    onChange?.(event);
  };
  return (
    <div className={fieldClassName(className)}>
      <FieldLabel id={id} label={label} required={required} helpId={helpId} />
      <textarea
        {...props}
        className="admin-kit-field__control"
        id={id}
        required={required || undefined}
        aria-required={required || ariaRequired || undefined}
        aria-invalid={error ? true : props["aria-invalid"]}
        aria-describedby={describedBy(
          id,
          hint,
          error,
          external,
          maxLength !== undefined && count >= maxLength * 0.8,
        )}
        maxLength={maxLength}
        value={value}
        defaultValue={value === undefined ? defaultValue : undefined}
        onChange={handleChange}
      />
      <CopyAndCounter id={id} hint={hint} error={error} count={count} maxLength={maxLength} />
    </div>
  );
}

export function SelectField({
  label,
  hint,
  error,
  id: suppliedId,
  required = false,
  helpId,
  className,
  "aria-describedby": external,
  "aria-required": ariaRequired,
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & FieldCopy) {
  const generated = useId();
  const id = suppliedId ?? generated;
  return (
    <div className={fieldClassName(className)}>
      <FieldLabel id={id} label={label} required={required} helpId={helpId} />
      <select
        {...props}
        className="admin-kit-field__control"
        id={id}
        required={required || undefined}
        aria-required={required || ariaRequired || undefined}
        aria-invalid={error ? true : props["aria-invalid"]}
        aria-describedby={describedBy(id, hint, error, external)}
      >
        {children}
      </select>
      <CopyAndCounter id={id} hint={hint} error={error} />
    </div>
  );
}

export function NumberField({ label, ...props }: InputProps) {
  return <TextField {...props} label={label} type="number" />;
}

export function DateField({ label, ...props }: InputProps) {
  return <TextField {...props} label={label} type="date" />;
}

export type FileFieldProps = Omit<InputProps, "type" | "value" | "defaultValue" | "onChange"> & {
  onChange?: InputHTMLAttributes<HTMLInputElement>["onChange"];
  onFilesChange?: (files: readonly File[]) => void;
  maxBytes?: number;
};

export function formatFileSize(bytes: number) {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"] as const;
  let size = bytes / 1024;
  let unitIndex = 0;
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }
  return `${size.toFixed(1)} ${units[unitIndex]}`;
}

export function getFileValidationError(
  files: readonly Pick<File, "name" | "size" | "type">[],
  accept?: string,
  maxBytes?: number,
) {
  const byteLimit =
    maxBytes !== undefined && Number.isFinite(maxBytes) ? Math.max(0, maxBytes) : undefined;
  const oversized =
    byteLimit === undefined ? undefined : files.find((file) => file.size > byteLimit);
  if (oversized && byteLimit !== undefined) {
    return `${oversized.name} is ${formatFileSize(oversized.size)}. The maximum allowed size is ${formatFileSize(byteLimit)}.`;
  }

  const acceptedTypes =
    accept
      ?.split(",")
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean) ?? [];
  if (acceptedTypes.length === 0) return undefined;
  const invalid = files.find(
    (file) =>
      !acceptedTypes.some((type) => {
        if (type.startsWith(".")) return file.name.toLowerCase().endsWith(type);
        if (type.endsWith("/*")) return file.type.toLowerCase().startsWith(type.slice(0, -1));
        return file.type.toLowerCase() === type;
      }),
  );
  return invalid ? `${invalid.name} must match ${accept}.` : undefined;
}

export function FileField({
  label,
  hint,
  error,
  id: suppliedId,
  required = false,
  helpId,
  disabled = false,
  className,
  accept,
  multiple = false,
  maxBytes,
  onChange,
  onFilesChange,
  "aria-describedby": external,
  "aria-required": ariaRequired,
  ...props
}: FileFieldProps) {
  const generated = useId();
  const id = suppliedId ?? generated;
  const inputRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<readonly File[]>([]);
  const [dragging, setDragging] = useState(false);
  const [selectionError, setSelectionError] = useState<string>();
  const byteLimit =
    maxBytes !== undefined && Number.isFinite(maxBytes) ? Math.max(0, maxBytes) : undefined;
  const oversizedFile =
    byteLimit === undefined ? undefined : files.find((file) => file.size > byteLimit);
  const sizeError =
    oversizedFile && byteLimit !== undefined
      ? `${oversizedFile.name} is ${formatFileSize(oversizedFile.size)}. The maximum allowed size is ${formatFileSize(byteLimit)}.`
      : undefined;
  const visibleError = sizeError ?? selectionError ?? error;

  function chooseFiles(nextFiles: readonly File[]) {
    const chosen = multiple ? nextFiles : nextFiles.slice(0, 1);
    setFiles(chosen);
    const rejected = getFileValidationError(chosen, accept, maxBytes);
    setSelectionError(rejected);
    onFilesChange?.(rejected ? [] : chosen);
    return rejected;
  }

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const rejected = chooseFiles(Array.from(event.currentTarget.files ?? []));
    if (rejected) {
      event.currentTarget.value = "";
      return;
    }
    onChange?.(event);
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    if (!disabled) setDragging(true);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    if (disabled) return;
    const chosen = multiple
      ? Array.from(event.dataTransfer.files)
      : Array.from(event.dataTransfer.files).slice(0, 1);
    const rejected = getFileValidationError(chosen, accept, maxBytes);
    if (rejected) {
      if (inputRef.current) inputRef.current.value = "";
      chooseFiles(chosen);
      return;
    }
    const input = inputRef.current;
    if (!input) {
      chooseFiles(chosen);
      return;
    }
    const transfer = new DataTransfer();
    chosen.forEach((file) => transfer.items.add(file));
    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    if (event.currentTarget === event.target) setDragging(false);
  }

  return (
    <div className={fieldClassName(className)}>
      <FieldLabel id={id} label={label} required={required} helpId={helpId} />
      <div
        className={`admin-kit-file-dropzone${dragging ? " is-dragging" : ""}`}
        onDragOver={handleDragOver}
        onDrop={handleDrop}
        onDragLeave={handleDragLeave}
        aria-describedby={describedBy(id, hint, visibleError, external)}
      >
        <input
          {...props}
          ref={inputRef}
          className="admin-kit-file__input admin-kit-sr-only"
          id={id}
          type="file"
          accept={accept}
          multiple={multiple}
          disabled={disabled}
          tabIndex={-1}
          required={required || undefined}
          aria-required={required || ariaRequired || undefined}
          aria-invalid={visibleError ? true : props["aria-invalid"]}
          aria-describedby={describedBy(id, hint, visibleError, external)}
          onChange={handleChange}
        />
        <p>Drop {multiple ? "files" : "a file"} here or choose from this device.</p>
        <button
          className="admin-kit-button admin-kit-button--secondary"
          type="button"
          disabled={disabled}
          onClick={() => inputRef.current?.click()}
        >
          Choose {multiple ? "files" : "file"}
        </button>
      </div>
      {files.length > 0 ? (
        <ul className="admin-kit-file__list">
          {files.map((file, index) => (
            <li className="admin-kit-file__selected" key={`${file.name}-${file.size}-${index}`}>
              {file.name} — {formatFileSize(file.size)}
            </li>
          ))}
        </ul>
      ) : null}
      <CopyAndCounter id={id} hint={hint} error={visibleError} />
    </div>
  );
}

export type MoneyFieldProps = Omit<InputProps, "value" | "defaultValue" | "type" | "onChange"> & {
  valueCents?: number | null;
  defaultValueCents?: number | null;
  onCentsChange?: (cents: number | null) => void;
  /**
   * Amounts are nonnegative by default. Credit workflows may explicitly allow
   * negatives; a stricter domain floor belongs in minCents.
   */
  allowNegative?: boolean;
  minCents?: number;
  maxCents?: number;
};

/**
 * Parses a decimal amount string to integer cents without binary float error
 * (e.g. 19.99 * 100 = 1998.999...). Splits on the decimal point and pads the
 * fraction, so "19.99" is exactly 1999.
 */
function amountToCents(raw: string): number | null {
  const text = raw.trim();
  if (text.length > 24) return null;
  if (!/^-?\d+(\.\d{1,2})?$/.test(text)) return null;
  const negative = text.startsWith("-");
  const [whole, fraction = ""] = text.replace("-", "").split(".");
  const exact = BigInt(whole!) * 100n + BigInt((fraction + "00").slice(0, 2));
  if (exact > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  const cents = Number(exact);
  return negative ? -cents : cents;
}

function moneyValue(cents: number | null | undefined) {
  return cents === null || cents === undefined || !Number.isFinite(cents)
    ? ""
    : (cents / 100).toFixed(2);
}

export function formatMoneyCents(cents: number | null | undefined) {
  return moneyValue(cents);
}

/**
 * ART §4 display format for money: "₱11,500.00" (grouping + peso sign).
 * Use this for every rendered amount (KeyFigures, tables, showcases);
 * formatMoneyCents is the plain input-draft form, not a display format.
 */
const pesoDisplay = new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
  minimumFractionDigits: 2,
});

export function formatMoneyDisplay(cents: number | null | undefined) {
  if (cents === null || cents === undefined || !Number.isFinite(cents)) return "";
  return pesoDisplay.format(cents / 100);
}

export function MoneyField({
  label,
  helpId,
  valueCents,
  defaultValueCents,
  onCentsChange,
  onBlur,
  onFocus,
  allowNegative = false,
  minCents,
  maxCents = 10_000_000_000,
  error: externalError,
  ...props
}: MoneyFieldProps) {
  const [draftValue, setDraftValue] = useState(() => moneyValue(valueCents ?? defaultValueCents));
  const [isEditing, setIsEditing] = useState(false);
  // A draft the field cannot parse stays visible with an inline error; the
  // field never silently destroys typed input by reformatting it to "".
  const [parseError, setParseError] = useState<string | null>(null);
  // While a parse error stands, the draft stays on screen (never revert to
  // the server value, or the typed input would vanish behind the error).
  const value =
    parseError !== null
      ? draftValue
      : valueCents !== undefined && !isEditing
        ? moneyValue(valueCents)
        : draftValue;

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const nextValue = event.currentTarget.value;
    setDraftValue(nextValue);
    setParseError(null);
    if (nextValue.trim() === "") {
      // An empty string here is ambiguous: it is either a genuine clear or a
      // type=number sanitisation of an intermediate keystroke ("84500e" reads
      // as ""). Keystrokes never commit upward; only blur resolves emptiness.
      return;
    }
    // Intermediate states ("1e", "1.", ".", "-") are not yet valid amounts:
    // they stay a local draft only. The last valid amount stays committed
    // upward, so a keystroke can never be read downstream as "cleared".
    const cents = amountToCents(nextValue);
    if (cents === null) return;
    if (!allowNegative && cents < 0) {
      // Policy-rejected input never reaches the page as a value.
      setParseError("Negative amounts are not allowed.");
      return;
    }
    if (minCents !== undefined && cents < minCents) {
      setParseError(`Enter at least ${formatMoneyDisplay(minCents)}.`);
      return;
    }
    if (cents > maxCents) {
      setParseError(`Enter at most ${formatMoneyDisplay(maxCents)}.`);
      return;
    }
    onCentsChange?.(cents);
  }

  function handleFocus(event: FocusEvent<HTMLInputElement>) {
    setDraftValue(event.currentTarget.value);
    setIsEditing(true);
    setParseError(null);
    onFocus?.(event);
  }

  function handleBlur(event: FocusEvent<HTMLInputElement>) {
    const raw = event.currentTarget.value;
    if (raw.trim() === "" && event.currentTarget.validity.badInput) {
      setDraftValue(moneyValue(valueCents ?? defaultValueCents));
      setParseError("Enter an amount like 115.00.");
      setIsEditing(false);
      onBlur?.(event);
      return;
    }
    if (raw.trim() === "") {
      // Clearing the field is a deliberate act and does commit null.
      setParseError(null);
      setDraftValue("");
      setIsEditing(false);
      onCentsChange?.(null);
      onBlur?.(event);
      return;
    }
    const cents = amountToCents(raw);
    if (cents === null) {
      // Unparseable input (e.g. "1e"): keep the draft on screen and say so.
      // The last valid amount stays committed upward, so a typo can never be
      // read downstream as "the officer cleared this field".
      setParseError("Enter an amount like 115.00.");
      setIsEditing(false);
      onBlur?.(event);
      return;
    }
    if (!allowNegative && cents < 0) {
      // Refused: keep the last valid amount committed so the caller never
      // stores a value the field itself rejected, and never roll back a
      // draft the officer can still correct.
      setParseError("Negative amounts are not allowed.");
      setIsEditing(false);
      onBlur?.(event);
      return;
    }
    if (minCents !== undefined && cents < minCents) {
      setParseError(`Enter at least ${formatMoneyDisplay(minCents)}.`);
      setIsEditing(false);
      onBlur?.(event);
      return;
    }
    if (cents > maxCents) {
      setParseError(`Enter at most ${formatMoneyDisplay(maxCents)}.`);
      setIsEditing(false);
      onBlur?.(event);
      return;
    }
    setParseError(null);
    setDraftValue(moneyValue(cents));
    setIsEditing(false);
    onCentsChange?.(cents);
    onBlur?.(event);
  }

  return (
    <TextField
      {...props}
      label={label}
      helpId={helpId}
      type="number"
      inputMode="decimal"
      step="0.01"
      prefix="₱"
      value={value}
      error={externalError ?? parseError ?? undefined}
      onChange={handleChange}
      onFocus={handleFocus}
      onBlur={handleBlur}
    />
  );
}

export function CheckboxField({
  label,
  hint,
  error,
  id: suppliedId,
  required = false,
  helpId,
  className,
  "aria-describedby": external,
  "aria-required": ariaRequired,
  ...props
}: Omit<InputProps, "value">) {
  const generated = useId();
  const id = suppliedId ?? generated;
  return (
    <div
      className={fieldClassName(["admin-kit-field--checkbox", className].filter(Boolean).join(" "))}
    >
      <FieldLabel id={id} label={label} required={required} helpId={helpId} />
      <label className="admin-kit-field__toggle-target" htmlFor={id}>
        <input
          {...props}
          className="admin-kit-field__check"
          id={id}
          type="checkbox"
          required={required || undefined}
          aria-required={required || ariaRequired || undefined}
          aria-invalid={error ? true : props["aria-invalid"]}
          aria-describedby={describedBy(id, hint, error, external)}
        />
      </label>
      <CopyAndCounter id={id} hint={hint} error={error} />
    </div>
  );
}

export function SwitchField({
  label,
  hint,
  error,
  id: suppliedId,
  required = false,
  helpId,
  className,
  "aria-describedby": external,
  "aria-required": ariaRequired,
  ...props
}: Omit<InputProps, "value">) {
  const generated = useId();
  const id = suppliedId ?? generated;
  return (
    <div
      className={fieldClassName(["admin-kit-field--switch", className].filter(Boolean).join(" "))}
    >
      <FieldLabel id={id} label={label} required={required} helpId={helpId} />
      <label className="admin-kit-field__toggle-target" htmlFor={id}>
        <input
          {...props}
          className="admin-kit-field__switch"
          id={id}
          type="checkbox"
          role="switch"
          required={required || undefined}
          aria-required={required || ariaRequired || undefined}
          aria-invalid={error ? true : props["aria-invalid"]}
          aria-describedby={describedBy(id, hint, error, external)}
        />
      </label>
      <CopyAndCounter id={id} hint={hint} error={error} />
    </div>
  );
}

export type RadioOption = {
  value: string;
  label: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
};
export type RadioGroupFieldProps = FieldCopy & {
  id?: string;
  name: string;
  options: readonly RadioOption[];
  value?: string;
  defaultValue?: string;
  disabled?: boolean;
  /** "cards" (a stacked list with descriptions) or "segmented" (one 40/44px row). */
  variant?: "cards" | "segmented";
  onChange?: InputHTMLAttributes<HTMLInputElement>["onChange"];
};

export function RadioGroupField({
  id: suppliedId,
  name,
  label,
  options,
  value,
  defaultValue,
  onChange,
  hint,
  error,
  required = false,
  helpId,
  disabled = false,
  variant = "cards",
}: RadioGroupFieldProps) {
  const generated = useId();
  const id = suppliedId ?? generated;
  return (
    <fieldset
      className={`admin-kit-field admin-kit-radio-group admin-kit-radio-group--${variant}`}
      id={id}
      tabIndex={-1}
      aria-labelledby={`${id}-label`}
      aria-describedby={describedBy(id, hint, error, undefined)}
      disabled={disabled}
    >
      {/* The legend holds only the label text: the HelpTip sits beside the
          legend element, and the fieldset names itself from the label span,
          so the help button never folds into the group's accessible name. */}
      <legend className="admin-kit-field__label">
        <span className="admin-kit-radio-group__legend" id={`${id}-label`}>
          {label}
          {required ? (
            <>
              <span className="admin-kit-field__required" aria-hidden="true">
                *
              </span>
              <span className="admin-kit-sr-only"> required</span>
            </>
          ) : null}
        </span>
      </legend>
      {helpId ? (
        <span className="admin-kit-radio-group__help">
          <HelpTip id={helpId} />
        </span>
      ) : null}
      <div className="admin-kit-radio-group__options">
        {options.map((option) => (
          <label className="admin-kit-radio-option" key={option.value}>
            <input
              type="radio"
              name={name}
              value={option.value}
              required={required || undefined}
              disabled={disabled || option.disabled}
              checked={value === undefined ? undefined : value === option.value}
              defaultChecked={value === undefined ? defaultValue === option.value : undefined}
              onChange={onChange}
            />
            <span>
              <span className="admin-kit-radio-option__label">{option.label}</span>
              {option.description ? (
                <span className="admin-kit-radio-option__description">{option.description}</span>
              ) : null}
            </span>
          </label>
        ))}
      </div>
      <CopyAndCounter id={id} hint={hint} error={error} />
    </fieldset>
  );
}
