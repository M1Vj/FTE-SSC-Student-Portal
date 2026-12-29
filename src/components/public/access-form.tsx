"use client";

import { unstable_rethrow } from "next/navigation";
import { useActionState, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { login } from "../../../app/(site)/(public)/access/actions";

// This dialog only opens after hydration. The standalone /access form still
// posts directly to the server action when JavaScript is unavailable.
async function signInFromDialog(previous: string, data: FormData) {
  try {
    return await login(previous, data);
  } catch (error) {
    unstable_rethrow(error);
    return "We couldn’t confirm your sign-in. Check your connection and try again.";
  }
}

function displayLoginMessage(message: string, emailConfigured: boolean) {
  if (message === "Sign-in could not be confirmed. Check your details or try again later.") {
    const hint = emailConfigured
      ? "Check your email and password."
      : "Check your email or username and password.";
    return (
      <>
        <span>{hint}</span> If they’re correct, try again later.
      </>
    );
  }
  if (message === "Too many attempts. Wait a minute and try again.") {
    return "Too many attempts. Wait a minute, then try again.";
  }
  return message;
}

export function AccessForm({ emailConfigured = false }: { emailConfigured?: boolean }) {
  const instanceId = useId().replace(/[^A-Za-z0-9_-]/g, "");
  const [message, action, pending] = useActionState(signInFromDialog, "");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState({ username: false, password: false });
  const [showServerMessage, setShowServerMessage] = useState(true);
  const formRef = useRef<HTMLFormElement>(null);
  const messageRef = useRef<HTMLParagraphElement>(null);
  const usernameRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const submittingRef = useRef(false);
  const usernameId = `${instanceId}-username`;
  const passwordId = `${instanceId}-password`;
  const usernameErrorId = `${instanceId}-username-error`;
  const passwordErrorId = `${instanceId}-password-error`;
  const serverErrorId = `${instanceId}-server-error`;
  const serverMessage = displayLoginMessage(message, emailConfigured);
  const showMessage = showServerMessage && !pending && message.length > 0;

  useEffect(() => {
    const dialog = formRef.current?.closest("dialog");
    if (!dialog) return;
    const resetForm = () => {
      setUsername("");
      setPassword("");
      setShowPassword(false);
      setErrors({ username: false, password: false });
      setShowServerMessage(false);
    };
    dialog.addEventListener("close", resetForm);
    return () => dialog.removeEventListener("close", resetForm);
  }, []);

  useEffect(() => {
    if (!pending) submittingRef.current = false;
  }, [pending]);

  useEffect(() => {
    if (!showMessage) return;
    const dialog = formRef.current?.closest("dialog");
    // Disabling the focused submit button can move focus to the page body.
    // Leave the user's focus alone if they moved to another control meanwhile.
    if (
      dialog?.open &&
      (document.activeElement === document.body || document.activeElement === dialog)
    ) {
      messageRef.current?.focus();
    }
  }, [showMessage]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    if (pending || submittingRef.current) {
      event.preventDefault();
      return;
    }
    const usernameMissing = username.trim().length === 0;
    const passwordMissing = password.length === 0;
    setErrors({ username: usernameMissing, password: passwordMissing });
    setShowServerMessage(false);
    if (!usernameMissing && !passwordMissing) {
      submittingRef.current = true;
      setShowServerMessage(true);
      return;
    }
    event.preventDefault();
    if (usernameMissing) usernameRef.current?.focus({ preventScroll: true });
    else passwordRef.current?.focus({ preventScroll: true });
  };

  return (
    <form
      ref={formRef}
      action={action}
      className="public-access-form public-access-sign-in"
      noValidate
      aria-busy={pending || undefined}
      onSubmit={handleSubmit}
    >
      <div className="public-access-field-group">
        <div
          className={`public-access-floating-field has-value ${errors.username ? "is-invalid" : ""}`}
        >
          <input
            id={usernameId}
            ref={usernameRef}
            name="username"
            type="text"
            autoComplete="username"
            inputMode="email"
            autoCapitalize="none"
            spellCheck={false}
            required
            maxLength={254}
            aria-invalid={errors.username || undefined}
            aria-describedby={errors.username ? usernameErrorId : undefined}
            value={username}
            onChange={(event) => {
              const value = event.target.value;
              setUsername(value);
              if (value.trim().length > 0) {
                setErrors((current) => ({ ...current, username: false }));
              }
              if (!pending) setShowServerMessage(false);
            }}
          />
          <label htmlFor={usernameId}>Email or username</label>
        </div>
        {errors.username ? (
          <p id={usernameErrorId} className="public-access-field-error" role="alert">
            {emailConfigured ? "Enter your email" : "Enter your email or username"}
          </p>
        ) : null}
      </div>
      <div className="public-access-field-group">
        <div
          className={`public-access-floating-field public-access-password-wrap has-value ${
            errors.password ? "is-invalid" : ""
          }`}
        >
          <input
            id={passwordId}
            ref={passwordRef}
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            required
            maxLength={256}
            aria-invalid={errors.password || undefined}
            aria-describedby={errors.password ? passwordErrorId : undefined}
            value={password}
            onChange={(event) => {
              const value = event.target.value;
              setPassword(value);
              if (value.length > 0) {
                setErrors((current) => ({ ...current, password: false }));
              }
              if (!pending) setShowServerMessage(false);
            }}
          />
          <label htmlFor={passwordId}>Password</label>
          <button
            className="public-access-password-toggle"
            type="button"
            aria-label={showPassword ? "Hide password" : "Show password"}
            onClick={() => setShowPassword((visible) => !visible)}
          >
            <span className="public-access-password-toggle-icon" aria-hidden="true">
              {showPassword ? (
                <svg
                  viewBox="0 0 20 20"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="public-access-eye-svg"
                >
                  <path d="M2.5 10c1.8-3.5 4.3-5.25 7.5-5.25S15.7 6.5 17.5 10c-1.8 3.5-4.3 5.25-7.5 5.25S4.3 13.5 2.5 10Z" />
                  <circle cx="10" cy="10" r="2.5" />
                  <line x1="3" y1="3" x2="17" y2="17" />
                </svg>
              ) : (
                <svg
                  viewBox="0 0 20 20"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="public-access-eye-svg"
                >
                  <path d="M2.5 10c1.8-3.5 4.3-5.25 7.5-5.25S15.7 6.5 17.5 10c-1.8 3.5-4.3 5.25-7.5 5.25S4.3 13.5 2.5 10Z" />
                  <circle cx="10" cy="10" r="2.5" />
                </svg>
              )}
            </span>
            <span>{showPassword ? "Hide" : "Show"}</span>
          </button>
        </div>
        {errors.password ? (
          <p id={passwordErrorId} className="public-access-field-error" role="alert">
            Enter your password
          </p>
        ) : null}
      </div>
      {showMessage ? (
        <p
          ref={messageRef}
          id={serverErrorId}
          className="public-access-form-error"
          role="status"
          aria-live="polite"
          tabIndex={-1}
        >
          {serverMessage}
        </p>
      ) : null}
      <button
        className="public-access-submit"
        type="submit"
        disabled={pending}
        aria-busy={pending || undefined}
      >
        {pending ? (
          <>
            <span className="public-access-submit-spinner" aria-hidden="true" />
            <span>Signing in…</span>
          </>
        ) : (
          "Sign in"
        )}
      </button>
    </form>
  );
}
