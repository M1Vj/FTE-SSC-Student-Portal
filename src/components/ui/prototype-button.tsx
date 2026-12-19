"use client";

import type { ReactNode } from "react";
import { Button } from "./primitives";
import { useToast } from "./toast";

export function PrototypeButton({
  children,
  message,
  variant = "default",
  disabled,
  type = "button",
}: {
  children: ReactNode;
  message: string;
  variant?: "default" | "primary" | "quiet";
  disabled?: boolean;
  type?: "button" | "submit";
}) {
  const toast = useToast();
  return (
    <Button variant={variant} type={type} disabled={disabled} onClick={() => toast(message)}>
      {children}
    </Button>
  );
}
