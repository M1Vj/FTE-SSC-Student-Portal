"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import {
  inviteAdminAction,
  resendInviteAction,
  updateAdminAccessAction,
} from "@/server/admin/actions/access";
import type { EmailStatus, OfficerAccountPublic } from "@/server/admin/admin-accounts";
import type { AdminResult } from "@/server/admin/result";
import { ALL_ADMIN_SECTIONS, type AdminSection } from "@/components/admin/ui/sections";
import { Button, ButtonLink } from "@/components/admin/ui/buttons";
import { Card } from "@/components/admin/ui/core";
import { TextField } from "@/components/admin/ui/fields";
import { ConfirmDialog } from "@/components/admin/ui/dialogs";
import { usePanelDraft } from "./panel-draft";
import { formatAdminDate } from "../shared/format-date";

type Account = OfficerAccountPublic;
type WriteResult = AdminResult<
  Account | { account: Account; setupUrl: string; emailStatus?: EmailStatus }
>;
type WriteOptions = { inviting?: boolean; sections?: ReadonlySet<string> };
const invitationDelivery = {
  sent: "The mail server accepted the invitation. Ask the officer to check their inbox.",
  failed: "The mail server could not send the invitation.",
  not_configured: "Invitation email is unavailable.",
  test_mode: "This workspace does not send invitation email.",
};

function deliveryNotice(status: EmailStatus | undefined, visible: boolean) {
  if (status === "sent") return invitationDelivery.sent;
  const outcome = status ? invitationDelivery[status] : "Email delivery could not be confirmed.";
  return visible
    ? `${outcome} Share the setup link securely if needed.`
    : `${outcome} The setup link is no longer visible. Check whether the officer already has it. Regenerate a setup link only if needed.`;
}

function accessNotice(account: Account, requested?: ReadonlySet<string>) {
  // A concurrent update can preserve newer sections while still turning access off.
  if (
    !account.active &&
    requested &&
    (new Set(account.sections).size !== requested.size ||
      account.sections.some((section) => !requested.has(section)))
  ) {
    return "Access is off. The saved sections differ from your selection. Review the current sections before enabling access again.";
  }
  return account.state === "setup_required"
    ? "Access saved. Regenerate the setup link so this officer can set a password."
    : "Account access saved.";
}

type Phase = "ready" | "pending" | "unknown" | "review";
const UNCONFIRMED_WRITE = "fte-account-write-unconfirmed";
function readUnconfirmed() {
  try {
    return window.sessionStorage.getItem(UNCONFIRMED_WRITE) === "1";
  } catch {
    return false;
  }
}
function subscribeUnconfirmed(notify: () => void) {
  window.addEventListener(UNCONFIRMED_WRITE, notify);
  window.addEventListener("storage", notify);
  return () => {
    window.removeEventListener(UNCONFIRMED_WRITE, notify);
    window.removeEventListener("storage", notify);
  };
}

function markUnconfirmed(pending: boolean) {
  try {
    if (pending) window.sessionStorage.setItem(UNCONFIRMED_WRITE, "1");
    else window.sessionStorage.removeItem(UNCONFIRMED_WRITE);
    window.dispatchEvent(new window.Event(UNCONFIRMED_WRITE));
  } catch {
    // The in-memory guard still applies when browser storage is unavailable.
  }
}

function Sections({ initial = [] }: { initial?: AdminSection[] }) {
  return (
    <fieldset className="admin-settings-layout admin-accounts-sections">
      <legend>Sections</legend>
      <p>Select any additional sections this person needs.</p>
      <div className="admin-accounts-sections__grid">
        {ALL_ADMIN_SECTIONS.map((section) => (
          <label key={section} className="admin-ui-check-row admin-accounts-check">
            <input
              type="checkbox"
              name="section"
              value={section}
              defaultChecked={section === "dashboard" || initial.includes(section)}
              disabled={section === "dashboard"}
            />{" "}
            <span>
              {section === "dashboard"
                ? "Dashboard (always included)"
                : section === "event-attendance"
                  ? "Event attendance"
                  : section.charAt(0).toUpperCase() + section.slice(1)}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function sectionForm(form: HTMLFormElement) {
  const source = new FormData(form);
  const data = new FormData();
  const sections = new Set(["dashboard", ...source.getAll("section").map(String)]);
  data.set("sections", [...sections].join(","));
  return { source, data, sections };
}

function hasDraft(form: HTMLFormElement) {
  return Array.from(form.querySelectorAll<HTMLInputElement>("input[name]")).some((input) =>
    input.type === "checkbox"
      ? input.checked !== input.defaultChecked
      : input.value !== input.defaultValue,
  );
}

function AccountEditor({
  account,
  locked,
  dirty,
  onDirty,
  onWrite,
}: {
  account: Account;
  locked: boolean;
  dirty: boolean;
  onDirty: (dirty: boolean) => void;
  onWrite: (action: () => Promise<WriteResult>, options?: WriteOptions) => Promise<void>;
}) {
  const [regenerate, setRegenerate] = useState(false);
  const [enabled, setEnabled] = useState(account.active);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (locked) return;
    const { source, data, sections } = sectionForm(event.currentTarget);
    data.set("id", account.id);
    data.set("expectedVersion", String(account.version));
    data.set("active", String(source.get("active") === "on"));
    const reason = String(source.get("reason") ?? "").trim();
    if (reason) data.set("reason", reason);
    await onWrite(() => updateAdminAccessAction(null, data), { sections });
  };
  return (
    <Card title={account.email}>
      <p>
        Status:{" "}
        {!account.active
          ? "Access off"
          : account.setupPending
            ? "Invited — password setup pending"
            : account.state === "setup_required"
              ? "Password setup required — regenerate the setup link so this officer can sign in"
              : "Access enabled — no outstanding setup link"}
      </p>
      {account.inviteExpiresAt && (
        <p>
          {account.setupPending ? "Setup link expires" : "Setup link expired"}:{" "}
          <time dateTime={account.inviteExpiresAt}>
            {formatAdminDate(account.inviteExpiresAt, { time: true })}
          </time>
        </p>
      )}
      <p>
        Last sign-in:{" "}
        {account.lastSignInAt
          ? formatAdminDate(account.lastSignInAt, { time: true })
          : "Not yet signed in"}
      </p>
      <form
        onSubmit={submit}
        onChange={(event) => {
          const changed = hasDraft(event.currentTarget);
          if (changed) setRegenerate(false);
          onDirty(changed);
        }}
      >
        <fieldset className="admin-settings-layout admin-accounts-fields" disabled={locked}>
          <Sections initial={account.sections} />
          <label className="admin-ui-check-row admin-accounts-check">
            <input
              name="active"
              type="checkbox"
              defaultChecked={account.active}
              onChange={(event) => setEnabled(event.currentTarget.checked)}
            />{" "}
            Account access enabled
          </label>
          <TextField
            label="Reason for turning access off"
            name="reason"
            required={account.active && !enabled}
            minLength={10}
            maxLength={500}
            hint="At least 10 characters when disabling access. Access changes sign this person out."
          />
          {!account.active && enabled && (
            <p role="status">
              Enabling access does not send a setup link. If the officer still needs a password,
              save first and then regenerate the link.
            </p>
          )}
          {dirty && (
            <p role="status">Save or discard your account edits before regenerating a link.</p>
          )}
          <Button type="submit">Save account access</Button>
          {dirty && (
            <Button
              onClick={(event) => {
                event.currentTarget.form?.reset();
                setEnabled(account.active);
                setRegenerate(false);
                onDirty(false);
              }}
            >
              Discard account edits
            </Button>
          )}
          <label className="admin-ui-check-row admin-accounts-check">
            <input
              type="checkbox"
              checked={regenerate}
              disabled={dirty || !account.active}
              onChange={(event) => setRegenerate(event.target.checked)}
            />{" "}
            I confirm a new setup link invalidates the previous link, signs this account out, and
            may email this person if email is configured.
          </label>
          <Button
            disabled={!account.active || !regenerate || dirty}
            onClick={async () => {
              if (locked || !regenerate || !account.active || dirty) return;
              setRegenerate(false);
              const data = new FormData();
              data.set("id", account.id);
              data.set("expectedVersion", String(account.version));
              await onWrite(() => resendInviteAction(null, data));
            }}
          >
            Regenerate setup link
          </Button>
        </fieldset>
      </form>
    </Card>
  );
}

export function AccountSetupClient({
  initialAccounts,
  refreshAccounts,
}: {
  initialAccounts: readonly Account[] | null;
  refreshAccounts: () => Promise<readonly Account[]>;
}) {
  const [accounts, setAccounts] = useState(initialAccounts);
  const [phase, setPhase] = useState<Phase>(initialAccounts === null ? "unknown" : "ready");
  const [message, setMessage] = useState("");
  const [delivery, setDelivery] = useState<{ inviting: boolean; status?: EmailStatus } | null>(
    null,
  );
  const [link, setLink] = useState<{ email: string; url: string; copyMessage?: string } | null>(
    null,
  );
  const notice = delivery && deliveryNotice(delivery.status, link !== null);
  const [refreshing, setRefreshing] = useState(false);
  const [revision, setRevision] = useState(0);
  const [accountRevisions, setAccountRevisions] = useState<Record<string, number>>({});
  const [invitationDirty, setInvitationDirty] = useState(false);
  const [edits, setEdits] = useState<Record<string, boolean>>({});
  const [confirmRefresh, setConfirmRefresh] = useState(false);
  const editingAccounts = Object.values(edits).some(Boolean);
  usePanelDraft(invitationDirty || editingAccounts, phase === "pending" || refreshing);
  const unconfirmed = useSyncExternalStore(subscribeUnconfirmed, readUnconfirmed, () => false);
  const busy = useRef(false);
  const mounted = useRef(true);
  const canReveal = useRef(true);
  const invitationForm = useRef<HTMLFormElement>(null);
  useEffect(() => {
    mounted.current = true;
    const clear = () => {
      canReveal.current = false;
      setLink(null);
    };
    const visibility = () => {
      if (document.visibilityState === "hidden") clear();
    };
    window.addEventListener("pagehide", clear);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      mounted.current = false;
      window.removeEventListener("pagehide", clear);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);

  const write = async (
    action: () => Promise<WriteResult>,
    { inviting = false, sections }: WriteOptions = {},
  ) => {
    if (busy.current || phase !== "ready" || unconfirmed) return;
    busy.current = true;
    markUnconfirmed(true);
    canReveal.current = true;
    setPhase("pending");
    setLink(null);
    setMessage(inviting ? "Creating invitation…" : "Saving account change…");
    setDelivery(null);
    try {
      const result = await action();
      if (!mounted.current) return;
      if (!result.ok) {
        setMessage(
          `${result.error.message} ${Object.values(result.error.fieldErrors ?? {}).join(" ")}`,
        );
        setPhase(
          result.error.code === "upstream_error" ||
            result.error.code === "conflict" ||
            result.error.mutationApplied
            ? "unknown"
            : "ready",
        );
        if (result.error.code !== "upstream_error" && !result.error.mutationApplied)
          markUnconfirmed(false);
        return;
      }
      const account = "account" in result.data ? result.data.account : result.data;
      setEdits((current) => ({ ...current, [account.id]: false }));
      setAccounts((current) => [
        ...(current ?? []).filter((item) => item.id !== account.id),
        account,
      ]);
      setAccountRevisions((current) => ({
        ...current,
        [account.id]: (current[account.id] ?? 0) + 1,
      }));
      if ("setupUrl" in result.data) {
        const visible = canReveal.current && document.visibilityState !== "hidden";
        if (visible)
          setLink({
            email: account.email,
            url: new URL(result.data.setupUrl, window.location.origin).href,
          });
        if (inviting) {
          invitationForm.current?.reset();
          setInvitationDirty(false);
        }
        setDelivery({ inviting, status: result.data.emailStatus });
        setMessage("");
      } else {
        setMessage(accessNotice(account, sections));
      }
      setPhase("ready");
      markUnconfirmed(false);
    } catch {
      if (mounted.current) {
        setPhase("unknown");
        setMessage(
          "The account change outcome is unknown. Do not repeat the invitation or regenerate a link until you refresh and review the current accounts.",
        );
      }
    } finally {
      busy.current = false;
    }
  };
  const invite = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (phase !== "ready" || busy.current || unconfirmed) return;
    const { source, data } = sectionForm(event.currentTarget);
    if (source.get("confirm") !== "on") {
      setMessage("Confirm that this invitation may email the person before continuing.");
      return;
    }
    const email = String(source.get("email") ?? "")
      .trim()
      .toLowerCase();
    if (accounts?.some((account) => account.email.toLowerCase() === email)) {
      setMessage(
        "This account already exists. Review its access below and regenerate its setup link only if needed.",
      );
      return;
    }
    data.set("email", email);
    await write(() => inviteAdminAction(null, data), { inviting: true });
  };
  const refresh = async () => {
    if (busy.current) return;
    busy.current = true;
    setRefreshing(true);
    setLink(null);
    setDelivery(null);
    setMessage("Refreshing list…");
    try {
      const fresh = await refreshAccounts();
      if (!mounted.current) return;
      setAccounts(fresh);
      setEdits({});
      setRevision((value) => value + 1);
      setPhase("review");
      setMessage(
        "Current accounts loaded. Review their status and sections before enabling another change.",
      );
    } catch {
      if (mounted.current) {
        setPhase("unknown");
        setMessage("Could not refresh accounts. Changes remain blocked.");
      }
    } finally {
      busy.current = false;
      if (mounted.current) setRefreshing(false);
    }
  };
  const locked = phase !== "ready" || refreshing || unconfirmed;
  return (
    <div className="admin-ui-section admin-accounts">
      <div className="admin-accounts-header">
        <div className="admin-accounts-header__copy">
          <h2 className="adm-t-section">Officer accounts</h2>
          <p>Invite the council officers who need access and choose the sections they can use.</p>
        </div>
        <div className="admin-accounts-actions">
          <ButtonLink href="/admin/settings">Back to settings</ButtonLink>
          <Button
            onClick={() => {
              if (editingAccounts) setConfirmRefresh(true);
              else void refresh();
            }}
            disabled={phase === "pending" || refreshing}
          >
            {refreshing ? "Refreshing list…" : "Refresh list"}
          </Button>
        </div>
      </div>
      <ConfirmDialog
        open={confirmRefresh}
        onOpenChange={setConfirmRefresh}
        title="Discard unsaved account edits?"
        description="Refreshing replaces edits to existing accounts. Your invitation draft stays here."
        danger
        confirmLabel="Discard and refresh"
        onConfirm={() => {
          setConfirmRefresh(false);
          void refresh();
        }}
      />
      <p role="status" aria-live="polite">
        {message ||
          (notice && `Setup link created. ${notice}`) ||
          (accounts === null
            ? "Account list unavailable. Refresh to continue."
            : `${accounts.length} officer ${accounts.length === 1 ? "account" : "accounts"}`)}
      </p>
      {(phase === "unknown" || (unconfirmed && phase === "ready")) && (
        <p role="alert">
          Refresh and review the current accounts before making another change.
          {unconfirmed &&
            " If the account appears, creating another invitation won’t replace its link. Use Regenerate setup link only if a replacement is needed."}
        </p>
      )}
      {phase === "review" && (
        <Button
          onClick={() => {
            setPhase("ready");
            markUnconfirmed(false);
            setMessage("Account list reviewed. Choose the next change explicitly.");
          }}
        >
          I reviewed the refreshed accounts
        </Button>
      )}
      {link && (
        <Card title="One-time setup link">
          <p>
            For {link.email}. Treat this link as a credential. Copy it now and share only with this
            person through a trusted channel. You are responsible for sharing it securely. It is
            cleared when dismissed, when you leave this page, or when this tab is hidden.
          </p>
          <label>
            Setup link
            <textarea readOnly value={link.url} autoComplete="off" spellCheck={false} />
          </label>
          <Button
            onClick={async () => {
              let copyMessage: string;
              try {
                await navigator.clipboard.writeText(link.url);
                copyMessage = "Setup link copied. Share it securely with its intended owner.";
              } catch {
                copyMessage = "Copy was unavailable. Select the setup link and copy it manually.";
              }
              setLink((current) => (current === link ? { ...link, copyMessage } : current));
            }}
          >
            Copy setup link
          </Button>
          <Button onClick={() => setLink(null)}>Dismiss setup link</Button>
          <p role="status">{link.copyMessage}</p>
        </Card>
      )}
      <Card title="Invite an officer account">
        <form
          ref={invitationForm}
          onSubmit={invite}
          onChange={(event) => {
            setInvitationDirty(hasDraft(event.currentTarget));
          }}
        >
          <fieldset className="admin-settings-layout admin-accounts-fields" disabled={locked}>
            <TextField
              label="Officer email"
              name="email"
              type="email"
              autoComplete="off"
              required
              maxLength={254}
            />
            <Sections />
            <label className="admin-ui-check-row admin-accounts-check">
              <input name="confirm" type="checkbox" required /> I confirm this invitation may email
              the entered address if email is configured.
            </label>
            <div className="admin-accounts-actions admin-invitation-actions">
              <Button type="submit" variant="primary" aria-describedby="admin-invitation-delivery">
                Create invitation
              </Button>
              <p id="admin-invitation-delivery">
                Enter the officer’s email, choose their sections, and confirm before creating an
                invitation.{" "}
                {delivery?.inviting && !invitationDirty
                  ? notice
                  : "Delivery status appears after you create it."}
              </p>
            </div>
          </fieldset>
        </form>
      </Card>
      {accounts === null ? (
        <p>Accounts are unavailable. Refresh before inviting anyone.</p>
      ) : accounts.length === 0 ? (
        <p>No officer accounts yet. Enter a real council officer email to begin.</p>
      ) : (
        accounts.map((account) => (
          <AccountEditor
            key={`${account.id}:${revision}:${accountRevisions[account.id] ?? 0}`}
            account={account}
            locked={locked}
            dirty={!!edits[account.id]}
            onDirty={(dirty) => setEdits((current) => ({ ...current, [account.id]: dirty }))}
            onWrite={write}
          />
        ))
      )}
    </div>
  );
}
