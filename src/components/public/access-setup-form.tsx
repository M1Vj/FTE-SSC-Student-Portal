"use client";

import { useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import { completeSetupAction } from "@/server/admin/actions/access";

export function AccessSetupForm({ token }: { token: string }) {
  const [showPassword, setShowPassword] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState({ password: false, confirm: false });
  const [passwordFocused, setPasswordFocused] = useState(false);
  const [confirmFocused, setConfirmFocused] = useState(false);
  const [message, formAction, pending] = useActionState(completeSetupAction, "");
  const passwordRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);
  const submittingRef = useRef(false);

  const showMessage = !pending && message.length > 0;

  useEffect(() => {
    if (!pending) submittingRef.current = false;
  }, [pending]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    if (pending || submittingRef.current) {
      event.preventDefault();
      return;
    }
    const passwordMissing = password.length === 0;
    const confirmMissing = confirm.length === 0;
    setErrors({ password: passwordMissing, confirm: confirmMissing });
    if (!passwordMissing && !confirmMissing) {
      submittingRef.current = true;
      return;
    }
    event.preventDefault();
    if (passwordMissing) passwordRef.current?.focus({ preventScroll: true });
    else confirmRef.current?.focus({ preventScroll: true });
  };

  return (
    <form
      className="public-access-form"
      action={formAction}
      noValidate
      aria-busy={pending || undefined}
      onSubmit={handleSubmit}
    >
      <input type="hidden" name="token" value={token} />
      <div className="public-access-field-group">
        <div
          className={`public-access-floating-field public-access-password-wrap ${
            password.length > 0 ? "has-value" : ""
          } ${passwordFocused ? "is-focused" : ""} ${errors.password ? "is-invalid" : ""}`}
        >
          <input
            id="setup-password"
            ref={passwordRef}
            name="newPassword"
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            placeholder=" "
            required
            maxLength={128}
            aria-invalid={errors.password || undefined}
            aria-describedby={errors.password ? "setup-password-error" : undefined}
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
              if (event.target.value.length > 0) {
                setErrors((current) => ({ ...current, password: false }));
              }
            }}
            onFocus={() => setPasswordFocused(true)}
            onBlur={() => setPasswordFocused(false)}
          />
          <label htmlFor="setup-password">New password</label>
        </div>
        {errors.password ? (
          <p id="setup-password-error" className="public-access-field-error" role="alert">
            Enter a new password
          </p>
        ) : null}
      </div>

      <div className="public-access-field-group">
        <div
          className={`public-access-floating-field public-access-password-wrap ${
            confirm.length > 0 ? "has-value" : ""
          } ${confirmFocused ? "is-focused" : ""} ${errors.confirm ? "is-invalid" : ""}`}
        >
          <input
            id="setup-confirm"
            ref={confirmRef}
            name="confirmPassword"
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            placeholder=" "
            required
            maxLength={128}
            aria-invalid={errors.confirm || undefined}
            aria-describedby={errors.confirm ? "setup-confirm-error" : undefined}
            value={confirm}
            onChange={(event) => {
              setConfirm(event.target.value);
              if (event.target.value.length > 0) {
                setErrors((current) => ({ ...current, confirm: false }));
              }
            }}
            onFocus={() => setConfirmFocused(true)}
            onBlur={() => setConfirmFocused(false)}
          />
          <label htmlFor="setup-confirm">Confirm password</label>
          <button
            className="public-access-password-toggle"
            type="button"
            aria-label={showPassword ? "Hide passwords" : "Show passwords"}
            onClick={() => setShowPassword((visible) => !visible)}
          >
            <span className="public-access-password-toggle-icon" aria-hidden="true">
              {showPassword ? "Hide" : "Show"}
            </span>
          </button>
        </div>
        {errors.confirm ? (
          <p id="setup-confirm-error" className="public-access-field-error" role="alert">
            Repeat the new password
          </p>
        ) : null}
      </div>

      {showMessage ? (
        <p className="public-access-form-error" role="alert">
          {message}
        </p>
      ) : null}

      <button
        className="public-access-submit"
        type="submit"
        disabled={pending}
        aria-disabled={pending}
      >
        {pending ? "Setting password…" : "Set password"}
      </button>
      <p className="public-access-form-notice">Use at least 12 characters.</p>
    </form>
  );
}
