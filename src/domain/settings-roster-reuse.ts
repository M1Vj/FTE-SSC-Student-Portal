export type SettingsRosterStudent = {
  studentId: string;
  name: string;
};

export type SettingsRosterSummary = {
  count: number;
  updatedAt?: string;
};

export type SettingsRoster = SettingsRosterSummary & {
  rows: SettingsRosterStudent[];
  skippedIds?: string[];
};

export function settingsRosterChanges(
  current: readonly { studentId: string }[],
  incoming: readonly { studentId: string }[],
) {
  const currentIds = new Set(current.map(({ studentId }) => studentId));
  const incomingIds = new Set(incoming.map(({ studentId }) => studentId));
  const keeps = [...incomingIds].filter((id) => currentIds.has(id)).length;
  return { adds: incomingIds.size - keeps, removes: currentIds.size - keeps, keeps };
}

export async function settingsRosterFingerprint({ count, rows }: SettingsRoster) {
  const bytes = new TextEncoder().encode(
    JSON.stringify([count, rows.map(({ studentId, name }) => [studentId, name])]),
  );
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
