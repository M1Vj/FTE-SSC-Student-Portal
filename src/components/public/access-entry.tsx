"use client";

import { useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import { login } from "../../../app/(site)/(public)/access/actions";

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

export function AccessSignoutNotice() {
  return (
    <p className="public-access-form-error" role="status">
      You’re signed out of this browser. Other sessions may still be active. Sign in again, then
      sign out again to end those sessions, or contact a council admin for help.
    </p>
  );
}

export function AccessEntry({
  emailConfigured = false,
  signoutPartial = false,
}: {
  emailConfigured?: boolean;
  /** Lane DAL2 item S1: true only when logout's durable revoke failed. */
  signoutPartial?: boolean;
}) {
  const [showPassword, setShowPassword] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState({ username: false, password: false });
  const [showServerMessage, setShowServerMessage] = useState(true);
  const [message, formAction, pending] = useActionState(login, "");
  const usernameRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const submittingRef = useRef(false);

  const serverMessage = displayLoginMessage(message, emailConfigured);
  const showMessage = showServerMessage && !pending && message.length > 0;

  useEffect(() => {
    if (!pending) submittingRef.current = false;
  }, [pending]);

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
    <section className="public-access-entry" aria-labelledby="public-access-title">
      <div className="public-access-entry-panel">
        <div id="public-access-panel" className="public-access-entry-panel-heading">
          <h1 id="public-access-title" className="public-access-entry-kicker">
            Admin sign in
          </h1>
        </div>

        <form
          className="public-access-form public-access-sign-in"
          action={formAction}
          noValidate
          aria-busy={pending || undefined}
          onSubmit={handleSubmit}
        >
          {signoutPartial ? <AccessSignoutNotice /> : null}
          <div className="public-access-field-group">
            <div
              className={`public-access-floating-field has-value ${errors.username ? "is-invalid" : ""}`}
            >
              <input
                id="council-username"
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
                aria-describedby={errors.username ? "council-username-error" : undefined}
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
              <label htmlFor="council-username">Email or username</label>
            </div>
            {errors.username ? (
              <p id="council-username-error" className="public-access-field-error" role="alert">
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
                id="access-password"
                ref={passwordRef}
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                required
                maxLength={256}
                aria-invalid={errors.password || undefined}
                aria-describedby={errors.password ? "access-password-error" : undefined}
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
              <label htmlFor="access-password">Password</label>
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
              <p id="access-password-error" className="public-access-field-error" role="alert">
                Enter your password
              </p>
            ) : null}
          </div>

          <button
            className="public-access-submit"
            type="submit"
            disabled={pending}
            aria-busy={pending || undefined}
          >
            {pending ? <span className="public-access-submit-spinner" aria-hidden="true" /> : null}
            <span>{pending ? "Signing in…" : "Sign in"}</span>
          </button>

          <p className="public-access-form-notice">
            Forgot your password? Contact your SSC administrator.
          </p>

          {showMessage ? (
            <p className="public-access-form-error" role="status" aria-live="polite">
              {serverMessage}
            </p>
          ) : null}
        </form>
      </div>
    </section>
  );
}
