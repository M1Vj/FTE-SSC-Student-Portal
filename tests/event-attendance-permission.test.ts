import { randomBytes, randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidateTag: vi.fn() }));
const state = vi.hoisted(() => ({ token: undefined as string | undefined }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
  notFound: () => {
    throw new Error("not-found");
  },
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      state.token && name === "fte-local-admin" ? { value: state.token } : undefined,
    set: vi.fn(),
    delete: vi.fn(),
  }),
  headers: async () => new Headers({ origin: "http://localhost:3002", host: "localhost:3002" }),
}));
vi.mock("@/server/admin/actor", () => ({
  getAdminActor: async () => null,
  resolveRequestId: () => "attendance-permission-test",
}));
import {
  inviteAdmin,
  completeSetup,
  __resetOfficerAccountsForTests,
} from "@/server/admin/admin-accounts";
import { requireAdminSection, GUARD_NAMESPACE_SECTION } from "@/server/admin/permissions";
import { GET as adminGet, POST as adminPost } from "../app/api/admin/event-attendance/route";
import {
  GET as scannerGet,
  POST as scannerPost,
} from "../app/api/admin/event-attendance/scanner/route";
import { registerPass } from "@/server/event-attendance/passes";
import { saveAttendanceEvent } from "@/server/event-attendance/store";
beforeEach(() => {
  state.token = undefined;
  __resetOfficerAccountsForTests();
  process.env.LOCAL_ADMIN_SESSION_SECRET = "a".repeat(64);
});
async function signIn(sections: string[]) {
  const invited = await inviteAdmin(
    { email: "attendance-test@vsu.edu.ph", sections: ["dashboard", ...sections] },
    { actor: "synthetic-super", requestId: "test" },
  );
  if (!invited.ok) throw new Error("invite failed");
  const setup = await completeSetup(
    invited.data.setupUrl.split("token=")[1]!,
    "synthetic-passphrase-123",
  );
  if (!setup.ok) throw new Error("setup failed");
  state.token = setup.data.sessionToken;
}
const request = (data: unknown) =>
  new Request("http://localhost:3002/api/admin/event-attendance", {
    method: "POST",
    headers: {
      origin: "http://localhost:3002",
      host: "localhost:3002",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(data),
  });
describe("independent Event attendance permission", () => {
  it("attendance-only officers can access pages, reads, export, preparation and scanner writes", async () => {
    await signIn(["event-attendance"]);
    expect((await requireAdminSection("event-attendance")).sections).toEqual([
      "dashboard",
      "event-attendance",
    ]);
    expect(GUARD_NAMESPACE_SECTION["admin-event-attendance"]).toBe("event-attendance");
    expect(GUARD_NAMESPACE_SECTION["admin-events"]).toBe("events");
    const now = Date.now();
    const event = await saveAttendanceEvent(
      {
        title: "Synthetic permission",
        date: "2026-10-23",
        venue: "",
        description: "",
        status: "open",
        fields: ["name"],
        sessions: [
          {
            id: randomUUID(),
            title: "AM In",
            opensAt: new Date(now - 60000).toISOString(),
            closesAt: new Date(now + 60000).toISOString(),
          },
        ],
        roster: [],
      },
      "test",
    );
    const pass = await registerPass(
      event.code,
      { studentId: "S-01", name: "Synthetic" },
      randomBytes(32).toString("base64url"),
    );
    for (const suffix of ["", "&export=csv"]) {
      expect(
        (
          await adminGet(
            new Request(
              `http://localhost:3002/api/admin/event-attendance?code=${event.code}${suffix}`,
            ),
          )
        ).status,
      ).toBe(200);
    }
    for (const suffix of ["&counts=1", "&q=S-01"]) {
      expect(
        (
          await scannerGet(
            new Request(
              `http://localhost:3002/api/admin/event-attendance/scanner?code=${event.code}${suffix}`,
            ),
          )
        ).status,
      ).toBe(200);
    }
    expect(
      (await scannerPost(request({ action: "prepare", code: event.code, deviceId: randomUUID() })))
        .status,
    ).toBe(200);
    expect(
      (
        await scannerPost(
          request({
            action: "scan",
            code: event.code,
            sessionId: event.sessions[0]!.id,
            attemptId: randomUUID(),
            token: pass.token,
          }),
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await adminPost(
          request({
            action: "manual",
            code: event.code,
            sessionId: event.sessions[0]!.id,
            student: { studentId: "S-02", name: "Synthetic Two" },
            reason: "Verified desk correction",
          }),
        )
      ).status,
    ).toBe(200);
  });
  it("Events-only and unrelated officers cannot access attendance data or mutations", async () => {
    for (const sections of [["events"], ["finances"]]) {
      __resetOfficerAccountsForTests();
      await signIn(sections);
      await expect(requireAdminSection("event-attendance")).rejects.toThrow("not-found");
      await expect(
        adminGet(new Request("http://localhost:3002/api/admin/event-attendance?export=csv")),
      ).rejects.toThrow("not-found");
      await expect(
        scannerGet(
          new Request("http://localhost:3002/api/admin/event-attendance/scanner?prepare=1"),
        ),
      ).rejects.toThrow("not-found");
      expect((await adminPost(request({ action: "save" }))).status).toBe(403);
      expect((await scannerPost(request({ action: "scan" }))).status).toBe(403);
      expect((await scannerPost(request({ action: "prepare" }))).status).toBe(403);
    }
  });
  it("anonymous callers fail closed and both page entry points require the new grant", async () => {
    await expect(
      adminGet(new Request("http://localhost:3002/api/admin/event-attendance")),
    ).rejects.toThrow("redirect:/access");
    await expect(
      scannerGet(new Request("http://localhost:3002/api/admin/event-attendance/scanner")),
    ).rejects.toThrow("redirect:/access");
    expect((await adminPost(request({}))).status).toBe(401);
    expect((await scannerPost(request({}))).status).toBe(403);
    for (const path of [
      "app/(admin)/admin/event-attendance/page.tsx",
      "app/(admin)/admin/event-attendance/[code]/scan/page.tsx",
    ]) {
      expect(readFileSync(path, "utf8")).toContain('requireAdminSection("event-attendance")');
    }
  });
});
