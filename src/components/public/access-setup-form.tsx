"use client";

import { useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import { completeSetupAction } from "@/server/admin/actions/access";

export function SetupRecovery() {
  return (
    <p className="public-access-form-notice">
      Already submitted a password but didn’t get confirmation? First,{" "}
      <a className="public-access-help-link" href="/access" rel="noreferrer">
        sign in
      </a>{" "}
      with the password you chose.
    </p>
  );
}

export function AccessSetupForm({ token }: { token: string }) {
  const [showPassword, setShowPassword] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState({ password: "", confirm: "" });
  const [showServerMessage, setShowServerMessage] = useState(true);
  const [passwordFocused, setPasswordFocused] = useState(false);
  const [confirmFocused, setConfirmFocused] = useState(false);
  const [message, formAction, pending] = useActionState(completeSetupAction, "");
  const passwordRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);
  const submittingRef = useRef(false);

  const showMessage = showServerMessage && !pending && message.length > 0;

  useEffect(() => {
    if (!pending) submittingRef.current = false;
  }, [pending]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    if (pending || submittingRef.current) {
      event.preventDefault();
      return;
    }
    const passwordError = !password
      ? "Enter a new password"
      : password.length < 12
        ? "Use at least 12 characters."
        : "";
    const confirmError = !confirm
      ? "Repeat the new password"
      : !passwordError && password !== confirm
        ? "The passwords do not match. Try again."
        : "";
    setErrors({ password: passwordError, confirm: confirmError });
    setShowServerMessage(!passwordError && !confirmError);
    if (!passwordError && !confirmError) {
      submittingRef.current = true;
      return;
    }
    event.preventDefault();
    if (passwordError) passwordRef.current?.focus();
    else confirmRef.current?.focus();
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
            minLength={12}
            readOnly={pending}
            aria-invalid={!!errors.password || undefined}
            aria-describedby={errors.password ? "setup-password-error" : "setup-password-hint"}
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
              setShowServerMessage(false);
              setErrors((current) => ({ password: "", confirm: confirm ? "" : current.confirm }));
            }}
            onFocus={() => setPasswordFocused(true)}
            onBlur={() => setPasswordFocused(false)}
          />
          <label htmlFor="setup-password">New password</label>
        </div>
        {errors.password ? (
          <p id="setup-password-error" className="public-access-field-error" role="alert">
            {errors.password}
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
            readOnly={pending}
            aria-invalid={!!errors.confirm || undefined}
            aria-describedby={errors.confirm ? "setup-confirm-error" : undefined}
            value={confirm}
            onChange={(event) => {
              setConfirm(event.target.value);
              setShowServerMessage(false);
              setErrors((current) => ({ ...current, confirm: "" }));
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
            {errors.confirm}
          </p>
        ) : null}
      </div>

      <SetupRecovery />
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
      <p id="setup-password-hint" className="public-access-form-notice">
        Use 12–128 characters. Choose a password different from your email address.
      </p>
    </form>
  );
}
