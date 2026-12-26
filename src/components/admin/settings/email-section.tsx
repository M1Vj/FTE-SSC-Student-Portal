"use client";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { SMTP_PRESETS } from "@/domain/payments-smtp-presets";
import {
  AccessDenied,
  Button,
  Card,
  FieldGroup,
  FormGrid,
  InlineHint,
  LoadError,
  LoadingRegion,
  NumberField,
  PendingButton,
  RadioGroupField,
  SelectField,
  StatusChip,
  TextField,
  useAnnounce,
} from "@/components/admin/ui";
import { createEmailSettingsReadGate } from "./email-settings-read-gate";
import { usePanelDraft } from "./panel-draft";

type Config = {
  host: string;
  port: number;
  security: "tls" | "starttls";
  username: string;
  fromName: string;
  fromAddress: string;
  replyTo: string;
};
type Settings = {
  version: number;
  passwordSaved: boolean;
  encryptionAvailable?: boolean;
  source: string;
  config: Partial<Config> | null;
};
export function isSettings(value: unknown): value is Settings {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  if ("password" in v || "passwordCiphertext" in v) return false;
  const config = v.config;
  if (config !== null) {
    if (!config || typeof config !== "object" || Array.isArray(config)) return false;
    const fields = config as Record<string, unknown>;
    if ("password" in fields || "passwordCiphertext" in fields) return false;
    for (const key of ["host", "username", "fromName", "fromAddress", "replyTo"]) {
      if (key in fields && typeof fields[key] !== "string") return false;
    }
    if ("security" in fields && fields.security !== "tls" && fields.security !== "starttls")
      return false;
    if (
      "port" in fields &&
      (typeof fields.port !== "number" ||
        !Number.isInteger(fields.port) ||
        fields.port < 1 ||
        fields.port > 65535)
    )
      return false;
  }
  return (
    Number.isSafeInteger(v.version) &&
    Number(v.version) >= 0 &&
    typeof v.passwordSaved === "boolean" &&
    (v.encryptionAvailable === undefined || typeof v.encryptionAvailable === "boolean") &&
    (v.source === "database"
      ? config !== null
      : (v.source === "empty" || v.source === "environment") && config === null)
  );
}
type Draft = Omit<Config, "port"> & { port: string; password: string };
const draftFrom = (s: Settings): Draft => ({
  host: s.config?.host ?? "",
  port: String(s.config?.port ?? 465),
  security: s.config?.security ?? "tls",
  username: s.config?.username ?? "",
  fromName: s.config?.fromName ?? "FTE-SSC",
  fromAddress: s.config?.fromAddress ?? "",
  replyTo: s.config?.replyTo ?? "",
  password: "",
});
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const stopEnter = (e: KeyboardEvent<HTMLInputElement>) => {
  if (e.key === "Enter") e.preventDefault();
};
const SES_HOST = "email-smtp.ap-southeast-1.amazonaws.com";

// Only a flag survives a tab change or interrupted submission. Never persist
// the recipient, response, or mail configuration.
const TEST_UNCONFIRMED = "fte-smtp-test-unconfirmed";
function unconfirmedTest() {
  try {
    return window.sessionStorage.getItem(TEST_UNCONFIRMED) === "1";
  } catch {
    return false;
  }
}
function markTest(pending: boolean) {
  try {
    if (pending) window.sessionStorage.setItem(TEST_UNCONFIRMED, "1");
    else window.sessionStorage.removeItem(TEST_UNCONFIRMED);
  } catch {
    // The mounted view still remembers the outcome when storage is disabled.
  }
}

export function EmailSettingsSection() {
  const announce = useAnnounce();
  const [settings, setSettings] = useState<Settings | null>(null),
    [conflict, setConflict] = useState<Settings | null>(null),
    [draft, setDraft] = useState<Draft | null>(null),
    [loadState, setLoadState] = useState<"loading" | "error" | "denied" | "ready">("loading"),
    [replacing, setReplacing] = useState(false),
    [preset, setPreset] = useState(""),
    [errors, setErrors] = useState<Partial<Record<keyof Draft, string>>>({}),
    [saveError, setSaveError] = useState(""),
    [saving, setSaving] = useState(false),
    [testing, setTesting] = useState(false),
    [unknownTest, setUnknownTest] = useState(unconfirmedTest),
    [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const replaceButton = useRef<HTMLButtonElement>(null);
  const reviewButton = useRef<HTMLButtonElement>(null);
  const testInFlight = useRef(false);
  // Track intent, not password text: the same password may be deliberately retyped.
  const passwordRevision = useRef(0);
  const [readGate] = useState(createEmailSettingsReadGate);
  const load = useCallback(async () => {
    const read = readGate.begin();
    setLoadState((current) => (current === "ready" ? current : "loading"));
    try {
      const r = await fetch("/api/admin/settings/smtp", { cache: "no-store" });
      if (!read.isCurrent()) return;
      if (r.status === 403) return setLoadState("denied");
      const v: unknown = await r.json();
      if (!r.ok || !isSettings(v) || typeof v.encryptionAvailable !== "boolean") throw new Error();
      if (!read.canReplaceDraft()) return;
      passwordRevision.current += 1;
      setSettings(v);
      setDraft(draftFrom(v));
      setLoadState("ready");
    } catch {
      if (read.canReplaceDraft()) setLoadState("error");
    }
  }, [readGate]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount; state updates after the response
    void load();
    return () => {
      readGate.invalidate();
      testInFlight.current = false;
    };
  }, [load, readGate]);
  const baseline = settings ? draftFrom(settings) : null;
  const dirty =
    !!draft &&
    !!baseline &&
    (Object.keys(draft) as (keyof Draft)[]).some((k) => draft[k] !== baseline[k]);
  usePanelDraft(dirty, saving || testing);
  const storedPassword = settings?.source === "database" && settings.passwordSaved;
  const destinationChanged = !!(
    storedPassword &&
    draft &&
    baseline &&
    (draft.host.trim() !== baseline.host ||
      Number(draft.port) !== Number(baseline.port) ||
      draft.security !== baseline.security ||
      draft.username.trim() !== baseline.username)
  );
  const passwordRequired = !storedPassword || destinationChanged;
  function resetDraft(saved: Settings) {
    readGate.draftChanged();
    passwordRevision.current += 1;
    setSettings(saved);
    setDraft(draftFrom(saved));
    setPreset("");
    setReplacing(false);
    setErrors({});
    setSaveError("");
    setTestResult(null);
    setConflict(null);
  }
  function reviewConflict(value: unknown) {
    if (
      !isSettings(value) ||
      typeof value.encryptionAvailable !== "boolean" ||
      !settings ||
      value.version <= settings.version
    )
      throw new Error("Reload this page to review the saved settings.");
    setConflict(value);
    setSaveError("");
    requestAnimationFrame(() => reviewButton.current?.focus());
  }
  const set = (key: keyof Draft, value: string) => {
    readGate.draftChanged();
    const destination = ["host", "port", "security", "username"].includes(key);
    if (destination || key === "password") passwordRevision.current += 1;
    setDraft((d) => (d ? { ...d, [key]: value, ...(destination ? { password: "" } : {}) } : d));
    setErrors((e) => ({ ...e, [key]: undefined, ...(destination ? { password: undefined } : {}) }));
    if (destination && draft?.password) announce("Mail server changed. Enter the password again.");
  };
  function choosePreset(name: string) {
    setPreset(name);
    const p = SMTP_PRESETS.find((x) => x.name === name);
    if (!p || !draft) return;
    readGate.draftChanged();
    const host = p.name === "Amazon SES" ? SES_HOST : p.host;
    const changed =
      host !== draft.host || p.port !== Number(draft.port) || p.security !== draft.security;
    if (changed) passwordRevision.current += 1;
    setDraft({
      ...draft,
      host,
      port: String(p.port),
      security: p.security,
      password: changed ? "" : draft.password,
    });
    setErrors((e) => ({ ...e, host: undefined, port: undefined, password: undefined }));
    announce(
      `Filled in ${p.name} settings: ${host}, port ${p.port}, ${p.security === "tls" ? "SSL/TLS" : "STARTTLS"}.`,
    );
  }
  async function save() {
    if (!draft || !settings || !settings.encryptionAvailable || saving || testing || conflict)
      return;
    const next: typeof errors = {};
    if (!draft.host.trim()) next.host = "Enter the SMTP host.";
    const port = Number(draft.port);
    if (![465, 587, 2525].includes(port)) next.port = "Enter port 465, 587 or 2525.";
    if (!draft.username.trim()) next.username = "Enter the SMTP username.";
    if ((passwordRequired || draft.password) && !draft.password.trim())
      next.password = "Enter an SMTP password for these settings.";
    if (!EMAIL.test(draft.fromAddress)) next.fromAddress = "Enter a valid from address.";
    if (draft.replyTo && !EMAIL.test(draft.replyTo))
      next.replyTo = "Enter a valid reply-to address, or leave it blank.";
    setErrors(next);
    if (Object.keys(next).length) {
      const first = Object.keys(next)[0];
      requestAnimationFrame(() =>
        document.querySelector<HTMLElement>(`[data-smtp-field="${first}"] input`)?.focus(),
      );
      return;
    }
    setSaving(true);
    setSaveError("");
    setTestResult(null);
    const sent = draft;
    const sentPasswordRevision = passwordRevision.current;
    try {
      const r = await fetch("/api/admin/settings/smtp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save",
          version: settings.version,
          host: sent.host.trim(),
          port,
          security: sent.security,
          username: sent.username.trim(),
          fromName: sent.fromName.trim(),
          fromAddress: sent.fromAddress.trim(),
          replyTo: sent.replyTo.trim(),
          ...(sent.password ? { password: sent.password } : {}),
        }),
      });
      const v = await r.json();
      if (r.status === 409 && v?.code === "smtp_changed") return reviewConflict(v.settings);
      if (!r.ok)
        throw new Error(
          typeof v?.error === "string" ? v.error : "Couldn't save the email settings.",
        );
      if (
        !isSettings(v) ||
        typeof v.encryptionAvailable !== "boolean" ||
        v.version !== settings.version + 1 ||
        v.source !== "database" ||
        !v.passwordSaved
      )
        throw new Error("Reload this page to review the saved settings.");
      const passwordEdited = passwordRevision.current !== sentPasswordRevision;
      setSettings(v);
      setDraft((current) => ({
        ...draftFrom(v),
        ...(current && current !== sent
          ? { ...current, password: passwordEdited ? current.password : "" }
          : {}),
      }));
      setReplacing(false);
      announce("Email settings saved.");
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : "Couldn't save the email settings.");
    } finally {
      setSaving(false);
    }
  }
  async function sendTest() {
    if (!settings || testInFlight.current || testing || testDisabledReason || unknownTest) return;
    testInFlight.current = true;
    markTest(true);
    setTesting(true);
    setTestResult(null);
    try {
      const r = await fetch("/api/admin/settings/smtp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "test", version: settings.version }),
      });
      const v = await r.json();
      if (!testInFlight.current) return;
      if (r.status === 409 && v?.code === "smtp_changed") {
        reviewConflict(v.settings);
      } else if (!r.ok) {
        if (![400, 401, 403, 429].includes(r.status) || typeof v?.error !== "string")
          throw new Error();
        setTestResult({ ok: false, text: v.error });
      } else if (
        v?.status === "sent" &&
        typeof v.recipient === "string" &&
        EMAIL.test(v.recipient)
      ) {
        setTestResult({
          ok: true,
          text: `Test email sent to ${v.recipient}. Check the inbox and the spam folder.`,
        });
      } else if (v?.status === "unconfirmed") {
        setUnknownTest(true);
        return;
      } else if (v?.status === "failed" && typeof v.reason === "string" && v.reason.trim()) {
        setTestResult({
          ok: false,
          text: `Test failed: ${v.reason}${/[.!?]$/.test(v.reason) ? "" : "."}`,
        });
      } else throw new Error();
      markTest(false);
    } catch {
      setUnknownTest(true);
    } finally {
      testInFlight.current = false;
      setTesting(false);
    }
  }
  const presetInfo = SMTP_PRESETS.find((p) => p.name === preset);
  const testDisabledReason = conflict
    ? "Review the saved settings before testing."
    : saving
      ? "Wait for the save to finish before testing."
      : dirty
        ? "Save your changes first. The test uses saved settings."
        : settings?.source === "database" && !settings.encryptionAvailable
          ? "Testing is unavailable until the site administrator configures server encryption."
          : !settings?.passwordSaved || settings.source === "empty"
            ? "Save a mail server and password before sending a test email."
            : "";
  return (
    <Card id="email-smtp" title="Email (SMTP)" description="Set up email for payment receipts.">
      {loadState === "loading" && <LoadingRegion label="Loading email settings" />}
      {loadState === "error" && <LoadError what="email settings" onRetry={() => void load()} />}
      {loadState === "denied" && <AccessDenied />}
      {loadState === "ready" && settings && draft && (
        <div className="admin-email-stack">
          <p className="admin-email-hint">
            Feedback replies and notifications use the Resend API. Ask the site administrator to
            configure its API key separately, even if you choose Resend SMTP for receipts.
          </p>
          {!settings.encryptionAvailable && (
            <p role="alert" className="admin-email-error">
              Ask your SSC system administrator to enable secure storage for email settings.
            </p>
          )}
          {conflict ? (
            <div role="alert" className="admin-email-stack">
              <p>
                SMTP settings changed elsewhere. Review the latest settings before saving or
                testing.
              </p>
              <Button
                ref={reviewButton}
                onClick={() => {
                  resetDraft(conflict);
                  requestAnimationFrame(() =>
                    document
                      .querySelector<HTMLInputElement>('[data-smtp-field="host"] input')
                      ?.focus(),
                  );
                }}
              >
                {dirty ? "Discard changes and review saved settings" : "Review saved settings"}
              </Button>
            </div>
          ) : (
            <p role="status" className="admin-email-status">
              {settings.source === "database" ? (
                settings.passwordSaved && settings.encryptionAvailable ? (
                  <>
                    <StatusChip tone="success">Ready</StatusChip>{" "}
                    <span>Saved settings are in use.</span>
                  </>
                ) : (
                  <>
                    <StatusChip tone="warning">Action required</StatusChip>{" "}
                    <span>
                      {settings.passwordSaved
                        ? "Email needs server encryption before it can be used."
                        : "Save the SMTP password to turn on email."}
                    </span>
                  </>
                )
              ) : settings.source === "environment" ? (
                <>
                  <StatusChip tone="info">
                    {settings.passwordSaved ? "Using server settings" : "Server password missing"}
                  </StatusChip>{" "}
                  <span>Save settings here to replace the server defaults.</span>
                </>
              ) : (
                <>
                  <StatusChip tone="muted">Email off</StatusChip>{" "}
                  <span>Payment receipts are not emailed.</span>
                </>
              )}
            </p>
          )}
          <div>
            <p className="admin-email-hint">
              Choose an email provider or enter its settings manually.
            </p>
            <SelectField
              label="Provider preset"
              value={preset}
              onChange={(e) => choosePreset(e.target.value)}
            >
              <option value="">Choose a preset…</option>
              {SMTP_PRESETS.map((p) => (
                <option key={p.name} value={p.name}>
                  {p.name}
                </option>
              ))}
              <option value="other">Other (enter manually)</option>
            </SelectField>
            {presetInfo && (
              <InlineHint id="smtp-preset-help">
                {`${presetInfo.help}${presetInfo.name === "Amazon SES" ? " Change the region if your SES account uses another one." : ""} Sending limits change. Check your provider's current limits.`}
              </InlineHint>
            )}
          </div>
          <FieldGroup title="Server">
            <FormGrid pairs>
              <div data-smtp-field="host">
                <TextField
                  label="SMTP host"
                  required
                  value={draft.host}
                  error={errors.host}
                  onKeyDown={stopEnter}
                  onChange={(e) => set("host", e.target.value)}
                />
              </div>
              <div data-smtp-field="port">
                <NumberField
                  label="Port"
                  required
                  min={1}
                  max={65535}
                  value={draft.port}
                  error={errors.port}
                  onKeyDown={stopEnter}
                  onChange={(e) => set("port", e.target.value)}
                />
              </div>
              <RadioGroupField
                name="smtp-security"
                label="Security"
                value={draft.security}
                onChange={(e) => set("security", e.target.value)}
                options={[
                  { value: "tls", label: "SSL/TLS (port 465)" },
                  { value: "starttls", label: "STARTTLS (port 587)" },
                ]}
              />
              <div data-smtp-field="username">
                <TextField
                  label="Username"
                  required
                  autoComplete="off"
                  value={draft.username}
                  error={errors.username}
                  onKeyDown={stopEnter}
                  onChange={(e) => set("username", e.target.value)}
                />
              </div>
            </FormGrid>
          </FieldGroup>
          <FieldGroup title="Mail server credentials">
            {destinationChanged && !draft.password && (
              <p role="alert" className="admin-email-error">
                Enter a password for the new host, port, security mode or username. The saved
                settings stay in use until you save a replacement.
              </p>
            )}
            {storedPassword && !destinationChanged && !replacing && !draft.password ? (
              <div className="admin-email-stack">
                <p>
                  <StatusChip tone="success">Password saved</StatusChip> The password is stored
                  securely and stays hidden.
                </p>
                <div>
                  <Button
                    ref={replaceButton}
                    size="sm"
                    onClick={() => {
                      setReplacing(true);
                      requestAnimationFrame(() =>
                        document.getElementById("smtp-password")?.focus(),
                      );
                    }}
                  >
                    Replace password
                  </Button>
                </div>
              </div>
            ) : (
              <div className="admin-email-stack" data-smtp-field="password">
                <TextField
                  id="smtp-password"
                  required={passwordRequired}
                  error={errors.password}
                  type="password"
                  label="Password"
                  autoComplete="new-password"
                  hint={
                    storedPassword
                      ? destinationChanged
                        ? "Enter the password for the new mail server settings."
                        : "Leave blank to keep the saved password"
                      : settings.source === "environment"
                        ? "Enter a password to replace the server defaults. The server password cannot be reused here."
                        : "No password saved. Gmail requires an app password."
                  }
                  value={draft.password}
                  onKeyDown={stopEnter}
                  onChange={(e) => set("password", e.target.value)}
                />
                {storedPassword && !destinationChanged && (
                  <div>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        set("password", "");
                        setReplacing(false);
                        requestAnimationFrame(() => replaceButton.current?.focus());
                      }}
                    >
                      Keep saved password
                    </Button>
                  </div>
                )}
              </div>
            )}
          </FieldGroup>
          <FieldGroup title="Sender">
            <FormGrid pairs>
              <TextField
                label="From name"
                value={draft.fromName}
                onKeyDown={stopEnter}
                onChange={(e) => set("fromName", e.target.value)}
              />
              <div data-smtp-field="fromAddress">
                <TextField
                  type="email"
                  label="From address"
                  required
                  value={draft.fromAddress}
                  error={errors.fromAddress}
                  onKeyDown={stopEnter}
                  onChange={(e) => set("fromAddress", e.target.value)}
                />
              </div>
              <div data-smtp-field="replyTo">
                <TextField
                  type="email"
                  label="Reply-to address"
                  hint="Where replies go, such as the council inbox."
                  value={draft.replyTo}
                  error={errors.replyTo}
                  onKeyDown={stopEnter}
                  onChange={(e) => set("replyTo", e.target.value)}
                />
              </div>
            </FormGrid>
          </FieldGroup>
          {saveError && (
            <p role="alert" className="admin-email-error">
              {saveError}
            </p>
          )}
          <div className="admin-email-actions">
            <PendingButton
              pending={saving}
              pendingLabel="Saving email settings"
              disabled={!dirty || !settings.encryptionAvailable || testing || !!conflict}
              aria-describedby={
                !dirty || !settings.encryptionAvailable ? "admin-email-save-hint" : undefined
              }
              onClick={() => void save()}
            >
              Save email settings
            </PendingButton>
            {testing && <p role="status">Wait for the test email result before saving changes.</p>}
            {(!dirty || !settings.encryptionAvailable) && (
              <p className="admin-email-hint" id="admin-email-save-hint">
                {settings.encryptionAvailable
                  ? "Change a setting to enable saving."
                  : "Secure storage must be enabled before you can save."}
              </p>
            )}
            {dirty && !conflict && (
              <Button variant="ghost" disabled={saving} onClick={() => resetDraft(settings)}>
                Discard changes
              </Button>
            )}
          </div>
          <FieldGroup title="Test" hint="The test email goes to your admin email address.">
            <div className="admin-email-actions">
              <PendingButton
                pending={testing}
                pendingLabel="Sending test email"
                disabled={!!testDisabledReason || unknownTest}
                onClick={() => void sendTest()}
              >
                Send test email
              </PendingButton>
            </div>
            {testDisabledReason && <p className="admin-email-hint">{testDisabledReason}</p>}
            {unknownTest && (
              <>
                <p role="alert" className="admin-email-error">
                  Test email delivery could not be confirmed. Check the inbox and spam folder before
                  trying again.
                </p>
                <Button
                  onClick={() => {
                    markTest(false);
                    setUnknownTest(false);
                  }}
                >
                  I checked the inbox
                </Button>
              </>
            )}
            {testResult && (
              <p
                role={testResult.ok ? "status" : "alert"}
                className={testResult.ok ? "" : "admin-email-error"}
              >
                {testResult.text} {dirty ? "This result applies to the saved settings only." : ""}
              </p>
            )}
          </FieldGroup>
        </div>
      )}
    </Card>
  );
}
