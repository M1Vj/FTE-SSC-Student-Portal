"use client";

import type { ReactNode } from "react";

export function FormGrid({ children, pairs = false }: { children: ReactNode; pairs?: boolean }) {
  return <div className={`adm-form-grid${pairs ? " adm-form-grid--pairs" : ""}`}>{children}</div>;
}

export function FieldGroup({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <fieldset className="adm-field-group">
      <legend className="adm-field-group__title">{title}</legend>
      {hint ? <p className="adm-field-group__hint">{hint}</p> : null}
      <div className="adm-field-group__body">{children}</div>
    </fieldset>
  );
}
