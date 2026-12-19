"use client";

import { useEffect, useRef, type ReactNode } from "react";

export function PaymentErrorNotice({
  id,
  children,
  focus = true,
  inline = false,
}: {
  id?: string;
  children: ReactNode;
  focus?: boolean;
  inline?: boolean;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!focus) return;
    ref.current?.focus({ preventScroll: true });
    ref.current?.scrollIntoView({ block: "nearest" });
  }, [focus]);
  return (
    <span
      id={id}
      className={inline ? "pay-error pay-error--inline" : "pay-error"}
      role="alert"
      tabIndex={-1}
      ref={ref}
    >
      <span className="pay-error-icon" aria-hidden="true" />
      <span>{children}</span>
    </span>
  );
}
