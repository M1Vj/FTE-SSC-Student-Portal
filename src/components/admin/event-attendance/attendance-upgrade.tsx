"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AttendanceEvent, AttendanceRecord } from "@/domain/event-attendance";
import {
  preparedDeviceOfficer,
  preparedDeviceShortId,
  type PreparedDeviceDisplay,
} from "./prepared-device-label";
import { attachmentExpired, excuseDeadline, type EventExcuse } from "@/domain/event-excuses";
import {
  ButtonLink,
  Card,
  ConfirmDialog,
  LoadError,
  LoadingRegion,
  ReasonDialog,
  StatusChip,
  Tabs,
  Button,
  useAnnounce,
  usePageTitle,
} from "../ui";
import { EVENT_STATUS_LABELS } from "./event-status-labels";
import { formatAdminDate } from "../shared/format-date";
import { PolicySettings } from "./required-attendees";
import { ExcusesTab } from "./excuses-tab";
import { FinesTab, type FinesReport } from "./fines-tab";

const endpoint = "/api/admin/event-attendance";
type Detail = {
  event: AttendanceEvent;
  records: AttendanceRecord[];
  excuses: EventExcuse[];
  preparedDevices: number;
  preparedDeviceList: PreparedDeviceDisplay[];
  fines: FinesReport;
  serverNow: number;
};

async function api<T>(url: string, body?: unknown): Promise<T> {
  const response = await fetch(
    url,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : { cache: "no-store" },
  );
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error ?? "Attendance request failed.");
  return result as T;
}

export function AttendanceUpgrade({
  code,
  allowCorrections,
}: {
  code: string;
  allowCorrections: boolean;
}) {
  usePageTitle({ title: "Excuses, rules and fines" });
  const announce = useAnnounce();
  const [detail, setDetail] = useState<Detail>();
  const [loadError, setLoadError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState("excuses");
  const [retire, setRetire] = useState<PreparedDeviceDisplay>();
  const [retiring, setRetiring] = useState(false);
  const [purging, setPurging] = useState(false);
  const [confirmPurge, setConfirmPurge] = useState(false);
  const [purgeError, setPurgeError] = useState(false);
  const tabsRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      setDetail(await api<Detail>(`${endpoint}?code=${encodeURIComponent(code)}`));
      setLoadError(false);
    } catch {
      setLoadError(true);
    } finally {
      setRefreshing(false);
    }
  }, [code]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const switchTab = useCallback(
    (id: string, focusFines = false) => {
      setTab(id);
      if (id === "fines") void load();
      requestAnimationFrame(() => {
        const button = tabsRef.current?.querySelector<HTMLElement>(
          '[role="tab"][aria-selected="true"]',
        );
        button?.scrollIntoView({ block: "nearest", inline: "nearest" });
        if (!focusFines) return;
        const fineSwitch = document.getElementById("ea-fines-switch");
        fineSwitch?.scrollIntoView({ block: "center" });
        fineSwitch?.focus({ preventScroll: true });
      });
    },
    [load],
  );

  if (!detail)
    return loadError ? (
      <LoadError what="event attendance" onRetry={() => void load()} />
    ) : (
      <LoadingRegion label="Loading event attendance" />
    );

  const { event } = detail;
  const deadline = excuseDeadline(event);
  const waiting = detail.excuses.filter(
    (e) => e.status === "Submitted" || e.status === "Appealed",
  ).length;
  const finesOn = (event.finePerAbsenceCentavos ?? 0) > 0;
  const expiredFiles = detail.excuses.filter(
    (e) => e.attachment && attachmentExpired(event, e, detail.serverNow),
  ).length;
  const purge = async () => {
    setPurging(true);
    setPurgeError(false);
    try {
      const result = await api<{ removed: number }>(`${endpoint}/excuses`, {
        action: expiredFiles ? "purge-expired-attachments" : "resume-attachment-cleanup",
        code,
      });
      if (!Number.isSafeInteger(result?.removed) || result.removed < 0)
        throw new Error("Unconfirmed cleanup");
      announce(
        result.removed
          ? `${result.removed} expired ${result.removed === 1 ? "file" : "files"} removed.`
          : "No expired files to remove.",
      );
      setConfirmPurge(false);
      await load();
    } catch {
      setPurgeError(true);
    } finally {
      setPurging(false);
    }
  };
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/attend/${code}/excuse`);
      announce("Excuse link copied.");
    } catch {
      announce("Could not copy the excuse link. Check clipboard permission.");
    }
  };
  const replaceExcuse = (excuse: EventExcuse) => {
    setDetail((d) =>
      d ? { ...d, excuses: d.excuses.map((e) => (e.id === excuse.id ? excuse : e)) } : d,
    );
    void load();
  };

  const devices = (
    <Card title="Prepared devices" className="ea-devices">
      <p className="ea-hint">
        Retire a lost or stale device only after you reconcile its scans, or confirm they can&apos;t
        be recovered. Retiring removes its provisional warning. It doesn&apos;t sync or erase the
        device.
      </p>
      {detail.preparedDeviceList.length ? (
        <ul className="ea-device-list">
          {detail.preparedDeviceList.map((device) => (
            <li key={`${device.actor}:${device.deviceId}`} className="ea-device-row">
              <div className="ea-device-facts">
                <strong>{preparedDeviceOfficer(device)}</strong>
                <span className="ea-hint">
                  {preparedDeviceShortId(device)} · Prepared{" "}
                  {formatAdminDate(device.preparedAt, { time: true })}
                </span>
              </div>
              <Button variant="danger-ghost" size="sm" onClick={() => setRetire(device)}>
                Retire device…
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p>No prepared devices.</p>
      )}
    </Card>
  );
  const cleanup = (
    <Card title="Excuse file cleanup">
      <p className="ea-hint">
        Removes files {event.attachmentRetentionDays ?? 30} days after the final decision. Excuses
        still waiting for a decision keep their files. Decisions and history are kept.
      </p>
      <div className="ea-admin-actions">
        <Button
          loading={purging}
          onClick={() => {
            setPurgeError(false);
            setConfirmPurge(true);
          }}
        >
          Remove expired files
        </Button>
      </div>
      <ConfirmDialog
        open={confirmPurge}
        onOpenChange={setConfirmPurge}
        title={
          expiredFiles
            ? `Remove ${expiredFiles} expired ${expiredFiles === 1 ? "file" : "files"}?`
            : "Check for unfinished file removal?"
        }
        description={
          expiredFiles
            ? "This can't be undone. Cleanup also finishes interrupted removals. Decisions and history are kept."
            : "This only finishes interrupted removals that were already approved. It won’t start a new removal. This can’t be undone."
        }
        confirmLabel={expiredFiles ? "Remove files" : "Check and finish cleanup"}
        danger
        busy={purging}
        onConfirm={purge}
      >
        {purgeError && (
          <p role="alert">
            Cleanup couldn’t be confirmed. Some files may already be removed. Try again to check
            what remains.
          </p>
        )}
      </ConfirmDialog>
    </Card>
  );

  return (
    <div className="ea-admin ea-upgrade">
      <div className="ea-upgrade-head">
        <ButtonLink variant="ghost" size="sm" href="/admin/event-attendance">
          Back to event attendance
        </ButtonLink>
        <div className="ea-event-title">
          <h2 className="ea-upgrade-title">{event.title}</h2>
          <StatusChip tone={event.status === "open" ? "success" : "neutral"}>
            {EVENT_STATUS_LABELS[event.status]}
          </StatusChip>
        </div>
        <p className="ea-hint">
          <time dateTime={event.date}>{formatAdminDate(event.date)}</time>
          {event.venue && ` · ${event.venue}`} · Excuse deadline{" "}
          {formatAdminDate(deadline, { time: true })} PHT
        </p>
      </div>
      {loadError && tab !== "fines" && (
        <div role="alert" className="ea-provisional ea-refresh-alert">
          <p>Couldn&apos;t refresh. What you see may be out of date.</p>
          <Button size="sm" loading={refreshing} onClick={() => void load()}>
            Retry
          </Button>
        </div>
      )}
      <div ref={tabsRef} className="ea-upgrade-tabs">
        <Tabs
          label="Excuses, rules and fines"
          activeId={tab}
          onChange={(id) => switchTab(id)}
          items={[
            {
              id: "excuses",
              label: waiting ? `Excuses (${waiting})` : "Excuses",
              content: (
                <ExcusesTab
                  event={event}
                  allowCorrections={allowCorrections}
                  records={detail.records}
                  excuses={detail.excuses}
                  deadline={deadline}
                  onChange={replaceExcuse}
                  onRemove={(id) => {
                    setDetail((d) =>
                      d ? { ...d, excuses: d.excuses.filter((e) => e.id !== id) } : d,
                    );
                    announce("Excuse deleted.");
                    void load();
                  }}
                  onCopyLink={() => void copyLink()}
                />
              ),
            },
            ...(finesOn
              ? [
                  {
                    id: "fines",
                    label: "Fines",
                    content: (
                      <FinesTab
                        event={event}
                        fines={detail.fines}
                        excuses={detail.excuses}
                        preparedDevices={detail.preparedDevices}
                        serverNow={detail.serverNow}
                        refreshing={refreshing}
                        onRefresh={() => void load()}
                        onReviewExcuses={() => switchTab("excuses")}
                        onEditSettings={() => switchTab("rules", true)}
                        onManageDevices={() => switchTab("devices")}
                        refreshFailed={loadError}
                      />
                    ),
                  },
                ]
              : []),
            {
              id: "rules",
              label: "Rules",
              content: (
                <PolicySettings
                  key={event.revision}
                  event={event}
                  onSave={async (next) =>
                    (
                      await api<{ event: AttendanceEvent }>(endpoint, {
                        action: "save",
                        code,
                        revision: event.revision,
                        event: next,
                      })
                    ).event
                  }
                  onSaved={() => void load()}
                />
              ),
            },
            {
              id: "devices",
              label: "Devices and files",
              content: (
                <div className="ea-admin">
                  {devices}
                  {cleanup}
                </div>
              ),
            },
          ]}
        />
      </div>
      <ReasonDialog
        open={!!retire}
        onOpenChange={(open) => !open && setRetire(undefined)}
        title="Retire device"
        summary={
          retire && (
            <p>
              {preparedDeviceOfficer(retire)} · {preparedDeviceShortId(retire)}. Fines can become
              final once no prepared devices remain.
            </p>
          )
        }
        confirmLabel="Retire device"
        tone="danger"
        minLength={3}
        pending={retiring}
        onConfirm={async (reason) => {
          if (!retire) return;
          setRetiring(true);
          try {
            await api(endpoint, {
              action: "release-device",
              code,
              deviceActor: retire.actor,
              deviceId: retire.deviceId,
              reason,
            });
            setRetire(undefined);
            announce("Device retired. The decision was recorded.");
            await load();
            return { ok: true };
          } catch (error) {
            return {
              ok: false,
              error: error instanceof Error ? error.message : "Couldn't retire the device.",
            };
          } finally {
            setRetiring(false);
          }
        }}
      />
    </div>
  );
}
