export type SettingsRosterStudent = {
  studentId: string;
  name: string;
  program: string;
  year: string;
};

export type SettingsRosterSummary = {
  count: number;
  updatedAt?: string;
};

export type SettingsRoster = SettingsRosterSummary & {
  rows: SettingsRosterStudent[];
  skippedIds?: string[];
};

export type CurrentRosterStudent = { studentId: string; program?: string; year?: string };

export function settingsRosterChanges(
  current: readonly { studentId: string }[],
  incoming: readonly { studentId: string }[],
) {
  const currentIds = new Set(current.map(({ studentId }) => studentId));
  const incomingIds = new Set(incoming.map(({ studentId }) => studentId));
  const keeps = [...incomingIds].filter((id) => currentIds.has(id)).length;
  return { adds: incomingIds.size - keeps, removes: currentIds.size - keeps, keeps };
}

/** A blank program or year in the student roster never erases one this list already has. */
export function keepRosterDetails(
  current: readonly CurrentRosterStudent[],
  incoming: readonly SettingsRosterStudent[],
) {
  const saved = new Map(current.map((row) => [row.studentId, row]));
  let kept = 0;
  const rows = incoming.map((row) => {
    const earlier = saved.get(row.studentId);
    const program = row.program || earlier?.program || "";
    const year = row.year || earlier?.year || "";
    if (program !== row.program || year !== row.year) kept++;
    return { ...row, program, year };
  });
  return { rows, kept };
}

export async function settingsRosterFingerprint({ count, rows }: SettingsRoster) {
  const bytes = new TextEncoder().encode(
    JSON.stringify([
      count,
      rows.map(({ studentId, name, program, year }) => [studentId, name, program, year]),
    ]),
  );
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
