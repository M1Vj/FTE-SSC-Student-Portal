"use client";

import Link from "next/link";
import {
  createContext,
  forwardRef,
  useContext,
  type ComponentProps,
  type MouseEventHandler,
  type ReactNode,
} from "react";
import type { ButtonHTMLAttributes } from "react";
import { GuardedLink } from "./guarded-link";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "danger-ghost";
export type ButtonSize = "md" | "sm";

export const FooterButtonsContext = createContext(false);

function actionIcon(children: ReactNode) {
  if (typeof children !== "string") return undefined;
  if (
    [
      "Log expense",
      "Schedule meeting",
      "New project",
      "Add record",
      "New event",
      "Add officer",
      "Add term",
      "Add objective",
      "Add milestone",
      "Add story section",
      "Add image by URL",
      "Add item",
      "Add note",
    ].includes(children)
  ) {
    return (
      <svg
        viewBox="0 0 20 20"
        width="20"
        height="20"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        aria-hidden="true"
      >
        <path d="M10 4v12M4 10h12" />
      </svg>
    );
  }
  if (children === "Download CSV") {
    return (
      <svg
        viewBox="0 0 20 20"
        width="20"
        height="20"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        aria-hidden="true"
      >
        <path d="M10 3v10m-4-4 4 4 4-4M4 14v3h12v-3" />
      </svg>
    );
  }
}

export type AdminButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: ReactNode;
  loading?: boolean;
  fullWidth?: boolean;
};

function buttonClassName(
  variant: ButtonVariant,
  size: ButtonSize,
  fullWidth: boolean,
  className: string | undefined,
) {
  return [
    "admin-ui-button",
    "admin-kit-button",
    `admin-ui-button--${variant}`,
    `admin-ui-button--${size}`,
    `admin-kit-button--${variant}`,
    `admin-kit-button--${size}`,
    fullWidth && "admin-kit-button--full-width",
    className,
  ]
    .filter(Boolean)
    .join(" ");
}

export const Button = forwardRef<HTMLButtonElement, AdminButtonProps>(function Button(
  {
    variant = "secondary",
    size = "md",
    loading = false,
    fullWidth = false,
    disabled,
    children,
    className,
    icon = actionIcon(children),
    // A kit button never submits a form by accident: the HTML default for
    // <button> is "submit", so callers must opt into submit explicitly.
    type = "button",
    ...props
  }: AdminButtonProps,
  ref,
) {
  const inFooter = useContext(FooterButtonsContext);
  return (
    <button
      ref={ref}
      {...props}
      type={type}
      className={buttonClassName(variant, size, fullWidth, className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
    >
      {icon && !inFooter ? (
        <span className="admin-kit-button__icon" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      {loading ? (
        <span className="admin-ui-button-spinner admin-kit-button__spinner" aria-hidden="true" />
      ) : null}
      <span>{children}</span>
    </button>
  );
});

export type ButtonLinkProps = Omit<ComponentProps<typeof Link>, "className" | "children"> & {
  children: ReactNode;
  className?: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: ReactNode;
  loading?: boolean;
  fullWidth?: boolean;
};

export function ButtonLink({
  variant = "secondary",
  size = "md",
  loading = false,
  fullWidth = false,
  className,
  children,
  icon = actionIcon(children),
  onClick,
  onNavigate,
  ...props
}: ButtonLinkProps) {
  const inFooter = useContext(FooterButtonsContext);
  const handleClick: MouseEventHandler<HTMLAnchorElement> = (event) => {
    onClick?.(event);
    if (loading) event.preventDefault();
  };
  const handleNavigate: NonNullable<ComponentProps<typeof Link>["onNavigate"]> = (event) => {
    onNavigate?.(event);
    if (loading) event.preventDefault();
  };

  return (
    <GuardedLink
      {...props}
      className={buttonClassName(variant, size, fullWidth, className)}
      aria-busy={loading || undefined}
      aria-disabled={loading || undefined}
      tabIndex={loading ? -1 : props.tabIndex}
      onClick={handleClick}
      onNavigate={handleNavigate}
    >
      {icon && !inFooter ? (
        <span className="admin-kit-button__icon" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      {loading ? (
        <span className="admin-ui-button-spinner admin-kit-button__spinner" aria-hidden="true" />
      ) : null}
      <span>{children}</span>
    </GuardedLink>
  );
}

export type IconButtonProps = Omit<AdminButtonProps, "children"> & {
  label: string;
  icon?: ReactNode;
  children?: ReactNode;
};

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, icon, children, className, type = "button", ...props },
  ref,
) {
  const content = icon ?? children ?? "⋯";
  return (
    <Button
      ref={ref}
      {...props}
      type={type}
      className={`admin-ui-icon-button admin-kit-icon-button ${className ?? ""}`.trim()}
      aria-label={label}
      data-tooltip={label}
    >
      <span aria-hidden="true">{content}</span>
    </Button>
  );
});
