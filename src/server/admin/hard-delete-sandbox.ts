import "server-only";

import type { EventExcuse } from "@/domain/event-excuses";
import { excuseMemory } from "@/server/event-attendance/excuses";
import {
  captureSandboxAttendancePasses,
  deleteSandboxAttendancePasses,
} from "@/server/event-attendance/passes";
import { memory } from "@/server/event-attendance/store";
import { payableMediaPaths, paymentSandbox } from "@/server/payments/store";
import { upgradeSandbox } from "@/server/payments/upgrade-store";
import {
  hardDeleteConfirmationError,
  hardDeleteVersionError,
  type HardDeleteInput,
  type HardDeleteResult,
  type HardDeleteSnapshot,
  type StageTwoHardDeleteKind,
} from "./hard-delete";
import { fail, ok, type AdminResult } from "./result";
import { captureSandboxTrashFiles } from "./hard-delete-storage";
import { addSandboxTrash, SandboxTrashCapture } from "./sandbox-trash";

function stageTwoTarget(kind: StageTwoHardDeleteKind, id: string) {
  const payments = paymentSandbox();
  const payable = kind === "payable" ? payments.payables.find((row) => row.id === id) : undefined;
  const submission =
    kind === "payment_submission" ? payments.submissions.find((row) => row.id === id) : undefined;
  const event = kind === "attendance_event" ? memory.events.get(id) : undefined;
  const excuse = kind === "attendance_excuse" ? excuseMemory.entries.get(id) : undefined;
  if (!(payable || submission || event || excuse)) return null;

  const label =
    (payable?.title ??
      submission?.reference ??
      event?.title ??
      excuse?.student.name ??
      excuse?.student.studentId) ||
    "DELETE";
  const version =
    payable?.version ?? submission?.version ?? event?.revision ?? excuse?.revision ?? null;
  return { payments, payable, submission, event, label, version };
}

export function readSandboxStageTwoTarget(
  kind: StageTwoHardDeleteKind,
  id: string,
): HardDeleteSnapshot | null {
  const target = stageTwoTarget(kind, id);
  return target && { label: target.label, version: target.version };
}

export async function deleteSandboxStageTwo(
  kind: StageTwoHardDeleteKind,
  id: string,
  input: HardDeleteInput,
  otherMedia: readonly string[],
  actor: string,
  termLabel: (id: string) => string | undefined,
): Promise<AdminResult<HardDeleteResult>> {
  const target = stageTwoTarget(kind, id);
  if (!target) return fail("not_found", "This item was not found.");
  const { label, version } = target;
  if (label !== input.confirmText) return hardDeleteConfirmationError();
  if (input.version === undefined || input.version !== version) return hardDeleteVersionError();
  const capture = new SandboxTrashCapture();
  const payableId = target.submission?.payableId;
  const termId =
    target.payable?.termId ??
    target.payments.payables.find((row) => row.id === payableId)?.termId ??
    null;
  const excuseEventId =
    kind === "attendance_excuse" ? excuseMemory.entries.get(id)?.eventId : undefined;
  capture.checks.push(() => {
    if (termId && !termLabel(termId)) return "Restore the academic term first.";
    if (excuseEventId && !memory.events.has(excuseEventId))
      return "Restore the attendance event first.";
    if (payableId) {
      const parent = target.payments.payables.find((row) => row.id === payableId);
      if (!parent) return "Restore the payable first.";
      if (parent.closedOutAt)
        return `${parent.title} was closed out after this was deleted. Reopen it, then restore.`;
    }
  });
  captureStageTwo(capture);
  const storagePaths = deleteSandboxStageTwoRows(id, target, otherMedia, capture.media);
  const finish = capture.finish();
  const { bytes, incomplete } = await captureSandboxTrashFiles(storagePaths, kind);
  const trashId = addSandboxTrash(
    {
      kind,
      rootId: id,
      label,
      actor,
      reason: input.reason,
      termId,
      termLabel: termId ? (termLabel(termId) ?? null) : null,
    },
    capture,
    bytes,
    finish,
  );
  return ok("sandbox", {
    id,
    label,
    storagePaths,
    trashId,
    ...(incomplete ? { storageCleanupIncomplete: true } : {}),
  });
}

export function sandboxPaymentMediaReferences(): (string | undefined)[] {
  const payments = paymentSandbox();
  return [
    ...payments.payables.flatMap(payableMediaPaths),
    ...[...(payments.payableMediaHistory?.values() ?? [])].flatMap((paths) => [...paths]),
    ...payments.submissions.map((row) => row.method.qrUrl),
  ];
}

export function deleteSandboxTermSources(
  termId: string,
  publicEventIds: ReadonlySet<string>,
  otherMedia: readonly string[],
  capture: SandboxTrashCapture,
): string[] {
  captureStageTwo(capture);
  const paths: string[] = [];
  for (const event of memory.events.values()) {
    if (!event.publicEventId || !publicEventIds.has(event.publicEventId)) continue;
    const target = stageTwoTarget("attendance_event", event.id)!;
    paths.push(...deleteSandboxStageTwoRows(event.id, target, otherMedia, capture.media));
  }
  for (const payable of paymentSandbox().payables.filter((row) => row.termId === termId)) {
    const target = stageTwoTarget("payable", payable.id)!;
    paths.push(...deleteSandboxStageTwoRows(payable.id, target, otherMedia, capture.media));
  }
  return paths;
}

function captureStageTwo(capture: SandboxTrashCapture) {
  const payments = paymentSandbox();
  const upgrade = upgradeSandbox();
  capture.rows(
    "council_payables",
    () => payments.payables,
    (row) => row.id,
  );
  capture.rows(
    "council_payment_submissions",
    () => payments.submissions,
    (row) => row.id,
  );
  if (payments.payableMediaHistory) capture.map("payable_media", payments.payableMediaHistory);
  capture.map("council_payment_email_deliveries", upgrade.deliveries);
  capture.map("council_payment_collection_records", upgrade.collections);
  capture.map("event_attendance_events", memory.events);
  capture.map("event_attendance_records", memory.records);
  capture.rows(
    "event_attendance_audit",
    () => memory.audit,
    (row) => JSON.stringify(row),
  );
  capture.map("event_attendance_excuses", excuseMemory.entries);
  capture.rows(
    "event_attendance_excuse_audit",
    () => excuseMemory.audit,
    (row) => JSON.stringify(row),
  );
  captureSandboxAttendancePasses(capture);
}

function deleteSandboxStageTwoRows(
  id: string,
  { payments, payable, submission, event }: NonNullable<ReturnType<typeof stageTwoTarget>>,
  otherMedia: readonly string[],
  media: Set<string>,
): string[] {
  const storagePaths = new Set<string>();
  if (payable || submission) {
    const upgrade = upgradeSandbox();
    const removed = payments.submissions.filter((row) =>
      payable ? row.payableId === id : row.id === id,
    );
    const removedIds = new Set(removed.map((row) => row.id));
    payments.submissions = payments.submissions.filter((row) => !removedIds.has(row.id));
    const survivingProofs = new Set(payments.submissions.map((row) => row.proofPath));
    for (const row of removed) {
      upgrade.deliveries.delete(row.id);
      if (row.proofPath) {
        const reference = `council-payment-proofs/${row.proofPath}`;
        media.add(reference);
        if (!survivingProofs.has(row.proofPath)) storagePaths.add(reference);
      }
      if (row.method.qrUrl) media.add(row.method.qrUrl);
    }
    if (payable) {
      payments.payables = payments.payables.filter((row) => row !== payable);
      upgrade.collections.delete(id);
      const candidates = [
        ...payableMediaPaths(payable),
        ...(payments.payableMediaHistory?.get(id) ?? []),
        ...removed.map((row) => row.method.qrUrl),
      ];
      payments.payableMediaHistory?.delete(id);
      const surviving = new Set([...otherMedia, ...sandboxPaymentMediaReferences()]);
      for (const path of candidates) {
        if (!path) continue;
        media.add(path);
        if (!surviving.has(path)) storagePaths.add(path);
      }
    }
  } else {
    if (event) {
      memory.events.delete(id);
      for (const [recordId, record] of memory.records)
        if (record.eventId === id) memory.records.delete(recordId);
      memory.audit = memory.audit.filter((entry) => entry.eventId !== id);
      deleteSandboxAttendancePasses(id);
    }
    const removed = (entry: EventExcuse) => (event ? entry.eventId === id : entry.id === id);
    const attachmentKeys = new Set<string>();
    for (const [entryId, entry] of excuseMemory.entries) {
      if (!removed(entry)) continue;
      if (entry.attachment) attachmentKeys.add(entry.attachment.key);
      excuseMemory.entries.delete(entryId);
    }
    excuseMemory.audit = excuseMemory.audit.filter((entry) => {
      if (!removed(entry.snapshot)) return true;
      const key = entry.snapshot.attachment?.key;
      if (key) attachmentKeys.add(key);
      else if (entry.action === "excuse-attachment-purge")
        attachmentKeys.add(`${entry.eventId}/${entry.snapshot.id}`);
      return false;
    });
    const survivingKeys = new Set(
      [...excuseMemory.entries.values()].map((entry) => entry.attachment?.key),
    );
    for (const key of attachmentKeys) {
      const reference = `event-attendance-excuses/${key}`;
      media.add(reference);
      if (!survivingKeys.has(key)) storagePaths.add(reference);
    }
  }
  return [...storagePaths].sort();
}
