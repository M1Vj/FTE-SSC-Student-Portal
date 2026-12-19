import type { Message, Project } from "./fixture";
import type { ProjectReceiptFields } from "./project-receipts";

export type AdminProjectDetails = ProjectReceiptFields & {
  description?: string;
  objectives?: readonly string[];
  owner?: string;
  budgetPlannedCents?: number;
  budgetSpentCents?: number;
  timeline?: string;
  sdgs?: readonly number[];
  milestones?: readonly { label: string; date: string }[];
  publicSections?: {
    overview: boolean;
    results: boolean;
    evidence: boolean;
    documents: boolean;
  };
  currentStatus?: string;
  accomplishment?: readonly { value: string; label: string }[];
  photos?: readonly string[];
  documents?: readonly { id: string; label: string; filePath?: string }[];
};

export type AdminProject = Omit<Project, "details"> & {
  details: AdminProjectDetails;
  /**
   * Optimistic-concurrency stamp (lane DAL2, items R3/E1/V4). Optional so
   * older readers keep compiling; writers must send it back unchanged.
   */
  updatedAt?: string;
};

export type AdminExpenseStatus = "Approved" | "Published" | "Voided";

export type AdminExpense = {
  receipt: string;
  description: string;
  category: string;
  transactedOn: string;
  postedOn: string | null;
  amountCents: number;
  status: AdminExpenseStatus;
  filePath?: string;
  voidReason: string | null;
  voidedAt: string | null;
  /**
   * Optimistic-concurrency stamp (lane DAL2, item E1). Optional so older
   * readers keep compiling; publish/void/edit must send it back unchanged.
   */
  updatedAt?: string;
};

export type AdminFundsSummary = {
  currency: "PHP";
  openingCents: number;
  inflowCents: number;
  spentCents: number;
  committedCents: number;
  availableCents: number;
};

export type AdminRecordStatus = "Published" | "Archived" | "Draft" | "Needs review";

export type AdminRecord = {
  id: string;
  title: string;
  type: string;
  docDate: string;
  status: AdminRecordStatus;
  filePath?: string;
  /**
   * Optimistic-concurrency stamp (lane DAL2, item R3). Optional so older
   * readers keep compiling; status changes and edits must send it back.
   */
  updatedAt?: string;
};

export type AdminMeetingType = string;
export type AdminAttendanceStatus = "Present" | "Late" | "Excused" | "Unexcused";
export type AdminAttendanceDisplayStatus = AdminAttendanceStatus | "Not recorded";
export type MeetingStatus = "Upcoming" | "Today" | "Held";

export type AdminMeeting = {
  id: string;
  title: string;
  date: string;
  timeLabel: string;
  location: string;
  meetingType: AdminMeetingType;
  agenda: readonly { time: string; label: string }[];
  status: MeetingStatus;
  attendance: readonly {
    officerId: string;
    name: string;
    status: AdminAttendanceDisplayStatus;
  }[];
  /**
   * Optimistic-concurrency stamp (lane DAL2, item V4). Optional so older
   * readers keep compiling; edits must send it back unchanged.
   */
  updatedAt?: string;
};

export type AdminOfficer = {
  updatedAt?: string;
  portraitPath?: string;
  photoCleanupWarning?: boolean;
  id: string;
  name: string;
  position: string;
  committee: string;
  email?: string;
  /** Set on update results when the officer has a login account under a different email (DAL3c #16). */
  accountEmailWarning?: boolean;
  officeHours: string;
  active: boolean;
  sortOrder: number;
  present: number;
  late: number;
  excused: number;
  unexcused: number;
  attended: number;
  total: number;
  percentage: number;
};

export function compareOfficerPublicOrder(left: AdminOfficer, right: AdminOfficer): number {
  return (
    (left.sortOrder ?? 0) - (right.sortOrder ?? 0) ||
    left.name.localeCompare(right.name) ||
    left.id.localeCompare(right.id)
  );
}

export type AdminAttendanceOption = Pick<AdminOfficer, "id" | "name" | "position" | "committee">;

export type AdminMessage = Message & {
  internalNotes: readonly string[];
  /**
   * Optimistic-concurrency stamp (lane DAL4). Optional so older readers keep
   * compiling; status changes and corrections must send it back unchanged.
   */
  updatedAt?: string;
};

export type AdminMilestone = { label: string; date: string };
