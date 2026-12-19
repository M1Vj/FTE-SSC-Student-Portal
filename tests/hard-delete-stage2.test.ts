import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { paymentFixtures } from "@/domain/payments-fixture";
import type { Payable, PaymentSubmission } from "@/domain/payments";
import type { EventExcuse } from "@/domain/event-excuses";
import { hardDeleteAction } from "@/server/admin/actions/hard-delete";
import { SandboxAdminStore } from "@/server/admin/sandbox-store";
import { SupabaseAdminStore } from "@/server/admin/supabase-store";
import { getExcuseFile, putExcuseFile } from "@/server/event-attendance/excuse-attachments";
import { excuseMemory } from "@/server/event-attendance/excuses";
import {
  listRegistrations,
  markPreparedDevice,
  preparedDeviceCount,
  registerPass,
} from "@/server/event-attendance/passes";
import {
  memory,
  listPublicAttendanceLinks,
  type PrivateEvent,
} from "@/server/event-attendance/store";
import {
  listSubmissions,
  paymentSandbox,
  paymentSummaries,
  remainingVariantStock,
  saveProof,
} from "@/server/payments/store";
import { upgradeSandbox } from "@/server/payments/upgrade-store";
import {
  listSandboxTrash,
  purgeSandboxTrash,
  restoreSandboxTrash,
} from "@/server/admin/sandbox-trash";

const mocks = vi.hoisted(() => ({
  guard: vi.fn(),
  store: vi.fn(),
  path: vi.fn(),
  tag: vi.fn(),
  revalidate: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/server/admin/guard", () => ({ guardMutation: mocks.guard }));
vi.mock("@/server/admin/get-store", () => ({ getAdminStore: mocks.store }));
vi.mock("@/server/admin/revalidate", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/admin/revalidate")>()),
  revalidateAfterAdminChange: mocks.revalidate,
}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.path, updateTag: mocks.tag }));

const ctx = { actor: "super admin", requestId: "hard-delete-stage2-test" };
const reason = "Remove this disposable fixture.";
let store: SandboxAdminStore;
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("NODE_ENV", "development");
  Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
  Reflect.deleteProperty(globalThis, "__ftePaymentsSandbox");
  memory.events.clear();
  memory.records.clear();
  memory.audit = [];
  excuseMemory.entries.clear();
  excuseMemory.audit = [];
  store = new SandboxAdminStore();
  mocks.store.mockReturnValue(store);
  mocks.guard.mockResolvedValue({ ok: true, mode: "sandbox", data: ctx });
  return () => vi.unstubAllEnvs();
});

function payable(): Payable {
  const row = {
    ...paymentFixtures()[0]!,
    id: randomUUID(),
    slug: randomUUID(),
    title: "Stage 2 payable",
  };
  paymentSandbox().payables.push(row);
  return row;
}

async function submission(
  p: Payable,
  paymentStatus: "pending" | "verified",
): Promise<PaymentSubmission> {
  const s: PaymentSubmission = {
    id: randomUUID(),
    reference: `PAY-${randomUUID()}`,
    payableId: p.id,
    payableTitle: p.title,
    payableVersion: p.version,
    version: 1,
    identity: { studentId: "SYNTHETIC" },
    extras: {},
    lines: [
      {
        variantId: p.variants[0]!.id,
        label: "Fixture",
        quantity: 2,
        unitCents: 270000,
        totalCents: 540000,
      },
    ],
    quantity: 2,
    totalCents: 540000,
    paidCents: 540000,
    method: p.methods[0]!,
    transactionReference: randomUUID(),
    proofPath: await saveProof(new Uint8Array([1, 2, 3]), "image/webp", "webp"),
    paymentStatus,
    fulfilmentStatus: "not_released",
    goods: true,
    consentAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
    audit: [{ actor: "tester", at: new Date().toISOString(), action: "submitted", reason: "" }],
  };
  paymentSandbox().submissions.push(s);
  upgradeSandbox().deliveries.set(s.id, {
    status: "sent",
    reason: "",
    at: s.createdAt,
    attempt: "",
  });
  return s;
}

function attendance(): PrivateEvent {
  const row: PrivateEvent = {
    id: randomUUID(),
    code: randomUUID().replaceAll("-", ""),
    title: "Stage 2 attendance",
    date: "2026-12-01",
    venue: "",
    description: "",
    status: "open",
    fields: ["name"],
    roster: [],
    publicEventId: "EVT-2026-003",
    revision: 1,
    pinSecret: randomUUID(),
    sessions: [
      {
        id: randomUUID(),
        title: "Session",
        opensAt: new Date(Date.now() - 3_600_000).toISOString(),
        closesAt: new Date(Date.now() + 3_600_000).toISOString(),
      },
    ],
  };
  memory.events.set(row.id, row);
  return row;
}

async function excuse(event: PrivateEvent, name: string) {
  const id = randomUUID();
  const row: EventExcuse & { attachment: NonNullable<EventExcuse["attachment"]> } = {
    id,
    eventId: event.id,
    reference: randomUUID(),
    student: { studentId: id, name },
    sessionIds: [event.sessions[0]!.id],
    reason,
    status: "Submitted",
    revision: 1,
    createdAt: new Date().toISOString(),
    attachment: { key: `${event.id}/${id}`, contentType: "image/png", size: 3 },
  };
  await putExcuseFile(row.attachment, Buffer.from([1, 2, 3]));
  excuseMemory.entries.set(row.id, row);
  excuseMemory.audit.push({
    eventId: event.id,
    snapshot: structuredClone(row),
    at: row.createdAt,
    actor: "tester",
    action: "excuse-decision",
    reason,
  });
  return row;
}

describe("Stage 2 deletion action", () => {
  it("deletes a closed payable and its two submissions, roster, proofs and receipt bookkeeping", async () => {
    const p = payable();
    p.closedOutAt = new Date().toISOString();
    const paid = await submission(p, "verified"),
      pending = await submission(p, "pending");
    const other = await submission(payable(), "pending");
    upgradeSandbox().collections.set(p.id, {
      version: 1,
      roster: [{ studentId: "SYN-01", name: "Synthetic Payer", year: "1", program: "BSIT" }],
      remittances: [],
      audit: [],
    });
    const before = {
      submissions: await listSubmissions(p.id),
      collection: upgradeSandbox().collections.get(p.id),
      proofs: [...paymentSandbox().proofs],
    };
    const result = await hardDeleteAction("payable", p.id, p.title, reason, p.version);
    expect(result).toMatchObject({
      ok: true,
      data: { trashId: expect.any(String) },
    });
    expect(paymentSandbox().payables).not.toContain(p);
    expect(await listSubmissions(p.id)).toEqual([]);
    expect(upgradeSandbox().collections.has(p.id)).toBe(false);
    expect([...upgradeSandbox().deliveries.keys()]).toEqual([other.id]);
    expect([...paymentSandbox().proofs.keys()]).toEqual([other.proofPath]);
    expect(await store.listAudit(10, true)).toEqual([
      expect.objectContaining({
        entityId: p.id,
        tombstoneLabel: p.title,
        before: null,
        after: null,
      }),
    ]);
    expect([paid.id, pending.id]).not.toContain(other.id);
    expect(mocks.path).toHaveBeenCalledWith("/pay", "layout");
    if (!result.ok) throw new Error(result.error.message);
    const trashId = result.data.trashId;
    expect(listSandboxTrash({ kind: "payable" })).toContainEqual(
      expect.objectContaining({ id: trashId }),
    );
    expect(await restoreSandboxTrash(trashId, ctx.actor)).toMatchObject({ ok: true });
    expect(paymentSandbox().payables).toContainEqual(p);
    expect(await listSubmissions(p.id)).toEqual(before.submissions);
    expect(upgradeSandbox().collections.get(p.id)).toEqual(before.collection);
    expect(paymentSandbox().proofs).toEqual(new Map(before.proofs));
  });

  it("deletes only the selected submission and recomputes verified totals and remaining stock", async () => {
    const p = payable();
    const selected = await submission(p, "verified"),
      other = await submission(p, "pending");
    const variant = p.variants[0]!;
    expect((await remainingVariantStock(p))[variant.id]).toBe(variant.stock! - 4);
    expect((await paymentSummaries(p.id))[0]?.verifiedCents).toBe(540000);
    expect(
      await hardDeleteAction("payment_submission", selected.id, selected.reference, reason, 1),
    ).toMatchObject({ ok: true });
    expect(await listSubmissions(p.id)).toEqual([other]);
    expect([...paymentSandbox().proofs.keys()]).toEqual([other.proofPath]);
    expect((await remainingVariantStock(p))[variant.id]).toBe(variant.stock! - 2);
    expect((await paymentSummaries(p.id))[0]?.verifiedCents).toBe(0);
  });

  it("deleting a historical term removes its linked attendance and mapped payable with their files", async () => {
    const active = await store.getCurrentTerm();
    const old = (await store.listTerms()).find(({ id }) => id !== active.id)!;
    const event = attendance();
    event.publicEventId = (await store.listEvents(old.id))[0]!.id;
    const standalone = attendance();
    standalone.publicEventId = null;
    const attachment = await excuse(event, "Historical student");
    const retainedAttachment = await excuse(standalone, "Standalone student");
    await registerPass(
      event.code,
      { name: "Historical student", studentId: "SYN-01" },
      "a".repeat(43),
    );
    const p = payable();
    p.termId = old.id;
    const unmapped = payable();
    const paid = await submission(p, "verified");
    const retained = await submission(unmapped, "verified");

    expect(await hardDeleteAction("term", old.id, old.label!, reason, old.updatedAt)).toMatchObject(
      {
        ok: true,
      },
    );

    expect([...memory.events.keys()]).toEqual([standalone.id]);
    expect(await listRegistrations(event.id)).toEqual([]);
    expect([...excuseMemory.entries.keys()]).toEqual([retainedAttachment.id]);
    await expect(getExcuseFile(attachment.attachment)).rejects.toThrow("unavailable");
    await expect(getExcuseFile(retainedAttachment.attachment)).resolves.toHaveLength(3);
    expect(paymentSandbox().payables).not.toContain(p);
    expect(paymentSandbox().payables).toContain(unmapped);
    expect(await listSubmissions(p.id)).toEqual([]);
    expect(await listSubmissions(unmapped.id)).toEqual([retained]);
    expect(paymentSandbox().proofs.has(paid.proofPath!)).toBe(false);
    expect(paymentSandbox().proofs.has(retained.proofPath!)).toBe(true);
    expect(mocks.path).toHaveBeenCalledWith("/pay", "layout");
    expect(mocks.tag).toHaveBeenCalledWith("event-attendance-public");
  });

  it("deletes one excuse, then removes the attendance event and all remaining dependents", async () => {
    const event = attendance();
    const first = await excuse(event, "First student"),
      second = await excuse(event, "Second student");
    const { registrationId } = await registerPass(
      event.code,
      { name: "Pass Holder", studentId: "SYN-01" },
      "a".repeat(43),
    );
    memory.records.set("record", {
      id: "record",
      eventId: event.id,
      sessionId: event.sessions[0]!.id,
      student: { studentId: "SYN-01", name: "Pass Holder" },
      checkedAt: new Date().toISOString(),
      source: "scan",
      registrationId,
    });
    await markPreparedDevice(event.id, "tester", "fixture-device", true);
    expect(
      await hardDeleteAction("attendance_excuse", first.id, first.student.name, reason, 1),
    ).toMatchObject({ ok: true });
    expect([...excuseMemory.entries.keys()]).toEqual([second.id]);
    expect(excuseMemory.audit.map((row) => row.snapshot.id)).toEqual([second.id]);
    await expect(getExcuseFile(first.attachment)).rejects.toThrow("unavailable");
    await expect(getExcuseFile(second.attachment)).resolves.toHaveLength(3);
    expect(await listRegistrations(event.id)).toHaveLength(1);
    expect(memory.records.size).toBe(1);
    const result = await hardDeleteAction("attendance_event", event.id, event.title, reason, 1);
    expect(result).toMatchObject({ ok: true, data: { trashId: expect.any(String) } });
    expect(memory.events.size).toBe(0);
    expect(memory.records.size).toBe(0);
    expect(await listRegistrations(event.id)).toEqual([]);
    expect(await preparedDeviceCount(event.id)).toBe(0);
    expect(await listPublicAttendanceLinks()).toEqual([]);
    expect(excuseMemory.entries.size).toBe(0);
    expect(excuseMemory.audit).toEqual([]);
    await expect(getExcuseFile(second.attachment)).rejects.toThrow("unavailable");
    expect(mocks.tag).toHaveBeenCalledWith("event-attendance-public");
    expect(mocks.path).toHaveBeenCalledWith("/events/[slug]", "page");
    if (!result.ok) throw new Error(result.error.message);
    expect(listSandboxTrash({ kind: "attendance_event" })).toContainEqual(
      expect.objectContaining({ id: result.data.trashId }),
    );
    expect(await restoreSandboxTrash(result.data.trashId, ctx.actor)).toMatchObject({ ok: true });
    expect(memory.events.get(event.id)).toEqual(event);
    expect(memory.records.size).toBe(1);
    expect(await listRegistrations(event.id)).toHaveLength(1);
    expect(await preparedDeviceCount(event.id)).toBe(1);
    expect([...excuseMemory.entries.values()]).toEqual([second]);
    await expect(getExcuseFile(second.attachment)).resolves.toEqual(Uint8Array.from([1, 2, 3]));
    const secondDelete = await hardDeleteAction(
      "attendance_event",
      event.id,
      event.title,
      reason,
      1,
    );
    if (!secondDelete.ok) throw new Error(secondDelete.error.message);
    const purgedId = secondDelete.data.trashId;
    expect(purgeSandboxTrash(purgedId)).toEqual([purgedId]);
    expect(listSandboxTrash({ kind: "attendance_event" })).not.toContainEqual(
      expect.objectContaining({ id: purgedId }),
    );
    expect(await restoreSandboxTrash(purgedId, ctx.actor)).toMatchObject({
      ok: false,
      error: { code: "conflict" },
    });
  });

  it("rejects an officer, a wrong name and a stale version before any mutation", async () => {
    const p = payable();
    mocks.guard.mockResolvedValueOnce({ ok: false, error: { code: "forbidden" } });
    expect(await hardDeleteAction("payable", p.id, p.title, reason, p.version)).toMatchObject({
      ok: false,
      error: { code: "forbidden" },
    });
    expect(mocks.guard).toHaveBeenCalledWith("admin-hard-delete");
    expect(mocks.store).not.toHaveBeenCalled();
    expect(await hardDeleteAction("payable", p.id, "Wrong", reason, p.version)).toMatchObject({
      ok: false,
      error: { code: "invalid_input", fieldErrors: { confirmText: expect.any(String) } },
    });
    expect(await hardDeleteAction("payable", p.id, p.title, reason, p.version + 1)).toMatchObject({
      ok: false,
      error: { code: "conflict" },
    });
    expect(paymentSandbox().payables).toContain(p);
    expect(await store.listAudit(10, true)).toEqual([]);
    expect(mocks.path).not.toHaveBeenCalled();
  });

  it("sends the numeric version and exact confirmation to the live RPC", async () => {
    const id = randomUUID();
    const request = vi
      .fn()
      .mockResolvedValue(
        Response.json(
          { code: "PT422", message: "The confirmation does not match this item." },
          { status: 422 },
        ),
      );
    vi.stubGlobal("fetch", request);
    try {
      const live = new SupabaseAdminStore("https://database.example.invalid", "test-key");
      expect(
        await live.hardDelete(
          "attendance_event",
          id,
          { confirmText: "Wrong title", reason, version: 3 },
          ctx,
        ),
      ).toMatchObject({
        ok: false,
        error: { code: "invalid_input", fieldErrors: { confirmText: expect.any(String) } },
      });
      expect(request).toHaveBeenCalledTimes(1);
      const [url, options] = request.mock.calls[0]!;
      expect(url).toMatch(/\/rpc\/admin_hard_delete_stage2$/);
      expect(JSON.parse(options.body)).toEqual({
        p_kind: "attendance_event",
        p_id: id,
        p_expected_version: 3,
        p_confirmation: "Wrong title",
        p_actor: ctx.actor,
        p_reason: reason,
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
