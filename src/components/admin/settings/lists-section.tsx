"use client";

import { useState } from "react";
import { Button, Card, Error, StatusChip } from "@/components/admin/ui";
import {
  OPTION_LIST_KEYS,
  type OptionListKey,
  type OptionLists,
  type OptionListUsage,
} from "@/domain/site-settings";

const TITLES: Record<OptionListKey, string> = {
  financeCategories: "Finance categories",
  documentTypes: "Document types",
  meetingTypes: "Meeting types",
  payableCategories: "Payable categories",
};

const SINGULAR: Record<OptionListKey, string> = {
  financeCategories: "Category",
  documentTypes: "Document type",
  meetingTypes: "Meeting type",
  payableCategories: "Payable category",
};

const ADD_PLACEHOLDER: Record<OptionListKey, string> = {
  financeCategories: "Add a category",
  documentTypes: "Add a document type",
  meetingTypes: "Add a meeting type",
  payableCategories: "Add a payable category",
};

const ADD_ACTION_LABEL: Record<OptionListKey, string> = {
  financeCategories: "Add category",
  documentTypes: "Add document type",
  meetingTypes: "Add meeting type",
  payableCategories: "Add payable category",
};

export function ListsSection({
  value,
  usage,
  available,
  onChange,
}: {
  value: OptionLists;
  usage?: OptionListUsage | null;
  available: boolean;
  saved: boolean;
  onChange: (value: OptionLists) => void;
}) {
  const [add, setAdd] = useState<Record<OptionListKey, string>>({
    financeCategories: "",
    documentTypes: "",
    meetingTypes: "",
    payableCategories: "",
  });
  const [errors, setErrors] = useState<Partial<Record<OptionListKey, string>>>({});
  function labelError(key: OptionListKey, label: string, index = -1): string | undefined {
    const trimmed = label.trim();
    if (
      !trimmed ||
      trimmed.length > 40 ||
      /[<>]/.test(trimmed) ||
      Array.from(trimmed).some((character) => character.charCodeAt(0) < 32) ||
      /javascript:/i.test(trimmed)
    )
      return "Use 1–40 plain-text characters.";
    if (
      value[key].some(
        (option, i) => i !== index && option.label.trim().toLowerCase() === trimmed.toLowerCase(),
      )
    )
      return "That label is already in this list.";
    if (index === -1 && value[key].some((option) => option.value === trimmed))
      return "That name is already in use. Choose another label.";
  }
  return (
    <Card id="lists" title="Lists">
      <p className="admin-settings-hint">
        Manage the choices in finance, document, meeting and payable forms.
      </p>
      {!available ? (
        <p role="status">Lists are unavailable until the settings update is applied.</p>
      ) : !usage ? (
        <p role="status">List usage is unavailable; reload before editing.</p>
      ) : (
        <>
          <input type="hidden" name="optionLists" value={JSON.stringify(value)} />
          {OPTION_LIST_KEYS.map((key) => {
            const singular = SINGULAR[key];
            const count = value[key].length;
            return (
              <section
                key={key}
                className="admin-lists-group"
                aria-labelledby={`lists-heading-${key}`}
              >
                <div className="admin-lists-group-head">
                  <h3 id={`lists-heading-${key}`} className="admin-lists-group-title">
                    {TITLES[key]}
                  </h3>
                  <span className="admin-lists-count">
                    {count} {count === 1 ? "choice" : "choices"}
                  </span>
                </div>
                <ul className="admin-lists-list">
                  {value[key].map((option, index) => {
                    const useCount = Object.hasOwn(usage[key], option.value)
                      ? usage[key][option.value]
                      : 0;
                    const action = useCount ? (option.archived ? "Restore" : "Archive") : "Remove";
                    const id = `list-${key}-${index}`;
                    const renameError = labelError(key, option.label, index);
                    return (
                      <li
                        key={option.value}
                        className="admin-lists-row"
                        data-archived={option.archived ? "true" : "false"}
                      >
                        <div className="admin-lists-field">
                          <label className="admin-kit-sr-only" htmlFor={id}>
                            {singular} name
                          </label>
                          <input
                            id={id}
                            type="text"
                            className="admin-kit-field__control admin-lists-input"
                            value={option.label}
                            aria-invalid={renameError ? true : undefined}
                            aria-describedby={renameError ? `${id}-error` : undefined}
                            onChange={(event) => {
                              const label = event.currentTarget.value;
                              onChange({
                                ...value,
                                [key]: value[key].map((item, i) =>
                                  i === index ? { ...item, label } : item,
                                ),
                              });
                            }}
                          />
                          {renameError ? <Error id={`${id}-error`}>{renameError}</Error> : null}
                        </div>
                        {option.archived ? <StatusChip tone="muted">Archived</StatusChip> : null}
                        <span className="admin-lists-usage">
                          {useCount === 0
                            ? "Unused"
                            : `${useCount} ${useCount === 1 ? "record" : "records"}`}
                        </span>
                        <Button
                          type="button"
                          variant={useCount ? "ghost" : "danger-ghost"}
                          size="sm"
                          className="admin-lists-action"
                          aria-label={`${action} ${option.label || option.value}`}
                          onClick={() => {
                            if (
                              !option.archived &&
                              value[key].filter((item) => !item.archived).length === 1
                            ) {
                              setErrors((current) => ({
                                ...current,
                                [key]: "Keep at least one active option.",
                              }));
                              return;
                            }
                            setErrors((current) => ({ ...current, [key]: undefined }));
                            const next = useCount
                              ? value[key].map((item, i) =>
                                  i === index ? { ...item, archived: !item.archived } : item,
                                )
                              : value[key].filter((_, i) => i !== index);
                            onChange({ ...value, [key]: next });
                            if (!useCount)
                              requestAnimationFrame(() =>
                                document.getElementById(`list-add-${key}`)?.focus(),
                              );
                          }}
                        >
                          {action}
                        </Button>
                      </li>
                    );
                  })}
                  <li className="admin-lists-row admin-lists-add-row">
                    <div className="admin-lists-field">
                      <label className="admin-kit-sr-only" htmlFor={`list-add-${key}`}>
                        New {singular.toLowerCase()} name
                      </label>
                      <input
                        id={`list-add-${key}`}
                        type="text"
                        className="admin-kit-field__control admin-lists-input"
                        placeholder={ADD_PLACEHOLDER[key]}
                        value={add[key]}
                        aria-invalid={errors[key] ? true : undefined}
                        aria-describedby={errors[key] ? `list-add-${key}-error` : undefined}
                        onChange={(event) => {
                          const label = event.currentTarget.value;
                          setAdd((current) => ({ ...current, [key]: label }));
                          setErrors((current) => ({ ...current, [key]: undefined }));
                        }}
                      />
                      {errors[key] ? (
                        <Error id={`list-add-${key}-error`}>{errors[key]}</Error>
                      ) : null}
                    </div>
                    <span className="admin-lists-usage admin-lists-add-spacer" aria-hidden="true" />
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="admin-lists-action"
                      aria-label={ADD_ACTION_LABEL[key]}
                      onClick={() => {
                        const label = add[key].trim();
                        const error = labelError(key, label);
                        if (error || value[key].length >= 100) {
                          setErrors((current) => ({
                            ...current,
                            [key]: error ?? "Use no more than 100 options.",
                          }));
                          return;
                        }
                        onChange({
                          ...value,
                          [key]: [...value[key], { value: label, label, archived: false }],
                        });
                        setAdd((current) => ({ ...current, [key]: "" }));
                        requestAnimationFrame(() =>
                          document.getElementById(`list-add-${key}`)?.focus(),
                        );
                      }}
                    >
                      Add
                    </Button>
                  </li>
                </ul>
              </section>
            );
          })}
        </>
      )}
    </Card>
  );
}
