import "server-only";

import { getSupabaseEnv } from "@/lib/supabase/env";
import { readServiceRoleKey } from "@/lib/supabase/service-role";
import { isExplicitSandbox } from "@/server/admin/data-mode";
import { clearanceSetupScope } from "@/server/clearance/installed-runtime";
import type { SettingsRoster } from "@/domain/settings-roster-reuse";
import type { AdminMode } from "./result";

const sandboxStudents = [
  { studentId: "S-SETTINGS-001", name: "Synthetic Student One", program: "", year: "" },
  { studentId: "S-SETTINGS-002", name: "Synthetic Student Two", program: "BSIT", year: "2" },
  { studentId: "S-SETTINGS-003", name: "Synthetic Student Three", program: "BSEd", year: "1" },
];
const cleanDetail = (value: unknown, max: number): value is string =>
  typeof value === "string" &&
  value.trim() === value &&
  value.length <= max &&
  !/[\p{Cc}\p{Cf}]/u.test(value);

export async function readSettingsRoster(mode: AdminMode, limit: number): Promise<SettingsRoster> {
  if (mode === "sandbox" && isExplicitSandbox()) {
    return { count: sandboxStudents.length, rows: sandboxStudents.slice(0, limit) };
  }

  const scope = clearanceSetupScope();
  const env = getSupabaseEnv();
  const key = readServiceRoleKey();
  if (mode !== "live" || !scope || !env || !key) throw new Error("Settings roster unavailable.");

  const response = await fetch(
    `${env.url.replace(/\/+$/, "")}/rest/v1/rpc/admin_read_settings_roster`,
    {
      method: "POST",
      cache: "no-store",
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_term_id: scope.termId, p_limit: limit }),
    },
  );
  if (!response.ok) throw new Error("Settings roster unavailable.");
  const data = await response.json();
  if (
    !Number.isSafeInteger(data?.count) ||
    data.count < 0 ||
    !Array.isArray(data.rows) ||
    data.rows.length !== Math.min(data.count, limit) ||
    (data.updatedAt !== null &&
      (typeof data.updatedAt !== "string" || !Number.isFinite(Date.parse(data.updatedAt))))
  ) {
    throw new Error("Invalid Settings roster response.");
  }

  const seen = new Set<string>();
  const rows = data.rows.map((row: unknown) => {
    // An older database function returns neither detail, so both read as blank.
    const { studentId, name, program = "", year = "" } = (row ?? {}) as Record<string, unknown>;
    if (
      typeof studentId !== "string" ||
      !/^[A-Z0-9][A-Z0-9-]{0,39}$/.test(studentId) ||
      seen.has(studentId) ||
      !cleanDetail(name, 160) ||
      !name ||
      !cleanDetail(program, 80) ||
      !cleanDetail(year, 24)
    ) {
      throw new Error("Invalid Settings roster row.");
    }
    seen.add(studentId);
    return { studentId, name, program, year };
  });
  return { count: data.count, rows, ...(data.updatedAt ? { updatedAt: data.updatedAt } : {}) };
}
