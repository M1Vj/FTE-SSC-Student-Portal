import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminSection } from "@/server/admin/revalidate";
import { CURRENT_TERM_ID } from "@/domain/public-board-fixture";

const actionMocks = vi.hoisted(() => ({
  guardMutation: vi.fn(
    async (): Promise<
      | { ok: true; mode: "sandbox"; data: { actor: string; requestId: string } }
      | { ok: false; error: { code: string; message: string } }
    > => ({
      ok: true as const,
      mode: "sandbox" as const,
      data: { actor: "admin@example.test", requestId: "request-action" },
    }),
  ),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  updateTag: vi.fn(),
}));
vi.mock("@/server/admin/guard", () => ({ guardMutation: actionMocks.guardMutation }));

function today(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const read = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${read("year")}-${read("month")}-${read("day")}`;
}

function expenseForm(): FormData {
  const form = new FormData();
  form.set("expectedTermId", CURRENT_TERM_ID);
  form.set("receipt", "OR-2026-910");
  form.set("description", "New laboratory materials");
  form.set("category", "Learning facilities");
  form.set("transactedOn", today());
  form.set("amount", "12,450.50");
  return form;
}

function resetSandbox(): void {
  Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
}

describe("admin revalidation", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.stubEnv("SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_ANON_KEY", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    resetSandbox();
    actionMocks.guardMutation.mockReset();
    actionMocks.guardMutation.mockResolvedValue({
      ok: true,
      mode: "sandbox",
      data: { actor: "admin@example.test", requestId: "request-action" },
    });
  });

  it("refreshes the section page, the dashboard and (except messages) the public layout", async () => {
    const { revalidatePath } = await import("next/cache");
    const { revalidateAfterAdminChange } = await import("@/server/admin/revalidate");
    const sections: AdminSection[] = [
      "projects",
      "finances",
      "records",
      "meetings",
      "officers",
      "messages",
      "settings",
    ];
    for (const section of sections) {
      vi.mocked(revalidatePath).mockClear();
      revalidateAfterAdminChange(section);
      expect(revalidatePath).toHaveBeenCalledWith(`/admin/${section}`);
      expect(revalidatePath).toHaveBeenCalledWith("/admin");
      if (section === "messages") {
        expect(revalidatePath).not.toHaveBeenCalledWith("/", "layout");
      } else {
        expect(revalidatePath).toHaveBeenCalledWith("/", "layout");
      }
    }
    vi.mocked(revalidatePath).mockClear();
    revalidateAfterAdminChange("projects");
    expect(revalidatePath).toHaveBeenCalledWith("/admin/projects/[slug]/edit", "page");
  });

  it("refreshes /admin/finances, not /admin/expenses, after a saved expense", async () => {
    const { revalidatePath } = await import("next/cache");
    vi.mocked(revalidatePath).mockClear();
    const { createExpenseAction } = await import("@/server/admin/actions/expenses");
    const result = await createExpenseAction(null, expenseForm());
    expect(result.ok).toBe(true);
    expect(revalidatePath).toHaveBeenCalledWith("/admin/finances");
    expect(revalidatePath).toHaveBeenCalledWith("/", "layout");
    const calls = vi.mocked(revalidatePath).mock.calls.map((call) => String(call[0]));
    expect(calls).not.toContain("/admin/expenses");
  });

  it("refreshes nothing when the guard fails", async () => {
    actionMocks.guardMutation.mockResolvedValueOnce({
      ok: false,
      error: { code: "unauthorized", message: "Sign in again." },
    });
    const { revalidatePath, updateTag } = await import("next/cache");
    vi.mocked(revalidatePath).mockClear();
    vi.mocked(updateTag).mockClear();
    const { createExpenseAction } = await import("@/server/admin/actions/expenses");
    const result = await createExpenseAction(null, expenseForm());
    expect(result.ok).toBe(false);
    expect(revalidatePath).not.toHaveBeenCalled();
    expect(updateTag).not.toHaveBeenCalled();
  });

  it("expires public finance data after success and keeps it warm after a rejected write", async () => {
    const { updateTag } = await import("next/cache");
    const { getAdminStore } = await import("@/server/admin/get-store");
    const { createExpenseAction } = await import("@/server/admin/actions/expenses");
    vi.mocked(updateTag).mockClear();
    const saved = await createExpenseAction(null, expenseForm());
    expect(saved.ok).toBe(true);
    expect(updateTag).toHaveBeenCalledWith("public-board");
    expect(updateTag).toHaveBeenCalledWith("public-finances");
    vi.mocked(updateTag).mockClear();
    vi.spyOn(getAdminStore(), "createExpense").mockResolvedValueOnce({
      ok: false,
      error: { code: "upstream_error", message: "Unavailable" },
    });
    const rejected = await createExpenseAction(null, expenseForm());
    expect(rejected.ok).toBe(false);
    expect(updateTag).not.toHaveBeenCalled();
  });

  it("keeps every revalidatePath call inside the shared helper", async () => {
    const actionsDir = fileURLToPath(new URL("../src/server/admin/actions", import.meta.url));
    const names = await readdir(actionsDir);
    const offenders: string[] = [];
    for (const name of names.filter((file) => file.endsWith(".ts"))) {
      const content = await readFile(join(actionsDir, name), "utf8");
      if (content.includes("revalidatePath")) offenders.push(`actions/${name}`);
    }
    const settingsActions = await readFile(
      fileURLToPath(new URL("../app/(admin)/admin/settings/actions.ts", import.meta.url)),
      "utf8",
    );
    if (settingsActions.includes("revalidatePath")) offenders.push("settings/actions.ts");
    expect(offenders).toEqual([]);
  });
});
