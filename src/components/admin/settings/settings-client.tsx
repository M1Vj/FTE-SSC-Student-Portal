"use client";
import { ListsSection } from "./lists-section";
import { StudentPlaceholdersSection } from "./student-placeholders-section";
import { PrivacyEditor } from "../event-attendance/privacy-editor";
import { formatAdminDate } from "@/components/admin/shared/format-date";
import { currentReviewVersion, useReviewVersion } from "./review-version";
import { TermsSection } from "./terms-section";
import { publicAmount } from "@/domain/amount-masking";
import { PUBLIC_SETTING_FIELD_MAP } from "./public-field-map";
import { manageTermAction } from "@/server/admin/actions/terms";
import type { AdminTerm } from "@/domain/terms";
import { unstable_rethrow, useRouter } from "next/navigation";
import { SettingsTabs } from "./settings-tabs";
import { PanelDraftContext, type PanelState } from "./panel-draft";
import { syncUnsavedChangesCommittedHistory } from "../ui/guarded-link";
import {
  dirtySettingsTabs,
  firstSettingsError,
  isSiteSettingsTab,
  resolveSettingsTab,
  returnToSiteSettingsTab,
  settingsFieldTab,
  settingsHashTab,
  type SettingsCapabilities,
  type SettingsTab,
} from "./settings-tab-state";

import {
  useActionState,
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  DEFAULT_SITE_SETTINGS,
  DEFAULT_OPTION_LISTS,
  type OptionListUsage,
  SITE_SETTINGS_STRING_LIMIT,
  usesLegacyFooterQuote,
  type AllowedSection,
  type SiteSettings,
  type SiteSettingsStringField,
} from "@/domain/site-settings";
import { DEFAULT_STUDENT_DETAIL_PLACEHOLDERS } from "@/domain/student-detail-placeholders";
import {
  Button,
  ButtonLink,
  Card,
  ConfirmDialog,
  Dialog,
  EmptyState,
  ErrorSummary,
  FormActions,
  IconButton,
  LoadError,
  SwitchField,
  TextareaField,
  TextField,
  ToastProvider,
  useToast,
  usePageTitle,
  useUnsavedChangesGuard,
} from "@/components/admin/ui";
import type { AdminResult } from "@/server/admin/result";
import type { AuditEntry } from "@/server/admin/store";
import {
  readSiteSettingsForReviewAction,
  saveSiteSettingsAction,
} from "../../../../app/(admin)/admin/settings/actions";
import {
  announcementVisibility,
  describeSettingsChange,
  ensureAnnouncementsSection,
  FIELD_LABELS,
  hasUnsavedSettingsEdits,
  moveHomepageSection,
  setAnnouncementVisible,
  settingsCounter,
  validateSettingsDraft,
} from "./settings-helpers";

type SettingsClientProps = Readonly<{
  initial: SiteSettings;
  optionListUsage?: OptionListUsage | null;
  recentChanges: readonly AuditEntry[];
  auditUnavailable: boolean;
  terms: readonly AdminTerm[];
  termsUnavailable: boolean;
  capabilities: SettingsCapabilities;
  accountsPanel?: ReactNode;
  emailPanel?: ReactNode;
  allowCorrections: boolean;
  initialTab: SettingsTab;
  accessMessage?: string;
}>;

const SECTION_LABELS: Readonly<Record<AllowedSection, string>> = {
  hero: "Homepage hero",
  services: "Student services",
  projects: "Projects",
  funds: "Finances",
  documents: "Documents",
  officers: "Officers",
  announcements: "Announcements",
};

function formatAuditTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return formatAdminDate(date, { time: true });
}

function copySettings(settings: SiteSettings): SiteSettings {
  return {
    ...DEFAULT_SITE_SETTINGS,
    ...settings,
    sections: [...settings.sections],
    optionLists: structuredClone(settings.optionLists ?? DEFAULT_OPTION_LISTS),
    studentDetailPlaceholders: {
      ...DEFAULT_STUDENT_DETAIL_PLACEHOLDERS,
      ...settings.studentDetailPlaceholders,
    },
  };
}

function resetPublicSettings(baseline: SiteSettings): SiteSettings {
  const next = copySettings(baseline);
  for (const field of PUBLIC_SETTING_FIELD_MAP.keys()) next[field] = DEFAULT_SITE_SETTINGS[field];
  return {
    ...next,
    footerQuote: DEFAULT_SITE_SETTINGS.footerQuote,
    showAnnouncements: DEFAULT_SITE_SETTINGS.showAnnouncements,
    showEvents: DEFAULT_SITE_SETTINGS.showEvents,
    showPayments: DEFAULT_SITE_SETTINGS.showPayments,
    showAttendance: DEFAULT_SITE_SETTINGS.showAttendance,
    sections: [...DEFAULT_SITE_SETTINGS.sections],
    amountMasking: DEFAULT_SITE_SETTINGS.amountMasking,
    studentDetailPlaceholders: { ...DEFAULT_STUDENT_DETAIL_PLACEHOLDERS },
  };
}

function comparisonValue(value: unknown, changed: boolean) {
  if (typeof value === "boolean") return value ? "On" : "Off";
  if (typeof value === "string") return value || "Empty";
  // Lists and notices are reviewed as a unit, never as raw storage data.
  return changed ? "Changed" : "Unchanged";
}

// Carry only local changes onto a verified snapshot. A concurrent change to
// the same field (including a list or notice) must never be overwritten silently.
function compareDraft(
  baseline: SiteSettings,
  draft: SiteSettings,
  saved: SiteSettings,
  reset: boolean,
) {
  // Reset writes every in-scope field, including ones already at their default.
  const intended = reset ? resetPublicSettings(saved) : draft;
  const next = copySettings(saved);
  const conflicts: string[] = [];
  const changes: { label: string; saved: string; local: string }[] = [];
  for (const key of Object.keys(FIELD_LABELS) as (keyof typeof FIELD_LABELS)[]) {
    const local = JSON.stringify(intended[key]);
    const remote = JSON.stringify(saved[key]);
    const original = JSON.stringify(baseline[key]);
    if (local === remote) continue;
    changes.push({
      label: FIELD_LABELS[key] ?? key,
      saved: comparisonValue(saved[key], remote !== original),
      local: comparisonValue(intended[key], local !== original),
    });
    if (!reset && local === original) continue;
    if (remote !== original) conflicts.push(FIELD_LABELS[key] ?? key);
    else Object.assign(next, { [key]: intended[key] });
  }
  const changed = hasUnsavedSettingsEdits(next, saved);
  const message = conflicts.length
    ? `Also changed on the server: ${conflicts.join(", ")}. ${
        reset
          ? "Use the saved settings and review the changes before starting another reset."
          : "Copy your edits before using the saved settings."
      }`
    : changed
      ? "Keep your edits for review or use the saved settings to discard them."
      : "No edits remain to save. Use the saved settings to continue.";
  return { next, message, changes, canKeep: changed && conflicts.length === 0 };
}

function versionConflict(result: AdminResult<SiteSettings> | null) {
  return (
    !!result &&
    !result.ok &&
    (result.error.code === "conflict" || !!result.error.fieldErrors?.version)
  );
}

export function SettingsClient(props: SettingsClientProps) {
  // Keep save feedback clear of the sticky bottom-right submit controls.
  return (
    <ToastProvider position="top-right" label="Settings notifications">
      <SettingsForm {...props} />
    </ToastProvider>
  );
}

const subscribeToHydration = () => () => undefined;

function SettingsForm({
  initial,
  optionListUsage,
  recentChanges,
  auditUnavailable,
  terms,
  termsUnavailable,
  capabilities,
  accountsPanel,
  emailPanel,
  allowCorrections,
  initialTab,
  accessMessage,
}: SettingsClientProps) {
  usePageTitle({ title: "Settings" });
  const router = useRouter();
  // The server can display the values before React attaches the draft handlers.
  const hydrated = useSyncExternalStore(
    subscribeToHydration,
    () => true,
    () => false,
  );
  const activeTab = initialTab;
  const [panelState, setPanelState] = useState<PanelState>("clean");
  const [discardTarget, setDiscardTarget] = useState<string | null>(null);
  // A public draft survives tab changes. Back must restore the latest committed
  // tab if the editor chooses Stay, even when the draft began on another tab.
  const navigation = useRef<Parameters<typeof syncUnsavedChangesCommittedHistory>[0] | null>(null);
  const navigate = useCallback(
    (href: string) => {
      navigation.current = {
        priorEntries: [{ href: window.location.href, state: window.history.state }],
        targetHref: new URL(href, window.location.href).href,
      };
      router.push(href, { scroll: false });
    },
    [router],
  );
  useEffect(() => {
    const commit = navigation.current;
    if (commit && commit.targetHref === window.location.href) {
      syncUnsavedChangesCommittedHistory(commit);
      navigation.current = null;
    }
  }, [activeTab]);
  const focusTarget = useRef<string | null>(null);
  const scrollTarget = useRef<string | null>(null);
  const changeTab = useCallback(
    (tab: SettingsTab) => {
      const url = new URL(window.location.href);
      if (url.searchParams.get("tab") === tab && !url.hash) return;
      url.searchParams.set("tab", tab);
      url.hash = "";
      const href = `${url.pathname}${url.search}`;
      if (panelState === "pending") return;
      if (tab !== activeTab && panelState === "dirty") setDiscardTarget(href);
      else navigate(href);
    },
    [activeTab, navigate, panelState],
  );

  const currentPanelState = useEffectEvent(() => panelState);
  useEffect(() => {
    const bootstrap = window as Window & { __fteSettingsHashBootstrap?: { take(): string } };
    const retainedHash = bootstrap.__fteSettingsHashBootstrap?.take() ?? "";
    const followHash = (fallback = "") => {
      const url = new URL(window.location.href);
      const hash =
        url.hash.slice(1) ||
        (url.pathname === "/admin/settings" && !url.searchParams.has("tab") ? fallback : "");
      const tab = settingsHashTab(hash);
      const state = currentPanelState();
      if (state !== "clean" && (hash === "student-roster" || (tab && tab !== activeTab))) {
        if (state === "dirty") {
          if (hash === "student-roster") setDiscardTarget("/admin/roster");
          else if (tab && resolveSettingsTab(tab, capabilities) === tab) {
            url.searchParams.set("tab", tab);
            setDiscardTarget(`${url.pathname}${url.search}${url.hash}`);
          }
        }
        window.history.replaceState(
          window.history.state,
          "",
          window.location.pathname + window.location.search,
        );
        return;
      }
      if (hash === "student-roster") {
        router.replace("/admin/roster");
        return;
      }
      if (!tab || resolveSettingsTab(tab, capabilities) !== tab) return;
      const card = document.getElementById(hash);
      if (card?.getClientRects().length) {
        card.scrollIntoView({ block: "start", behavior: "instant" });
        scrollTarget.current = null;
      } else {
        scrollTarget.current = hash;
      }
      if (url.searchParams.get("tab") !== tab) {
        url.searchParams.set("tab", tab);
        if (!url.hash) url.hash = hash;
        router.replace(`${url.pathname}${url.search}${url.hash}`, { scroll: false });
      }
    };
    const onHashChange = () => followHash();
    followHash(retainedHash);
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [router, capabilities, activeTab]);

  useEffect(() => {
    const id = scrollTarget.current;
    if (!id || settingsHashTab(id) !== activeTab) return;
    document.getElementById(id)?.scrollIntoView({ block: "start", behavior: "instant" });
    scrollTarget.current = null;
  }, [activeTab]);

  const revealField = useCallback(
    (id: string, focusVisible = false) => {
      const tab = settingsFieldTab(id.replace(/^settings-/, ""));
      focusTarget.current = id;
      if (tab) changeTab(tab);
      const field = document.getElementById(id);
      if (focusVisible && field?.getClientRects().length) {
        field.focus();
        focusTarget.current = null;
      }
    },
    [changeTab],
  );

  useEffect(() => {
    const id = focusTarget.current;
    if (!id) return;
    const tab = settingsFieldTab(id.replace(/^settings-/, ""));
    if (tab && tab !== activeTab) return;
    const frame = requestAnimationFrame(() => {
      const target =
        id === "settings-optionLists"
          ? (document.querySelector<HTMLElement>('#lists input[aria-invalid="true"]') ??
            document.querySelector<HTMLElement>('#lists input[type="text"]'))
          : id === "settings-studentDetailPlaceholders"
            ? (document.querySelector<HTMLElement>(
                '#student-detail-placeholders input[aria-invalid="true"]',
              ) ??
              document.querySelector<HTMLElement>(
                '#student-detail-placeholders input[type="text"]',
              ))
            : document.getElementById(id);
      target?.focus();
      focusTarget.current = null;
    });
    return () => cancelAnimationFrame(frame);
  });
  const [draft, setDraft] = useState(() => ensureAnnouncementsSection(copySettings(initial)));
  const [savedBaseline, setSavedBaseline] = useState(() =>
    ensureAnnouncementsSection(copySettings(initial)),
  );
  const [showAllChanges, setShowAllChanges] = useState(false);
  const [ignoredActionState, setIgnoredActionState] = useState<AdminResult<SiteSettings> | null>(
    null,
  );
  const [showClientErrors, setShowClientErrors] = useState(false);
  const [resetAll, setResetAll] = useState(false);
  const [review, setReview] = useState<"required" | "loading" | "failed" | SiteSettings | null>(
    null,
  );
  const reading = useRef(false);
  const unconfirmed = useRef<AdminResult<SiteSettings> | null>(null);
  const [actionState, formAction, pending] = useActionState(
    async (
      previous: AdminResult<SiteSettings> | null,
      formData: FormData,
    ): Promise<AdminResult<SiteSettings>> => {
      // A second submission can already be queued before React paints pending.
      if (unconfirmed.current) return unconfirmed.current;
      let result: AdminResult<SiteSettings>;
      try {
        result = await saveSiteSettingsAction(previous, formData);
      } catch (error) {
        unstable_rethrow(error);
        result = {
          ok: false,
          error: {
            code: "upstream_error",
            message: "The save could not be confirmed.",
          },
        };
      }
      if (result.ok) {
        setSavedBaseline(ensureAnnouncementsSection(copySettings(result.data)));
        setDraft(ensureAnnouncementsSection(copySettings(result.data)));
        setResetAll(false);
      } else if (
        result.error.code === "upstream_error" ||
        result.error.mutationApplied ||
        versionConflict(result)
      ) {
        unconfirmed.current = result;
        setReview("required");
        revealField("settings-save-errors");
      } else {
        const first = firstSettingsError(result.error.fieldErrors ?? {});
        revealField(
          first === "version"
            ? "settings-reload"
            : first &&
                (first in FIELD_LABELS ||
                  settingsFieldTab(first) === "attendance-privacy" ||
                  first.startsWith("studentDetailPlaceholders."))
              ? `settings-${first.replace("studentDetailPlaceholders.", "studentDetailPlaceholders-")}`
              : "settings-save-errors",
        );
      }
      return result;
    },
    null,
  );
  const [resetOpen, setResetOpen] = useState(false);
  const notifiedActionState = useRef<typeof actionState>(null);
  const notify = useToast();
  const baseline = savedBaseline;
  const dirty = hasUnsavedSettingsEdits(draft, baseline) || resetAll || review !== null;
  const conflict = versionConflict(actionState);
  const floor = useReviewVersion(baseline.councilId, baseline.version, initial.version);
  const snapshot = review && typeof review === "object" ? review : null;
  const saved =
    snapshot?.councilId === baseline.councilId &&
    currentReviewVersion(snapshot.version, floor) &&
    (!conflict || snapshot.version !== baseline.version)
      ? snapshot
      : null;
  const comparison = saved ? compareDraft(baseline, draft, saved, resetAll) : null;
  const announcementState = announcementVisibility(draft);
  const savedAnnouncementState = announcementVisibility(baseline);
  const announcementStatus =
    announcementState === "hidden"
      ? { label: "Hidden", note: "The announcement is hidden." }
      : announcementState === "waiting-for-custom-text"
        ? { label: "Awaiting text", note: "Add your own announcement title or message to show it." }
        : savedAnnouncementState === "shown"
          ? { label: "Shown", note: "Shown on the public homepage." }
          : { label: "Shown after saving", note: "Shown on the public homepage after saving." };
  const dirtyTabs = dirtySettingsTabs(draft, baseline, resetAll);
  const siteTabActive = isSiteSettingsTab(activeTab);
  useUnsavedChangesGuard(dirty);
  const localErrors = showClientErrors ? validateSettingsDraft(draft) : {};
  const actionErrors =
    actionState !== ignoredActionState && actionState && !actionState.ok
      ? (actionState.error.fieldErrors ?? { settings: actionState.error.message })
      : {};
  const combinedErrors = { ...actionErrors, ...localErrors };
  const summaryErrors = Object.entries(combinedErrors).map(([field, message]) => ({
    // A stale or missing stamp is repaired by reloading, so focus goes to the
    // Reload control instead of the hidden input that carries the stamp.
    fieldId:
      field === "version"
        ? "settings-reload"
        : field in FIELD_LABELS ||
            settingsFieldTab(field) === "attendance-privacy" ||
            field.startsWith("studentDetailPlaceholders.")
          ? `settings-${field.replace("studentDetailPlaceholders.", "studentDetailPlaceholders-")}`
          : "settings-save-errors",
    label:
      field === "version"
        ? "Saved version"
        : (FIELD_LABELS[field.split(".")[0] as keyof typeof FIELD_LABELS] ?? "Settings"),
    message: message ?? "Check this value.",
  }));
  const sectionRows = [
    ...draft.sections,
    ...(Object.keys(SECTION_LABELS).filter(
      (section) => !draft.sections.includes(section as AllowedSection),
    ) as AllowedSection[]),
  ];

  useEffect(() => {
    if (!actionState) return;
    if (notifiedActionState.current === actionState) return;
    notifiedActionState.current = actionState;
    if (actionState.ok) {
      notify(actionState.mode === "sandbox" ? "Saved in test mode" : "Saved", { tone: "success" });
    } else if (actionState !== ignoredActionState) {
      notify(actionState.error.message, { tone: "danger" });
    }
  }, [actionState, ignoredActionState, notify]);

  function updateText(field: SiteSettingsStringField, value: string) {
    setIgnoredActionState(actionState);
    setDraft((current) => ({ ...current, [field]: value }));
  }

  function updateDraft(update: (current: SiteSettings) => SiteSettings) {
    setIgnoredActionState(actionState);
    setDraft((current) => update(current));
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    if (pending || review || unconfirmed.current || !dirty) {
      event.preventDefault();
      return;
    }
    const errors = validateSettingsDraft(draft);
    if (Object.keys(errors).length === 0) {
      setShowClientErrors(false);
      return;
    }
    event.preventDefault();
    setShowClientErrors(true);
    const first = firstSettingsError(errors);
    if (first)
      revealField(
        `settings-${first.replace("studentDetailPlaceholders.", "studentDetailPlaceholders-")}`,
        showClientErrors,
      );
  }

  function discardChanges() {
    setIgnoredActionState(actionState);
    setDraft(copySettings(baseline));
    setResetAll(false);
    setShowClientErrors(false);
  }

  // The shell's capture listener stops both the attempted Back and the Stay
  // restoration. Only an accepted traversal reaches this bubble listener.
  const onAcceptedBack = useEffectEvent(() => {
    if (dirty && window.location.pathname === "/admin/settings") discardChanges();
  });
  useEffect(() => {
    const onPopState = () => onAcceptedBack();
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  async function reloadForReview() {
    if (reading.current) return;
    reading.current = true;
    setReview("loading");
    try {
      const fresh = await readSiteSettingsForReviewAction();
      setReview(fresh ? ensureAnnouncementsSection(copySettings(fresh)) : "failed");
    } catch (error) {
      unstable_rethrow(error);
      setReview("failed");
    } finally {
      reading.current = false;
    }
    revealField("settings-save-errors");
  }

  function finishReview(fresh: SiteSettings, edits?: SiteSettings) {
    setSavedBaseline(fresh);
    setDraft(edits ?? copySettings(fresh));
    setResetAll(resetAll && !!edits);
    setShowClientErrors(false);
    setIgnoredActionState(actionState);
    unconfirmed.current = null;
    setReview(null);
  }

  function toggleSection(section: AllowedSection, visible: boolean) {
    if (section === "hero") return;
    updateDraft((current) => {
      const sections = visible
        ? [...current.sections, section]
        : current.sections.filter((item) => item !== section);
      return { ...current, sections };
    });
  }

  function moveSection(section: AllowedSection, direction: -1 | 1) {
    updateDraft((current) => ({
      ...current,
      sections: moveHomepageSection(current.sections, section, direction),
    }));
  }

  function focusAnnouncementSwitch() {
    const target = document.getElementById("settings-showAnnouncements");
    target?.scrollIntoView({ block: "center" });
    target?.focus({ preventScroll: true });
  }

  function textField(field: SiteSettingsStringField, label: string, multiline = false): ReactNode {
    const publicField = PUBLIC_SETTING_FIELD_MAP.get(field);
    if (publicField) label = publicField.label;
    const id = `settings-${field}`;
    const error = combinedErrors[field];
    const isAnnouncementSample =
      (field === "announcementTitle" || field === "announcementBody") &&
      draft.announcementTitle === DEFAULT_SITE_SETTINGS.announcementTitle &&
      draft.announcementBody === DEFAULT_SITE_SETTINGS.announcementBody;
    const hint = isAnnouncementSample
      ? "Sample text"
      : field === "tagline"
        ? "Also used in the site's description."
        : field === "boardTitle"
          ? "Also used as the browser tab title."
          : undefined;
    const counter = settingsCounter(draft[field], SITE_SETTINGS_STRING_LIMIT);
    const showCounter = counter.length >= SITE_SETTINGS_STRING_LIMIT * 0.8;
    const describedBy = showCounter ? `${id}-count` : undefined;
    const defaultValue = DEFAULT_SITE_SETTINGS[field];
    // The four public statement lines must never be blank, so they carry the
    // native required constraint instead of only a server-side error.
    const required = field.startsWith("footerStatementLine");
    return (
      <div
        className="admin-settings-field"
        key={field}
        data-sample={isAnnouncementSample || undefined}
      >
        {multiline ? (
          <TextareaField
            id={id}
            name={field}
            label={label}
            hint={hint}
            error={error}
            required={required}
            aria-describedby={describedBy}
            value={draft[field] ?? ""}
            rows={
              field === "footerQuote" || field === "heroCopy" || field === "announcementBody"
                ? 3
                : 2
            }
            onChange={(event) => updateText(field, event.currentTarget.value)}
          />
        ) : (
          <TextField
            id={id}
            name={field}
            label={label}
            hint={hint}
            error={error}
            required={required}
            aria-describedby={describedBy}
            value={draft[field] ?? ""}
            onChange={(event) => updateText(field, event.currentTarget.value)}
          />
        )}
        {showCounter ? (
          <small
            id={describedBy}
            className={`admin-settings-counter${counter.tooLongBy > 0 ? " is-danger" : ""}`}
          >
            {counter.text}
          </small>
        ) : null}
        {draft[field] !== defaultValue ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="admin-settings-reset-field"
            onClick={() => updateText(field, defaultValue)}
          >
            Reset to default
          </Button>
        ) : null}
      </div>
    );
  }

  function renderSiteForm(panels: ReactNode) {
    return (
      <form
        action={formAction}
        onSubmit={handleSubmit}
        // React's successful-action reset can restore checkbox defaults behind
        // the controlled draft. The returned settings already update every field.
        onReset={(event) => event.preventDefault()}
        className="admin-settings-form"
        noValidate
      >
        <input type="hidden" name="version" value={baseline.version ?? ""} />
        <input type="hidden" name="footerQuote" value={draft.footerQuote} />
        <input
          type="hidden"
          name="showAnnouncements"
          value={draft.showAnnouncements ? "true" : "false"}
        />
        <input type="hidden" name="showEvents" value={draft.showEvents ? "true" : "false"} />
        <input type="hidden" name="showPayments" value={draft.showPayments ? "true" : "false"} />
        <input
          type="hidden"
          name="showAttendance"
          value={draft.showAttendance ? "true" : "false"}
        />
        <input type="hidden" name="sections" value={JSON.stringify(draft.sections)} />
        <input type="hidden" name="resetAll" value={resetAll ? "true" : "false"} />
        {siteTabActive && review ? (
          <div id="settings-save-errors" tabIndex={-1} className="admin-settings-error-summary">
            <p role="alert">
              {conflict
                ? "The saved settings changed. Your edits are still here."
                : "The save could not be confirmed. Your edits are still here."}
            </p>
            {saved && comparison ? (
              <>
                <p role="status">{comparison.message}</p>
                {comparison.changes.length > 0 && (
                  <ul aria-label="Settings comparison" style={{ overflowWrap: "anywhere" }}>
                    {comparison.changes.map(({ label, saved, local }) => (
                      <li key={label}>
                        <strong>{label}</strong>
                        <div>Saved: {saved}</div>
                        <div>Your form: {local}</div>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="admin-settings-dialog-actions">
                  {comparison.canKeep && (
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => finishReview(saved, comparison.next)}
                    >
                      Keep my edits
                    </Button>
                  )}
                  <Button type="button" variant="secondary" onClick={() => finishReview(saved)}>
                    Use saved settings
                  </Button>
                </div>
              </>
            ) : (
              <>
                <p role="status">
                  {review === "failed" || snapshot
                    ? "Could not read the saved settings. Try reloading again."
                    : "Reload the saved settings to compare them with your edits before saving again."}
                </p>
                <Button
                  id="settings-reload"
                  type="button"
                  variant="secondary"
                  loading={review === "loading"}
                  onClick={reloadForReview}
                >
                  Reload
                </Button>
              </>
            )}
          </div>
        ) : siteTabActive && summaryErrors.length > 0 ? (
          <div
            id="settings-save-errors"
            tabIndex={-1}
            className="admin-settings-error-summary"
            onClickCapture={(event) => {
              const link = (event.target as Element).closest<HTMLAnchorElement>(
                'a[href^="#settings-"]',
              );
              if (!link) return;
              event.preventDefault();
              event.stopPropagation();
              revealField(link.hash.slice(1), true);
            }}
          >
            <ErrorSummary errors={summaryErrors} />
          </div>
        ) : null}

        <fieldset
          disabled={!hydrated || pending}
          inert={resetAll}
          className="admin-settings-layout"
          aria-label="Public site settings"
        >
          {panels}
        </fieldset>

        {dirty && siteTabActive ? (
          <div className="admin-settings-savebar">
            {review ? (
              <p className="admin-kit-form-actions__status" role="status">
                <button
                  type="button"
                  className="admin-settings-section-link"
                  onClick={() => revealField("settings-save-errors", true)}
                >
                  {conflict ? "Review changed settings" : "Review the unconfirmed save"}
                </button>
              </p>
            ) : resetAll ? (
              <p className="admin-kit-form-actions__status" role="status">
                Save or discard the reset before editing settings.
              </p>
            ) : null}
            <FormActions
              dirty
              saving={pending}
              onCancel={review ? undefined : discardChanges}
              cancelLabel="Discard"
            >
              <Button
                type="submit"
                variant="primary"
                loading={pending}
                disabled={!!review}
                aria-label="Save changes"
              >
                Save changes
              </Button>
            </FormActions>
          </div>
        ) : null}
        {dirty && !siteTabActive ? (
          <div className="admin-settings-draft-reminder">
            <p role="status">You have unsaved public site settings.</p>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={panelState === "pending"}
              onClick={() => changeTab(returnToSiteSettingsTab(dirtyTabs))}
            >
              Return to site settings
            </Button>
          </div>
        ) : null}
      </form>
    );
  }

  return (
    <div className="admin-settings" data-settings-page>
      {accessMessage && <p role="status">{accessMessage}</p>}
      <SettingsTabs
        action={
          <ButtonLink href="/" target="_blank" rel="noopener noreferrer" variant="secondary">
            View public site
          </ButtonLink>
        }
        activeTab={activeTab}
        onChange={changeTab}
        capabilities={capabilities}
        disabled={!hydrated || pending || resetAll || panelState === "pending"}
        panelDirty={panelState === "dirty"}
        dirty={dirtyTabs}
        renderSiteForm={renderSiteForm}
        panels={{
          homepage: (
            <>
              <Card id="homepage-hero" title="Homepage hero">
                {!dirty && (
                  <p className="admin-settings-saved" role="status">
                    All changes saved
                  </p>
                )}
                <fieldset className="admin-settings-pair">
                  <legend>Homepage message</legend>
                  <div className="admin-settings-fields">
                    {textField("heroHeadline", "Big headline", true)}
                    {textField("heroCopy", "Short introduction", true)}
                  </div>
                </fieldset>
              </Card>

              <Card id="announcements" title="Announcements">
                <div className="admin-settings-fields">
                  <SwitchField
                    id="settings-showAnnouncements"
                    label="Show the announcement on the homepage"
                    checked={draft.showAnnouncements}
                    onChange={(event) => {
                      const checked = event.currentTarget.checked;
                      updateDraft((current) => setAnnouncementVisible(current, checked));
                    }}
                  />
                  {textField("announcementTitle", "Announcement title")}
                  {textField("announcementBody", "Announcement message", true)}
                </div>
                <p className="admin-settings-note" role="status">
                  {announcementStatus.note}
                </p>
              </Card>

              <Card id="homepage-sections" title="Homepage sections">
                <p className="admin-settings-hint">
                  Move sections with the arrow buttons or Alt+Arrow keys. Hero stays first.
                </p>
                <SwitchField
                  id="settings-showEvents"
                  label="Show events in the homepage hero"
                  checked={draft.showEvents}
                  onChange={(event) => {
                    const checked = event.currentTarget.checked;
                    updateDraft((current) => ({ ...current, showEvents: checked }));
                  }}
                />
                <ol
                  id="settings-sections"
                  className="admin-settings-section-list"
                  tabIndex={-1}
                  aria-label="Homepage section order"
                >
                  {sectionRows.map((section) => {
                    const visible = draft.sections.includes(section);
                    const index = draft.sections.indexOf(section);
                    const atStart = index <= 1;
                    const atEnd = index === draft.sections.length - 1;
                    const visibilitySwitch = (
                      <SwitchField
                        id={`settings-section-${section}`}
                        label={`Show ${SECTION_LABELS[section]}`}
                        checked={section === "hero" || visible}
                        disabled={section === "hero"}
                        onChange={(event) => toggleSection(section, event.currentTarget.checked)}
                      />
                    );
                    // Keyboard reordering acts on whichever row region has focus
                    // inside it, so the shortcut and its hint live on the row's
                    // own control group rather than on a role override that <li>
                    // does not permit.
                    const rowKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
                      if (!visible || !event.altKey) return;
                      if (event.key === "ArrowUp") {
                        event.preventDefault();
                        moveSection(section, -1);
                      }
                      if (event.key === "ArrowDown") {
                        event.preventDefault();
                        moveSection(section, 1);
                      }
                    };
                    return (
                      <li key={section} className="admin-settings-section-row">
                        {section === "announcements" ? (
                          <div
                            className="admin-settings-section-main"
                            tabIndex={0}
                            role="group"
                            aria-label={`${SECTION_LABELS[section]}, position ${index + 1} of ${sectionRows.length}. Press Alt and the arrow keys to move it.`}
                            aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
                            onKeyDown={rowKeyDown}
                          >
                            <span className="admin-kit-field__label">
                              {SECTION_LABELS[section]}{" "}
                              <span className="admin-settings-section-status">
                                {announcementStatus.label}
                              </span>
                            </span>
                            <button
                              type="button"
                              className="admin-settings-section-link"
                              onClick={focusAnnouncementSwitch}
                            >
                              Change in Announcements
                            </button>
                          </div>
                        ) : section === "services" ? (
                          <div className="admin-settings-section-main">
                            {visibilitySwitch}
                            <div className="admin-settings-section-children">
                              <SwitchField
                                id="settings-showPayments"
                                label="Show Payments in Student services"
                                checked={draft.showPayments}
                                onChange={(event) => {
                                  const checked = event.currentTarget.checked;
                                  updateDraft((current) => ({
                                    ...current,
                                    showPayments: checked,
                                  }));
                                }}
                              />
                              <SwitchField
                                id="settings-showAttendance"
                                label="Show Attendance in Student services"
                                checked={draft.showAttendance}
                                onChange={(event) => {
                                  const checked = event.currentTarget.checked;
                                  updateDraft((current) => ({
                                    ...current,
                                    showAttendance: checked,
                                  }));
                                }}
                              />
                            </div>
                          </div>
                        ) : (
                          visibilitySwitch
                        )}
                        {section === "hero" ? (
                          <span className="admin-settings-section-status">Fixed first</span>
                        ) : (
                          <div
                            className="admin-settings-order-actions"
                            tabIndex={0}
                            role="group"
                            aria-label={`${SECTION_LABELS[section]}, position ${index + 1} of ${sectionRows.length}`}
                            aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
                            onKeyDown={rowKeyDown}
                          >
                            <IconButton
                              type="button"
                              label={`Move ${SECTION_LABELS[section]} up`}
                              disabled={!visible || atStart}
                              onClick={() => moveSection(section, -1)}
                            >
                              <span aria-hidden="true">↑</span>
                            </IconButton>
                            <IconButton
                              type="button"
                              label={`Move ${SECTION_LABELS[section]} down`}
                              disabled={!visible || atEnd}
                              onClick={() => moveSection(section, 1)}
                            >
                              <span aria-hidden="true">↓</span>
                            </IconButton>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ol>
                {combinedErrors.sections ? (
                  <p className="admin-settings-inline-error" role="alert">
                    {combinedErrors.sections}
                  </p>
                ) : null}
              </Card>

              <Card id="amount-privacy" title="Amount privacy">
                <p id="amount-privacy-help" className="admin-settings-hint">
                  Change how the public site shows peso amounts. Percentages stay exact, and
                  officers still see full amounts.
                </p>
                <fieldset
                  id="settings-amountMasking"
                  aria-describedby="amount-privacy-help"
                  className="admin-settings-choices"
                >
                  <legend className="sr-only">Public peso amounts</legend>
                  {(
                    [
                      ["leading", "Keep first digit"],
                      ["thousands", "Hide last three peso digits and centavos"],
                      ["all", "Hide all digits"],
                      ["off", "Show full amounts"],
                    ] as const
                  ).map(([value, label]) => (
                    <label key={value}>
                      <input
                        type="radio"
                        name="amountMasking"
                        value={value}
                        checked={draft.amountMasking === value}
                        onChange={() =>
                          updateDraft((current) => ({ ...current, amountMasking: value }))
                        }
                      />
                      <span>
                        {label}{" "}
                        <span aria-hidden="true">· {publicAmount(13_545_000, value).text}</span>
                      </span>
                    </label>
                  ))}
                </fieldset>
              </Card>

              <Card id="section-titles" title="Section titles">
                <div className="admin-settings-fields admin-settings-title-pairs">
                  <div className="admin-settings-title-pair">
                    {textField("projectsTitle", "Projects title")}
                    {textField("projectsSubtitle", "Projects introduction", true)}
                  </div>
                  <div className="admin-settings-title-pair">
                    {textField("fundsTitle", "Finances title")}
                    {textField("fundsSubtitle", "Finances introduction", true)}
                  </div>
                  <div className="admin-settings-title-pair">
                    {textField("documentsTitle", "Documents title")}
                    {textField("documentsSubtitle", "Documents introduction", true)}
                  </div>
                  <div className="admin-settings-title-pair">
                    {textField("officersTitle", "Officers title")}
                    {textField("officersSubtitle", "Officers introduction", true)}
                  </div>
                  <div className="admin-settings-title-pair">
                    {textField("eventsTitle", "Events title")}
                    {textField("eventsSubtitle", "Events introduction")}
                  </div>
                </div>
              </Card>
            </>
          ),
          footer: (
            <Card id="footer" title="Footer" className="admin-settings-footer-card">
              <div className="admin-settings-footer-statement">
                <h3>Footer statement</h3>
                <fieldset className="admin-settings-pair">
                  <legend>First sentence</legend>
                  <div className="admin-settings-fields">
                    {textField("footerStatementLine1", "Footer statement line 1")}
                    {textField("footerStatementLine2", "Footer statement line 2")}
                  </div>
                </fieldset>
                <fieldset className="admin-settings-pair">
                  <legend>Second sentence</legend>
                  <div className="admin-settings-fields">
                    {textField("footerStatementLine3", "Footer statement line 3")}
                    {textField("footerStatementLine4", "Footer statement line 4")}
                  </div>
                </fieldset>
                <figure className="admin-settings-footer-preview">
                  <figcaption>Live preview</figcaption>
                  {usesLegacyFooterQuote(draft) ? (
                    <p className="admin-settings-footer-legacy-note">
                      Edit any line to replace your older footer statement.
                    </p>
                  ) : null}
                  <p
                    aria-label={[
                      draft.footerStatementLine1,
                      draft.footerStatementLine2,
                      draft.footerStatementLine3,
                      draft.footerStatementLine4,
                    ].join(" ")}
                  >
                    <span>{draft.footerStatementLine1}</span>
                    <em>{draft.footerStatementLine2}</em>
                    <span>{draft.footerStatementLine3}</span>
                    <em>{draft.footerStatementLine4}</em>
                  </p>
                </figure>
              </div>
              <div className="admin-settings-fields">
                {textField("footerOrganization", "Organization name")}
                {textField("footerAddress", "Address line")}
                {textField("tagline", "Tagline")}
                {textField("boardTitle", "Portal title")}
              </div>
            </Card>
          ),
          terms: capabilities.canManageTerms ? (
            <TermsSection
              initial={terms}
              audit={[]}
              unavailable={termsUnavailable}
              allowCorrections={allowCorrections}
              action={manageTermAction}
            />
          ) : null,
          lists: (
            <>
              <ListsSection
                value={draft.optionLists ?? DEFAULT_OPTION_LISTS}
                usage={optionListUsage}
                available={initial.optionListsAvailable !== false}
                saved={!dirty}
                onChange={(optionLists) => updateDraft((current) => ({ ...current, optionLists }))}
              />
              <StudentPlaceholdersSection
                value={draft.studentDetailPlaceholders ?? DEFAULT_STUDENT_DETAIL_PLACEHOLDERS}
                available={initial.studentDetailPlaceholdersAvailable !== false}
                errors={combinedErrors}
                onChange={(studentDetailPlaceholders) =>
                  updateDraft((current) => ({ ...current, studentDetailPlaceholders }))
                }
              />
            </>
          ),
          "attendance-privacy": (
            <Card id="attendance-privacy" title="Attendance privacy">
              {initial.attendancePrivacyNoticeAvailable === false ? (
                <p role="status">
                  Attendance privacy is unavailable until the settings update is applied.
                </p>
              ) : (
                <>
                  <input
                    type="hidden"
                    name="attendancePrivacyNotice"
                    value={JSON.stringify(draft.attendancePrivacyNotice)}
                  />
                  <PrivacyEditor
                    value={draft.attendancePrivacyNotice}
                    fieldPrefix="attendancePrivacyNotice"
                    errors={combinedErrors}
                    description={
                      <p className="admin-settings-hint">
                        New attendance events start with this notice, which students can read. All
                        fields are optional. Update the version if you keep one and change the
                        wording.
                      </p>
                    }
                    onChange={(attendancePrivacyNotice) =>
                      updateDraft((current) => ({ ...current, attendancePrivacyNotice }))
                    }
                  />
                </>
              )}
            </Card>
          ),
          accounts:
            activeTab === "accounts" ? (
              <PanelDraftContext.Provider value={setPanelState}>
                <div id="officer-accounts">{accountsPanel}</div>
              </PanelDraftContext.Provider>
            ) : null,
          email:
            activeTab === "email" ? (
              <PanelDraftContext.Provider value={setPanelState}>
                {emailPanel}
              </PanelDraftContext.Provider>
            ) : null,
          history: (
            <>
              <Card id="recent-changes" title="Recent changes">
                {auditUnavailable ? (
                  <LoadError
                    what="recent settings changes"
                    onRetry={() => window.location.reload()}
                  />
                ) : recentChanges.length === 0 ? (
                  <EmptyState title="No recent settings changes visible to you" />
                ) : (
                  <>
                    <ol id="settings-recent-changes-list" className="admin-settings-audit-list">
                      {(showAllChanges ? recentChanges : recentChanges.slice(0, 5)).map((entry) => (
                        <li key={entry.id} className="admin-settings-audit-row">
                          <p className="admin-settings-audit-text">
                            {describeSettingsChange(entry.before, entry.after)}
                          </p>
                          <time dateTime={entry.occurredAt} className="admin-settings-audit-time">
                            {formatAuditTime(entry.occurredAt)}
                          </time>
                        </li>
                      ))}
                    </ol>
                    {recentChanges.length > 5 ? (
                      <button
                        type="button"
                        className="admin-settings-section-link admin-settings-audit-toggle"
                        onClick={() => setShowAllChanges((current) => !current)}
                        aria-expanded={showAllChanges}
                        aria-controls="settings-recent-changes-list"
                      >
                        {showAllChanges ? "Show less" : "Show all"}
                      </button>
                    ) : null}
                  </>
                )}
                {!auditUnavailable && (
                  <p className="admin-settings-audit-scope">
                    Shows up to 10 settings changes visible to your account from the latest 200
                    audit entries. Older changes may be outside this list.
                  </p>
                )}
              </Card>

              <Card
                id="reset-everything"
                title="Reset public homepage & lists"
                className="admin-settings-reset-card"
              >
                <p className="admin-settings-hint">
                  Restore the default homepage, footer, amount privacy, and student detail
                  placeholders. Saved list options and the attendance privacy notice stay unchanged.
                </p>
                <Button
                  type="button"
                  variant="danger"
                  className="admin-settings-reset-action"
                  disabled={!!review}
                  onClick={() => setResetOpen(true)}
                >
                  Reset public homepage &amp; lists
                </Button>
              </Card>
            </>
          ),
        }}
      />

      <ConfirmDialog
        open={!!discardTarget}
        onOpenChange={(open) => {
          if (!open) setDiscardTarget(null);
        }}
        title="Discard unsaved changes?"
        description={
          activeTab === "email"
            ? "Switching sections discards your unsaved email settings."
            : "Switching sections discards unsaved invitations and account edits."
        }
        confirmLabel="Discard and switch"
        danger
        onConfirm={() => {
          if (discardTarget) navigate(discardTarget);
          setDiscardTarget(null);
        }}
      />
      <Dialog
        open={resetOpen}
        onOpenChange={setResetOpen}
        title="Reset public homepage & lists?"
        description="Restore default homepage text, sections and visibility, amount privacy, footer, and student detail placeholders. Saved list options and the attendance privacy notice stay unchanged."
        initialFocus="cancel"
        footer={
          <div className="admin-settings-dialog-actions">
            <Button
              type="button"
              variant="secondary"
              data-dialog-cancel=""
              onClick={() => setResetOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="danger-ghost"
              onClick={() => {
                setDraft(resetPublicSettings(baseline));
                setResetAll(true);
                setShowClientErrors(false);
                setIgnoredActionState(actionState);
                setResetOpen(false);
              }}
            >
              Reset public homepage &amp; lists
            </Button>
          </div>
        }
      >
        <p>The reset replaces unsaved site edits. Select Save changes to apply it.</p>
      </Dialog>
    </div>
  );
}
