import { describe, it, expect, vi, afterEach } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("../src/lib/supabase/env", () => ({
  getSupabaseEnv: () => ({ url: "https://synthetic.invalid" }),
}));
vi.mock("../src/lib/supabase/service-role", () => ({
  readServiceRoleKey: () => "synthetic-test-key",
}));
afterEach(() => vi.unstubAllGlobals());
import {
  createClearanceDatabaseReaders,
  createLiveClearanceDatabaseReaders,
  type ClearanceReadTransport,
} from "../src/server/clearance/database-source-reader";
const source = "11111111-1111-4111-8111-111111111111",
  student = "2024-00001";
function fixture() {
  const payable = { id: source, version: 2, config: { id: source, version: 2 } };
  const receipt = {
    id: "r1",
    payable_id: source,
    student_id: student,
    payment_status: "verified",
    total_cents: 100,
    data: {
      id: "r1",
      payableId: source,
      identity: { studentId: student },
      paymentStatus: "verified",
      totalCents: 100,
      paidCents: 100,
      privateProof: "never-return",
    },
  };
  const tables: Record<string, unknown[]> = {
    council_payables: [payable],
    council_payment_submissions: [receipt],
    event_attendance_events: [
      {
        id: source,
        code: "synthetic",
        revision: 1,
        data: { pinSecret: "synthetic-secret", sessions: [], roster: [] },
      },
    ],
    event_attendance_records: [],
    event_attendance_excuses: [],
    event_attendance_prepared_devices: [],
  };
  const read = vi.fn<ClearanceReadTransport>(async (path) => {
    const [table, query] = path.split("?");
    const params = new URLSearchParams(query),
      offset = Number(params.get("offset"));
    const rows = tables[table];
    return { rows: rows.slice(offset, offset + 2), total: rows.length };
  });
  const auth = vi.fn(async () => {});
  return {
    tables,
    receipt,
    payable,
    read,
    auth,
    readers: createClearanceDatabaseReaders(read, auth),
  };
}
describe("inactive concrete clearance database readers", () => {
  it("authorizes before reads and projects payment evidence", async () => {
    const f = fixture();
    const r = await f.readers.payment(source, student);
    expect(f.auth).toHaveBeenCalledWith("payment", source, student);
    expect(r?.revision).toBe(2);
    expect(r?.submissions).toHaveLength(1);
    expect(JSON.stringify(r)).not.toContain("privateProof");
    expect(f.auth.mock.invocationCallOrder[0]).toBeLessThan(f.read.mock.invocationCallOrder[0]);
  });
  it("does not read after denied authorization", async () => {
    const f = fixture();
    f.auth.mockRejectedValue(Error("denied"));
    await expect(f.readers.payment(source, student)).rejects.toThrow();
    expect(f.read).not.toHaveBeenCalled();
  });
  it("rejects injection before authorization", async () => {
    const f = fixture();
    await expect(f.readers.payment("bad&select=*", student)).rejects.toThrow();
    expect(f.auth).not.toHaveBeenCalled();
  });
  it("follows exact total even when server caps below requested page size", async () => {
    const f = fixture();
    f.tables.council_payment_submissions = Array.from({ length: 5 }, (_, i) => ({
      ...f.receipt,
      id: `r${i}`,
      data: { ...f.receipt.data, id: `r${i}` },
    }));
    expect((await f.readers.payment(source, student))?.submissions).toHaveLength(5);
    expect(
      f.read.mock.calls.filter(([p]) => p.startsWith("council_payment_submissions")),
    ).toHaveLength(3);
  });
  it("rejects count changes", async () => {
    const f = fixture();
    f.tables.council_payment_submissions = Array.from({ length: 3 }, (_, i) => ({
      ...f.receipt,
      id: `r${i}`,
      data: { ...f.receipt.data, id: `r${i}` },
    }));
    const base = f.read.getMockImplementation()!;
    f.read.mockImplementation(async (p) => {
      const r = await base(p);
      return p.includes("offset=2") ? { ...r, total: 4 } : r;
    });
    await expect(f.readers.payment(source, student)).rejects.toThrow();
  });
  it("rejects duplicated pagination rows", async () => {
    const f = fixture();
    f.tables.council_payment_submissions = [f.receipt, f.receipt];
    await expect(f.readers.payment(source, student)).rejects.toThrow();
  });
  it("rejects a silently truncated response", async () => {
    const f = fixture();
    f.read.mockResolvedValue({ rows: [], total: 1 });
    await expect(f.readers.payment(source, student)).rejects.toThrow();
  });
  it("rejects unknown totals", async () => {
    const f = fixture();
    f.read.mockResolvedValue({ rows: [], total: NaN });
    await expect(f.readers.payment(source, student)).rejects.toThrow();
  });
  it("rejects flattened and embedded identity disagreement", async () => {
    const f = fixture();
    f.receipt.student_id = "2024-00002";
    await expect(f.readers.payment(source, student)).rejects.toThrow();
  });
  it("rejects inconsistent payable versions", async () => {
    const f = fixture();
    f.payable.config.version = 1;
    await expect(f.readers.payment(source, student)).rejects.toThrow();
  });
  it("rejects inconsistent receipt status", async () => {
    const f = fixture();
    f.receipt.payment_status = "pending";
    await expect(f.readers.payment(source, student)).rejects.toThrow();
  });
  it("preserves unknown identities without treating them as paid", async () => {
    const f = fixture();
    f.receipt.student_id = "";
    f.receipt.data.identity.studentId = "";
    const r = await f.readers.payment(source, student);
    expect(r?.submissions[0].identity.studentId).toBe("");
  });
  it("ignores unrelated malformed payment data under SQL predicate", async () => {
    const f = fixture();
    f.tables.council_payment_submissions.push({
      ...f.receipt,
      id: "other",
      student_id: "OTHER",
      data: null,
    });
    expect((await f.readers.payment(source, student))?.submissions).toHaveLength(1);
  });
  it("strips event pin and includes shared prepared devices", async () => {
    const f = fixture();
    f.tables.event_attendance_prepared_devices = [{ event_id: source, actor: "a", device_id: "d" }];
    const r = await f.readers.attendance(source, student);
    expect(r?.preparedDevices).toBe(1);
    expect(JSON.stringify(r)).not.toContain("pinSecret");
  });
  it("rejects inconsistent excuse identity", async () => {
    const f = fixture();
    f.tables.event_attendance_excuses = [
      {
        id: "e",
        event_id: source,
        student_id: student,
        data: { id: "e", eventId: source, student: { studentId: "OTHER" } },
      },
    ];
    await expect(f.readers.attendance(source, student)).rejects.toThrow();
  });
  it("ignores unrelated malformed excuses", async () => {
    const f = fixture();
    f.tables.event_attendance_excuses = [
      { id: "e", event_id: source, student_id: "OTHER", data: null },
    ];
    expect((await f.readers.attendance(source, student))?.excuses).toHaveLength(0);
  });
  it("retains unknown attendance for fail-closed mapper validation", async () => {
    const f = fixture();
    f.tables.event_attendance_records = [
      {
        id: "r",
        event_id: source,
        student: { studentId: "" },
        session_id: "s",
        checked_at: "now",
        source: "manual",
      },
    ];
    expect((await f.readers.attendance(source, student))?.records).toHaveLength(1);
  });
});

describe("inactive server transport", () => {
  it("uses GET no-store with exact counts and refuses redirects", async () => {
    const fetcher = vi.fn(async () => new Response("[]", { headers: { "content-range": "*/0" } }));
    vi.stubGlobal("fetch", fetcher);
    const readers = createLiveClearanceDatabaseReaders(async () => {});
    expect(await readers.payment(source, student)).toBeNull();
    expect(fetcher).toHaveBeenCalledWith(
      expect.stringContaining("synthetic.invalid/rest/v1/council_payables"),
      expect.objectContaining({
        method: "GET",
        cache: "no-store",
        redirect: "error",
        headers: expect.objectContaining({ Prefer: "count=exact" }),
      }),
    );
  });
  it("refuses success without exact row count", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("[]")),
    );
    await expect(
      createLiveClearanceDatabaseReaders(async () => {}).payment(source, student),
    ).rejects.toThrow("unavailable");
  });
  it("does not expose upstream errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("private error", { status: 500 })),
    );
    await expect(
      createLiveClearanceDatabaseReaders(async () => {}).payment(source, student),
    ).rejects.toThrow("These clearance records");
  });
  it("does not access credentials or fetch after denied authorization", async () => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    await expect(
      createLiveClearanceDatabaseReaders(async () => {
        throw Error("denied");
      }).payment(source, student),
    ).rejects.toThrow("denied");
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe("SQL JSON identity text extraction", () => {
  it("does not let unrelated numeric JSON attendance identity block target", async () => {
    const f = fixture();
    f.tables.event_attendance_records = [
      { id: "r", event_id: source, student: { studentId: 123 }, session_id: "s" },
    ];
    expect((await f.readers.attendance(source, student))?.records).toHaveLength(0);
  });
  it("keeps numeric JSON identity if SQL targets it so mapper can reject malformed ID", async () => {
    const f = fixture();
    f.tables.event_attendance_records = [
      { id: "r", event_id: source, student: { studentId: 123 }, session_id: "s" },
    ];
    expect((await f.readers.attendance(source, "123"))?.records).toHaveLength(1);
  });
});

describe("reader privacy and collation limits", () => {
  it("fails closed for non-ASCII identity rather than claiming database collation equivalence", async () => {
    const f = fixture();
    f.receipt.student_id = "ß";
    await expect(f.readers.payment(source, "SS")).rejects.toThrow("unavailable");
  });
  it("does not project unexpected nested private identity fields", async () => {
    const f = fixture();
    Object.assign(f.receipt.data.identity, { privateNote: "private-student-note" });
    expect(JSON.stringify(await f.readers.payment(source, student))).not.toContain(
      "private-student-note",
    );
  });
});
