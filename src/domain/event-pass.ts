import type { AttendanceRecord, AttendanceSession, StudentIdentity } from "./event-attendance";
export type Registration = {
  id: string;
  eventId: string;
  student: StudentIdentity;
  passHash: string;
  version: number;
  createdAt: string;
};
export type PassReceipt = { token: string; student: StudentIdentity; registrationId: string };
export type PreparedDevice = {
  eventId: string;
  actor: string;
  deviceId: string;
  preparedAt: string;
};
export type ScanResult = { record: AttendanceRecord; duplicate: boolean };
export type OfflineAttempt = {
  attemptId: string;
  eventId: string;
  sessionId: string;
  registrationId: string;
  passHash: string;
  capturedAt: string;
  preparedAt: string;
  source?: "scan" | "typed";
};
export type SyncAck = {
  attemptId: string;
  status: "accepted" | "already recorded" | "rejected" | "needs review";
  message?: string;
};
export type OfflineSnapshot = {
  deviceId?: string;
  code: string;
  eventId: string;
  title: string;
  actor: string;
  revision: number;
  expiresAt: string;
  preparedAt: string;
  sessions: AttendanceSession[];
  registrations: Registration[];
  recordedKeys: string[];
};
export const passPattern = /^FTE1:[A-Za-z0-9_-]{32,86}$/;
export const ALREADY_REGISTERED = "Already registered; ask an officer at the desk.";
export async function hashPass(token: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}
